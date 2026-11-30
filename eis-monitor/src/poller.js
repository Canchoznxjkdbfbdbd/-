import { config, channelStatus } from "./config.js";
import { fetchPurchases } from "./gosplan.js";
import { apiClassifiers, applyLocalFilters } from "./filter.js";
import { loadFilters } from "./filters.js";
import { loadSeen, saveSeen, loadState, saveState } from "./store.js";
import { notifyAll } from "./notify/index.js";

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function runPoll({ notify = true, seedOnly = false } = {}) {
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
        // без ключа: не чаще ~6–7 запросов/мин, иначе 429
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

  // de-dupe by id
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

  const state = saveState({
    lastPollAt: new Date().toISOString(),
    lastError: errors.length ? errors : null,
    lastNewCount: isFirstRun ? 0 : fresh.length,
    polls: (prevState.polls || 0) + 1,
    lastFetched: unique.length,
    lastMatched: matched.length,
    seedCompleted: Boolean(seedCompleted),
    pollStatus: "idle",
    pollStatusText: isFirstRun
      ? `Готово. База: ${matched.length} шт. (уведомлений нет — первый запуск)`
      : `Готово. Новых: ${fresh.length}, совпало: ${matched.length}`,
    activeFilters: {
      label: filters.label,
      regions: filters.regions,
      okpdPrefixes: filters.okpdPrefixes,
      laws: filters.laws,
    },
    channels: channelStatus(),
    recentReplace: matched.slice(0, 40).map((p) => ({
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
    })),
  });

  return {
    fetched: unique.length,
    matched: matched.length,
    newCount: isFirstRun ? 0 : fresh.length,
    seeded: isFirstRun,
    fresh: isFirstRun ? [] : fresh,
    errors,
    notifyResults,
    state,
  };
}

let timer = null;

export function startScheduler() {
  if (timer) return;
  const tick = async () => {
    try {
      const result = await runPoll({ notify: true });
      console.log(
        `[poll] fetched=${result.fetched} matched=${result.matched} new=${result.newCount}` +
          (result.errors.length ? ` errors=${JSON.stringify(result.errors)}` : "")
      );
    } catch (e) {
      console.error("[poll] fatal", e);
      saveState({ lastError: [{ message: e.message }], lastPollAt: new Date().toISOString() });
    }
  };
  // initial after short delay, then interval
  setTimeout(tick, 2000);
  timer = setInterval(tick, config.pollIntervalSec * 1000);
  console.log(`[scheduler] every ${config.pollIntervalSec}s`);
}
