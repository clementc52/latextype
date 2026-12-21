/* \LaTeX\text{type} — Learn: track switch (academy-1).
 * A one-line row above the lesson: the available tracks, and "more" for the planned ones. Mathematics opens the
 * existing lesson screen (lessonui.js) unchanged. Other tracks load their code only when first opened, so the
 * maths pages never download a TeX engine (learn/render.js loads the TikZ engine on its first drawing).
 */
(function (root) {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const A = {ctx: null, loaded: {}, more: false};
  const stamp = (() => { try { const s = document.currentScript && document.currentScript.src; const m = s && /[?&]v=([^&]+)/.exec(s); return m ? m[1] : '' } catch { return '' } })();
  const MODS = {tikz: ['learn/packages.js', 'learn/render.js', 'learn/tikzstruct.js', 'learn/validate.js', 'learn/tracks/tikz.js', 'learn/tikzui.js']};
  function load(track){
    if (A.loaded[track]) return A.loaded[track];
    A.loaded[track] = (async () => {
      for (const src of MODS[track] || []){
        await new Promise((res, rej) => { const s = document.createElement('script'); s.src = src + (stamp ? '?v=' + stamp : ''); s.onload = res; s.onerror = () => rej(new Error('could not load ' + src)); document.head.appendChild(s) });
      }
    })();
    A.loaded[track].catch(() => { A.loaded[track] = null });
    return A.loaded[track];
  }
  function paint(){
    const L = A.ctx.store.learn, T = root.LearnTracks, el = $('learn-tracks'); if (!el) return;
    el.hidden = false;
    el.innerHTML = T.available().map(t => `<button type="button" data-track="${t.id}" aria-pressed="${L.track === t.id}" class="${L.track === t.id ? 'on' : ''}">${esc(t.name)}</button>`).join('')
      + `<button type="button" class="linkbtn" data-more aria-expanded="${A.more}">more tracks</button>`
      + (A.more ? `<div class="lt-more" role="region" aria-label="planned tracks"><ul>${T.TRACKS.filter(t => t.status !== 'available').map(t => `<li><b>${esc(t.name)}</b> <span class="k">${esc(t.description)} · planned</span></li>`).join('')}</ul></div>` : '');
  }
  async function open(ctx){
    A.ctx = ctx; const L = root.LearnTracks.migrate(ctx.store);
    paint();
    if (L.track === 'tikz'){
      if (root.LessonUI) root.LessonUI.close();
      try { await load('tikz'); root.TikzUI.open(ctx) }
      catch { L.track = 'math'; ctx.save(); paint(); root.TikzUI && root.TikzUI.close(); root.LessonUI.open(ctx) }
      return;
    }
    if (root.TikzUI) root.TikzUI.close();
    root.LessonUI.open(ctx);
  }
  function close(){ const el = $('learn-tracks'); if (el) el.hidden = true; if (root.TikzUI) root.TikzUI.close() }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('#learn-tracks button'); if (!b || !A.ctx) return;
    if (b.hasAttribute('data-more')){ A.more = !A.more; paint(); return }
    const t = b.dataset.track, L = A.ctx.store.learn; if (!t || t === L.track) return;
    L.track = t; A.ctx.save(); A.more = false; open(A.ctx);
  });
  root.Academy = {open, close, load, _A: A};
})(window);
