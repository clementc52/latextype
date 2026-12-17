// MathJax engine for equivalence checking (pinned @mathjax/src 4.1.3, @mathjax/mathjax-newcm-font 4.1.3).
// TeX -> presentation MathML and SVG. Same code in Node (offline preprocessing, server verification) and in the
// browser worker (bundled by build_worker.js). Resource limits: macro expansion 300, buffer 5 KB, input 1500 chars.
const {mathjax} = require('@mathjax/src/cjs/mathjax.js');
const {TeX} = require('@mathjax/src/cjs/input/tex.js');
const {SVG} = require('@mathjax/src/cjs/output/svg.js');
const {liteAdaptor} = require('@mathjax/src/cjs/adaptors/liteAdaptor.js');
const {RegisterHTMLHandler} = require('@mathjax/src/cjs/handlers/html.js');
const {SerializedMmlVisitor} = require('@mathjax/src/cjs/core/MmlTree/SerializedMmlVisitor.js');
const {STATE} = require('@mathjax/src/cjs/core/MathItem.js');
require('@mathjax/src/cjs/input/tex/base/BaseConfiguration.js');
require('@mathjax/src/cjs/input/tex/ams/AmsConfiguration.js');
require('@mathjax/src/cjs/input/tex/boldsymbol/BoldsymbolConfiguration.js');
require('@mathjax/src/cjs/input/tex/mathtools/MathtoolsConfiguration.js');
require('@mathjax/src/cjs/input/tex/textmacros/TextMacrosConfiguration.js');
require('@mathjax/src/cjs/input/tex/cancel/CancelConfiguration.js');
require('@mathjax/src/cjs/input/tex/upgreek/UpgreekConfiguration.js');
require('@mathjax/src/cjs/input/tex/braket/BraketConfiguration.js');
require('@mathjax/src/cjs/input/tex/gensymb/GensymbConfiguration.js');
require('@mathjax/src/cjs/input/tex/cases/CasesConfiguration.js');
require('@mathjax/src/cjs/input/tex/centernot/CenternotConfiguration.js');
require('@mathjax/src/cjs/input/tex/textcomp/TextcompConfiguration.js');
require('@mathjax/src/cjs/input/tex/configmacros/ConfigMacrosConfiguration.js');
require('@mathjax/src/cjs/input/tex/unicode/UnicodeConfiguration.js');
const {MathJaxNewcmFont} = require('@mathjax/mathjax-newcm-font/cjs/svg.js');
const PACKAGES = ['base', 'ams', 'boldsymbol', 'mathtools', 'textmacros', 'cancel', 'upgreek', 'braket', 'gensymb', 'cases', 'centernot', 'textcomp', 'configmacros', 'unicode'];
// KaTeX built-ins that MathJax lacks, defined exactly as KaTeX defines them
const MACROS = {bm: ['\\boldsymbol{#1}', 1], R: '\\mathbb{R}', N: '\\mathbb{N}', Z: '\\mathbb{Z}', Q: '\\mathbb{Q}', C: '\\mathbb{C}', Reals: '\\mathbb{R}', reals: '\\mathbb{R}', natnums: '\\mathbb{N}', cnums: '\\mathbb{C}', Complex: '\\mathbb{C}', dag: '\\dagger', ddag: '\\ddagger', bold: ['\\mathbf{#1}', 1], emph: ['\\textit{#1}', 1], enskip: '\\hskip 0.5em', pounds: '\\unicode{xA3}', llbracket: '\\mathopen{\\unicode{x27E6}}', rrbracket: '\\mathclose{\\unicode{x27E7}}',
  colonequals: '\\coloneqq', equalscolon: '\\eqqcolon', P: '\\unicode{xB6}', S: '\\unicode{xA7}',
  sh: '\\operatorname{sh}', ch: '\\operatorname{ch}', th: '\\operatorname{th}', cth: '\\operatorname{cth}', tg: '\\operatorname{tg}', ctg: '\\operatorname{ctg}', cotg: '\\operatorname{cotg}', cosec: '\\operatorname{cosec}', arctg: '\\operatorname{arctg}', arcctg: '\\operatorname{arcctg}'};
let doc = null, adaptor = null; const vis = new SerializedMmlVisitor();
function init(asyncLoad){
  if (doc) return; if (asyncLoad) mathjax.asyncLoad = asyncLoad;
  adaptor = liteAdaptor(); RegisterHTMLHandler(adaptor);
  const tex = new TeX({packages: PACKAGES, macros: MACROS, maxMacros: 300, maxBuffer: 5 * 1024, formatError: (jax, err) => { throw err }});
  doc = mathjax.document('', {InputJax: tex, OutputJax: new SVG({fontCache: 'none', fontData: MathJaxNewcmFont})});
}
function mml(s){ init(); return vis.visitTree(doc.convert(s, {display: true, end: STATE.CONVERT})) }
async function svg(s){ init(); const n = await mathjax.handleRetriesFor(() => doc.convert(s, {display: true})); return adaptor.outerHTML(n) }
module.exports = {init, mml, svg, MathJaxNewcmFont, VERSION: '@mathjax/src 4.1.3 + newcm 4.1.3', PACKAGES};
