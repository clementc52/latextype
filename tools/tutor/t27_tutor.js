// Browser checks for the staged learn mode (learn-3, tutor-1): stages, hints on demand, checks, evidence, progress
// view and spaced review. Real headless Chrome on the real page and the real bank; no mocks. Time travel for the
// delayed review is done by editing the stored learner model (dates moved back), not by mocking the clock.
// Serve the repo root (python3 -m http.server 8766) and run: node tools/tutor/t27_tutor.js [url]
const puppeteer = require(process.env.PUPPETEER || '/home/user/work/node_modules/puppeteer-core');
const W = ms => new Promise(r => setTimeout(r, ms)); const R = [];
const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, i ? '· ' + String(i).slice(0, 300) : '') };
const URL = process.argv[2] || 'http://localhost:8766/';
(async () => {
  const b = await puppeteer.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server']});
  const p = await b.newPage(); await p.setViewport({width: 1280, height: 1000}); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL, {waitUntil: 'networkidle0'}); await p.evaluate(() => localStorage.clear()); await p.reload({waitUntil: 'networkidle0'}); await W(1500);
  const ev = (f, a) => p.evaluate(f, a);
  const active = () => ev(async () => { const w0 = performance.now(); while (__ltx.G.state !== 'ACTIVE' && performance.now() - w0 < 8000){ if (document.getElementById('over').classList.contains('show')) document.getElementById('r-again').click(); await new Promise(r => setTimeout(r, 25)) } return __ltx.G.state });
  const typeAll = s => ev(s => { const i = document.getElementById('inp'); i.focus(); i.value = s; i.setSelectionRange(s.length, s.length); i.dispatchEvent(new InputEvent('input', {inputType: 'insertText', data: s.slice(-1), bubbles: true})) }, s);
  const last = () => ev(() => { const L = __ltx.store.tutor.log; return L[L.length - 1] });
  await p.click('#g-mode button[data-v=learn]'); await W(1500); await active();

  // ---------------------------------------------------------------- the view
  const v0 = await ev(() => ({tag: document.getElementById('tag').textContent, src: !document.getElementById('src').hidden, lstats: getComputedStyle(document.getElementById('lstats')).display !== 'none', stats: getComputedStyle(document.getElementById('stats')).display, len: document.getElementById('w-len').hidden, num: document.getElementById('num').textContent, ex: __ltx.cur.ex, t: __ltx.cur.t, cite: document.getElementById('cite').textContent, skip: document.getElementById('b-skip').textContent}));
  ok('a new learner starts with a worked example: the source is shown under the drawing', /^worked example · /.test(v0.tag) && v0.src && v0.ex.stage === 'worked', v0.tag);
  ok('learn is untimed and unscored: no points, speed or streak; a learning-progress row instead; no clock', v0.lstats && v0.stats === 'none' && !/:/.test(v0.num), JSON.stringify({num: v0.num, stats: v0.stats}));
  ok('the tutor chooses the material: the difficulty picker is hidden in learn', v0.len);
  ok('skip is "show answer" in learn', /^show answer/.test(v0.skip), v0.skip);
  ok('the exercise is cut from the bank around its focus skill and cited to its paper', await ev(() => __ltx.Tutor.skillsOf(__ltx.TexStruct.build(__ltx.cur.t)).has(__ltx.cur.ex.focus)) && /arXiv:/.test(v0.cite), v0.t + ' · ' + v0.ex.focus);
  const hv = await ev(() => { const tk = document.querySelector('#src .tk'); tk.dispatchEvent(new PointerEvent('pointermove', {bubbles: true})); return {lk: document.querySelectorAll('#eq .lk').length, slk: document.querySelectorAll('#src .tk.lk').length} });
  ok('worked example: pointing at a piece of the source lights up what it draws', hv.lk > 0 && hv.slk > 0, JSON.stringify(hv));

  // ---------------------------------------------------------------- worked: retyping is copy evidence only
  await typeAll(v0.t); await W(300);
  let lg = await last();
  ok('worked example solved: logged as a tutorial, every skill gets copy evidence only', lg && lg.stage === 'worked' && lg.solved && lg.items.every(x => x[1] === 'copy'), JSON.stringify(lg));

  // ---------------------------------------------------------------- a run of exercises: variety, no repeats, progression
  const run = await ev(async () => {
    const out = [];
    for (let k = 0; k < 24; k++){
      const w0 = performance.now(); while (__ltx.G.state !== 'ACTIVE' && performance.now() - w0 < 8000){ if (document.getElementById('over').classList.contains('show')) document.getElementById('r-again').click(); await new Promise(r => setTimeout(r, 25)) }
      const c = __ltx.cur, i = document.getElementById('inp');
      out.push({t: c.t, stage: __ltx.LS.stage, focus: c.ex?.focus, pre: i.value, p: c.p[0]});
      i.focus(); i.value = c.t; i.dispatchEvent(new InputEvent('input', {inputType: 'insertText', data: 'x', bubbles: true}));
      const s0 = performance.now(); while (__ltx.G.state === 'ACTIVE' && performance.now() - s0 < 3000) await new Promise(r => setTimeout(r, 20));
    }
    return out;
  });
  const keys = run.map(r => r.t.replace(/\s+/g, ''));
  ok(`${run.length} exercises in a row: no fragment presented twice`, new Set(keys).size === keys.length && !keys.includes(v0.t.replace(/\s+/g, '')));
  ok(`exercises come from many papers (${new Set(run.map(r => r.p)).size} papers)`, new Set(run.map(r => r.p)).size >= 18);
  const stages = run.map(r => r.stage);
  ok('as evidence grows the same skills move past worked examples (faded / recall / transfer appear)', stages.some(s => s !== 'worked'), stages.join(' '));
  ok('practice is interleaved: never the same focus twice in a row', run.every((r, i) => !i || r.focus !== run[i - 1].focus), run.map(r => r.focus).join(' '));
  const fd = run.find(r => r.stage === 'faded');
  ok('a fill-the-gaps exercise starts with the source minus the gaps in the answer box', !fd || (fd.pre.length > 0 && fd.pre.length < fd.t.length), fd ? fd.pre + ' / ' + fd.t : 'no faded exercise in this run');
  await active();

  // ---------------------------------------------------------------- faded, explicitly
  await ev(() => { const M = __ltx.TM(); M.sk['k:fraction'] = {...(M.sk['k:fraction'] || {}), L: .35, n: 3, ev: {copy: 3, assisted: 0, recall: 0, transfer: 0, retention: 0, fail: 0}, fs: null, ctx: []} });
  const FT = '\\frac{a}{b}+\\frac{c}{d}=\\frac{ad+bc}{bd}';
  await ev(t => __ltx.fresh(t, {stage: 'faded', focus: 'k:fraction', whole: false}), FT); await W(100);
  let f = await ev(() => { const i = document.getElementById('inp'); return {v: i.value, a: i.selectionStart, gaps: document.querySelectorAll('#lmir .gap').length, src: document.getElementById('src').hidden, tag: document.getElementById('tag').textContent, exp: document.getElementById('ln-exp').textContent} });
  ok('faded: backward fading cuts out the last fraction; the caret waits at the gap, which is marked', f.v === '\\frac{a}{b}+\\frac{c}{d}=' && f.a === f.v.length && f.gaps === 1 && f.src && /^fill the gaps/.test(f.tag), JSON.stringify(f));
  ok('faded: the hint line gives no answer by itself', !/\\/.test(f.exp), f.exp);
  await p.focus('#inp'); await p.keyboard.type('\\frac{ad+bc}{bd}'); await W(300);
  lg = await last();
  const fr = lg.items.find(x => x[0] === 'k:fraction');
  ok('faded: filling the gap solves it; the gap skill gets assisted evidence, a success', lg.stage === 'faded' && lg.solved && fr && fr[1] === 'assisted' && fr[2] === 1, JSON.stringify(lg.items));
  await active();

  // ---------------------------------------------------------------- recall: no feedback until a check, hints on request
  const RT = '\\sum_{k=1}^{n}\\frac{1}{k^{2}}\\leq 2';
  await ev(t => __ltx.fresh(t, {stage: 'recall', focus: 'k:limits', whole: false}), RT); await W(100);
  await p.focus('#inp'); await p.keyboard.type('\\sum_{k=1}^{n}\\frac{1}{k}'); await W(100);
  let r = await ev(() => ({ink: document.getElementById('eq').classList.contains('ink'), ok: document.querySelectorAll('#eq .ok').length, pend: document.querySelectorAll('#lmir .pend, #lmir .ok').length, exp: document.getElementById('ln-exp').textContent, hint: document.getElementById('hintline').textContent, src: document.getElementById('src').hidden}));
  ok('recall: the source is hidden and nothing says what is right or wrong before a check', !r.ink && r.ok === 0 && r.pend === 0 && r.src && !/\\/.test(r.exp) && !r.hint, JSON.stringify(r));
  await p.keyboard.press('Enter'); await W(150);
  r = await ev(() => ({ink: document.getElementById('eq').classList.contains('ink'), ok: document.querySelectorAll('#eq .ok').length, exp: document.getElementById('ln-exp').textContent, v: document.getElementById('inp').value, first: __ltx.LS.first && Object.fromEntries(__ltx.LS.first)}));
  ok('recall: ↵ checks instead of adding a line: it says how many parts are right and inks the drawing', r.ink && r.ok > 0 && /^\d+ of \d+ parts right/.test(r.exp) && !r.v.includes('\n'), r.exp);
  ok('recall: the first check is the attempt that counts (the sum is right, the fraction not yet)', r.first['k:limits'] === true && r.first['k:fraction'] === false, JSON.stringify(r.first));
  await p.keyboard.press('Backspace'); await p.keyboard.type('^{2}}\\leq 2'); await W(300);
  lg = await last();
  const it = Object.fromEntries(lg.items.map(x => [x[0], x]));
  ok('recall: after the check the player can finish; first-check results are what is recorded (limits right, fraction wrong)', lg.stage === 'recall' && lg.solved && !lg.firstTry && it['k:limits'][2] === 1 && it['k:fraction'][2] === 0 && it['k:limits'][1] === 'recall', JSON.stringify(lg.items));
  await active();
  // hints: one rung per press, only on request
  await ev(t => __ltx.fresh(t, {stage: 'recall', focus: 'k:fraction', whole: false}), '\\frac{x}{1+x^{2}}'); await W(80);
  const hs = [];
  for (let k = 0; k < 4; k++){ await ev(() => document.getElementById('b-hint').click()); await W(60); hs.push(await ev(() => document.getElementById('ln-exp').textContent)) }
  ok('hints come one rung per press: structures, commands, template, then source', /^structures still needed/.test(hs[0]) && /^commands still needed.*\\frac/.test(hs[1]) && /\\frac\{\}\{\}/.test(hs[2]) && /^source of this part/.test(hs[3]), hs.join(' | '));
  await typeAll('\\frac{x}{1+x^{2}}'); await W(300); lg = await last();
  ok('a skill a hint touched is recorded as assisted, not as recall', lg.items.find(x => x[0] === 'k:fraction')[1] === 'assisted' && lg.hints === 4, JSON.stringify(lg.items));
  await active();
  // show answer = failure
  await ev(t => __ltx.fresh(t, {stage: 'recall', focus: 'k:root-index', whole: false}), '\\sqrt[3]{x+1}'); await W(80);
  const f0 = await ev(() => __ltx.TM().sk['k:root-index']?.ev.fail || 0);
  await ev(() => __ltx.skip()); await W(200);
  ok('show answer ends the exercise as a failure for what was missing, and shows the source', await ev(f0 => __ltx.TM().sk['k:root-index'].ev.fail === f0 + 1 && /answer: \\sqrt\[3\]/.test(document.getElementById('msg').textContent), f0));
  await active();

  // ---------------------------------------------------------------- delayed review (stored dates moved back three days)
  await ev(() => { __ltx.skip(); const M = __ltx.TM(), now = Date.now(); for (const id of Object.keys(M.sk)){ const s = M.sk[id]; if (s.lastPractice) s.lastPractice -= 3 * 864e5; if (s.fs){ s.fs.last -= 3 * 864e5; s.fs.due -= 3 * 864e5 } }
    M.sk['k:sub'] = {...(M.sk['k:sub'] || {}), L: .8, n: 6, ev: {copy: 2, assisted: 1, recall: 3, transfer: 0, retention: 0, fail: 0}, fs: {S: 2, D: 5, last: now - 3 * 864e5, due: now - 864e5, reps: 1, lapses: 0}, lastPractice: now - 3 * 864e5, ctx: []} });
  await W(1400); await active();
  const rv = await ev(() => ({ex: __ltx.cur.ex, tag: document.getElementById('tag').textContent, t: __ltx.cur.t, due: document.getElementById('ls-due').textContent}));
  ok('a due skill comes back as a review on an expression not seen before', rv.ex.stage === 'review' && /^review/.test(rv.tag) && /last practised \d+ d ago/.test(rv.tag), JSON.stringify(rv));
  await typeAll(rv.t); await W(300); lg = await last();
  ok('recall a day or more after the last practice is recorded as delayed retention', lg.stage === 'review' && lg.items.some(x => x[0] === rv.ex.focus && x[1] === 'retention' && x[2] === 1), JSON.stringify(lg.items.filter(x => x[0] === rv.ex.focus)));
  ok('the progress row reports delayed recall separately', /^\d+\/\d+$/.test(await ev(() => document.getElementById('ls-delay').textContent)));
  await active();

  // ---------------------------------------------------------------- mastery is not tutorial completion
  ok('no skill counts as mastered from worked examples and gap fills alone', await ev(() => { const M = __ltx.TM(); return Object.keys(M.sk).filter(id => __ltx.Tutor.mastered(M.sk[id])).every(id => M.sk[id].ev.transfer > 0) }));

  // ---------------------------------------------------------------- results
  for (let k = 0; k < 12 && !(await ev(() => document.getElementById('over').classList.contains('show'))); k++){ await active(); await ev(() => __ltx.skip()); await W(1300) }
  const res = await ev(() => ({show: document.getElementById('over').classList.contains('show'), title: document.getElementById('r-title').textContent, stats: document.getElementById('r-stats').hidden, html: document.getElementById('r-learn').innerText, hidden: document.getElementById('r-learn').hidden}));
  ok('learn results: progress, weaknesses and upcoming reviews replace points, speed and accuracy', res.show && res.stats && !res.hidden && /skills acquired this session/.test(res.html) && /needs work/.test(res.html) && /coming back for review/.test(res.html) && !/wpm/.test(res.html), res.html.slice(0, 400));
  ok('learn results: learning is measured on unseen exercises and delayed recall, apart from tutorial completion', /measured on exercises you had not seen: right first time \d+ of \d+/.test(res.html) && /recall a day or more later/.test(res.html) && /tutorials finished \d+ of \d+ \(practice, not a measure of learning\)/.test(res.html), res.html);
  ok('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${R.filter(Boolean).length}/${R.length} staged learn checks pass`); await b.close();
  process.exit(R.every(Boolean) ? 0 : 1);
})();
