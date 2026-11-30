import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

const FILTERS_FILE = path.join(config.dataDir, "filters.json");

const DEFAULTS = {
  regions: config.filters.regions,
  okpdPrefixes: config.filters.okpdPrefixes,
  geoKeywords: config.filters.geoKeywords,
  laws: config.filters.laws,
  /** Свободный текстовый поиск по предмету (доп. к гео) — через | */
  directionKeywords: [],
  /** Только тендеры, где ещё идёт подача заявок / дедлайн не прошёл */
  onlyActive: true,
  label: "Комсомольск-на-Амуре · общестрой",
};

function ensureDir() {
  fs.mkdirSync(config.dataDir, { recursive: true });
}

function normalizeList(value, { numbers = false } = {}) {
  const arr = Array.isArray(value)
    ? value
    : String(value || "")
        .split(/[,|;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
  if (numbers) return arr.map(Number).filter((n) => !Number.isNaN(n));
  return [...new Set(arr.map(String))];
}

function asBool(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  const s = String(value).toLowerCase();
  if (["1", "true", "yes", "on", "да"].includes(s)) return true;
  if (["0", "false", "no", "off", "нет"].includes(s)) return false;
  return fallback;
}

export function loadFilters() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILTERS_FILE, "utf8"));
    return {
      ...DEFAULTS,
      ...raw,
      regions: normalizeList(raw.regions ?? DEFAULTS.regions, { numbers: true }),
      okpdPrefixes: normalizeList(raw.okpdPrefixes ?? DEFAULTS.okpdPrefixes),
      geoKeywords: normalizeList(raw.geoKeywords ?? DEFAULTS.geoKeywords),
      laws: normalizeList(raw.laws ?? DEFAULTS.laws),
      directionKeywords: normalizeList(raw.directionKeywords ?? DEFAULTS.directionKeywords),
      onlyActive: asBool(raw.onlyActive, DEFAULTS.onlyActive),
      label: String(raw.label || DEFAULTS.label),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveFilters(input = {}) {
  const prev = loadFilters();
  const next = {
    regions: normalizeList(input.regions ?? prev.regions, { numbers: true }),
    okpdPrefixes: normalizeList(input.okpdPrefixes ?? prev.okpdPrefixes),
    geoKeywords: normalizeList(input.geoKeywords ?? prev.geoKeywords),
    laws: normalizeList(input.laws ?? prev.laws),
    directionKeywords: normalizeList(input.directionKeywords ?? prev.directionKeywords),
    onlyActive: asBool(
      input.onlyActive !== undefined ? input.onlyActive : prev.onlyActive,
      DEFAULTS.onlyActive
    ),
    label: String(input.label ?? prev.label ?? DEFAULTS.label),
    updatedAt: new Date().toISOString(),
  };

  if (!next.regions.length) throw new Error("Нужен хотя бы один регион (например 27)");
  if (!next.okpdPrefixes.length) throw new Error("Нужен хотя бы один ОКПД (например 43)");
  if (!next.laws.length) throw new Error("Укажите законы: 44 и/или 223");

  ensureDir();
  fs.writeFileSync(FILTERS_FILE, JSON.stringify(next, null, 2));
  return next;
}

/** Пресеты направлений — можно выбрать и подправить */
export const PRESETS = {
  kna_stroi: {
    label: "КнА + районы · общестрой",
    regions: [27],
    okpdPrefixes: ["41", "42", "43"],
    laws: ["44", "223"],
    geoKeywords: [
      "Комсомольск",
      "Комсомольского",
      "Комсомольском",
      "Амурск",
      "Солнечный",
      "Солнечного",
      "Хурба",
      "Пивань",
      "Гайтер",
      "Молодежный",
      "Силинский",
      "Снежный",
      "Уктур",
      "Горин",
      "Боктор",
      "Ягодный",
      "Бельго",
    ],
    directionKeywords: ["ремонт", "строительств", "сантех", "водоснаб", "отоплен", "канализа"],
    onlyActive: true,
  },
  krai_stroi: {
    label: "Весь Хабаровский край · стройка",
    regions: [27],
    okpdPrefixes: ["41", "42", "43"],
    laws: ["44", "223"],
    geoKeywords: [],
    directionKeywords: ["ремонт", "строительств"],
    onlyActive: true,
  },
  kna_only43: {
    label: "КнА · только ОКПД 43",
    regions: [27],
    okpdPrefixes: ["43"],
    laws: ["44", "223"],
    geoKeywords: ["Комсомольск", "Амурск", "Солнечный", "Хурба", "Пивань"],
    directionKeywords: [],
    onlyActive: true,
  },
};
