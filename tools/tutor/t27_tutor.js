// Browser checks for learn mode (learn-4: tutor-1 + micro-1): the first question, guided micro-exercises (identify,
// predict, complete, repair, build, combine), keyboard flow, evidence, recall stages, hints on demand, spaced review. Real headless Chrome on the real page and the real bank; no mocks. Time travel for the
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
  const S = () => ev(() => ({tag: document.getElementById('tag').textContent, exp: document.getElementById('ln-exp').textContent, opts: [...document.querySelectorAll('#ln-opts button')].map(b => ({t: b.textContent, no: b.classList.contains('no')})), optsShown: !document.getElementById('ln-opts').hidden,
    asm: document.getElementById('src').textContent, boxes: document.querySelectorAll('#src .box').length, cur: document.querySelectorAll('#src .box.cur').length, inp: document.getElementById('inp').value, a: document.getElementById('inp').selectionStart,
    step: __ltx.curStep(), chunk: __ltx.curChunk(), lk: document.querySelectorAll('#eq .lk').length, ok: document.querySelectorAll('#eq [data-h].ok').length, mode: __ltx.LS.mode, msg: document.getElementById('msg').textContent, t: __ltx.cur.t, pv: document.getElementById('pv').textContent}));
  const katexR = `s => { try { return katex.renderToString(s, {throwOnError: true, strict: 'ignore'}) } catch { return null } }`;

  // ---------------------------------------------------------------- the view, and the first question
  let s = await S();
  const v0 = await ev(() => ({lstats: getComputedStyle(document.getElementById('lstats')).display !== 'none', stats: getComputedStyle(document.getElementById('stats')).display, len: document.getElementById('w-len').hidden, num: document.getElementById('num').textContent, cite: document.getElementById('cite').textContent}));
  ok('a new learner is asked first: new to LaTeX, or know some (keys 1 and 2)', s.step?.type === 'choice' && s.opts.length === 2 && /^1/.test(s.opts[0].t) && /^2/.test(s.opts[1].t), JSON.stringify(s.opts));
  ok('learn is untimed and unscored: no points, speed or streak; a learning-progress row instead; no clock', v0.lstats && v0.stats === 'none' && !/:/.test(v0.num), JSON.stringify(v0));
  ok('the tutor chooses the material: the difficulty picker is hidden in learn', v0.len);
  ok('the exercise is cut from the bank and cited to its paper', /arXiv:/.test(v0.cite));
  await p.focus('#inp'); await p.keyboard.press('1'); await W(300); s = await S();
  ok('choosing 1 starts guided steps at once: one piece highlighted in the drawing and boxed in the assembled line', s.mode === 'chunks' && s.step && s.step.type !== 'choice' && s.lk > 0 && s.cur === 1, JSON.stringify({type: s.step?.type, lk: s.lk, asm: s.asm}));
  ok('the parts that are not exercises are given in the assembled line; the pieces still to do are boxes, not source', s.boxes >= 1 && !s.asm.includes(s.chunk.src), s.asm + ' / ' + s.chunk.src);

  // ---------------------------------------------------------------- each kind of micro-exercise, on a fixed expression
  const E = '\\frac{a}{b+1}=\\sqrt{x_i^2+y}';
  const freshG = async (t, L) => { await ev(([t, L]) => { const M = __ltx.TM(); for (const id of ['c:frac', 'f:fractions', 'k:fraction', 'c:sqrt', 'f:roots', 'k:subsup', 'f:scripts']) M.sk[id] = {L, n: L > .15 ? 4 : 0, ev: {copy: 0, recognize: 0, assisted: 0, recall: 0, transfer: 0, retention: 0, fail: 0}, fs: null, ctx: []}; __ltx.fresh(t, {stage: 'worked', focus: 'k:fraction', whole: false}) }, [t, L]); await p.focus('#inp'); await W(120); return S() };
  s = await freshG(E, .1);
  ok('beginner: the first piece starts with recognition (which command draws it?) and a one-line explanation follows', s.step.type === 'identify' && s.optsShown && s.opts.some(o => o.t.includes('\\frac')), JSON.stringify(s.opts.map(o => o.t)));
  const right = s.step.answer, wrong = [0, 1, 2].find(k => k !== right && k < s.opts.length);
  await p.keyboard.press(String(wrong + 1)); await W(120); s = await S();
  ok('a wrong choice is struck out at once and says what that command does; no button to press', s.opts[wrong].no && /^not that one/.test(s.exp) && s.step.type === 'identify', s.exp);
  await p.keyboard.press(String(right + 1)); await W(900); s = await S();
  ok('the right choice moves on by itself to the same piece: complete the missing argument, caret in the gap', s.step.type === 'complete' && s.inp === s.step.pre && s.a === s.step.caret && s.chunk.src === '\\frac{a}{b+1}', JSON.stringify({inp: s.inp, a: s.a}));
  ok('recognition is never evidence of knowing how to write it (P(known) moves only by the learning rate)', await ev(() => { const r = __ltx.TM().sk['c:frac']; return r.L < .1 + .9 * .1 && r.ev.recognize === 0 }), await ev(() => JSON.stringify(__ltx.TM().sk['c:frac'])));
  await p.keyboard.type('b+2'); await p.keyboard.press('Enter'); await W(120); s = await S();
  ok('↵ on a wrong answer says what is wrong in this piece', /^not yet:/.test(s.exp) && /denominator/.test(s.exp), s.exp);
  await p.keyboard.press('Backspace'); await p.keyboard.type('1'); await W(500); s = await S();
  ok('the right answer is taken as soon as it is typed: the piece is inked and assembled, the next piece is highlighted', s.chunk?.src === '\\sqrt{x_i^2+y}' && s.asm.startsWith('\\frac{a}{b+1}=') && s.ok > 0 && s.cur === 1, s.asm);
  // build with a hint
  await ev(() => __ltx.setSteps([{type: 'build'}])); await W(60);
  await p.keyboard.press('Tab'); await W(80); s = await S();
  ok('hints only on request: tab gives the template of the highlighted piece', /\\sqrt\{\}/.test(s.exp), s.exp);
  await p.keyboard.type('\\sqrt{x_i^2+y}'); await W(700);
  let lg = await last();
  const items = Object.fromEntries((lg?.items || []).map(x => [x[0] + ':' + x[1], x[2]]));
  ok('when every piece is done the whole expression is assembled and accepted', lg && lg.solved && lg.stage === 'worked' && await ev(() => __ltx.round.list.at(-1)?.e === '\\frac{a}{b+1}=\\sqrt{x_i^2+y}'), JSON.stringify(lg));
  ok('evidence per micro-exercise: identify = recognition (failed first try), complete = assisted (failed first try), build after a hint = assisted', items['c:frac:recognize'] === 0 && items['c:frac:assisted'] === 0 && items['c:sqrt:assisted'] === 0 && !('c:sqrt:recall' in items), JSON.stringify(lg.items));
  await active();
  // repair and predict
  s = await freshG(E, .5);
  await ev(new Function(`const r = (${katexR}); const v = __ltx.Micro.variants('\\\\frac{a}{b+1}').find(x => x.kind === 'swap'); __ltx.setSteps([{type: 'repair', bad: v.src, why: v.why, kind: v.kind}])`)); await W(80); s = await S();
  ok('repair: the box holds a wrong version, and its drawing is shown under the box', s.inp === '\\frac{b+1}{a}' && s.pv.length > 0 && /Fix it/.test(s.exp), s.inp);
  await p.keyboard.press('Tab'); await W(60); s = await S();
  ok('repair hint says what is wrong', /wrong order/.test(s.exp), s.exp);
  await ev(() => { const i = document.getElementById('inp'); i.value = '\\frac{a}{b+1}'; i.dispatchEvent(new InputEvent('input', {inputType: 'insertText', bubbles: true})) }); await W(450); s = await S();
  ok('repaired: on to the next piece', s.chunk?.src === '\\sqrt{x_i^2+y}', s.chunk?.src);
  await ev(new Function(`const r = (${katexR}); const o = __ltx.Micro.predictOptions('\\\\sqrt{x_i^2+y}', r, Math.random); __ltx.setSteps([{type: 'predict', ...o}])`)); await W(80); s = await S();
  ok('predict: the options are drawings, chosen with number keys', s.step.type === 'predict' && await ev(() => document.querySelectorAll('#ln-opts .katex').length >= 2), s.exp);
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowLeft'); await W(40);
  await ev(k => { const st = __ltx.curStep(); }, 0);
  const pa = s.step.answer; await p.keyboard.press(String(pa + 1)); await W(800); lg = await last();
  ok('predict right: the expression completes; predicting counts only as recognition', lg.solved && lg.items.some(x => x[0] === 'c:sqrt' && x[1] === 'recognize'), JSON.stringify(lg.items));
  await active();
  // show a piece
  s = await freshG(E, .3);
  await p.keyboard.press('Escape'); await W(200); s = await S();
  lg = await ev(() => __ltx.CH.items);
  ok('esc shows the highlighted piece (assembled) and counts it as a failure, then goes on to the next piece', /^this piece: \\frac\{a\}\{b\+1\}/.test(s.msg) && s.asm.startsWith('\\frac{a}{b+1}') && lg.some(x => x.id === 'c:frac' && !x.ok) && s.chunk?.src === '\\sqrt{x_i^2+y}', s.msg + ' / ' + s.asm);
  // skip the teaching: type the whole expression
  await p.keyboard.down('Alt'); await p.keyboard.press('Enter'); await p.keyboard.up('Alt'); await W(100); s = await S();
  ok('alt+↵ skips the steps: the whole expression from memory, no source shown', s.mode === 'whole' && await ev(() => document.getElementById('src').hidden) && s.inp === '', JSON.stringify({mode: s.mode, tag: s.tag}));
  await p.keyboard.type(E); await W(400); lg = await last();
  ok('typed whole: the pieces not done yet get recall evidence; the shown piece stays a failure', lg.solved && lg.items.some(x => x[0] === 'c:frac' && x[2] === 0) && lg.items.some(x => x[0] === 'c:sqrt' && x[1] === 'recall' && x[2] === 1), JSON.stringify(lg.items));
  await active();
  // a combine step (inner pieces first)
  const NEST = '\\frac{\\sqrt{x^{2}+1}}{\\lambda_k+\\mu_{k}^{2}}';
  s = await freshG(NEST, .5);
  const order = await ev(() => __ltx.CH.list.map(c => c.src));
  ok('a long structure is taught inside out: inner pieces first, the piece around them last', order.length >= 2 && order[order.length - 1] === '\\frac{\\sqrt{x^{2}+1}}{\\lambda_k+\\mu_{k}^{2}}' && order.slice(0, -1).every(x => NEST.includes(x)), order.join(' | '));
  for (let k = 0; k < order.length - 1; k++){ await ev(() => __ltx.setSteps([{type: 'build'}])); const c = await ev(() => __ltx.curChunk().src); await ev(c => { const i = document.getElementById('inp'); i.value = c; i.dispatchEvent(new InputEvent('input', {inputType: 'insertText', bubbles: true})) }, c); await W(450) }
  s = await S();
  ok('then: put it together, with the inner pieces visible in the assembled line', s.step?.type === 'combine' && order.slice(0, -1).every(x => s.asm.includes(x)), JSON.stringify({type: s.step?.type, asm: s.asm}));
  await p.keyboard.type(NEST); await W(500);
  ok('combined: solved', (await last()).solved);
  await active();

  // ---------------------------------------------------------------- a run: variety, no repeats, progression
  const run = await ev(async () => {
    const out = [];
    for (let k = 0; k < 20; k++){
      const w0 = performance.now(); while (__ltx.G.state !== 'ACTIVE' && performance.now() - w0 < 8000){ if (document.getElementById('over').classList.contains('show')) document.getElementById('r-again').click(); await new Promise(r => setTimeout(r, 25)) }
      const c = __ltx.cur, i = document.getElementById('inp'), types = [];
      out.push({t: c.t, stage: __ltx.LS.stage, mode: __ltx.LS.mode, focus: c.ex?.focus, p: c.p[0], types});
      for (let g = 0; g < 30 && __ltx.G.state === 'ACTIVE' && __ltx.cur === c; g++){
        const st = __ltx.curStep();
        if (__ltx.LS.mode === 'chunks' && st){
          if (__ltx.CH.busy){ await new Promise(r => setTimeout(r, 60)); continue }
          types.push(st.type);
          if (st.type === 'choice') __ltx.chunkChoose(0);
          else if (st.type === 'identify' || st.type === 'predict') __ltx.chunkChoose(st.answer);
          else { i.value = __ltx.curChunk().src; i.dispatchEvent(new InputEvent('input', {inputType: 'insertText', bubbles: true})) }
          await new Promise(r => setTimeout(r, 750));
        } else { i.value = c.t; i.dispatchEvent(new InputEvent('input', {inputType: 'insertText', bubbles: true})); await new Promise(r => setTimeout(r, 300)) }
      }
    }
    return out;
  });
  const keys = run.map(r => r.t.replace(/\s+/g, ''));
  ok(`${run.length} exercises in a row: no fragment presented twice`, new Set(keys).size === keys.length);
  ok(`exercises come from many papers (${new Set(run.map(r => r.p)).size} papers)`, new Set(run.map(r => r.p)).size >= 15);
  const allTypes = run.flatMap(r => r.types);
  ok('micro-exercises vary with progress (several kinds appear, typing kinds outnumber multiple choice)', new Set(allTypes).size >= 3 && allTypes.filter(t => t === 'identify' || t === 'predict').length * 2 < allTypes.length, allTypes.join(' '));
  ok('guided pieces and whole expressions from memory are mixed by evidence (this learner already has some from the checks above)', run.some(r => r.mode === 'whole') && run.some(r => r.mode === 'chunks'), run.map(r => r.mode[0] + ':' + r.stage).join(' '));
  ok('practice is interleaved: never the same focus twice in a row', run.every((r, i) => !i || r.focus !== run[i - 1].focus), run.map(r => r.focus).join(' '));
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
  // ---------------------------------------------------------------- placement: someone who knows LaTeX skips the basics
  await ev(() => { localStorage.clear() }); await p.reload({waitUntil: 'networkidle0'}); await W(1200);
  await p.click('#g-mode button[data-v=learn]'); await W(1500); await active();
  await p.focus('#inp'); await p.keyboard.press('2'); await W(200);
  let pl = await ev(() => ({mode: __ltx.LS.mode, stage: __ltx.LS.stage, src: document.getElementById('src').hidden, t: __ltx.cur.t, tag: document.getElementById('tag').textContent}));
  ok('choosing 2 skips teaching: the same expression, whole, from memory', pl.mode === 'whole' && pl.stage === 'placement' && pl.src && /^show what you know/.test(pl.tag), JSON.stringify(pl));
  await typeAll(pl.t); await W(400); lg = await last();
  ok('a placement answer right first time is transfer evidence (an unseen whole expression)', lg.stage === 'placement' && lg.items.length && lg.items.every(x => x[1] === 'transfer' && x[2] === 1), JSON.stringify(lg.items));
  await active(); pl = await ev(() => ({stage: __ltx.LS.stage, mode: __ltx.LS.mode}));
  ok('the next exercise is placement too (two more in all), not a beginner step', pl.stage === 'placement' && pl.mode === 'whole', JSON.stringify(pl));
  ok('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${R.filter(Boolean).length}/${R.length} staged learn checks pass`); await b.close();
  process.exit(R.every(Boolean) ? 0 : 1);
})();
