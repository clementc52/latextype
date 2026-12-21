/* \LaTeX\text{type} — TikZ lesson screen (tikz-ui-1).
 *
 * The same instructional loop as the maths lessons (lessonui.js), for drawings:
 *   each construction of the lesson: explanation + an example whose named arguments can be changed (the drawing
 *   follows), then a guided build (explanation open: assisted), a repair (assisted) and a build from memory (recall);
 *   a construction the learner already has evidence for starts with a one-task check instead ("I know this" too);
 *   then a whole diagram (recall) and an unfamiliar diagram (transfer). Reviews come back when the shared memory
 *   model (tutor.js, FSRS) says they are due. Copying (paste), recognising and shown answers are never mastery; an
 *   engine failure or an answer the checker cannot read records nothing.
 * Evidence goes to the existing learner model (Tutor.record) under tikz:k:* skills, with track 'tikz' in its log.
 * Drawings: learn/render.js (TeX in a worker); checks: learn/validate.js; content: learn/tracks/tikz.js.
 * Keys: ctrl/⌘ ↵ check · alt+h hint · alt+e explanation · alt+k I know this · alt+s skip. ↵ alone is a new line.
 */
(function (root) {
  'use strict';
  const $ = id => document.getElementById(id);
  const C = () => root.TikzCur, Tu = () => root.Tutor, TS = () => root.TikzStruct, LR = () => root.LearnRender, LV = () => root.LearnValidate;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const code = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
  const now = () => Date.now();
  const PRAISE = ['Correct. Good job!', 'Correct. Well done!', 'Correct. Nice work!', 'Correct. Great job!', 'Correct. Excellent!', 'Correct. Keep it up!'];
  let praiseLast = -1;
  const praise = () => { let i = Math.floor(Math.random() * PRAISE.length); if (i === praiseLast) i = (i + 1) % PRAISE.length; praiseLast = i; return PRAISE[i] };
  const U = {ctx: null, M: null, S: null, built: false, pv: null, ex: null, advT: 0, busy: false};
  const ORDER_ST = ['new', 'learning', 'practising', 'mastered', 'retained'];

  // ---------------------------------------------------------------- learner state
  function stateOf(store){
    const L = root.LearnTracks.migrate(store);
    const S = L.tracks.tikz || (L.tracks.tikz = {v: 1, cur: null, seen: [], done: {}, n: 0});
    if (!S.seen) S.seen = []; if (!S.done) S.done = {}; if (!S.n) S.n = 0;
    return S;
  }
  const rec = id => U.M.sk[id];
  function unitStatus(u){ let w = 4; for (const id of C().UNITS[u].skills){ const st = Tu().statusOf(rec(id)); w = Math.min(w, ORDER_ST.indexOf(st)) } return ORDER_ST[w] }
  function unitState(u){ const st = unitStatus(u); if (st === 'mastered' || st === 'retained') return 'known'; return C().UNITS[u].skills.some(id => rec(id) && rec(id).n) ? 'uncertain' : 'new' }
  const practised = u => ['practising', 'mastered', 'retained'].includes(unitStatus(u));
  const prereqsMet = l => l.units.every(u => C().UNITS[u].pre.every(p => practised(p) || unitStatus(p) === 'learning'));
  function dueUnits(t = now()){ return C().ORDER.filter(u => C().UNITS[u].skills.some(id => rec(id) && rec(id).fs && rec(id).fs.due <= t)) }
  function nextLesson(){
    const due = dueUnits();
    if (due.length) return {kind: 'review', units: due.slice(0, 3), lesson: {id: 'tikz.review', title: 'Review', units: due.slice(0, 3)}};
    const l = C().LESSONS.find(x => x.units.some(u => unitState(u) !== 'known') && prereqsMet(x)) || C().LESSONS.find(x => x.units.some(u => unitState(u) !== 'known'));
    return l ? {kind: 'lesson', lesson: l, units: l.units} : {kind: 'practice', lesson: {id: 'tikz.practice', title: 'Unfamiliar diagrams', units: []}, units: []};
  }

  // ---------------------------------------------------------------- DOM
  function build(){
    if (U.built) return; U.built = true;
    const sec = $('tikzl');
    sec.innerHTML = `
<div class="ls-head"><div class="ls-tt"><span class="k" id="tz-num"></span><h2 id="tz-name"></h2><span class="k" id="tz-skills"></span></div>
 <span class="sp"></span><button class="linkbtn" id="tz-homeb">lessons</button></div>
<div class="ls-pills" id="tz-pills" role="group" aria-label="steps of this lesson"></div>
<div class="ls-panel" id="tz-panel"><div class="ls-teach" id="tz-teach"></div><div class="ls-task" id="tz-task"></div></div>
<div class="ls-keys k" id="tz-keys">ctrl ↵ check · ↵ new line · alt+h hint · alt+e explanation · alt+k I know this · alt+s skip</div>
<div class="ls-map" id="tz-home" hidden></div>`;
    $('tz-homeb').onclick = () => home();
    sec.addEventListener('click', onClick);
    sec.addEventListener('input', onInput);
    sec.addEventListener('paste', e => { if (e.target.id === 'tz-in'){ const t = curTask(); if (t) t.pasted = true } });
    sec.addEventListener('keydown', onKey);
    sec.addEventListener('pointerover', e => { const b = e.target.closest('[data-arg]'); if (b) argLight(b.dataset.arg) });
    sec.addEventListener('pointerout', e => { if (e.target.closest('[data-arg]')) argLight(null) });
    sec.addEventListener('focusin', e => { const b = e.target.closest('[data-arg]'); if (b) argLight(b.dataset.arg) });
  }
  function open(ctx){
    U.ctx = ctx; build(); U.M = Tu().model(ctx.store); U.S = stateOf(ctx.store);
    $('tikzl').hidden = false; document.body.classList.add('tikz-on');
    LR().get('tikz').initialize().catch(() => {});        // warm the engine while the learner reads
    if (U.S.cur && U.S.cur.phase !== 'end') return paint();
    home();
  }
  function close(){ clearTimeout(U.advT); if ($('tikzl')) $('tikzl').hidden = true; document.body.classList.remove('tikz-on'); if (U.pv) U.pv.cancel(); if (U.ex) U.ex.cancel() }
  const save = () => U.ctx.save();

  // ---------------------------------------------------------------- track home
  function home(){
    const sec = $('tikzl'); sec.classList.add('homemode');
    const nx = nextLesson(), due = dueUnits(), T = root.LearnTracks.get('tikz');
    $('tz-num').textContent = 'TikZ graphics'; $('tz-name').textContent = 'Lessons'; $('tz-skills').textContent = '';
    const word = {new: 'new', learning: 'learning', practising: 'practising', mastered: 'mastered', retained: 'retained'};
    const rows = T.stages.map(st => `<div class="lm-st"><h3>${esc(st.name)}</h3><p>${esc(st.can)}</p><ol>${C().LESSONS.filter(l => l.stage === st.n).map(l => {
      const s = l.units.map(unitStatus).sort((a, b) => ORDER_ST.indexOf(a) - ORDER_ST.indexOf(b))[0];
      return `<li><button data-lesson="${l.id}" class="${prereqsMet(l) ? '' : 'lk'}">${esc(l.title)}</button><span class="k">${word[s]}${prereqsMet(l) ? '' : ' · first: ' + esc(l.units.flatMap(u => C().UNITS[u].pre).filter(p => !practised(p)).map(p => C().UNITS[p].name.toLowerCase()).join(', '))}</span></li>` }).join('')}</ol></div>`).join('');
    $('tz-home').innerHTML = `<div class="lm-do"><button class="on" data-go="next">${nx.kind === 'review' ? 'review due' : 'continue'}: ${esc(nx.lesson.title)}</button>${due.length && nx.kind !== 'review' ? `<button data-go="review">review due (${due.length})</button>` : ''}${C().ORDER.some(practised) ? '<button data-go="practice">unfamiliar diagram</button>' : ''}</div>${rows}`;
    $('tz-home').hidden = false;
    const b = $('tz-home').querySelector('button'); if (b) b.focus({preventScroll: true});
  }

  // ---------------------------------------------------------------- a lesson run (serializable, kept in store.learn)
  function mkTask(type, unit, o){ return {type, unit, target: o.target, say: o.say, need: o.need || [], forbid: o.forbid || [], skills: o.skills || (unit ? C().UNITS[unit].skills : []),
    ev: o.ev, start: o.start != null ? o.start : null, units: o.units || (unit ? [unit] : []), id: o.id || null, tries: 0, hints: 0, revealed: false, pasted: false, done: false, recorded: false, input: null, explOpen: false} }
  function gen(u, kind, R){
    const U0 = C().UNITS[u], r = C().rng((R.seed * 31 + R.k++ * 7919) >>> 0);
    for (let i = 0; i < 12; i++){ const g = U0.gen(r); if (!U.S.seen.includes(g.target.replace(/\s+/g, '')) || i === 11){ U.S.seen = [...U.S.seen, g.target.replace(/\s+/g, '')].slice(-400); return {...g, need: [...(U0.need || []), ...(g.need || [])], skills: g.skills ? [...new Set([...g.skills, ...U0.skills.filter(s => s === 'tikz:k:picture')])] : U0.skills} } }
  }
  const scaffold = u => u === 'lines' ? '' : '\\begin{tikzpicture}\n  \n\\end{tikzpicture}';
  function plan(u, state, R){
    const U0 = C().UNITS[u];
    if (state === 'known') return [];
    if (state === 'uncertain' || R.kind === 'review') return [mkTask('diag', u, {...gen(u, 'recall', R), ev: 'recall', start: scaffold(u)})];
    const rp = U0.repair[(R.seed + R.k++) % U0.repair.length];
    return [mkTask('build', u, {...gen(u, 'guided', R), ev: 'assisted', start: '\\begin{tikzpicture}\n  \n\\end{tikzpicture}'}),
      mkTask('repair', u, {target: rp.target, say: rp.why, ev: 'assisted', start: rp.bad, need: U0.need}),
      mkTask('build', u, {...gen(u, 'recall', R), ev: 'recall', start: scaffold(u)})];
  }
  function metUnits(){ return C().ORDER.filter(u => C().UNITS[u].skills.some(id => rec(id) && rec(id).n)) }
  function start(pick){
    clearTimeout(U.advT);
    const R = {kind: pick.kind, lesson: pick.lesson, seed: (now() & 0xffffff) + 1 + (U.S.n++), k: 0, units: [], sel: 0, phase: 'units', whole: null, apply: null, t0: now()};
    for (const u of pick.units){
      let st = unitState(u); if (pick.kind === 'review') st = 'uncertain';
      R.units.push({unit: u, state: st, status: st === 'known' ? 'known' : 'todo', tasks: plan(u, st, R), j: 0, expl: st === 'new'});
    }
    const met = new Set([...metUnits(), ...pick.units]);
    if (pick.kind === 'lesson'){
      const W = (C().WHOLE[pick.units[0]] || []).filter(d => d.units.every(u => met.has(u)));
      const w = W.find(d => !U.S.seen.includes('d:' + d.id)) || W[0];
      if (w) R.whole = mkTask('whole', null, {target: w.src, say: w.say, ev: 'recall', units: w.units, skills: C().skillsOfUnits(w.units), id: w.id, start: scaffold(pick.units[0] === 'lines' ? 'lines' : 'x')});
    }
    const A = C().DIAGRAMS.filter(d => d.units.every(u => met.has(u)) && (pick.kind !== 'lesson' || d.units.some(u => pick.units.includes(u))) && (!R.whole || d.id !== R.whole.id));
    const a = A.find(d => !U.S.seen.includes('d:' + d.id)) || A[Math.floor(Math.random() * A.length)];
    if (a) R.apply = mkTask('apply', null, {target: a.src, say: a.say, ev: 'transfer', units: a.units, skills: C().skillsOfUnits(a.units), id: a.id, start: '\\begin{tikzpicture}\n  \n\\end{tikzpicture}'});
    const first = R.units.findIndex(c => c.status === 'todo');
    if (first < 0){ R.phase = R.whole ? 'whole' : 'apply'; R.sel = R.phase } else R.sel = first;
    U.S.cur = R; save(); paint();
  }
  const R = () => U.S.cur;
  function curTask(){ const r = R(); if (!r) return null; if (r.sel === 'whole') return r.whole; if (r.sel === 'apply') return r.apply; const c = r.units[r.sel]; return c ? c.tasks[c.j] || null : null }
  const curUnit = () => { const r = R(); return r && typeof r.sel === 'number' ? r.units[r.sel] : null };

  // ---------------------------------------------------------------- drawing helpers
  // a light grid behind targets (and behind the learner's preview, the same box) so coordinates can be read off
  function boxOf(src){
    try { const G = TS().geometry(TS().parse(src)), xs = [], ys = [];
      for (const s of G.segs){ xs.push(s.a[0], s.b[0]); ys.push(s.a[1], s.b[1]) }
      for (const c of G.circles){ xs.push(c.c[0] - c.r, c.c[0] + c.r); ys.push(c.c[1] - c.r, c.c[1] + c.r) }
      for (const e of G.ellipses){ xs.push(e.c[0] - e.rx, e.c[0] + e.rx); ys.push(e.c[1] - e.ry, e.c[1] + e.ry) }
      for (const f of G.fills) if (f.pts) for (const p of f.pts){ xs.push(p[0]); ys.push(p[1]) } else { const rx = f.r || f.rx, ry = f.r || f.ry; xs.push(f.c[0] - rx, f.c[0] + rx); ys.push(f.c[1] - ry, f.c[1] + ry) }
      for (const g of G.grids){ xs.push(g.a[0], g.b[0]); ys.push(g.a[1], g.b[1]) }
      for (const n of G.nodes){ xs.push(n.at[0]); ys.push(n.at[1]) }
      if (!xs.length) return [-1, -1, 3, 2];
      return [Math.floor(Math.min(...xs, 0)), Math.floor(Math.min(...ys, 0)), Math.ceil(Math.max(...xs, 1)), Math.ceil(Math.max(...ys, 1))];
    } catch { return [-1, -1, 3, 2] }
  }
  const GRID = b => `\\draw[help lines, gray!40] (${b[0]},${b[1]}) grid (${b[2]},${b[3]});\\fill[gray!70] (0,0) circle (0.03);`;
  // insert the grid right after \begin{tikzpicture}[…] on the same line (the learner's line numbers do not move)
  function withGrid(src, box){ return String(src).replace(/(\\begin\s*\{tikzpicture\}(\s*\[[^\]]*\])?)/, `$1${GRID(box)}`) }
  function bigger(svg, k = 1.8){ return svg.replace(/<svg([^>]*?)width="([\d.]+)pt" height="([\d.]+)pt"/, (m, a, w, h) => `<svg${a}width="${(+w * k).toFixed(1)}pt" height="${(+h * k).toFixed(1)}pt"`) }
  async function drawInto(el, src, box){
    el.innerHTML = '<span class="k">drawing…</span>';
    const r = await LR().render('tikz', {source: box ? withGrid(src, box) : src, documentMode: 'picture', outputFormat: 'svg'});
    if (r.status === 'success') el.innerHTML = bigger(r.output);
    else el.innerHTML = `<span class="k">${r.status === 'infrastructure-error' ? 'the drawing engine could not start: ' + esc((r.diagnostics[0] || {}).message || '') + ' <button class="linkbtn" data-act="retry">try again</button>' : 'could not draw this'}</span>`;
    return r;
  }

  // ---------------------------------------------------------------- paint
  function head(){
    const r = R(), l = r.lesson, i = C().LESSONS.findIndex(x => x.id === l.id);
    $('tz-num').textContent = r.kind === 'lesson' ? `TikZ · lesson ${i + 1}` : r.kind === 'review' ? 'TikZ · review' : 'TikZ · practice';
    $('tz-name').textContent = l.title;
    $('tz-skills').textContent = r.units.map(c => C().UNITS[c.unit].name.toLowerCase()).join(' · ');
    const pill = (sel, label, st) => `<button class="pill${r.sel === sel ? ' on' : ''}" data-sel="${sel}" aria-pressed="${r.sel === sel}">${esc(label)} <span class="k">${st}</span></button>`;
    $('tz-pills').innerHTML = r.units.map((c, k) => pill(k, C().UNITS[c.unit].name, c.status === 'todo' ? '' : c.status)).join('')
      + (r.whole ? pill('whole', 'whole diagram', r.whole.done ? 'done' : '') : '') + (r.apply ? pill('apply', 'unfamiliar diagram', r.apply.done ? 'done' : '') : '');
  }
  function paint(){
    const r = R(); if (!r){ return home() }
    $('tikzl').classList.remove('homemode'); $('tz-home').hidden = true;
    if (r.phase === 'end') return summary();
    head(); teach(); task();
  }
  function teach(){
    const c = curUnit(), t = curTask();
    const el = $('tz-teach');
    if (!c){ el.innerHTML = `<p class="k">${R().sel === 'apply' ? 'A diagram you have not seen. It uses only what you have learned.' : 'All of this lesson together.'}</p>`; $('tz-panel').classList.add('solo'); return }
    $('tz-panel').classList.remove('solo');
    const U0 = C().UNITS[c.unit];
    const hide = t && (t.ev === 'recall') && !t.explOpen;
    if (hide){ el.innerHTML = `<div class="lk-kind">${esc(U0.name)}</div><p class="k">From memory: the explanation is hidden. <button class="linkbtn" data-act="expl">show it (alt+e)</button> (then it counts as practice with help)</p>`; return }
    el.innerHTML = `<div class="lk-kind">${esc(U0.name)}</div>${U0.explain.map(x => `<p>${code(x)}</p>`).join('')}<p class="k">pattern: <code>${esc(U0.syntax)}</code></p>
      <div class="tz-ex"><div class="tz-exsrc" id="tz-exsrc"></div><div class="tz-ctl" id="tz-ctl"></div><div class="tz-paper" id="tz-exout" aria-live="polite"></div></div>`;
    exampleInit(c);
  }
  // ---------------------------------------------------------------- the editable example
  function exampleInit(c){
    const ex = C().UNITS[c.unit].example; c.args = c.args || ex.params.map(p => p.v);
    $('tz-ctl').innerHTML = ex.params.map((p, i) => `<label data-arg="${i}"><span>${esc(p.name)}</span>${p.type === 'number'
      ? `<input type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${c.args[i]}" data-p="${i}" aria-label="${esc(p.name)}"><output>${c.args[i]}</output>`
      : `<select data-p="${i}" aria-label="${esc(p.name)}">${p.options.map(o => `<option${String(o) === String(c.args[i]) ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`}</label>`).join('');
    U.ex = U.ex || LR().Preview('tikz', {delay: 60, onResult: (res, {lastGood}) => { const out = $('tz-exout'); if (!out) return; out.innerHTML = res.status === 'success' ? bigger(res.output) : lastGood ? bigger(lastGood.output) : '<span class="k">…</span>'; out.classList.toggle('bad', res.status !== 'success') }});
    exampleDraw(c, true);
  }
  function exSource(c){ const ex = C().UNITS[c.unit].example; return ex.tpl.replace(/#(\d)/g, (m, i) => { const v = String(c.args[+i]); return ex.params[+i].type === 'choice' && v === 'solid' ? '' : v }).replace(/\[\s*,\s*/g, '[').replace(/,\s*,/g, ',').replace(/,\s*\]/g, ']').replace(/\[\s*-?\s*\]/g, '').replace(/\\draw\[-\]/, '\\draw') }
  function exampleDraw(c, now0){
    const ex = C().UNITS[c.unit].example;
    let i = 0;
    $('tz-exsrc').innerHTML = esc(ex.tpl).replace(/#(\d)/g, (m, k) => `<span class="tz-arg" data-arg="${k}" title="${esc(ex.params[+k].name)}">${esc(String(c.args[+k]))}</span>`).replace(/\n/g, '<br>');
    U.ex.request({source: withGrid(exSource(c), [-1, -2, 4, 3]), documentMode: 'picture', outputFormat: 'svg'}, now0);
  }
  function argLight(i){ for (const el of document.querySelectorAll('#tikzl [data-arg]')) el.classList.toggle('lit', i != null && el.dataset.arg === String(i)) }

  // ---------------------------------------------------------------- the task
  const KIND = {build: t => t.ev === 'recall' ? 'from memory' : 'build it', repair: () => 'fix it', diag: () => 'show what you know', whole: () => 'whole diagram', apply: () => 'unfamiliar diagram'};
  function task(){
    const t = curTask(), el = $('tz-task');
    if (!t){ el.innerHTML = ''; return }
    if (t.input == null) t.input = t.start != null ? t.start : '';
    const prompt = t.type === 'repair' ? `This source should draw the picture below but does not. Fix it.` : t.type === 'apply' ? `Draw this. It is new to you, but it only uses what you have learned.` : `Draw this.`;
    el.innerHTML = `<div class="lk-kind">${KIND[t.type](t)}</div>
      <p class="lk-say">${prompt}${t.type === 'repair' ? '' : ` <span class="k">${code(t.say)}</span>`}</p>
      <div class="tz-paper" id="tz-target" aria-label="target drawing"></div>
      <textarea id="tz-in" rows="5" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="your TikZ source (ctrl+enter to check)">${esc(t.input)}</textarea>
      <div class="tz-pvrow"><span class="k">your drawing</span><div class="tz-paper small" id="tz-pv" aria-live="polite"></div><span class="k" id="tz-pvmsg"></span></div>
      <div class="lk-hint" id="tz-hint">${hintText(t)}</div>
      <div class="lk-fb" id="tz-fb" role="status">${t.fb || ''}</div>
      <div class="lk-act"><button class="on" data-act="check">check <kbd>ctrl ↵</kbd></button><button data-act="hint">hint <kbd>alt h</kbd></button>${t.type === 'build' && t.ev === 'assisted' && curUnit() && curUnit().j === 0 ? '<button data-act="know">I know this <kbd>alt k</kbd></button>' : ''}<span class="sp"></span>${t.done ? '<button data-act="next" class="on">next ↵</button>' : ''}<button class="linkbtn" data-act="skip">skip</button></div>`;
    drawInto($('tz-target'), t.target, boxOf(t.target));
    U.pv = U.pv || LR().Preview('tikz', {delay: 300, onResult: previewShow, onBusy: b => { const m = $('tz-pvmsg'); if (m && b) m.textContent = 'drawing…' }});
    preview();
    const ta = $('tz-in'); ta.focus({preventScroll: true}); const p = t.type === 'repair' ? ta.value.length : Math.max(0, ta.value.indexOf('\n  \n') + 3); ta.setSelectionRange(p, p);
  }
  function preview(){
    const t = curTask(); if (!t) return;
    const v = t.input || '';
    if (!v.trim()){ $('tz-pv').innerHTML = ''; $('tz-pvmsg').textContent = ''; U.pv.cancel(); return }
    const P = TS().parse(v);
    if (P.incomplete){ $('tz-pvmsg').textContent = P.errors[0] ? P.errors[0].msg : 'not finished'; $('tz-pv').classList.add('bad'); U.pv.cancel(); return }
    U.pv.request({source: withGrid(v, boxOf(t.target)), documentMode: 'picture', outputFormat: 'svg'});
  }
  function previewShow(res, {lastGood}){
    const out = $('tz-pv'), msg = $('tz-pvmsg'); if (!out) return;
    if (res.status === 'success'){ out.innerHTML = bigger(res.output, 1); out.classList.remove('bad'); msg.textContent = '' }
    else { if (lastGood) out.innerHTML = bigger(lastGood.output, 1); out.classList.add('bad'); msg.innerHTML = diagText(res) }
  }
  // the first actionable error, in plain words, with the learner's line when TeX gave one
  const EXPLAIN = [[/Undefined control sequence/, 'a command name is misspelled or does not exist here'], [/Giving up on this path|Did you forget a semicolon/, 'a path is not finished: check the ; and the -- between points'],
    [/Cannot parse this coordinate/, 'a coordinate is written wrongly: (x,y) with a comma'], [/Missing \$ inserted/, 'maths used outside $ … $, or a $ not closed'], [/Package pgfkeys Error: I do not know the key/, 'an option name is not known (check its spelling)'],
    [/Runaway argument|File ended while scanning/, 'a brace { or [ is not closed'], [/Extra \}/, 'there is a } without its {'], [/Emergency stop/, 'the picture is not finished']];
  function diagText(res){
    const d = (res.diagnostics || [])[0]; if (!d) return esc(res.status);
    const ex = (EXPLAIN.find(([re]) => re.test(d.message)) || [])[1];
    return `${d.line ? `line ${d.line}: ` : ''}${esc(ex || d.message)}${ex ? ` <span class="k">(${esc(d.message.slice(0, 80))})</span>` : ''}`;
  }
  function hintText(t){
    const U0 = t.unit ? C().UNITS[t.unit] : null;
    const h = [];
    if (t.hints >= 1) h.push(U0 ? `Use ${esc(U0.syntax.split('   ')[0])}` : `Use: ${t.units.map(u => esc(C().UNITS[u].name.toLowerCase())).join(', ')}.`);
    if (t.hints >= 2) h.push(U0 ? `Pattern: <code>${esc(U0.syntax)}</code>` : 'Draw one element per path; finish each with ;');
    if (t.revealed) h.push(`Answer:<pre class="tz-ans">${esc(t.target)}</pre><span class="k">shown answers do not count: this comes back later</span>`);
    return h.map(x => `<div>${x}</div>`).join('');
  }

  // ---------------------------------------------------------------- checking and evidence
  function evidenceOf(t, ok){
    let ev = t.ev;
    if (t.pasted) ev = 'copy';
    else if (t.hints >= 2 || (t.ev !== 'assisted' && t.explOpen)) ev = 'assisted';     // help touched it
    return t.skills.map(id => ({id, ev, ok: ok && !t.revealed}));
  }
  function record(t, ok){
    if (t.recorded) return; t.recorded = true;
    Tu().record(U.M, evidenceOf(t, ok), now(), {track: 'tikz', stage: t.ev === 'transfer' ? 'transfer' : t.ev === 'recall' ? 'recall' : 'worked', focus: t.skills[0], solved: ok, firstTry: ok && t.tries === 1 && !t.hints, hints: t.hints, ctx: 'tikz-' + t.type, chars: (t.input || '').length});
  }
  async function check(){
    const t = curTask(); if (!t || U.busy) return;
    if (t.done){ return advance() }
    U.busy = true; const fb = $('tz-fb'); fb.innerHTML = '<span class="k">checking…</span>';
    let res;
    try { res = await LV().validate('tikz', t, t.input || '') } finally { U.busy = false }
    if (curTask() !== t) return;
    if (res.status === 'correct' || res.status === 'incorrect') t.tries++;
    if (res.status === 'correct'){
      record(t, true); t.done = true;
      t.fb = `<span class="good">${t.pasted ? 'Correct, but pasted answers do not count toward your progress.' : t.revealed ? 'Correct. The answer was shown, so this one does not count yet: it will come back.' : t.tries === 1 ? praise() : 'Correct this time. Good job!'}</span>`;
      fb.innerHTML = t.fb; save(); progress(); clearTimeout(U.advT); U.advT = setTimeout(advance, 1100); return;
    }
    if (res.status === 'incorrect'){
      record(t, false); save();
      const why = res.unmetRequirements || [];
      const draw = why.filter(w => w.kind !== 'construction' && w.kind !== 'compile'), cons = why.filter(w => w.kind === 'construction');
      const lines = [];
      if (why.some(w => w.kind === 'compile')) lines.push(`It does not compile: ${diagText(res.render || res)}`);
      for (const w of draw.slice(0, 4)) lines.push(w.kind === 'missing' ? `Missing: ${esc(w.what)}.` : w.kind === 'extra' ? `Not in the picture: ${esc(w.what)}.` : `${esc(w.what)} should be ${esc(w.want.join(', '))}.`);
      if (res.drawingOk && cons.length) lines.push(`The drawing is right, but this exercise is about the construction: ${esc(cons.map(c => c.what).join('; '))}.`);
      else for (const c of cons) lines.push(esc(c.what[0].toUpperCase() + c.what.slice(1)) + '.');
      t.fb = `<span class="bad">Not yet.</span> ${lines.map(x => `<div>${x}</div>`).join('')}`; fb.innerHTML = t.fb; return;
    }
    const msg = (res.diagnostics || [])[0];
    t.fb = res.status === 'incomplete' ? `<span class="k">Not finished yet${msg ? ': ' + esc(msg.message) : ''}.</span>`
      : res.status === 'infrastructure' ? `<span class="k">The drawing engine did not answer, so nothing was counted. <button class="linkbtn" data-act="check">try again</button></span>`
      : `<span class="k">${esc(msg ? msg.message : 'This could not be checked.')} Nothing was counted.</span>`;
    fb.innerHTML = t.fb;
  }
  function progress(){ head() }
  function advance(){
    clearTimeout(U.advT);
    const r = R(); if (!r) return;
    if (typeof r.sel === 'number'){
      const c = r.units[r.sel], t = c.tasks[c.j];
      if (t && !t.done && !t.skipped) return;
      if (t && t.type === 'diag'){
        if (t.done && t.tries === 1 && !t.hints && !t.revealed && !t.explOpen){ c.status = 'known'; c.outcome = 'known' }
        else if (c.tasks.length === 1){ const kind = r.kind; r.kind = 'lesson'; c.tasks.push(...plan(c.unit, 'new', r)); r.kind = kind; c.expl = true }
      }
      if (c.status !== 'known'){ c.j++; if (c.j >= c.tasks.length) c.status = c.tasks.some(x => x.skipped && !x.done) ? 'skipped' : 'done' }
      if (c.status !== 'todo'){
        const nx = r.units.findIndex(x => x.status === 'todo');
        if (nx >= 0) r.sel = nx; else if (r.whole && !r.whole.done) r.sel = 'whole'; else if (r.apply && !r.apply.done) r.sel = 'apply'; else r.phase = 'end';
      }
    } else if (r.sel === 'whole'){ if (r.apply && !r.apply.done) r.sel = 'apply'; else r.phase = 'end' }
    else r.phase = 'end';
    if (r.phase === 'end'){ r.lessonDone = now(); if (r.kind === 'lesson') U.S.done[r.lesson.id] = now(); for (const x of [r.whole, r.apply]) if (x && x.id) U.S.seen = [...U.S.seen, 'd:' + x.id].slice(-400) }
    save(); paint();
  }
  function summary(){
    const r = R();
    $('tz-pills').innerHTML = ''; $('tz-teach').innerHTML = ''; $('tz-panel').classList.add('solo');
    const nx = nextLesson();
    $('tz-task').innerHTML = `<p class="ls-done">Well done!</p><p class="ls-next">Proceed to the next lesson: ${esc(nx.lesson.title)}</p>
      <div class="lk-act"><button class="on" data-act="nextlesson">next <kbd>↵</kbd></button><button data-act="again">this lesson again, new drawings</button><button class="linkbtn" data-act="home">lessons</button></div>`;
    $('tz-task').querySelector('[data-act=nextlesson]').focus({preventScroll: true});
  }

  // ---------------------------------------------------------------- events
  function onInput(e){
    if (e.target.id === 'tz-in'){ const t = curTask(); if (!t) return; t.input = e.target.value; if (!t.done){ t.fb = ''; $('tz-fb').innerHTML = '' } preview(); clearTimeout(U.saveT); U.saveT = setTimeout(save, 600); return }
    const p = e.target.dataset && e.target.dataset.p; if (p != null){ const c = curUnit(); if (!c) return; const prm = C().UNITS[c.unit].example.params[+p];
      c.args[+p] = prm.type === 'number' ? +e.target.value : e.target.value; const o = e.target.parentNode.querySelector('output'); if (o) o.textContent = e.target.value; exampleDraw(c, false); argLight(p) }
  }
  function onClick(e){
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.lesson){ const l = C().LESSONS.find(x => x.id === b.dataset.lesson); return start({kind: 'lesson', lesson: l, units: l.units}) }
    if (b.dataset.go){ if (b.dataset.go === 'next') return start(nextLesson()); if (b.dataset.go === 'review'){ const d = dueUnits(); return start({kind: 'review', lesson: {id: 'tikz.review', title: 'Review', units: d.slice(0, 3)}, units: d.slice(0, 3)}) }
      return start({kind: 'practice', lesson: {id: 'tikz.practice', title: 'Unfamiliar diagram', units: []}, units: []}) }
    if (b.dataset.sel != null){ const r = R(); const v = b.dataset.sel; r.sel = /^\d+$/.test(v) ? +v : v; save(); return paint() }
    const a = b.dataset.act;
    if (a === 'check') return check();
    if (a === 'hint') return hint();
    if (a === 'skip') return skip();
    if (a === 'know') return know();
    if (a === 'expl') return expl();
    if (a === 'next') return advance();
    if (a === 'retry'){ LR().get('tikz').dispose(); return paint() }
    if (a === 'nextlesson') return start(nextLesson());
    if (a === 'again'){ const r = R(); return start({kind: r.kind === 'lesson' ? 'lesson' : r.kind, lesson: r.lesson, units: r.lesson.units}) }
    if (a === 'home'){ U.S.cur = null; save(); return home() }
  }
  function hint(){ const t = curTask(); if (!t || t.done) return; if (t.hints >= 2){ t.revealed = true } else t.hints++; $('tz-hint').innerHTML = hintText(t); save() }
  function skip(){ const t = curTask(); if (!t) return; t.skipped = true; t.done = false; const r = R();
    if (typeof r.sel === 'number'){ const c = r.units[r.sel]; c.j = c.tasks.length - 1; c.status = 'skipped'; c.tasks[c.j].skipped = true }
    else if (r.sel === 'whole') r.whole.done = true; else if (r.sel === 'apply') r.apply.done = true;
    advance() }
  function know(){ const c = curUnit(); if (!c) return; c.tasks = [mkTask('diag', c.unit, {...gen(c.unit, 'recall', R()), ev: 'recall', start: scaffold(c.unit)})]; c.j = 0; c.expl = false; save(); paint() }
  function expl(){ const t = curTask(); if (!t) return; t.explOpen = true; save(); teach() }
  function onKey(e){
    if (root.Tours && root.Tours.active()) return;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)){ e.preventDefault(); return check() }
    if (e.key === 'Enter' && !e.shiftKey && e.target.id !== 'tz-in'){ const t = curTask(); if (R() && R().phase === 'end' && e.target.dataset.act !== 'again' && e.target.dataset.act !== 'home'){ e.preventDefault(); return start(nextLesson()) } if (t && t.done){ e.preventDefault(); return advance() } }
    if (!e.altKey) return;
    const k = {KeyH: hint, KeyE: expl, KeyK: know, KeyS: skip}[e.code]; if (k){ e.preventDefault(); k() }
  }
  root.TikzUI = {open, close, version: 'tikz-ui-1', _U: U, curTask, nextLesson, unitStatus, check, start, home};
})(window);
