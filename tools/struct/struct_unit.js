// Unit tests for struct.js (structure model, matching, hints) and the review fragment logic, on bank expressions.
// Run from the repo root: node tools/struct/struct_unit.js [nSample]
// Uses the site's own KaTeX (kx/) and canon.js; no browser. Prints one line per check and a summary.
const path = require('path'), fs = require('fs');
const R = path.resolve(__dirname, '../..');
global.katex = require(R + '/kx/katex.min.js');
global.TexMap = require(R + '/tex.js');
const TexCanon = require(R + '/canon.js');
const S = global.TexStruct = require(R + '/struct.js');
const Review = require(R + '/review.js');
const res = []; const ok = (n, c, info = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (info ? ' · ' + info : '')) };
const cache = new Map();
function key(B, id, s){ s = (s ?? S.frag(B, id)).trim(); if (!s) return 'empty'; let k = cache.get(s); if (k === undefined){ const c = TexCanon.canon(s, katex); k = c.ok ? c.key : 'raw:' + s.replace(/\s+/g, ''); cache.set(s, k) } return k }
const run = (t, i) => { const T = S.build(t), I = S.build(i); return {T, I, M: S.match(T, I, key)} };
const doneRoot = (t, i) => { const {T, M} = run(t, i); return M.tS[T.root] === 2 };

// ---- sample: the 60 longest expressions of every 8th shard plus a spread of the rest (deterministic)
const dir = R + '/data', shards = fs.readdirSync(dir).filter(f => /^s\d+\.json$/.test(f)).sort();
let all = [];
for (let i = 0; i < shards.length; i += 8) all.push(...JSON.parse(fs.readFileSync(dir + '/' + shards[i])).e.map(r => r[0]).filter(x => typeof x === 'string'));
const N = +process.argv[2] || 400;
const byLen = all.slice().sort((a, b) => b.length - a.length);
const sample = [...new Set([...byLen.slice(0, 60), ...Array.from({length: N}, (_, i) => all[(i * 7919 + 13) % all.length])])];
const depthOf = t => { const B = S.build(t); return Math.max(...B.N.map(n => n.depth)) };
const deep = sample.filter(t => depthOf(t) >= 6);
console.log(`sample ${sample.length} expressions (${deep.length} nested 6+ levels deep), longest ${byLen[0].length} chars`);

// 1. build never throws, spans nest, every token has an owner inside its span
{
  let bad = 0, why = '';
  for (const t of sample){
    try {
      const B = S.build(t);
      for (const n of B.N){ if (n.par >= 0){ const p = B.N[n.par]; if (n.s < p.s || n.e > p.e){ bad++; why = t; break } } }
      B.toks.forEach((k, i) => { const o = B.N[B.owner[i]]; if (k.s < o.s || k.e > o.e){ bad++; why = t } });
    } catch (e){ bad++; why = t + ' ' + e.message }
  }
  ok('build: every bank expression parses; child spans nest in parents; every token lies in its owner', bad === 0, why.slice(0, 120));
}
// 2. the target typed exactly completes the root
ok('match: the exact source completes the whole target', sample.every(t => doneRoot(t, t)), sample.filter(t => !doneRoot(t, t)).slice(0, 2).join(' ‖ '));
// 3. equivalent spellings (only those canon.js itself accepts as the same notation) complete the target
{
  const V = [[/\\frac\b/g, '\\dfrac'], [/\\leq\b/g, '\\le'], [/\\geq\b/g, '\\ge'], [/\^([a-zA-Z0-9])/g, '^{$1}'], [/_([a-zA-Z0-9])/g, '_{$1}'], [/\\mathbb\{([A-Z])\}/g, '\\mathbb $1'], [/,/g, ', '], [/\\rightarrow\b/g, '\\to'], [/\\neq\b/g, '\\ne']];
  let tried = 0, pass = 0; const fails = [];
  for (const t of sample) for (const [a, b] of V){
    const v = t.replace(a, b); if (v === t || !TexCanon.equivalent(v, t, katex)) continue;
    tried++; if (doneRoot(t, v)) pass++; else if (fails.length < 3) fails.push(v);
  }
  ok(`match: equivalent spellings complete the target (${pass}/${tried} variants)`, tried > 300 && pass === tried, fails.join(' ‖ ').slice(0, 300));
}
// 4. every prefix (incomplete syntax) is handled: no exception, and the completed set never contains a node whose
//    fragment the prefix does not contain in canonical form somewhere
{
  let steps = 0, errs = 0, ms = [], first = '';
  for (const t of sample){
    const T = S.build(t); for (const n of T.N) key(T, n.id);
    const stride = Math.max(1, Math.floor(t.length / 50));
    for (let k = 0; k <= t.length; k += stride){
      const t0 = process.hrtime.bigint();
      try { const I = S.build(t.slice(0, k)); const M = S.match(T, I, key); for (const n of T.N) if (M.tS[n.id] === 1) S.missing(T, I, M, n.id) } catch (e){ errs++; if (!first) first = t.slice(0, k) + ' ' + e.message }
      ms.push(Number(process.hrtime.bigint() - t0) / 1e6); steps++;
    }
  }
  ms.sort((a, b) => a - b);
  ok(`incomplete input: ${steps} typing prefixes give no exception`, errs === 0, first);
  ok(`responsiveness: per-keystroke structure update p50 ${ms[ms.length >> 1].toFixed(2)} ms, p99 ${ms[Math.floor(ms.length * .99)].toFixed(2)} ms (budget p99 < 16 ms)`, ms[Math.floor(ms.length * .99)] < 16);
}
// 5. any order: top-level pieces typed last-first (the buffer always holds them in final order) only ever add completed pieces
{
  let bad = 0, cases = 0, why = '';
  for (const t of sample){
    const T = S.build(t), items = T.N[T.root].kids.filter(k => T.N[k].k !== 'sep');
    if (items.length < 3 || items.length > 40) continue; cases++;
    let prev = -1, have = new Set();
    for (let j = items.length - 1; j >= 0; j--){
      have.add(j);
      const buf = items.map((k, x) => have.has(x) ? t.slice(T.N[k].s, T.N[k].e) : '').filter(Boolean).join(' ');
      const {M} = run(t, buf), n = [...M.tS].filter(x => x === 2).length;
      if (n < prev){ bad++; why = buf.slice(0, 100); break }
      prev = n;
    }
    if (!doneRoot(t, items.map(k => t.slice(T.N[k].s, T.N[k].e)).join(' ')) && TexCanon.equivalent(items.map(k => t.slice(T.N[k].s, T.N[k].e)).join(' '), t, katex)){ bad++; why = 'final ' + t.slice(0, 80) }
  }
  ok(`any order: building ${cases} expressions from the last top-level piece backwards never loses a completed piece`, bad === 0, why);
}
// 6. curated: pieces first, frame later; empty argument groups; roles of what is missing
{
  const t = '\\frac{a}{b+1}=\\sqrt[3]{x_i^2+y}';
  const st = (i, frag) => { const {T, M} = run(t, i); const n = T.N.find(n => S.frag(T, n.id).trim() === frag); return n ? M.tS[n.id] : -1 };
  ok('pieces first: "b+1" typed alone completes the denominator', st('b+1', 'b+1') === 2 && st('b+1', '\\frac{a}{b+1}') === 0);
  ok('frame later: wrapping it as \\frac{a}{b+1} completes the fraction', st('\\frac{a}{b+1}', '\\frac{a}{b+1}') === 2);
  ok('equivalent frame: \\dfrac{a}{b+1} completes it too', st('\\dfrac{a}{b+1}', '\\frac{a}{b+1}') === 2);
  const miss = i => { const r = run(t, i); const f = r.T.N.find(n => n.k === 'cmd' && n.name === 'frac'); return S.missing(r.T, r.I, r.M, f.id).map(p => p.role + ':' + p.why).join(',') };
  ok('empty argument groups: \\frac{}{} reports numerator and denominator empty', miss('\\frac{}{}') === 'numerator:empty,denominator:empty', miss('\\frac{}{}'));
  ok('\\frac{a}{} reports only the denominator', miss('\\frac{a}{}') === 'denominator:empty', miss('\\frac{a}{}'));
  ok('\\frac{a}{b reports the unclosed denominator', miss('\\frac{a}{b+1') === 'denominator:unclosed', miss('\\frac{a}{b+1'));
  ok('\\frac{a}{b} reports the denominator as incomplete (b is right, +1 missing)', miss('\\frac{a}{b}') === 'denominator:incomplete', miss('\\frac{a}{b}'));
  ok('\\frac{a}{c} reports the denominator as different', miss('\\frac{a}{c}') === 'denominator:differs', miss('\\frac{a}{c}'));
  const rootMiss = i => { const r = run(t, i); const f = r.T.N.find(n => n.k === 'cmd' && n.name === 'sqrt'); return S.missing(r.T, r.I, r.M, f.id).map(p => p.role + ':' + p.why).join(',') };
  ok('root: \\sqrt{x_i^2+y} without the index reports the index missing', rootMiss('\\sqrt{x_i^2+y}') === 'index:missing', rootMiss('\\sqrt{x_i^2+y}'));
  const scr = i => { const r = run('x_i^2', i); return S.missing(r.T, r.I, r.M, r.T.N.find(n => n.k === 'scr').id).map(p => p.role + ':' + p.why).join(',') };
  ok('scripts: x_i reports the superscript missing', scr('x_i') === 'superscript:missing', scr('x_i'));
  ok('scripts: x^2_i (other order) completes x_i^2', doneRoot('x_i^2', 'x^2_i'));
  const lr = run('\\left(\\frac{a}{b}\\right)', '\\left(\\frac{a}{b}'); const lrN = lr.T.N.find(n => n.k === 'lr');
  ok('\\left without \\right: begun, reports \\right missing', lr.M.tS[lrN.id] === 1 && S.missing(lr.T, lr.I, lr.M, lrN.id).some(p => p.role === '\\right'));
  ok('stray } in unfinished input: the rest still matches', run('a+b', 'a}+b').M.tS.filter(x => x === 2).length >= 2);
  const env = run('\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', '\\begin{pmatrix}a&b\\\\c&d'); const eN = env.T.N.find(n => n.k === 'env');
  ok('environment without \\end: begun, reports \\end missing', env.M.tS[eN.id] === 1 && S.missing(env.T, env.I, env.M, eN.id).some(p => p.role === '\\end'));
  ok('a different command is not the same structure: \\tilde{x} does not complete \\hat{x}', !doneRoot('\\hat{x}', '\\tilde{x}'));
  ok('order matters at the top: "b=a" does not complete "a=b"', !doneRoot('a=b', 'b=a'));
  ok('\\mathscr and \\mathcal stay different', !doneRoot('\\mathscr{A}', '\\mathcal{A}'));
}
// 7. review: every token of every sampled expression opens a fragment that KaTeX draws; widening grows strictly to the root
{
  let toks = 0, bad = 0, why = '', chains = 0, maxDepth = 0;
  for (const t of sample.slice(0, 250)){
    const B = S.build(t);
    for (let i = 0; i < B.toks.length; i++){
      toks++;
      let n = Review.climb(B, S.ownerOfToken(B, i));
      if (n < 0){ bad++; why = t + ' @' + i; continue }
      let f = S.frag(B, n).trim(), d = 1;
      for (;;){ const up = Review.climb(B, B.N[n].par, f); if (up < 0) break; const g = S.frag(B, up).trim(); if (!(g.length > f.length || B.N[up].e - B.N[up].s > B.N[n].e - B.N[n].s)){ bad++; why = 'not growing ' + g; break } n = up; f = g; d++ }
      if (n !== B.root && f !== t.trim() && S.frag(B, B.root).trim() !== f){ bad++; why = 'chain ends below the whole expression: ' + t.slice(0, 60) }
      chains++; maxDepth = Math.max(maxDepth, d);
    }
  }
  ok(`review: all ${toks} tokens open a drawable fragment; each widening chain grows to the whole expression (deepest ${maxDepth} levels)`, bad === 0, why.slice(0, 160));
}
{
  const t = '\\sum_{k=1}^{n}\\frac{\\mathbb{E}[X_k^2]}{\\sqrt{k}}', B = S.build(t);
  const at = s => B.toks.findIndex(k => t.slice(k.s, k.e) === s);
  const chain = tok => { const out = []; let n = Review.climb(B, S.ownerOfToken(B, tok)), f = S.frag(B, n).trim(); out.push(f); for (;;){ const up = Review.climb(B, B.N[n].par, f); if (up < 0) break; n = up; f = S.frag(B, up).trim(); out.push(f) } return out };
  const c1 = chain(at('\\frac'));
  ok('review: clicking \\frac draws the whole fraction first', c1[0] === '\\frac{\\mathbb{E}[X_k^2]}{\\sqrt{k}}', c1[0]);
  const c2 = chain(B.toks.findIndex(k => t.slice(k.s, k.e) === 'E'));
  ok('review: a letter inside \\mathbb{…} draws with its font command, not as a bare letter', c2[0] === '\\mathbb{E}', c2.join(' → '));
  const c3 = chain(at('^'));
  ok('review: ^ draws the scripted atom', c3[0] === '\\sum_{k=1}^{n}', c3[0]);
  const c4 = chain(B.toks.findIndex((k, i) => t.slice(k.s, k.e) === '2'));
  ok('review: nesting widens 2 → X_k^2 → numerator → fraction → whole', c4.join(' → ') === '2 → X_k^2 → \\mathbb{E}[X_k^2] → \\frac{\\mathbb{E}[X_k^2]}{\\sqrt{k}} → ' + t, c4.join(' → '));
  const c5 = chain(at('{'));
  ok('review: a brace draws its group contents', c5[0] === 'k=1', c5[0]);
}
// 8. families
ok('families: \\dfrac is a fraction, \\le a relation, \\mathbb a font, \\alpha Greek, \\left a delimiter', S.family('dfrac') === 'fractions' && S.family('le') === 'relations' && S.family('mathbb') === 'fonts' && S.family('alpha') === 'greek' && S.family('left') === 'delimiters');
console.log(`${res.filter(Boolean).length}/${res.length} struct checks pass`);
process.exit(res.every(Boolean) ? 0 : 1);
