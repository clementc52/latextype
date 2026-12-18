// Builds data/lessons.json: for every lesson in lesson.js, research expressions from the equation bank that fit it.
//   anchors  expressions that use every construction the lesson teaches and nothing outside the lessons so far
//            (a lesson's anchor stays on screen while each construction in it is taught)
//   apply    unfamiliar expressions for the last step of a lesson (and for reviews): at least one of the lesson's
//            constructions, nothing outside the lessons so far
// Only expressions that are not quarantined and that have a cross-checked notation key are used, so answers to them
// are checked by the same equivalence engine as the rest of the game. Papers come with their citation data.
// Run from the repository root: node tools/lesson/build_lessons.js
const fs = require('fs'), path = require('path'), R = p => path.join(__dirname, '..', '..', p);
global.katex = require(R('kx/katex.min.js'));
global.TexStruct = require(R('struct.js')); global.Tutor = require(R('tutor.js'));
const L = require(R('lesson.js'));
const man = JSON.parse(fs.readFileSync(R('data/manifest.json'), 'utf8'));
const td = new Set((man.takedown && man.takedown.papers) || []), tdS = new Set((man.takedown && man.takedown.sids) || []);
const draws = s => { try { katex.renderToString(s, {throwOnError: true, strict: 'ignore'}); return true } catch { return false } };
const out = {version: L.VERSION, built: new Date().toISOString().slice(0, 10), papers: [], lessons: {}};
const pIdx = new Map(), paper = p => { const k = p[0]; if (!pIdx.has(k)){ pIdx.set(k, out.papers.length); out.papers.push(p) } return pIdx.get(k) };
const C = {}; for (const l of L.LESSONS) C[l.id] = {anchors: [], apply: []};
const seen = new Set();
for (let i = 0; i < man.shards; i++){
  const d = JSON.parse(fs.readFileSync(R(`data/s${String(i).padStart(3, '0')}.json`), 'utf8'));
  for (const row of d.e){
    const [e, pi, T, k, h, sid, q] = row, p = d.p[pi];
    if (q === 1 || !h || td.has(p[0]) || (sid && tdS.has(sid)) || e.length > 70 || e.length < 6) continue;
    const sq = e.replace(/\s+/g, ''); if (seen.has(sq)) continue; seen.add(sq);
    if (!L.lessonable(e)) continue;
    for (const l of L.LESSONS){
      if (e.length <= 48 && e.length >= 10 && L.fits(l, e, 'anchor')) C[l.id].anchors.push([e, p, k]);
      if (L.fits(l, e, 'apply')) C[l.id].apply.push([e, p, k]);
    }
  }
}
// quality: anchors near 24 characters with one instance per construction; apply expressions that use all of the
// lesson's constructions first, then by length near 30. One expression per paper per list.
// readability: a statement (with a relation), few commas, no long digit runs, no stray spaces before scripts
const ugly = e => 3 * (e.match(/,/g) || []).length + (/\d{4,}/.test(e) ? 8 : 0) + (/\s[_^]/.test(e) ? 8 : 0) + (/[=<>]/.test(e) ? 0 : 6) + Math.max(0, (e.match(/\(/g) || []).length - 2) * 2 + (/\(\s|\s\)/.test(e) ? 6 : 0) - (/[_^]\{[^{}]{2,}\}/.test(e) ? 3 : 0);
const inst = e => { const U = L.unitsOf(TexStruct.build(e)); return [...U.values()].reduce((a, v) => a + v.length, 0) };
const allOf = (l, e) => { const U = L.unitsOf(TexStruct.build(e)); return l.units.every(u => U.has(u)) };
for (const l of L.LESSONS){
  const onePer = list => { const s = new Set(); return list.filter(([, p]) => !s.has(p[0]) && s.add(p[0])) };
  const A = onePer(C[l.id].anchors.filter(([e]) => draws(e)).sort((a, b) => (Math.abs(a[0].length - 24) + 4 * inst(a[0]) + ugly(a[0])) - (Math.abs(b[0].length - 24) + 4 * inst(b[0]) + ugly(b[0])))).slice(0, 60);
  const P = onePer(C[l.id].apply.filter(([e]) => draws(e)).sort((a, b) => (allOf(l, b[0]) - allOf(l, a[0])) || (Math.abs(a[0].length - 30) + ugly(a[0]) - Math.abs(b[0].length - 30) - ugly(b[0])))).slice(0, 300);
  out.lessons[l.id] = {anchors: A.map(([e, p, k]) => [e, paper(p), k]), apply: P.map(([e, p, k]) => [e, paper(p), k, allOf(l, e) ? 1 : 0])};
  console.log(l.id, 'anchors', C[l.id].anchors.length, '->', A.length, '| apply', C[l.id].apply.length, '->', P.length, '| apply with all constructions', P.filter(([e]) => allOf(l, e)).length);
  console.log('   e.g.', A.slice(0, 4).map(x => x[0]).join('   ;   '), '  ||  ', P.slice(0, 4).map(x => x[0]).join('   ;   '));
}
fs.writeFileSync(R('data/lessons.json'), JSON.stringify(out));
console.log('papers', out.papers.length, 'bytes', fs.statSync(R('data/lessons.json')).size);
