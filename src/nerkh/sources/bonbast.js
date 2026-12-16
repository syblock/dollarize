// bonbast.com adapter (T2.3). Probed live 2026-11-08:
// - No API. Data loads via JS: homepage HTML embeds a one-shot token
//   `param: "<hash>,<nonce>,<datetime>"`; POST it (form-encoded, same session
//   cookies) to /json -> JSON keyed by cell id: usd1/usd2 (sell/buy), eur1/2,
//   gbp1/2, try1/2, aed1/2, gol18, azadi1, emami1, bitcoin, ... (~80 keys).
//   Expired/used token -> {"reset":"1"}: refetch homepage for a fresh token
//   and retry once.
// - Values TOMAN, free market (بازار آزاد), sell column (id suffix "1") is the
//   practical price. azadi1 == Bahar Azadi full (251M live == alanchand g.bahar),
//   emami1 == Emami full.
// - bitcoin is USD-quoted (75,602 live) — converted with same-payload usd1.
// - No tick timestamp; last_modified is a site-wide string → stamp at fetch
//   per PLAN decision #5.

import { fetchUrl } from '../fetcher.js';
import { makeReading } from '../source.js';

const BASE = 'https://bonbast.com';

const CURRENCY = {
  usd: 'usd',
  eur: 'eur',
  gbp: 'gbp',
  try: 'try',
  aed: 'aed',
};

const GOLD = {
  gol18: 'gold-geram18',
  azadi1: 'gold-seke-bahar',
  emami1: 'gold-seke-emami',
};

function toNum(v) {
  const s = String(v).replace(/[,\s٬]/g, '');
  return /^\d+(\.\d+)?$/.test(s) ? parseFloat(s) : NaN;
}

async function getToken() {
  const { body, setCookie } = await fetchUrl(BASE);
  const m = body.match(/param: ?"([a-f0-9]{32},[A-Za-z0-9]+,[0-9-]+)"/);
  if (!m) throw new Error('bonbast: token param not found in homepage HTML');
  return { param: m[1], cookie: setCookie };
}

// POST /json; on reset (stale token) refetch homepage and retry once.
async function fetchData() {
  for (let i = 0; i < 2; i++) {
    const { param, cookie } = await getToken();
    const { body } = await fetchUrl(`${BASE}/json`, {
      method: 'POST',
      body: new URLSearchParams({ param }).toString(),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `${BASE}/`,
        ...(cookie ? { Cookie: cookie } : {}),
      },
    });
    const data = JSON.parse(body); // JSON.parse only — untrusted data, no eval
    if (data.reset || data.rest) continue; // token stale/used → fresh page, retry
    if (data.usd1) return data;
  }
  throw new Error('bonbast: /json returned reset twice');
}

export const bonbast = {
  id: 'bonbast',
  name: 'BonBast (bonbast.com)',
  unit: 'toman',
  marketDefault: 'free',
  mapping: {
    ...Object.fromEntries(Object.entries(CURRENCY).map(([k, v]) => [k, v])),
    ...GOLD,
    bitcoin: 'bitcoin',
  },
  fetchAll: async () => {
    const data = await fetchData();
    const at = new Date().toISOString(); // no per-row tick time on bonbast
    const readings = [];

    const usdToman = toNum(data.usd1); // for the USD-quoted bitcoin cross

    for (const [prefix, key] of Object.entries(CURRENCY)) {
      const value = toNum(data[`${prefix}1`]); // sell column
      if (!Number.isFinite(value)) continue;
      readings.push(makeReading('bonbast', key, value, { unit: 'toman', market: 'free', at, fromApi: true }));
    }
    for (const [slug, key] of Object.entries(GOLD)) {
      const value = toNum(data[slug]);
      if (!Number.isFinite(value)) continue;
      readings.push(makeReading('bonbast', key, value, { unit: 'toman', market: 'free', at, fromApi: true }));
    }
    if (Number.isFinite(usdToman) && usdToman > 0) {
      const btcUsd = toNum(data.bitcoin);
      if (Number.isFinite(btcUsd)) {
        readings.push(makeReading('bonbast', 'bitcoin', btcUsd * usdToman, {
          unit: 'toman', market: 'free', at, fromApi: true,
        }));
      }
    }
    return readings;
  },
};
