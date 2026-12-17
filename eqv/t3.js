(function (root) {
'use strict';
// eqv-1 tier 3, shared by the browser worker (worker.js) and the Node verifier (verify.cjs): same code, same policy.
// info(s): MathJax presentation-MathML key (adapt-1 + canon policy) and SVG glyph geometry (geom-1) of one source.
// compare(a, b): {mj, geom}; eqv.js accepts only when both are true.
function create(C, A, G, M, max){
  const MAXLEN = 1500, cache = new Map(), CACHE_MAX = max || 256;
  async function info(s){
    if (cache.has(s)) return cache.get(s);
    if (typeof s !== 'string' || s.length > MAXLEN) throw new Error('limits');
    const pre = C.opnames(s);
    const k = C.canonMathML(A.adapt(M.mml(pre), C));
    if (!k.ok) throw new Error('mathjax tree: ' + k.why);
    const r = {key: k.key, geom: G.fingerprint(await M.svg(pre))};
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(s, r); return r;
  }
  async function compare(a, b){ const [x, y] = [await info(a), await info(b)]; return {mj: x.key === y.key, geom: x.geom === y.geom} }
  return {info, compare, cache};
}
const api = {create, VERSION: 't3-1'};
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EqvT3 = api;
})(typeof self !== 'undefined' ? self : this);
