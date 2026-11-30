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
  if (!keywords?.length) return true; // пустой список = без гео-фильтра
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

export function applyLocalFilters(purchases, filters = loadFilters()) {
  return purchases.filter(
    (p) =>
      matchesOkpd(p, filters.okpdPrefixes) &&
      matchesGeo(p, filters.geoKeywords) &&
      matchesDirection(p, filters.directionKeywords)
  );
}

/** Classifiers for API: keep short list */
export function apiClassifiers(filters = loadFilters()) {
  return filters.okpdPrefixes.slice(0, 5);
}
