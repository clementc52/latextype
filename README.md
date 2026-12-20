# \LaTeX\text{type}

A typing game for LaTeX. You see a rendered equation and type its source; any spelling of the same notation is accepted (see Answer checking).
The game has five modes: practice, compete, survival, multiplayer and learn.

The page is a static site (GitHub Pages). Accounts, rated play and multiplayer run on a Supabase backend (see Accounts and the TCR, Multiplayer, and `server/README.md`).
- Practice, compete, casual survival and learn run entirely in your browser and never need an account.
- Rated survival, the ranked set, duels, tournaments and ranked multiplayer change the TeX Competitive Rating (TCR), so they need a free account with a verified email address. If the backend cannot be reached they close, and everything unrated keeps working.
- Multiplayer has three disciplines (Speed, Endurance, Arena), ranked and casual, run by the game server. Players without an account can still use the older peer rooms, which go through free public MQTT relays (`broker.emqx.io`, then `broker.hivemq.com`, then `test.mosquitto.org`; see `relay.js`) and are never rated.
- Progress and history for unrated play are kept in each player's browser (localStorage). Ratings computed in a browser before accounts existed are never added to the TCR.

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

## Answer review

After a round, the expression history shows the LaTeX source of every expression and opens by itself when the round had mistakes. Click a piece of the source (or press Enter on it) to see what that piece draws in a small popover. Press the up arrow, or click the same piece again, to widen to the structure around it, and the down arrow to narrow back. The left and right arrows move between pieces, and Escape or a click elsewhere closes it (`review.js`).

The review and learn mode share one structure model (`struct.js`) on top of the game's own tolerant parser (`tex.js`). It keeps exact source positions even for unfinished input, and represents commands with their arguments and roles (numerator, radicand, index …), scripts, `\left … \right` groups, environments and nesting. Libraries considered, for suitability and licence:
- unified-latex 1.8.4 (MIT, 59 KB gzipped) loses positions on unfinished input, such as `x_{i` or `\frac` without arguments, which a learner's answer often is.
- tree-sitter-latex (MIT) has no maintained npm grammar and needs a 4.7 MB WebAssembly runtime.
- CodeMirror 6 (MIT; view, state and commands: 90 KB gzipped) would work, but each lesson task is one short line, which a plain text box handles.
- KaTeX (MIT) draws everything, including the marked drawings used for highlighting; MathJax 4 (Apache-2.0) stays in the answer checker only.

Tests: `tools/struct/struct_unit.js` (Node) and `tools/struct/t26_review.js` (headless Chrome against a local server).

## Learn mode

Learn mode is its own screen, untimed and unscored: a sequence of lessons (`lesson.js`, drawn by `lessonui.js`). The aim is that you can typeset unfamiliar research expressions on your own afterwards.

**A lesson.** The header names the lesson and the constructions it targets, with a progress bar. Under it, the lesson's expression stays on screen for the whole lesson, drawn large, with a button for each construction in it. The selected construction is outlined in the drawing. The panel below has two halves:
- *Teaching:* a short explanation, the pattern with its parts named (`\frac{numerator}{denominator}`), buttons that light each part in the drawing, and an example whose arguments you can edit while the drawing follows. The first time a construction is opened, its parts light up in turn.
- *Task:* small exercises on other fragments, never the lesson's expression itself. You *write* a fragment from its drawing and a few words ("Raise z to the power 3"), *fill the gap* in a source with one argument missing, *fix a source* that has a typical mistake (shown with what it draws), or, rarely, *predict* which drawing a source gives. Your answer is drawn as you type.

A right answer moves on by itself after a moment; a wrong one is answered at once with what is wrong (a missing backslash, braces, swapped arguments, a script of several symbols without braces, the part that differs). Any construction can be opened in any order and revisited. When each construction is handled, you write the **whole expression** from memory (after a check, the constructions you have right are inked in the drawing), then an **unfamiliar expression** from a paper that uses the same constructions, then see a short summary: what was shown, what was helped or skipped, and when the constructions come back for review.

**Adapting to what you know** (from the learner model below):
- A construction with no evidence is taught: a guided build with the explanation open, then a gap or a prediction, a repair, and a build from memory with the explanation closed.
- When proficiency is uncertain (some evidence, or you said you know some LaTeX), it starts with one short test from memory. Passed first time, it is done. Otherwise the explanation opens and the exercises follow.
- When it is established, it is shown as known and the lesson goes straight to the whole expression.
- You can hide or show the explanation, ask for more practice, skip, press "I know this" (which gives the short test: knowing is shown, never assumed), or go straight to the whole expression. Writing the whole expression right shows every construction in it at once.

**What counts.** Only the first check of a task counts. An unfinished answer (an unclosed brace) does not use it up. A guided build, a gap or a repair is assisted evidence; a build with the explanation closed, the whole expression and a test are recall; the unfamiliar expression is transfer; a prediction is recognition. Hints come only when you ask, one step at a time (what the construction is, then the command, then the pattern, then the answer). Two hints, or opening the explanation in a from-memory task, make it assisted; the answer shown is a failure. Skipping records nothing, and a pasted answer counts as copying. Recognition and copying are never evidence that you can write a construction. A construction counts as mastered only after it is solid from memory and written right in an unfamiliar expression.

**Curriculum (cur-1, `curriculum.js`).** 41 lessons over 46 units (commands, families and constructions), in six stages defined by what you can do: Foundation (construct elementary expressions), Elementary (combine basic commands and arguments), Intermediate (standard notation on your own), Advanced (nested and structurally complex expressions), Research fluency (authentic graduate-level notation) and Expert (unfamiliar and uncommon constructions). Each unit has an objective, prerequisites, an explanation with an editable example, common mistakes, several exercise templates and transfer expressions from papers. After stage 4, six research lessons draw unseen expressions from a field's papers. The curriculum screen (button "curriculum", Alt+C) has three tabs: the path (stages, lessons, what each needs first, a challenge button to test out of a lesson, reviews and weak spots), a searchable command reference (by name, meaning or symbol, with a live example and a practise button), and progress (the evaluation measures below). An optional placement test (a few expressions from memory per stage, starting at stage 2) lets experienced users skip elementary lessons; placed units start with a quick check, never marked known without evidence. Exercises that practise a command require it (an answer that draws the same without `\left` is not accepted in the `\left` lesson, and says why); rewrite exercises turn plain TeX (`\over`, `\bf`) into modern LaTeX.

**Coverage (cov-1, `data/coverage.json`, built by `tools/curriculum/`).** 1,992 candidate commands from KaTeX's and MathJax's documentation, the corpus and the curriculum were classified against the game's KaTeX 0.16.11, MathJax 4.1.3 and real LaTeX (TeX Live pdfTeX with amsmath, amssymb, mathtools and other packages): canonical, alias, historical (plain TeX) or unsupported; package; renderable; validated by the answer checker; taught; excluded with a reason. 975 draw in the game, 358 are taught, and those cover 95.3% of the command uses in the corpus. 237 renderable commands are excluded (unsafe, not mathematics, text mode only, web-renderer shorthands such as `\R`, or not verifiable). LaTeX support is not universal: 1,017 candidates do not draw here at all, and the reference lists what is excluded and why.

**Lessons and prerequisites.** The first six lessons cover fractions, square roots, superscripts, subscripts, both scripts at once, sums with limits, roots with an index, and constructions inside constructions. Lesson 1 uses the design example `\frac{\sqrt{x}}{1+x^2}` (fraction, then root, then superscript). The prerequisite graph is on constructions (sums need subscripts and superscripts, an index needs roots, nesting needs fractions and scripts); a lesson opens when its prerequisites are practised or known, and the lesson list shows what a locked lesson needs. The next lesson is chosen in this order: a due review (no teaching; each due construction starts as a short test), the first lesson with a construction not yet known, a construction you keep failing, then free practice. Lesson expressions after the first and every unfamiliar expression come from the equation bank (`tools/lesson/build_lessons.js` → `data/lessons.json`). Only expressions that are not quarantined and whose answers the equivalence engine has cross-checked are used, each with its paper. They must use the lesson's constructions and nothing outside the lessons so far (letters, digits, operators and brackets only besides them), so a beginner never meets several unfamiliar things at once; the field picker chooses which papers they come from when that field has them. Explanations, exercises, mistakes and their wording are written per construction in `lesson.js`; every target, broken variant and prediction option was checked to draw (or fail to draw) as intended.

**Highlighting.** The drawing is marked with KaTeX's `\htmlData` at every structure of the source (`tex.js`). A construction's outline is the union of the glyphs, rules and root signs inside its marked part (KaTeX's own boxes are sometimes smaller than what they draw), so a fraction's outline covers its whole denominator. Answers are checked by the game's equivalence engine, as in every mode.

**Keys.** Enter checks; Alt+H hint; Alt+E explanation; Alt+K I know this; Alt+M more practice; Alt+S skip; Alt+← and Alt+→ previous and next construction; Alt+W whole expression; 1–3 choose. Tab moves between controls as usual.

**Evaluation measures (eval-1, the progress tab).** Kept apart and never replaced by completion: first-attempt accuracy from memory, accuracy on unseen expressions, transfer across families, delayed recall (a day or more later), hint dependence, structural complexity handled, and speed once accuracy is established. A seven-level ladder per unit separates recognition, assisted recall, independent recall, correct application, application in an unfamiliar context, delayed retention and fluent execution (right from memory within 2 s plus 0.35 s per character). Proficiency in Learn is separate from the TCR.

**What was and was not tested.** `tools/curriculum/t29_curriculum.js` (headless Chrome, 29 checks: every lesson opens, the curriculum screen, reference, enforcement, placement for scripted beginner, intermediate, advanced and expert learners, research lessons, phone width). `tools/lesson/lesson_unit.js` (Node, 4,673 checks: the content of every construction, the prerequisite graph, plans per proficiency, feedback wording, evidence rules, lesson choice, the corpus lesson data). `tools/lesson/t28_lesson.js` (headless Chrome, 63 checks on the real page and the real equivalence engine) includes two scripted runs. A scripted beginner who gets each first guided build wrong finishes lesson 1 with the keyboard alone and writes the unfamiliar expression right without hints, with every construction reaching mastered in the model. A scripted experienced learner finishes the lesson with three keys besides typing. These scripts show that the paths work and what they cost; they do not show that people learn from them. That needs people, scored on unfamiliar expressions and on recall after a delay, which the game records in this browser.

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

These numbers check that the model and policy behave as designed under stated assumptions. They are not evidence that people learn better. That needs real players, scored on unseen exercises and delayed recall, which the game records in this browser: the lesson list shows them apart from lesson completion.

Teaching sources: worked-example effect and fading ([Renkl and Atkinson; expertise reversal](https://faculty.engineering.asu.edu/mre/wp-content/uploads/sites/31/2020/02/Exp_Rev_LI06.pdf), [overview](https://en.wikipedia.org/wiki/Worked-example_effect)), retrieval practice, spacing, interleaving, mastery learning and model tracing in intelligent tutoring systems.

**Benchmark of simpler models (bench-1, simulated).** `tools/tutor/bench_models.js` compares nine predictors on 133,040 simulated attempts (400 synthetic learners × 30 days, a generative process that is none of the models; train and test on different learners). AUC on held-out learners: constant 0.50, skill difficulty 0.60, running accuracy 0.61, PFA 0.68, PFA with time since last attempt 0.76, HLR 0.72, fitted BKT 0.68, FSRS-5 memory alone 0.70, the shipped model (fixed-parameter BKT with FSRS discount) 0.67; the true probabilities reach 0.81. So on this simulation a fitted logistic model with a time feature predicts best and the shipped model is not better than simpler ones. It is kept for now because it needs no fitted parameters and its mastery rules are what the evidence rules are built on; the plan is to fit PFA-with-time (and FSRS weights) on real logs once players exist, and switch only if it predicts better on held-out real learners (`tools/tutor/bench_result.json`).

Tests: `tools/tutor/tutor_unit.js` (Node, 39 checks) and `tools/tutor/sim.js` (synthetic simulation). The simulation predates the lesson screen and models the earlier worked-example stages, so its numbers describe the learner model and the scheduling, not the lessons.

## Accounts and the TCR

Code: `account.js` (sign-in and calls to the server), `acctui.js` (header control, account page, gate), `config.js` (public project URL and publishable key; empty means no backend), `server/` (database migration, Edge Function, tests; see `server/README.md`).
- **Sign-in** is passwordless: an emailed 6-digit code (Supabase Auth). The same flow registers and verifies. Messages never reveal whether an address has an account. Registration is free, with no adverts or paid tiers.
- **The gate.** Choosing rated survival or ranked rules without a verified account replaces the game area with "A verified account is required" and three choices: Create free account, Sign in, Continue unrated. Nothing rated starts behind it; Continue unrated is an explicit switch. After verification the player returns to the same activity with the same settings. Signed-in players get a short reminder before anything rated starts (it can be turned off).
- **Server-side enforcement.** Rated survival is run by the server: it chooses each expression, times it with the database clock, checks the answer with the same checker, and changes the rating in one locked, versioned transaction with an append-only audit event (replay-protected). Clients cannot write any table. Any failure answers 503 and the page keeps rated modes closed. Ranked matches (duels, tournaments and the three multiplayer disciplines) are run the same way by the server.
- **Survival (surv-2).** A run stays in one difficulty band (easy, medium or hard; rated runs always medium) and tests how long you last: each expression's deadline is allowance × (T + 1.5 s), where T is the expression's calibrated time, and the allowance shrinks after every expression by the rule multiplayer Endurance uses (`mp.js` `timeLimit`: 2.6 × 0.92 per round) until 0.6, then by 0.97 per round with no floor and no round cap, so every run ends. Three mistakes allowed (skips and timeouts count), no hints, nothing resets after a mistake. Personal timing applies the same allowance to your own predicted median time. Records are kept per band and per rules version; runs under the earlier rules are listed apart. Simulations (synthetic players only): `tools/surv/`.
- **Account screens (ux-2).** The header always offers *ranked* and *leaderboards*; signed out it shows *log in* and a filled *sign up*, signed in a username menu (profile, play ranked, friends, settings, sign out). The profile leads with the TCR (`1468?` while provisional, placement progress, rank and progress to the next rank, last change, a small graph, personal bests, Speed / Endurance / Arena ratings, *play ranked*); uncertainty, conservative rating, field and mode estimates, eligibility, the full history and how the TCR works sit under *detailed statistics*. The ranked screen lists rated survival, the ranked set, duels, tournaments and ranked Speed, Endurance and Arena, one action each. Leaderboards (TCR or a discipline, five scopes in one menu, your row highlighted) are readable signed out (global only). Friends: username search, requests, ratings, challenge. Settings are grouped (profile, preferences, privacy, account, data, delete) with a searchable country list. After a finished practice session a signed-out player sees one quiet sign-up line. Presentation only: no rating calculation changed.
- **Tested** with a real PostgreSQL running the migration and the real handlers, with Supabase Auth emulated (`server/test/server_unit.js`, 57 checks; `server/test/t30_accounts.js`, 38 browser checks, part A on the page as deployed with no backend, part B against the local emulation). Deployed to a live Supabase project on 2026-12-18; see `server/README.md` for the live checks.

## Multiplayer

Code: `mp.js` (rules, shared by the page, the server and the simulations), `mpui.js` (screens), `server/supabase/functions/_shared/mp_handlers.js` and the `mp_*` SQL functions.
- **Speed**: everyone gets the same sequence for a fixed time; harder expressions are worth more; highest score wins.
- **Endurance**: one expression per round for everyone, with a deadline that shrinks each round; miss it and you are out.
- **Arena**: ten problems open at once; the first three players to solve each one score 100 %, 70 % and 40 % of its credit, in the order the server received the answers.
- Ranked matchmaking per discipline (real players only), casual rooms with codes, public room browser, spectators, results with every source and paper.
- Each discipline has its own rating (Weng–Lin, Plackett–Luce); Speed and Endurance also feed the TCR. Arena is limited to 16 players until larger matches are load-tested.
- Tested locally (real PostgreSQL with emulated Auth; browser tests with several players) and with simulated players. Simulations are not evidence about real players.

## Walkthroughs

`tour.js` (tour-1) on [Driver.js](https://driverjs.com/) 1.14, vendored in `vendor/driver` (MIT). A first visit gets a short
"basics" walkthrough in its own sandbox (its own input, preview, hint and skip, checked by the game's equivalence
checker, nothing recorded), then each mode (practice, compete, survival, ranked play, learn, and the multiplayer
disciplines Speed, Endurance, Arena) gets a two- or three-step walkthrough the first time it is entered. The `?` next to
the account control replays any of them.

- State: `localStorage['ltx-tours']`, ids `name@version` (bump one version to re-show one walkthrough). Signed-in
  players' state is also merged into their Auth user metadata (`ltx_tours`). Without storage, state lives for the tab.
- Never starts by itself during a run, over a dialog, or in a tab opened from a multiplayer invitation link. Game
  shortcuts are ignored while a walkthrough or its menu has the keyboard. Practice waits on its "start session" screen.
- The older browser suites (written when practice started by itself) run with `LTX_CONFIG.practiceAutoStartForTests`;
  the site never sets it. t28, t30 and t33 test the "start session" screen.
- Elements are found by `data-tour` attributes. Automated browsers get no walkthroughs unless
  `LTX_CONFIG.toursInTests` is set (`server/test/t33_tours.js`).

## Fields and topics

The field picker in practice and learn has two kinds of entries:
- Fields are groups of arXiv categories.
- Topics are tags found in each paper's title and abstract (see `topics.py` in the build scripts). There are 13 topics: theoretical computer science, plus 12 areas of probability (probability foundations, stochastic processes, stochastic calculus, stochastic differential equations, SPDEs, Malliavin calculus, rough path theory, large deviations, random matrix theory, interacting particle systems, Gaussian processes and percolation theory).

## Running locally

Run `python3 -m http.server` in this folder, then open http://localhost:8000. Rendering uses [KaTeX](https://katex.org) (MIT licence), which is bundled in `kx/`. Rooms use [MQTT.js](https://github.com/mqttjs/MQTT.js) (MIT licence), which is bundled in `vendor/`. The answer checker's second tier uses [MathJax](https://www.mathjax.org) 4.1.3 (Apache-2.0), bundled in `eqv/mj/`. The backend uses [Supabase](https://supabase.com) (Auth and Edge Functions; supabase-js MIT, called from the Edge Function only) and PostgreSQL; tests use [PGlite](https://pglite.dev) (Apache-2.0) and puppeteer-core (Apache-2.0), not shipped. Coverage checks ran real LaTeX from TeX Live (each package under its own licence, used only to check, not shipped).
