/* \LaTeX\text{type} — learn-mode micro-exercises (micro-1).
 *
 * A guided exercise is split into chunks: the structures of the expression (a fraction, scripts, a root, a
 * \left…\right group, an environment, a command symbol the player has not learned). Each chunk is highlighted in
 * the drawing in turn and gets one or two micro-exercises chosen from what the player has shown so far:
 *   identify   which command draws this piece? (multiple choice; only the first time a command is met)
 *   predict    which drawing does this LaTeX give? (multiple choice; at most one per expression, early only)
 *   complete   the piece's source with one argument (or script, or delimited contents) left empty: fill it in
 *   repair     a wrong version of the piece's source (a missing brace, a misspelled command, swapped arguments,
 *              a script without braces …), with what it draws: fix it
 *   build      type the piece from the drawing alone
 *   combine    type a piece made of pieces already built (they stay visible in the assembled line)
 * The rest of the expression (letters, digits, operators, symbols the player knows) is given. As chunks are done
 * the expression is assembled in the line under the drawing and inked in the drawing.
 * Evidence (tutor.js): identify and predict are recognition (never evidence of knowing how to write a skill);
 * complete and repair are assisted completion; build and combine are recall. A hint makes the skills it touched
 * assisted; showing the answer is a failure. All functions are pure; rendering is passed in (render(src) -> html or null).
 */
(function (root) {
  'use strict';
  const S = root.TexStruct || (typeof require !== 'undefined' ? require('./struct.js') : null);
  const VERSION = 'micro-1';
  const STRUCT = n => n.k === 'scr' || n.k === 'lr' || n.k === 'env' || (n.k === 'cmd' && n.kids.length > 0);
  const cmdLeaf = (B, n) => n.k === 'leaf' ? (/^\\([a-zA-Z]+)\*?$/.exec(B.src.slice(n.s, n.e).trim()) || [])[1] || null : null;
  const headCmd = (B, n) => n.k === 'cmd' ? n.name : n.k === 'leaf' ? cmdLeaf(B, n) : n.k === 'scr' && n.base && /^(sum|prod|coprod|int|iint|iiint|oint|bigcup|bigcap|bigoplus|bigotimes|bigvee|bigwedge|lim|limsup|liminf|sup|inf|max|min)$/.test(n.base) ? n.base : null;
  const within = (B, a, c) => B.N[a].s >= B.N[c].s && B.N[a].e <= B.N[c].e;

  /* chunks(B, K, levelOf, focus): K = Tutor.skillsOf(B); levelOf(skillIds) -> {L, fresh}. Returns the chunks in the
   * order they are practised (inner pieces before the piece around them), at most MAX of them. */
  const MAX = 5;
  function chunks(B, K, levelOf, focus){
    const skillsAt = new Map(); for (const [id, ns] of K) for (const n of ns){ if (!skillsAt.has(n)) skillsAt.set(n, []); skillsAt.get(n).push(id) }
    const cand = [];
    const visit = (id, depth) => {
      const n = B.N[id];
      if (n.k === 'leaf'){
        const c = cmdLeaf(B, n), sk = skillsAt.get(id) || [];
        if (c && sk.length && levelOf(sk).L < .6 && S.drawable(B, id)) cand.push({node: id, depth});
        return;
      }
      if (STRUCT(n) && S.drawable(B, id)){
        // a long structure is taught inside out: its inner structures first, then the structure around them
        if (depth < 2 && (n.e - n.s) > 24) for (const k of n.kids) visit(k, depth + 1);
        cand.push({node: id, depth});
        return;
      }
      for (const k of n.kids) visit(k, depth);
    };
    visit(B.root, 0);
    // what each chunk teaches: the skills on its own nodes (inner chunks keep theirs)
    for (const c of cand){
      const inner = cand.filter(o => o !== c && within(B, o.node, c.node)).map(o => o.node);
      c.inner = inner;
      c.skills = [...new Set([...K].filter(([, ns]) => ns.some(n => within(B, n, c.node) && !inner.some(i => within(B, n, i)))).map(([id]) => id))];
      c.focus = c.skills.includes(focus);
      c.lv = levelOf(c.skills);
    }
    let use = cand.filter(c => c.skills.length);
    if (use.length > MAX){
      const keep = new Set(use.slice().sort((a, b) => (b.focus - a.focus) || (a.lv.L - b.lv.L)).slice(0, MAX));
      use = use.filter(c => keep.has(c));
      for (const c of use) c.inner = c.inner.filter(i => use.some(o => o.node === i));
    }
    return use.map(c => ({node: c.node, s: B.N[c.node].s, e: B.N[c.node].e, src: B.src.slice(B.N[c.node].s, B.N[c.node].e), skills: c.skills, inner: c.inner, focus: c.focus, L: c.lv.L, fresh: c.lv.fresh, head: headCmd(B, B.N[c.node])}));
  }

  // ---------------------------------------------------------------- variants of a chunk's source
  const SIMILAR = {sum: 'prod coprod bigcup', prod: 'sum coprod bigcap', int: 'oint sum iint', mathbb: 'mathcal mathbf mathfrak', mathcal: 'mathscr mathbb mathfrak', mathfrak: 'mathcal mathbb mathscr',
    mathbf: 'mathbb boldsymbol mathrm', mathrm: 'mathit text mathsf', hat: 'tilde bar widehat', tilde: 'hat bar widetilde', bar: 'overline hat vec', overline: 'underline bar widehat', vec: 'hat overrightarrow bar',
    frac: 'binom dfrac sqrt', binom: 'frac choose tbinom', sqrt: 'surd frac root', leq: 'geq le lesssim', geq: 'leq gtrsim ge', alpha: 'propto a aleph', epsilon: 'varepsilon in eta', varepsilon: 'epsilon in eta', phi: 'varphi psi Phi', varphi: 'phi psi Phi',
    infty: 'propto alpha infin', partial: 'delta nabla d', nabla: 'Delta partial triangle', otimes: 'oplus times bigotimes', oplus: 'otimes bigoplus pm', subset: 'subseteq in supset', subseteq: 'subset sqsubseteq in', in: 'ni subset epsilon',
    to: 'rightarrow mapsto Rightarrow', mapsto: 'to rightarrow longmapsto', langle: 'lvert left( lbrack', cdot: 'times circ bullet', times: 'cdot otimes ast', lim: 'limsup sup max', sup: 'max lim inf', operatorname: 'mathrm text mathit', text: 'mathrm textit operatorname'};
  // commands to offer beside the right one: look-alikes first, then the same family; all must draw and differ
  function identifyOptions(cmd, render, rnd = Math.random, n = 3){
    const cc = S.canonCmd(cmd), fam = S.family(cc), out = [];
    const pool = [...(SIMILAR[cc] || '').split(' '), ...(S.FAMILIES[fam] || '').split(' ').sort(() => rnd() - .5)].filter(Boolean);
    const seen = new Set([cc]);
    for (const c of pool){
      if (out.length >= n - 1) break;
      if (!/^[a-zA-Z]+$/.test(c) || seen.has(S.canonCmd(c))) continue;
      const probe = c === 'left' || c === 'right' ? null : render(`\\${c}${/^(frac|binom|dfrac|tbinom|overset|underset|stackrel)$/.test(c) ? '{a}{b}' : /^(math|text|operatorname|hat|tilde|bar|vec|widehat|widetilde|overline|underline|sqrt|boldsymbol)/.test(c) ? '{x}' : ''}`);
      if (!probe) continue;
      seen.add(S.canonCmd(c)); out.push(c);
    }
    if (out.length < 1) return null;
    const opts = [cmd, ...out].sort(() => rnd() - .5);
    return {opts: opts.map(c => '\\' + c), answer: opts.indexOf(cmd)};
  }
  // wrong versions of a piece's source; each one draws differently (or not at all), and says what is wrong
  function variants(src){
    const B = S.build(src), n = B.N[B.N[B.root].kids.length === 1 ? B.N[B.root].kids[0] : B.root], out = [];
    const put = (s, kind, why) => { if (s !== src && !out.some(o => o.src === s)) out.push({src: s, kind, why}) };
    if (n.k === 'cmd'){
      const args = n.kids.filter(k => B.N[k].k === 'grp' && src[B.N[k].s] === '{');
      if (args.length >= 2){ const [a, b] = args.map(k => B.N[k]); if (src.slice(a.s, a.e) !== src.slice(b.s, b.e)) put(src.slice(0, a.s) + src.slice(b.s, b.e) + src.slice(a.e, b.s) + src.slice(a.s, a.e) + src.slice(b.e), 'swap', 'the arguments are in the wrong order') }
      if (n.name.length > 2){ const k = 1 + Math.floor(n.name.length / 2); put(src.replace('\\' + n.name, '\\' + n.name.slice(0, k) + n.name.slice(k + 1)), 'spell', `the command is misspelled (\\${n.name})`) }
      if (args.length){ const last = B.N[args[args.length - 1]]; if (!last.open) put(src.slice(0, last.e - 1) + src.slice(last.e), 'brace', 'a closing brace } is missing') }
      const sim = (SIMILAR[S.canonCmd(n.name)] || '').split(' ')[0];
      if (sim && args.length) put(src.replace('\\' + n.name, '\\' + sim), 'command', `this is \\${sim}, not \\${n.name}`);
    }
    if (n.k === 'scr'){
      for (const k of n.kids.slice(1)){
        const c = B.N[k], j = (() => { let i = c.s - 1; while (i > 0 && /\s/.test(src[i])) i--; return i })();
        if (src[j] === '_' || src[j] === '^') put(src.slice(0, j) + (src[j] === '_' ? '^' : '_') + src.slice(j + 1), 'role', src[j] === '_' ? 'this is a subscript (_), not a superscript' : 'this is a superscript (^), not a subscript');
        if (c.k === 'grp' && src[c.s] === '{' && !c.open && c.kids.length > 1) put(src.slice(0, c.s) + src.slice(c.s + 1, c.e - 1) + src.slice(c.e), 'scope', 'a script of several symbols needs braces');
      }
    }
    if (n.k === 'leaf'){ const c = cmdLeaf(B, n); if (c) put(src.replace('\\' + c, c), 'backslash', 'a command starts with a backslash \\'); }
    if (n.k === 'lr'){ const m = /\\right\s*(\\[a-zA-Z]+|\\.|.)\s*$/.exec(src); if (m) put(src.slice(0, m.index), 'right', '\\left needs a matching \\right') }
    if (n.k === 'env'){ const m = /\\end\{[^}]*\}\s*$/.exec(src); if (m) put(src.slice(0, m.index), 'end', `the environment needs \\end{${n.name}}`) }
    return out;
  }
  // predict: the right drawing and up to two wrong ones (from variants that draw, and draw differently)
  function predictOptions(src, render, rnd = Math.random){
    const right = render(src); if (!right) return null;
    const seen = new Set([right]), opts = [{src, html: right}];
    for (const v of variants(src).sort(() => rnd() - .5)){
      if (opts.length >= 3) break;
      const h = render(v.src); if (!h || seen.has(h)) continue;
      seen.add(h); opts.push({src: v.src, html: h});
    }
    if (opts.length < 2) return null;
    const o = opts.sort(() => rnd() - .5);
    return {opts: o, answer: o.findIndex(x => x.src === src)};
  }
  function repairOf(src, render, rnd = Math.random){
    const right = render(src);
    const vs = variants(src).filter(v => render(v.src) !== right);
    if (!vs.length) return null;
    return vs[Math.floor(rnd() * vs.length)];
  }
  // complete: one argument, script or delimited content left empty, caret inside it
  function blankOf(src){
    const B = S.build(src), top = B.N[B.root].kids.length === 1 ? B.N[B.N[B.root].kids[0]] : null;
    if (!top) return null;
    let kids = [];
    if (top.k === 'cmd') kids = top.kids.filter(k => (B.N[k].k === 'grp' || B.N[k].k === 'opt') && !B.N[k].textual);
    else if (top.k === 'scr') kids = top.kids.slice(1);
    else if (top.k === 'lr' || top.k === 'env') kids = top.kids.filter(k => B.N[k].k === 'seq' || B.N[k].k === 'grp');
    kids = kids.filter(k => { const [a, b] = S.inner(B, k); return b > a });
    if (!kids.length) return null;
    // the part with the most to type, so the blank asks for something
    const k = kids.slice().sort((x, y) => (S.inner(B, y)[1] - S.inner(B, y)[0]) - (S.inner(B, x)[1] - S.inner(B, x)[0]))[0], n = B.N[k];
    let [a, b] = S.inner(B, k), pre;
    if (top.k === 'scr' && src[n.s] !== '{'){ pre = src.slice(0, n.s) + '{}' + src.slice(n.e); a = n.s + 1 }   // x_k -> x_{}
    else pre = src.slice(0, a) + src.slice(b);
    return {pre, caret: a, role: n.role || 'contents', answer: src.slice(...S.inner(B, k))};
  }

  /* steps(chunk, opts): the micro-exercises for one chunk, by what the player has shown on its skills.
   * opts: {render, rnd, mcLeft (multiple-choice budget left in this expression), combine (inner pieces done)} */
  function steps(c, o){
    const rnd = o.rnd || Math.random, L = c.L, out = [];
    const id = c.head && o.mcLeft > 0 && c.fresh ? identifyOptions(c.head, o.render, rnd) : null;
    const blank = blankOf(c.src);
    if (c.inner.length && L >= .2){ out.push({type: 'combine'}); return out }
    if (L < .2){
      if (id) out.push({type: 'identify', ...id});
      else if (o.mcLeft > 0 && c.fresh){ const p = predictOptions(c.src, o.render, rnd); if (p) out.push({type: 'predict', ...p}) }
      out.push(blank ? {type: 'complete', ...blank} : {type: 'build'});
      return out;
    }
    if (L < .45){
      if (o.mcLeft > 0 && rnd() < .25){ const p = predictOptions(c.src, o.render, rnd); if (p) out.push({type: 'predict', ...p}) }
      out.push(blank ? {type: 'complete', ...blank} : {type: 'build'});
      return out;
    }
    if (L < .7 && rnd() < .5){ const r = repairOf(c.src, o.render, rnd); if (r){ out.push({type: 'repair', bad: r.src, why: r.why, kind: r.kind}); return out } }
    out.push({type: c.inner.length ? 'combine' : 'build'});
    return out;
  }
  const EVIDENCE = {identify: 'recognize', predict: 'recognize', complete: 'assisted', repair: 'assisted', build: 'recall', combine: 'recall'};
  const MC = t => t === 'identify' || t === 'predict' || t === 'choice';

  /* the assembled line: the target source with given and finished parts shown, and every unfinished chunk part
   * collapsed to one box. Returns [{t, cls}] runs; cls: given | done | cur | todo */
  function assembled(src, ch, doneSet, curIdx){
    const own = new Int16Array(src.length).fill(-1);
    ch.forEach((c, i) => { for (let k = c.s; k < c.e; k++) if (own[k] < 0 || (ch[own[k]].s <= c.s && ch[own[k]].e >= c.e)) own[k] = i });
    const runs = [];
    for (let k = 0; k < src.length; k++){
      const i = own[k], cls = i < 0 ? 'given' : doneSet.has(i) ? 'done' : i === curIdx ? 'cur' : 'todo';
      const hidden = cls === 'cur' || cls === 'todo';
      const last = runs[runs.length - 1];
      if (last && last.cls === cls && (!hidden || last.i === i || cls === 'todo')){ if (!hidden) last.t += src[k]; continue }
      runs.push({t: hidden ? '' : src[k], cls, i});
    }
    return runs;
  }

  const api = {VERSION, chunks, identifyOptions, variants, predictOptions, repairOf, blankOf, steps, EVIDENCE, MC, assembled, MAX, SIMILAR};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Micro = api;
})(typeof window !== 'undefined' ? window : globalThis);
