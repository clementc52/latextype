# oracle unit checks: pairs whose answer follows from TeX definitions
import sys; sys.path.insert(0, '/home/user/gx/oracle'); import oracle
P = [('x^2', 'x^{2}', 1), ('\\le', '\\leq', 1), ('\\frac12', '\\frac{1}{2}', 1), ('a+b', 'b+a', 0), ('\\emptyset', '\\varnothing', 0),
     ('\\sin x', '\\operatorname{sin} x', 1), ('\\dfrac{a}{b}', '\\frac{a}{b}', 1), ('\\sum\\limits_{i}', '\\sum_i', 1),
     ('a^2', 'a_2', 0), ('\\mathbb{R}', '\\Bbb R', 1), ('\\mathbf{x}', '\\boldsymbol{x}', 0), ('\\bar x', '\\overline{x}', 0),
     ('\\begin{pmatrix}a&b\\end{pmatrix}', '\\left(\\begin{matrix}a&b\\end{matrix}\\right)', 1), ('\\{x\\}', '\\lbrace x\\rbrace', 1),
     ('a\\,b', 'ab', 1), ('\\frac{a}{b}', 'a/b', 0), ('\\epsilon', '\\varepsilon', 0), ('^{\\rm a}', '_{\\rm a}', 0),
     ('x', 'x^', None), ('\\frac{1}{2', 'x', None), ('{a \\over b}', '\\frac ab', 1), ('\\binom nk', '{n\\choose k}', 1),
     ('\\mathrm{d}x', '\\text{d}x', 1), ('\\lim_{n\\to\\infty}', '\\operatorname*{lim}_{n\\to\\infty}', 1), ('f\'', 'f^\\prime', 1),
     ('\\neq', '\\not=', 1), ('\\iff', '\\Longleftrightarrow', 1), ('x^2_3', 'x_3^2', 1), ('\\hat{x}', '\\widehat{x}', 1), ('\\left(x\\right)^2', '(x)^2', 1), ('(a+b\\biggr)', '(a+b)', 1),
     ('a\\quad b', 'a b', 0), ('a\\quad\\quad b', 'a\\qquad b', 1), ('x\\mathstrut', 'x', None), ('\\left.x\\right|', 'x|', 1), ('a\\,b\\;c', 'abc', 1),
     ('\\overline\\beta*', '\\overline{\\beta*}', 0), ('\\begin{matrix}a&b\\end{matrix}', '\\begin{matrix}a&&b\\end{matrix}', 0),
     ('\\frac{a+b}{c}', '\\frac{a\\,+\\,b}{c}', 1), ('\\sqrt{x}y', '\\sqrt{xy}', 0), ('\\begin{aligned}a&=b\\\\c&=d\\end{aligned}', '\\begin{aligned}a&=b\\\\ c&=d\\end{aligned}', 1),
     ('\\text{d}x', '\\mathrm{d}x', 1), ('x\\colon y', 'x:y', 1)]
strs = sorted(set([a for a, b, c in P] + [b for a, b, c in P])); R = dict(zip(strs, oracle.oracle(strs)))
bad = 0
for a, b, exp in P:
    A, B = R[a], R[b]
    got = None if (A[0] != 'ok' or B[0] != 'ok') else int(A[1] == B[1])
    ok = got == exp
    bad += not ok
    print('ok ' if ok else 'BAD', a, '|', b, 'expected', exp, 'got', got)
print(len(P) - bad, '/', len(P))
