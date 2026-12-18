// Unit checks for micro.js (micro-1): chunking, micro-exercise variants and choice of exercise by proficiency, on
// real bank expressions. Uses the site's own KaTeX to decide what draws. Run: node tools/tutor/micro_unit.js
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
global.TexMap = require(path.join(ROOT, 'tex.js'));
const S = require(path.join(ROOT, 'struct.js')); global.TexStruct = S;
const T = require(path.join(ROOT, 'tutor.js')), Mi = require(path.join(ROOT, 'micro.js'));
const katex = require(path.join(ROOT, 'kx', 'katex.min.js'));
const render = s => { try { return katex.renderToString(s, {throwOnError: true, strict: 'ignore'}) } catch { return null } };
const R = []; const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, i ? '· ' + String(i).slice(0, 240) : '') };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const bank = []; { const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 's020.json'))); for (const r of d.e) if (r[0].length < 160) bank.push(r[0].replace(/\s+/g, ' ').trim()) }
const lv = L => () => ({L, fresh: L < .2});
let n = 0, err = 0, bad = [], tot = 0, inner = 0, over = 0, sk0 = 0;
for (const e of bank.slice(0, 2000)){
  if (!render(e)) continue; n++;
  try {
    const B = S.build(e), K = T.skillsOf(B), C = Mi.chunks(B, K, lv(.1), 'k:fraction');
    tot += C.length; if (C.length > Mi.MAX) over++;
    for (const c of C){
      if (e.slice(c.s, c.e) !== c.src || !render(c.src)) bad.push(c.src);
      if (!c.skills.length) sk0++;
      for (const i of c.inner){ inner++; const k = C.findIndex(x => x.node === i); if (k < 0 || k > C.indexOf(c)) bad.push('order ' + c.src) }
    }
  } catch (x){ err++; if (err < 3) console.log(x.stack.split('\n').slice(0, 3).join(' ')) }
}
ok(`chunking ${n} bank expressions: no errors, every chunk is its own source span and draws on its own`, !err && !bad.length, bad.slice(0, 3).join(' | '));
ok(`at most ${Mi.MAX} chunks per expression, each teaching at least one skill (${tot} chunks, ${inner} inner links)`, !over && !sk0);
ok('inner pieces are always practised before the piece around them', !bad.some(b => b.startsWith('order')));

// variants: each one draws differently from the right source (or does not draw)
let vn = 0, vsame = 0; const kinds = new Set();
for (const e of bank.slice(0, 1500)){ const B = S.build(e), C = Mi.chunks(B, T.skillsOf(B), lv(.5), null); for (const c of C) for (const v of Mi.variants(c.src)){ vn++; kinds.add(v.kind); if (render(v.src) === render(c.src)) vsame++ } }
ok(`repair variants: ${vn} made, ${vsame} draw the same as the right answer (those are never offered: repairOf filters them)`, vn > 500 && kinds.size >= 5, [...kinds].join(' '));
const rp = Mi.repairOf('\\frac{a}{b+1}', render, () => 0);
ok('repairOf returns a wrong version that draws differently, with what is wrong', rp && render(rp.src) !== render('\\frac{a}{b+1}') && rp.why, JSON.stringify(rp));
// predict: distinct drawings, answer index right
let pn = 0, pbad = 0;
for (const e of bank.slice(0, 800)){ const B = S.build(e); for (const c of Mi.chunks(B, T.skillsOf(B), lv(.1), null)){ const o = Mi.predictOptions(c.src, render, rnd); if (!o) continue; pn++; const hs = o.opts.map(x => x.html); if (new Set(hs).size !== hs.length || o.opts[o.answer].src !== c.src) pbad++ } }
ok(`predict: ${pn} questions, every option draws differently and the answer is the real source`, pn > 100 && !pbad, pbad);
// identify
const id = Mi.identifyOptions('frac', render, rnd);
ok('identify: the right command and look-alikes that draw', id && id.opts.includes('\\frac') && id.opts.length >= 2 && id.opts[id.answer] === '\\frac', JSON.stringify(id));
// complete
const bl = Mi.blankOf('\\frac{a}{b+1}'), bs = Mi.blankOf('x_k^{2}');
ok('complete: one argument is emptied, caret in the gap, and putting the answer back gives the source', bl.pre === '\\frac{a}{}' && bl.caret === 9 && bl.pre.slice(0, bl.caret) + bl.answer + bl.pre.slice(bl.caret) === '\\frac{a}{b+1}', JSON.stringify(bl));
ok('complete: an unbraced script gets braces for the gap (x_k^{2} -> x_{}^{2} or x_k^{})', bs && (bs.pre === 'x_{}^{2}' || bs.pre === 'x_k^{}'), JSON.stringify(bs));
// steps by proficiency
const c0 = {src: '\\frac{a}{b+1}', head: 'frac', inner: [], skills: ['c:frac'], fresh: true}, mk = (L, fresh, mc = 1) => Mi.steps({...c0, L, fresh}, {render, mcLeft: mc, rnd});
const kindsAt = L => { const ks = new Set(); for (let k = 0; k < 60; k++) mk(L, L < .2).forEach(s => ks.add(s.type)); return ks };
const k1 = kindsAt(.1), k3 = kindsAt(.3), k5 = kindsAt(.5), k8 = kindsAt(.85);
ok('novice on a new command: recognise it first, then complete it (never only multiple choice)', k1.has('identify') && k1.has('complete') && [...Array(30)].every(() => { const st = mk(.1, true); return !Mi.MC(st[st.length - 1].type) }), [...k1].join(' '));
ok('multiple choice is spent sparingly: none once the expression has used its one', [...Array(30)].every(() => mk(.1, true, 0).every(s => !Mi.MC(s.type))));
ok('beginner: complete (sometimes after a predict)', k3.has('complete') && !k3.has('build') && !k3.has('identify'), [...k3].join(' '));
ok('developing: repair or build from the drawing', (k5.has('repair') || k5.has('build')) && !k5.has('complete'), [...k5].join(' '));
ok('proficient: only build, no recognition or scaffolds', k8.size === 1 && k8.has('build'), [...k8].join(' '));
ok('a piece made of done pieces: combine', Mi.steps({...c0, inner: [3], L: .5, fresh: false}, {render, mcLeft: 1, rnd})[0].type === 'combine');
ok('evidence: recognition for identify and predict, assisted for complete and repair, recall for build and combine', Mi.EVIDENCE.identify === 'recognize' && Mi.EVIDENCE.predict === 'recognize' && Mi.EVIDENCE.complete === 'assisted' && Mi.EVIDENCE.repair === 'assisted' && Mi.EVIDENCE.build === 'recall' && Mi.EVIDENCE.combine === 'recall');
ok('tutor: recognition and copying never move P(known) beyond the learning rate, nor start a memory schedule', (() => { const M = T.model({}); T.record(M, [{id: 'c:frac', ev: 'recognize', ok: true}], 1e12); T.record(M, [{id: 'c:frac', ev: 'recognize', ok: true}], 1e12 + 1); const r = M.sk['c:frac']; return r.L < .1 + .9 * .03 * 2 + 1e-9 && !r.fs && r.ev.recognize === 2 && !T.mastered(r) })());
// assembled line
const B = S.build('\\frac{a}{b}+\\sqrt{x}'), C = Mi.chunks(B, T.skillsOf(B), lv(.1), null);
const line = (d, i) => Mi.assembled(B.src, C, new Set(d), i).map(r => r.cls === 'cur' ? '[]' : r.cls === 'todo' ? '_' : r.t).join('');
ok('assembled line: given parts shown, pieces to do are boxes, done pieces appear as they are finished', line([], 0) === '[]+_' && line([0], 1) === '\\frac{a}{b}+[]' && line([0, 1], 2) === B.src, [line([], 0), line([0], 1)].join(' → '));
console.log(`${R.filter(Boolean).length}/${R.length} micro checks pass`);
process.exit(R.every(Boolean) ? 0 : 1);
