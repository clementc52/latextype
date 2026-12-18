/* \LaTeX\text{type} — structure model (struct-1) shared by the answer review and learn mode.
 *
 * build(src)        -> a tree of mathematical structures over tex.js's tolerant parse, every node with its exact
 *                      [s,e) span, its role in its parent (numerator, subscript, …) and the source fragment that
 *                      draws it. Unfinished input (open groups, a \left without \right, a stray }) still builds.
 * ownerOfToken(B,i) -> the node a clicked source token belongs to (a command name belongs to the command, a brace
 *                      to its group, ^ and _ to the scripted atom, \left/\right to the delimited group).
 * match(T, I, key)  -> which target structures the input already completes, which are begun (their head is typed,
 *                      some part is still missing) and which input pieces have no place in the target yet.
 *                      Equality is by fragment key (the canonical notation key of canon.js, so \dfrac, \le, x^{2}
 *                      count as \frac, \leq, x^2): the order the input was built in never matters.
 * missing(T, M, id) -> the roles of a begun structure that are still empty, missing or different.
 * family(cmd)       -> the command family used for family-level mastery.
 *
 * Library choice (recorded in README): unified-latex (59 KB gz) loses spans on unfinished input; tree-sitter-latex
 * has no maintained npm grammar and needs a 4.7 MB wasm runtime; both were measured and not adopted. KaTeX already
 * draws every fragment. CodeMirror 6 (90 KB gz) was measured too; learn mode needs one line of source with
 * highlighting, slot navigation and undo, which a textarea over a mirrored layer gives without a new dependency.
 */
(function (root) {
  'use strict';
  const TexMap = root.TexMap || (typeof require !== 'undefined' ? require('./tex.js') : null);

  // command spellings that draw the same thing (counted as one command for mastery and structure heads)
  const CMD_ALIAS = {dfrac: 'frac', tfrac: 'frac', cfrac: 'frac', dbinom: 'binom', tbinom: 'binom', le: 'leq', ge: 'geq', ne: 'neq',
    to: 'rightarrow', gets: 'leftarrow', lbrace: '{', rbrace: '}', land: 'wedge', lor: 'vee', lnot: 'neg', textrm: 'text', textup: 'text',
    textnormal: 'text', mbox: 'text', hbox: 'text', bm: 'boldsymbol', widehat: 'hat', widetilde: 'tilde', lvert: 'vert', rvert: 'vert',
    lVert: 'Vert', rVert: 'Vert', dots: 'ldots', dotsc: 'ldots', dotsb: 'cdots', dotso: 'ldots', bigl: 'big', bigr: 'big', Bigl: 'Big', Bigr: 'Big',
    biggl: 'bigg', biggr: 'bigg', Biggl: 'Bigg', Biggr: 'Bigg', implies: 'Longrightarrow', iff: 'Longleftrightarrow'};
  const canonCmd = c => CMD_ALIAS[c] || c;

  // command families (family-level mastery and personalised picks); anything unlisted is 'symbols'
  const FAMILIES = {
    fractions: 'frac binom genfrac over choose',
    roots: 'sqrt',
    scripts: '^ _',
    'big operators': 'sum prod coprod int iint iiint oint bigcup bigcap bigoplus bigotimes bigodot biguplus bigvee bigwedge bigsqcup lim limsup liminf sup inf max min',
    delimiters: 'left right middle big Big bigg Bigg langle rangle lfloor rfloor lceil rceil vert Vert | { } lbrack rbrack',
    accents: 'hat tilde bar overline underline vec dot ddot dddot check breve acute grave mathring widecheck overrightarrow overleftarrow overleftrightarrow underrightarrow underleftarrow utilde overbrace underbrace',
    fonts: 'mathbb mathcal mathfrak mathscr mathrm mathbf mathit mathsf mathtt boldsymbol pmb mathds mathbbm text textit textbf textsf texttt emph operatorname',
    stacking: 'overset underset stackrel substack xrightarrow xleftarrow xleftrightarrow xmapsto xRightarrow xLeftarrow xhookrightarrow xlongequal xtwoheadrightarrow',
    environments: 'begin end',
    arrows: 'rightarrow leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow longrightarrow longleftarrow Longrightarrow Longleftarrow Longleftrightarrow longmapsto mapsto hookrightarrow hookleftarrow twoheadrightarrow rightharpoonup leftharpoonup uparrow downarrow updownarrow Uparrow Downarrow nearrow searrow rightrightarrows leftrightarrows rightleftharpoons dashrightarrow',
    relations: 'leq geq neq approx sim simeq equiv cong propto ll gg lesssim gtrsim leqslant geqslant prec succ preceq succeq preccurlyeq succcurlyeq asymp doteq triangleq coloneqq models vdash dashv mid nmid parallel perp in notin ni subset subseteq supset supseteq subsetneq supsetneq sqsubseteq sqsupseteq not',
    'binary operators': 'times cdot otimes oplus ominus odot circ bullet ast star pm mp cup cap setminus smallsetminus wedge vee sqcup sqcap uplus div ltimes rtimes boxtimes diamond dagger',
    logic: 'forall exists nexists neg lnot top bot vdash therefore because',
    greek: 'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa varkappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega digamma',
    'named operators': 'log ln lg exp sin cos tan cot sec csc sinh cosh tanh coth arcsin arccos arctan det dim ker deg arg gcd lcm Pr hom Hom mod bmod pmod pod tr Tr rank sgn',
    dots: 'ldots cdots vdots ddots dotsc dotsb dotsm',
    spacing: 'quad qquad , ; : ! enspace thinspace medspace thickspace hspace',
    styles: 'displaystyle textstyle scriptstyle scriptscriptstyle limits nolimits'
  };
  const FAM = {};
  for (const [f, list] of Object.entries(FAMILIES)) for (const c of list.split(' ')) FAM[c] = f;
  const family = c => FAM[canonCmd(c)] || FAM[c] || 'symbols';

  // the parts of a structure, by command (the names hints use)
  const FRAC = ['numerator', 'denominator'];
  const ROLES = {frac: FRAC, binom: ['top', 'bottom'], genfrac: ['left delimiter', 'right delimiter', 'bar', 'style', 'numerator', 'denominator'],
    sqrt: ['radicand'], overset: ['annotation', 'base'], underset: ['annotation', 'base'], stackrel: ['annotation', 'relation'], sideset: ['side scripts', 'operator'],
    textcolor: ['colour', 'contents'], colorbox: ['colour', 'contents'], href: ['address', 'text']};
  const ARROWX = /^x[a-zA-Z]+$/;
  const KIND = {frac: 'fraction', binom: 'binomial', genfrac: 'fraction', sqrt: 'root', overset: 'stacked symbol', underset: 'stacked symbol', stackrel: 'stacked relation',
    operatorname: 'operator name', text: 'text', boxed: 'box', overbrace: 'brace', underbrace: 'brace', substack: 'stacked limits', not: 'negation', pmod: 'modulus', mod: 'modulus'};
  function rolesOf(n){
    const c = canonCmd(n.name);
    if (ROLES[c]) return ROLES[c];
    if (ARROWX.test(n.name)) return ['label'];
    return ['argument'];
  }
  function kindName(n){
    if (n.k === 'scr'){
      const b = n.kids[0] != null && n.base;   // set by build: the base's command name
      return b && family(b) === 'big operators' ? 'limits' : 'scripts';
    }
    if (n.k === 'lr') return 'delimited group';
    if (n.k === 'env') return (n.name || 'an') + ' environment';
    if (n.k === 'grp') return 'group';
    if (n.k === 'cmd'){
      const c = canonCmd(n.name);
      if (KIND[c]) return KIND[c];
      const f = family(c);
      if (ARROWX.test(n.name)) return 'labelled arrow';
      return f === 'accents' ? 'accent' : f === 'fonts' ? 'font' : 'command';
    }
    return 'symbol';
  }

  /* ---- build: tex.js parse -> structure nodes
   * node: {id, k, s, e, par, role, kids: [ids], name?, textual?, depth}
   *   k: 'seq' (the whole source), 'grp' ({…} argument or group), 'opt' ([…]), 'cmd', 'scr' (base with ^ _ '),
   *      'lr' (\left … \right), 'env' (\begin … \end), 'leaf' (one symbol or command without arguments), 'sep' (& \\ \middle)
   */
  function build(src){
    const P = TexMap.parse(src), N = [];
    const add = (n, par, role, d) => { n.id = N.length; n.par = par; n.role = role || ''; n.depth = d; n.kids = []; N.push(n); if (par >= 0) N[par].kids.push(n.id); return n.id };
    const shift = (x, o) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)){ x.forEach(y => shift(y, o)); return } if (typeof x.s === 'number') x.s += o; if (typeof x.e === 'number') x.e += o;
      for (const k of ['ld', 'head', 'tail']) if (Array.isArray(x[k])){ x[k] = x[k].map(v => v + o) } if (typeof x.rhead === 'number') x.rhead += o;
      for (const k of ['base', 'arg', 'opt', 'list']) if (x[k]) shift(x[k], o); for (const k of ['items', 'args', 'scripts']) if (Array.isArray(x[k])) x[k].forEach(y => shift(y, o)) };
    function items(L, par, d){ for (const it of L.items) item(it, par, d + 1) }
    function item(it, par, d){
      if (it.k === 'sep') return add({k: 'sep', s: it.s, e: it.e}, par, 'separator', d);
      if (it.k === 'atom'){
        if (!it.scripts.length && it.e === it.base.e) return node(it.base, par, '', d);
        const id = add({k: 'scr', s: it.s, e: it.e, primes: (src.slice(it.base.e, it.scripts.length ? it.scripts[0].s : it.e).match(/'/g) || []).length}, par, '', d);
        node(it.base, id, 'base', d + 1);
        { const bn = N[N[id].kids[0]]; const m = bn && /^\\([a-zA-Z]+)/.exec(src.slice(bn.s, bn.e)); if (m) N[id].base = m[1] }
        for (const sc of it.scripts) node(sc.arg, id, sc.op === '^' ? 'superscript' : 'subscript', d + 1);
        return id;
      }
      return node(it, par, '', d);
    }
    function node(n, par, role, d){
      if (!n) return -1;
      switch (n.k){
        case 'leaf': return add({k: 'leaf', s: n.s, e: n.e, stray: !!n.stray}, par, role, d);
        case 'group': { const id = add({k: 'grp', s: n.s, e: n.e, textual: !!n.textual, open: src[n.e - 1] !== '}' || n.e - n.s < 2}, par, role, d); if (!n.textual) items(n.list, id, d); return id }
        case 'atom': return item(n, par, d);
        case 'lr': { const id = add({k: 'lr', s: n.s, e: n.e, ld: n.ld, rhead: n.rhead, open: !/\\right/.test(src.slice(n.rhead, n.e))}, par, role, d); items(n.list, id, d); return id }
        case 'env': { const id = add({k: 'env', s: n.s, e: n.e, name: n.name, head: n.head, tail: n.tail, open: !/\\end/.test(src.slice(n.tail[0], n.tail[1]))}, par, role, d); items(n.list, id, d); return id }
        case 'cmd': {
          const id = add({k: 'cmd', s: n.s, e: n.e, name: n.name, textual: !!n.textual}, par, role, d);
          if (n.textual || n.name === 'genfrac' || n.name === 'sideset' || n.name === 'not' && !n.args[0]) return id;
          const roles = rolesOf(n);
          if (n.opt){
            const o = add({k: 'opt', s: n.opt.s, e: n.opt.e}, id, n.name === 'sqrt' ? 'index' : ARROWX.test(n.name) ? 'label below' : 'option', d + 1);
            const inner = src.slice(n.opt.s + 1, Math.max(n.opt.s + 1, src[n.opt.e - 1] === ']' ? n.opt.e - 1 : n.opt.e));
            const sub = TexMap.parse(inner); shift(sub.list.items, n.opt.s + 1); items(sub.list, o, d + 1);
          }
          n.args.forEach((a, i) => node(a, id, roles[i] || roles[roles.length - 1], d + 1));
          return id;
        }
        default: return add({k: 'leaf', s: n.s, e: n.e}, par, role, d);
      }
    }
    const rootId = add({k: 'seq', s: 0, e: src.length}, -1, '', 0);
    items(P.list, rootId, 0);
    const B = {src, N, root: rootId, toks: TexMap.lex(src)};
    // owner of every source token: the innermost node whose span holds it and that does not hand it to a child
    B.owner = new Int32Array(B.toks.length).fill(rootId);
    const order = N.slice().sort((a, b) => a.depth - b.depth);
    for (const n of order){ if (n.id === rootId) continue; for (let t = 0; t < B.toks.length; t++){ const k = B.toks[t]; if (k.s >= n.s && k.e <= n.e && (k.e > k.s || k.s < n.e)) B.owner[t] = n.id } }
    return B;
  }

  // the source that draws a node by itself (a group draws its contents)
  function frag(B, id){
    const n = B.N[id], s = B.src;
    if (n.k === 'grp') return s[n.s] === '{' ? s.slice(n.s + 1, n.open ? n.e : n.e - 1) : s.slice(n.s, n.e);
    if (n.k === 'opt') return s.slice(n.s + 1, s[n.e - 1] === ']' ? n.e - 1 : n.e);
    if (n.k === 'grp' || n.k === 'seq') return s.slice(n.s, n.e);
    return s.slice(n.s, n.e);
  }
  // content span (a group's braces excluded)
  function inner(B, id){
    const n = B.N[id];
    if ((n.k === 'grp' && B.src[n.s] === '{') || n.k === 'opt') return [n.s + 1, n.open || (n.k === 'opt' && B.src[n.e - 1] !== ']') ? n.e : n.e - 1];
    return [n.s, n.e];
  }
  const ancestors = (B, id) => { const a = []; for (let p = B.N[id].par; p >= 0; p = B.N[p].par) a.push(p); return a };
  const tokenAt = (B, i) => B.toks.findIndex(k => i >= k.s && i < k.e);
  const ownerOfToken = (B, t) => B.owner[t];

  // pieces that draw nothing on their own (or draw something other than in context): never shown alone
  const NODRAW = /^\\(displaystyle|textstyle|scriptstyle|scriptscriptstyle|limits|nolimits|left|right|middle|over|atop|choose|above|rm|bf|it|sf|tt|cal|quad|qquad|[,;:! ]|enspace|thinspace|medspace|thickspace|hfill|kern|mkern|hskip|mskip|hspace|label|tag|nonumber|notag)\b/;
  function drawable(B, id){
    const n = B.N[id];
    if (n.k === 'sep' || n.stray) return false;
    if (n.k === 'grp' && n.textual) return false;        // text and font contents only mean something with their command
    const f = frag(B, id).trim();
    if (!f || NODRAW.test(f) && f.replace(NODRAW, '').trim() === '') return false;
    if (n.k === 'leaf' && /^[&^_'{}\[\]]$/.test(f)) return f === '[' || f === ']';
    return true;
  }

  /* ---- matching (struct-1)
   * Pass 1, structural: lists are aligned by key (longest common subsequence); an unmatched target item then pairs
   *   with an unmatched input item of the same head (same command after aliases, same environment, same delimiters,
   *   a scripted atom with a scripted atom) between the same anchors, and their parts are matched role by role.
   * Pass 2, anywhere: a target structure still missing is complete if an unused input node (or a run of input
   *   items, for a group) has its key, wherever it was typed: building the pieces first and the frame later works.
   * Pass 3, bottom up: a begun structure whose parts are all complete is complete; a group whose items are all
   *   complete is complete.
   * Result per target node: 2 complete, 1 begun, 0 missing. Per input node: the target node it stands for, or -1.
   */
  function headKey(B, id, key){
    const n = B.N[id];
    if (n.k === 'cmd') return 'c:' + canonCmd(n.name);
    if (n.k === 'env') return 'e:' + n.name.replace(/\*$/, '');
    if (n.k === 'lr') return 'l';
    if (n.k === 'scr') return 's:' + key(B, n.kids[0]);
    if (n.k === 'grp' || n.k === 'seq' || n.k === 'opt') return 'g';
    return 'x:' + key(B, id);
  }
  function lcs(a, b){
    const n = a.length, m = b.length;
    if (!n || !m) return [];
    if (n * m > 250000){ const out = []; let j = 0; for (let i = 0; i < n && j < m; i++){ const k = b.indexOf(a[i], j); if (k >= 0){ out.push([i, k]); j = k + 1 } } return out }
    const L = Array.from({length: n + 1}, () => new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = []; let i = 0, j = 0;
    while (i < n && j < m){ if (a[i] === b[j]){ out.push([i, j]); i++; j++ } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++ }
    return out;
  }
  function match(T, I, key0){
    // an unclosed group is never equal to a closed one, whatever it holds
    const key = (B, id, str) => key0(B, id, str) + (id != null && B.N[id].open ? '\u2026' : '');
    const tS = new Uint8Array(T.N.length), tTo = new Int32Array(T.N.length).fill(-1), iTo = new Int32Array(I.N.length).fill(-1), iUsed = new Uint8Array(I.N.length);
    const sub = (B, id, f) => { f(id); for (const k of B.N[id].kids) sub(B, k, f) };
    function done(t, i){ sub(T, t, x => { tS[x] = 2 }); tTo[t] = i; sub(I, i, x => { iUsed[x] = 1 }); iTo[i] = t }
    const slotKids = (B, id) => { const n = B.N[id]; return n.k === 'grp' || n.k === 'seq' || n.k === 'opt' || n.k === 'lr' || n.k === 'env' ? n.kids : [id] };
    function items(tk, ik){
      const a = tk.map(x => key(T, x)), b = ik.map(x => key(I, x));
      const P = lcs(a, b);
      for (const [x, y] of P) done(tk[x], ik[y]);
      // same-head pairing between anchors
      let pi = 0, jLo = 0;
      for (let x = 0; x < tk.length; x++){
        while (pi < P.length && P[pi][0] < x){ jLo = P[pi][1] + 1; pi++ }
        if (pi < P.length && P[pi][0] === x) continue;
        const jHi = pi < P.length ? P[pi][1] : ik.length, h = headKey(T, tk[x], key);
        if (h === 'g' && T.N[tk[x]].k !== 'grp') continue;
        for (let y = jLo; y < jHi; y++){
          const iy = ik[y]; if (iUsed[iy] || iTo[iy] >= 0) continue;
          if (headKey(I, iy, key) === h){ pair(tk[x], iy); jLo = y + 1; break }
        }
      }
    }
    function pair(t, i){
      const tn = T.N[t], inn = I.N[i];
      tS[t] = Math.max(tS[t], 1); tTo[t] = i; iTo[i] = t;
      if (tn.k === 'cmd' || tn.k === 'scr'){
        // parts pair by role (a command's arguments in order, a script by sub/sup)
        const used = new Set();
        for (const tk of tn.kids){
          const r = T.N[tk].role; let ik = -1;
          for (const c of inn.kids){ if (!used.has(c) && I.N[c].role === r){ ik = c; break } }
          if (ik < 0) continue; used.add(ik);
          if (key(T, tk) === key(I, ik)) done(tk, ik);
          else { tS[tk] = Math.max(tS[tk], 1); tTo[tk] = ik; iTo[ik] = tk; items(slotKids(T, tk), slotKids(I, ik)) }
        }
      } else items(slotKids(T, t), slotKids(I, i));
    }
    if (key(T, T.root) === key(I, I.root) && I.src.trim()) done(T.root, I.root);
    else items(T.N[T.root].kids, I.N[I.root].kids);
    // pass 2: anywhere
    const free = [];
    for (const n of I.N) if (!iUsed[n.id] && iTo[n.id] < 0 && n.k !== 'sep' && n.k !== 'seq') free.push(n.id);
    const freeBy = new Map();
    for (const i of free){ const k = key(I, i); if (!freeBy.has(k)) freeBy.set(k, []); freeBy.get(k).push(i) }
    const runs = new Map();   // runs of free input items inside one list, by key (for target groups of several items)
    for (const n of I.N){
      if (!(n.k === 'grp' || n.k === 'seq' || n.k === 'lr' || n.k === 'env' || n.k === 'opt')) continue;
      const ks = n.kids;
      for (let a = 0; a < ks.length; a++) for (let b = a + 1; b < Math.min(ks.length, a + 24); b++){
        if (iUsed[ks[b]] || iTo[ks[b]] >= 0 || iUsed[ks[a]] || iTo[ks[a]] >= 0) break;
        const k = key(I, null, I.src.slice(I.N[ks[a]].s, I.N[ks[b]].e));
        if (!runs.has(k)) runs.set(k, [ks.slice(a, b + 1)]); else runs.get(k).push(ks.slice(a, b + 1));
      }
    }
    (function walk(t){
      if (tS[t] === 2) return;
      const n = T.N[t];
      if (tS[t] === 0 && n.k !== 'sep' && n.k !== 'seq'){
        const k = key(T, t), c = (freeBy.get(k) || []).find(i => !iUsed[i] && iTo[i] < 0);
        if (c != null){ done(t, c); return }
        if ((n.k === 'grp' || n.k === 'opt') && n.kids.length > 1){
          const r = (runs.get(k) || []).find(run => run.every(i => !iUsed[i] && iTo[i] < 0));
          if (r){ sub(T, t, x => { tS[x] = 2 }); r.forEach(i => sub(I, i, x => { iUsed[x] = 1 })); tTo[t] = r[0]; return }
        }
        // the same structure begun somewhere else in the input (typed out of order): pair it and match its parts
        if (n.k === 'cmd' || n.k === 'scr' || n.k === 'lr' || n.k === 'env'){
          const h = headKey(T, t, key), c2 = free.find(i => !iUsed[i] && iTo[i] < 0 && headKey(I, i, key) === h);
          if (c2 != null){ pair(t, c2); if (tS[t] === 2) return }
        }
      }
      for (const k of n.kids) walk(k);
    })(T.root);
    // pass 3: bottom up
    (function up(t){
      const n = T.N[t];
      for (const k of n.kids) up(k);
      if (tS[t] === 2 || !n.kids.length) return;
      const all = n.kids.every(k => tS[k] === 2 || T.N[k].k === 'sep');
      if (!all) return;
      // a group is complete only by its own key (pass 1 or 2): parts typed in another order do not complete it
      if (n.k === 'grp' || n.k === 'seq' || n.k === 'opt') return;
      if (tS[t] === 1){
        const i = tTo[t];
        // a begun structure is complete when every part is; delimiters of \left … \right must match too
        if (n.k === 'lr'){ if (i >= 0 && !I.N[i].open && delims(T, t) === delims(I, i)) tS[t] = 2 }
        else if (n.k === 'scr'){ if (i >= 0 && I.N[i].primes === n.primes && I.N[i].kids.length === n.kids.length) tS[t] = 2 }
        else if (n.k === 'env'){ if (i >= 0 && !I.N[i].open) tS[t] = 2 }
        else if (i >= 0 && I.N[i].kids.length === n.kids.length) tS[t] = 2;
      }
    })(T.root);
    return {tS, tTo, iTo, iUsed};
  }
  const delims = (B, id) => { const n = B.N[id]; return (n.ld ? B.src.slice(n.ld[0], n.ld[1]) : '').replace(/\\left|\s/g, '') + '|' + B.src.slice(n.rhead, n.e).replace(/\\right|\s/g, '') };

  // the parts of a target structure that are not complete yet, with what is wrong with each
  function missing(T, I, M, t){
    const n = T.N[t], out = [];
    const i = M.tTo[t];
    if (n.k === 'cmd' || n.k === 'scr'){
      for (const k of n.kids){
        if (M.tS[k] === 2) continue;
        const role = T.N[k].role, ik = M.tTo[k];
        if (n.k === 'scr' && role === 'base') { out.push({role, id: k, why: ik >= 0 ? 'differs' : 'missing'}); continue }
        if (ik < 0) out.push({role, id: k, why: i >= 0 ? 'missing' : 'missing'});
        else {
          const some = T.N[k].kids.some(x => M.tS[x] === 2);
          out.push({role, id: k, why: I.N[ik].open ? 'unclosed' : !frag(I, ik).trim() ? 'empty' : some ? 'incomplete' : 'differs'});
        }
      }
      if (n.k === 'scr' && i >= 0 && I.N[i].primes !== n.primes) out.push({role: 'primes', id: t, why: 'differs'});
    } else if (n.k === 'lr' || n.k === 'env' || n.k === 'grp' || n.k === 'opt' || n.k === 'seq'){
      // an unfinished \left … has no right delimiter yet: only the left one can differ
      if (n.k === 'lr' && i >= 0 && (I.N[i].open ? delims(T, t).split('|')[0] !== delims(I, i).split('|')[0] : delims(T, t) !== delims(I, i))) out.push({role: 'delimiters', id: t, why: 'differs'});
      if (n.k === 'lr' && i >= 0 && I.N[i].open) out.push({role: '\\right', id: t, why: 'missing'});
      if (n.k === 'env' && i >= 0 && I.N[i].open) out.push({role: '\\end', id: t, why: 'missing'});
      const left = n.kids.filter(k => M.tS[k] !== 2 && T.N[k].k !== 'sep');
      if (left.length) out.push({role: n.k === 'env' ? 'entries' : 'contents', id: left[0], why: i >= 0 && !frag(I, i).trim() ? 'empty' : 'incomplete', n: left.length});
    }
    return out;
  }

  const api = {build, frag, inner, ancestors, tokenAt, ownerOfToken, drawable, match, missing, headKey, family, canonCmd, kindName, rolesOf, FAMILIES, CMD_ALIAS, version: 'struct-1'};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TexStruct = api;
})(typeof window !== 'undefined' ? window : globalThis);
