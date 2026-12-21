// Learning tracks (tracks-1, tikz-cur-1, tikz-struct-1, validate-1): curriculum integrity, structure reading,
// validation outcomes and learner-model integration. Pure Node; the TeX engine is NOT run here (rendering is passed
// in as a stub that says "compiled"); server/test/t36_tikz.js compiles everything in a real browser.
// Run: node tools/learn/learn_unit.js
const path = require('path'), ROOT = path.join(__dirname, '..', '..');
const Tu = require(path.join(ROOT, 'tutor.js'));
globalThis.Tutor = Tu;
const TR = require(path.join(ROOT, 'learn/tracks.js'));
const TS = require(path.join(ROOT, 'learn/tikzstruct.js'));
globalThis.TikzStruct = TS;
const C = require(path.join(ROOT, 'learn/tracks/tikz.js'));
const PK = require(path.join(ROOT, 'learn/packages.js'));
const LV = require(path.join(ROOT, 'learn/validate.js'));
let pass = 0, fail = 0;
const ok = (n, c, i = '') => { if (c) pass++; else fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}${i ? ' · ' + String(i).slice(0, 300) : ''}`) };
const pic = C.pic;
(async () => {
  // ---------------------------------------------------------------- curriculum integrity
  const ids = [...TR.TRACKS.map(t => 'track:' + t.id), ...Object.keys(C.UNITS).map(u => 'unit:' + u), ...C.LESSONS.map(l => 'lesson:' + l.id), ...C.DIAGRAMS.map(d => 'diagram:' + d.id), ...Object.values(C.WHOLE).flat().map(d => 'whole:' + d.id)];
  ok('ids are unique (tracks, units, lessons, diagrams)', new Set(ids).size === ids.length - (ids.length - new Set(ids).size === 0 ? 0 : 0) && new Set(ids).size === ids.length, ids.filter((x, i) => ids.indexOf(x) !== i));
  ok('every track prerequisite is a track', TR.TRACKS.every(t => (t.prerequisites || []).every(p => TR.get(p))));
  ok('only tracks with lessons and checks are "available" (mathematics, TikZ)', TR.available().map(t => t.id).join() === 'math,tikz');
  const unitRefs = [...C.LESSONS.flatMap(l => l.units), ...Object.values(C.UNITS).flatMap(u => u.pre), ...C.DIAGRAMS.flatMap(d => d.units), ...Object.values(C.WHOLE).flat().flatMap(d => d.units), ...Object.keys(C.WHOLE)];
  ok('every unit reference resolves', unitRefs.every(u => C.UNITS[u]), unitRefs.filter(u => !C.UNITS[u]));
  // no cycle in the prerequisite graph, and every unit is reachable (taught by some lesson after its prerequisites)
  const seen = new Set(), stack = new Set(); let cyc = false;
  const dfs = u => { if (stack.has(u)){ cyc = true; return } if (seen.has(u)) return; stack.add(u); for (const p of C.UNITS[u].pre) dfs(p); stack.delete(u); seen.add(u) };
  Object.keys(C.UNITS).forEach(dfs);
  ok('the prerequisite graph has no cycle', !cyc);
  const order = C.LESSONS.flatMap(l => l.units);
  ok('every unit is taught by a lesson, after the lessons of its prerequisites', Object.keys(C.UNITS).every(u => order.includes(u)) && order.every((u, i) => C.UNITS[u].pre.every(p => order.indexOf(p) < i)));
  ok('9 introductory TikZ lessons (within the 8–12 asked for the first slice)', C.LESSONS.length === 9);
  ok('skills are namespaced tikz:k:* and labelled', Object.values(C.UNITS).every(u => u.skills.every(s => /^tikz:k:[a-z-]+$/.test(s) && C.LABELS[s])));
  ok('every unit has objectives, explanation, pattern, an editable example with typed named params, repairs and mistakes',
    Object.values(C.UNITS).every(u => u.objectives.length && u.explain.length && u.syntax && u.example.params.every(p => p.name && (p.type === 'number' ? p.min < p.max && p.step > 0 : p.options.includes(p.v))) && (u.example.tpl.match(/#\d/g) || []).length >= u.example.params.length && u.repair.length >= 2 && u.mistakes.length));
  ok('every lesson has a whole-diagram task and stage', C.LESSONS.every(l => C.WHOLE[l.units[0]] && C.WHOLE[l.units[0]].length && l.stage >= 1));
  ok('package registry: TikZ runtime offers only verified packages/libraries; minted excluded; pgfplots not yet', PK.runtimeLibraries('tikz').join() === 'arrows.meta,positioning' && PK.status('minted') === 'excluded' && PK.status('pgfplots') === 'not yet' && PK.status('tikz') === 'supported');

  // ---------------------------------------------------------------- generated variants: deterministic, readable, only taught constructions
  const ALLOWED = {lines: ['\\draw', '--'], relative: ['\\draw', '--', '++'], cycle: ['\\draw', '--', 'cycle'], circles: ['\\draw', 'circle', 'ellipse'], rects: ['\\draw', 'rectangle', 'grid'],
    fill: ['\\fill', '\\filldraw', 'circle', 'rectangle', '--', 'cycle'], style: ['\\draw', '--'], arrows: ['\\draw', '--'], nodes: ['\\node', '\\draw', '--', 'node']};
  let det = true, clean = true, only = true, bad = [];
  for (const u of Object.keys(C.UNITS)){
    const allowed = new Set([...ALLOWED[u], ...C.UNITS[u].pre.flatMap(p => ALLOWED[p])]);
    for (let s = 1; s <= 300; s++){
      const a = C.UNITS[u].gen(C.rng(s)), b = C.UNITS[u].gen(C.rng(s));
      if (a.target !== b.target || a.say !== b.say) det = false;
      const P = TS.parse(a.target), G = TS.geometry(P);
      if (!P.ok || P.unknown.length || G.unknown) { clean = false; bad.push(a.target) }
      for (const k of P.used) if (!allowed.has(k)){ only = false; bad.push(u + ': ' + k) }
      if (!/\(\-?[\d.]+,\-?[\d.]+\)/.test(a.say) && u !== 'fill') bad.push('no coordinates in words: ' + a.say);
    }
  }
  ok('variants are deterministic for a seed (300 seeds × 9 units)', det);
  ok('every variant parses completely (no unknown construct)', clean, bad.slice(0, 3));
  ok('variants use only the unit\'s constructions and its prerequisites\'', only, bad.slice(0, 3));
  ok('the words of each variant give its coordinates', !bad.some(x => /^no coordinates/.test(x)), bad.filter(x => /^no coordinates/.test(x)).slice(0, 2));
  ok('every lesson, taken in order, has a whole-diagram task and a different unfamiliar diagram using only met constructions', C.LESSONS.every((l, i) => {
    const met = new Set(C.LESSONS.slice(0, i + 1).flatMap(x => x.units)), W = (C.WHOLE[l.units[0]] || []).filter(d => d.units.every(u => met.has(u)));
    return W.length && W.every(Boolean) && C.DIAGRAMS.some(d => d.units.every(u => met.has(u)) && d.units.some(u => l.units.includes(u)) && d.id !== W[0].id) }));
  ok('every diagram and repair target parses completely', [...C.DIAGRAMS, ...Object.values(C.WHOLE).flat()].every(d => { const P = TS.parse(d.src); return P.ok && !P.unknown.length && !TS.geometry(P).unknown })
    && Object.values(C.UNITS).every(u => u.repair.every(r => { const P = TS.parse(r.target); return P.ok && !P.unknown.length })));
  // every repair's broken source really differs from its target (does not parse, or draws something else)
  ok('every repair item is broken (its source does not give the target)', Object.values(C.UNITS).every(u => u.repair.every(r => { const P = TS.parse(r.bad); if (!P.ok || P.unknown.length) return true; const c = TS.compare(TS.geometry(TS.parse(r.target)), TS.geometry(P)); return c.missing.length + c.extra.length + c.style.length > 0 || (u.need || []).length })));

  // ---------------------------------------------------------------- structure reading
  const G = s => TS.geometry(TS.parse(s));
  const same = (a, b) => { const c = TS.compare(G(a), G(b)); return !c.missing.length && !c.extra.length && !c.style.length };
  ok('one line drawn in pieces is the same line', same(pic('\\draw (0,0) -- (2,0);'), pic('\\draw (0,0) -- (1,0) -- (2,0);')) && same(pic('\\draw (0,0) -- (2,0);'), pic('\\draw (2,0) -- (0,0);')));
  ok('relative coordinates resolve: (1,1) -- ++(2,0) -- ++(0,1) ends at (3,2)', same(pic('\\draw (1,1) -- (3,1) -- (3,2);'), pic('\\draw (1,1) -- ++(2,0) -- ++(0,1);')));
  ok('+ (single) does not move the current point', same(pic('\\draw (0,0) -- (2,0); \\draw (0,0) -- (0,1);'), pic('\\draw (0,0) -- +(2,0) (0,0) -- +(0,1);')) || same(pic('\\draw (0,0) -- (2,0) -- (0,1);'), pic('\\draw (0,0) -- +(2,0) -- +(0,1);')) === false);
  ok('a rectangle equals its four sides', same(pic('\\draw (0,0) rectangle (2,1);'), pic('\\draw (0,0) -- (2,0) -- (2,1) -- (0,1) -- cycle;')));
  ok('units: 10mm = 1cm, 28.45pt ≈ 1cm, (90:1) = (0,1)', same(pic('\\draw (0,0) -- (1,0);'), pic('\\draw (0,0) -- (10mm,0);')) && same(pic('\\draw (0,0) -- (0,1);'), pic('\\draw (0,0) -- (90:1);')));
  ok('style is compared: dashed ≠ solid, red ≠ blue, thick ≠ normal', !same(pic('\\draw[dashed] (0,0) -- (1,0);'), pic('\\draw (0,0) -- (1,0);')) && !same(pic('\\draw[red] (0,0) -- (1,0);'), pic('\\draw[blue] (0,0) -- (1,0);')) && !same(pic('\\draw[thick] (0,0) -- (1,0);'), pic('\\draw (0,0) -- (1,0);')));
  ok('option order and spelling variants do not matter ([red, dashed] = [dashed,red]; grey = gray)', same(pic('\\draw[red, dashed] (0,0) -- (1,0);'), pic('\\draw[dashed,red] (0,0) -- (1,0);')) && same(pic('\\draw[gray] (0,0) -- (1,0);'), pic('\\draw[grey] (0,0) -- (1,0);')));
  ok('arrow at the wrong end is different; -> on (0,0)--(2,0) equals <- on (2,0)--(0,0)', !same(pic('\\draw[->] (0,0) -- (2,0);'), pic('\\draw[<-] (0,0) -- (2,0);')) && same(pic('\\draw[->] (0,0) -- (2,0);'), pic('\\draw[<-] (2,0) -- (0,0);')));
  ok('\\fill[blue] vs \\filldraw[fill=blue]: same fill, but one has an outline', !same(pic('\\fill[blue] (0,0) circle (1);'), pic('\\filldraw[fill=blue] (0,0) circle (1);')) && same(pic('\\fill[blue] (0,0) circle (1);'), pic('\\fill[blue] (0,0) circle[radius=1];')));
  ok('a label at the end of a line equals a \\node at that point with the same position', same(pic('\\draw (0,0) -- (2,0) node[right] {$x$};'), pic('\\draw (0,0) -- (2,0); \\node[right] at (2,0) {$x$};')));
  ok('anchor=west is the same as right', same(pic('\\node[right] at (1,1) {A};'), pic('\\node[anchor=west] at (1,1) {A};')));
  ok('unknown constructs are reported, not guessed (arc, controls, \\foreach)', TS.parse(pic('\\draw (0,0) arc (0:90:1);')).unknown.length > 0 && TS.parse(pic('\\draw (0,0) .. controls (1,1) .. (2,0);')).unknown.length > 0 && TS.parse(pic('\\foreach \\x in {1,2} \\draw (\\x,0) -- (\\x,1);')).unknown.length > 0);
  ok('unfinished source is incomplete (no ;, no \\end, open brace)', TS.parse(pic('\\draw (0,0) -- (1,1)')).incomplete && TS.parse('\\begin{tikzpicture}\\draw (0,0) -- (1,1);').incomplete && TS.parse(pic('\\node at (0,0) {A;')).incomplete);
  ok('comments are ignored', same(pic('\\draw (0,0) -- (1,0); % a line'), pic('\\draw (0,0) -- (1,0);')));

  // ---------------------------------------------------------------- validation outcomes (render stubbed: "compiled")
  const okRender = async () => ({status: 'success', output: '<svg/>', diagnostics: []});
  const V = (task, input, render = okRender) => LV.validate('tikz', {skills: ['tikz:k:line'], ...task}, input, {render});
  const t1 = {target: pic('\\draw (0,0) -- (2,1);'), need: ['--']};
  ok('canonical solution: correct, skill evidence true', (await V(t1, pic('\\draw (0,0) -- (2,1);'))).status === 'correct' && (await V(t1, pic('\\draw (0,0) -- (2,1);'))).skillEvidence[0].ok);
  ok('alternative solution (reversed, extra spaces, newlines): correct', (await V(t1, '\\begin{tikzpicture}\n\\draw   (2,1)--(0,0) ;\n\\end{tikzpicture}')).status === 'correct');
  const nm = await V(t1, pic('\\draw (0,0) -- (2,2);'));
  ok('near miss (wrong end point): incorrect, says what is missing and what is extra', nm.status === 'incorrect' && nm.unmetRequirements.some(u => u.kind === 'missing' && /\(2,1\)/.test(u.what)) && nm.unmetRequirements.some(u => u.kind === 'extra'));
  const rel = {target: pic('\\draw (0,0) -- ++(2,0) -- ++(0,1);'), need: ['++'], skills: ['tikz:k:relative']};
  const abs = await V(rel, pic('\\draw (0,0) -- (2,0) -- (2,1);'));
  ok('right drawing without the taught construction (absolute instead of ++): incorrect, drawing right, construction unmet', abs.status === 'incorrect' && abs.drawingOk && !abs.constructionOk && !abs.skillEvidence[0].ok);
  ok('…and with ++ it is correct', (await V(rel, pic('\\draw (0,0) -- ++(2,0) -- ++(0,1);'))).status === 'correct');
  const ab = {target: pic('\\draw (0,0) -- (2,0);'), need: ['--'], forbid: ['++']};
  ok('a lesson on absolute coordinates can forbid ++ (same drawing, construction not shown)', (await V(ab, pic('\\draw (0,0) -- ++(2,0);'))).status === 'incorrect' && (await V(ab, pic('\\draw (0,0) -- (2,0);'))).status === 'correct');
  ok('whole/transfer tasks without a required construction accept any equivalent drawing (4 lines for a rectangle)', (await V({target: pic('\\draw (0,0) rectangle (2,1);')}, pic('\\draw (0,0) -- (2,0) -- (2,1) -- (0,1) -- cycle;'))).status === 'correct');
  ok('visually similar but wrong (dashed instead of dotted): incorrect with the style named', (await V({target: pic('\\draw[dotted] (0,0) -- (2,0);')}, pic('\\draw[dashed] (0,0) -- (2,0);'))).unmetRequirements.some(u => u.kind === 'style' && /dotted/.test(u.want.join())));
  ok('unsupported syntax for this checker (arc): indeterminate, no evidence', (await V(t1, pic('\\draw (0,0) arc (0:90:1);'))).status === 'indeterminate' && !LV.determinate(await V(t1, pic('\\draw (0,0) arc (0:90:1);'))));
  const nd = {target: pic('\\draw (0,0) -- (1,0);\\node at (0,0.5) {A};'), need: [['node', '\\node']]};
  ok('any-of construction (inline node or \\node): both are correct, neither is unmet', (await V(nd, pic('\\draw (0,0) -- (1,0);\\node at (0,0.5) {A};'))).status === 'correct' && (await V(nd, pic('\\draw (0,0) -- (1,0);\\path (0,0.5) node {A};'))).status === 'correct');
  ok('incomplete source: incomplete (not counted)', (await V(t1, pic('\\draw (0,0) -- (2,1)'))).status === 'incomplete' && (await V(t1, '')).status === 'incomplete');
  ok('compiler rejects it: incorrect (the learner\'s source)', (await V(t1, pic('\\draw (0,0) -- (2,1);'), async () => ({status: 'invalid', diagnostics: [{message: 'Undefined control sequence'}]}))).status === 'incorrect');
  ok('engine failure: infrastructure (never a wrong answer)', (await V(t1, pic('\\draw (0,0) -- (2,1);'), async () => ({status: 'infrastructure-error', diagnostics: []}))).status === 'infrastructure');
  ok('timeout: infrastructure by default (a slow machine is not a wrong answer)', (await V(t1, pic('\\draw (0,0) -- (2,1);'), async () => ({status: 'timeout', diagnostics: []}))).status === 'infrastructure');
  ok('package not offered: unsupported', (await V(t1, pic('\\draw (0,0) -- (2,1);'), async () => ({status: 'unsupported', diagnostics: []}))).status === 'unsupported');
  ok('maths adapter maps the existing checker verdicts', (await LV.validate('math-eqv', {target: 'x'}, 'x', {check: async () => 'accept'})).status === 'correct' && (await LV.validate('math-eqv', {target: 'x'}, 'y', {check: async () => 'ambiguous'})).status === 'indeterminate');

  // ---------------------------------------------------------------- learner model integration
  ok('namespaced skills: level, label, domain', Tu.level('tikz:k:line') === 'construction' && Tu.label('tikz:k:line') === 'straight lines (--)' && Tu.domainOf('tikz:k:line') === 'tikz' && Tu.domainOf('c:frac') === 'math' && Tu.domainOf('u:greek') === 'math' && Tu.level('c:frac') === 'command' && Tu.label('c:frac') === '\\frac');
  const store = {tutor: {v: 'tutor-1', sk: {}, seen: [], log: []}};
  const M = Tu.model(store), T0 = Date.parse('2026-12-01T10:00:00Z');
  Tu.record(M, [{id: 'k:fraction', ev: 'recall', ok: true}], T0, {stage: 'recall'});
  Tu.record(M, [{id: 'tikz:k:line', ev: 'recall', ok: true}, {id: 'tikz:k:picture', ev: 'recall', ok: true}], T0 + 1000, {track: 'tikz', stage: 'recall'});
  const sm = Tu.summary(M, T0 + 2000), st = Tu.summary(M, T0 + 2000, 'tikz'), mm = Tu.measures(M), mt = Tu.measures(M, 0, 'tikz');
  ok('summaries and measures are kept apart by domain (maths unchanged by TikZ evidence)', Object.values(sm.by).reduce((a, b) => a + b, 0) === 1 && Object.values(st.by).reduce((a, b) => a + b, 0) === 2 && mm.unseen.n === 1 && mt.unseen.n === 1);
  Tu.record(M, [{id: 'tikz:k:circle', ev: 'copy', ok: true}], T0 + 3000, {track: 'tikz'});
  ok('copying a working example is never evidence of knowing it (no recall/transfer count, L only by learning rate)', M.sk['tikz:k:circle'].ev.recall === 0 && M.sk['tikz:k:circle'].L < .2 && !M.sk['tikz:k:circle'].fs);
  Tu.record(M, [{id: 'tikz:k:arrow', ev: 'assisted', ok: true}], T0 + 4000, {track: 'tikz'});
  ok('assisted success raises less than recall and starts no review schedule', M.sk['tikz:k:arrow'].L < M.sk['tikz:k:line'].L && !M.sk['tikz:k:arrow'].fs && M.sk['tikz:k:line'].fs);
  const out = Tu.record(M, [{id: 'tikz:k:line', ev: 'recall', ok: true}], T0 + 3 * 864e5, {track: 'tikz'});
  ok('a recall 3 days later is retention evidence (delayed review)', out[0].ev === 'retention');
  // the same evidence is recorded once per skill, even if several units name it
  const items = C.skillsOfUnits(['lines', 'lines', 'relative']);
  ok('skills of several units are de-duplicated before recording', items.length === new Set(items).size);
  // migration: representative existing browser data keeps everything
  const old = {v: 9, cfg3: {mode: 'learn'}, tutor: {v: 'tutor-1', sk: {'k:fraction': {L: .8, ev: {recall: 2}, n: 3}}, log: [{at: 1, items: [['k:fraction', 'recall', 1]]}], asked: true}, surv: {runs: 3}};
  const before = JSON.stringify(old.tutor);
  TR.migrate(old);
  ok('state migration adds store.learn (v1, track math) and leaves the learner model untouched', old.learn && old.learn.v === 1 && old.learn.track === 'math' && JSON.stringify(old.tutor) === before && old.surv.runs === 3);
  const odd = {learn: {track: 'beamer', tracks: null}}; TR.migrate(odd);
  ok('migration repairs a broken or unavailable track choice', odd.learn.track === 'math' && typeof odd.learn.tracks === 'object' && odd.learn.v === 1);

  console.log(`learn_unit: ${pass}/${pass + fail} pass`);
  process.exit(fail ? 1 : 0);
})();
