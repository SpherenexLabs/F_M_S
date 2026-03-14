import { push, ref, serverTimestamp, set } from "firebase/database";
import { db, dbPath } from "./firebase";

export const FLOW_OPTION_TO_ML = {
  1: 10,
  2: 20,
  3: 30,
  4: 40,
};

export const TIMER_OPTIONS_MIN = [5, 10, 15];

export const FAKE_DOCTORS = [
  {
    name: "Dr. Asha Menon",
    specialty: "Cardiologist",
    doctorCode: "DOC-FAKE-101",
  },
  {
    name: "Dr. Rahul Nair",
    specialty: "Endocrinologist",
    doctorCode: "DOC-FAKE-102",
  },
  {
    name: "Dr. Meera Das",
    specialty: "Neurologist",
    doctorCode: "DOC-FAKE-103",
  },
  {
    name: "Dr. Vivek Shah",
    specialty: "General Physician",
    doctorCode: "DOC-FAKE-104",
  },
];

export const toArray = (value) => {
  if (!value) return [];
  return Object.entries(value).map(([id, data]) => ({ id, ...data }));
};

export const formatDateTime = (value) => {
  if (!value) return "-";
  const timestamp = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(timestamp)) return "-";
  return new Date(timestamp).toLocaleString();
};

export const getDosageRecommendation = (condition, vitals = {}) => {
  const cond = String(condition || "general").toLowerCase();
  const hr = Number(vitals.hr || 72);
  const spo2 = Number(vitals.spo2 || 98);

  let option = 2;
  let duration = 3;
  let reason = "Balanced maintenance mode";

  if (cond.includes("pain") || cond.includes("post-op")) {
    option = hr > 100 ? 2 : 3;
    duration = 3;
    reason = "Pain support with conservative safety checks";
  }

  if (cond.includes("dehydration") || cond.includes("weakness")) {
    option = 3;
    duration = 5;
    reason = "Hydration-focused dosage pattern";
  }

  if (spo2 < 94 || hr > 115) {
    option = 1;
    duration = 2;
    reason = "Critical vitals detected, lower and shorter dose advised";
  }

  return {
    option,
    flowRateMl: FLOW_OPTION_TO_ML[option],
    duration,
    reason,
  };
};

export const getHealthTips = (condition) => {
  const cond = String(condition || "general").toLowerCase();
  const base = [
    "Drink water every 45-60 minutes while infusion is active.",
    "Keep the infusion line straight and avoid sharp bends.",
    "Report dizziness, chest pain, or unusual fatigue immediately.",
  ];

  if (cond.includes("dehydration")) {
    return [
      ...base,
      "Use oral rehydration fluids after doctor approval.",
      "Track urine color; dark color indicates low hydration.",
    ];
  }

  if (cond.includes("diabetes")) {
    return [
      ...base,
      "Prefer low-glycemic meals and avoid sugary drinks.",
      "Check glucose trend before and after infusion sessions.",
    ];
  }

  return base;
};

export const toChartPoints = (items, xKey, yKey) =>
  items
    .map((item) => ({
      label: String(item[xKey] || ""),
      value: Number(item[yKey] || 0),
    }))
    .filter((point) => !Number.isNaN(point.value));

export const logEvent = async (payload) => {
  const eventRef = push(ref(db, dbPath("activityLogs")));
  await set(eventRef, {
    ...payload,
    timestamp: Date.now(),
    serverTime: serverTimestamp(),
  });
};