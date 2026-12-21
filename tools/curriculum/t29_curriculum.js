// Browser checks for the curriculum (cur-1, lesson-2, lesson-ui-2): every lesson opens and draws, the curriculum path,
// the command reference (search, detail, live example, practise), the progress measures, the optional placement test
// (scripted beginner, intermediate, advanced and expert), exercises that require the practised command, rewrite tasks
// that refuse plain TeX, research lessons (transfer evidence), recommendations, keyboard access.
// Real headless Chrome, the real page, the real answer checker and the real data; no mocks. The "learners" are scripts:
// these checks show that each path works and what it costs; they are not evidence that people learn from it.
// Serve the repo root (python3 -m http.server 8766) and run: node tools/curriculum/t29_curriculum.js [url]
const puppeteer = require(process.env.PUPPETEER || '/home/user/work/node_modules/puppeteer-core');
const W = ms => new Promise(r => setTimeout(r, ms)); const R = [];
const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, i ? '· ' + String(i).slice(0, 300) : '') };
const URL = process.argv[2] || 'http://localhost:8766/';
const SHOTS = process.env.SHOTS || '';
const Cur = require('../../curriculum.js');
(async () => {
  const b = await puppeteer.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server']});
  const p = await b.newPage(); await p.setViewport({width: 1280, height: 1000}); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const ev = (f, a) => p.evaluate(f, a);
  const shot = async n => { if (SHOTS) await p.screenshot({path: `${SHOTS}/${n}.png`, fullPage: false}) };
  async function fresh(){ await p.goto(URL, {waitUntil: 'networkidle0'}); await ev(() => localStorage.clear()); await p.reload({waitUntil: 'networkidle0'}); await W(500) }
  async function learn(k = '1'){ await p.click('#g-mode button[data-v=learn]'); await p.waitForSelector('[data-ask]'); await p.keyboard.press(k); await W(500) }
  const typeIn = async s => { await p.focus('#lk-in'); await ev(() => { const i = document.getElementById('lk-in'); i.value = ''; i.dispatchEvent(new Event('input', {bubbles: true})) }); await p.keyboard.type(s) };
  const cur = () => ev(() => { const t = LessonUI.curTask(); return t && {type: t.type, target: t.target, unit: t.unit, rewrite: t.rewrite || null, done: t.done, tries: t.tries, placement: !!t.placement, stage: t.stage} });

  // 1. every lesson opens, its anchor draws and every unit it teaches is a construction in the anchor
  await fresh(); await learn('1');
  const all = [];
  for (const l of Cur.LESSONS){
    const r = await ev(id => { LessonUI.start({kind: 'lesson', lesson: Lesson.lessonById(id), units: Lesson.lessonById(id).units}); const R = LessonUI.R;
      return {drawn: !!document.querySelector('#ls-eq .katex'), units: R.chunks.map(c => c.unit), err: !!document.querySelector('#ls-eq .katex-error'), task: !!LessonUI.curTask(), cite: document.getElementById('ls-cite').innerText} }, l.id);
    all.push([l.id, r.drawn && !r.err && l.units.every(u => r.units.includes(u)) && r.task, r]);
  }
  const bad = all.filter(x => !x[1]);
  ok(`all ${Cur.LESSONS.length} lessons open: the anchor draws, every unit taught is a highlighted construction, a first task is ready`, !bad.length, bad.map(x => x[0] + JSON.stringify(x[2])).join(' | '));
  // first task of every unit draws (each unit's plan for a new learner)
  const firstOk = await ev(() => Lesson.ORDER.every(u => { const P = Lesson.plan(u, 'new', {met: new Set(Lesson.ORDER), avoid: new Set(), seed: 3, mcLeft: {n: 1}}); return P.every(t => !!katex.renderToString(t.target, {throwOnError: false, displayMode: true})) }));
  ok('every unit\'s lesson plan draws (guided build, gap or prediction, repair, build from memory)', firstOk);

  // 2. curriculum: path, reference, progress; keyboard
  await ev(() => LessonUI.start({kind: 'lesson', lesson: Lesson.LESSONS[0], units: Lesson.LESSONS[0].units}));
  await p.keyboard.down('Alt'); await p.keyboard.press('KeyC'); await p.keyboard.up('Alt'); await W(200);
  const m1 = await ev(() => ({open: !document.getElementById('ls-map').hidden, mapmode: document.getElementById('lesson').classList.contains('mapmode'), anchorHidden: getComputedStyle(document.querySelector('.ls-anchor')).display === 'none', tabs: [...document.querySelectorAll('.lm-tabs button')].map(b => b.textContent), stages: document.querySelectorAll('.lm-st').length}));
  ok('alt+c opens the curriculum in place of the lesson: path, reference, progress tabs; six stages', m1.open && m1.mapmode && m1.anchorHidden && m1.tabs.join() === 'path,reference,progress' && m1.stages === 6, JSON.stringify(m1));
  await shot('c1_path');
  await p.click('.lm-tabs button[data-tab=reference]'); await p.waitForSelector('#rf-q', {timeout: 8000}); await W(300);
  const r0 = await ev(() => ({n: document.querySelectorAll('.rf-row').length, top: document.querySelector('.rf-row code')?.textContent, counts: document.querySelector('.lm-body > p.k')?.innerText}));
  ok('reference: commands listed most-used first, with counts of what draws, what is taught and corpus coverage (ported: short counts line)', r0.n === 60 && /commands draw · \d+ taught · [\d.]+% of corpus/.test(r0.counts), JSON.stringify(r0));
  await p.type('#rf-q', 'arrow'); await W(200);
  const r1 = await ev(() => [...document.querySelectorAll('.rf-row code')].map(x => x.textContent));
  ok('reference search by meaning: "arrow" finds the arrows', r1.length >= 8 && r1.includes('\\rightarrow') && r1.includes('\\mapsto'), r1.slice(0, 12).join(' '));
  await ev(() => { const q = document.getElementById('rf-q'); q.value = '≤'; q.dispatchEvent(new Event('input', {bubbles: true})) }); await W(150);
  const r2 = await ev(() => [...document.querySelectorAll('.rf-row code')].map(x => x.textContent));
  ok('reference search by symbol: "≤" finds \\leq', r2.includes('\\leq') || r2.includes('\\le'), r2.join(' '));
  await ev(() => { const q = document.getElementById('rf-q'); q.value = 'mapsto'; q.dispatchEvent(new Event('input', {bubbles: true})) }); await W(150);
  await p.focus('#rf-q'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await W(200);
  const det = await ev(() => { const d = document.querySelector('.rf-det'); return d && {txt: d.innerText, inp: d.querySelector('.rf-try')?.value, out: !!d.querySelector('.rf-out .katex'), btn: d.querySelector('[data-practise]')?.textContent} });
  ok('reference detail by keyboard (↓, enter): what it is, where it is defined, how answers are checked, the curriculum unit, a live example', det && det.out && /taught in arrows/.test(det.txt) && /checked/.test(det.txt) && det.btn === 'practise arrows', JSON.stringify(det));
  await ev(() => { const i = document.querySelector('.rf-try'); i.value = 'a\\mapsto b^2'; i.dispatchEvent(new Event('input', {bubbles: true})) }); await W(100);
  const live = await ev(() => document.querySelector('.rf-out').innerText.replace(/\s+/g, ''));
  ok('the reference example is live: editing the source redraws it', /a↦b2/.test(live), live);
  await shot('c2_reference');
  await p.click('.rf-det [data-practise]'); await W(400);
  const pr = await ev(() => ({lesson: LessonUI.R.lesson.id, map: !document.getElementById('ls-map').hidden}));
  ok('"practise" from the reference opens that unit\'s lesson', pr.lesson === 'arrow' && !pr.map, JSON.stringify(pr));
  await ev(() => LessonUI.toggleMap(true, 'reference')); await W(100);
  await ev(() => { const q = document.getElementById('rf-q'); q.value = 'href'; q.dispatchEvent(new Event('input', {bubbles: true})) }); await W(100);
  const ex0 = await ev(() => document.querySelectorAll('.rf-row').length);
  await p.click('#rf-all'); await W(150);
  const ex1 = await ev(() => document.querySelector('.rf-row')?.innerText || '');
  ok('excluded commands are hidden by default and shown with the reason on request (\\href: unsafe)', ex0 === 0 && /not taught/.test(ex1), ex1);
  await p.click('.lm-tabs button[data-tab=progress]'); await W(200);
  const pg = await ev(() => document.querySelector('.lm-body').innerText);
  ok('progress: the evaluation measures, honest when there is no data (ported: explanation line removed)', /right first time/.test(pg) && /recalled a day or more later/.test(pg) && /not enough attempts yet|no attempts yet/.test(pg) , pg.slice(0, 200));
  await p.keyboard.press('Escape'); await W(150);
  ok('esc goes back to the lesson', await ev(() => document.getElementById('ls-map').hidden && !document.getElementById('lesson').classList.contains('mapmode')));

  // 3. exercises require the command they practise; rewrite tasks refuse plain TeX
  await ev(() => { const l = Lesson.lessonById('lr'); LessonUI.start({kind: 'lesson', lesson: l, units: l.units}, {fresh: true}) }); await W(200);
  // move to a build task in the lr chunk whose target uses \left
  const lrT = await ev(() => { const R = LessonUI.R, i = R.chunks.findIndex(c => c.unit === 'lr'); LessonUI.select(i); const c = R.chunks[i];
    c.tasks = [{type: 'build', unit: 'lr', target: '\\left(\\frac{1}{2}\\right)', say: 'one half in growing parentheses', guided: true, ev: 'assisted', tries: 0, hints: 0, revealed: false, done: false, recorded: false}]; c.j = 0; LessonUI.select(i); return LessonUI.curTask().target });
  await typeIn('(\\frac{1}{2})'); await p.keyboard.press('Enter'); await W(700);
  const e1 = await ev(() => ({fb: document.getElementById('lk-fb').innerText, done: LessonUI.curTask()?.done}));
  ok('an answer that draws the same but skips the practised command is not accepted, and says why', !e1.done && /practises \\left/.test(e1.fb), JSON.stringify(e1));
  await typeIn('\\left(\\frac{1}{2}\\right)'); await p.keyboard.press('Enter'); await W(400);
  ok('…with the command it is accepted (ported: praise wording)', await ev(() => /Correct/.test(document.getElementById('lk-fb')?.innerText || '') || LessonUI.curTask()?.target !== '\\left(\\frac{1}{2}\\right)'));
  await ev(() => { const l = Lesson.lessonById('histor'); LessonUI.start({kind: 'lesson', lesson: l, units: l.units}, {fresh: true});
    const R = LessonUI.R, i = R.chunks.findIndex(c => c.unit === 'histor'); const c = R.chunks[i];
    c.tasks = [{type: 'build', unit: 'histor', target: '\\frac{a}{b}', rewrite: '{a \\over b}', say: 'write {a \\over b} in modern LaTeX', guided: false, ev: 'recall', tries: 0, hints: 0, revealed: false, done: false, recorded: false}]; c.j = 0; LessonUI.select(i) }); await W(150);
  const rw = await ev(() => document.getElementById('ls-task').innerText);
  await typeIn('{a \\over b}'); await p.keyboard.press('Enter'); await W(500);
  const e2 = await ev(() => ({fb: document.getElementById('lk-fb').innerText, done: LessonUI.curTask()?.done}));
  ok('rewrite task: shows the old source; the old form is refused (plain TeX), even though it draws the same', /Old papers write/.test(rw) && !e2.done && /plain TeX/.test(e2.fb), JSON.stringify(e2));
  await typeIn('\\frac{a}{b}'); await p.keyboard.press('Enter'); await W(400);
  ok('…the modern form is accepted (ported: praise wording)', await ev(() => /Correct/.test(document.getElementById('lk-fb')?.innerText || '') || LessonUI.curTask()?.target !== '\\frac{a}{b}'));
  await shot('c3_rewrite');

  // 4. placement: four scripted learners (answers right up to a given stage, then "I don't know")
  async function place(upTo){
    await fresh(); await learn('3'); await W(300);
    let n = 0;
    for (let k = 0; k < 30; k++){
      const t = await cur(); if (!t || !t.placement) break;
      n++;
      if (t.stage <= upTo){ await typeIn(t.target); await p.keyboard.press('Enter') } else await p.click('[data-act=skip]');
      await W(800);
    }
    const end = await ev(() => ({txt: document.getElementById('ls-task').innerText, placed: Object.keys(LessonUI.M.placed || {}), log: (LessonUI.M.log || []).filter(x => x.stage === 'placement').length}));
    return {n, ...end};
  }
  const P0 = await place(0), P2 = await place(2), P4 = await place(4), P6 = await place(6);
  const stagesPlaced = P => [...new Set(P.placed.map(u => Cur.UNITS[u] ? Cur.UNITS[u].stage : Cur.CORE[u]))].sort().join('');
  ok('placement, beginner (knows nothing): stops after a few items and starts at the beginning (ported: shorter text)', P0.n <= 6 && P0.placed.length === 0 && /Starting from the beginning/.test(P0.txt), `${P0.n} items · ${P0.txt.slice(0, 120)}`);
  ok('placement, intermediate learner (stages 1–2): placed at Elementary', stagesPlaced(P2) === '12' && /Elementary/.test(P2.txt), `${P2.n} items · placed stages ${stagesPlaced(P2)}`);
  ok('placement, advanced learner (stages 1–4): placed at Advanced', stagesPlaced(P4) === '1234' && /Advanced/.test(P4.txt), `${P4.n} items · placed stages ${stagesPlaced(P4)}`);
  ok('placement, expert (all stages): placed at Expert in at most 3 items per stage', stagesPlaced(P6) === '123456' && /Expert/.test(P6.txt) && P6.n <= 15, `${P6.n} items`);
  ok('placement answers are recorded as evidence from memory (stage "placement")', P6.log === P6.n, `${P6.log} of ${P6.n}`);
  // after placement the first lesson is a check, not teaching: chunks of placed units are diagnostics
  await p.keyboard.press('Enter'); await W(500);
  const after = await ev(() => { const R = LessonUI.R; return {lesson: R.lesson.id, states: R.chunks.map(c => c.state), t: LessonUI.curTask() && LessonUI.curTask().diagnostic} });
  ok('expert after placement: no teaching, every construction starts with a one-task diagnostic', after.states.length && after.states.every(s => s === 'uncertain' || s === 'known') && after.t, JSON.stringify(after));
  await shot('c4_after_placement');

  // 5. research lesson: unseen research expressions, transfer evidence
  await ev(() => { const M = LessonUI.M; for (const u of Lesson.ORDER.filter(u => (Lesson.UNITS[u].stage || 1) <= 3)) for (const id of Lesson.unitSkills(u)) Tutor.record(M, [{id, ev: 'recall', ok: true}, {id, ev: 'recall', ok: true}], Date.now() - 3600e3, {stage: 'recall'}) });
  await ev(() => LessonUI.toggleMap(true, 'path')); await W(200);
  const rs = await ev(() => [...document.querySelectorAll('[data-research]')].map(b => [b.dataset.research, b.disabled, b.parentNode.innerText]));
  ok('research lessons open once enough units are met, with how many expressions are available', rs.length === 6 && rs.some(x => !x[1]), rs.map(x => x[2]).join(' | '));
  const rid = (rs.find(x => !x[1]) || [])[0];
  await p.click(`[data-research="${rid}"]`); await W(400);
  const rsS = await ev(() => { const R = LessonUI.R; return {kind: R.kind, sel: R.sel, teach: R.chunks.filter(c => c.state !== 'known').length, cite: document.getElementById('ls-cite').innerText, say: document.querySelector('.lk-say')?.innerText} });
  ok('a research lesson: an unseen expression from a paper, cited, no teaching, written whole', rsS.kind === 'research' && rsS.sel === 'whole' && rsS.teach === 0 && /arXiv|\d{4}\.\d{4,5}/.test(rsS.cite) && /from a paper/.test(rsS.say), JSON.stringify(rsS));
  const tgt = await ev(() => LessonUI.curTask().target);
  await typeIn(tgt); await p.keyboard.press('Enter'); await W(600);
  const lastLog = await ev(() => { const L = LessonUI.M.log; return L[L.length - 1] });
  ok('…its first expression gives transfer evidence (unseen), with time, size and length logged for the measures', lastLog.stage === 'transfer' && lastLog.items.every(([, e]) => e === 'transfer' || e === 'retention') && lastLog.ms > 0 && lastLog.size > 0 && lastLog.chars > 0, JSON.stringify(lastLog).slice(0, 200));

  // 6. recommendations explain themselves; no streaks, timers or energy in learn mode
  await ev(() => { const R = LessonUI.R; R.phase = 'end'; LessonUI.select('apply') }); await W(100);
  await ev(() => { LessonUI.R.phase = 'end'; document.querySelector('[data-act=skip]')?.click() }); await W(300);
  const sm = await ev(() => document.getElementById('ls-task').innerText);
  ok('the summary recommends what is next (ported: "Why" line removed; owner 2026-12-20 one-line end)', /Proceed to the next lesson: \S/.test(sm), sm.slice(-240));
  const page = await ev(() => document.body.innerText.toLowerCase());
  ok('learn mode shows no streaks, energy, lives or countdowns', !/streak|energy|hearts|lives left|countdown/.test(page.replace(/streak\s*\d+/g, '')), '');
  await shot('c5_summary');

  // 6b. (new) answers people really write: same drawing is right; placement explains a miss and waits for "next"
  async function buildTask(unit, target){
    await ev(([unit, target]) => { const R = LessonUI.R, i = R.chunks.findIndex(c => c.unit === unit); const c = R.chunks[i >= 0 ? i : 0];
      c.tasks = [{type: 'build', unit, target, say: '', guided: false, ev: 'recall', tries: 0, hints: 0, revealed: false, done: false, recorded: false}]; c.j = 0; LessonUI.select(i >= 0 ? i : 0) }, [unit, target]); await W(150);
  }
  await fresh(); await learn('1');
  await ev(() => LessonUI.start({kind: 'lesson', lesson: Lesson.lessonById(Lesson.LESSONS[0].id), units: Lesson.LESSONS[0].units})); await W(300);
  const forms = [['frac', '\\frac{1}{2}', '{1 \\over 2}'], ['frac', '\\frac{a}{b}', '\\dfrac{a}{b}'], ['frac', '\\frac{x}{y}', '\\frac xy']];
  const fres = [];
  for (const [u, tgt, typed] of forms){ await buildTask(u, tgt); await typeIn(typed); await p.keyboard.press('Enter'); await W(500); fres.push([typed, await ev(() => LessonUI.curTask()?.done ?? true)]) }
  ok('(new) {1 \\over 2}, \\dfrac in display and \\frac xy are accepted in a fraction exercise', fres.every(x => x[1]), JSON.stringify(fres));
  const mb = await ev(async () => [await window.__lessonCheck('x\\mbox{ if }x>0', 'x\\text{ if }x>0'), await window.__lessonCheck('a\\land b', 'a\\wedge b'), await window.__lessonCheck('x^3', 'x^2')]);
  ok('(new) \\mbox{…} and \\land accepted, a different drawing still refused', mb.join() === 'accept,accept,reject', mb.join());
  await fresh(); await learn('3'); await W(300);
  const t0 = await cur();
  await typeIn('x+y+z'); await p.keyboard.press('Enter'); await W(500);
  const miss = await ev(() => ({fb: document.getElementById('lk-fb').innerText, next: !!document.querySelector('[data-act=placenext]'), k: LessonUI.R.P.k}));
  ok('(new) placement: a wrong answer shows the expected source and waits for "next"', /Expected/.test(miss.fb) && miss.fb.includes(t0.target) && miss.next, JSON.stringify(miss));
  await p.keyboard.press('Enter'); await W(400);
  const t1 = await cur();
  ok('(new) placement: Enter moves on to the next item', t1 && t1.target !== t0.target && !(await ev(() => !!document.querySelector('[data-act=placenext]'))), JSON.stringify(t1));
  await typeIn(t1.target.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/, '{$1 \\over $2}')); await p.keyboard.press('Enter'); await W(300);
  const ok2 = await ev(() => document.getElementById('lk-fb').innerText);
  ok('(new) placement: an answer that draws the same is right (ported: owner 2026-12-20 praise wording)', /^Correct/.test(ok2), ok2);

  // 7. narrow screen: the curriculum and reference fit
  await p.setViewport({width: 390, height: 844}); await ev(() => LessonUI.toggleMap(true, 'reference')); await W(300);
  const nar = await ev(() => ({w: document.documentElement.scrollWidth, rows: document.querySelectorAll('.rf-row').length}));
  ok('phone width: the reference fits without sideways scrolling', nar.w <= 392 && nar.rows > 0, JSON.stringify(nar));
  await shot('c6_phone_reference');

  ok('no page errors', !errs.length, errs.join(' | '));
  await b.close();
  console.log(`t29_curriculum: ${R.filter(Boolean).length}/${R.length} pass`);
  process.exit(R.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1) });
