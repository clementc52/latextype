# Corrected labels from the label-QA pass: for strings whose two batch runs disagreed, the one-string-per-job result is used.
# Writes a new labels file; the original labels.jsonl is left unchanged.
import sys, json
cases_p, strings_p, qa_p, out_p = sys.argv[1:5]
S = json.load(open(strings_p)); fix = {r['s']: r['single'] for r in json.load(open(qa_p))['rows']}
S.update(fix); n = 0
with open(out_p, 'w') as f:
    for l in open(cases_p):
        c = json.loads(l); T = S[c['target']]; I = S[c['input']]
        if T[0] != 'ok': lab = None
        elif I[0] == 'unsupported': lab = None
        elif I[0] != 'ok': lab = 'malformed'
        else: lab = 'same' if I[1] == T[1] else 'diff'
        n += c['target'] in fix or c['input'] in fix
        f.write(json.dumps({'cid': c['cid'], 'label': lab, 'tst': T[0], 'terr': T[1] if T[0] != 'ok' else None, 'ist': I[0]}) + '\n')
print('cases touching a corrected string', n)
