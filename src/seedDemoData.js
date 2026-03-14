import { get, set } from "firebase/database";
import { dbRef } from "./firebase";

export const DEMO_USERS = [
  {
    uid: "demo-doctor-1",
    name: "Dr. Arjun Patel",
    email: "doctor.demo1@iot.local",
    role: "doctor",
    specialty: "Cardiologist",
    doctorCode: "DOC-DEMO01",
    createdAt: 1710000000001,
  },
  {
    uid: "demo-doctor-2",
    name: "Dr. Nisha Rao",
    email: "doctor.demo2@iot.local",
    role: "doctor",
    specialty: "General Physician",
    doctorCode: "DOC-DEMO02",
    createdAt: 1710000000002,
  },
  {
    uid: "demo-doctor-3",
    name: "Dr. Darshan",
    email: "darshan@gmail.com",
    role: "doctor",
    specialty: "Emergency Medicine",
    doctorCode: "DOC-DEMO03",
    createdAt: 1710000000003,
  },
  {
    uid: "demo-patient-1",
    name: "Rahul Verma",
    email: "patient.demo1@iot.local",
    role: "patient",
    condition: "dehydration",
    doctorUid: "demo-doctor-1",
    doctorName: "Dr. Arjun Patel",
    patientCode: "PAT-DEMO01",
    createdAt: 1710000001001,
  },
  {
    uid: "demo-patient-2",
    name: "Priya Nair",
    email: "patient.demo2@iot.local",
    role: "patient",
    condition: "pain",
    doctorUid: "demo-doctor-2",
    doctorName: "Dr. Nisha Rao",
    patientCode: "PAT-DEMO02",
    createdAt: 1710000001002,
  },
  {
    uid: "demo-patient-3",
    name: "Kiran Das",
    email: "patient.demo3@iot.local",
    role: "patient",
    condition: "general",
    doctorUid: "demo-doctor-1",
    doctorName: "Dr. Arjun Patel",
    patientCode: "PAT-DEMO03",
    createdAt: 1710000001003,
  },
];

export const ensureDemoProfiles = async () => {
  const usersSnapshot = await get(dbRef("users"));
  const users = usersSnapshot.val() || {};

  for (const profile of DEMO_USERS) {
    if (!users[profile.uid]) {
      await set(dbRef(`users/${profile.uid}`), profile);
    }

    const credentialSnapshot = await get(dbRef(`credentials/${profile.uid}`));
    const credential = credentialSnapshot.val() || {};

    await set(dbRef(`credentials/${profile.uid}`), {
      uid: profile.uid,
      email: profile.email,
      role: profile.role,
      source: "seed_demo",
      passwordStored: false,
      authType: "demo-profile",
      createdAt: credential.createdAt || Date.now(),
      updatedAt: Date.now(),
      lastLoginAt: credential.lastLoginAt || null,
    });
  }
};
