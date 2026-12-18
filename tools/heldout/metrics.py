# Metrics for the held-out experiment. Usage: metrics.py <cases.jsonl> <labels.jsonl> <results.jsonl> <heldout.jsonl> <out.json> [split]
# Definitions (fixed before the run):
#   label (TeX oracle): same -> positive (y=1); diff or malformed -> negative (y=0)
#   decision: accept -> ACCEPT; reject or incomplete -> REJECT; ambiguous (or anything else) -> ABSTAIN
#   FAR = accepted negatives / negatives          FRR = rejected positives / positives (abstentions not counted as rejections)
#   CAR (correct-answer acceptance) = accepted positives / positives
#   abstention rate = ABSTAIN / cases             decision coverage = (ACCEPT + REJECT) / cases
#   MSE (operational abstention policy) = mean((p - y)^2) with p = 1 accept, 0 reject, 0 abstain (the game does not accept
#   an abstained answer); MSE_half uses p = 0.5 for abstain, for reference.
#   Scored cases: target typeset by TeX (oracle ok) and read by KaTeX (has a canon key), input not oracle-unsafe.
#   Everything else is reported in 'unsupported', never dropped silently.
import sys, json, re, collections, math
cases_p, labels_p, res_p, held_p, out_p = sys.argv[1:6]; split = sys.argv[6] if len(sys.argv) > 6 else None
H = {}
for l in open(held_p):
    r = json.loads(l); H[r['eid']] = r
LB = {}
for l in open(labels_p):
    r = json.loads(l); LB[r['cid']] = r
RS = {}
for l in open(res_p):
    r = json.loads(l); RS[r['cid']] = r

FAM = [('font', r'\\(math[a-z]+|text[a-z]*|bm|boldsymbol|Bbb|rm|bf|it|sf|tt|cal|frak|mbox|operatorname)$'),
       ('accent', r'\\(hat|widehat|tilde|widetilde|bar|overline|underline|vec|dot|ddot|dddot|check|breve|acute|grave|mathring|overrightarrow|overleftarrow|widecheck|overbrace|underbrace|overset|underset|stackrel)$'),
       ('delimiter', r'\\(left|right|middle|big|Big|bigg|Bigg|bigl|bigr|Bigl|Bigr|biggl|biggr|Biggl|Biggr|langle|rangle|lvert|rvert|lVert|rVert|lfloor|rfloor|lceil|rceil|llbracket|rrbracket|vert|Vert|\||\{|\})$'),
       ('environment', r'\\(begin|end)$'),
       ('fraction/root', r'\\(frac|dfrac|tfrac|cfrac|binom|dbinom|tbinom|sqrt|over|choose|genfrac)$'),
       ('big operator', r'\\(sum|prod|coprod|int|iint|iiint|oint|bigcup|bigcap|bigoplus|bigotimes|bigvee|bigwedge|bigsqcup|lim|limsup|liminf|sup|inf|max|min)$'),
       ('arrow', r'\\[a-zA-Z]*(arrow|Arrow|mapsto|to|gets|hook|harpoon)[a-zA-Z]*$'),
       ('relation', r'\\(le|ge|leq|geq|ne|neq|leqslant|geqslant|lesssim|gtrsim|ll|gg|sim|simeq|approx|cong|equiv|propto|subset|supset|subseteq|supseteq|in|ni|notin|perp|mid|parallel|prec|succ|preceq|succeq|models|vdash|dashv|asymp|doteq|coloneqq|vcentcolon|colon)$'),
       ('greek', r'\\(var)?(alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega)$'),
       ('spacing/style', r'\\(,|;|:|!|quad|qquad|displaystyle|textstyle|scriptstyle|limits|nolimits|hspace|kern|mkern|mathstrut|phantom|vphantom|hphantom|smash)$'),
       ('dots', r'\\(dots|ldots|cdots|vdots|ddots|dotsc|dotsb|dotsm)$'),
       ('not/cancel', r'\\(not|cancel|bcancel|xcancel|boxed|centernot)$')]
FAMC = [(n, re.compile(p)) for n, p in FAM]
CMD = re.compile(r'\\[a-zA-Z]+|\\.')
def families(s):
    out = set()
    for c in set(CMD.findall(s)):
        for n, p in FAMC:
            if p.match(c): out.add(n); break
        else: out.add('other command')
    return out

def blank(): return {'n': 0, 'pos': 0, 'neg': 0, 'acc_pos': 0, 'rej_pos': 0, 'abs_pos': 0, 'acc_neg': 0, 'rej_neg': 0, 'abs_neg': 0, 'se': 0.0, 'se_half': 0.0}
def add(b, y, d):
    b['n'] += 1
    k = 'pos' if y else 'neg'; b[k] += 1
    b[{'A': 'acc_', 'R': 'rej_', 'X': 'abs_'}[d] + k] += 1
    p = {'A': 1.0, 'R': 0.0, 'X': 0.0}[d]; ph = {'A': 1.0, 'R': 0.0, 'X': 0.5}[d]
    b['se'] += (p - y) ** 2; b['se_half'] += (ph - y) ** 2
def fin(b):
    n, P, N = b['n'], b['pos'], b['neg']
    f = lambda a, c: a / c if c else None
    return dict(b, FAR=f(b['acc_neg'], N), FRR=f(b['rej_pos'], P), CAR=f(b['acc_pos'], P),
                abstention=f(b['abs_pos'] + b['abs_neg'], n), coverage=f(n - b['abs_pos'] - b['abs_neg'], n),
                abstain_pos=f(b['abs_pos'], P), abstain_neg=f(b['abs_neg'], N),
                accuracy_decided=f(b['acc_pos'] + b['rej_neg'], b['acc_pos'] + b['rej_neg'] + b['acc_neg'] + b['rej_pos']),
                MSE=f(b['se'], n), MSE_half=f(b['se_half'], n))

micro = blank(); byfield = collections.defaultdict(blank); byfam = collections.defaultdict(blank); bysub = collections.defaultdict(blank)
bycmd = collections.defaultdict(blank); tiers = collections.Counter(); lat = []; latf = []
intent_vs_label = collections.Counter(); unsupported = collections.Counter(); uns_field = collections.Counter()
errors = {'false_accept': [], 'false_reject': [], 'abstain_pos': [], 'abstain_neg': []}
unsup_targets = {}; why = collections.Counter()
n_cases = 0
for l in open(cases_p):
    c = json.loads(l)
    if split and c['split'] != split: continue
    n_cases += 1
    lb = LB.get(c['cid']); r = RS.get(c['cid']); h = H[c['eid']]
    if r is None: unsupported['not evaluated'] += 1; continue
    if lb['tst'] != 'ok':
        unsupported['target: TeX oracle ' + lb['tst']] += 1; uns_field[c['field']] += 1
        unsup_targets.setdefault(c['eid'], ('oracle ' + lb['tst'], (lb.get('terr') or '')[:60])); continue
    if not h['canon']:
        unsupported['target: KaTeX cannot read'] += 1; uns_field[c['field']] += 1
        unsup_targets.setdefault(c['eid'], ('katex', ''));
        # still record what the validator did, for the separate table
        why['katex-unread target, input ' + ('accepted' if r['s'] == 'accept' else 'not accepted') + (' (self)' if c['fam'] == 'self' else '')] += 1
        continue
    if lb['label'] is None: unsupported['input: oracle-unsafe command'] += 1; continue
    y = 1 if lb['label'] == 'same' else 0
    d = 'A' if r['s'] == 'accept' else 'R' if r['s'] in ('reject', 'incomplete') else 'X'
    add(micro, y, d); add(byfield[c['field']], y, d); add(bysub[c['fam'] + ':' + c['sub'].split('+')[0] if c['fam'] in ('pos1', 'glyph_font', 'envdelim', 'rare', 'topup_neg') else c['fam']], y, d)
    for fm in families(c['target']): add(byfam[fm], y, d)
    for cm in set(CMD.findall(c['target'])): add(bycmd[cm], y, d)
    tiers[(r['t'], r['s'], 'pos' if y else 'neg')] += 1
    lat.append(r['ms']); latf.append(r['mf'])
    intent_vs_label[(c['intent'], lb['label'])] += 1
    kind = None
    if d == 'A' and not y: kind = 'false_accept'
    elif d == 'R' and y: kind = 'false_reject'
    elif d == 'X': kind = 'abstain_pos' if y else 'abstain_neg'
    if kind:
        errors[kind].append({'cid': c['cid'], 'field': c['field'], 'fam': c['fam'], 'sub': c['sub'], 'intent': c['intent'], 'label': lb['label'],
                             'target': c['target'], 'input': c['input'], 'state': r['s'], 'tier': r['t'], 'why': r.get('w')})
def q(a, p):
    if not a: return None
    s = sorted(a); return s[min(len(s) - 1, int(math.ceil(p * len(s))) - 1)]
fields = {f: fin(b) for f, b in sorted(byfield.items())}
macro = {}
for k in ('FAR', 'FRR', 'CAR', 'abstention', 'coverage', 'MSE', 'MSE_half', 'accuracy_decided'):
    v = [m[k] for m in fields.values() if m[k] is not None]; macro[k] = sum(v) / len(v) if v else None
worst = {k: sorted(((m[k], f) for f, m in fields.items() if m[k] is not None), reverse=True)[:5] for k in ('FAR', 'FRR', 'abstention', 'MSE')}
fam = {k: fin(b) for k, b in byfam.items()}
cmds = {k: fin(b) for k, b in bycmd.items() if b['n'] >= 200}
worst_cmd = {k: sorted(((m[k], c, m['n']) for c, m in cmds.items() if m[k]), reverse=True)[:15] for k in ('FAR', 'FRR', 'abstention')}
out = {'split': split or 'all', 'cases_in_split': n_cases, 'scored': micro['n'], 'micro': fin(micro), 'macro_over_fields': macro, 'fields': fields,
       'worst_fields': worst, 'families': fam, 'worst_commands': worst_cmd, 'by_case_family': {k: fin(b) for k, b in sorted(bysub.items())},
       'tiers': {' | '.join(k): v for k, v in sorted(tiers.items())},
       'latency_ms': {'sync_decide': {'p50': q(lat, .5), 'p95': q(lat, .95), 'p99': q(lat, .99), 'max': max(lat) if lat else None},
                      'full_incl_T3': {'p50': q(latf, .5), 'p95': q(latf, .95), 'p99': q(latf, .99), 'max': max(latf) if latf else None}},
       'intent_vs_oracle_label': {'%s -> %s' % k: v for k, v in sorted(intent_vs_label.items(), key=str)},
       'unsupported_cases': dict(unsupported), 'unsupported_targets': len(unsup_targets),
       'unsupported_target_reasons': dict(collections.Counter(v[0] for v in unsup_targets.values())),
       'unsupported_by_field_cases': dict(uns_field), 'katex_unread_behaviour': dict(why),
       'error_counts': {k: len(v) for k, v in errors.items()}}
json.dump(out, open(out_p, 'w'), indent=1)
json.dump(errors, open(out_p.replace('.json', '.errors.json'), 'w'))
m = out['micro']
print(json.dumps({k: m[k] for k in ('n', 'pos', 'neg', 'FAR', 'FRR', 'CAR', 'abstention', 'coverage', 'MSE', 'MSE_half')}, indent=0))
print('errors', out['error_counts'], 'unsupported', out['unsupported_cases'])
