# TikZ engine (vendored)

Files in this folder, except `worker.js` and this notice, are copied unchanged from the npm package
`@drgrice1/tikzjax` version 1.0.0-beta24 (`dist/`), published 2025-01-07.

| file | what it is | licence |
|---|---|---|
| `run-tex.js` | web worker: TeX (e-TeX compiled to WebAssembly by web2js) + dvi2html (DVI to SVG) + pako + threads.js | GPL-3.0-or-later (tikzjax, dvi2html); bundled libraries MIT |
| `tex.wasm.gz` | e-TeX 3.14159265-2.6 compiled to WebAssembly (web2js) | Knuth's TeX licence (free use; the name TeX is reserved for the unchanged program) |
| `core.dump.gz` | memory image of TeX with LaTeX 2023-11-01, xcolor and TikZ/PGF already loaded | LaTeX kernel, xcolor, PGF/TikZ: LPPL 1.3c (PGF also GPL-2) |
| `tex_files/*.gz` | TeX packages and TikZ libraries loaded on demand | LPPL 1.3c (PGF/TikZ, pgfplots, tikz-cd, amsmath …) |
| `fonts/*.woff2`, `fonts.css` | Computer Modern glyphs as web fonts, converted by tikzjax from the BaKoMa TrueType fonts | BaKoMa fonts licence (free redistribution); see "open questions" in learn/README.md |

Sources: https://github.com/drgrice1/tikzjax, https://github.com/drgrice1/web2js, https://github.com/drgrice1/dvi2html,
original work by Jim Fowler (https://github.com/kisonecat/tikzjax). Licence texts: `COPYING.GPL-3`, `COPYING.LPPL-1.3c`.

SHA-256 of the vendored binaries:

```
45532e94a8aab00edd7a76ddd12f035c1570978be2a87931caed2b2c5c4bc9a7  run-tex.js
9c03bf7c0b25ac5561347974470344462c2079cb32e5863525500cf913b2d280  core.dump.gz
23aee0edee4322ce7918a844ed9ac7c869db34c808763465a0ce4f9394faface  tex.wasm.gz
```

`worker.js` is ours: it runs `run-tex.js` with fetch limited to the files of this folder (no network, no other
paths) and without XMLHttpRequest, WebSocket, IndexedDB or importScripts. The engine is used only through messages
(see learn/render.js); it is not linked into the rest of the site.
