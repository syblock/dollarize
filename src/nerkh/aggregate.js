// Aggregation (T1.6, PLAN.md decision #7): ONE price per canonical key.
// Input: validated readings (toman, already through validate.js).
// Per key:
//   1. market filter (decision #3) — if any `free` readings exist, use only
//      those; otherwise fall back to gov/hawala with a warning.
//   2. score each reading via confidence.js (agreement vs the others for the key)
//   3. consensus = confidence-weighted MEDIAN (robust to one outlier)
//   4. outlier exclusion: readings beyond OUTLIER_FRACTION of consensus are
//      dropped from the final set, consensus recomputed, exclusion warned.
//   5. key confidence = median of contributing confidences; capped when only
//      one source answered (decision #7: still returned, never trusted fully).
// Output shape per decision #8.

import { scoreReading } from './confidence.js';

const OUTLIER_FRACTION = 0.10; // >10% from consensus = outlier for this key
const SINGLE_SOURCE_CAP = 0.5; // confidence cap when exactly one source answered
const OUTLIER_FLOOR = 0.15;    // confidence floor for the remaining set

function weightedMedian(items, valueOf, weightOf) {
  if (!items.length) return null;
  const sorted = [...items].sort((a, b) => valueOf(a) - valueOf(b));
  const total = sorted.reduce((s, it) => s + weightOf(it), 0);
  if (!(total > 0)) return median(sorted.map(valueOf));
  let acc = 0;
  for (const it of sorted) {
    acc += weightOf(it);
    if (acc >= total / 2) return valueOf(it);
  }
  return valueOf(sorted[sorted.length - 1]);
}

function median(nums) {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * aggregateAll(validReadings, { state }) -> { results, warnings }
 * validReadings: validated, in toman: [{ source, key, price, market, at, fromApi }]
 * results: { [key]: { price, unit, updatedAt, confidence, market, sources, warnings } }
 */
export function aggregateAll(validReadings, { state = null } = {}) {
  const warnings = [];
  const byKey = new Map();
  for (const r of validReadings) {
    if (!byKey.has(r.key)) byKey.set(r.key, []);
    byKey.get(r.key).push(r);
  }

  const results = {};
  for (const [key, all] of byKey) {
    const kw = [];

    // Market preference (decision #3): free wins if present.
    const free = all.filter((r) => r.market === 'free');
    let used = free;
    if (!free.length) {
      used = all;
      kw.push(`no free-market reading; using ${[...new Set(all.map((r) => r.market))].join(',')}`);
    } else if (free.length < all.length) {
      const dropped = all.length - free.length;
      kw.push(`dropped ${dropped} non-free-market reading(s) in favor of free`);
    }

    // Score with agreement: others = other used readings for this key.
    const scored = used.map((r) => ({
      r,
      conf: scoreReading(r, {
        others: used.filter((o) => o !== r).map((o) => o.price),
        state,
      }),
    }));

    // First pass consensus.
    let consensus = weightedMedian(scored, (it) => it.r.price, (it) => Math.max(it.conf, 0.05));

    // Outlier exclusion, one pass; recompute consensus from survivors.
    const outliers = scored.filter((it) => Math.abs(it.r.price - consensus) > consensus * OUTLIER_FRACTION);
    if (outliers.length && outliers.length < scored.length) {
      for (const it of outliers) {
        kw.push(`outlier excluded: ${it.r.source} ${it.r.price} (>10% from consensus ${Math.round(consensus)})`);
      }
      const kept = scored.filter((it) => !outliers.includes(it));
      scored.length = 0;
      scored.push(...kept);
      consensus = weightedMedian(scored, (it) => it.r.price, (it) => Math.max(it.conf, 0.05));
    }

    // Final price: confidence-weighted median of surviving readings.
    const price = consensus;

    // Key confidence: median of contributor confidences, floored so a heavy
    // outlier exclusion can't zero out a surviving consensus.
    let confidence = Math.max(median(scored.map((it) => it.conf)), OUTLIER_FLOOR);
    if (scored.length === 1) {
      confidence = Math.min(confidence, SINGLE_SOURCE_CAP);
      kw.push('single source; confidence capped');
    }
    confidence = Math.round(confidence * 100) / 100;

    // updatedAt: freshest contributing reading.
    const updatedAt = scored.map((it) => it.r.at).sort().at(-1);
    const markets = [...new Set(scored.map((it) => it.r.market))];

    results[key] = {
      // Full precision: rial sources divided by 10 and the average of two
      // middle readings are fractional; rounding here would leak into every
      // --unit conversion downstream.
      price,
      unit: 'toman',
      updatedAt,
      confidence,
      market: markets.length === 1 ? markets[0] : 'free',
      sources: scored.map((it) => ({
        source: it.r.source,
        price: it.r.price,
        confidence: it.conf,
        fetchedAt: it.r.at,
      })),
      warnings: kw,
    };
  }

  return { results, warnings };
}
