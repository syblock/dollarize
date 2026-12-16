// tgju.org adapter (T2.1). API first (PLAN.md decision #2): the single
// call1.tgju.org/ajax.json payload covers currencies, gold, coins and crypto —
// 1052 items, no key needed. HTML fallback (www.tgju.org/currency) covers the
// currency table only; gold/coin keys are API-only here.
//
// Units: everything except crypto-* is RIAL (divide by 10 at validate).
// crypto-* prices are quoted in USD — converted to toman here using the USD
// reading from the same payload, and marked fromApi.
// Timestamps: market rows carry a trade-date ts (00:00:00 Tehran) — that's a
// market day, not a tick time; per PLAN decision #5 we stamp at fetch time.
// Crypto rows carry a real tick time, used as-is.

import { DateTime } from 'luxon';
import { fetchJson, fetchHtml } from '../fetcher.js';
import { makeReading } from '../source.js';

const API_URL = 'https://call1.tgju.org/ajax.json';
const HTML_URL = 'https://www.tgju.org/currency';

// site slug -> canonical key (registry). Crypto handled separately (USD unit).
const MAPPING = {
  price_dollar_rl: 'usd',
  price_eur: 'eur',
  price_gbp: 'gbp',
  price_try: 'try',
  price_aed: 'aed',
  sekeb: 'gold-seke-bahar',
  sekee: 'gold-seke-emami',
  geram18: 'gold-geram18',
};

const CRYPTO = { 'crypto-bitcoin': 'bitcoin' };

function parseTehranTs(ts) {
  const dt = DateTime.fromFormat(String(ts), 'yyyy-MM-dd HH:mm:ss', { zone: 'Asia/Tehran' });
  return dt.isValid ? dt.toJSDate() : null;
}

function toNum(v) {
  const n = String(v).replace(/[,\s٬]/g, '');
  return /^\d+(\.\d+)?$/.test(n) ? parseFloat(n) : NaN;
}

async function fromApi() {
  const data = await fetchJson(API_URL);
  const cur = data?.current;
  if (!cur || typeof cur !== 'object') throw new Error('tgju api: missing .current');

  const readings = [];
  const usdToman = (() => {
    const d = cur.price_dollar_rl;
    if (!d) return NaN;
    const n = toNum(d.p);
    return Number.isFinite(n) ? n / 10 : NaN;
  })();

  for (const [slug, key] of Object.entries(MAPPING)) {
    const item = cur[slug];
    if (!item) continue;
    const value = toNum(item.p);
    if (!Number.isFinite(value)) continue;
    // date-only ts ("... 00:00:00") = trade date, not tick time -> stamp at fetch
    const isDateOnly = / 00:00:00$/.test(String(item.ts));
    const tsDate = parseTehranTs(item.ts);
    const at = isDateOnly || !tsDate ? new Date().toISOString() : tsDate.toISOString();
    readings.push(makeReading('tgju', key, value, { unit: 'rial', market: 'free', at, fromApi: true }));
  }

  // crypto: quoted in USD; convert to toman with the USD reading from the same payload
  for (const [slug, key] of Object.entries(CRYPTO)) {
    const item = cur[slug];
    if (!item || !Number.isFinite(usdToman)) continue;
    const usd = toNum(item.p);
    if (!Number.isFinite(usd)) continue;
    const tsDate = parseTehranTs(item.ts);
    readings.push(makeReading('tgju', key, usd * usdToman, {
      unit: 'toman', market: 'free',
      at: tsDate?.toISOString() || new Date().toISOString(), fromApi: true,
    }));
  }
  return readings;
}

async function fromHtml() {
  const html = await fetchHtml(HTML_URL);
  const readings = [];
  const rowRe = /<tr[^>]*data-market-row="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/g;
  let m;
  while ((m = rowRe.exec(html)) !== null) {
    const slug = m[1];
    const key = MAPPING[slug];
    if (!key) continue;
    const pm = m[0].match(/data-price="([^"]+)"/); // attr sits on <tr> opening tag
    if (!pm) continue;
    const value = toNum(pm[1]);
    if (!Number.isFinite(value)) continue;
    readings.push(makeReading('tgju', key, value, { unit: 'rial', market: 'free', at: new Date().toISOString(), fromApi: false }));
  }
  return readings;
}

export const tgju = {
  id: 'tgju',
  name: 'TGJU (tgju.org)',
  unit: 'rial',
  marketDefault: 'free',
  mapping: { ...MAPPING, ...CRYPTO },
  fetchAll: async () => {
    try {
      const readings = await fromApi();
      if (readings.length) return readings;
    } catch {
      // fall through to HTML
    }
    return fromHtml();
  },
};
