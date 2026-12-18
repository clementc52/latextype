// Rated-pool sample for the simulations: expression model time T, difficulty d and field, from the local data shards
// (same filter as tools/server/load_items.js). node tools/tcr3/items.js [n=30000] > /path/items.json
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manifest.json')));
const fmap = man.fieldMap.map(([f, re]) => [f, new RegExp(re)]);
const fieldOf = cat => (fmap.find(([, re]) => re.test(cat)) || ['other'])[0];
const diff = T => Math.max(1, Math.min(99, Math.round(100 * (1 - Math.exp(-T / 25)))));
const rows = [];
for (let i = 0; i < man.shards; i++) {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 's' + String(i).padStart(3, '0') + '.json')));
  for (const [e, p, T, k, h, sid, q] of d.e) { if (!h || !sid || q === 1) continue; rows.push({sid, T, d: diff(T), field: fieldOf(d.p[p][3])}) }
}
let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const n = +process.argv[2] || 30000, out = [];
for (let i = 0; i < n; i++) out.push(rows[Math.floor(rnd() * rows.length)]);
process.stdout.write(JSON.stringify(out));
