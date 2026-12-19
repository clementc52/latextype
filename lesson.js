/* \LaTeX\text{type} — learn mode lessons (lesson-1): curriculum, prerequisite graph, lesson plans and exercises.
 *
 * Learn mode is a sequence of lessons. A lesson has a title, the constructions it teaches, and an anchor expression
 * that stays on screen for the whole lesson. Each construction in the anchor is a chunk: it is highlighted in the
 * drawing and taught in a panel next to it with a short explanation, an example whose arguments the learner can
 * edit (the drawing follows as they type), and small tasks on OTHER fragments (never the anchor itself):
 *   build     write a fragment from its drawing (and a few words). With the explanation open it is guided practice
 *             (assisted evidence); with the explanation closed and the syntax hidden it is recall.
 *   complete  the source of a fragment with one argument or script left empty: fill it in (assisted)
 *   repair    a source with a typical mistake and what it draws: fix it (assisted)
 *   predict   which drawing does this source give? (multiple choice, recognition only; used sparingly)
 * Then the learner writes the whole anchor (combine, recall) and an unfamiliar research expression that uses the
 * same constructions (apply, transfer). Reviews come back when the memory model says they are due (retain).
 *
 * Proficiency per construction comes from the learner model (tutor.js): a construction without evidence is taught;
 * one with weak or uncertain evidence starts with a short diagnostic (one recall task, no explanation); one that is
 * established is shown as known and the lesson goes straight on to writing whole expressions. The learner can open
 * any chunk in any order, hide or show the explanation, ask for more practice, skip, or say "I know this" (which
 * gives a diagnostic: knowing is shown, never assumed). Skipping, copying, recognising and assisted completion never
 * count as mastery.
 *
 * Every task's target is authored here and was checked (tools/lesson/lesson_unit.js): it draws, its broken variants
 * draw something different (or nothing), its words describe it. Anchors after the first lesson and every apply
 * expression come from the research corpus (tools/lesson/build_lessons.js -> data/lessons.json).
 * Pure functions only: drawing and equivalence are passed in.
 */
(function (root) {
  'use strict';
  const S = root.TexStruct || (typeof require !== 'undefined' ? require('./struct.js') : null);
  const Tu = root.Tutor || (typeof require !== 'undefined' ? require('./tutor.js') : null);
  const Cu = root.Cur || (typeof require !== 'undefined' ? require('./curriculum.js') : null);
  const VERSION = 'lesson-2';

  /* ---------------------------------------------------------------- constructions (units)
   * skills: the learner-model skills that make up the construction (evidence is recorded on each)
   * pre: constructions that must be at least practised (or known) before a lesson that teaches this one
   * explain: reviewed explanation, one idea per line; `…` marks source. syntax: the pattern with role names.
   * example: the editable example (#0, #1 … are the editable arguments). roles: role names as the learner reads them.
   * build: tasks {src, say, uses?: units it also needs}. repair: {bad, src, why}. predict: {src, opts}. */
  const UNITS = {
    frac: {
      name: 'Fractions', short: 'fraction', skills: ['c:frac', 'k:fraction'], pre: [], family: 'fractions',
      explain: ['`\\frac` makes a fraction. It takes two arguments, each in braces.',
        'The first argument is drawn on top (the numerator), the second underneath (the denominator).',
        'An argument can hold a whole expression: `\\frac{x+1}{2}`.'],
      syntax: '\\frac{numerator}{denominator}', roles: {numerator: 'numerator', denominator: 'denominator'},
      example: {tpl: '\\frac{#0}{#1}', args: ['a+1', 'b'], names: ['numerator', 'denominator']},
      build: [
        {src: '\\frac{1}{2}', say: 'one half'}, {src: '\\frac{a}{b}', say: 'a over b'}, {src: '\\frac{n+1}{n}', say: 'n + 1 over n'},
        {src: '\\frac{3}{x}', say: '3 over x'}, {src: '\\frac{x-1}{4}', say: 'x − 1 over 4'}, {src: '\\frac{p}{q+1}', say: 'p over q + 1'},
        {src: '\\frac{2}{k+3}', say: '2 over k + 3'}, {src: '\\frac{m}{2n}', say: 'm over 2n'},
        {src: '\\frac{1}{x^2}', say: '1 over x squared', uses: ['sup']}, {src: '\\frac{t^2}{2}', say: 't squared over 2', uses: ['sup']},
        {src: '\\frac{\\sqrt{2}}{2}', say: 'root 2 over 2', uses: ['sqrt']}, {src: '\\frac{a_1}{a_2}', say: 'a sub 1 over a sub 2', uses: ['sub']}],
      repair: [
        {bad: '\\frac(a)(b)', src: '\\frac{a}{b}', why: 'Arguments go in braces { }. Parentheses would be drawn as part of the fraction.'},
        {bad: 'frac{x}{y}', src: '\\frac{x}{y}', why: 'A command starts with a backslash: \\frac.'},
        {bad: '\\frac{b}{a}', src: '\\frac{a}{b}', why: 'The first argument goes on top.'},
        {bad: '\\frac{1}2+x', src: '\\frac{1}{2+x}', why: 'Without braces only the next symbol is the argument: here just the 2.'},
        {bad: '\\frac{n}{n+1', src: '\\frac{n}{n+1}', why: 'Every { needs its }.'}],
      predict: [{src: '\\frac{n}{n+1}', opts: ['\\frac{n}{n+1}', '\\frac{n+1}{n}', '\\frac{n}{n}+1']}, {src: '\\frac{1}2x', opts: ['\\frac{1}{2}x', '\\frac{1}{2x}', '\\frac{12}{x}']}]
    },
    sqrt: {
      name: 'Square roots', short: 'root', skills: ['c:sqrt', 'f:roots'], pre: [], family: 'roots',
      explain: ['`\\sqrt` draws a square root over its argument.',
        'The bar stretches over everything inside the braces: `\\sqrt{x+1}`.',
        'Without braces only the next symbol goes under the root: `\\sqrt x+1` draws the root of x, plus 1.'],
      syntax: '\\sqrt{radicand}', roles: {radicand: 'under the root'},
      example: {tpl: '\\sqrt{#0}', args: ['x+1'], names: ['under the root']},
      build: [
        {src: '\\sqrt{2}', say: 'the square root of 2'}, {src: '\\sqrt{a+b}', say: 'the root of a + b'}, {src: '\\sqrt{n}', say: 'the root of n'},
        {src: '\\sqrt{5x}', say: 'the root of 5x'}, {src: '\\sqrt{y-1}', say: 'the root of y − 1'}, {src: '\\sqrt{2t+1}', say: 'the root of 2t + 1'},
        {src: '\\sqrt{x^2+1}', say: 'the root of x squared + 1', uses: ['sup']}, {src: '\\sqrt{a^2+b^2}', say: 'the root of a squared + b squared', uses: ['sup']},
        {src: '\\sqrt{\\frac{a}{b}}', say: 'the root of a over b', uses: ['frac']}],
      repair: [
        {bad: '\\sqrt x+1', src: '\\sqrt{x+1}', why: 'Only the next symbol goes under the root unless the argument is in braces.'},
        {bad: '\\sqrt(a+b)', src: '\\sqrt{a+b}', why: 'The argument goes in braces. Here only the ( is under the root.'},
        {bad: 'sqrt{2}', src: '\\sqrt{2}', why: 'A command starts with a backslash: \\sqrt.'},
        {bad: '\\sqrt{n}+1', src: '\\sqrt{n+1}', why: 'The + 1 is outside the braces, so it is outside the root.'}],
      predict: [{src: '\\sqrt{a}b', opts: ['\\sqrt{a}b', '\\sqrt{ab}', '\\sqrt{b}a']}, {src: '\\sqrt 2x', opts: ['\\sqrt{2}x', '\\sqrt{2x}', '\\sqrt{x}2']}]
    },
    sup: {
      name: 'Superscripts', short: 'superscript', skills: ['k:sup', 'f:scripts'], pre: [], family: 'scripts',
      explain: ['A caret `^` raises what comes next: `x^2`.',
        'It raises only one symbol. To raise several, put them in braces: `x^{n+1}`.'],
      syntax: 'base^{exponent}', roles: {base: 'base', superscript: 'exponent'},
      example: {tpl: '#0^{#1}', args: ['x', 'n+1'], names: ['base', 'exponent']},
      build: [
        {src: 'z^3', say: 'z to the power 3'}, {src: '2^n', say: '2 to the power n'}, {src: 'e^{x+1}', say: 'e to the power x + 1'},
        {src: 'x^{10}', say: 'x to the power 10'}, {src: 'y^{-1}', say: 'y to the power −1'}, {src: '(a+b)^2', say: '(a + b) squared'},
        {src: 't^{2k}', say: 't to the power 2k'}, {src: 'a^{n-1}', say: 'a to the power n − 1'}],
      repair: [
        {bad: 'x^10', src: 'x^{10}', why: '^ raises only the next symbol: here just the 1.'},
        {bad: 'e^-x', src: 'e^{-x}', why: 'Only the − is raised. Put the whole exponent in braces.'},
        {bad: 'x^(n+1)', src: 'x^{n+1}', why: 'Use braces to group. Parentheses would be drawn, and only ( would be raised.'},
        {bad: 'y2', src: 'y^2', why: 'The caret ^ is what raises the 2.'}],
      predict: [{src: '2^10', opts: ['2^10', '2^{10}', '2\\,10']}, {src: 'a^{b}c', opts: ['a^{b}c', 'a^{bc}', 'a^{c}b']}]
    },
    sub: {
      name: 'Subscripts', short: 'subscript', skills: ['k:sub', 'f:scripts'], pre: [], family: 'scripts',
      explain: ['An underscore `_` lowers what comes next: `a_1`.',
        'Like ^, it lowers only one symbol. For several, use braces: `a_{n+1}`.'],
      syntax: 'base_{subscript}', roles: {base: 'base', subscript: 'subscript'},
      example: {tpl: '#0_{#1}', args: ['a', 'n+1'], names: ['base', 'subscript']},
      build: [
        {src: 'a_1', say: 'a sub 1'}, {src: 'x_i', say: 'x sub i'}, {src: 'b_{n+1}', say: 'b sub n + 1'}, {src: 'p_{2k}', say: 'p sub 2k'},
        {src: 'y_{t-1}', say: 'y sub t − 1'}, {src: 'c_0', say: 'c sub 0'}, {src: 'f_{ij}', say: 'f sub ij'}, {src: 'x_{10}', say: 'x sub 10'}],
      repair: [
        {bad: 'a_n+1', src: 'a_{n+1}', why: '_ lowers only the next symbol: + 1 stays on the line. Use braces.'},
        {bad: 'x_ij', src: 'x_{ij}', why: 'Only the i is lowered. Put both letters in braces.'},
        {bad: 'b_(k)', src: 'b_k', why: 'Parentheses would be drawn in the subscript. Braces group without drawing anything.'},
        {bad: 'a-1', src: 'a_1', why: 'The underscore _ lowers; - is a minus sign.'}],
      predict: [{src: 'a_n+1', opts: ['a_n+1', 'a_{n+1}', 'a_{n}^{1}']}, {src: 'x_{2}y', opts: ['x_{2}y', 'x_{2y}', 'x_{y}2']}]
    },
    subsup: {
      name: 'Both scripts', short: 'scripts', skills: ['k:subsup'], pre: ['sub', 'sup'], family: 'scripts',
      explain: ['A symbol can carry a subscript and a superscript at once: `x_i^2`.',
        'The order does not matter: `x^2_i` draws the same.',
        'Close one script before starting the other: in `x_{i^2}` the 2 is inside the subscript.'],
      syntax: 'base_{subscript}^{superscript}', roles: {base: 'base', subscript: 'subscript', superscript: 'superscript'},
      example: {tpl: '#0_{#1}^{#2}', args: ['x', 'i', '2'], names: ['base', 'subscript', 'superscript']},
      build: [
        {src: 'x_i^2', say: 'x sub i, squared'}, {src: 'a_n^k', say: 'a sub n, to the power k'}, {src: 'y_t^{2}', say: 'y sub t, squared'},
        {src: 'p_{k+1}^2', say: 'p sub k + 1, squared'}, {src: 'e_1^{x}', say: 'e sub 1, to the power x'}, {src: 'c_{0}^{n-1}', say: 'c sub 0, to the power n − 1'}],
      repair: [
        {bad: 'x_{i^2}', src: 'x_i^2', why: 'Here the 2 is inside the subscript. Close the subscript, then add ^2.'},
        {bad: 'x^{2_i}', src: 'x^2_i', why: 'The i is inside the superscript. Close it first.'},
        {bad: 'a_n2', src: 'a_n^2', why: 'The 2 needs a caret to be raised.'}],
      predict: [{src: 'x_{i^2}', opts: ['x_{i^2}', 'x_i^2', 'x^{i_2}']}]
    },
    sum: {
      name: 'Sums with limits', short: 'sum', skills: ['c:sum', 'k:limits', 'f:big operators'], pre: ['sub', 'sup'], family: 'big operators',
      explain: ['`\\sum` draws the summation sign.',
        'Its limits are scripts: the subscript is drawn below and the superscript above: `\\sum_{i=1}^{n}`.',
        'Limits of several symbols need braces, as for any script.'],
      syntax: '\\sum_{lower}^{upper}', roles: {base: 'operator', subscript: 'lower limit', superscript: 'upper limit'},
      example: {tpl: '\\sum_{#0}^{#1} #2', args: ['i=1', 'n', 'a_i'], names: ['lower limit', 'upper limit', 'summand']},
      build: [
        {src: '\\sum_{k=1}^{n} k', say: 'the sum of k, for k from 1 to n'}, {src: '\\sum_{i=0}^{m} a_i', say: 'the sum of a sub i, for i from 0 to m'},
        {src: '\\sum_{j=1}^{N} x_j', say: 'the sum of x sub j, for j from 1 to N'}, {src: '\\sum_{n=1}^{10} n^2', say: 'the sum of n squared, for n from 1 to 10'},
        {src: '\\sum_{k=0}^{n} 2^k', say: 'the sum of 2 to the k, for k from 0 to n'}, {src: '\\sum_{i} b_i', say: 'the sum over i of b sub i'}],
      repair: [
        {bad: '\\sum_i=1^n a_i', src: '\\sum_{i=1}^n a_i', why: 'Only the i went below. Put the whole lower limit in braces.'},
        {bad: 'sum_{k=1}^{n} k', src: '\\sum_{k=1}^{n} k', why: 'A command starts with a backslash: \\sum.'},
        {bad: '\\Sigma_{i=1}^{n} x_i', src: '\\sum_{i=1}^{n} x_i', why: '\\Sigma is the Greek capital letter. \\sum is the operator: bigger, with limits below and above.'},
        {bad: '\\sum^{i=1}_{n} a_i', src: '\\sum_{i=1}^{n} a_i', why: 'The lower limit is the subscript (_), the upper limit the superscript (^).'}],
      predict: [{src: '\\sum_{i=1}^n', opts: ['\\sum_{i=1}^n', '\\sum_{i=1^n}', '\\sum^{i=1}_n']}]
    },
    root: {
      name: 'Roots with an index', short: 'root index', skills: ['k:root-index'], pre: ['sqrt'], family: 'roots',
      explain: ['An optional argument in square brackets, before the braces, sets the index of the root: `\\sqrt[3]{x}` is the cube root of x.'],
      syntax: '\\sqrt[index]{radicand}', roles: {index: 'index', radicand: 'under the root'},
      example: {tpl: '\\sqrt[#0]{#1}', args: ['3', 'x'], names: ['index', 'under the root']},
      build: [
        {src: '\\sqrt[3]{2}', say: 'the cube root of 2'}, {src: '\\sqrt[n]{a}', say: 'the n-th root of a'}, {src: '\\sqrt[4]{x+1}', say: 'the fourth root of x + 1'},
        {src: '\\sqrt[k]{n}', say: 'the k-th root of n'}, {src: '\\sqrt[3]{a^2}', say: 'the cube root of a squared', uses: ['sup']}],
      repair: [
        {bad: '\\sqrt{3}{x}', src: '\\sqrt[3]{x}', why: 'The index goes in square brackets. In braces it is the thing under the root.'},
        {bad: '\\sqrt{x}[3]', src: '\\sqrt[3]{x}', why: 'The index comes before the braces.'},
        {bad: '^3\\sqrt{x}', src: '\\sqrt[3]{x}', why: 'A raised 3 before the root is not its index: use \\sqrt[3]{…}.'}],
      predict: [{src: '\\sqrt[n]{x}', opts: ['\\sqrt[n]{x}', '\\sqrt{nx}', '\\sqrt{x}^n']}]
    },
    nest: {
      name: 'Constructions inside constructions', short: 'nesting', skills: ['k:nested-fraction', 'k:fraction-in-script', 'k:nested-script'], pre: ['frac', 'sup', 'sub'], family: 'scripts',
      explain: ['Any argument or script can hold a whole construction: `e^{-x^2}`, `x^{\\frac{1}{2}}`, `\\frac{1}{1+\\frac{1}{n}}`.',
        'Build the inside first, then put it in its slot. Each construction closes its own braces.'],
      syntax: 'outer{ … inner … }', roles: {},
      example: {tpl: 'e^{#0}', args: ['-x^2'], names: ['exponent']},
      build: [
        {src: 'e^{-x^2}', say: 'e to the power −x squared'}, {src: '2^{2^n}', say: '2 to the power 2 to the n'}, {src: 'x_{i_1}', say: 'x sub i sub 1'},
        {src: 'x^{\\frac{1}{3}}', say: 'x to the power one third'}, {src: '\\frac{\\frac{a}{b}}{c}', say: 'a over b, all over c'},
        {src: 'a_{n_k}', say: 'a sub n sub k'}, {src: '\\frac{1}{1+\\frac{1}{n}}', say: '1 over (1 + 1 over n)'}, {src: 'e^{\\frac{t}{2}}', say: 'e to the power t over 2'}],
      repair: [
        {bad: 'e^-x^2', src: 'e^{-x^2}', why: 'Without braces only the − is raised. The whole exponent goes in braces.'},
        {bad: 'x_i_1', src: 'x_{i_1}', why: 'A symbol takes one subscript. The inner one goes inside braces.'},
        {bad: 'e^{-x^2', src: 'e^{-x^2}', why: 'The exponent\'s brace is not closed.'},
        {bad: '\\frac{1}{1+\\frac{1}{n}', src: '\\frac{1}{1+\\frac{1}{n}}', why: 'The outer denominator needs its own closing brace.'}],
      predict: [{src: '2^{2^n}', opts: ['2^{2^n}', '{2^2}^n', '2^2n']}]
    }
  };
  // lesson-2: the curriculum's units (curriculum.js) join lesson-1's eight; every unit has a stage
  const CORE_WHAT = {frac: ['a fraction: something on top, something underneath', 'Use \\frac.'], sqrt: ['a square root over an expression', 'Use \\sqrt.'],
    sup: ['a raised script', 'Use ^ to raise.'], sub: ['a lowered script', 'Use _ to lower.'], subsup: ['a symbol with both scripts', 'Use _ and ^ on the same symbol.'],
    sum: ['a sum with limits below and above', 'Use \\sum with _ and ^.'], root: ['a root with an index', 'Use \\sqrt with [ ] for the index.'],
    nest: ['one construction inside another', 'Build the inner construction inside the braces of the outer one.']};
  const CORE_OBJ = {frac: 'Write fractions with \\frac.', sqrt: 'Write square roots over any expression.', sup: 'Raise one or several symbols.', sub: 'Lower one or several symbols.',
    subsup: 'Put a subscript and a superscript on one symbol.', sum: 'Write sums with lower and upper limits.', root: 'Write roots with an index.', nest: 'Put constructions inside the arguments of others.'};
  for (const [u, X] of Object.entries(UNITS)){ X.stage = Cu.CORE[u]; X.kind = 'construction'; X.what = CORE_WHAT[u][0]; X.use = CORE_WHAT[u][1]; X.objective = CORE_OBJ[u]; X.cmds = []; X.mistakes = X.repair.map(r => r.why) }
  UNITS.frac.cmds = ['frac']; UNITS.sqrt.cmds = ['sqrt']; UNITS.sum.cmds = ['sum'];
  Object.assign(UNITS, Cu.UNITS);
  const CMD_UNIT = Object.assign({frac: 'frac', sqrt: 'sqrt', sum: 'sum'}, Cu.CMD_UNIT);
  const TITLE = {'frac-root-pow': 'Fractions, roots and powers', sub: 'Subscripts', subsup: 'Both scripts at once', sum: 'Sums', root: 'Roots with an index', nest: 'Constructions inside constructions'};
  // a unit's tasks may use other units only when the learner has met them (or the lesson teaches them first)
  const ORDER = [...new Set(Cu.LESSONS.flatMap(l => l.units))];

  /* ---------------------------------------------------------------- lessons (bundles of units, in curriculum order)
   * anchor: the first anchor (authored for lesson 1, the worked example of the design; corpus anchors otherwise,
   * filled from data/lessons.json). Each lesson's units are new; earlier lessons' units may appear in its expressions. */
  const LESSONS = Cu.LESSONS.map(l => ({...l, title: TITLE[l.id] || l.units.map((u, i) => i ? UNITS[u].name.toLowerCase() : UNITS[u].name).join(' and '), anchor: l.id === 'frac-root-pow' ? '\\frac{\\sqrt{x}}{1+x^2}' : l.anchor}));
  const STAGES = Cu.STAGES;
  const lessonById = id => LESSONS.find(l => l.id === id);
  // the prerequisite graph over units, checked acyclic by the unit test
  const preOf = u => UNITS[u].pre;

  /* ---------------------------------------------------------------- units in an expression
   * unitsOf(B) -> Map unit -> [node ids], from the learner-model skills (tutor.js). A scripted \sum is a sum, not
   * sub/sup scripts; a script on a symbol with both scripts is subsup. Other skills (commands outside the
   * curriculum, primes, delimiters …) are returned under 'other' so lesson expressions can avoid them. */
  // raw command names of a tree's nodes (aliases kept: \\dfrac is not \\frac), environments as begin{name}
  const SPACE_LEAF = /^\\[,:;! ]$/;
  function rawCmds(B){
    const out = [];
    for (const n of B.N){
      let c = null;
      if (n.k === 'cmd') c = n.name;
      else if (n.k === 'env') c = 'begin{' + n.name + '}';
      else if (n.k === 'lr') c = 'left';
      else if (n.k === 'leaf'){ const t = B.src.slice(n.s, n.e).trim(), m = /^\\([a-zA-Z]+)\*?$/.exec(t), d = /^\\((?:big|Big|bigg|Bigg)[lrm]?)(?![a-zA-Z])/.exec(t);
        if (m) c = m[1]; else if (d) c = d[1]; else if (/^\\[{}|]$/.test(t)) c = t === '\\|' ? 'Vert' : t === '\\{' ? 'lbrace' : 'rbrace' }
      if (c) out.push([c.replace(/\*$/, ''), n.id]);
    }
    return out;
  }
  // inside \\text, \\operatorname … commands are not constructions of their own
  const inText = (B, id) => { for (let p = B.N[id].par; p >= 0; p = B.N[p].par){ const q = B.N[p]; if (q.k === 'cmd' && /^(text|textrm|textbf|textit|mbox|operatorname)$/.test(q.name)) return true } return false };
  const unitOfCmd = c => CMD_UNIT[c] || CMD_UNIT[S.canonCmd(c)] || null;
  // commands that are plain symbols in any lesson (spacing and punctuation)
  const FREE = new Set(['left', 'right', 'quad', 'qquad', 'Vert', 'lbrace', 'rbrace', 'colon', 'vert', 'mid', 'cdot', 'infty', 'dots', 'ldots', 'cdots', 'leq', 'geq', 'neq', 'le', 'ge', 'ne']);
  function unitsOf(B){
    const K = Tu.skillsOf(B), out = new Map(), add = (u, n) => { if (!out.has(u)) out.set(u, []); if (!out.get(u).includes(n)) out.get(u).push(n) };
    const nodesOf = id => K.get(id) || [];
    for (const n of nodesOf('k:fraction')) if (B.N[n].name === 'frac') add('frac', n);
    for (const n of nodesOf('c:sqrt')) add(B.N[n].kids.some(k => B.N[k].k === 'opt') ? 'root' : 'sqrt', n);
    for (const n of nodesOf('k:limits')){ const b = B.N[n].base; add(b === 'sum' ? 'sum' : unitOfCmd(b) || 'sum', n) }
    // a \\sum without limits is still the sum command
    for (const n of nodesOf('c:sum')){ const p = B.N[n].par; if (!(p >= 0 && B.N[p].k === 'scr' && B.N[p].base === 'sum')) add('sum', n) }
    for (const n of nodesOf('k:sup')) add('sup', n);
    for (const n of nodesOf('k:sub')) add('sub', n);
    for (const n of nodesOf('k:subsup')) add('subsup', n);
    for (const id of ['k:nested-fraction', 'k:fraction-in-script', 'k:nested-script']) for (const n of nodesOf(id)) add('nest', n);
    for (const n of nodesOf('k:left-right')) add('lr', n);
    for (const n of nodesOf('k:prime')) add('misc', n);
    for (const [c, n] of rawCmds(B)){
      if (inText(B, n) || /^(frac|sqrt|sum)$/.test(c)) continue;
      const u = unitOfCmd(c);
      if (/^(displaystyle|textstyle|scriptstyle|scriptscriptstyle|limits|nolimits)$/.test(c)) add('style', n);
      else if (u){ if (!(c === 'left' || c === 'right' || c === 'middle')) add(u, n) }
      else if (!FREE.has(c) && !/^(end|begin)$/.test(c)) add('other', n);
    }
    // \\limits and \\nolimits are absorbed into the operator's script node
    if (/\\(displaystyle|textstyle|scriptstyle|scriptscriptstyle|limits|nolimits)(?![a-zA-Z])/.test(B.src)) add('style', B.root);
    // a known unit's own commands that the lesson treats as free (\\leq in a fraction lesson) are still that unit's
    return out;
  }
  // the units an expression's FREE symbols belong to, for evidence only (never required by a lesson)
  // plain symbols a lesson expression may use besides its constructions
  const PLAIN = /^[a-zA-Z0-9+\-=<>(),.|\[\]'^_{}\\ !:;\/&@*]*$/;
  function lessonable(src){
    if (!PLAIN.test(src) || /\.\./.test(src) || /\\[^a-zA-Z{}|,;:! \\]/.test(src)) return false;
    const cmds = (src.match(/\\[a-zA-Z]+/g) || []).map(c => c.slice(1));
    return cmds.every(c => unitOfCmd(c) || FREE.has(c) || /^(begin|end|left|right|middle|text|displaystyle|textstyle|limits|nolimits)$/.test(c));
  }
  // units a lesson may use: its own and those of earlier lessons
  function allowedFor(lesson){
    const i = LESSONS.indexOf(lesson), out = new Set();
    for (let k = 0; k <= i; k++) for (const u of LESSONS[k].units) out.add(u);
    return out;
  }
  // does an expression fit a lesson? it must use every unit the lesson teaches (apply: at least one, and all of them
  // when it can) and nothing beyond the lesson's allowed units
  function fits(lesson, src, mode = 'anchor'){
    if (!lessonable(src)) return false;
    let B; try { B = S.build(src) } catch { return false }
    const U = unitsOf(B); if (U.has('other')) return false;
    const allow = allowedFor(lesson);
    for (const u of U.keys()) if (!allow.has(u) && u !== 'space') return false;
    // script arguments must hold something readable (no empty or punctuation-only scripts)
    for (const n of B.N) if ((n.role === 'subscript' || n.role === 'superscript') && !/[a-zA-Z0-9]/.test(S.frag(B, n.id))) return false;
    const has = lesson.units.filter(u => U.has(u)).length;
    return mode === 'anchor' ? has === lesson.units.length : has >= 1;
  }

  /* ---------------------------------------------------------------- proficiency per unit
   * level(M, u): {L, n, state} with state new | uncertain | known.
   *   known      every skill of the unit is at P(known) ≥ .7 with at least one unassisted success (recall or better)
   *   uncertain  some evidence but not known, or the learner said they know some LaTeX and the unit has none yet
   *   new        no evidence */
  // the skills a unit's evidence goes to (the scripts family is shared by three units, so it is left out of each)
  const unitSkills = u => UNITS[u] ? UNITS[u].skills.filter(id => id !== 'f:scripts') : [];
  function level(M, u){
    const ids = unitSkills(u), rs = ids.map(id => M.sk[id]).filter(Boolean);
    const n = rs.reduce((a, r) => a + r.n, 0);
    if (!rs.length || !n) return {L: Tu.BKT.L0, n: 0, state: M.familiar || (M.placed && M.placed[u]) ? 'uncertain' : 'new'};
    const L = Math.min(...ids.map(id => M.sk[id] ? M.sk[id].L : Tu.BKT.L0));
    const solid = rs.every(r => r.ev.recall + r.ev.transfer + r.ev.retention > 0);
    return {L, n, state: L >= .7 && solid && rs.length === ids.length ? 'known' : 'uncertain'};
  }
  const unitStatus = (M, u) => { const ids = unitSkills(u); if (!ids.some(id => M.sk[id])) return 'new';
    const st = ids.map(id => Tu.statusOf(M.sk[id])), rank = ['new', 'learning', 'practising', 'mastered', 'retained'];
    return st.reduce((a, s) => rank.indexOf(s) < rank.indexOf(a) ? s : a, 'retained') };
  const unitDue = (M, u, now) => unitSkills(u).some(id => M.sk[id] && M.sk[id].fs && M.sk[id].fs.due <= now);

  /* ---------------------------------------------------------------- lesson choice
   * 1. due reviews: a review lesson on the due units (no teaching; diagnostics, then whole expressions)
   * 2. the first lesson in curriculum order with a unit not known yet whose prerequisites are met
   * 3. a weak unit (failed more than it succeeded): its lesson again, with a new anchor
   * 4. everything known: free practice on corpus expressions using what was learned */
  function prereqsMet(M, lesson){
    return lesson.units.every(u => preOf(u).every(p => lesson.units.includes(p) || ['known'].includes(level(M, p).state) || ['practising', 'mastered', 'retained'].includes(unitStatus(M, p))));
  }
  const missingPrereqs = (M, lesson) => [...new Set(lesson.units.flatMap(u => preOf(u).filter(p => !lesson.units.includes(p) && level(M, p).state !== 'known' && !['practising', 'mastered', 'retained'].includes(unitStatus(M, p)))))];
  function nextLesson(M, now, opts){
    if (opts && opts.scored){ const r = recommend(M, now, opts)[0]; if (r.kind !== 'research') return r }
    const learned = ORDER.filter(u => level(M, u).n > 0);
    const due = learned.filter(u => unitDue(M, u, now));
    if (due.length) return {kind: 'review', units: due.slice(0, 3), lesson: LESSONS.find(l => l.units.some(u => due.includes(u))), why: 'review due'};
    for (const l of LESSONS) if (l.units.some(u => level(M, u).state !== 'known' || unitStatus(M, u) === 'new') && prereqsMet(M, l)) return {kind: 'lesson', lesson: l, units: l.units, why: 'next'};
    const weak = learned.filter(u => unitSkills(u).some(id => M.sk[id] && M.sk[id].ev.fail > M.sk[id].ev.recall + M.sk[id].ev.transfer));
    if (weak.length) return {kind: 'lesson', lesson: LESSONS.find(l => l.units.includes(weak[0])), units: [weak[0]], why: 'weak'};
    return {kind: 'practice', lesson: LESSONS[LESSONS.length - 1], units: learned, why: 'all learned'};
  }

  /* ---------------------------------------------------------------- tasks
   * Each task: {type, unit, target, say?, shown? (source shown with a gap), bad?, why?, opts?, answer?, guided, ev}
   * ev is the evidence the task gives on success: guided builds, completion and repair are assisted; a build with the
   * explanation hidden is recall; predict is recognition. */
  function rng(seed){ let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 } }
  const pickFrom = (arr, r) => arr[Math.floor(r() * arr.length)];
  const squash = s => s.replace(/\s+/g, '');
  // tasks of a unit that use only units the learner has met (or the anchor's units taught earlier in this lesson)
  function usable(unit, met){ return UNITS[unit].build.filter(t => !(t.uses || []).some(u => !met.has(u))) }
  function freshBuild(unit, met, avoid, r, simple){
    // the first, guided build uses the construction alone; later ones may combine it with constructions already met
    const pool = usable(unit, met).filter(t => !avoid.has(squash(t.src)) && (!simple || !(t.uses || []).length));
    const u = usable(unit, met), t = pool.length ? pickFrom(pool, r) : u.length ? pickFrom(u, r) : pickFrom(UNITS[unit].build, r);
    avoid.add(squash(t.src));
    return t;
  }
  // a gap in a fragment: one argument or script of the unit's own node, emptied
  function gapOf(unit, src, r){
    const B = S.build(src), U = unitsOf(B), node = (U.get(unit) || [])[0];
    if (node == null) return null;
    const n = B.N[node], parts = n.kids.filter(k => B.N[k].role && B.N[k].role !== 'base' && S.frag(B, k).trim());
    if (!parts.length) return null;
    const k = pickFrom(parts, r), [a, b] = S.inner(B, k), kid = B.N[k];
    // an unbraced script (x^2) gets braces around the gap so the gap is clearly one slot
    const braced = kid.k === 'grp' || kid.k === 'opt';
    const g = {pre: src.slice(0, braced ? a : kid.s) + (braced ? '' : '{'), post: (braced ? '' : '}') + src.slice(braced ? b : kid.e), answer: src.slice(a, b), role: kid.role};
    // environments and other nodes without argument slots give no clean gap
    if (n.k === 'env' || !kid.role || squash(g.pre + g.answer + g.post) !== squash(src) && squash(g.pre + '{' + g.answer + '}' + g.post) !== squash(src)) return null;
    return g;
  }
  /* plan(unit, state, ctx) -> the tasks for one chunk.
   *   new        guided build (explanation open) → complete or predict → repair → build from memory (explanation closed)
   *   uncertain  diagnostic: build from memory. Passed first time: done. Otherwise the new-unit path continues from
   *              its second task (see afterDiagnostic).
   *   known      nothing (the chunk is shown as known; the learner can still open it and practise)
   * ctx: {met: Set of units met, avoid: Set of squashed sources already used, seed, mcLeft: {n}} */
  function plan(unit, state, ctx){
    const r = rng(ctx.seed || 1), U = UNITS[unit], out = [];
    const build = guided => { const t = freshBuild(unit, ctx.met, ctx.avoid, r, guided); return {type: 'build', unit, target: t.src, say: t.say, cmd: t.cmd, rewrite: t.rewrite, guided, ev: guided ? 'assisted' : 'recall'} };
    if (state === 'known') return out;
    if (state === 'uncertain'){ out.push({...build(false), diagnostic: true}); return out }
    out.push(build(true));
    if (ctx.mcLeft && ctx.mcLeft.n > 0 && U.predict.length && r() < .5){ ctx.mcLeft.n--; out.push(predictTask(unit, r)) }
    else { const c = completeTask(unit, ctx, r); if (c) out.push(c) }
    out.push(repairTask(unit, ctx, r));
    out.push(build(false));
    return out;
  }
  function afterDiagnostic(unit, ctx){
    const r = rng((ctx.seed || 1) + 7), out = [];
    const c = completeTask(unit, ctx, r); if (c) out.push({...c, guided: true});
    out.push(repairTask(unit, ctx, r));
    const t = freshBuild(unit, ctx.met, ctx.avoid, r); out.push({type: 'build', unit, target: t.src, say: t.say, guided: false, ev: 'recall'});
    return out;
  }
  function more(unit, ctx){ const r = rng((ctx.seed || 1) * 31 + ctx.avoid.size), t = freshBuild(unit, ctx.met, ctx.avoid, r); return {type: 'build', unit, target: t.src, say: t.say, guided: false, ev: 'recall', extra: true} }
  function completeTask(unit, ctx, r){
    for (let k = 0; k < 6; k++){
      const t = freshBuild(unit, ctx.met, ctx.avoid, r), g = gapOf(unit, t.src, r);
      if (g) return {type: 'complete', unit, target: t.src, say: t.say, pre: g.pre, post: g.post, answer: g.answer, role: g.role, guided: true, ev: 'assisted'};
    }
    return null;
  }
  function repairTask(unit, ctx, r){
    // a 'soft' repair draws the same as its target (a style point): it stays in the reference, never a task
    const all = UNITS[unit].repair.filter(x => !x.soft), pool = all.filter(x => !ctx.avoid.has('R' + squash(x.bad)));
    const x = pool.length ? pickFrom(pool, r) : pickFrom(all, r);
    ctx.avoid.add('R' + squash(x.bad));
    return {type: 'repair', unit, target: x.src, bad: x.bad, why: x.why, guided: true, ev: 'assisted'};
  }
  function predictTask(unit, r){
    const p = pickFrom(UNITS[unit].predict, r), order = p.opts.map((o, i) => [o, r()]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
    return {type: 'predict', unit, target: p.src, opts: order, answer: order.indexOf(p.opts[0]), guided: true, ev: 'recognize'};
  }

  /* ---------------------------------------------------------------- feedback on a wrong answer
   * diagnose(input, target, tools) -> one sentence about the first thing that is wrong, most specific first.
   * tools: {key(src) -> canonical key or null, draws(src) -> bool, error(src) -> KaTeX message or ''} */
  const ROLE_WORD = {numerator: 'numerator', denominator: 'denominator', radicand: 'part under the root', superscript: 'superscript', subscript: 'subscript', base: 'base', index: 'index'};
  function diagnose(input, target, tools){
    const v = input.trim();
    if (!v) return 'Type the LaTeX for the drawing.';
    let open = 0; for (let i = 0; i < v.length; i++){ if (v[i] === '\\'){ i++; continue } if (v[i] === '{') open++; else if (v[i] === '}') open-- }
    if (open > 0) return open === 1 ? 'A { is not closed yet.' : `${open} braces are not closed yet.`;
    if (open < 0) return 'There is a } without a { before it.';
    const bare = /(^|[^\\a-zA-Z])(frac|sqrt|sum)\b/.exec(v);
    if (bare) return `Commands start with a backslash: \\${bare[2]}.`;
    if (/\\(frac|sqrt)\s*\(/.test(v)) return 'Arguments go in braces { }, not parentheses.';
    if (/\\Sigma/.test(v) && /\\sum/.test(target)) return '\\Sigma is the Greek letter. The sum operator is \\sum.';
    const err = tools.error ? tools.error(v) : '';
    if (/Double subscript/i.test(err)) return 'A symbol can take only one subscript. Put the inner one inside braces.';
    if (/Double superscript/i.test(err)) return 'A symbol can take only one superscript. Put the inner one inside braces.';
    const m = /Undefined control sequence: (\\[a-zA-Z]+)/.exec(err);
    if (m) return `${m[1]} is not a command. Check the spelling.`;
    if (err) return 'This does not draw yet: check the braces and the commands.';
    // swapped fraction arguments
    const sw = v.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '\\frac{$2}{$1}');
    if (sw !== v && tools.key(sw) && tools.key(sw) === tools.key(target)) return 'Numerator and denominator are swapped: the first argument goes on top.';
    // a script of several symbols without braces
    let T, I; try { T = S.build(target); I = S.build(v) } catch { return 'Not yet. Compare your drawing with the target.' }
    // (the target's script of several symbols typed after ^ or _ without its braces)
    const flat = squash(v);
    if (T.N.some(n => (n.role === 'superscript' || n.role === 'subscript') && n.k === 'grp' && n.kids.length > 1 && flat.includes((n.role === 'superscript' ? '^' : '_') + squash(S.frag(T, n.id)))))
      return 'Only the next symbol is raised or lowered. Put a script of several symbols in braces.';
    const sqrtGrp = T.N.some(n => n.role === 'radicand' && n.kids.length > 1);
    if (sqrtGrp && /\\sqrt\s*[^{\[\s]/.test(v)) return 'Without braces only the next symbol goes under the root.';
    // structural difference: the first part of the target's main construction that is not right
    const key = (B, id, s) => { s = (s ?? S.frag(B, id)).trim(); return s ? (tools.key(s) || 'raw:' + s.replace(/\s+/g, '')) : 'empty' };
    try {
      const M = S.match(T, I, key);
      for (const n of T.N){
        if ((n.k !== 'cmd' && n.k !== 'scr') || M.tS[n.id] !== 1) continue;
        const miss = S.missing(T, I, M, n.id)[0];
        if (miss){ const w = ROLE_WORD[miss.role] || miss.role; return miss.why === 'missing' ? `The ${w} is missing.` : `The ${w} is not right yet.` }
      }
      const top = T.N[T.root].kids.find(k => M.tS[k] === 0 && T.N[k].k !== 'sep');
      if (top != null){ const n = T.N[top]; if (n.k === 'cmd' || n.k === 'scr') return `Not there yet: the ${S.kindName(n) === 'scripts' ? 'scripted symbol' : S.kindName(n)}.` }
    } catch {}
    return 'Not yet. Compare your drawing with the target.';
  }

  /* ---------------------------------------------------------------- hints (only when asked)
   * level 1: what the construction is made of (role words); 2: the command or symbol; 3: the empty template;
   * 4: the answer (counts as not solved). */
  /* needs(target, unit): the unit's commands in a task's target, which the answer must use (the lesson practises them,
   * and the checker accepts any source that draws the same: \\left( and ( draw the same structure). forbidden(unit, src):
   * plain TeX commands in an answer to a rewrite task. */
  // spellings of one command (\\le, \\leq) are one need; an alias that belongs to another unit (\\cfrac is not \\frac) is not
  // aliases that draw the very same glyph (\\land and \\wedge, \\le and \\leq …) satisfy each other, whichever unit lists them
  const SAME_GLYPH = new Set(['le', 'ge', 'ne', 'to', 'gets', 'land', 'lor', 'lnot', 'lbrace', 'rbrace', 'lvert', 'rvert', 'lVert', 'rVert', 'textrm', 'textup', 'textnormal', 'mbox', 'hbox']);
  const needKey = c => SAME_GLYPH.has(c) || unitOfCmd(c) === unitOfCmd(S.canonCmd(c)) ? S.canonCmd(c) : c;
  const STYLE = /\\(displaystyle|textstyle|scriptstyle|scriptscriptstyle|limits|nolimits)(?![a-zA-Z])/g;
  // plain-TeX spellings that draw the same as a taught command count as that command (\\over, \\choose, a bare |)
  const PLAINTEX = [[/\\over(?![a-zA-Z])/, 'frac'], [/\\choose(?![a-zA-Z])/, 'binom'], [/(^|[^\\])\|/, 'vert']];
  const rawAll = src => [...rawOf(src), ...[...src.matchAll(STYLE)].map(m => m[1]), ...PLAINTEX.filter(([re]) => re.test(src)).map(x => x[1])];
  function needs(target, unit){ return [...new Set(rawAll(target).filter(c => (unitOfCmd(c) || (/^(displaystyle|textstyle|scriptstyle|scriptscriptstyle|limits|nolimits)$/.test(c) ? 'style' : null)) === unit).map(needKey))] }
  function missingNeeds(input, target, unit){ const have = new Set(rawAll(input).map(needKey)); return needs(target, unit).filter(c => !have.has(c)) }
  function forbidden(unit, src){ const F = UNITS[unit] && UNITS[unit].forbid; if (!F) return []; return [...new Set((src.match(/\\[a-zA-Z]+/g) || []).map(c => c.slice(1)).filter(c => F.includes(c)))] }
  const rawOf = src => { try { return rawCmds(S.build(src)).map(x => x[0]) } catch { return [] } };
  function hint(task, lvl){
    const U = UNITS[task.unit];
    if (lvl === 1) return `This is ${U.what}.`;
    if (lvl === 2){ const c = task.cmd || (task.target && rawOf(task.target).find(x => unitOfCmd(x) === task.unit)); return U.kind === 'symbols' && c ? `The name is ${Cu.words(c)}: ${U.use}` : U.use }
    if (lvl === 3) return `Pattern: ${U.syntax}`;
    return `Answer: ${task.target}`;
  }

  /* ---------------------------------------------------------------- evidence
   * items(task, result) -> [{id, ev, ok}] for Tutor.record. result: {ok, firstTry, hints, revealed}. Only the first
   * check counts; a hint of level 2 or more makes the attempt assisted; a revealed answer is a failure. Copying
   * (typing with the source shown) is never recorded as knowledge. */
  function evidence(task, res, extraUnits){
    const units = [task.unit, ...(extraUnits || [])];
    let ev = task.ev;
    if (ev === 'recall' && res.hints >= 2) ev = 'assisted';
    const ok = !!res.ok && !!res.firstTry && !res.revealed;
    const out = [];
    for (const u of units) for (const id of unitSkills(u)) out.push({id, ev, ok});
    // command level: every command of the task's unit in the target (\\le and \\leq are one command)
    if (task.target) for (const c of new Set(rawOf(task.target).filter(c => unitOfCmd(c) === task.unit))) out.push({id: 'c:' + S.canonCmd(c), ev, ok});
    // braces around a script of several symbols: its own skill
    if (task.target && /[\^_]\{[^{}]{2,}\}/.test(task.target) && (task.unit === 'sup' || task.unit === 'sub' || task.unit === 'subsup' || task.unit === 'sum')) out.push({id: 'k:script-group', ev, ok});
    return out;
  }
  // whole expressions (combine, apply): every unit present gets the evidence; skills touched by a hint are assisted
  function wholeEvidence(src, ev, res, hintedUnits){
    const B = S.build(src), U = unitsOf(B), out = [], ok = !!res.ok && !!res.firstTry && !res.revealed;
    for (const u of U.keys()) if (UNITS[u]) for (const id of unitSkills(u)) out.push({id, ev: hintedUnits && hintedUnits.has(u) ? 'assisted' : ev, ok});
    for (const c of new Set(rawOf(src))){ const u = unitOfCmd(c); if (u && UNITS[u] && UNITS[u].kind === 'symbols') out.push({id: 'c:' + S.canonCmd(c), ev: hintedUnits && hintedUnits.has(u) ? 'assisted' : ev, ok}) }
    return out;
  }

  /* ---------------------------------------------------------------- stages reached (abilities shown, not points)
   * A stage is reached when every unit of it and of the stages below is at least practised (an unassisted success
   * with P(known) ≥ .6) and at least one of its units has an unassisted success on an unseen research expression. */
  const unitsOfStage = n => ORDER.filter(u => UNITS[u].stage === n);
  function stageOf(M){
    let reached = 0;
    for (const st of STAGES){
      const us = unitsOfStage(st.n);
      const ok = us.every(u => ['practising', 'mastered', 'retained'].includes(unitStatus(M, u)));
      const tr = us.some(u => unitSkills(u).some(id => M.sk[id] && (M.sk[id].ev.transfer + M.sk[id].ev.retention) > 0));
      if (ok && tr) reached = st.n; else break;
    }
    const next = STAGES.find(s => s.n === reached + 1) || null;
    const left = next ? unitsOfStage(next.n).filter(u => !['practising', 'mastered', 'retained'].includes(unitStatus(M, u))) : [];
    return {reached, next, left};
  }

  /* ---------------------------------------------------------------- recommendations (exercise choice)
   * Every candidate session gets a score from the learner model; the list is shown, the top one is the default.
   *   review    due units (FSRS predicted recall below its target): 100 + 10 per due unit
   *   weak      units with recent failures outnumbering recent successes: 60 + 15 × (fails − successes), recent = last 30 logs
   *   next      the first lesson whose units are not known and whose prerequisites are met: 50, minus 2 per stage above
   *             the learner's (rarer, later notation waits), plus 10 if its units are uncertain (a quick check, not a lesson)
   *   research  a research-field lesson when ≥ 6 units are practised: 40 + 2 × practised units (compositional transfer),
   *             +10 for the learner's field
   *   uncertain units with little evidence (n < 3) but some: 30 (resolve uncertainty early)
   * Weights are hand-set (no learner data yet) and live here so they can be refitted. */
  function recent(M, k = 30){ const L = (M.log || []).slice(-k), f = {}; for (const x of L) for (const [id, , ok] of x.items){ const u = id.startsWith('u:') ? id.slice(2) : ORDER.find(v => UNITS[v].skills[0] === id); if (!u) continue; f[u] = f[u] || [0, 0]; f[u][ok ? 0 : 1]++ } return f }
  function recommend(M, now, opts = {}){
    const out = [], st = stageOf(M).reached, learned = ORDER.filter(u => level(M, u).n > 0);
    const due = learned.filter(u => unitDue(M, u, now));
    if (due.length) out.push({kind: 'review', units: due.slice(0, 3), lesson: LESSONS.find(l => l.units.some(u => due.includes(u))), why: 'review due', score: 100 + 10 * due.length});
    const rc = recent(M);
    const weak = Object.entries(rc).filter(([u, [s, f]]) => f > s && UNITS[u]).sort((a, b) => (b[1][1] - b[1][0]) - (a[1][1] - a[1][0]));
    for (const [u, [s, f]] of weak.slice(0, 2)){ const l = LESSONS.find(x => x.units.includes(u)); if (l) out.push({kind: 'lesson', lesson: l, units: [u], why: 'weak', score: 60 + 15 * (f - s)}) }
    const nx = LESSONS.find(l => l.units.some(u => level(M, u).state !== 'known' || unitStatus(M, u) === 'new') && prereqsMet(M, l));
    if (nx){ const unc = nx.units.every(u => level(M, u).state === 'uncertain'); out.push({kind: 'lesson', lesson: nx, units: nx.units, why: unc ? 'check' : 'next', score: 50 - 2 * Math.max(0, (nx.stage || 1) - st - 1) + (unc ? 10 : 0)}) }
    const practised = ORDER.filter(u => ['practising', 'mastered', 'retained'].includes(unitStatus(M, u)));
    if (practised.length >= 6) for (const r of (Cu.RESEARCH || [])) out.push({kind: 'research', research: r.id, lesson: {id: r.id, title: r.title, units: [], stage: 5}, units: [], why: 'transfer', score: 40 + 2 * practised.length + (opts.field && opts.field(r) ? 10 : 0)});
    for (const u of learned) if (level(M, u).n < 3 && level(M, u).state !== 'known'){ const l = LESSONS.find(x => x.units.includes(u)); if (l && !out.some(o => o.lesson === l)) out.push({kind: 'lesson', lesson: l, units: [u], why: 'uncertain', score: 30}) }
    if (!out.length) out.push({kind: 'practice', lesson: LESSONS[LESSONS.length - 1], units: learned, why: 'all learned', score: 0});
    return out.sort((a, b) => b.score - a.score);
  }

  /* ---------------------------------------------------------------- placement (optional)
   * Adaptive: starts at stage 2. Two unassisted builds from units of the stage (from memory, no explanation). Both
   * right: next stage up; one right: a third item decides; otherwise stop. Units of the stages passed are marked
   * placed: they start with a one-task diagnostic instead of teaching (never as known). Tested units get recall evidence
   * through the normal path. */
  function placementItems(stage, seed, avoid){
    const r = rng(seed), us = unitsOfStage(stage).filter(u => UNITS[u].build.some(t => !t.rewrite)), out = [];
    const pick = us.slice().sort(() => r() - .5);
    for (const u of pick){
      const pool = UNITS[u].build.filter(t => !t.rewrite && !avoid.has(squash(t.src)) && (t.uses || []).every(x => (UNITS[x].stage || 1) <= stage));
      if (!pool.length) continue;
      const t = pool[Math.floor(r() * pool.length)]; avoid.add(squash(t.src));
      out.push({type: 'build', unit: u, target: t.src, say: t.say, cmd: t.cmd, guided: false, ev: 'recall', placement: true, stage});
      if (out.length >= 3) break;
    }
    return out;
  }
  function placementNext(P){
    // P: {stage, right, wrong, done[]} after an item; returns 'item' | 'up' | 'stop'
    if (P.right >= 2) return 'up';
    if (P.wrong >= 2) return 'stop';
    return P.right + P.wrong >= 3 ? (P.right >= 2 ? 'up' : 'stop') : 'item';
  }
  function placeUpTo(M, stage){ M.placed = M.placed || {}; for (const u of ORDER) if ((UNITS[u].stage || 1) <= stage) M.placed[u] = true }

  /* ---------------------------------------------------------------- evaluation measures (eval-1)
   * From the learner's own log only. Completion is not a measure. Each measure says how many attempts it rests on.
   *   firstAttempt   unassisted first-try success on everything written from memory (recall, whole, transfer, review)
   *   unseen         first-try success on unseen research expressions (transfer)
   *   crossFamily    the same, restricted to expressions that combine units of two or more different stages
   *   delayed        retention evidence (recalled a day or more after last practice)
   *   hints          hints per from-memory task, first half of the log vs second half (dependence should fall)
   *   complexity     size (structure nodes) of the largest expression written first try unassisted, early vs recent
   *   speed          seconds per source character on first-try unassisted successes, early vs recent (only after
   *                  accuracy: an attempt counts for speed only if it was right)
   *   ladder         per unit, the highest level shown: recognition, assisted recall, independent recall, application,
   *                  unfamiliar application, delayed retention, fluency */
  const LADDER = ['recognition', 'assisted recall', 'independent recall', 'application', 'unfamiliar application', 'delayed retention', 'fluency'];
  const FLUENT = {base: 2000, perChar: 350};       // ms: a correct unassisted first try faster than this is fluent
  const isFluent = x => x.ms && x.chars && x.ms <= FLUENT.base + FLUENT.perChar * x.chars;
  function metrics(M){
    const L = M.log || [], mem = L.filter(x => ['recall', 'transfer', 'review', 'placement'].includes(x.stage));
    const rate = a => ({n: a.length, ok: a.filter(x => x.firstTry && x.hints < 2).length});
    const half = a => { const h = Math.floor(a.length / 2); return [a.slice(0, h), a.slice(h)] };
    const stagesOf = x => new Set(x.items.map(([id]) => { const u = id.startsWith('u:') ? id.slice(2) : ORDER.find(v => UNITS[v].skills.includes(id)); return u && UNITS[u] ? UNITS[u].stage : null }).filter(Boolean));
    const tr = mem.filter(x => x.stage === 'transfer' || x.type === 'apply');
    const ret = []; for (const x of L) for (const [, ev, ok] of x.items) if (ev === 'retention') ret.push(ok);
    const [h1, h2] = half(mem), avg = a => a.length ? +(a.reduce((s, x) => s + (x.hints || 0), 0) / a.length).toFixed(2) : null;
    const good = mem.filter(x => x.firstTry && x.hints < 2 && x.solved), [g1, g2] = half(good);
    const big = a => a.length ? Math.max(...a.map(x => x.size || 0)) : null;
    const spc = a => { const v = a.filter(x => x.ms && x.chars).map(x => x.ms / 1000 / x.chars).sort((p, q) => p - q); return v.length ? +v[Math.floor(v.length / 2)].toFixed(2) : null };
    return {firstAttempt: rate(mem), unseen: rate(tr), crossFamily: rate(tr.filter(x => stagesOf(x).size >= 2)), delayed: {n: ret.length, ok: ret.filter(Boolean).length},
      hints: {early: avg(h1), recent: avg(h2), n: mem.length}, complexity: {early: big(g1), recent: big(g2), n: good.length}, speed: {early: spc(g1), recent: spc(g2), n: good.length, fluent: good.filter(isFluent).length}};
  }
  // the ladder level of a unit (index into LADDER, −1 for none)
  function ladderOf(M, u){
    const ids = new Set(unitSkills(u)); let lv = -1;
    const up = k => { if (k > lv) lv = k };
    for (const x of M.log || []) for (const [id, ev, ok] of x.items){
      if (!ids.has(id) || !ok) continue;
      if (ev === 'recognize') up(0); else if (ev === 'assisted') up(1);
      else if (ev === 'recall') up(x.type === 'whole' ? 3 : 2);
      else if (ev === 'transfer') up(4); else if (ev === 'retention') up(5);
      if ((ev === 'recall' || ev === 'transfer' || ev === 'retention') && x.firstTry && x.hints < 2 && isFluent(x) && lv >= 4) up(6);
    }
    return lv;
  }

  const api = {VERSION, UNITS, RESEARCH: Cu.RESEARCH, stageOf, unitsOfStage, recommend, placementItems, placementNext, placeUpTo, metrics, ladderOf, LADDER, FLUENT, ORDER, LESSONS, lessonById, preOf, unitsOf, lessonable, allowedFor, fits, level, unitStatus, unitDue, unitSkills, prereqsMet, missingPrereqs, nextLesson,
    plan, afterDiagnostic, more, gapOf, needs, missingNeeds, forbidden, rawCmds, unitOfCmd, STAGES, CMD_UNIT, completeTask, repairTask, predictTask, diagnose, hint, evidence, wholeEvidence, rng};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Lesson = api;
})(typeof window !== 'undefined' ? window : globalThis);
