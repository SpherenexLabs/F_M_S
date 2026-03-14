import React, { useState } from "react";
import {
  createUserWithEmailAndPassword,
  fetchSignInMethodsForEmail,
  signInWithEmailAndPassword,
} from "firebase/auth";
import { push, set, get } from "firebase/database";
import { auth, dbRef } from "./firebase";
import { logEvent } from "./dashboardUtils";
import { DEMO_USERS } from "./seedDemoData";

const initialRegister = {
  name: "",
  email: "",
  password: "",
  role: "patient",
  specialty: "General Physician",
  condition: "general",
};

const CODE_ADMIN_EMAIL = "admin@gmail.com";
const CODE_ADMIN_PASSWORD = "admin@123";
const DEMO_LOGIN_PASSWORD = "demo123";

export default function Login({ setUser }) {
  const [selectedPortal, setSelectedPortal] = useState("");
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [registerForm, setRegisterForm] = useState(initialRegister);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const normalizeEmail = (value) => value.trim().toLowerCase();

  const completeLogin = async (uid, profile) => {
    const sessionRef = push(dbRef(`sessions/${uid}`));
    await set(sessionRef, {
      loginAt: Date.now(),
      role: profile.role,
      email: profile.email,
    });

    await upsertCredentialRecord({
      uid,
      email: profile.email,
      role: profile.role,
      source: "login",
    });

    await logEvent({
      type: "login",
      actorUid: uid,
      actorRole: profile.role,
      message: `${profile.name || profile.email} logged in`,
      targetUid: uid,
    });

    setUser({
      uid,
      role: profile.role,
      email: profile.email,
      name: profile.name,
      doctorCode: profile.doctorCode || null,
      patientCode: profile.patientCode || null,
      sessionId: sessionRef.key,
    });
  };

  const toFriendlyAuthError = (err) => {
    if (!err?.code) return err?.message || "Authentication failed";

    if (["auth/invalid-credential", "auth/wrong-password", "auth/invalid-login-credentials"].includes(err.code)) {
      return "Invalid email or password.";
    }

    if (err.code === "auth/user-not-found") {
      return "Account not found. Please register first.";
    }

    if (err.code === "auth/too-many-requests") {
      return "Too many attempts. Try again later or reset your password.";
    }

    return err.message || "Authentication failed";
  };

  const findAdminProfileByEmail = async (normalizedEmail) => {
    const usersSnapshot = await get(dbRef("users"));
    const users = usersSnapshot.val() || {};

    return Object.values(users).find(
      (entry) =>
        entry?.role === "admin" &&
        String(entry?.email || "").trim().toLowerCase() === normalizedEmail,
    );
  };

  const findUserProfileByEmail = async (normalizedEmail) => {
    const usersSnapshot = await get(dbRef("users"));
    const users = usersSnapshot.val() || {};

    return Object.values(users).find(
      (entry) => String(entry?.email || "").trim().toLowerCase() === normalizedEmail,
    );
  };

  const upsertCredentialRecord = async ({ uid, email: userEmail, role, source }) => {
    const credentialRef = dbRef(`credentials/${uid}`);
    const existingSnapshot = await get(credentialRef);
    const existing = existingSnapshot.val() || {};

    await set(credentialRef, {
      uid,
      email: normalizeEmail(userEmail || ""),
      role: role || "unknown",
      source,
      passwordStored: false,
      authType: uid === "admin-local" ? "code-admin" : "firebase-auth",
      createdAt: existing.createdAt || Date.now(),
      updatedAt: Date.now(),
      registeredAt: source === "register" ? Date.now() : existing.registeredAt || null,
      lastLoginAt: source === "login" ? Date.now() : existing.lastLoginAt || null,
    });
  };

  const storeRegistrationRecord = async ({ uid, email: userEmail, role, name }) => {
    await set(dbRef(`registrations/${uid}`), {
      uid,
      email: normalizeEmail(userEmail || ""),
      role,
      name: name || "",
      passwordStored: false,
      createdAt: Date.now(),
    });
  };

  const hasAuthAccountForEmail = async (normalizedEmail) => {
    const methods = await fetchSignInMethodsForEmail(auth, normalizedEmail);
    return Array.isArray(methods) && methods.length > 0;
  };

  const loginWithCodeAdmin = async (normalizedEmail, password) => {
    const isCodeAdmin =
      selectedPortal === "admin" &&
      normalizedEmail === CODE_ADMIN_EMAIL &&
      password === CODE_ADMIN_PASSWORD;

    if (!isCodeAdmin) return false;

    const existingAdminProfile = await findAdminProfileByEmail(normalizedEmail);
    const uid = existingAdminProfile?.uid || "admin-local";

    const adminProfile = {
      ...existingAdminProfile,
      uid,
      name: existingAdminProfile?.name || "Admin",
      email: normalizedEmail,
      role: "admin",
      updatedAt: Date.now(),
      createdAt: existingAdminProfile?.createdAt || Date.now(),
    };

    await set(dbRef(`users/${uid}`), adminProfile);
    await upsertCredentialRecord({
      uid,
      email: normalizedEmail,
      role: "admin",
      source: "code_admin_login",
    });
    await completeLogin(uid, adminProfile);
    return true;
  };

  const loginWithDemoProfile = async (normalizedEmail, password) => {
    if (password !== DEMO_LOGIN_PASSWORD) return false;

    const demoProfile = DEMO_USERS.find(
      (entry) => normalizeEmail(entry.email) === normalizedEmail,
    );

    if (!demoProfile) return false;

    if (selectedPortal && demoProfile.role !== selectedPortal) {
      setError(`This demo account is not a ${selectedPortal} account.`);
      return true;
    }

    await set(dbRef(`users/${demoProfile.uid}`), {
      ...demoProfile,
      updatedAt: Date.now(),
    });

    await upsertCredentialRecord({
      uid: demoProfile.uid,
      email: demoProfile.email,
      role: demoProfile.role,
      source: "demo_login",
    });

    await completeLogin(demoProfile.uid, demoProfile);
    return true;
  };

  const login = async () => {
    const normalizedEmail = normalizeEmail(email);

    if (!normalizedEmail || !pass) {
      setError("Enter both email and password.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const loggedInWithCode = await loginWithCodeAdmin(normalizedEmail, pass);
      if (loggedInWithCode) {
        setError("");
        return;
      }

      const loggedInWithDemo = await loginWithDemoProfile(normalizedEmail, pass);
      if (loggedInWithDemo) {
        setError("");
        return;
      }

      const userCredential = await signInWithEmailAndPassword(auth, normalizedEmail, pass);
      const uid = userCredential.user.uid;
      const profileSnap = await get(dbRef(`users/${uid}`));
      let profile = profileSnap.val();

      if (!profile) {
        const matchedByEmail = await findUserProfileByEmail(normalizedEmail);

        if (matchedByEmail) {
          // Repair UID mismatch: keep same user data but mirror it at the authenticated UID path.
          profile = {
            ...matchedByEmail,
            uid,
            email: normalizedEmail,
            repairedAt: Date.now(),
          };

          await set(dbRef(`users/${uid}`), profile);
        }
      }

      if (!profile) {
        throw new Error("Profile not found in database. Please contact admin.");
      }

      if (selectedPortal && profile.role !== selectedPortal) {
        throw new Error(`This account is not a ${selectedPortal} account.`);
      }

      await completeLogin(uid, profile);
    } catch (err) {
      const isDefaultAdmin =
        selectedPortal === "admin" &&
        normalizedEmail === "admin@gmail.com" &&
        pass === "admin@123";

      const canBootstrapAdmin =
        isDefaultAdmin &&
        [
          "auth/invalid-credential",
          "auth/user-not-found",
          "auth/invalid-login-credentials",
        ].includes(err.code);

      if (canBootstrapAdmin) {
        try {
          const existingAdminProfile = await findAdminProfileByEmail(normalizedEmail);
          const authAccountExists = await hasAuthAccountForEmail(normalizedEmail);

          if (authAccountExists) {
            setError("Admin account already exists. Please login with the correct password.");
            return;
          }

          const created = await createUserWithEmailAndPassword(auth, normalizedEmail, pass);
          const uid = created.user.uid;

          const adminProfile = existingAdminProfile
            ? {
                ...existingAdminProfile,
                uid,
                email: normalizedEmail,
                role: "admin",
                repairedAt: Date.now(),
              }
            : {
                uid,
                name: "Admin",
                email: normalizedEmail,
                role: "admin",
                createdAt: Date.now(),
              };

          await set(dbRef(`users/${uid}`), adminProfile);

          await logEvent({
            type: "registration",
            actorUid: uid,
            actorRole: "admin",
            message: "Default admin account created",
            targetUid: uid,
          });

          await completeLogin(uid, adminProfile);
          setError("");
        } catch (bootstrapError) {
          if (bootstrapError.code === "auth/email-already-in-use") {
            setError("Admin account already exists. Please login with the correct password.");
          } else {
            setError(bootstrapError.message || "Admin bootstrap failed");
          }
        }
      } else {
        setError(toFriendlyAuthError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const register = async () => {
    if (selectedPortal === "admin") {
      setError("Admin account is created manually in Firebase users path.");
      return;
    }

    const normalizedEmail = normalizeEmail(registerForm.email);
    const targetRole = selectedPortal || registerForm.role;
    const isDoctor = targetRole === "doctor";

    if (!registerForm.name.trim() || !normalizedEmail || !registerForm.password) {
      setError("Name, email, and password are required.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const authAccountExists = await hasAuthAccountForEmail(normalizedEmail);

      if (authAccountExists) {
        const signInResult = await signInWithEmailAndPassword(
          auth,
          normalizedEmail,
          registerForm.password,
        );
        const uid = signInResult.user.uid;
        const doctorCode = isDoctor ? `DOC-${uid.slice(0, 6).toUpperCase()}` : null;
        const patientCode = !isDoctor ? `PAT-${uid.slice(0, 6).toUpperCase()}` : null;

        const existingProfileSnapshot = await get(dbRef(`users/${uid}`));
        const existingProfile = existingProfileSnapshot.val() || {};

        if (existingProfile.role && existingProfile.role !== targetRole) {
          setError(`This email is already registered as ${existingProfile.role}. Use that portal.`);
          return;
        }

        const syncedProfile = {
          uid,
          name: registerForm.name || existingProfile.name || "User",
          email: normalizedEmail,
          role: targetRole,
          specialty: isDoctor
            ? registerForm.specialty || existingProfile.specialty || "General Physician"
            : null,
          condition: isDoctor
            ? null
            : registerForm.condition || existingProfile.condition || "general",
          doctorCode,
          patientCode,
          createdAt: existingProfile.createdAt || Date.now(),
          updatedAt: Date.now(),
        };

        await set(dbRef(`users/${uid}`), syncedProfile);

        await upsertCredentialRecord({
          uid,
          email: normalizedEmail,
          role: targetRole,
          source: "register_sync",
        });

        await storeRegistrationRecord({
          uid,
          email: normalizedEmail,
          role: targetRole,
          name: syncedProfile.name,
        });

        await logEvent({
          type: "registration_sync",
          actorUid: uid,
          actorRole: targetRole,
          message: `${syncedProfile.name} profile synced as ${targetRole}`,
          targetUid: uid,
        });

        await completeLogin(uid, syncedProfile);
        setIsRegisterMode(false);
        setRegisterForm(initialRegister);
        setError("");
        return;
      }

      const credential = await createUserWithEmailAndPassword(
        auth,
        normalizedEmail,
        registerForm.password,
      );

      const uid = credential.user.uid;
      const doctorCode = isDoctor ? `DOC-${uid.slice(0, 6).toUpperCase()}` : null;
      const patientCode = !isDoctor ? `PAT-${uid.slice(0, 6).toUpperCase()}` : null;

      await set(dbRef(`users/${uid}`), {
        uid,
        name: registerForm.name,
        email: normalizedEmail,
        role: targetRole,
        specialty: isDoctor ? registerForm.specialty : null,
        condition: isDoctor ? null : registerForm.condition,
        doctorCode,
        patientCode,
        createdAt: Date.now(),
      });

      await upsertCredentialRecord({
        uid,
        email: normalizedEmail,
        role: targetRole,
        source: "register",
      });

      await storeRegistrationRecord({
        uid,
        email: normalizedEmail,
        role: targetRole,
        name: registerForm.name,
      });

      await logEvent({
        type: "registration",
        actorUid: uid,
        actorRole: targetRole,
        message: `${registerForm.name} registered as ${targetRole}`,
        targetUid: uid,
      });

      setIsRegisterMode(false);
      setEmail(normalizedEmail);
      setPass(registerForm.password);
      setRegisterForm(initialRegister);
    } catch (err) {
      setError(toFriendlyAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1>IoT Smart Syringe Infusion Pump</h1>
        <p className="muted">Health monitoring dashboard with patient, doctor and admin views</p>

        {!selectedPortal ? (
          <div className="role-cards">
            <button
              type="button"
              className="role-card role-admin"
              onClick={() => {
                setSelectedPortal("admin");
                setIsRegisterMode(false);
              }}
            >
              <strong>Admin</strong>
              <span>Manage all users, devices, and logs</span>
            </button>

            <button
              type="button"
              className="role-card role-doctor"
              onClick={() => {
                setSelectedPortal("doctor");
                setIsRegisterMode(false);
                setRegisterForm((prev) => ({ ...prev, role: "doctor" }));
              }}
            >
              <strong>Doctor</strong>
              <span>Monitor patients and control infusion</span>
            </button>

            <button
              type="button"
              className="role-card role-user"
              onClick={() => {
                setSelectedPortal("patient");
                setIsRegisterMode(false);
                setRegisterForm((prev) => ({ ...prev, role: "patient" }));
              }}
            >
              <strong>User</strong>
              <span>Book doctors and view infusion status</span>
            </button>
          </div>
        ) : null}

        {selectedPortal ? (
          <div className="portal-head">
            <p>
              Selected portal: <strong>{selectedPortal.toUpperCase()}</strong>
            </p>
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setSelectedPortal("");
                setIsRegisterMode(false);
                setError("");
              }}
            >
              Change Role Card
            </button>
          </div>
        ) : null}

        {selectedPortal ? (
          <div className="toggle-row">
            <button
              type="button"
              className={!isRegisterMode ? "active" : ""}
              onClick={() => {
                setIsRegisterMode(false);
                setError("");
              }}
            >
              Login
            </button>
            <button
              type="button"
              className={isRegisterMode ? "active" : ""}
              onClick={() => {
                if (selectedPortal === "admin") {
                  setError("Admin registration is disabled. Please login with an existing admin account.");
                  setIsRegisterMode(false);
                  return;
                }

                setError("");
                setIsRegisterMode(true);
              }}
              disabled={selectedPortal === "admin"}
            >
              Register
            </button>
          </div>
        ) : null}

        {selectedPortal && !isRegisterMode ? (
          <div className="form-grid">
            <input
              placeholder="Email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError("");
              }}
            />
            <input
              placeholder="Password"
              type="password"
              value={pass}
              onChange={(e) => {
                setPass(e.target.value);
                setError("");
              }}
            />
            <button disabled={loading} onClick={login}>
              {loading ? "Logging in..." : "Login"}
            </button>
            {selectedPortal === "admin" ? (
              <p className="muted tiny">Admin code login: admin@gmail.com / admin@123</p>
            ) : null}
            {selectedPortal === "doctor" || selectedPortal === "patient" ? (
              <p className="muted tiny">Demo login password for seeded users: demo123</p>
            ) : null}
          </div>
        ) : null}

        {selectedPortal && isRegisterMode ? (
          <div className="form-grid">
            <input
              placeholder="Full Name"
              value={registerForm.name}
              onChange={(e) => {
                setRegisterForm((prev) => ({ ...prev, name: e.target.value }));
                setError("");
              }}
            />
            <input
              placeholder="Email"
              value={registerForm.email}
              onChange={(e) => {
                setRegisterForm((prev) => ({ ...prev, email: e.target.value }));
                setError("");
              }}
            />
            <input
              placeholder="Password"
              type="password"
              value={registerForm.password}
              onChange={(e) => {
                setRegisterForm((prev) => ({ ...prev, password: e.target.value }));
                setError("");
              }}
            />
            <input
              value={(selectedPortal || registerForm.role).toUpperCase()}
              readOnly
              disabled
            />

            {(selectedPortal || registerForm.role) === "doctor" ? (
              <input
                placeholder="Specialty"
                value={registerForm.specialty}
                onChange={(e) =>
                  setRegisterForm((prev) => ({ ...prev, specialty: e.target.value }))
                }
              />
            ) : (
              <input
                placeholder="Condition (ex: dehydration, pain, diabetes)"
                value={registerForm.condition}
                onChange={(e) =>
                  setRegisterForm((prev) => ({ ...prev, condition: e.target.value }))
                }
              />
            )}

            <button disabled={loading} onClick={register}>
              {loading ? "Creating account..." : "Create Account"}
            </button>
          </div>
        ) : null}

        {error ? <p className="error-text">{error}</p> : null}
        {/* <p className="muted tiny">Admin must exist in Firebase Authentication and in users path with role = admin.</p> */}
      </div>
    </div>
  );
}
