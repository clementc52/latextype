/* t36_tikz.js: TikZ track (academy phase 1) in a real browser, real TikZJax engine, no mocks.
 *   A. every package fixture, diagram, whole-lesson diagram, repair target and 20 generated variants per unit compile
 *      to a non-empty drawing and validate as correct against themselves; broken repair starts never validate as correct
 *   B. orchestration: cache hits, latest-preview-wins, timeout -> worker restart -> next compile works
 *   C. security: no file or network access from learner source, loops stopped, capacity and output limits, sanitizer
 *   D. lesson UI: track switching, keys, evidence (copy / assisted / revealed / engine failure), resume, due review,
 *      whole + apply tasks, mobile, themes, aria-live
 *   E. performance: cold start, warm P50/P95, long tasks, heap, and no engine requests on maths/practice routes
 * Run: python3 -m http.server 8766 (repo root), then NODE_PATH=/home/user/work/node_modules node server/test/t36_tikz.js
 */
const puppeteer = require('puppeteer-core');
const BASE = process.env.BASE || 'http://localhost:8766/';
const W = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const fails = [];
const ok = (name, cond, extra) => { if (cond){ pass++; console.log('PASS', name) } else { fail++; fails.push(name); console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : '') } };
const TOURS_DONE = () => { localStorage.setItem('ltx-tours', JSON.stringify({v: 1, s: Object.fromEntries(['basics@1', 'practice@1', 'compete@1', 'survival@2', 'ranked@1', 'learn@1', 'rankedhub@1', 'boards@1'].map(k => [k, {st: 'done', at: 1}]))})) };

(async () => {
  const b = await puppeteer.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server']});
  const p = await b.newPage(); await p.setViewport({width: 1280, height: 1000});
  const errs = [], reqs = [];
  p.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 300)));
  p.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|fonts\.googleapis|Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()) });
  p.on('request', r => reqs.push(r.url()));
  await p.goto(BASE, {waitUntil: 'networkidle0'});
  await p.evaluate(TOURS_DONE); await p.evaluate(() => localStorage.removeItem('texterm'));
  await p.reload({waitUntil: 'networkidle0'}); await W(300);

  // ------------------------------------------------------------------ E0: maths and practice routes never load the engine
  await p.click('#g-mode button[data-v=practice]').catch(() => {}); await W(600);
  await p.click('#g-mode button[data-v=learn]'); await W(1200);
  ok('maths learn + practice routes request nothing from vendor/tikzjax or learn/tikz*', !reqs.some(u => /tikzjax|learn\/tikz|learn\/tracks\/tikz/.test(u)), reqs.filter(u => /tikz/.test(u)));
  ok('the Learn screen shows the track row with Mathematics and TikZ', await p.evaluate(() => { const el = document.getElementById('learn-tracks'); return !el.hidden && /TikZ/.test(el.innerText) && /[Mm]ath/.test(el.innerText) }));

  // load the TikZ modules through the track button (real route)
  await p.click('#learn-tracks button[data-track=tikz]'); await W(800);
  await p.waitForFunction(() => window.TikzUI && window.LearnRender && window.TikzCur && window.LearnValidate, {timeout: 10000});
  ok('TikZ track opens its own screen and hides the maths lesson', await p.evaluate(() => !document.getElementById('tikzl').hidden && getComputedStyle(document.getElementById('lesson')).display === 'none'));

  // ------------------------------------------------------------------ E1: cold start
  const cold = await p.evaluate(async () => { const t = performance.now(); await LearnRender.get('tikz').initialize(); return {ms: Math.round(performance.now() - t), cold: LearnRender._tz.cold} });
  console.log('cold start', JSON.stringify(cold));
  ok('engine starts (cold) in under 10 s on localhost', cold.cold != null && cold.cold < 10000, cold);

  // ------------------------------------------------------------------ A: content compiles and validates
  const A = await p.evaluate(async () => {
    const C = TikzCur, out = {fixtures: [], items: [], repairs: []};
    // package fixtures (only runtimes that list tikz)
    for (const e of LearnPackages.PACKAGES) for (const f of (e.fixtures || [])) { const id = e.id;
      if (!(e.runtimes || []).includes('tikz')) continue;
      const r = await LearnRender.render('tikz', {source: f.source, libraries: f.libraries || [], packages: f.packages || {}});
      out.fixtures.push({id, want: f.expect, got: r.status, empty: r.metadata && r.metadata.empty});
    }
    const items = [];
    for (const d of C.DIAGRAMS) items.push({k: 'diagram ' + d.id, src: d.src});
    for (const [u, ws] of Object.entries(C.WHOLE)) for (const w of ws) items.push({k: 'whole ' + u + ' ' + w.id, src: w.src});
    for (const [u, U] of Object.entries(C.UNITS)){
      (U.repair || []).forEach((rp, i) => { items.push({k: `repair ${u}#${i} target`, src: rp.target}); out.repairs.push({k: `${u}#${i}`, bad: rp.bad, target: rp.target, need: U.need, skills: U.skills}) });
      const R = C.rng(1000 + u.length * 7);
      for (let i = 0; i < 20; i++){ const g = U.gen(R); items.push({k: `gen ${u}#${i}`, src: g.target, need: g.need || U.need, skills: g.skills || U.skills}) }
      const ex = U.example; items.push({k: 'example ' + u, src: ex.tpl.replace(/#(\d)/g, (m, i) => { const pr = ex.params[+i], v = String(pr.v); return pr.type === 'choice' && v === 'solid' ? '' : v })});
    }
    for (const it of items){
      const r = await LearnRender.render('tikz', {source: it.src});
      const v = await LearnValidate.validate('tikz', {target: it.src, need: it.need || [], skills: it.skills || ['tikz:k:picture']}, it.src);
      out.items.push({k: it.k, st: r.status, empty: !!(r.metadata && r.metadata.empty), v: v.status, d: r.status !== 'success' ? (r.diagnostics || []).slice(0, 2) : undefined, u: v.status !== 'correct' ? v.unmetRequirements : undefined});
    }
    for (const rp of out.repairs){
      const v = await LearnValidate.validate('tikz', {target: rp.target, need: rp.need, skills: rp.skills}, rp.bad);
      rp.v = v.status;
    }
    return out;
  });
  ok('package fixtures behave as declared (' + A.fixtures.length + ')', A.fixtures.length >= 3 && A.fixtures.every(f => f.got === f.want && !f.empty), A.fixtures);
  const bad = A.items.filter(i => i.st !== 'success' || i.empty);
  ok(`every diagram, whole task, repair target, example and generated variant compiles to a non-empty drawing (${A.items.length})`, A.items.length > 200 && !bad.length, bad.slice(0, 5));
  const nv = A.items.filter(i => i.v !== 'correct');
  ok('…and each validates as correct against itself (real compile, structural check)', !nv.length, nv.slice(0, 5));
  const rb = A.repairs.filter(r => r.v === 'correct');
  ok(`no broken repair start validates as correct (${A.repairs.length})`, A.repairs.length >= 9 && !rb.length, rb);

  // ------------------------------------------------------------------ B: orchestration
  const B = await p.evaluate(async () => {
    const o = {};
    LearnRender.clearCache();
    const s = '\\begin{tikzpicture}\\draw (0,0) -- (1.234,0.5);\\end{tikzpicture}';
    const r1 = await LearnRender.render('tikz', {source: s}), r2 = await LearnRender.render('tikz', {source: s});
    o.cache = !r1.cached && r2.cached === true && r2.output === r1.output;
    // latest preview wins: three requests in a row, only the last result is shown
    const seen = [];
    const pv = LearnRender.Preview('tikz', {delay: 0, onResult: (r, x) => seen.push({st: r.status, out: r.output})});
    const srcs = [1, 2, 3].map(i => `\\begin{tikzpicture}\\draw (0,0) circle (0.${i}${Math.random().toString().slice(2, 5)});\\end{tikzpicture}`);
    srcs.forEach(src => pv.request({source: src}, true));
    await new Promise(r => setTimeout(r, 3000));
    const last = await LearnRender.render('tikz', {source: srcs[2]});
    o.preview = seen.length === 1 && seen[0].out === last.output;
    // an invalid request after a good one: the result is invalid, lastGood is kept
    let lg = null; const pv2 = LearnRender.Preview('tikz', {delay: 0, onResult: (r, x) => { lg = {st: r.status, good: x.lastGood && x.lastGood.status} }});
    pv2.request({source: srcs[0]}, true); await new Promise(r => setTimeout(r, 1500));
    pv2.request({source: '\\begin{tikzpicture}\\draw (0,0) -- (1,;\\end{tikzpicture}'}, true); await new Promise(r => setTimeout(r, 2500));
    o.lastGood = lg;
    return o;
  });
  ok('second compile of the same source is a cache hit with identical output', B.cache);
  ok('preview: of three rapid requests only the newest result is delivered', B.preview);
  ok('preview: an invalid edit reports invalid and keeps the last good drawing', B.lastGood && B.lastGood.st === 'invalid' && B.lastGood.good === 'success', B.lastGood);

  // ------------------------------------------------------------------ C: security and limits
  const reqBefore = reqs.length;
  const C = await p.evaluate(async () => {
    const R = (source, x = {}) => LearnRender.render('tikz', {source: source + '%' + Math.random(), ...x});
    const pic = b => '\\begin{tikzpicture}' + b + '\\end{tikzpicture}';
    const o = {};
    o.inputLocal = await R(pic('\\input{../../index.html}\\draw (0,0) -- (1,0);'));
    o.inputUrl = await R(pic('\\input{https://example.com/x.tex}\\draw (0,0) -- (1,0);'));
    o.openin = await R(pic('\\newread\\f\\openin\\f=../../config.js \\ifeof\\f\\draw (0,0) -- (1,0);\\else\\draw (0,0) -- (0,1);\\fi'));
    o.write18 = await R(pic('\\immediate\\write18{touch /tmp/pwned}\\draw (0,0) -- (1,0);'));
    o.blocked = LearnRender._tz.blocked.slice();
    const st0 = LearnRender.get('tikz')._state();
    const t = performance.now();
    o.loop = await R(pic('\\def\\x{\\x}\\x'), {limits: {ms: 3000}});
    o.loopMs = Math.round(performance.now() - t);
    o.after = await R(pic('\\draw (0,0) -- (2,0);'));
    o.restarts = LearnRender.get('tikz')._state().restarts - st0.restarts;
    o.capacity = await R(pic('\\def\\a{\\a a}\\a'), {limits: {ms: 6000}});
    o.huge = await R(pic('\\foreach \\i in {1,...,300} {\\draw (\\i/50,0) circle (0.01);}'), {limits: {out: 4000}});
    o.long = await R(pic('\\draw (0,0) -- (1,0);' + ' '.repeat(7000)));
    o.pkg = await R('\\usepackage{shellesc}' + pic('\\draw (0,0) -- (1,0);'));
    o.lib = await LearnRender.render('tikz', {source: pic('\\draw (0,0) -- (1,0);'), libraries: ['../../etc']});
    o.doc = await R('\\begin{document}' + pic('\\draw (0,0) -- (1,0);') + '\\end{document}');
    // the sanitizer on hostile SVG strings
    const S = s => LearnRender.sanitizeSVG(s, 'x') || '';
    const hostile = [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><path d="M0 0L1 1"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><path d="M0 0L1 1" onclick="alert(1)"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><iframe src="https://evil.example"></iframe></foreignObject></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><a href="javascript:alert(1)"><text>x</text></a><use xlink:href="https://evil.example/a.svg#x"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><path style="fill:url(https://evil.example/p)" d="M0 0"/><style>@import url(https://evil.example/s.css);</style></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/i.png"/><animate attributeName="href" to="javascript:alert(1)"/></svg>'
    ].map(S);
    o.san = hostile;
    o.sanBad = hostile.filter(s => /<script|onload|onclick|foreignObject|iframe|javascript:|evil\.example|@import|<image|<animate/i.test(s));
    o.sanKeeps = /<path/.test(hostile[0]) && /<path/.test(hostile[1]);
    o.idPrefix = /id="x-\d+"/.test(S('<svg xmlns="http://www.w3.org/2000/svg"><defs><path id="a" d="M0 0"/></defs><use href="#a"/></svg>')) && /href="#x-\d+"/.test(S('<svg xmlns="http://www.w3.org/2000/svg"><defs><path id="a" d="M0 0"/></defs><use href="#a"/></svg>'));
    return o;
  });
  const extReq = reqs.slice(reqBefore).filter(u => !u.startsWith(BASE) || /index\.html|config\.js/.test(u));
  ok('\\input of a site file does not read it (no request, not a success that includes it)', C.inputLocal.status !== 'success' || !/DOCTYPE|<html/i.test(C.inputLocal.output || ''), C.inputLocal.status);
  ok('\\input / \\openin of URLs or site files make no network request from the worker', !extReq.length, extReq);
  ok('…and the worker reports the blocked reads', C.blocked.length >= 1, C.blocked);
  ok('\\write18 does nothing (no shell; compile ends as success or invalid, never infrastructure)', ['success', 'invalid'].includes(C.write18.status), C.write18.status);
  ok('an endless macro is stopped at the time limit (timeout) and the worker is restarted', C.loop.status === 'timeout' && C.loopMs < 6000 && C.restarts >= 1, {st: C.loop.status, ms: C.loopMs, r: C.restarts});
  ok('the next compile after a timeout works', C.after.status === 'success', C.after.status);
  ok('TeX capacity exceeded is a resource limit, not a crash', ['resource-limit', 'timeout'].includes(C.capacity.status), C.capacity);
  ok('output over the size limit is refused (resource-limit)', C.huge.status === 'resource-limit', C.huge.status);
  ok('source over 6000 characters is refused before compiling', C.long.status === 'resource-limit');
  ok('\\usepackage in learner source is unsupported (packages are chosen by the exercise)', C.pkg.status === 'unsupported');
  ok('a library not verified for this runtime is unsupported', C.lib.status === 'unsupported');
  ok('a whole document is unsupported in a picture exercise', C.doc.status === 'unsupported');
  ok('sanitizer removes script, handlers, foreignObject, javascript: and external references', !C.sanBad.length, C.sanBad);
  ok('sanitizer keeps drawing elements and rewrites ids with a prefix', C.sanKeeps && C.idPrefix, {k: C.sanKeeps, id: C.idPrefix});
  const glob = await p.evaluate(() => typeof window.alert === 'function' && !document.title.includes('pwned'));
  ok('page unaffected by hostile inputs', glob);

  // ------------------------------------------------------------------ E2: warm compile time and main-thread long tasks
  const E = await p.evaluate(async () => {
    const lt = []; const po = new PerformanceObserver(l => { for (const e of l.getEntries()) lt.push(e.duration) }); try { po.observe({type: 'longtask', buffered: false}) } catch {}
    const ts = [];
    for (let i = 0; i < 30; i++){
      const src = `\\begin{tikzpicture}\\draw (0,0) -- (${(i / 7).toFixed(3)},1) -- (2,${(i / 11).toFixed(3)}) -- cycle;\\node at (1,0.5) {$x_${i}$};\\end{tikzpicture}`;
      const t = performance.now(); const r = await LearnRender.render('tikz', {source: src}); ts.push(r.status === 'success' ? performance.now() - t : 1e9);
    }
    po.disconnect();
    ts.sort((a, b) => a - b);
    return {p50: Math.round(ts[14]), p95: Math.round(ts[28]), max: Math.round(ts[29]), longTasks: lt.length, longest: Math.round(Math.max(0, ...lt)), heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null, cache: LearnRender.cacheSize()};
  });
  console.log('warm compiles', JSON.stringify(E));
  ok('warm compile P50 under 600 ms and P95 under 1500 ms (localhost, headless)', E.p50 < 600 && E.p95 < 1500, E);
  ok('compiling does not block the page (no main-thread task over 200 ms)', E.longest < 200, E);
  ok('main-thread heap stays under 150 MB after ~300 compiles (worker memory is separate)', E.heap == null || E.heap < 150, E);
  const disp = await p.evaluate(async () => { LearnRender.get('tikz').dispose(); const s = LearnRender.get('tikz')._state(); const r = await LearnRender.render('tikz', {source: '\\begin{tikzpicture}\\draw (0,0) -- (0.77,0.31);\\end{tikzpicture}'}); return {alive: s.alive, st: r.status} });
  ok('dispose stops the worker, and the next compile starts it again', !disp.alive && disp.st === 'success', disp);

  // ------------------------------------------------------------------ D: lesson UI
  const log = () => p.evaluate(() => Tutor.model(JSON.parse(localStorage.getItem('texterm'))).log);
  const typeIn = async s => { await p.focus('#tz-in'); await p.evaluate(() => { const ta = document.getElementById('tz-in'); ta.setSelectionRange(0, ta.value.length) }); await p.keyboard.press('Backspace'); await p.keyboard.type(s, {delay: 1}) };
  const ctrlEnter = async () => { await p.keyboard.down('Control'); await p.keyboard.press('Enter'); await p.keyboard.up('Control') };
  const fb = () => p.evaluate(() => (document.getElementById('tz-fb') || {}).innerText || '');
  await p.evaluate(() => { localStorage.removeItem('texterm'); }); await p.reload({waitUntil: 'networkidle0'}); await W(300);
  await p.click('#g-mode button[data-v=learn]'); await W(800);
  await p.click('#learn-tracks button[data-track=tikz]'); await p.waitForSelector('#tz-home [data-go=next]', {timeout: 10000});
  ok('track home lists the 9 lessons in 3 stages', await p.evaluate(() => TikzCur.LESSONS.every(l => document.getElementById('tikzl').innerText.includes(l.title))));
  await p.click('#tz-home [data-go=next]'); await p.waitForSelector('#tz-in', {timeout: 10000}); await W(1500);
  ok('first lesson starts with a teaching example drawn by the engine and a target drawing', await p.evaluate(() => /<svg/.test(document.getElementById('tz-exout').innerHTML) && /<svg/.test(document.getElementById('tz-target').innerHTML)));
  ok('drawings sit in aria-live regions and the feedback is a status region', await p.evaluate(() => document.getElementById('tz-pv').getAttribute('aria-live') === 'polite' && document.getElementById('tz-fb').getAttribute('role') === 'status'));
  // Enter is a new line; ctrl+Enter checks
  let t = await p.evaluate(() => TikzUI.curTask());
  await typeIn('\\begin{tikzpicture}'); await p.keyboard.press('Enter');
  ok('Enter in the editor adds a new line and does not check', await p.evaluate(() => document.getElementById('tz-in').value.includes('\n') && !document.getElementById('tz-fb').innerText.trim()));
  // wrong answer first: specific feedback, evidence recorded as a failure
  const n0 = (await log()).length;
  await typeIn('\\begin{tikzpicture}\n\\draw (0,0) -- (9,9);\n\\end{tikzpicture}'); await ctrlEnter(); await W(1500);
  const f1 = await fb();
  ok('a wrong drawing gets "Not yet." with what is missing or extra', /Not yet\./.test(f1) && /(Missing|Not in the picture)/.test(f1), f1);
  const l1 = await log();
  ok('…and its first determinate attempt is recorded (track tikz, not solved)', l1.length === n0 + 1 && l1[l1.length - 1].track === 'tikz' && !l1[l1.length - 1].solved, l1.slice(-1));
  // hints then the right answer: assisted
  t = await p.evaluate(() => TikzUI.curTask());
  await typeIn(t.target); await ctrlEnter(); await W(500);
  const f2 = await fb();
  ok('right answer after a wrong one: warm praise', /Correct/.test(f2), f2);
  ok('only the first attempt of a task counts (no second record)', (await log()).length === n0 + 1);
  await W(1500);
  // next task: hints x2 -> assisted
  t = await p.evaluate(() => TikzUI.curTask());
  await p.focus('#tz-in'); await p.keyboard.down('Alt'); await p.keyboard.press('KeyH'); await p.keyboard.press('KeyH'); await p.keyboard.up('Alt'); await W(200);
  ok('alt+h gives hints', await p.evaluate(() => TikzUI.curTask().hints === 2));
  await typeIn(t.target); await ctrlEnter(); await W(500);
  let last = (await log()).slice(-1)[0];
  ok('right after two hints: evidence is assisted, praise shown', last.items.every(i => i[1] === 'assisted' && i[2]) && /Correct/.test(await fb()), last);
  await W(1500);
  // revealed answer: not counted as success
  t = await p.evaluate(() => TikzUI.curTask());
  await p.focus('#tz-in'); await p.keyboard.down('Alt'); await p.keyboard.press('KeyH'); await p.keyboard.press('KeyH'); await p.keyboard.press('KeyH'); await p.keyboard.up('Alt'); await W(200);
  await typeIn(t.target); await ctrlEnter(); await W(500);
  last = (await log()).slice(-1)[0];
  ok('a revealed answer is recorded as not known and says it will come back', last.items.every(i => !i[2]) && /will come back/.test(await fb()), {last, fb: await fb()});
  await W(1500);
  // paste: copy evidence
  t = await p.evaluate(() => TikzUI.curTask());
  await p.evaluate(s => { const ta = document.getElementById('tz-in'); ta.focus(); ta.dispatchEvent(new ClipboardEvent('paste', {bubbles: true, cancelable: true})); ta.value = s; ta.dispatchEvent(new Event('input', {bubbles: true})) }, t.target);
  await ctrlEnter(); await W(500);
  last = (await log()).slice(-1)[0];
  ok('a pasted answer is copy evidence and the message says it does not count', last.items.every(i => i[1] === 'copy') && /pasted/.test(await fb()), last);
  await W(1500);
  // resume after reload
  const before = await p.evaluate(() => { const t = TikzUI.curTask(); return t && t.target });
  await p.evaluate(() => { const ta = document.getElementById('tz-in'); ta.value = '\\begin{tikzpicture}\n\\draw (0,0)'; ta.dispatchEvent(new Event('input', {bubbles: true})) }); await W(900);
  await p.reload({waitUntil: 'networkidle0'}); await W(300);
  await p.click('#g-mode button[data-v=learn]'); await W(800);
  await p.click('#learn-tracks button[data-track=tikz]').catch(() => {}); await p.waitForFunction(() => window.TikzUI && document.getElementById('tikzl') && !document.getElementById('tikzl').hidden, {timeout: 10000}); await W(1200);
  const resumed = await p.evaluate(() => { const t = TikzUI.curTask(); return t && {target: t.target, input: (document.getElementById('tz-in') || {}).value} });
  ok('after a reload the lesson resumes on the same task with the typed text', resumed && resumed.target === before && /\\draw \(0,0\)$/.test(resumed.input || ''), resumed);
  // engine failure: nothing counted
  const nF = (await log()).length;
  await p.evaluate(() => { LearnRender.get('tikz').dispose(); LearnRender._tz.base = location.origin + '/nonexistent/'; LearnRender.clearCache() });
  t = await p.evaluate(() => TikzUI.curTask());
  await typeIn(t.target + ' '); await ctrlEnter(); await W(4000);
  const fF = await fb();
  ok('engine failure: the learner is told, nothing is recorded', (await log()).length === nF && /engine|could not/i.test(fF), {fF, n: (await log()).length - nF});
  await p.evaluate(() => { LearnRender.get('tikz').dispose(); LearnRender._tz.base = new URL('vendor/tikzjax/', location.href).href; });
  await ctrlEnter(); await p.waitForFunction(() => /Correct/.test((document.getElementById('tz-fb') || {}).innerText || ''), {timeout: 8000}).catch(() => {});
  ok('…and checking again after the engine is back works', /Correct/.test(await fb()), await fb());
  // whole + apply tasks record recall / transfer evidence
  const wa = await p.evaluate(async () => {
    const out = {};
    TikzUI.start({kind: 'lesson', lesson: TikzCur.LESSONS[1], units: TikzCur.LESSONS[1].units});
    const r = TikzUI._U.S.cur;
    for (const k of ['whole', 'apply']){
      if (!r[k]) { out[k] = null; continue }
      r.sel = k; const t = TikzUI.curTask(); t.input = t.target;
      await TikzUI.check();
      const lg = Tutor.model(JSON.parse(localStorage.getItem('texterm'))).log.slice(-1)[0];
      out[k] = {ctx: lg.type, ev: lg.items.map(i => i[1]), ok: lg.items.every(i => i[2]), track: lg.track, skills: lg.items.map(i => i[0])};
    }
    return out;
  });
  ok('the whole-diagram task records recall evidence for every construction it uses', wa.whole && wa.whole.ctx === 'tikz-whole' && wa.whole.ev.every(e => e === 'recall') && wa.whole.ok && wa.whole.skills.every(id => /^tikz:/.test(id)), wa.whole);
  ok('the unfamiliar-diagram task records transfer evidence', wa.apply && wa.apply.ctx === 'tikz-apply' && wa.apply.ev.every(e => e === 'transfer') && wa.apply.ok, wa.apply);
  // maths model untouched by TikZ evidence
  const dom = await p.evaluate(() => { const M = Tutor.model(JSON.parse(localStorage.getItem('texterm'))); const ids = Object.keys(M.sk); return {tikz: ids.filter(id => /^tikz:/.test(id)).length, math: Tutor.summary(M, Date.now()).acquired, mathIds: ids.filter(id => Tutor.domainOf(id) === 'math').length} });
  ok('TikZ skills are namespaced and the maths summary counts none of them', dom.tikz > 0 && dom.mathIds === 0 && dom.math === 0, dom);
  // a due review appears on the track home
  const due = await p.evaluate(() => {
    const M = TikzUI._U.M, ago = Date.now() - 90 * 864e5;
    Tutor.record(M, [{id: 'tikz:k:circle', ev: 'recall', ok: true}], ago, {track: 'tikz'});
    TikzUI._U.S.cur = null; TikzUI.home();
    const nx = TikzUI.nextLesson();
    return {kind: nx.kind, text: document.getElementById('tikzl').innerText};
  });
  ok('a TikZ skill whose FSRS review is due is offered first on the home screen', due.kind === 'review' && /review/i.test(due.text), due.kind);
  // track switching back to maths keeps the maths lesson working
  await p.click('#learn-tracks button[data-track=math]'); await W(1500);
  ok('switching back to Mathematics shows the maths lesson screen, TikZ hidden', await p.evaluate(() => document.getElementById('tikzl').hidden && getComputedStyle(document.getElementById('lesson')).display !== 'none' && document.getElementById('lesson').innerText.trim().length > 20));
  ok('the track choice is remembered in store.learn', await p.evaluate(() => JSON.parse(localStorage.getItem('texterm')).learn.track === 'math'));
  // light theme + mobile layout
  await p.click('#learn-tracks button[data-track=tikz]'); await W(1500);
  await p.click('#tz-home [data-go=next]').catch(() => {}); await W(2000);
  await p.screenshot({path: '/tmp/t36_dark.png'});
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'light')); await W(200);
  await p.screenshot({path: '/tmp/t36_light.png'});
  const contrast = await p.evaluate(() => { const c = getComputedStyle(document.getElementById('tz-in')); return {fg: c.color, bg: c.backgroundColor} });
  ok('light theme: the editor text colour differs from its background', contrast.fg !== contrast.bg, contrast);
  await p.evaluate(() => document.documentElement.removeAttribute('data-theme'));
  await p.setViewport({width: 390, height: 844, isMobile: true, hasTouch: true}); await W(600);
  const mob = await p.evaluate(() => ({sw: document.documentElement.scrollWidth, w: innerWidth, ta: document.getElementById('tz-in') && document.getElementById('tz-in').getBoundingClientRect().width}));
  await p.screenshot({path: '/tmp/t36_mobile.png'});
  ok('mobile (390 px): no horizontal scrolling, editor fits the width', mob.sw <= mob.w + 1 && mob.ta && mob.ta <= mob.w, mob);

  ok('no page errors', !errs.length, errs);
  console.log(`t36_tikz: ${pass}/${pass + fail} pass` + (fail ? ' · failing: ' + fails.join(' | ') : ''));
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2) });
