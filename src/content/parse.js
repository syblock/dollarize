// Pure text helpers. normalize() is 1:1 per character, so match indices are valid in the original string.

export const normalize = (s) =>
  s
    .replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x06f0)
    .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x0660)
    .replace(/[\u200b-\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/ي/g, 'ی');

const MAG = { هزار: 1e3, میلیون: 1e6, میلیارد: 1e9 };
const MAGS = '(?:هزار|میلیون|میلیارد)(?!\\p{L})';
const UNIT = '(?:(?:تومان|تومن|ریال)(?!\\p{L})|﷼|(?<![A-Za-z])(?:IRR|IRT)(?![A-Za-z]))';
const NUM = '\\d+(?:[,٬،٫./]\\d+)*';
const QTY = `${NUM}(?:\\s*${MAGS}(?:\\s*و\\s*${NUM}\\s*${MAGS})*)?`;
const RANGE = `(${QTY})(?:(\\s*(?:تا|الی|[-–—~])\\s*(?:از\\s+)?)(${QTY}))?`;

const re = (src) => new RegExp(src, 'dgu');

export const divisorOf = (unit) => (/ریال|﷼|IRR|rial/i.test(unit) ? 10 : 1);

// A whole node that is only "[magnitude] [unit] [/ suffix]".
export const UNIT_ONLY = new RegExp(`^\\s*(?:(${MAGS})\\s*)?(${UNIT})(\\s*[/(].*)?\\s*$`, 'isu');
// A text node that continues the sentence right after a number: "تومان» اعتبار".
export const UNIT_LEADING = new RegExp(`^\\s*(?:(${MAGS})\\s*)?(${UNIT})`, 'iu');
export const MAG_ONLY = new RegExp(`^\\s*(${MAGS})\\s*$`, 'u');
export const UNIT_ANY = new RegExp(UNIT, 'iu');
export const magValue = (word) => MAG[word] || 1;

const hasMag = (s) => /هزار|میلیون|میلیارد/.test(s);

/** Value of one number token; null when it is not a plain amount (date, phone, version...). */
function numberValue(token, withMag) {
  let s = token;
  if (/^0\d{6,}$/.test(s)) return null;
  if (!withMag) {
    s = s.replace(/[,٬،٫](?=\d{3}(?!\d))/g, '');
  } else {
    s = s.replace(/[,٬،](?=\d{3}(?!\d))/g, '');
  }
  return /^\d+(?:[٫./]\d+)?$/.test(s) ? Number(s.replace(/[٫/]/, '.')) : null;
}

/** "2 میلیارد و 500 میلیون" -> 2.5e9. `scale` applies a magnitude living outside the string. */
function quantityValue(q, scale = 1) {
  let total = 0;
  for (const [, token, word] of q.matchAll(new RegExp(`(${NUM})\\s*(${MAGS})?`, 'gu'))) {
    const n = numberValue(token, !!word || scale > 1);
    if (n === null) return null;
    total += n * (word ? MAG[word] : scale);
  }
  return total;
}

/** Turn a RANGE match into [{start, end, value}], or null. */
function quantities(m, scale) {
  const out = [];
  for (const g of [1, 3]) {
    if (m[g] === undefined) continue;
    const value = quantityValue(m[g], scale);
    if (value === null) return null;
    out.push({ start: m.indices[g][0], end: m.indices[g][1], value, mag: hasMag(m[g]) });
  }
  // "۵ تا ۱۰ میلیون": the first number shares the magnitude of the second.
  const [a, b] = out;
  if (b && b.mag && !a.mag && a.value < 1000) {
    const word = m[3].match(/هزار|میلیون|میلیارد/)[0];
    a.value *= MAG[word];
  }
  return out;
}

/**
 * Prices whose currency is in the same string.
 * Each hit: { qty: [{start,end,value}], cut: [start,end] (the currency word), divisor }.
 */
export function inlinePrices(norm) {
  const hits = [];
  const collect = (source, unitGroup) => {
    for (const m of norm.matchAll(re(source))) {
      const groups = unitGroup === 1 ? shift(m) : m;
      const qty = quantities(groups);
      if (!qty) continue;
      const [from, to] = m.indices[unitGroup === 1 ? 1 : 4];
      const cut = unitGroup === 1 ? [from, qty[0].start] : [qty.at(-1).end, to];
      hits.push({ qty, cut, divisor: divisorOf(m[unitGroup === 1 ? 1 : 4]) });
    }
  };
  collect(`(?<![\\d,٬،٫./+])${RANGE}\\s*(${UNIT})`, 4);
  if (!hits.length) collect(`(${UNIT})\\s*:?\\s*${RANGE}(?![\\d,٬،٫./%٪])`, 1);
  return hits;
}

// Re-index a "unit first" match so groups 1..3 are the range again.
const shift = (m) => {
  const out = [m[0], m[2], m[3], m[4]];
  out.indices = [m.indices[0], m.indices[2], m.indices[3], m.indices[4]];
  return out;
};

const FILLER = /^(?:[\p{L}\s]{0,20}:)?(?:\s|از|تا|الی|قیمت|فقط|شروع|[-–—~:،])*$/u;

/** Numbers in a string that holds nothing but a price (currency, if any, lives elsewhere). */
export function barePrices(norm, scale = 1) {
  const matches = [...norm.matchAll(re(RANGE))];
  if (!matches.length) return null;
  let rest = '';
  let last = 0;
  const qty = [];
  for (const m of matches) {
    rest += norm.slice(last, m.index) + ' ';
    last = m.index + m[0].length;
    const q = quantities(m, scale);
    if (!q) return null;
    qty.push(...q);
  }
  rest += norm.slice(last);
  return FILLER.test(rest) ? qty : null;
}

/** How many price-sized numbers a text holds. */
export const countPrices = (norm) =>
  (norm.match(/\d{1,3}(?:[,٬،٫]\d{3})+|\d{3,}|\d+(?:[٫./]\d+)?\s*(?:هزار|میلیون|میلیارد)/g) || [])
    .length;

export function formatUsd(v) {
  if (v < 0.01) return '<$0.01';
  const digits = v >= 999.995 ? 0 : 2;
  return (
    '≈ $' +
    v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
  );
}

/** LTR-isolated so it sits correctly inside RTL text. */
export const isolate = (s) => `\u2066${s}\u2069`;
