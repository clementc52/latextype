// Unit checks for tutor.js (tutor-1): skills, BKT, FSRS (against py-fsrs reference values), evidence recording,
// the practice policy and exercise generation on real bank shards. Run: node tools/tutor/tutor_unit.js
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
global.TexMap = require(path.join(ROOT, 'tex.js'));
const S = require(path.join(ROOT, 'struct.js')); global.TexStruct = S;
const T = require(path.join(ROOT, 'tutor.js'));
const R = []; const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, i ? '· ' + String(i).slice(0, 240) : '') };
const DAY = T.DAY, t0 = Date.UTC(2026, 0, 1);
const bank = []; for (const f of ['s010.json', 's030.json', 's050.json']){ const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f))); for (const r of d.e) bank.push({e: r[0].replace(/\s+/g, ' ').trim(), p: d.p[r[1]]}) }

// ---------------------------------------------------------------- skills
const K = s => [...T.skillsOf(S.build(s)).keys()].sort();
ok('skills: \\frac{a}{b+1}=\\sqrt[3]{x_i^2+y} has command, family and construction skills', ['c:frac', 'c:sqrt', 'f:fractions', 'f:roots', 'f:scripts', 'k:fraction', 'k:root-index', 'k:subsup'].every(x => K('\\frac{a}{b+1}=\\sqrt[3]{x_i^2+y}').includes(x)), K('\\frac{a}{b+1}=\\sqrt[3]{x_i^2+y}'));
ok('skills: limits on a big operator are not ordinary scripts', K('\\sum_{k=1}^{n} a_k').includes('k:limits') && K('\\sum_{k=1}^{n} a_k').includes('k:sub'), K('\\sum_{k=1}^{n} a_k'));
ok('skills: nested fraction and fraction in a script', K('\\frac{1}{1+\\frac{1}{x}}').includes('k:nested-fraction') && K('e^{\\frac{x}{2}}').includes('k:fraction-in-script'));
ok('skills: spellings that draw the same are one command (\\le = \\leq)', K('a\\le b').includes('c:leq') && !K('a\\le b').includes('c:le'), K('a\\le b'));
ok('skills: environments, \\left…\\right, \\operatorname, scripts of several symbols', K('\\begin{pmatrix}a\\end{pmatrix}').includes('k:matrix') && K('\\left(x\\right)').includes('k:left-right') && K('\\operatorname{Var}(X)').includes('k:operatorname') && K('x^{n+1}').includes('k:script-group'));

// ---------------------------------------------------------------- BKT
const types = ['assisted', 'recall', 'transfer', 'retention'];
ok('BKT: every observed evidence type satisfies 1 − slip ≥ guess and has all parameters in (0,1)', types.every(k => { const p = T.BKT[k]; return 1 - p.S >= p.G && [p.G, p.S, p.T].every(v => v > 0 && v < 1) }));
ok('BKT: a success raises P(known), a failure lowers it (before the learning step)', types.every(k => T.bkt(.4, k, true) > .4) && types.every(k => { const p = T.BKT[k]; return T.bkt(.4, k, false) < .4 + (1 - .4) * p.T && (.4 * p.S / (.4 * p.S + .6 * (1 - p.G))) < .4 }));
ok('BKT: copying is never evidence of knowledge (only the learning rate applies, success or not)', Math.abs(T.bkt(.3, 'copy', true) - (.3 + .7 * T.BKT.copy.T)) < 1e-12 && T.bkt(.3, 'copy', true) === T.bkt(.3, 'copy', false));
ok('BKT: unassisted recall is stronger evidence than assisted completion', T.bkt(.3, 'recall', true) > T.bkt(.3, 'assisted', true));

// ---------------------------------------------------------------- FSRS against py-fsrs 4.1.2 (FSRS-5)
const ref = JSON.parse(fs.readFileSync(path.join(__dirname, 'fsrs_ref.json')));
ok('FSRS: default weights are the reference implementation\'s', ref.w.length === T.W.length && ref.w.every((v, i) => v === T.W[i]));
const I3 = T.fsrsInit(3, 0), I1 = T.fsrsInit(1, 0);
ok('FSRS: initial stability and difficulty match the reference', Math.abs(I3.S - ref.init[2].S) < 1e-12 && Math.abs(I3.D - ref.init[2].D) < 1e-9 && Math.abs(I1.D - ref.init[0].D) < 1e-9);
let worst = 0, nRef = 0; for (const st of ref.steps){ if (st.t < .5) continue; nRef++; const f = T.fsrsReview({S: st.S, D: st.D, last: 0, reps: 1, lapses: 0}, st.g, st.t * DAY); worst = Math.max(worst, Math.abs(f.S - st.S1) / st.S1, Math.abs(f.D - st.D1)) }
ok(`FSRS: ${nRef} random reviews a half day or more apart match the reference stability and difficulty (worst error ${worst.toExponential(1)})`, nRef > 300 && worst < 1e-9);
ok('FSRS: reviews less than half a day apart leave the memory state unchanged (same-day terms not modelled)', ref.steps.filter(st => st.t < .5).every(st => T.fsrsReview({S: st.S, D: st.D, last: 0, reps: 1, lapses: 0}, st.g, st.t * DAY).S === st.S));
ok('FSRS: predicted recall is 90% after exactly one stability, and the review interval at 90% equals the stability', Math.abs(T.R(7, 7) - .9) < 1e-12 && Math.abs(T.interval(7) - 7) < 1e-9);

// ---------------------------------------------------------------- recording
{
  const M = T.model({}); const id = 'c:frac';
  T.record(M, [{id, ev: 'copy', ok: true}], t0);
  ok('record: copying starts no memory schedule', !M.sk[id].fs && M.sk[id].ev.copy === 1);
  T.record(M, [{id, ev: 'assisted', ok: true}], t0 + 60e3);
  ok('record: an assisted success starts no memory schedule either', !M.sk[id].fs);
  T.record(M, [{id, ev: 'recall', ok: true}], t0 + 120e3);
  const due1 = M.sk[id].fs?.due;
  ok('record: the first unassisted success starts the schedule, first review a few days later', !!due1 && due1 - (t0 + 120e3) > 2 * DAY && due1 - (t0 + 120e3) < 5 * DAY, (due1 - t0) / DAY);
  T.record(M, [{id, ev: 'recall', ok: true}], t0 + 3600e3);
  ok('record: a same-day repetition does not move the schedule', M.sk[id].fs.due === due1);
  T.record(M, [{id, ev: 'recall', ok: true}], t0 + 4 * DAY);
  ok('record: recall a day or more after the last practice counts as delayed retention, and the next interval grows', M.sk[id].ev.retention === 1 && M.sk[id].fs.due - (t0 + 4 * DAY) > due1 - (t0 + 120e3), JSON.stringify(M.sk[id].ev));
  const S1 = M.sk[id].fs.S; T.record(M, [{id, ev: 'transfer', ok: false}], t0 + 30 * DAY);
  ok('record: a lapse shrinks stability and counts a failure', M.sk[id].fs.S < S1 && M.sk[id].ev.fail === 1 && M.sk[id].fs.lapses === 1);
  const L = {log: []}; Object.assign(L, T.model({}));
  T.record(L, [{id: 'k:sub', ev: 'copy', ok: true}], t0, {stage: 'worked', solved: true});
  T.record(L, [{id: 'k:sub', ev: 'recall', ok: true}], t0 + 1, {stage: 'recall', solved: true, firstTry: true});
  T.record(L, [{id: 'k:sub', ev: 'transfer', ok: false}], t0 + 2, {stage: 'transfer', solved: false, firstTry: false});
  const m = T.measures(L);
  ok('measures: unseen exercises, transfer and tutorial completion are counted apart', m.unseen.n === 2 && m.unseen.firstTry === 1 && m.transfer.n === 1 && m.tutorials.n === 1 && m.tutorials.done === 1, JSON.stringify(m));
  ok('mastered needs P(known) ≥ .95 and a transfer success; retained also needs delayed recall', !T.mastered({L: .97, ev: {transfer: 0}}) && T.mastered({L: .97, ev: {transfer: 1}}) && !T.retained({L: .97, ev: {transfer: 1, retention: 0}}) && T.retained({L: .97, ev: {transfer: 1, retention: 1}}));
}

// ---------------------------------------------------------------- policy
{
  const avail = new Set(['k:sub', 'k:sup', 'k:fraction', 'c:frac', 'f:fractions', 'c:alpha', 'f:greek', 'k:limits']), common = id => ({'k:sub': .57, 'k:sup': .42, 'c:alpha': .2, 'f:greek': .4, 'k:fraction': .3, 'c:frac': .3, 'f:fractions': .3, 'k:limits': .1})[id] || 0;
  const M = T.model({}), rnd = (() => { let s = 1; return () => (s = (s * 16807) % 2147483647) / 2147483647 })();
  let P = T.plan(M, t0, avail, common, rnd);
  ok('plan: a new learner starts with a worked example of the most common skill', P.stage === 'worked' && P.focus === 'k:sub', JSON.stringify(P));
  M.sk['k:fraction'] = {L: .5, n: 3, ev: {transfer: 0}, fs: {S: 3, D: 5, last: t0 - 5 * DAY, due: t0 - DAY}};
  M.sk['k:sub'] = {L: .2, n: 2, ev: {transfer: 0}};
  P = T.plan(M, t0, avail, common, rnd);
  ok('plan: a due review comes first, on a new expression', P.stage === 'review' && P.focus === 'k:fraction', JSON.stringify(P));
  M.sk['k:fraction'].fs.due = t0 + 3 * DAY;
  M.sk['k:sup'] = {L: .45, n: 2, ev: {transfer: 0}}; M.sk['c:alpha'] = {L: .7, n: 2, ev: {transfer: 0}};
  P = T.plan(M, t0, avail, common, rnd);
  ok('plan: while the working set has room, the most common skill not mastered joins it, at the stage its evidence allows', P.intro && P.focus === 'k:sub' && P.stage === 'worked', JSON.stringify(P));
  M.ws = ['k:sub', 'k:sup', 'k:fraction'];
  const seq = []; for (let k = 0; k < 40; k++){ const now = t0 + k * 60e3, q = T.plan(M, now, avail, common, rnd); seq.push(q.focus); M.lastFocus = [q.focus, ...(M.lastFocus || [])]; M.sk[q.focus].lastPractice = now }
  ok('plan: with a full working set, practice interleaves its skills (never the same skill twice in a row) and introduces nothing new', seq.every((x, i) => !i || x !== seq[i - 1]) && new Set(seq).size === 3 && seq.every(x => M.ws.includes(x)), seq.slice(0, 12).join(' '));
  ok('plan: the stage follows the evidence (P(known) .2 → worked, .45 → faded, .7 → recall)', T.stageFor({L: .2}) === 'worked' && T.stageFor({L: .45}) === 'faded' && T.stageFor({L: .7}) === 'recall' && T.stageFor({L: .97, ev: {transfer: 0}}) === 'transfer');
  const M2 = T.model({}); M2.sk['k:limits'] = {L: .97, n: 8, ev: {transfer: 0}}; M2.ws = ['k:limits', 'k:sub', 'k:sup']; M2.sk['k:sub'] = {L: .2, n: 1, ev: {}, lastPractice: t0}; M2.sk['k:sup'] = {L: .2, n: 1, ev: {}, lastPractice: t0}; M2.lastFocus = ['k:sub'];
  P = T.plan(M2, t0, avail, common, () => .1);
  ok('plan: a skill that is solid in exercises but untested on an unseen whole expression gets a transfer exercise before it can count as mastered', P.stage === 'transfer' && P.focus === 'k:limits', JSON.stringify(P));
  ok('plan: a mastered skill leaves the working set', (M2.sk['k:limits'].ev.transfer = 1, T.plan(M2, t0, avail, common, () => .1), !M2.ws.includes('k:limits')));
}

// ---------------------------------------------------------------- exercise generation on the real bank
{
  const M = T.model({}), t = Date.now(); const got = [], foci = ['k:sub', 'k:fraction', 'k:limits', 'c:mathbb', 'k:left-right', 'k:sup'];
  const ms0 = Date.now();
  for (let k = 0; k < 120; k++){
    const focus = foci[k % foci.length], stage = ['worked', 'faded', 'recall'][k % 3];
    const sample = []; for (let j = 0; j < 1500; j++) sample.push(bank[(k * 7919 + j * 104729) % bank.length]);
    const C = T.candidates(M, {focus, stage}, sample, {max: 30}); if (!C.length) continue;
    const c = C[0]; got.push({focus, e: c.e, has: T.skillsOf(S.build(c.e)).has(focus), p: c.x.p[0], len: c.e.length}); T.remember(M, {e: c.e, x: c.x, focus});
  }
  const ms = (Date.now() - ms0) / Math.max(1, got.length);
  ok(`generation: ${got.length} of 120 plans got an exercise from a 1,500-expression sample`, got.length >= 110, got.length);
  ok('generation: every exercise contains its focus skill', got.every(g => g.has), got.filter(g => !g.has).map(g => g.e).slice(0, 3).join(' | '));
  ok('generation: no fragment is ever presented twice', new Set(got.map(g => g.e.replace(/\s+/g, ''))).size === got.length);
  const papers = new Set(got.map(g => g.p)).size;
  ok(`generation: exercises come from many papers (${papers} papers for ${got.length} exercises)`, papers >= got.length * .8);
  ok(`generation: guided exercises are short fragments (median ${got.map(g => g.len).sort((a, b) => a - b)[got.length >> 1]} characters)`, got.map(g => g.len).sort((a, b) => a - b)[got.length >> 1] <= 60);
  ok(`generation: ${ms.toFixed(1)} ms per exercise (budget 150 ms)`, ms < 150);
  const Mt = T.model({}); Mt.sk['f:scripts'] = {L: .8, n: 5, ev: {}}; Mt.sk['k:sub'] = {L: .8, n: 5, ev: {}};
  const sample = bank.slice(0, 3000), Ct = T.candidates(Mt, {focus: 'k:fraction', stage: 'transfer'}, sample, {max: 40});
  ok('generation: transfer exercises are whole expressions or long pieces that combine the focus with a known skill', Ct.length > 5 && Ct.every(c => (c.whole || c.e.length >= 30) && c.known >= 1), Ct.slice(0, 2).map(c => c.e).join(' | '));
}

// ---------------------------------------------------------------- faded holes
{
  const B = S.build('\\frac{a}{b}+\\frac{c}{d}=\\frac{ad+bc}{bd}');
  const h1 = T.holes(B, 'k:fraction', .35), h3 = T.holes(B, 'k:fraction', .55);
  ok('fading: early on only the last instance is cut out (backward fading); later every instance', h1.length === 1 && B.src.slice(...h1[0]) === '\\frac{ad+bc}{bd}' && h3.length === 3, JSON.stringify(h1));
  const Bn = S.build('\\frac{1}{1+\\frac{1}{x}}'), hn = T.holes(Bn, 'k:fraction', .55);
  ok('fading: a nested instance is covered by its outermost one', hn.length === 1 && Bn.src.slice(...hn[0]) === Bn.src, JSON.stringify(hn));
  const Bs = S.build('\\sum_{k=1}^{n} a_k'), hs = T.holes(Bs, 'k:limits', .35);
  ok('fading: for scripts the gap is the scripts, the base stays (fill in the limits of \\sum)', hs.length === 1 && Bs.src.slice(...hs[0]) === '_{k=1}^{n}', JSON.stringify(hs));
}
console.log(`${R.filter(Boolean).length}/${R.length} tutor checks pass`);
process.exit(R.every(Boolean) ? 0 : 1);
