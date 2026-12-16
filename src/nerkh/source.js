// Adapter contract (PLAN.md decision #2, T1.2).
//
// Every source is a module in src/sources/ exporting an object with:
//   id            unique string, used in CLI and state ("tgju", "bonbast", ...)
//   name          human-readable name
//   mapping       { siteSlug | persianLabel -> canonicalKey }  (src/registry.js keys)
//   unit          "rial" | "toman" — the unit the site reports in
//   marketDefault "free" | "gov" | "hawala" (decision #3)
//   fetchAll()    async; returns raw readings PRE-validation:
//                 [{ key, value, unit, market, at, fromApi }]
//                   key      canonical registry key (already mapped)
//                   value    number (unvalidated; normalizing rial->toman is NOT
//                            done here — validate.js normalizes from `unit`)
//                   at       ISO timestamp (site-provided or fetch time)
//                   fromApi  true = JSON API path, false = HTML fallback
//   fetchOne(key) optional fast path; aggregator may skip it.
//
// Rules for adapters (loop rules):
// - HTML is untrusted: cheerio / JSON.parse only, never eval.
// - API first, HTML fallback inside fetchAll().
// - Rate limit 1 req/sec per site — go through src/fetcher.js, never raw fetch.
// - A failed source returns [] (empty), never throws up the stack.
// - Never return prices for a key that failed its own parse; skip it.

export function makeReading(siteSlug, canonicalKey, value, { unit = 'toman', market, at, fromApi = false } = {}) {
  return {
    siteSlug,
    key: canonicalKey,
    value,
    unit,
    market: market || 'free',
    at: at || new Date().toISOString(),
    fromApi,
  };
}

// Shared plumbing for adapters: wrap fetchAll so a thrown error degrades to [].
export function safeAdapter(adapter) {
  const wrapped = {
    ...adapter,
    lastError: null,
    async fetchAll(...args) {
      try {
        const readings = await adapter.fetchAll(...args);
        return Array.isArray(readings) ? readings : [];
      } catch (err) {
        // Logged at aggregator level via lastError; never propagate.
        wrapped.lastError = { message: String(err && err.message || err), at: new Date().toISOString() };
        return [];
      }
    },
  };
  return wrapped;
}
