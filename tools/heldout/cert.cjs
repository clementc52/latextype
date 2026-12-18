// Scenario B: ordinary offline cross-engine certification of the new targets, exactly as build_eqv.js does for the bank
// (KaTeX canon-4 key vs MathJax key through adapt-1 under the same policy). Agreeing targets: xc true, q false, and their
// commands join the verified set. Run with NODE_PATH=/home/user/eqv/node_modules. Usage: node cert.cjs <heldout.jsonl> <cert.json>
const fs = require('fs');
const C = require('/home/user/latextype/canon.js'), katex = require('katex');
const {mjKey, kKey} = require('/home/user/latextype/tools/eqv/xcheck.cjs'); const E = require('/home/user/latextype/eqv/eqv.js');
const man = JSON.parse(fs.readFileSync('/home/user/latextype/data/manifest.json'));
const verified = new Set(man.eqv.verified), frozen = verified.size; const t = {}; const st = {n: 0, kfail: 0, mfail: 0, diff: 0, ok: 0};
const diffs = [];
for (const line of fs.readFileSync(process.argv[2], 'utf8').split('\n')){
  if (!line) continue; const r = JSON.parse(line); st.n++;
  const e = r.e, c = C.canon(e, katex); let ok = false, why = '';
  if (!c.ok){ st.kfail++; why = 'katex' }
  else { const a = kKey(e), b = mjKey(e);
    if (!b.ok){ st.mfail++; why = 'mathjax' } else if (a.key !== b.key){ st.diff++; why = 'disagree'; if (diffs.length < 300) diffs.push({eid: r.eid, field: r.field, e}) }
    else { st.ok++; ok = true; for (const x of E.commands(E.tokenize(e) || [])) verified.add(x) } }
  t[r.eid] = {xc: ok, q: !ok, why};
}
fs.writeFileSync(process.argv[3], JSON.stringify({st, frozen_verified: frozen, verified: [...verified].sort(), t, diffs}));
console.log(JSON.stringify({...st, verified: verified.size, frozen}));
