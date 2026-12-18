/* Multiplayer discipline simulations (sim-mp-1). Reproducible (seeded), synthetic players only: SIMULATED EVIDENCE,
 * not evidence about real people or real matches.
 *
 *   node tools/mp/sim_mp.js --items /path/items.json [--seed 1] [--part speed|endurance|arena|ratings|all] [--out r.json]
 *
 * WORLD (same time model as tcr-3, tools/tcr3/sim.js). Items: a sample of the real rated pool (corpus model time T)
 * with a hidden residual b_j ~ N(0, 0.25²). Player i: log-speed θ_i ~ N(0.1, 0.35²) (lower = faster), consistency
 * σ_i ~ 0.45·exp(N(0, 0.15²)), error rate e_i ~ U(0, 0.15) (a wrong submission costs 30–100 % more time).
 * Time on item j: t = (T_j + 1.5)·exp(b_j + θ_i + σ_i·z), plus the error penalty. Network: one-way latency per player
 * lognormal, median 60 ms (10 % of players median 250 ms), jitter sd 25 % of it.
 *
 * SPEED: durations 60/180/300/600 s, points schemes (count, chars ∝ T, time ∝ T + r0 [the shipped choice]); reliability
 * = Spearman(score, true skill) and test–retest between two matches of the same 8 players; a "skipper" who skips every
 * item whose expected time is above 1.6× the median: gain in percentile vs playing honestly.
 * ENDURANCE: deadline T(r, i) = max(m·(T_i + r0), a·(T_i + r0)·g(r)), schedules geometric γ^(r−1), linear 1 − δ(r−1),
 * step (every 3 rounds × γ³); simultaneous-elimination rules: "all out" (everyone who failed is out, tie by
 * cumulative time) vs "reprieve" (if every survivor fails the same round, nobody is out and the round repeats with a
 * new expression at the same allowance); round cap 40. Metrics: duration, rounds, P(strongest player wins), Spearman,
 * cap reached, ties.
 * ARENA: lobbies 4–30, 10 problems (two from each of 5 difficulty bands), first three distinct solvers score base ×
 * multiplier; credit mappings (time ∝ T + r0, sqrt, flat) and multiplier sets; strategies easiest-first, hardest-first,
 * value-first, rate-greedy (credit still available / own expected time), board order, random. Drafts persist, so a
 * player who leaves an exhausted problem keeps the progress made. Metrics: deviator advantage (one player with a
 * different strategy among 7 rate-greedy players of equal skill), mixed-lobby strategy percentiles, Spearman(score,
 * skill), share of the winner's score from one problem, share of players with zero, receipt-order flips caused by
 * latency, comeback rate (midpoint rank vs final).
 * RATINGS: discipline ratings from final places in matches of 2–30 players; models: Elo on all pairs (K/(n−1)),
 * Weng–Lin Plackett–Luce (paper's c), Weng–Lin PL with c² scaled by 2/n (plrate-1), Weng–Lin Bradley–Terry full pairs,
 * Glicko-2 with each opponent as one game in a rating period. Metrics: Spearman vs truth, pairwise log loss and
 * calibration slope by lobby size (predicted before the update), inflation (mean drift), spurious spread of equal-skill
 * players after 40 matches of size n.
 */
'use strict';
const fs = require('fs'), path = require('path');
const A = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, v) => (x.startsWith('--') && a.push([x.slice(2), v[i + 1]]), a), []));
const SEED = +A.seed || 1, PART = A.part || 'all';
const ITEMS = JSON.parse(fs.readFileSync(A.items || '/home/user/work/mp/items.json'));
const ROOT = path.join(__dirname, '..', '..');
const MP = require(path.join(ROOT, 'mp.js'));

let s0 = SEED * 2654435761 % 2147483647 || 1;
const rnd = () => (s0 = (s0 * 48271) % 2147483647) / 2147483647;
const randn = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) };
const R0 = 1.5;
const mean = a => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))) };
function ranks(a){ const idx = a.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]), r = Array(a.length); let i = 0; while (i < idx.length){ let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2; i = j + 1 } return r }
function spearman(a, b){ const ra = ranks(a), rb = ranks(b), ma = mean(ra), mb = mean(rb); let n = 0, da = 0, db = 0; for (let i = 0; i < a.length; i++){ n += (ra[i] - ma) * (rb[i] - mb); da += (ra[i] - ma) ** 2; db += (rb[i] - mb) ** 2 } return da && db ? n / Math.sqrt(da * db) : 0 }
const r3 = x => Math.round(x * 1000) / 1000;

function player(over = {}){
  const fast = rnd() < .1;
  return {th: 0.1 + 0.35 * randn(), sg: 0.45 * Math.exp(0.15 * randn()), e: rnd() * .15, lat: (fast ? .25 : .06) * Math.exp(.4 * randn()), ...over};
}
const item = it => ({T: it.T, b: 0.25 * randn()});
const pickItem = (lo, hi) => { for (;;){ const it = ITEMS[Math.floor(rnd() * ITEMS.length)]; if (it.T >= lo && it.T < hi) return item(it) } };
function solveTime(p, it){ let t = (it.T + R0) * Math.exp(it.b + p.th + p.sg * randn()); if (rnd() < p.e) t *= 1.3 + .7 * rnd(); return Math.max(.4, t) }
const latency = p => Math.max(.005, p.lat * (1 + .25 * randn()));

// ---------------------------------------------------------------- SPEED
function speedSeq(n){ const out = []; for (let k = 0; k < n; k++){ const band = MP.SPEED.blueprint[k % MP.SPEED.blueprint.length]; out.push(pickItem(band[0], band[1])) } return out }
function speedRun(p, seq, dur, scheme, skipper){
  let t = 0, score = 0, k = 0, solved = 0;
  const medT = 12 + R0;
  while (k < seq.length){
    const it = seq[k], pts = MP.speedPoints(it.T, scheme);
    if (skipper && (it.T + R0) > 1.6 * medT){ t += 1.2; k++; if (t >= dur) break; continue }     // reading + skip key
    const st = solveTime(p, it);
    if (t + st > dur) break;
    t += st; score += pts; solved++; k++;
  }
  return {score, solved};
}
function simSpeed(){
  const out = {};
  for (const dur of [60, 180, 300, 600]) for (const scheme of ['count', 'chars', 'time']){
    const rho = [], retest = [], skipGain = [], ties = [];
    for (let m = 0; m < 300; m++){
      const ps = Array.from({length: 8}, () => player());
      const seqA = speedSeq(400), seqB = speedSeq(400);
      const a = ps.map(p => speedRun(p, seqA, dur, scheme).score), b = ps.map(p => speedRun(p, seqB, dur, scheme).score);
      rho.push(spearman(a, ps.map(p => -p.th))); retest.push(spearman(a, b));
      ties.push(a.length - new Set(a).size);
      // skipper: player 0 plays the same match again as a skipper; percentile change
      const honest = a[0], sk = speedRun(ps[0], seqA, dur, scheme, true).score;
      const pct = v => a.filter((x, i) => i && x < v).length / 7;
      skipGain.push(pct(sk) - pct(honest));
    }
    out[`${dur}s/${scheme}`] = {rho: r3(mean(rho)), retest: r3(mean(retest)), tiesPerMatch: r3(mean(ties)), skipperPercentileGain: r3(mean(skipGain))};
  }
  return out;
}

// ---------------------------------------------------------------- ENDURANCE
function endRun(ps, sched, rule, cfg = MP.ENDURANCE){
  const alive = new Set(ps.map((_, i) => i)), cum = ps.map(() => 0), out = ps.map(() => null);
  let r = 1, time = 0, reprieves = 0, capped = false;
  const lo = cfg.bands[cfg.defaultBand][0], hi = cfg.bands[cfg.defaultBand][1];
  for (; r <= cfg.maxRounds && alive.size > 1; r++){
    const it = pickItem(lo, hi), lim = MP.enduranceDeadline(it.T, r, sched);
    const t = [...alive].map(i => [i, solveTime(ps[i], it) + latency(ps[i])]);
    const ok = t.filter(([, x]) => x <= lim), fail = t.filter(([, x]) => x > lim);
    time += cfg.gapS + (fail.length ? lim : Math.max(...ok.map(([, x]) => x)));
    ok.forEach(([i, x]) => cum[i] += x);
    if (!ok.length && rule === 'reprieve'){ reprieves++; continue }
    for (const [i] of fail){ alive.delete(i); out[i] = {round: r, cum: cum[i]} }
  }
  if (alive.size > 1) capped = true;
  for (const i of alive) out[i] = {round: cfg.maxRounds + 1, cum: cum[i]};
  // place: later round first, then lower cumulative time of cleared rounds
  const order = ps.map((_, i) => i).sort((a, b) => (out[b].round - out[a].round) || (out[a].cum - out[b].cum));
  const place = Array(ps.length); order.forEach((i, k) => place[i] = k);
  return {place, rounds: r - 1, time, capped, reprieves, winnerTied: false};
}
function simEndurance(){
  const out = {};
  const scheds = [['geom', .95], ['geom', .92], ['geom', .9], ['geom', .85], ['lin', .03], ['lin', .05], ['step', .85]];
  for (const n of [2, 4, 8, 12]) for (const [kind, v] of scheds) for (const rule of ['allout', 'reprieve']){
    const sched = {...MP.ENDURANCE.schedule, kind, v};
    const dur = [], rounds = [], best = [], rho = [], cap = [], rep = [];
    for (let m = 0; m < 400; m++){
      const ps = Array.from({length: n}, () => player());
      const res = endRun(ps, sched, rule);
      dur.push(res.time); rounds.push(res.rounds); cap.push(res.capped ? 1 : 0); rep.push(res.reprieves);
      const bi = ps.reduce((b, p, i) => p.th < ps[b].th ? i : b, 0); best.push(res.place[bi] === 0 ? 1 : 0);
      rho.push(spearman(res.place.map(x => -x), ps.map(p => -p.th)));
    }
    out[`n${n}/${kind}${v}/${rule}`] = {minutes: r3(mean(dur) / 60), minutesP90: r3(dur.sort((a, b) => a - b)[Math.floor(dur.length * .9)] / 60), rounds: r3(mean(rounds)),
      bestWins: r3(mean(best)), rho: r3(mean(rho)), capReached: r3(mean(cap)), reprievesPerMatch: r3(mean(rep))};
  }
  return out;
}

// ---------------------------------------------------------------- ARENA
const STRATS = ['easy', 'hard', 'value', 'rate', 'order', 'random'];
function arenaRun(ps, strat, cfg){
  const probs = MP.arenaBands(cfg.bands || MP.ARENA.bands).map(([lo, hi]) => pickItem(lo, hi));
  const credit = probs.map(p => MP.arenaCredit(p.T, cfg.mapping));
  const mult = cfg.mult, D = cfg.dur, n = ps.length;
  const need = ps.map(p => probs.map(it => solveTime(p, it)));       // full working time per problem
  const left = need.map(r => r.slice());                              // remaining (drafts persist)
  const claims = probs.map(() => []);                                 // [{i, recv}]
  const done = ps.map(() => new Set()), score = ps.map(() => 0), mid = ps.map(() => 0);
  const exp = (i, j) => (probs[j].T + R0) * Math.exp(ps[i].th);       // a player's expectation (knows own skill)
  const avail = j => claims[j].length < mult.length ? credit[j] * mult[claims[j].length] : 0;
  const order = ps.map(() => probs.map((_, j) => j).sort(() => rnd() - .5));
  function choose(i){
    const c = probs.map((_, j) => j).filter(j => !done[i].has(j) && avail(j) > 0);
    if (!c.length) return -1;
    const s = strat[i];
    if (s === 'easy') return c.sort((a, b) => probs[a].T - probs[b].T)[0];
    if (s === 'hard') return c.sort((a, b) => probs[b].T - probs[a].T)[0];
    if (s === 'value') return c.sort((a, b) => avail(b) - avail(a))[0];
    if (s === 'rate') return c.sort((a, b) => avail(b) / (left[i][b] / need[i][b] * exp(i, b)) - avail(a) / (left[i][a] / need[i][a] * exp(i, a)))[0];
    if (s === 'order') return c[0];
    return order[i].find(j => c.includes(j));
  }
  // event loop: each player works on one problem; when a problem becomes exhausted, smart players switch
  const cur = ps.map((_, i) => choose(i)), since = ps.map(() => 0);
  let t = 0; const pending = [];   // submissions in flight [{i, j, recv}]
  let midDone = false;
  for (let guard = 0; guard < 10000; guard++){
    let nt = D, who = -1;
    cur.forEach((j, i) => { if (j >= 0){ const f = since[i] + left[i][j]; if (f < nt){ nt = f; who = i } } });
    const np = pending.length ? Math.min(...pending.map(x => x.recv)) : Infinity;
    if (!midDone && D / 2 <= Math.min(nt, np)){ midDone = true; score.forEach((x, i) => mid[i] = x) }
    if (np <= nt && np < D){
      const k = pending.findIndex(x => x.recv === np), x = pending.splice(k, 1)[0]; t = np;
      if (claims[x.j].length < mult.length && !claims[x.j].some(c => c.i === x.i)){ score[x.i] += credit[x.j] * mult[claims[x.j].length]; claims[x.j].push({i: x.i, recv: x.recv, fin: x.fin}) }
      // players working on a now exhausted problem move on (rational strategies only)
      if (claims[x.j].length >= mult.length) cur.forEach((j, i) => { if (j === x.j && strat[i] !== 'order'){ left[i][j] -= t - since[i]; since[i] = t; cur[i] = choose(i) } });
      continue;
    }
    if (who < 0 || nt >= D) break;
    t = nt; const j = cur[who]; left[who][j] = 0; done[who].add(j);
    pending.push({i: who, j, recv: t + latency(ps[who]), fin: t});
    since[who] = t; cur[who] = choose(who);
  }
  // latency flips: order by finish time vs by receipt time
  let flips = 0, pairs = 0;
  for (const c of claims) for (let a = 0; a < c.length; a++) for (let b = a + 1; b < c.length; b++){ pairs++; if (c[a].fin > c[b].fin) flips++ }
  const winner = score.indexOf(Math.max(...score));
  const byProb = probs.map((_, j) => claims[j].filter(c => c.i === winner).reduce((s, c, k) => s + credit[j] * mult[claims[j].indexOf(c)], 0));
  if (!midDone) score.forEach((x, i) => mid[i] = x);
  const lastClaim = Math.max(0, ...claims.flat().map(c => c.recv));
  return {score, mid, flips, pairs, lastClaim, exhausted: claims.filter(c => c.length >= mult.length).length, concentration: Math.max(...byProb) / (score[winner] || 1), zero: score.filter(x => !x).length / n};
}
function simArena(){
  const out = {deviator: {}, mixed: {}, sizes: {}, duration: {}};
  const base = {dur: MP.ARENA.durS, mult: MP.ARENA.mult, mapping: MP.ARENA.mapping};
  // deviator test: 8 players of equal skill (θ 0.1, same consistency), 7 rate-greedy, 1 deviator
  for (const cfgName of ['shipped', 'm1.6.3', 'm1.8.6', 'flat', 'sqrt']){
    const cfg = {...base, ...(cfgName === 'm1.6.3' ? {mult: [1, .6, .3]} : cfgName === 'm1.8.6' ? {mult: [1, .8, .6]} : cfgName === 'flat' ? {mapping: 'flat'} : cfgName === 'sqrt' ? {mapping: 'sqrt'} : {})};
    const row = {};
    for (const s of STRATS){
      const pct = [];
      for (let m = 0; m < 400; m++){
        const ps = Array.from({length: 8}, () => player({th: .1, sg: .45, e: .07}));
        const st = ps.map((_, i) => i === 0 ? s : 'rate');
        const r = arenaRun(ps, st, cfg);
        pct.push(r.score.filter((x, i) => i && x < r.score[0]).length / 7 + r.score.filter((x, i) => i && x === r.score[0]).length / 14);
      }
      row[s] = r3(mean(pct));
    }
    out.deviator[cfgName] = row;
  }
  // mixed lobbies: random skills and strategies, mean percentile by strategy (equal skill distribution by design)
  const acc = Object.fromEntries(STRATS.map(s => [s, []]));
  for (let m = 0; m < 1500; m++){
    const ps = Array.from({length: 8}, () => player()), st = ps.map(() => STRATS[Math.floor(rnd() * STRATS.length)]);
    const r = arenaRun(ps, st, base);
    ps.forEach((_, i) => acc[st[i]].push(r.score.filter((x, k) => k !== i && x < r.score[i]).length / 7));
  }
  out.mixed = Object.fromEntries(STRATS.map(s => [s, r3(mean(acc[s]))]));
  // duration and difficulty bands: share of the 30 scoring slots claimed, problems exhausted, minutes to the last claim
  for (const [bn, bands] of [['shipped', MP.ARENA.bands], ['short', [[3, 7], [7, 11], [11, 16], [16, 26], [26, 60]]]]) for (const dur of [180, 300, 420, 600]){
    const ex = [], last = [], rho = [];
    for (let m = 0; m < 300; m++){ const ps = Array.from({length: 8}, () => player()), st = ps.map(() => ['rate', 'value', 'easy', 'order'][Math.floor(rnd() * 4)]);
      const r = arenaRun(ps, st, {...base, dur, bands}); ex.push(r.exhausted); last.push(r.lastClaim / 60); rho.push(spearman(r.score, ps.map(p => -p.th))) }
    out.duration[bn + '/' + dur + 's'] = {exhausted: r3(mean(ex)), lastClaimMin: r3(mean(last)), rho: r3(mean(rho))};
  }
  // lobby sizes with mixed sensible strategies
  for (const n of [4, 6, 8, 12, 16, 30]){
    const rho = [], conc = [], zero = [], flips = [], ex = [], comeback = [];
    for (let m = 0; m < 300; m++){
      const ps = Array.from({length: n}, () => player()), st = ps.map(() => ['rate', 'value', 'easy', 'order'][Math.floor(rnd() * 4)]);
      const r = arenaRun(ps, st, base);
      rho.push(spearman(r.score, ps.map(p => -p.th))); conc.push(r.concentration); zero.push(r.zero); if (r.pairs) flips.push(r.flips / r.pairs); ex.push(r.exhausted);
      comeback.push(1 - spearman(r.mid, r.score));
    }
    out.sizes['n' + n] = {rho: r3(mean(rho)), winnerTopProblemShare: r3(mean(conc)), zeroScoreShare: r3(mean(zero)), latencyFlipRate: r3(mean(flips)), exhausted: r3(mean(ex)), midToFinalReorder: r3(mean(comeback))};
  }
  return out;
}

// ---------------------------------------------------------------- RATINGS (discipline ratings from places)
const Phi = x => .5 * (1 + erf(x / Math.SQRT2));
function erf(x){ const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + .3275911 * x); return s * (1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - .284496736) * t + .254829592) * t * Math.exp(-x * x)) }
const MODELS = {
  'elo-pairs': {init: () => ({mu: 1500, n: 0}), p: (a, b) => 1 / (1 + 10 ** ((b.mu - a.mu) / 400)),
    update(ps, rank){ const n = ps.length, K = 32 * 2 / n, d = ps.map(() => 0);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j){ const s = rank[i] < rank[j] ? 1 : rank[i] === rank[j] ? .5 : 0; d[i] += K * (s - this.p(ps[i], ps[j])) }
      return ps.map((p, i) => ({mu: p.mu + d[i], n: p.n + 1})) }},
  'wl-pl': {init: () => ({mu: 1500, sigma: 350}), p: (a, b) => 1 / (1 + Math.exp((b.mu - a.mu) / Math.sqrt(a.sigma ** 2 + b.sigma ** 2 + 2 * 120 ** 2))),
    update(ps, rank){ return MP.wlPL(ps, rank, {beta: 120, scale: 'paper'}) }},
  'wl-pl-2n': {init: () => ({mu: 1500, sigma: 350}), p: (a, b) => 1 / (1 + Math.exp((b.mu - a.mu) / Math.sqrt(a.sigma ** 2 + b.sigma ** 2 + 2 * 120 ** 2))),
    update(ps, rank){ return MP.wlPL(ps, rank, {beta: 120, scale: '2n'}) }},
  'wl-bt-full': {init: () => ({mu: 1500, sigma: 350}), p: (a, b) => 1 / (1 + Math.exp((b.mu - a.mu) / Math.sqrt(a.sigma ** 2 + b.sigma ** 2 + 2 * 120 ** 2))),
    update(ps, rank){ return MP.wlBT(ps, rank, {beta: 120}) }},
  'wl-pl-damp': {init: () => ({mu: 1500, sigma: 350}), p: (a, b) => 1 / (1 + Math.exp((b.mu - a.mu) / Math.sqrt(a.sigma ** 2 + b.sigma ** 2 + 2 * 120 ** 2))),
    update(ps, rank){ return MP.wlPL(ps, rank, {beta: 120, scale: 'paper', damp: true}) }},
  'wl-pl-2n-damp (shipped)': {init: () => ({mu: 1500, sigma: 350}), p: (a, b) => 1 / (1 + Math.exp((b.mu - a.mu) / Math.sqrt(a.sigma ** 2 + b.sigma ** 2 + 2 * MP.RATING.beta ** 2))),
    update(ps, rank){ return MP.discUpdate(ps, rank) }},
  'glicko2-pairs': {init: () => ({mu: 1500, sigma: 350}), p: (a, b) => { const q = Math.log(10) / 400, g = 1 / Math.sqrt(1 + 3 * q * q * b.sigma ** 2 / Math.PI ** 2); return 1 / (1 + 10 ** (-g * (a.mu - b.mu) / 400)) },
    update(ps, rank){ const q = Math.log(10) / 400; return ps.map((p, i) => { let d2i = 0, sum = 0;
      ps.forEach((o, j) => { if (i === j) return; const g = 1 / Math.sqrt(1 + 3 * q * q * o.sigma ** 2 / Math.PI ** 2), E = 1 / (1 + 10 ** (-g * (p.mu - o.mu) / 400)), s = rank[i] < rank[j] ? 1 : rank[i] === rank[j] ? .5 : 0; d2i += q * q * g * g * E * (1 - E); sum += g * (s - E) });
      const v = Math.min(350 ** 2, p.sigma ** 2 + 30 ** 2), ns = 1 / Math.sqrt(1 / v + d2i); return {mu: p.mu + q * ns * ns * sum, sigma: Math.max(30, ns)} }) }}
};
function simRatings(){
  const out = {};
  const NP = 800, noise = {speed: 140, endurance: 200, arena: 260};      // performance noise on the 400-point scale
  for (const disc of ['speed', 'endurance', 'arena']){
    out[disc] = {};
    for (const [name, M] of Object.entries(MODELS)){
      const truth = Array.from({length: NP}, () => 1500 + 250 * randn()), R = truth.map(() => M.init());
      const bySize = {}, ll = [];
      let drift = [];
      for (let m = 0; m < 4000; m++){
        const n = [2, 4, 6, 8, 12, 16, 30][Math.floor(rnd() * 7)];
        // matchmaking by current rating: a random anchor and the n−1 nearest of 60 random candidates
        const a = Math.floor(rnd() * NP), cand = Array.from({length: 60}, () => Math.floor(rnd() * NP)).filter(x => x !== a);
        const idx = [a, ...[...new Set(cand)].sort((x, y) => Math.abs(R[x].mu - R[a].mu) - Math.abs(R[y].mu - R[a].mu)).slice(0, n - 1)];
        const perf = idx.map(i => truth[i] + noise[disc] * randn()), rank = ranks(perf.map(x => -x));
        const ps = idx.map(i => R[i]);
        for (let x = 0; x < idx.length; x++) for (let y = x + 1; y < idx.length; y++){
          const p = Math.min(.999, Math.max(.001, M.p(ps[x], ps[y]))), s = rank[x] < rank[y] ? 1 : 0;
          if (m > 1500){ const l = -(s * Math.log(p) + (1 - s) * Math.log(1 - p)); ll.push(l); (bySize[n] = bySize[n] || []).push([Math.log(p / (1 - p)), s]) }
        }
        const up = M.update(ps, rank); idx.forEach((i, k) => R[i] = {...R[i], ...up[k]});
        if (m % 500 === 0) drift.push(mean(R.map(r => r.mu)) - 1500);
      }
      const slope = pairs => { // logistic calibration slope by Newton steps
        let b = 1; for (let it = 0; it < 25; it++){ if (!isFinite(b) || Math.abs(b) > 20) return null; let g = 0, h = 0; for (const [z, s] of pairs){ const p = 1 / (1 + Math.exp(-b * z)); g += (s - p) * z; h += p * (1 - p) * z * z } b += g / (h || 1) } return r3(b) };
      // spurious spread: 30 equal-skill players, 40 matches each of size n
      const spread = {};
      for (const n of [2, 8, 30]){
        const E = Array.from({length: 30}, () => M.init());
        for (let m = 0; m < 40 * 30 / n; m++){ const idx = Array.from({length: 30}, (_, i) => i).sort(() => rnd() - .5).slice(0, n); const rank = ranks(idx.map(() => -noise[disc] * randn())); const up = M.update(idx.map(i => E[i]), rank); idx.forEach((i, k) => E[i] = {...E[i], ...up[k]}) }
        spread['n' + n] = Math.round(sd(E.map(r => r.mu)));
      }
      out[disc][name] = {rho: r3(spearman(R.map(r => r.mu), truth)), pairLogLoss: r3(mean(ll)),
        calibSlope: Object.fromEntries(Object.entries(bySize).map(([n, p]) => ['n' + n, slope(p)])), meanDrift: Math.round(drift[drift.length - 1]), equalSkillSpread: spread};
    }
  }
  return out;
}

const res = {version: 'sim-mp-1', seed: SEED, rules: MP.VERSION, note: 'SIMULATED EVIDENCE ONLY (synthetic players)'};
const t0 = Date.now();
if (PART === 'all' || PART === 'speed') res.speed = simSpeed();
if (PART === 'all' || PART === 'endurance') res.endurance = simEndurance();
if (PART === 'all' || PART === 'arena') res.arena = simArena();
if (PART === 'all' || PART === 'ratings') res.ratings = simRatings();
res.seconds = Math.round((Date.now() - t0) / 1000);
const txt = JSON.stringify(res, null, 1);
if (A.out) fs.writeFileSync(A.out, txt); else console.log(txt);
