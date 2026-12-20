/* \LaTeX\text{type} multiplayer rules mp-1: the three official disciplines (Speed, Endurance, Arena), their scoring,
 * standings, tie-breaks, the match state machine and the discipline ratings. Pure functions with no I/O, shared by the
 * page (to explain and display), the game server (which alone decides) and the tests and simulations
 * (tools/mp/sim_mp.js). Every constant here was chosen with the simulations in tools/mp (synthetic players: simulated
 * evidence only) and is versioned: a match stores the rules version it was played under.
 *
 * SPEED  "Outtype everyone". Everyone gets the same ordered sequence and the same fixed duration. Each expression is
 *        worth points fixed before the match from its calibrated difficulty (corpus model time T): never from what the
 *        player typed, so an equivalent or verbose spelling earns exactly the same. A player advances the moment the
 *        server accepts an answer. Highest score wins; WPM is shown but never scores.
 *        Ties: score, then expressions solved, then the earlier time the final score was reached; otherwise shared.
 * ENDURANCE "Be the last standing". One fixed difficulty category. Every round, every survivor gets the same
 *        expression at the same moment; the deadline is T(r, i) = max(m·(T_i + r0), a·(T_i + r0)·g(r)) with
 *        g(r) = γ^(r−1): difficulty stays fixed, time pressure grows, and the floor m·(T_i + r0) is below what even the
 *        fastest players need on most expressions, so every match ends. Not solving before the deadline eliminates.
 *        Simultaneous elimination: if every remaining player fails the same round, nobody is eliminated and the round
 *        is played again with a new expression at the same allowance (a reprieve, as in spelling bees); otherwise
 *        all who failed are out together and share the round, ordered by their total solve time over the rounds they
 *        cleared (lower first), then tied. A round cap (40) ends every match: survivors at the cap are ordered the same way.
 * ARENA  "Every problem is a race". Ten problems A–J open from the start for a fixed duration; free navigation;
 *        drafts are kept per problem. The first three distinct players whose complete, correct submission the server
 *        RECEIVED earliest score base × (1, 0.7, 0.4); a problem with three claims is exhausted (solving it is recorded,
 *        worth nothing). Order is by the server's receipt time of the submission that was later judged correct, never
 *        by when judging finished; a submission still being judged holds its place (later claims are provisional).
 *        Exactly equal receipt times (microseconds) are ordered by a hash of match and player: reproducible, not
 *        chosen by anyone. Standings: credit, then more first places, then more second places, then the earlier
 *        receipt time of the last credited claim; otherwise shared.
 */
(function (root) {
  'use strict';
  const VERSION = 'mp-1';
  const R0 = 1.5, MED = 12 + R0;                  // r0 of tcr-3; median corpus time of the rated pool ≈ 12 s

  const DISCIPLINES = ['speed', 'endurance', 'arena'];
  const SPEED = {
    durations: [60, 180, 300, 600], rankedDur: 180,
    minPlayers: 2, maxPlayers: 12, rankedMax: 8, n: 160,
    // difficulty blueprint by corpus model time T (seconds): a repeating cycle so every stretch mixes easy and hard
    blueprint: [[4, 8], [8, 12], [6, 10], [12, 18], [8, 12], [18, 30], [6, 10], [10, 16]],
    scheme: 'time'
  };
  const ENDURANCE = {
    bands: {easy: [4, 8], medium: [8, 14], hard: [14, 24]}, defaultBand: 'medium',
    schedule: {kind: 'geom', v: .92, a: 2.6, m: .55}, gapS: 3, maxRounds: 40, rule: 'reprieve',
    minPlayers: 2, maxPlayers: 16, rankedMax: 10
  };
  // solo Survival (surv-2): Endurance's timing without its floor, reprieve or round cap; one difficulty band per run
  const SURVIVAL = {
    version: 'surv-2', bands: ENDURANCE.bands, defaultBand: 'medium', ratedBand: 'medium', lives: 3,
    schedule: {kind: 'geom2', a: 2.6, v: .92, knee: .6, v2: .97, m: 0}
  };
  const ARENA = {
    problems: 10, letters: 'ABCDEFGHIJ'.split(''),
    bands: [[6, 12], [12, 20], [20, 32], [32, 50], [50, 90]],   // two problems from each band
    durS: 300, durations: [180, 300, 420, 600], mult: [1, .7, .4], mapping: 'time',
    minAbsolute: 4, minRanked: 6, lobby: [8, 12], maxPlayers: 16, maxTarget: 30
  };
  const RATING = {mu0: 1500, sigma0: 350, beta: 120, tau: 10, kappa: 1e-4, sigmaMin: 40, provisional: 110};

  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  // ---------------------------------------------------------------- Speed
  function speedPoints(T, scheme = SPEED.scheme){
    if (scheme === 'count') return 1;
    if (scheme === 'chars') return Math.max(1, Math.round(10 * T / 12));
    return clamp(Math.round(10 * (T + R0) / MED), 3, 60);     // ∝ expected solving time of a median player
  }
  function speedTarget(k){ return SPEED.blueprint[k % SPEED.blueprint.length] }
  // rows: [{uid, score, solved, reachedMs}] → same rows with place (1 = best; equal keys share a place)
  function speedOrder(rows){
    const key = r => [-(r.score || 0), -(r.solved || 0), r.reachedMs == null ? Infinity : r.reachedMs];
    return place(rows, key);
  }

  // ---------------------------------------------------------------- Endurance
  // contraction of the normalized allowance after r − 1 rounds. 'geom2' (solo Survival): γ per round until the allowance
  // a·g reaches the knee, then the slower γ2 per round, continuously and without a floor, so it tends to zero
  function g(r, s){
    if (s.kind === 'lin') return Math.max(0, 1 - s.v * (r - 1));
    if (s.kind === 'step') return s.v ** Math.floor((r - 1) / 3);
    if (s.kind === 'geom2'){ const rk = 1 + Math.log(s.knee / s.a) / Math.log(s.v); return r <= rk ? s.v ** (r - 1) : (s.knee / s.a) * s.v2 ** (r - rk) }
    return s.v ** (r - 1);
  }
  // normalized time allowance of round r: seconds allowed ÷ (T + r0); the floor m is Endurance's (solo Survival has none)
  const allowance = (r, s) => Math.max(s.m || 0, s.a * g(r, s));
  // seconds allowed for round r on an expression of corpus time T: the one timing rule of Endurance and solo Survival
  function timeLimit(T, r, s){
    const base = T + R0;
    return Math.max((s.m || 0) * base, s.a * base * g(r, s));
  }
  const enduranceDeadline = (T, r, s = ENDURANCE.schedule) => timeLimit(T, r, s);
  const survivalDeadline = (T, r, s = SURVIVAL.schedule) => timeLimit(T, r, s);
  // rows: [{uid, out: round eliminated in or null (still in), cumMs}] → place
  function enduranceOrder(rows){
    return place(rows, r => [-(r.out == null ? Infinity : r.out), r.cumMs || 0]);
  }
  // who is out after a round: survivors = alive uids, ok = uids that solved before the deadline
  function enduranceResolve(alive, ok, rule = ENDURANCE.rule){
    const okSet = new Set(ok), fail = alive.filter(u => !okSet.has(u));
    if (!fail.length) return {out: [], reprieve: false};
    if (fail.length === alive.length && rule === 'reprieve') return {out: [], reprieve: true};
    return {out: fail, reprieve: false};
  }

  // ---------------------------------------------------------------- Arena
  function arenaBands(bands = ARENA.bands){ const out = []; for (const b of bands) out.push(b, b); return out }
  function arenaCredit(T, mapping = ARENA.mapping){
    const x = (T + R0) / MED;
    const v = mapping === 'flat' ? 1 : mapping === 'sqrt' ? Math.sqrt(x) : x;
    return clamp(Math.round(v * 10) * 10, 50, 400);
  }
  // deterministic order for exactly equal receipt times
  function tieKey(match, uid){ let h = 2166136261; const s = match + ':' + uid; for (let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
  // accepted: [{uid, idx, recv (µs or ms number)}], pending: [{uid, idx, recv}] submissions received but not yet judged.
  // Returns per problem [{uid, place 0..2, credit, provisional}] and per player totals.
  function arenaClaims(match, problems, accepted, pending = [], mult = ARENA.mult){
    const by = problems.map(() => []), pend = problems.map(() => []);
    for (const a of accepted) if (by[a.idx]) by[a.idx].push(a);
    for (const p of pending) if (pend[p.idx]) pend[p.idx].push(p.recv);
    const cmp = (a, b) => (a.recv - b.recv) || (tieKey(match, a.uid) - tieKey(match, b.uid));
    return by.map((list, j) => {
      const seen = new Set(), out = [];
      for (const a of list.slice().sort(cmp)) { if (seen.has(a.uid)) continue; seen.add(a.uid); if (out.length >= mult.length) break;
        out.push({uid: a.uid, place: out.length, credit: Math.round(problems[j].credit * mult[out.length]), recv: a.recv, provisional: pend[j].some(t => t < a.recv)}) }
      return out;
    });
  }
  function arenaTotals(claims){
    const t = {};
    claims.forEach(list => list.forEach(c => { const x = t[c.uid] || (t[c.uid] = {score: 0, c: [0, 0, 0], lastRecv: 0}); x.score += c.credit; x.c[c.place]++; x.lastRecv = Math.max(x.lastRecv, c.recv) }));
    return t;
  }
  function arenaOrder(rows){ return place(rows, r => [-(r.score || 0), -(r.c?.[0] || 0), -(r.c?.[1] || 0), r.score ? r.lastRecv || 0 : 0]) }

  // ---------------------------------------------------------------- shared
  function place(rows, key){
    const k = rows.map(r => key(r)), idx = rows.map((_, i) => i).sort((a, b) => cmpKey(k[a], k[b]));
    const out = rows.map(r => ({...r}));
    idx.forEach((i, n) => { out[i].place = n && cmpKey(k[idx[n - 1]], k[i]) === 0 ? out[idx[n - 1]].place : n + 1 });
    return out.sort((a, b) => a.place - b.place);
  }
  function cmpKey(a, b){ for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return 0 }

  // ---------------------------------------------------------------- match state machine
  // lobby → ready → countdown → active → finalizing → results; reconnecting is per player, not a match state;
  // cancelled (not enough ready players, nobody played) and failed (server error) are terminal for the match.
  const STATES = ['lobby', 'ready', 'countdown', 'active', 'finalizing', 'results', 'cancelled', 'failed'];
  const NEXT = {lobby: ['ready', 'cancelled'], ready: ['countdown', 'lobby', 'cancelled'], countdown: ['active', 'cancelled', 'failed'],
    active: ['finalizing', 'failed'], finalizing: ['results', 'failed'], results: ['lobby'], cancelled: ['lobby'], failed: ['lobby']};
  const canMove = (a, b) => (NEXT[a] || []).includes(b);
  const minPlayers = (disc, ranked) => disc === 'arena' ? (ranked ? ARENA.minRanked : ARENA.minAbsolute) : disc === 'speed' ? SPEED.minPlayers : ENDURANCE.minPlayers;
  const maxPlayers = (disc, ranked) => disc === 'arena' ? ARENA.maxPlayers : disc === 'speed' ? (ranked ? SPEED.rankedMax : SPEED.maxPlayers) : (ranked ? ENDURANCE.rankedMax : ENDURANCE.maxPlayers);
  // ranked rooms use these settings only; casual hosts may change the listed ones
  const RANKED_CFG = {
    speed: {dur: SPEED.rankedDur, band: 'mixed'},
    endurance: {band: ENDURANCE.defaultBand},
    arena: {dur: ARENA.durS}
  };
  function casualCfg(disc, c = {}){
    const out = {...RANKED_CFG[disc]};
    if (disc === 'speed' && SPEED.durations.includes(+c.dur)) out.dur = +c.dur;
    if (disc === 'endurance' && ENDURANCE.bands[c.band]) out.band = c.band;
    if (disc === 'arena' && ARENA.durations.includes(+c.dur)) out.dur = +c.dur;
    out.cap = clamp(+c.cap || maxPlayers(disc, false), minPlayers(disc, false), maxPlayers(disc, false));
    out.spectators = c.spectators !== false;
    return out;
  }

  // ---------------------------------------------------------------- matchmaking window (on the 1500 scale)
  // a queue entry accepts opponents within base + rate·(seconds waited), never beyond wide
  const MM = {base: 120, rate: 6, wide: 700, minWaitS: 8, staleS: 20};
  const mmWindow = waitS => Math.min(MM.wide, MM.base + MM.rate * Math.max(0, waitS));

  // ---------------------------------------------------------------- discipline ratings
  // Weng & Lin (JMLR 2011). Bradley–Terry with full pairs (Algorithm 1 with the BT likelihood) treats every pair in a
  // match as independent, so a 30-player match moves ratings far more than a duel and becomes overconfident; the
  // Plackett–Luce version (Algorithm 4) uses the whole ranking jointly. The shipped update (discUpdate) is the
  // Plackett–Luce version with c² = (2/n)·Σ(σ² + β²) and each player's total update shrunk by 1/√(n−1)·√1 so that
  // its information grows like √(n−1) rather than (n−1): the simulation (tools/mp/sim_mp.js, part ratings) picks it
  // by calibration slope by lobby size. Each player: N(μ, σ²); conservative = μ − 2σ.
  function wlPL(ps, rank, o = {}){
    const n = ps.length, beta = o.beta || RATING.beta, kappa = RATING.kappa;
    if (n < 2) return ps.map(p => ({mu: p.mu, sigma: p.sigma}));
    const sg = ps.map(p => Math.min(RATING.sigma0, Math.sqrt(p.sigma ** 2 + (o.tau ?? RATING.tau) ** 2)));
    let c2 = sg.reduce((s, x) => s + x * x + beta * beta, 0); if (o.scale === '2n') c2 *= 2 / n;
    const c = Math.sqrt(c2), e = ps.map(p => Math.exp((p.mu - 1500) / c));
    const sumQ = ps.map((_, q) => ps.reduce((s, _x, j) => s + (rank[j] >= rank[q] ? e[j] : 0), 0));
    const A = ps.map((_, q) => rank.filter(r => r === rank[q]).length);
    return ps.map((p, i) => {
      let om = 0, de = 0;
      for (let q = 0; q < n; q++) { if (rank[q] > rank[i]) continue; const quo = e[i] / sumQ[q]; om += (q === i ? 1 - quo : -quo) / A[q]; de += quo * (1 - quo) / A[q] }
      const s2 = sg[i] ** 2, damp = o.damp ? 1 / Math.sqrt(Math.max(1, n - 1)) : 1;
      return {mu: p.mu + damp * s2 / c * om, sigma: Math.max(RATING.sigmaMin, Math.sqrt(s2 * Math.max(1 - damp * (sg[i] / c) * s2 / c2 * de, kappa)))};
    });
  }
  function wlBT(ps, rank, o = {}){
    const beta = o.beta || RATING.beta, kappa = RATING.kappa;
    const sg = ps.map(p => Math.min(RATING.sigma0, Math.sqrt(p.sigma ** 2 + RATING.tau ** 2)));
    return ps.map((p, i) => {
      let om = 0, de = 0;
      ps.forEach((q, j) => { if (i === j) return; const c = Math.sqrt(sg[i] ** 2 + sg[j] ** 2 + 2 * beta * beta), pi = 1 / (1 + Math.exp((q.mu - p.mu) / c));
        const s = rank[i] < rank[j] ? 1 : rank[i] === rank[j] ? .5 : 0, gam = sg[i] / c; om += sg[i] ** 2 / c * (s - pi); de += gam * (sg[i] / c) ** 2 * pi * (1 - pi) });
      return {mu: p.mu + om, sigma: Math.max(RATING.sigmaMin, Math.sqrt(sg[i] ** 2 * Math.max(1 - de, kappa)))};
    });
  }
  const discUpdate = (ps, rank) => wlPL(ps, rank, {beta: RATING.beta, scale: '2n', damp: true});
  const freshRating = () => ({mu: RATING.mu0, sigma: RATING.sigma0, n: 0});
  const conservative = r => Math.round(r.mu - 2 * r.sigma);
  const discStatus = r => !r || !r.n ? 'unrated' : r.sigma > RATING.provisional ? 'provisional' : 'established';

  const api = {VERSION, R0, DISCIPLINES, SPEED, ENDURANCE, ARENA, RATING, MM, STATES, NEXT, RANKED_CFG,
    speedPoints, speedTarget, speedOrder, enduranceDeadline, enduranceOrder, enduranceResolve, g, allowance, timeLimit, SURVIVAL, survivalDeadline,
    arenaBands, arenaCredit, arenaClaims, arenaTotals, arenaOrder, tieKey, place,
    canMove, minPlayers, maxPlayers, casualCfg, mmWindow, wlPL, wlBT, discUpdate, freshRating, conservative, discStatus};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MPRules = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
