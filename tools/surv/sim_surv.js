/* Solo Survival schedule simulation (sim-surv-1). Reproducible (seeded), synthetic players only: SIMULATED EVIDENCE,
 * not evidence about real people.
 *
 *   node tools/surv/sim_surv.js --items /path/items.json [--runs 20000] [--seed 1] [--out result.json]
 *
 * PLAYER (the sim-3 world, tools/tcr3/sim.js): log solving time = log(T + r0) + b_j + θ + u + σ·z, where T is the
 * expression's calibrated corpus time, b_j ~ N(0, 0.25²) its hidden residual, θ the player's log-speed vs the corpus
 * model (population N(0.1, 0.35²)), u ~ N(0, 0.156²) the form of the day and run, σ ~ 0.45·exp(N(0, 0.15²)) the
 * player's consistency, and with probability e ~ U(0, 0.15) a slip that costs 30–100 % more time. A physical floor:
 * nobody reads and types an expression faster than 0.25·(T + r0) seconds (about 4× a median player).
 * NETWORK: the server stamps the expression as shown before it reaches the page, so the player loses the downlink
 * latency (lognormal, median 90 ms, 95 % < 400 ms) plus 40 ms of drawing from every allowance; the answer's uplink and the
 * server's check (median 60 ms) are covered by the server's grace (1.5 s), so they fail a run only when they exceed it.
 * RUN: 3 mistakes allowed (the 4th ends the run); a mistake (timeout, skip) does not reset anything; no hints; no
 * reprieve; no round cap (a run is stopped at 2,000 rounds and counted as "indefinite").
 */
'use strict';
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const MP = require(path.join(ROOT, 'mp.js'));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d };
const RUNS = +arg('runs', 20000), SEED = +arg('seed', 1), CAP = 2000;
const ITEMS = JSON.parse(fs.readFileSync(arg('items', '/home/user/work/tcr3/items.json'))).filter(x => x.T > 0);
const R0 = MP.R0, LIVES = MP.SURVIVAL.lives;

let s0 = SEED * 2654435761 % 2147483647 || 1;
const rnd = () => (s0 = (s0 * 48271) % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const q = (xs, p) => { const a = xs.slice().sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))] : null };
const r1 = x => Math.round(x * 10) / 10, r2 = x => Math.round(x * 100) / 100;

const band = (lo, hi) => ITEMS.filter(x => x.T >= lo && x.T <= hi);
const BANDS = Object.fromEntries(Object.entries(MP.SURVIVAL.bands).map(([k, [lo, hi]]) => [k, band(lo, hi)]));
const byD = Array.from({length: 100}, () => []); for (const it of ITEMS) byD[it.d].push(it);
const pickD = d => { for (let w = 5; w < 60; w += 5) { const p = []; for (let x = Math.max(1, d - w); x <= Math.min(99, d + w); x++) p.push(...byD[x]); if (p.length) return p[Math.floor(rnd() * p.length)] } return ITEMS[0] };

function player(theta, o = {}){ return {theta, sig: o.sig ?? 0.45 * Math.exp(0.15 * gauss()), err: o.err ?? 0.15 * rnd()} }
const latDown = () => Math.exp(Math.log(0.09) + 0.9 * gauss()) + 0.04;
const latUp = () => Math.exp(Math.log(0.09) + 0.9 * gauss()) + Math.exp(Math.log(0.06) + 0.5 * gauss());
// one expression: seconds the player needs (before the network)
function need(p, T, u){
  let lt = Math.log(T + R0) + 0.25 * gauss() + p.theta + u + p.sig * gauss();
  if (rnd() < p.err) lt += Math.log(1.3 + 0.7 * rnd());
  return Math.max(0.25 * (T + R0), Math.exp(lt));
}
// schedules: 'new' uses the shared mp.js timing rule; 'old' is the shipped surv-std-1 (difficulty climbs, allowance floor 1.35)
function run(p, sched, bandName, net = true){
  const u = 0.156 * gauss(); let miss = 0, r = 0, cleared = 0, secs = 0; const fails = [];
  while (miss <= LIVES && r < CAP) {
    r++;
    let T, lim;
    if (sched === 'old') { const k = r - 1, it = pickD(Math.min(96, 12 + 4 * k)); T = it.T; lim = 2.5 + T * Math.max(1.35, 3.2 - 0.075 * k) }
    else { const pool = BANDS[bandName]; T = pool[Math.floor(rnd() * pool.length)].T; lim = MP.timeLimit(T, r, sched) }
    const t = need(p, T, u), lost = net ? latDown() : 0, late = net ? latUp() > 1.5 : false;
    const ok = t <= lim - lost && !late;
    secs += (ok ? t + lost : lim) + (ok ? 0.25 : 1.2) + (net ? 0.15 : 0);
    if (ok) cleared++; else { miss++; fails.push({r, T, lim, A: lim / (T + R0)}) }
  }
  return {rounds: r, cleared, secs, fails, indefinite: r >= CAP};
}
function summary(res){
  const R = res.map(x => x.rounds), C = res.map(x => x.cleared), S = res.map(x => x.secs / 60), last = res.map(x => x.fails[x.fails.length - 1]).filter(Boolean);
  return {runs: res.length, rounds: {p10: q(R, .1), median: q(R, .5), p90: q(R, .9), p99: q(R, .99), max: Math.max(...R)},
    cleared: {mean: r1(C.reduce((s, x) => s + x, 0) / C.length), median: q(C, .5)}, minutes: {median: r1(q(S, .5)), p90: r1(q(S, .9))},
    endingDeadline: {secondsMedian: r1(q(last.map(f => f.lim), .5)), allowanceMedian: r2(q(last.map(f => f.A), .5))}, indefinite: res.filter(x => x.indefinite).length};
}
const pop = () => player(0.1 + 0.35 * gauss());
const PROFILES = {slow: [0.6], median: [0.1], good: [-0.3], expert: [-0.6], exceptional: [-1.0, {sig: 0.3, err: 0.02}], 'limit (floor-bound)': [-3, {sig: 0.2, err: 0}]};
const S = MP.SURVIVAL.schedule, E = MP.ENDURANCE.schedule;
const out = {sim: 'sim-surv-1', seed: SEED, runs: RUNS, note: 'synthetic players; simulated evidence only', schedule: S};

// 1. progression: allowance and median-expression deadline by round (medium band, median T)
const medT = q(BANDS.medium.map(x => x.T), .5);
out.progression = [1, 5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100].map(r => ({round: r, allowance: r2(MP.allowance(r, S)), secondsMedianT: r1(MP.timeLimit(medT, r, S)), endurance: r2(MP.allowance(r, E))}));
// the round after which no expression of the band can be solved even at the physical floor (0.25·(T + r0))
out.impossibleAfter = Object.fromEntries(Object.keys(BANDS).map(b => { let r = 1; while (MP.allowance(r, S) >= 0.25 && r < CAP) r++; return [b, r] }));

// 2. population and profiles, new vs old schedule
out.population = {new: summary(Array.from({length: RUNS}, () => run(pop(), S, 'medium'))), old: summary(Array.from({length: RUNS}, () => run(pop(), 'old')))};
out.profiles = {};
for (const [name, [th, o]] of Object.entries(PROFILES)) {
  const n = Math.max(2000, RUNS / 5);
  out.profiles[name] = {theta: th, new: summary(Array.from({length: n}, () => run(player(th, o), S, 'medium'))), old: summary(Array.from({length: n}, () => run(player(th, o), 'old'))),
    enduranceTiming: summary(Array.from({length: n}, () => run(player(th, o), {...E, kind: 'geom'}, 'medium')))};
}
// 3. bands
out.bands = Object.fromEntries(Object.keys(BANDS).map(b => [b, summary(Array.from({length: RUNS / 2}, () => run(pop(), S, b)))]));

// 4. expression length: within the band, is a miss more likely on longer expressions at the same allowance?
function lengthEffect(sched, label){
  const rows = []; for (let i = 0; i < RUNS; i++) { const p = pop(); const u = 0.156 * gauss();
    for (let r = 1; r <= 40; r++) { let T, lim; if (sched === 'old') { const it = pickD(Math.min(96, 12 + 4 * (r - 1))); T = it.T; lim = 2.5 + T * Math.max(1.35, 3.2 - 0.075 * (r - 1)) } else { const pool = BANDS.medium; T = pool[Math.floor(rnd() * pool.length)].T; lim = MP.timeLimit(T, r, sched) }
      rows.push({r, T, fail: need(p, T, u) > lim}) } }
  const res = {};
  for (const [lo, hi] of [[1, 10], [11, 20], [21, 30], [31, 40]]) {
    const xs = rows.filter(x => x.r >= lo && x.r <= hi), ts = xs.map(x => x.T), a = q(ts, 1 / 3), b = q(ts, 2 / 3);
    const rate = f => { const ys = xs.filter(f); return r2(ys.filter(y => y.fail).length / ys.length) };
    res[`rounds ${lo}-${hi}`] = {shortThird: rate(x => x.T <= a), middleThird: rate(x => x.T > a && x.T <= b), longThird: rate(x => x.T > b)};
  }
  return res;
}
out.lengthEffect = {new: lengthEffect(S), old: lengthEffect('old')};

// 5. decay sensitivity (population and exceptional player)
out.sensitivity = [];
for (const v of [.90, .92, .94]) for (const [knee, v2] of [[null, null], [.6, .95], [.6, .97], [.8, .97], [.6, .98]]) {
  const sc = knee ? {kind: 'geom2', a: 2.6, v, knee, v2, m: 0} : {kind: 'geom', a: 2.6, v, m: 0};
  const P = summary(Array.from({length: RUNS / 4}, () => run(pop(), sc, 'medium'))), X = summary(Array.from({length: 2000}, () => run(player(-1.0, {sig: .3, err: .02}), sc, 'medium')));
  out.sensitivity.push({v, knee, v2, popMedianRounds: P.rounds.median, popP99: P.rounds.p99, popMinutes: P.minutes.median, exceptionalMedian: X.rounds.median, exceptionalP99: X.rounds.p99, exceptionalMax: X.rounds.max});
}
// 6. network: the same population without any latency, and the share of misses caused by the uplink exceeding the grace
out.network = {withoutLatency: summary(Array.from({length: RUNS / 2}, () => run(pop(), S, 'medium', false))).rounds,
  withLatency: out.population.new.rounds, upOverGrace: (() => { let n = 0; for (let i = 0; i < 1e6; i++) if (latUp() > 1.5) n++; return n / 1e6 })()};

const file = arg('out', null); if (file) fs.writeFileSync(file, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
