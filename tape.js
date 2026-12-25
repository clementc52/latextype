/* \LaTeX\text{type} typing record (tape-1): during rated play the page notes when each edit and key press happened and
 * sends that record with the answer. The server replays it (server/…/fairplay.js); nothing is decided here.
 * Recorded only for rated expressions, only in the answer box: the edits (their text is the answer itself), the time
 * between key presses and how long keys were held (not which keys), whether the page lost focus, and whether the browser
 * is driven by automation software (BotD, MIT, runs entirely in this browser, its usage ping is off).
 * Listeners only append numbers to a list, so typing is not slowed down. */
(function (root) {
  'use strict';
  const now = () => performance.now(), MAX = 4000, IDS = new Set(['inp', 'mx-inp']);
  let T = null, held = new Map(), auto = '', asked = false, all = new Map(), source = null;
  const kindOf = t => /^history(Undo|Redo)/.test(t) ? 'u' : /^insertReplacementText/.test(t) ? 'r' : /^insertFrom|^insertLink/.test(t) ? 'p' : /^delete/.test(t) ? 'd' : 't';
  // the time the event happened, on the page's clock (falls back when a browser gives another time base)
  const at = e => { const n = now(), s = e.timeStamp; return s > 0 && s <= n + 1 && n - s < 2000 ? s : n };

  function start(key, text = ''){
    held.clear();
    T = {key, t0: now(), last: now(), down: now(), val: text, b: text, o: [], h: [], kd: 0, un: 0, s: 'k', comp: 0, away: 0, left: 0, hid: document.hidden ? now() : 0};
    if (!asked) detect();
  }
  // multiplayer: which expression the box belongs to right now (an Arena player moves between problems and comes back)
  function sync(el){
    if (!source || el.id !== 'mx-inp') return;
    const k = source(); if (T && T.key === k) return;
    if (k === null){ T = null; return }
    if (all.has(k) && all.get(k).val === el.value){ T = all.get(k); T.down = now(); held.clear(); return }
    start(k, el.value); if (all.size > 40) all.clear(); all.set(k, T);
  }
  function detect(){
    asked = true; if (navigator.webdriver) auto = 'webdriver';
    import(new URL('vendor/botd/botd.esm.js', document.baseURI).href).then(m => m.load({monitoring: false})).then(a => { const r = a.detect(); if (r && r.bot) auto = String(r.botKind || 'bot').slice(0, 40) }).catch(() => {});
  }
  function edit(e, el){
    const v = el.value, a = T.val; if (v === a) return;
    let i = 0, j = 0; const top = Math.min(a.length, v.length), caret = el.selectionStart;
    while (i < top && a[i] === v[i]) i++;
    while (j < top - i && a[a.length - 1 - j] === v[v.length - 1 - j]) j++;
    let del = a.length - i - j, ins = v.slice(i, v.length - j);
    // typing a letter beside the same letter: the caret says where it went
    const p = caret - ins.length; if (!del && ins && p >= 0 && p < i && a.slice(0, p) + v.slice(p, caret) + a.slice(p) === v){ i = p; ins = v.slice(p, caret) }
    const t = at(e), k = !e.isTrusted ? 'x' : kindOf(e.inputType || '');
    if (e.isTrusted && (e.isComposing || /Composition/.test(e.inputType || ''))) T.comp++;
    if (T.o.length < MAX) T.o.push([Math.max(0, Math.round((t - T.last) * 10) / 10), i, del, ins, k]);
    T.last = Math.max(T.last, t); T.val = v;
  }
  function key(e){
    if (!e.isTrusted){ T.un++; return }
    if (e.type === 'keydown'){
      T.kd++;
      if (e.repeat || /^(Shift|Control|Alt|Meta|AltGraph|CapsLock)$/.test(e.key) || T.h.length >= MAX) return;
      const t = at(e), h = [Math.max(0, Math.round((t - T.down) * 10) / 10), -1]; T.down = Math.max(T.down, t); T.h.push(h); held.set(e.code || e.key, [h, t]);
    } else { const x = held.get(e.code || e.key); if (x){ x[0][1] = Math.max(0, Math.round((at(e) - x[1]) * 10) / 10); held.delete(e.code || e.key) } }
  }
  const on = (type, f) => document.addEventListener(type, e => { if (!e.target || !IDS.has(e.target.id)) return; if (type !== 'input' && type !== 'keyup') sync(e.target); if (T) f(e, e.target) }, true);
  on('beforeinput', () => {});
  on('input', edit); on('keydown', key); on('keyup', key);
  on('pointerdown', e => { if (e.pointerType === 'touch') T.s = 't' });
  document.addEventListener('visibilitychange', () => { if (!T) return; if (document.hidden){ T.hid = now(); T.left++ } else if (T.hid){ T.away += now() - T.hid; T.hid = 0 } });

  // the record so far, for the answer being sent (the expression may still go on if the answer is refused)
  function take(key){
    if (!T || (key !== undefined && T.key !== key)) return null;
    if (T.comp && T.comp > T.kd) T.s = 't';                                              // a phone keyboard reports no real keys
    return {v: 1, d: Math.round(now() - T.t0), o: T.o.slice(), h: T.h.map(h => h.slice()), kd: T.kd, un: T.un, s: T.s, ...(T.b ? {b: T.b} : {}), bl: [T.left, Math.round(T.away)], ...(auto ? {au: auto} : {})};
  }
  root.Tape = {VERSION: 'tape-1', start, take, follow(f){ source = f }, get key(){ return T && T.key }, stop(){ T = null }};
})(window);
