# Label QA: run the TeX oracle a second time on every unique string, in a different (shuffled, seed 5) order and batch
# composition, and list strings whose result differs from the first pass. Disagreements are re-run one string per TeX job.
import sys, json, random
from multiprocessing import Pool
sys.path.insert(0, '/home/user/gx/oracle'); import oracle
def work(chunk): return oracle.oracle(chunk)
def single(s): return oracle.oracle([s], chunk=1)[0]
if __name__ == '__main__':
    first = json.load(open(sys.argv[1])); strs = sorted(first); random.Random(5).shuffle(strs)
    parts = [strs[i:i + 20000] for i in range(0, len(strs), 20000)]; res = []
    with Pool(3) as p:
        for k, r in enumerate(p.imap(work, parts)): res += r; print('part', k + 1, '/', len(parts), flush=True)
    second = dict(zip(strs, res))
    dis = [s for s in strs if list(second[s]) != list(first[s])]
    print('disagree', len(dis), flush=True)
    with Pool(3) as p: third = dict(zip(dis, p.map(single, dis, chunksize=20)))
    json.dump({'n': len(strs), 'disagree': len(dis), 'rows': [{'s': s, 'p1': first[s], 'p2': second[s], 'single': third[s]} for s in dis]}, open(sys.argv[2], 'w'))
