import React, { useEffect, useState } from "react";
import { signOut } from "firebase/auth";
import { update } from "firebase/database";
import Login from "./Login";
import AdminDashboard from "./AdminDashboard";
import DoctorDashboard from "./DoctorDashboard";
import PatientDashboard from "./PatientDashboard";
import { auth, dbRef } from "./firebase";
import { logEvent } from "./dashboardUtils";
import { ensureDemoProfiles } from "./seedDemoData";
import "./styles.css";

function App() {
  const [user, setUser] = useState(null);

  useEffect(() => {
    ensureDemoProfiles().catch(() => {});
  }, []);

  const handleLogout = async () => {
    if (!user) return;

    if (user.sessionId) {
      await update(dbRef(`sessions/${user.uid}/${user.sessionId}`), {
        logoutAt: Date.now(),
      });
    }

    await logEvent({
      type: "logout",
      actorUid: user.uid,
      actorRole: user.role,
      message: `${user.name || user.email || "User"} logged out`,
      targetUid: user.uid,
    });

    await signOut(auth);
    setUser(null);
  };

  if (!user) return <Login setUser={setUser} />;

  if (user.role === "admin") {
    return <AdminDashboard user={user} onLogout={handleLogout} />;
  }

  if (user.role === "doctor") {
    return <DoctorDashboard user={user} onLogout={handleLogout} />;
  }

  if (user.role === "patient") {
    return <PatientDashboard user={user} onLogout={handleLogout} />;
  }

  return <Login setUser={setUser} />;
}

export default App;
