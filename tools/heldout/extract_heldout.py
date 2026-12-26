# Extract every displayed/inline expression from downloaded CC-licensed sources (whole document, not only proofs).
# Reuses the bank extractor's TeX reading and macro expansion (scripts/texextract.py). Output: one JSON line per expression.
import sys, json, os, re
sys.path.insert(0, '/home/user/scripts'); import texextract as T
meta = {}
for l in open('src/collect.jsonl'):
    r = json.loads(l)
    if r.get('src'): meta[r['id']] = r
out = open(sys.argv[1], 'w'); stats = {}
for pid, p in sorted(meta.items()):
    try:
        t = T.read_sources(p['src'])
        if not t: stats[pid] = 'nosrc'; continue
        t = T.strip_comments(t); M = T.parse_macros(t)
        k = t.find('\\begin{document}'); body = t[k:] if k >= 0 else t
        res = T.from_region(body, M, 'full')
    except Exception as ex:
        stats[pid] = 'err ' + repr(ex)[:60]; continue
    seen = set(); n = 0
    for e, kind in res:
        key = re.sub(r'\s', '', e)
        if key in seen: continue
        seen.add(key); n += 1
        out.write(json.dumps({'id': pid, 'field': p['field'], 'lic': p['lic'], 'e': e, 'k': kind}) + '\n')
    stats[pid] = n
json.dump(stats, open(sys.argv[1] + '.stats.json', 'w'))
import collections
c = collections.Counter(); pc = collections.Counter()
for pid, n in stats.items():
    if isinstance(n, int): c[meta[pid]['field']] += n; pc[meta[pid]['field']] += 1
for f in sorted(c, key=c.get): print(f'{f:42s} papers {pc[f]:4d} exprs {c[f]:7d}')
