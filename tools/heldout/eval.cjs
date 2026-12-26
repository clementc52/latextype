// Frozen-validator evaluation. Usage: node eval.cjs <cases.jsonl> <scenario A|B> <part> <parts> <out.jsonl> [cert.json]
// Loads the validator exactly as committed at b095cfd (latextype/eqv/verify.cjs -> eqv.js, canon.js, adapt.js, geom.js,
// t3.js, MathJax 4.1.3 engine). Scenario A: frozen production manifest; a new target has no bank row, so it is
// prepared as the app does for a row without precomputed data (xc false, q true). Scenario B: the new targets went
// through the ordinary offline certification (cert.json: per target xc/q and the enlarged verified set).
// The validator never sees a label. Output per case: cid, state, tier, why, sync ms, full ms.
const fs = require('fs'), readline = require('readline');
const [CASES, SCEN, PART, PARTS, OUT, CERT] = [process.argv[2], process.argv[3], +process.argv[4], +process.argv[5], process.argv[6], process.argv[7]];
const man = JSON.parse(fs.readFileSync('/home/user/latextype/data/manifest.json'));
let verified = new Set(man.eqv.verified), cert = null;
if (SCEN === 'B'){ cert = JSON.parse(fs.readFileSync(CERT)); verified = new Set(cert.verified) }
const V = require('/home/user/latextype/eqv/verify.cjs').create({katex: require('/home/user/eqv/node_modules/katex'), verified, mathjaxPath: '/home/user/eqv/src/mjengine.cjs'});
const out = fs.createWriteStream(OUT);
(async () => {
  const rl = readline.createInterface({input: fs.createReadStream(CASES)}); let n = 0, T = null, Teid = null; const t0 = Date.now();
  for await (const line of rl){
    if (!line) continue;
    const c = JSON.parse(line);
    // cases are grouped by target; a target belongs to part (hash of eid) % parts
    let h = 0; for (const ch of c.eid) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    if (h % PARTS !== PART) continue;
    if (Teid !== c.eid){
      Teid = c.eid;
      const meta = SCEN === 'B' ? (cert.t[c.eid] || {xc: false, q: true}) : {xc: false, q: true};
      T = V.prepare({src: c.target, xc: meta.xc, q: meta.q});
    }
    const a = process.hrtime.bigint(); let r = V.decide(c.input, T); const b = process.hrtime.bigint();
    if (r.state === 'pending') r = await V.check(c.input, T);
    const e = process.hrtime.bigint();
    out.write(JSON.stringify({cid: c.cid, s: r.state, t: r.tier, w: r.why || undefined, ms: Number(b - a) / 1e6, mf: Number(e - a) / 1e6}) + '\n');
    if (++n % 20000 === 0) console.error(SCEN, PART, n, ((Date.now() - t0) / n).toFixed(3), 'ms/case');
  }
  out.end(); console.error('done', SCEN, PART, n, Date.now() - t0, 'ms');
})();
