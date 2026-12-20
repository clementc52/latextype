/* What the Survival schedule change does to tcr-3 (sim-surv-tcr-1). Synthetic players only: SIMULATED EVIDENCE.
 *
 *   node tools/surv/sim_tcr.js --items /path/items.json [--players 1500] [--events 8] [--seed 3] [--out result.json]
 *
 * Each player (the sim-3 world: θ ~ N(0.1, 0.35²), σ ~ 0.45·exp(N(0, 0.15²)), item residual 0.25, run form 0.156,
 * slips, a floor of 0.25·(T + r0)) plays only rated Survival, under the old schedule (surv-std-1) or the new one
 * (surv-2, medium band), and the shipped tcr-3 model (tcr3.js, unchanged) rates every run the way the server does
 * (solved = exact time, timeout or skip = censored at the deadline). Reported after 1, 3, 5 and `events` runs:
 * RMSE and mean error of the TCR vs the true TCR, coverage of ±2 RD, Spearman ρ, observations per run, and the error
 * of a player who switches from old to new rules halfway (does the rating jump when the schedule changes?).
 */
'use strict';
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const T3 = require(path.join(ROOT, 'tcr3.js')), MP = require(path.join(ROOT, 'mp.js'));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d };
const NP = +arg('players', 1500), NE = +arg('events', 8), SEED = +arg('seed', 3), K = T3.K(), R0 = MP.R0;
const ITEMS = JSON.parse(fs.readFileSync(arg('items', '/home/user/work/tcr3/items.json'))).filter(x => x.T > 0);
let s0 = SEED * 2654435761 % 2147483647 || 1;
const rnd = () => (s0 = (s0 * 48271) % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const byD = Array.from({length: 100}, () => []); for (const it of ITEMS) byD[it.d].push(it);
const pickD = d => { for (let w = 5; w < 60; w += 5) { const p = []; for (let x = Math.max(1, d - w); x <= Math.min(99, d + w); x++) p.push(...byD[x]); if (p.length) return p[Math.floor(rnd() * p.length)] } return ITEMS[0] };
const [lo, hi] = MP.SURVIVAL.bands[MP.SURVIVAL.ratedBand], MED = ITEMS.filter(x => x.T >= lo && x.T <= hi);
function rho(a, b){ const r = v => { const ix = v.map((x, i) => [x, i]).sort((x, y) => x[0] - y[0]), o = new Array(v.length); ix.forEach(([, i], k) => o[i] = k); return o };
  const ra = r(a), rb = r(b), n = a.length, m = (n - 1) / 2; let s = 0, sa = 0, sb = 0; for (let i = 0; i < n; i++) { s += (ra[i] - m) * (rb[i] - m); sa += (ra[i] - m) ** 2; sb += (rb[i] - m) ** 2 } return s / Math.sqrt(sa * sb) }

function runOf(p, sched){
  const u = 0.156 * gauss(), obs = []; let miss = 0;
  for (let r = 1; miss <= MP.SURVIVAL.lives && r < 400; r++) {
    let it, lim;
    if (sched === 'old') { it = pickD(Math.min(96, 12 + 4 * (r - 1))); lim = 2.5 + it.T * Math.max(1.35, 3.2 - 0.075 * (r - 1)) }
    else { it = MED[Math.floor(rnd() * MED.length)]; lim = MP.survivalDeadline(it.T, r) }
    let lt = Math.log(it.T + R0) + it.b + p.theta + (T3.fieldIndex(it.field) >= 0 ? p.phi[T3.fieldIndex(it.field)] : 0) + u + p.sig * gauss();
    if (rnd() < p.err) lt += Math.log(1.3 + 0.7 * rnd());
    const t = Math.max(0.25 * (it.T + R0), Math.exp(lt));
    if (t <= lim) obs.push({T: it.T, field: it.field, y: Math.log(t), c: false}); else { obs.push({T: it.T, field: it.field, y: Math.log(lim), c: true}); miss++ }
  }
  return obs;
}
for (const it of ITEMS) it.b = 0.25 * gauss();
const trueTCR = p => 1500 - K * (p.theta + T3.FIELDS.reduce((s, f, k) => s + T3.W[k] * p.phi[k], 0));
const players = Array.from({length: NP}, () => ({theta: 0.1 + 0.35 * gauss(), phi: T3.FIELDS.map(() => 0.12 * gauss()), sig: 0.45 * Math.exp(0.15 * gauss()), err: 0.15 * rnd()}));
const out = {sim: 'sim-surv-tcr-1', seed: SEED, players: NP, events: NE, note: 'synthetic players; simulated evidence only; tcr3.js unchanged'};
function trial(plan){
  const at0 = Date.UTC(2027, 0, 1), snaps = {}, perRun = [];
  const st = players.map(() => T3.fresh());
  for (let e = 0; e < NE; e++) {
    players.forEach((p, i) => { const obs = runOf(p, plan(e)); perRun.push(obs.length); st[i] = T3.apply(st[i], {id: 'e' + i + '-' + e, at: at0 + e * 864e5, mode: 'surv', obs}).st });
    if ([1, 3, 5, NE].includes(e + 1)) {
      const at = at0 + e * 864e5, S = st.map(s => T3.summary(s, at)), err = S.map((s, i) => s.tcr - trueTCR(players[i]));
      snaps[e + 1] = {rmse: Math.round(Math.sqrt(err.reduce((a, x) => a + x * x, 0) / NP)), meanError: Math.round(err.reduce((a, x) => a + x, 0) / NP),
        coverage2rd: +(S.filter((s, i) => Math.abs(err[i]) <= 2 * s.rd).length / NP).toFixed(3), rho: +rho(S.map(s => s.tcr), players.map(trueTCR)).toFixed(3),
        medianRD: Math.round(S.map(s => s.rd).sort((a, b) => a - b)[NP >> 1])};
    }
  }
  return {afterEvents: snaps, obsPerRun: +(perRun.reduce((a, x) => a + x, 0) / perRun.length).toFixed(1)};
}
out.old = trial(() => 'old');
out.new = trial(() => 'new');
out.switchHalfway = trial(e => e < NE / 2 ? 'old' : 'new');
const file = arg('out', null); if (file) fs.writeFileSync(file, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
