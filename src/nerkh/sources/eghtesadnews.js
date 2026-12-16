// eghtesadnews.com adapter (T2.5, re-discovered 2026-11-08). Old path
// /markets/currency-gold-coin is 404; the site now ships market widgets at
// /markets/dollar, /markets/gold, /markets/bitcoin — static HTML embedding a
// JSON symbol array:
//   {"id":"symbol-0","name":"دلار آمریکا","price":"۲۶۶٬۰۶۵","rawPrice":266065,...}
// rawPrice is numeric TOMAN, free market (matches consensus of the other 4
// sources). lastUpdate is Tehran time-of-day only (no date) — like the other
// no-date sources, readings are stamped at fetch time.
//
// Bitcoin page is USD-quoted (rawPrice 75651 ≈ USD rate) — converted at the
// adapter using the same-run usd reading from /markets/dollar, mirroring the
// tgju/bonbast pattern. Only keys present in the registry are mapped;
// everything else (مثقال، نیم سکه، اونس جهانی، آلت‌کوین‌ها) is skipped.

import { fetchHtml } from '../fetcher.js';
import { makeReading } from '../source.js';

const BASE = 'https://www.eghtesadnews.com/markets/';

// Persian label -> canonical key (registry).
const MAPPING = {
  'دلار آمریکا': 'usd',
  'یورو': 'eur',
  'پوند انگلستان': 'gbp',
  'لیر ترکیه': 'try',
  'درهم امارات': 'aed',
  'سکه امامی': 'gold-seke-emami',
  'سکه بهار آزادی': 'gold-seke-bahar',
  'گرم طلای ۱۸ عیار': 'gold-geram18',
  'بیت کوین': 'bitcoin', // USD-quoted, converted below
};

// Pull the symbol objects out of the page. The same JSON appears twice
// (once escaped inside a script string, once raw) — strip backslashes and
// match once; identical symbol ids overwrite each other.
function extractSymbols(html) {
  const flat = html.replace(/\\(.)/g, '$1');
  const re = /"id":"symbol-\d+","name":"([^"]+)","price":"[^"]*","rawPrice":(-?[0-9][0-9eE.+-]*|null)/g;
  const byKey = new Map();
  let m;
  while ((m = re.exec(flat)) !== null) {
    const [_, name, raw] = m;
    const value = raw === 'null' ? NaN : parseFloat(raw);
    if (Number.isFinite(value)) byKey.set(name, value);
  }
  return byKey;
}

async function fetchPage(page) {
  const html = await fetchHtml(BASE + page);
  const symbols = extractSymbols(html);
  if (!symbols.size) throw new Error(`eghtesadnews: no symbols on /markets/${page}`);
  return symbols;
}

export const eghtesadnews = {
  id: 'eghtesadnews',
  name: 'Eghtesadnews (eghtesadnews.com)',
  unit: 'toman',
  marketDefault: 'free',
  mapping: MAPPING,
  fetchAll: async () => {
    const at = new Date().toISOString();
    const currencies = await fetchPage('dollar');
    const gold = await fetchPage('gold');
    const crypto = await fetchPage('bitcoin');

    const usd = currencies.get('دلار آمریکا');
    const readings = [];
    for (const [label, key] of Object.entries(MAPPING)) {
      const src = key === 'bitcoin' ? crypto : (gold.has(label) ? gold : currencies);
      let value = src.get(label);
      if (!Number.isFinite(value)) continue;
      if (key === 'bitcoin') {
        // USD -> toman cross at the adapter (decision #4 spirit; same as tgju).
        if (!Number.isFinite(usd) || usd <= 0) continue;
        value = value * usd;
      }
      readings.push(makeReading('eghtesadnews', key, value, { unit: 'toman', market: 'free', at, fromApi: true }));
    }
    if (!readings.length) throw new Error('eghtesadnews: no mapped keys parsed');
    return readings;
  },
};
