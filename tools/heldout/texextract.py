# Extract equations (mainly from proof environments) from arXiv source archives.
import sys, os, io, re, json, tarfile, gzip, random
random.seed(3)
MAXEQ = 150

def read_sources(fn):
    raw = open(fn, 'rb').read()
    if raw[:4] == b'%PDF': return ''
    try: data = gzip.decompress(raw)
    except Exception: data = raw
    texts = []
    try:
        with tarfile.open(fileobj=io.BytesIO(data)) as tf:
            for m in tf.getmembers():
                if m.isfile() and m.name.lower().endswith(('.tex', '.ltx')) and m.size < 3_000_000:
                    texts.append(tf.extractfile(m).read().decode('utf-8', 'replace'))
    except tarfile.TarError:
        t = data.decode('utf-8', 'replace')
        if '\\begin' in t or '\\documentclass' in t: texts.append(t)
    return '\n'.join(texts)

def strip_comments(t):
    return re.sub(r'(?<!\\)%.*', '', t)

def group(s, i):
    """s[i] == '{' -> (content, index after closing brace) or None"""
    if i >= len(s) or s[i] != '{': return None
    d = 0; j = i
    while j < len(s):
        c = s[j]
        if c == '\\': j += 2; continue
        if c == '{': d += 1
        elif c == '}':
            d -= 1
            if d == 0: return s[i+1:j], j + 1
        j += 1
    return None

def skipws(s, i):
    while i < len(s) and s[i] in ' \t\n': i += 1
    return i

def parse_macros(t):
    M = {}
    for m in re.finditer(r'\\(?:re)?newcommand\*?|\\providecommand\*?|\\DeclareRobustCommand\*?', t):
        i = skipws(t, m.end())
        if i < len(t) and t[i] == '{':
            g = group(t, i)
            if not g: continue
            name, i = g[0].strip(), g[1]
        else:
            mm = re.match(r'\\[a-zA-Z]+', t[i:])
            if not mm: continue
            name, i = mm.group(0), i + mm.end()
        if not re.fullmatch(r'\\[a-zA-Z]+', name): continue
        i = skipws(t, i); n = 0; default = None
        mm = re.match(r'\[(\d)\]', t[i:])
        if mm: n = int(mm.group(1)); i = skipws(t, i + mm.end())
        if t[i:i+1] == '[':
            k = t.find(']', i)
            if k < 0: continue
            default = t[i+1:k]; i = skipws(t, k + 1)
        g = group(t, i)
        if not g: continue
        M[name] = (n, default, g[0])
    for m in re.finditer(r'\\def\s*(\\[a-zA-Z]+)((?:#\d)*)\s*\{', t):
        g = group(t, m.end() - 1)
        if g: M[m.group(1)] = (len(m.group(2)) // 2, None, g[0])
    for m in re.finditer(r'\\DeclareMathOperator(\*?)\s*\{?\s*(\\[a-zA-Z]+)\s*\}?\s*\{', t):
        g = group(t, m.end() - 1)
        if g: M[m.group(2)] = (0, None, '\\operatorname%s{%s}' % (m.group(1), g[0]))
    # don't let papers redefine things KaTeX already knows in odd ways that break typing expectations
    for k in list(M):
        if re.search(r'\\(ensuremath|xspace|mbox|hbox|ifmmode|else|fi|expandafter|csname|newcommand|def|let|protect|relax|color|textcolor|hspace|vspace|kern)\b', M[k][2]):
            body = re.sub(r'\\(ensuremath|xspace|protect|relax)\b', '', M[k][2])
            if re.search(r'\\(ifmmode|else|fi|expandafter|csname|newcommand|def|let|color|textcolor|hspace|vspace|kern)\b', body): del M[k]; continue
            M[k] = (M[k][0], M[k][1], body)
    return M

def expand(s, M, depth=0):
    if depth > 8 or not M: return s
    out = []; i = 0; changed = False
    while i < len(s):
        if s[i] == '\\':
            mm = re.match(r'\\([a-zA-Z]+)', s[i:])
            if mm and mm.group(0) in M:
                n, default, body = M[mm.group(0)]; j = i + mm.end(); args = []
                if default is not None:
                    jj = skipws(s, j)
                    if s[jj:jj+1] == '[':
                        k = s.find(']', jj); args.append(s[jj+1:k]); j = k + 1
                    else: args.append(default)
                ok = True
                while len(args) < n:
                    j = skipws(s, j)
                    if j >= len(s): ok = False; break
                    if s[j] == '{':
                        g = group(s, j)
                        if not g: ok = False; break
                        args.append(g[0]); j = g[1]
                    elif s[j] == '\\':
                        m2 = re.match(r'\\([a-zA-Z]+|.)', s[j:]); args.append(m2.group(0)); j += m2.end()
                    else: args.append(s[j]); j += 1
                if not ok: return None
                b = body
                for k, a in enumerate(args): b = b.replace('#%d' % (k + 1), a)
                nxt = s[j:j+1]
                if re.match(r'\\[a-zA-Z]+$', b) and nxt.isalpha(): b += ' '
                out.append(b); i = j; changed = True; continue
            if mm: out.append(mm.group(0)); i += mm.end(); continue
            out.append(s[i:i+2]); i += 2; continue
        out.append(s[i]); i += 1
    r = ''.join(out)
    return expand(r, M, depth + 1) if changed else r

DISP = r'equation\*?|align\*?|eqnarray\*?|gather\*?|multline\*?|displaymath|flalign\*?|alignat\*?'
DISP_RE = re.compile(r'\\begin\{(' + DISP + r')\}(?:\{\d+\})?(.*?)\\end\{\1\}|\\\[(.*?)\\\]|\$\$(.*?)\$\$', re.S)
INL_RE = re.compile(r'(?<![\\$])\$([^$]+?)\$(?!\$)|\\\((.+?)\\\)', re.S)
DROP = re.compile(r'\\(ref|eqref|cite|label|hyperref|autoref|cref|Cref|footnote|url|href|text(?:bf|it)?\{[^}]*(?:see|by|from|since|where|eq\.)|intertext|shortintertext|substack|tikz|xymatrix|begin\{(?:tikz|picture|array\}\{[^}]*\|))')

def clean(e):
    e = re.sub(r'\\(label|tag\*?)\s*\{[^{}]*\}', '', e)
    e = re.sub(r'\\(nonumber|notag|qedhere|hfill|displaystyle|allowdisplaybreaks|nopagebreak|linebreak|noindent|medskip|smallskip|bigskip)\b', '', e)
    e = re.sub(r'\\(vspace|hspace)\*?\{[^{}]*\}', '', e)
    e = ' '.join(e.split())
    e = e.strip()
    for _ in range(4):
        e2 = re.sub(r'(\\[,;:! ]|\\q?quad|~|\s)+$', '', e)
        e2 = re.sub(r'(?<!\\)[.,;:]$', '', e2).strip()
        if e2.endswith('\\\\'): e2 = e2[:-2]
        if e2 == e: break
        e = e2
    return e.strip()

def amp(s):
    # drop alignment '&' only outside inner environments (matrices, cases keep theirs)
    out = []; d = 0; i = 0
    while i < len(s):
        if s.startswith('\\begin{', i): d += 1
        elif s.startswith('\\end{', i): d -= 1
        if s[i] == '\\': out.append(s[i:i+2]); i += 2; continue
        if s[i] == '&' and d == 0: out.append(' '); i += 1; continue
        out.append(s[i]); i += 1
    return ''.join(out)

def rows(body):
    parts = [p for p in re.split(r'\\\\(?:\[[^\]]*\])?', body) if p.strip()]
    return parts

def from_region(txt, M, kind):
    res = []
    for m in DISP_RE.finditer(txt):
        env = m.group(1); body = m.group(2) if env else (m.group(3) or m.group(4))
        if body is None: continue
        body = expand(body, M)
        if body is None or DROP.search(body): continue
        inner = '\\begin{' in body
        rs = rows(body) if env and not inner and not env.startswith('equation') and env != 'displaymath' else [body]
        if env and env.startswith('equation') and '\\begin{split}' in body:
            b2 = body.replace('\\begin{split}', '').replace('\\end{split}', ''); rs = rows(b2)
        multi = [re.sub(r'^\{\}\s*', '', clean(amp(r))) for r in rs]
        for r in multi:
            if 6 <= len(r) <= 260 and not re.match(r'^(=|<|>|\\le|\\ge|\\leq|\\geq|\\to|\\sim|\\approx|\\lesssim|\\gtrsim|\\equiv|\\cong|\\subset|\\in|\\ne|\\neq|\\Rightarrow|\\iff|\\Leftrightarrow|\\implies|\\simeq|\\leqslant|\\geqslant|\\times|\\cdot|\\quad|\+|-|\\pm|\))(?![a-zA-Z])', r):
                res.append((r, kind + '-display'))
        if 2 <= len(rs) <= 4 and env and re.match(r'align|gather', env) and not inner:
            blk = '\\begin{aligned}' + ' \\\\ '.join(clean(r) for r in rs) + '\\end{aligned}'
            if '&' not in blk: blk = blk.replace('\\begin{aligned}', '\\begin{gathered}').replace('\\end{aligned}', '\\end{gathered}')
            if len(blk) <= 420: res.append((blk, kind + '-block'))
    stripped = DISP_RE.sub(' ', txt)
    for m in INL_RE.finditer(stripped):
        e = m.group(1) or m.group(2)
        e = expand(e, M)
        if e is None or DROP.search(e): continue
        e = clean(e)
        if 8 <= len(e) <= 200 and re.search(r'[\\^_=<>]', e): res.append((e, kind + '-inline'))
    return res

PROOF_RE = re.compile(r'\\begin\{proof\}(.*?)\\end\{proof\}|\\proof\b(.*?)\\endproof|\\begin\{(?:pf|Proof|myproof|prf)\}(.*?)\\end\{(?:pf|Proof|myproof|prf)\}', re.S)

def process(fn):
    t = read_sources(fn)
    if not t: return [], 'nosrc'
    t = strip_comments(t)
    M = parse_macros(t)
    k = t.find('\\begin{document}')
    body = t[k:] if k >= 0 else t
    out = []
    proofs = [next(g for g in m.groups() if g is not None) for m in PROOF_RE.finditer(body)]
    for p in proofs: out += from_region(p, M, 'proof')
    if len([o for o in out if o[1] != 'proof-inline']) < 10:   # few proofs: also take other displayed maths
        out += [o for o in from_region(PROOF_RE.sub(' ', body), M, 'body') if o[1] != 'body-inline']
    seen = set(); uniq = []
    for e, k2 in out:
        key = re.sub(r'\s', '', e)
        if key in seen: continue
        seen.add(key); uniq.append((e, k2))
    if len(uniq) > MAXEQ:
        uniq = random.sample(uniq, MAXEQ)
    return uniq, 'proofs=%d' % len(proofs)

if __name__ == '__main__':
    papers = {p['id'].replace('/', '_'): p for p in json.load(open(sys.argv[1]))}
    done = set()
    if os.path.exists(sys.argv[3]):
        for l in open(sys.argv[3]): done.add(json.loads(l)['pid'])
    outf = open(sys.argv[3], 'a'); logf = open(sys.argv[3] + '.log', 'a')
    for f in sorted(os.listdir(sys.argv[2])):
        if not f.endswith('.bin'): continue
        pid = f[:-4]
        if pid in done: continue
        try: eqs, info = process(os.path.join(sys.argv[2], f))
        except Exception as ex: eqs, info = [], 'err ' + repr(ex)[:80]
        p = papers.get(pid, {})
        for e, k in eqs:
            outf.write(json.dumps({'pid': pid, 'id': p.get('id', pid), 'e': e, 'k': k}) + '\n')
        if not eqs: outf.write(json.dumps({'pid': pid, 'id': p.get('id', pid), 'e': None}) + '\n')
        logf.write('%s %d %s\n' % (pid, len(eqs), info))
    outf.close()
