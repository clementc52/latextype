// eqv-1 worker: the expensive tier (T3), see t3.js. Reports {mj, geom}; eqv.js accepts only when both are true.
// Messages in:  {type:'init'} | {type:'prep', target} | {id, input, target}
// Messages out: {type:'ready', ms, version} | {id, mj, geom, error, ms}
importScripts('../canon.js', 'adapt.js', 'geom.js', 't3.js');
// a copy without the MathJax bundle (eqv/mj/) has no slow tier: the worker says so and the game treats every
// answer that would need it as not confirmed
let missing = null; try { importScripts('mj/engine.js') } catch (err){ missing = 'MathJax bundle not available' }
if (missing) self.onmessage = e => self.postMessage(e.data && e.data.type === 'init' ? {type: 'ready', error: missing} : {id: e.data && e.data.id, error: missing});
else {
const M = self.MJEngine;
// dynamic font ranges load on first use from mj/font/<name>.js (same origin, fixed folder, name reduced to [\w-])
M.init(name => { const f = String(name).split('/').pop().replace(/\.js$/, '').replace(/[^\w-]/g, ''); importScripts('mj/font/' + f + '.js'); return Promise.resolve() });
const T3 = self.EqvT3.create(self.TexCanon, self.EqvAdapt, self.EqvGeom, M);
self.onmessage = async e => {
  const m = e.data || {}, t0 = performance.now();
  if (m.type === 'init'){
    try { await T3.info('\\sum_{i=1}^{n} \\alpha_i x^2 \\le \\int_0^1 f(t)\\,dt'); self.postMessage({type: 'ready', ms: performance.now() - t0, version: M.VERSION}) }
    catch (err){ self.postMessage({type: 'ready', error: String(err && err.message || err)}) }
    return;
  }
  if (m.type === 'prep'){ try { await T3.info(m.target) } catch {} return }   // render the new target ahead of any answer
  try { const r = await T3.compare(m.input, m.target); self.postMessage({id: m.id, mj: r.mj, geom: r.geom, ms: performance.now() - t0}) }
  catch (err){ self.postMessage({id: m.id, error: String(err && err.message || err), ms: performance.now() - t0}) }
};
}
