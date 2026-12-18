# Minimal DVI reader -> per-page list of glyphs (font, char, h, v) and rules (h, v, height, width) in emission order.
import struct
def read_dvi(path):
    d = open(path, 'rb').read(); i = 0; fonts = {}; pages = []; cur = None; f = None
    h = v = w = x = y = z = 0; stack = []; gstack = []
    def u(n):
        nonlocal i; val = int.from_bytes(d[i:i+n], 'big'); i += n; return val
    def s(n):
        nonlocal i; val = int.from_bytes(d[i:i+n], 'big', signed=True); i += n; return val
    while i < len(d):
        op = d[i]; i += 1
        if op <= 127:
            cur['g'].append((f, op, h, v)); h += fonts[f][1].get(op, 0) if False else 0; cur['adv'].append(len(cur['g'])-1)
        elif 128 <= op <= 131:
            c = u(op - 127); cur['g'].append((f, c, h, v)); cur['adv'].append(len(cur['g'])-1)
        elif op in (132, 137):
            a = s(4); b = s(4)
            if a > 0 and b > 0:
                cur['r'].append([len(cur['g']), h, v, a, b, None])
                if gstack: gstack[-1][1].append(len(cur['r']) - 1)
            if op == 132: h += b
        elif 133 <= op <= 136:
            c = u(op - 132); cur['g'].append((f, c, h, v))
        elif op == 138: pass
        elif op == 139:
            c0 = s(4); i += 36; s(4); cur = {'n': c0, 'g': [], 'r': [], 'adv': []}; h = v = w = x = y = z = 0; stack = []; gstack = []
        elif op == 140:
            for r in cur['r']:
                if r[5] is None: r[5] = (0, len(cur['g']))
            cur['r'] = [tuple(r) for r in cur['r']]
            pages.append(cur); cur = None
        elif op == 141: stack.append((h, v, w, x, y, z)); gstack.append((len(cur['g']), []))
        elif op == 142:
            h, v, w, x, y, z = stack.pop()
            st, rs = gstack.pop()
            for k in rs: cur['r'][k][5] = (st, len(cur['g']))   # the glyphs of the box that holds the rule
        elif 143 <= op <= 146: h += s(op - 142)
        elif op == 147: h += w
        elif 148 <= op <= 151: w = s(op - 147); h += w
        elif op == 152: h += x
        elif 153 <= op <= 156: x = s(op - 152); h += x
        elif 157 <= op <= 160: v += s(op - 156)
        elif op == 161: v += y
        elif 162 <= op <= 165: y = s(op - 161); v += y
        elif op == 166: v += z
        elif 167 <= op <= 170: z = s(op - 166); v += z
        elif 171 <= op <= 234: f = op - 171
        elif 235 <= op <= 238: f = u(op - 234)
        elif 239 <= op <= 242: k = u(op - 238); i += k
        elif 243 <= op <= 246:
            k = u(op - 242); i += 4; sc = u(4); ds = u(4); a = u(1); l = u(1); name = d[i:i+a+l].decode(); i += a + l
            fonts[k] = (name, sc)
        elif op == 247: i += 1 + 12; k = u(1); i += k
        elif op == 248: break
        else: raise ValueError('bad op %d at %d' % (op, i))
    return pages, fonts
