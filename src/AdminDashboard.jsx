import React, { useEffect, useMemo, useState } from "react";
import { onValue } from "firebase/database";
import { dbRef } from "./firebase";
import ChartsPanel, { MiniBarChart, MiniLineChart } from "./Charts";
import { formatDateTime, toArray } from "./dashboardUtils";

export default function AdminDashboard({ user, onLogout }) {
  const [users, setUsers] = useState([]);
  const [devices, setDevices] = useState([]);
  const [logs, setLogs] = useState([]);
  const [sessions, setSessions] = useState([]);

  useEffect(() => {
    const unsubUsers = onValue(dbRef("users"), (snapshot) => {
      setUsers(toArray(snapshot.val()));
    });

    const unsubDevices = onValue(dbRef("devices"), (snapshot) => {
      setDevices(toArray(snapshot.val()));
    });

    const unsubLogs = onValue(dbRef("activityLogs"), (snapshot) => {
      const rows = toArray(snapshot.val()).sort(
        (a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0),
      );
      setLogs(rows.slice(0, 180));
    });

    const unsubSessions = onValue(dbRef("sessions"), (snapshot) => {
      const all = snapshot.val() || {};
      const flattened = Object.entries(all).flatMap(([uid, entries]) =>
        toArray(entries).map((item) => ({ ...item, uid })),
      );
      setSessions(flattened.sort((a, b) => Number(b.loginAt || 0) - Number(a.loginAt || 0)));
    });

    return () => {
      unsubUsers();
      unsubDevices();
      unsubLogs();
      unsubSessions();
    };
  }, []);

  const stats = useMemo(() => {
    const doctors = users.filter((entry) => entry.role === "doctor").length;
    const patients = users.filter((entry) => entry.role === "patient").length;
    const admins = users.filter((entry) => entry.role === "admin").length;
    const activeDevices = devices.filter(
      (entry) => String(entry.status || "").toLowerCase() === "running",
    ).length;

    return {
      doctors,
      patients,
      admins,
      users: users.length,
      devices: devices.length,
      activeDevices,
    };
  }, [devices, users]);

  const roleGraph = [
    { label: "admins", value: stats.admins },
    { label: "doctors", value: stats.doctors },
    { label: "patients", value: stats.patients },
  ];

  const eventGraph = [
    {
      label: "commands",
      value: logs.filter((entry) => entry.type === "command").length,
    },
    {
      label: "logins",
      value: logs.filter((entry) => entry.type === "login").length,
    },
    {
      label: "alerts",
      value: logs.filter((entry) => String(entry.type).includes("alert")).length,
    },
    {
      label: "prescriptions",
      value: logs.filter((entry) => entry.type === "prescription").length,
    },
  ];

  const combinedGraph = [
    { label: "users", value: stats.users },
    { label: "devices", value: stats.devices },
    { label: "active", value: stats.activeDevices },
    { label: "sessions", value: sessions.length },
  ];

  const biosensorTrend = devices.slice(0, 8).map((device) => ({
    label: device.deviceId || device.id,
    value: Number(device.vitals?.hr || 0),
  }));

  return (
    <div className="page-shell">
      <header className="topbar">
        <div>
          <h2>Admin Dashboard</h2>
          <p className="muted">Organization control panel - {user.name || user.email}</p>
        </div>
        <button onClick={onLogout}>Logout</button>
      </header>

      <section className="stats-grid">
        <article className="card stat-card">
          <h3>Total Users</h3>
          <p>{stats.users}</p>
        </article>
        <article className="card stat-card">
          <h3>Total Doctors</h3>
          <p>{stats.doctors}</p>
        </article>
        <article className="card stat-card">
          <h3>Total Patients</h3>
          <p>{stats.patients}</p>
        </article>
        <article className="card stat-card">
          <h3>Devices / Active</h3>
          <p>
            {stats.devices} / {stats.activeDevices}
          </p>
        </article>
      </section>

      <ChartsPanel>
        <MiniBarChart title="Users by Role (Individual)" points={roleGraph} color="#1971c2" />
        <MiniBarChart title="Event Distribution (Individual)" points={eventGraph} color="#2b8a3e" />
        <MiniLineChart title="Combined Trends" points={combinedGraph} stroke="#c92a2a" />
        <MiniLineChart title="Biosensor HR Trend" points={biosensorTrend} stroke="#5f3dc4" />
      </ChartsPanel>

      <section className="grid two-col">
        <article className="card">
          <h3>All Users and Doctors</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>ID</th>
                  <th>Linked Doctor</th>
                </tr>
              </thead>
              <tbody>
                {users.map((entry) => (
                  <tr key={entry.uid}>
                    <td>{entry.name || "-"}</td>
                    <td>{entry.email || "-"}</td>
                    <td>{entry.role || "-"}</td>
                    <td>{entry.doctorCode || entry.patientCode || entry.uid}</td>
                    <td>{entry.doctorName || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>

        <article className="card">
          <h3>Device Monitoring</h3>
          <div className="list-scroll">
            {devices.map((device) => (
              <div key={device.id} className="list-item">
                <strong>{device.deviceId || device.id}</strong>
                <span>Patient: {device.patientUid || "-"}</span>
                <span>Status: {device.status || "unknown"}</span>
                <span>Flow: {device.flowRateMl || 0} ml</span>
                <span>HR: {device.vitals?.hr || "-"}</span>
                <span>SpO2: {device.vitals?.spo2 || "-"}</span>
              </div>
            ))}
          </div>
        </article>
      </section>

      <section className="card">
        <h3>Auto Logging & Access Trail</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Login</th>
                <th>Logout</th>
                <th>UID</th>
                <th>Role</th>
                <th>Email</th>
              </tr>
            </thead>
            <tbody>
              {sessions.slice(0, 20).map((entry) => (
                <tr key={entry.id}>
                  <td>{formatDateTime(entry.loginAt)}</td>
                  <td>{formatDateTime(entry.logoutAt)}</td>
                  <td>{entry.uid}</td>
                  <td>{entry.role || "-"}</td>
                  <td>{entry.email || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3>All Events</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Type</th>
                <th>Message</th>
                <th>Actor</th>
                <th>Target</th>
              </tr>
            </thead>
            <tbody>
              {logs.slice(0, 30).map((entry) => (
                <tr key={entry.id}>
                  <td>{formatDateTime(entry.timestamp)}</td>
                  <td>{entry.type}</td>
                  <td>{entry.message}</td>
                  <td>{entry.actorUid || "-"}</td>
                  <td>{entry.targetUid || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
