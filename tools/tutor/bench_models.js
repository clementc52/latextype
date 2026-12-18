// Learner-model benchmark on SIMULATED practice logs (bench-1).
// SIMULATED: the learners below are a stated generative model, not people. The benchmark answers one question the
// person asked: does the model the game uses (tutor.js: BKT with fixed, constrained parameters, discounted by an
// FSRS-5 memory) predict right/wrong better than simpler models, on data that none of the models generated?
// It cannot say which model fits real LaTeX learners: rerun it on real logs (tutor.js keeps the last 1,500 attempts per
// browser; accounts can sync them) before changing the model in production.
// Run: node tools/tutor/bench_models.js [learners=400] [days=30] [seed=7]  -> tools/tutor/bench_result.json
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const T = require(path.join(ROOT, 'tutor.js'));
const [NL, DAYS, SEED] = [+(process.argv[2] || 400), +(process.argv[3] || 30), +(process.argv[4] || 7)];
const DAY = T.DAY, t0 = Date.UTC(2026, 0, 5, 9);
let seed = SEED; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const sig = x => 1 / (1 + Math.exp(-x));

/* ---------------------------------------------------------------- the simulated learners (truth)
 * Deliberately not the form of any benchmarked model:
 *   learner ability a ~ N(0, .8); skill difficulty d ~ N(0, 1); 40 skills in a fixed order (a curriculum).
 *   knowledge grows with practice: k += .45 per retrieval attempt with feedback, .2 per assisted attempt;
 *   p(knows) = σ(a − d + k − 2).
 *   memory: stability S (days) starts at 1 with the first success; a success after a gap of half a day or more
 *   multiplies it by 1.6 + .25·gap^.5 (spacing helps), a failure halves it (not below .5);
 *   recall after t days R = .5·e^(−t/S) + .5·(1 + t/S)^(−.5)  (a mixture: neither exponential nor FSRS's curve).
 *   p(right) = .12 + (1 − .12 − .07) · p(knows) · R.
 * Schedule: a session on a day with chance .55; 20 items; each item practises a new skill (the next in order) with
 * chance .25 once the current ones have 3+ attempts, else a skill already met: due by a simple rule (the oldest seen)
 * with chance .4, else a random met skill. 30% of attempts are assisted (hints), the rest from memory. */
const NS = 40, diff = Array.from({length: NS}, () => gauss());
function simulate(){
  const rows = [];
  for (let l = 0; l < NL; l++){
    const a = .8 * gauss(), st = {};
    let met = 1;
    for (let day = 0; day < DAYS; day++){
      if (rnd() > .55) continue;
      let now = t0 + day * DAY + rnd() * 8 * 3600e3;
      for (let i = 0; i < 20; i++){
        now += 30e3 + rnd() * 60e3;
        const ready = Array.from({length: met}, (_, s) => st[s] && st[s].n >= 3).every(Boolean);
        let s;
        if (ready && met < NS && rnd() < .25) s = met++;
        else if (rnd() < .4) s = Array.from({length: met}, (_, k) => k).sort((x, y) => ((st[x] && st[x].last) || 0) - ((st[y] && st[y].last) || 0))[0];
        else s = Math.floor(rnd() * met);
        const x = st[s] || (st[s] = {k: 0, S: 0, last: null, n: 0});
        const gap = x.last ? (now - x.last) / DAY : 0;
        const R = x.S ? .5 * Math.exp(-gap / x.S) + .5 * Math.pow(1 + gap / x.S, -.5) : 1;
        const pk = sig(a - diff[s] + x.k - 2);
        const p = .12 + .81 * pk * (x.S ? R : 1);
        const ok = rnd() < p;
        const ev = rnd() < .3 ? 'assisted' : 'recall';
        rows.push({l, s, t: now, ok: ok ? 1 : 0, ev, p});
        x.k += ev === 'recall' ? .45 : .2;
        if (ok){ if (!x.S) x.S = 1; else if (gap >= .5) x.S *= 1.6 + .25 * Math.sqrt(gap) }
        else if (x.S) x.S = Math.max(.5, x.S / 2);
        x.last = now; x.n++;
      }
    }
  }
  return rows;
}

/* ---------------------------------------------------------------- features shared by the models (computed online,
 * from earlier attempts of the same learner only) */
function annotate(rows){
  const h = {};
  for (const r of rows){
    const k = r.l + ':' + r.s, x = h[k] || (h[k] = {n: 0, ok: 0, last: null, lastOk: null});
    r.n = x.n; r.succ = x.ok; r.fail = x.n - x.ok; r.gap = x.last ? (r.t - x.last) / DAY : null;
    r.gapOk = x.lastOk ? (r.t - x.lastOk) / DAY : null;
    x.n++; x.ok += r.ok; x.last = r.t; if (r.ok) x.lastOk = r.t;
  }
}

// ---------------------------------------------------------------- models: fit(train) -> predict(row) (online state allowed)
const models = {};
models['constant (training mean)'] = train => { const m = mean(train.map(r => r.ok)); return () => m };
models['skill difficulty only'] = train => { const a = {}; for (const r of train){ const x = a[r.s] || (a[r.s] = [1, 2]); x[0] += r.ok; x[1]++ } return r => a[r.s] ? a[r.s][0] / a[r.s][1] : .5 };
models['running accuracy (learner × skill)'] = train => { const m = mean(train.map(r => r.ok)); return r => (r.succ + 2 * m) / (r.n + 2) };
models['PFA (logistic: skill + successes + failures)'] = train => {
  // Pavlik, Cen & Koedinger 2009: logit p = β_skill + γ·successes + ρ·failures (here with log(1+count), fitted by gradient descent)
  const w = {b: new Float64Array(NS), g: 0, r: 0};
  const f = r => w.b[r.s] + w.g * Math.log1p(r.succ) + w.r * Math.log1p(r.fail);
  sgd(train, 60, .05, r => { const e = sig(f(r)) - r.ok; w.b[r.s] -= .05 * e; w.g -= .03 * e * Math.log1p(r.succ); w.r -= .03 * e * Math.log1p(r.fail) });
  return r => sig(f(r));
};
models['PFA + time since last attempt'] = train => {
  const w = {b: new Float64Array(NS), g: 0, r: 0, t: 0};
  const lt = r => r.gap == null ? 0 : Math.log1p(r.gap);
  const f = r => w.b[r.s] + w.g * Math.log1p(r.succ) + w.r * Math.log1p(r.fail) + w.t * lt(r);
  sgd(train, 60, .05, r => { const e = sig(f(r)) - r.ok; w.b[r.s] -= .05 * e; w.g -= .03 * e * Math.log1p(r.succ); w.r -= .03 * e * Math.log1p(r.fail); w.t -= .03 * e * lt(r) });
  return r => sig(f(r));
};
models['HLR (half-life regression, Settles & Meeder 2016)'] = train => {
  // p = 2^(−Δ/h), h = 2^(θ·x), x = [1, √(1+successes), √(1+failures), skill]. Fitted on log loss here (the paper uses a
  // squared loss on p and h); first attempts have no Δ: predicted by the training mean, as the paper's model only
  // predicts items already seen.
  const th = {b: 0, s: 0, f: 0, k: new Float64Array(NS)}, m = mean(train.map(r => r.ok));
  const hl = r => Math.pow(2, th.b + th.s * Math.sqrt(1 + r.succ) + th.f * Math.sqrt(1 + r.fail) + th.k[r.s]);
  const P = r => Math.min(.999, Math.max(.001, Math.pow(2, -Math.max(r.gap, 1 / 1440) / hl(r))));
  sgd(train.filter(r => r.gap != null), 40, .02, r => {
    const p = P(r), d = Math.max(r.gap, 1 / 1440), h = hl(r);
    // ∂logloss/∂θ through p = 2^(−d/h): dp/dz = p·ln2·(d/h)·ln2 where h = 2^z
    const dz = (p - r.ok) / (p * (1 - p)) * p * Math.LN2 * Math.LN2 * d / h;
    const x = [1, Math.sqrt(1 + r.succ), Math.sqrt(1 + r.fail)], step = .02 * Math.max(-5, Math.min(5, dz));
    th.b -= step * x[0]; th.s -= step * x[1]; th.f -= step * x[2]; th.k[r.s] -= step;
  });
  return r => r.gap == null ? m : P(r);
};
models['BKT, fitted (no forgetting)'] = train => {
  // standard BKT (Corbett & Anderson 1995): L0, T, G, S fitted by grid search on training log loss
  let best = null;
  for (const L0 of [.05, .1, .2, .3, .4]) for (const Tt of [.05, .1, .15, .2, .3]) for (const G of [.1, .15, .2, .3]) for (const S of [.05, .1, .2]){
    const ll = loss(train, bktRun({L0, T: Tt, G, S}));
    if (!best || ll < best.ll) best = {ll, L0, T: Tt, G, S};
  }
  return bktRun(best);
};
models['FSRS-5 default weights (memory only)'] = train => {
  // the FSRS-5 retrievability for skills with a memory (after the first success); before that, the training mean of
  // first attempts. tutor.js's FSRS code, unchanged.
  const m = mean(train.filter(r => r.n === 0).map(r => r.ok)), st = {};
  return r => {
    const k = r.l + ':' + r.s, f = st[k];
    const p = f && r.gap != null ? T.R(Math.max(0, (r.t - f.last) / DAY), f.S) : m;
    const g = r.ok ? 3 : 1;
    st[k] = !f ? (r.ok ? T.fsrsInit(3, r.t) : null) : T.fsrsReview(f, g, r.t);
    return p;
  };
};
models['tutor.js as shipped (BKT fixed params + FSRS-5 discount)'] = () => {
  const Ms = {};
  return r => {
    const M = Ms[r.l] || (Ms[r.l] = {sk: {}, log: []}), id = 's' + r.s, x = M.sk[id];
    let L = x ? x.L : T.BKT.L0;
    const gap = x && x.lastPractice ? (r.t - x.lastPractice) / DAY : 0;
    if (x && gap >= .5) L = Math.max(T.BKT.L0, L * T.R(gap, x.fs ? x.fs.S : T.BKT.Smem));
    const P = T.BKT[r.ev === 'assisted' ? 'assisted' : gap >= 1 ? 'retention' : 'recall'];
    const p = L * (1 - P.S) + (1 - L) * P.G;
    T.record(M, [{id, ev: r.ev, ok: !!r.ok}], r.t, {});
    M.log = [];
    return p;
  };
};

// ---------------------------------------------------------------- helpers
function mean(a){ return a.reduce((s, x) => s + x, 0) / Math.max(1, a.length) }
function sgd(rows, epochs, _lr, step){ for (let e = 0; e < epochs; e++) for (let i = 0; i < rows.length; i++) step(rows[(i * 7919 + e * 104729) % rows.length]) }
function bktRun(P){
  const st = {};
  return r => {
    const k = r.l + ':' + r.s; let L = st[k] == null ? P.L0 : st[k];
    const p = L * (1 - P.S) + (1 - L) * P.G;
    L = r.ok ? L * (1 - P.S) / p : L * P.S / (1 - p);
    st[k] = L + (1 - L) * P.T;
    return p;
  };
}
function loss(rows, pred){ let s = 0; for (const r of rows){ const p = Math.min(.999, Math.max(.001, pred(r))); s -= r.ok ? Math.log(p) : Math.log(1 - p) } return s / rows.length }
function auc(ps, ys){
  const idx = ps.map((p, i) => i).sort((a, b) => ps[a] - ps[b]); let rank = 0, pos = 0, sum = 0;
  for (let i = 0; i < idx.length;){ let j = i; while (j < idx.length && ps[idx[j]] === ps[idx[i]]) j++; const avg = (i + j + 1) / 2; for (let k = i; k < j; k++) if (ys[idx[k]]){ sum += avg; pos++ } i = j }
  const neg = ys.length - pos; return pos && neg ? (sum - pos * (pos + 1) / 2) / (pos * neg) : NaN;
}
function metrics(ps, ys){
  const n = ys.length; let ll = 0, br = 0; const bins = Array.from({length: 10}, () => [0, 0, 0]);
  for (let i = 0; i < n; i++){ const p = Math.min(.999, Math.max(.001, ps[i])), y = ys[i]; ll -= y ? Math.log(p) : Math.log(1 - p); br += (p - y) ** 2; const b = bins[Math.min(9, Math.floor(p * 10))]; b[0] += p; b[1] += y; b[2]++ }
  const ece = bins.reduce((s, b) => s + (b[2] ? Math.abs(b[0] - b[1]) : 0), 0) / n;
  return {n, auc: +auc(ps, ys).toFixed(4), logloss: +(ll / n).toFixed(4), brier: +(br / n).toFixed(4), ece: +ece.toFixed(4)};
}

// ---------------------------------------------------------------- run
const rows = simulate(); rows.sort((a, b) => a.l - b.l || a.t - b.t); annotate(rows);
const train = rows.filter(r => r.l % 5 < 3), test = rows.filter(r => r.l % 5 >= 3);
const subsets = {all: () => true, 'seen before': r => r.n > 0, 'after a day or more': r => r.gap != null && r.gap >= 1};
const out = {version: 'bench-1', simulated: true, learners: NL, days: DAYS, seed: SEED, rows: rows.length, train: train.length, test: test.length,
  truthAUC: metrics(test.map(r => r.p), test.map(r => r.ok)).auc, models: {}};
for (const [name, fit] of Object.entries(models)){
  const pred = fit(train), ps = test.map(r => pred(r));   // online: each learner's earlier test attempts only
  out.models[name] = {};
  for (const [sn, f] of Object.entries(subsets)){ const I = test.map((r, i) => i).filter(i => f(test[i])); out.models[name][sn] = metrics(I.map(i => ps[i]), I.map(i => test[i].ok)) }
}
fs.writeFileSync(path.join(__dirname, 'bench_result.json'), JSON.stringify(out, null, 1));
console.log(`SIMULATED learners: ${NL} × ${DAYS} days, ${rows.length} attempts (test ${test.length}); AUC of the true probabilities ${out.truthAUC}`);
for (const sn of Object.keys(subsets)){
  console.log(`\n${sn}`.padEnd(62) + 'AUC     logloss brier   ECE');
  for (const [name, m] of Object.entries(out.models)) console.log(name.padEnd(61) + [m[sn].auc, m[sn].logloss, m[sn].brier, m[sn].ece].map(x => String(x).padEnd(8)).join(''));
}
