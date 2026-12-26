# every 10 min: count extractable unique expressions per field; a field with >= 12,500 (cap 300 per paper) stops collecting
import json, time, subprocess, collections, os
while True:
    subprocess.run(['python3', 'tools/extract_heldout.py', 'src/ex_progress.jsonl'], stdout=subprocess.DEVNULL)
    st = json.load(open('src/ex_progress.jsonl.stats.json'))
    meta = {json.loads(l)['id']: json.loads(l)['field'] for l in open('src/collect.jsonl') if '"src"' in l}
    c = collections.Counter()
    for pid, n in st.items():
        if isinstance(n, int): c[meta[pid]] += min(n, 300)
    stop = sorted(f for f, n in c.items() if n >= 12000)
    json.dump(stop, open('src/stop_fields.json', 'w')); json.dump(c, open('src/field_counts.json', 'w'))
    time.sleep(600)
