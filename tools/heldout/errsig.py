# group errors by a signature: case family + the token-level change between target and input
import sys, json, re, collections, difflib
TOK = re.compile(r'\\[a-zA-Z]+\*?|\\.|\S')
def sig(t, i):
    a = TOK.findall(t); b = TOK.findall(i); out = []
    for op, a1, a2, b1, b2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op == 'equal': continue
        out.append('%s[%s->%s]' % (op[0], ''.join(a[a1:a2])[:25], ''.join(b[b1:b2])[:25]))
    return ' '.join(out[:3]) + (' +%d' % (len(out) - 3) if len(out) > 3 else '')
if __name__ == '__main__':
    E = json.load(open(sys.argv[1])); k = sys.argv[2]; n = int(sys.argv[3]) if len(sys.argv) > 3 else 25
    c = collections.Counter(); ex = {}
    for e in E[k]:
        s = sig(e['target'], e['input']); key = (e['label'], e['tier'], e.get('why'), s)
        c[key] += 1; ex.setdefault(key, e)
    for key, m in c.most_common(n):
        e = ex[key]; print(m, key, '\n     T:', e['target'][:120], '\n     I:', e['input'][:120])
