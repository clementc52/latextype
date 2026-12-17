/* Glicko-2 (Glickman, "Example of the Glicko-2 system", 2013). Pure functions, no state, no I/O.
 * Used for ranked multiplayer only; solo adaptive proficiency (IRT in app.js) is a separate measure.
 * A rating period groups all ranked results a player had in that period. A player with no games in a
 * period only gains uncertainty (step 6 of the paper). Multi-player races are scored as one game against
 * each other player (win / draw / loss by final points), all inside the same period. */
(function (root) {
  'use strict';
  const Q = 173.7178;                       // scale factor between Glicko and Glicko-2 units
  const DEF = {rating: 1500, rd: 350, vol: 0.06, tau: 0.5, eps: 1e-6, rdMax: 350, provisionalRd: 110};
  const g = phi => 1 / Math.sqrt(1 + 3 * phi * phi / (Math.PI * Math.PI));
  const E = (mu, muj, phij) => 1 / (1 + Math.exp(-g(phij) * (mu - muj)));

  function newPlayer(o = {}){ return {rating: DEF.rating, rd: DEF.rd, vol: DEF.vol, ...o} }

  // games: [{rating, rd, score}] with score 1 win, .5 draw, 0 loss. Returns the player's new {rating, rd, vol}.
  function rate(p, games, opts = {}){
    const tau = opts.tau ?? DEF.tau, eps = opts.eps ?? DEF.eps;
    const mu = (p.rating - 1500) / Q, phi = p.rd / Q, sigma = p.vol;
    if (!games.length){                                       // no games this period: only uncertainty grows
      const phiS = Math.sqrt(phi * phi + sigma * sigma);
      return {rating: p.rating, rd: Math.min(opts.rdMax ?? DEF.rdMax, phiS * Q), vol: sigma};
    }
    let vInv = 0, dSum = 0;
    for (const o of games){
      const muj = (o.rating - 1500) / Q, phij = o.rd / Q, e = E(mu, muj, phij), gj = g(phij);
      vInv += gj * gj * e * (1 - e); dSum += gj * (o.score - e);
    }
    const v = 1 / vInv, delta = v * dSum;
    // step 5: new volatility by the Illinois algorithm
    const a = Math.log(sigma * sigma), d2 = delta * delta, p2 = phi * phi;
    const f = x => { const ex = Math.exp(x); return ex * (d2 - p2 - v - ex) / (2 * (p2 + v + ex) ** 2) - (x - a) / (tau * tau) };
    let A = a, B;
    if (d2 > p2 + v) B = Math.log(d2 - p2 - v);
    else { let k = 1; while (f(a - k * tau) < 0) k++; B = a - k * tau }
    let fA = f(A), fB = f(B), iter = 0;
    while (Math.abs(B - A) > eps && iter++ < 200){
      const C = A + (A - B) * fA / (fB - fA), fC = f(C);
      if (fC * fB <= 0){ A = B; fA = fB } else fA /= 2;
      B = C; fB = fC;
    }
    const sigmaN = Math.exp(A / 2);
    const phiS = Math.sqrt(p2 + sigmaN * sigmaN);
    const phiN = 1 / Math.sqrt(1 / (phiS * phiS) + 1 / v);
    const muN = mu + phiN * phiN * dSum;
    return {rating: muN * Q + 1500, rd: phiN * Q, vol: sigmaN};
  }

  // A finished race -> pairwise games for each player, using everyone's pre-race ratings (simultaneous update).
  // standings: [{id, pts}] ; ratings: {id: {rating, rd, vol}}
  function raceGames(standings, ratings){
    const out = {};
    for (const a of standings){
      out[a.id] = standings.filter(b => b.id !== a.id).map(b => ({id: b.id, rating: ratings[b.id].rating, rd: ratings[b.id].rd,
        score: a.pts > b.pts ? 1 : a.pts < b.pts ? 0 : .5}));
    }
    return out;
  }

  // Anti-farming for one rating period: drop duplicate match ids, and count at most `maxPerOpp` games against
  // the same opponent in a period (repeat games beyond that do not move the rating). With the player's own rating
  // `p`, also drop expected results of lopsided games (the favourite, expected to score above maxE, wins; the
  // underdog loses): they carry almost no information, and without this a player can climb without limit by beating
  // a much weaker opponent every day. Upsets always count.
  /* Lopsided-game filter. v8 ('lop-1') dropped a game only when the expected result happened (a win at E > .95, a loss
   * at E < .05) and kept the upsets: selecting games on their OUTCOME biases ratings toward each other (a strong
   * player who mostly meets much weaker ones keeps every rare loss and none of the wins). v9 ('lop-2', default)
   * selects on the expectation only: a game with E > maxE or E < 1 − maxE is left out whatever its result, which
   * removes the farming incentive without that bias (sim: glicko_test.js and sim_tcr.js, v9 section). */
  const LOP = 'lop-2';
  function periodGames(results, maxPerOpp = 3, p = null, maxE = 0.95, mode = LOP){
    const seen = new Set(), perOpp = {}, games = [];
    for (const r of results){
      const key = r.match + '|' + r.id; if (seen.has(key)) continue; seen.add(key);
      if (r.x) continue;                     // recorded but not rated (e.g. over the rolling weekly cap per opponent)
      if (p){ const e = 1 / (1 + Math.pow(10, -(p.rating - r.rating) / 400));
        if (mode === 'lop-1' ? ((e > maxE && r.score === 1) || (e < 1 - maxE && r.score === 0)) : (e > maxE || e < 1 - maxE)) continue }
      perOpp[r.id] = (perOpp[r.id] || 0) + 1; if (perOpp[r.id] > maxPerOpp) continue;
      games.push(r);
    }
    return games;
  }

  const provisional = p => p.rd > DEF.provisionalRd;
  const api = {DEF, LOP, newPlayer, rate, raceGames, periodGames, provisional};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Glicko2 = api;
})(typeof self !== 'undefined' ? self : this);
