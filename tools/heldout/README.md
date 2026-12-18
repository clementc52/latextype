# Held-out generalization test of the answer checker

Pipeline used for the 200,000-expression held-out experiment (2026-12-17/18). Paths in the scripts are the
machine paths of that run (/home/user/gx for the work directory, /home/user/latextype for this repository,
/home/user/eqv/node_modules for the pinned KaTeX and MathJax packages).

Order: collect.py + stopper.py (licence check and download, CC BY / CC BY-SA / CC0 only) -> extract_heldout.py ->
select.py (dedup against both banks, TeX admission, weighted sampling, dev/test split by paper) -> gencases.py
(independent generator gen2.py) -> label.py (TeX oracle in oracle/) -> eval.cjs (scenario A, and B with cert.cjs)
-> metrics.py -> review.py, relabel2.py / relabel_apply.py (label QA), sample_ok.py, lxml_new.cjs.
run_final.sh runs the steps after collection. Seeds: 2026 (collection order), 20261217 (selection, split,
generator base), per-expression generator seed = int(sha1(eid)[:8], 16) ^ 20261217, 5 (label QA order),
7 (success sample), 99 (LaTeXML sample).

FREEZE.txt: hashes of the frozen checker (commit b095cfd). PIPELINE.txt: hashes of this pipeline before the
full run. EQV11.txt: hash of eqv/eqv.js after the development-split changes.
The held-out expressions themselves are not in this repository.
