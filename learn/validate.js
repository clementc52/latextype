/* \LaTeX\text{type} — validation providers (validate-1).
 *
 * result = {status, correct, skillEvidence: [{id, ok}], diagnostics, unmetRequirements, matchedRequirements, confidence}
 * status: correct · incorrect · incomplete · unsupported · indeterminate · infrastructure
 * Only correct and incorrect are learner outcomes: the caller records learner-model evidence for those two alone.
 * An engine that failed to start, a timeout or an answer the checker cannot read is never a wrong answer.
 *
 * Providers:
 *   math-eqv   the existing notation checker (eqv/, canon.js), passed in by the page as ctx.check(input, target) ->
 *              'accept' | 'reject' | 'incomplete' | 'ambiguous'; this adapter only maps its verdict.
 *   tikz       compile (learn/render.js 'tikz') + structure (learn/tikzstruct.js) + the task's requirements:
 *              - drawing: the answer's normalized geometry must equal the target's (lines drawn in pieces count as one
 *                line; position tolerance 0.02 cm; styles compared per element). Source text is never compared.
 *              - construction: what the lesson teaches must be used (need: ['++'] for relative coordinates, ['circle'],
 *                ['\\filldraw'] …) and what it replaces may be forbidden. A drawing that is right without the construction
 *                is reported as such: right picture, but it does not show the skill, so no evidence for it.
 */
(function (root) {
  'use strict';
  const VERSION = 'validate-1';
  const providers = new Map();
  const register = p => { providers.set(p.id, p); return p };
  const R = (status, o = {}) => ({status, correct: status === 'correct', skillEvidence: [], diagnostics: [], unmetRequirements: [], matchedRequirements: [], confidence: status === 'correct' || status === 'incorrect' ? 1 : 0, ...o});
  const determinate = r => r.status === 'correct' || r.status === 'incorrect';

  register({
    id: 'math-eqv',
    async validate(task, input, ctx){
      const v = await ctx.check(input, task.target);
      if (v === 'accept') return R('correct');
      if (v === 'reject') return R('incorrect');
      if (v === 'incomplete') return R('incomplete');
      return R('indeterminate', {diagnostics: [{severity: 'info', message: 'this way of writing it could not be confirmed'}]});
    }
  });

  // names of constructions as the learner reads them
  const NEED_NAME = {'++': 'relative coordinates (++)', '--': 'straight lines (--)', circle: 'circle', ellipse: 'ellipse', rectangle: 'rectangle', grid: 'grid', cycle: '-- cycle', node: 'node',
    '\\draw': '\\draw', '\\fill': '\\fill', '\\filldraw': '\\filldraw', '\\node': '\\node', '-|': '-|', '|-': '|-'};
  register({
    id: 'tikz',
    async validate(task, input, ctx = {}){
      const TS = root.TikzStruct, LR = root.LearnRender;
      const src = String(input || '');
      if (!src.trim()) return R('incomplete', {diagnostics: [{severity: 'info', message: 'nothing written yet'}]});
      const P = TS.parse(src);
      if (P.incomplete || !P.ok) return R('incomplete', {diagnostics: P.errors.map(e => ({severity: 'error', message: e.msg, at: e.s}))});
      // 1. it must compile in the real engine (a drawing the engine rejects is wrong; an engine failure is not)
      const r = ctx.render ? await ctx.render(src, task) : await LR.render('tikz', {source: src, documentMode: 'picture', libraries: task.libraries || [], outputFormat: 'svg'});
      if (r.status === 'infrastructure-error' || r.status === 'timeout' && !ctx.timeoutIsLearner || r.status === 'cancelled') return R('infrastructure', {diagnostics: r.diagnostics, render: r});
      if (r.status === 'unsupported') return R('unsupported', {diagnostics: r.diagnostics, render: r});
      if (r.status === 'resource-limit' || r.status === 'timeout') return R('incorrect', {diagnostics: r.diagnostics, render: r, unmetRequirements: [{kind: 'compile', what: 'the picture must finish compiling'}]});
      if (r.status !== 'success') return R('incorrect', {diagnostics: r.diagnostics, render: r, unmetRequirements: [{kind: 'compile', what: 'the picture must compile'}]});
      // 2. constructs this checker cannot read: no verdict (never a guess)
      if (P.unknown.length) return R('indeterminate', {render: r, diagnostics: [{severity: 'info', message: `this exercise cannot check ${[...new Set(P.unknown.map(u => u.what))].slice(0, 3).join(', ')}: use the commands from this lesson`}]});
      // 3. the drawing
      const T = task.geometry || TS.geometry(TS.parse(task.target)), A = TS.geometry(P);
      if (A.unknown) return R('indeterminate', {render: r, diagnostics: [{severity: 'info', message: 'some coordinates could not be read (named or computed points)'}]});
      const cmp = TS.compare(T, A);
      const unmet = [...cmp.missing.map(m => ({kind: 'missing', what: m.what})), ...cmp.extra.map(m => ({kind: 'extra', what: m.what})), ...cmp.style.map(m => ({kind: 'style', what: m.what, want: m.want}))];
      const drawingOk = !unmet.length;
      // 4. the construction the task is about
      const has = k => Array.isArray(k) ? k.some(x => P.used.has(x)) : P.used.has(k), nm = k => Array.isArray(k) ? k.map(x => NEED_NAME[x] || x).join(' or ') : (NEED_NAME[k] || k);
      const need = (task.need || []).filter(k => !has(k)), forbid = (task.forbid || []).filter(k => has(k));
      const reqUnmet = [...need.map(k => ({kind: 'construction', what: `use ${nm(k)}`})), ...forbid.map(k => ({kind: 'construction', what: `this exercise is about doing it without ${nm(k)}`}))];
      const matched = [{kind: 'compile', what: 'compiles'}, ...(drawingOk ? [{kind: 'drawing', what: 'the drawing matches'}] : []), ...(task.need || []).filter(k => has(k)).map(k => ({kind: 'construction', what: nm(k)}))];
      const ok = drawingOk && !reqUnmet.length;
      return R(ok ? 'correct' : 'incorrect', {render: r, unmetRequirements: [...unmet, ...reqUnmet], matchedRequirements: matched, drawingOk, constructionOk: !reqUnmet.length,
        skillEvidence: (task.skills || []).map(id => ({id, ok}))});
    }
  });
  const api = {VERSION, register, get: id => providers.get(id), providers, determinate, validate: (id, task, input, ctx) => providers.get(id).validate(task, input, ctx)};
  root.LearnValidate = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
