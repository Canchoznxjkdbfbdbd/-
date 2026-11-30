import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config, channelStatus } from "./config.js";
import { loadState } from "./store.js";
import { loadFilters, saveFilters, PRESETS } from "./filters.js";
import { startPollBackground, isPollRunning, startScheduler } from "./poller.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, "..", "public");
const INDEX_HTML = path.join(PUBLIC, "index.html");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

app.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  // Чтобы в чёрном окне было видно: кнопки дошли до сервера
  if (req.path.startsWith("/api") || req.path === "/go/poll" || req.path === "/go/refresh") {
    console.log(`[http] ${req.method} ${req.path}`);
  }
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
      return "<p>Идёт загрузка… смотри чёрное окно. Страница сама обновится.</p>";
    }
    return "<p>Пока пусто. Нажми зелёную кнопку «Проверить сейчас» ниже.</p>";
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

function sendPanel(res, flash = "") {
  const state = loadState();
  const filters = loadFilters();
  let html = fs.readFileSync(INDEX_HTML, "utf8");
  const listHtml = renderListHtml(state.recent || [], state.pollStatus);
  const running = isPollRunning() || state.pollStatus === "running" || state.pollStatus === "waiting";
  const statusText =
    state.pollStatusText ||
    (state.lastPollAt ? `Последний опрос: ${state.lastPollAt}` : "Нажми «Проверить сейчас»");

  // Автообновление страницы пока идёт опрос — без JS
  const metaRefresh = running
    ? '<meta http-equiv="refresh" content="3">'
    : "";

  html = html
    .replace("<!--EIS_META-->", metaRefresh)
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
    )
    .replace("<!--EIS_FLASH-->", flash ? `<div class="ok">${escapeHtml(flash)}</div>` : "")
    .replace(
      "<!--EIS_FILTER_VALUES-->",
      `<script>
window.__FILTERS__=${JSON.stringify(filters).replace(/</g, "\\u003c")};
</script>`
    );

  res.type("html").send(html);
}

app.get("/", (req, res) => {
  const flash = req.query.flash ? String(req.query.flash) : "";
  sendPanel(res, flash);
});
app.get("/index.html", (req, res) => {
  const flash = req.query.flash ? String(req.query.flash) : "";
  sendPanel(res, flash);
});

/** Кнопка без JS: обычная форма */
app.post("/go/poll", (_req, res) => {
  console.log("[http] >>> кнопка Проверить сейчас");
  const out = startPollBackground({ notify: true });
  res.redirect(303, "/?flash=" + encodeURIComponent(out.message || "Опрос запущен"));
});

app.get("/go/refresh", (_req, res) => {
  res.redirect(303, "/");
});

app.get("/go/flash", (req, res) => {
  sendPanel(res, String(req.query.msg || ""));
});

app.use(express.static(PUBLIC, { index: false }));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    channels: channelStatus(),
    filters: loadFilters(),
    pollRunning: isPollRunning(),
    pollIntervalSec: config.pollIntervalSec,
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

app.post("/api/filters", (req, res) => {
  try {
    const body = req.body || {};
    // form fields come as strings
    const saved = saveFilters({
      label: body.label,
      regions: body.regions,
      okpdPrefixes: body.okpdPrefixes || body.okpd,
      laws: body.laws,
      geoKeywords: body.geoKeywords || body.geo,
      directionKeywords: body.directionKeywords || body.dir,
      onlyActive: body.onlyActive === "on" || body.onlyActive === true || body.onlyActive === "true",
    });
    if (body._form) {
      return res.redirect(303, "/?flash=" + encodeURIComponent("Фильтры сохранены"));
    }
    res.json({ ok: true, filters: saved });
  } catch (e) {
    if (req.body?._form) {
      return res.redirect(303, "/?flash=" + encodeURIComponent("Ошибка: " + e.message));
    }
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/filters/preset/:id", (req, res) => {
  const preset = PRESETS[req.params.id];
  if (!preset) return res.status(404).json({ error: "Нет такого пресета" });
  try {
    const saved = saveFilters(preset);
    if (req.body?._form || req.query.form) {
      return res.redirect(303, "/?flash=" + encodeURIComponent("Пресет: " + saved.label));
    }
    res.json({ ok: true, filters: saved });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/poll", (_req, res) => {
  console.log("[http] >>> API poll");
  const out = startPollBackground({ notify: true });
  res.json({ ok: true, async: true, ...out });
});

app.listen(config.port, config.host, () => {
  console.log(`EIS monitor http://127.0.0.1:${config.port}`);
  console.log("channels:", channelStatus());
  console.log("filters:", loadFilters().label);
  console.log("Кнопки работают через /go/poll (даже без JS). Жми «Проверить сейчас».");
  startScheduler();
});
