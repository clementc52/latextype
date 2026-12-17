(function (root) {
'use strict';
// Glyph geometry fingerprint (geom-1) from MathJax SVG: every drawn glyph (data-c code point) and rule (rect), with its
// absolute position, read in drawing order and then sorted by position. Two inputs have the same geometry when they
// place the same glyphs in the same reading order: x is quantized to 1/4 em, vertical placement to
// baseline / raised / lowered. Sizes are ignored on purpose: the notation policy treats \left( and (, \frac and
// \dfrac as the same notation, and those differ only in size.
// transforms compose as x' = x0 + sx*x, y' = y0 + sy*y (MathJax uses only translate and scale)
function parseT(t){ let x = 0, y = 0, sx = 1, sy = 1; const re = /(translate|scale|matrix)\(([^)]*)\)/g; let m;
  while ((m = re.exec(t || ''))){ const v = m[2].split(/[\s,]+/).filter(Boolean).map(Number);
    if (m[1] === 'translate'){ x += sx * (v[0] || 0); y += sy * (v[1] || 0) }
    else if (m[1] === 'scale'){ sx *= v[0]; sy *= v.length > 1 ? v[1] : v[0] }
    else { x += sx * v[4]; y += sy * v[5]; sx *= v[0]; sy *= v[3] } }
  return {x, y, sx, sy} }
// glyph classes that the notation policy treats as one mark (wide/narrow accents; sized and assembled delimiters)
const CLASS = {'\u0302': '\u02c6', '\u0303': '\u02dc', '\u02c6': '\u02c6', '\u02dc': '\u02dc', '^': '\u02c6', '~': '\u02dc',
  '\u239b': '(', '\u239c': '(', '\u239d': '(', '\u239e': ')', '\u239f': ')', '\u23a0': ')', '\u23a1': '[', '\u23a2': '[', '\u23a3': '[', '\u23a4': ']', '\u23a5': ']', '\u23a6': ']',
  '\u23a7': '{', '\u23a8': '{', '\u23a9': '{', '\u23aa': '|brace', '\u23ab': '}', '\u23ac': '}', '\u23ad': '}', '\u2223': '|', '\u2225': '\u2016', '\u23d0': '|', '\u2016': '\u2016'};
const MARK = new Set(['\u02c6', '\u02dc', '\u00af', '\u02c9', '\u02d9', '\u00a8', '\u02c7', '\u02d8', '\u02da', '\u00b4', '\u0060', '\u2192', '\u20d7', '\u0300', '\u0301', '\u0302', '\u0303', '\u0304', '\u0306', '\u0307', '\u0308', '\u030a', '\u030c']);
function fingerprint(svg){
  const out = []; const stack = [{x: 0, y: 0, sx: 1, sy: 1}]; const re = /<(\/?)(g|path|rect|use|svg|text)\b([^>]*?)(\/?)>/g; let m;
  while ((m = re.exec(svg))){
    const [, close, tag, attrs, self] = m;
    if (close){ if (tag === 'g' || tag === 'svg') stack.pop(); continue }
    const top = stack[stack.length - 1], t = parseT((/transform="([^"]*)"/.exec(attrs) || [])[1]);
    const cur = {x: top.x + top.sx * t.x, y: top.y + top.sy * t.y, sx: top.sx * t.sx, sy: top.sy * t.sy};
    const dc = (/data-c="([0-9A-F]+)"/i.exec(attrs) || [])[1];
    if ((tag === 'path' || tag === 'use') && dc) out.push({c: String.fromCodePoint(parseInt(dc, 16)), x: cur.x, y: cur.y});
    else if (tag === 'rect'){ const w = +(/width="([-\d.]+)"/.exec(attrs) || [])[1], h = +(/height="([-\d.]+)"/.exec(attrs) || [])[1]; if (w > 0 && h > 0 && h < 120) out.push({c: '\u2500', x: cur.x + top.sx * +((/\bx="([-\d.]+)"/.exec(attrs) || [])[1] || 0), y: cur.y + top.sy * (+((/\by="([-\d.]+)"/.exec(attrs) || [])[1] || 0) + h / 2)}) }
    if ((tag === 'g' || tag === 'svg') && !self) stack.push(cur);
  }
  const band = y => y < -90 ? 'r' : y > 90 ? 'l' : 'b';   // screen y (down is positive): raised (superscripts, numerators), lowered, baseline
  // columns: glyphs starting within 1/4 em of a column's first glyph share it; inside a column, top to bottom
  out.sort((a, b) => a.x - b.x); const cols = [];
  for (const g of out){ const c = cols[cols.length - 1]; if (c && g.x - c.x0 < 250) c.g.push(g); else cols.push({x0: g.x, g: [g]}) }
  // assembled delimiters draw one mark from several pieces: a column holding only pieces of one delimiter is that
  // delimiter, however tall; brace extenders ('|brace') carry no identity of their own
  const DELIM = new Set(['(', ')', '[', ']', '{', '}', '|', '\u2016']);
  // geom-2: accent marks are compared as a set, not by column: where a font places a mark over its base (skew) moves it
  // between columns although nothing else changes; which base carries which accent is checked by the MathML tier
  const marks = [];
  for (const c of cols) c.g = c.g.filter(x => { const k = CLASS[x.c] || x.c; if (MARK.has(k)){ marks.push(k); return false } return true });
  const body = cols.filter(c => c.g.length).map(c => {
    const g = c.g.sort((a, b) => a.y - b.y || (a.c < b.c ? -1 : 1)).map(x => ({k: CLASS[x.c] || x.c, y: x.y})).filter(x => x.k !== '|brace');
    const kinds = new Set(g.map(x => x.k));
    if (kinds.size === 1 && DELIM.has(g[0].k)) return g[0].k;
    return g.map(x => x.k + band(x.y)).join(' ');
  }).join(' | ');
  return marks.length ? body + ' ‖ ' + marks.sort().join('') : body;
}
const api = {fingerprint, VERSION: 'geom-2'};
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EqvGeom = api;
})(typeof self !== 'undefined' ? self : this);
