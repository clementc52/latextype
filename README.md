# \LaTeX\text{type}

A typing game for LaTeX. You see a rendered equation and type its source; any spelling of the same notation is accepted (see Answer checking).
The game has five modes: practice, compete, survival, multiplayer and learn.

This copy is a static site with no server of its own.
- Practice, compete, survival and learn run entirely in your browser.
- Multiplayer rooms, including contests and ranked matches, run through free public MQTT relays: `broker.emqx.io`, then `broker.hivemq.com`, then `test.mosquitto.org`, tried in that order (see `relay.js`). The relays are public and unauthenticated, so anyone can read room traffic. Only guest names, room settings and match progress are sent.
- Progress, ratings and history are kept in each player's browser (localStorage). Each browser computes its own results, so ratings are unofficial.

## Equations

The bank holds 280,954 complete mathematical statements from 98,018 arXiv papers. Every equation cites its paper (arXiv id, title, authors).

Short equations taken from abstracts and from inline text are kept only if they are complete statements. That means:
- a relation (=, ≤, ∈, →, ⊂, …) with a real expression on each side;
- well formed at both ends;
- not a measured value or a bare parameter setting;
- taken from a mathematics paper.

| Source | Equations | Terms |
| --- | --- | --- |
| Paper abstracts (arXiv metadata) | 175,326 | arXiv releases descriptive metadata, abstracts included, under [CC0 1.0](https://info.arxiv.org/help/api/tou.html) |
| Full text of papers under CC BY / CC BY-SA / CC0 / public domain | 105,628 | The paper's own licence, recorded per paper in `data/manifest.json` |

Equations from papers under arXiv's default non-exclusive licence are not included. That licence does not let third parties redistribute the content ([arXiv reuse policy](https://info.arxiv.org/help/license/reuse.html)).

To have an equation or paper removed, open an issue with its arXiv id. Removed items go on the takedown list in `data/manifest.json`.

104,656 of the full-text equations (from 1,100 papers published 2024 to 2026) come from the held-out test of the answer checker (`tools/heldout/`). Each one was kept only if KaTeX and MathJax agree on it and the checker decided every one of its roughly 20 TeX-labelled test variants correctly. Equations under CC BY-SA keep that licence.

This project is not affiliated with or endorsed by arXiv. Thank you to arXiv for use of its open access interoperability.

## Answer checking

An answer is accepted when it is the same notation as the target, not when it means the same thing: `b+a` is not accepted for `a+b`, and `\varepsilon` is not accepted for `\epsilon`. Every mode uses the same rules (`eqv/eqv.js`, version eqv-1), checked cheapest first:

1. The exact source, then the source with harmless spelling differences removed (`\leq` for `\le`, `x^{2}` for `x^2`, `\dfrac` for `\frac`, spacing commands).
2. The KaTeX tree under the notation policy in `canon.js` (canon-4). A different tree is rejected at once.
3. If the trees match but the target was not cross-checked, or the answer uses a command not seen in cross-checked targets, a Web Worker (`eqv/worker.js`) renders both with MathJax 4.1.3. The MathJax tree and the drawn glyphs must both match. If either differs, the answer is not accepted, and the player can report it.

Before release, every equation in the bank was rendered with both KaTeX and MathJax. The 2,147 equations where the two engines disagree (0.8%) never appear in rated or ranked play.

`tools/eqv/` holds the offline tooling. It pins katex 0.16.11, @mathjax/src 4.1.3, @unified-latex 1.8.4, @cortex-js/compute-engine 0.224.0 and fast-check 3.23.2; LaTeXML 0.8.8 was installed separately. Bundled MathJax (`eqv/mj/`) is Apache-2.0. Run `npm ci` there to rebuild the worker bundle (`build_worker.cjs`) or rerun the regression suite (`suite/`). `eqv/verify.cjs` runs the same check in Node for anyone who hosts a server that re-checks ranked answers. This copy has no such server.

## Answer review and learn mode

After a round, the expression history shows the LaTeX source of every expression and opens by itself when the round had mistakes. Click a piece of the source (or press Enter on it) to see what that piece draws in a small popover. Press the up arrow, or click the same piece again, to widen to the structure around it, and the down arrow to narrow back. The left and right arrows move between pieces, and Escape or a click elsewhere closes it (`review.js`).

Learn mode (below) uses the same drawing and typing aids.

Both use one structure model (`struct.js`) on top of the game's own tolerant parser (`tex.js`), which keeps exact source positions even for unfinished input. Libraries considered:
- unified-latex 1.8.4 (59 KB gzipped) loses positions on unfinished input, such as `x_{i` or `\frac` without arguments.
- tree-sitter-latex has no maintained npm grammar and needs a 4.7 MB WebAssembly runtime.
- CodeMirror 6 (view, state and commands: 90 KB gzipped) would work, but learn mode needs one line of source with highlighting, slot navigation and undo, which a textarea over a mirrored layer gives without a new dependency.
- KaTeX already draws every fragment, and MathJax stays in the answer checker only.

Tests: `tools/struct/struct_unit.js` (Node) and `tools/struct/t26_review_learn.js` (headless Chrome against a local server).

## Learn mode

The aim of learn mode is that you can typeset unfamiliar research expressions on your own afterwards, not that you finish the expression in front of you. It is untimed and unscored. Instead of points, speed and streaks it shows skills mastered, skills in progress, reviews due, how often you get unseen exercises right first time, and how often you recall a skill a day or more later.

**Skills.** Every expression is split into skills at three levels (`tutor.js`):
- commands, such as `\frac` or `\mathbb` (spellings that draw the same count as one: `\le` is `\leq`);
- command families, such as fractions, big operators or fonts;
- constructions, such as limits on a big operator, a subscript and superscript together, scripts of several symbols, a fraction inside a fraction, a root with an index, `\left … \right`, matrices and cases.

**Stages.** The tutor picks one skill to focus on and a stage for it, then cuts a new exercise from the bank around that skill. The same fragment is never shown twice.
1. *Guided* (early and harder). The expression is taught piece by piece (`micro.js`). Each piece is a structure such as a fraction, scripts, a root, a `\left … \right` group or an unfamiliar command. It is highlighted in the drawing and gets one or two micro-exercises chosen from what you have shown on its skills:
   - *recognise*: which command draws it? (multiple choice, only the first time a command is met);
   - *predict*: which drawing does this LaTeX give? (multiple choice, at most once per expression, early only);
   - *complete*: the piece's source with one argument, script or delimited content left empty;
   - *repair*: a wrong version of the piece (a missing brace, a misspelled command, swapped arguments, a script without braces, a missing `\right`), with what it draws;
   - *build*: type the piece from the drawing alone;
   - *combine*: type a piece made of pieces already built (long structures are taught inside out).
   A right answer is taken as soon as it is typed or chosen. The piece is inked in the drawing and added to the assembled line under it, and the next piece is highlighted, with no button to press. A wrong answer is answered at once with what is wrong in that piece. The rest of the expression (letters, operators, symbols you know) is given.
2. *From memory.* Only the drawing is shown. Nothing says what is right until you press Enter to check. The first check is the attempt that counts; after it the drawing shows what is right, so you can finish.
3. *Unseen expression.* A whole research expression that uses the skill together with skills you already know.
4. *Review.* A skill whose spaced review is due comes back on an expression you have not seen.

The first time, you are asked whether you are new to LaTeX. If you know some, you start with unseen whole expressions from memory instead of guided steps, and what you get right counts as transfer. In any guided exercise, Alt+Enter skips the steps and lets you type the whole expression.

Everything works from the keyboard: number keys or arrows and Enter choose, Enter checks, Tab gives a hint, Escape shows the current piece (or the answer), and Alt+Enter types the whole expression. Hints come only when you ask, one step per press. In a guided piece: its template (or, for a repair, what is wrong), then its source; in a choice, one wrong option is taken away. From memory: the structures still needed, then the commands, then the empty template of the part at the cursor (for example `\frac{}{}`), then that part's source. Any skill a hint touched counts as assisted for that exercise. Showing a piece or the answer counts as a failure for what was shown.

**What counts as evidence.** Each micro-exercise or finished exercise gives its skills one kind of evidence, as a success (right at the first try, with no hint) or a failure: recognition (recognise, predict), assisted completion (complete, repair, or anything after a hint), recall (build, combine, from memory), transfer (an unseen whole expression), or delayed retention (recall a day or more after the skill was last practised). Recognition and copying are never taken as evidence that you can write a skill: they change nothing but a small learning step, and given parts get no evidence at all. A skill counts as *mastered* only after it is solid in exercises and you have also typed it right on an unseen whole expression. It counts as *retained* once you have also recalled it after a delay. Finishing tutorials raises neither.

**Choosing the next exercise.** Due reviews come first. Otherwise practice interleaves a working set of three skills (never the same skill twice in a row, and not the same family when another is available), least recently practised first. A skill leaves the set when it is mastered, and the most common skill in the bank that you have not mastered yet takes its place.

### Learner model: what was checked before adopting FSRS and knowledge tracing

**Bayesian Knowledge Tracing (BKT)** estimates the chance that a skill is known from right and wrong answers, using four parameters: prior, learn, guess and slip ([pyBKT](https://arxiv.org/abs/2105.00385)).
- *Fitting.* Its parameters are usually fitted to many learners' data. There is no learner data here, so the game uses fixed parameters per kind of evidence. They respect the standard identifiability constraints: every parameter is strictly between 0 and 1, and 1 − slip ≥ guess ([Beck and Chang 2007; see also arXiv:2401.09456](https://arxiv.org/abs/2401.09456)).
- *Single skill per observation.* BKT assumes each observation belongs to one skill. The structure matcher gives each skill its own right-or-wrong result within one answer, which fits that assumption.
- *Forgetting.* BKT assumes no forgetting. So before new evidence, knowledge is discounted by the skill's predicted recall from its memory model.

**FSRS** is the open-source spaced-repetition scheduler behind Anki's modern scheduling ([repository](https://github.com/open-spaced-repetition/free-spaced-repetition-scheduler), [algorithm](https://expertium.github.io/Algorithm.html)). It models each memory's stability, difficulty and retrievability.
- *What is used.* The FSRS-5 long-term formulas with their default weights. They match the reference implementation, py-fsrs 4.1.2, to 1e-9 on 400 random reviews (`tools/tutor/tutor_unit.js`).
- *Mismatch with this game.* The default weights were fitted on flashcard reviews with explicit grades. Here, recall happens inside composite expressions, and grades are inferred: a failure is 1, a hint or gap is 2, and unassisted success is 3.
- *What is left out.* Same-day reviews are not modelled, and memory starts only at the first unassisted success.

**Validation by simulation (synthetic learners, not people).** `tools/tutor/sim.js` runs 24 synthetic learners for 14 days of 20 exercises a day, on real bank expressions. Its stated assumptions:
- forgetting is exponential, not FSRS's power curve;
- retrieval teaches more than copying (the testing effect);
- only successful delayed retrieval strengthens memory.

Results (`tools/tutor/sim_result.json`):
- *BKT calibration.* The Brier score for predicting the first-check result was 0.160, against 0.231 for a constant prediction. The expected calibration error was 0.073 (0.080 without the forgetting discount, which is why the discount was kept).
- *FSRS calibration.* With default weights, FSRS was over-confident against this synthetic forgetting: predicted recall near 0.97 met actual recall of 0.74. The schedule still brings skills back. Its weights should be fitted with the FSRS optimizer once there are real review logs; until then, take review timing as approximate.
- *Mastery precision.* Every skill the model called mastered was known by the synthetic learner.
- *Delayed post-test.* A week after the last session, the staged tutor reached 0.39 unassisted recall on the 40 most common skills. Retyping guided expressions (the old next-token guidance) reached 0.10.
- *Sensitivity.* Without the testing-effect assumption, the tutor reached 0.33 against 0.10 (`sim_result_no_testing_effect.json`). That gap still rests on the spacing and retrieval assumptions above.

These numbers check that the model and policy behave as designed under stated assumptions. They are not evidence that people learn better. That needs real players, scored on unseen exercises and delayed recall, which the game records in this browser: the results screen keeps them apart from tutorial completion.

Teaching sources: worked-example effect and fading ([Renkl and Atkinson; expertise reversal](https://faculty.engineering.asu.edu/mre/wp-content/uploads/sites/31/2020/02/Exp_Rev_LI06.pdf), [overview](https://en.wikipedia.org/wiki/Worked-example_effect)), retrieval practice, spacing, interleaving, mastery learning and model tracing in intelligent tutoring systems.

Tests: `tools/tutor/tutor_unit.js` (Node, 39 checks), `tools/tutor/micro_unit.js` (Node, 18 checks on 2,000 bank expressions), `tools/tutor/sim.js` (synthetic simulation) and `tools/tutor/t27_tutor.js` (headless Chrome, 48 checks). The simulation was run before the guided micro-exercises existed and models the earlier worked-example stages, so its numbers describe the learner model and the scheduling, not the micro-exercises.

## Fields and topics

The field picker in practice and learn has two kinds of entries:
- Fields are groups of arXiv categories.
- Topics are tags found in each paper's title and abstract (see `topics.py` in the build scripts). There are 13 topics: theoretical computer science, plus 12 areas of probability (probability foundations, stochastic processes, stochastic calculus, stochastic differential equations, SPDEs, Malliavin calculus, rough path theory, large deviations, random matrix theory, interacting particle systems, Gaussian processes and percolation theory).

## Running locally

Run `python3 -m http.server` in this folder, then open http://localhost:8000. Rendering uses [KaTeX](https://katex.org) (MIT licence), which is bundled in `kx/`. Rooms use [MQTT.js](https://github.com/mqttjs/MQTT.js) (MIT licence), which is bundled in `vendor/`.
