// alanchand.com adapter (T2.2). Probed live 2026-11-08:
// - `api.alanchand.com/api/currencies-price` needs a token (401 without) — dead end.
// - `alanchand.com/live?k=...` is an open JSON API (no token) but IGNORES the k
//   list and always returns a default ticker (c.usd, c.eur, g.18ayar, g.sekkeh,
//   x.usdt, g.usd_xau, ...) — partial coverage.
// - Full coverage lives in 3 HTML pages: /currencies-price (c.*), /gold-price
//   (g.*), /crypto-price (x.*). Prices are PERSIAN digits, sell = data-f="s".
// Strategy: live JSON first, HTML pages only for keys it missed (saves requests).
//
// Units: everything TOMAN, market آزاد (free). Crypto (x.btc) is already
// toman-converted on the site (unlike tgju) — no USD cross needed.

import { fetchJson, fetchHtml } from '../fetcher.js';
import { makeReading } from '../source.js';

const LIVE_URL = 'https://alanchand.com/live?k='; // k ignored by site, kept for future fix

const PAGES = {
  'https://alanchand.com/currencies-price': ['c.usd', 'c.eur', 'c.gbp', 'c.try', 'c.aed'],
  'https://alanchand.com/gold-price': ['g.bahar', 'g.sekkeh', 'g.18ayar'],
  'https://alanchand.com/crypto-price': ['x.btc'],
};

// site slug -> canonical key (registry)
const MAPPING = {
  'c.usd': 'usd',
  'c.eur': 'eur',
  'c.gbp': 'gbp',
  'c.try': 'try',
  'c.aed': 'aed',
  'g.bahar': 'gold-seke-bahar',
  'g.sekkeh': 'gold-seke-emami', // sekkeh = Emami coin on alanchand (260M live == tgju sekee)
  'g.18ayar': 'gold-geram18',
  'x.btc': 'bitcoin',
};

// Persian/Arabic digits + separators -> number (mirror of validate.js toNumber)
function toNum(v) {
  const s = String(v)
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[,\s٬]/g, '');
  return /^\d+(\.\d+)?$/.test(s) ? parseFloat(s) : NaN;
}

async function fromLive() {
  const data = await fetchJson(LIVE_URL);
  const items = data?.items;
  if (!items || typeof items !== 'object') throw new Error('alanchand live: missing .items');
  const at = data.ts ? new Date(data.ts * 1000).toISOString() : undefined;
  const readings = [];
  for (const [slug, key] of Object.entries(MAPPING)) {
    const item = items[slug];
    if (!item) continue;
    const value = Number.isFinite(item.n) ? item.n : toNum(item.s);
    if (!Number.isFinite(value)) continue;
    readings.push(makeReading('alanchand', key, value, { unit: 'toman', market: 'free', at, fromApi: true }));
  }
  return readings;
}

// sell price ("s") per slug; only fetches pages still missing keys
async function fromHtml(needed) {
  const readings = [];
  for (const [pageUrl, keys] of Object.entries(needed)) {
    let html;
    try {
      html = await fetchHtml(pageUrl);
    } catch {
      continue; // one dead page shouldn't kill the other pages
    }
    const want = keys.join('|').replace(/\./g, '\\.');
    // value sits in <b> or <span>, sometimes with class attrs before data-live —
    // match on the data-live/data-f attrs themselves, not the enclosing tag
    const re = new RegExp(`data-live="(${want})" data-f="s"[^>]*>([^<]+)<`, 'g');
    let m;
    const seen = new Set(); // pages repeat rows (hero + table) — one reading per key
    while ((m = re.exec(html)) !== null) {
      const slug = m[1];
      if (seen.has(slug)) continue;
      const value = toNum(m[2]);
      if (!Number.isFinite(value)) continue;
      seen.add(slug);
      readings.push(makeReading('alanchand', MAPPING[slug], value, { unit: 'toman', market: 'free' }));
    }
  }
  return readings;
}

export const alanchand = {
  id: 'alanchand',
  name: 'AlanChand (alanchand.com)',
  unit: 'toman',
  marketDefault: 'free',
  mapping: MAPPING,
  fetchAll: async () => {
    let readings = [];
    try {
      readings = await fromLive();
    } catch {
      // live endpoint down -> HTML covers everything anyway
    }
    const have = new Set(readings.map((r) => r.key));
    const needed = {};
    for (const [pageUrl, keys] of Object.entries(PAGES)) {
      const miss = keys.filter((k) => !have.has(MAPPING[k]));
      if (miss.length) needed[pageUrl] = miss;
    }
    if (Object.keys(needed).length) readings.push(...(await fromHtml(needed)));
    return readings;
  },
};
