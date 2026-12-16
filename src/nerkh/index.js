// Orchestrator: fetch all adapters -> validate -> aggregate -> update state.
// Used by the CLI (bin/nerkh.js).

import { sources } from './sources/index.js';
import { validateAll } from './validate.js';
import { aggregateAll } from './aggregate.js';
import { injectBaseCurrencies } from './base.js';
import { resolveKey } from './registry.js';
import * as cacheMod from './cache.js';
import * as stateMod from './state.js';

/**
 * fetchAllSources({ keys, cache, ttlMs }) -> { results, rejected, warnings, sources, fromCache }
 * keys: optional canonical-key filter; aliases (irt->toman, rial->irr) are
 * resolved, and readings for other keys are validated but filtered out of the
 * final output (state still learns from everything).
 * cache: when true (default), a fresh aggregated-result cache (state.cache,
 * TTL 60s / NERKH_CACHE_TTL_MS) is served instead of hitting the sites.
 * --no-cache passes cache:false — bypasses the read, still refreshes the cache.
 */
export async function fetchAllSources({ keys = null, cache = true, ttlMs } = {}) {
  const state = await stateMod.loadState();

  // Canonicalize requested keys once: output filtering must match results keys
  // (which are canonical), and 'irt' would otherwise silently drop.
  const canonKeys = keys && keys.length ? keys.map((k) => resolveKey(k) || k) : keys;

  if (cache) {
    const hit = cacheMod.getCached(state, ttlMs);
    if (hit) {
      let out = cacheMod.withCacheWarning(hit.results, hit.ageMs);
      if (canonKeys && canonKeys.length) {
        out = Object.fromEntries(canonKeys.filter((k) => out[k]).map((k) => [k, out[k]]));
      }
      return { results: out, rejected: [], warnings: [], sources: [], fromCache: true };
    }
  }

  const rawBatches = await Promise.all(
    sources.map(async (s) => {
      try {
        const readings = await s.fetchAll();
        return { source: s.id, readings: Array.isArray(readings) ? readings : [], lastError: s.lastError };
      } catch (err) {
        stateMod.recordSourceError(state, s.id, String(err?.message || err));
        return { source: s.id, readings: [], lastError: { message: String(err?.message || err) } };
      }
    })
  );

  const allRaw = rawBatches.flatMap((b) => b.readings);
  const { valid, rejected } = validateAll(allRaw, { state });

  for (const r of rejected) stateMod.recordSourceBadData(state, r.siteSlug, r.key, r.reason);
  for (const r of valid) {
    stateMod.setLastGood(state, r.source, r.key, r);
    stateMod.recordSourceOk(state, r.source);
  }

  const { results, warnings } = aggregateAll(valid, { state });

  // Surface dead sources per affected key — silence about a failed source
  // would read as consensus when one voice is missing.
  for (const b of rawBatches) {
    if (!b.lastError) continue;
    const covered = new Set(Object.values(sources.find((s) => s.id === b.source)?.mapping || {}));
    for (const key of Object.keys(results)) {
      if (covered.has(key)) {
        results[key].warnings.push(`${b.source} failed this run: ${b.lastError.message}`);
      }
    }
  }

  // Base-currency keys (toman/irt, irr) are definitional — inject unless a
  // source actually reported them. Before filtering and caching so both see them.
  injectBaseCurrencies(results);

  // key filter for output only (canonicalized — irt resolves to toman)
  let out = results;
  if (canonKeys && canonKeys.length) {
    out = Object.fromEntries(canonKeys.filter((k) => results[k]).map((k) => [k, results[k]]));
  }

  // Cache the full unfiltered toman results — any key subset can then be
  // served from cache without re-aggregating.
  cacheMod.setCached(state, results);
  await stateMod.saveState(state);

  return {
    results: out,
    rejected,
    warnings,
    sources: rawBatches.map((b) => ({
      source: b.source,
      readings: b.readings.length,
      lastError: b.lastError,
    })),
    fromCache: false,
  };
}

/**
 * testSource(id) — raw readings + validation for one adapter (T3.4 debug path).
 * Does not mutate state (validation runs against current state, read-only).
 */
export async function testSource(id) {
  const { getSource } = await import('./sources/index.js');
  const s = getSource(id);
  if (!s) return { error: `unknown source "${id}". known: ${sources.map((x) => x.id).join(', ')}` };

  const state = await stateMod.loadState();
  let raw = [];
  let fetchError = null;
  try {
    raw = (await s.fetchAll()) || [];
  } catch (err) {
    fetchError = String(err?.message || err);
  }
  const { valid, rejected } = validateAll(raw, { state });
  // safeAdapter degrades throws to [] — surface its lastError so test-source
  // users see why a source came back empty (fetchError only covers direct throws).
  return { source: s.id, unit: s.unit, mapping: s.mapping, raw, valid, rejected, fetchError, adapterError: s.lastError };
}
