// eqv-1 verifier for Node: the same decision code as the browser (eqv.js, canon.js, adapt.js, geom.js, t3.js) with
// MathJax in-process. Meant for offline corpus work and for a ranked-play server, if one is ever run: a server would
// re-check each submitted final answer against the target with check() and ignore the client's verdict.
// Usage: const V = require('./verify.cjs'); const v = V.create({verified}); await v.check(input, {src, xc, q})
const path = require('path');
const C = require(path.join(__dirname, '../canon.js')), E = require('./eqv.js'), A = require('./adapt.js'), G = require('./geom.js'), T3m = require('./t3.js');
function create(o = {}){
  const MJ = o.mathjaxPath || process.env.EQV_MATHJAX || [path.join(__dirname, '../tools/eqv/src/mjengine.cjs'), '/home/user/eqv/src/mjengine.cjs'].find(f => require('fs').existsSync(f)), req = require('module').createRequire(MJ);
  const katex = o.katex || req('katex'), M = o.mathjax || req(MJ);
  M.init(o.asyncLoad || (n => Promise.resolve(req(n.replace(/^@mathjax\/mathjax-newcm-font\/js\//, '@mathjax/mathjax-newcm-font/cjs/') + (/\.js$/.test(n) ? '' : '.js')))));
  const T3 = T3m.create(C, A, G, M, o.cache || 4096);
  const eng = E.create({canon: C, katex, verified: o.verified || new Set(), worker: (a, b) => T3.compare(a, b).catch(e => ({error: String(e.message || e)}))});
  // full decision for one answer; T = {src, xc, q} as stored in the shard row
  async function check(input, T){ const P = T.tok ? T : eng.prepare(T); return eng.check(input, P) }
  return {...eng, check, T3, versions: {eqv: E.VERSION, canon: C.CANON.version, katex: katex.version, mathjax: M.VERSION}};
}
module.exports = {create};
