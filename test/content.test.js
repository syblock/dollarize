import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createDollarizer } from '../src/content/dollarizer.js';
import { formatUsd } from '../src/content/parse.js';
import { run } from '../src/content/index.js';

const RATE = 100_000;

function page(html, pseudo = {}) {
  const dom = new JSDOM(`<!doctype html><body>${html}</body>`);
  const { window } = dom;
  // jsdom has no pseudo-element styles: emulate from a { ".selector::after": '"text"' } map.
  const real = window.getComputedStyle.bind(window);
  window.getComputedStyle = (el, which) => {
    if (!which) return real(el);
    const hit = Object.entries(pseudo).find(([k]) => {
      const [selector, side] = k.split('::');
      return which === '::' + side && el.matches(selector);
    });
    return { content: hit ? hit[1] : 'none' };
  };
  const doc = window.document;
  const dollarizer = createDollarizer(doc);
  const $ = (s) => doc.querySelector(s);
  return { window, doc, dollarizer, $ };
}

/** Visible text: hidden carriers and isolate marks removed. */
function shown(el) {
  const clone = el.cloneNode(true);
  clone.querySelectorAll('[data-dlz-hide]').forEach((n) => n.remove());
  return clone.textContent.replace(/[⁦⁩]/g, '').replace(/\s+/g, ' ').trim();
}

const tick = () => new Promise((r) => setTimeout(r, 180));

/** Convert, check, then check that switching off restores the markup byte for byte. */
function check(html, expected, { pseudo, hidden } = {}) {
  const p = page(`<div id="t">${html}</div>`, pseudo);
  const before = p.doc.body.innerHTML;
  const nodes = [...p.doc.body.querySelectorAll('*')];
  p.dollarizer.update(RATE);
  assert.equal(shown(p.$('#t')), expected);
  if (hidden !== undefined) assert.equal(p.doc.querySelectorAll('[data-dlz-hide]').length, hidden);
  assert.deepEqual([...p.$('#t').parentElement.querySelectorAll('*')], nodes, 'page nodes untouched');
  p.dollarizer.update(null);
  assert.equal(p.doc.body.innerHTML, before);
  assert.equal(p.doc.querySelector('style'), null);
  return p;
}

test('formatting', () => {
  assert.equal(formatUsd(12.4), '≈ $12.40');
  assert.equal(formatUsd(12345.6), '≈ $12,346');
  assert.equal(formatUsd(999.999), '≈ $1,000');
  assert.equal(formatUsd(0.001), '<$0.01');
});

test('digikala: dds-icon, sibling old price, discount', () => {
  check(
    `<div><div><div class="line-through"><span>۲,۰۰۰,۰۰۰</span></div><div><span>۵٪</span></div></div>
     <div><span>۱,۲۴۰,۰۰۰</span><dds-icon name="value-toman"></dds-icon></div></div>`,
    '≈ $20.00۵٪ ≈ $12.40',
    { hidden: 1 },
  );
});

test('digikala: icon before number', () => {
  check('<div><dds-icon name="value-toman"></dds-icon><span>۵۰۰,۰۰۰</span></div>', '≈ $5.00', { hidden: 1 });
});

test('snappshop: svg use, Latin digits, old price', () => {
  check(
    `<div><div class="text-line-through"><span>2,000,000</span></div>
     <div><span>1,500,000</span><svg><use href="#toman-icon"></use></svg></div></div>`,
    '≈ $20.00 ≈ $15.00',
    { hidden: 1 },
  );
});

test('basalam: U+066C, bi-toman glyph inside price span, old price', () => {
  check(
    `<div><span class="old" style="text-decoration: line-through">۳۰۰٬۰۰۰</span>
     <span>۲۵۰٬۰۰۰<span class="bi-toman"></span></span></div>`,
    '≈ $3.00 ≈ $2.50',
    { hidden: 1 },
  );
});

test('torob: U+066B thousands, magnitude ranges', () => {
  check('<div>۱۲٫۵۰۰٫۰۰۰ تومان</div>', '≈ $125.00');
  check('<div>از ۹۰۹٫۹۸۳ هزار تا ۲۷٫۶۱۳۰۰۹ میلیارد تومان</div>', 'از ≈ $9.10 تا ≈ $276,130');
});

test('divar: same node, U+200F, prefixes, non-prices', () => {
  check('<p>‏۱,۵۰۰,۰۰۰ تومان</p>', '‏≈ $15.00');
  check('<p>ودیعه: ۵,۰۰۰,۰۰۰,۰۰۰ تومان</p>', 'ودیعه: ≈ $50,000');
  check('<p>از ۵۰۰,۰۰۰ تومان</p>', 'از ≈ $5.00');
  check('<p>۰ کیلومتر</p><p>۱۲۰,۰۰۰ کیلومتر</p>', '۰ کیلومتر۱۲۰,۰۰۰ کیلومتر');
});

test('rial, magnitude words, ranges, unit first', () => {
  check('<p>۱۰,۰۰۰,۰۰۰ ریال</p>', '≈ $10.00');
  check('<p>Price: IRR 1,000,000</p>', 'Price: ≈ $1.00');
  check('<p>۲٫۵ میلیون تومان</p>', '≈ $25.00');
  check('<p>۲ میلیارد و ۵۰۰ میلیون تومان</p>', '≈ $25,000');
  check('<p>۵ تا ۱۰ میلیون تومان</p>', '≈ $50.00 تا ≈ $100.00');
  check('<p>۱۰۰,۰۰۰ - ۲۰۰,۰۰۰ تومان</p>', '≈ $1.00 - ≈ $2.00');
  check('<p>قیمت ۵۰۰ تومن</p>', 'قیمت <$0.01');
});

test('only the number next to the currency is converted', () => {
  check('<p>آیفون 13 با قیمت 50,000,000 تومان</p>', 'آیفون 13 با قیمت ≈ $500.00');
  check('<p>۳ عدد: ۵۰۰,۰۰۰ تومان</p>', '۳ عدد: ≈ $5.00');
});

test('split nodes', () => {
  check('<div><span>۵۰۰,۰۰۰</span> <span>تومان</span></div>', '≈ $5.00', { hidden: 1 });
  check('<div>۵۰۰,۰۰۰ <small>تومان / ماه</small></div>', '≈ $5.00 / ماه');
  check('<div><span>۵</span> <span>میلیون تومان</span></div>', '≈ $50.00', { hidden: 1 });
  check('<div><span>۵</span><span>میلیون</span><span>تومان</span></div>', '≈ $50.00', { hidden: 2 });
  check('<div><div><b>۷,۰۰۰,۰۰۰</b></div><div><i class="icon-rial"></i></div></div>', '≈ $7.00', { hidden: 1 });
  check('<div><span>۵۰۰,۰۰۰</span><img alt="تومان" src="a.png"></div>', '≈ $5.00', { hidden: 1 });
  check('<div><span>500,000</span><svg aria-label="Toman"></svg></div>', '≈ $5.00', { hidden: 1 });
  check('<div><span class="priceToman">500,000</span></div>', '≈ $5.00');

  const p = page('<div id="t"></div>');
  p.$('#t').append('۵۰۰,۰۰۰', ' تومان'); // React-style adjacent text nodes
  p.dollarizer.update(RATE);
  assert.equal(shown(p.$('#t')), '≈ $5.00');
  p.dollarizer.update(null);
  assert.equal(p.$('#t').textContent, '۵۰۰,۰۰۰ تومان');
});

test('pseudo-element currency', () => {
  const p = check('<div><span class="p">۵۰۰,۰۰۰</span></div>', '≈ $5.00', {
    pseudo: { '.p::after': '"تومان"' },
  });
  p.dollarizer.update(RATE);
  assert.ok(p.$('.p').hasAttribute('data-dlz-noa'));
  check('<div><span>۵۰۰,۰۰۰</span><i class="g"></i></div>', '≈ $0.50', {
    pseudo: { '.g::before': '"ریال"' },
    hidden: 1,
  });
});

test('tooltip keeps the original price', () => {
  const p = page('<p title="x">۵۰۰,۰۰۰ تومان</p><div><span>۹۰۰,۰۰۰</span><i class="bi-toman"></i></div>');
  p.dollarizer.update(RATE);
  assert.equal(p.$('p').title, '۵۰۰,۰۰۰ تومان');
  assert.equal(p.$('span').title, '۹۰۰,۰۰۰ تومان');
  p.dollarizer.update(null);
  assert.equal(p.$('p').title, 'x');
  assert.equal(p.$('span').hasAttribute('title'), false);
});

test('negatives', () => {
  const same = (html) => check(html, shown(page(`<div id="t">${html}</div>`).$('#t')), { hidden: 0 });
  same('<p>۵۰۰,۰۰۰</p>');
  same('<p>تماس: ۰۹۱۲۳۴۵۶۷۸۹</p><p>۱۴۰۳/۰۵/۱۲</p><p>۵۰۰ گرم</p>');
  same('<div><span>09123456789</span><span>تومان</span></div>');
  same('<div><span>500,000</span><i class="mirror material ottoman"></i></div>');
  same('<div><span>۴٫۵</span> <span>(۱۲)</span><i class="bi-toman"></i></div>');
  same('<div><span class="line-through">۵۰۰,۰۰۰</span></div>');
  same('<textarea>۵۰۰ تومان</textarea><script>"۵۰۰ تومان"</script><div contenteditable="true">۵۰۰ تومان</div>');
  same('<div><span>۱۲۳,۰۰۰</span><span>۵۰۰ نفر</span><span>تومان</span></div>');
});

test('new rate re-renders from the original', () => {
  const p = page('<p>۵۰۰,۰۰۰ تومان</p>');
  p.dollarizer.update(RATE);
  p.dollarizer.update(RATE / 2);
  assert.equal(shown(p.$('p')), '≈ $10.00');
  p.dollarizer.update(null);
  assert.equal(p.$('p').textContent, '۵۰۰,۰۰۰ تومان');
});

test('observer: page rewrites and new nodes', async () => {
  const p = page(`<div id="list"><p id="a">۵۰۰,۰۰۰ تومان</p>
    <div id="b"><span>۹۰۰,۰۰۰</span><dds-icon name="value-toman"></dds-icon></div></div>`);
  p.dollarizer.update(RATE);

  p.$('#a').firstChild.data = '۷۰۰,۰۰۰ تومان';
  p.$('#b span').firstChild.data = '۸۰۰,۰۰۰';
  p.$('#list').insertAdjacentHTML('beforeend', '<div id="c"><span>۳۰۰,۰۰۰</span></div>');
  await tick();
  assert.equal(shown(p.$('#a')), '≈ $7.00');
  assert.equal(shown(p.$('#b')), '≈ $8.00');
  assert.equal(shown(p.$('#c')), '۳۰۰,۰۰۰');

  // currency arrives late
  p.$('#c').insertAdjacentHTML('beforeend', '<dds-icon name="value-toman"></dds-icon>');
  await tick();
  assert.equal(shown(p.$('#c')), '≈ $3.00');

  // framework replaces the icon
  p.$('#b dds-icon').replaceWith(p.$('#c dds-icon').cloneNode());
  await tick();
  assert.equal(shown(p.$('#b')), '≈ $8.00');
  assert.equal(p.$('#b dds-icon').hasAttribute('data-dlz-hide'), true);

  p.dollarizer.update(null);
  assert.equal(p.$('#a').textContent, '۷۰۰,۰۰۰ تومان');
  assert.equal(p.$('#b').textContent, '۸۰۰,۰۰۰');
  assert.equal(p.doc.querySelectorAll('[data-dlz],[data-dlz-hide]').length, 0);
});

test('storage: enabled, rate, no rate', async () => {
  const p = page('<p>۵۰۰,۰۰۰ تومان</p>');
  let listener;
  const stored = {};
  const api = {
    storage: {
      local: { get: async () => stored },
      onChanged: { addListener: (fn) => (listener = fn) },
    },
  };
  await run(api, p.doc);
  const text = () => shown(p.$('p'));
  assert.equal(text(), '۵۰۰,۰۰۰ تومان');
  listener({ rate: { newValue: { price: RATE } } }, 'local');
  assert.equal(text(), '≈ $5.00');
  listener({ enabled: { newValue: false } }, 'local');
  assert.equal(text(), '۵۰۰,۰۰۰ تومان');
  assert.equal(p.$('p').title, '≈ $5.00');
  listener({ enabled: { newValue: true } }, 'local');
  assert.equal(text(), '≈ $5.00');
});

/** Disabled: text, icons and layout stay original; only titles carry dollars. */
function stripped(doc) {
  const clone = doc.body.cloneNode(true);
  for (const el of clone.querySelectorAll('*')) {
    for (const a of ['title', 'data-dlz', 'data-dlz-tip', 'data-dlz-title']) el.removeAttribute(a);
  }
  return clone.innerHTML;
}

test('disabled: dollar tooltip, page otherwise original', () => {
  const p = page(
    `<a title="link"><p id="a">ودیعه: ۵۰۰,۰۰۰ تومان</p></a>
     <div id="split"><span>۵۰۰,۰۰۰</span> <span>تومان</span></div>
     <div id="icon"><span title="own">۹۰۰,۰۰۰</span><svg><use href="#toman-icon"></use></svg></div>
     <div><div class="line-through"><span id="old">۲,۰۰۰,۰۰۰</span></div>
     <div><span id="new">۱,۲۴۰,۰۰۰</span><dds-icon name="value-toman"></dds-icon></div></div>
     <span id="ps" class="p">۷۰۰,۰۰۰</span><p id="two">۱۰۰,۰۰۰ تومان<br>۲۰۰,۰۰۰ تومان</p>`,
    { '.p::after': '"تومان"' },
  );
  const before = p.doc.body.innerHTML;
  const bare = stripped(p.doc);
  p.dollarizer.update(RATE, false);
  assert.equal(stripped(p.doc), bare);
  assert.equal(p.doc.querySelector('style'), null);
  const title = (s) => p.$(s).title;
  assert.equal(title('#a'), 'ودیعه: ≈ $5.00');
  assert.equal(title('#split span'), '≈ $5.00');
  assert.equal(title('#split'), '≈ $5.00');
  assert.equal(title('#icon span'), '≈ $9.00');
  assert.equal(title('#icon'), '≈ $9.00');
  assert.equal(title('#old'), '≈ $20.00');
  assert.equal(title('#new'), '≈ $12.40');
  assert.equal(title('#ps'), '≈ $7.00');
  assert.equal(title('#two'), '≈ $1.00، ≈ $2.00');

  p.dollarizer.update(RATE, true);
  assert.equal(title('#a'), 'ودیعه: ۵۰۰,۰۰۰ تومان');
  assert.equal(title('#split span'), '۵۰۰,۰۰۰ تومان');
  assert.equal(title('#icon'), '۹۰۰,۰۰۰ تومان');
  assert.equal(title('#old'), '۲,۰۰۰,۰۰۰ تومان');
  assert.equal(title('#two'), '۱۰۰,۰۰۰ تومان، ۲۰۰,۰۰۰ تومان');

  p.dollarizer.update(RATE, false);
  assert.equal(title('#a'), 'ودیعه: ≈ $5.00');
  p.dollarizer.update(null);
  assert.equal(p.doc.body.innerHTML, before);
});

test('disabled: SPA re-renders keep tooltips current; page titles win on restore', async () => {
  const p = page('<div id="l"><p id="a" title="x">۵۰۰,۰۰۰ تومان</p></div>');
  p.dollarizer.update(RATE, false);
  p.$('#a').firstChild.data = '۷۰۰,۰۰۰ تومان';
  p.$('#l').insertAdjacentHTML('beforeend', '<p id="b">۹۰۰,۰۰۰ تومان</p>');
  await tick();
  assert.equal(p.$('#a').title, '≈ $7.00');
  assert.equal(p.$('#b').title, '≈ $9.00');
  p.$('#b').title = 'page';
  p.dollarizer.update(null);
  assert.equal(p.$('#a').title, 'x');
  assert.equal(p.$('#b').title, 'page');
});

test('overlay covering a price borrows its tooltip while hovered', () => {
  const p = page('<a id="o" title="card"></a><p id="a">۵۰۰,۰۰۰ تومان</p>');
  p.doc.elementsFromPoint = () => [p.$('#o'), p.$('#a'), p.doc.body];
  p.dollarizer.update(RATE);
  const over = (s) => p.$(s).dispatchEvent(new p.window.MouseEvent('mouseover', { bubbles: true }));
  over('#o');
  assert.equal(p.$('#o').title, '۵۰۰,۰۰۰ تومان');
  over('#a');
  assert.equal(p.$('#o').title, 'card');
});

test('digikala home: old price struck by an overlay line, named only by class', () => {
  check(
    `<div><div><dds-discount-badge>۵۵</dds-discount-badge>
     <div class="h-[var(--dds-style-price-old-price-3xs-height)]"><p>۸۶۲,۹۰۰</p><span></span></div></div>
     <div><dds-icon name="value-toman"></dds-icon><p>۳۸۰,۰۰۰</p></div></div>`,
    '۵۵ ≈ $8.63 ≈ $3.80',
    { hidden: 1 },
  );
});

test('digikala installments: number and "تومان»…" in adjacent text nodes', () => {
  const p = page('<p id="t"></p>');
  p.$('#t').append('ماهی «', '۵۰۰,۰۰۰', ' ', 'تومان» و «', '۹۰۰,۰۰۰', ' تومان» اعتبار');
  p.dollarizer.update(RATE);
  assert.equal(shown(p.$('#t')), 'ماهی «≈ $5.00 » و «≈ $9.00» اعتبار');
  p.dollarizer.update(null);
  assert.equal(p.$('#t').textContent, 'ماهی «۵۰۰,۰۰۰ تومان» و «۹۰۰,۰۰۰ تومان» اعتبار');
});

test('digikala add-on: <dds-price unit="toman"> with a masked ::after glyph', () => {
  const p = check(
    '<div><dds-discount-badge>۵۰</dds-discount-badge><dds-old-price>۲,۰۰۰,۰۰۰</dds-old-price><dds-price unit="toman">۱,۰۰۰,۰۰۰</dds-price></div>',
    '۵۰≈ $20.00≈ $10.00',
    { pseudo: { 'dds-price::after': '""', 'dds-old-price::after': '""' }, hidden: 0 },
  );
  p.dollarizer.update(RATE);
  assert.ok(p.$('dds-price').hasAttribute('data-dlz-noa'));
  assert.equal(p.$('dds-old-price').hasAttribute('data-dlz-noa'), false);
});

const glyph = (d) => `<span><svg viewBox="0 0 17 16"><g><path d="${d}"></path></g></svg></span>`;
const card = (n, d = 'M2 2h9') => `<div><span><span>${n}</span>${glyph(d)}</span></div>`;
const persian = (html) => {
  const p = page(`<p>قیمت‌ها به تومان</p><div id="t">${html}</div>`);
  p.doc.documentElement.lang = 'fa';
  return p;
};

test('unnamed svg toman sign repeated beside round prices, with old struck price', () => {
  const p = persian(`<div><div><span><span class="line-through"><span>1,020,000</span></span></span></div>${card('721,000')}</div>${card('3,585,000')}${card('10,990,000')}`);
  const before = p.doc.body.innerHTML;
  p.dollarizer.update(RATE);
  assert.equal(shown(p.$('#t')), '≈ $10.20≈ $7.21≈ $35.85≈ $109.90');
  assert.equal(p.doc.querySelectorAll('[data-dlz-hide]').length, 3);
  assert.equal(p.doc.querySelector('[data-dlz-tip]').title, '721,000 تومان');
  p.dollarizer.update(RATE, false);
  assert.equal(shown(p.$('#t')), '1,020,000721,0003,585,00010,990,000');
  assert.match(p.doc.querySelector('[data-dlz-tip]').title, /\$7\.21/);
  p.dollarizer.update(null);
  assert.equal(p.doc.body.innerHTML, before);
});

test('known toman glyph converts a single price', () => {
  const p = page(`<div id="t">${card('721,000', 'M1.90446 7.53687C2.33022 7.53687 2.65 7.4z')}</div>`);
  p.dollarizer.update(RATE);
  assert.equal(shown(p.$('#t')), '≈ $7.21');
});

test('unnamed icons beside counts, ratings and phones stay untouched', () => {
  const cases = [
    ['12,532', '8,120', '3,907'], // views: not round
    ['4.5', '4.8', '3.9'], // ratings
    ['09121234567', '02188776655', '09351112233'], // phones
    ['5,000', '5,000', '5,000'], // one value only
    ['721,000', '3,585,000'], // too few
    ['721,000', '3,585,000', '10,990,000', '37'], // same icon also beside a count
  ];
  for (const values of cases) {
    const p = persian(values.map((v) => card(v)).join(''));
    p.dollarizer.update(RATE);
    assert.equal(p.doc.querySelectorAll('[data-dlz]').length, 0, values.join());
  }
  // Right shape, but nothing says the page deals in toman.
  const p = page(['721,000', '3,585,000', '10,990,000'].map((v) => card(v)).join(''));
  p.dollarizer.update(RATE);
  assert.equal(p.doc.querySelectorAll('[data-dlz]').length, 0);
});

test('a new instance restores what a dead one left behind (update with the tab open)', () => {
  const p = page(
    '<div id="t"><span title="x">۱,۲۴۰,۰۰۰</span><dds-icon name="value-toman"></dds-icon></div><p>۵۰۰,۰۰۰ تومان</p>',
  );
  const before = p.doc.body.innerHTML;
  p.dollarizer.update(RATE); // then the instance dies without cleaning up

  const next = createDollarizer(p.doc);
  assert.equal(p.doc.body.innerHTML, before);
  assert.equal(p.doc.querySelector('style'), null);

  next.update(RATE);
  assert.equal(shown(p.$('#t')), '≈ $12.40');
  assert.equal(p.doc.querySelectorAll('style').length, 1);
  next.update(null);
  assert.equal(p.doc.body.innerHTML, before);
});
