/* \LaTeX\text{type} — package and library registry (pkg-1).
 *
 * An explicit capability list: a package or TikZ library is offered by a runtime only when it is listed here with
 * that runtime AND its fixtures compile and draw as expected (server/test/t36_tikz.js compiles every fixture). Real
 * LaTeX availability is not LaTeXtype runtime support: anything else is "unsupported", never silently simulated.
 * Fields: id, kind (package | tikzlibrary), version (the distribution snapshot inside the engine), runtimes, engines,
 * dependencies, capabilities, limitations, documentation, ctan, license, lessons, fixtures [{source, expect}].
 */
(function (root) {
  'use strict';
  const VERSION = 'pkg-1';
  const SNAP = 'tikzjax 1.0.0-beta24 (PGF/TikZ as in its core dump)';
  const P = [
    {id: 'tikz', kind: 'package', version: SNAP, runtimes: ['tikz'], engines: ['etex', 'pdftex', 'xetex', 'luatex'], dependencies: ['pgf', 'xcolor'],
      capabilities: ['graphics'], preloaded: true, limitations: ['no externalization', 'no \\includegraphics (no image files)', 'text uses Computer Modern only'],
      documentation: 'https://tikz.dev/', ctan: 'https://ctan.org/pkg/pgf', license: 'LPPL-1.3c OR GPL-2.0', lessons: ['tikz.lines', 'tikz.relative', 'tikz.circles', 'tikz.rects', 'tikz.fill', 'tikz.style', 'tikz.arrows', 'tikz.nodes', 'tikz.compose'],
      fixtures: [{source: '\\begin{tikzpicture}\\draw (0,0) -- (1,1);\\end{tikzpicture}', expect: 'success'}]},
    {id: 'xcolor', kind: 'package', version: SNAP, runtimes: ['tikz'], engines: ['etex', 'pdftex', 'xetex', 'luatex'], dependencies: [], capabilities: ['color'], preloaded: true,
      limitations: ['loaded with the svgnames option'], documentation: 'https://ctan.org/pkg/xcolor', ctan: 'https://ctan.org/pkg/xcolor', license: 'LPPL-1.3c', lessons: ['tikz.style'],
      fixtures: [{source: '\\begin{tikzpicture}\\draw[red!50!blue] (0,0) -- (1,0);\\end{tikzpicture}', expect: 'success'}]},
    {id: 'arrows.meta', kind: 'tikzlibrary', version: SNAP, runtimes: ['tikz'], engines: ['etex', 'pdftex', 'xetex', 'luatex'], dependencies: ['tikz'], capabilities: ['arrow tips'],
      limitations: [], documentation: 'https://tikz.dev/tikz-arrows', ctan: 'https://ctan.org/pkg/pgf', license: 'LPPL-1.3c OR GPL-2.0', lessons: ['tikz.arrows'],
      fixtures: [{source: '\\begin{tikzpicture}\\draw[-{Stealth}] (0,0) -- (1,0);\\end{tikzpicture}', expect: 'success', libraries: ['arrows.meta']}]},
    {id: 'positioning', kind: 'tikzlibrary', version: SNAP, runtimes: ['tikz'], engines: ['etex', 'pdftex', 'xetex', 'luatex'], dependencies: ['tikz'], capabilities: ['relative node placement'],
      limitations: [], documentation: 'https://tikz.dev/library-positioning', ctan: 'https://ctan.org/pkg/pgf', license: 'LPPL-1.3c OR GPL-2.0', lessons: [],
      fixtures: [{source: '\\begin{tikzpicture}\\node (a) {A};\\node[right=of a] {B};\\end{tikzpicture}', expect: 'success', libraries: ['positioning']}]},
    // in the engine's files but not offered yet: no lesson and no fixture verified (listed so the reference is honest)
    {id: 'pgfplots', kind: 'package', version: SNAP, runtimes: [], engines: ['etex', 'pdftex', 'xetex', 'luatex'], dependencies: ['tikz'], capabilities: ['plots'], limitations: ['present in the engine files, not verified here yet'],
      documentation: 'https://ctan.org/pkg/pgfplots', ctan: 'https://ctan.org/pkg/pgfplots', license: 'GPL-3.0-or-later', lessons: [], fixtures: []},
    {id: 'tikz-cd', kind: 'package', version: SNAP, runtimes: [], engines: ['etex', 'pdftex', 'xetex', 'luatex'], dependencies: ['tikz'], capabilities: ['commutative diagrams'], limitations: ['present in the engine files, not verified here yet'],
      documentation: 'https://ctan.org/pkg/tikz-cd', ctan: 'https://ctan.org/pkg/tikz-cd', license: 'LPPL-1.3', lessons: [], fixtures: []},
    {id: 'minted', kind: 'package', version: null, runtimes: [], engines: ['pdftex', 'xetex', 'luatex'], dependencies: [], capabilities: ['code highlighting'], limitations: ['needs shell escape and Python (Pygments): excluded on purpose'],
      documentation: 'https://ctan.org/pkg/minted', ctan: 'https://ctan.org/pkg/minted', license: 'LPPL-1.3', lessons: [], fixtures: [], excluded: true}
  ];
  const byId = new Map(P.map(p => [p.id, p]));
  const runtimePackages = rt => P.filter(p => p.kind === 'package' && p.runtimes.includes(rt) && !p.preloaded).map(p => p.id);
  const runtimeLibraries = rt => P.filter(p => p.kind === 'tikzlibrary' && p.runtimes.includes(rt)).map(p => p.id);
  const status = id => { const p = byId.get(id); return !p ? 'unknown' : p.excluded ? 'excluded' : p.runtimes.length ? 'supported' : 'not yet' };
  const api = {VERSION, PACKAGES: P, get: id => byId.get(id), runtimePackages, runtimeLibraries, status};
  root.LearnPackages = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
