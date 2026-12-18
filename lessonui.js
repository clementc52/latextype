/* \LaTeX\text{type} — learn mode lesson screen (lesson-ui-1). The lesson logic is in lesson.js; this file draws it.
 *
 * Layout: lesson header (title, constructions, progress), the anchor expression with one button per construction
 * in it (the construction is highlighted in the drawing), then a panel in two halves: teaching (explanation, how
 * the parts map onto the drawing, an example with editable arguments) and the task (prompt, target drawing,
 * answer box with a live drawing of what was typed, feedback). After the constructions: the whole expression from
 * memory, then an unfamiliar expression from a paper, then a short summary.
 * Keys: ↵ check · alt+h hint · alt+e explanation · alt+k I know this · alt+m more practice · alt+s skip ·
 *       alt+← alt+→ previous / next construction · alt+w whole expression · 1–3 choose
 * open(ctx) needs: {store, save, katex, check(input, target) -> Promise<state>, key(src) -> canonical key or null,
 *   fieldOk(paper) -> bool, cite(paper, kind) -> html, esc}
 */
(function (root) {
  'use strict';
  const L = () => root.Lesson, Tu = () => root.Tutor, S = () => root.TexStruct;
  const $ = id => document.getElementById(id);
  const U = {ctx: null, data: null, M: null, R: null, busy: false, demoT: 0, advT: 0, built: false};
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const kx = (src, opt = {}) => { try { return root.katex.renderToString(src, {displayMode: true, throwOnError: true, strict: 'ignore', output: 'html', ...opt}) } catch { return null } };
  const kerr = src => { try { root.katex.renderToString(src, {throwOnError: true, strict: 'ignore'}); return '' } catch (e) { return String(e.message || e) } };
  const code = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
  const squash = s => s.replace(/\s+/g, '');
  const now = () => Date.now();
  const reduced = () => root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------- DOM (built once)
  function build(){
    if (U.built) return; U.built = true;
    const sec = $('lesson');
    sec.innerHTML = `
<div class="ls-head"><div class="ls-tt"><span class="k" id="ls-num"></span><h2 id="ls-name"></h2><span class="k" id="ls-skills"></span></div>
 <span class="sp"></span><span class="k" id="ls-count"></span><button class="linkbtn" id="ls-mapb" aria-expanded="false" aria-controls="ls-map">lessons</button></div>
<div class="ls-prog" id="ls-prog" aria-hidden="true"></div>
<div class="ls-anchor"><div class="ls-eq" id="ls-eq"></div><div class="ls-pills" id="ls-pills" role="group" aria-label="constructions in this expression"></div><div class="ls-cite" id="ls-cite"></div></div>
<div class="ls-panel" id="ls-panel"><div class="ls-teach" id="ls-teach"></div><div class="ls-task" id="ls-task"></div></div>
<div class="ls-keys k" id="ls-keys">↵ check · alt+h hint · alt+e explanation · alt+k I know this · alt+m more practice · alt+s skip · alt+← → constructions · alt+w whole expression</div>
<div class="ls-map" id="ls-map" role="dialog" aria-label="lessons" hidden></div>`;
    $('ls-mapb').onclick = () => toggleMap();
    sec.addEventListener('click', onClick);
    sec.addEventListener('input', onInput);
    sec.addEventListener('focusin', onFocus);
    // a pasted answer is copying: it can finish a task but is never evidence of knowing how to write it
    sec.addEventListener('paste', e => { if (e.target.id === 'lk-in'){ const t = curTask() || (U.R && U.R.sel === 'apply' ? U.R.apply : null); if (t) t.pasted = true } });
    sec.addEventListener('focusout', e => { if (e.target.matches('.lt-ex input')) roleLight(null) });
    sec.addEventListener('pointerover', e => { const b = e.target.closest('.lt-role'); if (b) roleLight(b.dataset.role) });
    sec.addEventListener('pointerout', e => { if (e.target.closest('.lt-role')) roleLight(null) });
    document.addEventListener('keydown', onKey, true);
    addEventListener('resize', () => { if (U.R && !$('lesson').hidden && U.R.phase !== 'end') anchorDraw() });
  }

  // ---------------------------------------------------------------- entry
  async function open(ctx){
    U.ctx = ctx; build(); U.M = Tu().model(ctx.store);
    $('lesson').hidden = false;
    if (!U.data){
      $('ls-task').innerHTML = '<p class="k">loading lessons…</p>';
      try { U.data = await (await fetch('data/lessons.json')).json() } catch { U.data = {lessons: {}, papers: []} }
    }
    if (U.R && U.R.phase !== 'end') return paint();      // coming back to learn mode resumes the lesson
    if (!U.M.asked && !Object.keys(U.M.sk).length) return ask();
    start(L().nextLesson(U.M, now()));
  }
  function close(){ clearTimeout(U.demoT); clearTimeout(U.advT); if ($('lesson')) $('lesson').hidden = true }
  // first visit: the only question asked before teaching starts
  function ask(){
    const l = L().LESSONS[0]; U.R = null;
    head(l.title, l.units, 1); $('ls-prog').innerHTML = ''; $('ls-pills').innerHTML = ''; $('ls-cite').textContent = '';
    $('ls-eq').innerHTML = kx(l.anchor) || ''; $('ls-teach').innerHTML = '';
    $('ls-task').innerHTML = `<div class="lk-kind">before we start</div><p>Have you written LaTeX before?</p>
      <div class="lk-opts" role="group" aria-label="experience"><button data-ask="new">1 · I am new to it</button><button data-ask="some">2 · I know some</button></div>
      <p class="k">New: each construction is explained and practised. Some: you first show what you know, and only what you do not know is taught.</p>`;
    $('ls-panel').classList.add('solo');
    $('ls-task').querySelector('button').focus();
  }
  function answerAsk(v){ U.M.asked = true; U.M.familiar = v === 'some'; U.ctx.save(); start(L().nextLesson(U.M, now())) }

  // ---------------------------------------------------------------- a lesson run
  /* pick: {kind: lesson | review | practice, lesson, units}. The anchor: lesson 1's own example the first time; after
   * that a research expression for the lesson not seen before, preferably from the learner's field. */
  function start(pick, opts = {}){
    clearTimeout(U.demoT); clearTimeout(U.advT);
    const M = U.M, lesson = pick.lesson, seen = new Set(M.seen || []), D = U.data.lessons || {};
    const pool = pick.kind === 'lesson' ? (D[lesson.id] || {}).anchors || [] : reviewPool(pick.units, 'anchors');
    const unseen = pool.filter(([e]) => !seen.has(squash(e)));
    const fieldFirst = list => { const f = list.filter(([, p]) => U.ctx.fieldOk(U.data.papers[p])); return f.length ? f : list };
    let anchor = null;
    if (pick.kind === 'lesson' && lesson.anchor && !seen.has(squash(lesson.anchor)) && !opts.fresh) anchor = {src: lesson.anchor, p: null};
    else { const c = fieldFirst(unseen.length ? unseen : pool); const x = c[Math.floor(Math.random() * Math.min(6, c.length))]; if (x) anchor = {src: x[0], p: U.data.papers[x[1]], k: x[2]} }
    if (!anchor) anchor = {src: lesson.anchor || L().LESSONS[0].anchor, p: null};
    const B = S().build(anchor.src), UN = L().unitsOf(B);
    anchor.B = B; anchor.U = UN;
    try { anchor.A = root.TexMap.annotate(anchor.src) } catch { anchor.A = null }
    const R = U.R = {pick, lesson, kind: pick.kind, anchor, chunks: [], sel: 0, phase: 'chunks', seed: (now() & 0xffffff) + 1,
      met: new Set(), avoid: new Set([squash(anchor.src)]), mcLeft: {n: L().level(M, lesson.units[0]).state === 'new' ? 1 : 0},
      whole: task('whole', anchor.src), apply: null, t0: now(), log: []};
    // the chunks: every construction in the anchor, in curriculum order then outer before inner (its first instance)
    const order = [...UN.keys()].filter(u => L().UNITS[u]).sort((a, b) => {
      const ia = L().ORDER.indexOf(a), ib = L().ORDER.indexOf(b), A0 = B.N[UN.get(a)[0]], B0 = B.N[UN.get(b)[0]];
      const inside = (x, y) => x.s >= y.s && x.e <= y.e;
      if (inside(B0, A0) && !inside(A0, B0)) return -1; if (inside(A0, B0) && !inside(B0, A0)) return 1;
      return A0.s - B0.s || ia - ib;
    });
    for (const u of order){
      const lv = L().level(M, u), teach = pick.units.includes(u);
      // a unit this lesson does not teach is shown as known when the learner has met it; a due review is a diagnostic
      let state = lv.state;
      if (pick.kind === 'review' && teach) state = 'uncertain';
      else if (!teach && lv.state !== 'new') state = 'known';
      else if (!teach) state = lv.n ? 'uncertain' : 'new';
      R.chunks.push({unit: u, nodes: UN.get(u), state, status: state === 'known' ? 'known' : 'todo', tasks: null, j: 0, expl: state === 'new', demoed: false, outcome: state === 'known' ? 'known' : ''});
    }
    for (const c of R.chunks) if (c.state === 'known') R.met.add(c.unit);
    for (const u of L().ORDER) if (L().level(M, u).n > 0) R.met.add(u);
    remember(anchor.src);
    const first = R.chunks.findIndex(c => c.status === 'todo');
    if (first < 0){ R.phase = 'whole'; R.sel = 'whole' } else R.sel = first;
    $('ls-panel').classList.remove('solo');
    paint(true);
  }
  function task(type, target){ return {type, target, tries: 0, hints: 0, revealed: false, done: false, firstOk: null, recorded: false, counted: 0} }
  // expressions for a review or free practice: any lesson's list with a due unit, using only learned units
  function reviewPool(units, which){
    const D = U.data.lessons || {}, learned = new Set(L().ORDER.filter(u => L().level(U.M, u).n > 0)), out = [];
    for (const l of L().LESSONS) for (const x of ((D[l.id] || {})[which] || [])){
      const UN = L().unitsOf(S().build(x[0])); if (![...UN.keys()].every(u => learned.has(u))) continue;
      if (units.some(u => UN.has(u))) out.push(x);
    }
    return out;
  }
  function remember(src){ const M = U.M; M.seen = [...(M.seen || []), squash(src)].slice(-6000) }
  function chunkOf(){ return typeof U.R.sel === 'number' ? U.R.chunks[U.R.sel] : null }
  function curTask(){
    const R = U.R; if (!R) return null;
    if (R.sel === 'whole') return R.whole;
    if (R.sel === 'apply') return R.apply;
    const c = chunkOf(); if (!c) return null;
    if (!c.tasks && c.status === 'todo') c.tasks = plan(c);
    return c.tasks && c.j < c.tasks.length && c.status === 'todo' ? c.tasks[c.j] : null;
  }
  function plan(c){
    const R = U.R, ctx = {met: new Set([...R.met, ...R.chunks.filter(x => x.status === 'done').map(x => x.unit)]), avoid: R.avoid, seed: R.seed + R.chunks.indexOf(c) * 101, mcLeft: R.mcLeft};
    return L().plan(c.unit, c.state, ctx).map(t => ({...t, ...task(t.type, t.target), ...t}));
  }

  // ---------------------------------------------------------------- painting
  function head(title, units, n){
    $('ls-num').textContent = U.R && U.R.kind === 'review' ? 'review' : U.R && U.R.kind === 'practice' ? 'practice' : 'lesson ' + n;
    $('ls-name').textContent = title;
    $('ls-skills').textContent = units.map(u => L().UNITS[u].name.toLowerCase()).join(' · ');
  }
  function paint(fresh){
    const R = U.R; if (!R) return;
    const idx = L().LESSONS.indexOf(R.lesson) + 1;
    head(R.kind === 'review' ? 'Review' : R.kind === 'practice' ? 'Free practice' : R.lesson.title, R.kind === 'lesson' ? R.lesson.units : R.pick.units, idx);
    const teach = R.chunks.filter(c => c.state !== 'known');
    $('ls-count').textContent = `${teach.filter(c => c.status !== 'todo').length}/${teach.length} constructions`;
    progress();
    pills();
    anchorDraw();
    $('ls-cite').innerHTML = R.anchor.p ? U.ctx.cite(R.anchor.p, R.anchor.k) : '<span class="k">example expression</span>';
    if (R.phase === 'end') return summary();
    panel(fresh);
  }
  function progress(){
    const R = U.R, segs = [];
    for (const c of R.chunks) if (c.state !== 'known') segs.push({on: R.sel === R.chunks.indexOf(c), done: c.status !== 'todo', skip: c.status === 'skipped', t: L().UNITS[c.unit].name});
    segs.push({on: R.sel === 'whole', done: R.whole.done || R.whole.skipped, skip: R.whole.skipped && !R.whole.done, t: 'whole expression'});
    segs.push({on: R.sel === 'apply', done: !!(R.apply && (R.apply.done || R.apply.skipped)), skip: !!(R.apply && R.apply.skipped && !R.apply.done), t: 'unfamiliar expression'});
    $('ls-prog').innerHTML = segs.map(s => `<i class="${s.done ? 'd' : ''}${s.on ? ' on' : ''}${s.skip ? ' sk' : ''}" title="${esc(s.t)}"></i>`).join('');
  }
  function pills(){
    const R = U.R;
    const word = c => c.status === 'known' ? 'known' : c.status === 'done' ? 'done' : c.status === 'skipped' ? 'skipped' : '';
    let h = R.chunks.map((c, i) => `<button class="pill${R.sel === i ? ' sel' : ''} st-${c.status}" data-chunk="${i}" aria-pressed="${R.sel === i}">${esc(L().UNITS[c.unit].name)}${word(c) ? ` <span class="k">${word(c)}</span>` : ''}</button>`).join('');
    h += `<span class="sep" aria-hidden="true"></span><button class="pill${R.sel === 'whole' ? ' sel' : ''}${R.whole.done ? ' st-done' : ''}" data-chunk="whole" aria-pressed="${R.sel === 'whole'}">whole expression${R.whole.done ? ' <span class="k">done</span>' : ''}</button>`;
    h += `<button class="pill${R.sel === 'apply' ? ' sel' : ''}${R.apply && R.apply.done ? ' st-done' : ''}" data-chunk="apply" aria-pressed="${R.sel === 'apply'}">unfamiliar expression${R.apply && R.apply.done ? ' <span class="k">done</span>' : ''}</button>`;
    $('ls-pills').innerHTML = h;
  }
  // the anchor, marked so that each construction and each of its parts can be lit
  function anchorDraw(){
    const R = U.R, a = R.anchor;
    if (!a.html){ a.html = a.A ? kx(a.A.src, {trust: c => c.command === '\\htmlData'}) : null; if (!a.html){ a.A = null; a.html = kx(a.src) || esc(a.src) } }
    const el = $('ls-eq');
    if (el.dataset.src !== a.src){ el.innerHTML = a.html; el.dataset.src = a.src }
    el.classList.toggle('whole', R.sel === 'whole' || R.phase === 'end');
    el.querySelectorAll('.ok,.role').forEach(x => x.classList.remove('ok', 'role'));
    for (const c of R.chunks) if (c.status === 'done' || c.status === 'known' || R.whole.done) for (const n of c.nodes) for (const x of nodeEls(a, n)) x.classList.add('ok');
    if (R.whole.done) el.classList.add('done'); else el.classList.remove('done');
    const c = chunkOf(); boxes('sel', c ? c.nodes.map(n => nodeEls(a, n)) : []);
  }
  /* highlight boxes over the drawing: KaTeX's marked spans do not always enclose what they draw (a fraction's span is
   * shorter than its denominator), so the box is the union of the drawn leaves (glyphs, rules, root signs) inside */
  function boxOf(els){
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const E of els) for (const x of [E, ...E.querySelectorAll('*')]){
      if (x.children.length && x.tagName !== 'svg') continue;
      if (x.closest('svg') && x.tagName !== 'svg') continue;
      if (!(x.tagName === 'svg' || x.classList.contains('frac-line') || x.classList.contains('hide-tail') || (x.textContent || '').trim())) continue;
      const r = x.getBoundingClientRect(); if (!r.width && !r.height) continue;
      x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
    }
    return x1 > x0 ? {x0, y0, x1, y1} : null;
  }
  function boxes(cls, groups){
    const host = $('ls-eq'), old = [...host.querySelectorAll('.hl.' + cls)], o = host.getBoundingClientRect();
    let k = 0;
    for (const g of groups){
      const b = boxOf(g); if (!b) continue;
      // boxes are reused so that moving from one construction to the next glides
      let d = old[k++]; if (!d){ d = document.createElement('i'); d.className = 'hl ' + cls; d.setAttribute('aria-hidden', 'true') }
      const pad = cls === 'sel' ? 5 : 2;
      Object.assign(d.style, {left: (b.x0 - o.left + host.scrollLeft - pad) + 'px', top: (b.y0 - o.top + host.scrollTop - pad) + 'px', width: (b.x1 - b.x0 + 2 * pad) + 'px', height: (b.y1 - b.y0 + 2 * pad) + 'px'});
      if (!d.parentNode) host.appendChild(d);
    }
    for (; k < old.length; k++) old[k].remove();
  }
  // drawn elements of a source span: the marked piece with that exact span, else the outermost marked pieces inside it
  function spanEls(a, s, e){
    if (!a.A) return [];
    const root = $('ls-eq'), sp = a.A.spans, el = h => root.querySelector(`[data-h="${h}"]`);
    const exact = sp.findIndex(([x, y]) => x === s && y === e); if (exact >= 0){ const E = el(exact); return E ? [E] : [] }
    const ins = sp.map((v, h) => [v, h]).filter(([[x, y]]) => x >= s && y <= e && y > x);
    return ins.filter(([, h]) => { let p = a.A.parent[h]; while (p >= 0){ const [x, y] = sp[p]; if (x >= s && y <= e) return false; p = a.A.parent[p] } return true }).map(([, h]) => el(h)).filter(Boolean);
  }
  function nodeEls(a, id){ const n = a.B.N[id]; if (n.k === 'grp' || n.k === 'opt'){ const [s, e] = S().inner(a.B, id); return spanEls(a, s, e) } return spanEls(a, n.s, n.e) }
  function roleEls(a, id, role){
    const n = a.B.N[id];
    if (n.k === 'scr' && role === 'base'){ const E = spanEls(a, n.s, n.e)[0]; return E && root.Review ? root.Review.baseEls(E) : [] }
    const k = n.kids.find(x => a.B.N[x].role === role); if (k == null) return [];
    return nodeEls(a, k);
  }
  function roleLight(role){
    const R = U.R; if (!R) return; const c = chunkOf();
    $('ls-eq').querySelectorAll('.role').forEach(x => x.classList.remove('role')); boxes('role', []);
    document.querySelectorAll('.lt-role.on').forEach(x => x.classList.remove('on'));
    document.querySelectorAll('.lt-exout [data-s].role').forEach(x => x.classList.remove('role'));
    if (!c || !role) return;
    const els = roleEls(R.anchor, c.nodes[0], role); for (const x of els) x.classList.add('role'); boxes('role', [els]);
    document.querySelectorAll(`.lt-role[data-role="${role}"]`).forEach(x => x.classList.add('on'));
    const names = L().UNITS[c.unit].example.names, i = names.indexOf(L().UNITS[c.unit].roles[role] || role);
    if (i >= 0) document.querySelectorAll(`.lt-exout [data-s="${i}"]`).forEach(x => x.classList.add('role'));
  }

  // ---------------------------------------------------------------- the panel
  function panel(fresh){
    const R = U.R, c = chunkOf(), t = curTask();
    const P = $('ls-panel');
    P.classList.toggle('solo', !c);
    if (fresh && !reduced()){ P.classList.remove('in'); void P.offsetWidth; P.classList.add('in') }
    if (c) teachPanel(c, t); else $('ls-teach').innerHTML = '';
    taskPanel(c, t);
    if (c && c.status === 'todo' && c.state === 'new' && !c.demoed){ c.demoed = true; demo(c) }
  }
  // roles of a unit's first instance in the anchor, as the learner reads them
  function rolesHere(c){
    const a = U.R.anchor, n = a.B.N[c.nodes[0]], names = L().UNITS[c.unit].roles;
    return n.kids.map(k => a.B.N[k].role).filter(r => r && names[r]).map(r => ({role: r, name: names[r]}));
  }
  function teachPanel(c, t){
    const Un = L().UNITS[c.unit], recall = t && t.ev === 'recall' && !t.showExpl;
    const open = recall ? false : c.expl;
    const roles = rolesHere(c);
    let h = `<div class="lt-h"><h3>${esc(Un.name)}</h3><button class="linkbtn" data-act="expl" aria-expanded="${open}">${open ? 'hide explanation' : recall ? 'show explanation (counts as a hint)' : 'show explanation'}<kbd>alt e</kbd></button></div>`;
    if (!open){
      h += recall ? '<p class="k">Explanation hidden: write it from memory. Ask for a hint if you need one.</p>' : '<p class="k">Explanation hidden.</p>';
      $('ls-teach').innerHTML = h; return;
    }
    h += Un.explain.map(s => `<p>${code(s)}</p>`).join('');
    h += `<p class="lt-syn"><code>${esc(Un.syntax).replace(/(numerator|denominator|radicand|exponent|subscript|superscript|base|lower|upper|index)/g, '<i>$1</i>')}</code></p>`;
    if (roles.length) h += `<div class="lt-map"><span class="k">in the expression above</span>${roles.map(r => `<button class="lt-role" data-role="${esc(r.role)}">${esc(r.name)}</button>`).join('')}</div>`;
    h += `<div class="lt-ex"><span class="k">try it: change the parts and watch the drawing</span><div class="lt-exsrc">${exampleSrc(c)}</div><div class="lt-exout" aria-live="polite"></div></div>`;
    $('ls-teach').innerHTML = h;
    exampleDraw(c);
  }
  // the editable example: literal source with an input per argument
  function exampleSrc(c){
    const ex = L().UNITS[c.unit].example; c.exv = c.exv || ex.args.slice();
    return ex.tpl.split(/(#\d)/).map(p => /^#\d$/.test(p) ? `<input data-i="${p[1]}" value="${esc(c.exv[+p[1]])}" size="${Math.max(2, c.exv[+p[1]].length + 1)}" aria-label="${esc(ex.names[+p[1]])}" spellcheck="false" autocomplete="off">` : p ? `<code>${esc(p)}</code>` : '').join('');
  }
  function exampleDraw(c){
    const ex = L().UNITS[c.unit].example, out = document.querySelector('.lt-exout'); if (!out) return;
    const src = ex.tpl.replace(/#(\d)/g, (_, i) => `\\htmlData{s=${i}}{${(c.exv[+i] || '').trim() || '\\square'}}`);
    const h = kx(src, {trust: x => x.command === '\\htmlData'});
    if (h){ out.innerHTML = h; out.classList.remove('bad') } else { out.classList.add('bad'); if (!out.querySelector('.k')) out.insertAdjacentHTML('beforeend', '<span class="k"> does not draw yet</span>') }
  }
  // a short demonstration the first time a new construction is opened: each part lights up in turn
  function demo(c){
    const roles = rolesHere(c).map(r => r.role); if (!roles.length) return;
    let k = 0; const step = () => { if (chunkOf() !== c){ roleLight(null); return } if (k >= roles.length){ roleLight(null); return } roleLight(roles[k++]); U.demoT = setTimeout(step, 750) };
    U.demoT = setTimeout(step, 350);
  }
  const KIND = {build: g => g ? 'your turn' : 'from memory', complete: () => 'fill the gap', repair: () => 'fix the source', predict: () => 'predict', whole: () => 'whole expression', apply: () => 'unfamiliar expression'};
  function taskPanel(c, t){
    const R = U.R, el = $('ls-task');
    if (R.sel === 'apply' && !R.apply) R.apply = pickApply();
    if (R.sel === 'apply') t = R.apply;
    if (!t){
      // a construction with nothing left to do (done, known or skipped): it can be practised again
      const word = c.status === 'known' ? 'You have shown this one before.' : c.status === 'skipped' ? 'Skipped: not counted.' : outcomeText(c);
      el.innerHTML = `<div class="lk-kind">${esc(L().UNITS[c.unit].name.toLowerCase())}</div><p>${esc(word)}</p><div class="lk-act"><button data-act="more" class="on">practise it<kbd>alt m</kbd></button><button data-act="next">continue<kbd>↵</kbd></button></div>`;
      return;
    }
    const kind = t.diagnostic ? 'show what you know' : (KIND[t.type] || (() => t.type))(t.guided);
    let h = `<div class="lk-kind">${esc(kind)}</div>`;
    if (t.type === 'build') h += `<p class="lk-say">Write <b>${esc(t.say)}</b>.</p><div class="lk-target">${kx(t.target) || ''}</div>`;
    if (t.type === 'complete') h += `<p class="lk-say">Fill in the ${esc(L().UNITS[t.unit].roles[t.role] || t.role)} so that the source draws this.</p><div class="lk-target">${kx(t.target) || ''}</div>
      <div class="lk-src"><code>${esc(t.pre)}</code><input class="lk-gap" id="lk-in" size="${Math.max(3, t.answer.length + 2)}" spellcheck="false" autocomplete="off" aria-label="missing ${esc(t.role)}"><code>${esc(t.post)}</code></div>`;
    if (t.type === 'repair'){
      const d = kx(t.bad);
      h += `<p class="lk-say">This source should draw the target, but it does not. Fix it.</p><div class="lk-target">${kx(t.target) || ''}</div>
      <div class="lk-bad"><span class="k">it draws</span>${d ? `<span class="lk-badout">${d}</span>` : '<span class="k">nothing: the source has an error</span>'}</div>`;
    }
    if (t.type === 'predict') h += `<p class="lk-say">What does <code>${esc(t.target)}</code> draw?</p><div class="lk-opts" role="group" aria-label="choices">${t.opts.map((o, i) => `<button data-opt="${i}" class="${(t.wrong || []).includes(i) ? 'no' : ''}${t.done && i === t.answer ? ' yes' : ''}">${kx(o) || esc(o)}<kbd>${i + 1}</kbd></button>`).join('')}</div>`;
    if (t.type === 'whole') h += `<p class="lk-say">Write the whole expression above from memory.</p>`;
    if (t.type === 'apply') h += `<p class="lk-say">Write this expression from a paper. It uses what you just practised.</p><div class="lk-target big">${kx(t.target) || esc(t.target)}</div><div class="ls-cite">${t.p ? U.ctx.cite(t.p, t.k) : ''}</div>`;
    if (t.type !== 'predict' && t.type !== 'complete') h += `<textarea id="lk-in" rows="1" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="your LaTeX" placeholder="type LaTeX">${t.type === 'repair' ? esc(t.input ?? t.bad) : esc(t.input || '')}</textarea>`;
    if (t.type !== 'predict') h += `<div class="lk-prev"><span class="k">your drawing</span><span id="lk-pv"></span></div>`;
    h += `<div class="lk-fb" id="lk-fb" role="status" aria-live="polite">${t.fb || ''}</div><div class="lk-hint" id="lk-hint">${t.hintText || ''}</div>`;
    const canKnow = c && c.status === 'todo' && !t.diagnostic && t.type !== 'whole' && t.type !== 'apply';
    h += `<div class="lk-act">${t.type !== 'predict' ? '<button data-act="check" class="on">check<kbd>↵</kbd></button>' : ''}<button data-act="hint">hint<kbd>alt h</kbd></button><span class="sp"></span>${canKnow ? '<button class="linkbtn" data-act="know">I know this</button>' : ''}${c ? '<button class="linkbtn" data-act="more">more practice</button>' : ''}<button class="linkbtn" data-act="skip">skip</button></div>`;
    el.innerHTML = h;
    const inp = $('lk-in');
    if (inp){ if (t.type === 'complete' && t.input) inp.value = t.input; preview(); fit(inp); if (!t.done) inp.focus({preventScroll: true}) }
    else if (t.type === 'predict'){ const b = el.querySelector('[data-opt]'); if (b) b.focus({preventScroll: true}) }
  }
  function fit(inp){ if (inp.tagName === 'TEXTAREA'){ inp.style.height = 'auto'; inp.style.height = inp.scrollHeight + 'px' } else inp.size = Math.max(3, inp.value.length + 2) }
  function full(t, v){ return t.type === 'complete' ? t.pre + v + t.post : v }
  function preview(){
    const t = curTask() || (U.R && U.R.sel === 'apply' ? U.R.apply : null), inp = $('lk-in'), pv = $('lk-pv'); if (!t || !inp || !pv) return;
    t.input = inp.value;
    const s = full(t, inp.value);
    if (!inp.value.trim()){ pv.innerHTML = ''; return }
    const h = kx(s); pv.innerHTML = h || '<span class="k">does not draw yet</span>';
  }
  function pickApply(){
    const R = U.R, seen = new Set(U.M.seen || []), D = U.data.lessons || {};
    let pool = R.kind === 'lesson' ? (D[R.lesson.id] || {}).apply || [] : reviewPool(R.pick.units, 'apply');
    pool = pool.filter(([e]) => !seen.has(squash(e)) && squash(e) !== squash(R.anchor.src));
    const all = pool.filter(x => x[3]), base = all.length >= 3 ? all : pool;
    const f = base.filter(([, p]) => U.ctx.fieldOk(U.data.papers[p])), c = f.length ? f : base;
    const x = c[Math.floor(Math.random() * Math.min(8, c.length))];
    if (!x) return {...task('apply', R.anchor.src), p: null};
    remember(x[0]);
    return {...task('apply', x[0]), p: U.data.papers[x[1]], k: x[2]};
  }

  // ---------------------------------------------------------------- answering
  async function check(){
    const R = U.R, t = curTask() || (R && R.sel === 'apply' ? R.apply : null), inp = $('lk-in');
    if (!t || !inp || U.busy || t.done) return;
    const v = full(t, inp.value);
    if (!inp.value.trim()){ fb(t, 'Type the LaTeX first.'); return }
    U.busy = true;
    let st;
    try { st = await U.ctx.check(v, t.target) } catch { st = 'reject' } finally { U.busy = false }
    if (t !== (curTask() || (R.sel === 'apply' ? R.apply : null))) return;   // the learner moved on meanwhile
    // an unfinished or unparsable input is not an answer yet: it does not use up the first try
    if (st === 'incomplete'){ fb(t, esc(L().diagnose(v, t.target, tools())), 'bad'); return }
    if (st === 'ambiguous'){ fb(t, 'The checker cannot confirm this way of writing it. Try the usual form.', 'bad'); return }
    t.tries++;
    const ok = st === 'accept';
    if (!t.recorded) record(t, ok);
    if (ok){
      t.done = true;
      fb(t, t.pasted ? 'Right. (Pasted, so this one does not count.)' : t.revealed ? 'Right. (The answer was shown, so this one does not count.)' : t.tries === 1 ? (t.hints >= 2 ? 'Right, with help.' : 'Right.') : 'Right now.', 'good');
      if (t.type === 'whole' || t.type === 'apply') inkWhole(t, v, true);
      $('ls-panel').classList.add('ok');
      clearTimeout(U.advT); U.advT = setTimeout(() => { $('ls-panel').classList.remove('ok'); advance() }, reduced() ? 250 : 700);
      progress();
    } else {
      fb(t, esc(L().diagnose(v, t.target, tools())), 'bad');
      if (t.type === 'whole' || t.type === 'apply') inkWhole(t, v, false);
      const c = chunkOf();
      // a failed diagnostic: teach it after all (the explanation opens; completion and repair follow)
      if (t.diagnostic && t.tries === 1 && c){ c.expl = true; c.tasks.splice(c.j + 1, 0, ...L().afterDiagnostic(c.unit, {met: R.met, avoid: R.avoid, seed: R.seed + 17}).map(x => ({...x, ...task(x.type, x.target), ...x}))); c.state = 'new';
        teachPanel(c, null); fb(t, esc(L().diagnose(v, t.target, tools())) + ' The explanation is open now; a few short exercises follow.', 'bad') }
    }
  }
  function tools(){ return {key: U.ctx.key, draws: s => !!kx(s), error: kerr} }
  function fb(t, html, cls){ t.fb = html ? `<span class="${cls || ''}">${html}</span>` : ''; const el = $('lk-fb'); if (el) el.innerHTML = t.fb }
  function choose(k){
    const t = curTask(); if (!t || t.type !== 'predict' || t.done) return;
    const ok = k === t.answer; t.tries++;
    if (!t.recorded) record(t, ok);
    if (ok){ t.done = true; taskPanel(chunkOf(), t); fb(t, 'Right.', 'good'); clearTimeout(U.advT); U.advT = setTimeout(advance, reduced() ? 250 : 700); progress() }
    else { t.wrong = [...(t.wrong || []), k]; taskPanel(chunkOf(), t); fb(t, 'Not that one. Look at what each brace holds.', 'bad') }
  }
  // the whole expression: after a check, the constructions that are right are inked in the drawing
  function inkWhole(t, v, all){
    const R = U.R; if (t.type !== 'whole') return;
    const a = R.anchor;
    $('ls-eq').querySelectorAll('.ok').forEach(x => x.classList.remove('ok'));
    if (all){ $('ls-eq').classList.add('done'); return }
    try {
      const I = S().build(v), key = (B, id, s) => { s = (s ?? S().frag(B, id)).trim(); return s ? (U.ctx.key(s) || 'raw:' + squash(s)) : 'empty' };
      const M = S().match(a.B, I, key);
      for (const c of R.chunks) for (const n of c.nodes) if (M.tS[n] === 2) for (const x of nodeEls(a, n)) x.classList.add('ok');
    } catch {}
  }
  function hint(){
    const R = U.R, t = curTask() || (R && R.sel === 'apply' ? R.apply : null); if (!t || t.done) return;
    t.hints++;
    let text;
    if (t.type === 'whole' || t.type === 'apply'){
      const UN = L().unitsOf(S().build(t.target)), names = [...UN.keys()].filter(u => L().UNITS[u]).map(u => L().UNITS[u].name.toLowerCase());
      t.hintedUnits = new Set([...(t.hintedUnits || []), ...(t.hints >= 2 ? UN.keys() : [])]);
      text = t.hints === 1 ? `It is made of: ${names.join(', ') || 'letters and symbols only'}.` : t.hints === 2 ? `Commands and symbols: ${[...new Set((t.target.match(/\\[a-zA-Z]+|[\^_]/g) || []))].map(x => `<code>${esc(x)}</code>`).join(' ')}` : `Answer: <code>${esc(t.target)}</code>`;
      if (t.hints >= 3) t.revealed = true;
    } else if (t.type === 'predict'){ text = 'Read the braces from left to right: each pair holds one argument or script.'; }
    else {
      const lv = Math.min(4, t.hints); text = esc(L().hint(t, lv)).replace(/^(Answer|Pattern): (.*)$/, (_, a, b) => `${a}: <code>${b}</code>`);
      if (lv >= 4) t.revealed = true;
    }
    if (t.revealed && !t.recorded) record(t, false);
    t.hintText = `<span class="k">hint ${Math.min(t.hints, t.type === 'whole' || t.type === 'apply' ? 3 : 4)}</span> ${text}`;
    const el = $('lk-hint'); if (el) el.innerHTML = t.hintText;
  }
  // evidence: once per task, at the first real check (or when the answer is revealed first)
  function record(t, ok){
    if (t.recorded) return; t.recorded = true;
    const R = U.R, res = {ok, firstTry: t.tries <= 1, hints: t.hints, revealed: t.revealed};
    let items, stage;
    if (t.pasted){
      // copying: a learning opportunity only (tutor.js never counts copy evidence as knowledge)
      const ids = t.type === 'whole' || t.type === 'apply' ? [...L().unitsOf(S().build(t.target)).keys()].filter(u => L().UNITS[u]).flatMap(L().unitSkills) : L().unitSkills(t.unit);
      Tu().record(U.M, ids.map(id => ({id, ev: 'copy', ok: true})), now(), {stage: 'worked', solved: ok, firstTry: false, hints: t.hints, ctx: 'pasted'});
      R.log.push({type: t.type, unit: t.unit || null, ev: 'copy', ok: false, hints: t.hints, at: now()}); U.ctx.save(); return;
    }
    if (t.type === 'whole' || t.type === 'apply'){
      const ev = t.type === 'whole' ? 'recall' : 'transfer';
      items = L().wholeEvidence(t.target, ev, res, t.hintedUnits);
      stage = t.type === 'whole' ? 'recall' : R.kind === 'review' ? 'review' : 'transfer';
    } else {
      items = L().evidence(t, res);
      stage = t.ev === 'recall' ? 'recall' : 'worked';
    }
    const out = Tu().record(U.M, items, now(), {stage, focus: t.unit ? L().UNITS[t.unit].skills[0] : null, solved: ok, firstTry: ok && res.firstTry && !t.revealed, hints: t.hints, ctx: t.type});
    remember(t.target);
    R.log.push({type: t.type, unit: t.unit || null, ev: t.ev || null, ok: ok && res.firstTry && !t.revealed, hints: t.hints, at: now()});
    t.result = out; U.ctx.save();
  }
  function outcomeText(c){
    const ts = (c.tasks || []).filter(t => t.recorded), rec = ts.filter(t => t.ev === 'recall');
    if (c.status === 'skipped') return 'Skipped: not counted.';
    if (c.outcome === 'whole') return 'Shown in the whole expression.';
    if (!ts.length) return 'Done.';
    const lastRec = rec[rec.length - 1];
    if (lastRec && lastRec.result && lastRec.result.every(x => x.ok) && lastRec.result.every(x => x.ev === 'recall' || x.ev === 'retention')) return rec.length === 1 && rec[0].diagnostic ? 'Shown on the first try.' : 'Written from memory on the first try.';
    return 'Done with some help: it will come back soon.';
  }

  // ---------------------------------------------------------------- moving on
  function advance(){
    const R = U.R; if (!R) return;
    if (R.sel === 'whole'){
      // the whole expression written: every construction not done yet was shown in it
      if (R.whole.done && R.whole.firstOk !== false) for (const c of R.chunks) if (c.status === 'todo'){ c.status = 'done'; c.outcome = 'whole' }
      R.sel = 'apply'; return paint(true);
    }
    if (R.sel === 'apply'){ R.phase = 'end'; return paint(true) }
    const c = chunkOf();
    if (c && c.status === 'todo'){ c.j++; if (c.j < c.tasks.length) return paint(true); c.status = 'done'; R.met.add(c.unit) }
    goNext();
  }
  function goNext(){
    const R = U.R, i = R.chunks.findIndex(c => c.status === 'todo');
    if (i >= 0) R.sel = i; else if (!R.whole.done && !R.whole.skipped) R.sel = 'whole'; else if (!(R.apply && (R.apply.done || R.apply.skipped))) R.sel = 'apply'; else R.phase = 'end';
    paint(true);
  }
  function select(k){
    const R = U.R; if (!R || R.phase === 'end' && k !== 'whole' && k !== 'apply' && typeof k !== 'number') return;
    if (R.phase === 'end') R.phase = 'chunks';
    clearTimeout(U.advT); R.sel = k; paint(true);
  }
  function skip(){
    const R = U.R; if (!R) return;
    if (R.sel === 'whole'){ R.whole.skipped = true; R.sel = 'apply'; return paint(true) }
    if (R.sel === 'apply'){ if (!R.apply) R.apply = pickApply(); R.apply.skipped = true; R.phase = 'end'; return paint(true) }
    const c = chunkOf(); if (!c) return;
    if (c.status === 'todo'){ c.status = 'skipped'; c.outcome = 'skipped' }
    goNext();
  }
  function know(){
    const c = chunkOf(); if (!c || c.status !== 'todo') return;
    const t = curTask(); if (t && t.diagnostic) return;
    const R = U.R, r = L().rng(R.seed + 3), ctx = {met: R.met, avoid: R.avoid, seed: R.seed + 5};
    const d = L().plan(c.unit, 'uncertain', ctx).map(x => ({...x, ...task(x.type, x.target), ...x}));
    c.tasks = [...(c.tasks || []).slice(0, c.j), ...d]; c.expl = false; c.state = 'uncertain';
    paint(true);
  }
  function more(){
    const R = U.R, c = chunkOf(); if (!c) return;
    const m = L().more(c.unit, {met: R.met, avoid: R.avoid, seed: R.seed + 29}); const t = {...m, ...task(m.type, m.target), ...m};
    if (!c.tasks) c.tasks = [];
    if (c.status === 'todo'){ const cur = curTask(); c.tasks.splice(cur && cur.done ? c.j + 1 : c.j + (cur ? 1 : 0), 0, t); if (cur && cur.done) c.j++ }
    else { c.tasks.push(t); c.j = c.tasks.length - 1; c.status = 'todo' }
    paint(true);
  }
  function toggleExpl(){
    const c = chunkOf(); if (!c) return;
    const t = curTask();
    if (t && t.ev === 'recall' && !t.showExpl){ t.showExpl = true; t.hints = Math.max(t.hints, 2); c.expl = true; return teachPanel(c, t) }
    c.expl = !c.expl; if (t) t.showExpl = c.expl && t.ev === 'recall' ? true : t.showExpl;
    teachPanel(c, t);
  }

  // ---------------------------------------------------------------- end of a lesson
  function summary(){
    const R = U.R; $('ls-panel').classList.add('solo'); $('ls-teach').innerHTML = '';
    const line = (name, txt) => `<li><b>${esc(name)}</b> <span>${esc(txt)}</span></li>`;
    const wt = t => !t ? 'Not reached.' : t.skipped && !t.done ? 'Skipped: not counted.' : t.done && t.tries === 1 && !t.revealed && t.hints < 2 ? 'Right on the first try.' : t.done ? (t.revealed ? 'Answer shown: not counted.' : 'Right after ' + t.tries + ' tries' + (t.hints >= 2 ? ', with hints.' : '.')) : 'Not finished.';
    let h = `<div class="lk-kind">${R.kind === 'review' ? 'review' : 'lesson'} complete</div><ul class="ls-sum">`;
    for (const c of R.chunks) h += line(L().UNITS[c.unit].name, c.status === 'known' ? 'already known' : outcomeText(c));
    h += line('Whole expression', wt(R.whole)) + line('Unfamiliar expression', wt(R.apply)) + '</ul>';
    // what comes back when (the memory model's schedule for this lesson's skills)
    const ids = new Set(R.chunks.flatMap(c => L().unitSkills(c.unit))), due = [];
    for (const id of ids){ const r = U.M.sk[id]; if (r && r.fs) due.push(r.fs.due) }
    if (due.length){ const d = Math.min(...due) - now(); h += `<p class="k">These constructions come back for review ${d < 864e5 ? 'later today' : 'in ' + Math.round(d / 864e5) + ' day' + (Math.round(d / 864e5) === 1 ? '' : 's')}. A construction counts as mastered only when it is written from memory and in an unfamiliar expression; skipped, shown and helped steps do not count.</p>` }
    const nx = L().nextLesson(U.M, now());
    U.next = nx;
    const nt = nx.kind === 'review' ? 'review' : nx.kind === 'practice' ? 'free practice' : nx.lesson.title;
    h += `<div class="lk-act"><button data-act="nextlesson" class="on">next: ${esc(nt)}<kbd>↵</kbd></button><button data-act="again">this lesson again, new expression</button><button class="linkbtn" data-act="map">lessons</button></div>`;
    $('ls-task').innerHTML = h;
    $('ls-task').querySelector('[data-act=nextlesson]').focus({preventScroll: true});
  }

  // ---------------------------------------------------------------- lesson list (the prerequisite graph)
  function toggleMap(force){
    const box = $('ls-map'), show = force != null ? force : box.hidden;
    box.hidden = !show; $('ls-mapb').setAttribute('aria-expanded', show);
    if (!show){ const i = $('lk-in'); if (i) i.focus(); return }
    const M = U.M, st = u => L().unitStatus(M, u), due = L().ORDER.filter(u => L().unitDue(M, u, now()));
    let h = '<div class="lm-h"><b>lessons</b><span class="sp"></span><button class="linkbtn" data-act="mapclose">close<kbd>esc</kbd></button></div><ol>';
    L().LESSONS.forEach((l, i) => {
      const ok = L().prereqsMet(M, l), miss = L().missingPrereqs(M, l).map(u => L().UNITS[u].name.toLowerCase());
      h += `<li><button data-lesson="${l.id}" ${ok ? '' : 'disabled'}>${i + 1}. ${esc(l.title)}</button> <span class="k">${l.units.map(u => `${esc(L().UNITS[u].name.toLowerCase())}: ${st(u)}`).join(' · ')}${ok ? '' : ' · needs ' + esc(miss.join(', '))}</span></li>`;
    });
    h += '</ol>';
    h += due.length ? `<p><button data-act="review">review now</button> <span class="k">due: ${due.map(u => esc(L().UNITS[u].name.toLowerCase())).join(', ')}</span></p>` : '<p class="k">No reviews due.</p>';
    const s = Tu().summary(M, now()), m = Tu().measures(M);
    h += `<p class="k">Unfamiliar expressions right on the first try: ${m.transfer.n ? m.transfer.firstTry + ' of ' + m.transfer.n : 'none yet'} · recalled a day or more later: ${m.delayed.n ? m.delayed.ok + ' of ' + m.delayed.n : 'none yet'}</p>`;
    box.innerHTML = h;
    const f = box.querySelector('button:not([disabled])'); if (f) f.focus();
  }

  // ---------------------------------------------------------------- events
  function onClick(e){
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.ask) return answerAsk(b.dataset.ask);
    if (b.dataset.chunk != null) return select(/^\d+$/.test(b.dataset.chunk) ? +b.dataset.chunk : b.dataset.chunk);
    if (b.dataset.opt != null) return choose(+b.dataset.opt);
    if (b.dataset.lesson){ toggleMap(false); return start({kind: 'lesson', lesson: L().lessonById(b.dataset.lesson), units: L().lessonById(b.dataset.lesson).units}, {fresh: true}) }
    if (b.classList.contains('lt-role')) return roleLight(b.dataset.role);
    const a = b.dataset.act;
    if (a === 'check') return check();
    if (a === 'hint') return hint();
    if (a === 'skip') return skip();
    if (a === 'know') return know();
    if (a === 'more') return more();
    if (a === 'expl') return toggleExpl();
    if (a === 'next') return goNext();
    if (a === 'nextlesson') return start(U.next || L().nextLesson(U.M, now()));
    if (a === 'again') return start({...U.R.pick}, {fresh: true});
    if (a === 'map') return toggleMap(true);
    if (a === 'mapclose') return toggleMap(false);
    if (a === 'review'){ toggleMap(false); const n = L().nextLesson(U.M, now()); return start(n) }
  }
  function onInput(e){
    const t = e.target;
    if (t.id === 'lk-in'){ fit(t); preview(); const k = curTask(); if (k && k.fb && /bad/.test(k.fb)){ k.fb = ''; const f = $('lk-fb'); if (f) f.innerHTML = '' } return }
    if (t.matches('.lt-ex input')){ const c = chunkOf(); if (!c) return; c.exv[+t.dataset.i] = t.value; t.size = Math.max(2, t.value.length + 1); exampleDraw(c); exHi(+t.dataset.i) }
  }
  function exHi(i){ document.querySelectorAll('.lt-exout [data-s]').forEach(x => x.classList.toggle('role', +x.dataset.s === i)) }
  function onFocus(e){
    const t = e.target;
    if (t.matches('.lt-ex input')){
      const c = chunkOf(); if (!c) return; const names = L().UNITS[c.unit].example.names, roles = L().UNITS[c.unit].roles;
      const role = Object.keys(roles).find(r => roles[r] === names[+t.dataset.i]);
      roleLight(role || null); exHi(+t.dataset.i);
    }
  }
  function onKey(e){
    if ($('lesson').hidden || !U.R && !$('ls-task').querySelector('[data-ask]')) return;
    if (e.repeat && e.key === 'Enter') return;
    if (!$('ls-map').hidden){ if (e.key === 'Escape'){ e.preventDefault(); toggleMap(false) } return }
    const inTask = e.target && e.target.id === 'lk-in';
    if (e.altKey && !e.ctrlKey && !e.metaKey){
      const k = e.code;
      const act = {KeyH: hint, KeyE: toggleExpl, KeyK: know, KeyM: more, KeyS: skip, KeyW: () => select('whole'), ArrowLeft: () => step(-1), ArrowRight: () => step(1)}[k];
      if (act && U.R){ e.preventDefault(); e.stopPropagation(); act() }
      return;
    }
    const ask = $('ls-task').querySelector('[data-ask]');
    if (ask && /^[12]$/.test(e.key)){ e.preventDefault(); return answerAsk(e.key === '1' ? 'new' : 'some') }
    if (!U.R) return;
    const t = curTask();
    if (t && t.type === 'predict' && /^[1-9]$/.test(e.key) && !e.target.matches('input,textarea')){ e.preventDefault(); return choose(+e.key - 1) }
    if (e.key === 'Enter' && !e.shiftKey){
      if (inTask){ e.preventDefault(); e.stopPropagation(); return check() }
      if (e.target.matches('.lt-ex input')){ e.preventDefault(); return }
      if (U.R.phase === 'end' && !e.target.matches('button')){ e.preventDefault(); return start(U.next || L().nextLesson(U.M, now())) }
      if (!t && chunkOf() && !e.target.matches('button')){ e.preventDefault(); return goNext() }
    }
  }
  // previous / next construction (pills in order, then the whole and the unfamiliar expression)
  function step(d){
    const R = U.R, keys = [...R.chunks.map((c, i) => i), 'whole', 'apply'], i = keys.indexOf(R.sel);
    select(keys[Math.max(0, Math.min(keys.length - 1, i + d))]);
  }

  root.LessonUI = {open, close, version: 'lesson-ui-1',
    // test hooks
    get R(){ return U.R }, get M(){ return U.M }, curTask, check, choose, hint, skip, know, more, select, toggleExpl, start, answerAsk, step, get data(){ return U.data }};
})(typeof window !== 'undefined' ? window : globalThis);
