/* \LaTeX\text{type} fair play (fair-1): did a person type this answer? Pure functions, shared by the Edge Function and
 * the tests. Every number that decides anything comes from the database (integrity_params, key 'fairplay'), never from
 * this file: the method is public, the limits are not.
 *
 * A "tape" is what the page records while one rated expression is on screen (tape.js):
 *   {v: 1, d: ms from the expression appearing to the answer being sent,
 *    o: [[ms since the previous edit, position, characters deleted, text inserted, kind]],   kind t typed, d delete,
 *        u undo/redo, r replacement by the browser, p paste or drop, x not made by a real input event
 *    h: [[ms since the previous key press, ms held or -1]], kd: key presses, un: events made by a script,
 *    s: 'k' keyboard or 't' touch, b: text already in the box, bl: [times the page lost focus, ms away], au: automation}
 *
 * Three layers, from proof to statistics:
 *   1. replay: running the edits must give exactly the submitted answer, inside the time the SERVER measured
 *   2. items: pasted, scripted, bulk or physically impossible input
 *   3. run: the rhythm of the whole run. People take longer for some key pairs than others (a shifted brace, the same
 *      finger twice), so the kind of key pair explains part of the delay. A script that draws delays at random, even
 *      from real human delays, has no such link (Kruskal-Wallis test on delays grouped by kind of key pair).
 * No layer punishes anyone. A run that fails is held for a person to review (see handlers.js). */
(function (root) {
  'use strict';
  const VERSION = 'fair-1', MAX_OPS = 4000;
  const num = x => typeof x === 'number' && isFinite(x);

  // ---------------------------------------------------------------- layer 1: replay
  function valid(t) {
    return !!t && typeof t === 'object' && t.v === 1 && num(t.d) && t.d >= 0 && Array.isArray(t.o) && t.o.length <= MAX_OPS && Array.isArray(t.h) && t.h.length <= MAX_OPS
      && t.o.every(o => Array.isArray(o) && num(o[0]) && o[0] >= 0 && Number.isInteger(o[1]) && o[1] >= 0 && Number.isInteger(o[2]) && o[2] >= 0 && typeof o[3] === 'string' && typeof o[4] === 'string')
      && t.h.every(h => Array.isArray(h) && num(h[0]) && num(h[1]));
  }
  function replay(t) {
    let s = typeof t.b === 'string' ? t.b : '', at = 0;
    for (const [dt, pos, del, ins] of t.o) { at += dt; if (pos + del > s.length) return null; s = s.slice(0, pos) + ins + s.slice(pos + del) }
    return {text: s, at};
  }

  // ---------------------------------------------------------------- layer 2: one expression
  // ms: the server's own time for this answer. Returns {sig: [...], n, cps, away}
  function item(t, src, ms, p) {
    const q = (p && p.items) || {}, sig = [];
    if (!valid(t)) return {sig: ['missing'], n: 0};
    const r = replay(t);
    if (!r || r.text.trim() !== String(src).trim()) sig.push('mismatch');
    if (num(ms) && num(q.clockMs) && Math.max(t.d, r ? r.at : 0) > ms + q.clockMs) sig.push('clock');
    const typed = t.o.filter(o => o[4] === 't' && o[3]), n = typed.reduce((a, o) => a + o[3].length, 0);
    if (t.o.some(o => o[4] === 'p')) sig.push('paste');
    if (t.un > 0 || t.o.some(o => o[4] === 'x')) sig.push('scripted');
    if (t.au) sig.push('automation');
    if (num(q.bulk) && t.o.some(o => o[4] !== 'u' && o[3].length > q.bulk)) sig.push('bulk');
    if (t.s !== 't' && num(q.keyShare) && n >= 8 && (t.kd || 0) < q.keyShare * typed.length) sig.push('nokeys');
    if (t.b) sig.push('restored');
    let span = 0; for (let i = t.o.indexOf(typed[0]) + 1; i < t.o.length; i++) span += t.o[i][0];
    const cps = span > 0 ? (n - 1) / (span / 1000) : n > 1 ? Infinity : 0;
    if (num(q.maxCps) && n >= (q.cpsKeys || 12) && cps > q.maxCps) sig.push('speed');
    if (num(q.minMsPerChar) && num(ms) && ms < q.minMsPerChar * String(src).length) sig.push('speed');
    return {sig: [...new Set(sig)], n, cps: isFinite(cps) ? +cps.toFixed(1) : 999, away: (t.bl && t.bl[1]) || 0};
  }

  // ---------------------------------------------------------------- layer 3: rhythm of a run
  const SHIFT = {'!': '1', '@': '2', '#': '3', $: '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0', _: '-', '+': '=', '{': '[', '}': ']', '|': '\\', ':': ';', '"': "'", '<': ',', '>': '.', '?': '/'};
  const FINGER = {}; ['1qaz', '2wsx', '3edc', '4rfv5tgb', '6yhn7ujm', '8ik,', '9ol.', "0p;/-['=]\\"].forEach((s, i) => { for (const c of s) FINGER[c] = i });
  const key = c => SHIFT[c] || c.toLowerCase(), shifted = c => !!SHIFT[c] || /[A-Z]/.test(c), letter = c => /[a-zA-Z]/.test(c);
  function pairKind(a, b) {
    if (shifted(b)) return shifted(a) ? 'shift-shift' : 'shift';
    if (b === ' ') return 'space';
    if (/\d/.test(b)) return 'digit';
    if (!letter(b)) return 'symbol';
    if (a === ' ') return 'after space';
    if (!letter(a)) return 'after symbol';
    const x = key(a), y = key(b);
    if (x === y) return 'same key';
    if (FINGER[x] === FINGER[y]) return 'same finger';
    return (FINGER[x] < 4) === (FINGER[y] < 4) ? 'same hand' : 'other hand';
  }
  // delays between single typed characters, one after the other in the text and in time
  function delays(tapes) {
    const y = [], g = [];
    for (const t of tapes) {
      let prev = null, end = -1;
      for (const [dt, pos, del, ins, kind] of t.o) {
        const one = kind === 't' && !del && [...ins].length === 1;
        if (one && prev !== null && pos === end && dt > 0) { y.push(dt); g.push(pairKind(prev, ins)) }
        prev = one ? ins : null; end = one ? pos + ins.length : -1;
      }
    }
    return {y, g};
  }
  // Kruskal-Wallis statistic with tie correction, as standard deviations above what chance gives; groups under 5 are pooled
  function link(y, g) {
    const c = {}; g.forEach(k => c[k] = (c[k] || 0) + 1); const G = g.map(k => c[k] < 5 ? 'few' : k);
    const N = y.length, o = y.map((v, i) => i).sort((a, b) => y[a] - y[b]), r = new Array(N); let tie = 0;
    for (let i = 0; i < N;) { let j = i; while (j + 1 < N && y[o[j + 1]] === y[o[i]]) j++; for (let k = i; k <= j; k++) r[o[k]] = (i + j) / 2 + 1; const m = j - i + 1; tie += m * m * m - m; i = j + 1 }
    const S = {}; G.forEach((k, i) => { const s = S[k] = S[k] || [0, 0]; s[0] += r[i]; s[1]++ });
    const df = Object.keys(S).length - 1, C = 1 - tie / (N * N * N - N); if (df < 1 || C <= 0) return 0;
    let H = 0; for (const k in S) H += S[k][0] * S[k][0] / S[k][1];
    H = (12 / (N * (N + 1)) * H - 3 * (N + 1)) / C;
    return (H - df) / Math.sqrt(2 * df);
  }
  const quant = (a, q) => a[Math.min(a.length - 1, Math.floor(q * a.length))];
  function rhythm(tapes) {
    const D = delays(tapes), y = [], g = [];
    D.y.forEach((d, i) => { if (d >= 4 && d <= 1500) { y.push(d); g.push(D.g[i]) } });
    const n = y.length; if (n < 20) return {n};
    const l = y.map(Math.log), m = l.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(l.reduce((a, v) => a + (v - m) ** 2, 0) / (n - 1));
    const h = tapes.filter(t => t.s !== 't').flatMap(t => t.h.map(x => x[1])).filter(x => x >= 0).sort((a, b) => a - b);
    // a browser that rounds its clock (some privacy settings) makes every delay a multiple of a coarse step: no rhythm to judge
    const coarse = new Set(y.map(d => Math.round(d))).size < Math.min(12, n / 20) && y.filter(d => Math.abs(d / 50 - Math.round(d / 50)) < .02).length > .95 * n;
    return {n, sd: +sd.toFixed(3), link: +link(y, g).toFixed(2), burst: +(D.y.filter(d => d < 4).length / D.y.length).toFixed(3),
      hn: h.length, hold: h.length ? +quant(h, .5).toFixed(1) : null, spread: h.length ? +(quant(h, .84) - quant(h, .16)).toFixed(1) : null, coarse, touch: tapes.length > 0 && tapes.every(t => t.s === 't')};
  }

  // ---------------------------------------------------------------- the decision for one run
  // rows: [{k, sig, tape}] for accepted answers; solved: how many answers the server accepted.
  // past: typing records of the player's last runs, used when this run alone is too short to judge its rhythm
  // returns {level: 'clear' | 'watch' | 'hold', why: [...], sum}
  const PROOF = new Set(['mismatch', 'clock', 'paste', 'scripted', 'automation', 'bulk', 'nokeys', 'speed', 'missing']);
  function judge(rows, solved, p, past) {
    if (!p || !p.on) return {level: 'clear', why: [], sum: null};
    const R = p.run || {}, B = p.robot || {}, count = {};
    for (const r of rows) for (const s of r.sig || []) count[s] = (count[s] || 0) + 1;
    const gone = Math.max(0, solved - rows.length); if (gone) count.missing = (count.missing || 0) + gone;
    const bad = rows.filter(r => (r.sig || []).some(s => PROOF.has(s))).length + gone, all = Math.max(1, solved, rows.length);
    const why = [];
    if (bad >= R.items && bad / all >= (R.share || 0)) why.push(...Object.keys(count).filter(s => PROOF.has(s)));
    const h = rhythm(rows.map(r => r.tape).filter(valid)), votes = [];
    if (!h.coarse) {
      if (h.n >= B.n && h.sd < B.sd) votes.push('even');
      if (h.n >= B.n && h.link < B.link) votes.push('flat');
      if (h.n >= B.n && h.burst > B.burst) votes.push('bursts');
      if (!h.touch && h.hn >= B.n && (h.hold < B.hold || h.spread < B.spread)) votes.push('holds');
    }
    let strong = votes.includes('flat') && h.n >= B.nAlone;
    if (!strong && !h.coarse && past && past.length && h.n >= 40 && h.n < B.nAlone && h.link < B.link) {
      const w = rhythm(rows.map(r => r.tape).concat(past).filter(valid)); if (!w.coarse && w.n >= B.nAlone && w.link < B.link) { strong = true; votes.push('flat') }
    }
    const robot = votes.length >= B.votes || strong;
    if (robot && !h.touch) why.push(...votes);
    const level = why.length ? 'hold' : bad || votes.length || (count.restored || 0) >= (R.restored || Infinity) ? 'watch' : 'clear';
    return {level, why: why.length ? [...new Set(why)] : level === 'watch' ? [...new Set([...Object.keys(count), ...votes])] : [], sum: {solved, checked: rows.length, bad, count, rhythm: h, votes}};
  }
  // one account per mailbox: letter case, "+tag" and (Gmail) dots do not make a new person
  function mailKey(email) {
    let [a, d] = String(email || '').trim().toLowerCase().split('@'); if (!a || !d) return null;
    a = a.split('+')[0]; if (d === 'googlemail.com') d = 'gmail.com'; if (d === 'gmail.com') a = a.replace(/\./g, '');
    return a + '@' + d;
  }
  const api = {VERSION, valid, replay, item, rhythm, judge, link, pairKind, delays, mailKey};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FairPlay = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
