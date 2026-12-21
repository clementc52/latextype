/* \LaTeX\text{type} — TikZ structure adapter (tikz-struct-1).
 *
 * A tolerant reader for the part of TikZ the introductory lessons teach. It is NOT a TeX interpreter: macros, \foreach,
 * \pgfmathsetmacro, styles defined with \tikzset and most path operations (arc, controls, plot, to[bend], edge …) are
 * reported as `unknown`, and validation then says it cannot confirm the answer instead of guessing.
 *
 * parse(src) -> {ok, picture: {s, e, opts}, stmts: [...], unknown: [{what, s, e}], errors: [{msg, s, e}], used: Set}
 *   stmt = {cmd: 'draw' | 'fill' | 'filldraw' | 'path' | 'node' | 'coordinate', s, e, opts, ops: [...], nodes: [...]}
 *   op   = {k: 'move' | 'line' | 'hv' | 'vh' | 'cycle' | 'circle' | 'ellipse' | 'rect' | 'grid' | 'node', s, e, at?, rel?, r?, rx?, ry?}
 * geometry(P) -> normalized drawing in centimetres: {segs, circles, ellipses, fills, arrows, nodes, grids}
 *   segs are merged when collinear and touching (one long line = the same line drawn in pieces); every element has
 *   its style (stroke colour, dash, width class, fill colour).
 * compare(target, answer, tol) -> {missing: [...], extra: [...], style: [...]} with readable descriptions.
 */
(function (root) {
  'use strict';
  const VERSION = 'tikz-struct-1';
  const UNIT = {cm: 1, mm: .1, pt: 1 / 28.45274, in: 2.54, bp: 2.54 / 72, em: .35, ex: .15};
  const WIDTH = {'ultra thin': .1, 'very thin': .2, thin: .4, semithick: .6, thick: .8, 'very thick': 1.2, 'ultra thick': 1.6};
  const DASH = {dashed: 'dashed', 'densely dashed': 'dashed', 'loosely dashed': 'dashed', dotted: 'dotted', 'densely dotted': 'dotted', 'loosely dotted': 'dotted', 'dash dot': 'dash dot', 'dash dot dot': 'dash dot', solid: null};
  const COLORS = new Set(['red', 'green', 'blue', 'cyan', 'magenta', 'yellow', 'black', 'gray', 'grey', 'white', 'darkgray', 'lightgray', 'brown', 'lime', 'olive', 'orange', 'pink', 'purple', 'teal', 'violet']);
  const PLACE = {above: 'above', below: 'below', left: 'left', right: 'right', 'above left': 'above left', 'above right': 'above right', 'below left': 'below left', 'below right': 'below right'};
  const ANCHOR = {south: 'above', north: 'below', east: 'left', west: 'right', 'south east': 'above left', 'south west': 'above right', 'north east': 'below left', 'north west': 'below right', center: null};
  const r3 = x => Math.round(x * 1000) / 1000;

  // ---------------------------------------------------------------- small safe arithmetic (numbers, + - * / ( ), units)
  function num(t){
    t = String(t).trim(); if (!t) return null;
    const m = /^(.*?)(cm|mm|pt|in|bp|em|ex)?$/.exec(t), unit = m[2] ? UNIT[m[2]] : 1, ex = m[1];
    if (!/^[\d.+\-*/()\s]+$/.test(ex)) return null;
    let i = 0; const s = ex.replace(/\s+/g, '');
    const peek = () => s[i], take = () => s[i++];
    function factor(){ if (peek() === '-'){ take(); const v = factor(); return v == null ? null : -v } if (peek() === '+'){ take(); return factor() }
      if (peek() === '('){ take(); const v = expr(); if (take() !== ')') return null; return v }
      const m2 = /^\d*\.?\d+|^\d+\./.exec(s.slice(i)); if (!m2) return null; i += m2[0].length; return parseFloat(m2[0]) }
    function term(){ let v = factor(); while (v != null && (peek() === '*' || peek() === '/')){ const o = take(), w = factor(); if (w == null) return null; v = o === '*' ? v * w : (w === 0 ? null : v / w) } return v }
    function expr(){ let v = term(); while (v != null && (peek() === '+' || peek() === '-')){ const o = take(), w = term(); if (w == null) return null; v = o === '+' ? v + w : v - w } return v }
    const v = expr(); return v == null || i !== s.length || !isFinite(v) ? null : v * unit;
  }

  // ---------------------------------------------------------------- options  [a, b=c, -{Stealth}, red!50]
  function splitTop(s, sep = ','){ const out = []; let d = 0, cur = ''; for (const ch of s){ if (ch === '{' || ch === '(' || ch === '[') d++; else if (ch === '}' || ch === ')' || ch === ']') d--; if (ch === sep && d === 0){ out.push(cur); cur = '' } else cur += ch } out.push(cur); return out.map(x => x.trim()).filter(Boolean) }
  const isColor = v => { v = v.trim(); if (COLORS.has(v)) return true; return /^[a-z]+(!\d{1,3}(![a-z]+)?)+$/.test(v) && COLORS.has(v.split('!')[0]) };
  const ARROW_TIP = /^(>|<|\||>>|<<|latex|Latex|stealth|Stealth|\{[^}]*\}|[A-Z][A-Za-z]*(\[[^\]]*\])?|to|To|Triangle|Circle)?$/;
  function arrowOf(k){
    if (/=/.test(k) || / /.test(k.replace(/\{[^}]*\}/g, '').replace(/\[[^\]]*\]/g, ''))) return null;
    const i = k.indexOf('-'); if (i < 0 || k.indexOf('-', i + 1) >= 0 && !/\{/.test(k)) return null;
    const a = k.slice(0, i).trim(), b = k.slice(i + 1).trim();
    if (!ARROW_TIP.test(a) || !ARROW_TIP.test(b)) return null;
    return {start: !!a && a !== '|', end: !!b && b !== '|'};
  }
  function opts(raw){
    const o = {raw: raw || '', keys: {}, flags: [], unknown: []};
    if (!raw) return o;
    for (const part of splitTop(raw)){
      const eq = part.indexOf('='), k = (eq < 0 ? part : part.slice(0, eq)).trim(), v = eq < 0 ? null : part.slice(eq + 1).trim();
      if (v == null){
        const ar = arrowOf(k);
        if (ar){ o.arrow = ar; continue }
        if (isColor(k)){ o.color = k; continue }
        if (k in WIDTH){ o.width = WIDTH[k]; continue }
        if (k in DASH){ o.dash = DASH[k]; continue }
        if (k in PLACE){ o.place = PLACE[k]; continue }
        if (/^(draw|fill|circle|rectangle|ellipse|midway|near start|near end|at start|at end|sloped|rounded corners|sharp corners|thin|help lines)$/.test(k)){ o.flags.push(k); if (k === 'help lines'){ o.color = o.color || 'gray'; o.width = .2 } continue }
        o.unknown.push(k); continue;
      }
      if (k === 'draw'){ o.flags.push('draw'); if (isColor(v)) o.draw = v; continue }
      if (k === 'fill'){ o.flags.push('fill'); if (isColor(v)) o.fill = v; continue }
      if (k === 'color' && isColor(v)){ o.color = v; continue }
      if (k === 'line width'){ const n = num(v); if (n != null) o.width = r3(n * 28.45274); continue }
      if (k === 'radius' || k === 'x radius' || k === 'y radius' || k === 'step' || k === 'minimum size' || k === 'inner sep'){ const n = num(v); if (n != null) o.keys[k] = n; continue }
      if (k === 'anchor' && v in ANCHOR){ o.place = ANCHOR[v]; continue }
      if (/^(above|below|left|right)( (left|right))?$/.test(k)){ o.place = k; o.keys.placeDist = num(v); continue }
      o.keys[k] = v; o.unknown.push(k + '=' + v);
    }
    return o;
  }

  // ---------------------------------------------------------------- reader
  const CMDS = {draw: 1, fill: 1, filldraw: 1, path: 1, node: 1, coordinate: 1, shade: 0, shadedraw: 0, clip: 0, foreach: 0, pic: 0, matrix: 0};
  function parse(src){
    src = String(src || '');
    const P = {ok: false, src, picture: null, stmts: [], unknown: [], errors: [], used: new Set(), names: new Map()};
    const b = /\\begin\s*\{tikzpicture\}/.exec(src), e = /\\end\s*\{tikzpicture\}/.exec(src);
    if (!b){ P.errors.push({msg: 'no \\begin{tikzpicture}', s: 0, e: 0}); return P }
    if (!e || e.index < b.index){ P.errors.push({msg: 'no \\end{tikzpicture}', s: src.length, e: src.length}); P.incomplete = true }
    if (src.slice(0, b.index).trim()) P.unknown.push({what: 'text before \\begin{tikzpicture}', s: 0, e: b.index});
    if (e && src.slice(e.index + e[0].length).trim()) P.unknown.push({what: 'text after \\end{tikzpicture}', s: e.index + e[0].length, e: src.length});
    let i = b.index + b[0].length; const end = e && e.index > b.index ? e.index : src.length;
    P.picture = {s: b.index, e: e ? e.index + e[0].length : src.length, opts: opts('')};
    const ws = () => { for (;;){ while (i < end && /\s/.test(src[i])) i++; if (src[i] === '%'){ while (i < end && src[i] !== '\n') i++; continue } break } };
    // balanced group starting at src[i] === open
    function group(open, close){ if (src[i] !== open) return null; let d = 0, j = i; for (; j < end; j++){ if (src[j] === '\\'){ j++; continue } if (src[j] === open) d++; else if (src[j] === close){ d--; if (!d) break } } if (d) return null; const g = {s: i, e: j + 1, in: src.slice(i + 1, j)}; i = j + 1; return g }
    ws(); if (src[i] === '['){ const g = group('[', ']'); if (g) P.picture.opts = opts(g.in); else { P.errors.push({msg: 'unclosed [ ] after \\begin{tikzpicture}', s: i, e: end}); P.incomplete = true; return P } }
    while (true){
      ws(); if (i >= end) break;
      const s0 = i;
      const m = /^\\([a-zA-Z]+)/.exec(src.slice(i, end));
      if (!m){ // stray text: skip to the next ';' or command
        const nx = src.slice(i, end).search(/;|\\[a-zA-Z]/); const j = nx < 0 ? end : i + Math.max(1, nx + (src[i + nx] === ';' ? 1 : 0));
        P.unknown.push({what: 'text outside a command: ' + src.slice(i, j).trim().slice(0, 30), s: i, e: j}); i = j; continue }
      const cmd = m[1]; i += m[0].length;
      // statement end: the next ';' at depth 0
      let d = 0, j = i; for (; j < end; j++){ const ch = src[j]; if (ch === '\\'){ j++; continue } if ('{[('.includes(ch)) d++; else if ('}])'.includes(ch)) d--; else if (ch === ';' && d <= 0) break }
      const stEnd = j;
      if (!(cmd in CMDS) || !CMDS[cmd]){
        P.unknown.push({what: '\\' + cmd, s: s0, e: Math.min(end, stEnd + 1)}); P.used.add('\\' + cmd); i = Math.min(end, stEnd + 1);
        if (stEnd >= end) { P.errors.push({msg: `missing ; after \\${cmd}`, s: s0, e: end}); P.incomplete = true }
        continue }
      P.used.add('\\' + cmd);
      const st = {cmd, s: s0, e: stEnd + 1, opts: opts(''), ops: [], nodes: [], unknown: []};
      P.stmts.push(st);
      if (stEnd >= end){ P.errors.push({msg: `missing ; at the end of \\${cmd}`, s: s0, e: end}); P.incomplete = true; st.e = end }
      const stop = stEnd;
      const lws = () => { while (i < stop && /\s/.test(src[i])) i++ };
      lws(); if (src[i] === '['){ const g = group('[', ']'); if (!g){ P.errors.push({msg: 'unclosed [', s: i, e: stop}); P.incomplete = true; i = stop + 1; continue } st.opts = opts(g.in) }
      const coord = () => {             // (x,y) (a:r) (name) (name.anchor), with ++ / + before it
        lws(); const c0 = i; let rel = null;
        if (src.startsWith('++', i)){ rel = '++'; i += 2 } else if (src[i] === '+'){ rel = '+'; i += 1 }
        lws(); if (src[i] !== '(') { i = c0; return null }
        const g = group('(', ')'); if (!g){ P.errors.push({msg: 'unclosed (', s: c0, e: stop}); P.incomplete = true; i = stop; return null }
        const t = g.in.trim(), parts = splitTop(t);
        let at = null, ref = null;
        if (parts.length === 2 && !/:/.test(t)){ const x = num(parts[0]), y = num(parts[1]); if (x != null && y != null) at = [x, y] }
        else if (/^[^:]+:[^:]+$/.test(t) && !/\./.test(t.split(':')[0].replace(/[\d.\s+\-]/g, ''))){ const [a, r] = t.split(':'), A = num(a), R = num(r); if (A != null && R != null) at = [R * Math.cos(A * Math.PI / 180), R * Math.sin(A * Math.PI / 180)] }
        else if (/^[A-Za-z][\w ]*$/.test(t)) ref = t.trim();
        if (rel) P.used.add(rel);
        if (!at && !ref){ st.unknown.push({what: 'coordinate ' + t.slice(0, 20), s: c0, e: i}); return {s: c0, e: i, rel, bad: true} }
        return {s: c0, e: i, rel, at, ref};
      };
      if (cmd === 'node' || cmd === 'coordinate'){
        // \node[opts] (name) at (x,y) {text};  (any order of name / at / options)
        const nd = {s: s0, opts: st.opts, name: null, at: null, text: cmd === 'node' ? null : ''};
        for (let k = 0; k < 6 && i < stop; k++){
          lws();
          if (src[i] === '[' ){ const g = group('[', ']'); if (g) nd.opts = opts([st.opts.raw, g.in].filter(Boolean).join(',')); continue }
          if (src.startsWith('at', i) && /[\s(]/.test(src[i + 2] || '')){ i += 2; const c = coord(); if (c) nd.at = c; continue }
          if (src[i] === '(' && !nd.name){ const g = group('(', ')'); if (g) nd.name = g.in.trim(); continue }
          if (src[i] === '{' && cmd === 'node'){ const g = group('{', '}'); if (g){ nd.text = g.in; nd.ts = g.s; nd.te = g.e } continue }
          break;
        }
        lws(); if (i < stop) st.unknown.push({what: 'after the node: ' + src.slice(i, stop).trim().slice(0, 30), s: i, e: stop});
        if (cmd === 'node' && nd.text == null){ P.errors.push({msg: 'a node needs its text in braces { }', s: s0, e: stop}); P.incomplete = true }
        nd.e = stop; st.nodes.push(nd); i = stop + 1; continue;
      }
      // path: coordinates and operations
      let pendingNode = null;
      while (i < stop){
        lws(); if (i >= stop) break;
        const o0 = i;
        if (src.startsWith('--', i)){ i += 2; lws(); if (src.startsWith('cycle', i)){ i += 5; st.ops.push({k: 'cycle', s: o0, e: i}); P.used.add('cycle'); continue }
          if (src.startsWith('node', i)){ pendingNode = 'mid' }
          else { const c = coord(); if (!c){ P.errors.push({msg: '-- must be followed by a coordinate', s: o0, e: i}); P.incomplete = true; break } st.ops.push({k: 'line', s: o0, e: c.e, c}); P.used.add('--'); continue } }
        if (src.startsWith('-|', i) || src.startsWith('|-', i)){ const k = src[i] === '-' ? 'hv' : 'vh'; i += 2; const c = coord(); if (!c){ P.incomplete = true; break } st.ops.push({k, s: o0, e: c.e, c}); P.used.add(k === 'hv' ? '-|' : '|-'); continue }
        if (/^to\b/.test(src.slice(i, stop))){ i += 2; lws(); if (src[i] === '['){ const g = group('[', ']'); st.unknown.push({what: 'to[' + (g ? g.in : '') + ']', s: o0, e: i}) } const c = coord(); if (!c){ P.incomplete = true; break } st.ops.push({k: 'line', s: o0, e: c.e, c, via: 'to'}); P.used.add('to'); continue }
        if (/^circle\b/.test(src.slice(i, stop))){ i += 6; lws(); let r = null, rx = null, ry = null;
          if (src[i] === '['){ const g = group('[', ']'); const o = opts(g ? g.in : ''); r = o.keys.radius ?? null; rx = o.keys['x radius'] ?? null; ry = o.keys['y radius'] ?? null }
          else if (src[i] === '('){ const g = group('(', ')'); if (g) r = num(g.in) }
          if (r == null && rx == null){ st.unknown.push({what: 'circle radius', s: o0, e: i}) }
          st.ops.push(rx != null ? {k: 'ellipse', s: o0, e: i, rx, ry: ry ?? rx} : {k: 'circle', s: o0, e: i, r}); P.used.add('circle'); continue }
        if (/^ellipse\b/.test(src.slice(i, stop))){ i += 7; lws(); let rx = null, ry = null;
          if (src[i] === '['){ const g = group('[', ']'); const o = opts(g ? g.in : ''); rx = o.keys['x radius'] ?? null; ry = o.keys['y radius'] ?? null }
          else if (src[i] === '('){ const g = group('(', ')'); const m2 = g && /^(.*)\band\b(.*)$/.exec(g.in); if (m2){ rx = num(m2[1]); ry = num(m2[2]) } }
          if (rx == null || ry == null) st.unknown.push({what: 'ellipse radii', s: o0, e: i});
          st.ops.push({k: 'ellipse', s: o0, e: i, rx, ry}); P.used.add('ellipse'); continue }
        if (/^rectangle\b/.test(src.slice(i, stop))){ i += 9; const c = coord(); if (!c){ P.errors.push({msg: 'rectangle must be followed by the opposite corner', s: o0, e: i}); P.incomplete = true; break } st.ops.push({k: 'rect', s: o0, e: c.e, c}); P.used.add('rectangle'); continue }
        if (/^grid\b/.test(src.slice(i, stop))){ i += 4; lws(); let step = 1; if (src[i] === '['){ const g = group('[', ']'); const o = opts(g ? g.in : ''); if (o.keys.step != null) step = o.keys.step } const c = coord(); if (!c){ P.incomplete = true; break } st.ops.push({k: 'grid', s: o0, e: c.e, c, step}); P.used.add('grid'); continue }
        if (/^node\b/.test(src.slice(i, stop))){ i += 4; const nd = {s: o0, opts: opts(''), name: null, text: null, mid: pendingNode === 'mid'};
          for (let k = 0; k < 4 && i < stop; k++){ lws(); if (src[i] === '['){ const g = group('[', ']'); if (g) nd.opts = opts(g.in); continue } if (src[i] === '(' ){ const g = group('(', ')'); if (g) nd.name = g.in.trim(); continue } if (src[i] === '{'){ const g = group('{', '}'); if (g){ nd.text = g.in; nd.ts = g.s; nd.te = g.e } break } break }
          if (nd.text == null){ P.errors.push({msg: 'a node needs its text in braces { }', s: o0, e: i}); P.incomplete = true }
          nd.e = i; st.ops.push({k: 'node', s: o0, e: i, nd}); P.used.add('node');
          if (pendingNode === 'mid'){ pendingNode = null; const c = coord(); if (!c){ P.incomplete = true; break } st.ops.push({k: 'line', s: o0, e: c.e, c, midNode: nd}); P.used.add('--') }
          continue }
        if (src[i] === '(' || src[i] === '+'){ const c = coord(); if (c){ st.ops.push({k: 'move', s: o0, e: c.e, c}); continue } }
        if (src[i] === '['){ const g = group('[', ']'); st.unknown.push({what: 'options inside a path', s: o0, e: i}); if (!g) break; continue }
        // something this reader does not know (arc, .. controls .., plot, edge, parabola, sin …)
        const wm = /^(\.\.|[a-zA-Z]+|\S)/.exec(src.slice(i, stop)); if (!wm) break; const w = wm[0];
        st.unknown.push({what: w === '..' ? '.. controls ..' : w, s: o0, e: Math.min(stop, i + w.length)}); P.used.add(w);
        i += w.length;
      }
      i = stop + 1;
      for (const u of st.unknown) P.unknown.push(u);
    }
    P.ok = !P.errors.length;
    return P;
  }

  // ---------------------------------------------------------------- geometry (absolute, centimetres)
  function styleOf(st, extra = {}){
    const o = st.opts, drawn = st.cmd === 'draw' || st.cmd === 'filldraw' || o.flags.includes('draw'), filled = st.cmd === 'fill' || st.cmd === 'filldraw' || o.flags.includes('fill');
    const base = o.color || null;
    return {stroke: drawn ? (o.draw || base || 'black') : null, fill: filled ? (o.fill || base || 'black') : null, dash: o.dash || null, width: o.width || .4, arrow: o.arrow || null, ...extra};
  }
  function geometry(P){
    const G = {segs: [], circles: [], ellipses: [], fills: [], arrows: [], nodes: [], grids: [], unknown: P.unknown.length + P.stmts.reduce((n, s) => n, 0)};
    const names = new Map();
    const resolve = (c, cur, last) => {
      if (!c || c.bad) return null;
      if (c.ref){ const p = names.get(c.ref.split('.')[0]); if (!p || /\./.test(c.ref)){ G.unknown++; return null } return p }
      if (c.rel === '++' || c.rel === '+') return cur ? [cur[0] + c.at[0], cur[1] + c.at[1]] : null;
      return c.at;
    };
    for (const st of P.stmts){
      if (st.cmd === 'node' || st.cmd === 'coordinate'){
        for (const nd of st.nodes){ const at = nd.at ? resolve(nd.at, [0, 0]) : [0, 0]; if (!at) continue;
          if (nd.name) names.set(nd.name, at);
          if (st.cmd === 'node') G.nodes.push(nodeOf(nd, at)) }
        continue;
      }
      const sty = styleOf(st);
      let cur = null, start = null, last = null, pathPts = [], firstSeg = null, lastSeg = null, closed = false;
      const seg = (a, b, extra) => { if (!a || !b) return; const sg = {a, b, st: sty, ...extra}; if (sty.stroke) G.segs.push(sg); pathPts.push(b); if (!firstSeg) firstSeg = sg; lastSeg = sg; return sg };
      const flushFill = () => { if (sty.fill && pathPts.length >= 3 && closed) G.fills.push({kind: 'poly', pts: pathPts.slice(), color: sty.fill}); pathPts = []; closed = false };
      for (const op of st.ops){
        if (op.k === 'move'){ flushFill(); const p = resolve(op.c, cur); if (!p){ cur = null; continue } if (op.c.rel !== '+') cur = p; start = p; pathPts = [p]; continue }
        if (op.k === 'line' || op.k === 'hv' || op.k === 'vh'){
          const p = resolve(op.c, cur); if (!p || !cur){ G.unknown++; continue }
          if (op.k === 'line'){ const sg = seg(cur, p); if (op.midNode && sg) G.nodes.push(nodeOf(op.midNode, [(cur[0] + p[0]) / 2, (cur[1] + p[1]) / 2])) }
          else { const m = op.k === 'hv' ? [p[0], cur[1]] : [cur[0], p[1]]; seg(cur, m); seg(m, p) }
          if (op.c.rel !== '+') cur = p; continue }
        if (op.k === 'cycle'){ if (cur && start){ seg(cur, start); cur = start; closed = true } continue }
        if (op.k === 'circle'){ if (!cur || op.r == null){ G.unknown++; continue } if (sty.stroke) G.circles.push({c: cur, r: op.r, st: sty}); if (sty.fill) G.fills.push({kind: 'circle', c: cur, r: op.r, color: sty.fill}); continue }
        if (op.k === 'ellipse'){ if (!cur || op.rx == null){ G.unknown++; continue } if (Math.abs(op.rx - op.ry) < 1e-9){ if (sty.stroke) G.circles.push({c: cur, r: op.rx, st: sty}); if (sty.fill) G.fills.push({kind: 'circle', c: cur, r: op.rx, color: sty.fill}); continue }
          if (sty.stroke) G.ellipses.push({c: cur, rx: op.rx, ry: op.ry, st: sty}); if (sty.fill) G.fills.push({kind: 'ellipse', c: cur, rx: op.rx, ry: op.ry, color: sty.fill}); continue }
        if (op.k === 'rect'){ const p = resolve(op.c, cur); if (!p || !cur){ G.unknown++; continue }
          const [x1, y1] = cur, [x2, y2] = p, A = [x1, y1], B = [x2, y1], C = [x2, y2], D = [x1, y2];
          if (sty.stroke) for (const [a, b] of [[A, B], [B, C], [C, D], [D, A]]) G.segs.push({a, b, st: sty});
          if (sty.fill) G.fills.push({kind: 'poly', pts: [A, B, C, D], color: sty.fill});
          if (op.c.rel !== '+') cur = p; continue }
        if (op.k === 'grid'){ const p = resolve(op.c, cur); if (!p || !cur){ G.unknown++; continue } G.grids.push({a: [Math.min(cur[0], p[0]), Math.min(cur[1], p[1])], b: [Math.max(cur[0], p[0]), Math.max(cur[1], p[1])], step: op.step, st: sty}); if (op.c.rel !== '+') cur = p; continue }
        if (op.k === 'node'){ if (op.nd.mid) continue; const at = cur || [0, 0]; G.nodes.push(nodeOf(op.nd, at)); if (op.nd.name) names.set(op.nd.name, at); continue }
      }
      flushFill();
      // arrow tips sit at the ends of the path (TikZ puts them on the first and last segment of an open path)
      if (sty.arrow && sty.stroke && firstSeg){
        if (sty.arrow.end && lastSeg) G.arrows.push({at: lastSeg.b, from: lastSeg.a});
        if (sty.arrow.start) G.arrows.push({at: firstSeg.a, from: firstSeg.b});
      }
    }
    G.segs = mergeSegs(G.segs);
    return G;
  }
  function nodeOf(nd, at){
    const o = nd.opts;
    return {at, text: normText(nd.text || ''), place: o.place || null, framed: o.flags.includes('draw') ? (o.flags.includes('circle') ? 'circle' : 'rectangle') : null, color: o.color || null, s: nd.s, e: nd.e};
  }
  const normText = t => t.replace(/\s+/g, '').replace(/\\,|\\;|\\!|~/g, '');
  // merge collinear, touching segments that share a style (one line drawn in pieces is the same line)
  function mergeSegs(S){
    const key = s => JSON.stringify([s.st.stroke, s.st.dash, s.st.width]);
    const groups = new Map();
    for (const s of S){
      let [a, b] = [s.a, s.b]; if (a[0] > b[0] + 1e-9 || (Math.abs(a[0] - b[0]) < 1e-9 && a[1] > b[1])) [a, b] = [b, a];
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 1e-9) continue;
      const ux = r3(dx / L), uy = r3(dy / L), off = r3(-uy * a[0] + ux * a[1]);
      const k = key(s) + '|' + ux + ',' + uy + '|' + off;
      const t1 = ux * a[0] + uy * a[1], t2 = ux * b[0] + uy * b[1];
      if (!groups.has(k)) groups.set(k, {s, u: [ux, uy], off, iv: []});
      groups.get(k).iv.push([t1, t2]);
    }
    const out = [];
    for (const g of groups.values()){
      g.iv.sort((p, q) => p[0] - q[0]);
      let [s0, e0] = g.iv[0];
      const emit = (t1, t2) => { const [ux, uy] = g.u, nx = -uy, ny = ux; out.push({a: [r3(ux * t1 + nx * g.off), r3(uy * t1 + ny * g.off)], b: [r3(ux * t2 + nx * g.off), r3(uy * t2 + ny * g.off)], st: g.s.st}) };
      for (const [t1, t2] of g.iv.slice(1)){ if (t1 <= e0 + 1e-6) e0 = Math.max(e0, t2); else { emit(s0, e0); [s0, e0] = [t1, t2] } }
      emit(s0, e0);
    }
    return out;
  }

  // ---------------------------------------------------------------- comparison
  const P2 = p => `(${fmt(p[0])},${fmt(p[1])})`, fmt = x => String(+(+x).toFixed(2));
  const near = (p, q, t) => Math.abs(p[0] - q[0]) <= t && Math.abs(p[1] - q[1]) <= t;
  const sameColor = (a, b) => (a || 'black').replace('grey', 'gray') === (b || 'black').replace('grey', 'gray');
  const widthClass = w => w <= .25 ? 'thin' : w < .7 ? 'normal' : w < 1.4 ? 'thick' : 'very thick';
  function styleDiff(want, got){
    const d = [];
    if (want.stroke && got.stroke && !sameColor(want.stroke, got.stroke)) d.push(want.stroke === 'black' ? 'black (no colour)' : want.stroke);
    if ((want.dash || null) !== (got.dash || null)) d.push(want.dash || 'solid (not dashed or dotted)');
    if (widthClass(want.width) !== widthClass(got.width)) d.push(widthClass(want.width) === 'normal' ? 'normal thickness' : widthClass(want.width));
    return d;
  }
  const describe = {
    seg: s => `a line from ${P2(s.a)} to ${P2(s.b)}`, circle: c => `a circle at ${P2(c.c)} with radius ${fmt(c.r)}`,
    ellipse: e => `an ellipse at ${P2(e.c)} with radii ${fmt(e.rx)} and ${fmt(e.ry)}`, grid: g => `a grid from ${P2(g.a)} to ${P2(g.b)}`,
    arrow: a => `an arrow tip at ${P2(a.at)}`, node: n => `the label ${n.text ? '“' + n.text + '”' : '(empty)'} at ${P2(n.at)}${n.place ? ' ' + n.place + ' it' : ''}`,
    fill: f => f.kind === 'circle' ? `a filled circle at ${P2(f.c)}` : f.kind === 'ellipse' ? `a filled ellipse at ${P2(f.c)}` : `a filled shape with corners ${f.pts.map(P2).join(' ')}`
  };
  function match(list1, list2, eq){
    const used = new Set(), pairs = [], miss = [];
    for (const a of list1){ const j = list2.findIndex((b, k) => !used.has(k) && eq(a, b)); if (j < 0) miss.push(a); else { used.add(j); pairs.push([a, list2[j]]) } }
    return {pairs, miss, extra: list2.filter((_, k) => !used.has(k))};
  }
  const polyKey = (pts, t) => pts.map(p => [Math.round(p[0] / t), Math.round(p[1] / t)].join(',')).sort().join(' ');
  function compare(T, A, tol = .02){
    const out = {missing: [], extra: [], style: [], matched: 0};
    const segEq = (a, b) => (near(a.a, b.a, tol) && near(a.b, b.b, tol)) || (near(a.a, b.b, tol) && near(a.b, b.a, tol));
    const run = (kind, x, y, eq, sty) => {
      const m = match(x, y, eq);
      for (const a of m.miss) out.missing.push({kind, what: describe[kind](a)});
      for (const b of m.extra) out.extra.push({kind, what: describe[kind](b)});
      for (const [a, b] of m.pairs){ out.matched++; if (sty){ const d = styleDiff(a.st, b.st); if (d.length) out.style.push({kind, what: describe[kind](a), want: d}) } }
    };
    run('seg', T.segs, A.segs, segEq, true);
    run('circle', T.circles, A.circles, (a, b) => near(a.c, b.c, tol) && Math.abs(a.r - b.r) <= tol, true);
    run('ellipse', T.ellipses, A.ellipses, (a, b) => near(a.c, b.c, tol) && Math.abs(a.rx - b.rx) <= tol && Math.abs(a.ry - b.ry) <= tol, true);
    run('grid', T.grids, A.grids, (a, b) => near(a.a, b.a, tol) && near(a.b, b.b, tol) && Math.abs(a.step - b.step) <= tol, true);
    run('arrow', T.arrows, A.arrows, (a, b) => near(a.at, b.at, tol) && near(a.from, b.from, tol * 50) , false);
    run('node', T.nodes, A.nodes, (a, b) => near(a.at, b.at, tol) && a.text === b.text && (a.place || null) === (b.place || null) && (a.framed || null) === (b.framed || null), false);
    const fEq = (a, b) => a.kind === b.kind && sameColor(a.color, b.color) && (a.kind === 'poly' ? polyKey(a.pts, tol * 2) === polyKey(b.pts, tol * 2) : near(a.c, b.c, tol) && (a.kind === 'circle' ? Math.abs(a.r - b.r) <= tol : Math.abs(a.rx - b.rx) <= tol && Math.abs(a.ry - b.ry) <= tol));
    const fm = match(T.fills, A.fills, fEq);
    for (const a of fm.miss){ const near1 = A.fills.find(b => fEq({...a, color: b.color}, b)); if (near1) out.style.push({kind: 'fill', what: describe.fill(a), want: [`filled ${a.color}`]}); else out.missing.push({kind: 'fill', what: describe.fill(a)}) }
    for (const b of fm.extra){ if (!T.fills.some(a => fEq({...a, color: b.color}, b))) out.extra.push({kind: 'fill', what: describe.fill(b)}) }
    out.matched += fm.pairs.length;
    return out;
  }
  const api = {VERSION, parse, geometry, compare, opts, num, describe, mergeSegs};
  root.TikzStruct = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
