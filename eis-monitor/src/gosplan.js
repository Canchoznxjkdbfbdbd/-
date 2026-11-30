import { config } from "./config.js";

function buildUrl(law, params) {
  const prefix = law === "223" ? "/fz223/purchases" : "/fz44/purchases";
  const url = new URL(prefix, config.gosplan.baseUrl + "/");
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      for (const v of value) url.searchParams.append(key, String(v));
    } else {
      url.searchParams.set(key, String(value));
    }
  }
  return url;
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function fetchPurchases({
  law,
  regions,
  classifiers,
  limit,
  publishedAfter,
  onlyActive = true,
  retries = 5,
  onWait,
}) {
  const params = {
    limit,
    sort: "published_at_desc",
    region: regions,
    classifier: classifiers,
  };
  if (publishedAfter) params.published_after = publishedAfter;

  // 1 = идёт подача заявок (то, что ещё можно «играть»)
  if (onlyActive) {
    params.stage = 1;
    const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    // 44-ФЗ: дедлайн подачи ещё в будущем
    if (String(law) !== "223") {
      params.collecting_finished_after = nowIso;
    }
  }

  const url = buildUrl(law, params);
  const headers = { Accept: "application/json" };
  if (config.gosplan.apiKey) headers.apikey = config.gosplan.apiKey;

  let attempt = 0;
  while (true) {
    attempt += 1;
    const res = await fetch(url, { headers });
    const text = await res.text();
    let body;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }

    if (res.status === 429 && attempt <= retries) {
      // Тестовый API: ~10 запросов/мин — это не поломка, просто ждём
      const waitMs = Math.min(60_000, 12_000 * attempt);
      const text = `Лимит API (не ошибка). Жду ${Math.round(waitMs / 1000)} с… попытка ${attempt}/${retries}`;
      console.warn(`[gosplan] 429 on ${law}, wait ${waitMs}ms (try ${attempt}/${retries})`);
      if (typeof onWait === "function") {
        try {
          onWait(text);
        } catch {
          /* ignore */
        }
      }
      await sleep(waitMs);
      continue;
    }

    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      if (typeof body === "object" && body) {
        if (body.message) msg = body.message;
        else if (typeof body.detail === "string") msg = body.detail;
        else if (Array.isArray(body.detail)) {
          msg = body.detail
            .map((d) => d?.msg || d?.message || JSON.stringify(d))
            .join("; ");
        }
      }
      const err = new Error(`Gosplan ${law}: ${msg}`);
      err.status = res.status;
      err.body = body;
      throw err;
    }

    if (!Array.isArray(body)) {
      throw new Error(`Gosplan ${law}: unexpected response`);
    }

    return body.map((item) => normalizePurchase(item, law));
  }
}

function normalizePurchase(item, law) {
  const number = item.purchase_number || item.regNumber || item.reg_number;
  const okpd = item.okpd2 || item.okpd || [];
  return {
    id: `${law}:${number}`,
    law,
    purchaseNumber: String(number),
    objectInfo: item.object_info || item.subject || "",
    maxPrice: item.max_price ?? item.maxPrice ?? null,
    currency: item.currency_code || "RUB",
    region: item.region ?? null,
    okpd2: Array.isArray(okpd) ? okpd : [okpd].filter(Boolean),
    publishedAt: item.published_at || item.publishedAt || null,
    deadlineAt:
      item.collecting_finished_at ||
      item.submission_close_at ||
      item.collectingFinishedAt ||
      null,
    stage: item.stage ?? null,
    customers: item.customers || (item.customer ? [item.customer] : []),
    deliveryPlaces: item.delivery_places || [],
    purchaseType: item.purchase_type || "",
    url: purchaseUrl(law, number),
    raw: item,
  };
}

export function purchaseUrl(law, purchaseNumber) {
  const n = encodeURIComponent(String(purchaseNumber));
  if (String(law) === "223") {
    return `https://zakupki.gov.ru/epz/order/notice/notice223/display_common_info.html?noticeInfoId=${n}`;
  }
  return `https://zakupki.gov.ru/epz/order/notice/ea20/view/common-info.html?regNumber=${n}`;
}
