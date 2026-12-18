/* eqv-1: typesetting-equivalence recognition for \LaTeX\text{type}.
 *
 * The question answered is "does the player's input typeset the same notation as the target?", under the documented
 * notation policy in canon.js (canon-3). Algebra never enters: x+x and 2x differ, a/b and \frac ab differ.
 *
 * Tiers run cheapest first and stop at the first decisive answer (short-circuit). Each tier has its own explicit rule;
 * no tier votes, and no engine's "equal" is taken on its own except where stated.
 *
 *   T0  exact      input == target after removing spaces TeX ignores (outside text mode)   -> ACCEPT
 *   T1  tokens     equal normalized token streams (only glyph-identical aliases and argument braces around a
 *                  single symbol are normalized; every rule is a subset of the canon policy)  -> ACCEPT
 *   --  incomplete unbalanced braces, an open \left or \begin, a trailing ^ _ \ or an argument still missing:
 *                  a normal typing state, never a wrong answer                               -> INCOMPLETE
 *   T2  tree       KaTeX presentation MathML, normalized by canon.js, compared by full key.
 *                  keys differ                                                               -> REJECT
 *                  keys equal, target cross-checked and every input command in the verified set -> ACCEPT
 *                  keys equal otherwise                                                      -> PENDING (T3)
 *   T3  worker     MathJax presentation MathML through the same policy (adapter adapt-1) AND MathJax SVG glyph
 *                  geometry (geom-1), for input and target, in a Web Worker.
 *                  both equal                                                                -> ACCEPT
 *                  either differs, or MathJax cannot process the input                       -> AMBIGUOUS
 *   AMBIGUOUS is not accepted. The player keeps typing (the target's own spelling always passes T0), and the target
 *   is reported for quarantine.
 *
 * Targets are precomputed offline (build_eqv.cjs): canonical key hash, cross-check status, quarantine flag. A
 * quarantined target is never drawn in rated or ranked play.
 *
 * Asynchronous results carry the request's sequence number and input; a result is applied only if it is still the
 * latest request and the answer box still holds exactly that input (stale results are dropped).
 */
(function (root) {
  'use strict';
  const VERSION = 'eqv-1.1';
  const LIMITS = {maxLen: 1500, maxTokens: 2000, maxDepth: 64};

  // ---- T0: spaces TeX ignores (outside text-mode arguments; a space ending a control word before a letter stays)
  const TEXTCMD = /^\\(text|textrm|textit|textbf|textsf|texttt|textup|textnormal|mbox|hbox|operatorname\*?)$/;
  function tokenize(s){
    const t = []; let i = 0, depthText = 0; const textAt = [];
    let depth = 0;
    while (i < s.length){
      if (t.length > LIMITS.maxTokens) return null;
      const ch = s[i];
      if (ch === '\\'){
        const m = /^\\([a-zA-Z]+\*?|[^a-zA-Z]?)/.exec(s.slice(i)); const tok = m[0]; i += tok.length;
        if (tok === '\\'){ t.push({k: 'bad', v: '\\'}); continue }   // a lone backslash at the end
        t.push({k: 'cs', v: tok}); if (TEXTCMD.test(tok)) textAt.push(depth + 1);
        // a control word swallows following spaces
        if (/^\\[a-zA-Z]/.test(tok)) while (s[i] === ' ' || s[i] === '\n' || s[i] === '\t') i++;
        continue;
      }
      if (ch === '{'){ depth++; t.push({k: '{', v: '{'}); i++; continue }
      if (ch === '}'){ if (textAt[textAt.length - 1] === depth) textAt.pop(); depth--; t.push({k: '}', v: '}'}); i++; continue }
      if (/\s/.test(ch)){
        if (textAt.length && textAt[textAt.length - 1] <= depth){ if (t[t.length - 1]?.v !== ' ') t.push({k: 'sp', v: ' '}) }
        i++; continue;
      }
      if (ch === '%'){ while (i < s.length && s[i] !== '\n') i++; continue }
      t.push({k: 'ch', v: ch}); i++;
    }
    return t;
  }
  const str = t => t.map(x => x.v).join('\u0001');

  // ---- incomplete input (typing in progress)
  const NEEDS_ARG = new Set(['^', '_']);
  const ARGS = {'\\frac': 2, '\\dfrac': 2, '\\tfrac': 2, '\\binom': 2, '\\sqrt': 1, '\\hat': 1, '\\bar': 1, '\\vec': 1, '\\tilde': 1, '\\dot': 1, '\\ddot': 1, '\\overline': 1, '\\underline': 1, '\\mathbb': 1, '\\mathcal': 1, '\\mathrm': 1, '\\mathbf': 1, '\\text': 1, '\\widehat': 1, '\\widetilde': 1, '\\mathfrak': 1, '\\mathscr': 1, '\\operatorname': 1, '\\boldsymbol': 1};
  function incomplete(t){
    let depth = 0, lefts = 0, begins = 0;
    for (const x of t){ if (x.k === '{') depth++; else if (x.k === '}'){ depth--; if (depth < 0) return false }
      else if (x.v === '\\left') lefts++; else if (x.v === '\\right') lefts--; else if (x.v === '\\begin') begins++; else if (x.v === '\\end') begins-- }
    if (depth > 0 || lefts > 0 || begins > 0) return true;
    const last = t[t.length - 1]; if (!last) return true;
    if (last.k === 'bad' || (last.k === 'ch' && NEEDS_ARG.has(last.v)) || last.v === '\\left' || last.v === '\\right') return true;
    // a command at the end still waiting for its arguments
    for (let j = t.length - 1, need = 0; j >= 0 && j >= t.length - 3; j--){ const n = ARGS[t[j].v]; if (n && t.length - 1 - j < n) return true }
    return false;
  }

  // ---- T1: token normalization (strict subset of the canon policy; each alias draws the identical glyph)
  const ALIAS = {'\\leq': '\\le', '\\geq': '\\ge', '\\neq': '\\ne', '\\rightarrow': '\\to', '\\gets': '\\leftarrow', '\\lbrace': '\\{', '\\rbrace': '\\}',
    '\\land': '\\wedge', '\\lor': '\\vee', '\\lnot': '\\neg', '\\dfrac': '\\frac', '\\tfrac': '\\frac', '\\dbinom': '\\binom', '\\tbinom': '\\binom',
    '\\implies': '\\Longrightarrow', '\\iff': '\\Longleftrightarrow', '\\bm': '\\boldsymbol', '\\Vert': '\\|', '\\lVert': '\\|', '\\rVert': '\\|',
    '\\vert': '|', '\\lvert': '|', '\\rvert': '|', '\\mid': '|', '\\displaystyle': null, '\\limits': null, '\\nolimits': null, '\\,': null, '\\:': null, '\\;': null, '\\!': null, '\\ ': null, '\\textstyle': null};
  // eqv-1.1 (held-out dev split): a spacing command is dropped only where TeX treats it as spacing. Before an argument
  // ({ or [), right after a command that takes one, before \limits, \nolimits or a script, or inside a dimension it changes
  // what TeX reads (or is an error), so it is kept and the tree tiers decide.
  const SPACE = new Set(['\\,', '\\:', '\\;', '\\!', '\\ ']);
  const TAKES_ARG = /^\\(frac|dfrac|tfrac|binom|dbinom|tbinom|genfrac|sqrt|x[a-zA-Z]*arrow|frak|Bbb|overset|underset|stackrel|mathop|mathrel|mathbin|mathord|mathopen|mathclose|mathpunct|mathinner|operatorname\*?|text[a-z]*|mbox|hbox|math[a-z]+|over[a-z]+|under[a-z]+|wide[a-z]+|hat|bar|vec|tilde|dot|ddot|dddot|acute|grave|breve|check|mathring|boxed|cancel|bcancel|xcancel|smash|boldsymbol|bm|pmb|emph|mkern|kern|hskip|mskip|hspace\*?|raisebox|left|right|middle|big|Big|bigg|Bigg|[bB]ig+[lrm]|sideset|substack|begin|end|not|sp|sb|Tilde|Hat|Bar|Vec|Dot|Ddot|Acute|Grave|Breve|Check|ket|bra|braket|set|textsc)$/;
  function spacingDroppable(t, j){
    const p = t[j - 1], n = t[j + 1];
    if (n && (n.v === '^' || n.v === '_' || n.v === "'" || n.v === '\\limits' || n.v === '\\nolimits' || n.v === '\\sp' || n.v === '\\sb')) return false;
    if (p && (p.v === '^' || p.v === '_' || p.v === '\\\\' || p.v === '\\dots')) return false;
    if (p && p.k === 'cs' && TAKES_ARG.test(p.v)) return false;
    if (p && p.v === ']' && n && n.k === '{') return false;   // \xrightarrow[]\,{g}: the group is still an argument
    // inside a dimension (\mkern-1mu, \hskip 0.5cm): only characters back to the dimension command
    for (let k = j - 1; k >= 0 && k >= j - 10 && t[k].k === 'ch'; k--) if (t[k - 1] && /^\\(mkern|kern|hskip|mskip|hspace|raisebox)$/.test(t[k - 1].v)) return false;
    if (p && p.k === 'cs' && /^\\(mkern|kern|hskip|mskip)$/.test(p.v)) return false;
    return true;
  }
  // a delimiter-size command must be followed by a delimiter; \mid is not one in TeX (\vert and | are)
  const DELIMCMD = /^\\(left|right|middle|big|Big|bigg|Bigg|[bB]ig+[lrm])$/;
  // symbols that never take an argument: braces around one of them as an argument change nothing
  const SYM = /^\\(alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|varpi|rho|varrho|sigma|varsigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|infty|ell|partial|nabla|prime|hbar|imath|jmath|aleph|emptyset|varnothing|cdot|ldots|cdots|pm|mp|times|star|ast|circ|bullet|dagger|ddagger)$/;
  function t1(t){
    const out = [];
    for (let j = 0; j < t.length; j++){ const x = t[j];
      if (x.k === 'cs' && SPACE.has(x.v) && !spacingDroppable(t, j)){ out.push(x); continue }
      if (x.k === 'cs' && x.v === '\\mid' && t[j - 1] && DELIMCMD.test(t[j - 1].v)){ out.push(x); continue }
      if (x.k === 'cs' && /^\\[dt](frac|binom)$/.test(x.v) && t[j - 1] && (t[j - 1].v === '^' || t[j - 1].v === '_')){ out.push(x); continue }
      if (x.k === 'cs' && x.v in ALIAS){ const a = ALIAS[x.v]; if (a) out.push({k: 'cs', v: a}) } else out.push(x) }
    // {X} -> X when X is one character or one argument-free symbol and the group is a script or a command argument
    const r = [];
    for (let j = 0; j < out.length; j++){
      const x = out[j], y = out[j + 1], z = out[j + 2], p = r[r.length - 1];
      if (x.k === '{' && z && z.k === '}' && y && (y.k === 'ch' && /[A-Za-z0-9]/.test(y.v) || y.k === 'cs' && SYM.test(y.v)) && p && (p.v === '^' || p.v === '_' || p.k === 'cs' && /^\\(frac|binom|sqrt|mathbb|mathcal|mathbf|mathrm|mathfrak|mathscr|mathsf|mathit|boldsymbol|hat|bar|vec|tilde|dot|ddot|widehat|widetilde|overline|underline)$/.test(p.v) || p.k === '}' && r.length > 1)){
        // inside a \frac or \binom the second argument follows the first group's closing brace
        if (p.k === '}' && !isSecondArg(r)) { r.push(x); continue }
        r.push(y); j += 2; continue;
      }
      r.push(x);
    }
    return r;
  }
  function isSecondArg(r){ // r ends with '}' closing the first argument of a two-argument command?
    let d = 0; for (let j = r.length - 1; j >= 0; j--){ if (r[j].k === '}') d++; else if (r[j].k === '{'){ d--; if (d === 0) return j > 0 && /^\\(frac|binom)$/.test(r[j - 1].v) } }
    return false;
  }

  // ---- T2 via canon.js; command inventory for the verified-set rule
  const commands = t => [...new Set(t.filter(x => x.k === 'cs' && /^\\[a-zA-Z]/.test(x.v)).map(x => x.v))];

  /* Engine. opts: {canon: TexCanon, katex, verified: Set of commands, worker: async (input, target) -> {mj: bool, geom: bool} | null}
   * target: {src, key?, xc: cross-checked bool, q: quarantine reason or ''} */
  // Commands that both engines draw with one code point although the fonts draw different glyphs (KaTeX takes one
  // from its main font and the other from the AMS font), or that differ only in spacing class (\colon is punctuation,
  // ':' a relation). Neither engine's tree can see the difference, so the token stream must: an answer passes the
  // tree tiers only if it uses each member of each group exactly as often as the target does.
  const DISTINCT = [['\\sim', '\\thicksim'], ['\\mid', '\\shortmid'], ['\\parallel', '\\shortparallel'], ['\\smile', '\\smallsmile'],
    ['\\frown', '\\smallfrown'], ['\\propto', '\\varpropto'], ['\\cdot', '\\centerdot', '\\cdotp'], ['\\hbar', '\\hslash'],
    ['\\triangle', '\\vartriangle', '\\bigtriangleup'], ['\\triangledown', '\\bigtriangledown'], ['\\models', '\\vDash'],
    ['\\approx', '\\thickapprox'], ['\\setminus', '\\smallsetminus'], ['\\emptyset', '\\varnothing'], ['\\colon', ':']];
  // eqv-1.1: \mid, \vert, \lvert, \rvert and | are one glyph under the published policy (aliases), so they count as one
  // member of the \shortmid group; eqv-1 counted \mid against | and rejected the policy's own aliases.
  const DIST_ALIAS = {'\\vert': '|', '\\lvert': '|', '\\rvert': '|', '\\mid': '|'};
  DISTINCT[1] = ['|', '\\shortmid'];
  const DIST_OF = new Map(DISTINCT.flatMap(g => g.map(x => [x, g])));
  function distinctCounts(t){ const c = {}; for (const x of t){ const v = DIST_ALIAS[x.v] || x.v; if (DIST_OF.has(v) && (x.k === 'cs' || x.k === 'ch')) c[v] = (c[v] || 0) + 1 } return JSON.stringify(Object.keys(c).sort().map(k => [k, c[k]])) }
  // eqv-1.1: inputs TeX itself rejects although both engines read them (held-out dev split)
  function texInvalid(s, it){
    if (/'\s+\^/.test(s)) return 'TeX: double superscript (space between prime and ^)';
    for (let j = 1; j < it.length; j++){
      if (it[j].v === '\\mid' && DELIMCMD.test(it[j - 1].v)) return 'TeX: \\mid is not a delimiter';
      if (/^\\[dt](frac|binom)$|^\\genfrac$/.test(it[j].v) && (it[j - 1].v === '^' || it[j - 1].v === '_')) return 'TeX: script needs braces';
      if (SPACE.has(it[j].v) && it[j + 1] && (it[j + 1].v === '\\limits' || it[j + 1].v === '\\nolimits')) return 'TeX: limits must follow an operator';
    }
    return null;
  }
  function create(opts){
    const C = opts.canon, K = opts.katex, cache = new Map(), CACHE_MAX = 512;
    const canonKey = s => { if (cache.has(s)) return cache.get(s); const r = C.canon(s, K); if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value); cache.set(s, r); return r };
    function prepare(target){
      const tt = tokenize(target.src) || [];
      const ck = canonKey(target.src);
      return {...target, tok: tt, t0: str(tt), t1: str(t1(tt)), key: ck.ok ? ck.key : null, dist: distinctCounts(tt)};
    }
    // synchronous decision; returns {state, tier} with state in accept | reject | incomplete | pending
    function decide(input, T){
      if (typeof input !== 'string' || input.length > LIMITS.maxLen) return {state: 'reject', tier: 'limits'};
      const it = tokenize(input); if (!it) return {state: 'reject', tier: 'limits'};
      if (!it.length) return {state: 'incomplete', tier: 'empty'};
      const bad = texInvalid(input, it);
      if (bad && !texInvalid(T.src, T.tok)) return {state: 'reject', tier: 'T0', why: bad};
      if (str(it) === T.t0) return {state: 'accept', tier: 'T0'};
      if (str(t1(it)) === T.t1) return {state: 'accept', tier: 'T1'};
      if (incomplete(it)) return {state: 'incomplete', tier: 'syntax'};
      const c = canonKey(input);
      if (!c.ok) return {state: /does not parse/.test(c.why) ? 'incomplete' : 'reject', tier: 'T2', why: c.why};
      if (!T.key || c.key !== T.key) return {state: 'reject', tier: 'T2'};
      if (distinctCounts(it) !== T.dist) return {state: 'reject', tier: 'T2', why: 'glyph variant'};
      const unverified = commands(it).filter(x => !opts.verified || !opts.verified.has(x));
      if (T.xc && !T.q && !unverified.length) return {state: 'accept', tier: 'T2'};
      return {state: 'pending', tier: 'T2', unverified};
    }
    // full decision including the worker tier; resolves to accept | reject | incomplete | ambiguous
    async function check(input, T){
      const d = decide(input, T);
      if (d.state !== 'pending') return d;
      if (!opts.worker) return {state: 'ambiguous', tier: 'T3', why: 'no worker'};
      const w = await opts.worker(input, T.src);
      if (!w || w.error) return {state: 'ambiguous', tier: 'T3', why: w && w.error || 'worker failed'};
      return w.mj && w.geom ? {state: 'accept', tier: 'T3'} : {state: 'ambiguous', tier: 'T3', why: !w.mj ? 'mathjax tree differs' : 'geometry differs'};
    }
    return {prepare, decide, check, canonKey, cache};
  }
  const api = {VERSION, LIMITS, tokenize, incomplete, t1: t => str(t1(t)), commands, create};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Eqv = api;
})(typeof self !== 'undefined' ? self : this);
