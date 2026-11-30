import { loadFilters } from "./filters.js";

function haystack(purchase) {
  return [
    purchase.objectInfo,
    ...(purchase.deliveryPlaces || []),
    ...(purchase.customers || []).map((c) =>
      typeof c === "string" ? c : [c?.name, c?.full_name, c?.inn].filter(Boolean).join(" ")
    ),
    ...(purchase.okpd2 || []),
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
}

/**
 * Гео-слово должно реально относиться к КнА/району.
 * «Амурск» НЕ должен ловить «Амурская область».
 */
export function textHasGeoKeyword(text, keyword) {
  const t = String(text || "").toLowerCase();
  const k = String(keyword || "")
    .toLowerCase()
    .trim();
  if (!k) return false;

  let from = 0;
  while (from <= t.length) {
    const idx = t.indexOf(k, from);
    if (idx === -1) return false;
    const after = t.slice(idx + k.length);
    // Амурск (город) ≠ Амурская/Амурской области
    if (k === "амурск" && /^(ая|ой|ому|им|ие|ую)/.test(after)) {
      from = idx + 1;
      continue;
    }
    return true;
  }
  return false;
}

export function matchesGeo(purchase, keywords) {
  if (!keywords?.length) return true;
  const text = haystack(purchase);
  return keywords.some((kw) => textHasGeoKeyword(text, kw));
}

export function matchesDirection(purchase, keywords) {
  if (!keywords?.length) return true;
  const text = haystack(purchase);
  return keywords.some((kw) => text.includes(String(kw).toLowerCase()));
}

export function matchesOkpd(purchase, prefixes) {
  const codes = (purchase.okpd2 || []).map(String);
  if (!codes.length) return false;
  return codes.some((code) =>
    prefixes.some((p) => code === p || code.startsWith(`${p}.`) || code.startsWith(p))
  );
}

/** stage: 1 подача, 2 комиссия, 3 завершена, 4 отменена */
export function isStillPlayable(purchase) {
  const stage = Number(purchase.stage);
  if (stage === 3 || stage === 4) return false;

  const deadline = purchase.deadlineAt;
  if (deadline) {
    const t = Date.parse(deadline);
    if (!Number.isNaN(t) && t <= Date.now()) return false;
  }
  return true;
}

export function applyLocalFilters(purchases, filters = loadFilters()) {
  return purchases.filter((p) => {
    if (!matchesOkpd(p, filters.okpdPrefixes)) return false;
    if (!matchesGeo(p, filters.geoKeywords)) return false;
    if (!matchesDirection(p, filters.directionKeywords)) return false;
    if (filters.onlyActive !== false && !isStillPlayable(p)) return false;
    return true;
  });
}

export function apiClassifiers(filters = loadFilters()) {
  return filters.okpdPrefixes.slice(0, 5);
}
