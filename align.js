/* \LaTeX\text{type} nonsequential alignment of an edited source buffer to a target source (align-1).
 *
 * The player's buffer u is ordinary text in reading order, but it may have been built in any order (skeleton first,
 * arguments filled later, earlier parts edited). align(t, u) finds a monotone alignment between the target t and the
 * buffer: every buffer character is either MATCHED to one target position, or UNMATCHED (an extra character); every
 * target position is either FILLED (some buffer character matches it) or a GHOST (still to be typed).
 *
 * COST MODEL (minimised by dynamic programming, Gotoh-style affine gaps with brace-depth states):
 *   match u[i] = t[j]               0, minus STAB (2.0) if the character was matched to j before this edit (stability:
 *                                   a placed character keeps its place unless keeping it costs more than 2 elsewhere),
 *                                   minus ANCH (1.2) for a just-typed character landing exactly at the template caret,
 *                                   plus NEAR (0.15 per position, capped at 40) for a just-typed character placed
 *                                   away from the caret
 *   unmatched buffer character      INS (1.0)
 *   ghost run t[s..e)               OPEN 0.65 + EXT 0.02 per character (+ a tiny positional tie-break that prefers
 *                                   the earlier of equal placements) + CLOSE 0.65, where the close is free when e
 *                                   ends an argument or the target; a run that ends at a different brace depth
 *                                   than it started (it cuts a group in half) pays UNBAL 0.5 more, except when it
 *                                   ends exactly after an opening brace (the run covers whole pieces up to an
 *                                   argument start)
 * So "\frac{}{}" against "\frac{x^2+1}{y^2}" leaves the two arguments as whole ghost runs instead of scattering
 * matches, and a character that already had a place keeps it instead of jumping to an identical copy elsewhere (two
 * identical fractions stay distinguished). Without history or a caret the leftmost equal-cost placement wins.
 *
 * CONFIDENCE. An unmatched buffer character is PENDING (not shown as wrong: the alignment cannot yet tell where it
 * belongs) when the same character is still grey in the ghost run it sits in, or anywhere in the innermost group
 * around that place (a transposition such as {ba} for {ab}); otherwise it is an ERROR.
 *
 * COMPLEXITY. O(n·m·(D+2)) time and bytes for the traceback (n = buffer length, m = target length, D = maximum
 * brace depth, capped at 15); measured latencies are in the v9 report's benchmark. The page runs it only in learn
 * mode and, for edit statistics in other modes, off the keystroke path.
 */
(function (root) {
  'use strict';
  const VERSION = 'align-1';
  const C = {INS: 1.0, OPEN: 0.65, OPEN_ARG: 0.65, EXT: 0.02, CLOSE: 0.65, UNBAL: 0.5, STAB: 2.0, ANCH: 1.2, NEAR: 0.15};

  // argument structure of a target: content start / end boundaries of brace groups and environment bodies
  function structure(t) {
    const m = t.length, start = new Uint8Array(m + 1), end = new Uint8Array(m + 1), depth = new Int16Array(m + 1), stack = [];
    let d = 0;
    for (let j = 0; j < m; j++) {
      depth[j] = d;
      const c = t[j];
      if (c === '\\' && j + 1 < m) {                 // a control symbol is one unit: \{ \} \\ never open or close groups
        const w = /^\\(begin|end)\{[a-zA-Z*]+\}/.exec(t.slice(j, j + 40));
        if (w) { if (w[1] === 'begin') { start[j + w[0].length] = 1; stack.push(-1); d++ } else { end[j] = 1; stack.pop(); d = Math.max(0, d - 1) } j += w[0].length - 1; continue }
        if (!/[a-zA-Z]/.test(t[j + 1])) { depth[j + 1] = d; j++ }
        continue;
      }
      if (c === '{') { start[j + 1] = 1; stack.push(j); d++ }
      else if (c === '}') { end[j] = 1; stack.pop(); d = Math.max(0, d - 1) }
    }
    end[m] = 1; depth[m] = 0;
    return {start, end, depth};
  }

  // prev: Int32Array (per buffer char, target index it was matched to before, or -1)
  // anch: {i0, i1, j}: buffer chars [i0, i1) were just typed with the template caret at target j
  // States per cell: H (best), Y_d (a ghost run that opened at brace depth d and has not left that group), B (a ghost
  // run that left its group: unbalanced, so closing it costs UNBAL more).
  function align(t, u, opts = {}) {
    const n = u.length, m = t.length, S = opts.S || structure(t), prev = opts.prev, an = opts.anch;
    const dep = S.depth; let D = 0; for (let j = 0; j <= m; j++) D = Math.max(D, dep[j]); D = Math.min(D, 15);
    const NS = D + 2, BI = D + 1, W = m + 1, INF = 1e9;   // Y states 0..D, B at index D+1
    const close = j => j === m ? 0 : S.end[j] ? 0 : C.CLOSE, open = j => S.start[j] ? C.OPEN_ARG : C.OPEN;
    const ext = new Float64Array(m + 1); for (let j = 0; j <= m; j++) ext[j] = C.EXT + 1e-4 * (m - j) / (m || 1);
    let H = new Float64Array(W), Hn = new Float64Array(W), Y = new Float64Array(W * NS), Yn = new Float64Array(W * NS);
    const tbH = new Uint8Array((n + 1) * W), tbY = new Uint8Array((n + 1) * W * NS);   // tbH: 0 diag, 1 ins, 2+s from Y state s; tbY: 255 open from H, else previous state
    // row 0: only ghosts
    H[0] = 0;
    const hFromY = (Yr, j, i, Hrow) => { let best = INF, st = 0; for (let d = 0; d <= D; d++) { const v = Yr[j * NS + d] + (dep[j] === d ? close(j) : C.CLOSE + C.UNBAL * (j < m && !(S.start[j] && dep[j] === d + 1))); if (v < best) { best = v; st = d } }
      const vb = Yr[j * NS + BI] + (j === m ? 0 : C.CLOSE + C.UNBAL); if (vb < best) { best = vb; st = BI } return [best, st] };
    // row 0 H depends on Y, and Y depends on H of earlier columns: interleave
    for (let j = 1; j <= m; j++) H[j] = INF;
    { // recompute row 0 column by column
      for (let s = 0; s < NS * W; s++) Y[s] = INF;
      for (let j = 1; j <= m; j++) {
        const dAfter = dep[j], ej = ext[j - 1], base = j * NS, pb = (j - 1) * NS, cb = j * NS;
        const put = (s, v, from) => { if (v < Y[cb + s]) { Y[cb + s] = v; tbY[base + s] = from } };
        const od = Math.min(dep[j - 1], D), oc = H[j - 1] + open(j - 1) + ej;
        if (dAfter >= od) put(od, oc, 255); else put(BI, oc, 255);
        for (let d = 0; d <= D; d++) { const v = Y[pb + d]; if (v >= INF) continue; if (dAfter >= d) put(d, v + ej, d); else put(BI, v + ej, d) }
        if (Y[pb + BI] < INF) put(BI, Y[pb + BI] + ej, BI);
        const [hv, hs] = hFromY(Y, j, 0); H[j] = hv; tbH[j] = 2 + hs;
      }
    }
    for (let i = 1; i <= n; i++) {
      const ch = u[i - 1], pj = prev ? prev[i - 1] : -1, isNew = an && i - 1 >= an.i0 && i - 1 < an.i1, aj = isNew ? an.j + (i - 1 - an.i0) : -2;
      for (let s = 0; s < NS * W; s++) Yn[s] = INF;
      Hn[0] = H[0] + C.INS; tbH[i * W] = 1;
      for (let j = 1; j <= m; j++) {
        const dAfter = dep[j], ej = ext[j - 1], base = (i * W + j) * NS, pb = (j - 1) * NS, cb = j * NS;
        const put = (s, v, from) => { if (v < Yn[cb + s]) { Yn[cb + s] = v; tbY[base + s] = from } };
        const od = Math.min(dep[j - 1], D), oc = Hn[j - 1] + open(j - 1) + ej;
        if (dAfter >= od) put(od, oc, 255); else put(BI, oc, 255);
        for (let d = 0; d <= D; d++) { const v = Yn[pb + d]; if (v >= INF) continue; if (dAfter >= d) put(d, v + ej, d); else put(BI, v + ej, d) }
        if (Yn[pb + BI] < INF) put(BI, Yn[pb + BI] + ej, BI);
        let best = INF, mv = 0;
        if (t[j - 1] === ch) { let c = H[j - 1]; if (pj === j - 1) c -= C.STAB; if (isNew) c += aj === j - 1 ? -C.ANCH : C.NEAR * Math.min(40, Math.abs(j - 1 - aj)); best = c; mv = 0 }
        const up = H[j] + C.INS; if (up < best) { best = up; mv = 1 }
        const [hv, hs] = hFromY(Yn, j, i); if (hv < best) { best = hv; mv = 2 + hs }
        Hn[j] = best; tbH[i * W + j] = mv;
      }
      [H, Hn] = [Hn, H]; [Y, Yn] = [Yn, Y];
    }
    // traceback
    const map = new Int32Array(n).fill(-1), filled = new Int32Array(m).fill(-1);
    let i = n, j = m, st = -1;                          // st -1: in H; otherwise in Y state st
    while (i > 0 || j > 0) {
      if (st >= 0) { const f = tbY[(i * W + j) * NS + st]; j--; st = f === 255 ? -1 : f; continue }
      if (j === 0) { i--; continue }
      const mv = tbH[i * W + j];
      if (mv === 0) { map[i - 1] = j - 1; filled[j - 1] = i - 1; i--; j-- }
      else if (mv === 1) i--;
      else st = mv - 2;
    }
    // classify unmatched buffer characters
    const cls = new Uint8Array(n);                     // 0 matched, 1 pending, 2 error
    for (let k = 0; k < n; k++) {
      if (map[k] >= 0) continue;
      let a = -1, b = m;
      for (let q = k - 1; q >= 0; q--) if (map[q] >= 0) { a = map[q]; break }
      for (let q = k + 1; q < n; q++) if (map[q] >= 0) { b = map[q]; break }
      let seen = false; for (let jj = a + 1; jj < b; jj++) if (filled[jj] < 0 && t[jj] === u[k]) { seen = true; break }
      if (!seen && a + 1 < m) {                      // or anywhere still grey in the innermost group around that slot
        const p = a + 1, d0 = S.depth[p]; let lo = p, hi = p;
        while (lo > 0 && S.depth[lo - 1] >= d0) lo--; while (hi < m - 1 && S.depth[hi + 1] >= d0) hi++;
        for (let jj = lo; jj <= hi; jj++) if (filled[jj] < 0 && t[jj] === u[k]) { seen = true; break }
      }
      cls[k] = seen ? 1 : 2;
    }
    return {map, filled, cls, cost: H[m], version: VERSION};
  }

  // carry a previous mapping through one edit (buffer chars before the edit keep their index, after it shift)
  function shift(prevMap, at, removed, added) {
    if (!prevMap) return null;
    const out = new Int32Array(prevMap.length - removed + added).fill(-1);
    for (let k = 0; k < prevMap.length; k++) { if (k < at) out[k] = prevMap[k]; else if (k >= at + removed) out[k - removed + added] = prevMap[k] }
    return out;
  }
  // the buffer insertion offset for template position j: just after the last buffer char matched before j, and after
  // any unmatched characters that directly follow it (so a wrong character the player just typed stays before the caret)
  function bufferOffset(al, j, n) {
    let off = 0;
    for (let k = 0; k < n; k++) { if (al.map[k] >= 0 && al.map[k] < j) off = k + 1; else if (al.map[k] >= j) break; else if (al.map[k] < 0 && off === k) off = k + 1 }
    return off;
  }
  // the template position for buffer offset b (caret after buffer char b-1)
  function templateOf(al, b, m) {
    for (let k = b - 1; k >= 0; k--) if (al.map[k] >= 0) return al.map[k] + 1;
    return 0;
  }

  const api = {VERSION, C, structure, align, shift, bufferOffset, templateOf};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TexAlign = api;
})(typeof self !== 'undefined' ? self : this);
