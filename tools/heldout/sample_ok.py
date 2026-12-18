# stratified random sample of correct decisions: per field, k correct accepts and k correct rejects. Seed 7.
import sys, json, random, collections
sys.path.insert(0, '/home/user/gx/tools'); from errsig import sig
cases_p, labels_p, res_p, held_p, out_p, k = sys.argv[1:7]; k = int(k)
H = {json.loads(l)['eid']: json.loads(l) for l in open(held_p)}
LB = {}; 
for l in open(labels_p): r = json.loads(l); LB[r['cid']] = r
RS = {}
for l in open(res_p): r = json.loads(l); RS[r['cid']] = r
pool = collections.defaultdict(list)
for l in open(cases_p):
    c = json.loads(l); lb = LB[c['cid']]; r = RS.get(c['cid'])
    if r is None or lb['label'] is None or lb['tst'] != 'ok' or not H[c['eid']]['canon']: continue
    y = lb['label'] == 'same'
    if y and r['s'] == 'accept': pool[(c['field'], 'correct accept')].append(c)
    elif not y and r['s'] in ('reject', 'incomplete'): pool[(c['field'], 'correct reject')].append(c)
R = random.Random(7); out = []
for key in sorted(pool):
    xs = pool[key]
    for c in R.sample(xs, min(k, len(xs))):
        out.append({'cid': c['cid'], 'field': key[0], 'outcome': key[1], 'fam': c['fam'], 'sub': c['sub'], 'label': LB[c['cid']]['label'],
                    'tier': RS[c['cid']]['t'], 'change': sig(c['target'], c['input']), 'target': c['target'], 'input': c['input']})
json.dump(out, open(out_p, 'w'), indent=0); print(len(out))
