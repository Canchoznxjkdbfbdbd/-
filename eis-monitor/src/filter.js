import { loadFilters } from "./filters.js";

function haystack(purchase) {
  return [
    purchase.objectInfo,
    ...(purchase.deliveryPlaces || []),
    ...(purchase.okpd2 || []),
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
}

export function matchesGeo(purchase, keywords) {
  if (!keywords?.length) return true;
  const text = haystack(purchase);
  return keywords.some((kw) => text.includes(String(kw).toLowerCase()));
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

/** stage: 1 подача заявок, 2 комиссия, 3 завершена, 4 отменена */
export function isStillPlayable(purchase) {
  const stage = Number(purchase.stage);
  if (stage === 3 || stage === 4) return false;
  if (stage && stage !== 1 && stage !== 2) return false;

  const deadline = purchase.deadlineAt;
  if (deadline) {
    const t = Date.parse(deadline);
    if (!Number.isNaN(t) && t <= Date.now()) return false;
  }

  // Если дедлайна нет — оставляем только явную подачу заявок
  if (!deadline && stage && stage !== 1) return false;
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
