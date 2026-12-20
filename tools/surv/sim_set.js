/* Ranked Set deadline review (sim-set-1). Synthetic players only: SIMULATED EVIDENCE, not evidence about real people.
 *
 *   node tools/surv/sim_set.js --items /path/items.json [--players 4000] [--seed 2] [--out result.json]
 *
 * The shipped Ranked Set (timed-1): 20 expressions, difficulty 10 + 4k (k = 0…19, band ±3), deadline 2.5 + 2.4·T s.
 * Players as in sim-surv-1 (log time = log(T + r0) + b + θ + u + σz, slips, a floor of 0.25·(T + r0)). For each
 * deadline multiplier the set is played once per player and θ is estimated from that one set by censored maximum
 * likelihood (a solved expression gives its time, a timeout says "slower than the deadline": how tcr-3 reads a set).
 * Reported: solved count by profile (what the player sees), the set's length in minutes, and how well one set ranks
 * players (Spearman ρ with the true θ overall and within the fastest 10 %; RMSE of θ in TCR points, K ≈ 1053).
 */
'use strict';
const path = require('path'), fs = require('fs');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d };
const NP = +arg('players', 4000), SEED = +arg('seed', 2), K = 1053, R0 = 1.5;
const ITEMS = JSON.parse(fs.readFileSync(arg('items', '/home/user/work/tcr3/items.json'))).filter(x => x.T > 0);
let s0 = SEED * 2654435761 % 2147483647 || 1;
const rnd = () => (s0 = (s0 * 48271) % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const byD = Array.from({length: 100}, () => []); for (const it of ITEMS) byD[it.d].push(it);
const pickD = (d, w0 = 3) => { for (let w = w0; w < 60; w += 3) { const p = []; for (let x = Math.max(1, d - w); x <= Math.min(99, d + w); x++) p.push(...byD[x]); if (p.length) return p[Math.floor(rnd() * p.length)] } return ITEMS[0] };
const q = (xs, p) => { const a = xs.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))] };
const Phi = z => 0.5 * (1 + Math.tanh(0.7978845608 * (z + 0.044715 * z ** 3)));
const logPhi = z => Math.log(Math.max(1e-300, Phi(z)));
function rho(a, b){ const r = v => { const ix = v.map((x, i) => [x, i]).sort((x, y) => x[0] - y[0]), o = new Array(v.length); ix.forEach(([, i], k) => o[i] = k); return o };
  const ra = r(a), rb = r(b), n = a.length, m = (n - 1) / 2; let s = 0, sa = 0, sb = 0; for (let i = 0; i < n; i++) { s += (ra[i] - m) * (rb[i] - m); sa += (ra[i] - m) ** 2; sb += (rb[i] - m) ** 2 } return s / Math.sqrt(sa * sb) }
// censored MLE of θ (prior N(0.1, 0.35²), as tcr-3 starts from the population), residual sd S
const S = Math.sqrt(0.45 ** 2 + 0.25 ** 2 + 0.156 ** 2);
function est(obs){
  let best = 0, bv = -Infinity;
  for (let th = -1.6; th <= 1.6; th += 0.01) { let ll = -((th - 0.1) ** 2) / (2 * 0.35 ** 2);
    for (const o of obs) { const z = (o.y - Math.log(o.T + R0) - th) / S; ll += o.c ? logPhi(-z) : -z * z / 2 } if (ll > bv) { bv = ll; best = th } }
  return best;
}
const players = Array.from({length: NP}, () => ({theta: 0.1 + 0.35 * gauss(), sig: 0.45 * Math.exp(0.15 * gauss()), err: 0.15 * rnd()}));
const forms = players.map(() => Array.from({length: 20}, (_, k) => pickD(10 + 4 * k)));
function play(p, items, mult){
  const u = 0.156 * gauss(); let solved = 0, secs = 0; const obs = [];
  for (const it of items) { const T = it.T, lim = 2.5 + mult * T;
    let lt = Math.log(T + R0) + 0.25 * gauss() + p.theta + u + p.sig * gauss(); if (rnd() < p.err) lt += Math.log(1.3 + 0.7 * rnd());
    const t = Math.max(0.25 * (T + R0), Math.exp(lt));
    if (t <= lim) { solved++; secs += t + 0.25; obs.push({T, y: Math.log(t), c: false}) } else { secs += lim + 1.2; obs.push({T, y: Math.log(lim), c: true}) } }
  return {solved, secs, th: est(obs)};
}
const out = {sim: 'sim-set-1', seed: SEED, players: NP, note: 'synthetic players; simulated evidence only', residualSd: +S.toFixed(3), mults: []};
const prof = {slow: p => p.theta > 0.5, median: p => Math.abs(p.theta - 0.1) < 0.1, fastest10: null};
const cut = q(players.map(p => p.theta), 0.1);
for (const mult of [2.4, 2.0, 1.6, 1.3, 1.0]) {
  const res = players.map((p, i) => play(p, forms[i], mult));
  const top = players.map((p, i) => [p, res[i]]).filter(([p]) => p.theta <= cut);
  const solvedOf = f => { const xs = players.map((p, i) => [p, res[i]]).filter(([p]) => f(p)).map(([, r]) => r.solved); return {median: q(xs, .5), p10: q(xs, .1), allTwenty: +(xs.filter(x => x === 20).length / xs.length).toFixed(2)} };
  out.mults.push({mult, minutes: {median: +q(res.map(r => r.secs / 60), .5).toFixed(1), p90: +q(res.map(r => r.secs / 60), .9).toFixed(1)},
    solved: {slow: solvedOf(prof.slow), median: solvedOf(prof.median), fastest10: solvedOf(p => p.theta <= cut)},
    rho: +rho(res.map(r => r.th), players.map(p => p.theta)).toFixed(3), rhoFastest10: +rho(top.map(([, r]) => r.th), top.map(([p]) => p.theta)).toFixed(3),
    rmseTCR: Math.round(K * Math.sqrt(res.reduce((s, r, i) => s + (r.th - players[i].theta) ** 2, 0) / NP))});
}
const file = arg('out', null); if (file) fs.writeFileSync(file, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
