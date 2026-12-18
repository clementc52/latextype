// Builds data/lessons.json: for every lesson in lesson.js (curriculum.js), research expressions that fit it.
//   anchors  expressions that use every unit the lesson teaches and nothing outside the lessons so far
//            (a lesson's anchor stays on screen while each unit in it is taught)
//   apply    unfamiliar expressions for the last step of a lesson (and for reviews): at least one of the lesson's
//            units, nothing outside the lessons so far
//   research per research lesson (curriculum.js RESEARCH): whole expressions of one field that use three or more units
// Only expressions that are not quarantined and that have a cross-checked notation key are used, so answers to them
// are checked by the same equivalence engine as the rest of the game. Papers come with their citation data.
// Where the corpus has too few (fewer than 3 anchors or 10 apply expressions), validated generated examples are added:
// two of the curriculum's own reviewed fragments joined by a relation or a comma, kept only if they draw, have a
// notation key and fit the lesson. They are marked p = -1 (shown as "generated example", never cited as a paper).
// Run from the repository root: node tools/lesson/build_lessons.js
const fs = require('fs'), path = require('path'), R = p => path.join(__dirname, '..', '..', p);
global.katex = require(R('kx/katex.min.js'));
global.TexStruct = require(R('struct.js')); global.Tutor = require(R('tutor.js')); global.Cur = require(R('curriculum.js'));
const L = require(R('lesson.js')), Cn = require(R('canon.js'));
const man = JSON.parse(fs.readFileSync(R('data/manifest.json'), 'utf8'));
const td = new Set((man.takedown && man.takedown.papers) || []), tdS = new Set((man.takedown && man.takedown.sids) || []);
const draws = s => { try { katex.renderToString(s, {throwOnError: true, strict: 'ignore', displayMode: true}); return true } catch { return false } };
const key = s => { const r = Cn.canon(s, katex); return r.ok ? r.key : null };
const out = {version: L.VERSION, built: new Date().toISOString().slice(0, 10), papers: [], lessons: {}, research: {}};
const pIdx = new Map(), paper = p => { const k = p[0]; if (!pIdx.has(k)){ pIdx.set(k, out.papers.length); out.papers.push(p) } return pIdx.get(k) };
const C = {}; for (const l of L.LESSONS) C[l.id] = {anchors: [], apply: []};
const RS = {}; for (const r of Cur.RESEARCH) RS[r.id] = [];
const allow = new Map(L.LESSONS.map(l => [l.id, L.allowedFor(l)]));
const scriptsOk = B => B.N.every(n => !((n.role === 'subscript' || n.role === 'superscript') && !/[a-zA-Z0-9\\]/.test(TexStruct.frag(B, n.id))));
const seen = new Set();
let rows = 0, lessonableN = 0;
for (let i = 0; i < man.shards; i++){
  const d = JSON.parse(fs.readFileSync(R(`data/s${String(i).padStart(3, '0')}.json`), 'utf8'));
  for (const row of d.e){
    const [e, pi, T, k, h, sid, q] = row, p = d.p[pi]; rows++;
    if (q === 1 || !h || td.has(p[0]) || (sid && tdS.has(sid)) || e.length > 90 || e.length < 6) continue;
    const sq = e.replace(/\s+/g, ''); if (seen.has(sq)) continue; seen.add(sq);
    if (!L.lessonable(e)) continue;
    let B; try { B = TexStruct.build(e) } catch { continue }
    const U = L.unitsOf(B); if (U.has('other') || !scriptsOk(B)) continue;
    lessonableN++;
    const us = [...U.keys()];
    for (const l of L.LESSONS){
      if (e.length > 70) break;
      const A = allow.get(l.id); if (!us.every(u => A.has(u) || u === 'space')) continue;
      const has = l.units.filter(u => U.has(u)).length;
      if (has === l.units.length && e.length <= 48 && e.length >= 10) C[l.id].anchors.push([e, p, k]);
      if (has >= 1) C[l.id].apply.push([e, p, k]);
    }
    if (us.filter(u => u !== 'space').length >= 3 && e.length >= 14) for (const r of Cur.RESEARCH) if (r.fields.test(p[3] || '')) RS[r.id].push([e, p, k, us.length]);
  }
}
const ugly = e => 3 * (e.match(/,/g) || []).length + (/\d{4,}/.test(e) ? 8 : 0) + (/\s[_^]/.test(e) ? 8 : 0) + (/[=<>]|\\(le|ge|leq|geq|ne|neq|in|subset|subseteq|to|cong|sim|approx|equiv)\b/.test(e) ? 0 : 6) + Math.max(0, (e.match(/\(/g) || []).length - 2) * 2 + (/\(\s|\s\)/.test(e) ? 6 : 0) - (/[_^]\{[^{}]{2,}\}/.test(e) ? 3 : 0);
const inst = e => { const U = L.unitsOf(TexStruct.build(e)); return [...U.values()].reduce((a, v) => a + v.length, 0) };
const allOf = (l, e) => { const U = L.unitsOf(TexStruct.build(e)); return l.units.every(u => U.has(u)) };
// generated examples: a fragment of the lesson's units joined to a fragment of an earlier unit (or of the lesson)
function generated(l, mode, want){
  const own = l.units.flatMap(u => L.UNITS[u].build.filter(t => !t.rewrite).map(t => t.src));
  const prior = [...allow.get(l.id)].filter(u => !l.units.includes(u)).flatMap(u => L.UNITS[u].build.filter(t => !t.rewrite).map(t => t.src));
  const joins = [' = ', ' + ', ',\\quad ', ' \\le '], res = [], have = new Set();
  const cand = [];
  own.forEach((a, i) => { (prior.length ? prior : own).forEach((b, j) => { if (a !== b) cand.push([a, b, joins[(i + j) % joins.length]]) }) });
  // deterministic shuffle
  let s = 12345; const rnd = () => (s = (s * 1103515245 + 12345) >>> 0) / 4294967296;
  cand.sort(() => rnd() - .5);
  for (const [a, b, j] of cand){
    if (res.length >= want) break;
    const e = a + j + b; if (have.has(e) || e.length > 70) continue;
    if (!/\\(begin|end)/.test(a + b) || mode === 'apply'){ /* environments stay whole */ }
    if (!draws(e) || !key(e) || !L.fits(l, e, mode)) continue;
    have.add(e); res.push([e, -1, 0]);
  }
  return res;
}
let genA = 0, genP = 0;
for (const l of L.LESSONS){
  const onePer = list => { const s = new Set(); return list.filter(([, p]) => !s.has(p[0]) && s.add(p[0])) };
  const A = onePer(C[l.id].anchors.filter(([e]) => draws(e)).sort((a, b) => (Math.abs(a[0].length - 24) + 4 * inst(a[0]) + ugly(a[0])) - (Math.abs(b[0].length - 24) + 4 * inst(b[0]) + ugly(b[0])))).slice(0, 40);
  const P = onePer(C[l.id].apply.filter(([e]) => draws(e)).sort((a, b) => (allOf(l, b[0]) - allOf(l, a[0])) || (Math.abs(a[0].length - 30) + ugly(a[0]) - Math.abs(b[0].length - 30) - ugly(b[0])))).slice(0, 120);
  const anchors = A.map(([e, p, k]) => [e, paper(p), k]), apply = P.map(([e, p, k]) => [e, paper(p), k, allOf(l, e) ? 1 : 0]);
  if (anchors.length < 3){ const g = generated(l, 'anchor', 6 - anchors.length); genA += g.length; anchors.push(...g) }
  if (apply.length < 10){ const g = generated(l, 'apply', 16 - apply.length).map(x => [...x, allOf(l, x[0]) ? 1 : 0]); genP += g.length; apply.push(...g) }
  out.lessons[l.id] = {anchors, apply};
  console.log(l.id.padEnd(14), 'anchors', String(C[l.id].anchors.length).padStart(6), '->', anchors.length, `(${anchors.filter(x => x[1] < 0).length} gen)`, '| apply', String(C[l.id].apply.length).padStart(6), '->', apply.length, `(${apply.filter(x => x[1] < 0).length} gen)`, '| all units', apply.filter(x => x[3]).length);
}
for (const r of Cur.RESEARCH){
  const onePer = list => { const s = new Set(); return list.filter(([, p]) => !s.has(p[0]) && s.add(p[0])) };
  const P = onePer(RS[r.id].filter(([e]) => draws(e)).sort((a, b) => (b[3] - a[3]) || (ugly(a[0]) - ugly(b[0])))).slice(0, 150);
  out.research[r.id] = P.map(([e, p, k]) => [e, paper(p), k]);
  console.log(r.id.padEnd(16), 'candidates', RS[r.id].length, '->', P.length);
}
fs.writeFileSync(R('data/lessons.json'), JSON.stringify(out));
console.log('rows', rows, 'lessonable', lessonableN, 'generated anchors', genA, 'generated apply', genP, 'papers', out.papers.length, 'bytes', fs.statSync(R('data/lessons.json')).size);
