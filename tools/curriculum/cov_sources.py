#!/usr/bin/env python3
"""Coverage inventory, step 1: collect every candidate math command and environment from the sources.

Sources (all read from local copies; paths are arguments so nothing here fetches anything):
  --katex-src     KaTeX source tree (src/symbols.js, src/macros.js, src/functions/*.js, src/environments/*.js)
  --katex-table   KaTeX docs/support_table.md (lists supported AND unsupported names with comments)
  --mathjax       MathJax-docs input/tex/macros/index.rst (command -> MathJax packages)
  --texmf         TeX Live texmf-dist (fontmath.ltx, amssymb.sty, amsmath.sty, amsopn.sty: \\DeclareMathSymbol etc.)
  --bank          the game's data/ directory (shards s*.json): corpus frequencies
Output: JSON {name: {...sources}} on stdout.
"""
import argparse, glob, json, os, re, sys, collections

ap = argparse.ArgumentParser()
for a in ('katex-src', 'katex-table', 'mathjax', 'texmf', 'bank'):
    ap.add_argument('--' + a, required=True)
A = ap.parse_args()
C = collections.defaultdict(dict)
UNI = re.compile(r'\\u([0-9a-fA-F]{4})')

def jsstr(s):
    s = UNI.sub(lambda m: chr(int(m.group(1), 16)), s)
    return s.replace('\\\\', '\\')

# --- KaTeX symbols: defineSymbol(mode, font, group, "char", "\\name", acceptUnicode?)
for m in re.finditer(r'defineSymbol\((math|text),\s*(\w+),\s*(\w+),\s*("(?:[^"\\]|\\.)*"|null),\s*"((?:[^"\\]|\\.)*)"', open(os.path.join(A.katex_src, 'symbols.js')).read()):
    mode, font, group, ch, name = m.groups()
    name = jsstr(name)
    if not name.startswith('\\') or not re.fullmatch(r'\\[a-zA-Z]+', name):
        continue
    d = C[name].setdefault('katex_symbol', {})
    d.setdefault('modes', [])
    if mode not in d['modes']:
        d['modes'].append(mode)
    if mode == 'math':
        d['group'], d['font'] = group, font
        d['char'] = jsstr(ch[1:-1]) if ch != 'null' else None

# --- KaTeX macros: defineMacro("\\name", "expansion" | function)
for m in re.finditer(r'defineMacro\(\s*"((?:[^"\\]|\\.)*)",\s*("(?:[^"\\]|\\.)*"|[^\n]*)', open(os.path.join(A.katex_src, 'macros.js')).read()):
    name = jsstr(m.group(1))
    if not re.fullmatch(r'\\[a-zA-Z]+', name):
        continue
    exp = m.group(2)
    C[name]['katex_macro'] = jsstr(exp[1:-1]) if exp.startswith('"') else '(function)'

# --- KaTeX functions: names: ["\\frac", ...] with numArgs nearby
for f in glob.glob(os.path.join(A.katex_src, 'functions', '*.js')):
    src = open(f).read()
    for m in re.finditer(r'names:\s*\[([^\]]*)\]', src):
        rest = src[m.end():m.end() + 600]
        na = re.search(r'numArgs:\s*(\d+)', rest)
        no = re.search(r'numOptionalArgs:\s*(\d+)', rest)
        for n in re.findall(r'"((?:[^"\\]|\\.)*)"', m.group(1)):
            n = jsstr(n)
            if re.fullmatch(r'\\[a-zA-Z]+', n):
                C[n]['katex_function'] = {'file': os.path.basename(f), 'args': int(na.group(1)) if na else 0, 'opt': int(no.group(1)) if no else 0}
for f in glob.glob(os.path.join(A.katex_src, 'environments', '*.js')):
    src = open(f).read()
    for m in re.finditer(r'names:\s*\[([^\]]*)\]', src):
        for n in re.findall(r'"([^"\\]*)"', m.group(1)):
            C['env:' + n]['katex_env'] = os.path.basename(f)
# environments defined as macros-of-environments in array.js use defineEnvironment({type, names: [...]}) - covered above

# --- KaTeX support table: |\\name|render|comment|
for line in open(A.katex_table):
    m = re.match(r'\|((?:\\\\)?[^|]*?)\|(.*)\|(.*)\|\s*$', line)
    if not m:
        continue
    name = m.group(1).replace('\\\\', '\\')
    comment = m.group(3).strip()
    if re.fullmatch(r'\\[a-zA-Z]+', name):
        C[name]['katex_table'] = comment[:160]
    elif re.fullmatch(r'\{[a-zA-Z*]+\}', name):
        C['env:' + name[1:-1]]['katex_table'] = comment[:160]

# --- MathJax: * - ``\name``  /  - packages
lines = open(A.mathjax).read().split('\n')
env = False
for i, line in enumerate(lines):
    if line.strip() == 'Environments':
        env = True
    m = re.match(r'\s*\* - ``([^`]+)``', line)
    if not m:
        continue
    name = m.group(1).strip()
    pk = lines[i + 1].strip()[1:].strip() if i + 1 < len(lines) else ''
    pk = [p.strip(' *') for p in pk.split(',') if p.strip()]
    if env:
        nm = re.fullmatch(r'\{?([a-zA-Z*]+)\}?', name)
        if nm:
            C['env:' + nm.group(1)]['mathjax'] = pk
    elif re.fullmatch(r'\\[a-zA-Z]+', name):
        C[name]['mathjax'] = pk

# --- LaTeX definitions: kernel (fontmath.ltx, latex.ltx), amsmath family, amssymb
def latex_scan(path, tag):
    src = open(path, errors='replace').read()
    pats = [r'\\DeclareMathSymbol\{?\\([a-zA-Z]+)\}?\s*\{\\(math\w+)\}', r'\\DeclareMathDelimiter\{?\\([a-zA-Z]+)\}?()',
            r'\\DeclareMathAccent\{?\\([a-zA-Z]+)\}?()', r'\\DeclareMathRadical\{?\\([a-zA-Z]+)\}?()',
            r'\\DeclareRobustCommand\{?\\([a-zA-Z]+)\}?()', r'\\newcommand\{?\\([a-zA-Z]+)\}?()', r'\\def\\([a-zA-Z]+)(?=[#{\\ ])()',
            r'\\let\\([a-zA-Z]+)\s*=?\s*\\[a-zA-Z]+()', r'\\DeclareMathOperator\*?\{?\\([a-zA-Z]+)\}?()', r'\\(?:new|renew)environment\{([a-zA-Z*]+)\}()']
    for k, p in enumerate(pats):
        for m in re.finditer(p, src):
            n = m.group(1)
            if '@' in n:
                continue
            key = ('env:' + n) if k == len(pats) - 1 else '\\' + n
            d = C[key].setdefault('latex', {})
            d.setdefault('files', [])
            if tag not in d['files']:
                d['files'].append(tag)
            if m.group(2):
                d['class'] = m.group(2)
for rel, tag in [('tex/latex/base/fontmath.ltx', 'kernel'), ('tex/latex/amsmath/amsmath.sty', 'amsmath'), ('tex/latex/amsmath/amsopn.sty', 'amsmath'),
                 ('tex/latex/amsmath/amstext.sty', 'amsmath'), ('tex/latex/amsfonts/amssymb.sty', 'amssymb'), ('tex/latex/amsfonts/amsfonts.sty', 'amsfonts'),
                 ('tex/latex/mathtools/mathtools.sty', 'mathtools')]:
    p = os.path.join(A.texmf, rel)
    if os.path.exists(p):
        latex_scan(p, tag)

# --- corpus frequencies (expressions and papers that use each command / environment)
cnt, pap = collections.Counter(), collections.defaultdict(set)
for f in sorted(glob.glob(os.path.join(A.bank, 's[0-9][0-9][0-9].json'))):
    d = json.load(open(f))
    for r in d['e']:
        src = r[0]
        used = set(re.findall(r'\\[a-zA-Z]+', src)) | {'env:' + e for e in re.findall(r'\\begin\{([a-zA-Z*]+)\}', src)}
        for u in used:
            cnt[u] += 1
            if len(pap[u]) < 5000:
                pap[u].add((os.path.basename(f), r[1]))
for u, n in cnt.items():
    C[u]['corpus'] = {'exprs': n, 'papers': len(pap[u])}
json.dump(C, sys.stdout, ensure_ascii=False, sort_keys=True, indent=0)
