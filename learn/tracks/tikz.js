/* \LaTeX\text{type} — TikZ track curriculum (tikz-cur-1).
 *
 * Units follow the lesson-1 unit format (lesson.js UNITS: name, explain, syntax, example, build, repair) extended for
 * graphics: example.params are typed, named, editable arguments (number with range and step, or a choice);
 * gen(r) makes a fresh build task from a seeded random source (deterministic, so tests can check every variant);
 * need / forbid name the construction a task must show (see learn/validate.js); skills are the learner-model skills
 * (namespaced tikz:k:*). Tasks only use constructions of the unit and of units the lesson requires before it.
 * DIAGRAMS are original diagrams written for this site (no third-party source) for whole-diagram and unfamiliar
 * transfer tasks; units lists what each one needs. Every target here is compiled by server/test/t36_tikz.js.
 */
(function (root) {
  'use strict';
  const VERSION = 'tikz-cur-1';
  const pic = (...lines) => `\\begin{tikzpicture}\n${lines.map(l => '  ' + l).join('\n')}\n\\end{tikzpicture}`;
  const P = (x, y) => `(${x},${y})`;
  const ri = (r, a, b) => a + Math.floor(r() * (b - a + 1));
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  // distinct integer points in a box (no two equal, no three in a straight line one after the other)
  function pts(r, n, X = 3, Y = 2){
    for (let k = 0; k < 50; k++){
      const p = []; while (p.length < n){ const q = [ri(r, 0, X), ri(r, 0, Y)]; if (!p.some(o => o[0] === q[0] && o[1] === q[1])) p.push(q) }
      let ok = true; for (let i = 2; i < n; i++){ const [a, b, c] = [p[i - 2], p[i - 1], p[i]]; if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) === 0) ok = false }
      if (ok) return p;
    }
    return [[0, 0], [2, 1], [3, 0]].slice(0, n);
  }
  const say = s => s;
  const COLS = ['red', 'blue', 'green', 'orange', 'gray'];

  const UNITS = {
    lines: {
      name: 'Lines', skills: ['tikz:k:picture', 'tikz:k:line'], pre: [], stage: 1,
      objectives: ['Write a tikzpicture with \\draw', 'Place points with (x,y) coordinates', 'Join points with --, ending the path with ;'],
      explain: ['A drawing goes inside `\\begin{tikzpicture}` … `\\end{tikzpicture}`.', '`\\draw` draws a path. A point is written `(x,y)`: x centimetres to the right of the origin, y up.',
        '`--` joins two points with a straight line. Several `--` in a row make one path with corners.', 'Every path ends with a semicolon `;`.'],
      syntax: '\\draw (x1,y1) -- (x2,y2);',
      example: {tpl: pic('\\draw (#0,#1) -- (#2,#3);'), params: [{name: 'x1', type: 'number', min: -1, max: 3, step: .5, v: 0}, {name: 'y1', type: 'number', min: -1, max: 2, step: .5, v: 0}, {name: 'x2', type: 'number', min: -1, max: 3, step: .5, v: 2}, {name: 'y2', type: 'number', min: -1, max: 2, step: .5, v: 1}]},
      need: ['--'],
      gen(r){ const n = r() < .5 ? 2 : 3, p = pts(r, n); return {target: pic('\\draw ' + p.map(q => P(...q)).join(' -- ') + ';'), say: n === 2 ? `a line from ${P(...p[0])} to ${P(...p[1])}` : `one path from ${P(...p[0])} to ${P(...p[1])} to ${P(...p[2])}`} },
      repair: [
        {bad: pic('\\draw (0,0) -- (2,1)'), target: pic('\\draw (0,0) -- (2,1);'), why: 'Every path ends with ;'},
        {bad: pic('\\draw (0,0) - (2,1);'), target: pic('\\draw (0,0) -- (2,1);'), why: 'A line is two hyphens: --'},
        {bad: pic('\\draw (0,0) -- (3 1);'), target: pic('\\draw (0,0) -- (3,1);'), why: 'x and y are separated by a comma'},
        {bad: pic('\\drow (1,0) -- (1,2);'), target: pic('\\draw (1,0) -- (1,2);'), why: 'The command is \\draw'}
      ],
      mistakes: ['forgetting the ; at the end of a path', 'a single - instead of --', 'writing (x y) without a comma']
    },
    relative: {
      name: 'Relative coordinates', skills: ['tikz:k:relative'], pre: ['lines'], stage: 1,
      objectives: ['Move from the last point with ++(dx,dy)', 'Chain relative steps'],
      explain: ['`++(dx,dy)` is a point dx to the right and dy up from the last point.', 'It becomes the new current point, so steps can be chained: `(0,0) -- ++(2,0) -- ++(0,1)` ends at (2,1).',
        'Negative steps go left or down: `++(-1,0)`.'],
      syntax: '\\draw (x,y) -- ++(dx,dy) -- ++(dx,dy);',
      example: {tpl: pic('\\draw (#0,#1) -- ++(#2,#3) -- ++(#4,#5);'), params: [{name: 'x', type: 'number', min: -1, max: 2, step: .5, v: 0}, {name: 'y', type: 'number', min: -1, max: 2, step: .5, v: 0},
        {name: 'dx1', type: 'number', min: -2, max: 3, step: .5, v: 2}, {name: 'dy1', type: 'number', min: -2, max: 2, step: .5, v: 0}, {name: 'dx2', type: 'number', min: -2, max: 3, step: .5, v: 0}, {name: 'dy2', type: 'number', min: -2, max: 2, step: .5, v: 1}]},
      need: ['++'],
      gen(r){ const x = ri(r, 0, 1), y = ri(r, 0, 1), a = pick(r, [[2, 0], [1, 0], [3, 0], [0, 2]]), b = pick(r, [[0, 1], [0, -1], [1, 1], [-1, 1], [1, 0]]);
        if (a[0] === 0 && b[0] === 0) b[0] = 1;
        const w = ([dx, dy]) => [dx ? `${Math.abs(dx)} ${dx > 0 ? 'right' : 'left'}` : '', dy ? `${Math.abs(dy)} ${dy > 0 ? 'up' : 'down'}` : ''].filter(Boolean).join(' and ');
        return {target: pic(`\\draw ${P(x, y)} -- ++${P(...a)} -- ++${P(...b)};`), say: `start at ${P(x, y)}, go ${w(a)}, then ${w(b)} (use ++ steps)`} },
      repair: [
        {bad: pic('\\draw (0,0) -- +(2,0) -- +(0,1);'), target: pic('\\draw (0,0) -- ++(2,0) -- ++(0,1);'), why: 'A single + does not move the current point; ++ does'},
        {bad: pic('\\draw (1,0) -- ++(2,0) -- ++(2,1);'), target: pic('\\draw (1,0) -- ++(2,0) -- ++(0,1);'), why: 'The second step goes straight up: ++(0,1)'}
      ],
      mistakes: ['+ instead of ++ (+ does not move the current point)', 'writing the absolute target point after ++']
    },
    cycle: {
      name: 'Closed paths', skills: ['tikz:k:cycle'], pre: ['lines'], stage: 1,
      objectives: ['Close a path with -- cycle'],
      explain: ['`-- cycle` closes the path: it draws a line back to the first point.', 'Unlike repeating the first point, it joins the last corner cleanly, and the path counts as closed (it can be filled later).'],
      syntax: '\\draw (x1,y1) -- (x2,y2) -- (x3,y3) -- cycle;',
      example: {tpl: pic('\\draw (0,0) -- (#0,#1) -- (#2,#3) -- cycle;'), params: [{name: 'x2', type: 'number', min: 0, max: 3, step: .5, v: 2}, {name: 'y2', type: 'number', min: -1, max: 2, step: .5, v: 0}, {name: 'x3', type: 'number', min: -1, max: 3, step: .5, v: 1}, {name: 'y3', type: 'number', min: 0, max: 2.5, step: .5, v: 2}]},
      need: ['cycle'],
      gen(r){ const n = r() < .6 ? 3 : 4, p = n === 3 ? pts(r, 3) : pick(r, [[[0, 0], [2, 0], [2, 1], [0, 1]], [[1, 0], [2, 1], [1, 2], [0, 1]], [[0, 0], [3, 0], [2, 1], [1, 1]]]);
        return {target: pic('\\draw ' + p.map(q => P(...q)).join(' -- ') + ' -- cycle;'), say: `a closed shape with corners ${p.map(q => P(...q)).join(', ')} (close it with cycle)`} },
      repair: [
        {bad: pic('\\draw (0,0) -- (2,0) -- (1,2) -- cycle'), target: pic('\\draw (0,0) -- (2,0) -- (1,2) -- cycle;'), why: 'The path still ends with ;'},
        {bad: pic('\\draw (0,0) -- (2,0) -- (1,2) cycle;'), target: pic('\\draw (0,0) -- (2,0) -- (1,2) -- cycle;'), why: 'cycle is reached with --, like any other point'}
      ],
      mistakes: ['cycle without -- before it', 'repeating the first point instead of cycle (the corner is not joined)']
    },
    circles: {
      name: 'Circles and ellipses', skills: ['tikz:k:circle'], pre: ['lines'], stage: 1,
      objectives: ['Draw a circle from its centre and radius', 'Draw an ellipse from its two radii'],
      explain: ['`(x,y) circle (r)` draws a circle with centre (x,y) and radius r.', '`(x,y) ellipse (a and b)` draws an ellipse: a is the horizontal radius, b the vertical one.',
        'The centre comes first, then the shape: `\\draw (1,1) circle (0.5);`.'],
      syntax: '\\draw (x,y) circle (r);   \\draw (x,y) ellipse (a and b);',
      example: {tpl: pic('\\draw (#0,#1) circle (#2);', '\\draw (3,0) ellipse (#3 and #4);'), params: [{name: 'x', type: 'number', min: -1, max: 1, step: .5, v: 0}, {name: 'y', type: 'number', min: -1, max: 1, step: .5, v: 0}, {name: 'r', type: 'number', min: .25, max: 1.5, step: .25, v: 1},
        {name: 'a', type: 'number', min: .25, max: 1.5, step: .25, v: 1}, {name: 'b', type: 'number', min: .25, max: 1.5, step: .25, v: .5}]},
      need: [],
      gen(r){ if (r() < .65){ const x = ri(r, 0, 3), y = ri(r, 0, 2), rr = pick(r, [.5, 1, 1.5, 2]); return {target: pic(`\\draw ${P(x, y)} circle (${rr});`), say: `a circle with centre ${P(x, y)} and radius ${rr}`, need: ['circle']} }
        const x = ri(r, 0, 2), y = ri(r, 0, 2), a = pick(r, [1, 1.5, 2]), b = pick(r, [.5, 1]); return {target: pic(`\\draw ${P(x, y)} ellipse (${a} and ${b});`), say: `an ellipse with centre ${P(x, y)}, horizontal radius ${a}, vertical radius ${b}`, need: ['ellipse']} },
      repair: [
        {bad: pic('\\draw circle (1) (0,0);'), target: pic('\\draw (0,0) circle (1);'), why: 'The centre comes before circle'},
        {bad: pic('\\draw (0,0) ellipse (2,1);'), target: pic('\\draw (0,0) ellipse (2 and 1);'), why: 'The two radii of an ellipse are separated by "and"'},
        {bad: pic('\\draw (1,1) circle 1;'), target: pic('\\draw (1,1) circle (1);'), why: 'The radius is in parentheses'}
      ],
      mistakes: ['the radius without parentheses', 'ellipse radii with a comma instead of "and"', 'giving the diameter instead of the radius']
    },
    rects: {
      name: 'Rectangles and grids', skills: ['tikz:k:rectangle', 'tikz:k:grid'], pre: ['lines'], stage: 1,
      objectives: ['Draw a rectangle from two opposite corners', 'Draw a grid, with its step'],
      explain: ['`(x1,y1) rectangle (x2,y2)` draws the rectangle with these two opposite corners.', '`(x1,y1) grid (x2,y2)` fills the same box with grid lines, one every centimetre.',
        '`grid[step=0.5]` puts the lines every 0.5 cm instead.'],
      syntax: '\\draw (x1,y1) rectangle (x2,y2);   \\draw (x1,y1) grid (x2,y2);',
      example: {tpl: pic('\\draw (0,0) rectangle (#0,#1);', '\\draw (0,-2) grid[step=#2] (3,-0.5);'), params: [{name: 'x2', type: 'number', min: .5, max: 3, step: .5, v: 2}, {name: 'y2', type: 'number', min: .5, max: 2, step: .5, v: 1}, {name: 'step', type: 'choice', options: ['1', '0.5', '0.25'], v: '0.5'}]},
      need: [],
      gen(r){ if (r() < .7){ const x = ri(r, 0, 1), y = ri(r, 0, 1), w = ri(r, 1, 3), h = ri(r, 1, 2); return {target: pic(`\\draw ${P(x, y)} rectangle ${P(x + w, y + h)};`), say: `a rectangle with corners ${P(x, y)} and ${P(x + w, y + h)}`, need: ['rectangle'], skills: ['tikz:k:rectangle']} }
        const w = ri(r, 2, 3), h = ri(r, 1, 2), st = pick(r, [1, 0.5]); return {target: pic(`\\draw (0,0) grid${st === 1 ? '' : `[step=${st}]`} ${P(w, h)};`), say: `a grid from (0,0) to ${P(w, h)} with a line every ${st} cm`, need: ['grid'], skills: ['tikz:k:grid']} },
      repair: [
        {bad: pic('\\draw (0,0) -- rectangle (2,1);'), target: pic('\\draw (0,0) rectangle (2,1);'), why: 'rectangle replaces --: the first point, then rectangle, then the opposite corner'},
        {bad: pic('\\draw (0,0) grid (2,1) [step=0.5];'), target: pic('\\draw (0,0) grid[step=0.5] (2,1);'), why: 'The step option comes right after grid'}
      ],
      mistakes: ['giving width and height instead of the opposite corner', 'step written after the corner']
    },
    fill: {
      name: 'Filling shapes', skills: ['tikz:k:fill'], pre: ['cycle', 'circles', 'rects'], stage: 2,
      objectives: ['Fill a closed shape with \\fill', 'Fill and outline it with \\filldraw'],
      explain: ['`\\fill` fills a closed shape (a circle, a rectangle or a path ending in `-- cycle`) and draws no outline.', '`\\filldraw` fills it and draws the outline.',
        '`\\fill[blue]` fills in blue. With `\\filldraw[fill=blue]` the inside is blue and the outline stays black.'],
      syntax: '\\fill[colour] (x,y) circle (r);   \\filldraw[fill=colour] (x1,y1) rectangle (x2,y2);',
      example: {tpl: pic('\\#0[#1] (0,0) circle (1);', '\\#0[#1] (1.5,-1) rectangle (3,1);'), params: [{name: 'command', type: 'choice', options: ['fill', 'filldraw', 'draw'], v: 'fill'}, {name: 'options', type: 'choice', options: ['blue', 'fill=blue', 'red', 'fill=orange'], v: 'blue'}]},
      need: [],
      gen(r){ const c = pick(r, COLS), outline = r() < .4;
        const shape = pick(r, ['circle', 'rect', 'tri']), x = ri(r, 0, 2), y = ri(r, 0, 1);
        const body = shape === 'circle' ? `${P(x, y)} circle (${pick(r, [.5, 1])})` : shape === 'rect' ? `${P(x, y)} rectangle ${P(x + ri(r, 1, 2), y + 1)}` : `${P(x, y)} -- ${P(x + 2, y)} -- ${P(x + 1, y + 1)} -- cycle`;
        const what = shape === 'circle' ? 'circle' : shape === 'rect' ? 'rectangle' : 'triangle';
        return outline ? {target: pic(`\\filldraw[fill=${c}] ${body};`), say: `a ${what}, filled ${c} with a black outline: ${body.replace(/ -- cycle/, '')}`, need: ['\\filldraw']}
          : {target: pic(`\\fill[${c}] ${body};`), say: `a ${what} filled ${c}, no outline: ${body.replace(/ -- cycle/, '')}`, need: ['\\fill']} },
      repair: [
        {bad: pic('\\fill[green] (0,0) -- (2,0) -- (1,1);'), target: pic('\\fill[green] (0,0) -- (2,0) -- (1,1) -- cycle;'), why: 'Close the shape with -- cycle so the fill is the whole triangle'},
        {bad: pic('\\filldraw[blue] (0,0) circle (1);'), target: pic('\\filldraw[fill=blue] (0,0) circle (1);'), why: 'fill=blue colours only the inside; [blue] would colour the outline too'}
      ],
      mistakes: ['filling an open path', '\\filldraw[blue] when only the inside should be blue']
    },
    style: {
      name: 'Colour and line style', skills: ['tikz:k:color', 'tikz:k:line-style'], pre: ['lines'], stage: 2,
      objectives: ['Choose the colour of a line', 'Choose its thickness and dash pattern'],
      explain: ['Options go in square brackets after the command: `\\draw[red] (0,0) -- (2,0);`.', 'Colours: `red`, `blue`, `green`, `orange`, `gray`, `black` … `red!50` is half red, half white.',
        'Thickness: `thin`, `thick`, `very thick`. Pattern: `dashed`, `dotted`.', 'Several options are separated by commas: `\\draw[blue, dashed, thick]`.'],
      syntax: '\\draw[colour, thickness, pattern] (x1,y1) -- (x2,y2);',
      example: {tpl: pic('\\draw[#0, #1, #2] (0,0) -- (3,1);'), params: [{name: 'colour', type: 'choice', options: ['black', 'red', 'blue', 'green', 'orange', 'red!50'], v: 'red'}, {name: 'thickness', type: 'choice', options: ['thin', 'thick', 'very thick'], v: 'thick'}, {name: 'pattern', type: 'choice', options: ['solid', 'dashed', 'dotted'], v: 'dashed'}]},
      need: [],
      gen(r){ const p = pts(r, 2), c = pick(r, COLS), d = pick(r, [null, 'dashed', 'dotted']), w = pick(r, [null, 'thick', 'very thick']);
        const o = [c, w, d].filter(Boolean);
        return {target: pic(`\\draw[${o.join(', ')}] ${P(...p[0])} -- ${P(...p[1])};`), say: `a ${[w, d].filter(Boolean).join(' ')}${w || d ? ' ' : ''}${c} line from ${P(...p[0])} to ${P(...p[1])}`} },
      repair: [
        {bad: pic('\\draw[red dashed] (0,0) -- (2,0);'), target: pic('\\draw[red, dashed] (0,0) -- (2,0);'), why: 'Options are separated by commas'},
        {bad: pic('\\draw (0,0) -- (2,0) [blue];'), target: pic('\\draw[blue] (0,0) -- (2,0);'), why: 'Options come right after \\draw'}
      ],
      mistakes: ['options without commas', 'options after the path instead of after \\draw']
    },
    arrows: {
      name: 'Arrows', skills: ['tikz:k:arrow'], pre: ['style'], stage: 2,
      objectives: ['Put arrow tips at the end, the start or both ends of a path'],
      explain: ['`\\draw[->]` puts an arrow tip at the end of the path, `[<-]` at its start and `[<->]` at both ends.', 'The tip sits on the last point of the path: with several segments, only the end of the last one gets it.',
        'It is an option like a colour: `\\draw[->, blue]`.'],
      syntax: '\\draw[->] (x1,y1) -- (x2,y2);',
      example: {tpl: pic('\\draw[#0] (0,0) -- (2,0) -- (#1,1);'), params: [{name: 'tips', type: 'choice', options: ['->', '<-', '<->', '-'], v: '->'}, {name: 'x3', type: 'number', min: 0, max: 3, step: .5, v: 3}]},
      need: [],
      gen(r){ const p = pts(r, r() < .7 ? 2 : 3), t = pick(r, ['->', '->', '<-', '<->']), c = r() < .3 ? pick(r, COLS) : null;
        const words = t === '->' ? 'an arrow tip at the end' : t === '<-' ? 'an arrow tip at the start' : 'arrow tips at both ends';
        return {target: pic(`\\draw[${[t, c].filter(Boolean).join(', ')}] ${p.map(q => P(...q)).join(' -- ')};`), say: `a ${c ? c + ' ' : ''}path ${p.map(q => P(...q)).join(' to ')} with ${words}`} },
      repair: [
        {bad: pic('\\draw[>] (0,0) -- (2,0);'), target: pic('\\draw[->] (0,0) -- (2,0);'), why: 'An arrow option has a hyphen: -> (the path runs from - to >)'},
        {bad: pic('\\draw[->] (2,0) -- (0,0);'), target: pic('\\draw[<-] (2,0) -- (0,0);'), why: 'The tip must be at (2,0), the start of this path: <-'}
      ],
      mistakes: ['> instead of ->', 'the tip at the wrong end (the path direction matters)']
    },
    nodes: {
      name: 'Labels with nodes', skills: ['tikz:k:node'], pre: ['lines'], stage: 3,
      objectives: ['Write text or maths at a point', 'Put a label beside a point or at the end of a line'],
      explain: ['`\\node at (x,y) {text};` writes text centred on a point. The text can be maths: `{$x^2$}`.', '`[above]`, `[below]`, `[left]`, `[right]` put the text beside the point instead of on it: `\\node[above] at (1,0) {A};`.',
        'A node can end a path: `\\draw (0,0) -- (2,0) node[right] {$x$};` labels the end of the line.'],
      syntax: '\\node[position] at (x,y) {text};   \\draw (x1,y1) -- (x2,y2) node[position] {text};',
      example: {tpl: pic('\\fill (1,1) circle (0.05);', '\\node[#0] at (1,1) {#1};', '\\draw (0,0) -- (2,0) node[#2] {$x$};'), params: [{name: 'position', type: 'choice', options: ['above', 'below', 'left', 'right', 'above right'], v: 'above'}, {name: 'text', type: 'choice', options: ['A', '$P$', '$x^2$', 'start'], v: '$P$'}, {name: 'end label', type: 'choice', options: ['right', 'above', 'below'], v: 'right'}]},
      need: [['node', '\\node']],
      gen(r){ const x = ri(r, 0, 3), y = ri(r, 0, 2), t = pick(r, ['A', 'B', '$P$', '$x$', '$y$', '$f(x)$', 'start']), pl = pick(r, ['above', 'below', 'left', 'right']);
        if (r() < .5) return {target: pic(`\\node[${pl}] at ${P(x, y)} {${t}};`), say: `the text ${t} ${pl === 'left' || pl === 'right' ? 'to the ' + pl + ' of' : pl} the point ${P(x, y)}`};
        const p = pts(r, 2); return {target: pic(`\\draw ${P(...p[0])} -- ${P(...p[1])} node[${pl}] {${t}};`), say: `a line from ${P(...p[0])} to ${P(...p[1])}, labelled ${t} ${pl === 'left' || pl === 'right' ? 'to the ' + pl + ' of' : pl} its end`} },
      repair: [
        {bad: pic('\\node at (1,1) A;'), target: pic('\\node at (1,1) {A};'), why: 'The text of a node goes in braces'},
        {bad: pic('\\node at (0,0) {$x^2};'), target: pic('\\node at (0,0) {$x^2$};'), why: 'Maths opened with $ must be closed with $'},
        {bad: pic('\\draw (0,0) -- (2,0) node {x}[right];'), target: pic('\\draw (0,0) -- (2,0) node[right] {x};'), why: 'The position goes right after node, before the text'}
      ],
      mistakes: ['text without braces', 'unclosed $', 'the position option after the text']
    }
  };

  /* Diagrams (original): units = what they use; whole = a lesson's composition task; apply = unfamiliar transfer */
  const DIAGRAMS = [
    {id: 'zigzag', units: ['lines'], src: pic('\\draw (0,0) -- (1,2) -- (2,0) -- (3,2) -- (4,0);'), say: 'a zigzag through (0,0), (1,2), (2,0), (3,2), (4,0)'},
    {id: 'letter-z', units: ['lines'], src: pic('\\draw (0,2) -- (2,2) -- (0,0) -- (2,0);'), say: 'the letter Z: (0,2) to (2,2) to (0,0) to (2,0)'},
    {id: 'stairs', units: ['relative'], src: pic('\\draw (0,0) -- ++(1,0) -- ++(0,1) -- ++(1,0) -- ++(0,1) -- ++(1,0);'), say: 'three steps of a staircase from (0,0): 1 right, 1 up, 1 right, 1 up, 1 right'},
    {id: 'spiral', units: ['relative'], src: pic('\\draw (0,0) -- ++(2,0) -- ++(0,2) -- ++(-1.5,0) -- ++(0,-1) -- ++(1,0);'), say: 'a square spiral from (0,0): 2 right, 2 up, 1.5 left, 1 down, 1 right'},
    {id: 'kite', units: ['cycle'], src: pic('\\draw (1,0) -- (2,2) -- (1,3) -- (0,2) -- cycle;'), say: 'a closed kite with corners (1,0), (2,2), (1,3), (0,2)'},
    {id: 'snowman', units: ['circles'], src: pic('\\draw (0,0) circle (1);', '\\draw (0,1.6) circle (0.6);', '\\draw (0,2.4) ellipse (0.5 and 0.15);'), say: 'a snowman: a circle of radius 1 at (0,0), a circle of radius 0.6 at (0,1.6), and a flat hat, an ellipse at (0,2.4) with radii 0.5 and 0.15'},
    {id: 'arrow-loop', units: ['arrows', 'lines'], src: pic('\\draw[->] (0,0) -- (2,0);', '\\draw[->] (2,0) -- (1,1.5);', '\\draw[->] (1,1.5) -- (0,0);'), say: 'three arrows going round a triangle: (0,0) to (2,0), (2,0) to (1,1.5), (1,1.5) back to (0,0)'},
    {id: 'diamond', units: ['cycle'], src: pic('\\draw (1,0) -- (2,1) -- (1,2) -- (0,1) -- cycle;'), say: 'a closed diamond with corners (1,0), (2,1), (1,2), (0,1)'},
    {id: 'target', units: ['circles'], src: pic('\\draw (0,0) circle (0.5);', '\\draw (0,0) circle (1);', '\\draw (0,0) circle (1.5);'), say: 'three circles centred at (0,0) with radii 0.5, 1 and 1.5'},
    {id: 'orbit', units: ['circles', 'fill'], src: pic('\\draw (0,0) ellipse (2 and 1);', '\\filldraw[fill=orange] (0,0) circle (0.3);', '\\fill (2,0) circle (0.1);'), say: 'an ellipse at (0,0) with radii 2 and 1; a circle of radius 0.3 at (0,0) filled orange with an outline; a small black dot of radius 0.1 at (2,0)'},
    {id: 'house', units: ['rects', 'cycle'], src: pic('\\draw (0,0) rectangle (3,2);', '\\draw (0,2) -- (1.5,3) -- (3,2) -- cycle;', '\\draw (1,0) rectangle (2,1.2);'), say: 'a house: walls from (0,0) to (3,2), a closed roof (0,2), (1.5,3), (3,2), a door from (1,0) to (2,1.2)'},
    {id: 'window', units: ['rects'], src: pic('\\draw (0,0) grid (2,2);', '\\draw (-0.5,-0.5) rectangle (2.5,2.5);'), say: 'a grid from (0,0) to (2,2) inside a frame from (-0.5,-0.5) to (2.5,2.5)'},
    {id: 'bars', units: ['rects', 'fill'], src: pic('\\fill[blue] (0,0) rectangle (0.6,1.5);', '\\fill[blue] (1,0) rectangle (1.6,2.5);', '\\fill[blue] (2,0) rectangle (2.6,1);', '\\draw (-0.2,0) -- (2.8,0);'), say: 'a bar chart: blue bars (no outline) from (0,0) to (0.6,1.5), (1,0) to (1.6,2.5), (2,0) to (2.6,1), on a base line from (-0.2,0) to (2.8,0)'},
    {id: 'sign', units: ['cycle', 'fill', 'nodes'], src: pic('\\filldraw[fill=yellow] (0,0) -- (2,0) -- (1,1.7) -- cycle;', '\\node at (1,0.6) {!};'), say: 'a warning sign: a closed triangle (0,0), (2,0), (1,1.7) filled yellow with an outline, and ! written at (1,0.6)'},
    {id: 'dashed-radius', units: ['circles', 'style', 'nodes'], src: pic('\\draw (0,0) circle (1);', '\\draw[dashed] (0,0) -- (1,0);', '\\node[above] at (0.5,0) {$r$};'), say: 'a circle at (0,0) of radius 1, a dashed radius from (0,0) to (1,0), and $r$ above (0.5,0)'},
    {id: 'axes', units: ['arrows', 'nodes'], src: pic('\\draw[->] (-0.5,0) -- (3,0) node[right] {$x$};', '\\draw[->] (0,-0.5) -- (0,2) node[above] {$y$};'), say: 'axes: an arrow from (-0.5,0) to (3,0) labelled $x$ on its right, an arrow from (0,-0.5) to (0,2) labelled $y$ above'},
    {id: 'triangle-sides', units: ['cycle', 'nodes'], src: pic('\\draw (0,0) -- (3,0) -- (3,2) -- cycle;', '\\node[below] at (1.5,0) {$a$};', '\\node[right] at (3,1) {$b$};', '\\node[above left] at (1.5,1) {$c$};'), say: 'a closed right triangle (0,0), (3,0), (3,2), with $a$ below (1.5,0), $b$ right of (3,1), $c$ above left of (1.5,1)'},
    {id: 'venn', units: ['circles', 'nodes'], src: pic('\\draw (0,0) circle (1);', '\\draw (1.2,0) circle (1);', '\\node at (-0.4,0) {$A$};', '\\node at (1.6,0) {$B$};'), say: 'two circles of radius 1 at (0,0) and (1.2,0), with $A$ at (-0.4,0) and $B$ at (1.6,0)'},
    {id: 'flow', units: ['rects', 'arrows', 'nodes'], src: pic('\\draw (0,0) rectangle (2,1);', '\\node at (1,0.5) {start};', '\\draw[->] (2,0.5) -- (3,0.5);', '\\draw (3,0) rectangle (5,1);', '\\node at (4,0.5) {end};'), say: 'two boxes, (0,0) to (2,1) with "start" at (1,0.5) and (3,0) to (5,1) with "end" at (4,0.5), and an arrow from (2,0.5) to (3,0.5)'},
    {id: 'number-line', units: ['arrows', 'nodes'], src: pic('\\draw[<->] (-0.5,0) -- (2.5,0);', '\\draw (0,-0.1) -- (0,0.1) node[above] {0};', '\\draw (1,-0.1) -- (1,0.1) node[above] {1};', '\\draw (2,-0.1) -- (2,0.1) node[above] {2};'), say: 'a number line with tips at both ends from (-0.5,0) to (2.5,0), and ticks from (k,-0.1) to (k,0.1) for k = 0, 1, 2, each labelled k above'},
    {id: 'red-roof', units: ['cycle', 'style', 'fill'], src: pic('\\draw[thick] (0,0) rectangle (2,1.5);', '\\fill[red] (-0.2,1.5) -- (1,2.5) -- (2.2,1.5) -- cycle;'), say: 'a thick rectangle from (0,0) to (2,1.5) and a red filled roof (no outline) with corners (-0.2,1.5), (1,2.5), (2.2,1.5)'}
  ];
  // whole-diagram tasks of a lesson: combine its unit with an earlier one (only units met)
  const D = (...ids) => ids.map(id => DIAGRAMS.find(d => d.id === id));
  const WHOLE = {
    lines: D('zigzag', 'letter-z'), relative: D('stairs'), cycle: D('diamond'), circles: D('target'),
    rects: [{id: 'frame', units: ['rects', 'lines'], src: pic('\\draw (0,0) rectangle (3,2);', '\\draw (0,0) -- (3,2);', '\\draw (0,2) -- (3,0);'), say: 'a rectangle from (0,0) to (3,2) with both diagonals'}],
    fill: [{id: 'dots', units: ['fill', 'circles', 'lines'], src: pic('\\draw (0,0) -- (3,1);', '\\fill (0,0) circle (0.1);', '\\fill (3,1) circle (0.1);'), say: 'a line from (0,0) to (3,1) with a black dot of radius 0.1 at each end'}],
    style: [{id: 'two-styles', units: ['style', 'lines'], src: pic('\\draw[blue, thick] (0,0) -- (3,0);', '\\draw[red, dashed] (0,1) -- (3,1);'), say: 'a thick blue line from (0,0) to (3,0) and a dashed red line from (0,1) to (3,1)'}],
    arrows: [{id: 'vector', units: ['arrows', 'style'], src: pic('\\draw[->, thick] (0,0) -- (2,1);', '\\draw[dashed] (2,1) -- (2,0);'), say: 'a thick arrow from (0,0) to (2,1) and a dashed line from (2,1) down to (2,0)'}],
    nodes: [{id: 'segment-ab', units: ['nodes', 'lines'], src: pic('\\draw (0,0) -- (3,1);', '\\node[left] at (0,0) {$A$};', '\\node[right] at (3,1) {$B$};'), say: 'a line from (0,0) to (3,1), with $A$ left of (0,0) and $B$ right of (3,1)'}]
  };
  const LESSONS = [
    {id: 'tikz.lines', title: 'First lines', units: ['lines'], stage: 1},
    {id: 'tikz.relative', title: 'Relative coordinates', units: ['relative'], stage: 1},
    {id: 'tikz.cycle', title: 'Closed shapes', units: ['cycle'], stage: 1},
    {id: 'tikz.circles', title: 'Circles and ellipses', units: ['circles'], stage: 1},
    {id: 'tikz.rects', title: 'Rectangles and grids', units: ['rects'], stage: 1},
    {id: 'tikz.fill', title: 'Filling shapes', units: ['fill'], stage: 2},
    {id: 'tikz.style', title: 'Colour and line style', units: ['style'], stage: 2},
    {id: 'tikz.arrows', title: 'Arrows', units: ['arrows'], stage: 2},
    {id: 'tikz.nodes', title: 'Labels with nodes', units: ['nodes'], stage: 3}
  ];
  const LABELS = {'tikz:k:picture': 'the tikzpicture environment', 'tikz:k:line': 'straight lines (--)', 'tikz:k:relative': 'relative coordinates (++)', 'tikz:k:cycle': 'closed paths (-- cycle)',
    'tikz:k:circle': 'circles and ellipses', 'tikz:k:rectangle': 'rectangles', 'tikz:k:grid': 'grids', 'tikz:k:fill': 'filling (\\fill, \\filldraw)', 'tikz:k:color': 'colours',
    'tikz:k:line-style': 'line thickness and dashes', 'tikz:k:arrow': 'arrow tips', 'tikz:k:node': 'nodes (labels)'};
  // deterministic random source
  function rng(seed){ let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 } }
  const skillsOfUnits = us => [...new Set(us.flatMap(u => UNITS[u].skills))];
  const api = {VERSION, UNITS, DIAGRAMS, WHOLE, LESSONS, LABELS, rng, pic, skillsOfUnits, ORDER: LESSONS.flatMap(l => l.units)};
  root.TikzCur = api;
  if (root.Tutor && root.Tutor.addLabels) root.Tutor.addLabels(LABELS);
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
