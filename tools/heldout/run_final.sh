#!/bin/bash
# Final held-out run. Each step is skipped when its output exists, so a restart resumes.
set -e; cd /home/user/gx; export NODE_PATH=/home/user/eqv/node_modules; R=run_final
step(){ echo "== $1 $(date -u +%T)" >> $R/run.log; }
[ -s src/ex_final.jsonl ] || { step extract; python3 tools/extract_heldout.py src/ex_final.jsonl >> $R/run.log 2>&1; }
[ -s $R/heldout.jsonl ] || { step select; python3 tools/select.py src/ex_final.jsonl /home/user/gx/$R >> $R/run.log 2>&1; }
[ -s $R/cases.jsonl ] || { step gencases; python3 tools/gencases.py $R/heldout.jsonl $R/cases.jsonl 3 >> $R/run.log 2>&1; }
[ -s $R/labels.jsonl ] || { step label; python3 tools/label.py $R/cases.jsonl $R/labels.jsonl 3 >> $R/run.log 2>&1; }
[ -s $R/res_A.jsonl ] || { step evalA; for p in 0 1 2; do node tools/eval.cjs $R/cases.jsonl A $p 3 $R/res_A_$p.jsonl > $R/evalA_$p.log 2>&1 & done; wait; cat $R/res_A_[012].jsonl > $R/res_A.jsonl; }
[ -s $R/cert.json ] || { step cert; node tools/cert.cjs $R/heldout.jsonl $R/cert.json >> $R/run.log 2>&1; }
[ -s $R/res_B.jsonl ] || { step evalB; for p in 0 1 2; do node tools/eval.cjs $R/cases.jsonl B $p 3 $R/res_B_$p.jsonl $R/cert.json > $R/evalB_$p.log 2>&1 & done; wait; cat $R/res_B_[012].jsonl > $R/res_B.jsonl; }
for S in A B; do for sp in all dev test; do
  [ -s $R/m_${S}_$sp.json ] || { step metrics_${S}_$sp; if [ $sp = all ]; then python3 tools/metrics.py $R/cases.jsonl $R/labels.jsonl $R/res_$S.jsonl $R/heldout.jsonl $R/m_${S}_$sp.json >> $R/run.log 2>&1; else python3 tools/metrics.py $R/cases.jsonl $R/labels.jsonl $R/res_$S.jsonl $R/heldout.jsonl $R/m_${S}_$sp.json $sp >> $R/run.log 2>&1; fi; }
done; done
step done
