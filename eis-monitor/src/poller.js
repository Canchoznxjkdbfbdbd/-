import { config, channelStatus } from "./config.js";
import { fetchPurchases } from "./gosplan.js";
import { apiClassifiers, applyLocalFilters } from "./filter.js";
import { loadFilters } from "./filters.js";
import { loadSeen, saveSeen, loadState, saveState } from "./store.js";
import { notifyAll } from "./notify/index.js";

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

let pollInFlight = null;

function mapRecent(matched, isFirstRun) {
  return matched.slice(0, 40).map((p) => ({
    id: p.id,
    law: p.law,
    purchaseNumber: p.purchaseNumber,
    objectInfo: p.objectInfo,
    maxPrice: p.maxPrice,
    publishedAt: p.publishedAt,
    deadlineAt: p.deadlineAt,
    okpd2: p.okpd2,
    url: p.url,
    seeded: isFirstRun,
  }));
}

async function runPollUnlocked({ notify = true, seedOnly = false } = {}) {
  const prevState = loadState();
  const seen = loadSeen();
  const isFirstRun = !prevState.seedCompleted;
  const filters = loadFilters();
  const classifiers = apiClassifiers(filters);
  const collected = [];
  const errors = [];

  saveState({
    pollStatus: "running",
    pollStatusText: "Спрашиваю ЕИС… смотри также чёрное окно",
  });

  // v2test: не больше 1 classifier на запрос → по одному ОКПД
  const jobs = [];
  for (const law of filters.laws) {
    for (const classifier of classifiers) {
      jobs.push({ law, classifier });
    }
  }

  for (let i = 0; i < jobs.length; i++) {
    const { law, classifier } = jobs[i];
    try {
      console.log(
        `[poll] FZ-${law}: regions=${filters.regions.join(",")} okpd=${classifier} (${i + 1}/${jobs.length})`
      );
      saveState({
        pollStatus: "running",
        pollStatusText: `Загружаю ФЗ-${law} · ОКПД ${classifier} (${i + 1}/${jobs.length})…`,
      });
      const batch = await fetchPurchases({
        law,
        regions: filters.regions,
        classifiers: [classifier],
        limit: config.fetchLimit,
        onlyActive: filters.onlyActive !== false,
        onWait: (text) => {
          saveState({
            pollStatus: "waiting",
            pollStatusText: text,
          });
        },
      });
      collected.push(...batch);
      console.log(`[poll] FZ-${law}/${classifier}: got ${batch.length} rows`);
      if (i < jobs.length - 1) {
        const pause = config.gosplan.apiKey ? 400 : 9000;
        saveState({
          pollStatus: "running",
          pollStatusText: `Пауза ${pause / 1000} с перед следующим запросом…`,
        });
        await sleep(pause);
      }
    } catch (e) {
      console.error(`[poll] FZ-${law}/${classifier} error:`, e.message);
      errors.push({
        law,
        classifier,
        message: e.message,
        status: e.status,
        detail: e.body?.detail ?? e.body,
      });
    }
  }

  const byId = new Map();
  for (const p of collected) byId.set(p.id, p);
  const unique = [...byId.values()];

  const matched = applyLocalFilters(unique, filters);
  const fresh = matched.filter((p) => !seen.has(p.id));

  for (const p of matched) seen.add(p.id);
  saveSeen(seen);

  const seedCompleted =
    prevState.seedCompleted || (unique.length > 0 && errors.length === 0) || seedOnly;

  let notifyResults = [];
  const shouldNotify =
    notify && !seedOnly && seedCompleted && !isFirstRun && fresh.length > 0;
  if (shouldNotify) {
    notifyResults = await notifyAll(fresh);
  } else if (isFirstRun) {
    console.log(
      `[poll] seed: remembered ${matched.length} matches (no notify on first run)`
    );
  }

  const recentRows = mapRecent(matched, isFirstRun);
  // Не затираем удачный список, если этот проход пустой из‑за 429/ошибок
  const keepPrevRecent =
    recentRows.length === 0 &&
    unique.length === 0 &&
    Array.isArray(prevState.recent) &&
    prevState.recent.length > 0;

  const statePatch = {
    lastPollAt: new Date().toISOString(),
    lastError: errors.length ? errors : null,
    lastNewCount: isFirstRun ? 0 : fresh.length,
    polls: (prevState.polls || 0) + 1,
    lastFetched: unique.length,
    lastMatched: keepPrevRecent ? prevState.lastMatched : matched.length,
    seedCompleted: Boolean(seedCompleted),
    pollStatus: "idle",
    pollStatusText: keepPrevRecent
      ? `Опрос с ошибками/лимитом. Список не трогал (было ${prevState.recent.length} шт.)`
      : isFirstRun
        ? `Готово. База: ${matched.length} шт. (уведомлений нет — первый запуск)`
        : `Готово. Новых: ${fresh.length}, совпало: ${matched.length}`,
    activeFilters: {
      label: filters.label,
      regions: filters.regions,
      okpdPrefixes: filters.okpdPrefixes,
      laws: filters.laws,
    },
    channels: channelStatus(),
  };

  if (!keepPrevRecent) {
    statePatch.recentReplace = recentRows;
  }

  const state = saveState(statePatch);
  console.log(
    `[poll] saved recent=${(state.recent || []).length} matched=${state.lastMatched} status=${state.pollStatusText}`
  );

  return {
    fetched: unique.length,
    matched: keepPrevRecent ? prevState.lastMatched || 0 : matched.length,
    newCount: isFirstRun ? 0 : fresh.length,
    seeded: isFirstRun,
    fresh: isFirstRun ? [] : fresh,
    recent: state.recent || [],
    errors,
    notifyResults,
    state,
  };
}

/** Один опрос за раз — иначе параллельные проходы затирают список и долбят лимит */
export function runPoll(opts = {}) {
  if (pollInFlight) {
    console.log("[poll] already running — join existing");
    return pollInFlight;
  }
  pollInFlight = runPollUnlocked(opts).finally(() => {
    pollInFlight = null;
  });
  return pollInFlight;
}

export function isPollRunning() {
  return Boolean(pollInFlight);
}

let timer = null;

export function startScheduler() {
  if (timer) return;
  const intervalMs = config.gosplan.apiKey
    ? config.pollIntervalSec * 1000
    : Math.max(config.pollIntervalSec, 300) * 1000; // тест: не чаще 5 мин

  const tick = async () => {
    if (pollInFlight) {
      console.log("[scheduler] skip — poll in flight");
      return;
    }
    try {
      const result = await runPoll({ notify: true });
      console.log(
        `[poll] fetched=${result.fetched} matched=${result.matched} new=${result.newCount}` +
          (result.errors.length ? ` errors=${JSON.stringify(result.errors)}` : "")
      );
    } catch (e) {
      console.error("[poll] fatal", e);
      saveState({
        lastError: [{ message: e.message }],
        lastPollAt: new Date().toISOString(),
        pollStatus: "idle",
        pollStatusText: "Ошибка: " + e.message,
      });
    }
  };
  setTimeout(tick, 5000);
  timer = setInterval(tick, intervalMs);
  console.log(`[scheduler] every ${intervalMs / 1000}s`);
}
