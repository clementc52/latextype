# gen2: second, independent mutation generator for the held-out experiment.
#
# Independence: written from scratch in Python. It shares no code, tokenizer, alias table or normalisation rule with
# the validator (eqv.js, canon.js, adapt.js, geom.js) or with the first generator (suite/mutate.cjs). Every case
# carries an *intent* (what the transformation is meant to do, from TeX/LaTeX definitions in plain.tex, fontmath.ltx,
# amsmath.sty, amsfonts.sty), but the label used for scoring is assigned afterwards by the TeX oracle (oracle.py),
# which typesets with Knuth's TeX and compares DVI glyph streams. The validator never sees labels and labels never
# consult the validator.
#
# Case = {cid, eid, fam, sub, intent: 'same'|'diff'|'malformed'|'oracle', input}
import random, re

# ---------- tokenizer and tree (own implementation) ----------
# atomic tokens: environment delimiters and text-mode arguments (their insides are text, not math)
CW = re.compile(r'\\\\\s*\[[^\]]*\]|\\(?:begin|end)\s*\{[a-zA-Z*]+\}|\\(?:text|textrm|textit|textbf|textsf|texttt|textup|textnormal|mbox|hbox|operatorname\*?)\s*\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|\\([a-zA-Z]+)\*?|\\.|[{}^_&]|\s+|.', re.S)

def tokens(s):
    out = []
    for m in CW.finditer(s):
        t = m.group(0)
        if t.isspace(): out.append(' '); continue
        out.append(t)
    return out

def detok(ts):
    s = ''
    for t in ts:
        if t == ' ':
            s += ' '; continue
        if s and re.search(r'\\[a-zA-Z]+\*?$', s) and re.match(r'[a-zA-Z*]', t): s += ' '
        s += t
    return s

ARITY = {
 '\\frac': 2, '\\dfrac': 2, '\\tfrac': 2, '\\cfrac': 2, '\\binom': 2, '\\dbinom': 2, '\\tbinom': 2, '\\genfrac': 6,
 '\\overset': 2, '\\underset': 2, '\\stackrel': 2, '\\sqrt': 1, '\\text': 1, '\\textrm': 1, '\\textit': 1, '\\textbf': 1,
 '\\mathrm': 1, '\\mathbf': 1, '\\mathit': 1, '\\mathsf': 1, '\\mathtt': 1, '\\mathcal': 1, '\\mathbb': 1, '\\mathfrak': 1,
 '\\mathscr': 1, '\\boldsymbol': 1, '\\bm': 1, '\\operatorname': 1, '\\operatorname*': 1, '\\overline': 1, '\\underline': 1,
 '\\hat': 1, '\\widehat': 1, '\\tilde': 1, '\\widetilde': 1, '\\bar': 1, '\\vec': 1, '\\dot': 1, '\\ddot': 1, '\\check': 1,
 '\\breve': 1, '\\acute': 1, '\\grave': 1, '\\mathring': 1, '\\overrightarrow': 1, '\\overleftarrow': 1, '\\underbrace': 1,
 '\\overbrace': 1, '\\boxed': 1, '\\cancel': 1, '\\phantom': 1, '\\vphantom': 1, '\\hphantom': 1, '\\mathbin': 1,
 '\\mathrel': 1, '\\mathord': 1, '\\mathop': 1, '\\begin': 1, '\\end': 1, '\\mbox': 1, '\\textsf': 1, '\\texttt': 1,
 '\\pmod': 1, '\\bmod': 0, '\\Bbb': 1, '\\textup': 1, '\\textnormal': 1, '\\mathnormal': 1, '\\smash': 1,
}
DELIMCMD = {'\\left', '\\right', '\\middle', '\\big', '\\Big', '\\bigg', '\\Bigg', '\\bigl', '\\bigr', '\\Bigl', '\\Bigr',
            '\\biggl', '\\biggr', '\\Biggl', '\\Biggr', '\\bigm', '\\Bigm', '\\not'}
ACCENTS = ['\\hat', '\\widehat', '\\tilde', '\\widetilde', '\\bar', '\\overline', '\\vec', '\\dot', '\\ddot', '\\check', '\\breve']

class G:  # group
    def __init__(s, kids): s.kids = kids

def parse(ts, i=0, close=None):
    """tokens -> nested list; groups as G. Returns (list, next index). Raises ValueError on imbalance."""
    out = []
    while i < len(ts):
        t = ts[i]
        if t == '{':
            kids, i = parse(ts, i + 1, '}'); out.append(G(kids)); continue
        if t == '}':
            if close == '}': return out, i + 1
            raise ValueError('stray }')
        out.append(t); i += 1
    if close: raise ValueError('unclosed {')
    return out, i

def flat(nodes):
    r = []
    for n in nodes:
        if isinstance(n, G): r += ['{'] + flat(n.kids) + ['}']
        else: r.append(n)
    return r

def ser(nodes): return detok(flat(nodes))

def walk(nodes, path=()):
    """yield (container list, index) for every node, depth first"""
    for k, n in enumerate(nodes):
        yield nodes, k
        if isinstance(n, G): yield from walk(n.kids)

def sig(n): return n if isinstance(n, str) else None

def args_after(nodes, k, n):
    """indices of the n argument nodes following position k (skipping spaces); None if missing"""
    idx = []; j = k + 1
    while len(idx) < n:
        while j < len(nodes) and nodes[j] == ' ': j += 1
        if j >= len(nodes): return None
        if nodes[j] == '[':  # optional argument of \sqrt: skip to ]
            d = j
            while d < len(nodes) and nodes[d] != ']': d += 1
            j = d + 1; continue
        idx.append(j); j += 1
    return idx

def nextnz(nodes, j):
    while j < len(nodes) and nodes[j] == ' ': j += 1
    return j

def forbidden(ns):
    """positions k where nothing may be inserted before ns[k] without changing how TeX reads the input"""
    bad = set()
    for i, n in enumerate(ns):
        if not isinstance(n, str): continue
        if n in ('^', '_', "'"):
            bad.add(i)
            j = i - 1
            while j >= 0 and ns[j] == ' ': bad.add(j); j -= 1   # nothing between a base and its script
        end = None
        if n in ('^', '_') or n in DELIMCMD: end = nextnz(ns, i + 1)
        elif n in ARITY and ARITY[n]:
            a = args_after(ns, i, ARITY[n]); end = a[-1] if a else len(ns)
        if end is not None:
            for k in range(i + 1, min(end, len(ns) - 1) + 1): bad.add(k)
    return bad

def clone(nodes):
    return [G(clone(n.kids)) if isinstance(n, G) else n for n in nodes]

# ---------- tables from TeX/LaTeX definitions (not from the validator) ----------
# plain.tex / fontmath.ltx: \let\le=\leq etc.; amsmath: \dotsb -> \cdots
SAME_ALIAS = [('\\le', '\\leq'), ('\\ge', '\\geq'), ('\\ne', '\\neq'), ('\\to', '\\rightarrow'), ('\\gets', '\\leftarrow'),
  ('\\land', '\\wedge'), ('\\lor', '\\vee'), ('\\lnot', '\\neg'), ('\\owns', '\\ni'), ('\\{', '\\lbrace'), ('\\}', '\\rbrace'),
  ('\\|', '\\Vert'), ('\\lnot', '\\neg'), ('\\dotsb', '\\cdots'), ('\\dotsc', '\\ldots'), ('\\hbar', '\\hbar'),
  ('\\varnothing', '\\varnothing'), ('\\iff', '\\Longleftrightarrow'), ('\\implies', '\\Longrightarrow'),
  ('\\impliedby', '\\Longleftarrow'), ('\\neq', '\\not='), ('\\bm', '\\boldsymbol'), ('\\lbrack', '['), ('\\rbrack', ']'),
  ('\\mathbb', '\\Bbb'), ('\\colon', '\\colon'), ('\\vert', '|'), ('\\Vert', '\\|'), ('\\lvert', '|'), ('\\rvert', '|'),
  ('\\lVert', '\\|'), ('\\rVert', '\\|'), ('\\dotso', '\\ldots'), ('\\mid', '|'), ('\\leftrightarrow', '\\leftrightarrow')]
SAME_ALIAS = [(a, b) for a, b in SAME_ALIAS if a != b]
OPNAMES = ['sin', 'cos', 'tan', 'log', 'ln', 'exp', 'det', 'dim', 'ker', 'deg', 'arg', 'hom', 'sinh', 'cosh', 'tanh', 'cot', 'sec', 'csc']
OPLIMS = ['lim', 'sup', 'inf', 'max', 'min', 'liminf', 'limsup', 'Pr', 'gcd']
FONT_DECL = {'\\mathrm': '\\rm', '\\mathbf': '\\bf', '\\mathit': '\\it', '\\mathsf': '\\sf', '\\mathtt': '\\tt', '\\mathcal': '\\cal'}
MATRIX_DELIM = {'pmatrix': ('(', ')'), 'bmatrix': ('[', ']'), 'vmatrix': ('|', '|'), 'Vmatrix': ('\\|', '\\|'), 'Bmatrix': ('\\{', '\\}')}
VARIANT = [('\\epsilon', '\\varepsilon'), ('\\phi', '\\varphi'), ('\\theta', '\\vartheta'), ('\\rho', '\\varrho'),
  ('\\sigma', '\\varsigma'), ('\\pi', '\\varpi'), ('\\emptyset', '\\varnothing'), ('\\subset', '\\subseteq'),
  ('\\supset', '\\supseteq'), ('\\le', '\\leqslant'), ('\\ge', '\\geqslant'), ('\\leq', '\\leqslant'), ('\\geq', '\\geqslant'),
  ('\\cdot', '\\times'), ('\\cdots', '\\ldots'), ('\\sim', '\\simeq'), ('\\approx', '\\simeq'), ('\\kappa', '\\varkappa'),
  ('\\hbar', '\\hslash'), ('\\setminus', '\\backslash'), ('\\to', '\\longrightarrow'), ('\\mapsto', '\\to'),
  ('\\in', '\\ni'), ('\\subset', '\\supset'), ('\\cup', '\\sqcup'), ('\\oplus', '\\bigoplus'), ('\\otimes', '\\bigotimes'),
  ('\\sum', '\\Sigma'), ('\\prod', '\\Pi'), ('\\partial', 'd'), ('\\ell', 'l'), ('\\triangle', '\\Delta'),
  ('\\langle', '<'), ('\\rangle', '>'), ('\\circ', '\\cdot'), ('\\star', '*'), ('\\ast', '\\star'), ('\\colon', ':'),
  ('\\mid', '\\vert'), ('\\equiv', '='), ('\\cong', '\\simeq'), ('\\prec', '<'), ('\\wedge', '\\land'),
  ('\\infty', '\\propto'), ('\\nabla', '\\Delta'), ('\\Re', 'R'), ('\\emptyset', '0'), ('\\varphi', '\\phi')]
VARIANT = [(a, b) for a, b in VARIANT if (a, b) not in SAME_ALIAS and (b, a) not in SAME_ALIAS]
FONT_SWAP = [('\\mathbb', '\\mathbf'), ('\\mathcal', '\\mathscr'), ('\\mathrm', '\\mathsf'), ('\\mathbf', '\\boldsymbol'),
  ('\\mathfrak', '\\mathcal'), ('\\mathrm', '\\mathit'), ('\\mathcal', '\\mathbb'), ('\\mathsf', '\\mathtt'), ('\\text', '\\textit')]
ACCENT_SWAP = [('\\hat', '\\widehat'), ('\\tilde', '\\widetilde'), ('\\bar', '\\overline'), ('\\vec', '\\overrightarrow'),
  ('\\dot', '\\ddot'), ('\\hat', '\\check'), ('\\overline', '\\underline'), ('\\breve', '\\check')]
RARE_NEG = ['\\boxed', '\\cancel', '\\underline', '\\overline', '\\mathring']
RELS = ['=', '<', '>', '\\le', '\\ge', '\\leq', '\\geq', '\\ne', '\\neq', '\\equiv', '\\sim', '\\approx', '\\cong', '\\simeq']

# ---------- transformations: each returns a new input string or None if not applicable ----------
def nodes_of(e):
    ts = tokens(e)
    return parse(ts)[0]

def t_whitespace(e, r):
    ts = tokens(e)
    if r.random() < 0.5:
        out = [t for t in ts if t != ' ']
    else:
        out = []
        for t in ts:
            out.append(t)
            if t != ' ' and r.random() < 0.4: out.append(' ')
        out = [t for k, t in enumerate(out) if not (t == ' ' and k + 1 < len(out) and out[k + 1] == "'")]
    s = detok(out)
    # \text arguments keep their spaces: if a text-mode command is present, only collapse runs of spaces
    if re.search(r'\\(text|mbox|operatorname|textrm|textit|textbf)', e): s = re.sub(r'  +', ' ', e.replace('\n', ' '))
    return s if s != e else None

def t_alias(e, r):
    ts = tokens(e); cand = [(k, b) for k, t in enumerate(ts) for a, b in SAME_ALIAS + [(y, x) for x, y in SAME_ALIAS] if t == a]
    # \vert/\mid etc. only map to | when used as a delimiter-like symbol; keep it simple: skip | targets inside \left/\right
    cand = [(k, b) for k, b in cand if not (k > 0 and ts[k - 1] in ('\\left', '\\right', '\\bigl', '\\bigr', '\\Bigl', '\\Bigr', '\\big', '\\Big'))]
    if not cand: return None
    k, b = r.choice(cand); ts[k] = b
    return detok(ts)

def t_braces(e, r):
    try: ns = nodes_of(e)
    except ValueError: return None
    spots = []
    for cont, k in walk(ns):
        n = cont[k]
        if n in ('^', '_') or n in ('\\sqrt',) or n in ARITY and ARITY.get(n, 0) and n not in ('\\begin', '\\end', '\\operatorname', '\\operatorname*', '\\text', '\\mbox'):
            a = args_after(cont, k, 1 if n in ('^', '_', '\\sqrt') else ARITY[n])
            if not a: continue
            for j in a:
                x = cont[j]
                if isinstance(x, G) and len(x.kids) == 1 and isinstance(x.kids[0], str) and (len(x.kids[0]) == 1 and x.kids[0] not in '{}^_&\\ ' or re.fullmatch(r'\\[a-zA-Z]+', x.kids[0]) and x.kids[0] not in ARITY):
                    spots.append((cont, j, 'unwrap'))
                elif isinstance(x, str) and x != ' ' and x not in ARITY and x not in DELIMCMD and x not in ('^', '_', '&', "'"):
                    spots.append((cont, j, 'wrap'))
    if not spots: return None
    cont, j, how = r.choice(spots)
    cont[j] = cont[j].kids[0] if how == 'unwrap' else G([cont[j]])
    s = ser(ns)
    return s if s != e else None

def t_spacing(e, r):
    try: ns = nodes_of(e)
    except ValueError: return None
    bad = forbidden(ns)
    top = [k for k in range(1, len(ns)) if k not in bad]
    if not top: return None
    k = r.choice(top); ns.insert(k, r.choice(['\\,', '\\;', '\\:', '\\quad', '\\ ', '\\>', '\\!']))
    return ser(ns)

def t_style(e, r):
    ts = tokens(e)
    big = [k for k, t in enumerate(ts) if t in ('\\sum', '\\prod', '\\int', '\\bigcup', '\\bigcap', '\\coprod', '\\bigoplus', '\\iint', '\\oint') ]
    opts = ['disp']
    if big: opts.append('limits')
    if '\\frac' in ts: opts.append('dfrac')
    if '\\binom' in ts: opts.append('dbinom')
    o = r.choice(opts)
    if o == 'disp': return '\\displaystyle ' + e
    if o == 'limits':
        k = r.choice(big); ts.insert(k + 1, r.choice(['\\limits', '\\nolimits'])); return detok(ts)
    if o == 'dfrac':
        ks = [k for k, t in enumerate(ts) if t == '\\frac']; ts[r.choice(ks)] = r.choice(['\\dfrac', '\\tfrac']); return detok(ts)
    ks = [k for k, t in enumerate(ts) if t == '\\binom']; ts[r.choice(ks)] = r.choice(['\\dbinom', '\\tbinom']); return detok(ts)

def t_fontdecl(e, r):
    try: ns = nodes_of(e)
    except ValueError: return None
    spots = [(c, k) for c, k in walk(ns) if c[k] in FONT_DECL and args_after(c, k, 1)]
    spots += [(c, k) for c, k in walk(ns) if c[k] in ('\\mathbb', '\\Bbb', '\\boldsymbol', '\\bm') and args_after(c, k, 1)]
    if not spots: return None
    c, k = r.choice(spots); a = args_after(c, k, 1)[0]; arg = c[a]
    kids = arg.kids if isinstance(arg, G) else [arg]
    if c[k] in FONT_DECL:
        c[k] = G([FONT_DECL[c[k]], ' '] + clone(kids)); del c[a]
    else:
        c[k] = {'\\mathbb': '\\Bbb', '\\Bbb': '\\mathbb', '\\boldsymbol': '\\bm', '\\bm': '\\boldsymbol'}[c[k]]
    return ser(ns)

def t_text_font(e, r):
    # \mathrm{word} <-> \text{word} / \textrm{word} for plain letter words (no spaces, no math inside)
    m = list(re.finditer(r'\\(mathrm|text|textrm)\{([A-Za-z]+)\}', e))
    if not m: return None
    x = r.choice(m); new = r.choice([c for c in ('mathrm', 'text', 'textrm') if c != x.group(1)])
    return e[:x.start()] + '\\' + new + '{' + x.group(2) + '}' + e[x.end():]

def t_over(e, r):
    try: ns = nodes_of(e)
    except ValueError: return None
    spots = [(c, k) for c, k in walk(ns) if c[k] in ('\\frac', '\\binom') and args_after(c, k, 2)]
    if not spots: return None
    c, k = r.choice(spots); a, b = args_after(c, k, 2)
    A = c[a].kids if isinstance(c[a], G) else [c[a]]; B = c[b].kids if isinstance(c[b], G) else [c[b]]
    word = '\\over' if c[k] == '\\frac' else '\\choose'
    new = G(clone(A) + [' ', word, ' '] + clone(B))
    c[k:b + 1] = [new]
    return ser(ns)

def t_opname(e, r):
    words = [w for w in OPNAMES + OPLIMS if re.search(r'\\' + w + r'(?![a-zA-Z])', e)]
    if words:
        w = r.choice(words); star = '*' if w in OPLIMS else ''
        return re.sub(r'\\' + w + r'(?![a-zA-Z])', lambda m: '\\operatorname' + star + '{' + w + '}', e, count=1)
    m = re.search(r'\\operatorname\{(' + '|'.join(OPNAMES) + r')\}', e) or re.search(r'\\operatorname\*\{(' + '|'.join(OPLIMS) + r')\}', e)
    if m: return e[:m.start()] + '\\' + m.group(1) + ' ' + e[m.end():]
    return None

def t_leftright(e, r):
    ts = tokens(e)
    # add \left/\right to a matched top-level ( ... ) pair, or remove an existing \left( ... \right) pair
    pairs = []; st = []
    for k, t in enumerate(ts):
        pv = next((ts[j] for j in range(k - 1, -1, -1) if ts[j] != ' '), None)
        if t in ('(', '[') and pv not in DELIMCMD: st.append(k)
        elif t in (')', ']') and st and pv not in DELIMCMD:
            j = st.pop()
            if {'(': ')', '[': ']'}[ts[j]] == t: pairs.append((j, k))
    lr = [k for k, t in enumerate(ts) if t == '\\left']
    if pairs and (not lr or r.random() < 0.6):
        j, k = r.choice(pairs)
        # do not cross a group boundary
        if ts[j:k].count('{') != ts[j:k].count('}'): return None
        ts[k] = '\\right' + ts[k]; ts[j] = '\\left' + ts[j]
        return detok(tokens(''.join(ts)))
    return None  # removal is generated in the 'delim' family with intent 'oracle'

def t_matrix(e, r):
    m = list(re.finditer(r'\\begin\{(pmatrix|bmatrix|vmatrix|Vmatrix|Bmatrix)\}(.*?)\\end\{\1\}', e, re.S))
    if m:
        x = r.choice(m); l, rr = MATRIX_DELIM[x.group(1)]
        return e[:x.start()] + '\\left' + l + '\\begin{matrix}' + x.group(2) + '\\end{matrix}\\right' + rr + e[x.end():]
    return None

def t_group(e, r):
    try: ns = nodes_of(e)
    except ValueError: return None
    if len(ns) < 2: return None
    # wrap a run of top-level ordinary symbols (letters/digits) in braces; never something an operator takes as an argument
    ks = [k for k in range(len(ns)) if isinstance(ns[k], str) and re.fullmatch(r'[A-Za-z0-9]', ns[k]) and (k == 0 or not (isinstance(ns[k - 1], str) and (ns[k - 1] in ('^', '_') or ns[k - 1].startswith('\\'))))
          and (k + 1 >= len(ns) or ns[k + 1] not in ('^', '_', "'"))]
    if not ks: return None
    k = r.choice(ks); ns[k] = G([ns[k]])
    return ser(ns)

def t_mathrel(e, r):
    ts = tokens(e); ks = [k for k, t in enumerate(ts) if t in ('=', '<', '>')]
    if not ks: return None
    k = r.choice(ks); ts[k] = '\\mathrel{' + ts[k] + '}'
    return detok(ts)

POS_SINGLE = {'whitespace': t_whitespace, 'alias': t_alias, 'braces': t_braces, 'spacing': t_spacing, 'style': t_style,
  'fontdecl': t_fontdecl, 'textfont': t_text_font, 'over': t_over, 'opname': t_opname, 'leftright': t_leftright,
  'matrix': t_matrix, 'group': t_group, 'mathrel': t_mathrel}

# ---------- negatives ----------
def n_variant(e, r):
    ts = tokens(e); cand = [(k, b) for k, t in enumerate(ts) for a, b in VARIANT + [(y, x) for x, y in VARIANT] if t == a]
    if not cand: return None
    k, b = r.choice(cand); ts[k] = b
    return detok(ts)

def n_fontswap(e, r):
    ts = tokens(e); cand = [(k, b) for k, t in enumerate(ts) for a, b in FONT_SWAP + [(y, x) for x, y in FONT_SWAP] if t == a]
    if not cand:
        # put a font on a plain letter
        ks = [k for k, t in enumerate(ts) if re.fullmatch(r'[A-Za-z]', t) and (k == 0 or not ts[k - 1].startswith('\\'))]
        if not ks: return None
        k = r.choice(ks); ts[k] = r.choice(['\\mathrm', '\\mathbf', '\\mathcal', '\\mathsf']) + '{' + ts[k] + '}'
        return detok(ts)
    k, b = r.choice(cand); ts[k] = b
    return detok(ts)

def n_accent(e, r):
    ts = tokens(e); cand = [(k, b) for k, t in enumerate(ts) for a, b in ACCENT_SWAP + [(y, x) for x, y in ACCENT_SWAP] if t == a]
    if cand:
        k, b = r.choice(cand); ts[k] = b; return detok(ts)
    ks = [k for k, t in enumerate(ts) if re.fullmatch(r'[A-Za-z]', t) and (k == 0 or not ts[k - 1].startswith('\\') and ts[k - 1] not in ('^', '_'))]
    if not ks: return None
    k = r.choice(ks); ts[k] = r.choice(['\\hat', '\\bar', '\\tilde', '\\dot']) + '{' + ts[k] + '}'
    return detok(ts)

def n_struct(e, r):
    try: ns = nodes_of(e)
    except ValueError: return None
    ops = []
    for c, k in walk(ns):
        n = c[k]
        if n in ('^', '_'): ops.append(('flipscript', c, k))
        if n in ('\\frac', '\\binom') and args_after(c, k, 2): ops.append(('swapargs', c, k))
        if isinstance(n, str) and re.fullmatch(r'[0-9]', n): ops.append(('digit', c, k))
        if isinstance(n, str) and n in ('(', ')'): ops.append(('bracket', c, k))
        if n == '\\sqrt' and args_after(c, k, 1): ops.append(('sqrtindex', c, k))
    top = [k for k in range(len(ns)) if isinstance(ns[k], str) and re.fullmatch(r'[A-Za-z]', ns[k])]
    if top: ops += [('delete', ns, r.choice(top)), ('dup', ns, r.choice(top)), ('case', ns, r.choice(top))]
    adj = [k for k in range(len(ns) - 1) if ns[k] != ' ' and ns[k + 1] != ' ' and isinstance(ns[k], str) and isinstance(ns[k + 1], str)
           and ns[k] != ns[k + 1] and not ns[k].startswith('\\') and not ns[k + 1].startswith('\\') and ns[k] not in '^_&' and ns[k + 1] not in '^_&'
           and (k == 0 or ns[k - 1] not in ('^', '_'))]
    if adj: ops.append(('swapadj', ns, r.choice(adj)))
    if not ops: return None
    op, c, k = r.choice(ops)
    if op == 'flipscript':
        a = args_after(c, k, 1)
        other = a[0] + 1 if a else None
        while other is not None and other < len(c) and c[other] == ' ': other += 1
        c[k] = '_' if c[k] == '^' else '^'
        if other is not None and other < len(c) and c[other] == c[k]: c[other] = '_' if c[other] == '^' else '^'
        else:
            # also the case where the other script comes first: x_a^b -> x^a_b
            j = k - 2
            if j >= 0 and c[j] == c[k]: c[j] = '_' if c[j] == '^' else '^'
    elif op == 'swapargs':
        a, b = args_after(c, k, 2); c[a], c[b] = c[b], c[a]
    elif op == 'digit': c[k] = str((int(c[k]) + r.randrange(1, 10)) % 10)
    elif op == 'bracket': c[k] = {'(': '[', ')': ']'}[c[k]]
    elif op == 'sqrtindex': c.insert(k + 1, '[3]')
    elif op == 'delete': del c[k]
    elif op == 'dup': c.insert(k, c[k])
    elif op == 'case': c[k] = c[k].swapcase()
    elif op == 'swapadj': c[k], c[k + 1] = c[k + 1], c[k]
    s = ser(ns)
    return s if s != e else None

def split_top(ns, seps):
    parts = [[]]; ops = []
    depth_env = 0
    for n in ns:
        if n == '\\begin': depth_env += 1
        if n == '\\end': depth_env -= 1
        if depth_env == 0 and isinstance(n, str) and n in seps and parts[-1]:
            ops.append(n); parts.append([])
        else: parts[-1].append(n)
    return parts, ops

def n_algebra(e, r):
    """algebraically equivalent, notationally different (value-preserving rewrites)"""
    try: ns = nodes_of(e)
    except ValueError: return None
    opts = []
    parts, ops = split_top(ns, set(RELS))
    if len(parts) == 2 and ops[0] in ('=', '\\ne', '\\neq', '\\equiv', '\\sim', '\\approx', '\\cong', '\\simeq'): opts.append('symrel')
    sides = parts
    for si, side in enumerate(sides):
        terms, tops = split_top(side, {'+'})
        if len(terms) >= 2 and all(o == '+' for o in tops): opts.append(('commute', si))
    if any(c[k] == '\\frac' and args_after(c, k, 2) for c, k in walk(ns)): opts.append('frac2slash')
    if any(isinstance(c[k], str) and re.fullmatch(r'[A-Za-z]', c[k]) and k + 2 < len(c) and c[k + 1] == '^' and c[k + 2] == '2' for c, k in walk(ns)): opts.append('square')
    if re.search(r'(?<![\\a-zA-Z0-9.])([2-9])([a-zA-Z])(?![a-zA-Z])', e): opts.append('coefmove')
    if re.search(r'\\sqrt\{', e): opts.append('sqrtpow')
    if re.search(r'e\^\{', e): opts.append('exp')
    if not opts: return None
    o = r.choice(opts)
    if o == 'symrel':
        new = parts[1] + [' ', ops[0], ' '] + parts[0]
        return ser(new)
    if isinstance(o, tuple):
        si = o[1]; terms, tops = split_top(sides[si], {'+'})
        i, j = r.sample(range(len(terms)), 2); terms[i], terms[j] = terms[j], terms[i]
        side = []
        for t, term in enumerate(terms):
            if t: side.append('+')
            side += term
        new = []
        for t, s2 in enumerate(sides):
            if t: new.append(ops[t - 1])
            new += side if t == si else s2
        s = ser(new); return s if s != e else None
    if o == 'frac2slash':
        spots = [(c, k) for c, k in walk(ns) if c[k] == '\\frac' and args_after(c, k, 2)]
        c, k = r.choice(spots); a, b = args_after(c, k, 2)
        A = c[a].kids if isinstance(c[a], G) else [c[a]]; B = c[b].kids if isinstance(c[b], G) else [c[b]]
        wrap = lambda X: (['('] + clone(X) + [')']) if len([x for x in X if x != ' ']) > 1 else clone(X)
        c[k:b + 1] = [G(wrap(A) + ['/'] + wrap(B))]
        return ser(ns)
    if o == 'square':
        for c, k in walk(ns):
            if isinstance(c[k], str) and re.fullmatch(r'[A-Za-z]', c[k]) and k + 2 < len(c) and c[k + 1] == '^' and c[k + 2] == '2':
                v = c[k]; c[k:k + 3] = [v, ' ', '\\cdot', ' ', v]; return ser(ns)
    if o == 'coefmove':
        return re.sub(r'(?<![\\a-zA-Z0-9.])([2-9])([a-zA-Z])(?![a-zA-Z])', r'\2 \\cdot \1', e, count=1)
    if o == 'sqrtpow':
        m = re.search(r'\\sqrt\{', e); g = matchbrace(e, m.end() - 1)
        if g is None: return None
        return e[:m.start()] + '(' + e[m.end():g] + ')^{1/2}' + e[g + 1:]
    if o == 'exp':
        m = re.search(r'e\^\{', e); g = matchbrace(e, m.end() - 1)
        if g is None: return None
        return e[:m.start()] + '\\exp(' + e[m.end():g] + ')' + e[g + 1:]
    return None

def matchbrace(s, i):
    d = 0; j = i
    while j < len(s):
        if s[j] == '\\': j += 2; continue
        if s[j] == '{': d += 1
        elif s[j] == '}':
            d -= 1
            if d == 0: return j
        j += 1
    return None

def n_env(e, r):
    """nested environments, matrices, accents and delimiters: changes that alter the arrangement"""
    m = list(re.finditer(r'\\begin\{(pmatrix|bmatrix|vmatrix|Vmatrix|Bmatrix|matrix|cases|aligned|array|smallmatrix)\}', e))
    if m:
        x = r.choice(m); env = x.group(1)
        if env in MATRIX_DELIM:
            other = r.choice([k for k in MATRIX_DELIM if k != env])
            return re.sub(r'\\(begin|end)\{' + env + r'\}', lambda y: '\\' + y.group(1) + '{' + other + '}', e)
        body_end = e.find('\\end{' + env + '}', x.end())
        if body_end < 0: return None
        body = e[x.end():body_end]
        rows = re.split(r'\\\\', body)
        if len(rows) >= 2:
            rows[0], rows[1] = rows[1], rows[0]
            return e[:x.end()] + '\\\\'.join(rows) + e[body_end:]
        return None
    ts = tokens(e)
    ks = [k for k, t in enumerate(ts) if t in ('\\left', '\\right') and k + 1 < len(ts)]
    if ks:
        k = r.choice(ks); d = ts[k + 1]
        ts[k + 1] = {'(': '[', ')': ']', '[': '(', ']': ')', '\\{': '(', '\\}': ')', '|': '\\|', '\\|': '|', '\\langle': '(', '\\rangle': ')'}.get(d, d)
        if ts[k + 1] != d: return detok(ts)
    # wrap in a matrix / cases environment (a different arrangement)
    return r.choice(['\\begin{pmatrix}' + e + '\\end{pmatrix}', '\\begin{cases}' + e + '\\end{cases}', '\\left(' + e + '\\right)'])

def n_delim_size(e, r):
    ts = tokens(e); ks = [k for k, t in enumerate(ts) if t in ('(', ')', '[', ']', '|') and (k == 0 or ts[k - 1] not in ('\\left', '\\right', '\\bigl', '\\bigr', '\\Bigl', '\\Bigr', '\\big', '\\Big', '\\biggl', '\\biggr'))]
    if not ks: return None
    k = r.choice(ks); t = ts[k]
    ts[k] = r.choice(['\\Bigl', '\\biggl'] if t in '([' else ['\\Bigr', '\\biggr'] if t in ')]' else ['\\Big', '\\bigg']) + t
    return detok(ts)

def n_rare(e, r):
    ts = tokens(e)
    choice = r.choice(['wrap', 'overset', 'not', 'stackrel'])
    rels = [k for k, t in enumerate(ts) if t in ('=', '\\le', '\\ge', '\\leq', '\\geq', '<', '>', '\\in', '\\subset', '\\sim')]
    if choice in ('overset', 'stackrel') and rels:
        k = r.choice(rels); ts[k] = ('\\overset{\\text{def}}{' if choice == 'overset' else '\\stackrel{!}{') + ts[k] + '}'
        return detok(ts)
    if choice == 'not' and rels:
        k = r.choice(rels); ts[k] = '\\not' + ts[k]; return detok(ts)
    try: ns = nodes_of(e)
    except ValueError: return None
    if not ns: return None
    k = r.randrange(len(ns))
    if ns[k] in ('^', '_', ' ') or isinstance(ns[k], str) and ns[k].startswith('\\') and ns[k] in ARITY: return None
    if k > 0 and isinstance(ns[k - 1], str) and (ns[k - 1] in ('^', '_') or ns[k - 1] in ARITY or ns[k - 1] in ('\\left', '\\right')): return None
    ns[k] = G([r.choice(RARE_NEG), G([ns[k]])])
    return ser(ns)

def p_rare(e, r):
    """rare commands that should not change what is printed (TeX: invisible or class-only)"""
    try: ns = nodes_of(e)
    except ValueError: return None
    if not ns: return None
    o = r.choice(['mathstrut', 'mathord', 'vphantom', 'smash_none'])
    if o == 'mathstrut': return e + '\\mathstrut'
    if o == 'vphantom': return e + '\\vphantom{x}'
    ks = [k for k in range(len(ns)) if isinstance(ns[k], str) and re.fullmatch(r'[A-Za-z0-9]', ns[k]) and (k == 0 or not (isinstance(ns[k - 1], str) and (ns[k - 1] in ('^', '_') or ns[k - 1].startswith('\\')))) and (k + 1 >= len(ns) or ns[k + 1] not in ('^', '_', "'"))]
    if not ks: return None
    k = r.choice(ks)
    ns[k] = G(['\\mathord', G([ns[k]])]) if o == 'mathord' else G([ns[k]])
    return ser(ns)

def m_malformed(e, r):
    o = r.choice(['truncate', 'dropclose', 'dropopen', 'trailing', 'misspell', 'stray', 'dropright', 'dropend'])
    if o == 'truncate' and len(e) > 3:
        ts = tokens(e)
        if len(ts) > 2: k = r.randrange(1, len(ts) - 1); return detok(ts[:k])
    if o == 'dropclose':
        ks = [m.start() for m in re.finditer(r'(?<!\\)\}', e)]
        if ks: k = r.choice(ks); return e[:k] + e[k + 1:]
    if o == 'dropopen':
        ks = [m.start() for m in re.finditer(r'(?<!\\)\{', e)]
        if ks: k = r.choice(ks); return e[:k] + e[k + 1:]
    if o == 'trailing': return e + r.choice(['^', '_', '\\', '\\frac{', '\\sqrt'])
    if o == 'misspell':
        ms = list(re.finditer(r'\\([a-zA-Z]{2,})', e))
        if ms:
            m = r.choice(ms); w = m.group(1); w2 = w[:-1] if r.random() < 0.5 else w + w[-1]
            return e[:m.start()] + '\\' + w2 + e[m.end():]
    if o == 'stray':
        ts = tokens(e); k = r.randrange(len(ts) + 1); return detok(ts[:k] + [r.choice(['}', '&', '\\right)', '\\end{matrix}'])] + ts[k:])
    if o == 'dropright' and '\\right' in e:
        m = r.choice(list(re.finditer(r'\\right(\\[a-zA-Z]+|\\.|.)', e))); return e[:m.start()] + e[m.end():]
    if o == 'dropend' and '\\end{' in e:
        m = r.choice(list(re.finditer(r'\\end\{[a-zA-Z*]+\}', e))); return e[:m.start()] + e[m.end():]
    return e[:max(1, len(e) // 2)]

NEG = {'variant': n_variant, 'fontswap': n_fontswap, 'accent': n_accent, 'struct': n_struct, 'algebra': n_algebra,
       'env': n_env, 'delimsize': n_delim_size, 'rare_neg': n_rare}

# ---------- plan: about 20 cases per expression ----------
PLAN = [('self', 1), ('pos1', 5), ('posmulti', 3), ('glyph_font', 2), ('struct', 2), ('algebra', 2), ('envdelim', 2),
        ('malformed', 2), ('rare', 1)]

def apply_pos(e, r, n):
    s = e; used = []
    names = list(POS_SINGLE)
    for _ in range(n * 4):
        if len(used) >= n: break
        name = r.choice(names)
        if name in used: continue
        t = POS_SINGLE[name](s, r)
        if t and t != s: s = t; used.append(name)
    return (s, used) if used else (None, used)

def cases_for(eid, e, seed):
    r = random.Random(seed)
    out = []; seen = {e: 'self'}
    def add(fam, sub, intent, s):
        if s is None or len(s) > 1500: return False
        if s in seen and fam != 'self': return False
        seen[s] = fam
        out.append({'cid': '%s.%02d' % (eid, len(out)), 'eid': eid, 'fam': fam, 'sub': sub, 'intent': intent, 'input': s}); return True
    add('self', 'exact', 'same', e)
    for fam, n in PLAN[1:]:
        made = 0; tries = 0
        while made < n and tries < n * 8:
            tries += 1
            if fam == 'pos1':
                name = r.choice(list(POS_SINGLE)); s = POS_SINGLE[name](e, r); sub = name
                intent = 'oracle' if name == 'leftright' else 'same'
            elif fam == 'posmulti':
                s, used = apply_pos(e, r, r.randint(2, 4)); sub = '+'.join(used)
                intent = 'oracle' if 'leftright' in used else 'same'
                if len(used) < 2: s = None
            elif fam == 'glyph_font':
                name = r.choice(['variant', 'fontswap', 'accent', 'fontdecl', 'textfont'])
                s = (NEG.get(name) or POS_SINGLE.get(name))(e, r); sub = name
                intent = 'diff' if name in NEG else 'same'
            elif fam == 'struct': s = n_struct(e, r); sub = 'struct'; intent = 'diff'
            elif fam == 'algebra': s = n_algebra(e, r); sub = 'algebra'; intent = 'diff'
            elif fam == 'envdelim':
                name = r.choice(['env', 'delimsize', 'matrix', 'leftright', 'accent'])
                s = (NEG.get(name) or POS_SINGLE.get(name))(e, r); sub = name
                intent = {'env': 'diff', 'delimsize': 'diff', 'matrix': 'same', 'leftright': 'oracle', 'accent': 'diff'}[name]
            elif fam == 'malformed': s = m_malformed(e, r); sub = 'malformed'; intent = 'malformed'
            elif fam == 'rare':
                if r.random() < 0.5: s = p_rare(e, r); sub = 'rare_pos'; intent = 'same'
                else: s = n_rare(e, r); sub = 'rare_neg'; intent = 'diff'
            if add(fam, sub, intent, s): made += 1
    # top up to 20 with further single and multiple positive/negative transformations
    tries = 0
    while len(out) < 20 and tries < 60:
        tries += 1
        if r.random() < 0.5:
            s, used = apply_pos(e, r, r.randint(1, 3)); add('posmulti' if len(used) > 1 else 'pos1', '+'.join(used), 'oracle' if 'leftright' in used else 'same', s)
        else:
            name = r.choice(list(NEG)); add('topup_neg', name, 'diff', NEG[name](e, r))
    return out

if __name__ == '__main__':
    import sys, json
    r = random.Random(1)
    for e in sys.argv[1:]:
        for c in cases_for('x', e, 7): print(c['fam'], c['sub'], c['intent'], '|', c['input'])
