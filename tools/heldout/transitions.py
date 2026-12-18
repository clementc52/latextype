# Per-case transitions between two result files on the same cases and labels (correct/wrong/abstain before -> after).
# Usage: transitions.py labels.jsonl old_res.jsonl new_res.jsonl cases.jsonl [n_examples]
import sys, json, collections
lab = {json.loads(l)['cid']: json.loads(l)['label'] for l in open(sys.argv[1])}
old = {}
for l in open(sys.argv[2]): r = json.loads(l); old[r['cid']] = r['s']
cas = {}
for l in open(sys.argv[4]): c = json.loads(l); cas[c['cid']] = c
def ok(s, lb):
    if lb is None: return None
    if s == 'ambiguous': return 'abst'
    return (s == 'accept') == (lb == 'same')
tr = collections.Counter(); ex = collections.defaultdict(list)
for l in open(sys.argv[3]):
    r = json.loads(l)
    if r['cid'] not in cas: continue
    lb = lab[r['cid']]; a, b = ok(old[r['cid']], lb), ok(r['s'], lb)
    if a != b and lb is not None:
        tr[(a, b, lb)] += 1
        if b is False or (a is True and b == 'abst'): ex[(a, b, lb)].append(cas[r['cid']])
for k, v in tr.most_common(): print(v, k)
for k, L in ex.items():
    print('==', k, len(L))
    for c in L[:int(sys.argv[5]) if len(sys.argv) > 5 else 6]: print('  T:', c['target'][:90]); print('  I:', c['input'][:90])
