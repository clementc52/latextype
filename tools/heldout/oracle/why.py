import sys, json, difflib
sys.path.insert(0, '/home/user/gx/oracle'); import oracle
def why(a, b):
    A, B = oracle.oracle([a, b])
    if A[0] != 'ok' or B[0] != 'ok': return (A[0], A[1][:80], B[0], B[1][:80])
    x, y = A[1].split(), B[1].split()
    return [(op, x[i1:i2], y[j1:j2]) for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, x, y, autojunk=False).get_opcodes() if op != 'equal'][:4]
if __name__ == '__main__':
    E = json.load(open(sys.argv[1])); k = sys.argv[2]; sub = sys.argv[3] if len(sys.argv) > 3 else None
    n = 0
    for e in E[k]:
        if sub and sub not in (e['tier'] + ' ' + e['sub']): continue
        print('T:', e['target'][:150]); print('I:', e['input'][:150]); print('  ->', why(e['target'], e['input'])); n += 1
        if n >= int(sys.argv[4] if len(sys.argv) > 4 else 6): break
