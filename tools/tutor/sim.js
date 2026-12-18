// Synthetic-learner simulation for tutor.js. SYNTHETIC: the learners below are a model with stated assumptions, not
// people. It checks that the learner model is calibrated against the process it is given, that FSRS's default
// memory model stays usable when true forgetting is exponential (not FSRS's power curve), and that the practice
// policy moves skills to unassisted, delayed recall where a transcription policy does not, under those assumptions.
// It cannot show that real players learn better: that needs real players, unseen exercises and delayed tests.
// Run: node tools/tutor/sim.js [learners=16] [days=14] [perDay=20]
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
global.TexMap = require(path.join(ROOT, 'tex.js'));
const S = require(path.join(ROOT, 'struct.js')); global.TexStruct = S;
const T = require(path.join(ROOT, 'tutor.js'));
const [NL, DAYS, PER] = [+(process.argv[2] || 16), +(process.argv[3] || 14), +(process.argv[4] || 20)];
const DAY = T.DAY, t0 = Date.UTC(2026, 0, 5, 9);
let seed = 12345; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const bank = []; for (const f of ['s005.json', 's020.json', 's035.json', 's045.json']){ const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f))); for (const r of d.e) if (r[0].length < 400) bank.push({e: r[0].replace(/\s+/g, ' ').trim(), p: d.p[r[1]]}) }
const freq = new Map(); for (let k = 0; k < 600; k++){ const x = bank[k * 37 % bank.length]; for (const id of T.skillsOf(S.build(x.e)).keys()) freq.set(id, (freq.get(id) || 0) + 1) }
const avail = new Set(freq.keys()), common = id => (freq.get(id) || 0) / 600;

/* The synthetic learner, per skill: known (bool) and a memory stability in days (true forgetting exponential:
 * p(recall) = exp(−gap / stability)). Assumptions, all stated in the report:
 *   learning chance per opportunity: copy .03, assisted completion .08, retrieval attempt with feedback .15
 *   (the testing effect: retrieval teaches more than copying; this is the assumption the comparison rests on)
 *   guess .1, slip .08; a successful delayed retrieval multiplies stability by 2.2, a failed one keeps it;
 *   new knowledge starts at a stability of 1.5 days; a skill met before but not known stays unknown.
 * A learner who fails a retrieval at the first check asks for hints (the skill becomes assisted) and finishes. */
const TRUE = {learn: {copy: .03, assisted: .08, retrieve: .15}, guess: .1, slip: .08, S0: 1.5, grow: 2.2};
// sensitivity: NO_TESTING_EFFECT=1 makes retrieval teach no more than copying (every learning chance .03)
if (process.env.NO_TESTING_EFFECT) TRUE.learn = {copy: .03, assisted: .03, retrieve: .03};
function learner(){ return {k: {}} }
function truth(L, id){ return L.k[id] || (L.k[id] = {known: false, S: TRUE.S0, last: null}) }
function pRight(L, id, now){ const s = truth(L, id); if (!s.known) return TRUE.guess; const gap = s.last ? (now - s.last) / DAY : 0; return (1 - TRUE.slip) * Math.exp(-gap / s.S) + TRUE.guess * (1 - Math.exp(-gap / s.S)) }
function practise(L, id, kind, ok, now){
  const s = truth(L, id), gap = s.last ? (now - s.last) / DAY : 0;
  if (!s.known && rnd() < TRUE.learn[kind]){ s.known = true; s.S = TRUE.S0 }
  else if (s.known && kind === 'retrieve' && ok && gap >= .5) s.S *= TRUE.grow;
  else if (s.known && kind === 'retrieve' && !ok) s.S = Math.max(TRUE.S0, s.S * .6);
  s.last = now;
}
// one exercise under the tutor policy, mirroring app.js tutorRecord
const calB = [], calF = [];
function tutorExercise(L, M, now){
  const P = T.plan(M, now, avail, common, rnd); if (!P) return;
  const sample = []; for (let j = 0; j < 900; j++) sample.push(bank[rnd() * bank.length | 0]);
  const C = T.candidates(M, P, sample, {max: 20}); if (!C.length){ return }
  const c = C[rnd() * Math.min(3, C.length) | 0]; T.remember(M, {e: c.e, x: c, focus: P.focus, intro: P.intro});
  const B = S.build(c.e), K = T.skillsOf(B), stage = P.stage;
  const holes = stage === 'faded' ? T.holes(B, P.focus, M.sk[P.focus]?.L || 0) : [];
  const inGap = ns => holes.some(([s, e]) => ns.some(n => B.N[n].s >= s && B.N[n].e <= e));
  const items = [];
  for (const [id, ns] of K){
    let ev, ok;
    if (stage === 'worked' || (stage === 'faded' && !inGap(ns))){ ev = 'copy'; ok = true; practise(L, id, 'copy', true, now) }
    else {
      const p = pRight(L, id, now), right = rnd() < p;
      const r = M.sk[id]; const Lm = r ? r.L : T.BKT.L0, et = stage === 'faded' ? 'assisted' : (stage !== 'recall' && c.whole && r?.n ? 'transfer' : 'recall');
      const gapDays = r?.lastPractice ? (now - r.lastPractice) / DAY : 0, ev2 = (et === 'recall' || et === 'transfer') && gapDays >= 1 ? 'retention' : et, pp = T.BKT[ev2];
      calB.push([Lm * (1 - pp.S) + (1 - Lm) * pp.G, right ? 1 : 0, ev2]);
      if (r?.fs && (now - r.fs.last) / DAY >= .5) calF.push([T.R((now - r.fs.last) / DAY, r.fs.S), right ? 1 : 0]);
      if (stage === 'faded'){ ev = 'assisted'; ok = right; practise(L, id, 'retrieve', right, now) }
      else if (right){ ev = et; ok = true; practise(L, id, 'retrieve', true, now) }
      else { ev = et; ok = false; practise(L, id, 'retrieve', false, now); practise(L, id, 'assisted', true, now) }   // asks for hints after the check
    }
    items.push({id, ev, ok});
  }
  T.record(M, items, now, {stage, focus: P.focus, solved: true, firstTry: items.every(i => i.ok), ctx: c.ctx});
}
// transcription baseline: every exercise a guided retype of a bank expression (the old next-token guidance)
function copyExercise(L, now){
  const x = bank[rnd() * bank.length | 0]; for (const id of T.skillsOf(S.build(x.e)).keys()) practise(L, id, 'copy', true, now);
}
// delayed post-test, a week after the last session: unassisted recall of each skill on unseen material,
// weighted by how often the skill occurs in the bank (top 40 skills)
const TOP = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40);
function postTest(L, now){ let w = 0, s = 0; for (const [id, f] of TOP){ w += f; s += f * pRight(L, id, now) } return s / w }
function ece(pairs, nb = 10){
  const bins = Array.from({length: nb}, () => [0, 0, 0]);
  for (const [p, y] of pairs){ const b = Math.min(nb - 1, p * nb | 0); bins[b][0] += p; bins[b][1] += y; bins[b][2]++ }
  let e = 0; const rows = []; for (const [sp, sy, n] of bins) if (n){ e += Math.abs(sp - sy) / pairs.length; rows.push([+(sp / n).toFixed(2), +(sy / n).toFixed(2), n]) }
  return {ece: +e.toFixed(3), rows};
}
const brier = pairs => +(pairs.reduce((a, [p, y]) => a + (p - y) ** 2, 0) / pairs.length).toFixed(4);
const ms0 = Date.now();
if (process.env.NOFORGET) T.BKT.forget = false;
const res = {tutor: [], copy: [], mastered: [], masteredTrue: []};
for (let l = 0; l < NL; l++){
  const L = learner(), M = T.model({}), Lc = learner();
  for (let d = 0; d < DAYS; d++) for (let k = 0; k < PER; k++){ const now = t0 + d * DAY + k * 90e3; tutorExercise(L, M, now); copyExercise(Lc, now) }
  const end = t0 + (DAYS + 7) * DAY;
  res.tutor.push(postTest(L, end)); res.copy.push(postTest(Lc, end));
  const ms = Object.keys(M.sk).filter(id => T.mastered(M.sk[id])); res.mastered.push(ms.length);
  res.masteredTrue.push(ms.length ? ms.filter(id => truth(L, id).known).length / ms.length : null);
}
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const meanB = mean(calB.map(c => c[1])), base = brier(calB.map(([, y]) => [meanB, y]));
const out = {
  note: 'SYNTHETIC learners with the stated assumptions; not evidence about real players',
  learners: NL, days: DAYS, perDay: PER, assumptions: TRUE,
  bkt: {n: calB.length, brier: brier(calB), brierConstant: base, ...ece(calB)},
  fsrs: {n: calF.length, brier: calF.length ? brier(calF) : null, ...ece(calF)},
  postTest7d: {tutor: +mean(res.tutor).toFixed(3), transcription: +mean(res.copy).toFixed(3)},
  masteredPerLearner: +mean(res.mastered).toFixed(1), masteredTrulyKnown: +mean(res.masteredTrue.filter(x => x != null)).toFixed(3),
  secs: Math.round((Date.now() - ms0) / 1000)
};
console.log(JSON.stringify(out, null, 1));
if (process.env.SIM_OUT) fs.writeFileSync(process.env.SIM_OUT, JSON.stringify(out, null, 1));
