/* Coverage inventory, step 2: try every candidate in the game's own KaTeX (kx/katex.min.js, the renderer players see)
 * and in the pinned MathJax 4.1.3 used by the answer checker's third tier (tools/eqv mj.cjs, same package set).
 * For each candidate: the first argument pattern that renders, the KaTeX HTML of that probe (used to find aliases:
 * two names whose probes draw identical HTML), and whether it works in math mode only through \text.
 * usage: node cov_render.js candidates.json <katex.min.js> <mj.cjs> > render.json
 */
'use strict';
const fs = require('fs');
const [,, candF, katexF, mjF] = process.argv;
const katex = require(require('path').resolve(katexF));
let MJ = null; try { MJ = require(require('path').resolve(mjF)) } catch (e) { console.error('MathJax not available:', e.message) }
const C = JSON.parse(fs.readFileSync(candF, 'utf8'));

const ENV_BODY = {array: '{cc}a&b\\\\c&d', darray: '{cc}a&b\\\\c&d', subarray: '{c}a\\\\b', alignat: '{2}a&=b&c&=d', 'alignat*': '{2}a&=b&c&=d',
  alignedat: '{2}a&=b&c&=d', CD: 'A @>>> B'};
function probes(name, d) {
  if (name.startsWith('env:')) { const e = name.slice(4); return [`\\begin{${e}}${ENV_BODY[e] || 'a&b\\\\c&d'}\\end{${e}}`, `\\begin{${e}}a\\end{${e}}`] }
  const f = d.katex_function, P = [];
  if (f) { const a = ['{x}', '{y}', '{z}', '{w}'].slice(0, f.args).join(''); P.push(name + a); if (f.opt) P.push(name + '[n]' + a) }
  P.push(name, name + '{x}', name + '{x}{y}', name + '{x}{y}{z}', name + '[n]{x}', name + ' x', name + '{x}{y}{z}{w}{v}{u}', 'x' + name + ' y', '\\left(' + name + '\\right)', '\\left' + name + ' x\\right.');
  return [...new Set(P)];
}
const tryK = s => { try { return katex.renderToString(s, {throwOnError: true, output: 'html', strict: 'ignore', trust: false, displayMode: true}) } catch (e) { return null } };
const tryM = s => { if (!MJ) return null; try { return MJ.mml(s) } catch (e) { return null } };
console.log = console.error; console.warn = () => {};
process.on('unhandledRejection', () => {});
const out = {};
const names = Object.keys(C).sort();
for (const name of names) {
  const d = C[name], P = probes(name, d), r = {probes: P.length};
  for (const p of P) { const h = tryK(p); if (h) { r.katex = p; r.html = h.replace(/\s+/g, ' ').length < 6000 ? h : null; break } }
  if (!r.katex && !name.startsWith('env:')) { const p = '\\text{' + name + '}'; if (tryK(p)) r.katexText = p }
  for (const p of P) { if (tryM(p)) { r.mathjax = p; break } }
  out[name] = r;
}
process.stdout.write(JSON.stringify(out));
