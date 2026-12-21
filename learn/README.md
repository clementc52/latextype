# Learn tracks (academy phase 1: architecture + TikZ slice)

## What exists

| file | version | role |
|---|---|---|
| `learn/tracks.js` | tracks-1 | Track registry (12 tracks; `math` and `tikz` available, the rest listed as planned), TikZ stage map, `migrate(store)` |
| `learn/render.js` | render-1 | Rendering providers (`katex`, `tikz`), LRU cache, latest-wins `Preview`, SVG sanitizer, TeX log → diagnostics |
| `learn/packages.js` | pkg-1 | Package/library registry with per-runtime status and fixtures (nothing is "supported" without a passing fixture) |
| `learn/tikzstruct.js` | tikz-struct-1 | Reads the TikZ subset taught so far into geometry; compares two drawings |
| `learn/validate.js` | validate-1 | Validation providers (`math-eqv` wraps the existing checker, `tikz`), evidence rules |
| `learn/tracks/tikz.js` | tikz-cur-1 | 9 units, 9 lessons in 3 stages, 21 original diagrams, generators, repair tasks |
| `learn/tikzui.js` | tikz-ui-1 | TikZ lesson screen (teach → guided → repair → recall → whole diagram → unfamiliar diagram) |
| `learn/academy.js` | | Track row on the Learn screen; lazy-loads a track's modules |
| `vendor/tikzjax/` | 1.0.0-beta24 | TeX engine (see `NOTICE.md`), plus our `worker.js` |

Maths learning is unchanged: `lesson.js`, `lessonui.js`, `curriculum.js` and the checker are still the maths track.
The only changes to existing modules: `tutor.js` understands namespaced skill ids (`tikz:k:line`) and filters
`summary`/`measures` by domain (default `math`), `lessonui.js` counts only maths skills for its first-run question,
`app.js` opens Learn through `Academy`.

## Audit findings (before this phase)

- Learner model: `tutor.js` (BKT + FSRS-5) is generic over skill ids and evidence kinds (copy, recognize, assisted,
  recall, transfer, retention). It generalizes without a new algorithm: only ids needed a namespace and summaries a
  domain filter.
- Lesson engine: `lesson.js`/`lessonui.js` are bound to KaTeX anchors, maths chunks and the equivalence checker. A
  second, small lesson screen for drawings was simpler and safer than generalizing that state machine.
- Storage: one localStorage blob (`texterm`). New data lives in `store.learn` (`{v:1, track, tracks:{tikz:{…}}}`);
  `store.tutor` keeps everything, maths and TikZ, in one model.
- Rated play (TCR, ranked, multiplayer, Survival) does not read Learn data and is not connected to any compiler.

## Engine choice

| option | what it compiles | size on first use | licence | verdict |
|---|---|---|---|---|
| TikZJax (`@drgrice1/tikzjax` 1.0.0-beta24) | e-TeX + LaTeX + TikZ (preloaded), DVI → SVG | ~8 MB gz (core 5.8 MB, fonts 1.8 MB) | GPL-3.0+ (engine), LPPL (TeX files) | chosen for graphics |
| texlyre-busytex 1.4.1 | pdfTeX/XeTeX/LuaTeX, BibTeX, Biber | ~32 MB WASM + 90–400 MB data | AGPL-3.0 | deferred: full documents (phase 4) |
| SwiftLaTeX | pdfTeX/XeTeX | not on npm; not inspected | AGPL | not evaluated |
| pdf.js (`pdfjs-dist` 6.5) | PDF display only | ~1 MB | Apache-2.0 | for PDF previews later |

Measured in headless Chrome on localhost: cold start 0.9 s; warm compile P50 0.22 s, P95 0.23 s (30 drawings); no
main-thread task over 50 ms while compiling; main-thread heap ~9 MB (the worker uses ~164 MB of WASM memory while
alive and is released after 90 s idle). On a slow connection the first drawing waits for ~8 MB of downloads.

## Safety

- The engine runs only in a Web Worker (`worker.js`): `fetch` is limited to `tex.wasm.gz`, `core.dump.gz` and
  `tex_files/*.gz` on the same origin; XMLHttpRequest, WebSocket, EventSource, IndexedDB, caches, importScripts and
  nested workers are removed. `\input`/`\openin` of anything else fails and is reported as blocked.
- TeX in WASM has no shell (`\write18` writes to the log only).
- Limits: 6,000 characters of source, 8 s per compile (then the worker is terminated and restarted), 800 KB of SVG,
  400 log lines. TeX capacity errors are a resource limit.
- Learner source may not contain `\usepackage`, `\usetikzlibrary`, `\documentclass` or a document; the exercise
  chooses packages/libraries from `packages.js`.
- Output SVG is parsed and rebuilt from an allow-list (no script, handlers, foreignObject, images, external or
  `javascript:` references, `@import`); ids get a per-drawing prefix.
- Maths and practice pages never load the engine (tested by request logging).

## How answers are judged

A TikZ answer must (1) compile, (2) produce the same drawing as the target, read structurally (segments merged when
collinear, closed shapes, circles, fills, arrows, node text and placement, line styles; tolerance 0.02 cm) and
(3) use the construction the exercise teaches (e.g. `++` in the relative-coordinates lesson). Statuses: correct,
incorrect, incomplete, unsupported, indeterminate, infrastructure. Only correct/incorrect are recorded. Pasted
answers are `copy` evidence; two hints or the explanation make it `assisted`; a revealed answer is a failure; an
engine failure records nothing.

## Limitations (honest list)

- The structural reader knows only what the 9 lessons teach. `arc`, `\foreach`, `plot`, `controls`, `shift`,
  `scale`, named styles and node shapes compile but are judged `indeterminate` (not counted).
- Only TikZ itself, xcolor, `arrows.meta` and `positioning` are verified. pgfplots and tikz-cd files ship with the
  engine but are marked "not yet" until they have fixtures and lessons. minted is excluded (needs shell escape).
- Text in drawings uses Computer Modern only; no `\includegraphics`.
- First use needs ~8 MB; offline use works only if the browser cached the files.
- Lesson text is English only, like the rest of the site.

## Open questions and deferred decisions

- Licensing: the engine is GPL-3.0+ and lives in its own worker file, used only through messages. Whether that
  counts as aggregation for the site's own licence should be confirmed by the owner. The BaKoMa font licence permits
  free redistribution but its wording is old; it is reproduced as published by tikzjax.
- Full documents (sections, bibliography, Beamer) need a pdfTeX/XeTeX engine; busytex is the candidate, but its size
  needs a download-on-demand design. Deferred to the document tracks.
- Server-side compiling is not used and not needed for this slice.

## Tests

- `tools/learn/learn_unit.js` (node, 56 checks): integrity, deterministic variants, taught-constructs-only,
  structural reading, validation outcomes (render stubbed), Tutor namespacing and domain separation, migration.
- `server/test/t36_tikz.js` (real browser, real engine, 54 checks): every fixture/diagram/variant compiles and
  validates, broken repairs never pass, cache and preview, security limits, sanitizer, lesson UI and evidence,
  resume, due review, track switching, mobile, themes, performance.
