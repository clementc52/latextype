# Build the held-out expression set: exclusion, deduplication, prioritised sampling, development/final-test split.
# Usage: select.py <extracted.jsonl> <out_dir>      Seed 20261217.
import sys, json, re, os, random, hashlib, subprocess, collections
import numpy as np
sys.path.insert(0, '/home/user/gx/tools')
SEED = 20261217; PER_FIELD = 10000; PAPER_CAP = 300; DEV_FRAC = 0.3; NEAR = 0.8
src, outdir = sys.argv[1], sys.argv[2]; os.makedirs(outdir, exist_ok=True)
log = open(os.path.join(outdir, 'select_log.json'), 'w'); L = {}

bank_ids = set(json.load(open('/home/user/gx/src/bank_ids.json')))
bank_lat = json.load(open('/home/user/gx/src/bank_latex.json'))
bank_hash = set(json.load(open('/home/user/gx/src/bank_hashes.json')))
gh_verified = set(json.load(open('/home/user/latextype/data/manifest.json'))['eqv']['verified'])
norm = lambda s: re.sub(r'\s+', '', s)
bank_norm = set(norm(s) for s in bank_lat)

rows = [json.loads(l) for l in open(src)]
L['extracted'] = len(rows)
rows = [r for r in rows if r['id'] not in bank_ids]; L['after_paper_exclusion'] = len(rows)
# 1. normalised source: against both banks and within the new set
seen = set(); keep = []
drop_bank_src = drop_self_src = 0
for r in rows:
    k = norm(r['e'])
    if k in bank_norm: drop_bank_src += 1; continue
    if k in seen: drop_self_src += 1; continue
    seen.add(k); keep.append(r)
rows = keep; L['drop_normalised_source_bank'] = drop_bank_src; L['drop_normalised_source_within'] = drop_self_src
# 2. canonical structure (canon-4 KaTeX key, used here only to find duplicates, never for labels)
tmp_in, tmp_out = os.path.join(outdir, '_ch_in.jsonl'), os.path.join(outdir, '_ch_out.jsonl')
open(tmp_in, 'w').write('\n'.join(json.dumps(r['e']) for r in rows) + '\n')
subprocess.run(['node', '/home/user/gx/tools/canonhash.cjs', tmp_in, tmp_out], check=True)
hs = [json.loads(l) for l in open(tmp_out)]
seen = set(); keep = []; db = ds = 0
for r, h in zip(rows, hs):
    r['canon'] = h
    if h and h in bank_hash: db += 1; continue
    if h and h in seen: ds += 1; continue
    if h: seen.add(h)
    keep.append(r)
rows = keep; L['drop_canonical_bank'] = db; L['drop_canonical_within'] = ds; L['katex_unreadable_kept'] = sum(1 for r in rows if not r['canon'])
os.remove(tmp_in); os.remove(tmp_out)
# 3. near-duplicates: MinHash (64 permutations) over token 3-grams, LSH 16 bands x 4 rows, verified Jaccard >= 0.8
TOK = re.compile(r'\\[a-zA-Z]+|\\.|\S')
def shingles(s):
    t = TOK.findall(s)
    return set(' '.join(t[i:i + 3]) for i in range(max(1, len(t) - 2)))
P = 64; rng = np.random.RandomState(SEED)
A = rng.randint(1, 2**31 - 1, P, dtype=np.int64); B = rng.randint(0, 2**31 - 1, P, dtype=np.int64); PR = 2**31 - 1
def mh(sh):
    x = np.array([int(hashlib.md5(z.encode()).hexdigest()[:8], 16) for z in sh], dtype=np.int64)
    return ((np.outer(A, x) + B[:, None]) % PR).min(axis=1)
buckets = collections.defaultdict(list)
bank_sh = []
for s in bank_lat:
    sh = shingles(s)
    if len(sh) < 4: bank_sh.append(None); continue
    m = mh(sh); bank_sh.append(sh)
    for b in range(16): buckets[(b, m[b*4:(b+1)*4].tobytes())].append(('b', len(bank_sh) - 1))
keep = []; dnb = dnw = 0; new_sh = []
for r in rows:
    sh = shingles(r['e'])
    if len(sh) < 4: keep.append(r); continue
    m = mh(sh); cand = set()
    for b in range(16): cand.update(buckets.get((b, m[b*4:(b+1)*4].tobytes()), []))
    dup = None
    for kind, j in cand:
        o = bank_sh[j] if kind == 'b' else new_sh[j]
        if o and len(sh & o) / len(sh | o) >= NEAR: dup = kind; break
    if dup == 'b': dnb += 1; continue
    if dup == 'n': dnw += 1; continue
    new_sh.append(sh); keep.append(r)
    for b in range(16): buckets[(b, m[b*4:(b+1)*4].tobytes())].append(('n', len(new_sh) - 1))
rows = keep; L['drop_near_duplicate_bank'] = dnb; L['drop_near_duplicate_within'] = dnw; L['after_dedup'] = len(rows)
# 3b. admission: the expression must typeset on its own in plain LaTeX with the oracle's preamble (TeX is the reference;
#     the validator is not consulted). Expressions that do not (undefined paper macros, extraction fragments) are counted.
sys.path.insert(0, '/home/user/gx/oracle'); import oracle as ORC
from multiprocessing import Pool
def _orc(xs): return ORC.oracle(xs)
xs = [r['e'] for r in rows]; parts = [xs[i:i + 5000] for i in range(0, len(xs), 5000)]
with Pool(3) as pool: res = [v for part in pool.map(_orc, parts) for v in part]
adm = collections.Counter(); keep = []
for r, v in zip(rows, res):
    if v[0] == 'ok': keep.append(r)
    else: adm[(r['field'], v[0], v[1][:40])] += 1
L['not_typeset_by_tex'] = len(rows) - len(keep)
L['not_typeset_by_field'] = dict(collections.Counter(f for (f, a, b) in adm.elements()))
L['not_typeset_top_reasons'] = [[b, n] for b, n in collections.Counter({}).most_common()] or [[k, v] for k, v in collections.Counter(b for (f, a, b) in adm.elements()).most_common(12)]
rows = keep; L['admitted'] = len(rows)
# 4. specialisation score: commands outside the frozen verified manifest, command pairs never seen in either bank
CMD = re.compile(r'\\[a-zA-Z]+')
bank_cmd = collections.Counter(); bank_pair = set()
for s in bank_lat:
    cs = CMD.findall(s); bank_cmd.update(set(cs)); bank_pair.update(zip(cs, cs[1:]))
for r in rows:
    cs = CMD.findall(r['e'])
    r['unverified'] = sorted(set(c for c in cs if c not in gh_verified))
    r['new_pairs'] = sum(1 for p in set(zip(cs, cs[1:])) if p not in bank_pair)
    r['w'] = 1 + 2 * bool(r['unverified']) + bool(r['new_pairs']) + min(len(r['e']) / 120, 1)
# 5. per field: cap per paper, weighted sampling without replacement (Efraimidis-Spirakis), split by paper
R = random.Random(SEED); out = []; fstats = {}
byf = collections.defaultdict(list)
for r in rows: byf[r['field']].append(r)
for f in sorted(byf):
    xs = byf[f]; byp = collections.defaultdict(list)
    for r in xs: byp[r['id']].append(r)
    capped = []
    for pid in sorted(byp):
        ys = byp[pid]; R.shuffle(ys); capped += ys[:PAPER_CAP]
    keyed = sorted(capped, key=lambda r: -(R.random() ** (1 / r['w'])))
    pick = keyed[:PER_FIELD]
    papers = sorted(set(r['id'] for r in pick)); R.shuffle(papers)
    pilot = set(l.strip() for l in open('/home/user/gx/src/pilot_papers.txt') if l.strip())
    dev = set(p for p in papers if p in pilot)
    for p in papers:
        if len(dev) >= round(len(papers) * DEV_FRAC): break
        dev.add(p)
    for i, r in enumerate(sorted(pick, key=lambda r: (r['id'], r['e']))):
        r['split'] = 'dev' if r['id'] in dev else 'test'
        r['eid'] = 'h%s' % hashlib.sha1((r['id'] + '\0' + r['e']).encode()).hexdigest()[:12]
        out.append(r)
    fstats[f] = {'available_after_dedup': len(xs), 'after_paper_cap': len(capped), 'selected': len(pick), 'papers': len(papers),
                 'dev_papers': len(dev), 'dev_exprs': sum(1 for r in pick if r['id'] in dev),
                 'with_unverified_cmd': sum(1 for r in pick if r['unverified'])}
L['fields'] = fstats; L['selected'] = len(out)
with open(os.path.join(outdir, 'heldout.jsonl'), 'w') as fo:
    for r in out:
        fo.write(json.dumps({k: r[k] for k in ('eid', 'field', 'split', 'id', 'lic', 'k', 'e', 'canon', 'unverified', 'new_pairs')}) + '\n')
json.dump(L, log, indent=1)
print(json.dumps(L, indent=1))
