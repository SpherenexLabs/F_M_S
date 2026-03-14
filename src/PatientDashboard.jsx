import React, { useEffect, useMemo, useRef, useState } from "react";
import { onValue, push, set, update } from "firebase/database";
import { dbRef } from "./firebase";
import ChartsPanel, { MiniBarChart, MiniLineChart } from "./Charts";
import {
  FAKE_DOCTORS,
  FLOW_OPTION_TO_ML,
  formatDateTime,
  getDosageRecommendation,
  getHealthTips,
  logEvent,
  toArray,
} from "./dashboardUtils";

export default function PatientDashboard({ user, onLogout }) {
  const [profile, setProfile] = useState(null);
  const [doctors, setDoctors] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [prescriptions, setPrescriptions] = useState([]);
  const [logs, setLogs] = useState([]);
  const [device, setDevice] = useState(null);
  const [liveTelemetry, setLiveTelemetry] = useState(null);
  const [selectedDoctor, setSelectedDoctor] = useState("");
  const [reason, setReason] = useState("Routine follow-up");
  const [condition, setCondition] = useState("general");
  const lastAlertSignatureRef = useRef("");

  useEffect(() => {
    const unsubProfile = onValue(dbRef(`users/${user.uid}`), (snapshot) => {
      const data = snapshot.val();
      setProfile(data);
      if (data?.condition) setCondition(data.condition);
    });

    const unsubDoctors = onValue(dbRef("users"), (snapshot) => {
      const rows = toArray(snapshot.val()).filter((entry) => entry.role === "doctor");
      setDoctors(rows);
    });

    const unsubAppointments = onValue(dbRef("appointments"), (snapshot) => {
      const rows = toArray(snapshot.val()).filter((entry) => entry.patientUid === user.uid);
      setAppointments(rows);
    });

    const unsubPrescriptions = onValue(dbRef(`prescriptions/${user.uid}`), (snapshot) => {
      const rows = toArray(snapshot.val()).sort(
        (a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0),
      );
      setPrescriptions(rows);
    });

    const unsubLogs = onValue(dbRef("activityLogs"), (snapshot) => {
      const rows = toArray(snapshot.val())
        .filter((entry) => entry.targetUid === user.uid || entry.actorUid === user.uid)
        .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
      setLogs(rows.slice(0, 120));
    });

    return () => {
      unsubProfile();
      unsubDoctors();
      unsubAppointments();
      unsubPrescriptions();
      unsubLogs();
    };
  }, [user.uid]);

  useEffect(() => {
    if (!profile?.deviceId) return undefined;
    const unsubDevice = onValue(dbRef(`devices/${profile.deviceId}`), (snapshot) => {
      setDevice(snapshot.val());
    });
    return () => unsubDevice();
  }, [profile?.deviceId]);

  useEffect(() => {
    const unsubTelemetry = onValue(dbRef(), (snapshot) => {
      const root = snapshot.val() || {};

      setLiveTelemetry({
        battery: Number(root.Battery ?? root.battery ?? 0),
        hr: Number(root.HR ?? root.hr ?? 0),
        spo2: Number(root.Spo2 ?? root.spo2 ?? 0),
        voltage: Number(root.Voltage ?? root.voltage ?? 0),
      });
    });

    return () => unsubTelemetry();
  }, []);

  const mergedVitals = useMemo(
    () => ({
      hr: Number(liveTelemetry?.hr || device?.vitals?.hr || 0),
      spo2: Number(liveTelemetry?.spo2 || device?.vitals?.spo2 || 0),
      battery: Number(liveTelemetry?.battery || device?.battery || 0),
      voltage: Number(liveTelemetry?.voltage || device?.voltage || 0),
    }),
    [device?.battery, device?.vitals?.hr, device?.vitals?.spo2, device?.voltage, liveTelemetry?.battery, liveTelemetry?.hr, liveTelemetry?.spo2, liveTelemetry?.voltage],
  );

  useEffect(() => {
    if (!user?.uid) return;

    const activeAlerts = [];

    if (mergedVitals.hr >= 100) activeAlerts.push("High heart rate");
    if (mergedVitals.spo2 > 0 && mergedVitals.spo2 <= 94) activeAlerts.push("Low SpO2");

    const signature = `${activeAlerts.join("|")}|${mergedVitals.hr}|${mergedVitals.spo2}|${condition}`;

    if (!activeAlerts.length) {
      lastAlertSignatureRef.current = "";
      set(dbRef(`realTimeHealthAlerts/${user.uid}`), null).catch(() => {});
      return;
    }

    if (signature === lastAlertSignatureRef.current) return;
    lastAlertSignatureRef.current = signature;

    const alertPayload = {
      patientUid: user.uid,
      patientName: profile?.name || user.name || "Patient",
      doctorUid: profile?.doctorUid || null,
      doctorName: profile?.doctorName || null,
      condition: condition || profile?.condition || "general",
      alerts: activeAlerts,
      vitals: {
        hr: mergedVitals.hr,
        spo2: mergedVitals.spo2,
      },
      createdAt: Date.now(),
    };

    set(dbRef(`realTimeHealthAlerts/${user.uid}`), alertPayload).catch(() => {});
    update(dbRef(`users/${user.uid}`), {
      latestHealthAlert: {
        alerts: activeAlerts,
        at: Date.now(),
      },
    }).catch(() => {});

    logEvent({
      type: "health_alert",
      actorUid: user.uid,
      actorRole: "patient",
      targetUid: profile?.doctorUid || user.uid,
      message: `Health alert: ${activeAlerts.join(", ")}`,
    }).catch(() => {});
  }, [condition, mergedVitals.hr, mergedVitals.spo2, profile?.condition, profile?.doctorName, profile?.doctorUid, profile?.name, user?.name, user?.uid]);

  const recommendation = useMemo(
    () => getDosageRecommendation(condition, mergedVitals),
    [condition, mergedVitals],
  );

  const healthTips = useMemo(() => getHealthTips(condition), [condition]);

  const combinedDoctors = useMemo(
    () => [...FAKE_DOCTORS, ...doctors.map((doctor) => ({
      name: doctor.name,
      specialty: doctor.specialty || "General Physician",
      doctorCode: doctor.doctorCode || doctor.uid,
      uid: doctor.uid,
    }))],
    [doctors],
  );

  const dosageHistory = (device?.dosageHistory ? toArray(device.dosageHistory) : []).map((entry) => ({
    label: formatDateTime(entry.at),
    value: Number(entry.flowRateMl || 0),
  }));

  const vitalsPoints = [
    { label: "HR", value: mergedVitals.hr },
    { label: "SpO2", value: mergedVitals.spo2 },
  ];

  const alertPoints = [
    {
      label: "alerts",
      value: Number((device?.alerts && Object.keys(device.alerts).length) || 0),
    },
  ];

  const bookDoctor = async () => {
    if (!selectedDoctor) return;

    const doctorInfo = doctors.find((doctor) => doctor.uid === selectedDoctor);
    const appointmentRef = push(dbRef("appointments"));

    await set(appointmentRef, {
      doctorUid: selectedDoctor,
      doctorName: doctorInfo?.name || "Doctor",
      patientUid: user.uid,
      patientName: profile?.name || user.name,
      condition,
      reason,
      status: "pending",
      createdAt: Date.now(),
    });

    await update(dbRef(`users/${user.uid}`), {
      doctorUid: selectedDoctor,
      doctorName: doctorInfo?.name || "Doctor",
    });

    await logEvent({
      type: "appointment_booked",
      actorUid: user.uid,
      actorRole: "patient",
      targetUid: selectedDoctor,
      message: `${profile?.name || user.name} booked ${doctorInfo?.name || "doctor"}`,
    });

    setReason("Routine follow-up");
  };

  const saveCondition = async () => {
    await update(dbRef(`users/${user.uid}`), { condition });
    await logEvent({
      type: "condition_update",
      actorUid: user.uid,
      actorRole: "patient",
      targetUid: user.uid,
      message: `Condition changed to ${condition}`,
    });
  };

  return (
    <div className="page-shell">
      <header className="topbar">
        <div>
          <h2>Patient Dashboard</h2>
          <p className="muted">
            {profile?.name || user.name} ({profile?.patientCode || "No Patient ID"})
          </p>
        </div>
        <button onClick={onLogout}>Logout</button>
      </header>

      <section className="grid two-col">
        <article className="card">
          <h3>My Infusion Status</h3>
          <p>Status: {device?.status || "No device linked"}</p>
          <p>Flow: {device?.flowRateMl || 0} ml</p>
          <p>Timer: {device?.timerMinutes || 0} minute(s)</p>
          <p>Battery: {mergedVitals.battery || 0}%</p>
          <p>HR: {mergedVitals.hr || 0}</p>
          <p>SpO2: {mergedVitals.spo2 || 0}</p>
          <p>Voltage: {mergedVitals.voltage || 0}</p>
          <p>Planned Stop: {formatDateTime(device?.plannedStopAt)}</p>
        </article>

        <article className="card">
          <h3>Condition and Real-Time Recommendation</h3>
          <div className="inline-form">
            <input
              value={condition}
              onChange={(e) => setCondition(e.target.value)}
              placeholder="Condition"
            />
            <button onClick={saveCondition}>Save</button>
          </div>
          <p>
            Suggested dose: Option {recommendation.option} = {recommendation.flowRateMl} ml for {recommendation.duration} min
          </p>
          <p className="muted">Reason: {recommendation.reason}</p>
        </article>
      </section>

      <section className="grid two-col">
        <article className="card">
          <h3>Book Doctor</h3>
          <div className="form-grid">
            <select
              value={selectedDoctor}
              onChange={(e) => setSelectedDoctor(e.target.value)}
            >
              <option value="">Choose doctor</option>
              {doctors.map((doctor) => (
                <option key={doctor.uid} value={doctor.uid}>
                  {doctor.name} - {doctor.specialty || "General"} ({doctor.doctorCode || doctor.uid})
                </option>
              ))}
            </select>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason"
            />
            <button onClick={bookDoctor}>Book Appointment</button>
          </div>
        </article>

        <article className="card">
          <h3>Doctors Directory</h3>
          <div className="list-scroll">
            {combinedDoctors.map((doctor, index) => (
              <div key={`${doctor.doctorCode}-${index}`} className="list-item">
                <strong>{doctor.name}</strong>
                <span>{doctor.specialty}</span>
                <span>ID: {doctor.doctorCode}</span>
              </div>
            ))}
          </div>
        </article>
      </section>

      <ChartsPanel>
        <MiniLineChart title="Dosage History Trend" points={dosageHistory.slice(-10)} stroke="#5f3dc4" />
        <MiniBarChart title="Current Vitals" points={vitalsPoints} color="#0b7285" />
        <MiniBarChart title="Alert Count" points={alertPoints} color="#c92a2a" />
      </ChartsPanel>

      <section className="grid two-col">
        <article className="card">
          <h3>Doctor Comments & Prescriptions</h3>
          <div className="list-scroll">
            {prescriptions.length ? (
              prescriptions.map((item) => (
                <div key={item.id} className="list-item">
                  <strong>{item.doctorName}</strong>
                  <span>{item.note}</span>
                  <span>{formatDateTime(item.createdAt)}</span>
                </div>
              ))
            ) : (
              <p className="muted">No prescriptions yet</p>
            )}
          </div>
        </article>

        <article className="card">
          <h3>Health Tips</h3>
          <ul>
            {healthTips.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </article>
      </section>

      <section className="card">
        <h3>My Access and Activity Logs</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Type</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.slice(0, 20).map((entry) => (
                <tr key={entry.id}>
                  <td>{formatDateTime(entry.timestamp)}</td>
                  <td>{entry.type}</td>
                  <td>{entry.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3>Appointments</h3>
        <div className="list-scroll">
          {appointments.length ? (
            appointments.map((appointment) => (
              <div key={appointment.id} className="list-item">
                <strong>{appointment.doctorName}</strong>
                <span>{appointment.reason}</span>
                <span>Status: {appointment.status || "pending"}</span>
              </div>
            ))
          ) : (
            <p className="muted">No appointments booked yet</p>
          )}
        </div>
      </section>

      {/* <section className="card">
        <h3>Option Mapping</h3>
        <p>
          Option 1 = {FLOW_OPTION_TO_ML[1]}ml, Option 2 = {FLOW_OPTION_TO_ML[2]}ml, Option 3 = {FLOW_OPTION_TO_ML[3]}ml,
          Option 4 = {FLOW_OPTION_TO_ML[4]}ml.
        </p>
      </section> */}
    </div>
  );
}
