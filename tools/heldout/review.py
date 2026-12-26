# Review of every false accept / false reject: re-run the TeX oracle on both sides to get TeX's own message or fingerprint diff,
# then assign each error to a reviewed class with a verdict. Original labels are never changed; verdicts are recorded beside them.
# Usage: review.py <errors.json> <heldout.jsonl> <out.json>
import sys, json, re, collections, difflib
sys.path.insert(0, '/home/user/gx/tools'); from errsig import sig
sys.path.insert(0, '/home/user/gx/oracle'); import oracle
E = json.load(open(sys.argv[1])); split = {}
for l in open(sys.argv[2]): r = json.loads(l); split[r['eid']] = r['split']
SP = r'(?:\\[,:;!>]|\\ |\\quad|\\qquad)'
def fa_class(e, ierr, diff):
    t, i = e['target'], e['input']; ds = str(diff)
    if e['label'] == 'malformed' and not ierr: return 'labelling fault: input valid when typeset alone', 'label error (batch-context fault in the first TeX pass)'
    if ierr and 'Double superscript' in ierr or ierr and 'Double subscript' in ierr: return 'prime/script spacing: TeX error the checker cannot see', 'validator error (accepts input TeX rejects)'
    if ierr and ('Limit controls' in ierr): return 'spacing before \\limits/\\nolimits', 'validator error (accepts input TeX rejects)'
    if ierr and ('Illegal unit' in ierr or 'Missing number' in ierr): return 'spacing inside a dimension (\\mkern, \\hskip)', 'validator error (accepts input TeX rejects)'
    if ierr and ('Missing delimiter' in ierr or 'Extra \\right' in ierr or 'Missing \\right' in ierr): return '\\mid or \\vert where TeX needs a delimiter', 'validator error (accepts input TeX rejects)'
    if re.search(r'[\^_]\s*\\[dt]frac', i): return 'unbraced \\dfrac/\\tfrac script', 'validator error (accepts input TeX rejects)'
    if re.search(r'\\[a-zA-Z]+\s*' + SP + r'\s*[\{\[]', i) and not re.search(r'\\[a-zA-Z]+\s*' + SP + r'\s*[\{\[]', t): return 'spacing between a command and its argument', 'validator error (T1 drops spacing that changes the argument)'
    if ierr: return 'other input TeX rejects: ' + ierr[:40], 'validator error (accepts input TeX rejects)'
    if re.search(r'\\dots\s*' + SP, i) and not re.search(r'\\dots\s*' + SP, t): return '\\dots context (spacing after \\dots)', 'validator error (amsmath \\dots looks ahead; real TeX difference)'
    if re.search(r'cm[mbs]\w*b\d|cmbx|cmmib|cmbsy', ds): return 'bold variant on symbols/Greek', 'validator error (bold glyph differs in TeX)'
    if '\\dots' in t and '\\mathrel' in i: return '\\dots context (\\mathrel after \\dots)', 'validator error (amsmath \\dots looks ahead; real TeX difference)'
    if re.search(r'\\(mathbf|boldsymbol|bm|bold)', t + i) and re.search(r'(mathbf|boldsymbol|bm|bold)', ' '.join(map(str, diff))): return 'bold variant on symbols/Greek', 'validator error (bold glyph differs in TeX)'
    if re.search(r'\\(emph|text\w*|mbox)\{', t) and e['tier'] in ('T0', 'T1'): return 'spaces inside text-mode argument removed', 'validator error (text spaces are visible)'
    if e['tier'] == 'T1' and re.search(SP, i) and diff: return 'spacing inserted where TeX reads an argument', 'validator error (T1 drops spacing that changes the argument)'
    if re.search(r'\\(pmod|bmod|pod|mod)\b', t): return '\\quad next to \\pmod', 'policy ambiguity (quad=gap vs built-in mod spacing)'
    if '\\mathop' in t: return '\\mathop with/without braces', 'real TeX difference (axis centering); validator error'
    if e['tier'] == 'T3' and re.search(r"'replace', \['(\w+)@[^:]+:(\d+)", ds): return 'distinct TeX glyphs that MathJax draws alike', 'validator error (T3 geometry match on different TeX glyphs)'
    return 'unclassified', 'needs reading'
def fr_class(e, diff):
    t, i = e['target'], e['input']; ds = ' '.join(map(str, diff))
    if e['sub'] in ('rare_neg', 'struct', 'fontswap', 'variant', 'accent', 'env', 'delimsize') or e['intent'] == 'diff':
        if re.search(r'\\(over|under)line\{\{?\}?\}', i): return 'zero-width over/underline on an empty group', 'label defensible (invisible in TeX); policy silent'
        if re.search(r'\\(over|under)line\{\\[!,]?\}', i) or re.search(r'\\underline\{\\not\}', i): return 'decoration on a spacing/zero-width token', 'label defensible (invisible in TeX); policy silent'
        if re.search(r'mkern|mu\b|hskip|kern', t) and e['sub'] in ('struct',): return 'changed kern/unit inside spacing command', 'oracle blind spot (horizontal positions ignored) unless only letter case of unit changed'
        if re.search(r'r\[[_^]->[_^]\]', sig(t, i)): return 'script moved sub<->sup on axis-centred operator', 'label error (oracle blind spot: vertical rank only)'
        if '~' in t and '~' in i: return 'tie (~) moved', 'label error (oracle blind spot: horizontal positions ignored)'
    if e.get('why') == 'glyph variant' and (':' in t + i and '\\colon' in t + i) and not re.search(r'\\mid|\|', ds): return '\\colon vs :', 'policy conflict (published policy alias vs DISTINCT rule; TeX glyphs equal)'
    if e.get('why') == 'glyph variant': return '| vs \\mid / \\vert', 'validator error (published policy lists them as aliases)'
    if '\\setminus' in t + i and '\\backslash' in t + i: return '\\setminus vs \\backslash', 'policy question (same TeX glyph; checker treats as distinct symbols)'
    if '\\ ' in i and '\\ ' not in t or '\\ ' in t and '\\ ' not in i: return 'control space "\\ "', 'validator error (policy: single text space is thin spacing)'
    if '\\coloneq' in t + i: return '\\coloneqq vs \\coloneq', 'label check: mathtools renders both as :='
    if re.search(r'\\(mathrm|textrm|text|textup|mbox|operatorname)', t) and re.search(r'\\(mathrm|textrm|text|textup|mbox|operatorname)', i): return 'upright text vs \\mathrm', 'validator error (policy: one-word upright text = \\mathrm)'
    if re.search(r'\\(mathbf|mathbb|mathcal|mathfrak|mathscr|mathsf|bm|boldsymbol)', t + i): return 'font command with no visible effect (e.g. \\mathbb on Greek)', 'label question (TeX shows the same glyph; policy says font variants are distinct)'
    if re.search(r'\\(emph|textit|textbf|text)\{', t): return 'text-mode fragment', 'extraction fragment (prose inside math)'
    return 'unclassified', 'needs reading'
def run(kind):
    out = []; L = E[kind]; strs = sorted({s for e in L for s in (e['target'], e['input'])}); idx = {s: k for k, s in enumerate(strs)}
    R = oracle.oracle(strs)
    for e in L:
        A, B = R[idx[e['target']]], R[idx[e['input']]]
        ierr = B[1] if B[0] != 'ok' else None
        diff = [] if (A[0] != 'ok' or B[0] != 'ok') else [(op, A[1].split()[i1:i2][:3], B[1].split()[j1:j2][:3]) for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, A[1].split(), B[1].split(), autojunk=False).get_opcodes() if op != 'equal'][:3]
        c, v = fa_class(e, ierr, diff) if kind == 'false_accept' else fr_class(e, diff)
        out.append(dict(e, split=split[e['cid'].split('.')[0]], cls=c, verdict=v, tex_input=(ierr or 'ok')[:90], fp_diff=str(diff)[:200], relabel_same=(A == B)))
    return out
res = {k: run(k) for k in ('false_accept', 'false_reject')}
summ = {}
for k, L in res.items():
    c = collections.Counter((e['cls'], e['verdict']) for e in L); s = collections.Counter((e['cls'], e['split']) for e in L)
    summ[k] = [{'class': a, 'verdict': b, 'n': n, 'dev': s[a, 'dev'], 'test': s[a, 'test']} for (a, b), n in c.most_common()]
    print(k, len(L)); [print('  %6d  %-55s %s' % (x['n'], x['class'][:55], x['verdict'])) for x in summ[k]]
json.dump({'summary': summ, 'items': res}, open(sys.argv[3], 'w'))
