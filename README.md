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

Learn mode draws the target and lets you build its LaTeX in any order, with any spelling that draws the same. As you type, every finished part of the target turns bright, and a hint line names the structure at the cursor and its parts that are still empty, missing or different. A command you have not learned yet is spelled out; one you have learned is not, and the hint button shows it. Typing aids are optional: Tab after a command fills in its empty argument groups, Tab and Shift+Tab move between argument slots, `{` closes itself, and Alt with the up or down arrow widens or narrows the selection to the structure around the cursor. The answer is still accepted only by the answer checker above. Mastery is kept for each command and for each command family (fractions, roots, scripts, big operators, delimiters, accents, fonts and so on), and the next learn expression is picked to favour what is due for review or still weak.

Both use one structure model (`struct.js`) on top of the game's own tolerant parser (`tex.js`), which keeps exact source positions even for unfinished input. Libraries considered:
- unified-latex 1.8.4 (59 KB gzipped) loses positions on unfinished input, such as `x_{i` or `\frac` without arguments.
- tree-sitter-latex has no maintained npm grammar and needs a 4.7 MB WebAssembly runtime.
- CodeMirror 6 (view, state and commands: 90 KB gzipped) would work, but learn mode needs one line of source with highlighting, slot navigation and undo, which a textarea over a mirrored layer gives without a new dependency.
- KaTeX already draws every fragment, and MathJax stays in the answer checker only.

Tests: `tools/struct/struct_unit.js` (Node) and `tools/struct/t26_review_learn.js` (headless Chrome against a local server).

## Fields and topics

The field picker in practice and learn has two kinds of entries:
- Fields are groups of arXiv categories.
- Topics are tags found in each paper's title and abstract (see `topics.py` in the build scripts). There are 13 topics: theoretical computer science, plus 12 areas of probability (probability foundations, stochastic processes, stochastic calculus, stochastic differential equations, SPDEs, Malliavin calculus, rough path theory, large deviations, random matrix theory, interacting particle systems, Gaussian processes and percolation theory).

## Running locally

Run `python3 -m http.server` in this folder, then open http://localhost:8000. Rendering uses [KaTeX](https://katex.org) (MIT licence), which is bundled in `kx/`. Rooms use [MQTT.js](https://github.com/mqttjs/MQTT.js) (MIT licence), which is bundled in `vendor/`.
