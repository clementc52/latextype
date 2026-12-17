const fs = require('fs'); const files = process.argv.slice(2).map(f => JSON.parse(fs.readFileSync(f)));
const agg = {}, kinds = {}, fails = {}; let cases = 0, targets = 0, wrong = 0, ce = 0; const lat = [];
const add = (m, o, v) => { const a = m[o] || (m[o] = {n: 0, accept: 0, reject: 0, incomplete: 0, ambiguous: 0, tiers: {}});
  for (const x of ['n', 'accept', 'reject', 'incomplete', 'ambiguous']) a[x] += v[x];
  for (const [t, c] of Object.entries(v.tiers)) a.tiers[t] = (a.tiers[t] || 0) + c };
for (const r of files){
  cases += r.cases; targets += r.targets; wrong += r.wrong; ce += r.ceTimeouts || 0; lat.push(r.lat);
  for (const [k, v] of Object.entries(r.st)){ add(agg, k.split(' ')[0], v); add(kinds, k, v) }
  for (const [k, v] of Object.entries(r.fails)) (fails[k] = fails[k] || []).push(...v);
}
console.log(JSON.stringify({targets, cases, wrong, ceTimeouts: ce, agg}));
for (const [k, v] of Object.entries(kinds)) console.log(k.padEnd(18), JSON.stringify(v));
for (const [k, v] of Object.entries(fails)){ console.log('FAIL', k, v.length); for (const x of v.slice(0, +process.env.SHOW || 3)) console.log('   T:', x.target.slice(0, 160), '\n   I:', x.input.slice(0, 160), '\n  ', JSON.stringify(x.r)) }
console.log(JSON.stringify(lat));
module.exports = {agg, kinds, fails, cases, targets, wrong};
