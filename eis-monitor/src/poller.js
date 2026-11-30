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
  return matched.slice(0, 50).map((p) => ({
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
    pollStatusText: "Спрашиваю ЕИС…",
  });

  const jobs = [];
  for (const law of filters.laws) {
    for (const classifier of classifiers) {
      jobs.push({ law, classifier });
    }
  }

  function publishPartial() {
    const byId = new Map();
    for (const p of collected) byId.set(p.id, p);
    const unique = [...byId.values()];
    const matchedNow = applyLocalFilters(unique, filters);
    saveState({
      lastFetched: unique.length,
      lastMatched: matchedNow.length,
      recentReplace: mapRecent(matchedNow, isFirstRun),
    });
    return { unique, matchedNow };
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
        onWait: (text) => {
          saveState({ pollStatus: "waiting", pollStatusText: text });
        },
      });
      collected.push(...batch);
      console.log(`[poll] FZ-${law}/${classifier}: got ${batch.length} rows`);
      // Сразу в список — не ждём остальные запросы (иначе из‑за 429 пусто)
      const partial = publishPartial();
      console.log(`[poll] partial matched=${partial.matchedNow.length}`);
      saveState({
        pollStatus: "running",
        pollStatusText: `Уже ${partial.matchedNow.length} совп. · дальше ФЗ/ОКПД (${i + 1}/${jobs.length})`,
      });
      if (i < jobs.length - 1) {
        const pause = config.gosplan.apiKey ? 400 : 7500;
        saveState({
          pollStatus: "running",
          pollStatusText: `В списке ${partial.matchedNow.length} шт. Пауза ${pause / 1000} с…`,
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
      });
      // Даже при ошибке следующих — уже найденное остаётся
      publishPartial();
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
    prevState.seedCompleted || unique.length > 0 || seedOnly;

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
  const keepPrev =
    recentRows.length === 0 &&
    unique.length === 0 &&
    (prevState.recent || []).length > 0;

  const state = saveState({
    lastPollAt: new Date().toISOString(),
    lastError: errors.length ? errors : null,
    lastNewCount: isFirstRun ? 0 : fresh.length,
    polls: (prevState.polls || 0) + 1,
    lastFetched: unique.length,
    lastMatched: keepPrev ? prevState.lastMatched : matched.length,
    seedCompleted: Boolean(seedCompleted),
    pollStatus: "idle",
    pollStatusText: keepPrev
      ? `Опрос без данных (лимит). Старый список (${prevState.recent.length}) оставил.`
      : isFirstRun
        ? `Готово. Найдено: ${matched.length}. Смотри список сверху.`
        : `Готово. Новых: ${fresh.length}, всего совпало: ${matched.length}`,
    activeFilters: {
      label: filters.label,
      regions: filters.regions,
      okpdPrefixes: filters.okpdPrefixes,
      laws: filters.laws,
    },
    channels: channelStatus(),
    ...(keepPrev ? {} : { recentReplace: recentRows }),
  });

  console.log(
    `[poll] fetched=${unique.length} matched=${matched.length} recent=${(state.recent || []).length}`
  );

  return {
    fetched: unique.length,
    matched: keepPrev ? prevState.lastMatched || 0 : matched.length,
    newCount: isFirstRun ? 0 : fresh.length,
    seeded: isFirstRun,
    fresh: isFirstRun ? [] : fresh,
    recent: state.recent || [],
    errors,
    notifyResults,
    state,
  };
}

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

/** Запуск в фоне: HTTP сразу отвечает, результат смотри в /api/state */
export function startPollBackground(opts = {}) {
  if (pollInFlight) {
    return { started: false, running: true, message: "Опрос уже идёт" };
  }
  runPoll(opts).catch((e) => {
    console.error("[poll] background fatal", e);
    saveState({
      pollStatus: "idle",
      pollStatusText: "Ошибка: " + e.message,
      lastError: [{ message: e.message }],
    });
  });
  return { started: true, running: true, message: "Опрос запущен" };
}

let timer = null;

export function startScheduler() {
  if (timer) return;
  // Не долбим API при старте — первый опрос только по кнопке.
  // Автоповтор раз в 10 мин после того, как хотя бы раз опросили.
  const intervalMs = Math.max(config.pollIntervalSec, 600) * 1000;
  timer = setInterval(() => {
    if (pollInFlight) return;
    const st = loadState();
    if (!st.seedCompleted && !st.polls) return;
    runPoll({ notify: true }).then((result) => {
      console.log(
        `[scheduler] fetched=${result.fetched} matched=${result.matched} new=${result.newCount}`
      );
    }).catch((e) => console.error("[scheduler]", e.message));
  }, intervalMs);
  console.log(`[scheduler] every ${intervalMs / 1000}s (first run = button only)`);
}
