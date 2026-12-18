// Browser checks for the interactive answer review (review-1) and the structure-aware editing of learn mode
// (learn-3 worked-example stage and its editing aids; the staged tutor itself is checked in tools/tutor/t27_tutor.js).
// Serve the repo root (python3 -m http.server 8766) and run: node tools/struct/t26_review_learn.js [url]
// Real headless Chrome on the real page; no mocks (the standalone build needs none for solo modes).
const puppeteer = require(process.env.PUPPETEER || '/home/user/work/node_modules/puppeteer-core');
const W = ms => new Promise(r => setTimeout(r, ms)); const R = [];
const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, i ? '· ' + String(i).slice(0, 300) : '') };
const URL = process.argv[2] || 'http://localhost:8766/';
const NESTED = [
  '\\frac{\\partial}{\\partial t}\\left(\\int_{\\Omega}|\\nabla u|^{p}\\,dx\\right)^{\\frac{1}{p}}\\leq C\\sum_{k=1}^{\\infty}\\frac{\\lambda_k^{2}}{\\sqrt{1+\\mu_k}}',
  '\\mathbb{E}\\Big[\\sup_{0\\le s\\le t}\\Big|\\int_0^s \\sigma(X_r)\\,dW_r\\Big|^{2}\\Big]\\le 4\\,\\mathbb{E}\\int_0^t |\\sigma(X_r)|^2\\,dr',
  '\\begin{pmatrix} a_{11} & \\cdots & a_{1n}\\\\ \\vdots & \\ddots & \\vdots\\\\ a_{m1} & \\cdots & a_{mn}\\end{pmatrix}',
  '\\sum_{k=1}^{n}\\frac{\\mathbb{E}[X_k^2]}{\\sqrt{k}}',
  '\\|f\\|_{L^{p}(\\mu)}=\\left(\\int |f|^{p}\\,d\\mu\\right)^{1/p}',
  '\\overline{\\mathcal{M}}_{g,n}\\xrightarrow{\\ \\pi\\ }\\overline{\\mathcal{M}}_{g,n-1}',
  'P\\Big(\\max_{1\\le i\\le n}|S_i|\\ge \\lambda\\Big)\\le\\frac{\\operatorname{Var}(S_n)}{\\lambda^{2}}',
  '\\widehat{f}(\\xi)=\\int_{\\mathbb{R}^{d}}f(x)e^{-2\\pi i\\langle x,\\xi\\rangle}\\,dx',
  '\\sqrt[3]{\\frac{a^{2}+b^{2}}{c_{1}^{2}}}\\geq\\binom{n}{k}',
  'f(x)=\\begin{cases} x^2 & x\\ge 0\\\\ -x & x<0\\end{cases}'
];
(async () => {
  const b = await puppeteer.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server']});
  const p = await b.newPage(); await p.setViewport({width: 1280, height: 1000}); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL, {waitUntil: 'networkidle0'}); await p.evaluate(() => localStorage.clear()); await p.reload({waitUntil: 'networkidle0'}); await W(1500);
  const ev = (f, a) => p.evaluate(f, a);
  const pop = () => ev(() => { const e = document.getElementById('rv-pop'); return {open: !e.hidden, html: e.innerHTML, text: e.textContent, kids: [...e.children].map(x => x.className), on: [...document.querySelectorAll('#r-list .tk.on')].map(x => x.textContent).join(''), lk: [...document.querySelectorAll('#r-list .rv-eq .lk')].map(x => x.textContent.replace(/\u200b/g, '')).join('|')} });

  // ------------------------------------------------------------ review: a practice round of ten chosen expressions, all skipped
  for (let i = 0; i < 10; i++){ await ev(t => { __ltx.fresh(t) }, NESTED[i]); await ev(() => __ltx.skip()); await W(1250) }
  await W(500);
  ok('review: the results show every expression with its LaTeX source visible at once', await ev(n => document.getElementById('over').classList.contains('show') && document.getElementById('r-hist').open && [...document.querySelectorAll('#r-list li')].every(li => li.querySelector('.rv-src').textContent === li.dataset.src) && document.querySelectorAll('#r-list li').length === n, NESTED.length));
  ok('review: skipped expressions are marked as mistakes', await ev(() => document.querySelectorAll('#r-list li.miss').length === 10));
  const tokAt = async (li, txt, nth = 0) => ev(([li, txt, nth]) => { const el = [...document.querySelectorAll('#r-list li')[li].querySelectorAll('.tk')].filter(x => x.textContent === txt)[nth]; el.scrollIntoView({block: 'center'}); const r = el.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2, b: r.bottom, l: r.left, r: r.right, t: +el.dataset.t} }, [li, txt, nth]);
  let tk = await tokAt(3, '\\frac'); await p.mouse.click(tk.x, tk.y); await W(250);
  let s = await pop();
  ok('review: clicking \\frac opens a popover drawing the whole fraction', s.open && /katex/.test(s.html) && s.on === '\\frac{\\mathbb{E}[X_k^2]}{\\sqrt{k}}', s.on);
  ok('review: the popover holds only the drawing (no description text)', s.kids.length === 1 && /katex-display/.test(s.kids[0]), s.kids.join());
  const pr = await ev(() => { const r = document.getElementById('rv-pop').getBoundingClientRect(); return {t: r.top, l: r.left, r: r.right, b: r.bottom} });
  ok('review: the popover is anchored just below the clicked token', Math.abs(pr.t - (tk.b + 6)) < 3 && pr.l < tk.r && pr.r > tk.l, JSON.stringify({pr, tk}));
  ok('review: the same piece is highlighted in the drawn equation', s.lk.length > 0, s.lk);
  await p.keyboard.press('ArrowUp'); await W(150); const up = await pop();
  ok('review: ArrowUp widens to the enclosing structure (the whole sum)', up.on === NESTED[3], up.on);
  await p.keyboard.press('ArrowDown'); await W(150); const down = await pop();
  ok('review: ArrowDown narrows back to the same fragment', down.html === s.html && down.on === s.on);
  tk = await tokAt(3, '2'); await p.mouse.click(tk.x, tk.y); await W(150); const a1 = await pop();
  await p.mouse.click(tk.x, tk.y); await W(150); const a2 = await pop();
  await p.mouse.click(tk.x, tk.y); await W(150); const a3 = await pop();
  ok('review: nested expressions: clicking the same token again widens 2 → X_k^2 → \\mathbb{E}[X_k^2]', a1.on === '2' && a2.on === 'X_k^2' && a3.on === '\\mathbb{E}[X_k^2]', [a1.on, a2.on, a3.on].join(' → '));
  await p.keyboard.press('ArrowRight'); await W(150); const nx = await pop();
  ok('review: ArrowRight moves to the next token (]) and the popover follows it', nx.open && await ev(() => document.activeElement.textContent === ']') && nx.on === ']', nx.on);
  await p.keyboard.press('Enter'); await W(250);
  ok('review: Enter on a token never starts the next round', await ev(() => document.getElementById('over').classList.contains('show')));
  await p.keyboard.press('Escape'); await W(200);
  ok('review: Escape closes the popover and leaves the results open', !(await pop()).open && await ev(() => document.getElementById('over').classList.contains('show')));
  tk = await tokAt(0, '\\int'); await p.mouse.click(tk.x, tk.y); await W(150);
  const o1 = (await pop()).open; await p.mouse.click(20, 20); await W(200);
  ok('review: a click outside closes it', o1 && !(await pop()).open);
  // every token of every expression, by keyboard: each opens a drawing; where the drawn equation has the same piece
  // marked, the highlighted drawing reads the same as the popover
  const sweep = await ev(async () => {
    const out = {toks: 0, opened: 0, mapped: 0, same: 0, diff: []};
    const lis = [...document.querySelectorAll('#r-list li')];
    for (const li of lis){
      const tks = [...li.querySelectorAll('.tk')];
      tks[0].focus(); tks[0].dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true}));
      for (let i = 0; i < tks.length; i++){
        if (i) document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true}));
        out.toks++;
        const pop = document.getElementById('rv-pop'); if (!pop.hidden && pop.querySelector('.katex')) out.opened++;
        const lk = [...li.querySelectorAll('.rv-eq .lk')];
        if (lk.length){ out.mapped++;
          // the same glyphs (KaTeX lays out limits as sub, base, sup in the DOM, so compare as sorted glyphs)
          const g = t => [...t.replace(/[\s\u200b]/g, '')].sort().join('');
          const a = g(lk.map(x => x.textContent).join('')), b = g(pop.querySelector('.katex-html')?.textContent || '');
          if (a === b) out.same++; else if (out.diff.length < 4) out.diff.push(b + ' vs ' + a) }
      }
      document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    }
    return out;
  });
  ok(`review: all ${sweep.toks} tokens of the ten nested expressions open a drawn fragment`, sweep.opened === sweep.toks, JSON.stringify(sweep).slice(0, 200));
  ok(`review: source-to-render mapping: the highlighted part of the drawing has exactly the popover's glyphs for ${sweep.same} of ${sweep.mapped} tokens`, sweep.mapped > sweep.toks * .8 && sweep.same === sweep.mapped, sweep.diff.join(' ‖ '));
  ok('review: tokens are reachable with Tab (one tab stop per expression)', await ev(() => [...document.querySelectorAll('#r-list li')].every(li => li.querySelectorAll('.tk[tabindex="0"]').length === 1)));
  await p.keyboard.press('Escape');
  await ev(() => document.getElementById('r-again').click()); await W(1500);

  // ------------------------------------------------------------ learn
  await p.click('#g-mode button[data-v=learn]'); await W(1800);
  ok('learn: a new learner starts with a worked example: source shown, answer box over its structure layer', await ev(() => { const i = document.getElementById('inp'), m = document.getElementById('lmir'); return __ltx.G.state === 'ACTIVE' && !m.hidden && i.offsetWidth > 300 && getComputedStyle(i).opacity === '1' && !document.getElementById('src').hidden && /^worked example/.test(document.getElementById('tag').textContent) }), await ev(() => document.getElementById('tag').textContent));
  const T0 = '\\frac{a}{b+1}=\\sqrt[3]{x_i^2+y}';
  const st = () => ev(() => { const i = document.getElementById('inp'); return {v: i.value, a: i.selectionStart, b: i.selectionEnd, exp: document.getElementById('ln-exp').textContent, ok: [...document.querySelectorAll('#eq [data-h].ok')].map(x => x.textContent.replace(/\u200b/g, '')), lk: [...document.querySelectorAll('#eq .lk')].map(x => x.textContent.replace(/\u200b/g, '')).join('|'), mir: document.getElementById('lmir').textContent} });
  const fresh = async t => { await ev(t => __ltx.fresh(t), t); await p.focus('#inp'); await W(100) };
  await fresh(T0);
  let x = await st();
  ok('learn: before typing, the hint names the next structure and spells out an unlearned command', /next fraction/.test(x.exp) && x.exp.includes('\\frac{}{}'), x.exp);
  ok('learn: the target starts dim (nothing inked)', x.ok.length === 0 && await ev(() => document.getElementById('eq').classList.contains('ink')));
  await p.keyboard.type('\\frac'); await p.keyboard.press('Tab'); await W(80); x = await st();
  ok('learn: Tab after \\frac inserts both empty argument groups, caret in the first', x.v === '\\frac{}{}' && x.a === 6, JSON.stringify(x));
  ok('learn: the hint lists the empty parts by role', /numerator is empty/.test(x.exp) && /denominator is empty/.test(x.exp), x.exp);
  await p.keyboard.type('a'); await p.keyboard.press('Tab'); await W(80); x = await st();
  ok('learn: Tab moves to the next argument slot; the finished numerator is inked', x.a === 9 && x.ok.includes('a') && /^fraction: denominator is empty/.test(x.exp), JSON.stringify(x));
  ok('learn: the slot at the caret is highlighted in the drawing', x.lk === 'b|+|1', x.lk);
  await p.keyboard.down('Shift'); await p.keyboard.press('Tab'); await p.keyboard.up('Shift'); await W(60); x = await st();
  ok('learn: Shift+Tab goes back to the previous slot', x.a === 6, x.a);
  await p.keyboard.press('End'); await p.keyboard.press('ArrowLeft'); await p.keyboard.type('b+1'); await W(80); x = await st();
  ok('learn: completing the denominator inks the whole fraction', x.ok.includes('b+1a') || x.ok.some(t => /^b\+1a$/.test(t)), x.ok.join(' '));
  await p.keyboard.press('End'); await p.keyboard.type('=\\sqrt[3]'); await p.keyboard.type('{'); await W(60); x = await st();
  ok('learn: { closes itself', x.v.endsWith('\\sqrt[3]{}') && x.a === x.v.length - 1, x.v);
  await p.keyboard.type('x_'); await p.keyboard.press('Tab'); await p.keyboard.type('i'); await W(60); x = await st();
  ok('learn: Tab after _ inserts an empty script group', x.v.endsWith('{x_{i}}'), x.v);
  await p.keyboard.type('}'); await W(60); x = await st();
  ok('learn: } steps over a closing brace instead of doubling it', x.v.endsWith('{x_{i}}') && x.a === x.v.length - 1, x.v + ' @' + x.a);
  await p.keyboard.type('^{'); await p.keyboard.press('Backspace'); await W(60); x = await st();
  ok('learn: Backspace in an empty {} removes both braces', x.v.endsWith('{x_{i}^}'), x.v);
  ok('learn: the hint at the caret names the structure there and its missing part (the superscript)', /^scripts: superscript is (missing|empty)/.test(x.exp), x.exp);
  await p.keyboard.type('2+y'); await W(150);
  ok('learn: finishing the expression solves it (checked by the equivalence engine)', await ev(() => __ltx.round.list.at(-1)?.kind === 'solved' && __ltx.round.list.at(-1)?.e === '\\frac{a}{b+1}=\\sqrt[3]{x_i^2+y}'), await ev(() => JSON.stringify(__ltx.round.list.at(-1)?.kind)));
  const m1 = await ev(() => { const k = __ltx.store.tutor.sk; return ['c:frac', 'c:sqrt', 'f:fractions', 'f:roots', 'f:scripts', 'k:fraction', 'k:root-index', 'k:subsup'].map(id => k[id] ? [k[id].ev.copy, k[id].L] : null) });
  ok('learner model: a worked example gives copy evidence at command, family and construction level, and copying alone does not raise P(known) past the learning rate', m1.every(r => r && r[0] >= 1 && r[1] < .2), JSON.stringify(m1));
  await W(400);
  // any order, pieces first, frame later
  await fresh(T0); await p.keyboard.type('b+1'); await W(60); x = await st();
  ok('learn: pieces first: "b+1" typed alone already inks the denominator', ['b', '+', '1'].every(t => x.ok.includes(t)) && !x.ok.some(t => /a$/.test(t) && t.length > 1), x.ok.join(' '));
  await p.keyboard.press('Home'); await p.keyboard.type('\\frac{a}{'); await p.keyboard.press('End'); await p.keyboard.type('}'); await W(80); x = await st();
  ok('learn: frame later: wrapping it as \\frac{a}{b+1} completes the fraction', x.v === '\\frac{a}{b+1}' && x.ok.some(t => t === 'b+1a'), x.v + ' :: ' + x.ok.join(' '));
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft'); await p.keyboard.down('Alt'); await p.keyboard.press('ArrowUp'); await W(40);
  const sel1 = await ev(() => { const i = document.getElementById('inp'); return i.value.slice(i.selectionStart, i.selectionEnd) });
  await p.keyboard.press('ArrowUp'); await W(40);
  const sel2 = await ev(() => { const i = document.getElementById('inp'); return i.value.slice(i.selectionStart, i.selectionEnd) });
  await p.keyboard.press('ArrowDown'); await p.keyboard.up('Alt'); await W(40);
  const sel3 = await ev(() => { const i = document.getElementById('inp'); return i.value.slice(i.selectionStart, i.selectionEnd) });
  ok('learn: Alt+Up widens the selection structure by structure, Alt+Down narrows it back', sel1 === 'b+1' && sel2 === '{b+1}' && sel3 === 'b+1', [sel1, sel2, sel3].join(' → '));
  await p.keyboard.press('End');
  await p.keyboard.type('=\\sqrt[3]{x^{2}_i+y}'); await W(200);
  ok('learn: equivalent syntax in another order (x^{2}_i for x_i^2) is accepted', await ev(() => __ltx.round.list.at(-1)?.kind === 'solved'));
  await W(400);
  await fresh('\\dfrac{a}{b}\\le c'); await p.keyboard.type('\\frac{a}{b}\\leq c'); await W(200);
  ok('learn: \\frac and \\leq accepted for \\dfrac and \\le', await ev(() => __ltx.round.list.at(-1)?.kind === 'solved' && __ltx.round.list.at(-1)?.e === '\\dfrac{a}{b}\\le c'));
  await W(400);
  // hint ladder: structures, then commands, then the template at the caret, then that part's source
  await fresh(T0); await p.keyboard.type('\\frac{a}{b+1}=\\sqrt[3]{}'); await p.keyboard.press('ArrowLeft'); await W(80);
  const h0 = await ev(() => __ltx.round.hints), rung = [];
  for (let k = 0; k < 4; k++){ await ev(() => document.getElementById('b-hint').click()); await W(80); rung.push(await ev(() => document.getElementById('ln-exp').textContent)) }
  const hl = await ev(() => ({line: document.getElementById('hintline').textContent, hints: __ltx.round.hints, touched: [...__ltx.LS.touched]}));
  ok('learn: hints climb a ladder one press at a time: structures → commands → template → source of the part at the caret', /^structures still needed/.test(rung[0]) && /^commands still needed/.test(rung[1]) && /\\sqrt\[\]\{\}/.test(rung[2]) && /^source of this part/.test(rung[3]) && hl.line.includes('x_i^2+y') && hl.hints === h0 + 4, rung.join(' | ') + ' | ' + hl.line);
  ok('learn: skills a hint touched are marked assisted for this exercise', hl.touched.includes('k:subsup') && hl.touched.includes('c:sqrt'), hl.touched.join(' '));
  // clicking the drawing pins a piece
  const pin = await ev(() => { const el = [...document.querySelectorAll('#eq [data-h]')].find(x => x.textContent.replace(/\u200b/g, '') === 'b+1a'); if (!el) return null; el.click(); return document.getElementById('ln-exp').textContent });
  ok('learn: clicking a piece of the drawing pins it in the hint line', pin !== null && /fraction|complete/.test(pin), pin);
  await ev(() => { const el = [...document.querySelectorAll('#eq [data-h]')].find(x => x.textContent.replace(/\u200b/g, '') === 'b+1a'); el.click() });
  ok('learn: clicking it again unpins', await ev(() => __ltx.LN.pin === null));
  // recall stage: no source, no live feedback, no hint line until asked; the answer still solves
  await fresh(T0); await ev(t => __ltx.fresh(t, {stage: 'recall', focus: 'c:frac', whole: false}), T0); await p.focus('#inp'); await W(80);
  await p.keyboard.type('\\frac{a}{b+1}='); await W(80); x = await st();
  ok('recall: the source is hidden, nothing is inked and the hint line spells nothing', await ev(() => document.getElementById('src').hidden && !document.getElementById('eq').classList.contains('ink')) && x.ok.length === 0 && !/\\/.test(x.exp), x.exp);
  const L0 = await ev(() => __ltx.store.tutor.sk['c:frac'].L);
  await p.keyboard.type('\\sqrt[3]{x_i^2+y}'); await W(250);
  const mf = await ev(() => ({k: __ltx.round.list.at(-1)?.kind, r: __ltx.store.tutor.sk['c:frac']}));
  ok('learner model: recalling \\frac without help is recall evidence and raises P(known)', mf.k === 'solved' && mf.r.ev.recall >= 1 && mf.r.L > L0, JSON.stringify({L0, k: mf.k, ev: mf.r.ev, L: mf.r.L}));
  await W(400);
  // incomplete syntax in the box
  await fresh('\\left(\\frac{a}{b}\\right)^{2}'); await p.keyboard.type('\\left(\\frac{a}'); await ev(() => { const i = document.getElementById('inp'); i.value += '}}{'; i.dispatchEvent(new InputEvent('input', {inputType: 'insertText', bubbles: true})) }); await W(80);
  const inc = await ev(() => ({bad: document.querySelectorAll('#lmir .bad').length, open: document.querySelectorAll('#lmir .open').length, state: __ltx.G.state, exp: document.getElementById('ln-exp').textContent}));
  ok('incomplete syntax: a stray } is marked, an unclosed { is marked, play continues', inc.bad >= 1 && inc.open >= 1 && inc.state === 'ACTIVE', JSON.stringify(inc));
  // the mirrored layer lines up with the textarea, also when the source wraps over several lines
  await fresh(NESTED[0]); await ev(t => { const i = document.getElementById('inp'); i.value = t + ' ' + t; i.dispatchEvent(new InputEvent('input', {inputType: 'insertText', bubbles: true})) }, NESTED[0]); await W(80);
  const al = await ev(() => { const i = document.getElementById('inp'), m = document.getElementById('lmir'); return {ih: i.scrollHeight, mh: m.scrollHeight, same: m.textContent.replace(/\u200b$/, '') === i.value} });
  ok('learn: the structure layer holds exactly the typed text and wraps like the box', al.same && Math.abs(al.ih - al.mh) <= 2, JSON.stringify(al));
  // nested research expressions, typed prefix by prefix: no errors, the inked part only grows, and they finish
  const nest = await ev(async L => {
    const out = {n: 0, solved: 0, ms: [], shrink: 0};
    out.wait = [];
    for (const t0x of L){
      const w0 = performance.now(); while (__ltx.G.state !== 'ACTIVE' && performance.now() - w0 < 8000){ if (document.getElementById('over').classList.contains('show')) document.getElementById('r-again').click(); await new Promise(r => setTimeout(r, 20)) }
      out.wait.push(Math.round(performance.now() - w0));
      __ltx.fresh(t0x); const t = __ltx.cur.t, i = document.getElementById('inp'); let prev = 0;   // the game's normalised form of the source
      for (let k = 1; k <= t.length; k++){
        i.value = t.slice(0, k); const ts = performance.now(); i.dispatchEvent(new InputEvent('input', {inputType: 'insertText', data: t[k - 1], bubbles: true})); out.ms.push(performance.now() - ts);
        const n = document.querySelectorAll('#eq [data-h].ok').length; if (n < prev && !/[\^_{]/.test(t[k - 1])) out.shrink++; prev = n;
        if (__ltx.G.state !== 'ACTIVE') break;
      }
      out.n++; const s0 = performance.now(); while (!(__ltx.round.list.at(-1)?.e === t) && performance.now() - s0 < 3000) await new Promise(r => setTimeout(r, 20));
      if (__ltx.round.list.at(-1)?.e === t && __ltx.round.list.at(-1)?.kind === 'solved') out.solved++; else out.miss = (out.miss || []).concat(t.slice(0, 40));
    }
    out.ms.sort((a, b) => a - b); return {n: out.n, solved: out.solved, miss: out.miss, wait: out.wait, p50: out.ms[out.ms.length >> 1], p95: out.ms[Math.floor(out.ms.length * .95)], max: out.ms.at(-1), shrink: out.shrink};
  }, NESTED.slice(0, 8));
  ok(`nested research expressions: ${nest.solved}/${nest.n} typed character by character finish in learn mode`, nest.solved === nest.n, JSON.stringify(nest));
  ok(`responsiveness: whole input handling per keystroke p50 ${nest.p50?.toFixed(1)} ms, p95 ${nest.p95?.toFixed(1)} ms (budget p95 < 16 ms)`, nest.p95 < 16, JSON.stringify(nest));
  ok('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${R.filter(Boolean).length}/${R.length} review + learn checks pass`); await b.close();
  process.exit(R.every(Boolean) ? 0 : 1);
})();
