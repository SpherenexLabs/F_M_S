import React, { useEffect, useMemo, useState } from "react";
import { onValue, push, set, update, get } from "firebase/database";
import { dbRef } from "./firebase";
import ChartsPanel, { MiniBarChart, MiniLineChart } from "./Charts";
import {
  FLOW_OPTION_TO_ML,
  TIMER_OPTIONS_MIN,
  logEvent,
  toArray,
  toChartPoints,
} from "./dashboardUtils";

export default function DoctorDashboard({ user, onLogout }) {
  const [patients, setPatients] = useState([]);
  const [devices, setDevices] = useState([]);
  const [logs, setLogs] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [healthAlerts, setHealthAlerts] = useState([]);
  const [patientCode, setPatientCode] = useState("");
  const [selectedPatientUid, setSelectedPatientUid] = useState("");
  const [prescription, setPrescription] = useState("");
  const [command, setCommand] = useState({
    deviceId: "",
    action: "start",
    option: 1,
    duration: 5,
  });
  const [commandStatus, setCommandStatus] = useState("");

  useEffect(() => {
    const unsubPatients = onValue(dbRef("users"), (snapshot) => {
      const users = toArray(snapshot.val());
      setPatients(users.filter((entry) => entry.role === "patient"));
    });

    const unsubDevices = onValue(dbRef("devices"), (snapshot) => {
      setDevices(toArray(snapshot.val()));
    });

    const unsubLogs = onValue(dbRef("activityLogs"), (snapshot) => {
      const entries = toArray(snapshot.val()).sort(
        (a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0),
      );
      setLogs(entries.slice(0, 120));
    });

    const unsubAppointments = onValue(dbRef("appointments"), (snapshot) => {
      const rows = toArray(snapshot.val()).filter((row) => row.doctorUid === user.uid);
      setAppointments(rows);
    });

    const unsubHealthAlerts = onValue(dbRef("realTimeHealthAlerts"), (snapshot) => {
      const rows = toArray(snapshot.val())
        .filter((entry) => entry.doctorUid === user.uid)
        .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
      setHealthAlerts(rows);
    });

    return () => {
      unsubPatients();
      unsubDevices();
      unsubLogs();
      unsubAppointments();
      unsubHealthAlerts();
    };
  }, [user.uid]);

  const linkedPatients = useMemo(
    () => patients.filter((patient) => patient.doctorUid === user.uid),
    [patients, user.uid],
  );

  const activeDevices = useMemo(
    () => devices.filter((device) => String(device.status || "").toLowerCase() === "running"),
    [devices],
  );

  const trendPoints = toChartPoints(
    logs.filter((item) => item.type === "command").slice(0, 10).reverse(),
    "type",
    "flowRateMl",
  );

  const batteryPoints = devices.slice(0, 8).map((device) => ({
    label: device.deviceId || device.id,
    value: Number(device.battery || 0),
  }));

  const linkPatientByCode = async () => {
    const target = patients.find(
      (patient) => patient.patientCode?.toLowerCase() === patientCode.trim().toLowerCase(),
    );

    if (!target) return;

    await update(dbRef(`users/${target.uid}`), {
      doctorUid: user.uid,
      doctorName: user.name,
      linkedAt: Date.now(),
    });

    await logEvent({
      type: "patient_linked",
      actorUid: user.uid,
      actorRole: "doctor",
      targetUid: target.uid,
      message: `${user.name} linked patient ${target.name}`,
    });

    setPatientCode("");
  };

  const sendCommand = async () => {
    if (!selectedPatientUid) {
      setCommandStatus("Select a linked patient first.");
      return;
    }

    const selectedPatient = linkedPatients.find((patient) => patient.uid === selectedPatientUid);
    const fallbackDeviceId = `DEVICE-${selectedPatientUid.slice(0, 5).toUpperCase()}`;
    const effectiveDeviceId =
      command.deviceId.trim() || selectedPatient?.deviceId || fallbackDeviceId;

    if (!effectiveDeviceId) {
      setCommandStatus("Device ID is required.");
      return;
    }

    const existingDevice = await get(dbRef(`devices/${effectiveDeviceId}`));
    if (!existingDevice.exists()) {
      await set(dbRef(`devices/${effectiveDeviceId}`), {
        deviceId: effectiveDeviceId,
        patientUid: selectedPatientUid,
        status: "stopped",
        option: 1,
        flowRateMl: 10,
        timerMinutes: 2,
        battery: 94,
        condition: "stable",
        vitals: {
          hr: 78,
          spo2: 98,
        },
        updatedAt: Date.now(),
      });
    }

    await update(dbRef(`users/${selectedPatientUid}`), { deviceId: effectiveDeviceId });
    setCommand((prev) => ({ ...prev, deviceId: effectiveDeviceId }));
    setCommandStatus("");

    const selectedOption = [1, 2, 3, 4].includes(Number(command.option))
      ? Number(command.option)
      : 1;
    const duration = [5, 10, 15].includes(Number(command.duration))
      ? Number(command.duration)
      : 5;
    const flowRateMl = FLOW_OPTION_TO_ML[selectedOption] || 10;
    const stopAt = Date.now() + duration * 60 * 1000;
    const normalizedAction = command.action === "stop" ? "stop" : "start";

    const commandRef = push(dbRef(`commands/${effectiveDeviceId}`));
    await set(commandRef, {
      action: normalizedAction.toUpperCase(),
      option: selectedOption,
      flowRateMl,
      durationMinutes: duration,
      stopAt,
      createdAt: Date.now(),
      patientUid: selectedPatientUid || null,
    });

    await update(dbRef(`devices/${effectiveDeviceId}`), {
      status: normalizedAction === "stop" ? "stopped" : "running",
      option: selectedOption,
      flowRateMl,
      timerMinutes: duration,
      plannedStopAt: stopAt,
      updatedByDoctor: user.uid,
      updatedAt: Date.now(),
    });

    await update(dbRef(), {
      Command: normalizedAction === "stop" ? "STOP" : "START",
      Option: normalizedAction === "stop" ? 0 : selectedOption,
      Time: normalizedAction === "stop" ? 0 : duration,
      LastCommandAt: Date.now(),
      UpdatedAt: Date.now(),
    });

    await logEvent({
      type: "command",
      actorUid: user.uid,
      actorRole: "doctor",
      targetUid: selectedPatientUid || null,
      flowRateMl,
      message: `${normalizedAction.toUpperCase()} command sent to ${effectiveDeviceId} (${flowRateMl}ml)` ,
    });

    setCommandStatus(`Command sent successfully to ${effectiveDeviceId}.`);

    if (normalizedAction !== "stop") {
      window.setTimeout(async () => {
        await update(dbRef(`devices/${effectiveDeviceId}`), {
          status: "stopped",
          autoStoppedAt: Date.now(),
        });

        await update(dbRef(), {
          Command: "STOP",
          Option: "0",
          Time: "0",
          AutoStoppedAt: Date.now(),
        });

        await logEvent({
          type: "auto_stop",
          actorUid: user.uid,
          actorRole: "doctor",
          targetUid: selectedPatientUid || null,
          message: `Auto stop executed for ${effectiveDeviceId}`,
        });
      }, duration * 60 * 1000);
    }
  };

  const writePrescription = async () => {
    if (!selectedPatientUid || !prescription.trim()) return;

    const target = patients.find((patient) => patient.uid === selectedPatientUid);
    const prescriptionRef = push(dbRef(`prescriptions/${selectedPatientUid}`));

    await set(prescriptionRef, {
      doctorUid: user.uid,
      doctorName: user.name,
      patientUid: selectedPatientUid,
      patientName: target?.name || "Patient",
      note: prescription,
      createdAt: Date.now(),
    });

    await logEvent({
      type: "prescription",
      actorUid: user.uid,
      actorRole: "doctor",
      targetUid: selectedPatientUid,
      message: `Prescription added for ${target?.name || "patient"}`,
    });

    setPrescription("");
  };

  const approveAppointment = async (appointmentId) => {
    await update(dbRef(`appointments/${appointmentId}`), {
      status: "approved",
      reviewedAt: Date.now(),
    });

    await logEvent({
      type: "appointment_approved",
      actorUid: user.uid,
      actorRole: "doctor",
      targetUid: selectedPatientUid || null,
      message: `Appointment ${appointmentId} approved`,
    });
  };

  const seedDeviceForPatient = async () => {
    if (!selectedPatientUid) return;
    const deviceId = `DEVICE-${selectedPatientUid.slice(0, 5).toUpperCase()}`;
    const exists = await get(dbRef(`devices/${deviceId}`));

    if (!exists.exists()) {
      await set(dbRef(`devices/${deviceId}`), {
        deviceId,
        patientUid: selectedPatientUid,
        status: "stopped",
        option: 1,
        flowRateMl: 10,
        timerMinutes: 5,
        battery: 94,
        condition: "stable",
        vitals: {
          hr: 78,
          spo2: 98,
        },
        updatedAt: Date.now(),
      });

      await update(dbRef(`users/${selectedPatientUid}`), { deviceId });
    }

    setCommand((prev) => ({ ...prev, deviceId }));
    setCommandStatus(`Device ready: ${deviceId}`);
  };

  return (
    <div className="page-shell">
      <header className="topbar">
        <div>
          <h2>Doctor Dashboard</h2>
          <p className="muted">
            Welcome, {user.name} ({user.doctorCode || "No Doctor ID"})
          </p>
        </div>
        <button onClick={onLogout}>Logout</button>
      </header>

      <section className="grid two-col">
        <article className="card">
          <h3>Patient Linking via Unique ID</h3>
          <p className="muted">Enter patient code (example: PAT-ABC123)</p>
          <div className="inline-form">
            <input
              value={patientCode}
              onChange={(e) => setPatientCode(e.target.value)}
              placeholder="Patient unique ID"
            />
            <button onClick={linkPatientByCode}>Link Patient</button>
          </div>
        </article>

        <article className="card">
          <h3>Appointments</h3>
          <div className="list-scroll">
            {appointments.length ? (
              appointments.map((appointment) => (
                <div key={appointment.id} className="list-item">
                  <strong>{appointment.patientName || "Patient"}</strong>
                  <span>{appointment.reason || "Consultation"}</span>
                  <span>Disease/Condition: {appointment.condition || "general"}</span>
                  <span>Status: {appointment.status || "pending"}</span>
                  {appointment.status !== "approved" ? (
                    <button onClick={() => approveAppointment(appointment.id)}>Approve</button>
                  ) : null}
                </div>
              ))
            ) : (
              <p className="muted">No appointment requests yet</p>
            )}
          </div>
        </article>
      </section>

      <section className="grid two-col">
        <article className="card">
          <h3>Active Devices</h3>
          <p className="muted">Running devices across locations</p>
          <div className="list-scroll">
            {activeDevices.length ? (
              activeDevices.map((device) => (
                <div key={device.id} className="list-item">
                  <strong>{device.deviceId || device.id}</strong>
                  <span>Patient: {device.patientUid || "-"}</span>
                  <span>Flow: {device.flowRateMl || 0} ml</span>
                  <span>Battery: {device.battery || 0}%</span>
                </div>
              ))
            ) : (
              <p className="muted">No active device currently running</p>
            )}
          </div>
        </article>

        <article className="card">
          <h3>Control Commands</h3>
          <div className="form-grid">
            <select
              value={selectedPatientUid}
              onChange={(e) => {
                const nextUid = e.target.value;
                setSelectedPatientUid(nextUid);

                const selected = linkedPatients.find((patient) => patient.uid === nextUid);
                if (selected?.deviceId) {
                  setCommand((prev) => ({ ...prev, deviceId: selected.deviceId }));
                }
              }}
            >
              <option value="">Select linked patient</option>
              {linkedPatients.map((patient) => (
                <option key={patient.uid} value={patient.uid}>
                  {patient.name} ({patient.patientCode})
                </option>
              ))}
            </select>

            <button type="button" onClick={seedDeviceForPatient}>
              Generate/Attach Device
            </button>

            <input
              placeholder="Device ID (ex: DEVICE-12345)"
              value={command.deviceId}
              onChange={(e) => setCommand((prev) => ({ ...prev, deviceId: e.target.value }))}
            />

            <select
              value={command.action}
              onChange={(e) =>
                setCommand((prev) => ({
                  ...prev,
                  action: e.target.value === "stop" ? "stop" : "start",
                }))
              }
            >
              <option value="start">Start</option>
              <option value="stop">Stop</option>
            </select>

            <select
              value={command.option}
              onChange={(e) => setCommand((prev) => ({ ...prev, option: Number(e.target.value) }))}
            >
              <option value={1}>Option 1 = 10 ml</option>
              <option value={2}>Option 2 = 20 ml</option>
              <option value={3}>Option 3 = 30 ml</option>
              <option value={4}>Option 4 = 40 ml</option>
            </select>

            <select
              value={command.duration}
              onChange={(e) => setCommand((prev) => ({ ...prev, duration: Number(e.target.value) }))}
            >
              {TIMER_OPTIONS_MIN.map((option) => (
                <option key={option} value={option}>
                  {option} minute(s)
                </option>
              ))}
            </select>

            <button onClick={sendCommand}>Send Command</button>
            {commandStatus ? <p className="muted tiny">{commandStatus}</p> : null}
          </div>
        </article>
      </section>

      <section className="card">
        <h3>Linked Patients and Disease</h3>
        <div className="list-scroll">
          {linkedPatients.length ? (
            linkedPatients.map((patient) => (
              <div key={patient.uid} className="list-item">
                <strong>{patient.name}</strong>
                <span>Condition: {patient.condition || "general"}</span>
                <span>Patient ID: {patient.patientCode || patient.uid}</span>
                <span>Device: {patient.deviceId || "not linked"}</span>
              </div>
            ))
          ) : (
            <p className="muted">No linked patients yet</p>
          )}
        </div>
      </section>

      <section className="grid two-col">
        <article className="card">
          <h3>Write Prescription</h3>
          <div className="form-grid">
            <select
              value={selectedPatientUid}
              onChange={(e) => setSelectedPatientUid(e.target.value)}
            >
              <option value="">Select patient</option>
              {linkedPatients.map((patient) => (
                <option key={patient.uid} value={patient.uid}>
                  {patient.name}
                </option>
              ))}
            </select>
            <textarea
              rows={4}
              placeholder="Prescription details..."
              value={prescription}
              onChange={(e) => setPrescription(e.target.value)}
            />
            <button onClick={writePrescription}>Save Prescription</button>
          </div>
        </article>

        <article className="card">
          <h3>Error Reports & Alerts</h3>
          <div className="list-scroll">
            {healthAlerts.map((alert) => (
              <div key={alert.id} className="list-item warning">
                <strong>{alert.patientName || alert.patientUid}</strong>
                <span>Condition: {alert.condition || "general"}</span>
                <span>Alert: {Array.isArray(alert.alerts) ? alert.alerts.join(", ") : "-"}</span>
                <span>
                  HR: {alert.vitals?.hr || 0}, SpO2: {alert.vitals?.spo2 || 0}, Battery: {alert.vitals?.battery || 0}%, Voltage: {alert.vitals?.voltage || 0}
                </span>
              </div>
            ))}
            {devices
              .filter((device) => ["occlusion", "empty", "deviation"].includes(device.errorType))
              .map((device) => (
                <div key={device.id} className="list-item warning">
                  <strong>{device.deviceId || device.id}</strong>
                  <span>Error: {device.errorType}</span>
                  <span>{device.errorMessage || "Flow deviation detected"}</span>
                </div>
              ))}
            {!devices.some((device) => device.errorType) ? (
              !healthAlerts.length ? <p className="muted">No critical errors reported</p> : null
            ) : null}
          </div>
        </article>
      </section>

      <ChartsPanel>
        <MiniLineChart title="Command Flow Trend" points={trendPoints} />
        <MiniBarChart title="Battery Status per Device" points={batteryPoints} color="#d9480f" />
      </ChartsPanel>
    </div>
  );
}
