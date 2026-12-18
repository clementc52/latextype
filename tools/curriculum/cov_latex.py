#!/usr/bin/env python3
"""Coverage inventory, step 3: which LaTeX package defines each candidate, asked of real LaTeX (pdfTeX, TeX Live).

For every package level (kernel = article class alone; then amsmath, amssymb, mathtools; then each extra package on
top of the AMS set) one batch file tests every name with \\ifcsname and prints the names that are defined. A name is
attributed to the first level where it appears. Environments are tested through their \\<name> and \\end<name> macros.
usage: cov_latex.py candidates.json workdir > latex.json
"""
import json, os, re, subprocess, sys

cand, work = sys.argv[1], sys.argv[2]
C = json.load(open(cand))
names = sorted(C)
os.makedirs(work, exist_ok=True)
AMS = ['amsmath', 'amssymb', 'mathtools']
LEVELS = [('kernel', []), ('amsmath', ['amsmath']), ('amssymb', ['amsmath', 'amssymb']), ('mathtools', AMS)]
EXTRA = ['amscd', 'bm', 'mathrsfs', 'stmaryrd', 'esint', 'physics', 'braket', 'cancel', 'upgreek', 'gensymb', 'centernot', 'mathdots',
         'bbm', 'dsfont', 'extarrows', 'tikz-cd', 'wasysym', 'textcomp', 'xcolor', 'empheq', 'cases', 'eucal', 'mleftright', 'nicefrac',
         'xfrac', 'siunitx', 'ulem', 'accents', 'yhmath', 'mathbbol', 'unicode-math']
LEVELS += [(p, AMS + [p]) for p in EXTRA]


def run(tag, pkgs):
    lines = ['\\documentclass{article}'] + ['\\usepackage{%s}' % p for p in pkgs] + ['\\begin{document}']
    for n in names:
        if n.startswith('env:'):
            e = n[4:]
            if re.fullmatch(r'[A-Za-z*]+', e):
                lines.append('\\ifcsname %s\\endcsname\\ifcsname end%s\\endcsname\\typeout{DEF:%s}\\fi\\fi' % (e, e, n))
        elif re.fullmatch(r'\\[A-Za-z]+', n):
            lines.append('\\ifcsname %s\\endcsname\\typeout{DEF:%s}\\fi' % (n[1:], n.replace('\\', 'BS:')))
    lines.append('\\end{document}')
    f = os.path.join(work, 'lv_%s.tex' % re.sub(r'\W', '_', tag))
    open(f, 'w').write('\n'.join(lines))
    r = subprocess.run(['pdflatex', '-interaction=nonstopmode', '-halt-on-error', '-output-directory', work, f],
                       capture_output=True, text=True, timeout=300)
    defined = set()
    for m in re.finditer(r'^DEF:(.*)$', r.stdout, re.M):
        defined.add(m.group(1).replace('BS:', '\\'))
    ok = 'Emergency stop' not in r.stdout and '! LaTeX Error: File' not in r.stdout
    return ok, defined


out, levels = {}, {}
prev = set()
for tag, pkgs in LEVELS:
    ok, d = run(tag, pkgs)
    levels[tag] = {'ok': ok, 'n': len(d), 'packages': pkgs}
    if not ok:
        print('level failed:', tag, file=sys.stderr)
        continue
    base = prev if tag not in [t for t, _ in LEVELS[:4]] else prev
    for n in d:
        out.setdefault(n, tag)
    if tag in ('kernel', 'amsmath', 'amssymb', 'mathtools'):
        prev = d
json.dump({'levels': levels, 'defined': out}, sys.stdout, indent=0, sort_keys=True)
