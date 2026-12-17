// eqv-1 corpus regression run. Usage: node run.cjs <dataDir> <part> <parts> <out.json>
// Every corpus target gets its labelled mutations (mutate.cjs); each case goes through the full decision (verify.cjs:
// the same eqv.js / canon.js / adapt.js / geom.js / t3.js as the browser). Correct = pos accepted, neg not accepted.
const fs = require('fs'), path = require('path');
const [DIR, PART, PARTS, OUT] = [process.argv[2], +process.argv[3], +process.argv[4], process.argv[5]];
const man = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json')));
const V = require(__dirname + '/../../../eqv/verify.cjs').create({katex: require('katex'), verified: new Set(man.eqv?.verified || [])});
const Mu = require('./mutate.cjs'); const {Worker} = require('worker_threads');
const ALG_MAX = 160, ALG_MS = 1500; let ceW = null, ceId = 0, ceTimeouts = 0;
// algebraic equality by the Compute Engine, in a worker thread with a hard time limit (undefined = no answer)
function algEqual(a, b){
  if (a.length > ALG_MAX || b.length > ALG_MAX) return Promise.resolve(undefined);
  if (!ceW) ceW = new Worker(__dirname + '/ce_worker.cjs');
  const id = ++ceId, w = ceW;
  return new Promise(res => { const to = setTimeout(() => { ceTimeouts++; w.terminate(); if (ceW === w) ceW = null; res(undefined) }, ALG_MS);
    const on = m => { if (m.id !== id) return; clearTimeout(to); w.off('message', on); res(m.r) }; w.on('message', on); w.postMessage({id, a, b}) });
}
let seed = 12345 + PART; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const st = {}, fails = {}, lat = {sync: [], full: []}; let targets = 0, cases = 0; const t0 = Date.now();
const bump = (kind, label, r) => { const k = label + ' ' + kind.split(' ')[0]; const s = st[k] || (st[k] = {n: 0, accept: 0, reject: 0, incomplete: 0, ambiguous: 0, tiers: {}});
  s.n++; s[r.state]++; s.tiers[r.tier] = (s.tiers[r.tier] || 0) + 1 };
const record = (kind, label, src, alt, r) => { const ok = label === 'pos' ? r.state === 'accept' : r.state !== 'accept'; if (!ok){ const k = label + ' ' + kind; const a = fails[k] || (fails[k] = []); if (a.length < 40) a.push({target: src, input: alt, r}) } return ok };
let wrong = 0;
(async () => {
  const shards = fs.readdirSync(DIR).filter(f => /^s\d+\.json$/.test(f)).sort().filter((f, i) => i % PARTS === PART);
  for (const f of shards){
    const d = JSON.parse(fs.readFileSync(path.join(DIR, f)));
    for (const row of d.e){
      const src = row[0], T = V.prepare({src, xc: !!(row[4] && row[6] !== 1), q: row[6] === 1}); targets++;
      const c = Mu.cases(src, rnd); const rt0 = Date.now();
      const run = async (alt, kind, label) => {
        const a = process.hrtime.bigint(); const dd = V.decide(alt, T); const b = process.hrtime.bigint();
        const r = dd.state === 'pending' ? await V.check(alt, T) : dd; const e = process.hrtime.bigint();
        if (cases % 50 === 0){ lat.sync.push(Number(b - a) / 1e6); lat.full.push(Number(e - a) / 1e6) }
        cases++; bump(kind, label, r); if (!record(kind, label, src, alt, r)) wrong++;
      };
      await run(src, 'identity', 'pos');
      for (const [alt, k] of c.pos) await run(alt, k, 'pos');
      for (const [alt, k] of c.neg) await run(alt, k, 'neg');
      for (const [alt, k] of c.alg){ const eq = await algEqual(src, alt); if (eq === true) await run(alt, k, 'alg') }
      if (Date.now() - rt0 > 2000) console.error('slow target', Date.now() - rt0, 'ms', src.slice(0, 120));
    }
    console.error(f, {targets, cases, wrong, ceTimeouts}, ((Date.now() - t0) / cases).toFixed(3), 'ms/case');
  }
  const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(p * (s.length - 1))] };
  if (ceW) ceW.terminate();
  fs.writeFileSync(OUT, JSON.stringify({dir: DIR, part: PART, parts: PARTS, targets, cases, wrong, st, fails, versions: V.versions, ceTimeouts,
    lat: {samples: lat.sync.length, sync: {p50: q(lat.sync, .5), p99: q(lat.sync, .99), p999: q(lat.sync, .999), max: Math.max(...lat.sync)}, full: {p50: q(lat.full, .5), p99: q(lat.full, .99), max: Math.max(...lat.full)}}, ms: Date.now() - t0}));
})();
