/* tcr-3 simulation framework (sim-3). Reproducible (seeded), synthetic players only: SIMULATED EVIDENCE, not evidence
 * about real people. Compares rating models on the same event stream.
 *
 *   node tools/tcr3/sim.js [--players 1200] [--days 90] [--seed 1] [--items /path/items.json] [--out result.json] [--scenario base]
 *
 * WORLD. Items: a sample of the real rated pool (corpus time T, difficulty d, field) with a hidden true residual
 * b_j ~ N(0, 0.25²). Player i: θ0 ~ N(0.1, 0.35²) (log-speed vs the corpus model), field offsets φ ~ N(0, 0.12²),
 * consistency σ_i ~ 0.45·exp(N(0, 0.15²)), error rate e_i ~ U(0, 0.15) (a wrong submission costs 30–100 % more time),
 * learning L_i ~ U(0, 0.3) with time constant τ_i ~ U(300, 2000) expressions, random walk 0.004/day, day form
 * N(0, 0.10²) shared by all events of a day, run form N(0, 0.12²) per event, personal mode pressure ψ_i,match ~ N(0.03, 0.05²).
 * Activity: P(play on a day) ~ Beta, 1 + Poisson(1) events, ≤ 5 survival a day (the server allowance).
 * Mode preference: 30 % survival only, 10 % matches only, rest mixed. Checker: 0.5 % of correct answers wrongly rejected
 * (the player runs out of time), 0.3 % ambiguous (voided).
 * Adversaries (disjoint groups): abandoners (quit a run after 2 early misses), selective (play rated only on good days),
 * grinders (play every day, max events), throwers (deliberately lose matches to a partner), elite newcomers (θ0 = −0.7,
 * arrive on day 45).
 *
 * MODES. survival: adaptive (target difficulty 12 + 4k, limit 2.5 + T·max(1.35, 3.2 − 0.075k) s, ends at the 4th
 * miss); timed: a 20-expression parallel form (difficulty blueprint 10–90, limit 2.5 + 2.4T); match: two players,
 * 10 identical expressions (blueprint 20–70, limit 2.5 + 2.2T), paired by current tcr-3 rating, winner by solved count
 * then total time.
 *
 * MODELS (each predicts P(solved within the limit) for every expression BEFORE it sees the event, then updates):
 *   tcr3          the shipped model (tcr3.js), frozen item priors
 *   tcr3-items    tcr3 + online item calibration (items-1) from established players
 *   tcr3-norun    tcr3 without the run effect (σ_run → 0.001): shows the overconfidence of treating a run's items as independent
 *   tcr1          the previous survival estimator (tcr.js S); survival events only
 *   elo-binary    item-level Elo on solved/not solved (Pelánek 2016), K = 0.08, logistic
 *   elo-srt       item-level Elo with the signed-residual-time score (Maris & van der Maas 2012; Klinkenberg et al. 2011)
 *   glicko2-items Glicko-2 with each expression as a fixed opponent, one rating period per event (Glickman)
 *   ts-binary     TrueSkill/OpenSkill Thurstone–Mosteller update with a fixed opponent per expression (Herbrich et al.
 *                 2006; Weng & Lin 2011): Bayesian, but only uses solved/not solved
 *   elo-match     classic Elo on match results only (what a leaderboard of wins would do); match events only
 * METRICS: item log loss, Brier, calibration error (ECE, 10 bins), match-winner log loss, skill recovery (Spearman ρ,
 * RMSE on the TCR scale vs the true TCR), coverage of ±2 RD, error by number of events, inflation (mean error over time),
 * fairness (error by mode preference, activity, specialization), exploit gain (adversary group error − honest error).
 */
'use strict';
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const T3 = require(path.join(ROOT, 'tcr3.js')), T1 = require(path.join(ROOT, 'tcr.js')), G2 = require(path.join(ROOT, 'glicko2.js'));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d };
const NP = +arg('players', 1200), DAYS = +arg('days', 90), SEED = +arg('seed', 1), SCEN = arg('scenario', 'base');
const CHECKER = +arg('checker', 0.005);
const ITEMS = JSON.parse(fs.readFileSync(arg('items', '/home/user/work/tcr3/items.json'))).filter(x => x.T > 0);

// ---------------------------------------------------------------- rng
let s0 = SEED * 2654435761 % 2147483647 || 1;
const rnd = () => (s0 = (s0 * 48271) % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const pois = l => { let k = 0, p = Math.exp(-l), s = p, u = rnd(); while (u > s && k < 20) { k++; p *= l / k; s += p } return k };
const beta = (a, b) => { const g = k => { let x = 0; for (let i = 0; i < k; i++) x -= Math.log(rnd() + 1e-12); return x }; const x = g(a), y = g(b); return x / (x + y) };

// ---------------------------------------------------------------- world
const R0 = 1.5, K = T3.K(), FIELDS = T3.FIELDS, W = T3.W;
const items = ITEMS.map((x, j) => ({j, T: x.T, d: x.d, field: x.field, btrue: 0.25 * gauss()}));
const byD = Array.from({length: 100}, () => []); for (const it of items) byD[it.d].push(it);
function pick(d, band = 5, avoid) { for (let w = band; w < 60; w += 5) { const pool = []; for (let x = Math.max(1, d - w); x <= Math.min(99, d + w); x++) pool.push(...byD[x]);
  if (pool.length) { for (let t = 0; t < 8; t++) { const it = pool[Math.floor(rnd() * pool.length)]; if (!avoid || !avoid.has(it.j)) return it } return pool[Math.floor(rnd() * pool.length)] } } return items[0] }

const players = [];
for (let i = 0; i < NP; i++) {
  const r = rnd(), kind = r < 0.06 ? 'abandoner' : r < 0.12 ? 'selective' : r < 0.18 ? 'grinder' : r < 0.22 ? 'thrower' : r < 0.26 ? 'partner' : r < 0.29 ? 'elite' : 'honest';
  const pref = rnd(), modes = pref < 0.3 ? {surv: 1, timed: 0, match: 0} : pref < 0.4 ? {surv: 0, timed: 0, match: 1} : {surv: rnd(), timed: rnd() * 0.6, match: rnd() * 0.8};
  const spec = rnd() < 0.3;   // specialists: strong field effects
  players.push({i, kind, modes, spec,
    th0: kind === 'elite' ? -0.7 + 0.1 * gauss() : 0.1 + 0.35 * gauss(),
    phi: FIELDS.map(() => (spec ? 0.25 : 0.12) * gauss()), sig: 0.45 * Math.exp(0.15 * gauss()), err: 0.15 * rnd(),
    L: 0.3 * rnd(), tau: 300 + 1700 * rnd(), walk: 0, psiM: 0.03 + 0.05 * gauss(),
    pDay: kind === 'grinder' ? 1 : beta(1.2, 2.5), start: kind === 'elite' ? 45 : Math.floor(rnd() * 20), nItems: 0, events: 0, form: 0, formDay: -1,
    seen: new Set()});
}
for (let i = 0; i < players.length; i++) if (players[i].kind === 'thrower') { const q = players.find(p => p.kind === 'partner' && p.mate == null); if (q) { q.mate = i; players[i].mate = q.i } }
const thetaNow = p => p.th0 - p.L * (1 - Math.exp(-p.nItems / p.tau)) + p.walk;
const trueTCR = p => 1500 - K * (thetaNow(p) + FIELDS.reduce((s, f, k) => s + W[k] * p.phi[k], 0));
const fi = f => FIELDS.indexOf(f);

// one expression: returns {y (log s), c, kind: solved|timeout|void, ms}
function attempt(p, it, lim, mode, u, giveUp) {
  if (giveUp) return {y: Math.log(lim), c: true, kind: 'timeout'};
  if (rnd() < 0.003) return {kind: 'void'};
  let lt = Math.log(it.T + R0) + it.btrue + thetaNow(p) + (fi(it.field) >= 0 ? p.phi[fi(it.field)] : 0) + (mode === 'match' ? p.psiM : 0) + u + p.sig * gauss();
  if (rnd() < p.err) lt += Math.log(1.3 + 0.7 * rnd());
  p.nItems++;
  if (Math.exp(lt) < lim && rnd() > CHECKER) return {y: lt, c: false, kind: 'solved'};
  return {y: Math.log(lim), c: true, kind: 'timeout'};
}
const ob = (it, r, lim) => ({T: it.T, field: it.field, y: r.y, c: r.c, lim, j: it.j, solved: r.kind === 'solved'});

function survival(p, u) {
  const obs = []; let miss = 0, k = 0;
  for (; k < 60 && miss <= 3; k++) {
    const it = pick(Math.min(96, 12 + 4 * k), 5, p.seen); p.seen.add(it.j);
    const lim = 2.5 + it.T * Math.max(1.35, 3.2 - 0.075 * k), r = attempt(p, it, lim, 'surv', u, false);
    if (r.kind === 'void') continue;
    obs.push(ob(it, r, lim)); if (r.c) miss++;
    if (p.kind === 'abandoner' && k < 8 && miss >= 2) {           // quits: the server adds the item on screen + one timeout per unused life
      const nx = pick(Math.min(96, 12 + 4 * (k + 1))), l2 = 2.5 + nx.T * Math.max(1.35, 3.2 - 0.075 * (k + 1));
      for (let x = 0; x < 1 + Math.max(0, 3 - miss); x++) obs.push({T: nx.T, field: nx.field, y: Math.log(l2), c: true, lim: l2, j: nx.j, solved: false, pad: true});
      return {obs, end: 'abandoned'};
    }
  }
  return {obs, end: 'failed'};
}
function timed(p, u) {
  const obs = [];
  for (let k = 0; k < 20; k++) { const it = pick(10 + 4 * k, 3, p.seen); p.seen.add(it.j); const lim = 2.5 + 2.4 * it.T, r = attempt(p, it, lim, 'timed', u, false); if (r.kind !== 'void') obs.push(ob(it, r, lim)) }
  return {obs, end: 'completed'};
}
function matchItems() { return Array.from({length: 10}, (_, k) => pick(20 + 5 * k, 3)) }
function playMatch(p, its, u, giveUp) { const obs = []; for (const it of its) { const lim = 2.5 + 2.2 * it.T, r = attempt(p, it, lim, 'match', u, giveUp); if (r.kind !== 'void') obs.push(ob(it, r, lim)) } return obs }
const matchScore = obs => obs.filter(o => o.solved).length * 1e4 - obs.reduce((s, o) => s + Math.exp(o.y), 0);

// ---------------------------------------------------------------- models
const sItem = Math.sqrt(0.45 ** 2 + 0.12 ** 2 + 0.25 ** 2);
const marg = (o) => Math.log(o.lim) - Math.log(o.T + R0);
const logistic = x => 1 / (1 + Math.exp(-x));
function M_tcr3(name, opts = {}) {
  const P = {...T3.P, ...(opts.P || {})}, st = new Map(), itemsB = new Map();
  const get = i => st.get(i) || T3.fresh(P);
  const itemParam = o => opts.items ? (itemsB.get(o.j) || {b: 0, vb: P.vItem0}) : {b: 0, vb: P.vItem0};
  return {name, rd: true,
    predict: (i, o, mode, at) => T3.pSolve(get(i), {T: o.T, field: o.field, ...itemParam(o)}, o.lim, mode, at, P),
    update(i, ev) {
      const obs = ev.obs.map(o => ({...o, ...itemParam(o)}));
      const r = T3.apply(get(i), {id: ev.id, at: ev.at, mode: ev.mode, obs}, P); st.set(i, r.st);
      if (opts.items) { const sm = T3.summary(r.st, ev.at, P); if (sm.status === 'established') { const mu = (P.ref - sm.tcr) / K, v = (sm.rd / K) ** 2;
        for (const o of ev.obs) if (!o.pad) itemsB.set(o.j, T3.itemUpdate({T: o.T, ...itemParam(o)}, {y: o.y, c: o.c, mode: ev.mode}, mu, v, P)) } }
      return r;
    },
    rating: (i, at) => { const s = T3.summary(get(i), at, P); return {R: s.tcr, rd: s.rd, status: s.status, sum: s, st: get(i)} }};
}
function M_tcr1() {
  const st = new Map(), get = i => st.get(i) || T1.fresh(), K1 = T1.K(), s1 = T1.sigma();
  return {name: 'tcr1', rd: true, survOnly: true,
    predict: (i, o) => { const S = get(i).S, d = (1500 - S) / K1; return T1.Phi((Math.log(o.lim) - Math.log(o.T + R0) - d) / s1) },
    update(i, ev) { if (ev.mode !== 'surv') return; const obs = ev.obs.map(o => ({T: o.T, ms: o.c ? 0 : Math.exp(o.y) * 1000, kind: o.c ? 'timeout' : 'solved', lim: o.lim * 1000}));
      const r = T1.apply(get(i), {id: ev.id, at: ev.at, kind: 'surv', obs, end: ev.end === 'abandoned' ? 'failed' : 'failed', livesLeft: 0}); st.set(i, r.st) },
    rating: (i, at) => { const s = get(i); return {R: s.S, rd: T1.rdNow(s, at)} }};
}
function M_eloBin(k = 0.08) {
  const sl = 0.53 * Math.sqrt(3) / Math.PI, th = new Map();
  return {name: 'elo-binary', predict: (i, o) => logistic((marg(o) - (th.get(i) || 0)) / sl),
    update(i, ev) { let t = th.get(i) || 0; for (const o of ev.obs) { const p = logistic((marg(o) - t) / sl); t -= k * ((o.solved ? 1 : 0) - p) } th.set(i, t) },
    rating: i => ({R: 1500 - K * (th.get(i) || 0)})};
}
function M_eloSRT(k = 0.05) {
  // SRT score for a solved item: 1 − t/limit; a timeout scores 0 (no wrong final answers exist in this game).
  // Under the SRT model with x = κ·(margin − θ): P(correct) = σ(2x), E[score | correct-or-not] = coth(x) − 1/x (Maris & van der Maas 2012, a = d = 1).
  const kap = 1.6, th = new Map(), E = x => Math.abs(x) < 1e-4 ? x / 3 : 1 / Math.tanh(x) - 1 / x;
  return {name: 'elo-srt', predict: (i, o) => logistic(2 * kap * (marg(o) - (th.get(i) || 0))),
    update(i, ev) { let t = th.get(i) || 0; for (const o of ev.obs) { const x = kap * (marg(o) - t), sc = o.solved ? 1 - Math.exp(o.y) / o.lim : 0;
      t -= k * (sc - E(x)) } th.set(i, t) },
    rating: i => ({R: 1500 - K * (th.get(i) || 0)})};
}
function M_glicko() {
  const c = 400 * 1.7 / (sItem * Math.LN10), st = new Map();
  return {name: 'glicko2-items', rd: true,
    predict: (i, o) => { const p = st.get(i) || G2.newPlayer(); return 1 / (1 + Math.pow(10, -(p.rating - (1500 - c * marg(o))) / 400)) },
    update(i, ev) { const p = st.get(i) || G2.newPlayer(); const games = ev.obs.map(o => ({rating: 1500 - c * marg(o), rd: 30, score: o.solved ? 1 : 0})); st.set(i, {...p, ...G2.rate(p, games)}) },
    rating: i => { const p = st.get(i) || G2.newPlayer(); return {R: 1500 + (p.rating - 1500) * K / c, rd: p.rd * K / c} }};
}
function M_tsBin() {
  const st = new Map(), get = i => st.get(i) || {mu: 0.1, v: 0.36, last: 0}, q2 = 0.012 ** 2;
  return {name: 'ts-binary', rd: true,
    predict: (i, o, m, at) => { const s = get(i), v = s.v + q2 * Math.max(0, (at - s.last) / 864e5); return T3.Phi((marg(o) - s.mu) / Math.sqrt(sItem ** 2 + v)) },
    update(i, ev) { const s = {...get(i)}; s.v = Math.min(0.36, s.v + q2 * (s.last ? (ev.at - s.last) / 864e5 : 0));
      for (const o of ev.obs) { const c = Math.sqrt(sItem ** 2 + s.v), t = (marg(o) - s.mu) / c;
        if (o.solved) { const v = T3.mills(-t), w = v * (v - (-t)); s.mu -= s.v / c * v; s.v *= Math.max(1e-4, 1 - s.v / (c * c) * w) }
        else { const v = T3.mills(t), w = v * (v - t); s.mu += s.v / c * v; s.v *= Math.max(1e-4, 1 - s.v / (c * c) * w) } }
      s.last = ev.at; st.set(i, s) },
    rating: (i, at) => { const s = get(i); return {R: 1500 - K * s.mu, rd: K * Math.sqrt(s.v + q2 * Math.max(0, (at - s.last) / 864e5))} }};
}
function M_eloMatch() {
  const r = new Map(); const get = i => r.get(i) ?? 1500;
  return {name: 'elo-match', matchOnly: true, predict: () => NaN, update() {},
    matchPredict: (a, b) => 1 / (1 + Math.pow(10, -(get(a) - get(b)) / 400)),
    matchUpdate(a, b, aWon) { const e = 1 / (1 + Math.pow(10, -(get(a) - get(b)) / 400)); r.set(a, get(a) + 24 * ((aWon ? 1 : 0) - e)); r.set(b, get(b) - 24 * ((aWon ? 1 : 0) - e)) },
    rating: i => ({R: get(i)})};
}
const PX = JSON.parse(arg('P', '{}'));
const models = [M_tcr3('tcr3', {P: PX}), M_tcr3('tcr3-items', {items: true}), M_tcr3('tcr3-norun', {P: {sigRun: 0.001}}), M_tcr1(), M_eloBin(), M_eloSRT(), M_glicko(), M_tsBin(), M_eloMatch()];
const prod = models[0];

// ---------------------------------------------------------------- metrics
const acc = Object.fromEntries(models.map(m => [m.name, {n: 0, ll: 0, br: 0, bins: Array.from({length: 10}, () => [0, 0, 0]), mn: 0, mll: 0, mbr: 0}]));
function scoreItem(m, p, y) { const a = acc[m.name]; if (!isFinite(p)) return; p = Math.min(1 - 1e-6, Math.max(1e-6, p)); a.n++; a.ll -= y ? Math.log(p) : Math.log(1 - p); a.br += (p - y) ** 2; const b = a.bins[Math.min(9, Math.floor(p * 10))]; b[0]++; b[1] += p; b[2] += y }
function scoreMatch(m, p, y) { const a = acc[m.name]; if (!isFinite(p)) return; p = Math.min(1 - 1e-6, Math.max(1e-6, p)); a.mn++; a.mll -= y ? Math.log(p) : Math.log(1 - p); a.mbr += (p - y) ** 2 }
const errByN = Object.fromEntries(models.map(m => [m.name, {}]));
const traj = Object.fromEntries(models.map(m => [m.name, []]));
function matchP(m, a, b, at) {
  if (m.matchPredict) return m.matchPredict(a, b);
  const ra = m.rating(a, at), rb = m.rating(b, at); if (!isFinite(ra.R) || !isFinite(rb.R)) return NaN;
  return 1 / (1 + Math.pow(10, -(ra.R - rb.R) / 400));
}

// ---------------------------------------------------------------- run
let evId = 0;
const t0 = Date.UTC(2027, 0, 1);
function feed(p, ev) {
  for (const m of models) {
    if (m.matchOnly || (m.survOnly && ev.mode !== 'surv')) continue;
    for (const o of ev.obs) if (!o.pad) scoreItem(m, m.predict(p.i, o, ev.mode, ev.at), o.solved ? 1 : 0);
    m.update(p.i, ev);
    const nE = p.events + 1, e = m.rating(p.i, ev.at).R - trueTCR(p), key = nE <= 3 ? nE : nE <= 5 ? 5 : nE <= 10 ? 10 : nE <= 20 ? 20 : 40;
    const b = errByN[m.name][key] || (errByN[m.name][key] = [0, 0]); b[0]++; b[1] += e * e;
  }
}
for (let day = 0; day < DAYS; day++) {
  const at = t0 + day * 864e5, wantMatch = [];
  for (const p of players) {
    p.walk += 0.004 * gauss();
    if (day < p.start || rnd() > p.pDay) continue;
    const dayForm = 0.10 * gauss();
    if (p.kind === 'selective' && dayForm > -0.02) continue;              // plays rated only when the day feels good
    const nEv = p.kind === 'grinder' ? 8 : 1 + pois(1); let nS = 0;
    for (let e = 0; e < nEv; e++) {
      const m = p.modes, tot = m.surv + m.timed + m.match, r = rnd() * tot;
      const mode = r < m.surv ? 'surv' : r < m.surv + m.timed ? 'timed' : 'match';
      if (mode === 'surv' && nS >= 5) continue;
      if (mode === 'match') { wantMatch.push(p); continue }
      const u = dayForm + 0.12 * gauss(), res = mode === 'surv' ? survival(p, u) : timed(p, u);
      if (mode === 'surv') nS++;
      feed(p, {id: 'e' + (++evId), at: at + e * 6e5, mode, obs: res.obs, end: res.end}); p.events++;
    }
  }
  // matchmaking by the production rating; partners and throwers seek each other
  const q = wantMatch.slice(); const used = new Set(), pairs = [];
  for (const p of q) if (p.mate != null && !used.has(p.i)) { const m = q.find(x => x.i === p.mate && !used.has(x.i)); if (m) { pairs.push([p, m]); used.add(p.i); used.add(m.i) } }
  const rest = q.filter(p => !used.has(p.i)).sort((a, b) => prod.rating(a.i, at).R - prod.rating(b.i, at).R);
  for (let k = 0; k + 1 < rest.length; k += 2) pairs.push([rest[k], rest[k + 1]]);
  for (const [a, b] of pairs) {
    const its = matchItems(), ua = 0.12 * gauss(), ub = 0.12 * gauss();
    const oa = playMatch(a, its, ua, a.kind === 'thrower' && b.i === a.mate), ob2 = playMatch(b, its, ub, b.kind === 'thrower' && a.i === b.mate);
    const aWon = matchScore(oa) > matchScore(ob2), mat = at + 9 * 36e5;
    for (const m of models) { scoreMatch(m, matchP(m, a.i, b.i, mat), aWon ? 1 : 0); if (m.matchUpdate) m.matchUpdate(a.i, b.i, aWon) }
    feed(a, {id: 'e' + (++evId), at: mat, mode: 'match', obs: oa, end: 'completed'}); a.events++;
    feed(b, {id: 'e' + (++evId), at: mat, mode: 'match', obs: ob2, end: 'completed'}); b.events++;
  }
  if ((day + 1) % 15 === 0) for (const m of models) { const xs = players.filter(p => p.events >= 3).map(p => m.rating(p.i, at).R - trueTCR(p)).filter(isFinite); traj[m.name].push({day: day + 1, mean: xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length)}) }
}

// ---------------------------------------------------------------- report
const atEnd = t0 + DAYS * 864e5;
function rankcorr(a, b) { const r = v => { const ix = v.map((x, i) => [x, i]).sort((x, y) => x[0] - y[0]), out = new Array(v.length); ix.forEach(([, i], k) => out[i] = k); return out };
  const ra = r(a), rb = r(b), n = a.length, ma = (n - 1) / 2; let s = 0, sa = 0, sb = 0; for (let i = 0; i < n; i++) { s += (ra[i] - ma) * (rb[i] - ma); sa += (ra[i] - ma) ** 2; sb += (rb[i] - ma) ** 2 } return s / Math.sqrt(sa * sb) }
const out = {sim: 'sim-3', seed: SEED, players: NP, days: DAYS, scenario: SCEN, K: Math.round(K), models: {}};
const active = players.filter(p => p.events >= 3);
const groupErr = (m, f) => { const xs = active.filter(f).map(p => m.rating(p.i, atEnd).R - trueTCR(p)).filter(isFinite); return xs.length ? {n: xs.length, mean: Math.round(xs.reduce((s, x) => s + x, 0) / xs.length), rmse: Math.round(Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / xs.length))} : null };
const honest = p => p.kind === 'honest';
for (const m of models) {
  const a = acc[m.name], pts = active.map(p => [m.rating(p.i, atEnd), trueTCR(p), p]).filter(x => isFinite(x[0].R));
  const ece = a.n ? a.bins.reduce((s, b) => s + (b[0] ? b[0] / a.n * Math.abs(b[1] / b[0] - b[2] / b[0]) : 0), 0) : null;
  const cover = m.rd ? pts.filter(([r, t]) => r.rd > 0 && Math.abs(r.R - t) <= 2 * r.rd).length / pts.length : null;
  const ex = {};
  for (const k of ['abandoner', 'selective', 'grinder', 'partner', 'thrower', 'elite']) { const g = groupErr(m, p => p.kind === k), h = groupErr(m, honest); ex[k] = g && h ? {gain: g.mean - h.mean, rmse: g.rmse, n: g.n} : null }
  out.models[m.name] = {
    items: a.n, logloss: a.n ? +(a.ll / a.n).toFixed(4) : null, brier: a.n ? +(a.br / a.n).toFixed(4) : null, ece: ece == null ? null : +ece.toFixed(4),
    matches: a.mn, matchLogloss: a.mn ? +(a.mll / a.mn).toFixed(4) : null, matchBrier: a.mn ? +(a.mbr / a.mn).toFixed(4) : null,
    spearman: pts.length > 2 ? +rankcorr(pts.map(x => x[0].R), pts.map(x => x[1])).toFixed(3) : null,
    rmse: Math.round(Math.sqrt(pts.reduce((s, [r, t]) => s + (r.R - t) ** 2, 0) / Math.max(1, pts.length))),
    coverage2rd: cover == null ? null : +cover.toFixed(3),
    rmseByEvents: Object.fromEntries(Object.entries(errByN[m.name]).map(([k, [n, ss]]) => [k, Math.round(Math.sqrt(ss / n))])),
    inflation: traj[m.name].map(x => ({day: x.day, meanError: Math.round(x.mean)})),
    fairness: {survOnly: groupErr(m, p => honest(p) && p.modes.timed === 0 && p.modes.match === 0), matchOnly: groupErr(m, p => honest(p) && p.modes.surv === 0),
      mixed: groupErr(m, p => honest(p) && p.modes.surv > 0 && p.modes.match > 0), lowActivity: groupErr(m, p => honest(p) && p.pDay < 0.2),
      highActivity: groupErr(m, p => honest(p) && p.pDay >= 0.5), specialists: groupErr(m, p => honest(p) && p.spec), generalists: groupErr(m, p => honest(p) && !p.spec)},
    exploit: ex};
}
// rank occupancy under the production model (ranks-2) and the true-skill population distribution
const prodR = active.map(p => { const r = prod.rating(p.i, atEnd); return T3.rankOf(r.sum, r.st).rank.name });
out.ranks = {version: T3.RANKS_VERSION, occupancy: Object.fromEntries(T3.RANKS.map(r => [r.name, prodR.filter(x => x === r.name).length])), active: active.length,
  trueQuantiles: (() => { const t = players.filter(p => p.kind !== 'elite').map(trueTCR).sort((a, b) => a - b); return Object.fromEntries([0.5, 0.75, 0.9, 0.97, 0.99, 0.999].map(q => [q, Math.round(t[Math.floor(q * (t.length - 1))])])) })()};
const file = arg('out', null); if (file) fs.writeFileSync(file, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
