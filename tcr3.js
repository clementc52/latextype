/* \LaTeX\text{type} TCR-3 — TeX Competitive Rating, model tcr-3 (pure functions; shared by the page, the game server,
 * the simulations and the tests).
 *
 * WHAT TCR MEASURES. A player's expected competitive LaTeX proficiency on a standardized distribution D of certified
 * mathematical expressions (the rated pool, weighted by mathematical field as in W below). Proficiency is speed under a
 * time limit: how long the player needs to produce an accepted answer, relative to the expression's difficulty. A
 * failure (time ran out, skip, abandoned) is a censored observation: "would have needed more than the limit".
 *
 * OBSERVATION MODEL (censored hierarchical lognormal; van der Linden 2007 speed model with Klinkenberg-style time
 * limits). For player i, expression j (field f) in run r of mode m:
 *     log t_ij = μ_j + ψ_m + θ_i + φ_i,f + u_r + ε_ij,       ε ~ N(0, σ_E²),   u_r ~ N(0, σ_run²)
 *     μ_j = log(T_j + r0) + b_j,   b_j ~ N(b̂_j, v_j)  (item residual: prior from the corpus time model, shrunk)
 * θ_i     overall log-speed offset (negative = faster than the corpus model)
 * φ_i,f   field offset, φ ~ N(0, τ_F²) a priori (shrinkage: a field with little data stays near the overall skill)
 * u_r     run effect (form on the day): items of one run are correlated, so a run carries less information than its
 *         item count suggests. u is integrated out of every update.
 * ψ_m     population offset of a mode (pressure of a live match, etc.), estimated in calibration, not per player.
 * Solved items give the exact log time; timeouts/skips are right-censored at the limit (log P(t > limit)).
 *
 * WHY THIS IS NOT DOUBLE COUNTING. Every rated mode produces the same kind of evidence (per-expression times on
 * certified expressions, timed by the server), so all modes feed one likelihood. Wins and placings are functions of
 * the same times and are NOT added again. A deliberate loss to a friend cannot raise the friend's rating: only the
 * friend's own times count.
 *
 * FILTER. The posterior over x = (θ, φ_1..φ_F) is kept Gaussian (assumed-density filtering, as Glicko and TrueSkill do,
 * but with the exact censored-lognormal likelihood): before an event the covariance grows with time since the last
 * event (skill can change), then the event's likelihood is combined by a Laplace approximation (Newton to the
 * posterior mode of (x, u), covariance from the Hessian, u marginalized). The log-likelihood is concave (inverse Mills
 * ratio derivative in (0, 1)), so the mode is unique.
 *
 * SCALE. TCR = 1500 − K·θ_D, θ_D = θ + Σ_f w_f φ_f. K is fixed by a meaning: a TCR difference ΔR between two players
 * racing a standard ranked match (n = 10 identical expressions) gives the win probability 1/(1 + 10^(−ΔR/400))
 * near ΔR = 0. Racing on identical items, item difficulty cancels:
 *     P(win) = Φ(Δθ / S),  S² = 2σ_E²/n + 2σ_run²,   K = φ(0)/S · 1600/ln 10.
 * 1500 = types at the corpus time model's speed. RD = K·sd(θ_D).
 *
 * POLICY (not statistics, applied by the server when it builds the observations): a skip counts as a timeout; an
 * abandoned run adds the expression on screen as a timeout plus one more timeout per unused life, so abandoning a bad
 * run is never better than playing it out. Ambiguous checker results are voided (left out), never failures.
 */
(function (root) {
  'use strict';
  const VERSION = 'tcr-3', ITEMS = 'items-1';
  const FIELDS = ['analysis', 'algebra', 'combinatorics and number theory', 'logic and computer science', 'probability and statistics',
    'geometry and topology', 'applied and numerical', 'physics'];
  // standardized distribution D: field shares of the certified bank (manifest 2026-12-18, 'other' left out)
  const W = [63531, 43420, 49809, 31682, 27804, 23910, 19805, 19923].map((n, _, a) => n / a.reduce((s, x) => s + x, 0));
  const MODES = ['surv', 'timed', 'match'];
  const P = {ref: 1500, r0: 1.5, sigE: 0.45, sigRun: 0.16, mu0: 0, sd0: 0.6, tauF: 0.15, q: 0.02, qF: 0.004, raceN: 10,
    psi: {surv: 0, timed: 0, match: 0}, rdProv: 110, rdEst: 80, minEst: 5, inactiveDays: 60, vItem0: 0.0625, minT: 0.4};
  const D = 1 + FIELDS.length;
  const SQ2PI = Math.sqrt(2 * Math.PI);

  // ---------------------------------------------------------------- numerics
  function erfc(x) { const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r }
  const Phi = z => 0.5 * erfc(-z / Math.SQRT2);
  const phi = z => Math.exp(-0.5 * z * z) / SQ2PI;
  // inverse Mills ratio λ(r) = φ(r)/(1 − Φ(r)), stable for large r
  function mills(r) { if (r > 6) { const r2 = r * r; return r * (1 + 1 / r2 - 2 / (r2 * r2) + 10 / (r2 * r2 * r2)) } const q = 1 - Phi(r); return phi(r) / Math.max(q, 1e-300) }
  function logQ(r) { if (r < 5) return Math.log(Math.max(1e-300, 1 - Phi(r))); return -0.5 * r * r - Math.log(r) - 0.5 * Math.log(2 * Math.PI) + Math.log(1 - 1 / (r * r) + 3 / (r ** 4)) }
  // solve A x = b (A symmetric positive definite, n ≤ 12) and invert, by Cholesky
  function chol(A, n) { const L = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = A[i * n + j]; for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
      if (i === j) { if (s <= 1e-14) s = 1e-14; L[i * n + i] = Math.sqrt(s) } else L[i * n + j] = s / L[j * n + j] }
    return L }
  function cholSolve(L, b, n) { const y = new Float64Array(n), x = new Float64Array(n);
    for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i * n + k] * y[k]; y[i] = s / L[i * n + i] }
    for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k]; x[i] = s / L[i * n + i] }
    return x }
  function inv(A, n) { const L = chol(A, n), out = new Float64Array(n * n);
    for (let j = 0; j < n; j++) { const e = new Float64Array(n); e[j] = 1; const c = cholSolve(L, e, n); for (let i = 0; i < n; i++) out[i * n + j] = c[i] }
    return out }

  // the scale is fixed once (scale-1: σ_E 0.45, σ_run 0.12, n 10 → K ≈ 1053) so that re-estimating model variances
  // later never rescales existing ratings
  const SCALE = {version: 'scale-1', sigE: 0.45, sigRun: 0.12, raceN: 10};
  const S_RACE = (p = SCALE) => Math.sqrt(2 * p.sigE ** 2 / p.raceN + 2 * p.sigRun ** 2);
  const K = () => (1 / SQ2PI) / S_RACE(SCALE) * 1600 / Math.LN10;
  const fieldIndex = f => FIELDS.indexOf(f);

  // ---------------------------------------------------------------- state
  function fresh(p = P) {
    const S = new Array(D * D).fill(0); S[0] = p.sd0 ** 2; for (let f = 1; f < D; f++) S[f * D + f] = p.tauF ** 2;
    const modes = {}; for (const m of MODES) modes[m] = {mu: p.mu0, v: p.sd0 ** 2, n: 0, last: 0};
    return {v: VERSION, mu: new Array(D).fill(0).map((_, i) => i ? 0 : p.mu0), S, last: 0, n: 0, nBy: {surv: 0, timed: 0, match: 0},
      fieldsSeen: new Array(FIELDS.length).fill(0), modes, ids: [], peak: null, best: {}, first: 0};
  }
  // covariance growth with time: skill may change while a player is away (the rating does not decay; RD grows)
  function inflate(st, now, p = P) {
    const s = {...st, S: st.S.slice()};
    if (!st.last) return s;
    const days = Math.max(0, (now - st.last) / 864e5);
    s.S[0] += p.q * p.q * days; for (let f = 1; f < D; f++) s.S[f * D + f] = Math.min(p.tauF ** 2, s.S[f * D + f] + p.qF * p.qF * days);
    s.S[0] = Math.min(s.S[0], p.sd0 ** 2);
    return s;
  }
  const wvec = () => [1, ...W];
  function summary(st, now = st.last, p = P) {
    const s = inflate(st, now, p), w = wvec();
    let m = 0, v = 0; for (let i = 0; i < D; i++) { m += w[i] * s.mu[i]; for (let j = 0; j < D; j++) v += w[i] * w[j] * s.S[i * D + j] }
    const k = K(p), tcr = p.ref - k * m, rd = k * Math.sqrt(v);
    const fields = FIELDS.map((f, i) => { const mm = s.mu[0] + s.mu[i + 1], vv = s.S[0] + s.S[(i + 1) * D + i + 1] + 2 * s.S[i + 1];
      return {field: f, tcr: p.ref - k * mm, rd: k * Math.sqrt(Math.max(0, vv)), n: st.fieldsSeen[i]} });
    const days = st.last ? (now - st.last) / 864e5 : 0;
    const status = !st.n ? 'unrated' : rd > p.rdProv || st.n < 3 ? 'provisional' : rd <= p.rdEst && st.n >= p.minEst ? 'established' : 'provisional';
    return {version: VERSION, tcr, rd, conservative: tcr - 2 * rd, status, inactive: days > p.inactiveDays, n: st.n, nBy: st.nBy, fields,
      modes: Object.fromEntries(MODES.map(m => { const x = st.modes[m]; return [m, x.n ? {tcr: p.ref - k * x.mu, rd: k * Math.sqrt(x.v), n: x.n} : null] }))};
  }

  // ---------------------------------------------------------------- one event (a rated run, a timed set or a match)
  // obs: [{T, field, b, vb, y (log seconds), c (true = censored at y)}], mode
  function laplace(mu, S, obs, mode, p = P, withFields = true) {
    const n = mu.length, N = n + 1;                                     // x (θ, φ…) plus the run effect u
    const Sinv = inv(S, n), psi = p.psi[mode] || 0;
    const z = new Float64Array(N); for (let i = 0; i < n; i++) z[i] = mu[i];
    const rows = obs.map(o => { const fi = withFields ? fieldIndex(o.field) : -1; const s = Math.sqrt(p.sigE ** 2 + (o.vb ?? p.vItem0));
      return {fi: fi >= 0 && n > 1 ? fi + 1 : -1, s, base: Math.log(o.T + p.r0) + (o.b || 0) + psi, y: o.y, c: !!o.c} });
    let H = null;
    for (let it = 0; it < 50; it++) {
      const g = new Float64Array(N); H = new Float64Array(N * N);
      for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) { s += Sinv[i * n + j] * (z[j] - mu[j]); H[i * N + j] = -Sinv[i * n + j] } g[i] = -s }
      g[n] = -z[n] / p.sigRun ** 2; H[n * N + n] = -1 / p.sigRun ** 2;
      for (const r of rows) {
        const az = z[0] + (r.fi > 0 ? z[r.fi] : 0) + z[n], res = (r.y - r.base - az) / r.s;
        let d1, d2;
        if (r.c) { const l = mills(res); d1 = l / r.s; d2 = -l * (l - res) / (r.s * r.s) } else { d1 = res / r.s; d2 = -1 / (r.s * r.s) }
        const idx = r.fi > 0 ? [0, r.fi, n] : [0, n];
        for (const a of idx) { g[a] += d1; for (const b of idx) H[a * N + b] += d2 }
      }
      const negH = H.map(x => -x), step = cholSolve(chol(negH, N), g, N);
      let mx = 0; for (let i = 0; i < N; i++) { const s = Math.max(-1, Math.min(1, step[i])); z[i] += s; mx = Math.max(mx, Math.abs(s)) }
      if (mx < 1e-8) break;
    }
    const C = inv(H.map(x => -x), N), outS = new Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) outS[i * n + j] = C[i * N + j];
    return {mu: Array.from(z.slice(0, n)), S: outS, u: z[n]};
  }

  // ev: {id, at, mode, obs, versions?}
  function apply(st, ev, p = P) {
    if (st.ids.includes(ev.id)) return {st, applied: false};
    const before = summary(st, ev.at, p);
    // a recorded time below minT (0.4 s) is not humanly possible; it is clamped (and flagged by the server's integrity checks)
    const s0 = inflate(st, ev.at, p), obs = (ev.obs || []).filter(o => o.T > 0 && isFinite(o.y)).map(o => o.y < Math.log(p.minT) ? {...o, y: Math.log(p.minT)} : o);
    const s = {...s0, ids: [...st.ids, ev.id].slice(-5000), nBy: {...st.nBy}, fieldsSeen: st.fieldsSeen.slice(), modes: {...st.modes}, best: {...st.best}};
    if (obs.length) {
      const L = laplace(s0.mu, s0.S, obs, ev.mode, p, true);
      s.mu = L.mu; s.S = L.S; s.u = L.u;
      // the mode's own rating (internal, one dimension): same likelihood, θ only
      const m = st.modes[ev.mode] || {mu: p.mu0, v: p.sd0 ** 2, n: 0, last: 0}, days = m.last ? (ev.at - m.last) / 864e5 : 0;
      const v0 = Math.min(p.sd0 ** 2, m.v + p.q * p.q * days), L1 = laplace([m.mu], [v0], obs, ev.mode, p, false);
      s.modes[ev.mode] = {mu: L1.mu[0], v: L1.S[0], n: m.n + 1, last: ev.at};
      s.n = st.n + 1; s.nBy[ev.mode] = (st.nBy[ev.mode] || 0) + 1; s.last = ev.at; s.first = st.first || ev.at;
      for (const o of obs) { const fi = fieldIndex(o.field); if (fi >= 0) s.fieldsSeen[fi]++ }
    }
    const after = summary(s, ev.at, p);
    if (after.status === 'established' && (s.peak == null || after.tcr > s.peak)) s.peak = after.tcr;
    return {st: s, applied: true, before, after, explain: explain(before, after, obs, ev, s, p)};
  }
  function replay(events, p = P) { let s = fresh(p); for (const ev of events) s = apply(s, ev, p).st; return s }

  // probability that the player solves an expression within the limit (for predictions, previews and the simulations)
  function pSolve(st, item, limitS, mode = 'surv', now = st.last, p = P) {
    const s = inflate(st, now, p), fi = fieldIndex(item.field);
    const m = s.mu[0] + (fi >= 0 ? s.mu[fi + 1] : 0), v = s.S[0] + (fi >= 0 ? s.S[(fi + 1) * D + fi + 1] + 2 * s.S[fi + 1] : 0);
    const sd = Math.sqrt(p.sigE ** 2 + p.sigRun ** 2 + (item.vb ?? p.vItem0) + v);
    return Phi((Math.log(limitS) - Math.log(item.T + p.r0) - (item.b || 0) - (p.psi[mode] || 0) - m) / sd);
  }

  // ---------------------------------------------------------------- explanation of a change (shown after every event)
  function explain(before, after, obs, ev, s, p = P) {
    const solved = obs.filter(o => !o.c).length, failed = obs.length - solved;
    let faster = 0, slower = 0;
    for (const o of obs) if (!o.c) { const pred = Math.log(o.T + p.r0) + (o.b || 0) + (p.ref - before.tcr) / K(p); if (o.y < pred) faster++; else slower++ }
    const form = s.u == null ? 0 : Math.round(-K(p) * s.u);
    return {delta: Math.round(after.tcr - before.tcr), rdBefore: Math.round(before.rd), rdAfter: Math.round(after.rd), solved, failed, faster, slower, form,
      statusBefore: before.status, statusAfter: after.status};
  }

  // ---------------------------------------------------------------- item calibration (items-1)
  // One player's observation of item j updates the item residual b_j (Gaussian, 1-D Laplace), with the player's
  // skill treated as known up to its uncertainty. Used by the calibration pipeline (batch) and the simulations.
  function itemUpdate(item, obs1, playerMu, playerVar, p = P) {
    const v0 = item.vb ?? p.vItem0, b0 = item.b || 0, s = Math.sqrt(p.sigE ** 2 + p.sigRun ** 2 + playerVar);
    let b = b0, H = -1 / v0;
    for (let it = 0; it < 30; it++) {
      const res = (obs1.y - Math.log(item.T + p.r0) - (p.psi[obs1.mode] || 0) - playerMu - b) / s;
      let d1, d2; if (obs1.c) { const l = mills(res); d1 = l / s; d2 = -l * (l - res) / (s * s) } else { d1 = res / s; d2 = -1 / (s * s) }
      const g = -(b - b0) / v0 + d1; H = -1 / v0 + d2;
      const step = Math.max(-0.5, Math.min(0.5, -g / H)); b += step; if (Math.abs(step) < 1e-9) break;
    }
    return {b, vb: Math.max(0.0025, -1 / H)};
  }

  // ---------------------------------------------------------------- ranks (ranks-2: cardinal hierarchy)
  // Finite → ℵ₀ → ℵ₁ → ℵ₂ → ℵ₃ → ℵ₄ → ℵω. Placement uses the conservative rating TCR − 2·RD (so a high rating needs
  // evidence, not luck), an established status, and for the top ranks breadth across fields and two rated modes.
  // Thresholds from the population simulation (tools/tcr3/sim, report §7); versioned, to be recalibrated on beta data.
  const RANKS_VERSION = 'ranks-2';
  const RANKS = [
    {id: 'finite', name: 'Finite', sym: 'n', min: -Infinity},
    {id: 'a0', name: 'ℵ₀', sym: 'ℵ₀', min: 1450},
    {id: 'a1', name: 'ℵ₁', sym: 'ℵ₁', min: 1650},
    {id: 'a2', name: 'ℵ₂', sym: 'ℵ₂', min: 1850},
    {id: 'a3', name: 'ℵ₃', sym: 'ℵ₃', min: 2050, fields: 4},
    {id: 'a4', name: 'ℵ₄', sym: 'ℵ₄', min: 2250, fields: 6, modes: 2},
    {id: 'aw', name: 'ℵω', sym: 'ℵω', min: 2500, fields: 8, modes: 2, rdMax: 55, events: 30, days: 28, fieldFloor: 2200}];
  // breadth: fields with enough rated evidence (n ≥ 15 expressions) whose own conservative rating clears the floor
  function rankOf(sum, st, p = P) {
    if (!sum || sum.status !== 'established') return {rank: RANKS[0], next: RANKS[1], reasons: ['the rating is not established yet']};
    let cur = RANKS[0];
    const why = {};
    for (const r of RANKS.slice(1)) {
      const miss = [];
      if (sum.conservative < r.min) miss.push(`conservative rating ${Math.round(sum.conservative)} of ${r.min}`);
      if (r.fields) { const floor = r.fieldFloor ?? r.min - 400; const k = sum.fields.filter(f => f.n >= 15 && f.tcr - 2 * f.rd >= floor).length; if (k < r.fields) miss.push(`${k} of ${r.fields} fields at ${floor}+`) }
      if (r.modes) { const k = Object.values(sum.modes).filter(m => m && m.n >= 3).length; if (k < r.modes) miss.push(`${k} of ${r.modes} rated modes with 3+ events`) }
      if (r.rdMax && sum.rd > r.rdMax) miss.push(`RD ${Math.round(sum.rd)} above ${r.rdMax}`);
      if (r.events && sum.n < r.events) miss.push(`${sum.n} of ${r.events} rated events`);
      if (r.days && st && st.first && (st.last - st.first) / 864e5 < r.days) miss.push(`rated play over ${r.days} days`);
      why[r.id] = miss;
      if (miss.length) break;
      cur = r;
    }
    const next = RANKS[RANKS.indexOf(cur) + 1] || null;
    return {rank: cur, next, reasons: next ? why[next.id] || [] : []};
  }

  const api = {VERSION, ITEMS, SCALE, FIELDS, W, MODES, P, K, S_RACE, Phi, mills, logQ, fresh, inflate, summary, laplace, apply, replay, pSolve, itemUpdate,
    explain, RANKS, RANKS_VERSION, rankOf, fieldIndex};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TCR3 = api;
})(typeof self !== 'undefined' ? self : this);
