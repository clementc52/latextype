/* \LaTeX\text{type} — curriculum (cur-1): stages, skills (units), lessons and command documentation.
 *
 * Hierarchy (the learner model records evidence at every level, see tutor.js):
 *   command        c:alpha, c:frac, c:begin{pmatrix} …   one spelling family of one command (\le = \leq)
 *   family         u:greek, u:rel, u:matrix …              a curriculum unit: commands that are learned together
 *   construction   k:fraction, k:limits, k:left-right …    a structural pattern, whatever commands fill it
 *   combination    a lesson's whole expression: the constructions of the lesson inside one expression
 *   research       an unseen expression from the research corpus that uses what was learned (transfer)
 *
 * Six stages, each defined by what the learner can demonstrably do (STAGES[].can). A stage is reached when every
 * unit of the stages below it is at least practised and its own units have transfer evidence (Cur.stageOf).
 *
 * Every unit here follows the lesson-1 format (lesson.js UNITS): name, explain, syntax, example, build, repair, predict.
 * Units of many interchangeable commands (Greek letters, relations, arrows …) generate their build tasks from `gen`:
 * each command in a short context, so no two tasks are the same fragment. Every target, broken variant and option
 * here is checked by tools/curriculum/cur_unit.js: it draws in KaTeX, a broken variant draws differently or not at all,
 * every command is in the coverage inventory as renderable, and the prerequisite graph has no cycle.
 * Pure data and pure functions; works in the page (window.Cur) and in Node.
 */
(function (root) {
  'use strict';
  const VERSION = 'cur-1';

  /* ---------------------------------------------------------------- stages (abilities, not points) */
  const STAGES = [
    {n: 1, id: 'foundation', name: 'Foundation', can: 'Construct elementary expressions: fractions, roots, powers, indices, Greek letters, basic operators and relations.'},
    {n: 2, id: 'elementary', name: 'Elementary', can: 'Combine basic commands and their arguments: both scripts, sums, integrals, binomials, delimiters and named functions.'},
    {n: 3, id: 'intermediate', name: 'Intermediate', can: 'Independently typeset standard notation: limits, accents, fonts, sets and logic, arrows, sized delimiters, text and spacing.'},
    {n: 4, id: 'advanced', name: 'Advanced', can: 'Construct nested and structurally complex expressions: matrices, cases, aligned lines, braces with labels, continued fractions.'},
    {n: 5, id: 'research', name: 'Research fluency', can: 'Reproduce authentic graduate-level notation from research papers without help.'},
    {n: 6, id: 'expert', name: 'Expert', can: 'Handle unfamiliar and uncommon constructions efficiently: negations, rare symbols, boxes and cancellations, historical syntax, diagrams.'}
  ];

  /* ---------------------------------------------------------------- command documentation
   * One line per command: name|what it draws or does (words also used in tasks). Reviewed by hand; symbols are checked
   * against their Unicode names by tools/curriculum/build_inventory.js. */
  const W = {};
  `alpha|alpha
beta|beta
gamma|gamma
delta|delta
epsilon|epsilon
varepsilon|epsilon, curly form
zeta|zeta
eta|eta
theta|theta
vartheta|theta, script form
iota|iota
kappa|kappa
varkappa|kappa, variant form
lambda|lambda
mu|mu
nu|nu
xi|xi
pi|pi
varpi|pi, variant form
rho|rho
varrho|rho, variant form
sigma|sigma
varsigma|final sigma
tau|tau
upsilon|upsilon
phi|phi
varphi|phi, open form
chi|chi
psi|psi
omega|omega
Gamma|capital gamma
Delta|capital delta
Theta|capital theta
Lambda|capital lambda
Xi|capital xi
Pi|capital pi
Sigma|capital sigma (the letter, not the sum)
Upsilon|capital upsilon
Phi|capital phi
Psi|capital psi
Omega|capital omega
varGamma|capital gamma, italic
varDelta|capital delta, italic
varOmega|capital omega, italic
digamma|digamma
cdot|centred dot (multiplication)
times|times sign
div|division sign
pm|plus or minus
mp|minus or plus
ast|asterisk operator
star|star operator
circ|ring (composition)
bullet|bullet operator
otimes|circled times (tensor product)
oplus|circled plus (direct sum)
ominus|circled minus
odot|circled dot
oslash|circled slash
wedge|wedge (logical and, exterior product)
vee|vee (logical or)
cup|union
cap|intersection
sqcup|square union
sqcap|square intersection
uplus|multiset union
setminus|set difference
smallsetminus|set difference, small
ltimes|left semidirect product
rtimes|right semidirect product
boxtimes|boxed times
boxplus|boxed plus
dagger|dagger
ddagger|double dagger
amalg|amalgamation
wr|wreath product
diamond|diamond operator
leq|less than or equal to
le|less than or equal to (short spelling of \\leq)
geq|greater than or equal to
ge|greater than or equal to (short spelling of \\geq)
neq|not equal to
ne|not equal to (short spelling of \\neq)
approx|approximately equal to
equiv|identical to, congruent
sim|similar to, distributed as
simeq|asymptotically equal to
cong|isomorphic, congruent
propto|proportional to
ll|much less than
gg|much greater than
prec|precedes
succ|succeeds
preceq|precedes or equal
succeq|succeeds or equal
leqslant|less than or equal, slanted
geqslant|greater than or equal, slanted
lesssim|less than or similar to
gtrsim|greater than or similar to
asymp|asymptotic to
doteq|approaches the limit
triangleq|defined as (delta equal)
coloneqq|colon equals (is defined as)
parallel|parallel to
perp|perpendicular to
mid|divides, such that
nmid|does not divide
models|models
vdash|proves
dashv|left tack
Vdash|forces (double turnstile)
triangleright|right triangle (binary)
intercal|intercal (transpose)
coth|hyperbolic cotangent
sqsubseteq|square subset or equal
sqsupseteq|square superset or equal
in|element of
notin|not an element of
ni|contains as element
subset|subset of
subseteq|subset of or equal to
supset|superset of
supseteq|superset of or equal to
subsetneq|proper subset of
supsetneq|proper superset of
emptyset|empty set
varnothing|empty set, round form
forall|for all
exists|there exists
nexists|there does not exist
neg|not (negation)
lnot|not (same as \\neg)
land|and (same as \\wedge)
lor|or (same as \\vee)
implies|implies (long double arrow with space)
impliedby|is implied by
iff|if and only if
top|top, true
bot|bottom, false
therefore|therefore
because|because
to|maps to, tends to (same as \\rightarrow)
rightarrow|right arrow
leftarrow|left arrow
gets|left arrow (same as \\leftarrow)
leftrightarrow|left-right arrow
Rightarrow|double right arrow
Leftarrow|double left arrow
Leftrightarrow|double left-right arrow
mapsto|maps to (arrow with bar)
longrightarrow|long right arrow
longleftarrow|long left arrow
longleftrightarrow|long left-right arrow
Longrightarrow|long double right arrow
Longleftarrow|long double left arrow
Longleftrightarrow|long double left-right arrow
longmapsto|long maps-to arrow
hookrightarrow|hooked right arrow (injection)
hookleftarrow|hooked left arrow
twoheadrightarrow|two-headed right arrow (surjection)
rightharpoonup|right harpoon
uparrow|up arrow
downarrow|down arrow
updownarrow|up-down arrow
Uparrow|double up arrow
Downarrow|double down arrow
nearrow|north-east arrow
searrow|south-east arrow
nwarrow|north-west arrow
swarrow|south-west arrow
rightleftharpoons|right-left harpoons (equilibrium)
leftrightarrows|left-right arrows, stacked
rightrightarrows|two right arrows, stacked
leadsto|leads to (squiggly arrow)
rightsquigarrow|squiggly right arrow
dashrightarrow|dashed right arrow
curvearrowright|curved right arrow
circlearrowleft|circle arrow, anticlockwise
upharpoonright|up harpoon
nRightarrow|does not imply
nrightarrow|not right arrow
sin|sine
cos|cosine
tan|tangent
cot|cotangent
sec|secant
csc|cosecant
arcsin|arcsine
arccos|arccosine
arctan|arctangent
sinh|hyperbolic sine
cosh|hyperbolic cosine
tanh|hyperbolic tangent
log|logarithm
ln|natural logarithm
lg|base-2 or base-10 logarithm
exp|exponential
det|determinant
dim|dimension
ker|kernel
deg|degree
gcd|greatest common divisor
arg|argument
max|maximum
min|minimum
sup|supremum
inf|infimum
Pr|probability
hom|homomorphisms
lim|limit
limsup|limit superior
liminf|limit inferior
bmod|binary mod (a mod b)
pmod|congruence modulus in parentheses
infty|infinity
sum|summation
prod|product
coprod|coproduct
int|integral
iint|double integral
iiint|triple integral
oint|contour integral
bigcup|big union
bigcap|big intersection
bigoplus|big direct sum
bigotimes|big tensor product
bigvee|big vee
bigwedge|big wedge
bigsqcup|big square union
biguplus|big multiset union
bigodot|big circled dot
frac|fraction
dfrac|fraction in display size
tfrac|fraction in text size
cfrac|continued-fraction fraction
binom|binomial coefficient
dbinom|binomial in display size
tbinom|binomial in text size
sqrt|square root (or n-th root with [n])
hat|hat accent
bar|bar accent
tilde|tilde accent
vec|vector arrow accent
dot|dot accent (time derivative)
ddot|double dot accent
check|check accent
breve|breve accent
acute|acute accent
grave|grave accent
mathring|ring accent
widehat|wide hat over several symbols
widetilde|wide tilde over several symbols
overline|line over an expression
underline|line under an expression
overrightarrow|right arrow over an expression
overleftarrow|left arrow over an expression
mathbb|blackboard bold (number sets)
mathcal|calligraphic letters
mathfrak|Fraktur letters
mathscr|script letters
mathrm|upright roman letters
mathbf|bold upright letters
mathit|italic letters
mathsf|sans-serif letters
mathtt|typewriter letters
boldsymbol|bold italic symbols (also Greek)
bm|bold symbol (same as \\boldsymbol)
langle|left angle bracket
rangle|right angle bracket
colon|colon with function spacing (f\\colon A \\to B)
lfloor|left floor bracket
rfloor|right floor bracket
lceil|left ceiling bracket
rceil|right ceiling bracket
lvert|left vertical bar
rvert|right vertical bar
lVert|left double bar (norm)
rVert|right double bar (norm)
vert|vertical bar
Vert|double vertical bar
lbrace|left brace
rbrace|right brace
left|starts a delimiter that grows with its contents
right|ends a \\left delimiter
middle|a delimiter in the middle of a \\left … \\right group
big|bigger delimiter, size 1
Big|bigger delimiter, size 2
bigg|bigger delimiter, size 3
Bigg|bigger delimiter, size 4
bigl|bigger opening delimiter, size 1
bigr|bigger closing delimiter, size 1
Bigl|bigger opening delimiter, size 2
Bigr|bigger closing delimiter, size 2
text|upright text inside mathematics
textrm|roman text
textbf|bold text
textit|italic text
mbox|text box (same as \\text)
operatorname|upright operator name with operator spacing
quad|space of 1 em
qquad|space of 2 em
ldots|dots on the baseline
cdots|dots at the centre (between operators)
vdots|vertical dots
ddots|diagonal dots
dots|dots (placed by context)
overbrace|brace over an expression (label with ^)
underbrace|brace under an expression (label with _)
overset|symbol set over another
underset|symbol set under another
stackrel|relation with a symbol above
xrightarrow|right arrow with a label that stretches
xleftarrow|left arrow with a label that stretches
xRightarrow|double right arrow with a label
xLeftarrow|double left arrow with a label
xleftrightarrow|left-right arrow with a label
xmapsto|maps-to arrow with a label
xhookrightarrow|hooked arrow with a label
xtwoheadrightarrow|two-headed arrow with a label
xlongequal|long equals sign with a label
displaystyle|display style (large operators and fractions)
textstyle|text style (inline size)
scriptstyle|script size
scriptscriptstyle|second-level script size
limits|puts an operator's scripts above and below
nolimits|puts an operator's scripts at the side
substack|several lines of limits under an operator
mathop|makes a symbol an operator (takes limits)
partial|partial derivative
nabla|nabla (gradient)
ell|script l
hbar|h-bar (reduced Planck constant)
Re|real part
Im|imaginary part
wp|Weierstrass p
aleph|aleph (cardinal)
beth|beth
gimel|gimel
mho|mho
eth|eth
imath|dotless i
jmath|dotless j
complement|complement
Finv|turned F
Game|turned G
Bbbk|blackboard k
prime|prime
backprime|reversed prime
Box|square box (modal operator, end of proof)
backslash|backslash (set difference in some texts; quotient)
triangleq|equal by definition (delta over equals)
textsf|sans-serif text
texttt|typewriter text
sf|sans-serif switch (historical: use \\mathsf)
tt|typewriter switch (historical: use \\mathtt)
frak|Fraktur (historical: use \\mathfrak)
bold|bold (historical: use \\mathbf)
angle|angle
measuredangle|measured angle
triangle|triangle
square|square
blacksquare|filled square (end of proof)
lozenge|lozenge
surd|radical sign
flat|flat
natural|natural
sharp|sharp
clubsuit|club
diamondsuit|diamond suit
heartsuit|heart
spadesuit|spade
not|negates the next relation (a slash through it)
nleq|not less than or equal
ngeq|not greater than or equal
nsubseteq|not a subset or equal
ncong|not isomorphic
nsim|not similar
nparallel|not parallel
nvdash|does not prove
boxed|a box around an expression
phantom|invisible space the size of its argument
hphantom|invisible width of its argument
vphantom|invisible height of its argument
smash|ignores its argument's height
cancel|diagonal strike-through
bcancel|back-diagonal strike-through
xcancel|cross strike-through
mathllap|overlaps to the left (no width)
mathrlap|overlaps to the right (no width)
mathclap|centred, no width
over|plain TeX fraction (historical: use \\frac)
choose|plain TeX binomial (historical: use \\binom)
atop|plain TeX stacking without a line (historical)
bf|bold switch (historical: use \\mathbf)
rm|roman switch (historical: use \\mathrm)
it|italic switch (historical: use \\mathit)
cal|calligraphic switch (historical: use \\mathcal)
Bbb|blackboard bold (historical: use \\mathbb)
genfrac|general fraction (delimiters, rule, style)
begin{matrix}|matrix without delimiters
begin{pmatrix}|matrix in parentheses
begin{bmatrix}|matrix in square brackets
begin{Bmatrix}|matrix in braces
begin{vmatrix}|matrix in single bars (determinant)
begin{Vmatrix}|matrix in double bars (norm)
begin{smallmatrix}|small inline matrix
begin{cases}|definition by cases (brace on the left)
begin{dcases}|cases in display style
begin{rcases}|cases with the brace on the right
begin{aligned}|lines aligned at & (equations)
begin{gathered}|centred lines
begin{split}|one equation split over lines
begin{alignedat}|aligned at several columns with given count
begin{array}|table with column specification
begin{CD}|commutative diagram`.split('\n').forEach(l => { const i = l.indexOf('|'); W[l.slice(0, i)] = l.slice(i + 1) });
  const words = c => W[c] || c;

  /* ---------------------------------------------------------------- units
   * id: {name, short, stage, pre, cmds (detection, reference, generation), kind: 'symbols' | 'construction',
   *      objective, explain, syntax, example, gen | build, repair, predict, what (hint 1), use (hint 2), mistakes}
   * gen: {ctx: [[template with #, words with %]]} — every command of `cmds` once, in rotating contexts.
   * Units frac, sqrt, sup, sub, subsup, sum, root, nest are lesson.js's own (lesson-1); here they get a stage. */
  const C = s => s.split(/\s+/).filter(Boolean);
  const UNITS = {
    greek: {name: 'Greek letters', short: 'Greek', stage: 1, pre: [], kind: 'symbols',
      cmds: C('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega'),
      objective: 'Write any lowercase Greek letter by name.',
      explain: ['A Greek letter is a backslash and the letter\'s English name: `\\alpha`, `\\beta`, `\\lambda`.',
        'Letters with no Greek look-alike of their own (omicron) are written as Latin letters: `o`.',
        'A command name ends at the first non-letter, so `\\alpha2` is α then 2, but `\\alphax` is an unknown command: write `\\alpha x`.'],
      syntax: '\\name', example: {tpl: '\\#0 + 1', args: ['lambda'], names: ['letter name']},
      gen: {ctx: [['#', '%'], ['#+1', '% plus 1'], ['2#', '2 %'], ['#x', '% x'], ['(#)', '% in parentheses']]},
      repair: [{bad: 'alpha', src: '\\alpha', why: 'Without the backslash these are five italic letters.'},
        {bad: '\\lamda', src: '\\lambda', why: 'The command is spelled \\lambda (with a b).'},
        {bad: '\\betax', src: '\\beta x', why: 'A command name runs until a non-letter: \\betax is not a command. Put a space after \\beta.'}],
      predict: [{src: '\\nu', opts: ['\\nu', 'v', '\\upsilon']}, {src: '\\omega', opts: ['\\omega', 'w', '\\varpi']}],
      what: 'a Greek letter', use: 'A backslash and the letter\'s name in English.',
      mistakes: ['Forgetting the backslash (alpha draws five letters).', 'Misspelling: \\lamda, \\omicron (not a command).', 'Running the name into the next letter: \\alphax.']},
    ops: {name: 'Operators', short: 'operator', stage: 1, pre: [], kind: 'symbols',
      cmds: C('cdot times div pm mp ast circ'),
      objective: 'Write multiplication, division, plus-minus and composition signs.',
      explain: ['`+` and `-` are typed as themselves. Other operators are commands: `\\cdot` (a centred dot), `\\times`, `\\div`, `\\pm`.',
        'An asterisk `*` draws a raised star, not a multiplication dot. Products are written `a \\cdot b`, `a \\times b`, or just `ab`.'],
      syntax: 'a \\name b', example: {tpl: 'a \\#0 b', args: ['times'], names: ['operator name']},
      gen: {ctx: [['a#b', 'a % b'], ['2#3', '2 % 3'], ['x#y', 'x % y'], ['f#g', 'f % g'], ['1#x', '1 % x']]},
      repair: [{bad: 'a*b', src: 'a\\cdot b', why: '* draws an asterisk. A product dot is \\cdot.'},
        {bad: 'x+-1', src: 'x\\pm 1', why: '+- draws two signs. Plus-or-minus is one symbol: \\pm.'},
        {bad: '2x3', src: '2\\times 3', why: 'The letter x is a variable. The times sign is \\times.'}],
      predict: [{src: 'a\\cdot b', opts: ['a\\cdot b', 'a.b', 'a*b']}],
      what: 'a binary operator between two terms', use: 'A backslash and the operator name: \\cdot, \\times, \\pm …',
      mistakes: ['Using * for multiplication.', 'Typing +- instead of \\pm.', 'Using the letter x as a times sign.']},
    rel: {name: 'Relations', short: 'relation', stage: 1, pre: [], kind: 'symbols',
      cmds: C('leq geq neq approx equiv sim'),
      objective: 'Write the common comparison relations.',
      explain: ['`=`, `<` and `>` are typed as themselves. The others are commands: `\\leq`, `\\geq`, `\\neq`, `\\approx`, `\\equiv`, `\\sim`.',
        '`\\le`, `\\ge` and `\\ne` are short spellings that draw exactly the same.',
        'A relation gets space on both sides automatically; you do not need to type spaces.'],
      syntax: 'a \\name b', example: {tpl: 'x \\#0 1', args: ['leq'], names: ['relation name']},
      gen: {ctx: [['x#1', 'x % 1'], ['a#b', 'a % b'], ['n#0', 'n % 0'], ['f#g', 'f % g'], ['y#2x', 'y % 2x']]},
      repair: [{bad: 'x<=1', src: 'x\\leq 1', why: '<= draws two symbols. Less-or-equal is one: \\leq.'},
        {bad: 'a!=b', src: 'a\\neq b', why: '!= is programming notation. Not-equal is \\neq.'},
        {bad: 'x~y', src: 'x\\sim y', why: '~ is an unbreakable space in LaTeX. The tilde relation is \\sim.'}],
      predict: [{src: 'a\\equiv b', opts: ['a\\equiv b', 'a=b', 'a\\approx b']}],
      what: 'a relation between two sides', use: 'A backslash and the relation\'s name: \\leq, \\geq, \\neq …',
      mistakes: ['Typing <= or != as in code.', 'Using ~ for \\sim (in LaTeX ~ is a space).']},
    greekcap: {name: 'Capital and variant Greek', short: 'Greek variants', stage: 2, pre: ['greek'], kind: 'symbols',
      cmds: C('Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega varepsilon vartheta varphi varrho varpi varsigma'),
      objective: 'Write capital Greek letters and the variant (var) forms, and tell look-alikes apart.',
      explain: ['A capital starts with a capital letter: `\\Gamma`, `\\Delta`, `\\Omega`.',
        'Capitals that look like Latin letters (A, B, E, H …) have no command: type the Latin letter.',
        'Some letters have a second form with `var`: `\\epsilon` ϵ vs `\\varepsilon` ε, `\\phi` ϕ vs `\\varphi` φ. They are different symbols: copy the one you see.'],
      syntax: '\\Name  ·  \\varname', example: {tpl: '\\#0(x)', args: ['Phi'], names: ['letter name']},
      gen: {ctx: [['#', '%'], ['#_n', '% sub n', ['sub']], ['#(x)', '% of x'], ['2#', '2 %']]},
      repair: [{bad: '\\Alpha', src: 'A', why: 'There is no \\Alpha: capital alpha looks like A, so type A.'},
        {bad: '\\epsilon', src: '\\varepsilon', why: '\\epsilon is the lunate form ϵ; the drawing shows the curly ε, \\varepsilon.'},
        {bad: '\\phi', src: '\\varphi', why: '\\phi draws ϕ; the open φ is \\varphi.'}],
      predict: [{src: '\\varepsilon', opts: ['\\varepsilon', '\\epsilon', '\\in']}, {src: '\\varphi', opts: ['\\varphi', '\\phi', '\\Phi']}],
      what: 'a capital or variant Greek letter', use: 'Capitals start with a capital letter (\\Gamma); variants start with var (\\varphi).',
      mistakes: ['\\Alpha, \\Beta (not commands: use A, B).', 'Confusing \\epsilon with \\varepsilon, \\phi with \\varphi.'],
      confuse: {epsilon: 'varepsilon', varepsilon: 'epsilon', phi: 'varphi', varphi: 'phi', theta: 'vartheta', vartheta: 'theta', Sigma: 'sum', Pi: 'prod'}},
    binom: {name: 'Binomial coefficients', short: 'binomial', stage: 2, pre: ['frac'], kind: 'construction',
      cmds: C('binom dbinom tbinom'),
      objective: 'Write binomial coefficients with \\binom.',
      explain: ['`\\binom{n}{k}` draws n over k in parentheses, without a fraction line.',
        'Like `\\frac`, it takes two arguments in braces: the top one first.'],
      syntax: '\\binom{top}{bottom}', roles: {top: 'top', bottom: 'bottom'}, example: {tpl: '\\binom{#0}{#1}', args: ['n', 'k'], names: ['top', 'bottom']},
      build: [{src: '\\binom{n}{k}', say: 'n choose k'}, {src: '\\binom{5}{2}', say: '5 choose 2'}, {src: '\\binom{n}{2}', say: 'n choose 2'},
        {src: '\\binom{m+1}{k}', say: 'm + 1 choose k'}, {src: '\\binom{2n}{n}', say: '2n choose n'}, {src: '\\binom{n}{k-1}', say: 'n choose k − 1'},
        {src: '\\binom{n}{k}p^k', say: 'n choose k, times p to the k', uses: ['sup']}],
      repair: [{bad: '\\frac{n}{k}', src: '\\binom{n}{k}', why: '\\frac draws a fraction line. A binomial has none and has parentheses: \\binom.'},
        {bad: '(\\frac{n}{k})', src: '\\binom{n}{k}', why: 'This is a fraction in parentheses. \\binom draws the coefficient without the line.'},
        {bad: '\\binom{k}{n}', src: '\\binom{n}{k}', why: 'The first argument goes on top.'}],
      predict: [{src: '\\binom{n}{k}', opts: ['\\binom{n}{k}', '\\left(\\frac{n}{k}\\right)', '\\frac{n}{k}']}],
      what: 'a binomial coefficient: two entries stacked in parentheses', use: 'Use \\binom with two arguments.',
      mistakes: ['Using \\frac inside parentheses.', 'Swapping top and bottom.']},
    int: {name: 'Integrals', short: 'integral', stage: 2, pre: ['sub', 'sup'], kind: 'construction',
      cmds: C('int iint iiint oint'),
      objective: 'Write integrals with limits and a differential.',
      explain: ['`\\int` draws the integral sign. Limits are scripts: `\\int_0^1`.',
        'The differential is usually separated by a thin space `\\,`: `\\int_0^1 f(x)\\,dx`.',
        '`\\iint`, `\\iiint` and `\\oint` are double, triple and contour integrals.'],
      syntax: '\\int_{lower}^{upper} f(x)\\,dx', roles: {base: 'integral', subscript: 'lower limit', superscript: 'upper limit'},
      example: {tpl: '\\int_{#0}^{#1} #2\\,dx', args: ['0', '1', 'x^2'], names: ['lower limit', 'upper limit', 'integrand']},
      build: [{src: '\\int_0^1 x\\,dx', say: 'the integral of x from 0 to 1'}, {src: '\\int_a^b f(x)\\,dx', say: 'the integral of f(x) from a to b'},
        {src: '\\int_{0}^{\\pi} \\sin t\\,dt', say: 'the integral of sin t from 0 to π', uses: ['greek', 'named']}, {src: '\\int f\\,d\\mu', say: 'the integral of f d-mu', uses: ['greek']},
        {src: '\\iint_D f\\,dA', say: 'the double integral over D of f dA'}, {src: '\\oint_C F\\cdot dr', say: 'the contour integral over C of F dot dr', uses: ['ops']},
        {src: '\\int_{-1}^{1} x^2\\,dx', say: 'the integral of x squared from −1 to 1'}, {src: '\\int_{0}^{T} g(t)\\,dt', say: 'the integral of g(t) from 0 to T'}],
      repair: [{bad: '\\int_0^\\infty', src: '\\int_0^{\\infty}', why: 'This one draws, but braces make the limit explicit; with them nothing surprising can happen.', soft: true},
        {bad: '\\int_{-1}^1 x^2 dx', src: '\\int_{-1}^1 x^2\\,dx', why: 'Without \\, the dx runs into the integrand.', soft: true},
        {bad: '\\int^0_1 f', src: '\\int_0^1 f', why: 'The lower limit is the subscript _, the upper the superscript ^.'},
        {bad: 'int_0^1 f', src: '\\int_0^1 f', why: 'A command starts with a backslash: \\int.'}],
      predict: [{src: '\\int_0^1', opts: ['\\int_0^1', '\\int_1^0', '\\int_{0^1}']}],
      what: 'an integral with limits', use: 'Use \\int with _ and ^, and \\, before the differential.',
      mistakes: ['Swapping the limits.', 'Forgetting the thin space before dx.']},
    delim: {name: 'Brackets and delimiters', short: 'delimiter', stage: 2, pre: [], kind: 'symbols',
      cmds: C('langle rangle lfloor rfloor lceil rceil lvert rvert lVert rVert lbrace rbrace Vert vert'),
      objective: 'Write angle brackets, floors, ceilings, bars, norms and braces.',
      explain: ['Parentheses and square brackets are typed directly: `( )` and `[ ]`.',
        'Curly braces group in LaTeX, so a visible brace needs a backslash: `\\{ x \\}`.',
        'Angle brackets are `\\langle` and `\\rangle` (not < and >). Floor and ceiling: `\\lfloor x \\rfloor`, `\\lceil x \\rceil`. A norm: `\\| x \\|` or `\\lVert x \\rVert`.'],
      syntax: '\\langle … \\rangle  ·  \\{ … \\}  ·  \\| … \\|', example: {tpl: '\\langle #0 \\rangle', args: ['u, v'], names: ['contents']},
      build: [{src: '\\langle u, v \\rangle', say: 'angle brackets around u, v'}, {src: '\\{1, 2, 3\\}', say: 'the set 1, 2, 3 in braces'},
        {src: '\\lfloor x \\rfloor', say: 'the floor of x'}, {src: '\\lceil n/2 \\rceil', say: 'the ceiling of n/2'}, {src: '\\|v\\|', say: 'the norm of v'},
        {src: '\\lvert z \\rvert', say: 'the absolute value of z'}, {src: '\\lVert f \\rVert', say: 'the norm of f'},
        {src: '\\langle x \\rangle', say: 'x in angle brackets'}],
      repair: [{bad: '{1, 2}', src: '\\{1, 2\\}', why: 'Plain braces only group and are not drawn. Visible braces are \\{ and \\}.'},
        {bad: '<u, v>', src: '\\langle u, v\\rangle', why: '< and > are less-than and greater-than: they get relation spacing. Angle brackets are \\langle and \\rangle.'},
        {bad: '||v||', src: '\\|v\\|', why: 'Two bars || draw two separate bars with a gap. A norm is \\| (one double bar).'}],
      predict: [{src: '\\{a\\}', opts: ['\\{a\\}', 'a', '(a)']}, {src: '\\langle a \\rangle', opts: ['\\langle a \\rangle', '<a>', '(a)']}],
      what: 'a pair of delimiters around an expression', use: 'Braces \\{ \\}, angle brackets \\langle \\rangle, floor \\lfloor \\rfloor, norm \\| \\|.',
      mistakes: ['Typing { } for a visible brace.', 'Using < > for angle brackets.', 'Typing || for a norm.']},
    named: {name: 'Named functions', short: 'function name', stage: 2, pre: [], kind: 'symbols',
      cmds: C('sin cos tan log ln exp det dim ker deg gcd arg max min sup inf Pr sinh cosh tanh cot arctan arcsin arccos sec csc coth lg hom bmod pmod'),
      // \\bmod and \\pmod are binary and parenthesised: their own contexts

      objective: 'Write standard function and operator names upright.',
      explain: ['Function names are commands: `\\sin x`, `\\log n`, `\\det A`. They draw upright, with the right space after them.',
        'Typing `sin x` draws s·i·n as three italic variables multiplied together.',
        'Names like `\\max`, `\\min`, `\\sup` take limits below in display: `\\max_{i}`.'],
      syntax: '\\name x', example: {tpl: '\\#0 x', args: ['log'], names: ['function name']},
      gen: {ctx: [['#x', '% of x'], ['#(t)', '% of t'], ['2#y', '2 times % of y'], ['#A', '% of A']], only: {bmod: ['a#n', 'a mod n'], pmod: ['a\\equiv b#{n}', 'a congruent to b mod n', ['rel']], hom: ['#(V,W)', 'the homomorphisms from V to W']}},
      repair: [{bad: 'sin x', src: '\\sin x', why: 'Without the backslash sin is three italic variables.'},
        {bad: '\\sinx', src: '\\sin x', why: '\\sinx is not a command: put a space between \\sin and x.'},
        {bad: '\\text{log} n', src: '\\log n', why: '\\text gives upright letters but not an operator\'s spacing. Use \\log.', soft: true}],
      predict: [{src: '\\sin x', opts: ['\\sin x', 'sin x', '\\sin(x)']}],
      what: 'a named function written upright', use: 'A backslash and the name: \\sin, \\log, \\det, \\max …',
      mistakes: ['sin x without backslash (italic letters).', '\\sinx run together.']},
    lim: {name: 'Limits', short: 'limit', stage: 3, pre: ['sub', 'named', 'arrow'], kind: 'construction',
      cmds: C('lim limsup liminf infty'),
      objective: 'Write limits with the variable and target below, and infinity.',
      explain: ['`\\lim` takes its condition as a subscript, drawn underneath: `\\lim_{n \\to \\infty}`.',
        '`\\to` draws the arrow and `\\infty` the infinity sign.',
        '`\\limsup` and `\\liminf` work the same way.'],
      syntax: '\\lim_{variable \\to target} expression', roles: {base: 'limit', subscript: 'condition'},
      example: {tpl: '\\lim_{#0} #1', args: ['x\\to 0', '\\frac{\\sin x}{x}'], names: ['condition', 'expression']},
      build: [{src: '\\lim_{n\\to\\infty} a_n', say: 'the limit of a sub n as n tends to infinity'}, {src: '\\lim_{x\\to 0} f(x)', say: 'the limit of f(x) as x tends to 0'},
        {src: '\\lim_{h\\to 0} \\frac{f(x+h)-f(x)}{h}', say: 'the limit as h tends to 0 of the difference quotient', uses: ['frac']},
        {src: '\\limsup_{n\\to\\infty} x_n', say: 'the lim sup of x sub n'}, {src: '\\liminf_{k} b_k', say: 'the lim inf over k of b sub k'},
        {src: '\\lim_{t\\to\\infty} e^{-t}', say: 'the limit of e to the −t as t tends to infinity', uses: ['sup']}],
      repair: [{bad: 'lim_{n\\to\\infty} a_n', src: '\\lim_{n\\to\\infty} a_n', why: 'Without the backslash lim is three italic letters, and the condition is not drawn below.'},
        {bad: '\\lim_n\\to\\infty a_n', src: '\\lim_{n\\to\\infty} a_n', why: 'Only n went under the limit. Put the whole condition in braces.'},
        {bad: '\\lim_{n->\\infty} a_n', src: '\\lim_{n\\to\\infty} a_n', why: '-> draws a minus and a greater-than. The arrow is \\to.'}],
      predict: [{src: '\\lim_{x\\to 0}', opts: ['\\lim_{x\\to 0}', '\\lim x\\to 0', 'lim_{x\\to 0}']}],
      what: 'a limit with its condition below', use: 'Use \\lim with _{… \\to …}.',
      mistakes: ['Writing -> for the arrow.', 'Forgetting braces around the condition.']},
    accent: {name: 'Accents', short: 'accent', stage: 3, pre: [], kind: 'symbols',
      cmds: C('hat bar tilde vec dot ddot check breve mathring widehat widetilde overline underline overrightarrow'),
      objective: 'Put hats, bars, tildes, arrows and dots over symbols, and wide accents over groups.',
      explain: ['An accent command takes its symbol as an argument: `\\hat{x}`, `\\bar{z}`, `\\vec{v}`, `\\dot{x}`.',
        '`\\hat` and `\\tilde` are sized for one symbol. Over several, use `\\widehat{xy}`, `\\widetilde{AB}`.',
        '`\\overline{a+b}` draws a line over a whole expression; `\\bar` is a short bar for one symbol.'],
      syntax: '\\accent{symbol}', roles: {argument: 'accented symbol'}, example: {tpl: '\\#0{#1}', args: ['hat', 'x'], names: ['accent name', 'symbol']},
      gen: {ctx: [['#{x}', 'x with %'], ['#{a}', 'a with %'], ['#{v}+1', 'v with %, plus 1'], ['#{f}(t)', 'f with %, of t']],
        wide: {widehat: ['#{xy}', 'xy with %'], widetilde: ['#{AB}', 'AB with %'], overline: ['#{a+b}', 'a + b with %'], underline: ['#{x+y}', 'x + y with %'], overrightarrow: ['#{AB}', 'AB with %']}},
      repair: [{bad: '\\hat x y', src: '\\hat{xy}', why: 'Without braces only x is accented. For two symbols use braces (and \\widehat for a wide hat).', soft: true},
        {bad: 'x\\hat', src: '\\hat{x}', why: 'The accent command comes first and takes the symbol as its argument.'},
        {bad: '\\bar{a+b}', src: '\\overline{a+b}', why: '\\bar is sized for one symbol. A line over a whole expression is \\overline.'}],
      predict: [{src: '\\vec{v}', opts: ['\\vec{v}', '\\hat{v}', '\\bar{v}']}, {src: '\\dot{x}', opts: ['\\dot{x}', '\\ddot{x}', 'x\'']}],
      what: 'a symbol with an accent over it', use: 'The accent command, then the symbol in braces: \\hat{x}.',
      mistakes: ['Putting the accent after the symbol.', 'Using \\bar or \\hat over a whole expression.']},
    font: {name: 'Mathematical fonts', short: 'font', stage: 3, pre: [], kind: 'symbols',
      cmds: C('mathbb mathcal mathfrak mathscr mathrm mathbf mathit mathsf mathtt boldsymbol'),
      objective: 'Write number sets, calligraphic and Fraktur letters, and bold or upright letters.',
      explain: ['A font command changes the letters in its argument: `\\mathbb{R}` ℝ, `\\mathcal{F}`, `\\mathfrak{g}`, `\\mathbf{v}`, `\\mathrm{d}`.',
        '`\\mathbb`, `\\mathcal` and `\\mathscr` are for capital letters.',
        '`\\mathbf` does not make Greek letters bold; `\\boldsymbol{\\alpha}` does.'],
      syntax: '\\mathxx{letters}', roles: {argument: 'letters'}, example: {tpl: '\\#0{#1}', args: ['mathbb', 'R'], names: ['font command', 'letters']},
      gen: {ctx: [['#{R}', '% R'], ['#{F}', '% F'], ['#{A}^n', '% A to the n', ['sup']], ['x\\in #{C}', 'x in % C', ['sets']]],
        only: {mathfrak: ['#{g}', 'Fraktur g'], mathrm: ['#{d}x', 'upright d, then x'], mathbf: ['#{v}', 'bold v'], mathit: ['#{Hom}', 'italic word Hom'], mathsf: ['#{T}', 'sans-serif T'], mathtt: ['#{x}', 'typewriter x'], boldsymbol: ['#{\\mu}', 'bold mu', ['greek']]}},
      repair: [{bad: '\\mathbb R', src: '\\mathbb{R}', why: 'This draws, but only because R is one letter. Braces are the habit that always works.', soft: true},
        {bad: '\\mathbf{\\alpha}', src: '\\boldsymbol{\\alpha}', why: '\\mathbf leaves Greek letters as they are. Use \\boldsymbol for a bold α.'},
        {bad: '\\mathbb{R}{n}', src: '\\mathbb{R}^n', why: 'The second braces are just a group. The exponent needs ^.'}],
      predict: [{src: '\\mathcal{L}', opts: ['\\mathcal{L}', '\\mathscr{L}', '\\mathfrak{L}']}, {src: '\\mathbb{Z}', opts: ['\\mathbb{Z}', '\\mathbf{Z}', '\\mathsf{Z}']}],
      what: 'letters in a special font', use: 'A font command with the letters in braces: \\mathbb{R}, \\mathcal{F} …',
      mistakes: ['\\mathbf on Greek letters (no effect).', 'Confusing \\mathcal and \\mathscr.'],
      confuse: {mathcal: 'mathscr', mathscr: 'mathcal', mathbf: 'boldsymbol'}},
    sets: {name: 'Sets', short: 'set symbol', stage: 3, pre: ['rel', 'delim'], kind: 'symbols',
      cmds: C('in notin ni subset subseteq supset supseteq subsetneq cup cap setminus smallsetminus emptyset varnothing mid'),
      objective: 'Write membership, inclusion, set operations and set-builder notation.',
      explain: ['Membership is `\\in` (and `\\notin`), inclusion `\\subseteq` or `\\subset`, union `\\cup`, intersection `\\cap`, difference `\\setminus`.',
        'Set-builder notation uses visible braces and `\\mid` for "such that": `\\{x \\mid x > 0\\}`.',
        '`\\emptyset` ∅ and `\\varnothing` ⌀ are two different-looking empty sets: copy the one you see.'],
      syntax: 'x \\in A  ·  \\{x \\mid P(x)\\}', example: {tpl: 'A \\#0 B', args: ['cup'], names: ['symbol name']},
      gen: {ctx: [['x#A', 'x % A'], ['A#B', 'A % B'], ['a#S', 'a % S'], ['X#Y', 'X % Y']], only: {emptyset: ['A\\cap B=#', 'A intersect B is %'], varnothing: ['S=#', 'S equals %'], mid: ['\\{x#x>0\\}', 'the set of x such that x > 0']}},
      repair: [{bad: 'x \\epsilon A', src: 'x\\in A', why: '\\epsilon is a Greek letter. Membership is \\in.'},
        {bad: '\\{x | x>0\\}', src: '\\{x\\mid x>0\\}', why: 'A plain | gets no space around it. "Such that" is \\mid.', soft: true},
        {bad: 'A \\ B', src: 'A\\setminus B', why: '\\ followed by a space is a space command. Set difference is \\setminus.'}],
      predict: [{src: 'A\\subseteq B', opts: ['A\\subseteq B', 'A\\subset B', 'A\\in B']}, {src: '\\emptyset', opts: ['\\emptyset', '\\phi', '0']}],
      what: 'a set relation or operation', use: '\\in, \\subseteq, \\cup, \\cap, \\setminus, \\mid …',
      mistakes: ['\\epsilon for \\in.', 'A \\ B for set difference.', '| instead of \\mid in set-builder notation.'],
      confuse: {subset: 'subseteq', subseteq: 'subset', emptyset: 'varnothing', varnothing: 'emptyset', in: 'epsilon'}},
    logic: {name: 'Logic and quantifiers', short: 'logic symbol', stage: 3, pre: ['sets'], kind: 'symbols',
      cmds: C('forall exists nexists neg land lor implies iff top bot therefore'),
      objective: 'Write quantifiers, connectives and implications.',
      explain: ['Quantifiers: `\\forall x`, `\\exists y`. Connectives: `\\land` (and), `\\lor` (or), `\\neg` (not).',
        '`\\implies` and `\\iff` draw long double arrows with extra space; `\\Rightarrow` is the short arrow without it.'],
      syntax: '\\forall x \\, P(x) \\implies Q(x)', example: {tpl: '\\#0 x', args: ['forall'], names: ['symbol name']},
      gen: {ctx: [['#x', '% x'], ['p#q', 'p % q'], ['#P', '% P'], ['A#B', 'A % B']], only: {neg: ['#p', 'not p'], top: ['p\\lor\\neg p=#', 'p or not p is true'], bot: ['p\\land\\neg p=#', 'p and not p is false'], therefore: ['#x=1', 'therefore x = 1']}},
      repair: [{bad: 'A => B', src: 'A\\implies B', why: '=> draws an equals sign and a greater-than. Implication is \\implies (or \\Rightarrow).'},
        {bad: '\\forallx', src: '\\forall x', why: '\\forallx is not a command: put a space after \\forall.'},
        {bad: 'p \\and q', src: 'p\\land q', why: 'The command for "and" is \\land (or \\wedge).'}],
      predict: [{src: 'A\\iff B', opts: ['A\\iff B', 'A\\Leftrightarrow B', 'A\\leftrightarrow B']}],
      what: 'a quantifier or logical connective', use: '\\forall, \\exists, \\land, \\lor, \\neg, \\implies, \\iff …',
      mistakes: ['=> for implies.', 'Running \\forall into the variable.']},
    arrow: {name: 'Arrows', short: 'arrow', stage: 3, pre: [], kind: 'symbols',
      cmds: C('to colon rightarrow leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow mapsto longrightarrow hookrightarrow twoheadrightarrow uparrow downarrow'),
      objective: 'Write single, double, long, hooked and maps-to arrows.',
      explain: ['Arrows are named by direction: `\\rightarrow`, `\\leftarrow`, `\\uparrow`. `\\to` is the short name of `\\rightarrow`.',
        'A capital first letter doubles the shaft: `\\Rightarrow`. `long` makes it longer: `\\longrightarrow`.',
        '`\\mapsto` has a bar at its tail: `x \\mapsto x^2`. Hooked `\\hookrightarrow` marks an injection, two-headed `\\twoheadrightarrow` a surjection.'],
      syntax: 'A \\name B', example: {tpl: 'f\\colon A \\#0 B', args: ['to'], names: ['arrow name']},
      gen: {ctx: [['A#B', 'A % B'], ['x#y', 'x % y'], ['X#Y', 'X % Y']], only: {colon: ['f#A\\to B', 'f from A to B'], mapsto: ['x#x^2', 'x maps to x squared', ['sup']], uparrow: ['a_n#', 'a sub n increasing', ['sub']], downarrow: ['x#0', 'x decreasing to 0']}},
      repair: [{bad: 'x -> y', src: 'x\\to y', why: '-> draws a minus and a greater-than. The arrow is \\to.'},
        {bad: 'x\\to x^2', src: 'x\\mapsto x^2', why: 'The drawing has a bar at the arrow\'s tail: that is \\mapsto.'},
        {bad: 'A \\RightArrow B', src: 'A\\Rightarrow B', why: 'Only the first letter is capital: \\Rightarrow.'}],
      predict: [{src: 'x\\mapsto y', opts: ['x\\mapsto y', 'x\\to y', 'x\\Rightarrow y']}, {src: 'A\\hookrightarrow B', opts: ['A\\hookrightarrow B', 'A\\twoheadrightarrow B', 'A\\rightarrow B']}],
      what: 'an arrow', use: 'Direction + arrow: \\rightarrow; capital for double: \\Rightarrow; \\mapsto, \\hookrightarrow …',
      mistakes: ['-> for an arrow.', '\\to where the drawing shows \\mapsto.'],
      confuse: {to: 'mapsto', mapsto: 'to', rightarrow: 'Rightarrow', Rightarrow: 'rightarrow'}},
    lr: {name: 'Growing delimiters', short: 'sized delimiter', stage: 3, pre: ['delim', 'frac'], kind: 'construction',
      cmds: C('left right middle big Big bigg Bigg bigl bigr Bigl Bigr'),
      objective: 'Make delimiters as tall as their contents, automatically or by size.',
      explain: ['Plain brackets keep their size: around a fraction they look too small.',
        '`\\left(` … `\\right)` grow to fit what is between them. Every `\\left` needs a `\\right` (use `\\right.` for an invisible one).',
        'Fixed sizes: `\\big(`, `\\Big(`, `\\bigg(`, `\\Bigg(` (with `l`/`r` forms: `\\bigl(` … `\\bigr)`).'],
      syntax: '\\left( … \\right)', example: {tpl: '\\left( #0 \\right)', args: ['\\frac{a}{b}'], names: ['contents']},
      build: [{src: '\\left(\\frac{1}{2}\\right)', say: 'one half in growing parentheses'}, {src: '\\left[\\frac{a}{b}\\right]', say: 'a over b in growing brackets'},
        {src: '\\left|\\frac{x}{y}\\right|', say: 'the absolute value of x over y, with growing bars'}, {src: '\\left\\{\\frac{n}{2}\\right\\}', say: 'n over 2 in growing braces', uses: ['delim']},
        {src: '\\left\\langle \\frac{u}{2}, v\\right\\rangle', say: 'angle brackets that grow around u over 2 and v', uses: ['delim']},
        {src: '\\left.\\frac{df}{dx}\\right|_{x=0}', say: 'df over dx evaluated at x = 0', uses: ['sub']},
        {src: '\\bigl(f(x)\\bigr)', say: 'f(x) in slightly bigger parentheses'}, {src: '\\Big[ x \\Big]', say: 'x in bigger brackets (size 2)'}],
      repair: [{bad: '\\left(\\frac{a}{b})', src: '\\left(\\frac{a}{b}\\right)', why: 'Every \\left needs a matching \\right.'},
        {bad: '\\left{x\\right}', src: '\\left\\{x\\right\\}', why: 'A visible brace is \\{ even after \\left.'},
        {bad: '(\\frac{a}{b})', src: '\\left(\\frac{a}{b}\\right)', why: 'Plain parentheses stay small. \\left( and \\right) grow with the fraction.'}],
      predict: [{src: '\\left(\\frac{1}{x}\\right)', opts: ['\\left(\\frac{1}{x}\\right)', '(\\frac{1}{x})', '\\left[\\frac{1}{x}\\right]']}],
      what: 'delimiters sized to their contents', use: 'Use \\left( … \\right), or \\big( … \\big).',
      mistakes: ['\\left without \\right.', '\\left{ instead of \\left\\{.']},
    text: {name: 'Text in mathematics', short: 'text', stage: 3, pre: [], kind: 'construction',
      cmds: C('text textrm textbf textit textsf texttt'),
      objective: 'Put words inside a formula with their spaces.',
      explain: ['Letters in math are variables: italic, and spaces are ignored. Words go in `\\text{…}`.',
        'Inside `\\text` spaces count, so put them where you want them: `x \\text{ if } x > 0`.'],
      syntax: '\\text{words}', roles: {argument: 'text'}, example: {tpl: 'f(x)=0 \\text{#0} x', args: [' for all '], names: ['text']},
      build: [{src: 'x\\text{ if }x>0', say: 'x if x > 0'}, {src: '\\text{for all } n', say: 'for all n'}, {src: 'a=b\\text{ and }c=d', say: 'a = b and c = d'},
        {src: 'f(x)\\text{ otherwise}', say: 'f(x) otherwise'}, {src: '\\text{rank}(A)', say: 'the word rank, of A'}, {src: 'n\\text{ even}', say: 'n even'}],
      repair: [{bad: 'x if x>0', src: 'x\\text{ if }x>0', why: 'In math, "if" is two italic variables and the spaces disappear. Put words in \\text.'},
        {bad: 'x\\text{if}x>0', src: 'x\\text{ if }x>0', why: 'Inside \\text the spaces are kept, so they must be typed: \\text{ if }.'},
        {bad: '\\text{for all n}', src: '\\text{for all } n', why: 'The n is a variable and belongs outside \\text, in math italic.'}],
      predict: [{src: 'x\\text{ if }y', opts: ['x\\text{ if }y', 'x if y', 'x\\text{if}y']}],
      what: 'words inside a formula', use: 'Use \\text{…}, with the spaces inside the braces.',
      mistakes: ['Words without \\text (italic, no spaces).', 'Forgetting spaces inside \\text.']},
    space: {name: 'Spacing', short: 'space', stage: 3, pre: ['int'], kind: 'symbols',
      cmds: C('quad qquad'),
      objective: 'Control space in formulas with \\, \\; \\quad and \\!.',
      explain: ['LaTeX ignores the spaces you type in math. Space is a command: `\\,` thin, `\\:` medium, `\\;` thick, `\\quad` and `\\qquad` wide, `\\!` negative.',
        'Typical uses: before a differential `\\int f(x)\\,dx`, between a formula and a condition `x=1, \\quad x \\ne 0`.'],
      syntax: 'a\\,b  ·  a\\quad b', example: {tpl: 'a #0 b', args: ['\\quad'], names: ['space command']},
      build: [{src: 'a\\quad b', say: 'a, wide space, b'}, {src: 'x=1,\\quad y=2', say: 'x = 1, wide space, y = 2'},
        {src: 'a\\qquad b', say: 'a, very wide space, b'}, {src: 'x>0,\\qquad y>0', say: 'x > 0, very wide space, y > 0'}, {src: 'a_1\\quad a_2', say: 'a sub 1, wide space, a sub 2'},
        {src: 'f(x)=0,\\quad x\\ne 1', say: 'f(x) = 0, wide space, x ≠ 1', uses: ['rel']}],
      repair: [{bad: 'a     b', src: 'a\\quad b', why: 'Typed spaces are ignored in math. Use a space command such as \\quad.'},
        {bad: 'f(x)dx', src: 'f(x)\\,dx', why: 'Add a thin space \\, before the differential.', soft: true},
        {bad: 'a\\ quad b', src: 'a\\quad b', why: '\\quad is one command, no space inside.'}],
      predict: [{src: 'a\\quad b', opts: ['a\\quad b', 'ab', 'a\\qquad b']}],
      what: 'explicit space', use: '\\, thin · \\; thick · \\quad wide · \\! negative.',
      mistakes: ['Typing spaces in math (ignored).', 'Forgetting the thin space before dx.']},
    dots: {name: 'Dots', short: 'dots', stage: 3, pre: [], kind: 'symbols',
      cmds: C('ldots cdots vdots ddots'),
      objective: 'Choose baseline, centred, vertical and diagonal dots.',
      explain: ['`\\ldots` puts dots on the baseline (lists: `a_1, \\ldots, a_n`). `\\cdots` centres them (between operators: `a_1 + \\cdots + a_n`).',
        '`\\vdots` and `\\ddots` are vertical and diagonal dots, mostly in matrices. Typing three periods ... gives badly spaced dots.'],
      syntax: 'a_1, \\ldots, a_n  ·  a_1 + \\cdots + a_n', example: {tpl: '1 + #0 + n', args: ['\\cdots'], names: ['dots']},
      build: [{src: 'a_1,\\ldots,a_n', say: 'a sub 1, dots, a sub n', uses: ['sub']}, {src: 'x_1+\\cdots+x_n', say: 'x sub 1 plus dots plus x sub n', uses: ['sub']},
        {src: '1,2,\\ldots,n', say: '1, 2, dots, n'}, {src: '1+2+\\cdots+n', say: '1 + 2 + dots + n'}, {src: 'a\\cdots b', say: 'a, centred dots, b'}, {src: '\\vdots', say: 'vertical dots'}, {src: '\\ddots', say: 'diagonal dots'}],
      repair: [{bad: '1,2,...,n', src: '1,2,\\ldots,n', why: 'Three periods are spaced like punctuation. Use \\ldots.'},
        {bad: '1+2+\\ldots+n', src: '1+2+\\cdots+n', why: 'Between + signs the dots are centred: \\cdots.'},
        {bad: 'a_1,\\cdots,a_n', src: 'a_1,\\ldots,a_n', why: 'Between commas the dots sit on the baseline: \\ldots.'}],
      predict: [{src: '1+\\cdots+n', opts: ['1+\\cdots+n', '1+\\ldots+n', '1+...+n']}],
      what: 'ellipsis dots', use: '\\ldots between commas, \\cdots between operators, \\vdots, \\ddots.',
      mistakes: ['... typed as periods.', '\\ldots between + signs.'],
      confuse: {ldots: 'cdots', cdots: 'ldots'}},
    matrix: {name: 'Matrices', short: 'matrix', stage: 4, pre: ['delim', 'dots'], kind: 'construction',
      cmds: C('begin{matrix} begin{pmatrix} begin{bmatrix} begin{Bmatrix} begin{vmatrix} begin{Vmatrix} begin{smallmatrix}'),
      objective: 'Write matrices and determinants with the right delimiters.',
      explain: ['A matrix is an environment: `\\begin{pmatrix}` … `\\end{pmatrix}`. Inside, `&` separates columns and `\\\\` ends a row.',
        'The first letter picks the delimiters: p ( ), b [ ], B { }, v | | (determinant), V ‖ ‖; plain `matrix` has none.',
        'Use `\\cdots`, `\\vdots`, `\\ddots` for elided entries.'],
      syntax: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', example: {tpl: '\\begin{#0} a & b \\\\ c & d \\end{#0}', args: ['pmatrix'], names: ['environment']},
      build: [{src: '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', say: 'the 2 by 2 matrix a b, c d in parentheses'}, {src: '\\begin{bmatrix}1&0\\\\0&1\\end{bmatrix}', say: 'the identity matrix in brackets'},
        {src: '\\begin{vmatrix}a&b\\\\c&d\\end{vmatrix}', say: 'the determinant a b, c d'}, {src: '\\begin{pmatrix}x\\\\y\\end{pmatrix}', say: 'the column vector x, y'},
        {src: '\\begin{pmatrix}1&2&3\\end{pmatrix}', say: 'the row vector 1 2 3'}, {src: '\\begin{matrix}a&b\\\\c&d\\end{matrix}', say: 'a b, c d with no delimiters'},
        {src: '\\begin{pmatrix}a_{11}&\\cdots&a_{1n}\\\\\\vdots&\\ddots&\\vdots\\\\a_{m1}&\\cdots&a_{mn}\\end{pmatrix}', say: 'the m by n matrix of a sub ij with dots', uses: ['sub', 'dots']},
        {src: '\\begin{Vmatrix}u\\\\v\\end{Vmatrix}', say: 'u, v between double bars'}],
      repair: [{bad: '\\begin{pmatrix}a&b\\\\c&d\\end{bmatrix}', src: '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', why: '\\begin and \\end must name the same environment.'},
        {bad: '\\begin{pmatrix}a,b\\\\c,d\\end{pmatrix}', src: '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', why: 'Columns are separated by &, not commas.'},
        {bad: '(\\begin{matrix}a&b\\\\c&d\\end{matrix})', src: '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', why: 'Plain parentheses do not grow. pmatrix draws parentheses of the right size.'}],
      predict: [{src: '\\begin{vmatrix}a&b\\\\c&d\\end{vmatrix}', opts: ['\\begin{vmatrix}a&b\\\\c&d\\end{vmatrix}', '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', '\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}']}],
      what: 'a matrix environment', use: '\\begin{pmatrix} … \\end{pmatrix}, & between columns, \\\\ between rows.',
      mistakes: ['Mismatched \\begin/\\end.', 'Commas instead of &.', 'Parentheses around a plain matrix.']},
    cases: {name: 'Cases', short: 'cases', stage: 4, pre: ['text'], kind: 'construction',
      cmds: C('begin{cases} begin{dcases} begin{rcases}'),
      objective: 'Write piecewise definitions.',
      explain: ['`\\begin{cases}` … `\\end{cases}` draws a brace on the left with one line per case.',
        'Each line is "value & condition", lines end with `\\\\`. Conditions in words go in `\\text`.'],
      syntax: 'f(x) = \\begin{cases} a & \\text{if } … \\\\ b & \\text{otherwise} \\end{cases}', example: {tpl: '|x| = \\begin{cases} x & #0 \\\\ -x & #1 \\end{cases}', args: ['x \\ge 0', 'x < 0'], names: ['first condition', 'second condition']},
      build: [{src: '\\begin{cases}1&x>0\\\\0&x\\le 0\\end{cases}', say: '1 if x > 0, 0 if x ≤ 0', uses: ['rel']}, {src: 'f(x)=\\begin{cases}x&x\\ge 0\\\\-x&x<0\\end{cases}', say: 'f(x) is x for x ≥ 0 and −x for x < 0', uses: ['rel']},
        {src: '\\begin{cases}a&\\text{if }n\\text{ even}\\\\b&\\text{otherwise}\\end{cases}', say: 'a if n even, b otherwise', uses: ['text']},
        {src: '\\delta_{ij}=\\begin{cases}1&i=j\\\\0&i\\neq j\\end{cases}', say: 'the Kronecker delta', uses: ['greek', 'sub', 'rel']}],
      repair: [{bad: '\\begin{cases}1&x>0\\\\0&x<0\\end{case}', src: '\\begin{cases}1&x>0\\\\0&x<0\\end{cases}', why: 'The environment is cases, in \\end too.'},
        {bad: '\\begin{cases}1 x>0\\\\0 x<0\\end{cases}', src: '\\begin{cases}1&x>0\\\\0&x<0\\end{cases}', why: 'Separate value and condition with &, so the conditions line up.'},
        {bad: '\\{\\begin{matrix}1&x>0\\\\0&x<0\\end{matrix}', src: '\\begin{cases}1&x>0\\\\0&x<0\\end{cases}', why: 'The cases environment draws the brace at the right size and aligns the columns.'}],
      predict: [{src: '\\begin{cases}a&p\\\\b&q\\end{cases}', opts: ['\\begin{cases}a&p\\\\b&q\\end{cases}', '\\begin{pmatrix}a&p\\\\b&q\\end{pmatrix}', '\\begin{rcases}a&p\\\\b&q\\end{rcases}']}],
      what: 'a piecewise definition', use: '\\begin{cases} value & condition \\\\ … \\end{cases}.',
      mistakes: ['\\end{case}.', 'Forgetting & between value and condition.']},
    align: {name: 'Aligned lines', short: 'aligned', stage: 4, pre: ['rel'], kind: 'construction',
      cmds: C('begin{aligned} begin{gathered} begin{split} begin{alignedat}'),
      objective: 'Write derivations over several lines aligned at the relation.',
      explain: ['`\\begin{aligned}` … `\\end{aligned}` stacks lines. `&` marks the alignment point, `\\\\` ends a line.',
        'Put `&` just before the relation: `a &= b \\\\ &= c`. `gathered` centres lines without alignment.'],
      syntax: '\\begin{aligned} a &= b \\\\ &= c \\end{aligned}', example: {tpl: '\\begin{aligned} (a+b)^2 &= #0 \\\\ &= a^2+2ab+b^2 \\end{aligned}', args: ['(a+b)(a+b)'], names: ['middle step']},
      build: [{src: '\\begin{aligned}x&=1\\\\y&=2\\end{aligned}', say: 'x = 1 and y = 2, aligned at the equals signs'},
        {src: '\\begin{aligned}f(x)&=x^2+2x\\\\&=x(x+2)\\end{aligned}', say: 'f(x) = x² + 2x, then = x(x + 2), aligned', uses: ['sup']},
        {src: '\\begin{aligned}a&\\le b\\\\&<c\\end{aligned}', say: 'a ≤ b, then < c, aligned', uses: ['rel']},
        {src: '\\begin{gathered}x+y=1\\\\x-y=0\\end{gathered}', say: 'two centred equations'}],
      repair: [{bad: '\\begin{aligned}x=&1\\\\y=&2\\end{aligned}', src: '\\begin{aligned}x&=1\\\\y&=2\\end{aligned}', why: 'Put & before the relation, so the = signs line up with correct spacing.'},
        {bad: '\\begin{aligned}x&=1 y&=2\\end{aligned}', src: '\\begin{aligned}x&=1\\\\y&=2\\end{aligned}', why: 'A new line needs \\\\.'},
        {bad: '\\begin{align}x&=1\\end{aligned}', src: '\\begin{aligned}x&=1\\end{aligned}', why: '\\begin and \\end must name the same environment.'}],
      predict: [{src: '\\begin{aligned}a&=b\\\\&=c\\end{aligned}', opts: ['\\begin{aligned}a&=b\\\\&=c\\end{aligned}', 'a=b=c', '\\begin{gathered}a=b\\\\=c\\end{gathered}']}],
      what: 'lines aligned at a relation', use: '\\begin{aligned} … \\end{aligned}, & before the relation, \\\\ between lines.',
      mistakes: ['& after the = sign.', 'Missing \\\\ between lines.']},
    array: {name: 'Arrays', short: 'array', stage: 4, pre: ['matrix'], kind: 'construction',
      cmds: C('begin{array}'),
      objective: 'Write tables with chosen column alignment and rules.',
      explain: ['`\\begin{array}{lcr}` takes a column specification: l left, c centred, r right, one letter per column; `|` adds a vertical rule.',
        'Rows and columns work as in matrices. Delimiters are added with `\\left(` … `\\right)` if needed.'],
      syntax: '\\begin{array}{cc} a & b \\\\ c & d \\end{array}', example: {tpl: '\\begin{array}{#0} 1 & 22 \\\\ 333 & 4 \\end{array}', args: ['lr'], names: ['column specification']},
      build: [{src: '\\begin{array}{cc}a&b\\\\c&d\\end{array}', say: 'a 2 by 2 array, centred columns'}, {src: '\\begin{array}{lr}x&1\\\\yy&22\\end{array}', say: 'left column then right column'},
        {src: '\\begin{array}{c|c}a&b\\\\c&d\\end{array}', say: 'two columns with a rule between them'}, {src: '\\left(\\begin{array}{cc}1&2\\\\3&4\\end{array}\\right)', say: 'an array in growing parentheses', uses: ['lr']}],
      repair: [{bad: '\\begin{array}a&b\\\\c&d\\end{array}', src: '\\begin{array}{cc}a&b\\\\c&d\\end{array}', why: 'array needs a column specification in braces: {cc} for two centred columns.'},
        {bad: '\\begin{array}{c}a&b\\end{array}', src: '\\begin{array}{cc}a&b\\end{array}', why: 'Two columns need two letters in the specification.', soft: true}],
      predict: [{src: '\\begin{array}{c|c}a&b\\end{array}', opts: ['\\begin{array}{c|c}a&b\\end{array}', '\\begin{array}{cc}a&b\\end{array}', 'a|b']}],
      what: 'an array with a column specification', use: '\\begin{array}{cc} … \\end{array}.',
      mistakes: ['Forgetting the column specification.', 'Fewer columns in the specification than in the rows.']},
    brace: {name: 'Braces and stacked labels', short: 'brace', stage: 4, pre: ['sup', 'sub'], kind: 'construction',
      cmds: C('overbrace underbrace overset underset stackrel'),
      objective: 'Label parts of a formula with braces and stacked symbols.',
      explain: ['`\\underbrace{…}_{label}` puts a brace under an expression, with its label as a subscript; `\\overbrace{…}^{label}` puts it above.',
        '`\\overset{above}{base}` puts a small symbol over another: `\\overset{?}{=}`. `\\underset` puts it below.'],
      syntax: '\\underbrace{expression}_{label}  ·  \\overset{above}{base}', example: {tpl: '\\underbrace{#0}_{#1}', args: ['1+1+\\cdots+1', 'n'], names: ['expression', 'label']},
      build: [{src: '\\underbrace{a+b}_{n}', say: 'a + b with a brace below labelled n'}, {src: '\\overbrace{x+y}^{2}', say: 'x + y with a brace above labelled 2'},
        {src: '\\overset{?}{=}', say: 'an equals sign with a question mark above'}, {src: '\\underset{n}{\\max}', say: 'max with n set below', uses: ['named']},
        {src: '\\overset{\\text{def}}{=}', say: 'equals with "def" above', uses: ['text']}, {src: '\\underbrace{1+\\cdots+1}_{k\\text{ times}}', say: 'a sum of ones with a brace below: k times', uses: ['dots', 'text']}],
      repair: [{bad: '\\underbrace{a+b}^{n}', src: '\\underbrace{a+b}_{n}', why: 'The label of an underbrace is a subscript _.'},
        {bad: '\\overset{=}{?}', src: '\\overset{?}{=}', why: 'The first argument goes on top, the second is the base.'},
        {bad: '\\underbrace{a+b}{n}', src: '\\underbrace{a+b}_{n}', why: 'The label needs _ to go under the brace.'}],
      predict: [{src: '\\overset{a}{b}', opts: ['\\overset{a}{b}', '\\overset{b}{a}', '\\underset{a}{b}']}],
      what: 'a labelled brace or a stacked symbol', use: '\\underbrace{…}_{…}, \\overbrace{…}^{…}, \\overset{…}{…}.',
      mistakes: ['^ on \\underbrace.', 'Swapping \\overset arguments.']},
    cfrac: {name: 'Fraction sizes and continued fractions', short: 'fraction size', stage: 4, pre: ['frac', 'nest'], kind: 'construction',
      cmds: C('dfrac tfrac cfrac'),
      objective: 'Control fraction size and write continued fractions.',
      explain: ['`\\dfrac` forces a full-size fraction, `\\tfrac` a small one, whatever the surroundings.',
        '`\\cfrac` is for continued fractions: each nested level keeps full size: `\\cfrac{1}{1+\\cfrac{1}{x}}`.'],
      syntax: '\\cfrac{1}{a + \\cfrac{1}{b}}', example: {tpl: '\\cfrac{1}{#0+\\cfrac{1}{#1}}', args: ['a', 'b'], names: ['first term', 'second term']},
      build: [{src: '\\dfrac{1}{2}', say: 'one half, display size'}, {src: '\\tfrac{1}{2}', say: 'one half, text size'}, {src: '\\cfrac{1}{1+\\cfrac{1}{2}}', say: 'the continued fraction 1 over 1 + 1 over 2'},
        {src: 'a_0+\\cfrac{1}{a_1+\\cfrac{1}{a_2}}', say: 'a sub 0 plus a continued fraction of a sub 1 and a sub 2', uses: ['sub']}, {src: 'x^{\\tfrac{1}{2}}', say: 'x to the small one half', uses: ['sup']}],
      repair: [{bad: '\\frac{1}{1+\\frac{1}{2}}', src: '\\cfrac{1}{1+\\cfrac{1}{2}}', why: 'With \\frac the inner fraction shrinks. A continued fraction uses \\cfrac at every level.'},
        {bad: '\\cfrac{1}{1+\\frac{1}{2}}', src: '\\cfrac{1}{1+\\cfrac{1}{2}}', why: 'The inner level is \\frac, so it is drawn small. Use \\cfrac there too.', soft: true}],
      predict: [{src: '\\cfrac{1}{1+\\cfrac{1}{x}}', opts: ['\\cfrac{1}{1+\\cfrac{1}{x}}', '\\frac{1}{1+x}', '\\cfrac{1+1}{x}']}],
      what: 'a sized or continued fraction', use: '\\dfrac (big), \\tfrac (small), \\cfrac (continued).',
      mistakes: ['\\frac for continued fractions.', 'Mixing \\cfrac and \\frac levels.']},
    xarrow: {name: 'Labelled arrows', short: 'labelled arrow', stage: 4, pre: ['arrow'], kind: 'construction',
      cmds: C('xrightarrow xleftarrow xRightarrow xleftrightarrow xmapsto xhookrightarrow'),
      objective: 'Write arrows with labels that stretch to fit.',
      explain: ['`\\xrightarrow{f}` draws an arrow with f above; it stretches with the label.',
        'An optional argument goes below: `\\xrightarrow[\\text{below}]{\\text{above}}`.'],
      syntax: '\\xrightarrow[below]{above}', example: {tpl: 'A \\xrightarrow{#0} B', args: ['\\varphi'], names: ['label']},
      build: [{src: 'A\\xrightarrow{f}B', say: 'A to B with f over the arrow'}, {src: 'X\\xrightarrow{\\sim}Y', say: 'X to Y with a tilde over the arrow', uses: ['rel']},
        {src: 'x_n\\xrightarrow{n\\to\\infty}0', say: 'x sub n tends to 0, with n → ∞ over the arrow', uses: ['sub', 'lim']}, {src: 'A\\xleftarrow{g}B', say: 'B to A with g over a left arrow'},
        {src: 'M\\xRightarrow{p}N', say: 'M to N with p over a double arrow'}, {src: 'A\\xrightarrow[g]{f}B', say: 'A to B with f above and g below'}],
      repair: [{bad: 'A\\rightarrow^{f}B', src: 'A\\xrightarrow{f}B', why: 'A superscript on an arrow does not centre or stretch. Use \\xrightarrow{f}.'},
        {bad: 'A\\xrightarrow{g}[f]B', src: 'A\\xrightarrow[f]{g}B', why: 'The optional (below) label comes first, in square brackets.'}],
      predict: [{src: 'A\\xrightarrow{f}B', opts: ['A\\xrightarrow{f}B', 'A\\rightarrow f B', 'A\\xleftarrow{f}B']}],
      what: 'an arrow with a label', use: '\\xrightarrow{label}.',
      mistakes: ['A superscript on \\rightarrow.', 'Optional argument after the braces.']},
    style: {name: 'Styles and operator limits', short: 'style', stage: 4, pre: ['sum', 'frac', 'int'], kind: 'construction',
      cmds: C('displaystyle textstyle limits nolimits'),
      objective: 'Change math style and where an operator puts its limits.',
      explain: ['Inside text, sums put their limits at the side and fractions shrink. `\\displaystyle` switches to display size until the end of the group.',
        '`\\limits` after an operator forces its limits above and below; `\\nolimits` puts them at the side: `\\int\\limits_0^1`, `\\sum\\nolimits_i`.'],
      syntax: '\\displaystyle … · \\sum\\limits_{…}^{…}', example: {tpl: '\\textstyle \\sum#0_{i=1}^n i', args: ['\\limits'], names: ['placement']},
      build: [{src: '\\textstyle\\sum_{i=1}^n i', say: 'a sum in text style'}, {src: '\\sum\\nolimits_{i} a_i', say: 'a sum with its limit at the side', uses: ['sub']},
        {src: '\\int\\limits_0^1 f', say: 'an integral with limits above and below', uses: ['int']}, {src: '{\\textstyle\\frac{1}{2}}x', say: 'a small one half, then x'},
        {src: '\\displaystyle\\frac{a}{b}', say: 'a over b in display style'}],
      repair: [{bad: '\\sum_{i}\\limits a_i', src: '\\sum\\limits_{i} a_i', why: '\\limits comes right after the operator, before its scripts.', soft: true},
        {bad: '\\limits\\sum_{i} a_i', src: '\\sum\\limits_{i} a_i', why: '\\limits must follow the operator it changes.'}],
      predict: [{src: '\\sum\\nolimits_{i} a', opts: ['\\sum\\nolimits_{i} a', '\\sum_{i} a', '\\sum a_{i}']}],
      what: 'a style or limit placement', use: '\\displaystyle, \\textstyle; \\limits, \\nolimits right after the operator.',
      mistakes: ['\\limits after the scripts.', 'Forgetting that \\displaystyle lasts to the end of the group.']},
    opname: {name: 'Custom operators', short: 'operator name', stage: 4, pre: ['named'], kind: 'construction',
      cmds: C('operatorname mathop'),
      objective: 'Write operator names that have no command of their own.',
      explain: ['Many operators have no command: rank, tr, sgn, Var. `\\operatorname{rank} A` draws the name upright with operator spacing.',
        '`\\operatorname*{argmax}_{x}` (with a star) puts limits underneath like `\\max`.'],
      syntax: '\\operatorname{name}', roles: {argument: 'name'}, example: {tpl: '\\operatorname{#0} A', args: ['rank'], names: ['name']},
      build: [{src: '\\operatorname{rank}A', say: 'the rank of A'}, {src: '\\operatorname{tr}(M)', say: 'the trace of M'}, {src: '\\operatorname{sgn}(x)', say: 'the sign of x'},
        {src: '\\operatorname{Var}(X)', say: 'the variance of X'}, {src: '\\operatorname*{argmax}_{x} f(x)', say: 'the argmax over x of f(x)', uses: ['sub']},
        {src: '\\operatorname{span}\\{v_1,v_2\\}', say: 'the span of v sub 1 and v sub 2', uses: ['delim', 'sub']}],
      repair: [{bad: 'rank A', src: '\\operatorname{rank}A', why: 'rank without a command is four italic variables.'},
        {bad: '\\rank A', src: '\\operatorname{rank}A', why: 'There is no \\rank command. Use \\operatorname{rank}.'},
        {bad: '\\text{tr}M', src: '\\operatorname{tr}M', why: '\\text gives the letters but not the operator spacing.', soft: true}],
      predict: [{src: '\\operatorname{rank}A', opts: ['\\operatorname{rank}A', 'rankA', '\\mathit{rank}A']}],
      what: 'an operator name with no command of its own', use: '\\operatorname{name}; with * for limits below.',
      mistakes: ['Inventing commands like \\rank.', 'Plain letters for operator names.']},
    substack: {name: 'Multi-line limits', short: 'stacked limits', stage: 4, pre: ['sum'], kind: 'construction',
      cmds: C('substack'),
      objective: 'Put several conditions under an operator.',
      explain: ['`\\substack{i<n \\\\ i \\text{ odd}}` stacks lines in a limit; `\\\\` separates them.'],
      syntax: '\\sum_{\\substack{line 1 \\\\ line 2}}', example: {tpl: '\\sum_{\\substack{#0 \\\\ #1}} a_i', args: ['0<i<n', 'i\\ne 3'], names: ['first line', 'second line']},
      build: [{src: '\\sum_{\\substack{i=1\\\\i\\neq j}}^{n} a_i', say: 'a sum over i from 1 to n with i ≠ j', uses: ['rel']}, {src: '\\prod_{\\substack{p\\le x\\\\p\\text{ prime}}} p', say: 'the product over primes p ≤ x', uses: ['rel', 'text', 'bigop']},
        {src: '\\max_{\\substack{x\\in A\\\\x>0}} f(x)', say: 'the max over x in A with x > 0', uses: ['sets', 'named']}],
      repair: [{bad: '\\sum_{i=1\\\\i\\neq j} a_i', src: '\\sum_{\\substack{i=1\\\\i\\neq j}} a_i', why: 'A line break in a limit needs \\substack.'}],
      predict: [{src: '\\sum_{\\substack{a\\\\b}}', opts: ['\\sum_{\\substack{a\\\\b}}', '\\sum_{ab}', '\\sum_{a}^{b}']}],
      what: 'several lines under an operator', use: '_{\\substack{… \\\\ …}}.',
      mistakes: ['\\\\ in a limit without \\substack.']},
    bigop: {name: 'Big operators', short: 'big operator', stage: 5, pre: ['sum'], kind: 'symbols',
      cmds: C('prod coprod bigcup bigcap bigoplus bigotimes bigvee bigwedge bigsqcup'),
      objective: 'Write products, big unions and intersections, direct sums with limits.',
      explain: ['Big operators work like `\\sum`: limits as scripts, drawn above and below in display.',
        'Each has a small binary twin: `\\cup` vs `\\bigcup`, `\\oplus` vs `\\bigoplus`. Use the big one with limits.'],
      syntax: '\\bigcup_{i=1}^{n} A_i', example: {tpl: '\\#0_{i=1}^{n} A_i', args: ['bigcup'], names: ['operator name']},
      gen: {ctx: [['#_{i=1}^{n} A_i', 'the % of A sub i, i from 1 to n'], ['#_{k} x_k', 'the % over k of x sub k'], ['#_{j\\in J} B_j', 'the % over j in J of B sub j', ['sets']]]},
      repair: [{bad: '\\cup_{i=1}^{n} A_i', src: '\\bigcup_{i=1}^{n} A_i', why: '\\cup is the small binary union; with limits use \\bigcup.'},
        {bad: '\\Pi_{i=1}^{n} a_i', src: '\\prod_{i=1}^{n} a_i', why: '\\Pi is the Greek letter. The product operator is \\prod.'}],
      predict: [{src: '\\bigoplus_i V_i', opts: ['\\bigoplus_i V_i', '\\oplus_i V_i', '\\sum_i V_i']}],
      what: 'a big operator with limits', use: '\\prod, \\bigcup, \\bigcap, \\bigoplus … with _ and ^.',
      mistakes: ['Binary \\cup with limits.', '\\Pi for a product.'],
      confuse: {prod: 'Pi', bigcup: 'cup', bigcap: 'cap', bigoplus: 'oplus', bigotimes: 'otimes'}},
    binop: {name: 'More operators', short: 'operator', stage: 5, pre: ['ops'], kind: 'symbols',
      cmds: C('otimes oplus ominus odot bullet star wedge vee sqcup uplus ltimes rtimes dagger boxtimes wr diamond backslash triangleright intercal'),
      objective: 'Write the binary operators of algebra, logic and geometry.',
      explain: ['Binary operators get medium space on both sides: `A \\otimes B`, `G \\rtimes H`, `\\omega \\wedge \\eta`.',
        'A dagger as a superscript is an adjoint: `A^\\dagger`.'],
      syntax: 'a \\name b', example: {tpl: 'V \\#0 W', args: ['otimes'], names: ['operator name']},
      gen: {ctx: [['V#W', 'V % W'], ['a#b', 'a % b'], ['G#H', 'G % H'], ['x#y', 'x % y']], only: {dagger: ['A^#', 'A dagger (adjoint)', ['sup']]}},
      repair: [{bad: 'V(x)W', src: 'V\\otimes W', why: 'A circled times is \\otimes.'}, {bad: 'a^b', src: 'a\\wedge b', why: '^ makes a superscript. The wedge operator is \\wedge.'}],
      predict: [{src: 'a\\odot b', opts: ['a\\odot b', 'a\\otimes b', 'a\\cdot b']}],
      what: 'a binary operator', use: 'A backslash and its name: \\otimes, \\oplus, \\wedge, \\rtimes …',
      mistakes: ['^ for \\wedge.', 'Confusing \\otimes and \\oplus.']},
    rel2: {name: 'More relations', short: 'relation', stage: 5, pre: ['rel'], kind: 'symbols',
      cmds: C('ll gg prec succ preceq succeq cong simeq propto parallel perp nmid leqslant geqslant lesssim gtrsim asymp triangleq coloneqq models vdash Vdash dashv'),
      objective: 'Write the relations used in research notation.',
      explain: ['All relations get the same spacing: `f \\lesssim g`, `G \\cong H`, `x \\propto y`.',
        'Look-alikes are distinct symbols: `\\leq` ≤ and `\\leqslant` ⩽, `\\sim` and `\\simeq`; copy the one drawn.'],
      syntax: 'a \\name b', example: {tpl: 'f \\#0 g', args: ['lesssim'], names: ['relation name']},
      gen: {ctx: [['a#b', 'a % b'], ['f#g', 'f % g'], ['G#H', 'G % H'], ['x#y', 'x % y']], only: {coloneqq: ['f#g', 'f is defined as g'], nmid: ['p#n', 'p does not divide n'], models: ['M#\\varphi', 'M models phi', ['greekcap']], vdash: ['\\Gamma#A', 'Gamma proves A', ['greekcap']], Vdash: ['M#A', 'M forces A'], dashv: ['F#G', 'F is left adjoint to G']}},
      repair: [{bad: 'f<<g', src: 'f\\ll g', why: '<< draws two less-than signs. Much less than is \\ll.'},
        {bad: 'f:=g', src: 'f\\coloneqq g', why: 'In := the colon sits too low. \\coloneqq draws the defining equals.', soft: true}],
      predict: [{src: 'a\\leqslant b', opts: ['a\\leqslant b', 'a\\leq b', 'a\\lesssim b']}, {src: 'G\\cong H', opts: ['G\\cong H', 'G\\simeq H', 'G\\equiv H']}],
      what: 'a relation', use: 'A backslash and its name: \\ll, \\cong, \\propto, \\lesssim …',
      mistakes: ['<< for \\ll.', 'Confusing \\leq and \\leqslant, \\cong and \\simeq.'],
      confuse: {leq: 'leqslant', leqslant: 'leq', cong: 'simeq', simeq: 'cong', sim: 'simeq'}},
    misc: {name: 'Calculus and analysis symbols', short: 'symbol', stage: 5, pre: ['greek'], kind: 'symbols',
      cmds: C('partial nabla ell hbar Re Im prime'),
      objective: 'Write partial derivatives, gradients, infinity and common analysis symbols.',
      explain: ['`\\partial` ∂ for partial derivatives, `\\nabla` ∇ for gradients, `\\infty` ∞.',
        '`\\ell` is a script l, used so it is not confused with 1. `\\hbar` is ħ.',
        'A prime is typed as an apostrophe: `f\'(x)`. `\\prime` is the same symbol, usually used as a superscript.'],
      syntax: '\\frac{\\partial f}{\\partial x}', example: {tpl: '\\frac{\\partial #0}{\\partial #1}', args: ['f', 'x'], names: ['function', 'variable']},
      gen: {ctx: [['#f', '% f'], ['#', '%'], ['2#', '2 %']], only: {partial: ['\\frac{#f}{#x}', 'partial f over partial x', ['frac']], prime: ['f^{#}', 'f prime', ['sup']], Re: ['#z', 'the real part of z'], Im: ['#z', 'the imaginary part of z']}},
      repair: [{bad: '\\frac{df}{dx}', src: '\\frac{\\partial f}{\\partial x}', why: 'The drawing shows the curly ∂: \\partial.'},
        {bad: 'l^2', src: '\\ell^2', why: 'The drawing shows a script l: \\ell.'}],
      predict: [{src: '\\nabla f', opts: ['\\nabla f', '\\Delta f', '\\partial f']}],
      what: 'an analysis symbol', use: '\\partial, \\nabla, \\infty, \\ell, \\hbar …',
      mistakes: ['d for ∂.', 'l for \\ell.'],
      confuse: {nabla: 'Delta', partial: 'delta'}},
    neg: {name: 'Negated relations', short: 'negation', stage: 6, pre: ['rel2', 'sets'], kind: 'symbols',
      cmds: C('not nleq ngeq nsubseteq ncong nsim nparallel'),
      objective: 'Negate relations with their own commands or \\not.',
      explain: ['Many relations have a negated form: `\\neq`, `\\notin`, `\\nleq`, `\\nsubseteq`, `\\ncong`.',
        'For any other relation, `\\not` before it draws a slash through it: `\\not\\equiv`. The dedicated command looks better where it exists.'],
      syntax: '\\nrel  ·  \\not\\rel', example: {tpl: 'a \\#0 b', args: ['nleq'], names: ['relation name']},
      gen: {ctx: [['a#b', 'a % b'], ['A#B', 'A % B'], ['f#g', 'f % g']], only: {not: ['a#\\equiv b', 'a not congruent to b']}},
      repair: [{bad: 'a \\not= b', src: 'a\\neq b', why: '\\not= works, but \\neq is the proper symbol.', soft: true},
        {bad: 'a\\nleqslant b', src: 'a\\nleq b', why: 'The drawing shows the negated ≤: \\nleq.'}],
      predict: [{src: 'A\\nsubseteq B', opts: ['A\\nsubseteq B', 'A\\subsetneq B', 'A\\notin B']}],
      what: 'a negated relation', use: '\\n… commands (\\nleq, \\nsubseteq) or \\not before the relation.',
      mistakes: ['Confusing \\nsubseteq (not a subset) and \\subsetneq (proper subset).'],
      confuse: {nsubseteq: 'subsetneq'}},
    arrow2: {name: 'Uncommon arrows', short: 'arrow', stage: 6, pre: ['arrow'], kind: 'symbols',
      cmds: C('longmapsto Longrightarrow Longleftrightarrow rightleftharpoons leftrightarrows rightrightarrows leadsto dashrightarrow nearrow searrow nRightarrow curvearrowright upharpoonright'),
      objective: 'Write the arrows of category theory, chemistry, dynamics and logic.',
      explain: ['Arrow names compose: `long` + `mapsto`, `Long` + `rightarrow`, `n` for negated (`\\nRightarrow`).',
        'Paired arrows: `\\rightleftharpoons` (equilibrium), `\\rightrightarrows` (two parallel maps).'],
      syntax: 'A \\name B', example: {tpl: 'A \\#0 B', args: ['rightleftharpoons'], names: ['arrow name']},
      gen: {ctx: [['A#B', 'A % B'], ['x#y', 'x % y'], ['X#Y', 'X % Y']]},
      repair: [{bad: 'A <=> B', src: 'A\\Longleftrightarrow B', why: '<=> draws three symbols. Use \\Longleftrightarrow (or \\iff).'}],
      predict: [{src: 'A\\rightleftharpoons B', opts: ['A\\rightleftharpoons B', 'A\\leftrightarrows B', 'A\\leftrightarrow B']}],
      what: 'an uncommon arrow', use: 'Compose the name: long, Long, n, harpoons …',
      mistakes: ['ASCII arrows like <=>.']},
    rare: {name: 'Uncommon symbols', short: 'rare symbol', stage: 6, pre: ['misc'], kind: 'symbols',
      cmds: C('aleph beth wp mho imath jmath complement angle triangle square Box blacksquare varkappa digamma sharp flat natural Bbbk'),
      objective: 'Find and write symbols you have rarely seen.',
      explain: ['Rare symbols follow the same pattern: a backslash and a name, often the name of the symbol itself (`\\aleph`, `\\angle`, `\\square`).',
        'When you do not know a name, use the reference (search by what it looks like or where it is used).'],
      syntax: '\\name', example: {tpl: '\\#0_0', args: ['aleph'], names: ['symbol name']},
      gen: {ctx: [['#', '%'], ['#_0', '% sub 0', ['sub']], ['2#', '2 %']]},
      repair: [{bad: '\\Aleph', src: '\\aleph', why: 'The command is lowercase: \\aleph.'}],
      predict: [{src: '\\wp', opts: ['\\wp', '\\rho', '\\varrho']}],
      what: 'an uncommon symbol', use: 'Look it up in the reference: most are a backslash and the symbol\'s name.',
      mistakes: ['Capitalising names that are lowercase.']},
    boxes: {name: 'Boxes and cancellations', short: 'box', stage: 6, pre: ['nest'], kind: 'construction',
      cmds: C('boxed cancel bcancel xcancel'),
      objective: 'Box results, reserve invisible space and strike terms out.',
      explain: ['`\\boxed{…}` draws a frame around a result.',
        '`\\cancel{x}` strikes a term through, as in a cancellation; `\\bcancel` and `\\xcancel` strike the other way and crosswise.',
        '`\\phantom{…}` takes the space of its argument without drawing it; it is in the reference, but the answer checker does not verify it yet.'],
      syntax: '\\boxed{…}  ·  \\cancel{…}', example: {tpl: '\\boxed{#0}', args: ['E=mc^2'], names: ['contents']},
      build: [{src: '\\boxed{x=2}', say: 'x = 2 in a box'}, {src: '\\frac{\\cancel{2}x}{\\cancel{2}}', say: 'the 2s struck out in 2x over 2', uses: ['frac']},
        {src: '\\boxed{\\int_0^1 f}', say: 'an integral in a box', uses: ['int']}, {src: 'a+\\cancel{b-b}', say: 'a plus b − b struck out'}, {src: '\\bcancel{x}', say: 'x struck out backwards'},
        {src: '\\xcancel{y}+1', say: 'y crossed out, plus 1'}, {src: '\\boxed{a^2+b^2=c^2}', say: 'Pythagoras in a box', uses: ['sup']}],
      repair: [{bad: '\\box{x=2}', src: '\\boxed{x=2}', why: 'The command is \\boxed.'}],
      predict: [{src: '\\boxed{a}+b', opts: ['\\boxed{a}+b', '\\boxed{a+b}', 'a+\\boxed{b}']}],
      what: 'a box or a cancellation', use: '\\boxed, \\cancel, \\bcancel, \\xcancel.',
      mistakes: ['\\box instead of \\boxed.']},
    histor: {name: 'Historical syntax', short: 'old syntax', stage: 6, pre: ['frac', 'binom', 'font'], kind: 'construction',
      cmds: C('over choose atop bf rm cal it sf tt Bbb frak bold'),
      objective: 'Read plain TeX syntax in old papers and write the modern equivalent.',
      explain: ['Old papers use plain TeX: `{a \\over b}` for `\\frac{a}{b}`, `{n \\choose k}` for `\\binom{n}{k}`, `{\\bf x}` for `\\mathbf{x}`, `{\\cal F}` for `\\mathcal{F}`.',
        'These still draw, but they act on everything in their group, which causes surprises. Write the modern form.'],
      syntax: '{a \\over b} → \\frac{a}{b}', example: {tpl: '{#0 \\over #1}', args: ['a+1', 'b'], names: ['top', 'bottom']},
      // rewrite tasks: the old source is shown; the answer must draw the same and use no plain TeX command (forbid)
      build: [{src: '\\frac{a}{b}', rewrite: '{a \\over b}', say: 'write {a \\over b} in modern LaTeX', uses: ['frac']}, {src: '\\binom{n}{k}', rewrite: '{n \\choose k}', say: 'write {n \\choose k} in modern LaTeX', uses: ['binom']},
        {src: '\\mathbf{x}', rewrite: '{\\bf x}', say: 'write {\\bf x} in modern LaTeX', uses: ['font']}, {src: '\\mathcal{F}', rewrite: '{\\cal F}', say: 'write {\\cal F} in modern LaTeX', uses: ['font']},
        {src: '\\mathrm{d}x', rewrite: '{\\rm d}x', say: 'write {\\rm d}x in modern LaTeX', uses: ['font']}, {src: '\\frac{a+1}{b}+c', rewrite: '{a+1\\over b}+c', say: 'write {a+1\\over b}+c in modern LaTeX', uses: ['frac']},
        {src: '\\binom{2n}{n}', rewrite: '{2n\\choose n}', say: 'write {2n\\choose n} in modern LaTeX', uses: ['binom']}],
      forbid: ['over', 'choose', 'atop', 'bf', 'rm', 'it', 'cal', 'Bbb', 'bold'],
      repair: [{bad: 'a+1 \\over b', src: '\\frac{a+1}{b}', why: '\\over takes everything in its group: here a + 1 is all on top. Write \\frac with explicit arguments.'},
        {bad: '{\\bf x}+y', src: '\\mathbf{x}+y', why: '\\bf is a plain TeX switch. The modern form is \\mathbf{x}.'},
        {bad: '{\\cal F}', src: '\\mathcal{F}', why: 'The modern form is \\mathcal{F}.'}],
      predict: [{src: 'a \\over b+c', opts: ['a \\over b+c', '\\frac{a}{b}+c', 'a/b+c']}],
      what: 'an old-style command rewritten in modern form', use: '\\over → \\frac, \\choose → \\binom, \\bf → \\mathbf, \\cal → \\mathcal.',
      mistakes: ['Not seeing that \\over takes its whole group.']},
    cd: {name: 'Commutative diagrams', short: 'diagram', stage: 6, pre: ['arrow', 'matrix'], kind: 'construction',
      cmds: C('begin{CD}'),
      objective: 'Draw simple commutative diagrams.',
      explain: ['`\\begin{CD}` … `\\end{CD}` draws a grid of objects joined by arrows: `@>f>>` right, `@<<<` left, `@VgVV` down, `@AAA` up, `@=` equals.',
        'Rows end with `\\\\`. A label goes between the first two symbols of an arrow.'],
      syntax: '\\begin{CD} A @>f>> B \\\\ @VVV @VVV \\\\ C @>>> D \\end{CD}', example: {tpl: '\\begin{CD} A @>#0>> B \\end{CD}', args: ['f'], names: ['label']},
      build: [{src: '\\begin{CD}A@>f>>B\\end{CD}', say: 'A to B labelled f'}, {src: '\\begin{CD}A@>f>>B\\\\@VgVV@VVhV\\\\C@>>k>D\\end{CD}', say: 'a square: f across the top, g and h down, k across the bottom'},
        {src: '\\begin{CD}X@<<<Y\\end{CD}', say: 'an arrow from Y to X'}],
      repair: [{bad: '\\begin{CD}A@>f>B\\end{CD}', src: '\\begin{CD}A@>f>>B\\end{CD}', why: 'A right arrow is @>label>>: two > at the end.'}],
      predict: [{src: '\\begin{CD}A@>>>B\\end{CD}', opts: ['\\begin{CD}A@>>>B\\end{CD}', '\\begin{CD}A@<<<B\\end{CD}', 'A\\to B']}],
      what: 'a commutative diagram', use: '\\begin{CD} with @>>> arrows.',
      mistakes: ['One > at the end of an arrow.']}
  };
  // stages for lesson.js's own units
  const CORE = {frac: 1, sqrt: 1, sup: 1, sub: 1, subsup: 2, sum: 2, root: 2, nest: 4};

  /* ---------------------------------------------------------------- generated build tasks
   * Each command of a symbols unit gets one task, in a rotating context (or its own `only` context): a command is
   * never taught twice in the same frame, and contexts that use another unit say so (uses). */
  // a command name ends at the first non-letter: a space separates it from a following letter
  const put = (tpl, c) => tpl.replace(/#(?=[a-zA-Z])/g, '\\' + c + ' ').replace(/#/g, '\\' + c);
  function genBuild(id, U){
    if (U.build) return U.build;
    const g = U.gen, out = [];
    U.cmds.forEach((c, i) => {
      const own = (g.only || {})[c] || (g.wide || {})[c];
      const [tpl, say, uses] = own || g.ctx[i % g.ctx.length];
      out.push({src: put(tpl, c), say: say.replace('%', words(c)), cmd: c, ...(uses ? {uses} : {})});
      // a second context for the same command, different from the first
      if (!own && g.ctx.length > 1){ const [t2, s2, u2] = g.ctx[(i + 1) % g.ctx.length]; out.push({src: put(t2, c), say: s2.replace('%', words(c)), cmd: c, ...(u2 ? {uses: u2} : {})}) }
    });
    return out;
  }
  for (const [id, U] of Object.entries(UNITS)){
    U.build = genBuild(id, U);
    U.skills = ['u:' + id];
    U.family = id;
    if (!U.roles) U.roles = {};
  }

  /* ---------------------------------------------------------------- lessons, in curriculum order
   * Each lesson teaches one to three units of one stage. anchor: an authored anchor where the corpus has too few. */
  const LESSONS = [
    {id: 'frac-root-pow', stage: 1, units: ['frac', 'sqrt', 'sup']},
    {id: 'sub', stage: 1, units: ['sub']},
    {id: 'greek', stage: 1, units: ['greek'], anchor: '\\alpha^2+\\beta^2=\\gamma^2'},
    {id: 'ops-rel', stage: 1, units: ['ops', 'rel'], anchor: 'a\\cdot b\\leq\\frac{a^2+b^2}{2}'},
    {id: 'subsup', stage: 2, units: ['subsup']},
    {id: 'greekcap', stage: 2, units: ['greekcap'], anchor: '\\Phi(x)=\\varepsilon\\,\\Gamma(x)'},
    {id: 'sum', stage: 2, units: ['sum']},
    {id: 'int', stage: 2, units: ['int'], anchor: '\\int_0^1 x^2\\,dx=\\frac{1}{3}'},
    {id: 'root', stage: 2, units: ['root']},
    {id: 'binom', stage: 2, units: ['binom'], anchor: '\\binom{n}{k}=\\frac{n!}{k!(n-k)!}'},
    {id: 'delim', stage: 2, units: ['delim'], anchor: '\\|x\\|=\\sqrt{\\langle x,x\\rangle}'},
    {id: 'named', stage: 2, units: ['named'], anchor: '\\sin^2 x+\\cos^2 x=1'},
    {id: 'arrow', stage: 3, units: ['arrow'], anchor: 'f\\colon A\\to B,\\ x\\mapsto x^2'},
    {id: 'accent', stage: 3, units: ['accent'], anchor: '\\hat{\\theta}=\\bar{x}+\\vec{v}'},
    {id: 'font', stage: 3, units: ['font'], anchor: 'f\\colon\\mathbb{R}^n\\to\\mathbb{R}'},
    {id: 'sets', stage: 3, units: ['sets'], anchor: 'A\\cap B=\\{x\\mid x\\in A, x\\in B\\}'},
    {id: 'logic', stage: 3, units: ['logic'], anchor: '\\forall x\\in A\\,\\exists y\\in A: x<y'},
    {id: 'lr', stage: 3, units: ['lr'], anchor: '\\left(\\frac{a}{b}\\right)^2'},
    {id: 'lim', stage: 3, units: ['lim'], anchor: '\\lim_{n\\to\\infty}\\left(1+\\frac{1}{n}\\right)^n=e'},
    {id: 'text', stage: 3, units: ['text'], anchor: 'f(x)=0\\text{ for all }x\\in A'},
    {id: 'space-dots', stage: 3, units: ['space', 'dots'], anchor: 'x_1+\\cdots+x_n,\\quad n\\ge 1'},
    {id: 'nest', stage: 4, units: ['nest']},
    {id: 'matrix', stage: 4, units: ['matrix'], anchor: 'A=\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}'},
    {id: 'cases', stage: 4, units: ['cases'], anchor: '|x|=\\begin{cases}x&x\\ge 0\\\\-x&x<0\\end{cases}'},
    {id: 'align', stage: 4, units: ['align'], anchor: '\\begin{aligned}(a+b)^2&=(a+b)(a+b)\\\\&=a^2+2ab+b^2\\end{aligned}'},
    {id: 'brace', stage: 4, units: ['brace'], anchor: '\\underbrace{1+1+\\cdots+1}_{n}=n'},
    {id: 'cfrac', stage: 4, units: ['cfrac'], anchor: '\\sqrt{2}=1+\\cfrac{1}{2+\\cfrac{1}{2+\\cdots}}'},
    {id: 'xarrow', stage: 4, units: ['xarrow'], anchor: '0\\to A\\xrightarrow{f}B\\xrightarrow{g}C\\to 0'},
    {id: 'opname', stage: 4, units: ['opname', 'substack'], anchor: '\\sum_{\\substack{i\\le n\\\\i\\text{ odd}}}\\operatorname{sgn}(i)'},
    {id: 'style', stage: 4, units: ['style'], anchor: '\\textstyle\\sum\\limits_{i=1}^{n} i=\\frac{n(n+1)}{2}'},
    {id: 'array', stage: 4, units: ['array'], anchor: '\\left[\\begin{array}{cc|c}1&2&3\\\\4&5&6\\end{array}\\right]'},
    {id: 'bigop', stage: 5, units: ['bigop'], anchor: '\\bigcup_{i=1}^{\\infty}A_i'},
    {id: 'rel2', stage: 5, units: ['rel2'], anchor: 'f(n)\\lesssim g(n)\\ll h(n)'},
    {id: 'binop', stage: 5, units: ['binop'], anchor: 'V\\otimes W\\cong W\\otimes V'},
    {id: 'misc', stage: 5, units: ['misc'], anchor: '\\nabla f=\\left(\\frac{\\partial f}{\\partial x},\\frac{\\partial f}{\\partial y}\\right)'},
    {id: 'neg', stage: 6, units: ['neg'], anchor: 'A\\nsubseteq B\\implies A\\neq B'},
    {id: 'arrow2', stage: 6, units: ['arrow2'], anchor: 'A+B\\rightleftharpoons C'},
    {id: 'rare', stage: 6, units: ['rare'], anchor: '|\\mathbb{R}|=2^{\\aleph_0}'},
    {id: 'boxes', stage: 6, units: ['boxes'], anchor: '\\boxed{E=mc^2}'},
    {id: 'histor', stage: 6, units: ['histor'], anchor: '{a+b\\over c}+{n\\choose k}'},
    {id: 'cd', stage: 6, units: ['cd'], anchor: '\\begin{CD}A@>f>>B\\\\@VgVV@VVhV\\\\C@>>k>D\\end{CD}'}
  ];
  /* research lessons (stage 5): no new unit; whole unseen corpus expressions of a field, using only what the learner
   * has met. Shown in the map as "research expressions"; they give transfer evidence on every unit they use. */
  const RESEARCH = [
    {id: 'res-analysis', title: 'Research expressions: analysis', fields: /math\.(CA|FA|AP|CV|DS|NA|SP)/},
    {id: 'res-probability', title: 'Research expressions: probability and statistics', fields: /math\.(PR|ST)|stat\./},
    {id: 'res-algebra', title: 'Research expressions: algebra and number theory', fields: /math\.(AG|AC|GR|NT|RA|RT|QA|CT|KT)/},
    {id: 'res-geometry', title: 'Research expressions: geometry and topology', fields: /math\.(DG|GT|AT|GN|MG|SG)/},
    {id: 'res-physics', title: 'Research expressions: physics', fields: /physics|hep|gr-qc|quant-ph|cond-mat|math-ph|nucl|astro/},
    {id: 'res-cs', title: 'Research expressions: computer science and logic', fields: /cs\.|math\.(LO|CO|OC|IT)/}
  ];

  // command -> unit (for detecting units in expressions and for the reference). Units of lesson.js are added by it.
  const CMD_UNIT = {};
  for (const [id, U] of Object.entries(UNITS)) for (const c of U.cmds) if (!CMD_UNIT[c]) CMD_UNIT[c] = id;

  const api = {VERSION, STAGES, UNITS, CORE, LESSONS, RESEARCH, CMD_UNIT, W, words};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Cur = api;
})(typeof window !== 'undefined' ? window : globalThis);
