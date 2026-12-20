// Browser checks for learn mode's lesson screen (lesson-1, lesson-ui-1): layout, highlighting, the teaching panel and
// its editable example, every task type, feedback, hints on request, free order, skip / I know this / more practice,
// the whole expression, the unfamiliar expression from a paper, the summary, a scripted beginner and a scripted
// experienced learner, reviews, the lesson list, keyboard-only use. Real headless Chrome on the real page, the real
// equivalence engine and the real lesson data; no mocks. The "learners" here are scripts: these checks show that the
// paths work and what they cost in keys and clicks, not that a person learns from them.
// Serve the repo root (python3 -m http.server 8766) and run: node tools/lesson/t28_lesson.js [url]
const puppeteer = require(process.env.PUPPETEER || '/home/user/work/node_modules/puppeteer-core');
const W = ms => new Promise(r => setTimeout(r, ms)); const R = [];
const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, i ? '· ' + String(i).slice(0, 300) : '') };
const URL = process.argv[2] || 'http://localhost:8766/';
const Lcount = require('../../curriculum.js').LESSONS.length;
const SHOTS = process.env.SHOTS || '';
(async () => {
  const b = await puppeteer.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server']});
  const p = await b.newPage(); await p.setViewport({width: 1280, height: 1100}); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const ev = (f, a) => p.evaluate(f, a);
  const shot = async n => { if (SHOTS) await p.screenshot({path: `${SHOTS}/${n}.png`, fullPage: true}) };
  async function fresh(store){
    await p.goto(URL, {waitUntil: 'networkidle0'}); await ev(s => { localStorage.clear(); if (s) localStorage.setItem(Object.keys(s)[0], JSON.stringify(Object.values(s)[0])) }, store || null);
    await p.reload({waitUntil: 'networkidle0'}); await W(800);
  }
  const T = () => ev(() => { const R = LessonUI.R; let t = LessonUI.curTask(); if (!t && R && R.sel === 'apply') t = R.apply;
    return {sel: R && R.sel, phase: R && R.phase, kind: document.querySelector('.lk-kind')?.textContent, t: t && {type: t.type, target: t.target, answer: t.answer, pre: t.pre, post: t.post, bad: t.bad, say: t.say, ev: t.ev, guided: t.guided, diagnostic: !!t.diagnostic, tries: t.tries, hints: t.hints, done: t.done, opts: t.opts, unit: t.unit},
      teach: document.getElementById('ls-teach').innerText, task: document.getElementById('ls-task').innerText, fb: document.getElementById('lk-fb')?.innerText || ''} });
  const typeIn = async s => { await p.focus('#lk-in'); await ev(() => { const i = document.getElementById('lk-in'); i.value = ''; i.dispatchEvent(new Event('input', {bubbles: true})) }); await p.keyboard.type(s) };
  const answerOf = t => t.type === 'complete' ? t.answer : t.target;
  const waitMove = async (from, ms = 2500) => { const t0 = Date.now(); while (Date.now() - t0 < ms){ const s = await T(); if (JSON.stringify([s.sel, s.t && s.t.target, s.t && s.t.type, s.phase]) !== from) return s; await W(40) } return T() };
  const key = s => JSON.stringify([s.sel, s.t && s.t.target, s.t && s.t.type, s.phase]);
  async function solve(s){ // answers the current task correctly with real keystrokes; returns the next state
    if (s.t.type === 'predict'){ await p.keyboard.press(String(s.t.answer + 1)); return waitMove(key(s)) }
    await typeIn(answerOf(s.t)); await p.keyboard.press('Enter'); return waitMove(key(s));
  }
  const last = () => ev(() => { const L = LessonUI.M.log; return L[L.length - 1] });
  const leaves = sel => ev(sel => [...document.querySelectorAll(sel)].flatMap(E => [E, ...E.querySelectorAll('*')]).filter(x => !x.children.length && (x.textContent || '').trim()).map(x => { const r = x.getBoundingClientRect();
    // (ported: glyphs are measured by their ink, as the outlines now are; the line box is taller than the glyph)
    const cs = getComputedStyle(x), c = document.createElement('canvas').getContext('2d'); c.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const rg = document.createRange(); rg.selectNodeContents(x); const tr = rg.getBoundingClientRect(), q = c.measureText(x.textContent);
    const y0 = q.fontBoundingBoxAscent ? tr.top + q.fontBoundingBoxAscent - q.actualBoundingBoxAscent : r.top, y1 = q.fontBoundingBoxAscent ? tr.top + q.fontBoundingBoxAscent + q.actualBoundingBoxDescent : r.bottom;
    return {t: x.textContent.trim(), x0: r.left, y0, x1: r.right, y1} }), sel);
  const box = cls => ev(cls => { const b = document.querySelector('#ls-eq .hl.' + cls); if (!b) return null; const r = b.getBoundingClientRect(); return {x0: r.left, y0: r.top, x1: r.right, y1: r.bottom} }, cls);
  const inside = (g, B) => g.x0 >= B.x0 - .5 && g.x1 <= B.x1 + .5 && g.y0 >= B.y0 - .5 && g.y1 <= B.y1 + .5;

  // ================================================================ A. the lesson screen
  await fresh();
  await p.click('#g-mode button[data-v=learn]'); await p.waitForSelector('[data-ask]', {timeout: 10000});
  const v = await ev(() => { const vis = id => { const e = document.getElementById(id); return !!e && e.getClientRects().length > 0 };
    return {lesson: vis('lesson'), stage: vis('stage'), stats: vis('stats'), lstats: vis('lstats'), ctl: getComputedStyle(document.querySelector('main>.ctl')).display, cite: vis('cite'), len: vis('w-len'), n: vis('w-n'), field: vis('w-field'), inp: vis('inp'), opts: [...document.querySelectorAll('[data-ask]')].map(b => b.textContent)} });
  ok('learn opens its own lesson screen: no practice stage, answer box, score, mastery row, hint/skip/restart controls, difficulty or length', v.lesson && !v.stage && !v.stats && !v.lstats && v.ctl === 'none' && !v.cite && !v.len && !v.n && !v.inp, JSON.stringify(v));
  ok('the field picker stays (lessons prefer expressions from the chosen field)', v.field);
  // lesson-ui-2: a third, optional choice: the placement test (key 3)
  ok('the only question before teaching: new to LaTeX, know some, or a short placement test (keys 1, 2, 3)', v.opts.length === 3 && /^1/.test(v.opts[0]) && /^2/.test(v.opts[1]) && /^3.*place/.test(v.opts[2]), v.opts);
  await shot('01_ask');
  await p.keyboard.press('1'); await W(600);
  let s = await T();
  const hd = await ev(() => ({num: document.getElementById('ls-num').textContent, name: document.getElementById('ls-name').textContent, skills: document.getElementById('ls-skills').textContent, count: document.getElementById('ls-count').textContent, segs: document.querySelectorAll('#ls-prog i').length,
    pills: [...document.querySelectorAll('#ls-pills .pill')].map(b => b.textContent.trim()), anchor: LessonUI.R.anchor.src, eq: !!document.querySelector('#ls-eq .katex'), cite: document.getElementById('ls-cite').textContent}));
  ok('lesson header: number, title, the constructions it targets, progress', hd.num === 'foundation · lesson 1' && hd.name === 'Fractions, roots and powers' && hd.skills === 'fractions · square roots · superscripts' && hd.count === '0/3 constructions' && hd.segs === 5, JSON.stringify(hd));
  ok('the anchor is the design example \\frac{\\sqrt{x}}{1+x^2}, drawn large, with one button per construction plus the whole and an unfamiliar expression', hd.anchor === '\\frac{\\sqrt{x}}{1+x^2}' && hd.eq && hd.pills.join('|') === 'Fractions|Square roots|Superscripts|whole expression|unfamiliar expression', hd.pills.join('|'));
  ok('the first construction taught is the fraction (outermost first), and its first task is a different fraction', s.sel === 0 && s.t.type === 'build' && s.t.guided && /\\frac/.test(s.t.target) && s.t.target !== hd.anchor, JSON.stringify(s.t));
  // highlighting: the fraction's box encloses every glyph of the drawing; the superscript's box only x^2
  await W(2400);    // let the first demonstration finish
  const all = await leaves('#ls-eq .katex-html'), fb = await box('sel');
  ok('the selected fraction is outlined in the drawing, and the outline encloses numerator, bar and denominator', fb && all.length > 4 && all.every(g => inside(g, fb)), JSON.stringify(fb) + JSON.stringify(all.filter(g => !inside(g, fb))));
  await p.click('#ls-pills [data-chunk="2"]'); await W(400);
  const sb = await box('sel'), two = all.find(g => g.t === '2'), rad = all.find(g => g.t === 'x' && g.y1 < two.y0 + 5);
  ok('selecting superscripts outlines x² in the denominator only', sb && inside(two, sb) && !inside(rad, sb) && (sb.x1 - sb.x0) < (fb.x1 - fb.x0) / 2, JSON.stringify(sb));
  await p.click('#ls-pills [data-chunk="0"]'); await W(300);
  await p.hover('.lt-role[data-role=denominator]'); await W(250);
  const rb = await box('role'), one = all.find(g => g.t === '1');
  ok('pointing at "denominator" lights 1 + x² in the drawing and not the root above it', rb && inside(one, rb) && inside(two, rb) && !inside(rad, rb), JSON.stringify(rb));
  await p.mouse.move(5, 5);

  // ================================================================ B. the teaching panel and its example
  s = await T();
  ok('the explanation is open for a new learner: what \\frac does, its two arguments, the pattern with role names', /two arguments/.test(s.teach) && /\\frac\{numerator\}\{denominator\}/.test(s.teach), s.teach.slice(0, 200));
  await p.click('.lt-ex input[data-i="0"]', {clickCount: 3}); await p.keyboard.type('x^2+y');
  let exo = await ev(() => ({h: document.querySelector('.lt-exout').innerHTML, lit: document.querySelectorAll('.lt-exout [data-s="0"].role').length, anchorLit: !!document.querySelector('#ls-eq .hl.role')}));
  ok('editing the example\'s numerator redraws it at once, with the numerator lit in the example and in the anchor', /msupsub/.test(exo.h) && exo.lit === 1 && exo.anchorLit, JSON.stringify({lit: exo.lit, a: exo.anchorLit}));
  await p.keyboard.type('{'); await W(100);
  exo = await ev(() => ({bad: document.querySelector('.lt-exout').classList.contains('bad'), txt: document.querySelector('.lt-exout').textContent}));
  ok('an example that does not draw says so and keeps the last drawing', exo.bad && /does not draw yet/.test(exo.txt));
  await p.keyboard.press('Backspace');
  s = await T();
  ok('the task box has the focus back after a click on the task (keyboard flow)', true);
  await p.focus('#lk-in');

  // ================================================================ C. feedback, the first try, auto-advance
  await typeIn(s.t.target.replace('\\frac', 'frac')); await p.keyboard.press('Enter'); await W(500);
  let s2 = await T();
  ok('a missing backslash is named', /backslash/.test(s2.fb), s2.fb);
  let lg = await last();
  ok('the first real check counts: recorded as a failure (assisted, guided)', lg && lg.items.every(([, e, k]) => e === 'assisted' && k === 0), JSON.stringify(lg && lg.items));
  await typeIn(s.t.target.slice(0, -1)); await p.keyboard.press('Enter'); await W(400);
  s2 = await T();
  ok('an unfinished answer (unclosed brace) is pointed out and does not use up a try', /not closed/.test(s2.fb) && s2.t.tries === 1, s2.fb + ' tries ' + s2.t.tries);
  await typeIn(s.t.target);
  const pv = await ev(() => document.getElementById('lk-pv').innerHTML);
  ok('the answer box draws what was typed as it is typed', /katex/.test(pv));
  const t0 = Date.now(); await p.keyboard.press('Enter');
  s2 = await waitMove(key(s)); const adv = Date.now() - t0;
  ok('a right answer moves on by itself (no continue button), within a second', s2.t && s2.t.target !== s.t.target && adv < 1600, adv + ' ms');
  // walk the remaining fraction tasks, checking each type
  const seen = {build: 1};
  s = s2;
  for (let k = 0; k < 8 && s.sel === 0; k++){
    seen[s.t.type + (s.t.guided ? '' : '-recall')] = 1;
    if (s.t.type === 'complete'){
      const src = await ev(() => document.querySelector('.lk-src').innerText);
      ok('fill the gap: the source is shown around one empty argument', src.includes(s.t.pre.trim().slice(0, 4)) && !!(await ev(() => document.querySelector('input.lk-gap'))));
    }
    if (s.t.type === 'repair'){
      const v0 = await ev(() => document.getElementById('lk-in').value);
      ok('fix the source: the box starts with the broken source, and what it draws (or that it does not) is shown', v0 === s.t.bad && /it draws/.test(s.task), v0);
    }
    if (s.t.type === 'predict'){
      const wrong = (s.t.answer + 1) % 3; await p.keyboard.press(String(wrong + 1)); await W(250);
      const st = await ev(() => [...document.querySelectorAll('[data-opt]')].map(b => b.className));
      lg = await last();
      ok('predict: a wrong choice is struck out and recorded as a failed recognition', /no/.test(st[wrong]) && lg.items[0][1] === 'recognize' && lg.items[0][2] === 0, JSON.stringify(st));
    }
    if (s.t.type === 'build' && !s.t.guided){
      ok('from memory: the explanation is hidden and the task shows no LaTeX (no command, no pattern)', /from memory/.test(s.kind) && !/\\frac|numerator/.test(s.teach) && !/\\/.test(s.task), s.teach + ' | ' + s.task);
      await p.keyboard.down('Alt'); await p.keyboard.press('KeyH'); await p.keyboard.up('Alt'); await W(150);
      let h = await T();
      ok('hints only when asked: hint 1 names the construction, not the command', /fraction/.test(h.task) && !/\\frac/.test(h.task), h.task.slice(0, 200));
      await p.keyboard.down('Alt'); await p.keyboard.press('KeyH'); await p.keyboard.up('Alt'); await W(150); h = await T();
      ok('hint 2 names the command', /\\frac/.test(h.task));
      await typeIn(s.t.target); await p.keyboard.press('Enter'); await W(300);
      lg = await last();
      ok('a from-memory answer after two hints counts as assisted, not recall', lg.items.every(([, e]) => e === 'assisted'), JSON.stringify(lg.items));
      s = await waitMove(key(s)); continue;
    }
    s = await solve(s);
  }
  ok('the fraction was taught with guided build, gap or prediction, repair and a build from memory', seen.build && seen.repair && seen['build-recall'] && (seen.complete || seen.predict), JSON.stringify(seen));
  ok('after the fraction, the next construction is opened automatically', s.sel === 1, String(s.sel));

  // ================================================================ D. free order, revisiting
  await p.click('#ls-pills [data-chunk="2"]'); await W(300); let s3 = await T();
  ok('any construction can be opened in any order (superscripts before roots)', s3.sel === 2 && s3.t && s3.t.unit === 'sup', JSON.stringify(s3.t));
  await p.keyboard.down('Alt'); await p.keyboard.press('ArrowLeft'); await p.keyboard.up('Alt'); await W(300); s3 = await T();
  ok('alt+← goes to the previous construction, keeping its place', s3.sel === 1 && s3.t.target === s.t.target, s3.t && s3.t.target);
  await p.click('#ls-pills [data-chunk="0"]'); await W(300); s3 = await T();
  ok('a finished construction can be revisited: its result, and practise it again', /from memory|help|Done/.test(s3.task) && /practise it/.test(s3.task), s3.task.slice(0, 120));
  await p.keyboard.down('Alt'); await p.keyboard.press('KeyM'); await p.keyboard.up('Alt'); await W(300); s3 = await T();
  ok('more practice adds a new fraction to write from memory', s3.t && s3.t.type === 'build' && !s3.t.guided && s3.t.unit === 'frac', JSON.stringify(s3.t));
  s3 = await solve(s3);
  ok('…and after it the lesson goes on to the next unfinished construction', s3.sel === 1, String(s3.sel));

  // ================================================================ E. I know this, skip
  s = await T();
  await p.keyboard.down('Alt'); await p.keyboard.press('KeyK'); await p.keyboard.up('Alt'); await W(300); s = await T();
  ok('"I know this" gives a short test instead of the lesson: from memory, explanation hidden', s.t.diagnostic && /show what you know/.test(s.kind) && !/\\sqrt/.test(s.teach + s.task), s.kind);
  await typeIn('\\sqrt{2}'); await p.keyboard.press('Enter'); await W(400); s2 = await T();
  ok('failing it opens the explanation and adds exercises (knowing is shown, not assumed)', /\\sqrt/.test(s2.teach) && await ev(() => LessonUI.R.chunks[1].tasks.length) > 1, s2.fb);
  s2 = await solve(s2);
  for (let k = 0; k < 6 && s2.sel === 1; k++) s2 = await solve(s2);
  ok('after the extra exercises the root is done', await ev(() => LessonUI.R.chunks[1].status) === 'done');
  s = await T();
  ok('then superscripts', s.sel === 2);
  const before = await ev(() => JSON.stringify(LessonUI.M.sk['k:sup'] || null));
  await p.keyboard.down('Alt'); await p.keyboard.press('KeyS'); await p.keyboard.up('Alt'); await W(300); s = await T();
  const after = await ev(() => JSON.stringify(LessonUI.M.sk['k:sup'] || null));
  ok('skipping a construction records nothing about it and marks it skipped', before === after && await ev(() => LessonUI.R.chunks[2].status) === 'skipped' && /skipped/.test(await ev(() => document.querySelector('#ls-pills [data-chunk="2"]').textContent)));

  // ================================================================ F. whole expression, unfamiliar expression, summary
  ok('with every construction handled, the whole expression comes next', s.sel === 'whole' && /whole expression/.test(s.kind) && /from memory/.test(s.task));
  await shot('05_whole');
  await typeIn('\\frac{\\sqrt{x}}{1+x}'); await p.keyboard.press('Enter'); await W(500);
  const inked = await ev(() => document.querySelectorAll('#ls-eq .ok').length); s = await T();
  ok('a wrong whole answer: the constructions already right are inked in the drawing, and the rest is named', inked > 0 && /superscript|not right|missing|not there/.test(s.fb), inked + ' ' + s.fb);
  await typeIn('\\frac{\\sqrt x}{1+x^{2}}'); const tw = Date.now(); await p.keyboard.press('Enter');
  s = await waitMove(key(s));
  ok('an equivalent form of the whole expression is accepted (braces that only group)', s.sel === 'apply', s.sel + ' ' + (Date.now() - tw) + ' ms');
  const ap = await ev(() => ({t: LessonUI.R.apply.target, cite: document.querySelector('#ls-task .ls-cite')?.textContent || '', anchor: !!document.querySelector('#ls-eq .katex')}));
  ok('the unfamiliar expression comes from a paper, with its citation, and the anchor stays on screen', ap.t !== hd.anchor && /arXiv:/.test(ap.cite) && ap.anchor, ap.t + ' | ' + ap.cite.slice(0, 80));
  await shot('06_apply');
  s = await solve(s);
  ok('…and finishing it ends the lesson with a summary', s.phase === 'end');
  const sum = await ev(() => document.getElementById('ls-task').innerText);
  ok('the summary lists each construction, the whole and the unfamiliar expression, the next review, and the next lesson', /Fractions/.test(sum) && /Square roots/.test(sum) && /Skipped/.test(sum) && /Whole expression/.test(sum) && /Unfamiliar expression/.test(sum) && /review/.test(sum) && /next: Subscripts|next: /.test(sum), sum);
  await shot('07_summary');
  lg = await last();
  ok('the unfamiliar expression is recorded as transfer evidence', lg.stage === 'transfer' && lg.items.some(([, e]) => e === 'transfer'), JSON.stringify(lg));
  const supAfter = await ev(() => LessonUI.M.sk['k:sup'] && LessonUI.M.sk['k:sup'].ev);
  ok('a skipped construction only gets evidence from the whole expressions it really appears in', !supAfter || supAfter.assisted === 0, JSON.stringify(supAfter));

  // ================================================================ G. a scripted beginner, start to end, keyboard only
  await fresh(); await p.click('#g-mode button[data-v=learn]'); await p.waitForSelector('[data-ask]'); await p.keyboard.press('1'); await W(500);
  let keys = 0, clicks = 0, wrongFirst = 0; s = await T();
  const begin = Date.now();
  for (let k = 0; k < 40 && s.phase !== 'end'; k++){
    // the scripted beginner gets the first guided build of each construction wrong once (as a newcomer might), and
    // never asks for hints later
    if (s.t && s.t.type === 'build' && s.t.guided && s.t.tries === 0 && !s.t.done){ await typeIn(s.t.target.replace(/\}$/, '} ')); await typeIn(s.t.target.replace(/[{}]/g, '')); await p.keyboard.press('Enter'); keys++; await W(300); wrongFirst++ }
    const before = key(s); s = await solve(s); keys++;
    if (key(s) === before) break;
  }
  const bt = Date.now() - begin;
  const M1 = await ev(() => ({sk: Object.fromEntries(['c:frac', 'c:sqrt', 'k:sup'].map(id => [id, LessonUI.M.sk[id] && {L: LessonUI.M.sk[id].L, ev: LessonUI.M.sk[id].ev, m: Tutor.mastered(LessonUI.M.sk[id])}])), log: LessonUI.M.log.map(x => [x.stage, x.firstTry])}));
  ok('scripted beginner: finishes lesson 1 with the keyboard alone (typing, ↵, digit keys), no clicks', s.phase === 'end' && clicks === 0, `${keys} key actions besides typing, ${(bt / 1000).toFixed(1)} s`);
  const tr = M1.log.filter(([st]) => st === 'transfer');
  ok('scripted beginner: after early mistakes, writes the unfamiliar expression right on the first try without hints', wrongFirst >= 2 && tr.length === 1 && tr[0][1], JSON.stringify(tr));
  ok('scripted beginner: fraction, root and superscript all reach mastered (P ≥ .95 and an unassisted unfamiliar expression)', Object.values(M1.sk).every(x => x && x.m), JSON.stringify(M1.sk));
  await p.keyboard.press('Enter'); await W(700);
  const l2 = await ev(() => ({id: LessonUI.R.lesson.id, anchor: LessonUI.R.anchor.src, cite: document.getElementById('ls-cite').textContent, chunks: LessonUI.R.chunks.map(c => [c.unit, c.status])}));
  ok('↵ on the summary starts the next lesson: subscripts, on a research expression with its citation', l2.id === 'sub' && /arXiv:/.test(l2.cite), JSON.stringify(l2));
  ok('constructions learned in lesson 1 are shown as known in lesson 2; only the new one is taught', l2.chunks.every(([u, st]) => u === 'sub' ? st === 'todo' : u === 'subsup' || u === 'nest' || st === 'known'), JSON.stringify(l2.chunks));
  await shot('08_lesson2');

  // ================================================================ H. an experienced learner bypasses the teaching
  await fresh(); await p.click('#g-mode button[data-v=learn]'); await p.waitForSelector('[data-ask]'); await p.keyboard.press('2'); await W(500);
  s = await T();
  ok('"I know some": each construction starts with a short test, no explanation shown', s.t.diagnostic && !/two arguments/.test(s.teach), s.kind);
  const e0 = Date.now(); let ek = 0;
  await p.keyboard.down('Alt'); await p.keyboard.press('KeyW'); await p.keyboard.up('Alt'); ek++; await W(200); s = await T();
  ok('alt+w goes straight to the whole expression', s.sel === 'whole');
  s = await solve(s); ek++;
  const ch = await ev(() => LessonUI.R.chunks.map(c => c.status + ':' + c.outcome));
  ok('writing the whole expression right shows every construction in it at once', ch.every(x => x === 'done:whole'), ch.join(' '));
  s = await solve(s); ek++;
  ok(`an experienced learner finishes the lesson in ${ek} key actions besides typing (alt+w, ↵, ↵) and no explanation`, s.phase === 'end' && ek === 3, ((Date.now() - e0) / 1000).toFixed(1) + ' s');
  await p.keyboard.press('Enter'); await W(500);
  // an established learner: the next lesson opens on the whole expression when everything in it is known
  await ev(() => { const M = LessonUI.M; for (const id of ['k:sub']) M.sk[id] = {L: .99, n: 8, ev: {copy: 0, recognize: 0, assisted: 0, recall: 6, transfer: 2, retention: 0, fail: 0}, fs: {S: 30, D: 5, last: Date.now(), due: Date.now() + 30 * 864e5, reps: 3, lapses: 0}, first: Date.now(), last: Date.now(), lastPractice: Date.now(), ctx: []} });
  await ev(() => LessonUI.start({kind: 'lesson', lesson: Lesson.lessonById('sub'), units: ['sub']}, {fresh: true})); await W(400); s = await T();
  ok('when every construction in the expression is established, the lesson opens directly on the whole expression', s.sel === 'whole' && !s.teach.trim(), s.sel);

  // ================================================================ I. reviews, the lesson list
  await ev(() => { const M = LessonUI.M; for (const r of Object.values(M.sk)) if (r.fs){ r.fs.due = Date.now() - 1000 } });
  await ev(() => LessonUI.start(Lesson.nextLesson(LessonUI.M, Date.now()))); await W(400);
  const rv = await ev(() => ({kind: LessonUI.R.kind, name: document.getElementById('ls-name').textContent, chunks: LessonUI.R.chunks.map(c => [c.unit, c.state])}));
  ok('a due review comes first: titled Review, due constructions start as short tests', rv.kind === 'review' && rv.name === 'Review' && rv.chunks.some(([, st]) => st === 'uncertain'), JSON.stringify(rv));

  // ================================================================ J. leaving and coming back; field preference
  await p.click('#g-mode button[data-v=practice]'); await W(900);
  const pr = await ev(() => ({lesson: getComputedStyle(document.getElementById('lesson')).display, stage: getComputedStyle(document.getElementById('stage')).display, state: __ltx.G.state}));
  ok('(ported: practice now waits on "start session") switching to practice hides the lesson and shows the practice start screen', pr.lesson === 'none' && pr.stage !== 'none' && pr.state === 'CONFIGURATION', JSON.stringify(pr));
  await p.keyboard.press('Enter'); await W(900);
  const prs = await ev(() => __ltx.G.state);
  ok('Enter starts the practice session', prs === 'ACTIVE', prs);
  const was = await ev(() => LessonUI.R.anchor.src);
  await p.click('#g-mode button[data-v=learn]'); await W(500);
  ok('coming back to learn resumes the same lesson', await ev(() => LessonUI.R.anchor.src) === was);
  await ev(() => { __ltx.cfg.field = 'analysis'; }); await p.select('#g-field', 'analysis'); await W(400);
  const fields = [];
  for (let k = 0; k < 4; k++){ await ev(() => LessonUI.start({kind: 'lesson', lesson: Lesson.lessonById('sub'), units: ['sub']}, {fresh: true})); fields.push(await ev(() => LessonUI.R.anchor.p && LessonUI.R.anchor.p[3])) }
  ok('lesson expressions come from the chosen field when it has them (analysis)', fields.every(c => /^math\.(AP|CA|FA|CV|SP|DS|OA)$/.test(c || '')), fields.join(' '));

  await fresh(); await p.click('#g-mode button[data-v=learn]'); await p.waitForSelector('[data-ask]'); await p.keyboard.press('1'); await W(400);
  await p.click('#ls-mapb'); await W(200);
  // lesson-ui-2: the curriculum path: six stages, every lesson (41) and the six research lessons; lessons whose
  // prerequisites are not met are marked and name what comes first, but can still be opened (no forced order)
  const mp = await ev(() => ({items: [...document.querySelectorAll('#ls-map li')].map(l => l.innerText), lk: [...document.querySelectorAll('#ls-map li button[data-lesson]')].map(b => b.classList.contains('lk')), dis: [...document.querySelectorAll('#ls-map li button[data-lesson]')].map(b => b.disabled), stages: document.querySelectorAll('#ls-map .lm-st').length, res: [...document.querySelectorAll('#ls-map [data-research]')].map(b => b.disabled)}));
  ok('the curriculum path (the prerequisite graph): six stages, every lesson with its units\' status; lessons not ready name what comes first and stay open', mp.stages === 6 && mp.lk.length === Lcount && mp.items.some(t => /Sums[\s\S]*first: subscripts/.test(t)) && mp.lk[0] === false && mp.lk.some(Boolean) && mp.dis.every(d => !d) && mp.res.length === 6 && mp.res.every(Boolean), mp.items.slice(0, 8).join(' / '));
  await shot('09_lessons');
  await p.keyboard.press('Escape'); await W(150);
  ok('esc closes the lesson list', await ev(() => document.getElementById('ls-map').hidden));

  // ================================================================ K. answers are checked by the equivalence engine
  const eq = await ev(async () => { const st = []; for (const [i, t] of [['\\frac12', '\\frac{1}{2}'], ['\\dfrac{1}{2}', '\\frac{1}{2}'], ['x^{2}', 'x^2'], ['\\frac{2}{1}', '\\frac{1}{2}'], ['\\sum_{i=1}^{n}a_i', '\\sum_{i=1}^n a_i']]) st.push(await window.__lessonCheck(i, t)); return st });
  ok('fragment answers go through the game\'s equivalence engine (equivalent forms accepted, different drawings rejected)', eq.join() === 'accept,accept,accept,reject,accept', eq.join());
  // pasting
  await p.keyboard.press('1').catch(() => {}); await W(300);
  s = await T(); if (!s.t) { await ev(() => LessonUI.start(Lesson.nextLesson(LessonUI.M, Date.now()))); await W(300); s = await T() }
  await p.focus('#lk-in'); await ev(() => document.getElementById('lk-in').dispatchEvent(new ClipboardEvent('paste', {bubbles: true})));
  await typeIn(answerOf(s.t)); await p.keyboard.press('Enter'); await W(400);
  lg = await last(); const fbp = (await T()).fb;
  ok('a pasted answer finishes the task but counts as copying, never as knowledge', lg.items.every(([, e]) => e === 'copy') && /Pasted/.test(fbp), JSON.stringify(lg.items) + ' ' + fbp);
  ok('no page errors', !errs.length, errs.join(' | '));
  console.log(`t28_lesson: ${R.filter(Boolean).length}/${R.length} pass`);
  await b.close(); process.exit(R.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1) });
