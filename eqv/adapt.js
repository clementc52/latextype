(function (root) {
'use strict';
// Engine adapter (adapt-1): rewrites MathJax's presentation MathML into the shape KaTeX's MathML uses for the same
// notation, so the one notation policy (canon.js) applies to both engines. Every rule maps a REPRESENTATION
// difference (a different code point or attribute for the same drawn mark); nothing that changes what is drawn.
const cp = s => s.replace(/&#x([0-9A-F]+);/gi, (x, h) => String.fromCodePoint(parseInt(h, 16)));
// same mark, different code point: MathJax -> KaTeX
const CHAR = {'|': '\u2223', '\u2016': '\u2225', '\u00af': '\u02c9', '\u2015': '\u203e', '\u27c2': '\u22a5', '\u2032\u2032': '\u2032\u2032', '\u22a7': '\u22a8', '\u25fb': '\u25a1'};
const ACCENT_MARKS = new Set(['^', '\u02c6', '~', '\u02dc', '\u00af', '\u02c9', '\u203e', '\u2015', '\u2192', '\u20d7', '\u02d9', '\u00a8', '\u00b4', '`', '\u02ca', '\u02cb', '\u02d8', '\u02c7', '\u02da', '\u2190', '\u2194', '\u23de', '\u23df', '\u23b4', '\u23b5']);
// marks KaTeX draws for \vec, \overrightarrow etc. as a combining/arrow variant
const ACC_CHAR = {'\u2192': '\u20d7'};
const text = n => n.tag === '#text' ? n.t : (n.c || []).map(text).join('');
function walk(n, parent){
  if (n.tag === '#text') return n;
  const a = n.a || {};
  if (a['data-mjx-texclass'] === 'OPEN' || a['data-mjx-texclass'] === 'CLOSE'){ if (n.tag === 'mo') a.fence = 'true' }
  for (const k of Object.keys(a)) if (k.startsWith('data-')) delete a[k];
  n.c = (n.c || []).filter(x => !(x.tag === '#text' && !x.t.trim() && n.tag !== 'mtext'));
  if ((n.tag === 'mover' || n.tag === 'munder') && n.c.length === 2 && n.c[1].tag === 'mo'){
    const m = text(n.c[1]);
    if (ACCENT_MARKS.has(m)){ a[n.tag === 'mover' ? 'accent' : 'accentunder'] = 'true'; if (ACC_CHAR[m] && n.c[1].a.stretchy === 'false') n.c[1].c = [{tag: '#text', t: ACC_CHAR[m]}] }   // \vec (not stretchy) vs \overrightarrow
  }
  if (n.tag === 'mo' || n.tag === 'mi'){
    const t = text(n); if (CHAR[t]) n.c = [{tag: '#text', t: CHAR[t]}];
    if ((t === '\u2113' || t === '\u0131' || t === '\u0237') && n.tag === 'mi') a.mathvariant = 'normal';   // KaTeX draws \ell, \imath, \jmath upright-class     // KaTeX draws \ell upright-class
    if (a.fence === 'true' && (t === '<' || t === '>')) n.c = [{tag: '#text', t: t === '<' ? '\u27e8' : '\u27e9'}];
    if (t === '\u2033') n.c = [{tag: '#text', t: '\u2032\u2032'}];     // double prime = two primes
  }
  n.c = (n.c || []).filter(x => !(x.tag === '#text' && !x.t.trim() && n.tag !== 'mtext')).map(x => walk(x, n));
  return n;
}
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function ser(n){
  if (n.tag === '#text') return esc(n.t);
  if (n.tag === '#root') return n.c.map(ser).join('');
  const at = Object.entries(n.a || {}).map(([k, v]) => ` ${k}="${esc(String(v)).replace(/"/g, '&quot;')}"`).join('');
  return `<${n.tag}${at}>${n.c.map(ser).join('')}</${n.tag}>`;
}
function adapt(ml, C){ return ser(walk(C.parseXML(ml), null)) }
const api = {adapt, VERSION: 'adapt-1'};
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EqvAdapt = api;
})(typeof self !== 'undefined' ? self : this);
