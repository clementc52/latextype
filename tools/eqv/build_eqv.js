// eqv-1 offline precompute for a shard directory (requirement: canonical representations for the whole corpus).
// For every target: canon-3 KaTeX hash (row[4], '' = KaTeX cannot read it), and a KaTeX-vs-MathJax cross-check under
// the same notation policy. A target whose two engines disagree, or that MathJax cannot read, is quarantined
// (row[6] = 1): it stays playable in practice with the slow tier only, and never enters rated or ranked play.
// The manifest records eqv: {version, canon, katex, mathjax, quarantined, verified} where verified lists the
// commands seen in cross-checked targets (the fast KaTeX tier accepts only inputs built from these commands).
const fs = require('fs'), path = require('path'); const DIR = process.argv[2];
const C = require(__dirname + '/../../canon.js'), katex = require('katex');
const {mjKey, kKey} = require(__dirname + '/xcheck.cjs'); const E = require(__dirname + '/../../eqv/eqv.js');
const M = require(__dirname + '/src/mjengine.cjs');
const st = {n: 0, kfail: 0, mfail: 0, diff: 0, ok: 0}, verified = new Map(), t0 = Date.now();
for (const f of fs.readdirSync(DIR).filter(f => /^s\d+\.json$/.test(f)).sort()){
  const p = path.join(DIR, f), d = JSON.parse(fs.readFileSync(p));
  d.e = d.e.map(r => {
    st.n++; const e = r[0], c = C.canon(e, katex); let q = 0;
    if (!c.ok){ st.kfail++; q = 1 }
    else { const a = kKey(e), b = mjKey(e);
      if (!b.ok){ st.mfail++; q = 1 } else if (a.key !== b.key){ st.diff++; q = 1 }
      else { st.ok++; for (const x of E.commands(E.tokenize(e) || [])) verified.set(x, (verified.get(x) || 0) + 1) } }
    const o = [e, r[1], r[2], r[3], c.ok ? c.hash : '', r[5]]; if (q) o[6] = 1; return o });
  fs.writeFileSync(p, JSON.stringify(d));
  console.error(f, st, ((Date.now() - t0) / st.n).toFixed(2), 'ms/expr');
}
const mp = path.join(DIR, 'manifest.json'), m = JSON.parse(fs.readFileSync(mp));
m.eqv = {version: E.VERSION, canon: C.CANON.version, katex: katex.version, mathjax: M.VERSION, quarantined: st.n - st.ok,
  verified: [...verified.keys()].sort()};
fs.writeFileSync(mp, JSON.stringify(m)); console.log(JSON.stringify({...st, verified: verified.size}));
