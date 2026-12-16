// Validation pipeline (T1.4, PLAN.md decision #5).
// Input: raw readings from adapters (value in source unit).
// Output: { valid: [...], rejected: [...] } — rejected readings carry `reason`
// and are NEVER returned to the user (loop rule: one confident price > garbage).
//
// Normalization happens here: reading.value is in reading.unit (rial|toman);
// converted to toman before bounds/jump checks (decision #4).

import { registry, getMeta } from './registry.js';
import { getLastGood } from './state.js';

export const MAX_AGE_MS = 24 * 60 * 60 * 1000;      // data older than this = stale
export const JUMP_FRACTION = 0.25;                   // >25% move vs last-known-good = suspect

function toNumber(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    // Persian/Arabic digits + separators common on Iranian sites
    const fa = v.replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
                .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
                .replace(/[,\s٬]/g, '');
    if (/^-?\d+(\.\d+)?$/.test(fa)) return parseFloat(fa);
  }
  return NaN;
}

function normalizeToToman(value, unit) {
  if (unit === 'rial') return value / 10;
  return value;
}

/**
 * validateReading(raw, { state }) -> { ok: true, price, reading } | { ok: false, reason }
 * raw: { siteSlug, key, value, unit, market, at, fromApi }
 */
export function validateReading(raw, { state = null } = {}) {
  const { siteSlug, key } = raw;

  if (!key || !getMeta(key)) return { ok: false, reason: `unknown key ${key}` };

  const value = toNumber(raw.value);
  if (!Number.isFinite(value) || value <= 0) {
    return { ok: false, reason: `non-numeric or non-positive value (${String(raw.value).slice(0, 20)})` };
  }

  const unit = raw.unit === 'rial' ? 'rial' : 'toman';
  const price = normalizeToToman(value, unit);

  const meta = registry[key];
  if (price < meta.min || price > meta.max) {
    return { ok: false, reason: `out of bounds: ${price} not in [${meta.min}, ${meta.max}] toman` };
  }

  const at = raw.at ? new Date(raw.at) : null;
  if (!at || Number.isNaN(at.getTime())) {
    return { ok: false, reason: `bad timestamp ${String(raw.at).slice(0, 30)}` };
  }
  const age = Date.now() - at.getTime();
  if (age > MAX_AGE_MS) {
    return { ok: false, reason: `stale: data age ${Math.round(age / 3600000)}h > 24h` };
  }

  if (state) {
    const last = getLastGood(state, siteSlug, key);
    if (last && last.price > 0) {
      const jump = Math.abs(price - last.price) / last.price;
      if (jump > JUMP_FRACTION) {
        return { ok: false, reason: `jump ${(jump * 100).toFixed(0)}% vs last-known-good ${last.price}` };
      }
    }
  }

  return {
    ok: true,
    price, // toman, integer-ish
    reading: {
      source: siteSlug,
      key,
      price,
      unit: 'toman',
      market: raw.market || 'free',
      at: raw.at,
      fromApi: !!raw.fromApi,
    },
  };
}

/**
 * validateAll(rawReadings, { state }) -> { valid, rejected }
 * rejected: [{ ...raw, reason }]
 */
export function validateAll(rawReadings, { state = null } = {}) {
  const valid = [];
  const rejected = [];
  for (const raw of rawReadings) {
    const r = validateReading(raw, { state });
    if (r.ok) {
      valid.push(r.reading);
    } else {
      rejected.push({ ...raw, reason: r.reason });
    }
  }
  return { valid, rejected };
}
