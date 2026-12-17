// Property-based eqv-1 checks (fast-check 3) over corpus targets. Usage: node prop.cjs <dataDir> <runs>
const fc = require('fast-check'), fs = require('fs'), path = require('path');
const DIR = process.argv[2], RUNS = +process.argv[3] || 5000;
const man = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json')));
const mk = () => require(__dirname + '/../../../eqv/verify.cjs').create({katex: require('katex'), verified: new Set(man.eqv.verified)});
const V = mk(), V2 = mk(); const Mu = require('./mutate.cjs');
const rows = []; for (const f of fs.readdirSync(DIR).filter(f => /^s\d+\.json$/.test(f)).sort().slice(0, 4)) rows.push(...JSON.parse(fs.readFileSync(path.join(DIR, f))).e);
const T = r => V.prepare({src: r[0], xc: !!(r[4] && r[6] !== 1), q: r[6] === 1});
let s0 = 7; const rnd = () => (s0 = (s0 * 16807) % 2147483647) / 2147483647;
const out = {}; const note = (k, ok, ex) => { const o = out[k] || (out[k] = {runs: 0, fail: 0, ex: []}); o.runs++; if (!ok){ o.fail++; if (o.ex.length < 10) o.ex.push(ex) } return true };
(async () => {
  const idx = fc.integer({min: 0, max: rows.length - 1});
  // 1. reflexive: every target accepts itself (and itself with surrounding spaces)
  await fc.assert(fc.asyncProperty(idx, async i => { const r = rows[i], t = T(r); const a = await V.check(r[0], t), b = await V.check('  ' + r[0] + ' ', t);
    return note('reflexive', a.state === 'accept' && b.state === 'accept', {t: r[0], a, b}) }), {numRuns: RUNS});
  // 2. two spellings in a row stay the same notation
  await fc.assert(fc.asyncProperty(idx, fc.nat(), fc.nat(), async (i, j, k) => { const r = rows[i], c1 = Mu.cases(r[0], rnd).pos; if (!c1.length) return true;
    const [m1] = c1[j % c1.length]; const c2 = Mu.cases(m1, rnd).pos; if (!c2.length) return true; const [m2, kind] = c2[k % c2.length];
    const d = await V.check(m2, T(r)); return note('pos∘pos accepted', d.state === 'accept' || d.state === 'ambiguous', {t: r[0], m2, kind, d}) && note('pos∘pos accepted without ambiguity', d.state === 'accept', {t: r[0], m2, kind, d}) }), {numRuns: RUNS});
  // 3. a respelling followed by a real change is still rejected
  await fc.assert(fc.asyncProperty(idx, fc.nat(), fc.nat(), async (i, j, k) => { const r = rows[i], c1 = Mu.cases(r[0], rnd).pos; if (!c1.length) return true;
    const [m1] = c1[j % c1.length]; const c2 = Mu.cases(m1, rnd).neg; if (!c2.length) return true; const [m2, kind] = c2[k % c2.length];
    const d = await V.check(m2, T(r)); return note('pos∘neg never accepted', d.state !== 'accept', {t: r[0], m2, kind, d}) }), {numRuns: RUNS});
  // 4. every proper prefix of a target is never accepted, unless all that is missing is spacing or empty groups
  await fc.assert(fc.asyncProperty(idx, fc.double({min: 0, max: 1, noNaN: true}), async (i, x) => { const r = rows[i], n = Math.floor(x * r[0].length); const p = r[0].slice(0, n), rest = r[0].slice(n);
    const d = await V.check(p, T(r)); const harmless = /^(\s|\{\}|\\[,;:!> ]|\\quad|\\qquad|~)*$/.test(rest);
    return note('proper prefix not accepted', d.state !== 'accept' || harmless, {t: r[0], p, d}) && note('prefix never throws', true) }), {numRuns: RUNS});
  // 5. determinism: a fresh engine and a reversed order give the same decisions
  await fc.assert(fc.asyncProperty(fc.array(fc.tuple(idx, fc.nat()), {minLength: 2, maxLength: 6}), async list => {
    const items = list.map(([i, j]) => { const r = rows[i], c = Mu.cases(r[0], rnd), all = [...c.pos, ...c.neg]; return [r, all.length ? all[j % all.length][0] : r[0]] });
    const a = []; for (const [r, m] of items) a.push((await V.check(m, T(r))).state);
    const b = []; for (const [r, m] of items.slice().reverse()) b.push((await V2.check(m, V2.prepare({src: r[0], xc: !!(r[4] && r[6] !== 1), q: r[6] === 1}))).state);
    return note('deterministic across engines and order', JSON.stringify(a) === JSON.stringify(b.reverse()), {a, b}) }), {numRuns: Math.max(200, RUNS / 10)});
  console.log(JSON.stringify({rows: rows.length, runs: RUNS, out}, null, 1));
})();
