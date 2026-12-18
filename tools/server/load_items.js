// Export the rated-play expression bank for the backend: one TSV row per expression that rated play may use
// (canonical hash present, not quarantined, not on the takedown list). Load it with
//   psql "$DB_URL" -c "\copy public.rated_items (sid, src, t, d, h, st, aid, field, kind, title, au, lic) from 'rated_items.tsv'"
// node tools/server/load_items.js [out=rated_items.tsv] [maxShards]
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const Rated = require(path.join(ROOT, 'rated.js'));
const KIND = ['from a proof', 'from a proof', 'from a proof', 'displayed in the paper', 'displayed in the paper', 'from the abstract', 'from the text'];
const diff = T => Math.max(1, Math.min(99, Math.round(100 * (1 - Math.exp(-T / 25)))));
function rows(maxShards){
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manifest.json')));
  const fmap = (man.fieldMap || []).map(([f, re]) => [f, new RegExp(re)]), fieldOf = cat => (fmap.find(([, re]) => re.test(cat)) || ['other'])[0];
  const td = man.takedown || {}, tdP = new Set(td.papers || []), tdS = new Set(td.sids || []);
  const out = [];
  for (let i = 0; i < Math.min(man.shards, maxShards || 1e9); i++){
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 's' + String(i).padStart(3, '0') + '.json')));
    for (const [e, p, T, k, h, sid, q] of d.e){
      if (!h || !sid || q === 1 || tdS.has(sid) || tdP.has(d.p[p][0])) continue;
      if (/[\t\r\n]/.test(e)) continue;
      const pp = d.p[p];
      out.push({sid, src: e, t: T, d: diff(T), h, st: Rated.structType(e), aid: pp[0] || '', field: fieldOf(pp[3] || ''), kind: KIND[k] || '', title: pp[1] || '', au: pp[2] || '', lic: pp[4] || ''});
    }
  }
  return out;
}
if (require.main === module){
  const out = process.argv[2] || 'rated_items.tsv', R = rows(+process.argv[3] || 0);
  const esc = s => String(s).replace(/\\/g, '\\\\');
  const clean = s => esc(String(s).replace(/[\t\r\n]/g, ' '));
  fs.writeFileSync(out, R.map(r => [r.sid, esc(r.src), r.t, r.d, r.h, r.st, r.aid, r.field, r.kind, clean(r.title), clean(r.au), r.lic].join('\t')).join('\n') + '\n');
  console.log(R.length, 'rows ->', out);
}
module.exports = {rows};
