/* \LaTeX\text{type} — learning tracks (tracks-1).
 *
 * The registry of tracks. A track has a stable id, a name, what it is for, the tracks or skills it builds on, a
 * curriculum manifest, the renderer and validator it needs, its exercise types, packages, reference links, its own
 * stages (not the maths track's six) and what proficiency means in it, stated as things the learner can do.
 * status: 'available' (lessons and checks exist and are tested) or 'planned' (nothing is offered yet; the catalog
 * says so). Mathematics is the existing curriculum (curriculum.js + lesson.js + lessonui.js), unchanged.
 */
(function (root) {
  'use strict';
  const VERSION = 'tracks-1';
  const TRACKS = [
    {id: 'math', name: 'Mathematics', status: 'available', description: 'Mathematical notation, from fractions to research expressions.',
      prerequisites: [], manifest: 'builtin:curriculum.js', renderer: 'katex', validator: 'math-eqv', exercises: ['build', 'complete', 'repair', 'predict', 'whole', 'apply', 'review', 'placement'],
      packages: ['amsmath', 'amssymb'], reference: 'curriculum.js W (command reference)',
      stages: 'builtin:Cur.STAGES', proficiency: 'Typeset unfamiliar research expressions correctly without help (Cur.STAGES[].can).'},
    {id: 'tikz', name: 'TikZ graphics', status: 'available', description: 'Drawing with TikZ: coordinates, paths, shapes, styles, arrows and labels.',
      prerequisites: [], manifest: 'learn/tracks/tikz.js', renderer: 'tikz', validator: 'tikz', exercises: ['example', 'build', 'repair', 'whole', 'apply', 'review', 'diagnostic'],
      packages: ['tikz', 'xcolor'], libraries: ['arrows.meta'], reference: 'https://tikz.dev/',
      stages: [
        {n: 1, id: 'foundations', name: 'Graphics foundations', can: 'Draw lines, closed shapes, circles, ellipses, rectangles and grids at given coordinates, absolute or relative.'},
        {n: 2, id: 'styling', name: 'Visual styling', can: 'Fill shapes and choose colour, thickness, dash pattern and arrow tips on purpose.'},
        {n: 3, id: 'nodes', name: 'Nodes and labels', can: 'Place text and mathematics at points and along lines, on the intended side.'}
      ],
      planned: ['paths and geometry (arcs, curves, calc, intersections)', 'transformations and scopes', '\\foreach and parameterized drawings', 'positioning library and anchors', 'scientific diagrams', 'advanced TikZ'],
      proficiency: 'Build an unfamiliar diagram from a description and its picture, using only the constructions learned, without hints.'},
    {id: 'fundamentals', name: 'LaTeX fundamentals', status: 'planned', description: 'Documents: structure, text, lists, layout, cross-references.', prerequisites: [], renderer: 'document', validator: 'document', needs: 'a full-document compiler (phase 4)'},
    {id: 'tables', name: 'Tables and figures', status: 'planned', description: 'Tables, booktabs, siunitx, figures, captions and floats.', prerequisites: ['fundamentals'], renderer: 'document', validator: 'document'},
    {id: 'pgfplots', name: 'Scientific visualization', status: 'planned', description: 'PGFPlots: axes, functions, data, legends.', prerequisites: ['tikz'], renderer: 'tikz', validator: 'tikz'},
    {id: 'academic', name: 'Academic writing', status: 'planned', description: 'Theorems, proofs, numbered equations and references.', prerequisites: ['math', 'fundamentals'], renderer: 'document', validator: 'document'},
    {id: 'bib', name: 'Bibliographies and references', status: 'planned', description: 'BibTeX, biblatex, citation styles, multi-file projects.', prerequisites: ['fundamentals'], renderer: 'document', validator: 'document'},
    {id: 'beamer', name: 'Presentations', status: 'planned', description: 'Beamer frames, blocks, columns and overlays.', prerequisites: ['fundamentals'], renderer: 'document', validator: 'document'},
    {id: 'cs', name: 'Computer science', status: 'planned', description: 'Pseudocode, listings, proof trees, automata.', prerequisites: ['fundamentals', 'tikz'], renderer: 'document', validator: 'document'},
    {id: 'disciplines', name: 'Discipline-specific typesetting', status: 'planned', description: 'Units, chemistry, circuits, commutative diagrams.', prerequisites: ['fundamentals'], renderer: 'document', validator: 'document'},
    {id: 'programming', name: 'Advanced LaTeX programming', status: 'planned', description: 'Macros, environments, counters, key-value interfaces, LaTeX3.', prerequisites: ['fundamentals'], renderer: 'document', validator: 'behaviour'},
    {id: 'debugging', name: 'Debugging and workflows', status: 'planned', description: 'Reading errors, multi-file projects, engines.', prerequisites: ['fundamentals'], renderer: 'document', validator: 'document'}
  ];
  const byId = new Map(TRACKS.map(t => [t.id, t]));
  // learner state for the tracks (store.learn); store.tutor (the learner model) is shared and never reset
  const STATE_V = 1;
  function migrate(store){
    const L = store.learn;
    if (!L || typeof L !== 'object') store.learn = {v: STATE_V, track: 'math', tracks: {}};
    else {
      if (!L.v) L.v = 1;
      if (!L.tracks || typeof L.tracks !== 'object') L.tracks = {};
      if (!byId.has(L.track) || byId.get(L.track).status !== 'available') L.track = 'math';
    }
    return store.learn;
  }
  const api = {VERSION, TRACKS, get: id => byId.get(id), available: () => TRACKS.filter(t => t.status === 'available'), migrate, STATE_V};
  root.LearnTracks = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
