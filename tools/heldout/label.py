# Oracle labels for every case. label: same | diff | malformed ; target status separately (ok | err | unsupported).
import sys, json, os
from multiprocessing import Pool
sys.path.insert(0, '/home/user/gx/oracle'); import oracle
def work(chunk): return oracle.oracle(chunk)
if __name__ == '__main__':
    cases_path, out_path, nproc = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 3
    strs = set()
    for l in open(cases_path):
        c = json.loads(l); strs.add(c['target']); strs.add(c['input'])
    strs = sorted(strs); print(len(strs), 'unique strings', flush=True)
    parts = [strs[i:i + 20000] for i in range(0, len(strs), 20000)]
    res = []
    with Pool(nproc) as p:
        for k, r in enumerate(p.imap(work, parts)):
            res += r; print('part', k + 1, '/', len(parts), flush=True)
    R = dict(zip(strs, res))
    json.dump({s: v for s, v in R.items()}, open(out_path + '.strings.json', 'w'))
    with open(out_path, 'w') as f:
        for l in open(cases_path):
            c = json.loads(l); T = R[c['target']]; I = R[c['input']]
            if T[0] != 'ok': lab = None
            elif I[0] == 'unsupported': lab = None
            elif I[0] != 'ok': lab = 'malformed'
            else: lab = 'same' if I[1] == T[1] else 'diff'
            f.write(json.dumps({'cid': c['cid'], 'label': lab, 'tst': T[0], 'terr': T[1] if T[0] != 'ok' else None, 'ist': I[0]}) + '\n')
