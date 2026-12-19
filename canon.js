/* Canonical notation-equivalence engine for \LaTeX\text{type}.
 * Two inputs are accepted as the same notation when their canonical presentation trees are identical.
 * The tree comes from KaTeX's MathML output (a structured presentation tree), then a fixed, documented
 * normalization policy is applied. Nothing here does algebra: x+x and 2x stay different.
 *
 * POLICY (version below; bump it whenever a rule changes, since corpus hashes depend on it)
 *  Same notation (normalized away):
 *   - braces that only group: x^{2} = x^2, \frac{1}{2} = \frac12, \mathbb{R} = \mathbb R, {x} = x
 *   - command aliases KaTeX already maps to one glyph: \le/\leq, \ne/\neq, \to/\rightarrow, \lbrace/\{, | / \vert / \mid
 *   - delimiter sizing: \left( \big( ( and \Big( are the same delimiter
 *   - fraction and style sizes: \frac/\dfrac/\tfrac, \binom/\dbinom/\tbinom, \displaystyle, \limits/\nolimits
 *     (limits under/over a big operator = sub/superscripts on it)
 *   - wide vs narrow accents of the same mark: \hat/\widehat, \tilde/\widetilde
 *   - thin spacing (under 0.5em: \, \: \; \! and single text spaces); wider gaps (\quad, \qquad) count as one "gap"
 *   - upright one-word text = upright math: \text{d} = \mathrm{d} = \operatorname{d}; \sin = \mathrm{sin}
 *   - invisible function-application characters, empty groups
 *   - canon-3: a negation slash over a glyph equals the precomposed negated glyph: \not= = \neq, \not\in = \notin
 *   - canon-4: a script on a braced bracketed run {(x)}^2 attaches to the closing delimiter, like (x)^2 and \left(x\right)^2
 *   - canon-4: a word space between text and a letter or digit next to it is kept (\text{if } x differs from \text{if}x)
 *  Kept distinct:
 *   - which base each script attaches to, and every argument boundary ({x_a}^b differs from x_a^b)
 *   - font variants (italic, upright, bold, bold italic, blackboard, calligraphic, fraktur, sans, typewriter)
 *   - every distinct glyph (\epsilon vs \varepsilon, \bar vs \overline, \cdots vs \ldots), relations, accents
 *   - matrix shape and entries, delimiter identity, roots and their index, fraction bars (\binom has none)
 *   - multi-word text versus math, and the words in it
 *  Refused input: user macros (\def, \newcommand, …), colour, phantoms, links and HTML commands, input over
 *  CANON.maxLen characters, nesting deeper than CANON.maxDepth, or anything KaTeX cannot parse.
 */
(function (root) {
  'use strict';
  const CANON = {version: 'canon-4', maxLen: 1500, maxDepth: 64, maxExpand: 300};
  const FORBID = /\\(def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand|global|long|color|textcolor|colorbox|fcolorbox|phantom|hphantom|vphantom|htmlData|htmlId|htmlClass|htmlStyle|href|url|includegraphics|mathchoice|char|csname)(?![a-zA-Z])/;
  const BIGOP = /^[\u2211\u220f\u2210\u22c0\u22c1\u22c2\u22c3\u2a00\u2a01\u2a02\u2a04\u2a06\u222b\u222c\u222d\u222e\u222f\u2230]$|^(lim|lim sup|lim inf|max|min|sup|inf|det|gcd|Pr)$/;
  // KaTeX's MathML gives \mathscr and \mathcal the same variant; a private marker keeps them apart
  const MACROS = {'\\mathscr': '{\\mathcal{#1}\\mathord{\\text{\\char"E000}}}', '\\mbox': '\\text{#1}'};
  const INVIS = /[\u2061\u2062\u2063\u2064\u200b\u2060]/g;
  // KaTeX has no \mbox; the page's previews get the same definition as the checker
  if (root.katex && root.katex.__defineMacro) try { root.katex.__defineMacro('\\mbox', '\\text{#1}') } catch {}

  // ---- a small parser for KaTeX's (well-formed) MathML string
  const ENT = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0'};
  const dec = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);
  function parseXML(s){
    const rootN = {tag: '#root', a: {}, c: []}, st = [rootN]; let i = 0;
    while (i < s.length){
      if (s[i] === '<'){
        const j = s.indexOf('>', i); const body = s.slice(i + 1, j); i = j + 1;
        if (body[0] === '/'){ st.pop(); continue }
        const self = body.endsWith('/'), m = /^([\w:-]+)([\s\S]*?)\/?$/.exec(body), a = {};
        m[2].replace(/([\w:-]+)="([^"]*)"/g, (x, k, v) => { a[k] = dec(v) });
        const n = {tag: m[1], a, c: []}; st[st.length - 1].c.push(n); if (!self) st.push(n);
      } else { const j = s.indexOf('<', i); const t = dec(s.slice(i, j < 0 ? s.length : j)); i = j < 0 ? s.length : j; if (t) st[st.length - 1].c.push({tag: '#text', t}) }
    }
    return rootN;
  }
  const text = n => n.tag === '#text' ? n.t : n.c.map(text).join('');
  // KaTeX writes an invisible function-application <mo>⁡</mo> as an extra sibling, even inside a script
  // element, which would shift script positions: drop invisible or empty <mo> before reading positions.
  function prune(n){ if (n.c) n.c = n.c.filter(x => !(x.tag === 'mo' && !text(x).replace(INVIS, '').trim())).map(prune); return n }

  // ---- normalization to a canonical tree: leaves are {k:'g', ch, v} (glyph, variant) or {k:'gap'}; inner nodes {k, c:[...]}
  function variantOf(n, ch, isText){
    const mv = n.a.mathvariant;
    if (mv && mv !== 'normal') return mv;
    if (mv === 'normal' || isText) return 'up';
    if (n.tag === 'mi') return [...text(n)].length === 1 && /\p{L}/u.test(ch) ? 'it' : 'up';
    return 'up';                                  // mn, mo: upright
  }
  function leaves(n, out){
    const isText = n.tag === 'mtext', raw = text(n).replace(INVIS, '');
    if (isText){
      const t = raw.replace(/[\u2000-\u200a\u202f\u205f\u3000]/g, '').replace(/\s+/g, ' ');   // thin/medium spaces (\, \: \;) are spacing, not word gaps
      if (!t.trim()) return t ? {k: 'ws'} : undefined;   // pure spacing (\ or a space-only \text): a word boundary at most
      const words = t.trim();
      // canon-2: a text run is split at spaces, so text that KaTeX merged across \text groups and spacing commands
      // compares the same as the separate pieces; a word boundary is kept as a 'ws' mark (see seq)
      const v = n.a.mathvariant && n.a.mathvariant !== 'normal' ? n.a.mathvariant : 'up';
      if (/^\s/.test(t)) out.push({k: 'ws'});
      t.trim().split(' ').forEach((w, i) => {
        if (i) out.push({k: 'ws'});
        if (/^\p{L}+$/u.test(w)) for (const ch of w) out.push({k: 'g', ch, v});
        else out.push({k: 'text', t: w, v: n.a.mathvariant || 'normal'});
      });
      if (/\s$/.test(t)) out.push({k: 'ws'});
      return;
    }
    for (const ch of raw){ if (/\s/.test(ch)) continue; out.push({k: 'g', ch: ch === '-' ? '\u2212' : ch === '*' ? '\u2217' : ch, v: variantOf(n, ch, false)}) }
  }
  const ARG = {msup: 2, msub: 2, msubsup: 3, munder: 2, mover: 2, munderover: 3, mfrac: 2, mroot: 2, msqrt: 1, menclose: 1};
  function emWidth(w){ const m = /^(-?[\d.]+)em$/.exec(w || ''); return m ? +m[1] : 0 }
  // returns an array (a sequence) of canonical nodes
  function seq(n, depth){
    if (depth > CANON.maxDepth) throw new Error('too deep');
    const out = [];
    const push = x => { if (Array.isArray(x)) out.push(...x); else if (x) out.push(x) };
    for (const ch of n.c) push(node(ch, depth + 1));
    // merge consecutive gaps; a word boundary counts only between two upright letters (text words), else it is spacing
    // canon-4: also between a text word and a letter or digit next to it (\text{if } x is "if x", \text{if}x is "ifx")
    const upL = x => x && x.k === 'g' && x.v !== 'it' && /\p{L}/u.test(x.ch) || x && x.k === 'text';
    const alnum = x => x && x.k === 'g' && /[\p{L}\p{N}]/u.test(x.ch) || x && x.k === 'text';
    const kept = out.filter((x, i) => {
      if (x.k !== 'ws') return true;
      if (out[i - 1]?.k === 'ws') return false;
      let j = i + 1; while (out[j]?.k === 'ws') j++;
      const a = out[i - 1], b = out[j];
      return (upL(a) && alnum(b)) || (alnum(a) && upL(b));
    });
    // canon-3: a negation slash drawn over the previous glyph is that glyph's negated form (\not= is \neq, \not\in is \notin)
    const neg = [];
    for (const x of kept){ const p = neg[neg.length - 1];
      if (x.k === 'g' && x.ch === '\u0338' && p && p.k === 'g'){ neg[neg.length - 1] = {...p, ch: (p.ch + '\u0338').normalize('NFC')}; continue }
      neg.push(x.k === 'g' && x.ch.length > 1 ? x : x) }
    return neg.filter((x, i) => !(x.k === 'gap' && neg[i - 1]?.k === 'gap'));
  }
  const arg = (n, depth) => ({k: 'arg', c: n ? (['mrow', 'mstyle', 'mpadded'].includes(n.tag) ? seq(n, depth) : [node(n, depth)].flat().filter(Boolean)) : []});
  // one bracketed run: the first glyph opens a delimiter pair that closes exactly at the last glyph
  const PAIR = {'(': ')', '[': ']', '{': '}', '\u27e8': '\u27e9', '\u2223': '\u2223', '\u2225': '\u2225', '\u230a': '\u230b', '\u2308': '\u2309'};
  function bracketRun(c){
    if (c.length < 2 || c[0].k !== 'g' || c[c.length - 1].k !== 'g') return false;
    const o = c[0].ch, cl = PAIR[o]; if (!cl || c[c.length - 1].ch !== cl) return false;
    if (o === cl) return !c.slice(1, -1).some(x => x.k === 'g' && x.ch === o);
    // a delimiter that already carries a script ((A)^2 inside the run) still counts
    const gl = x => x.k === 'g' ? x.ch : x.k === 'scripts' && x.c[0].c.length === 1 && x.c[0].c[0].k === 'g' ? x.c[0].c[0].ch : null;
    let d = 0; for (let i = 0; i < c.length; i++){ const ch = gl(c[i]); if (ch === null) continue; if (ch === o) d++; else if (ch === cl){ d--; if (d === 0 && i < c.length - 1) return false } }
    return d === 0;
  }
  function node(n, depth){
    if (depth > CANON.maxDepth) throw new Error('too deep');
    switch (n.tag){
      case '#text': return null;
      case 'annotation': case 'annotation-xml': return null;
      case 'math': case 'semantics': case 'mrow': case 'mstyle': case 'mpadded': case 'mtd': return seq(n, depth);
      case 'mphantom': throw new Error('hidden content');
      case 'mspace': return emWidth(n.a.width) >= .5 ? {k: 'gap'} : null;
      case 'mi': case 'mn': case 'mo': case 'mtext': case 'ms': {
        if (n.c.some(x => x.tag !== '#text')) return seq(n, depth);   // KaTeX nests elements in <mo> for \stackrel etc.
        const o = []; const w = leaves(n, o); if (w) o.push(w); return o }
      case 'mtable': return {k: 'table', c: n.c.filter(r => r.tag === 'mtr' || r.tag === 'mlabeledtr').map(r => ({k: 'row', c: r.c.filter(d => d.tag === 'mtd').map(d => ({k: 'cell', c: seq(d, depth + 1)}))}))};
      case 'mfrac': { const [a, b] = n.c; return {k: n.a.linethickness && parseFloat(n.a.linethickness) === 0 ? 'stack' : 'frac', c: [arg(a, depth), arg(b, depth)]} }
      case 'msqrt': return {k: 'sqrt', c: [{k: 'arg', c: seq(n, depth)}]};
      case 'mroot': return {k: 'root', c: [arg(n.c[0], depth), arg(n.c[1], depth)]};
      case 'menclose': return {k: 'enclose:' + (n.a.notation || ''), c: [{k: 'arg', c: seq(n, depth)}]};
      case 'msub': case 'msup': case 'msubsup': case 'munder': case 'mover': case 'munderover': {
        const kids = n.c.slice(); while (kids.length < ARG[n.tag]) kids.unshift(undefined);   // an empty base (e.g. \big._x) was pruned
        const base = arg(kids[0], depth), A = kids.slice(1).map(x => arg(x, depth));
        // accents: \hat and \widehat are the same mark; keep the mark glyph
        if ((n.tag === 'mover' || n.tag === 'munder') && (n.a.accent === 'true' || n.a.accentunder === 'true')) return {k: (n.tag === 'mover' ? 'acc' : 'uacc'), c: [base, ...A]};
        // a big operator's limits are its scripts, whichever way they are placed
        const bt = base.c.length === 1 && base.c[0].k === 'g' ? base.c[0].ch : base.c.every(x => x.k === 'g') ? base.c.map(x => x.ch).join('') : '';
        const opName = base.c.length > 1 && base.c.every(x => x.k === 'g' && x.v === 'up' && /\p{L}/u.test(x.ch));   // \operatorname*{argmax}
        let t = n.tag;
        if (BIGOP.test(bt) || opName) t = {munder: 'msub', mover: 'msup', munderover: 'msubsup'}[t] || t;
        if (t === 'munder' || t === 'mover' || t === 'munderover') return {k: t, c: [base, ...A]};
        const sub = t === 'msub' || t === 'msubsup' ? A[0] : {k: 'arg', c: []}, sup = t === 'msup' ? A[0] : t === 'msubsup' ? A[1] : {k: 'arg', c: []};
        // canon-2: a script on a \left…\right group is drawn after the closing delimiter, exactly like a script on a
        // \bigr) or a plain ): attach it to the closing delimiter so the three forms compare equal
        // canon-4: the same for a braced group that is one bracketed run, {(x)}^2, which is drawn the same way
        const b0 = kids[0], last = b0 && b0.tag === 'mrow' && b0.c[b0.c.length - 1];
        if (last && last.tag === 'mo' && last.a.fence === 'true' && b0.c[0]?.tag === 'mo' && b0.c[0].a.fence === 'true' && base.c.length > 1 && base.c[base.c.length - 1].k === 'g')
          return [...base.c.slice(0, -1), {k: 'scripts', c: [{k: 'arg', c: [base.c[base.c.length - 1]]}, sub, sup]}];
        if (bracketRun(base.c)) return [...base.c.slice(0, -1), {k: 'scripts', c: [{k: 'arg', c: [base.c[base.c.length - 1]]}, sub, sup]}];
        return {k: 'scripts', c: [base, sub, sup]};
      }
      default: return {k: 'el:' + n.tag, c: seq(n, depth)};
    }
  }
  // drop empty args' structure differences: an empty group {} contributes nothing
  function ser(x){
    if (x.k === 'g') return x.v === 'it' ? x.ch : x.v === 'up' ? '\u00b7' + x.ch : '[' + x.v + ']' + x.ch;
    if (x.k === 'gap') return '\u2423';
    if (x.k === 'ws') return '_';
    if (x.k === 'text') return '"' + x.t + '"' + (x.v !== 'normal' ? x.v : '');
    return '(' + x.k + ' ' + x.c.map(ser).join(' ') + ')';
  }
  function fnv(s, seed){ let h = seed >>> 0; for (let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0 } return h.toString(16).padStart(8, '0') }
  const hashOf = s => fnv(s, 2166136261) + fnv(s, 0x9747b28c);

  // KaTeX's MathML flattens \operatorname's argument to plain text (losing fonts and scripts inside it), so the
  // argument is rewritten as \mathop{\mathrm{…}}, which keeps its structure and draws the same.
  function opnames(src){
    let out = '', i = 0; const re = /\\operatorname\*?\s*/g; let m;
    while ((m = re.exec(src))){
      let j = m.index + m[0].length; out += src.slice(i, m.index);
      if (src[j] !== '{'){ out += '\\mathop{\\mathrm '; i = j; const t = /^(\\[a-zA-Z]+|.)/.exec(src.slice(j)); out += (t ? t[0] : '') + '}'; i = j + (t ? t[0].length : 0); re.lastIndex = i; continue }
      let d = 0, k = j; do { if (src[k] === '\\') k++; else if (src[k] === '{') d++; else if (src[k] === '}') d--; k++ } while (d > 0 && k < src.length);
      out += '\\mathop{\\mathrm' + src.slice(j, k) + '}'; i = k; re.lastIndex = k;
    }
    return out + src.slice(i);
  }
  // canon(src, katex) -> {ok, key, hash, why}
  function canon(src, katex){
    if (typeof src !== 'string' || !src.trim()) return {ok: false, why: 'empty'};
    if (src.length > CANON.maxLen) return {ok: false, why: 'too long'};
    if (FORBID.test(src)) return {ok: false, why: 'command not allowed'};
    src = opnames(src);
    let ml;
    try { ml = katex.renderToString(src, {output: 'mathml', displayMode: true, throwOnError: true, strict: 'ignore', trust: false, maxExpand: CANON.maxExpand, maxSize: 20, macros: {...MACROS}}) }
    catch { return {ok: false, why: 'does not parse'} }
    try {
      const tree = prune(parseXML(ml)), math = (function find(n){ if (n.tag === 'semantics') return n; for (const c of n.c || []){ const r = find(c); if (r) return r } return null })(tree);
      if (!math) return {ok: false, why: 'no math'};
      const key = seq(math, 0).map(ser).join(' ');
      return {ok: true, key, hash: hashOf(key)};
    } catch (e){ return {ok: false, why: (e.message || 'error') + (CANON.debug ? e.stack : '')} }
  }
  // the same policy applied to any engine's presentation MathML (used to cross-check KaTeX against MathJax)
  function canonMathML(ml){
    try {
      const tree = prune(parseXML(ml)), math = (function find(n){ if (n.tag === 'semantics' || n.tag === 'math') return n; for (const c of n.c || []){ const r = find(c); if (r) return r } return null })(tree);
      if (!math) return {ok: false, why: 'no math'};
      const key = seq(math, 0).map(ser).join(' ');
      return {ok: true, key, hash: hashOf(key)};
    } catch (e){ return {ok: false, why: e.message || 'error'} }
  }
  const equivalent = (a, b, katex) => { const x = canon(a, katex), y = canon(b, katex); return x.ok && y.ok && x.key === y.key };
  const api = {CANON, canon, canonMathML, equivalent, hashOf, parseXML, opnames, FORBID};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TexCanon = api;
})(typeof self !== 'undefined' ? self : this);
