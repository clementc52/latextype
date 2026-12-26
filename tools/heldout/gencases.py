# heldout.jsonl -> cases.jsonl (about 20 per expression), gen2 only. Seed per expression = sha1(eid) xor 20261217.
import sys, json, hashlib
from multiprocessing import Pool
sys.path.insert(0, '/home/user/gx/tools'); from gen2 import cases_for
def work(r):
    seed = int(hashlib.sha1(r['eid'].encode()).hexdigest()[:8], 16) ^ 20261217
    try: cs = cases_for(r['eid'], r['e'], seed)
    except Exception as ex: cs = [{'cid': r['eid'] + '.00', 'eid': r['eid'], 'fam': 'self', 'sub': 'exact', 'intent': 'same', 'input': r['e'], 'generr': repr(ex)[:100]}]
    return [json.dumps(dict(c, target=r['e'], field=r['field'], split=r['split'])) for c in cs]
if __name__ == '__main__':
    rows = [json.loads(l) for l in open(sys.argv[1])]
    n = 0
    with Pool(int(sys.argv[3]) if len(sys.argv) > 3 else 3) as p, open(sys.argv[2], 'w') as f:
        for lines in p.imap(work, rows, chunksize=200):
            for l in lines: f.write(l + '\n'); n += 1
    print(len(rows), 'expressions', n, 'cases')
