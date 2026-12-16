// navasan.net adapter (T2.4). Two paths:
// 1) api.navasan.tech JSON API when NAVASAN_KEY env is set (official, needs key).
// 2) token-free JSON `www.navasan.net/last_currencies.php` (discovered 2026-11-08:
//    the homepage fills its table via $.getJSON on this endpoint; 174 items, no
//    token/cookie needed, values in TOMAN). This is the default path — better
//    than HTML scraping. The homepage HTML itself ships empty values (JS-filled),
//    so there is no useful static-HTML fallback.
//
// Gold/coin: hourly.php carries sekkeh but with a broken scale (260000 vs real
// ~260M) — deliberately not mapped; currency + bitcoin only.
// Timestamps: `date` = unix epoch seconds. Market: free (usd 266000 matches
// the free-market consensus of tgju/alanchand/bonbast).

import { fetchJson } from '../fetcher.js';
import { makeReading } from '../source.js';

const LAST_URL = 'https://www.navasan.net/last_currencies.php';
const API_URL = 'https://api.navasan.tech/latest/';

// site code -> canonical key (registry). Values toman as-is.
const MAPPING = {
  usd: 'usd',
  eur: 'eur',
  gbp: 'gbp',
  try: 'try',
  aed: 'aed',
  btc: 'bitcoin',
};

function toNum(v) {
  const n = String(v).replace(/[,\s٬]/g, '');
  return /^\d+(\.\d+)?$/.test(n) ? parseFloat(n) : NaN;
}

// last_currencies.php: { usd: {value:266000, date:1794072769}, ... }
async function fromLastCurrencies() {
  const data = await fetchJson(LAST_URL, {
    headers: { 'X-Requested-With': 'XMLHttpRequest', Referer: 'https://www.navasan.net/' },
  });
  if (!data || typeof data !== 'object') throw new Error('navasan: bad last_currencies payload');

  const readings = [];
  for (const [code, key] of Object.entries(MAPPING)) {
    const item = data[code];
    if (!item) continue;
    const value = toNum(item.value);
    if (!Number.isFinite(value)) continue;
    const at = Number.isFinite(item.date) && item.date > 1e9
      ? new Date(item.date * 1000).toISOString()
      : new Date().toISOString();
    readings.push(makeReading('navasan', key, value, { unit: 'toman', market: 'free', at, fromApi: true }));
  }
  if (!readings.length) throw new Error('navasan: no mapped keys in payload');
  return readings;
}

// api.navasan.tech/latest/ with key: [{key:'usd_sell', value:'266,000'}, ...]
async function fromOfficialApi(apiKey) {
  const data = await fetchJson(`${API_URL}?api_key=${encodeURIComponent(apiKey)}`);
  const items = Array.isArray(data) ? data : (data && typeof data === 'object' ? Object.values(data) : []);
  const readings = [];
  for (const item of items) {
    const key = MAPPING[item?.key];
    if (!key) continue;
    const value = toNum(item.value);
    if (!Number.isFinite(value)) continue;
    readings.push(makeReading('navasan', key, value, { unit: 'toman', market: 'free', at: new Date().toISOString(), fromApi: true }));
  }
  if (!readings.length) throw new Error('navasan api: no mapped keys');
  return readings;
}

export const navasan = {
  id: 'navasan',
  name: 'Navasan (navasan.net)',
  unit: 'toman',
  marketDefault: 'free',
  mapping: MAPPING,
  fetchAll: async () => {
    const apiKey = process.env.NAVASAN_KEY;
    if (apiKey) {
      try {
        const readings = await fromOfficialApi(apiKey);
        if (readings.length) return readings;
      } catch {
        // official API failed (bad key/quota) — fall through to open endpoint
      }
    }
    return fromLastCurrencies();
  },
};
