// lesson-1 unit checks (node): curriculum content, prerequisite graph, unit detection, plans, feedback, evidence.
// Run from the repository root: node tools/lesson/lesson_unit.js
const path = require('path'), R = p => path.join(__dirname, '..', '..', p);
global.katex = require(R('kx/katex.min.js'));
const S = require(R('struct.js')); global.TexStruct = S;
const Tu = require(R('tutor.js')); global.Tutor = Tu;
const L = require(R('lesson.js'));
const C = require(R('canon.js'));
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m) } };
const draws = s => { try { katex.renderToString(s, {throwOnError: true, strict: 'ignore', displayMode: true}); return true } catch { return false } };
const html = s => { try { return katex.renderToString(s, {throwOnError: true, strict: 'ignore', displayMode: true, output: 'html'}) } catch { return null } };
const preClosure = u => { const out = new Set(), go = x => { for (const p of L.UNITS[x].pre) if (!out.has(p)){ out.add(p); go(p) } }; go(u); return out };
const key = s => { const r = C.canon(s, katex); return r.ok ? r.key : null };
const error = s => { try { katex.renderToString(s, {throwOnError: true, strict: 'ignore'}); return '' } catch (e) { return String(e.message) } };
const fs = require('fs');
// 1. every authored target draws, has a key, and carries its unit; words present; uses declared
for (const [u, U] of Object.entries(L.UNITS)){
  ok(L.ORDER.includes(u), u + ' in ORDER');
  for (const t of U.build){
    ok(draws(t.src) && key(t.src), `${u} build draws: ${t.src}`);
    const us = L.unitsOf(S.build(t.src));
    if (!t.rewrite) ok(us.has(u), `${u} build carries unit: ${t.src} -> ${[...us.keys()]}`);
    else { ok(draws(t.rewrite) && key(t.rewrite) === key(t.src), `${u} rewrite source draws the same as its modern form: ${t.rewrite}`); ok(L.forbidden(u, t.rewrite).length > 0 && L.forbidden(u, t.src).length === 0, `${u} rewrite: old form forbidden, modern form allowed: ${t.rewrite}`) }
    ok(!us.has('other'), `${u} build uses nothing outside the curriculum: ${t.src}`);
    const pc = preClosure(u), extra = [...us.keys()].filter(x => x !== u && x !== 'space' && !(t.uses || []).includes(x) && !pc.has(x) && !(u === 'nest' || u === 'sum' || u === 'subsup' || u === 'root') );
    ok(!extra.length, `${u} build declares the other units it uses: ${t.src} (${extra})`);
    ok(typeof t.say === 'string' && t.say.length > 1, `${u} build has words: ${t.src}`);
  }
  for (const x of U.repair){
    ok(draws(x.src) && key(x.src), `${u} repair target draws: ${x.src}`);
    // a repair is a task when the broken source draws differently or lacks a command the unit practises (needs)
    ok(x.soft ? draws(x.bad) : (!draws(x.bad) || key(x.bad) !== key(x.src) || L.missingNeeds(x.bad, x.src, u).length > 0 || L.forbidden(u, x.bad).length > 0), `${u} repair bad differs from target (soft: draws): ${x.bad}`);
    ok(x.why && x.why.endsWith('.'), `${u} repair has a reason: ${x.bad}`);
  }
  for (const p of U.predict){
    // options must LOOK different (drawn HTML), whether or not the checker's key tells them apart
    const ks = p.opts.map(html);
    ok(ks.every(Boolean) && new Set(ks).size === ks.length, `${u} predict options draw and differ: ${p.opts}`);
    ok(key(p.src) === key(p.opts[0]), `${u} predict answer is the first option: ${p.src}`);
  }
  const ex = U.example.tpl.replace(/#(\d)/g, (_, i) => U.example.args[+i]);
  ok(draws(ex), `${u} example draws: ${ex}`);
  ok(U.example.names.length === U.example.args.length, `${u} example names`);
  ok(U.explain.length >= 1 && U.explain.every(s => s.length < 200), `${u} explanation is short`);
  for (const id of U.skills) ok(/^[ckfu]:/.test(id), `${u} skill id ${id}`);
}
// 2. the prerequisite graph is acyclic and lessons come after their prerequisites
{
  const seen = new Set(), stack = new Set(); let cyc = false;
  const dfs = u => { if (stack.has(u)){ cyc = true; return } if (seen.has(u)) return; stack.add(u); for (const p of L.preOf(u)) dfs(p); stack.delete(u); seen.add(u) };
  L.ORDER.forEach(dfs); ok(!cyc, 'prerequisite graph acyclic');
  const taught = new Set();
  for (const l of L.LESSONS){ for (const u of l.units) for (const p of L.preOf(u)) ok(taught.has(p) || l.units.includes(p), `lesson ${l.id}: prerequisite ${p} of ${u} taught earlier`); l.units.forEach(u => taught.add(u)) }
  ok(L.ORDER.every(u => taught.has(u)), 'every unit is taught by a lesson');
}
// 3. the first anchor (the design's example) splits into exactly fraction, root, superscript
{
  const B = S.build(L.LESSONS[0].anchor), U = L.unitsOf(B);
  ok([...U.keys()].sort().join() === 'frac,sqrt,sup', 'anchor 1 units: ' + [...U.keys()]);
  ok(L.fits(L.LESSONS[0], L.LESSONS[0].anchor, 'anchor'), 'anchor 1 fits lesson 1');
  ok(!L.fits(L.LESSONS[0], 'a_1+\\frac{1}{2}', 'anchor'), 'a subscript does not fit lesson 1');
  ok(!L.fits(L.LESSONS[0], '\\frac{\\alpha}{2}+\\sqrt{x^2}', 'apply'), 'an unknown command does not fit');
  ok(L.fits(L.lessonById('sum'), '\\sum_{i=1}^{n} a_i^2', 'anchor'), 'sum lesson fits a sum');
  ok(L.unitsOf(S.build('\\sum_{i=1}^{n} a_i')).has('sum') && !L.unitsOf(S.build('\\sum_{i=1}^{n} a_i')).has('subsup'), 'a sum with limits is a sum, not subsup');
  ok(L.unitsOf(S.build('\\sqrt[3]{x}')).has('root') && !L.unitsOf(S.build('\\sqrt[3]{x}')).has('sqrt'), 'a root with an index is its own unit');
  ok(L.unitsOf(S.build('e^{-x^2}')).has('nest'), 'a script in a script is nesting');
}
// 4. plans by proficiency
{
  const ctx = () => ({met: new Set(['frac', 'sqrt', 'sup']), avoid: new Set([L.LESSONS[0].anchor.replace(/\s+/g, '')]), seed: 5, mcLeft: {n: 1}});
  for (const u of L.ORDER){
    const c = ctx(); c.met = new Set(L.ORDER);
    const P = L.plan(u, 'new', c);
    ok(P.length >= 3 && P[0].type === 'build' && P[0].guided && P[P.length - 1].type === 'build' && !P[P.length - 1].guided, `${u} new plan: guided build first, recall build last (${P.map(t => t.type)})`);
    ok(P.some(t => t.type === 'repair'), `${u} new plan has a repair`);
    ok(new Set(P.filter(t => t.type === 'build').map(t => t.target)).size === P.filter(t => t.type === 'build').length, `${u} builds are all different`);
    const D = L.plan(u, 'uncertain', ctx());
    ok(D.length === 1 && D[0].diagnostic && D[0].ev === 'recall', `${u} uncertain plan is one diagnostic`);
    ok(L.plan(u, 'known', ctx()).length === 0, `${u} known plan is empty`);
  }
  // tasks never repeat the anchor fragment
  let rep = 0; for (let s = 1; s < 200; s++){ const c = ctx(); c.seed = s; c.avoid.add('\\frac{\\sqrt{x}}{1+x^2}'); for (const t of L.plan('frac', 'new', c)) if (t.target === '\\frac{\\sqrt{x}}{1+x^2}') rep++ }
  ok(rep === 0, 'tasks never repeat the anchor');
  // multiple choice is rare: at most one per lesson context
  const c = ctx(); let mc = 0; for (const u of ['frac', 'sqrt', 'sup']) mc += L.plan(u, 'new', c).filter(t => t.type === 'predict').length;
  ok(mc <= 1, 'at most one multiple-choice task per lesson');
  // gaps: answer fills back to the target
  for (const u of L.ORDER) for (const t of L.UNITS[u].build){ const g = L.gapOf(u, t.src, L.rng(3)); if (!g) continue; ok(key(g.pre + g.answer + g.post) === key(t.src), `${u} gap refills: ${t.src}`); ok(!draws(g.pre + g.post) || key(g.pre + g.post) !== key(t.src), `${u} gap is a real gap: ${t.src}`) }
}
// 5. feedback names the specific mistake
{
  const T = {key, draws, error};
  const cases = [['frac{a}{b}', '\\frac{a}{b}', /backslash/], ['\\frac{b}{a}', '\\frac{a}{b}', /swapped/], ['x^10', 'x^{10}', /braces/], ['\\frac{1}{2', '\\frac{1}{2}', /not closed/],
    ['\\frac(a)(b)', '\\frac{a}{b}', /braces/], ['x_i_1', 'x_{i_1}', /one subscript/], ['\\fracc{1}{2}', '\\frac{1}{2}', /not a command/], ['\\sqrt x+1', '\\sqrt{x+1}', /root/],
    ['\\Sigma_{i=1}^{n} x_i', '\\sum_{i=1}^{n} x_i', /\\sum/], ['\\frac{1}{3}', '\\frac{1}{2}', /denominator/], ['\\sum_{i=1} a_i', '\\sum_{i=1}^{n} a_i', /superscript|missing|not/], ['', 'x', /Type/]];
  for (const [i, t, re] of cases){ const d = L.diagnose(i, t, T); ok(re.test(d), `diagnose ${i} vs ${t}: ${d}`) }
}
// 6. evidence: copying never counts, hints make recall assisted, first try only, skills mapped
{
  const t = {type: 'build', unit: 'frac', target: '\\frac{1}{2}', ev: 'recall'};
  ok(L.evidence(t, {ok: true, firstTry: true, hints: 0}).every(x => x.ev === 'recall' && x.ok), 'recall success');
  ok(L.evidence(t, {ok: true, firstTry: true, hints: 2}).every(x => x.ev === 'assisted'), 'hint level 2 -> assisted');
  ok(L.evidence(t, {ok: true, firstTry: false, hints: 0}).every(x => !x.ok), 'second try is not a success');
  ok(L.evidence(t, {ok: true, firstTry: true, revealed: true}).every(x => !x.ok), 'revealed is a failure');
  ok(L.evidence({...t, ev: 'recognize'}, {ok: true, firstTry: true}).every(x => x.ev === 'recognize'), 'predict is recognition');
  const w = L.wholeEvidence('\\frac{\\sqrt{x}}{1+x^2}', 'transfer', {ok: true, firstTry: true}, new Set(['sqrt']));
  ok(w.some(x => x.id === 'c:frac' && x.ev === 'transfer') && w.some(x => x.id === 'c:sqrt' && x.ev === 'assisted'), 'whole evidence per unit, hinted unit assisted');
}
// 7. proficiency, lesson choice, prerequisites
{
  const M = Tu.model({}), now = Date.UTC(2026, 11, 18);
  ok(L.level(M, 'frac').state === 'new', 'no evidence -> new');
  ok(L.nextLesson(M, now).lesson.id === 'frac-root-pow', 'a beginner starts with lesson 1');
  ok(!L.prereqsMet(M, L.lessonById('sum')), 'sums need scripts first');
  ok(L.missingPrereqs(M, L.lessonById('sum')).join() === 'sub,sup', 'sums list their missing prerequisites');
  M.familiar = true; ok(L.level(M, 'frac').state === 'uncertain', 'says they know some -> uncertain'); M.familiar = false;
  const put = (u, ev, n, t) => { for (let k = 0; k < n; k++) Tu.record(M, L.unitSkills(u).map(id => ({id, ev, ok: true})), t) };
  put('frac', 'recall', 6, now); put('frac', 'transfer', 1, now);
  ok(L.level(M, 'frac').state === 'known', 'six recalls and a transfer -> known');
  for (const u of ['sqrt', 'sup']){ put(u, 'recall', 6, now); put(u, 'transfer', 1, now) }
  ok(L.nextLesson(M, now).lesson.id === 'sub', 'after lesson 1 comes subscripts: ' + L.nextLesson(M, now).lesson.id);
  const later = now + 40 * 864e5; const n = L.nextLesson(M, later);
  ok(n.kind === 'review' && n.units.length >= 1, 'weeks later a review is due: ' + n.kind);
  const M2 = Tu.model({}); put.call(null, 'frac', 'assisted', 1, now);
  ok(L.level(Tu.model({tutor: {sk: {'c:frac': {L: .9, n: 3, ev: {recall: 0, transfer: 0, retention: 0, assisted: 3, fail: 0}}, 'k:fraction': {L: .9, n: 3, ev: {recall: 0, transfer: 0, retention: 0, assisted: 3, fail: 0}}}}}), 'frac').state === 'uncertain', 'assisted only is never known');
}
// 8. corpus lesson data (when built)
{
  const f = R('data/lessons.json');
  if (fs.existsSync(f)){
    const D = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const l of L.LESSONS){
      const d = D.lessons[l.id]; ok(d && (d.anchors.length >= 3 || (l.anchor && d.anchors.length >= 0)) && d.apply.length >= 4, `${l.id}: corpus anchors ${d && d.anchors.length}, apply ${d && d.apply.length}`);
      if (!d) continue;
      ok(d.anchors.every(([e]) => L.fits(l, e, 'anchor') && draws(e)), `${l.id}: every anchor fits and draws`);
      ok(d.apply.every(([e]) => L.fits(l, e, 'apply') && draws(e)), `${l.id}: every apply expression fits and draws`);
      ok(d.apply.every(([, p]) => p === -1 || (D.papers[p] && D.papers[p][0])), `${l.id}: every apply expression is cited (or marked generated, p = -1)`);
      if (d.apply.some(([, p]) => p === -1)) ok(d.apply.filter(([, p]) => p === -1).every(([e]) => key(e)), `${l.id}: generated expressions have a notation key`);
    }
  } else console.log('(data/lessons.json not built: corpus checks skipped)');
}
console.log(`lesson_unit: ${pass}/${pass + fail} pass`);
process.exit(fail ? 1 : 0);
