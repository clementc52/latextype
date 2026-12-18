#!/usr/bin/env python3
"""Coverage inventory, step 4: classify every candidate and write data/coverage.json (used by the command reference
and by the report).

Inputs: candidates.json (cov_sources.py), render.json (cov_render.js), latex.json (cov_latex.py), cur.json (the
curriculum's command -> unit map, command documentation and unit stages, dumped from curriculum.js), the game's
data/manifest.json (eqv.verified: commands the answer checker's fast tier decides alone).

Per command:
  class      canonical | alias (of another spelling that draws the same) | historical (plain TeX syntax) |
             unsupported (does not draw in the game's KaTeX)
  package    where LaTeX defines it (kernel, amsmath, amssymb, mathtools, another package) or 'katex' / 'mathjax'
             when only the web renderers define it (asked of real LaTeX: cov_latex.py)
  renderable draws in the game's KaTeX 0.16.11 in math mode
  mathjax    draws in the pinned MathJax 4.1.3 with the answer checker's package set
  validated  'verified': the checker's fast tier decides answers using it; 'cross-checked': answers go through the
             MathJax tier (both renderers must agree, otherwise the answer is never accepted); '' otherwise
  unit/stage taught in the curriculum (teachable)
  excluded   why a renderable command is not offered for learning (unsafe, not mathematics, text mode only, document
             layout, or not verifiable by the checker)
"""
import json, sys, unicodedata, re, os

cand, render, latex, cur, manifest, outp = sys.argv[1:7]
C, Rr, Lx, Cu = (json.load(open(f)) for f in (cand, render, latex, cur))
M = json.load(open(manifest))
verified = set(M['eqv']['verified'])
CU, W, ST = Cu['CMD_UNIT'], Cu['W'], Cu['stage']
for u, s in Cu['core'].items():
    ST[u] = s
alias_extra = Cu.get('alias') or {}

HIST = set('over atop choose brace brack above overwithdelims atopwithdelims abovewithdelims bf rm it sf tt cal mit Bbb bold frak '
           'root buildrel eqalign eqalignno displaylines pmatrix matrix cases sc sl em'.split())
UNSAFE = set('href url includegraphics htmlClass htmlId htmlStyle htmlData def gdef edef xdef let futurelet newcommand renewcommand '
             'providecommand global expandafter noexpand char verb message errmessage show relax csname endcsname long outer '
             'TextOrMath ifmmode else fi'.split())
NOTMATH = set('tag label ref eqref nonumber notag color textcolor colorbox fcolorbox raisebox rule kern mkern hskip mskip hspace '
              'vspace mathstrut strut newline cr hline hdashline hfill hfil vline vrule hrule allowbreak nobreak break '
              'pagebreak linebreak newpage centering raggedright noindent par item hbox vbox vcenter'.split())
KATEX_SHORT = set('R N Z Q C Reals reals natnums cnums Complex Bbbk'.split()) - {'Bbbk'}
TOPLEVEL_ENV = {'equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'alignat', 'alignat*', 'multline', 'multline*', 'eqnarray', 'eqnarray*'}


def alias_of(name, c):
    n = name[1:]
    if n in alias_extra and alias_extra[n] not in ('{', '}'):
        return '\\' + alias_extra[n]
    m = c.get('katex_macro')
    if isinstance(m, str):
        e = m.strip()
        if re.fullmatch(r'\\[a-zA-Z]+', e) and e != name:
            return e
        e2 = re.sub(r'^\\DOTS[BI]?', '', e).strip()
        if re.fullmatch(r'\\[a-zA-Z]+', e2) and e2 != name:
            return e2
    return None


rows, counts = [], {'candidates': 0, 'renderable': 0, 'mathjax': 0, 'both': 0, 'verified': 0, 'crosschecked': 0, 'teachable': 0, 'documented': 0,
                    'excluded': 0, 'unsupported': 0, 'alias': 0, 'historical': 0}
for name in sorted(C):
    c, r = C[name], Rr.get(name, {})
    env = name.startswith('env:')
    disp = ('\\begin{%s}' % name[4:]) if env else name
    plain = name[4:] if env else name[1:]
    counts['candidates'] += 1
    ks = bool(r.get('katex'))
    mj = bool(r.get('mathjax'))
    pkg = Lx['defined'].get(name)
    if not pkg:
        pkg = 'katex' if ks and not mj else 'mathjax' if mj and not ks else ('katex+mathjax' if ks else '')
    key = ('begin{%s}' % plain) if env else plain
    unit = CU.get(key)
    if not unit and not env and alias_extra.get(plain) in CU:
        unit = CU[alias_extra[plain]]
    al = None if env else alias_of(name, c)
    cls = 'unsupported' if not ks else 'historical' if plain in HIST else 'alias' if al else 'canonical'
    why = ''
    if plain in UNSAFE:
        why = 'unsafe or programming (macro definition, links, files, raw HTML)'
    elif plain in NOTMATH:
        why = 'document layout, numbering, colour or low-level spacing: not part of the drawn formula'
    elif env and plain in TOPLEVEL_ENV:
        why = 'top-level display environment: inside a formula use aligned, gathered or alignedat'
    elif not ks and r.get('katexText'):
        why = 'text mode only'
    elif not ks:
        why = 'not supported by the renderer (KaTeX 0.16.11)'
    elif plain in KATEX_SHORT:
        why = 'web-renderer shorthand, not standard LaTeX (in LaTeX it is undefined or means something else): use the full form (for example \\mathbb{R})'
    v = 'verified' if ('\\' + plain) in verified or plain in verified or key in verified else ('cross-checked' if ks and mj else '')
    doc = W.get(key) or W.get(plain) or ''
    ch = (c.get('katex_symbol') or {}).get('char')
    uname = ''
    if ch and len(ch) == 1:
        try:
            uname = unicodedata.name(ch)
        except ValueError:
            uname = ''
    if not why and not v:
        why = 'draws, but the answer checker cannot verify it (KaTeX only)'
    row = {'n': disp, 'cls': cls, 'alias': al, 'pkg': pkg, 'katex': ks, 'mathjax': mj, 'v': v, 'unit': unit, 'stage': ST.get(unit) if unit else None,
           'corpus': (c.get('corpus') or {}).get('exprs', 0), 'papers': (c.get('corpus') or {}).get('papers', 0), 'doc': doc, 'uni': uname,
           'char': ch if ch and len(ch) == 1 else '', 'why': why, 'probe': r.get('katex') or '', 'mjpk': c.get('mathjax')}
    rows.append(row)
    counts['renderable'] += ks
    counts['mathjax'] += mj
    counts['both'] += ks and mj
    counts['verified'] += v == 'verified'
    counts['crosschecked'] += v == 'cross-checked'
    counts['teachable'] += bool(unit) and ks and not why
    counts['documented'] += bool(doc or uname)
    counts['excluded'] += ks and bool(why)
    counts['unsupported'] += not ks
    counts['alias'] += cls == 'alias'
    counts['historical'] += cls == 'historical'

# corpus coverage: share of command uses in the research bank whose command is teachable
tot = sum(r['corpus'] for r in rows if not r['n'].startswith('\\begin'))
tea = sum(r['corpus'] for r in rows if r['unit'] and not r['why'] and not r['n'].startswith('\\begin'))
counts['corpus_uses'] = tot
counts['corpus_uses_teachable'] = tea
counts['corpus_share_teachable'] = round(tea / tot, 4) if tot else 0
# renderable, not excluded, used in the corpus at least 20 times, but not in the curriculum: the next units to write
gap = sorted((r for r in rows if r['katex'] and not r['why'] and not r['unit'] and r['corpus'] >= 20 and r['cls'] not in ('alias', 'historical')), key=lambda r: -r['corpus'])
counts['gap_frequent'] = len(gap)
out = {'version': 'cov-1', 'sources': {'katex': '0.16.11 (game renderer) + docs/support_table.md (main)', 'mathjax': '4.1.3 (@mathjax/src, checker package set) + MathJax-docs input/tex/macros',
       'latex': 'TeX Live 2023 pdfTeX: article + amsmath, amssymb, mathtools and %d further packages' % (len(Lx['levels']) - 4), 'corpus': 'game bank, %d expressions' % M.get('count', 0)},
       'counts': counts, 'gap': [[r['n'], r['corpus']] for r in gap[:80]], 'rows': rows}
json.dump(out, open(outp, 'w'), ensure_ascii=False, separators=(',', ':'))
print(json.dumps(counts, indent=1))
print('frequent, renderable, not yet taught:', ' '.join('%s(%d)' % (r['n'], r['corpus']) for r in gap[:40]))
