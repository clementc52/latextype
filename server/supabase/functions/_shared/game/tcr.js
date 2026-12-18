/* \LaTeX\text{type} TCR — TeX Competitive Rating (pure functions, shared by the page, the tests and the simulations).
 *
 * Three quantities, kept apart:
 *   S    standardized survival skill (this module)
 *   M    multiplayer skill: the existing Glicko-2 rating (glicko2.js), read, never changed here
 *   TCR  composite: TCR = w·S + (1 − w)·M, with w from a versioned weighting policy
 *
 * SCALE. S is put on the Glicko scale through head-to-head win probability, not through points. A rated survival run
 * gives an estimate δ of the player's log-speed relative to the corpus time model (δ < 0: faster than the model).
 * Two players racing a standard ranked match (n = 10 expressions) beat each other with probability
 * Φ(Δδ·√n / (σ·√2)); Glicko expects 1 / (1 + 10^(−ΔR/400)). Matching the two slopes at Δ = 0 gives
 *   K = φ(0)·√n / (σ·√2) · 1600 / ln 10        (≈ 1151 rating points per unit of log-speed at the defaults)
 * and R = 1500 − K·δ. So 1500 is "types at the model's speed", the same reference as a new Glicko rating.
 * This is an engineering calibration under the model's assumptions (lognormal times, independent expressions);
 * it is not validated against real head-to-head data.
 *
 * RUN ESTIMATE (estimator surv-est-1). Each expression of the run contributes:
 *   solved          exact:     log t ~ N(log(T + r0) + δ, σ²)          t = completion time incl. reading
 *   timeout, skip   censored:  log t > log(limit)                       (a skip counts as running out of time)
 *   abandoned       the current expression is censored at its limit, and every unused life is counted as one more
 *                   such failure, so stopping a bad run is never better than playing it out (see the simulations)
 * σ² = σ_time² + σ_item² (σ_item: uncertainty of an expression's model difficulty). Accuracy is NOT a separate term:
 * mistakes already cost time, and adding it would count the same thing twice. Cleared count, points and cumulative
 * difficulty are not used either: they are functions of the same per-expression outcomes. δ is the posterior mode
 * with a N(0, priorSd²) prior; its standard error comes from the curvature.
 *
 * UPDATE. S_new = S + g·c·tanh((R − S)/c), with g the Kalman gain rdS² / (rdS² + seR²) clipped to [α, gainMax] =
 * [0.15, 0.6]. A settled player (small rdS) moves at most α·c = 45 points per run; a new or long-inactive player at
 * most gainMax·c = 180, so a newcomer reaches their level in a few runs instead of 15+. Mean-reverting: playing more
 * does not raise S unless the runs are better than S.
 *
 * UNCERTAINTY rdS — a provisional approximation, not a calibrated posterior: rd² ← (1 − g)²·rd² + g²·seR², plus the
 * part of the surprise the tanh bound did not absorb (so a player far from S keeps a wide rd until S catches up),
 * between rdMin 30 and rdMax 350; it grows with inactivity (rd² += q²·days, q = 18). In the simulations the truth lay
 * within ±2 rd for 86–96 % of players, depending on the number of runs.
 */
(function (root) {
  'use strict';
  const VERSION = 'tcr-1', EST = 'surv-est-1', EST2 = 'surv-est-2';
  const P = {ref: 1500, alpha: 0.15, gainMax: 0.6, rdEst: 110, c: 300, sigmaTime: 0.5, sigmaItem: 0.2, r0: 1.5, priorSd: 0.6, raceN: 10,
    rd0: 350, rdMin: 30, rdMax: 350, q: 18, rdM0: 350,
    estS: {attempts: 5}, estM: {matches: 10, rd: 110}};
  const SQ2 = Math.SQRT2, PHI0 = 1 / Math.sqrt(2 * Math.PI);
  function erfc(x) { const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r }
  const Phi = z => 0.5 * erfc(-z / SQ2);
  const logSurv = z => { if (z < 5) return Math.log(Math.max(1e-300, 1 - Phi(z))); return -0.5 * z * z - Math.log(z) - 0.5 * Math.log(2 * Math.PI) };  // log P(Z > z)
  const sigma = (p = P) => Math.sqrt(p.sigmaTime ** 2 + p.sigmaItem ** 2);
  const K = (p = P) => PHI0 * Math.sqrt(p.raceN) / (sigma(p) * SQ2) * 1600 / Math.LN10;

  // obs: [{T (model s), ms, kind: 'solved'|'timeout'|'skipped', lim (ms)}], end: 'failed'|'abandoned'|'completed', livesLeft
  function runEstimate(obs, end = 'failed', livesLeft = 0, p = P) {
    const s = sigma(p), data = [];
    for (const o of obs) {
      if (!(o.T > 0)) continue;
      const mu0 = Math.log(o.T + p.r0);
      if (o.kind === 'solved' && o.ms > 0) data.push({c: false, y: Math.log(o.ms / 1000), mu0});
      else if (o.lim > 0) data.push({c: true, y: Math.log(o.lim / 1000), mu0});
    }
    if (end === 'abandoned' && obs.length) {
      const last = obs[obs.length - 1];
      for (let k = 0; k < livesLeft; k++) if (last.lim > 0) data.push({c: true, y: Math.log(last.lim / 1000), mu0: Math.log(last.T + p.r0)});
    }
    const lp = d => { let v = -0.5 * (d / p.priorSd) ** 2;
      for (const x of data) { const z = (x.y - x.mu0 - d) / s; v += x.c ? logSurv(z) : -0.5 * z * z } return v };
    let d = 0;
    for (let it = 0; it < 60; it++) {
      const h = 1e-4, f0 = lp(d), g = (lp(d + h) - lp(d - h)) / (2 * h), H = (lp(d + h) - 2 * f0 + lp(d - h)) / (h * h);
      let step = H < -1e-9 ? -g / H : g * 0.1; step = Math.max(-0.5, Math.min(0.5, step));
      let t = 0; while (lp(d + step) < f0 && t++ < 20) step /= 2;
      if (lp(d + step) < f0) break; d += step; if (Math.abs(step) < 1e-7) break;
    }
    const h = 1e-3, H = (lp(d + h) - 2 * lp(d) + lp(d - h)) / (h * h), se = H < 0 ? Math.sqrt(-1 / H) : p.priorSd;
    const k = K(p);
    return {version: EST, delta: d, seDelta: se, R: p.ref - k * d, seR: k * se, n: data.length};
  }

  /* surv-est-2 (v9, SHADOW: computed and stored next to surv-est-1, not used for S). Two estimates from one run:
   *   latent   what the run says about speed, with each kind of outcome treated as what it is:
   *              solved          exact time
   *              timeout         censored at the limit (the player was still working when time ran out)
   *              skipped         censored at the time of the skip (a weaker lower bound than the limit)
   *              abandoned       the abandoned expression censored at the time spent on it; nothing else
   *   policy   the competitive estimate, = surv-est-1 (skips count as timeouts; abandonment adds one failure per
   *            unused life), so stopping a bad run is still never better than playing it out
   * Robust uncertainty: with 4+ solved expressions the residual spread is measured; if the run is more erratic than
   * the model's σ, both standard errors grow by that factor (never shrink). Only the latent estimate is new; the
   * policy penalty is the v8 rule. Simulated comparison: sim_tcr.js (v9 section). */
  function runEstimate2(obs, end = 'failed', livesLeft = 0, p = P) {
    const s = sigma(p), data = [];
    for (const o of obs) {
      if (!(o.T > 0)) continue;
      const mu0 = Math.log(o.T + p.r0);
      if (o.kind === 'solved' && o.ms > 0) data.push({c: false, y: Math.log(o.ms / 1000), mu0});
      else if (o.kind === 'timeout' && o.lim > 0) data.push({c: true, y: Math.log(o.lim / 1000), mu0});
      else if ((o.kind === 'skipped' || o.kind === 'abandoned') && o.ms > 250) data.push({c: true, y: Math.log(o.ms / 1000), mu0});
    }
    const lp = d => { let v = -0.5 * (d / p.priorSd) ** 2;
      for (const x of data) { const z = (x.y - x.mu0 - d) / s; v += x.c ? logSurv(z) : -0.5 * z * z } return v };
    let d = 0;
    for (let it = 0; it < 60; it++) {
      const h = 1e-4, f0 = lp(d), g = (lp(d + h) - lp(d - h)) / (2 * h), H = (lp(d + h) - 2 * f0 + lp(d - h)) / (h * h);
      let step = H < -1e-9 ? -g / H : g * 0.1; step = Math.max(-0.5, Math.min(0.5, step));
      let t = 0; while (lp(d + step) < f0 && t++ < 20) step /= 2;
      if (lp(d + step) < f0) break; d += step; if (Math.abs(step) < 1e-7) break;
    }
    const h = 1e-3, H = (lp(d + h) - 2 * lp(d) + lp(d - h)) / (h * h), se = H < 0 ? Math.sqrt(-1 / H) : p.priorSd;
    const ex = data.filter(x => !x.c), k = K(p);
    const f = ex.length >= 4 ? Math.max(1, Math.sqrt(ex.reduce((a, x) => a + ((x.y - x.mu0 - d) / s) ** 2, 0) / (ex.length - 1))) : 1;
    const pol = runEstimate(obs, end, livesLeft, p);
    return {version: EST2, R: pol.R, seR: pol.seR * f, delta: pol.delta, n: pol.n, robust: f,
      latent: {delta: d, seDelta: se * f, R: p.ref - k * d, seR: k * se * f, n: data.length}};
  }

  // step size: the Kalman gain rd² / (rd² + seR²), never below α (settled players) and never above gainMax
  const gain = (rd, seR, p = P) => Math.min(p.gainMax, Math.max(p.alpha, rd * rd / (rd * rd + seR * seR)));
  const fresh = () => ({v: VERSION, S: P.ref, rdS: P.rd0, nS: 0, lastS: 0, events: [], ids: [], peak: null, w: null, tcr: null});
  const inflate = (rd, days, p = P) => Math.min(p.rdMax, Math.sqrt(rd * rd + p.q * p.q * Math.max(0, days)));
  function rdNow(st, now, p = P) { return st.lastS ? inflate(st.rdS, (now - st.lastS) / 864e5, p) : st.rdS }

  // weighting policies (versioned, replaceable)
  const POLICIES = {
    'fixed-30': () => 0.30,
    'rel-1': ({rdS, rdM}) => Math.min(0.60, Math.max(0.20, (rdM * rdM) / (rdS * rdS + rdM * rdM)))
  };
  let POLICY = 'fixed-30';
  const weight = (x, name = POLICY) => POLICIES[name](x);

  // m: {rating, rd, n} from Glicko (null when the player has no multiplayer record)
  function status(st, m, p = P) {
    const nM = m?.n || 0;
    if (!st.nS || !nM) return 'unrated';
    return st.nS >= p.estS.attempts && nM >= p.estM.matches && (m.rd ?? 350) <= p.estM.rd ? 'established' : 'provisional';
  }
  function composite(st, m, now, p = P, policy = POLICY) {
    const rdS = rdNow(st, now, p), rdM = m?.rd ?? p.rdM0, M = m?.rating ?? p.ref;
    const w = weight({rdS, rdM}, policy);
    return {S: st.S, M, rdS, rdM, w, tcr: w * st.S + (1 - w) * M, status: status(st, m, p), policy, version: VERSION};
  }

  /* ---- tcr-2 (v9, EXPERIMENTAL): TCR₃ = 0.30·S + 0.35·M_T + 0.35·M_C with fixed weights.
   *   S    survival skill (as tcr-1)        M_T  timed-format rating (the Glicko-2 rating; v8 race results included)
   *   M_C  contest rating (plrate.js)
   * Shown only when all three exist; with no contest history it is "not available", never filled in with an invented
   * M_C. tcr-1 (w·S + (1−w)·M) stays the active composite until real contest data supports the new weights.
   * Migration (migrate2): a tcr-1 document gets a tcr2 record {from: 'tcr-1', at, peak1} next to it; tcr-1's S, rdS,
   * events, ids, peak and versions are kept unchanged, and tcr-2 peaks start empty (a tcr-1 peak is not a tcr-2 one). */
  const W3 = {S: 0.30, MT: 0.35, MC: 0.35}, VERSION2 = 'tcr-2';
  function composite3(st, mT, mC, now, p = P) {
    const missing = [...(!st || !st.nS ? ['S'] : []), ...(!mT || !mT.n ? ['M_T'] : []), ...(!mC || !mC.n ? ['M_C'] : [])];
    const rdS = st ? rdNow(st, now, p) : p.rd0;
    if (missing.length) return {tcr: null, missing, version: VERSION2, experimental: true};
    const tcr = W3.S * st.S + W3.MT * mT.rating + W3.MC * mC.mu;
    const rd = Math.sqrt((W3.S * rdS) ** 2 + (W3.MT * (mT.rd ?? p.rdM0)) ** 2 + (W3.MC * (mC.sigma ?? p.rdM0)) ** 2);
    return {tcr, rd, parts: {S: st.S, M_T: mT.rating, M_C: mC.mu}, weights: W3, missing, version: VERSION2, experimental: true};
  }
  function migrate2(st1, now) {
    if (!st1 || st1.tcr2) return st1;
    return {...st1, tcr2: {v: VERSION2, from: st1.v || VERSION, at: now, peak1: st1.peak ?? null, peak: null, events: (st1.events || []).length}};
  }

  // ---- events: every change is an event with a unique id; applying the same id twice changes nothing
  // survival event: {id, at, kind:'surv', obs, end, livesLeft, versions}
  // multiplayer event: {id, at, kind:'mp', m: {rating, rd, n} after the match, versions}
  // invalidated attempt: {id, at, kind:'void', reason} — recorded, changes no rating
  // ev.m = the multiplayer record {rating, rd, n} after the event (for a survival event: the current one);
  // ev.mBefore (multiplayer events) = before the match. ev.est, when present, is a stored run estimate (replay).
  function apply(st, ev, p = P, policy = POLICY) {
    if (st.ids.includes(ev.id)) return {st, applied: false};
    const s = JSON.parse(JSON.stringify(st));
    const before = composite(s, ev.mBefore || ev.m || null, ev.at, p, policy);
    let est = null;
    if (ev.kind === 'surv') {
      est = ev.est || runEstimate(ev.obs || [], ev.end, ev.livesLeft || 0, p);
      const rd = rdNow(s, ev.at, p);
      const g = gain(rd, est.seR, p), inn = est.R - s.S, step = g * p.c * Math.tanh(inn / p.c);
      s.S = s.S + step;
      // uncertainty of S for this (fixed-gain, bounded) update: (1−g)²·rd² + g²·seR², plus the part of the surprise
      // that the bound did not absorb, so a player far from S keeps a wide rd until S catches up
      const missed = Math.max(0, Math.abs(g * inn) - Math.abs(step));
      s.rdS = Math.min(p.rdMax, Math.max(p.rdMin, Math.sqrt((1 - g) ** 2 * rd * rd + g * g * est.seR ** 2 + missed * missed)));
      s.nS++; s.lastS = ev.at;
      // shadow (v9): the latent skill from surv-est-2, same update rule, kept apart from S and never used for TCR
      if (ev.obs || ev.est?.latent) {     // replay from the stored log uses the stored latent estimate
        const e2 = ev.est?.latent ? {latent: ev.est.latent, robust: ev.est.latent.robust} : runEstimate2(ev.obs || [], ev.end, ev.livesLeft || 0, p), L = s.lat || {S: p.ref, rd: p.rd0, last: 0};
        const rdL = L.last ? inflate(L.rd, (ev.at - L.last) / 864e5, p) : L.rd, gL = gain(rdL, e2.latent.seR, p), innL = e2.latent.R - L.S, stL = gL * p.c * Math.tanh(innL / p.c);
        const missL = Math.max(0, Math.abs(gL * innL) - Math.abs(stL));
        s.lat = {S: L.S + stL, rd: Math.min(p.rdMax, Math.max(p.rdMin, Math.sqrt((1 - gL) ** 2 * rdL * rdL + gL * gL * e2.latent.seR ** 2 + missL * missL))), last: ev.at, v: EST2};
        est = {...est, latent: {R: e2.latent.R, seR: e2.latent.seR, robust: e2.robust, version: EST2}};
      }
    }
    const after = composite(s, ev.m || null, ev.at, p, policy);
    if (after.status !== 'unrated') { s.tcr = after.tcr; s.w = after.w; if (after.status === 'established' && (s.peak == null || after.tcr > s.peak)) s.peak = after.tcr }
    s.ids = [...s.ids, ev.id].slice(-5000);
    s.events = [...s.events, {id: ev.id, at: ev.at, kind: ev.kind, end: ev.end || null, reason: ev.reason || null,
      est: est ? {R: est.R, seR: est.seR, delta: est.delta, n: est.n, version: est.version || EST, ...(est.latent ? {latent: est.latent} : {})} : null, m: ev.m || null, mBefore: ev.mBefore || null,
      before: {S: before.S, M: before.M, tcr: before.tcr, status: before.status},
      after: {S: after.S, M: after.M, tcr: after.tcr, rdS: after.rdS, rdM: after.rdM, w: after.w, status: after.status},
      versions: {tcr: VERSION, est: EST, policy, ...(ev.versions || {})}}];
    return {st: s, applied: true, est, before, after};
  }
  // rebuild the aggregate from the event log (audit: the stored aggregate must equal the replay)
  function replay(events, p = P, policy = POLICY) {
    let s = fresh();
    for (const ev of events) s = apply(s, ev, p, policy).st;
    return s;
  }

  // ---- rated survival attempts: daily allowance by UTC day
  const utcDay = t => new Date(t).toISOString().slice(0, 10);
  function attemptsLeft(attempts, now, perDay) {
    const d = utcDay(now);
    return Math.max(0, perDay - attempts.filter(a => utcDay(a.committed || a.created) === d && a.state !== 'invalidated').length);
  }

  const api = {VERSION, EST, EST2, VERSION2, W3, P, K, gain, sigma, runEstimate, runEstimate2, composite3, migrate2, fresh, rdNow, inflate, POLICIES, weight, setPolicy: n => { if (POLICIES[n]) POLICY = n }, get policy() { return POLICY },
    status, composite, apply, replay, utcDay, attemptsLeft, Phi};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TCR = api;
})(typeof self !== 'undefined' ? self : this);
