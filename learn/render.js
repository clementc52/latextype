/* \LaTeX\text{type} — rendering providers (render-1).
 *
 * One interface for every renderer the learning tracks use:
 *   provider = {id, version, capabilities(), initialize(ctx), render(request) -> Promise<RenderResult>, cancel(id), dispose()}
 *   request  = {id?, source, documentMode: 'fragment' | 'picture' | 'document', engine?, packages?: {name: options},
 *               libraries?: [..], virtualFiles?: {name: text}, outputFormat: 'html' | 'svg' | 'pdf', limits?: {ms, chars}}
 *   result   = {status, output, diagnostics: [{severity, message, line?, context?}], sourceMap, metadata, timing: {ms, queued},
 *               engineVersion, cached}
 * Statuses: success · incomplete (unfinished source, not compiled) · invalid (the engine rejected it) · unsupported
 * (a package, library or feature this runtime does not offer) · timeout · cancelled · resource-limit ·
 * infrastructure-error. Only success, incomplete and invalid describe the learner's source; the others never count
 * as a wrong answer (learn/validate.js turns them into "indeterminate" or "infrastructure").
 *
 * Providers here:
 *   katex  the existing maths path (KaTeX in the page). Ordinary maths never goes through a TeX engine.
 *   tikz   TeX + TikZ compiled to WebAssembly (vendor/tikzjax, see its NOTICE.md) in a sandboxed web worker,
 *          loaded only when a TikZ lesson opens (about 6 MB, cached by the browser after the first visit).
 * Orchestration (Preview): request ids that only grow, debounce, superseded requests dropped, stale results ignored,
 * the last good output kept, a bounded cache, a time limit that terminates and recreates the worker, and the worker
 * released after a quiet period. Generated SVG is sanitized before it reaches the page.
 */
(function (root) {
  'use strict';
  const VERSION = 'render-1';
  const providers = new Map();
  const register = p => { providers.set(p.id, p); return p };
  const get = id => providers.get(id);
  const now = () => (root.performance && performance.now) ? performance.now() : Date.now();

  // ---------------------------------------------------------------- bounded LRU cache (key includes engine and packages)
  function lru(max){
    const m = new Map();
    return {get(k){ if (!m.has(k)) return undefined; const v = m.get(k); m.delete(k); m.set(k, v); return v },
      set(k, v){ m.delete(k); m.set(k, v); while (m.size > max) m.delete(m.keys().next().value) }, clear(){ m.clear() }, get size(){ return m.size }};
  }
  const keyOf = (p, req) => JSON.stringify([p.id, p.version, req.documentMode || '', req.engine || '', req.outputFormat || '', req.packages || {}, (req.libraries || []).slice().sort(), req.virtualFiles || {}, req.source]);

  // ---------------------------------------------------------------- SVG sanitizer (allow-list)
  const EL = new Set(['svg', 'g', 'path', 'line', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'text', 'tspan', 'defs', 'clipPath', 'use',
    'linearGradient', 'radialGradient', 'stop', 'pattern', 'mask', 'title', 'desc', 'symbol', 'marker']);
  const ATTR = /^(id|class|d|x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|width|height|viewBox|points|transform|fill|fill-opacity|fill-rule|stroke|stroke-width|stroke-opacity|stroke-dasharray|stroke-dashoffset|stroke-linecap|stroke-linejoin|stroke-miterlimit|opacity|font-family|font-size|font-weight|font-style|text-anchor|dominant-baseline|clip-path|clip-rule|mask|offset|stop-color|stop-opacity|gradientUnits|gradientTransform|patternUnits|patternTransform|x-?link:href|href|version|xmlns|xmlns:xlink|preserveAspectRatio|style|dx|dy|role|aria-label|markerWidth|markerHeight|refX|refY|orient|markerUnits|fx|fy|spreadMethod|letter-spacing|word-spacing|visibility|display)$/;
  const SAFE_STYLE = s => !/(url\s*\(\s*(?!['"]?#)|expression|javascript:|@import|behavior|-moz-binding|<)/i.test(s);
  const SAFE_URL_REF = v => !/url\s*\(/i.test(v) || /^\s*url\(\s*['"]?#[A-Za-z0-9_.:-]+['"]?\s*\)\s*$/.test(v);
  function sanitizeSVG(svgText, prefix = 'r'){
    if (typeof svgText !== 'string' || svgText.length > 2e6) return null;
    let doc; try { doc = new DOMParser().parseFromString(svgText, 'image/svg+xml') } catch { return null }
    const top = doc.documentElement;
    if (!top || top.nodeName !== 'svg' || doc.getElementsByTagName('parsererror').length) return null;
    const ids = new Map(); let n = 0;
    const walk = el => {
      for (const c of [...el.childNodes]){
        if (c.nodeType === 3) continue;
        if (c.nodeType !== 1 || !EL.has(c.nodeName)){ c.remove(); continue }
        walk(c);
      }
      for (const a of [...el.attributes]){
        const nm = a.name, v = a.value;
        if (!ATTR.test(nm) || /^on/i.test(nm)){ el.removeAttribute(nm); continue }
        if ((nm === 'href' || nm === 'xlink:href') && !/^#[A-Za-z0-9_.:-]+$/.test(v)){ el.removeAttribute(nm); continue }
        if (nm === 'style' && !SAFE_STYLE(v)){ el.removeAttribute(nm); continue }
        if (/^(fill|stroke|clip-path|mask|filter|marker)/.test(nm) && !SAFE_URL_REF(v)){ el.removeAttribute(nm); continue }
        if (/javascript:|data:/i.test(v)) el.removeAttribute(nm);
      }
    };
    walk(top);
    // ids made unique on the page (pgf generates the same ids in every picture)
    for (const el of top.querySelectorAll('[id]')){ const o = el.id, nw = `${prefix}-${++n}`; ids.set(o, nw); el.id = nw }
    if (ids.size) for (const el of top.querySelectorAll('*')) for (const a of [...el.attributes]){
      let v = a.value, ch = false;
      v = v.replace(/url\(\s*(['"]?)#([^'")\s]+)\1\s*\)/g, (m, q, id) => ids.has(id) ? (ch = true, `url(#${ids.get(id)})`) : m);
      if ((a.name === 'href' || a.name === 'xlink:href') && v[0] === '#' && ids.has(v.slice(1))){ v = '#' + ids.get(v.slice(1)); ch = true }
      if (ch) el.setAttribute(a.name, v);
    }
    top.setAttribute('role', 'img');
    return new XMLSerializer().serializeToString(top);
  }

  // ---------------------------------------------------------------- TeX log -> diagnostics
  // The first "! …" error is the actionable one; its "l.N" line is mapped back to the learner's line (offset = lines
  // added before the learner's source). No line is invented when TeX gives none or it falls outside the source.
  function texDiagnostics(lines, offset, userLines){
    const out = [];
    for (let i = 0; i < lines.length; i++){
      const t = lines[i];
      if (/^! /.test(t)){
        if (/^! Emergency stop\./.test(t) && out.length) continue;
        let line = null, context = '';
        for (let j = i + 1; j < Math.min(lines.length, i + 12); j++){
          const m = /^l\.(\d+)\s?(.*)$/.exec(lines[j]);
          if (m){ const L = +m[1] - offset; if (L >= 1 && L <= userLines) line = L; context = m[2].trim().slice(-60); break }
        }
        out.push({severity: 'error', message: t.slice(2).trim(), line, context});
      } else if (/^(Package|LaTeX) .* Warning/.test(t) && out.length < 6) out.push({severity: 'warning', message: t.trim().slice(0, 200)});
    }
    // "Emergency stop" alone (no earlier error) means TeX ran out of input: the picture was not finished
    return out.slice(0, 8);
  }

  // ---------------------------------------------------------------- katex provider (existing maths path, unchanged)
  register({
    id: 'katex', version: () => (root.katex && root.katex.version) || 'katex',
    capabilities(){ return {formats: ['html'], documentMode: ['fragment'], packages: [], libraries: [], live: true} },
    async initialize(){ if (!root.katex) throw new Error('katex missing') },
    async render(req){
      const t = now();
      try { const html = root.katex.renderToString(req.source, {displayMode: true, throwOnError: true, strict: 'ignore', output: 'html'});
        return {status: 'success', output: html, diagnostics: [], sourceMap: null, metadata: {}, timing: {ms: now() - t}, engineVersion: this.version()} }
      catch (e){ return {status: 'invalid', output: null, diagnostics: [{severity: 'error', message: String(e.message || e)}], sourceMap: null, metadata: {}, timing: {ms: now() - t}, engineVersion: this.version()} }
    },
    cancel(){}, dispose(){}
  });

  // ---------------------------------------------------------------- tikz provider (WebAssembly TeX in a worker)
  const TZ = {
    id: 'tikz', engine: 'etex-tikzjax-1.0.0-beta24', base: null, w: null, ready: null, uid: 0, pend: new Map(), log: [], blocked: [],
    busy: Promise.resolve(), idleT: 0, restarts: 0, runs: 0, cold: null,
    limits: {ms: 8000, chars: 6000, out: 800000, log: 400},
    IDLE_MS: 90000
  };
  // packages and libraries this runtime is allowed to load (checked by tests/fixtures; see learn/packages.js)
  const tzProvider = register({
    id: 'tikz', version: () => TZ.engine,
    capabilities(){ const P = root.LearnPackages; return {formats: ['svg'], documentMode: ['picture'], engines: ['etex'], packages: P ? P.runtimePackages('tikz') : [], libraries: P ? P.runtimeLibraries('tikz') : [], live: true, coldMs: TZ.cold} },
    initialize(ctx = {}){
      if (TZ.ready) return TZ.ready;
      TZ.base = ctx.base || TZ.base || new URL('vendor/tikzjax/', root.location.href).href;
      if (root.document && !document.getElementById('tikz-fonts')){ const l = document.createElement('link'); l.id = 'tikz-fonts'; l.rel = 'stylesheet'; l.href = TZ.base + 'fonts.css'; document.head.appendChild(l) }
      const t0 = now();
      TZ.ready = new Promise((resolve, reject) => {
        let w; try { w = TZ.w = new Worker(TZ.base + 'worker.js') } catch (e) { return reject(e) }
        let inited = false;
        const fail = e => { if (TZ.w === w){ TZ.w = null; TZ.ready = null } for (const [, p] of TZ.pend) p.rej({infra: true, message: 'engine stopped'}); TZ.pend.clear(); if (!inited) reject(e) };
        w.onerror = e => { e.preventDefault && e.preventDefault(); fail(new Error('worker error')) };
        w.onmessage = e => {
          const d = e.data;
          if (typeof d === 'string'){ if (TZ.log.length < TZ.limits.log) TZ.log.push(d); return }
          if (d && d.blocked){ TZ.blocked.push(d.blocked); return }
          if (d && d.type === 'init'){ inited = true; call('load', TZ.base.replace(/\/$/, '')).then(() => { TZ.cold = Math.round(now() - t0); resolve(true) }, err => { fail(err); reject(new Error('engine files could not be loaded')) }); return }
          const p = d && TZ.pend.get(d.uid); if (!p) return;
          if (d.type === 'result' && d.complete){ TZ.pend.delete(d.uid); p.res(d.payload) }
          else if (d.type === 'error'){ TZ.pend.delete(d.uid); p.rej(d.error || {}) }
        };
        setTimeout(() => { if (!inited) fail(new Error('engine did not start')) }, 30000);
      });
      return TZ.ready;
    },
    // one compile at a time (TeX is single-threaded); a superseded request is dropped before it starts
    render(req){
      const job = TZ.busy.then(() => run(req), () => run(req));
      TZ.busy = job.catch(() => {});
      return job;
    },
    cancel(id){ TZ.cancelled = TZ.cancelled || new Set(); TZ.cancelled.add(id) },
    dispose(){ stop() },
    // test hooks
    _state: () => ({alive: !!TZ.w, restarts: TZ.restarts, runs: TZ.runs, cold: TZ.cold, blocked: TZ.blocked.slice(), pending: TZ.pend.size})
  });
  function call(method, ...args){ return new Promise((res, rej) => { const uid = ++TZ.uid; TZ.pend.set(uid, {res, rej}); TZ.w.postMessage({type: 'run', uid, method, args}) }) }
  function stop(){ clearTimeout(TZ.idleT); if (TZ.w){ try { TZ.w.terminate() } catch {} } TZ.w = null; TZ.ready = null; for (const [, p] of TZ.pend) p.rej({infra: true, message: 'engine stopped'}); TZ.pend.clear() }
  function idle(){ clearTimeout(TZ.idleT); TZ.idleT = setTimeout(stop, TZ.IDLE_MS) }
  const result = (status, o = {}) => ({status, output: null, diagnostics: [], sourceMap: null, metadata: {}, timing: {}, engineVersion: TZ.engine, ...o});
  async function run(req){
    const t0 = now(), P = root.LearnPackages, lim = {...TZ.limits, ...(req.limits || {})};
    if (TZ.cancelled && TZ.cancelled.delete(req.id)) return result('cancelled');
    const src = String(req.source || '');
    if (src.length > lim.chars) return result('resource-limit', {diagnostics: [{severity: 'error', message: `the source is longer than ${lim.chars} characters`}]});
    // packages and libraries: only those verified for this runtime (never "supported" because \usepackage parses)
    const libs = (req.libraries || []).filter(Boolean), pk = req.packages || {};
    const badL = P ? libs.filter(l => !P.runtimeLibraries('tikz').includes(l)) : [], badP = P ? Object.keys(pk).filter(n => !P.runtimePackages('tikz').includes(n)) : [];
    if (badL.length || badP.length) return result('unsupported', {diagnostics: [{severity: 'error', message: `not available in this runtime: ${[...badP, ...badL].join(', ')}`}]});
    if (/\\(usepackage|RequirePackage|documentclass|usetikzlibrary)\b/.test(src)) return result('unsupported', {diagnostics: [{severity: 'error', message: 'packages and libraries are chosen by the exercise here; remove \\usepackage / \\usetikzlibrary from the picture'}]});
    if (/\\begin\s*\{\s*document\s*\}/.test(src)) return result('unsupported', {diagnostics: [{severity: 'error', message: 'write only the tikzpicture here, not a whole document'}]});
    try { await tzProvider.initialize() } catch (e) { return result('infrastructure-error', {diagnostics: [{severity: 'error', message: 'the TikZ engine could not start: ' + (e.message || e)}], timing: {ms: now() - t0}}) }
    const pre = Object.entries(pk).map(([n, o]) => `\\usepackage${o ? `[${o}]` : ''}{${n}}`).join('') + (libs.length ? `\\usetikzlibrary{${libs.join(',')}}` : '');
    TZ.log = []; TZ.runs++;
    const t1 = now();
    let timer = 0, timedOut = false;
    try {
      const out = await Promise.race([
        call('texify', src, {texPackages: '{}', tikzLibraries: '', addToPreamble: pre, showConsole: 'true'}),
        new Promise((_, rej) => { timer = setTimeout(() => { timedOut = true; rej({timeout: true}) }, lim.ms) })
      ]);
      clearTimeout(timer); idle();
      const ms = now() - t1;
      if (typeof out !== 'string' || !/^<svg/.test(out.trim())) return result('invalid', {diagnostics: texDiagnostics(TZ.log, 1, src.split('\n').length), timing: {ms}, metadata: {log: TZ.log.slice(-40)}});
      if (out.length > lim.out) return result('resource-limit', {diagnostics: [{severity: 'error', message: 'the drawing is too large to show'}], timing: {ms}});
      const svg = sanitizeSVG(out, 'tz' + TZ.runs);
      if (!svg) return result('invalid', {diagnostics: [{severity: 'error', message: 'the engine produced no drawing'}], timing: {ms}});
      const empty = !/<(path|circle|rect|ellipse|line|polygon|polyline|text|use)\b/.test(svg);
      return result('success', {output: svg, timing: {ms}, metadata: {empty, warnings: texDiagnostics(TZ.log, 1, src.split('\n').length).filter(d => d.severity === 'warning')}});
    } catch (e) {
      clearTimeout(timer);
      if (timedOut){ TZ.restarts++; stop(); return result('timeout', {diagnostics: [{severity: 'error', message: `stopped after ${Math.round(lim.ms / 1000)} s: the picture never finished (a loop that does not end?)`}], timing: {ms: now() - t1}}) }
      if (e && e.infra) return result('infrastructure-error', {diagnostics: [{severity: 'error', message: e.message || 'engine stopped'}], timing: {ms: now() - t1}});
      idle();
      const d = texDiagnostics(TZ.log, 1, src.split('\n').length);
      if (d.some(x => /TeX capacity exceeded/.test(x.message))) return result('resource-limit', {diagnostics: d, timing: {ms: now() - t1}});
      return result('invalid', {diagnostics: d.length ? d : [{severity: 'error', message: 'the picture did not compile'}], timing: {ms: now() - t1}, metadata: {log: TZ.log.slice(-40)}});
    }
  }

  // ---------------------------------------------------------------- orchestration
  const cache = lru(96);
  let seq = 0;
  async function render(pid, req){
    const p = get(pid); if (!p) return {status: 'unsupported', output: null, diagnostics: [{severity: 'error', message: 'no renderer ' + pid}]};
    const k = keyOf(p, req), hit = cache.get(k);
    if (hit) return {...hit, cached: true};
    const r = await p.render({...req, id: req.id || ++seq});
    // only results that describe the source are cached (never timeouts or engine failures)
    if (r.status === 'success' || r.status === 'invalid' || r.status === 'unsupported') cache.set(k, r);
    return r;
  }
  /* A preview channel for one editor: the latest request wins. onResult(result, {stale: false, lastGood}) is called only
   * for the newest request; older results are dropped. lastGood keeps the most recent successful output. */
  function Preview(pid, opts = {}){
    const ch = {pid, seq: 0, shown: 0, lastGood: null, t: 0, delay: opts.delay == null ? 250 : opts.delay, onResult: opts.onResult || (() => {}), onBusy: opts.onBusy || (() => {})};
    ch.request = (req, immediate) => {
      const my = ++ch.seq; clearTimeout(ch.t);
      const go = async () => {
        if (my !== ch.seq) return;
        ch.onBusy(true);
        const r = await render(pid, {...req, id: 'pv' + my});
        if (my !== ch.seq) return;                  // stale: a newer request was made meanwhile
        ch.shown = my; ch.onBusy(false);
        if (r.status === 'success') ch.lastGood = r;
        ch.onResult(r, {lastGood: ch.lastGood});
      };
      if (immediate) go(); else ch.t = setTimeout(go, ch.delay);
      return my;
    };
    ch.cancel = () => { ch.seq++; clearTimeout(ch.t) };
    return ch;
  }
  const api = {VERSION, register, get, providers, render, Preview, sanitizeSVG, texDiagnostics, cacheSize: () => cache.size, clearCache: () => cache.clear(),
    _tz: TZ};
  root.LearnRender = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
