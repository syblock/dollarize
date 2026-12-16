// Confidence scoring (T1.5, PLAN.md decision #6). Heuristic start; refined later.
// Factors:
//   freshness   — decay with age, floor at 0
//   transport   — clean API > fragile HTML
//   market      — free-market full credit, gov/hawala discounted
//   agreement   — how many other validated sources sit within tolerance band
//   frozen      — repeated identical value for N fetches decays confidence
//   reliability — source success/badData stats from state (starts 0.8 neutral)

const AGE_DECAY_HALF_LIFE_MS = 12 * 60 * 60 * 1000; // 12h halving
const AGE_FLOOR = 0.1;
const AGREEMENT_TOLERANCE = 0.02; // within 2% of consensus counts as agreement
const FROZEN_N = 5;               // N identical fetches -> start decaying

function freshnessScore(at) {
  const age = Date.now() - new Date(at).getTime();
  if (age <= 0) return 1;
  return Math.max(AGE_FLOOR, Math.pow(0.5, age / AGE_DECAY_HALF_LIFE_MS));
}

function transportScore(fromApi) {
  return fromApi ? 1 : 0.7;
}

function marketScore(market) {
  return market === 'free' ? 1 : 0.5;
}

function frozenScore(count) {
  if (!count || count < FROZEN_N) return 1;
  return Math.max(0.3, 1 - (count - FROZEN_N + 1) * 0.1);
}

function reliabilityScore(stats) {
  if (!stats || (stats.ok + stats.badData + stats.errors) < 5) return 0.8; // neutral start
  const total = stats.ok + stats.badData + stats.errors;
  return Math.min(1, Math.max(0.1, stats.ok / total));
}

/**
 * agreementScore(price, otherValidPrices) — ramp (refined T4.5, run 9):
 *   no other sources      -> 0.5 (unconfirmed; aggregator caps single-source keys)
 *   >=1 other in band     -> 0.4 + 0.2 per agreeing source, cap 1
 *                            (1 agree 0.6, 2 agree 0.8, 3 agree 1.0 — full
 *                             confidence now needs 3 agreeing sources, not 2)
 *   others exist, none in band -> 0.2 (this price contradicts the pack)
 */
export function agreementCount(price, otherPrices) {
  if (!otherPrices.length) return 0;
  const band = price * AGREEMENT_TOLERANCE;
  return otherPrices.filter((p) => Math.abs(p - price) <= band).length;
}

export function agreementScore(price, otherPrices) {
  if (!otherPrices.length) return 0.5;
  const agree = agreementCount(price, otherPrices);
  if (agree === 0) return 0.2;
  return Math.min(1, Math.round((0.4 + agree * 0.2) * 100) / 100);
}

/**
 * scoreReading(validatedReading, { others, state }) -> 0..1
 * others: validated prices for same key from other sources.
 */
export function scoreReading(reading, { others = [], state = null } = {}) {
  const stats = state?.sources?.[reading.source];
  const frozenCount = state?.lastGood?.[`${reading.source}:${reading.key}`]?.count || 0;
  // Frozen decay is a stale-page suspicion (decision #5). When >=2 other
  // validated sources sit inside the agreement band, the value is confirmed
  // as the live market price, not a frozen page — a genuinely static market
  // would otherwise decay toward the floor across runs (run-9/run-10 note).
  const agree = agreementCount(reading.price, others);
  const parts = {
    freshness: freshnessScore(reading.at),
    transport: transportScore(reading.fromApi),
    market: marketScore(reading.market),
    agreement: agreementScore(reading.price, others),
    frozen: agree >= 2 ? 1 : frozenScore(frozenCount),
    reliability: reliabilityScore(stats),
  };
  // weighted geometric-ish mean: agreement is a multiplier, others averaged
  const avg = (parts.freshness + parts.transport + parts.market + parts.reliability) / 4;
  const score = avg * parts.agreement * parts.frozen;
  return Math.round(Math.min(1, Math.max(0, score)) * 100) / 100;
}
