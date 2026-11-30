import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

const SEEN_FILE = path.join(config.dataDir, "seen.json");
const STATE_FILE = path.join(config.dataDir, "state.json");
const MAX_SEEN = 5000;
const MAX_RECENT = 100;

function ensureDir() {
  fs.mkdirSync(config.dataDir, { recursive: true });
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return structuredClone(fallback);
  }
}

function writeJson(file, data) {
  ensureDir();
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

export function loadSeen() {
  const data = readJson(SEEN_FILE, { ids: [] });
  return new Set(data.ids || []);
}

export function saveSeen(seenSet) {
  const ids = [...seenSet];
  const trimmed = ids.length > MAX_SEEN ? ids.slice(ids.length - MAX_SEEN) : ids;
  writeJson(SEEN_FILE, { ids: trimmed, updatedAt: new Date().toISOString() });
}

export function loadState() {
  return readJson(STATE_FILE, {
    lastPollAt: null,
    lastError: null,
    lastNewCount: 0,
    polls: 0,
    recent: [],
  });
}

export function saveState(patch) {
  const prev = loadState();
  const next = { ...prev, ...patch };
  if (Array.isArray(patch.recentReplace)) {
    next.recent = patch.recentReplace.slice(0, MAX_RECENT);
    delete next.recentReplace;
  } else if (Array.isArray(patch.recentAppend)) {
    next.recent = [...patch.recentAppend, ...(prev.recent || [])].slice(0, MAX_RECENT);
    delete next.recentAppend;
  }
  writeJson(STATE_FILE, next);
  return next;
}

export function formatPrice(value, currency = "RUB") {
  if (value == null || Number.isNaN(Number(value))) return "—";
  try {
    return new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(Number(value));
  } catch {
    return `${value} ${currency}`;
  }
}
