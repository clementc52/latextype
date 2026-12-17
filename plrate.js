/* \LaTeX\text{type} contest rating M_C (plrate-1): a Weng–Lin Bayesian approximation of the Plackett–Luce model
 * (Weng & Lin, "A Bayesian Approximation Method for Online Ranking", JMLR 12, 2011, Algorithm 4), one player per team.
 *
 * Each player has a Gaussian belief N(mu, sigma²) about skill. A contest's final standing (with ties) is one
 * Plackett–Luce observation: the chance that player i finishes ahead of everyone still left is
 * exp(mu_i/c) / Σ exp(mu_s/c) over the players s not yet placed, with c² = (2/n)·Σ (sigma_s² + beta²) (see update:
 * a deliberate deviation from the paper's c² = Σ (sigma_s² + beta²), so the scale does not depend on field size). One update per
 * contest uses the whole ranking jointly, so a contest of n players is not counted as n(n−1)/2 separate games
 * (no double counting of pairwise results), and it never touches the timed-format rating M_T.
 *
 * SCALE. M_C is meant to sit on the same 1500-centred scale as the Glicko-2 rating M_T (400 points = 10:1 odds head to
 * head). beta was calibrated by simulation (plrate_unit.js: players whose contest performance has sd 209 points,
 * which is that scale): beta 123 (the value that matches Glicko exactly when sigma is 0) gave slopes 1.43 / 1.27 /
 * 1.17 for 2 / 4 / 8-player fields because sigma stays around 60–110 and enters c; beta 100 gives 1.29 / 1.09 / 0.98.
 * Two-player fields stay inflated, so ranked contests need at least 3 players. New players start at mu 1500, sigma 350.
 * Between contests sigma grows by tau per contest (skill may drift), capped at sigma0. sigma² shrinks by at most a
 * factor kappa per update so it never collapses to zero.
 * This is a model choice, calibrated only against simulated contests (sim_tcr.js); there is no real contest data yet.
 */
(function (root) {
  'use strict';
  const VERSION = 'plrate-1';
  const P = {mu0: 1500, sigma0: 350, beta: 100, tau: 8, kappa: 1e-4, sigmaMin: 30};
  const fresh = () => ({mu: P.mu0, sigma: P.sigma0, n: 0});

  // players: [{id, mu, sigma, rank}] (rank 1 = best; equal ranks are ties). Returns [{id, mu, sigma}] in input order.
  function update(players) {
    const n = players.length; if (n < 2) return players.map(p => ({id: p.id, mu: p.mu, sigma: p.sigma}));
    const sg = players.map(p => Math.min(P.sigma0, Math.sqrt(p.sigma * p.sigma + P.tau * P.tau)));
    // c² = (2/n) Σ (sigma² + beta²): equal to the paper's c² for two players; for larger fields the paper's choice
    // (the plain sum) stretches the scale by √(n/2), which would put 8-player contests on a different scale from 1v1
    const c = Math.sqrt(2 / n * players.reduce((a, p, k) => a + sg[k] * sg[k] + P.beta * P.beta, 0));
    const e = players.map(p => Math.exp((p.mu - P.mu0) / c));               // centred for numerical safety
    // C_q = Σ_{s: rank_s >= rank_q} e_s ; A_q = number of players tied with q
    const C = players.map(q => players.reduce((a, s, k) => a + (s.rank >= q.rank ? e[k] : 0), 0));
    const A = players.map(q => players.filter(s => s.rank === q.rank).length);
    return players.map((p, i) => {
      let om = 0, de = 0;
      players.forEach((q, k) => {
        if (q.rank > p.rank) return;                                          // only those placed at or above i
        const pr = e[i] / C[k];
        om += ((k === i ? 1 : 0) - pr) / A[k];
        de += (sg[i] / c) * pr * (1 - pr) / A[k];
      });
      const s2 = sg[i] * sg[i];
      const mu = p.mu + s2 / c * om;
      const sigma = Math.max(P.sigmaMin, Math.sqrt(s2 * Math.max(1 - s2 / (c * c) * de, P.kappa)));   // de already carries gamma = sigma/c
      return {id: p.id, mu, sigma};
    });
  }
  // the player's own update after a contest: me {mu, sigma}; field [{id, mu, sigma, rank}] including me (id 'me')
  function rateMe(field) { const out = update(field); return out.find(x => x.id === 'me') }
  // expected ranking probability that a finishes ahead of b (for diagnostics and simulations)
  const pAhead = (a, b) => 1 / (1 + Math.exp(-(a.mu - b.mu) / Math.sqrt(a.sigma ** 2 + b.sigma ** 2 + 2 * P.beta ** 2)));
  const api = {VERSION, P, fresh, update, rateMe, pAhead};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PLRate = api;
})(typeof self !== 'undefined' ? self : this);
