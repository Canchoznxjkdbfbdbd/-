import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "..", ".env") });

function splitList(value, fallback = []) {
  if (!value || !String(value).trim()) return fallback;
  return String(value)
    .split(/[,|;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const apiKey = process.env.GOSPLAN_API_KEY?.trim() || "";
const defaultBase = apiKey ? "https://v2.gosplan.info" : "https://v2test.gosplan.info";

export const config = {
  port: Number(process.env.PORT || 8787),
  host: process.env.HOST || "0.0.0.0",
  dataDir: path.join(__dirname, "..", "data"),
  gosplan: {
    apiKey,
    baseUrl: (process.env.GOSPLAN_BASE_URL?.trim() || defaultBase).replace(/\/$/, ""),
  },
  filters: {
    regions: splitList(process.env.EIS_REGIONS, ["27"]).map(Number),
    okpdPrefixes: splitList(process.env.EIS_OKPD_PREFIXES, ["41", "42", "43"]),
    geoKeywords: splitList(
      process.env.EIS_GEO_KEYWORDS,
      [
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
      ]
    ),
    laws: splitList(process.env.EIS_LAWS, ["44", "223"]),
  },
  pollIntervalSec: Math.max(60, Number(process.env.EIS_POLL_INTERVAL_SEC || 120)),
  fetchLimit: Math.min(100, Math.max(1, Number(process.env.EIS_FETCH_LIMIT || 50))),
  notifyDryRun: process.env.NOTIFY_DRY_RUN === "1" || process.env.NOTIFY_DRY_RUN === "true",
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN?.trim() || "",
    chatId: process.env.TELEGRAM_CHAT_ID?.trim() || "",
  },
  email: {
    host: process.env.SMTP_HOST?.trim() || "",
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER?.trim() || "",
    pass: process.env.SMTP_PASS?.trim() || "",
    from: process.env.SMTP_FROM?.trim() || "",
    to: process.env.NOTIFY_EMAIL_TO?.trim() || "",
  },
  whatsapp: {
    idInstance: process.env.GREEN_API_ID_INSTANCE?.trim() || "",
    apiToken: process.env.GREEN_API_TOKEN?.trim() || "",
    chatId: process.env.WHATSAPP_CHAT_ID?.trim() || "",
  },
};

export function channelStatus() {
  return {
    telegram: Boolean(config.telegram.botToken && config.telegram.chatId),
    email: Boolean(
      config.email.host && config.email.user && config.email.pass && config.email.to
    ),
    whatsapp: Boolean(
      config.whatsapp.idInstance && config.whatsapp.apiToken && config.whatsapp.chatId
    ),
    dryRun: config.notifyDryRun,
    gosplanMode: config.gosplan.apiKey ? "production" : "test",
  };
}
