// KaTeX vs MathJax under the same notation policy
// same MathJax engine, adapter and policy as the browser worker (src/mjengine.cjs, site/eqv/adapt.js, canon.js)
const C = require(__dirname + '/../../canon.js'), k = require('katex'), M = require('./src/mjengine.cjs'), A = require(__dirname + '/../../eqv/adapt.js');
const mjKey = s => { try { return C.canonMathML(A.adapt(M.mml(C.opnames(s)), C)) } catch (e){ return {ok: false, why: 'mathjax: ' + (e.message || e)} } };
// \mathscr: KaTeX keeps it apart from \mathcal with a private marker; MathJax draws both with one variant, so the
// marker is dropped from the KaTeX key for this comparison only (MathJax cannot confirm that distinction)
const kKey = s => { const r = C.canon(s, k); if (r.ok && /\\mathscr/.test(s)) r.key = r.key.replace(/ ?"\uE000"/g, ''); return r };
module.exports = {mjKey, kKey};
if (require.main === module) for (const s of ['x^2','\\frac12','\\sum_{i=1}^n a_i','\\hat{x}','\\left(x\\right)^2','\\mathcal{F}','\\mathscr{F}','\\binom{n}{k}','\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}','\\lim_{x\\to 0}f(x)','\\int_0^1 f\\,dx','\\text{if } x']){
  const a = kKey(s), b = mjKey(s); console.log(a.key === b.key ? 'SAME' : 'DIFF', s, '|', a.key, '|', b.key) }
