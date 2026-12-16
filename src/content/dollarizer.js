// Applies and reverts conversions. Page-owned nodes are never added, removed or moved:
// only text data changes, plus data-dlz* attributes (and title) on elements.
// Enabled: the page shows dollars and the title holds the original price.
// Disabled: the page is untouched and only the title holds the dollar value.
import { barePrices, countPrices, formatUsd, inlinePrices, isolate, normalize } from './parse.js';
import { findEvidence, originalText } from './detect.js';

const SKIP = 'script,style,noscript,textarea,input,select,code,pre,[contenteditable]:not([contenteditable="false"])';
const TIPS = '[data-dlz],[data-dlz-tip]';
// data-dlz-was / data-dlz-title mirror the originals on the elements, so that a later
// instance (extension update or reinstall with the tab open) can still restore them.
const ATTR_MARKS = ['', '-tip', '-hide', '-nob', '-noa', '-was', '-title'].map((s) => 'data-dlz' + s);
const MARKS = ATTR_MARKS.map((a) => `[${a}]`).join(',');
const CSS =
  '[data-dlz-hide]{display:none!important}' +
  '[data-dlz-nob]::before{content:none!important}' +
  '[data-dlz-noa]::after{content:none!important}';
const DIGIT = /[0-9۰-۹٠-٩]/;
const ATTRS = ['class', 'name', 'href', 'xlink:href', 'aria-label', 'alt', 'src'];
const MIN_BARE = 500; // smaller bare numbers are counts, ratings, quantities
const SMALL = 200; // text length up to which a mutated node's ancestors are reprocessed

export function createDollarizer(doc) {
  const win = doc.defaultView;
  const texts = new WeakMap(); // Text -> { original, shown }
  const titles = new WeakMap(); // Element -> { original (null = none), ours }
  const pseudos = new WeakMap(); // Element -> { before, after } as first seen
  let rate = 0;
  let replace = true; // false: tooltips only
  let borrowed = null; // element lent a tooltip because it covers a price
  let observer = null;
  let timer = null;
  let style = null;
  let queue = [];

  const view = {
    text(node) {
      const rec = texts.get(node);
      return rec && rec.shown === node.data ? rec.original : node.data;
    },
    title(el) {
      const rec = titles.get(el);
      const current = el.getAttribute('title');
      return (rec && rec.ours === current ? rec.original : current) || '';
    },
    pseudo(el, which) {
      let cached = pseudos.get(el);
      if (cached && cached.cls === el.getAttribute('class')) return cached[which];
      cached = { cls: el.getAttribute('class') };
      for (const side of ['before', 'after']) {
        const content = win.getComputedStyle(el, '::' + side)?.content;
        cached[side] = content && content !== 'none' && content !== 'normal' ? content : '';
      }
      pseudos.set(el, cached);
      return cached[which];
    },
  };

  const usd = (value, divisor) => isolate(formatUsd(value / divisor / rate));

  function setText(node, next) {
    const original = view.text(node);
    texts.set(node, { original, shown: next });
    node.data = next;
    const el = node.parentElement;
    const was = [...el.childNodes].flatMap((n) => {
      const rec = texts.get(n);
      return rec && rec.shown !== rec.original ? [[rec.shown, rec.original]] : [];
    });
    if (was.length) el.setAttribute('data-dlz-was', JSON.stringify(was));
  }

  /** `text` with [start, end, replacement] edits applied. */
  function edit(text, edits) {
    for (const [start, end, value] of edits.sort((a, b) => b[0] - a[0])) {
      text = text.slice(0, start) + value + text.slice(end);
    }
    return text;
  }

  const clean = (s) => s.replace(/[\u2066\u2069]/g, '').replace(/\s+/g, ' ').trim();

  function setTitle(el, text) {
    const rec = titles.get(el);
    const current = el.getAttribute('title');
    const next = { original: rec && rec.ours === current ? rec.original : current, ours: text };
    titles.set(el, next);
    el.setAttribute('data-dlz-title', JSON.stringify(next));
    el.setAttribute('title', text);
  }

  function restoreTitle(el) {
    const rec = titles.get(el);
    if (!rec) return;
    titles.delete(el);
    if (el.getAttribute('title') !== rec.ours) return; // the page rewrote it: keep theirs
    if (rec.original === null) el.removeAttribute('title');
    else el.setAttribute('title', rec.original);
  }

  /** Show (or, when disabled, only announce) the edited form of a price text node. */
  function emit(node, edits, originalLabel, divisor) {
    const raw = view.text(node);
    const converted = edit(raw, edits);
    const el = node.parentElement;
    const label = clean(replace ? originalLabel : converted);
    // Several prices in one element share its tooltip.
    setTitle(el, el.hasAttribute('data-dlz') && titles.has(el) ? `${titles.get(el).ours}، ${label}` : label);
    el.setAttribute('data-dlz', divisor);
    setText(node, replace ? converted : raw);
  }

  /** A split price gets the tooltip on its container too, so hovering the icon works. */
  function tipContainer(number, carriers) {
    let el = number;
    while (el && !carriers.every((c) => el.contains(c.node))) el = el.parentElement;
    if (!el || el === number || el === doc.body || el.hasAttribute('data-dlz')) return;
    setTitle(el, number.getAttribute('title'));
    el.setAttribute('data-dlz-tip', '');
  }

  function hideCarrier({ node, mode }) {
    if (mode === 'hide') return node.setAttribute('data-dlz-hide', '');
    const walker = doc.createTreeWalker(node, 4);
    for (let t = node.nodeType === 3 ? node : walker.nextNode(); t; t = walker.nextNode()) {
      const next = view.text(t).replace(/\s*(?:(?:هزار|میلیون|میلیارد)\s*)?(?:تومان|تومن|ریال|﷼|IRR|IRT)|^\s*(?:هزار|میلیون|میلیارد)\s*$/i, '');
      if (next !== view.text(t)) setText(t, next);
      if (node.nodeType === 3) break;
    }
  }

  const skip = (node) => {
    const el = node.parentElement;
    return !el || !DIGIT.test(node.data) || texts.get(node)?.shown === node.data || el.closest(SKIP);
  };

  /** A "label" such as the surrounding price text, for the tooltip of a split price. */
  const tooltip = (node, divisor) => `${view.text(node).trim()} ${divisor === 10 ? 'ریال' : 'تومان'}`;

  function convertNode(node, struck) {
    if (skip(node)) return;
    const raw = view.text(node);
    const norm = normalize(raw);
    const hits = inlinePrices(norm);
    if (hits.length) {
      const edits = [];
      for (const { qty, cut, divisor } of hits) {
        if (!qty.some((q) => q.value > 0)) continue;
        for (const q of qty) edits.push([q.start, q.end, usd(q.value, divisor)]);
        edits.push([cut[0], cut[1], '']);
      }
      if (!edits.length) return;
      emit(node, edits, raw, hits[0].divisor);
      return;
    }

    const plain = barePrices(norm);
    if (!plain) return;
    const evidence = findEvidence(node, view);
    if (!evidence) {
      if (plain.some((q) => q.value >= MIN_BARE) && isStruck(node.parentElement)) struck.push(node);
      return;
    }
    const qty = evidence.scale > 1 ? barePrices(norm, evidence.scale) : plain;
    if (!qty || !qty.every((q) => q.value >= MIN_BARE)) return;
    emit(
      node,
      qty.map((q) => [q.start, q.end, usd(q.value, evidence.divisor)]),
      tooltip(node, evidence.divisor),
      evidence.divisor,
    );
    tipContainer(node.parentElement, evidence.hide);
    if (!replace) return;
    evidence.hide.forEach(hideCarrier);
    if (evidence.pseudo) {
      const { el, which } = evidence.pseudo;
      el.setAttribute(which === 'before' ? 'data-dlz-nob' : 'data-dlz-noa', '');
    }
  }

  function isStruck(el) {
    for (let i = 0; el && i < 3; i++, el = el.parentElement) {
      if (/^(s|del|strike)$|old-?price/.test(el.localName)) return true;
      // Some shops draw the line with a separate element and only name the box (Digikala).
      if (/line-?through|old-?price/i.test(el.getAttribute('class') || '')) return true;
      if (/line-through/.test(win.getComputedStyle(el).textDecorationLine || '')) return true;
    }
    return false;
  }

  /** An old price with no currency of its own, next to a price we already converted. */
  function convertStruck(node) {
    let el = node.parentElement;
    for (let i = 0; el && el !== doc.body && i < 5; i++, el = el.parentElement) {
      const text = originalText(el, view);
      if (text.length > 300 || countPrices(normalize(text)) > 3) return;
      const confirmed = el.querySelector('[data-dlz]');
      if (!confirmed) continue;
      const divisor = Number(confirmed.getAttribute('data-dlz'));
      const qty = barePrices(normalize(view.text(node)));
      emit(node, qty.map((q) => [q.start, q.end, usd(q.value, divisor)]), tooltip(node, divisor), divisor);
      return;
    }
  }

  function textNodes(root) {
    if (root.nodeType === 3) return [root];
    const walker = doc.createTreeWalker(root, 4);
    const out = [];
    while (walker.nextNode()) out.push(walker.currentNode);
    return out;
  }

  function convert(roots) {
    const struck = [];
    view.glyphs = null; // icon verdicts hold for one pass only
    for (const root of roots) for (const node of textNodes(root)) convertNode(node, struck);
    struck.forEach(convertStruck);
  }

  function revert(root) {
    for (const node of textNodes(root)) {
      const rec = texts.get(node);
      if (!rec) continue;
      // If the page rewrote the node, its new text wins.
      if (rec.shown === node.data) node.data = rec.original;
      texts.delete(node);
    }
    if (root.nodeType !== 1) return;
    for (const el of [...(root.matches(MARKS) ? [root] : []), ...root.querySelectorAll(MARKS)]) {
      restoreTitle(el);
      for (const a of ATTR_MARKS) el.removeAttribute(a);
    }
  }

  /** Undo what a previous, now dead, instance left in the page. */
  function recover() {
    if (!doc.querySelector('style[data-dlz-css]') && !doc.body.querySelector(MARKS)) return;
    for (const el of doc.body.querySelectorAll('[data-dlz-was]')) {
      const was = JSON.parse(el.getAttribute('data-dlz-was'));
      for (const node of el.childNodes) {
        const i = node.nodeType === 3 ? was.findIndex(([shown]) => shown === node.data) : -1;
        if (i < 0) continue;
        const [[shown, original]] = was.splice(i, 1);
        texts.set(node, { original, shown });
      }
    }
    for (const el of doc.body.querySelectorAll('[data-dlz-title]')) {
      titles.set(el, JSON.parse(el.getAttribute('data-dlz-title')));
    }
    revert(doc.body);
    doc.querySelectorAll('style[data-dlz-css]').forEach((n) => n.remove());
  }

  /** The subtree to redo after a change at `node`: a few levels up while it stays small. */
  function region(node) {
    let el = node.nodeType === 1 ? node : node.parentElement;
    for (let i = 0; el && i < 3; i++) {
      const up = el.parentElement;
      if (!up || up === doc.body || up === doc.documentElement) break;
      if (originalText(up, view, SMALL).length > SMALL) break;
      el = up;
    }
    return el;
  }

  const small = (el) => originalText(el, view, SMALL).length <= SMALL;

  function flush() {
    timer = null;
    queue.push(...observer.takeRecords());
    const records = queue;
    queue = [];
    const roots = new Set();
    const add = (node) => node && node.isConnected && node !== style && roots.add(region(node));
    for (const r of records) {
      if (r.type === 'childList') {
        r.addedNodes.forEach((n) => (n.nodeType === 1 || n.nodeType === 3) && add(n));
        if (!r.addedNodes.length && r.target.nodeType === 1 && small(r.target)) add(r.target);
      } else if (r.type === 'characterData') {
        add(r.target);
      } else if (small(r.target)) {
        add(r.target);
      }
    }
    roots.delete(null);
    const top = [...roots].filter((el) => {
      for (let p = el.parentElement; p; p = p.parentElement) if (roots.has(p)) return false;
      return true;
    });
    top.forEach(revert);
    convert(top);
    observer.takeRecords(); // our own changes
  }

  function unhover() {
    if (borrowed) restoreTitle(borrowed);
    borrowed = null;
  }

  /** A stretched link or overlay over a price gets the price's tooltip while hovered. */
  function hover(event) {
    unhover();
    const target = event.target;
    if (target.nodeType !== 1 || target.closest(TIPS) || !doc.elementsFromPoint) return;
    for (const under of doc.elementsFromPoint(event.clientX, event.clientY)) {
      const price = under.closest(TIPS);
      if (!price) continue;
      borrowed = target;
      setTitle(target, price.getAttribute('title'));
      return;
    }
  }

  function start() {
    if (replace) {
      style = doc.createElement('style');
      style.textContent = CSS;
      style.setAttribute('data-dlz-css', '');
      doc.documentElement.append(style);
    }
    doc.addEventListener('mouseover', hover, true);
    observer = new win.MutationObserver((records) => {
      queue.push(...records);
      timer ??= win.setTimeout(flush, 100);
    });
    convert([doc.body]);
    observer.observe(doc.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
    });
  }

  function stop() {
    if (!observer) return;
    observer.disconnect();
    observer = null;
    win.clearTimeout(timer);
    timer = null;
    queue = [];
    doc.removeEventListener('mouseover', hover, true);
    unhover();
    revert(doc.body);
    style?.remove();
    style = null;
  }

  recover();

  return {
    /** price: toman per USD, or null/0 to restore the page. enabled=false: tooltips only. */
    update(price, enabled = true) {
      const next = Number.isFinite(price) && price > 0 ? price : 0;
      if (next === rate && enabled === replace) return;
      stop();
      rate = next;
      replace = enabled;
      if (rate) start();
    },
  };
}
