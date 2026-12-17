/* \LaTeX\text{type} contest format (contest-1). Pure functions: no DOM, no clock, no network; the page and the tests
 * call them with explicit times.
 *
 * FORMAT. The host picks a duration and a problem-set size. Every player gets the same problems (drawn from the room
 * seed), labelled A, B, C… from easiest to hardest by model difficulty, shown in that fixed order. Problems may be
 * attempted in any order. Each problem has a base reward (its difficulty-adjusted value). Only the first three
 * correct solvers of a problem score: 1st 100%, 2nd 60%, 3rd 30%, later solvers 0% (they still count as solved).
 * A player can hold at most one place per problem.
 *
 * ORDERING PROTOCOL (host-sequenced claims). There is no server: the host's page is the sequencer, and every solve is
 * reported by the solver's own page, so a modified client can lie. Within that limit the protocol is deterministic:
 *   1. A player's page reports each solve once as {problem: t}, t = ms since the match start on the solver's clock
 *      (the match start is the shared countdown end). Reports are part of the player's presence and are re-sent on
 *      every heartbeat, so a dropped message is repaired by the next one; a page that reloads restores them.
 *   2. The host notes when it first saw each (player, problem) report: pend[problem][pid] = {t, seen}.
 *   3. Places are assigned in order of reported t (then player id), but only once a report has SETTLED (been seen for
 *      SETTLE ms) and no unsettled report with a smaller t is waiting for that problem. This absorbs network delay
 *      up to SETTLE: two near-simultaneous solves are ordered by their own times, not by arrival order.
 *   4. An assigned place is final. A report that arrives later than SETTLE after a place was given cannot take it back.
 *   5. Reports with t outside [0, duration + LATE] or for an unknown problem are ignored (a solve after the deadline
 *      does not count; LATE only covers a solve typed before the deadline and reported just after it).
 *   6. Claims and pending reports live in the room state, so a new host (after host migration, higher epoch) starts
 *      from the last state it adopted and continues; nothing assigned is ever reassigned. A host that never saw an
 *      older state simply re-observes the players' reports, which carry their own t, so the order is the same.
 *   7. At the end (every player finished, conceded, left or timed out), all pending reports are flushed in t order.
 * Ties in the final standings: more points, then more problems solved, then less total solve time, then a shared
 * place. All of this is best effort among cooperating pages and explicitly unofficial.
 */
(function (root) {
  'use strict';
  const VERSION = 'contest-1';
  const REWARD = [1, 0.6, 0.3];
  const LETTERS = 'ABCDEFGHIJKL';
  const P = {SETTLE: 1500, LATE: 3000, maxProblems: 12};

  // items: [{id, D, base}] → problems in fixed label order (easiest first; ties by id for determinism)
  function problemSet(items) {
    return items.slice(0, P.maxProblems).map((x, k) => ({...x, k})).sort((a, b) => (a.D - b.D) || String(a.id).localeCompare(String(b.id)) || (a.k - b.k))
      .map((x, i) => ({L: LETTERS[i], id: x.id, D: x.D, base: Math.max(1, Math.round(x.base)), k: x.k}));
  }
  const reward = (base, place) => place < REWARD.length ? Math.round(base * REWARD[place]) : 0;
  const available = (base, claimed) => reward(base, claimed);
  const fresh = () => ({claims: {}, pend: {}, v: VERSION});

  // one host step. state {claims, pend}; reports {pid: {L: t}}; roster [pid…]; probs [{L}]; dur (ms); now (ms on the
  // host clock); final: flush everything. Returns a new state (the input is not modified) and whether it changed.
  function sequence(state, reports, roster, probs, dur, now, final = false) {
    const claims = {}, pend = {}; let changed = false;
    for (const L of Object.keys(state.claims || {})) claims[L] = state.claims[L].slice();
    for (const L of Object.keys(state.pend || {})) pend[L] = {...state.pend[L]};
    const known = new Set(probs.map(p => p.L)), inRoster = new Set(roster);
    for (const pid of [...roster].sort()) {
      const r = reports[pid]; if (!r) continue;
      for (const L of Object.keys(r)) {
        const t = +r[L];
        if (!known.has(L) || !Number.isFinite(t) || t < 0 || t > dur + P.LATE) continue;
        if ((claims[L] || []).some(c => c.pid === pid)) continue;             // at most one place per player per problem
        const pl = pend[L] || (pend[L] = {});
        if (!pl[pid]) { pl[pid] = {t: Math.round(t), seen: now}; changed = true }
      }
    }
    for (const L of Object.keys(pend)) {
      const q = Object.entries(pend[L]).filter(([pid]) => inRoster.has(pid)).map(([pid, x]) => ({pid, ...x}))
        .sort((a, b) => (a.t - b.t) || a.pid.localeCompare(b.pid));
      const list = claims[L] || (claims[L] = []);
      for (const x of q) {
        if (!final && now - x.seen < P.SETTLE) break;                       // an earlier report may still be in flight
        list.push({pid: x.pid, t: x.t, place: list.length}); delete pend[L][x.pid]; changed = true;
      }
      if (!Object.keys(pend[L]).length) delete pend[L];
      if (!list.length) delete claims[L];
    }
    return {state: {claims, pend, v: VERSION}, changed};
  }
  // standings from claims: points, problems solved, total solve time; sorted with the tie rules above
  function standings(claims, probs, roster) {
    const base = Object.fromEntries(probs.map(p => [p.L, p.base]));
    const rows = roster.map(pid => ({pid, pts: 0, solved: 0, time: 0, places: {}}));
    const by = Object.fromEntries(rows.map(r => [r.pid, r]));
    for (const L of Object.keys(claims || {})) for (const c of claims[L]) {
      const r = by[c.pid]; if (!r || base[L] == null) continue;
      r.pts += reward(base[L], c.place); r.solved++; r.time += c.t; r.places[L] = c.place;
    }
    rows.sort((a, b) => (b.pts - a.pts) || (b.solved - a.solved) || (a.time - b.time) || a.pid.localeCompare(b.pid));
    let place = 1;
    rows.forEach((r, k) => { if (k > 0) { const p = rows[k - 1]; if (!(p.pts === r.pts && p.solved === r.solved && p.time === r.time)) place = k + 1 } r.place = place });
    return rows;
  }
  // what a card shows for one problem
  function card(p, claims, pid, mine) {
    const list = (claims && claims[p.L]) || [];
    const myPlace = list.findIndex(c => c.pid === pid);
    return {L: p.L, D: p.D, base: p.base, now: available(p.base, list.length), claimed: list.slice(0, REWARD.length).map(c => c.pid),
      solvers: list.length, status: myPlace >= 0 ? 'placed' : mine && mine.solved ? 'reported' : mine && mine.draft ? 'draft' : 'open', place: myPlace};
  }
  const api = {VERSION, REWARD, LETTERS, P, problemSet, reward, available, fresh, sequence, standings, card};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Contest = api;
})(typeof self !== 'undefined' ? self : this);
