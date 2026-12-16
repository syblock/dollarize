// Browser replacement for nerkh/src/state.js (node:fs) backed by storage.local.
// Same exports and state shape, plus one rule: lastGood entries expire, so a
// real large market move cannot get every source rejected forever.

export const STATE_KEY = 'nerkhState';
export const LAST_GOOD_TTL_MS = 72 * 60 * 60 * 1000;

const storage = () => (globalThis.browser ?? globalThis.chrome).storage.local;

function freshOnly(lastGood, now = Date.now()) {
  return Object.fromEntries(
    Object.entries(lastGood).filter(([, v]) => now - Date.parse(v.at) < LAST_GOOD_TTL_MS)
  );
}

export async function loadState() {
  const data = (await storage().get(STATE_KEY))[STATE_KEY] || {};
  return {
    lastGood: freshOnly(data.lastGood || {}),
    sources: data.sources || {},
    cache: data.cache || null,
  };
}

export async function saveState(state) {
  const { lastGood = {}, sources = {}, cache = null } = state;
  await storage().set({ [STATE_KEY]: { lastGood, sources, cache } });
}

export function getLastGood(state, sourceId, key) {
  return state.lastGood?.[`${sourceId}:${key}`] || null;
}

export function setLastGood(state, sourceId, key, reading) {
  const slot = `${sourceId}:${key}`;
  const prev = state.lastGood[slot];
  const same = prev && prev.price === reading.price;
  state.lastGood[slot] = {
    price: reading.price,
    at: reading.at,
    unit: 'toman',
    market: reading.market || 'free',
    count: same ? (prev.count || 1) + 1 : 1,
  };
}

export function getLastGoodGlobal(state, key) {
  let best = null;
  for (const [slot, v] of Object.entries(state.lastGood || {})) {
    if (!slot.endsWith(`:${key}`)) continue;
    if (!best || v.at > best.at) best = { ...v, slot };
  }
  return best;
}

const statsFor = (state, id) => (state.sources[id] ||= { ok: 0, badData: 0, errors: 0 });

export function recordSourceOk(state, sourceId) {
  const s = statsFor(state, sourceId);
  s.ok += 1;
  s.lastSuccessAt = new Date().toISOString();
}

export function recordSourceError(state, sourceId, message) {
  const s = statsFor(state, sourceId);
  s.errors += 1;
  s.lastError = { message: String(message), at: new Date().toISOString() };
}

export function recordSourceBadData(state, sourceId, key, reason) {
  const s = statsFor(state, sourceId);
  s.badData += 1;
  s.lastBadData = { key, reason, at: new Date().toISOString() };
}
