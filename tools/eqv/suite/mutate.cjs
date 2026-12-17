// eqv-1 regression cases from corpus targets. Every mutation is labelled by construction:
//   pos: a different spelling of the same notation under the policy (must be accepted)
//   neg: a different notation (must never be accepted); 'alg' negatives are also confirmed algebraically equal by the
//        Compute Engine, to test "never accept solely because it is algebraically equivalent".
// AST mutations use unified-latex 1.8.4 (parse -> edit nodes -> print); the rest are token-level string edits.
const P = require('@unified-latex/unified-latex-util-parse'), S = require('@unified-latex/unified-latex-util-to-string');
const ALIAS = [['le', 'leq'], ['ge', 'geq'], ['ne', 'neq'], ['to', 'rightarrow'], ['gets', 'leftarrow'], ['land', 'wedge'], ['lor', 'vee'], ['lnot', 'neg'], ['dfrac', 'frac'], ['tfrac', 'frac'], ['dbinom', 'binom'], ['tbinom', 'binom']];
const VARIANT = [['epsilon', 'varepsilon'], ['phi', 'varphi'], ['theta', 'vartheta'], ['rho', 'varrho'], ['sigma', 'varsigma'], ['pi', 'varpi'], ['kappa', 'varkappa'], ['Gamma', 'varGamma']];
const OPS = [['le', 'leqslant'], ['ge', 'geqslant'], ['sum', 'prod'], ['cup', 'sqcup'], ['subset', 'subseteq'], ['cdot', 'times'], ['to', 'mapsto'], ['in', 'ni'], ['cap', 'sqcap'], ['int', 'oint'], ['leq', 'prec'], ['approx', 'simeq'], ['equiv', 'cong'], ['mathcal', 'mathscr'], ['mathbb', 'mathbf'], ['mathbf', 'boldsymbol'], ['mathrm', 'mathsf'], ['hat', 'bar'], ['tilde', 'hat'], ['dot', 'ddot'], ['vec', 'overrightarrow'], ['bar', 'overline'], ['infty', 'propto'], ['partial', 'delta'], ['ell', 'l']];
const SCOPED = /\\(rm|bf|it|cal|sf|tt|sl|mit|em|over|choose|atop|above|brace|brack|scriptstyle|scriptscriptstyle|displaystyle|textstyle|color|large|Large|small|tiny|huge|Huge)\b/;
const FONTCMD = /\\(rm|bf|it|cal|sf|tt|sl|mit|bm|pmb|Bbb|mathbf|boldsymbol|mathrm|mathsf|mathcal|mathbb|mathit|mathtt|mathfrak|mathscr|mathbfit|operatorname|textbf|textit|textrm|textsf|texttt|bold|frak|mathsfit)\b/;
const FONTSWAP = new Set(['mathcal', 'mathscr', 'mathbb', 'mathbf', 'boldsymbol', 'mathrm', 'mathsf']);
// characters that are part of a dimension (\kern0.1em, \hspace{2pt}) or an array column spec are not symbols
function protectedAt(src){ const p = new Uint8Array(src.length); let m;
  const re = /\\(kern|mkern|hskip|mskip|hspace\*?|vspace\*?|mspace|raisebox|rule|kern)\s*\{?\s*-?[\d.]+\s*(em|ex|pt|mm|cm|mu|in|bp|pc|dd|sp)?\}?|\\begin\{(array|tabular|subarray)\}\{[^}]*\}|-?[\d.]+\s*(em|ex|pt|mm|cm|mu)\b|\\smash\s*\[[^\]]*\]|\\begin\{\w+\*?\}\s*\[[^\]]*\]|\\genfrac\s*\{[^}]*\}\s*\{[^}]*\}\s*\{[^}]*\}\s*\{[^}]*\}|\\genfrac\s*\S\S\s*\{[^}]*\}\s*\{[^}]*\}/g;
  while ((m = re.exec(src))) for (let i = m.index; i < m.index + m[0].length; i++) p[i] = 1; return p }
const TEXTY = /\\(text\w*|mbox|hbox|operatorname\*?|mathrm|label|tag)\b/;
function walk(nodes, f){ for (const n of nodes || []){ f(n); if (Array.isArray(n.content)) walk(n.content, f); for (const a of n.args || []) walk(a.content, f) } }
const parse = s => { try { return P.parseMath(s) } catch { return null } };
const print = a => S.toString(a);
// edits are made on the source text at the node positions unified-latex reports, so its printer never rewrites
// anything else (the printer is not used for labelled cases)
const pos0 = n => n.position && n.position.start.offset, pos1 = n => n.position && n.position.end.offset;
const splice = (src, a, b, t) => src.slice(0, a) + t + src.slice(b);
function macroSwap(ast, pairs, src){ // one case per macro name present
  const out = []; const seen = new Set();
  walk(ast, n => { if (n.type !== 'macro' || !n.position || seen.has(n.content)) return; for (const [a, b] of pairs){ const to = n.content === a ? b : n.content === b ? a : null;
    if (to){ const at = pos0(n); if (src.slice(at, at + 1 + n.content.length) !== '\\' + n.content) continue;
      if (FONTSWAP.has(n.content) && !/^\s*(\{\s*[A-Za-z]+\s*\}|[A-Za-z](?![A-Za-z]))/.test(src.slice(at + 1 + n.content.length))) continue;
      seen.add(n.content); out.push([splice(src, at, at + 1 + n.content.length, '\\' + to + (/[a-zA-Z]/.test(src[at + 1 + n.content.length] || '') ? ' ' : '')), n.content + '>' + to]); break } } });
  return out;
}
function scripts(ast, src){ // x_a^b <-> x^b_a (pos); swap the contents (neg); a lone ^ -> _ (neg)
  const pos = [], neg = []; let done = 0;
  const visit = list => { for (let i = 0; i + 1 < list.length && done < 2; i++){
    const a = list[i], b = list[i + 1];
    if (a.type === 'macro' && b.type === 'macro' && ((a.content === '_' && b.content === '^') || (a.content === '^' && b.content === '_')) && a.args && b.args && a.position && b.position){
      const A = src.slice(pos0(a), pos1(a)), B = src.slice(pos0(b), pos1(b)); if (pos1(a) !== pos0(b)) continue;
      pos.push([splice(src, pos0(a), pos1(b), B + A), 'script-order']);
      const sa = A.slice(1), sb = B.slice(1); if (sa.trim() !== sb.trim()) neg.push([splice(src, pos0(a), pos1(b), A[0] + sb + B[0] + sa), 'script-swap']);
      done++;
    } } };
  visit(ast); walk(ast, n => { if (Array.isArray(n.content)) visit(n.content); for (const g of n.args || []) visit(g.content) });
  if (!/_/.test(src)){ const i = src.indexOf('^'); if (i > 0 && !/^\^\s*\{(\s|\\(tt|rm|bf|it|sf|cal|scriptstyle|displaystyle))*\}/.test(src.slice(i))) neg.push([splice(src, i, i + 1, '_'), 'sup-to-sub']) }
  return {pos, neg};
}
function letters(src, rnd){ // change one visible letter or digit outside text-like commands (neg); delete one (neg)
  const out = []; if (TEXTY.test(src)) return out;
  const prot = protectedAt(src); const idx = []; for (let i = 0; i < src.length; i++){ if (!prot[i] && /[a-zA-Z0-9]/.test(src[i]) && src[i - 1] !== '\\' && !/[a-zA-Z]/.test(src[i - 1] || '') && !/[a-zA-Z]/.test(src[i + 1] || '')) idx.push(i) }
  if (!idx.length) return out;
  const i = idx[Math.floor(rnd() * idx.length)], c = src[i];
  const r = /[0-9]/.test(c) ? String((+c + 1) % 10) : c === 'z' ? 'y' : c === 'Z' ? 'Y' : String.fromCharCode(c.charCodeAt(0) + 1);
  out.push([src.slice(0, i) + r + src.slice(i + 1), 'symbol-change']);
  const j = idx[Math.floor(rnd() * idx.length)]; out.push([src.slice(0, j) + src.slice(j + 1), 'delete-symbol']);
  const k = idx[Math.floor(rnd() * idx.length)]; if (!/[0-9]/.test(src[k]) && !FONTCMD.test(src)) out.push([src.slice(0, k) + '\\mathbf{' + src[k] + '}' + src.slice(k + 1), 'font-wrap']);
  return out;
}
function strPos(src){ // spellings: braces round single-character scripts, \left/\right and \big removal, spaces, \displaystyle
  const out = [];
  const br = src.replace(/([\^_])([a-zA-Z0-9])(?![a-zA-Z])/g, '$1{$2}'); if (br !== src) out.push([br, 'brace-script']);
  const nl = (src.match(/\\left\b/g) || []).length, nr = (src.match(/\\right\b/g) || []).length;
  if (nl && nl === nr && !SCOPED.test(src) && !/\\left\s*[.\\]|\\right\s*[.\\]|\\middle/.test(src)){ const s2 = src.replace(/\\left\s*([(\[|])/g, '$1').replace(/\\right\s*([)\]|])/g, '$1'); if (!/\\left|\\right/.test(s2)) out.push([s2, 'left-right']) }
  if (/\\[bB]igg?[lr]?\s*[(\[)\]|]/.test(src)) out.push([src.replace(/\\[bB]igg?[lr]?\s*([(\[)\]|])/g, '$1'), 'big-delim']);
  if (!TEXTY.test(src)){ out.push([src.replace(/(?<!\\)([=+<>])/g, ' $1 '), 'spaces']); out.push(['\\displaystyle ' + src, 'displaystyle']) }
  if (/(?<!\\)=/.test(src) && !TEXTY.test(src)) out.push([src.replace(/(?<!\\)=/, '=\\,'), 'thin-space']);
  return out;
}
function strNeg(src){ // bracket kind, top-level + / - flip
  const out = [];
  if (/\((?![^()]*\\)/.test(src) && !/\\left|\\right|\\big|\\Big/.test(src)){ const s2 = src.replace('(', '[').replace(/\)(?!.*\))/, ']'); if (s2 !== src) out.push([s2, 'bracket-kind']) }
  if (/[^\\{]\+/.test(src)) out.push([src.replace(/([^\\{])\+/, '$1-'), 'plus-minus']);
  return out;
}
// candidates that look algebraically equal; kept as 'alg' negatives only when the Compute Engine agrees
function algebraic(src){
  const out = []; const eq = src.indexOf('='); const L = eq > 0 ? src.slice(0, eq) : src, R = eq > 0 ? src.slice(eq) : '';
  const m = /^([a-zA-Z0-9]+)\+([a-zA-Z0-9]+)$/.exec(L.trim()); if (m && m[1] !== m[2]) out.push([m[2] + '+' + m[1] + R, 'alg-commute']);
  const f = /\\frac\{([^{}]+)\}\{([^{}]+)\}/.exec(src); if (f) out.push([src.replace(f[0], '(' + f[1] + ')/(' + f[2] + ')'), 'alg-slash']);
  const s = /\\sqrt\{([^{}]+)\}/.exec(src); if (s) out.push([src.replace(s[0], '(' + s[1] + ')^{1/2}'), 'alg-sqrt']);
  const p = /([a-zA-Z])\^\{?-1\}?/.exec(src); if (p) out.push([src.replace(p[0], '\\frac{1}{' + p[1] + '}'), 'alg-inverse']);
  return out;
}
function cases(src, rnd){
  const ast = parse(src); const pos = [], neg = [], alg = [];
  if (ast){
    pos.push(...macroSwap(ast, ALIAS, src).map(([s, w]) => [s, 'alias ' + w]));
    const sc = scripts(ast, src); pos.push(...sc.pos); neg.push(...sc.neg);
    neg.push(...macroSwap(ast, VARIANT, src).map(([s, w]) => [s, 'variant ' + w]));
    const ops = macroSwap(ast, OPS, src).map(([s, w]) => [s, 'op ' + w]); for (let i = ops.length - 1; i > 0; i--){ const j = Math.floor(rnd() * (i + 1)); [ops[i], ops[j]] = [ops[j], ops[i]] } neg.push(...ops.slice(0, 2));
    const wide = []; walk(ast, n => { if (!wide.length && n.type === 'macro' && (n.content === 'hat' || n.content === 'tilde') && n.position){ const m = /^\\(hat|tilde)\s*(\{\s*[a-zA-Z0-9]\s*\}|\s[a-zA-Z0-9]|[a-zA-Z0-9])(?![a-zA-Z0-9])/.exec(src.slice(pos0(n))); if (m && (m[2].length === 1 || /^[{\s]/.test(m[2]))) wide.push([splice(src, pos0(n), pos0(n) + 1 + m[1].length, '\\wide' + m[1] + (/^\s/.test(m[2]) ? '' : '')), 'alias ' + m[1] + '>wide' + m[1]]) } }); pos.push(...wide);
  }
  pos.push(...strPos(src)); neg.push(...letters(src, rnd), ...strNeg(src)); alg.push(...algebraic(src));
  const uniq = a => { const s = new Set([src]); return a.filter(([x]) => !s.has(x) && s.add(x)) };
  return {pos: uniq(pos), neg: uniq(neg), alg: uniq(alg)};
}
module.exports = {cases, parse, print};
