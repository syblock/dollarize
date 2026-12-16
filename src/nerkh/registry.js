// Canonical currency registry. Every source adapter maps its site-specific
// slugs to these keys — site slugs never leak into output.
// All values are stored and reported in toman (see PLAN.md decision #4).
//
// min/max are plausible bounds in toman, used by src/validate.js to reject
// garbage readings (decision #5). They are sanity rails, not live prices:
// widen them before the real market ever touches them, since a reading outside
// bounds is silently dropped.

export const registry = {
  usd: {
    display: 'US Dollar',
    fa: 'دلار آمریکا',
    min: 10000,      // toman; sanity rail, well under any realistic free-market rate
    max: 5000000,
    aliases: ['dollar', 'dolar', 'price_dollar_rl', 'دلار'],
  },
  eur: {
    display: 'Euro',
    fa: 'یورو',
    min: 10000,
    max: 6000000,
    aliases: ['euro', 'price_eur', 'یورو'],
  },
  gbp: {
    display: 'British Pound',
    fa: 'پوند انگلیس',
    min: 10000,
    max: 7000000,
    aliases: ['pound', 'price_gbp', 'پوند'],
  },
  try: {
    display: 'Turkish Lira',
    fa: 'لیر ترکیه',
    min: 500,
    max: 300000,
    aliases: ['lira', 'price_try', 'لیر'],
  },
  aed: {
    display: 'UAE Dirham',
    fa: 'درهم امارات',
    min: 1000,
    max: 1500000,
    aliases: ['dirham', 'price_aed', 'درهم'],
  },
  toman: {
    display: 'Iranian Toman (base unit)',
    fa: 'تومان',
    min: 1,
    max: 100000000,
    aliases: ['irt', 'toman'],
  },
  irr: {
    display: 'Iranian Rial (derived: 0.1 toman)',
    fa: 'ریال',
    min: 0.01,
    max: 10000000,
    aliases: ['rial', 'ریال'],
  },
  'gold-seke-bahar': {
    display: 'Gold Coin — Bahar Azadi (full)',
    fa: 'سکه بهار آزادی',
    min: 1000000,
    max: 1000000000,
    aliases: ['seke-bahar', 'price_sekeb', 'سکه بهار آزادی'],
  },
  'gold-seke-emami': {
    display: 'Gold Coin — Emami (full)',
    fa: 'سکه امامی',
    min: 1000000,
    max: 1000000000,
    aliases: ['seke-emami', 'price_sekee', 'سکه امامی'],
  },
  'gold-geram18': {
    display: 'Gold 18k — per gram',
    fa: 'طلای ۱۸ عیار (گرم)',
    min: 100000,
    max: 100000000,
    aliases: ['geram18', 'gold-18', 'price_geram18', 'طلای ۱۸ عیار'],
  },
  bitcoin: {
    display: 'Bitcoin (USD value converted at market USD rate)',
    fa: 'بیت‌کوین',
    min: 1000,        // toman per BTC; effectively unbounded above
    max: 500000000000,
    aliases: ['btc'],
  },
};

// Resolved a canonical key from user input or a site slug via aliases.
export function resolveKey(input) {
  const k = String(input).trim().toLowerCase();
  if (registry[k]) return k;
  for (const [key, meta] of Object.entries(registry)) {
    if (meta.aliases.some((a) => a.toLowerCase() === k)) return key;
  }
  return null;
}

export function listKeys() {
  return Object.keys(registry);
}

export function getMeta(key) {
  return registry[key] || null;
}
