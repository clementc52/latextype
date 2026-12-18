# Reference values for tutor.js's FSRS from py-fsrs 4.1.2 (FSRS-5), computed with its own internal formulas.
# Usage: python3 -I tools/tutor/fsrs_ref.py <unpacked fsrs-4.1.2 wheel dir> > tools/tutor/fsrs_ref.json
import json, random, sys
sys.path.insert(0, sys.argv[1])
from fsrs import Scheduler, Rating
sc = Scheduler(enable_fuzzing=False)
rnd = random.Random(7)
out = {"version": "py-fsrs 4.1.2", "w": list(sc.parameters), "init": [], "steps": []}
for g in (1, 2, 3, 4):
    out["init"].append({"g": g, "S": sc._initial_stability(Rating(g)), "D": sc._initial_difficulty(Rating(g))})
for _ in range(400):
    S = 10 ** rnd.uniform(-1, 2.5); D = rnd.uniform(1, 10); t = rnd.choice([0.6, 1, 2, 3, 7, 15, 40, 120, 365]) * rnd.uniform(0.5, 1.5); g = rnd.choice([1, 2, 3, 4])
    R = (1 + (0.9 ** (1 / -0.5) - 1) * t / S) ** -0.5
    out["steps"].append({"S": S, "D": D, "t": t, "g": g, "R": R, "S1": sc._next_stability(D, S, R, Rating(g)), "D1": sc._next_difficulty(D, Rating(g))})
json.dump(out, sys.stdout)
