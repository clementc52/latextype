// Browser checks for the interactive answer review (review-1). The learn-mode checks that were here (learn-4 editing
// aids) were retired with the learn-4 rounds; learn mode is now the lesson screen, checked in tools/lesson/t28_lesson.js.
// Serve the repo root (python3 -m http.server 8766) and run: node tools/struct/t26_review.js [url]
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

  ok('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${R.filter(Boolean).length}/${R.length} review checks pass`); await b.close();
  process.exit(R.every(Boolean) ? 0 : 1);
})();
