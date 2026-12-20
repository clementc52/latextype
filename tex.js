/* \LaTeX\text{type} — source mapping and hint information model.
 *
 * parse(src)     -> a light TeX syntax tree whose every node carries its exact [s,e) span in src.
 * annotate(src)  -> the same LaTeX with each selectable node wrapped in \htmlData{h=<id>}{…}, plus the
 *                   id -> span table. KaTeX treats \htmlData spans as "partial groups" (spacing and
 *                   bin/rel classes look straight through them), so the drawing is unchanged; the game
 *                   still checks that against the plain render and falls back if anything moved.
 * infoModel(src) -> per-token information weights, used to price hints by what they reveal.
 *
 * Why our own parser: KaTeX's parse tree has source locations for symbols but not for commands with
 * arguments (\frac, \xrightarrow, fonts, scripts…), so it cannot give spans for the pieces players click.
 * This parser follows TeX's argument grammar for the commands KaTeX supports; anything it does not
 * understand stays an unwrapped leaf (the parent remains selectable), which is the documented fallback.
 */
(function (root) {
  'use strict';
  // argument counts [required, optional-first?]; commands not listed take no arguments
  const ARGS = {
    frac:2, dfrac:2, tfrac:2, cfrac:2, binom:2, dbinom:2, tbinom:2, genfrac:6, overset:2, underset:2, stackrel:2,
    sqrt:[1,1], xrightarrow:[1,1], xleftarrow:[1,1], xleftrightarrow:[1,1], xmapsto:[1,1], xRightarrow:[1,1], xLeftarrow:[1,1], xhookrightarrow:[1,1], xlongequal:[1,1], xtwoheadrightarrow:[1,1],
    mathbb:1, mathcal:1, mathfrak:1, mathscr:1, mathrm:1, mathbf:1, mathit:1, mathsf:1, mathtt:1, mathnormal:1, boldsymbol:1, bm:1, pmb:1, mathbfit:1,
    text:1, textrm:1, textit:1, textbf:1, textsf:1, texttt:1, textup:1, textnormal:1, emph:1, mbox:1, hbox:1, operatorname:1, mathop:1, mathrel:1, mathbin:1, mathord:1, mathopen:1, mathclose:1, mathpunct:1, mathinner:1,
    hat:1, widehat:1, tilde:1, widetilde:1, bar:1, overline:1, underline:1, vec:1, dot:1, ddot:1, dddot:1, check:1, breve:1, acute:1, grave:1, mathring:1, widecheck:1,
    overrightarrow:1, overleftarrow:1, overleftrightarrow:1, underrightarrow:1, underleftarrow:1, overbrace:1, underbrace:1, overgroup:1, undergroup:1, utilde:1,
    boxed:1, fbox:1, cancel:1, bcancel:1, xcancel:1, sout:1, phantom:1, hphantom:1, vphantom:1, smash:[1,1], pmod:1, pod:1, bmod:0, substack:1, sideset:2,
    textcolor:2, colorbox:2, Bbb:1, bold:1, mod:1, frak:1, Bbbk:0, mathds:1, mathbbm:1, mathpzc:1, oldstylenums:1, char:0, not:0, tag:1, label:1, href:2, url:1
  };
  const TEXTY = /^(text|textrm|textit|textbf|textsf|texttt|textup|textnormal|emph|mbox|hbox|operatorname|mathrm|mathbb|mathcal|mathfrak|mathscr|mathsf|mathtt|mathit|mathbf|boldsymbol|bm|pmb|mathnormal|mathbfit)$/;
  const SWITCH = /^(rm|bf|it|sl|sf|tt|cal|mit|displaystyle|textstyle|scriptstyle|scriptscriptstyle|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|color|boldmath|unboldmath)$/;
  const INFIX = /^(over|atop|choose|above|brace|brack)$/;
  const DELIMSZ = /^([bB]igg?[lrm]?)$/;
  const ARRAYENV = /^(array|subarray|alignat\*?|alignedat|darray)$/;

  function lex(src) {
    const t = []; let i = 0;
    while (i < src.length) {
      const c = src[i], s = i;
      if (c === '\\') {
        const m = /^\\([a-zA-Z]+|[\s\S])?/.exec(src.slice(i)); i += m[0].length;
        if (m[1] && /^[a-zA-Z]/.test(m[1])) { t.push({k: 'cmd', v: m[1], s, e: i}); while (src[i] === ' ') i++; }
        else if (m[1] === '\\') t.push({k: 'nl', v: '\\\\', s, e: i});
        else t.push({k: 'sym', v: m[0], s, e: i});
        continue;
      }
      if (/\s/.test(c)) { i++; continue; }
      i++;
      t.push({k: c === '{' ? 'open' : c === '}' ? 'close' : c === '^' || c === '_' ? 'scr' : c === '&' ? 'amp' : c === "'" ? 'prime' : 'ch', v: c, s, e: i});
    }
    return t;
  }

  function parse(src) {
    const T = lex(src); let p = 0;
    const peek = () => T[p];
    function list(stop) {         // stop(tok) -> true ends the list (token not consumed)
      const items = []; let unsafe = false;
      while (p < T.length && !(stop && stop(T[p]))) {
        const t = T[p];
        if (t.k === 'close') break;
        if (t.k === 'amp' || t.k === 'nl') {
          p++; const sep = {k: 'sep', s: t.s, e: t.e};
          if (t.k === 'nl' && T[p] && T[p].v === '[') { while (p < T.length && T[p].v !== ']') p++; sep.e = T[p] ? T[p].e : sep.e; p++; }
          items.push(sep); continue;
        }
        if (t.k === 'cmd' && t.v === 'middle') { p++; const d = T[p++]; items.push({k: 'sep', s: t.s, e: d ? d.e : t.e}); continue; }
        if (t.k === 'cmd' && (SWITCH.test(t.v) || INFIX.test(t.v) || /^(hskip|kern|mkern|mskip|hspace|raisebox|mspace)$/.test(t.v))) unsafe = true;
        const a = atom(); if (!a) break; items.push(a);
      }
      return {items, unsafe};
    }
    function arg(textual) {      // a macro argument: {group} or one token (with its own arguments)
      const t = peek(); if (!t || t.k === 'close') return null;   // unfinished input: "x^}" has no argument
      if (t.k === 'open') { p++; const L = list(); const c = T[p]; if (c && c.k === 'close') p++; return {k: 'group', s: t.s, e: c ? c.e : src.length, list: L, textual}; }
      return single();
    }
    function single() {
      const t = T[p]; if (!t) return null;
      if (t.k === 'cmd' && ARGS[t.v] !== undefined) return command();
      p++; return {k: 'leaf', s: t.s, e: t.e};
    }
    function optArg() {
      if (!T[p] || T[p].v !== '[') return null;
      const s = T[p].s; let d = 0;
      while (p < T.length) { const v = T[p].v; if (v === '[' || v === '{') d++; else if (v === ']' || v === '}') d--; p++; if (d === 0) break; }
      return {k: 'opt', s, e: T[p - 1].e};
    }
    function command() {
      const t = T[p++]; const spec = ARGS[t.v]; let n = Array.isArray(spec) ? spec[0] : spec, opt = Array.isArray(spec) && spec[1];
      const node = {k: 'cmd', name: t.v, s: t.s, e: t.e, args: [], opt: null, textual: TEXTY.test(t.v)};
      if (T[p] && T[p].v === '*' ) { p++; node.e = T[p - 1].e; }
      if (opt) node.opt = optArg();
      if (t.v === 'not') { const a = atomBase(); node.args.push(a); }
      for (let i = 0; i < n; i++) { const a = arg(node.textual); if (!a) break; node.args.push(a); }
      node.e = Math.max(node.e, ...(node.args.filter(Boolean).map(a => a.e)), node.opt ? node.opt.e : 0);
      return node;
    }
    function atomBase() {
      const t = T[p]; if (!t) return null;
      if (t.k === 'scr') return {k: 'leaf', s: t.s, e: t.s};   // script with an empty base, e.g. {}_2F_1
      if (t.k === 'open') return arg(false);
      if (t.k === 'cmd') {
        if (t.v === 'left') {
          p++; const ld = T[p++]; const L = list(x => x.k === 'cmd' && x.v === 'right');
          // unfinished input: only an actual \right closes the group (a stray } is left for the enclosing list)
          const r = T[p] && T[p].k === 'cmd' && T[p].v === 'right' ? T[p++] : null; const rd = r ? T[p++] : null;
          const e = rd ? rd.e : r ? r.e : (T[p - 1] ? Math.max(T[p - 1].e, ld ? ld.e : t.e) : src.length);
          return {k: 'lr', s: t.s, e, list: L, ld: ld ? [ld.s, ld.e] : null, rhead: r ? r.s : e};
        }
        if (t.v === 'begin') {
          p++; const nm = arg(true); const name = nm ? src.slice(nm.s + 1, nm.e - 1) : '';
          let bodyStart = nm ? nm.e : t.e;
          if (ARRAYENV.test(name) && T[p] && T[p].k === 'open') { const sp = arg(true); bodyStart = sp.e; }
          const L = list(x => x.k === 'cmd' && x.v === 'end');
          const en = T[p] && T[p].k === 'cmd' && T[p].v === 'end' ? T[p++] : null; const nm2 = en ? arg(true) : null;
          const e = nm2 ? nm2.e : en ? en.e : (T[p - 1] ? Math.max(T[p - 1].e, bodyStart) : src.length);
          return {k: 'env', name, s: t.s, e, list: L, head: [t.s, bodyStart], tail: [en ? en.s : e, e]};
        }
        if (DELIMSZ.test(t.v)) { p++; const d = T[p++]; return {k: 'leaf', s: t.s, e: d ? d.e : t.e}; }
        if (ARGS[t.v] !== undefined) return command();
      }
      p++; return {k: 'leaf', s: t.s, e: t.e};
    }
    function atom() {
      const s0 = p; const base = atomBase(); if (!base) return null;
      const node = {k: 'atom', s: base.s, e: base.e, base, scripts: []};
      while (T[p] && T[p].k === 'cmd' && /^(limits|nolimits)$/.test(T[p].v)) { node.e = T[p].e; p++; }
      while (T[p] && (T[p].k === 'scr' || T[p].k === 'prime')) {
        const t = T[p++];
        if (t.k === 'prime') { node.e = t.e; continue; }
        const a = arg(false); if (!a) { node.e = t.e; break; } node.scripts.push({op: t.v, s: t.s, arg: a}); node.e = a.e;
      }
      return node;
    }
    const top = list();
    // a stray closing brace (only in unfinished input; bank targets are balanced) does not end the parse: it becomes a
    // leaf marked stray and the rest of the source is still read
    while (p < T.length){ const t = T[p++]; top.items.push({k: 'atom', s: t.s, e: t.e, base: {k: 'leaf', s: t.s, e: t.e, stray: true}, scripts: []}); const more = list(); top.items.push(...more.items); top.unsafe = top.unsafe || more.unsafe }
    return {list: top, src};
  }

  // ---- annotate: wrap selectable nodes in \htmlData{h=id}{...} ----
  function annotate(src, dotsAs) {
    const tree = parse(src); const spans = []; const parent = []; const depth = [];
    const W = (s, e, inner, par, d) => { const id = spans.length; spans.push([s, e]); parent.push(par); depth.push(d); return {id, str: '\\htmlData{h=' + id + '}{' + inner(id) + '}'}; };
    const raw = n => src.slice(n.s, n.e);
    function serList(L, par, d) {
      if (L.unsafe) return L.items.map(raw).join(' ');
      return L.items.map((n, i) => {
        if (n.k === 'sep') return ' ' + raw(n) + ' ';
        // \dots picks \ldots or \cdots from the token after it; decide that on the plain source first
        if (dotsAs && n.base.k === 'leaf' && /^\\dots$/.test(raw(n.base).trim())) {
          const nx = L.items[i + 1]; const pick = dotsAs(src.slice(n.s, nx && nx.k !== 'sep' ? nx.e : n.e));
          return W(n.s, n.e, () => pick + src.slice(n.base.e, n.e), par, d).str;
        }
        return W(n.s, n.e, id => serAtomInner(n, id, d + 1), par, d).str;
      }).join('');
    }
    function serArg(a, par, d, textual) {   // returns content to go inside { }
      if (!a) return '';
      if (textual || a.textual) return a.k === 'group' ? src.slice(a.s + 1, a.e - 1) : raw(a);
      if (a.k === 'group') return serList(a.list, par, d);
      return W(a.s, a.e, id => serNodeInner(a, id, d + 1), par, d).str;
    }
    function serNodeInner(n, id, d) {        // a node that is not a list atom wrapper
      if (n.k === 'leaf') return raw(n);
      if (n.k === 'group') return '{' + serList(n.list, id, d) + '}';
      if (n.k === 'atom') return serAtomInner(n, id, d);
      if (n.k === 'lr') return src.slice(n.s, n.ld ? n.ld[1] : n.s) + ' ' + serList(n.list, id, d) + ' ' + src.slice(n.rhead, n.e);
      if (n.k === 'env' && /\{CD\}/.test(src.slice(n.head[0], n.head[1]))) return raw(n);   // CD reads @>f>> as one arrow: leave it whole
      if (n.k === 'env') return src.slice(n.head[0], n.head[1]) + ' ' + serList(n.list, id, d) + ' ' + src.slice(n.tail[0], n.tail[1]);
      if (n.k === 'cmd') {
        if (n.textual || n.name === 'not' || n.name === 'substack' || n.name === 'sideset' || n.name === 'genfrac') return raw(n);
        const headEnd = n.opt ? n.opt.s : n.args.length ? n.args[0].s : n.e;
        let out = src.slice(n.s, headEnd).trimEnd() + (n.opt ? raw(n.opt) : '');
        for (const a of n.args) out += '{' + serArg(a, id, d, false) + '}';
        return out;
      }
      return raw(n);
    }
    function serAtomInner(n, id, d) {
      let out = n.base.k === 'leaf' ? raw(n.base) : serNodeInner(n.base, id, d);
      // keep \limits / primes exactly as written
      const scrStart = n.scripts.length ? n.scripts[0].s : n.e;
      const between = src.slice(n.base.e, scrStart);
      out += between;
      n.scripts.forEach((sc, i) => {
        const nxt = n.scripts[i + 1]; const tail = src.slice(sc.arg.e, nxt ? nxt.s : n.e);
        out += sc.op + '{' + serArg(sc.arg, id, d, false) + '}' + tail;
      });
      if (/^\\[a-zA-Z]+$/.test(out.trim())) out += ' ';
      return out;
    }
    const html = serList(tree.list, -1, 0);
    return {src: html, spans, parent, depth};
  }

  // ---- information model for hints ----
  const AMBIG = new Set('varepsilon epsilon varphi phi vartheta varrho varsigma varpi ell mathscr mathfrak boldsymbol bm lVert rVert Vert vert mid colon setminus backslash smallsetminus leqslant geqslant widetilde tilde widehat hat overline bar cdots ldots dots emptyset varnothing lesssim gtrsim preccurlyeq succcurlyeq langle rangle triangleq coloneqq circ bullet star ast upharpoonright restriction mathsf hbar hslash'.split(' '));
  const STRUCT = new Set('frac dfrac tfrac cfrac binom overset underset stackrel sqrt xrightarrow xleftarrow xmapsto xRightarrow begin left right middle operatorname mathop overbrace underbrace sideset substack genfrac not'.split(' '));
  const W8 = {letter: 1, digit: .8, op: .7, brace: .35, script: .5, sep: .45, cmd: 1.2, rare: 2.2, perArg: .4, argBase: .6, ambig: .6, struct: .5};
  const LAYOUT = /^(left|right|middle|[bB]igg?[lrm]?|displaystyle|textstyle|scriptstyle|scriptscriptstyle|limits|nolimits)$/;
  function infoModel(src, rare) {
    const toks = [];
    for (const t of lex(src)) {
      let w;
      // tokens the notation-equivalence policy treats as layout only (sizing, style, thin spacing) carry no
      // information about the math, so revealing them costs nothing
      if ((t.k === 'cmd' && LAYOUT.test(t.v)) || (t.k === 'sym' && /^\\[,;:! ]$/.test(t.v)) || t.v === '~') w = 0;
      else if (t.k === 'cmd') {
        const spec = ARGS[t.v]; const n = Array.isArray(spec) ? spec[0] : (spec || 0);
        w = W8.cmd + W8.rare * (rare && rare[t.v] !== undefined ? rare[t.v] : 1) + (n ? W8.argBase + W8.perArg * n : 0) + (AMBIG.has(t.v) ? W8.ambig : 0) + (STRUCT.has(t.v) ? W8.struct : 0);
      } else if (t.k === 'open' || t.k === 'close') w = W8.brace;
      else if (t.k === 'scr' || t.k === 'prime') w = W8.script;
      else if (t.k === 'amp' || t.k === 'nl') w = W8.sep;
      else if (/[a-zA-Z]/.test(t.v)) w = W8.letter;
      else if (/[0-9]/.test(t.v)) w = W8.digit;
      else w = W8.op;
      toks.push({s: t.s, e: t.e, w});
    }
    const total = toks.reduce((a, t) => a + t.w, 0) || 1;
    // revealed: Uint8Array over src chars. A token counts once it is fully inside revealed spans.
    const info = revealed => toks.reduce((a, t) => { for (let i = t.s; i < t.e; i++) if (!revealed[i]) return a; return a + t.w; }, 0) / total;
    return {toks, total, info};
  }

  const api = {lex, parse, annotate, infoModel, W8, ARGS};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TexMap = api;
})(typeof window !== 'undefined' ? window : globalThis);
