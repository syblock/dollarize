// Aggregated-result cache (run 13). Sites update frequently but not in real
// time, so a full aggregation fetched moments ago is just as good — and each
// CLI invocation is a fresh process, so the cache must persist. It lives in
// the state file (state.cache) alongside lastGood/source stats:
//   state.cache = { at: ISO, results }   // full toman results, unfiltered
// TTL: 60s default, override with NERKH_CACHE_TTL_MS. --no-cache bypasses
// the read (a bypassing run still refreshes the cache as a side effect).

const DEFAULT_TTL_MS = 60_000;

export function defaultTtlMs() {
  const n = Number(process.env.NERKH_CACHE_TTL_MS);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_TTL_MS;
}

/**
 * getCached(state, ttlMs, now) -> { results, ageMs } | null
 * Fresh (age <= ttl) cache only; expired/missing/corrupt -> null.
 */
export function getCached(state, ttlMs = defaultTtlMs(), now = Date.now()) {
  const c = state.cache;
  if (!c || !c.at || !c.results || typeof c.results !== 'object') return null;
  const at = Date.parse(c.at);
  if (!Number.isFinite(at)) return null;
  const ageMs = now - at;
  if (ageMs < 0 || ageMs >= ttlMs) return null; // ttl 0 (or negative) disables
  return { results: c.results, ageMs };
}

/** setCached(state, results) — store full unfiltered toman results. */
export function setCached(state, results, now = new Date()) {
  state.cache = { at: now.toISOString(), results };
}

/**
 * withCacheWarning(results, ageMs) — per-key note that this came from cache,
 * with age. Copies results; the stored cache stays warning-clean.
 */
export function withCacheWarning(results, ageMs) {
  const ageS = Math.round(ageMs / 1000);
  return Object.fromEntries(
    Object.entries(results).map(([k, r]) => [
      k,
      { ...r, warnings: [...(r.warnings || []), `served from cache (age ${ageS}s; --no-cache to refresh)`] },
    ])
  );
}
