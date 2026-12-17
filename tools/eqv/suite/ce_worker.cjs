// Compute Engine 0.224.0 in a worker thread, so a slow simplification can be cut off from outside
const {parentPort} = require('worker_threads'); const {ComputeEngine} = require('@cortex-js/compute-engine'); const ce = new ComputeEngine();
const eq = (a, b) => { const r = ce.parse(a).isEqual(ce.parse(b)); if (r !== undefined) return r;
  const [a1, a2] = a.split('='), [b1, b2] = b.split('='); if (a2 === undefined || b2 === undefined) return undefined;
  return ce.parse(a1).isEqual(ce.parse(b1)) === true && ce.parse(a2).isEqual(ce.parse(b2)) === true ? true : undefined };
parentPort.on('message', ({id, a, b}) => { let r; try { r = eq(a, b) } catch { r = undefined } parentPort.postMessage({id, r}) });
