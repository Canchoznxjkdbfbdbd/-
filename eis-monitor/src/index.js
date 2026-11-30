import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config, channelStatus } from "./config.js";
import { loadState } from "./store.js";
import { loadFilters, saveFilters, PRESETS } from "./filters.js";
import { runPoll, startPollBackground, isPollRunning, startScheduler } from "./poller.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, "..", "public");
const INDEX_HTML = path.join(PUBLIC, "index.html");

const app = express();
app.use(express.json({ limit: "1mb" }));

app.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  next();
});

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatMoney(v) {
  if (v == null || Number.isNaN(Number(v))) return "—";
  try {
    return new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency: "RUB",
      maximumFractionDigits: 0,
    }).format(Number(v));
  } catch {
    return String(v);
  }
}

function renderListHtml(recent, status) {
  if (!recent?.length) {
    if (status === "running" || status === "waiting") {
      return "Идёт загрузка… смотри статус и чёрное окно.";
    }
    return "Пока пусто — нажми «Проверить сейчас» и подожди 1–2 минуты.";
  }
  return recent
    .map((p) => {
      const okpd = (p.okpd2 || []).join(", ");
      const dead = p.deadlineAt ? ` · подача до ${escapeHtml(p.deadlineAt)}` : "";
      return `<div class="item">
        <div><strong>${escapeHtml(p.objectInfo || "Без названия")}</strong>${
          p.seeded ? ' <span class="pill off">seed</span>' : ""
        }</div>
        <div class="meta">ФЗ-${escapeHtml(p.law)} · ${escapeHtml(formatMoney(p.maxPrice))} · ${escapeHtml(okpd)} · опубл. ${escapeHtml(p.publishedAt || "—")}${dead}</div>
        <div><a href="${escapeHtml(p.url || "#")}" target="_blank" rel="noopener">№ ${escapeHtml(p.purchaseNumber || "")}</a></div>
      </div>`;
    })
    .join("");
}

function sendPanel(res) {
  const state = loadState();
  const filters = loadFilters();
  let html = fs.readFileSync(INDEX_HTML, "utf8");
  const listHtml = renderListHtml(state.recent || [], state.pollStatus);
  const statusText =
    state.pollStatusText ||
    (state.lastPollAt ? `Последний опрос: ${state.lastPollAt}` : "Нажми «Проверить сейчас»");

  html = html
    .replace(
      /<div class="v" id="s-polls">[^<]*<\/div>/,
      `<div class="v" id="s-polls">${state.polls ?? 0}</div>`
    )
    .replace(
      /<div class="v" id="s-new">[^<]*<\/div>/,
      `<div class="v" id="s-new">${state.lastNewCount ?? 0}</div>`
    )
    .replace(
      /<div class="v" id="s-matched">[^<]*<\/div>/,
      `<div class="v" id="s-matched">${state.lastMatched ?? "—"}</div>`
    )
    .replace(
      /<div id="poll-status" class="ok">[\s\S]*?<\/div>/,
      `<div id="poll-status" class="ok">${escapeHtml(statusText)}</div>`
    )
    .replace(
      /<!--EIS_LIST-->[\s\S]*?<!--\/EIS_LIST-->/,
      `<!--EIS_LIST-->${listHtml}<!--/EIS_LIST-->`
    );

  const boot = {
    state,
    filters,
    channels: channelStatus(),
    pollIntervalSec: config.pollIntervalSec,
  };
  html = html.replace(
    "</head>",
    `<script>window.__EIS_BOOT__=${JSON.stringify(boot).replace(/</g, "\\u003c")};</script>\n</head>`
  );

  res.type("html").send(html);
}

app.get("/", (_req, res) => sendPanel(res));
app.get("/index.html", (_req, res) => sendPanel(res));
app.use(express.static(PUBLIC, { index: false }));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "eis-monitor-kna",
    channels: channelStatus(),
    filters: loadFilters(),
    presets: Object.fromEntries(
      Object.entries(PRESETS).map(([id, p]) => [id, { label: p.label }])
    ),
    pollIntervalSec: config.pollIntervalSec,
    pollRunning: isPollRunning(),
    gosplanBase: config.gosplan.baseUrl,
  });
});

app.get("/api/state", (_req, res) => {
  res.json({ ...loadState(), pollRunning: isPollRunning() });
});

app.get("/api/filters", (_req, res) => {
  res.json({ filters: loadFilters(), presets: PRESETS });
});

app.put("/api/filters", (req, res) => {
  try {
    const saved = saveFilters(req.body || {});
    res.json({ ok: true, filters: saved });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/filters/preset/:id", (req, res) => {
  const preset = PRESETS[req.params.id];
  if (!preset) return res.status(404).json({ error: "Нет такого пресета" });
  try {
    const saved = saveFilters(preset);
    res.json({ ok: true, filters: saved });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/** Мгновенный ответ — опрос в фоне. Ждать минуты в HTTP не нужно. */
app.post("/api/poll", (req, res) => {
  const notify = req.body?.notify !== false;
  const seedOnly = Boolean(req.body?.seedOnly);
  const out = startPollBackground({ notify, seedOnly });
  res.json({
    ok: true,
    async: true,
    ...out,
    hint: "Смотри статус и список — они обновятся сами через несколько секунд.",
  });
});

/** Синхронный опрос (для скриптов) */
app.post("/api/poll/wait", async (req, res) => {
  try {
    const notify = req.body?.notify !== false;
    const seedOnly = Boolean(req.body?.seedOnly);
    const result = await runPoll({ notify, seedOnly });
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.listen(config.port, config.host, () => {
  console.log(`EIS monitor http://127.0.0.1:${config.port}`);
  console.log("channels:", channelStatus());
  console.log("filters:", loadFilters().label);
  console.log("Нажми в браузере «Проверить сейчас» — сам при старте не долблю API.");
  startScheduler();
});
