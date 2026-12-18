import re
# 20 held-out fields -> rule on primary category (first listed) plus, for 3 fields, title/abstract keywords.
FIELDS = [
 ('algebraic geometry',        lambda c,t: c=='math.AG'),
 ('category theory',           lambda c,t: c=='math.CT'),
 ('homological algebra',       lambda c,t: c=='math.KT' or (c in('math.RA','math.AC') and re.search(r'homolog|derived categor|\bext\b|tor functor|resolution|cohomolog|koszul|a-infinity|dg[- ]', t))),
 ('representation theory',     lambda c,t: c=='math.RT'),
 ('analytic number theory',    lambda c,t: c=='math.NT' and re.search(r'zeta|l-function|prime|sieve|exponential sum|character sum|dirichlet|riemann hypothesis|circle method|modular form|asymptotic|mean value', t)),
 ('mathematical logic and type theory', lambda c,t: c in('math.LO','cs.LO')),
 ('operator algebras',         lambda c,t: c=='math.OA'),
 ('differential geometry',     lambda c,t: c=='math.DG'),
 ('algebraic topology',        lambda c,t: c=='math.AT'),
 ('general relativity',        lambda c,t: c=='gr-qc'),
 ('quantum field theory',      lambda c,t: c=='hep-th'),
 ('partial differential equations', lambda c,t: c=='math.AP'),
 ('numerical analysis',        lambda c,t: c in('math.NA','cs.NA')),
 ('optimal control',           lambda c,t: c in('math.OC','eess.SY','cs.SY') and re.search(r'control', t)),
 ('information theory',        lambda c,t: c in('cs.IT','math.IT')),
 ('stochastic analysis',       lambda c,t: c=='math.PR' and re.search(r'stochastic|brownian|martingale|it[oô]|diffusion|sde|spde|malliavin|semimartingale|l[eé]vy', t)),
 ('statistical learning theory', lambda c,t: c in('stat.ML','cs.LG')),
 ('mathematical statistics',   lambda c,t: c in('math.ST','stat.TH')),
 ('combinatorics',             lambda c,t: c=='math.CO'),
 ('mathematical economics and game theory', lambda c,t: c in('econ.TH','cs.GT','q-fin.MF','econ.GN','q-fin.TR')),
]
def field_of(cats, text):
    c = cats.split()[0] if cats else ''
    t = text.lower()
    for name, rule in FIELDS:
        if rule(c, t): return name
    return None
