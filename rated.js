/* \LaTeX\text{type} rated survival: attempt lifecycle, daily allowance, stratified sequences, cross-tab storage.
 * Pure functions plus a small storage wrapper, shared by the page and the Node tests.
 *
 * LIFECYCLE   created → committed → active → completed | abandoned | invalidated
 *             committed → abandoned | invalidated          (nothing else; terminal states never change)
 *   committed    the player pressed "commit and start"; the attempt is consumed from this moment
 *   active       the first expression was shown
 *   completed    the run ended normally (lives used up, or the sequence ran out)
 *   abandoned    the player left, restarted, switched mode, or the page closed or stopped (heartbeat went stale)
 *   invalidated  a failure this browser can verify happened before any expression was shown (the equation bank
 *                could not be loaded). The attempt is refunded and changes no rating.
 *
 * ALLOWANCE   perDay rated attempts per UTC day (counted by commit time; invalidated attempts do not count).
 * SEQUENCE    built once, at commit, from the attempt's own seed: for position k the difficulty band is
 *             survTarget(k) ± band, only expressions with a canonical hash (fully supported notation), length inside
 *             the band's 20–80 % quantiles, never an expression from an earlier rated attempt, never more than
 *             maxRun expressions of the same structure type in a row.
 * STORAGE     both documents (rated attempts and the TCR state) are read, changed and written inside one
 *             navigator.locks lock, so two tabs cannot both use the last attempt or apply one result twice.
 *             This is a client-side guarantee only: anyone can edit their own browser storage. Official limits need
 *             a server that enforces them in a transaction (see the handoff).
 */
(function (root) {
  'use strict';
  const VERSION = 'rated-1', SEQ = 'seq-1';
  const CONF = {perDay: 5, staleMs: 10000, beatMs: 2000, seqLen: 60, band: 5, maxRun: 2, lenLo: 0.2, lenHi: 0.8, seenMax: 5000, keep: 500};
  const NEXT = {created: ['committed', 'invalidated'], committed: ['active', 'abandoned', 'invalidated'], active: ['completed', 'abandoned', 'invalidated'],
    completed: [], abandoned: [], invalidated: []};
  const LIVE = s => s === 'committed' || s === 'active';
  const TERMINAL = s => !NEXT[s] || NEXT[s].length === 0;

  function transition(a, to, now, extra = {}) {
    if (!a || !(NEXT[a.state] || []).includes(to)) return false;
    a.state = to; a[to] = now; Object.assign(a, extra);
    return true;
  }
  const utcDay = t => new Date(t).toISOString().slice(0, 10);
  const counted = a => a.state !== 'invalidated' && a.state !== 'created';
  function left(attempts, now, perDay = CONF.perDay) {
    const d = utcDay(now);
    return Math.max(0, perDay - attempts.filter(a => counted(a) && utcDay(a.committed || a.created) === d).length);
  }
  const nextReset = now => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) };
  const stale = (a, now, ms = CONF.staleMs) => LIVE(a.state) && now - (a.beat || 0) > ms;

  // ---- deterministic RNG from the attempt id
  function hash32(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0 } return h }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
  function structType(e) {
    if (/\\begin\{/.test(e)) return 'env';
    if (/\\(sum|int|prod|oint|bigcup|bigcap|lim)\b/.test(e)) return 'bigop';
    if (/\\[dtc]?frac\b|\\binom\b/.test(e)) return 'frac';
    if (/[_^]/.test(e)) return 'script';
    return 'flat';
  }
  // items: [{e, T, h, sid, id}], diffOf(T) → 1..99, target(k) → wanted difficulty, exclude: Set of sids
  function buildSequence(items, seedStr, {diffOf, target, n = CONF.seqLen, band = CONF.band, maxRun = CONF.maxRun, exclude = new Set()} = {}) {
    const r = rng(hash32(seedStr));
    const ok = items.filter(x => x.h && !exclude.has(x.sid || x.id));
    const byD = new Map();
    for (const x of ok) { const d = diffOf(x.T); if (!byD.has(d)) byD.set(d, []); byD.get(d).push(x) }
    const used = new Set(), out = [], types = [];
    for (let k = 0; k < n; k++) {
      const want = target(k);
      let cand = [];
      for (let w = band; !cand.length && w <= 40; w += 5)
        for (let d = Math.max(1, Math.round(want - w)); d <= Math.min(99, Math.round(want + w)); d++) for (const x of byD.get(d) || []) if (!used.has(x.sid || x.id)) cand.push(x);
      if (!cand.length) break;
      const lens = cand.map(x => x.e.length).sort((a, b) => a - b);
      const lo = lens[Math.floor(CONF.lenLo * (lens.length - 1))], hi = lens[Math.ceil(CONF.lenHi * (lens.length - 1))];
      let pool = cand.filter(x => x.e.length >= lo && x.e.length <= hi);
      if (!pool.length) pool = cand;
      const last = types.slice(-maxRun);
      if (last.length === maxRun && last.every(t => t === last[0])) { const alt = pool.filter(x => structType(x.e) !== last[0]); if (alt.length) pool = alt }
      pool.sort((a, b) => String(a.sid || a.id).localeCompare(String(b.sid || b.id)));   // same input → same order → same draw
      const x = pool[Math.floor(r() * pool.length)];
      used.add(x.sid || x.id); out.push(x); types.push(structType(x.e));
    }
    return out;
  }

  // ---- storage: {rated: {v, attempts, seen}, tcr} under one lock
  function makeStore(storage, locks, keys = {rated: 'ltx-rated', tcr: 'ltx-tcr'}, freshTcr = () => null) {
    const read = k => { try { return JSON.parse(storage.getItem(k) || 'null') } catch { return null } };
    const load = () => ({rated: read(keys.rated) || {v: VERSION, attempts: [], seen: []}, tcr: read(keys.tcr) || freshTcr()});
    const write = d => { storage.setItem(keys.rated, JSON.stringify(d.rated)); storage.setItem(keys.tcr, JSON.stringify(d.tcr)) };
    let local = Promise.resolve();
    function tx(fn) {
      const run = () => { const d = load(); const out = fn(d); if (out !== false) write(d); return out };
      if (locks && locks.request) return locks.request('ltx-rated', run);
      const p = local.then(run, run); local = p.catch(() => {}); return p;   // no Web Locks: serialised in this tab only
    }
    return {tx, load, keys};
  }

  const api = {VERSION, SEQ, CONF, NEXT, LIVE, TERMINAL, transition, utcDay, left, nextReset, stale, hash32, rng, structType, buildSequence, makeStore};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Rated = api;
})(typeof self !== 'undefined' ? self : this);
