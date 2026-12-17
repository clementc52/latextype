/* \LaTeX\text{type} editor tracking (edit-1). The answer box is an ordinary textarea: the player may insert anywhere,
 * move the caret, select and replace, delete, undo and redo, and type several lines. Nothing here restricts editing;
 * this module only records what happened, so statistics never depend on the order the source was built in.
 *
 * Every change is one operation {at, pos, del, ins, kind}:
 *   kind 'type'   characters entered from the keyboard (including committed IME text and line breaks)
 *        'delete' characters removed by Backspace, Delete, cut, or by typing over a selection (del part of a 'type')
 *        'undo' / 'redo'  the browser's own history (counted apart: never typing, never a correction)
 *        'paste'  pasted, dropped or other bulk insertion (never typing)
 *
 * DEFINITIONS (score-4):
 *   physical entry   characters of 'type' operations                         → gross wpm (raw typing speed)
 *   productive       length of the accepted answer                           → net wpm (productive throughput)
 *   corrections      deleted characters that did NOT match the target where they stood, judged by aligning the
 *                    buffer just before the deletion to the target (align.js); a deleted character that matched is
 *                    restructuring (moving or rebuilding correct source) and is not a correction. A deleted run
 *                    of 2+ characters that fits nowhere where it stood but occurs both in the target and in the final
 *                    answer was moved (cut here, typed again elsewhere): also restructuring, not a correction
 *   accuracy         1 − corrections / physical entry, in [0, 1]
 *   efficiency       productive / physical entry, in [0, 1] (shown separately; deleting correct work lowers it)
 * Intention is not observable: a correction here means "removed text that did not fit the target", nothing more.
 * Equivalent spellings that differ from the target source (\le for \leq) count as not matching if deleted.
 */
(function (root) {
  'use strict';
  const VERSION = 'edit-1';
  function diffAt(a, b) {
    let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
    let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    return {pos: i, del: a.slice(i, a.length - j), ins: b.slice(i, b.length - j)};
  }
  const kindOf = type => /^history(Undo|Redo)/.test(type) ? (type === 'historyUndo' ? 'undo' : 'redo')
    : /^insertFrom(Paste|Drop|Yank)|^insertReplacementText/.test(type) ? 'paste'
    : /^delete/.test(type) ? 'delete' : 'type';

  function session() {
    return {v: VERSION, ops: [], prev: '', comp: null, ins: 0, del: 0, undo: 0, pasted: 0, first: 0};
  }
  // call on every input event with the textarea's new value; returns the operation (or null while composing)
  // caret (optional): the textarea's selectionStart after the change. A pure insertion or deletion next to identical
  // characters ("a" typed before "a") has several textual diffs; the caret says where it really happened.
  function record(s, value, type, at, composing, pasteJump = 12, caret = null) {
    if (composing) { if (s.comp === null) s.comp = s.prev; return null }
    const base = s.comp ?? s.prev; s.comp = null;
    const d = diffAt(base, value);
    if (caret != null && !d.del && d.ins) {
      const p = caret - d.ins.length;
      if (p >= 0 && p !== d.pos && base.slice(0, p) + value.slice(p, caret) + base.slice(p) === value) { d.pos = p; d.ins = value.slice(p, caret) }
    } else if (caret != null && d.del && !d.ins && caret !== d.pos && base.slice(0, caret) + base.slice(caret + d.del.length) === value) {
      d.del = base.slice(caret, caret + d.del.length); d.pos = caret;
    }
    if (!d.del && !d.ins) { s.prev = value; return null }
    let kind = kindOf(type || '');
    if (kind === 'type' && !type && d.ins.length > pasteJump) kind = 'paste';      // a bulk change with no input type
    const op = {at, pos: d.pos, del: d.del, ins: d.ins, kind, before: d.del ? base : null};
    s.ops.push(op); s.prev = value;
    if (kind === 'type') { s.ins += d.ins.length; s.del += d.del.length; if (!s.first) s.first = at }
    else if (kind === 'delete') s.del += d.del.length;
    else if (kind === 'undo' || kind === 'redo') s.undo++;
    else s.pasted += d.ins.length;
    return op;
  }
  // corrections: deleted characters that were not matched to the target in the buffer before the deletion.
  // Consecutive deletions are judged against the buffer before the first of them (one alignment per run).
  function corrections(s, target, Align, budget = 80, finalValue = null) {
    let corr = 0, restr = 0, runs = 0, approx = false;
    const S = Align.structure(target);
    for (let k = 0; k < s.ops.length; k++) {
      const op = s.ops[k]; if (!op.del) continue;
      if (op.kind !== 'type' && op.kind !== 'delete') continue;
      let lo = op.pos, hi = op.pos + op.del.length, before = op.before, kk = k;
      // extend over a run of plain deletions that continue at the same place (Backspace held or repeated)
      while (kk + 1 < s.ops.length && s.ops[kk + 1].kind === 'delete' && !s.ops[kk + 1].ins) {
        const nx = s.ops[kk + 1];
        if (nx.pos + nx.del.length === lo) lo = nx.pos;            // backspace run
        else if (nx.pos === lo) hi += nx.del.length;              // delete-forward run
        else break;
        kk++;
      }
      const n = hi - lo; runs++;
      if (runs > budget || before.length > 1500) { approx = true; corr += n; k = kk; continue }
      // per-run result, memoised on the session (warm() fills it while the player types, so the finish is cheap)
      let r = s.memo && s.memoT === target && s.memo[k] && s.memo[k].kk === kk ? s.memo[k] : null;
      if (!r) {
        const al = Align.align(target, before, {S}); let m = 0; for (let q = lo; q < hi; q++) if (al.map[q] >= 0) m++;
        r = {kk, m, n, txt: before.slice(lo, hi)};
        if (s.memo && s.memoT === target) s.memo[k] = r;
      }
      const moved = r.n >= 2 && finalValue != null && target.includes(r.txt) && finalValue.includes(r.txt);
      if (moved) restr += r.n; else { restr += r.m; corr += r.n - r.m }
      k = kk;
    }
    return {corrections: corr, restructured: restr, runs, approx};
  }
  // precompute the deletion runs that are already closed (called off the keystroke path, e.g. after a short pause)
  function warm(s, target, Align) {
    if (s.memoT !== target) { s.memo = {}; s.memoT = target }
    const ops = s.ops; let last = ops.length - 1; while (last >= 0 && ops[last].kind === 'delete' && !ops[last].ins) last--;   // the open run stays
    const t = {ops: ops.slice(0, last + 1), memo: s.memo, memoT: target};
    corrections(t, target, Align);
  }
  function summary(s, finalValue, target, Align) {
    const c = target && Align ? corrections(s, target, Align, 80, finalValue) : {corrections: s.del, restructured: 0, runs: 0, approx: true};
    const entry = s.ins;
    return {entry, deleted: s.del, undo: s.undo, pasted: s.pasted, productive: finalValue.length,
      corrections: c.corrections, restructured: c.restructured, approx: c.approx,
      accuracy: entry ? Math.max(0, Math.min(1, 1 - c.corrections / entry)) : 1,
      efficiency: entry ? Math.max(0, Math.min(1, finalValue.length / entry)) : 1, version: VERSION};
  }
  const api = {VERSION, diffAt, session, record, corrections, warm, summary, kindOf};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Editor = api;
})(typeof self !== 'undefined' ? self : this);
