# Round-robin over the 20 fields: licence lookup on export.arxiv.org/abs, and for CC BY / CC BY-SA / CC0 papers download
# the source from export.arxiv.org/src. One request per 3.1 s overall. Resumable. Seed 2026.
import sys, json, time, re, random, os, urllib.request
sys.path.insert(0, '/home/user/gx/tools'); from fields import field_of, FIELDS
TARGET = int(sys.argv[1]) if len(sys.argv) > 1 else 60
bank = set(json.load(open('/home/user/gx/src/bank_ids.json')))
by = {}
for fn in ['/home/user/big2/api_meta.jsonl', '/home/user/big3/tcs_meta.jsonl']:
    for l in open(fn):
        r = json.loads(l)
        if r['id'] in bank: continue
        c = r['categories']; c = c[0] if isinstance(c, list) else c
        f = field_of(c.strip("[]'"), r['title'] + ' ' + r['abstract'])
        if f: by.setdefault(f, {})[r['id']] = {'id': r['id'], 'field': f, 'cats': c.strip("[]'"), 'title': ' '.join(r['title'].split()), 'authors': r['authors']}
rng = random.Random(2026)
queues = {}
for f, _ in FIELDS:
    ids = sorted(by.get(f, {}))
    rng.shuffle(ids); ids.sort(key=lambda i: not i.startswith(('24', '25', '26')))  # newest years first (higher CC share), random within
    queues[f] = [by[f][i] for i in ids]
LOG = 'src/collect.jsonl'; state = {}
if os.path.exists(LOG):
    for l in open(LOG): r = json.loads(l); state[r['id']] = r
OK = re.compile(r'creativecommons\.org/(licenses/by/|licenses/by-sa/|publicdomain/)')
last = [0]
def get(url, limit):
    time.sleep(max(0, 3.1 - (time.time() - last[0]))); last[0] = time.time()
    req = urllib.request.Request(url, headers={'User-Agent': 'latextype-heldout-eval/0.1 (research test set; 1 request per 3s)'})
    with urllib.request.urlopen(req, timeout=90) as r: return r.read(limit)
out = open(LOG, 'a'); pos = {f: 0 for f in queues}
def have(f): return sum(1 for r in state.values() if r['field'] == f and r.get('src'))
while True:
    stop = set(json.load(open('src/stop_fields.json'))) if os.path.exists('src/stop_fields.json') else set()
    active = [f for f in queues if f not in stop and have(f) < TARGET and pos[f] < len(queues[f])]
    if not active: break
    fc = json.load(open('src/field_counts.json')) if os.path.exists('src/field_counts.json') else {}
    # fields far from the stop count get up to 3 turns per round (collection order only; no effect on labels or selection)
    for f in [g for g in active for _ in range(min(3, max(1, -(-(12000 - fc.get(g, 0)) // 2500))))]:
        while pos[f] < len(queues[f]) and queues[f][pos[f]]['id'] in state:
            pos[f] += 1
        if pos[f] >= len(queues[f]): continue
        p = dict(queues[f][pos[f]]); pos[f] += 1
        try:
            h = get('https://export.arxiv.org/abs/' + p['id'], 2_000_000).decode('utf-8', 'replace')
            m = re.search(r'href="(https?://(?:creativecommons\.org|arxiv\.org)/licenses?/[^"]+|https?://creativecommons\.org/publicdomain/[^"]+)"', h)
            p['lic'] = m.group(1) if m else 'none'
            vm = re.search(r'\[v(\d+)\]', h); p['ver'] = 'v' + vm.group(1) if vm else ''
        except Exception as e:
            p['lic'] = 'error ' + str(e)[:80]
            if '429' in str(e) or '503' in str(e): time.sleep(60)
        if OK.search(p['lic']):
            fn = 'dl/' + p['id'].replace('/', '_') + '.bin'
            try:
                data = get('https://export.arxiv.org/src/' + p['id'], 30_000_000)
                open(fn, 'wb').write(data); p['src'] = fn; p['bytes'] = len(data)
            except Exception as e:
                p['src_err'] = str(e)[:80]
        p['t'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        state[p['id']] = p; out.write(json.dumps(p) + '\n'); out.flush()
print('done', {f: have(f) for f in queues}, flush=True)
