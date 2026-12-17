/* \LaTeX\text{type} completion-time model (versioned) — censored lognormal accelerated failure time.
 *
 *   log T_ui = b0 + b1·log Tmodel_i + a_i − θ_u + ε_ui,   ε ~ Normal(0, σ²)
 *
 * Tmodel is the hand-built feature model shipped with each equation (keystroke cost, structures, rare and ambiguous
 * commands, …); it is the cold-start baseline (b0 = 0, b1 = 1). In this browser there is one player, so θ_u is
 * absorbed into b0, and items almost never repeat, so the item effect a_i is shrunk to zero (partial pooling with no
 * data = the prior). Fitting is MAP with Gaussian priors that pull (b0, b1) toward the baseline, so a few observations
 * cannot produce wild estimates.
 *
 * Likelihood by outcome (each observation keeps its label):
 *   solved without hints     exact: log-density of log T at the observed time
 *   timeout                  right-censored at the deadline: log-survival P(T > deadline)
 *   skip, hint-assisted, pasted, abandoned   excluded from the fit (a skip is not treated as non-informative
 *                            censoring; these are kept for reporting only)
 * Separate fits per input mode (type / copy).
 * Population calibration needs trustworthy multi-user data, which only a backend can collect; nothing here claims it.
 */
(function (root) {
  'use strict';
  const VERSION = 'aft-1';
  const PRIOR = {b0: 0, b1: 1, sd0: 1.0, sd1: 0.35, s: 0.55, sdLogS: 0.5};
  const SQ2 = Math.SQRT2, LN2PI = Math.log(2 * Math.PI);
  // complementary error function (Numerical Recipes erfcc, |rel err| < 1.2e-7)
  function erfc(x) { const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r }
  const Phi = z => 0.5 * erfc(-z / SQ2);
  const logSurv = z => { const v = 0.5 * erfc(z / SQ2); return v > 1e-300 ? Math.log(v) : -z * z / 2 - Math.log(z * Math.sqrt(2 * Math.PI)) };
  // inverse normal CDF (Acklam), |rel err| < 1.2e-9
  function invPhi(p) {
    const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
    const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
    const pl = 0.02425; let q, r;
    if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1) }
    if (p > 1 - pl) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1) }
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  // usable observation: {T (model s), ms (observed ms), kind, I, lim (ms, survival deadline), im}
  function label(o) {
    if (!o || !(o.T > 0)) return 'invalid';
    if (o.kind === 'solved' && !(o.I > 0) && o.ms > 150 && o.ms < 600000) return 'exact';
    if (o.kind === 'timeout' && o.lim > 0) return 'censored';
    if (o.kind === 'solved' && o.I > 0) return 'assisted';
    if (o.kind === 'skipped') return 'skip';
    if (o.kind === 'pasted') return 'pasted';
    return 'other';
  }
  // parameters are (a, b1, log σ) with a = b0 + b1·xc: centring at the data's mean log model time removes the strong
  // b0/b1 correlation that made coordinate steps crawl (v7 audit: the uncentred fit had not converged at 60 steps)
  function logPost(th, data, xc = 0) {
    const [a, b1, ls] = th, b0 = a - b1 * xc, s = Math.exp(ls);
    let lp = -0.5 * ((b0 - PRIOR.b0) / PRIOR.sd0) ** 2 - 0.5 * ((b1 - PRIOR.b1) / PRIOR.sd1) ** 2 - 0.5 * ((ls - Math.log(PRIOR.s)) / PRIOR.sdLogS) ** 2;
    for (const d of data) {
      const mu = b0 + b1 * d.x;
      if (d.c) lp += logSurv((d.y - mu) / s);
      else { const z = (d.y - mu) / s; lp += -0.5 * z * z - ls - 0.5 * LN2PI }
    }
    return lp;
  }
  // MAP by coordinate-wise Newton steps with numerical derivatives (3 parameters: cheap and robust)
  function fit(obs, opts = {}) {
    const data = [];
    const counts = {exact: 0, censored: 0, assisted: 0, skip: 0, pasted: 0, other: 0, invalid: 0};
    for (const o of obs) {
      const l = label(o); counts[l]++;
      if (l === 'exact') data.push({x: Math.log(o.T), y: Math.log(o.ms / 1000), c: false});
      else if (l === 'censored') data.push({x: Math.log(o.T), y: Math.log(o.lim / 1000), c: true});
    }
    const xc = data.length ? data.reduce((t, d) => t + d.x, 0) / data.length : 0;
    let th = [PRIOR.b0 + PRIOR.b1 * xc, PRIOR.b1, Math.log(PRIOR.s)];
    const h = 1e-4, lp = t => logPost(t, data, xc);
    for (let it = 0; it < (opts.iters || 200); it++) {
      let moved = 0;
      for (let k = 0; k < 3; k++) {
        const f0 = lp(th), tp = th.slice(), tm = th.slice(); tp[k] += h; tm[k] -= h;
        const fp = lp(tp), fm = lp(tm), g = (fp - fm) / (2 * h), H = (fp - 2 * f0 + fm) / (h * h);
        let step = H < -1e-9 ? -g / H : g * 0.01; step = Math.max(-0.5, Math.min(0.5, step));
        let t2 = th.slice(); t2[k] += step; let tries = 0;
        while (lp(t2) < f0 && tries++ < 12) { step /= 2; t2 = th.slice(); t2[k] += step }
        if (lp(t2) >= f0) { th = t2; moved += Math.abs(step) }
      }
      if (moved < 1e-9) break;
    }
    return {version: VERSION, b0: th[0] - th[1] * xc, b1: th[1], s: Math.exp(th[2]), n: data.length, counts, fitted: data.length > 0};
  }
  const baseline = () => ({version: VERSION, b0: PRIOR.b0, b1: PRIOR.b1, s: PRIOR.s, n: 0, counts: {}, fitted: false});
  // predicted completion-time quantile (seconds) for an expression with model time T
  const quantile = (m, T, p) => Math.exp(m.b0 + m.b1 * Math.log(T) + m.s * invPhi(p));
  // personalized survival: deadline_k = reading allowance + Q_p(k)(completion time), p(k) falls slowly with progress
  const SURV = {version: 'surv-p-1', read: 2.5, p0: 0.97, pStep: 0.008, pMin: 0.72, minLimit: 3, maxLimit: 240};
  const pAt = k => Math.max(SURV.pMin, SURV.p0 - SURV.pStep * k);
  const personalLimit = (m, T, k) => Math.min(SURV.maxLimit, Math.max(SURV.minLimit, SURV.read + quantile(m, T, pAt(k))));
  // out-of-sample check with paper-level holdout: each fold leaves out whole papers
  function evaluate(obs, folds = 5) {
    const papers = [...new Set(obs.map(o => o.pid || ''))];
    const fold = pid => { let h = 0; for (const ch of String(pid)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % folds };
    let n = 0, se = 0, ae = 0, base_ae = 0, in50 = 0, in90 = 0, n50 = 0, n90 = 0, nc = 0;
    const byTier = {};
    for (let f = 0; f < folds; f++) {
      // test on every usable held-out observation: a timeout is right-censored, so it counts as outside an interval
      // whose upper end is below its deadline, and is left out of that interval's coverage when it is unknown
      const train = obs.filter(o => fold(o.pid) !== f), test = obs.filter(o => fold(o.pid) === f && label(o) === 'exact'),
        cens = obs.filter(o => fold(o.pid) === f && label(o) === 'censored');
      if (!test.length) continue;
      const m = fit(train);
      for (const o of test) {
        const y = Math.log(o.ms / 1000), mu = m.b0 + m.b1 * Math.log(o.T), e = y - mu;
        n++; se += e * e; ae += Math.abs(e); base_ae += Math.abs(y - Math.log(o.T));
        if (o.ms / 1000 <= quantile(m, o.T, 0.5)) in50++;
        if (o.ms / 1000 <= quantile(m, o.T, 0.9)) in90++;
        n50++; n90++;
        const t = o.D < 25 ? 'easy' : o.D < 50 ? 'medium' : o.D < 75 ? 'hard' : 'brutal';
        const b = byTier[t] || (byTier[t] = {n: 0, ae: 0}); b.n++; b.ae += Math.abs(e);
      }
      for (const o of cens) { const L = o.lim / 1000; if (L >= quantile(m, o.T, 0.5)) n50++; if (L >= quantile(m, o.T, 0.9)) n90++; nc++ }
    }
    for (const t in byTier) byTier[t].mae = byTier[t].ae / byTier[t].n;
    return n ? {n, papers: papers.length, rmseLog: Math.sqrt(se / n), maeLog: ae / n, baselineMaeLog: base_ae / n, cover50: in50 / n50, cover90: in90 / n90, censored: nc, byTier} : {n: 0, papers: papers.length};
  }
  const api = {VERSION, PRIOR, fit, baseline, quantile, evaluate, label, personalLimit, pAt, SURV, invPhi, Phi};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Calib = api;
})(typeof self !== 'undefined' ? self : this);
