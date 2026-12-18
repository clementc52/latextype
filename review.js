/* \LaTeX\text{type} — interactive answer review (review-1).
 *
 * Every reviewed expression shows its LaTeX source as tokens. Clicking a token (or Enter on it) opens a small popover,
 * anchored to the token, that draws the mathematical fragment the token belongs to: a command with its arguments, a
 * group's contents, a scripted atom, a \left … \right group, an environment. ArrowUp (or clicking the same token again)
 * widens to the enclosing structure, ArrowDown narrows back; ArrowLeft/Right, Home and End move between tokens and the
 * popover follows. Escape or a click outside closes it. The fragment's source tokens and its place in the drawn
 * equation are highlighted while it is open. The popover holds the drawing only.
 */
(function (root) {
  'use strict';
  const S = () => root.TexStruct, K = () => root.katex;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const drawCache = new Map();
  function draw(src){
    if (drawCache.has(src)) return drawCache.get(src);
    let h = null;
    try { h = K().renderToString(src, {displayMode: true, throwOnError: true, strict: 'ignore', output: 'html'}) } catch { h = null }
    if (drawCache.size > 4000) drawCache.clear();
    drawCache.set(src, h); return h;
  }
  // the drawn base of a scripted atom (KaTeX marks only the whole atom): everything beside its scripts
  function baseEls(E){
    // the atom's own layout box: the first element with more than one child (scripts nested deeper are not its own)
    const kids = X => [...X.children].filter(c => !c.classList.contains('mspace'));     // spacing KaTeX puts beside it
    let X = E; while (kids(X).length === 1 && !X.classList.contains('op-limits')) X = kids(X)[0];
    const sup = kids(X).find(c => c.classList.contains('msupsub'));
    if (sup) return kids(X).filter(x => x !== sup);
    const lim = X.classList.contains('op-limits') ? X : null;
    if (lim) return [...lim.querySelectorAll('.vlist > span')].filter(x => !x.querySelector('.sizing') && x.textContent.trim());
    return [E];
  }
  // source as focusable tokens; whitespace kept as plain text so the line reads exactly as the source
  function sourceHTML(src, B){
    let out = '', at = 0;
    B.toks.forEach((t, i) => {
      if (t.s > at) out += esc(src.slice(at, t.s));
      out += `<span class="tk" data-t="${i}" tabindex="${i === 0 ? 0 : -1}">${esc(src.slice(t.s, t.e))}</span>`;
      at = t.e;
    });
    return out + esc(src.slice(at));
  }
  // nearest node, from n upward, that draws on its own and draws something
  function climb(B, n, from){
    for (let id = n; id >= 0; id = B.N[id].par){
      if (!S().drawable(B, id)) continue;
      const f = S().frag(B, id).trim();
      if (from != null && f === from) continue;
      if (draw(f)) return id;
    }
    return -1;
  }

  function attach(list, opts = {}){
    const pop = opts.pop || document.getElementById('rv-pop');
    let cur = null;             // {li, B, A, tok, stack: [node ids]}
    const builds = new WeakMap();
    function model(li){
      let m = builds.get(li);
      if (!m){ const src = li.dataset.src; m = {src, B: S().build(src), A: null, mapped: null}; builds.set(li, m) }
      return m;
    }
    // the drawn equation gets \htmlData markers once, the first time a piece of it is shown, and only if the marked
    // drawing is identical to the plain one (else no highlight in the drawing, the popover still works)
    function mapEq(li, m){
      if (m.mapped !== null) return m.mapped;
      m.mapped = false;
      const eq = li.querySelector('.rv-eq'); if (!eq || !root.TexMap) return false;
      try {
        m.A = root.TexMap.annotate(m.src, opts.dotsAs);
        const ghost = document.createElement('div'); ghost.className = eq.className; ghost.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
        eq.parentNode.appendChild(ghost);
        K().render(m.A.src, ghost, {throwOnError: true, strict: 'ignore', trust: c => c.command === '\\htmlData'});
        const same = !opts.sig || opts.sameSig(opts.sig(ghost), opts.sig(eq));
        if (same){ eq.innerHTML = ghost.innerHTML; m.mapped = true }
        ghost.remove();
      } catch { m.mapped = false }
      return m.mapped;
    }
    function clear(){
      if (!cur) return;
      cur.li.querySelectorAll('.tk.on,.tk.at').forEach(x => x.classList.remove('on', 'at'));
      cur.li.querySelectorAll('.rv-eq .lk').forEach(x => x.classList.remove('lk'));
    }
    function close(){
      clear(); cur = null;
      pop.classList.remove('show'); pop.hidden = true; pop.innerHTML = '';
    }
    function show(li, tok, stack){
      const m = model(li);
      clear();
      cur = {li, B: m.B, tok, stack};
      const id = stack[stack.length - 1], [s, e] = S().inner(m.B, id);
      li.querySelectorAll('.tk').forEach(x => { const t = m.B.toks[+x.dataset.t]; if (t.s >= s && t.e <= e) x.classList.add('on') });
      const tokEl = li.querySelector(`.tk[data-t="${tok}"]`); tokEl?.classList.add('at');
      if (mapEq(li, m)){
        const ids = [];
        m.A.spans.forEach(([a, b], k) => { if (a >= s && b <= e && b > a) ids.push(k) });
        const top = ids.filter(k => !ids.some(o => o !== k && m.A.spans[o][0] <= m.A.spans[k][0] && m.A.spans[o][1] >= m.A.spans[k][1] && (m.A.spans[o][0] !== m.A.spans[k][0] || m.A.spans[o][1] !== m.A.spans[k][1] || o < k)));
        let els = top.map(k => li.querySelector(`.rv-eq [data-h="${k}"]`)).filter(Boolean);
        const nd = m.B.N[id], par = nd.par >= 0 ? m.B.N[nd.par] : null, exact = top.length === 1 && m.A.spans[top[0]][0] === s && m.A.spans[top[0]][1] === e;
        if (!exact && nd.role === 'base' && par && par.k === 'scr'){
          // the base of a scripted atom: the atom is one marked piece; draw attention to its base part only
          const k = m.A.spans.findIndex(([a, b]) => a === par.s && b === par.e), E = k >= 0 && li.querySelector(`.rv-eq [data-h="${k}"]`);
          if (E) els = baseEls(E);
        }
        // the whole of a root's index (the index itself, or its only piece)
        let on = nd, op = par;
        if (on.k !== 'opt' && op && op.k === 'opt'){ const [a, b] = S().inner(m.B, op.id); if (a === s && b === e){ on = op; op = op.par >= 0 ? m.B.N[op.par] : null } }
        if (!els.length && on.k === 'opt' && op && op.k === 'cmd' && op.name === 'sqrt'){
          const par = op;
          // a root's index has no mark of its own: KaTeX draws it in the root's .root box
          let best = -1, bl = 1e9; m.A.spans.forEach(([a, b], k) => { if (a <= par.s && b >= par.e && b - a < bl){ best = k; bl = b - a } });
          const E = best >= 0 && li.querySelector(`.rv-eq [data-h="${best}"]`), r = E && E.querySelector('.root');
          if (r) els = [r];
        }
        if (!els.length){
          let best = -1, bl = 1e9; m.A.spans.forEach(([a, b], k) => { if (a <= s && b >= e && b - a < bl){ best = k; bl = b - a } });
          const el = best >= 0 && li.querySelector(`.rv-eq [data-h="${best}"]`); if (el) els = [el];
        }
        els.forEach(x => x.classList.add('lk'));
      }
      pop.innerHTML = draw(S().frag(m.B, id).trim()) || '';
      pop.hidden = false;
      place(tokEl);
      requestAnimationFrame(() => pop.classList.add('show'));
    }
    function place(anchor){
      if (!anchor || pop.hidden) return;
      const r = anchor.getBoundingClientRect(), vw = innerWidth, vh = innerHeight;
      pop.style.maxWidth = Math.min(640, vw - 16) + 'px';
      const pw = pop.offsetWidth, ph = pop.offsetHeight;
      let x = Math.max(8, Math.min(vw - pw - 8, r.left + r.width / 2 - pw / 2));
      let y = r.bottom + 6; if (y + ph > vh - 8 && r.top - ph - 6 > 8) y = r.top - ph - 6;
      pop.style.left = x + 'px'; pop.style.top = y + 'px';
    }
    function openAt(li, tok){
      const m = model(li), n = climb(m.B, S().ownerOfToken(m.B, tok));
      if (n < 0) return close();
      show(li, tok, [n]);
    }
    function widen(){
      if (!cur) return;
      const id = cur.stack[cur.stack.length - 1], up = climb(cur.B, cur.B.N[id].par, S().frag(cur.B, id).trim());
      if (up >= 0) show(cur.li, cur.tok, [...cur.stack, up]);
    }
    function narrow(){ if (cur && cur.stack.length > 1) show(cur.li, cur.tok, cur.stack.slice(0, -1)) }
    function focusTok(li, t){
      const el = li.querySelector(`.tk[data-t="${t}"]`); if (!el) return;
      li.querySelectorAll('.tk[tabindex="0"]').forEach(x => x.tabIndex = -1);
      el.tabIndex = 0; el.focus({preventScroll: false});
    }
    list.addEventListener('click', e => {
      const tk = e.target.closest('.tk'); if (!tk || !list.contains(tk)) return;
      const li = tk.closest('li'), t = +tk.dataset.t;
      focusTok(li, t);
      if (cur && cur.li === li && cur.tok === t) widen(); else openAt(li, t);
    });
    list.addEventListener('keydown', e => {
      const tk = e.target.closest('.tk'); if (!tk) return;
      const li = tk.closest('li'), t = +tk.dataset.t, n = li.querySelectorAll('.tk').length, open = !!cur && cur.li === li;
      let to = null;
      if (e.key === 'ArrowRight') to = Math.min(n - 1, t + 1);
      else if (e.key === 'ArrowLeft') to = Math.max(0, t - 1);
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = n - 1;
      else if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); e.stopPropagation(); if (open && cur.tok === t) widen(); else openAt(li, t); return }
      else if (e.key === 'ArrowUp' && open){ e.preventDefault(); e.stopPropagation(); return widen() }
      else if (e.key === 'ArrowDown' && open){ e.preventDefault(); e.stopPropagation(); return narrow() }
      else if (e.key === 'Escape' && cur){ e.preventDefault(); e.stopPropagation(); return close() }
      else return;
      e.preventDefault(); e.stopPropagation();
      focusTok(li, to);
      if (open) openAt(li, to);
    });
    const outside = e => { if (cur && !pop.contains(e.target) && !e.target.closest?.('.tk')) close() };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && cur){ e.preventDefault(); e.stopImmediatePropagation(); close() } }, true);
    const follow = () => { if (cur) place(cur.li.querySelector(`.tk[data-t="${cur.tok}"]`)) };
    addEventListener('scroll', follow, true); addEventListener('resize', follow);
    return {close, get open(){ return cur ? {src: cur.B.src, node: cur.stack[cur.stack.length - 1], frag: S().frag(cur.B, cur.stack[cur.stack.length - 1]).trim(), depth: cur.stack.length} : null}, openAt, widen, narrow};
  }

  const api = {attach, sourceHTML, draw, climb, baseEls, version: 'review-1'};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Review = api;
})(typeof window !== 'undefined' ? window : globalThis);
