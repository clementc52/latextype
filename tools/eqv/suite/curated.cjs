// Curated eqv-1 cases: [target, input, label]; label pos (same notation: accept), neg (never accept), inc (incomplete).
// Each case runs twice: target cross-checked (fast tiers may decide) and not cross-checked (slow tier must confirm).
const P = (t, i) => [t, i, 'pos'], N = (t, i) => [t, i, 'neg'], I = (t, i) => [t, i, 'inc'];
const CASES = [
  P('\\le', '\\leq'), P('\\ge', '\\geq'), P('\\ne', '\\neq'), P('a\\neq b', 'a\\not= b'), P('x\\notin A', 'x\\not\\in A'), P('\\to', '\\rightarrow'),
  P('|x|', '\\vert x\\vert'), P('|x|', '\\lvert x\\rvert'), P('\\|x\\|', '\\Vert x\\Vert'), P('\\|x\\|', '\\lVert x\\rVert'), P('\\{x\\}', '\\lbrace x\\rbrace'),
  P('\\frac12', '\\frac{1}{2}'), P('\\frac{1}{2}', '\\dfrac{1}{2}'), P('\\frac{1}{2}', '\\tfrac12'), P('\\binom{n}{k}', '\\dbinom nk'),
  P('x_i^2', 'x^2_i'), P('x_i^2', 'x_{i}^{2}'), P('(x)', '\\left(x\\right)'), P('(x)', '\\bigl(x\\bigr)'), P('[x]', '\\Big[x\\Big]'),
  P('\\hat{x}', '\\widehat{x}'), P('\\tilde x', '\\widetilde{x}'), P('a b', 'ab'), P('f(x)\\,dx', 'f(x)dx'), P('\\displaystyle\\sum_i a_i', '\\sum_i a_i'),
  P('\\land', '\\wedge'), P('\\lor', '\\vee'), P('\\lnot p', '\\neg p'), P('\\gets', '\\leftarrow'), P('\\bm{x}', '\\boldsymbol{x}'), P('\\mathbb{R}', '\\R'),
  P('\\{1,2\\}', '\\left\\{1,2\\right\\}'), P('\\langle x\\rangle', '\\left\\langle x\\right\\rangle'), P('e^{i\\pi}', 'e^{i \\pi}'), P('x^{2}', 'x^2'),
  P('\\sqrt{x}', '\\sqrt x'), P('\\sqrt[3]{x}', '\\sqrt[3] x'), P('\\mathrm{d}x', '\\mathrm dx'), P('\\sum_{i=1}^n a_i', '\\sum^n_{i=1}a_i'),
  P('\\lim_{x\\to0} f', '\\lim_{x\\to 0}f'), P('f(x)', 'f (x)'), P('\\int_0^1 f', '\\int^1_0 f'), P('\\left[\\frac{a}{b}\\right]', '\\Bigg[\\frac ab\\Bigg]'),
  N('x^2', 'x_2'), N('\\le', '\\leqslant'), N('\\le', '<'), N('\\epsilon', '\\varepsilon'), N('\\phi', '\\varphi'), N('\\theta', '\\vartheta'),
  N('\\mathbf{x}', '\\boldsymbol{x}'), N('\\mathbf{x}', 'x'), N('\\mathcal{F}', '\\mathscr{F}'), N('\\mathcal F', '\\mathfrak F'), N('\\mathbb{R}', '\\mathbf{R}'),
  N('\\mathrm{d}x', 'dx'), N('\\hat x', '\\bar x'), N('\\bar x', '\\overline{x}'), N('\\vec x', '\\overrightarrow{x}'), N('\\dot x', '\\ddot x'), N('\\tilde x', '\\hat x'),
  N('a+b', 'b+a'), N('ab', 'ba'), N('\\frac{a}{b}', 'a/b'), N('\\sqrt{x}', 'x^{1/2}'), N('x^{-1}', '\\frac1x'), N('2x', 'x2'), N('\\frac{x}{2}', '\\frac12x'),
  N('(a,b)', '[a,b]'), N('\\{a\\}', '(a)'), N('\\langle a\\rangle', '<a>'), N('|x|', '\\|x\\|'), N('\\sum_{i=1}^n a_i', '\\sum_{i=1}n a_i'), N('\\int_0^1 f', '\\int_1^0 f'),
  N('\\sin x', 'sin x'), N('\\log x', '\\ln x'), N('e^{x+y}', 'e^x e^y'), N('x\\cdot y', 'x\\times y'), N('x\\cdot y', 'xy'), N('A\\subset B', 'A\\subseteq B'),
  N('A\\cup B', 'B\\cup A'), N('\\infty', '\\propto'), N('\\partial f', '\\delta f'), N('\\ell', 'l'), N('\\emptyset', '\\varnothing'), N('\\to', '\\mapsto'),
  N('\\Rightarrow', '\\implies'), N('\\approx', '\\simeq'), N('\\equiv', '='), N('x^{2^3}', '{x^2}^3'), N('x_{ij}', 'x_{i,j}'), N('x_{ij}', 'x_i j'),
  N('\\text{if } x', '\\text{if} x'), N('\\mathrm{T}', 'T'), N('A^T', 'A^\\top'), N('\\alpha', 'a'), N('O(n)', '\\mathcal{O}(n)'), N('\\Gamma', '\\varGamma'),
  N('\\pi', '\\varpi'), N('x\\in A', 'x\\ni A'), N('\\cdots', '\\ldots'), N('\\left(\\frac ab\\right)', '\\frac ab'), N('x^2+y^2=1', 'x^2+y^2=1.'),
  N('f\\colon X\\to Y', 'f: X\\to Y'), N('\\mathbb{1}', '1'), N('\\mathbf{1}', '1'), N('\\overline{AB}', '\\underline{AB}'), N('\\hbar', 'h'), N('\\nabla f', '\\Delta f'),
  N('\\sum_i a_i', '\\Sigma_i a_i'), N('\\prod_i a_i', '\\Pi_i a_i'), N('a\\otimes b', 'a\\times b'), N('\\langle x, y\\rangle', '(x, y)'), N('\\lfloor x\\rfloor', '[x]'),
  I('x^2+y', 'x^{2'), I('\\frac{a}{b}', '\\frac{a}'), I('\\left(x\\right)', '\\left(x'), I('\\sqrt{x}', '\\sqrt'), I('x_1', 'x_'), I('\\alpha', '\\'),
  I('\\begin{pmatrix}a\\end{pmatrix}', '\\begin{pmatrix} a'), I('\\frac{a}{b}', '\\frac'),
];
module.exports = {CASES};
if (require.main === module) (async () => {
  const V = require(__dirname + '/../../../eqv/verify.cjs').create({katex: require('katex'), verified: new Set(JSON.parse(require('fs').readFileSync(__dirname + '/../../../data/manifest.json')).eqv.verified)});
  const res = {pos: {}, neg: {}, inc: {}}, bad = [];
  for (const xc of [true, false]) for (const [t, i, l] of CASES){
    const r = await V.check(i, {src: t, xc, q: !xc}); const k = xc ? 'xc' : 'slow'; const b = res[l][k] || (res[l][k] = {}); b[r.state] = (b[r.state] || 0) + 1;
    const good = l === 'pos' ? r.state === 'accept' : l === 'neg' ? r.state !== 'accept' : r.state === 'incomplete';
    if (!good) bad.push({t, i, l, xc, r});
  }
  console.log(JSON.stringify({n: CASES.length * 2, res, bad}, null, 1));
})();
