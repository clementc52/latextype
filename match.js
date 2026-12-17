/* \LaTeX\text{type} match outcomes and player reliability (pure functions, shared by the page and the tests).
 *
 * OUTCOMES. Each rostered player ends a match in one state:
 *   NORMAL_COMPLETION      finished the race (any score, zero included)
 *   VOLUNTARY_CONCESSION   pressed concede
 *   VOLUNTARY_ABANDONMENT  left the room or the run while racing
 *   NETWORK_DISCONNECTION  connection lost, still inside the reconnection grace period (not final)
 *   DISCONNECT_TIMEOUT     grace period ran out
 *   AFK_TIMEOUT            present but made no progress for too long
 *   MATCH_CANCELLED        the whole match is void (no meaningful play)
 *   SERVER_FAILURE         reserved for the backend; never produced here
 * RECONNECTION is recorded as a flag on a player who came back within the grace period.
 *
 * ORDER. Finishers rank first, by points (equal points tie). A player still racing when every other player has
 * forfeited wins by walkover and ranks above all forfeiters. Forfeiters rank below finishers, ordered by when they
 * forfeited: the later forfeit ranks higher, equal times tie. Every client computes this from the same frozen roster
 * and the same reports, and the host publishes the result it computed, so all players see one consistent table.
 * The match is cancelled (no rating, no penalty for anyone except a reliability incident) when nobody completed a
 * single expression, or when everyone forfeited before anyone finished.
 */
(function (root) {
  'use strict';
  const POLICY = {grace: 30000, afk: 90000, immediate: 15000};
  const FINAL_FORFEIT = new Set(['VOLUNTARY_CONCESSION', 'VOLUNTARY_ABANDONMENT', 'DISCONNECT_TIMEOUT', 'AFK_TIMEOUT']);

  // roster: [{pid}], reports: {pid: {state:'racing'|'done'|'conceded'|'abandoned', pts, i, lastSeen, present, lastProgress, at, reconnected}}
  // optional tie-break key per finisher (contest: [−solved, total time]); compared element by element, smaller first
  const tbCmp = (a, b) => { if (!a || !b) return 0; for (let k = 0; k < Math.min(a.length, b.length); k++) if (a[k] !== b[k]) return a[k] - b[k]; return 0 };
  function resolve(roster, reports, now, policy = POLICY) {
    const rows = roster.map(r => {
      const x = reports[r.pid] || {state: 'racing', pts: 0, i: 0, lastSeen: 0, present: false, lastProgress: 0};
      let status, at = null;
      if (x.state === 'done') { status = 'NORMAL_COMPLETION'; at = x.at || x.lastSeen }
      else if (x.state === 'conceded') { status = 'VOLUNTARY_CONCESSION'; at = x.at || x.lastSeen }
      else if (x.state === 'abandoned') { status = 'VOLUNTARY_ABANDONMENT'; at = x.at || x.lastSeen }
      else if (!x.present) {
        if (now - x.lastSeen >= policy.grace) { status = 'DISCONNECT_TIMEOUT'; at = x.lastSeen + policy.grace }
        else status = 'NETWORK_DISCONNECTION';
      } else if (now - (x.lastProgress || x.lastSeen) >= policy.afk) { status = 'AFK_TIMEOUT'; at = (x.lastProgress || x.lastSeen) + policy.afk }
      else status = 'RACING';
      return {pid: r.pid, status, at, pts: x.pts || 0, i: x.i || 0, reconnected: !!x.reconnected, ...(x.tb ? {tb: x.tb} : {})};
    });
    const competing = rows.filter(r => r.status === 'RACING' || r.status === 'NETWORK_DISCONNECTION');
    const finishers = rows.filter(r => r.status === 'NORMAL_COMPLETION');
    const forfeits = rows.filter(r => FINAL_FORFEIT.has(r.status));
    // walkover: one player still in while everyone else forfeited
    const walkover = competing.length === 1 && finishers.length === 0 && forfeits.length === rows.length - 1 && rows.length > 1;
    const final = competing.length === 0 || walkover;
    const meaningful = rows.some(r => r.i > 0 || r.status === 'NORMAL_COMPLETION');
    const cancelled = final && (!meaningful || (finishers.length === 0 && !walkover));
    let order = [];
    if (final && !cancelled) {
      const top = walkover ? competing.map(r => ({...r, status: 'WALKOVER'})) : finishers.slice().sort((a, b) => (b.pts - a.pts) || tbCmp(a.tb, b.tb));
      const low = forfeits.slice().sort((a, b) => b.at - a.at);
      order = [...top, ...low];
      // places with ties: finishers tie on equal points, forfeiters tie on equal forfeit time
      let place = 1;
      order.forEach((r, k) => {
        if (k > 0) {
          const p = order[k - 1], bothTop = top.includes(p) && top.includes(r), bothLow = low.includes(p) && low.includes(r);
          const tie = (bothTop && !walkover && p.pts === r.pts && tbCmp(p.tb, r.tb) === 0) || (bothLow && p.at === r.at);
          if (!tie) place = k + 1;
        }
        r.place = place;
      });
    }
    return {final, cancelled, walkover, rows, order};
  }
  // pairwise results for one player against every other ranked player (1 win, .5 tie, 0 loss)
  function scoresFor(order, pid) {
    const me = order.find(r => r.pid === pid); if (!me) return [];
    return order.filter(r => r.pid !== pid).map(r => ({pid: r.pid, score: me.place < r.place ? 1 : me.place > r.place ? 0 : .5}));
  }

  /* RELIABILITY (separate from skill; never changes a rating). A qualifying incident is a ranked or casual
   * VOLUNTARY_ABANDONMENT, DISCONNECT_TIMEOUT or AFK_TIMEOUT, or a concession within the first 15 s with no progress.
   * Not incidents: ordinary losses, normal concessions, leaving a lobby, leaving after a match ended, cancelled matches
   * caused by someone else, and verified server failures. Incidents expire after 24 hours (rolling), and every 3 completed
   * matches forgive the oldest active one. Ranked cooldowns: 1st incident a warning, then 30 s, 2 min, 5 min,
   * then 15 min and 30 min. Casual rooms only warn until the 4th incident, then 30 s at most.
   * These are starting values to tune, not validated constants. In the artifact the cooldown is advisory and
   * enforced only by this browser. */
  const REL = {window: 864e5, forgiveEvery: 3,
    ranked: [0, 30e3, 120e3, 300e3, 900e3, 1800e3], casual: [0, 0, 0, 30e3]};
  function qualifies(status, ctx = {}) {
    if (status === 'VOLUNTARY_ABANDONMENT' || status === 'DISCONNECT_TIMEOUT' || status === 'AFK_TIMEOUT') return !ctx.serverFailure;
    if (status === 'VOLUNTARY_CONCESSION') return (ctx.sinceStart ?? Infinity) < POLICY.immediate && !(ctx.progress > 0);
    return false;
  }
  function active(hist, now) {
    const inc = (hist.incidents || []).filter(x => now - x.at < REL.window).sort((a, b) => a.at - b.at);
    const forgiven = Math.floor((hist.completions || 0) / REL.forgiveEvery);
    return inc.slice(Math.min(inc.length, forgiven));
  }
  function record(hist, kind, ranked, now) {
    const h = {incidents: (hist.incidents || []).filter(x => now - x.at < REL.window), completions: hist.completions || 0, until: hist.until || 0};
    // completions only forgive incidents that happened before them: settle them now, then start counting afresh
    const forgiven = Math.floor(h.completions / REL.forgiveEvery);
    h.incidents.sort((a, b) => a.at - b.at); h.incidents = h.incidents.slice(Math.min(h.incidents.length, forgiven));
    h.incidents.push({at: now, kind, ranked: !!ranked}); h.completions = 0;
    const n = active(h, now).length, sched = ranked ? REL.ranked : REL.casual;
    const cd = sched[Math.min(n - 1, sched.length - 1)] || 0;
    h.until = Math.max(h.until, now + cd);
    return {hist: h, count: n, cooldown: cd, warning: n >= 1};
  }
  function complete(hist) { return {...hist, incidents: hist.incidents || [], completions: (hist.completions || 0) + 1} }
  function cooldownLeft(hist, now) { return Math.max(0, (hist.until || 0) - now) }
  const api = {POLICY, resolve, scoresFor, REL, qualifies, record, complete, active, cooldownLeft};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MatchRules = api;
})(typeof self !== 'undefined' ? self : this);
