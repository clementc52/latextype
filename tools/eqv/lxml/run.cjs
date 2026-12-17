// LaTeXML 0.8.8 offline cross-check on a random corpus sample: one document, one display per target, presentation
// MathML via latexmlpost; each formula's MathML goes through the same adapter and canon policy as MathJax's.
// Usage: node run.cjs <dataDir> <n> <outDir>
const fs = require('fs'), path = require('path'), {execFileSync} = require('child_process');
const [DIR, N, OUT] = [process.argv[2], +process.argv[3], process.argv[4]]; fs.mkdirSync(OUT, {recursive: true});
const C = require(__dirname + '/../../../canon.js'), K = require('katex'), A = require(__dirname + '/../../../eqv/adapt.js');
const rows = []; for (const f of fs.readdirSync(DIR).filter(f => /^s\d+\.json$/.test(f)).sort()) rows.push(...JSON.parse(fs.readFileSync(path.join(DIR, f))).e.map(r => r[0]));
let s = 99; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; const pick = []; const seen = new Set();
while (pick.length < N){ const i = Math.floor(rnd() * rows.length); if (!seen.has(i)){ seen.add(i); pick.push(rows[i]) } }
const doc = '\\documentclass{article}\\usepackage{amsmath,amssymb,mathrsfs,bm,mathtools}\\newcommand{\\R}{\\mathbb{R}}\\newcommand{\\N}{\\mathbb{N}}\\newcommand{\\Z}{\\mathbb{Z}}\\begin{document}\n' + pick.map((e, i) => `\\section*{E${i}}\n\\[ ${e} \\]\n`).join('') + '\\end{document}\n';
fs.writeFileSync(OUT + '/s.tex', doc);
const t0 = Date.now();
try { execFileSync('latexml', ['--quiet', '--dest=' + OUT + '/s.xml', OUT + '/s.tex'], {stdio: 'ignore', timeout: 3600e3}) } catch {}
try { execFileSync('latexmlpost', ['--quiet', '--format=xhtml', '--pmml', '--nodefaultresources', '--dest=' + OUT + '/s.xhtml', OUT + '/s.xml'], {stdio: 'ignore', timeout: 3600e3}) } catch {}
const html = fs.existsSync(OUT + '/s.xhtml') ? fs.readFileSync(OUT + '/s.xhtml', 'utf8') : '';
// split by section heading so a formula LaTeXML could not convert does not shift the others
const parts = html.split(/<h\d[^>]*>[\s\S]*?E(\d+)[\s\S]*?<\/h\d>/);
const byIdx = {}; for (let i = 1; i < parts.length; i += 2){ const m = /<math[\s\S]*?<\/math>/.exec(parts[i + 1] || ''); if (m) byIdx[+parts[i]] = m[0] }
// LaTeXML writes styled letters as Unicode math alphanumerics (U+1D400…); KaTeX and MathJax use mathvariant
const BLK = [[0x1D400, 'bold'], [0x1D434, 'italic'], [0x1D468, 'bold-italic'], [0x1D49C, 'script'], [0x1D4D0, 'bold-script'], [0x1D504, 'fraktur'], [0x1D538, 'double-struck'], [0x1D56C, 'bold-fraktur'], [0x1D5A0, 'sans-serif'], [0x1D5D4, 'bold-sans-serif'], [0x1D608, 'sans-serif-italic'], [0x1D63C, 'sans-serif-bold-italic'], [0x1D670, 'monospace']];
const GBLK = [[0x1D6A8, 'bold'], [0x1D6E2, 'italic'], [0x1D71C, 'bold-italic'], [0x1D756, 'bold-sans-serif'], [0x1D790, 'sans-serif-bold-italic']];
const DBLK = [[0x1D7CE, 'bold'], [0x1D7D8, 'double-struck'], [0x1D7E2, 'sans-serif'], [0x1D7EC, 'bold-sans-serif'], [0x1D7F6, 'monospace']];
const LIKE = {'ℐ': 'script', 'ℛ': 'script', 'ℬ': 'script', 'ℰ': 'script', 'ℱ': 'script', 'ℋ': 'script', 'ℒ': 'script', 'ℳ': 'script', 'ℯ': 'script', 'ℊ': 'script', 'ℴ': 'script', 'ℝ': 'double-struck', 'ℕ': 'double-struck', 'ℤ': 'double-struck', 'ℚ': 'double-struck', 'ℂ': 'double-struck', 'ℙ': 'double-struck', 'ℍ': 'double-struck', 'ℭ': 'fraktur', 'ℌ': 'fraktur', 'ℑ': 'fraktur', 'ℜ': 'fraktur', 'ℨ': 'fraktur', 'ℎ': 'italic'};
function variantOf(ch){ const c = ch.codePointAt(0); if (LIKE[ch]) return LIKE[ch];
  const find = (B, size) => { for (let i = B.length - 1; i >= 0; i--) if (c >= B[i][0] && c < B[i][0] + size) return B[i][1] };
  if (c >= 0x1D400 && c < 0x1D6A4) return find(BLK, 52); if (c >= 0x1D6A8 && c < 0x1D7CA) return find(GBLK, 58); if (c >= 0x1D7CE && c < 0x1D800) return find(DBLK, 10) }
function styled(ml){ return ml.replace(/<(mi|mn|mo)((?:\s[^>]*)?)>([^<]*)<\/\1>/g, (m, tag, at, txt) => { const ch = [...txt]; if (ch.length !== 1) return m; const v = variantOf(ch[0]); if (!v) return m;
  const base = ch[0].normalize('NFKC'); if (v === 'italic') return `<${tag}${at.replace(/\smathvariant="[^"]*"/, '')}>${base}</${tag}>`; return `<${tag}${at.replace(/\smathvariant="[^"]*"/, '')} mathvariant="${v}">${base}</${tag}>` }) }
const st = {n: N, converted: 0, lxErr: 0, same: 0, diff: 0}, D = [];
pick.forEach((e, i) => { const ml = byIdx[i]; if (!ml || /ltx_ERROR|merror/.test(ml)){ st.lxErr++; return } st.converted++;
  let lk; try { lk = C.canonMathML(A.adapt(styled(ml).replace(/<annotation[\s\S]*?<\/annotation>/g, '').replace(/ xml:id="[^"]*"| id="[^"]*"| class="[^"]*"| alttext="[^"]*"/g, ''), C)) } catch (err){ lk = {ok: false, why: String(err.message)} }
  const kk = C.canon(e, K); if (lk.ok && kk.ok && lk.key === kk.key) st.same++; else { st.diff++; if (D.length < 300) D.push({e, k: kk.key, l: lk.key || lk.why}) } });
st.ms = Date.now() - t0; fs.writeFileSync(OUT + '/diff.json', JSON.stringify(D, null, 1)); console.log(JSON.stringify(st));
