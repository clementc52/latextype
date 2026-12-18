# TeX oracle: labels for the held-out experiment, independent of the validator.
#
# Policy P-2. The game's published notation policy (the POLICY text at the top of canon.js, written before this
# experiment) restated as rules this oracle applies on its own, without any of the validator's code:
#   1. style is not notation: \displaystyle \textstyle \limits \nolimits are removed; \dfrac \tfrac read as \frac,
#      \dbinom \tbinom as \binom
#   2. delimiter sizing is not notation: \left \right \middle \big \Big \bigg \Bigg (and their l/r/m forms) are
#      removed, null delimiters (\left.) with them; pmatrix bmatrix Bmatrix vmatrix Vmatrix are read as their amsmath
#      definitions (a delimiter, matrix, delimiter) before that
#   3. wide and narrow forms of the same accent are one accent: \widehat reads as \hat, \widetilde as \tilde
#   4. spacing under 0.5em is not notation; \quad and \qquad are one "gap" each, and adjacent gaps merge into one
#   4b. upright one-word text is upright math: \text \textrm \textup \textnormal \mbox \operatorname of one word
#      (letters or digits) read as \mathrm of that word
#   4c. structure the glyph stream alone cannot show: every alignment cell (matrices, arrays, aligned, cases) begins
#      with an invisible marker, so empty cells, columns and rows count; a rule (fraction bar, overline, root) is
#      described by the glyphs of the box that holds it (from the DVI box nesting), not by its width
#   5. phantoms (\phantom \hphantom \vphantom \mathstrut) are refused input: never the same answer
#   Then: two inputs are the SAME answer iff LaTeX (pdfTeX, article class, amsmath amssymb amsfonts mathrsfs bm mathtools
#   upgreek cancel braket gensymb stmaryrd esint textcomp) typesets both in display style to the same sequence of glyphs
#   (font, size, character), rules (thickness) and gaps, in the same order, with the same relative vertical arrangement
#   (levels compared by rank, positions within 0.5 pt merged, the baseline marked). Horizontal positions are ignored.
#   An input that TeX reports an error for, or that is structurally unbalanced, is MALFORMED: never the same answer.
#   Not modelled (documented limitation): word spaces inside text arguments (canon-4 keeps a space next to a letter).
# Usage: oracle.py <in.jsonl with {"k": key, "s": latex}> <out.jsonl>   (keys are arbitrary strings)
import sys, os, re, json, subprocess, tempfile, hashlib, shutil, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dvi import read_dvi

HERE = os.path.dirname(os.path.abspath(__file__))
PREAMBLE = r'''\documentclass{article}
\usepackage{amsmath,amssymb,amsfonts,mathrsfs,bm,mathtools,upgreek,cancel,braket,gensymb,stmaryrd,esint,textcomp}
\pagestyle{empty}
\begin{document}
'''
UNSAFE = re.compile(r'\\(input|include|openin|openout|write|read|immediate|special|csname|endcsname|def|edef|gdef|xdef|let|futurelet|catcode|'
                    r'expandafter|afterassignment|aftergroup|shipout|output|loop|newcommand|renewcommand|providecommand|usepackage|'
                    r'documentclass|jobname|errmessage|message|batchmode|scrollmode|errorstopmode|nonstopmode|endinput|dump|'
                    r'count|dimen|skip|toks|setbox|end(?![a-zA-Z{])|begin(?![a-zA-Z{])|Cb|Ce|'
                    r'document|pagestyle|clearpage|newpage|'
                    r'scantokens|'
                    r'showbox|show|showthe|tracing[a-z]*|errorcontextlines|globaldefs|endlinechar|newlinechar|everymath|everydisplay|'
                    r'everyhbox|everyvbox|everypar|mathcode|delcode|sfcode|lccode|uccode|font|fontdimen|hyphenchar|skewchar|'
                    r'nullfont|textfont|scriptfont|scriptscriptfont|mathchardef|chardef|countdef|dimendef|skipdef|toksdef|'
                    r'futurelet|ifx|ifcat|if|else|fi|or|ifcase|ifnum|ifdim|ifodd|ifvmode|ifhmode|ifmmode|ifinner|ifvoid|ifhbox|'
                    r'ifvbox|ifeof|iftrue|iffalse|global|long|outer|protected)(?![a-zA-Z])')
STYLE = re.compile(r'\\(displaystyle|textstyle|limits|nolimits)(?![a-zA-Z])')

DELIM = re.compile(r'\\(left|right|middle|bigl|bigr|bigm|Bigl|Bigr|Bigm|biggl|biggr|biggm|Biggl|Biggr|Biggm|big|Big|bigg|Bigg)(?![a-zA-Z])\s*(\.)?')
PHANTOM = re.compile(r'\\(phantom|hphantom|vphantom|mathstrut)(?![a-zA-Z])')
MATD = {'pmatrix': ('(', ')'), 'bmatrix': ('[', ']'), 'Bmatrix': ('\\{', '\\}'), 'vmatrix': ('|', '|'), 'Vmatrix': ('\\|', '\\|')}
CELL = r'\vrule height4sp depth0sp width5sp\relax '
GAP = r'\vrule height2sp depth0sp width3sp\relax '
def policy(s):
    s = STYLE.sub(' ', s)
    for env, (l, r) in MATD.items():   # amsmath defines these as \left l \begin{matrix} ... \end{matrix} \right r
        s = re.sub(r'\\begin\s*\{' + env + r'\}', lambda m: l + '\\begin{matrix}', s)
        s = re.sub(r'\\end\s*\{' + env + r'\}', lambda m: '\\end{matrix}' + r, s)
    s = DELIM.sub(' ', s)
    s = re.sub(r'\\widehat(?![a-zA-Z])', r'\\hat', s); s = re.sub(r'\\widetilde(?![a-zA-Z])', r'\\tilde', s)
    s = re.sub(r'\\q?quad(?![a-zA-Z])', lambda m: GAP, s)
    if '&' in s or '\\begin' in s:
        # every alignment cell starts with a marker, so empty cells and the number of columns and rows count
        s = re.sub(r'(?<!\\)((?:\\\\)*)&', lambda m: m.group(1) + '&' + CELL, s)
        s = re.sub(r'\\\\(\s*\[[^\]]*\])?', lambda m: m.group(0) + CELL, s)
        s = re.sub(r'\\begin\s*\{(array|alignedat|subarray)\}(\s*\[[a-z]\])?\s*\{[^{}]*\}|\\begin\s*\{(matrix|smallmatrix|aligned|gathered|cases|split)\}(\s*\[[a-z]\])?', lambda m: m.group(0) + CELL, s)
    s = re.sub(r'\\(text|textrm|textup|textnormal|mbox|operatorname)\s*\{\s*([A-Za-z0-9]+)\s*\}', lambda m: '\\mathrm{' + m.group(2) + '}', s)
    s = re.sub(r'\\[dt]frac(?![a-zA-Z])', r'\\frac', s)
    s = re.sub(r'\\[dt]binom(?![a-zA-Z])', r'\\binom', s)
    return s

def structural(s):
    """own pre-check of facts TeX would also reject; returns reason or None"""
    d = 0; i = 0
    while i < len(s):
        c = s[i]
        if c == '\\': i += 2; continue
        if c == '%': return 'comment char'
        if c == '{': d += 1
        elif c == '}':
            d -= 1
            if d < 0: return 'stray }'
        i += 1
    if d: return 'unbalanced {'
    envs = re.findall(r'\\(begin|end)\s*\{([^{}]*)\}', s); st = []
    for be, name in envs:
        if be == 'begin': st.append(name)
        elif not st or st.pop() != name: return 'env mismatch'
    if st: return 'env open'
    if len(re.findall(r'\\left(?![a-zA-Z])', s)) != len(re.findall(r'\\right(?![a-zA-Z])', s)): return 'left/right count'
    t = s.rstrip(' \t\n')
    if t != s and t.endswith('\\'):
        m0 = re.search(r'(\\+)$', t)
        if len(m0.group(1)) % 2 == 1: t = t + ' '   # a control space '\ ' at the end is a complete command
    m = re.search(r'(\\+)$', t)
    if m and len(m.group(1)) % 2 == 1: return 'trailing'
    if re.search(r'(?<!\\)[\^_]$', t): return 'trailing'
    if '\n\n' in s or '#' in s.replace('\\#', ''): return 'par or #'
    return None

def fingerprint(page, fonts):
    gaps = set(r[0] for r in page['r'] if r[3] == 2 and r[4] == 3)
    cells = [r[0] for r in page['r'] if r[3] == 4 and r[4] == 5]
    G = page['g']
    def cover(r):   # the glyphs of the box that holds the rule (fraction: numerator and denominator; overline/root: the body)
        st, en = r[5]
        return ':%d-%d' % (st - r[0], en - 1 - r[0]) if en > st else ':none'
    rules = [r for r in page['r'] if not (r[3] == 2 and r[4] == 3) and not (r[3] == 4 and r[4] == 5)]
    page = dict(page, r=[r[:5] + (cover(r),) for r in rules] + [(g, 0, None, 'GAP', 0, '') for g in sorted(gaps)] + [(g, 0, None, 'CELL', 0, '') for g in cells])
    anchor = [r for r in page['r'] if r[3] == 1 and r[4] == 1]
    page = dict(page, r=[r for r in page['r'] if not (r[3] == 1 and r[4] == 1)])
    base = anchor[0][2] if anchor else None
    vs = sorted(set([g[3] for g in page['g']] + [r[2] for r in page['r'] if r[2] is not None] + ([base] if base is not None else [])))
    level = {}; lv = -1; prev = None
    for v in vs:
        if prev is None or v - prev > 32768: lv += 1
        level[v] = lv; prev = v
    items = ['B%d' % level[base]] if base is not None else []
    ri = 0; rules = sorted(page['r'], key=lambda r: (r[0], r[3] != 'CELL'))
    for gi, g in enumerate(page['g']):
        while ri < len(rules) and rules[ri][0] <= gi:
            items.append(ritem(rules[ri], level)); ri += 1
        f = fonts[g[0]]
        items.append('%s@%d:%d:%d' % (f[0], round(f[1] / 65536), g[1], level[g[3]]))
    while ri < len(rules):
        items.append(ritem(rules[ri], level)); ri += 1
    out = []
    for it in items:
        if it == 'GAP' and out and out[-1] == 'GAP': continue
        out.append(it)
    return ' '.join(out)

def ritem(r, level):
    if r[3] in ('GAP', 'CELL'): return r[3]
    return 'R%d:%d%s' % (level[r[2]], round(r[3] / 6554), r[5])

SENT = 10_000_000
def build_fmt():
    """dump the preamble into a format (mylatexformat) so each TeX run starts in ~50 ms; rebuilt when the preamble changes"""
    d = os.path.join(HERE, 'fmt'); os.makedirs(d, exist_ok=True)
    h = hashlib.sha256(PREAMBLE.encode()).hexdigest()[:16]
    stamp = os.path.join(d, 'orc.stamp')
    if os.path.exists(stamp) and open(stamp).read() == h and os.path.exists(os.path.join(d, 'orc.fmt')): return
    open(os.path.join(d, 'orcpre.tex'), 'w').write(PREAMBLE + '\\end{document}\n')
    subprocess.run(['etex', '-ini', '-interaction=nonstopmode', '-jobname=orc', '&latex', 'mylatexformat.ltx', 'orcpre.tex'], cwd=d,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    open(stamp, 'w').write(h)
build_fmt()
def run_chunk(items, workdir, timeout=None):
    """items: list of (idx, tex). Every case is followed by a sentinel case 'x'. A case's result is trusted only if the
    sentinel before it came out clean (so an earlier error cannot have leaked into it). Returns (results, untrusted idx list)
    or ({}, 'timeout')."""
    body = []
    for i, t in items:
        for n, x in ((i, t), (SENT + i, 'x')):
            body.append('\\message{[@@%d]}\\count0=%d\\relax\\setbox0=\\hbox\\bgroup\\vrule height1sp depth0sp width1sp\\begingroup$\\displaystyle %s$\\endgroup\\egroup\\shipout\\box0 \\message{[@@/%d]}\\setbox2=\\vbox{\\indent\\par}\n' % (n, n, x, n))
    tex = PREAMBLE + ''.join(body) + '\\end{document}\n'
    open(os.path.join(workdir, 'c.tex'), 'w').write(tex)
    for f in ('c.dvi', 'c.log'):
        try: os.remove(os.path.join(workdir, f))
        except FileNotFoundError: pass
    # run TeX, watching its terminal output; a case that makes no progress for STALL seconds is a loop: kill TeX,
    # mark that case as an error (timeout) and send the rest back for another run
    if not os.path.exists(os.path.join(workdir, 'orc.fmt')): shutil.copy(os.path.join(HERE, 'fmt', 'orc.fmt'), workdir)
    import select as _sel
    p = subprocess.Popen(['latex', '-fmt=orc', '-no-shell-escape', '-interaction=nonstopmode', '-file-line-error', 'c.tex'],
                         cwd=workdir, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                         env=dict(os.environ, openout_any='p', openin_any='p', max_print_line='100000', error_line='254', half_error_line='238'))
    buf = b''; last = time.time(); STALL = 4.0
    while True:
        r, _, _ = _sel.select([p.stdout], [], [], 0.5)
        if r:
            chunk_ = os.read(p.stdout.fileno(), 65536)
            if not chunk_: break
            buf += chunk_; last = time.time()
        elif p.poll() is not None: break
        if time.time() - last > STALL:
            p.kill(); p.wait()
            marks = re.findall(rb'\[@@(/?)(\d+)\]', buf)
            opened = [int(n) for sl, n in marks if not sl]; closed = set(int(n) for sl, n in marks if sl)
            cul = next((n for n in reversed(opened) if n not in closed), None)
            if cul is not None and cul >= SENT: cul -= SENT   # a sentinel can only hang because the case before it leaked
            if cul is None: return {}, 'timeout'
            return {cul: ('err', 'timeout: TeX made no progress')}, [i for i, _ in items if i != cul]
    p.wait()
    lp = os.path.join(workdir, 'c.log')
    log = open(lp, errors='replace').read() if os.path.exists(lp) else ''
    pages = {}
    if os.path.exists(os.path.join(workdir, 'c.dvi')):
        try:
            ps, fonts = read_dvi(os.path.join(workdir, 'c.dvi'))
            for p in ps: pages[p['n']] = fingerprint(p, fonts)
        except Exception:
            pages = {}
    errs = {}; opened = set(); closed = set(); cur = None; last = None
    for m in re.finditer(r'\[@@(/?)(\d+)\]|^(?:\./)?c\.tex:\d+: (.*)$|^! (.*)$|Missing character: There is no (.*)$', log, re.M):
        if m.group(2):
            n = int(m.group(2))
            if m.group(1): closed.add(n); cur = None
            else: opened.add(n); cur = n; last = n
        else:
            msg = m.group(3) or m.group(4) or ('missing char ' + (m.group(5) or ''))
            tgt = cur if cur is not None else last
            if tgt is not None: errs.setdefault(tgt, msg)
    sent_fp = None
    def sent_ok(j):
        nonlocal sent_fp
        k = SENT + j
        if k not in opened or k not in closed or k in errs or k not in pages: return False
        if sent_fp is None: sent_fp = pages[k]
        return pages[k] == sent_fp
    res = {}; untrusted = []; prev = None
    for i, t in items:
        trusted = prev is None or sent_ok(prev)
        prev = i
        if not trusted or i not in opened or i not in closed:
            untrusted.append(i); continue
        if i in errs: res[i] = ('err', errs[i][:120]); continue
        if i not in pages: untrusted.append(i); continue
        res[i] = ('ok', pages[i])
    return res, untrusted

def oracle(strings, chunk=500, log=None):
    """strings: list of LaTeX strings (already unique). Returns list of ('ok', fp) | ('err', msg) | ('unsupported', why)."""
    out = [None] * len(strings); todo = []
    for i, s in enumerate(strings):
        if UNSAFE.search(s): out[i] = ('unsupported', 'oracle-unsafe command'); continue
        if PHANTOM.search(s): out[i] = ('err', 'policy: phantom refused'); continue
        why = structural(s)
        if why: out[i] = ('err', 'structure: ' + why); continue
        todo.append((i, s))
    # pass 1: the input exactly as typed must be accepted by TeX (otherwise it is malformed)
    raw = run_all(todo, chunk, log)
    todo2 = []
    for i, s in todo:
        v = raw[i]
        if v[0] != 'ok': out[i] = v; continue
        p = policy(s)
        if p == s: out[i] = v; continue
        why = structural(p)
        if why: out[i] = ('unsupported', 'policy rewrite broke structure: ' + why); continue
        todo2.append((i, p))
    # pass 2: the policy-normalised form gives the fingerprint
    norm = run_all(todo2, chunk, log)
    for i, _ in todo2:
        v = norm[i]
        out[i] = v if v[0] == 'ok' else ('unsupported', 'policy rewrite not typeset: ' + v[1][:60])
    return out

def run_all(todo, chunk, log):
    out = {}
    wd = tempfile.mkdtemp(prefix='orc-')
    shutil.copy(os.path.join(HERE, 'fmt', 'orc.fmt'), wd)
    SIZES = [chunk, 100, 10, 1]
    queues = [list(todo), [], [], []]   # queue k holds items that have been in k untrusted runs
    while any(queues):
        lvl = next(k for k in range(4) if queues[k])
        part = queues[lvl][:SIZES[lvl]]; del queues[lvl][:len(part)]
        res, bad = run_chunk(part, wd)
        if bad == 'timeout':   # no culprit identified: treat all as untrusted
            bad = [i for i, _ in part]; res = {}
            if len(part) == 1: out[part[0][0]] = ('err', 'timeout'); continue
        for i, v in res.items(): out[i] = v
        timeout_run = any(v[0] == 'err' and v[1].startswith('timeout') for v in res.values())
        bset = set(bad)
        rest = [x for x in part if x[0] in bset and x[0] not in out]
        if lvl == 3 and rest and not timeout_run:
            for x in rest: out[x[0]] = ('err', 'no output')
            continue
        # after a loop was found, the others go back to the same level (they did nothing wrong)
        queues[lvl if timeout_run else min(lvl + 1, 3)] += rest
    shutil.rmtree(wd, ignore_errors=True)
    return out

if __name__ == '__main__':
    rows = [json.loads(l) for l in open(sys.argv[1])]
    res = oracle([r['s'] for r in rows], log=sys.stderr)
    with open(sys.argv[2], 'w') as f:
        for r, v in zip(rows, res): f.write(json.dumps({'k': r['k'], 'st': v[0], 'v': v[1]}) + '\n')
