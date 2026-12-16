// Finding the currency of a number when it is not written in the same text node.
import { MAG_ONLY, UNIT_ANY, UNIT_LEADING, UNIT_ONLY, countPrices, divisorOf, magValue, normalize } from './parse.js';

const ICON = /(?<![a-z])(?:to+man|rial|irr|irt)(?![a-z])|تومان|تومن|ریال/i;
const ICON_ATTRS = /^(?:name|class|id|aria-label|title|alt|unit|currency|data-.*)$/;
const MAX_LEVELS = 2;
const MAX_SIBLINGS = 3;

const words = (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2');

/**
 * `view` supplies original (pre-conversion) state: text(node), title(el), pseudo(el).
 */
export function originalText(node, view, limit = 300) {
  if (node.nodeType === 3) return view.text(node);
  let out = '';
  for (const child of node.childNodes) {
    if (child.nodeType === 8) continue;
    out += originalText(child, view, limit);
    if (out.length > limit) break;
  }
  return out;
}

function hasIconAttr(el, view) {
  const tag = el.localName;
  for (const { name, value } of el.attributes) {
    if (name.startsWith('data-dlz')) continue;
    const link =
      (tag === 'use' && (name === 'href' || name === 'xlink:href')) ||
      ((tag === 'img' || tag === 'use') && name === 'src');
    if (!link && !ICON_ATTRS.test(name)) continue;
    if (ICON.test(words(name === 'title' ? view.title(el) : value))) return true;
  }
  return false;
}

/** The currency written by ::before / ::after of an element, if any. */
export function pseudoUnit(el, view) {
  for (const which of ['before', 'after']) {
    const content = view.pseudo(el, which);
    const match = content && content.match(UNIT_ANY);
    if (match) return { which, unit: match[0] };
  }
  return null;
}

/** <x-price unit="toman"> draws its glyph with an empty, masked pseudo-element. */
function drawnUnit(el, view) {
  if (!el.hasAttribute('unit') && !el.hasAttribute('currency')) return undefined;
  const which = ['after', 'before'].find((side) => view.pseudo(el, side) === '""');
  return which && { el, which };
}

function findIcon(el, view) {
  const nodes = [el, ...[...el.getElementsByTagName('*')].slice(0, 8)];
  for (const node of nodes) {
    if (hasIconAttr(node, view)) {
      const target = node.localName === 'use' ? node.closest('svg') || node : node;
      const value = [...node.attributes].map((a) => a.value).join(' ');
      return { target, unit: /(?<![a-z])(?:rial|irr)(?![a-z])|ریال/i.test(words(value)) ? 'ریال' : 'تومان' };
    }
    const pseudo = pseudoUnit(node, view);
    if (pseudo) return { target: node, unit: pseudo.unit };
  }
  return null;
}

// Currency icons with no name at all (mobit.ir): an inline <svg> with no text, label or telling class.
const KNOWN_GLYPHS = ['M1.90446 7.53687C2.33022 7.53687']; // toman glyphs, by the start of their path
const GROUPED = /^\s*\d{1,3}(?:[,٬]\d{3})+\s*$/;
const MIN_REPEATS = 3;

/** The <svg> if `node` is one, or only wraps one. */
function glyphOf(node, view) {
  if (node.nodeType !== 1) return null;
  const svgs = node.localName === 'svg' ? [node] : node.getElementsByTagName('svg');
  if (svgs.length !== 1 || originalText(node, view, 60).trim()) return null;
  return svgs[0];
}

const signature = (svg) => [...svg.getElementsByTagName('path')].map((p) => p.getAttribute('d')).join('|');

/** The non-blank siblings next to an icon (or next to its text-less wrappers). */
function neighbours(svg, view) {
  let el = svg;
  while (el.parentElement && !originalText(el.parentElement, view, 60).trim()) el = el.parentElement;
  return ['previousSibling', 'nextSibling'].map((dir) => {
    let sib = el[dir];
    while (sib && isBlank(sib, view)) sib = sib[dir];
    return sib ? normalize(originalText(sib, view, 60)) : '';
  });
}

/**
 * An unnamed icon counts as toman only on a Persian page that talks about toman, when the
 * same drawing sits beside several different round, grouped amounts and no other numbers.
 */
function repeatsBesidePrices(sig, doc, view) {
  if (!/^fa/i.test(doc.documentElement.lang) && !/\.ir$/.test(doc.defaultView.location.hostname)) return false;
  if (!/تومان|تومن/.test(doc.body.textContent)) return false;
  const amounts = new Set();
  for (const svg of doc.getElementsByTagName('svg')) {
    if (signature(svg) !== sig) continue;
    for (const text of neighbours(svg, view)) {
      if (!/\d/.test(text)) continue;
      const value = Number(text.replace(/[,٬\s]/g, ''));
      if (!GROUPED.test(text) || value % 1000) return false; // views, likes, sizes...
      amounts.add(value);
    }
  }
  return amounts.size >= MIN_REPEATS;
}

/** Carrier for an unnamed currency icon right beside the grouped number `textNode`. */
function unnamedIcon(node, textNode, view) {
  if (!GROUPED.test(normalize(view.text(textNode)))) return null;
  const svg = glyphOf(node, view);
  if (!svg || svg.getAttribute('aria-label') || svg.getElementsByTagName('title').length) return null;
  const sig = signature(svg);
  if (!sig) return null;
  view.glyphs ??= new Map();
  if (!view.glyphs.has(sig)) {
    const known = KNOWN_GLYPHS.some((start) => sig.startsWith(start));
    view.glyphs.set(sig, known || repeatsBesidePrices(sig, svg.ownerDocument, view));
  }
  return view.glyphs.get(sig) ? { node, mode: 'hide', scale: 1, divisor: 1 } : null;
}

/** Describe `node` if it is nothing but a currency marker (word, icon or glyph). */
function carrier(node, view, after) {
  const text = normalize(originalText(node, view, 60));
  const only = text.match(UNIT_ONLY);
  if (only) {
    // Keep a "/ month" style suffix visible: edit the text instead of hiding the element.
    return {
      node,
      mode: node.nodeType === 3 || only[3] ? 'text' : 'hide',
      scale: magValue(only[1]),
      divisor: divisorOf(only[2]),
    };
  }
  const leading = after && node.nodeType === 3 && text.match(UNIT_LEADING);
  if (leading) return { node, mode: 'text', scale: magValue(leading[1]), divisor: divisorOf(leading[2]) };
  if (node.nodeType !== 1 || text.trim()) return null;
  const icon = findIcon(node, view);
  return icon && { node: icon.target, mode: 'hide', scale: 1, divisor: divisorOf(icon.unit) };
}

const isBlank = (n, view) => n.nodeType === 8 || (n.nodeType === 3 && !view.text(n).trim());

/**
 * Look for evidence around a number-only text node, nearest first.
 * Returns { divisor, scale, hide: [{node, mode}], pseudo } or null.
 */
export function findEvidence(textNode, view) {
  let cur = textNode;
  const magnitudes = [];
  let scale = 1;
  for (let level = 0; level <= MAX_LEVELS; level++) {
    const parent = cur.parentElement;
    if (!parent || parent.localName === 'body' || parent.localName === 'html') break;

    for (const dir of ['nextSibling', 'previousSibling']) {
      let seen = 0;
      for (let sib = cur[dir]; sib && seen < MAX_SIBLINGS; sib = sib[dir]) {
        if (isBlank(sib, view)) continue;
        seen++;
        const found =
          carrier(sib, view, dir === 'nextSibling' && seen === 1) ||
          (seen === 1 && unnamedIcon(sib, textNode, view));
        if (found) {
          return {
            divisor: found.divisor,
            scale: scale * found.scale,
            hide: [...magnitudes, { node: found.node, mode: found.mode }],
          };
        }
        const text = normalize(originalText(sib, view, 60));
        const mag = dir === 'nextSibling' && seen === 1 && text.match(MAG_ONLY);
        if (mag) {
          scale = magValue(mag[1]);
          magnitudes.push({ node: sib, mode: sib.nodeType === 3 ? 'text' : 'hide' });
          continue;
        }
        if (countPrices(text)) break;
      }
    }

    // The number's own wrapper: class="price-toman", ::after { content: "تومان" }.
    const pseudo = pseudoUnit(parent, view);
    if (pseudo) {
      return { divisor: divisorOf(pseudo.unit), scale, hide: magnitudes, pseudo: { el: parent, which: pseudo.which } };
    }
    if (hasIconAttr(parent, view)) {
      const value = [...parent.attributes].map((a) => a.value).join(' ');
      const divisor = /(?<![a-z])(?:rial|irr)(?![a-z])|ریال/i.test(value) ? 10 : 1;
      return { divisor, scale, hide: magnitudes, pseudo: drawnUnit(parent, view) };
    }

    // Climb only while the container still describes a single price (or old + current).
    const text = originalText(parent, view);
    if (text.length > 300 || countPrices(normalize(text)) > 2) break;
    cur = parent;
  }
  return null;
}
