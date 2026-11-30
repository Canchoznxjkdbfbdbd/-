import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config, channelStatus } from "./config.js";
import { loadState } from "./store.js";
import { loadFilters, saveFilters, PRESETS } from "./filters.js";
import { runPoll, startScheduler } from "./poller.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => {
  // Чтобы браузер не держал старую панель без списка
  if (req.path === "/" || req.path.endsWith(".html")) {
    res.setHeader("Cache-Control", "no-store");
  }
  next();
});
app.use(express.static(path.join(__dirname, "..", "public")));

app.get("/api/health", (_req, res) => {
  const filters = loadFilters();
  res.json({
    ok: true,
    service: "eis-monitor-kna",
    channels: channelStatus(),
    filters,
    presets: Object.fromEntries(
      Object.entries(PRESETS).map(([id, p]) => [id, { label: p.label }])
    ),
    pollIntervalSec: config.pollIntervalSec,
    gosplanBase: config.gosplan.baseUrl,
  });
});

app.get("/api/state", (_req, res) => {
  res.json(loadState());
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

app.post("/api/poll", async (req, res) => {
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
  console.log(`EIS monitor http://${config.host}:${config.port}`);
  console.log("channels:", channelStatus());
  console.log("filters:", loadFilters().label);
  startScheduler();
});
