// Unit checks for tcr3.js (model tcr-3, scale-1, ranks-2). Pure functions, no network. The recovery check at the end
// is a small SIMULATION (synthetic players drawn from the model itself): it shows the filter is consistent with its own
// assumptions, not that it measures real people.
// Run: node tools/tcr3/tcr3_unit.js
const path = require('path');
const T = require(path.join(__dirname, '..', '..', 'tcr3.js'));
let pass = 0, fail = 0;
const ok = (n, c, i = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}${i ? ' · ' + i : ''}`) };
const DAY = 864e5, t0 = Date.UTC(2026, 0, 1);
// a deterministic generator
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) };
const ob = (T_, secs, field = 'analysis', c = false) => ({T: T_, field, y: Math.log(secs), c});

ok('scale-1: K ≈ 1053 (400-point gap = 10:1 odds in a standard 10-expression race)', Math.abs(T.K() - 1053) < 2, T.K().toFixed(1));
ok('field weights sum to 1', Math.abs(T.W.reduce((a, b) => a + b, 0) - 1) < 1e-12);
const f = T.fresh();
ok('a fresh state is unrated at 1500', T.summary(f, t0).status === 'unrated' && Math.round(T.summary(f, t0).tcr) === 1500);

// typing exactly at the corpus model's time (T + r0 seconds) keeps the rating near 1500
const at = (T_) => T_ + T.P.r0;
const ev0 = {id: 'a', at: t0, mode: 'surv', obs: [10, 14, 20, 26, 30].map(x => ob(x, at(x)))};
const r0 = T.apply(f, ev0);
ok('first event: provisional, and typing at the model\'s pace stays near 1500', r0.after.status === 'provisional' && Math.abs(r0.after.tcr - 1500) < 60, r0.after.tcr.toFixed(0));
ok('the same event id twice is applied once', T.apply(r0.st, ev0).applied === false);
const fast = T.apply(f, {id: 'b', at: t0, mode: 'surv', obs: [10, 14, 20].map(x => ob(x, at(x) / 2))}).after.tcr;
const slow = T.apply(f, {id: 'c', at: t0, mode: 'surv', obs: [10, 14, 20].map(x => ob(x, at(x) * 2))}).after.tcr;
ok('faster than expected raises the rating, slower lowers it', fast > 1600 && slow < 1400, `${fast.toFixed(0)} / ${slow.toFixed(0)}`);
const toEasy = T.apply(f, {id: 'd', at: t0, mode: 'surv', obs: [ob(5, 8, 'analysis', true)]}).after.tcr;
const toHard = T.apply(f, {id: 'e', at: t0, mode: 'surv', obs: [ob(60, 8, 'analysis', true)]}).after.tcr;
ok('running out of time on an easy expression costs more than on a hard one (same limit)', toEasy < toHard, `${toEasy.toFixed(0)} < ${toHard.toFixed(0)}`);
const solvedAtLimit = T.apply(f, {id: 'g', at: t0, mode: 'surv', obs: [ob(20, 30)]}).after.tcr, timedOut = T.apply(f, {id: 'h', at: t0, mode: 'surv', obs: [ob(20, 30, 'analysis', true)]}).after.tcr;
ok('a solve at the limit is worth more than a timeout at the same limit', solvedAtLimit > timedOut);
const q1 = T.apply(f, {id: 'i', at: t0, mode: 'surv', obs: [ob(20, 0.01)]}).after.tcr, q2 = T.apply(f, {id: 'j', at: t0, mode: 'surv', obs: [ob(20, 0.4)]}).after.tcr;
ok('impossible times are clamped at 0.4 s', Math.abs(q1 - q2) < 1e-9);
// a mode's evidence counts once, whatever the mode
const surv = T.apply(f, {id: 'k', at: t0, mode: 'surv', obs: [10, 20].map(x => ob(x, at(x) / 1.5))}).after.tcr, match = T.apply(f, {id: 'k', at: t0, mode: 'match', obs: [10, 20].map(x => ob(x, at(x) / 1.5))}).after.tcr;
ok('the same times give the same TCR in every mode (one likelihood, ψ = 0 until calibrated)', Math.abs(surv - match) < 1e-9);
// field shrinkage
const fs1 = T.apply(f, {id: 'l', at: t0, mode: 'surv', obs: Array.from({length: 12}, () => ob(20, at(20) / 2, 'physics'))});
const S1 = T.summary(fs1.st, t0), phys = S1.fields.find(x => x.field === 'physics'), alg = S1.fields.find(x => x.field === 'algebra');
ok('evidence in one field moves that field more than others, and others follow the overall skill (shrinkage)', phys.tcr > alg.tcr && alg.tcr > 1500 && phys.rd < alg.rd, `physics ${phys.tcr.toFixed(0)}, algebra ${alg.tcr.toFixed(0)}`);
// time: RD grows, rating does not decay, inactivity flagged
let st = r0.st;
const rdNow = T.summary(st, t0).rd, rdLater = T.summary(st, t0 + 120 * DAY).rd;
ok('RD grows with time away; the rating itself does not decay', rdLater > rdNow && Math.abs(T.summary(st, t0 + 120 * DAY).tcr - T.summary(st, t0).tcr) < 1e-6);
ok('inactive after 60 days', !T.summary(st, t0 + 59 * DAY).inactive && T.summary(st, t0 + 61 * DAY).inactive);
// replay = sequential apply
const evs = Array.from({length: 6}, (_, i) => ({id: 'r' + i, at: t0 + i * DAY, mode: ['surv', 'timed', 'match'][i % 3], obs: [12, 18, 25].map(x => ob(x, at(x) * (0.8 + 0.1 * i)))}));
let seqSt = T.fresh(); for (const e of evs) seqSt = T.apply(seqSt, e).st;
ok('replaying the event log reproduces the state exactly', JSON.stringify(T.replay(evs).mu) === JSON.stringify(seqSt.mu));
ok('per-mode internal estimates are kept', seqSt.modes.surv.n === 2 && seqSt.modes.timed.n === 2 && seqSt.modes.match.n === 2);
// explanation
const ex = T.apply(f, {id: 'x', at: t0, mode: 'timed', obs: [ob(10, at(10) / 2), ob(20, at(20) * 2), ob(30, 40, 'algebra', true)]}).explain;
ok('the explanation counts solved, failed, faster and slower', ex.solved === 2 && ex.failed === 1 && ex.faster === 1 && ex.slower === 1 && ex.statusAfter === 'provisional');
// ranks
const sum = (o) => ({status: 'established', tcr: 2000, rd: 50, conservative: 1900, n: 40, fields: T.FIELDS.map(field => ({field, tcr: 2000, rd: 50, n: 30})), modes: {surv: {n: 10}, timed: {n: 10}, match: null}, ...o});
ok('ranks need an established rating', T.rankOf({...sum(), status: 'provisional'}).rank.id === 'finite');
ok('conservative 1900 with breadth: ℵ₂', T.rankOf(sum()).rank.id === 'a2');
ok('ℵ₃ needs four fields at its floor: one field only stops at ℵ₂', T.rankOf(sum({conservative: 2100, fields: T.FIELDS.map((field, i) => ({field, tcr: i ? 1500 : 2400, rd: 50, n: i ? 30 : 30}))})).rank.id === 'a2');
const top = sum({tcr: 2700, rd: 50, conservative: 2600, n: 40, fields: T.FIELDS.map(field => ({field, tcr: 2400, rd: 40, n: 40}))});
ok('ℵω also needs 28 days of rated play', T.rankOf(top, {first: t0, last: t0 + 10 * DAY}).rank.id === 'a4' && T.rankOf(top, {first: t0, last: t0 + 40 * DAY}).rank.id === 'aw');
ok('ℵω needs two modes', T.rankOf({...top, modes: {surv: {n: 30}, timed: null, match: null}}, {first: t0, last: t0 + 40 * DAY}).rank.id === 'a3');
ok('the missing requirements for the next rank are listed', T.rankOf(sum()).reasons.length > 0 && /conservative rating/.test(T.rankOf(sum()).reasons.join()));

// recovery (SIMULATION from the model's own assumptions): 60 players, 40 events of 12 expressions over 120 days
let cover = 0, err2 = 0, N = 60; const grind = [];
for (let i = 0; i < N; i++) {
  const theta = gauss() * 0.4, phiF = T.FIELDS.map(() => gauss() * 0.1);
  let s = T.fresh();
  for (let e = 0; e < 40; e++) {
    const u = gauss() * 0.12, obs = [];
    for (let k = 0; k < 12; k++) {
      const Tj = 6 + rnd() * 50, fi = Math.floor(rnd() * 8), lim = 2.5 + 2.4 * Tj;
      const y = Math.log(Tj + T.P.r0) + theta + phiF[fi] + u + gauss() * 0.45;
      obs.push(y > Math.log(lim) ? {T: Tj, field: T.FIELDS[fi], y: Math.log(lim), c: true} : {T: Tj, field: T.FIELDS[fi], y, c: false});
    }
    s = T.apply(s, {id: `p${i}e${e}`, at: t0 + e * 3 * DAY, mode: 'timed', obs}).st;
    if (i === 0) grind.push(T.summary(s, s.last).tcr);
  }
  const sm = T.summary(s, s.last), truth = 1500 - T.K() * (theta + T.W.reduce((a, w, f) => a + w * phiF[f], 0));
  err2 += (sm.tcr - truth) ** 2; if (Math.abs(sm.tcr - truth) <= 2 * sm.rd) cover++;
}
const rmse = Math.sqrt(err2 / N);
ok('simulation: after 40 events the 2-RD interval covers the true value for about 95% of players', cover / N >= 0.85, `${cover}/${N}`);
ok('simulation: recovery error is small next to the spread of skills (RMSE < 120 on a population SD of ~420)', rmse < 120, rmse.toFixed(0));
const late = grind.slice(20), drift = late[late.length - 1] - late[0];
ok('simulation: a player of constant skill does not climb by playing more (no grinding drift)', Math.abs(drift) < 120, `drift over last 20 events ${drift.toFixed(0)}`);
console.log(`tcr3_unit (pure functions + a small model-consistency SIMULATION): ${pass}/${pass + fail} pass`);
process.exit(fail ? 1 : 0);
