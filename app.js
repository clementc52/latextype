/* \LaTeX\text{type} — game logic. Pure browser JS, no build step. Sections:
 * config · storage · data + seeded sequences · LaTeX helpers + answer matching · hints (source map + information
 * penalties) · scoring · adaptive (IRT) · round flow · results + sharing · multiplayer (room capability) · boot.
 * Every tunable weight lives in CONFIG so it can be recalibrated from gameplay data later. */
{
'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const APP = '\\LaTeX\\text{type}';
const APP_URL = window.claude && !window.claude.standalone ? 'https://claude.ai/artifact/Ex46AyK8RBBQiokUdNdVFs' : location.origin + location.pathname;   // standalone builds link to themselves

// ---------------------------------------------------------------- config
const CONFIG = {
  score: {base0: 0, baseK: 4, read: 1.5, dDiv: 400, speedMin: .4, speedMax: 2, accExp: 2, hintExp: 1.5, streakStep: .01, streakCap: 20, skipFrac: .2, pasteJump: 12},
  survival: {lives: 3, d0: 12, dStep: 4, dMax: 96, band: 5, read: 2.5, allow0: 3.2, allowStep: .075, allowMin: 1.35, gap: 900},
  irt:   {scale: 14, target: .8, explore: .12, noise: .03, vMin: .05, vMax: 4, prior: {th: 0, v: 2.25},
          surgeAfter: 3, surgeV: .6, surgeY: .85, surgeStep: .35, surgeCap: 1.2, slumpY: .3, slumpStep: .2, sdPenalty: .3, windowD: 4, recentPapers: 30, thMin: -5, thMax: 5.5},
  mp:    {countdown: 3000, inviteMin: 15, hostGone: 5000, idle: 20000, rate: {n: 6, perMs: 10 * 60e3}, hb: 2500, capDefault: 8, perOpp7: 6, contestTimes: [300, 600, 1200], timedTimes: [60, 120, 300], perOpp: 3, maxE: .95, grace: 30000, escrowMs: 20 * 60e3},
  compete: {times: [30, 60, 120, 300]},
  rated: {perDay: 5, shards: 6, minSeq: 20},
  corpus: {conservativeOnly: false}
};

// ---------------------------------------------------------------- storage (same key as before; old settings migrate)
let store = {}; try { store = JSON.parse(localStorage.getItem('texterm') || '{}') } catch {}
const save = () => { try { localStorage.setItem('texterm', JSON.stringify(store)) } catch {} };
const old = store.cfg2 || {};
const cfg = Object.assign({mode: old.mode === 'copy' ? 'learn' : 'practice', diff: /^(any|easy|medium|hard|brutal)$/.test(old.len) ? old.len : 'any', n: old.n || '10', time: '60', scan: false, field: 'all', sfmt: 'standard'}, store.cfg3 || {});
/* v9: copy mode is retired (learn shows the source and covers its purpose). Stored settings that chose copy move to
 * learn; copy-mode records are archived as they were, never merged into typed (blind) records. */
function migrateV9(){
  if (store.v9) return;
  const A = store.archive = store.archive || {};
  A.note = 'copy mode records archived at v9 (2026-12): never compared with typed records';
  if (store.irt?.copy){ A.irtCopy = store.irt.copy; if (!store.irt.learn) store.irt.learn = {...store.irt.copy, ys: [...(store.irt.copy.ys || [])], seededFrom: 'copy'}; delete store.irt.copy }
  for (const k of Object.keys(store.pb3 || {})) if (/ · copy · /.test(k) || /^copy · /.test(k)){ (A.pb3Copy = A.pb3Copy || {})[k] = store.pb3[k]; delete store.pb3[k] }
  if (store.mast && !store.mastV1){ store.mastV1 = store.mast }                   // mastery as learn+copy recorded it (mast-1)
  store.v9 = {at: Date.now()};
}
if (cfg.mode === 'copy') cfg.mode = 'learn';
store.pb2 = store.pb2 || {};           // v5/v6 points scale (score-1), kept read-only
store.pb3 = store.pb3 || {};           // v7 points scale; each entry carries its scoring version (v) and only the current one counts
const pbOf = k => { const x = store.pb3[k]; return x && x.v === SCORING_VERSION ? x : null };
store.obs = store.obs || [];           // per-expression observations for calibration (bounded, this browser only)
store.rel = store.rel || {incidents: [], completions: 0, until: 0};
store.surv = store.surv || {runs: 0, cleared: 0, best: null, top: []};
store.mast = store.mast || {};
store.irt = store.irt || {};
store.cmd = store.cmd || {};
migrateV9();
const ss = { get(k){ try { return JSON.parse(sessionStorage.getItem(k)) } catch { return null } }, set(k, v){ try { sessionStorage.setItem(k, JSON.stringify(v)) } catch {} }, del(k){ try { sessionStorage.removeItem(k) } catch {} } };

// ---------------------------------------------------------------- data
let man = null; const shardCache = new Map();
function loadShard(i){
  // rows-2: [latex, paper, T, kind, canonical hash, stable id, quarantine]; papers [id, title, authors, category, licence class].
  // quarantine (eqv-1, offline): KaTeX and MathJax disagree about the target, so it never enters rated or ranked play.
  // Anything on the manifest's takedown list never leaves this function.
  const td = man.takedown || {papers: [], sids: []}, tdP = new Set(td.papers || []), tdS = new Set(td.sids || []);
  if (!shardCache.has(i)) shardCache.set(i, fetch('data/s' + String(i).padStart(3, '0') + '.json').then(r => r.json()).then(d => d.e.map(([e, p, T, k, h, sid, q], j) => ({e, p: d.p[p], T, k, h: h ?? null, sid: sid || null, q: q === 1 || (man.eqv ? false : null), id: i * 100000 + j, lic: k === 5 ? 'cc0-meta' : (d.p[p][4] || 'unk')})).filter(x => !tdP.has(x.p[0]) && !(x.sid && tdS.has(x.sid)))));
  return shardCache.get(i);
}
// research field (practice and learn only) and licence preference (solo modes only; multiplayer always uses the
// whole bank so that every player draws the same sequence)
// a field is a group of arXiv categories (paper[3]); a topic (standalone build) is a tag on the paper (paper[5]),
// found from its title and abstract. Both are offered in the same picker; topics are listed after the fields.
const FIELD_RE = () => { const M = (man.fieldMap || []).map(([n, r]) => [n, new RegExp(r)]), f = M.find(([n]) => n === cfg.field);
  if (f) return {test: p => f[1].test(p[3] || '')};
  const t = (man.topicMap || []).find(([n]) => 'topic:' + n === cfg.field); if (t){ const r = new RegExp(t[1]); return {test: p => r.test(p[5] || '')} }
  return cfg.field === 'other' ? {test: p => !M.some(([, r]) => r.test(p[3] || ''))} : null };   // 'other' = no listed field
let fieldRe = null;
const soloFilter = () => cfg.mode !== 'multi';
function allowed(x){
  // deployment switch (v9): a conservative build serves only openly licensed expressions in EVERY mode (rooms, rated
  // runs and contests included), so every page of that build still draws the same sequences. Off in this artifact.
  if (CONFIG.corpus.conservativeOnly && man.conservativeSet && !man.conservativeSet.includes(x.lic)) return false;
  if (!soloFilter()) return true;
  if (store.cons && man.conservativeSet && !man.conservativeSet.includes(x.lic)) return false;
  if (casualMode() && fieldRe && !fieldRe.test(x.p)) return false;
  return true;
}
const LIC_TEXT = {'cc0-meta': 'abstract text, arXiv metadata (CC0)', cc0: 'CC0', pd: 'public domain', by: 'CC BY', 'by-sa': 'CC BY-SA', 'by-nc': 'CC BY-NC', 'by-nc-sa': 'CC BY-NC-SA', 'by-nc-nd': 'CC BY-NC-ND', 'by-nd': 'CC BY-ND', nonex: 'arXiv non-exclusive licence; short quotation', unk: 'no licence recorded; short quotation'};
function rng(seed){ let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
const newSeed = () => (Math.random() * 2 ** 32) >>> 0;
// Seeded sequence: everyone with the same seed + difficulty gets the same equations in the same order
// (challenge links, multiplayer). Shards load in a seeded order and items are drawn with the seeded RNG.
function seqGen(seed, diffName){
  const r = rng(seed); const order = [...Array(man.shards).keys()];
  for (let i = order.length - 1; i > 0; i--){ const j = r() * (i + 1) | 0; [order[i], order[j]] = [order[j], order[i]] }
  let cand = [], si = 0;
  const comp = competitive();
  const ok = x => (diffName === 'any' || tier(diff(x.T)) === diffName) && !(comp && (x.h === '' || x.q)) && allowed(x);   // unsupported or quarantined notation stays out of competition
  return async function next(){
    while (!cand.length && si < order.length) cand = (await loadShard(order[si++])).filter(ok);
    if (!cand.length) return null;
    const j = r() * cand.length | 0; const x = cand[j]; cand[j] = cand[cand.length - 1]; cand.pop(); return x;
  };
}
// Random pool for adaptive play
let pool = [], poolOrder = [], poolLoading = null;
function poolMore(){
  if (!poolOrder.length) return Promise.resolve();
  if (!poolLoading) poolLoading = loadShard(poolOrder.pop()).then(a => { pool.push(...a.filter(allowed)) }).finally(() => poolLoading = null);
  return poolLoading;
}

// ---------------------------------------------------------------- LaTeX helpers
function norm(s){ // drop spaces that LaTeX ignores; keep the ones that end a control word before a letter
  let o = '', i = 0;
  while (i < s.length){
    const c = s[i];
    if (c === '\\'){ const m = /^\\([a-zA-Z]+|[\s\S])?/.exec(s.slice(i)); o += m[0]; i += m[0].length;
      if (/^\\(text[a-z]*|mbox|hbox)$/.test(m[0])){ // text-mode argument: spaces matter, copy it as written
        let j = i; while (s[j] === ' ') j++;
        if (s[j] === '{'){ let d = 0, k = j; do { if (s[k] === '\\') k++; else if (s[k] === '{') d++; else if (s[k] === '}') d--; k++ } while (d > 0 && k < s.length);
          o += s.slice(j, k).replace(/\s+/g, ' '); i = k }
      }
      continue }
    if (/\s/.test(c)){ while (i < s.length && /\s/.test(s[i])) i++;
      if ((/\\[a-zA-Z]+$/.test(o) && /[a-zA-Z]/.test(s[i] || '')) || (/\\\\$/.test(o) && s[i] === '[')) o += ' '; continue }
    o += c; i++;
  }
  return o;
}
const tokRe = /\\[a-zA-Z]+ ?|\\.|[\s\S]/g;
const toks = s => s.match(tokRe) || [];
const KOPT = {displayMode: true, throwOnError: false, strict: 'ignore'};
const TRUST = {...KOPT, throwOnError: true, trust: c => c.command === '\\htmlData'};
const kx = (s, el) => { try { katex.render(s, el, KOPT) } catch { el.textContent = s } };
const kh = s => { try { return katex.renderToString(s, {displayMode: true, throwOnError: true, strict: 'ignore', output: 'html'}) } catch { return null } };
const kinline = s => { try { return katex.renderToString(s, {throwOnError: true, strict: 'ignore'}) } catch { return esc(s) } };
function richTitle(t){ return t.split(/(\$[^$]+\$)/).map(p => p.startsWith('$') && p.endsWith('$') && p.length > 2 ? kinline(p.slice(1, -1)) : esc(p)).join('') }
const dotsAs = s => { try { return katex.renderToString(s, {throwOnError: false}).includes('\u22ef') ? '\\cdots ' : '\\ldots ' } catch { return '\\ldots ' } };

// ---- answer matching: anything that draws the same is accepted
const ALIAS = [[/\{\s*\\(rm|bf|it|sl|sf|tt|cal)\b\s*([^{}]*)\}/g,(m,a,b)=>'\\'+({rm:'mathrm',sf:'mathrm',bf:'mathbf',it:'mathit',sl:'mathit',tt:'mathtt',cal:'mathcal'}[a])+'{'+b+'}'],[/\\(left|right|middle|[bB]igg?[lrm]?)\s*\./g,''],[/\\(textrm|textup|textnormal|text|mbox|hbox|operatorname\*?|mathrm|textsf|mathsf)\b/g,'\\mathrm'],[/\\(textbf|mathbf|boldsymbol|bm|pmb)\b/g,'\\mathbf'],[/\\(textit|mathit|emph|textsl)\b/g,'\\mathit'],[/\\(texttt|mathtt)\b/g,'\\mathtt'],[/\\(dfrac|tfrac|cfrac)\b/g,'\\frac'],[/\\(dbinom|tbinom)\b/g,'\\binom'],
 [/\\le\b/g,'\\leq'],[/\\ge\b/g,'\\geq'],[/\\(ne|neq)\b/g,'\\not='],[/\\to\b/g,'\\rightarrow'],[/\\gets\b/g,'\\leftarrow'],[/\\lbrace\b/g,'\\{'],[/\\rbrace\b/g,'\\}'],[/\\(vert|lvert|rvert|mid)\b/g,'|'],[/\\(Vert|lVert|rVert)\b|\\\|/g,'\\|'],[/\\land\b/g,'\\wedge'],[/\\lor\b/g,'\\vee'],[/\\lnot\b/g,'\\neg'],[/\\iff\b/g,'\\Longleftrightarrow'],[/\\(dots[cbo]?|ldots|cdots)\b/g,'\\dots'],[/\\(ast)\b/g,'*'],[/\\(colon)\b/g,':'],
 [/\\(displaystyle|textstyle|scriptstyle|limits|nolimits|left|right|middle|[bB]igg?[lrm]?)\b/g,''],[/\\[,;:!> ]|\\(quad|qquad|enspace|thinspace|medspace|thickspace)\b|~/g,' ']];
const canon = s => { for (const [a, b] of ALIAS) s = s.replace(a, b); return s };
function sig(el){
  const fs = parseFloat(getComputedStyle(el).fontSize), out = [];
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n, ref = null;
  while ((n = w.nextNode())){
    const txt = n.nodeValue.replace(/\s|\u200b/g, ''); if (!txt || n.parentElement.closest('.katex-mathml')) continue;
    const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect();
    const cs = getComputedStyle(n.parentElement);
    if (ref === null) ref = b.bottom;
    const f = cs.fontFamily.split(',')[0].replace(/KaTeX_|["']/g, '') + (cs.fontStyle[0]) + (+cs.fontWeight > 500 ? 'b' : '');
    for (const ch of txt) out.push({ch: ch === '\u2212' ? '-' : ch, f: f.replace(/^Main(.*)$/, (m, x) => x === 'n' ? 'rm' : 'Main' + x), y: (b.bottom - ref) / fs, h: b.height / fs});
  }
  const extra = [...el.querySelectorAll('.frac-line,.overline-line,.underline-line,.hline,svg')].map(x => x.matches('svg') ? 'svg' : x.className.split(' ')[0]).join();
  return {g: out, extra};
}
function sameSig(a, b, tol = 1){
  if (a.extra !== b.extra || a.g.length !== b.g.length) return false;
  return a.g.every((x, i) => { const y = b.g[i]; return x.ch === y.ch && x.f === y.f && Math.abs(x.y - y.y) < .12 * tol && Math.abs(x.h - y.h) < .2 * tol });
}

// ---------------------------------------------------------------- difficulty + scoring
// T = model seconds a fluent LaTeX typist needs (keystroke effort + planning time per structure). D maps T to 1-99.
const diff = T => Math.max(1, Math.min(99, Math.round(100 * (1 - Math.exp(-T / 25)))));
const tier = D => D < 25 ? 'easy' : D < 50 ? 'medium' : D < 75 ? 'hard' : 'brutal';
const KIND = ['from a proof', 'from a proof', 'from a proof', 'displayed in the paper', 'displayed in the paper', 'from the abstract', 'from the text'];
const credit = I => (1 - Math.min(1, Math.max(0, I))) ** CONFIG.score.hintExp;
// points available scale with the effort an equation takes, so points per second stay level across difficulties
// (slightly rising), which removes the incentive to skip hard equations to fish for easy ones in timed play.
// score-3: base covers the model time plus a fixed reading allowance, and difficulty adds at most 25%, so points per
// second rise only slightly with difficulty (simulated: typical player +19% easy → brutal; score-2 was +117%)
const baseOf = (D, T) => Math.round(CONFIG.score.base0 + CONFIG.score.baseK * (T + CONFIG.score.read) * (1 + D / CONFIG.score.dDiv));
function points(D, T, ms, acc, info, str){
  const S = CONFIG.score, base = baseOf(D, T);
  const speed = Math.min(S.speedMax, Math.max(S.speedMin, Math.sqrt((T + S.read) * 1000 / Math.max(ms, 300))));
  const core = base * speed * Math.max(0, acc) ** S.accExp * credit(info);          // rating uses this: no streak in it
  return {pts: Math.round(core * (1 + S.streakStep * Math.min(str, S.streakCap))), core, base, speed};
}

// ---------------------------------------------------------------- adaptive difficulty (IRT-inspired: a 1-parameter logistic
// model with Laplace updates; item difficulty comes from the typing-time model, not from calibrated response data)
const sigm = x => 1 / (1 + Math.exp(-x)), logit = p => Math.log(p / (1 - p));
const bOf = D => (D - 50) / CONFIG.irt.scale;
const irtState = m => store.irt[m] || (store.irt[m] = {...CONFIG.irt.prior, n: 0, ys: []});
const levelOf = s => Math.max(1, Math.min(99, Math.round(50 + CONFIG.irt.scale * (s.th - logit(CONFIG.irt.target)))));
// graded "independent fluent success": hints, mistakes and slowness all pull it below 1; a skip is 0
const outcome = (solved, info, acc, ms, T) => solved ? credit(info) * acc ** 2 * Math.min(1, 1.5 * T * 1000 / Math.max(ms, 1)) : 0;
function irtUpdate(m, D, y){
  const C = CONFIG.irt, s = irtState(m), p = sigm(s.th - bOf(D));
  const v = 1 / (1 / s.v + p * (1 - p));
  s.th += v * (y - p); s.v = Math.min(C.vMax, Math.max(C.vMin, v + C.noise)); s.n++;
  s.ys = [...s.ys.slice(-9), +y.toFixed(2)];
  const run = (() => { let k = 0; for (let i = s.ys.length - 1; i >= 0 && s.ys[i] >= C.surgeY; i--) k++; return k })();
  // surge (rapid escalation on repeated mastery) and slump (sustained struggle) act only while the estimate is still
  // uncertain: v7 audit (simulated) found that ungated they bias the level ~1.1 logits too hard and drop success to ~.58
  // against a .80 target; gated at v > .6 they keep fast early convergence with success ≈ .80–.84
  const unsure = s.v > C.surgeV;
  if (unsure && run >= C.surgeAfter) s.th += Math.min(C.surgeCap, C.surgeStep * (run - C.surgeAfter + 1));
  if (unsure && s.ys.length >= 3 && s.ys.slice(-3).every(y2 => y2 < C.slumpY)) s.th -= C.slumpStep;
  s.th = Math.max(C.thMin, Math.min(C.thMax, s.th));
  save();
}
function adaptiveTargetD(m){
  const C = CONFIG.irt, s = irtState(m);
  let b = s.th - C.sdPenalty * Math.sqrt(s.v) - logit(C.target);                                   // cautious when uncertain
  if (Math.random() < C.explore) b += .8 + Math.random() * .8;                                     // occasional stretch
  return Math.max(1, Math.min(99, 50 + C.scale * b));
}
const recentPapers = [];
function pickAdaptive(m, target){
  const want = target ?? adaptiveTargetD(m), win = target == null ? CONFIG.irt.windowD : CONFIG.survival.band; let best = null, bestDist = 1e9;
  for (let k = 0; k < 3000 && pool.length; k++){
    const i = Math.random() * pool.length | 0, x = pool[i], dd = Math.abs(diff(x.T) - want);
    if (recentPapers.includes(x.p[0])) continue;
    if (dd < win){ best = i; break }
    if (dd < bestDist){ best = i; bestDist = dd }
  }
  if (best === null) return null;
  const x = pool[best]; pool[best] = pool[pool.length - 1]; pool.pop();
  recentPapers.push(x.p[0]); if (recentPapers.length > CONFIG.irt.recentPapers) recentPapers.shift();
  return x;
}

// ---------------------------------------------------------------- mode helpers
const room = () => MP.st;                                       // current multiplayer room state (null outside)
const im = () => cfg.mode === 'learn' ? 'learn' : 'blind';                  // v9: no copy input; learn has its own editor view
const ranked = () => cfg.mode === 'compete' || cfg.mode === 'survival' || (cfg.mode === 'multi' && room()?.cfg.rules === 'ranked');
const surv = () => cfg.mode === 'survival';
const learn = () => cfg.mode === 'learn';
const diffSetting = () => surv() ? 'survival' : cfg.mode === 'multi' && room() ? room().cfg.diff : cfg.diff;
const timedMode = () => cfg.mode === 'compete' || (cfg.mode === 'multi' && (room()?.cfg.fmt === 'timed' || room()?.cfg.fmt === 'contest'));
const contestMode = () => cfg.mode === 'multi' && room()?.cfg.fmt === 'contest';
const timeLimit = () => cfg.mode === 'multi' && room() ? +room().cfg.time : +cfg.time;
const roundN = () => timedMode() || surv() ? 0 : cfg.mode === 'multi' && room() ? +room().cfg.n : +cfg.n;
const diffLabel = d => d === 'any' ? 'mixed' : d;
function classKey(){
  if (surv()) return cfg.sfmt === 'personal' ? 'survival · type · personal limits' : cfg.sfmt === 'rated' ? 'survival · type · rated' : 'survival · type · standard limits';
  return [cfg.mode === 'multi' ? 'multiplayer' : cfg.mode, 'type', diffLabel(diffSetting()),
    cfg.mode === 'compete' ? cfg.time + 's' : String(roundN() || '∞'), ranked() ? 'ranked' : 'casual', ...(casualMode() && cfg.field !== 'all' ? [cfg.field] : [])].join(' · ');
}

// ---------------------------------------------------------------- state
let cur = null, pos = 0, errAt = -1, started = 0, keys = 0, errs = 0, targetHTML = '', tSig = null, tCanonHTML = '', sigTimer = 0;
let round = null, streak = 0, lastMsg = '', nextItem = null, seed = 0;
let pasted = false, lastLen = 0, typed = 0;
const newRound = () => ({list: [], chars: 0, net: 0, entered: 0, deleted: 0, ms: 0, ok: 0, bad: 0, hints: 0, info: 0, skips: 0, solved: 0, pts: 0, core: 0, base: 0, irt0: null, seed, class: classKey(), t0: 0,
  sv: surv() ? {k: 0, miss: 0, maxD: 0, due: 0, lim: 0, fmt: cfg.sfmt} : null});

// ---------------------------------------------------------------- hints: source map + information model
let A = null, info = null, revealed = null, hintMode = false, sel = -1, mapOK = false, revealedList = [];
function setupHints(){
  revealed = new Uint8Array(cur.t.length); revealedList = []; hintMode = false; sel = -1;
  info = TexMap.infoModel(cur.t, man.rare);
  try { A = TexMap.annotate(cur.t, dotsAs) } catch { A = null }
  mapOK = false;
  if (A && A.spans.length){
    try {
      katex.render(A.src, $('gU'), TRUST);
      mapOK = sameSig(sig($('gU')), tSig);       // the clickable render must draw exactly like the plain one
    } catch { mapOK = false }
  }
  if (mapOK) katex.render(A.src, $('eq'), TRUST); else kx(cur.t, $('eq'));
}
const curInfo = () => info.info(revealed);
function infoWith(s, e){ const r = revealed.slice(); for (let i = s; i < e; i++) r[i] = 1; return info.info(r) }
function enterHintMode(){
  if (!cur || G.state !== 'ACTIVE') return;
  if (runCfg?.mode === 'survival') return note('hints are off in survival');
  if (runCfg?.hints === 'off') return note('hints are off here');
  if (runCfg?.mode === 'learn') return learnHint();
  if (!mapOK) return seqHint();
  hintMode = true; $('stage').classList.add('hm');
  $('eq').focus({preventScroll: true});
  if (sel < 0) sel = A.parent.indexOf(-1);
  showSel();
  $('msg').textContent = 'hint: point at a piece, click or ↵ to reveal · arrows move · esc returns';
}
function exitHintMode(refocus = true){
  if (!hintMode) return;
  hintMode = false; $('stage').classList.remove('hm'); $('tip').hidden = true;
  $('eq').querySelectorAll('.hl').forEach(x => x.classList.remove('hl'));
  $('msg').textContent = lastMsg; if (refocus) focusIn();
}
function nodeEl(id){ return $('eq').querySelector(`[data-h="${id}"]`) }
function showSel(revealedNow){
  $('eq').querySelectorAll('.hl').forEach(x => x.classList.remove('hl'));
  const el = nodeEl(sel); if (!el) return;
  el.classList.add('hl'); el.scrollIntoView({block: 'nearest', inline: 'nearest'});
  const [s, e] = A.spans[sel], before = curInfo(), after = infoWith(s, e);
  const isRev = after === before && revealed.slice(s, e).every(Boolean);
  const tip = $('tip');
  tip.innerHTML = isRev || revealedNow
    ? `<code>${esc(cur.t.slice(s, e))}</code><span>credit ${pct1(credit(before))}% · already revealed, no further cost</span>`
    : `<span>reveal this part</span><span>${esc(costText(before, after))}</span>`;
  tip.hidden = false;
  const sr = $('stage').getBoundingClientRect(), r = el.getBoundingClientRect();
  tip.style.left = Math.max(8, Math.min(sr.width - tip.offsetWidth - 8, r.left - sr.left + r.width / 2 - tip.offsetWidth / 2)) + 'px';
  tip.style.top = Math.max(26, r.top - sr.top - tip.offsetHeight - 8) + 'px';
}
function reveal(id){
  const [s, e] = A.spans[id], before = curInfo();
  for (let i = s; i < e; i++) revealed[i] = 1;
  const gain = curInfo() - before;
  if (gain > 1e-9){                         // repeated or already-covered reveals cost nothing
    round.hints++; revealedList.push(cur.t.slice(s, e)); streak = 0;
    nodeEl(id)?.classList.add('rv');
    markStart();
  }
  drawHintline(); showSel(true); upd();
}
function drawHintline(){
  $('hintline').innerHTML = revealedList.length ? 'revealed: ' + revealedList.map(x => `<code>${esc(x)}</code>`).join(' · ') + ` <em>· credit ${pct1(credit(curInfo()))}%</em>` : '';
}
// exact marginal cost of a reveal: credit before and after, both shown to 0.1, and their difference
// (computed from the displayed values, so the three numbers always agree)
const pct1 = c => (Math.round(c * 1000) / 10).toFixed(1).replace(/\.0$/, '');
function costText(before, after){
  const b = Math.round(credit(before) * 1000) / 10, a = Math.round(credit(after) * 1000) / 10, d = Math.round((b - a) * 10) / 10;
  return d <= 0 ? `credit ${pct1(b / 100)}% · this reveal costs nothing` : `credit ${pct1(b / 100)}% → ${pct1(a / 100)}% (−${pct1(d / 100)} points of credit)`;
}
// fallback hints (no clickable drawing, or learn recall) are two-step: the first press shows the exact cost of the next
// reveal, a second press on the same equation reveals it
let hintArm = null;
function armHint(kind, s, e){
  const before = curInfo(), after = infoWith(s, e);
  if (hintArm && hintArm.kind === kind && hintArm.attempt === cur.attempt && hintArm.s === s && hintArm.e === e){ hintArm = null; return true }
  hintArm = {kind, s, e, attempt: cur.attempt};
  $('msg').textContent = `next hint reveals ${kind === 'learn' ? 'the source of this part' : 'the next piece'} · ${costText(before, after)} · press hint again to reveal`;
  return false;
}
function seqHint(){                         // fallback when the drawing cannot be mapped: reveal the next piece in order
  const all = toks(cur.t); let p = 0, n = 0; while (p < cur.t.length && revealed[p]) p++;
  const chunk = Math.max(1, Math.ceil(all.length / 6)); let e = p;
  for (const t of cur.t.slice(p).match(tokRe) || []){ if (n++ >= chunk) break; e += t.length }
  if (e <= p) return;
  if (!armHint('seq', 0, e)) return;
  $('msg').textContent = '';
  const before = curInfo(); for (let i = 0; i < e; i++) revealed[i] = 1;
  if (curInfo() > before){ round.hints++; streak = 0; revealedList = [cur.t.slice(0, e)] }
  markStart();
  drawHintline(); upd(); focusIn();
}
function hintNav(key){
  if (!A) return;
  const sibs = A.parent.map((p, i) => [p, i]).filter(([p]) => p === A.parent[sel]).map(([, i]) => i);
  const k = sibs.indexOf(sel);
  if (key === 'ArrowRight') sel = sibs[Math.min(sibs.length - 1, k + 1)];
  else if (key === 'ArrowLeft') sel = sibs[Math.max(0, k - 1)];
  else if (key === 'ArrowUp' && A.parent[sel] >= 0) sel = A.parent[sel];
  else if (key === 'ArrowDown'){ const c = A.parent.indexOf(sel); if (c >= 0) sel = c }
  showSel();
}
$('eq').addEventListener('pointermove', e => {
  if (!hintMode) return; const el = e.target.closest('[data-h]'); if (!el || !$('eq').contains(el)) return;
  const id = +el.dataset.h; if (id !== sel){ sel = id; showSel() }
});
$('eq').addEventListener('click', e => {
  if (!hintMode) return; e.stopPropagation();
  const el = e.target.closest('[data-h]'); if (el){ sel = +el.dataset.h; reveal(sel) }
});

// ---------------------------------------------------------------- game lifecycle (fsm.js) + clocks (clock.js)
/* Every gameplay action goes through G, the game-state controller. Runs, expressions (attempts) and matches carry
 * immutable ids; timers belong to a run or an attempt and are cancelled when it ends, and late callbacks check their
 * ids before touching anything. Competitive runs (compete, survival, multiplayer races) start from an explicit start
 * action and a countdown, their settings are frozen for the whole run, and their clocks start when the expression is
 * presented. Practice and learn start immediately; their first expression is timed from the first keystroke. */
const G = GameFSM.create({initial: 'MENU'});
const SCORING_VERSION = 'score-4', CAL_VERSION = 'tmodel-1';
const CD_MS = 3000;
let matchDL = null, exprDL = null, cdDL = null, presentAt = 0, lastInputAt = 0, prepared = false, runCfg = null;
const competitiveSolo = () => cfg.mode === 'compete' || cfg.mode === 'survival';
const casualMode = () => cfg.mode === 'practice' || cfg.mode === 'learn';
const competitiveRun = () => G.inRun() && runCfg && runCfg.competitive;
const freeze = () => ({mode: cfg.mode, diff: diffSetting(), im: im(), time: timeLimit(), n: roundN(), timed: timedMode(),
  hints: hintsAllowed() ? 'on' : 'off', ranked: ranked(), competitive: competitiveSolo() || cfg.mode === 'multi', cls: classKey(),
  scoring: SCORING_VERSION, canon: window.TexCanon?.CANON.version || '', calib: CAL_VERSION, corpus: corpusId(),
  player: uname(), uid: LB.uid || null, sid: SID, field: casualMode() ? cfg.field : 'all', cons: !!store.cons && soloFilter(),
  contest: contestMode() ? {np: +room().cfg.np || 5} : null, sfmt: surv() ? cfg.sfmt : null, survModel: surv() && cfg.sfmt === 'personal' ? survModelNow() : null, rated: surv() && cfg.sfmt === 'rated'});
// personal survival limits come from the player's own completion-time model, fitted once and frozen for the whole run
function survModelNow(){ const m = Calib.fit((store.obs || []).filter(o => o.im === 'blind')); return Object.freeze({...m, version: Calib.VERSION + '/' + Calib.SURV.version}) }
const runLimit = (T, k) => runCfg?.survModel ? Calib.personalLimit(runCfg.survModel, T, k) : survLimit(T, k);
const corpusId = () => (man && (man.digest || 'count:' + man.count) + (CONFIG.corpus.conservativeOnly ? '+cons' : '')) || '';
function hintsAllowed(){ if (surv()) return false; if (cfg.mode === 'multi' && room()?.cfg.hints === 'off') return false; return true }
G.on(({to}) => { document.body.dataset.state = to; if (!G.inRun()) { stopTicker() } });

let tickCancel = null;
function startTicker(){ stopTicker(); tickCancel = G.every(100, tick, 'run') }
function stopTicker(){ if (tickCancel){ tickCancel(); tickCancel = null } }
function tick(){
  const now = Clock.now();
  if (G.state === 'COUNTDOWN'){
    const left = cdDL ? cdDL.at - now : 0;
    $('tag').textContent = 'starting in ' + Math.max(1, Math.ceil(left / 1000)); $('stage').classList.add('cd');
    if (left <= 0 && prepared) go();
    return;
  }
  if (matchDL){ setProgress(now); if (Clock.expired(matchDL, now)) return matchOver() }
  if (exprDL && G.state === 'ACTIVE'){
    const left = Clock.left(exprDL, now);
    $('num').textContent = (left / 1000).toFixed(1) + 's';
    $('prog').style.width = Math.max(0, 100 - left / exprDL.len * 100) + '%';
    $('stage').classList.toggle('late', left < 3000);
    // survival warnings scale with the expression's own limit (reduced-motion users get the red edge without shaking)
    if (round?.sv && cur){ const fr = left / exprDL.len;
      if (fr <= .3 && !cur.w30){ cur.w30 = 1; shake() }
      if (fr <= .1 && !cur.w10){ cur.w10 = 1; $('stage').classList.add('crit'); shake() } }
    if (Clock.expired(exprDL, now)){ if (!flushPending(exprDL)) timeout() }
  }
}
// an answer typed before a deadline but not yet checked (the check is debounced) is judged by its input time
function flushPending(dl){
  if (G.state !== 'ACTIVE') return false;
  clearTimeout(sigTimer);
  const v = $('inp').value;
  if (v && Clock.accepts(dl, lastInputAt) && matches(v)){ solve(lastInputAt); return true }   // the fast tiers only
  return false;
}
async function startRound(opts = {}){
  $('over').classList.remove('show'); exitHintMode(false); hideConfirm();
  if (cfg.mode === 'multi' && !MP.room) return false;
  ctClear();
  const comp = competitiveSolo() || cfg.mode === 'multi';
  if (G.inRun()) G.dispatch('abandon', {why: 'restart'});
  seed = cfg.mode === 'multi' ? room().seed : (opts.seed || pendingSeed || newSeed()); pendingSeed = 0;
  runCfg = freeze();
  const ev = opts.resume ? 'resume' : comp ? (cfg.mode === 'multi' ? 'countdown' : 'start') : 'play';
  if (opts.resume && G.state !== 'RECONNECTING') G.dispatch('reconnect');
  if (!G.dispatch(ev, {frozen: runCfg, kind: cfg.mode, matchId: cfg.mode === 'multi' ? MP.st?.match : null})) return false;
  const tok = G.token('run');
  setView(cfg.mode === 'multi' ? 'race' : 'play');
  streak = 0; $('stage').classList.remove('late', 'cdn', 'skipped', 'cd');
  round = newRound(); cur = null; matchDL = exprDL = null; prepared = false;
  // countdown: solo runs count down from now; a room counts down from the host's start time
  cdDL = comp ? (cfg.mode === 'multi' ? {at: MP.startLocal, len: CD_MS} : Clock.deadline(CD_MS)) : null;
  if (comp && !opts.resume){ $('eq').innerHTML = ''; $('cite').innerHTML = ''; $('inp').value = ''; $('pv').textContent = ''; $('hintline').innerHTML = ''; $('src').innerHTML = '' }
  startTicker(); upd(); setProgress();
  const d = runCfg.diff;
  if (runCfg.rated){
    // rated survival: the whole sequence is fixed at commit; a failure to build it before any expression is shown
    // invalidates (and refunds) the attempt
    const ok = await ratedPrepare(opts.rated, tok);
    if (!G.valid(tok)) return false;
    if (!ok){ G.dispatch('abandon', {why: 'invalidated'}); G.dispatch('configure'); showConfig(); sticky('the equation bank could not be loaded: the rated attempt was cancelled and not counted'); return false }
  }
  else if (d === 'adaptive' || d === 'survival'){ if (d === 'adaptive') round.irt0 = {...irtState(runCfg.im)}; nextItem = null; while (pool.length < 9000 && poolOrder.length){ await poolMore(); if (!G.valid(tok)) return false } }
  else nextItem = seqGen(seed, d);
  if (runCfg.contest){
    // contest: the whole problem set is drawn now from the room seed (the same for every player), then labelled A, B, …
    const items = []; for (let k = 0; k < runCfg.contest.np; k++){ const x = await nextItem(); if (!G.valid(tok)) return false; if (x) items.push(x) }
    ctSetup(items, !!opts.resume);
  }
  if (opts.skipToIndex && !runCfg.contest){ for (let i = 0; i < opts.skipToIndex; i++){ await nextItem(); if (!G.valid(tok)) return false } }
  if (!G.valid(tok)) return false;
  prepared = true;
  if (G.state === 'COUNTDOWN'){ tick(); return true }
  if (G.state === 'TRANSITIONING'){
    // a resumed timed race keeps the match clock it had (deadlines are never reset by a reconnect)
    if (opts.resume && runCfg.timed) matchDL = {start: MP.startLocal, at: MP.startLocal + runCfg.time * 1000, len: runCfg.time * 1000};
    await present();
  }
  return true;
}
function go(){
  if (!G.dispatch('go')) return;
  $('stage').classList.remove('cd');
  if (runCfg.timed) matchDL = Clock.deadline(runCfg.time * 1000, cdDL.at);   // the match clock starts when the countdown ends
  round.t0 = Date.now();
  if (runCfg.rated) ratedActive();
  present();
}
const competitive = () => cfg.mode === 'compete' || cfg.mode === 'survival' || cfg.mode === 'multi';
async function draw(){
  if (runCfg.mode === 'learn' && !runCfg.contest) return drawLearn();
  if (nextItem) return nextItem();
  if (pool.length < 4000) poolMore();
  const want = runCfg.mode === 'survival' ? survTarget(round.sv.k) : null;
  let x = pickAdaptive(runCfg.im, want);
  if (!x){ await poolMore(); x = pickAdaptive(runCfg.im, want) }
  for (let k = 0; k < 40 && x && runCfg.competitive && (!x.h || x.q); k++) x = pickAdaptive(runCfg.im, want);   // unsupported notation never enters competition
  return x;
}
// ---- survival: difficulty climbs every equation; each equation's limit is its own model time × a shrinking allowance,
// so a long draw brings a proportionally longer limit and the run is decided by skill rather than by the draw.
const survTarget = k => Math.min(CONFIG.survival.dMax, CONFIG.survival.d0 + CONFIG.survival.dStep * k);
const survAllow = k => Math.max(CONFIG.survival.allowMin, CONFIG.survival.allow0 - CONFIG.survival.allowStep * k);
const survLimit = (T, k) => CONFIG.survival.read + T * survAllow(k);
function timeout(){
  if (G.state !== 'ACTIVE') return;
  $('stage').classList.add('skipped'); $('msg').textContent = 'time · answer: ' + cur.t; offerReport();
  finish('timeout');
}
async function present(){
  if (G.state !== 'TRANSITIONING') return;
  const tok = G.token('run');
  const x = runCfg.contest ? CT.x[CT.probs[CT.cur]?.L] : await draw();
  if (!G.valid(tok) || G.state !== 'TRANSITIONING') return;
  if (!x){ $('msg').textContent = 'no more equations at this setting'; return complete() }
  G.dispatch('present');
  const t = norm(x.e);
  cur = {raw: x.e, t, p: x.p, T: x.T, D: diff(x.T), k: x.k, id: x.id, sid: x.sid || null, lic: x.lic || null, toks: cmdTokens(t), errTok: new Set(), ck: canonOf(t), attempt: G.attempt.id};
  cur.ex = x.ex || null; cur.xq = x.q; cur.EQ = eqEngine() ? EQ.prepare({src: t, xc: !!(man.eqv && x.h && x.q === false), q: x.q !== false}) : null; eqLast = null;
  if (eqW && cur.EQ) eqW.postMessage({type: 'prep', target: t});   // the worker draws the target now, so a later slow check only draws the answer
  if (cur.ck.ok && x.h && man.canon === TexCanon.CANON.version && cur.ck.hash !== x.h) console.warn('canonical hash differs from the precomputed one', x.id);
  pos = 0; errAt = -1; started = 0; keys = 0; errs = 0; pasted = false; lastLen = 0; typed = 0; KS.reset(); prevVal = ''; ES = Editor.session(); $('inp').rows = 1;
  targetHTML = kh(t) || kh(x.e);
  kx(t, $('gT')); tSig = sig($('gT'));
  $('stage').classList.remove('skipped', 'late', 'cd', 'crit', 'shk');
  setupHints();
  $('tag').textContent = tagText();
  $('eq').style.fontSize = t.length > 160 ? 'clamp(14px,2vw,22px)' : t.length > 90 ? 'clamp(16px,2.6vw,27px)' : '';
  $('eq').scrollLeft = 0; eqBar();
  if (runCfg.mode === 'learn') learnSetup(); else { $('learn').hidden = true; $('lmir').hidden = true; $('eq').classList.remove('ink', 'done'); LG.T = null; LS.stage = null; $('inp').placeholder = PH0 }
  setProgress();
  const [id, title, au, cat] = x.p;
  $('cite').innerHTML = `<span class="k">${x.ex && !x.ex.whole ? 'part of an expression ' : ''}${esc(KIND[x.k] || '')} of</span><br><a class="t" href="https://arxiv.org/abs/${esc(id)}" target="_blank" rel="noopener">${richTitle(title)}</a><br>${esc(au)} <span class="k">· arXiv:${esc(id)} · ${esc(cat || '')} · ${esc(LIC_TEXT[x.lic] || '')}</span>`;
  $('msg').textContent = lastMsg; lastMsg = '';
  if (!runCfg.contest) $('inp').value = '';
  $('pv').textContent = ''; $('hintline').innerHTML = '';
  if (runCfg.contest) ctAttach();
  if (runCfg.mode === 'learn') learnStart(); else drawSrc();
  focusIn();
  presentAt = Clock.now();
  // competitive and later expressions are timed from presentation (reading time counts); a casual round's first
  // expression and every learn expression are timed from the first keystroke
  if (runCfg.competitive || (round.list.length > 0 && runCfg.mode !== 'learn')) started = presentAt;
  if (runCfg.contest){ const sv = CT.st[cur.ct]; if (sv?.started) started = sv.started; CT.st[cur.ct] = {...(sv || {}), started} }
  if (runCfg.mode === 'survival') exprDL = Clock.deadline(runLimit(cur.T, round.sv.k) * 1000, presentAt);
  tick();
}
function shake(){ const st = $('stage'); st.classList.remove('shk'); void st.offsetWidth; st.classList.add('shk') }
const tagText = () => cur ? `${tier(cur.D)} · ${KIND[cur.k] || ''}` + (round?.sv ? ` · ${round.sv.k + 1}` : '') : '';
function setProgress(now){
  const N = runCfg ? runCfg.n : roundN(), i = round ? round.list.length : 0;
  if (runCfg?.mode === 'survival' || (!runCfg && surv())) return;
  if (runCfg ? runCfg.timed : timedMode()){
    const T = runCfg ? runCfg.time : timeLimit(), left = matchDL ? Clock.left(matchDL, now) / 1000 : T;
    $('num').textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    $('prog').style.width = matchDL ? (100 - left / T * 100) + '%' : '0';
  } else {
    $('num').textContent = N ? Math.min(i + 1, N) + ' / ' + N : '#' + (i + 1);
    $('prog').style.width = N ? (i / N * 100) + '%' : '0';
  }
}
function markStart(at){
  if (!round.t0) round.t0 = Date.now();
  if (!started) started = at ?? Clock.now();
}
// the timed match ends: an answer typed before the deadline still counts, then the run completes
function matchOver(){
  if (G.state === 'ACTIVE') flushPending(matchDL);
  complete();
}
function complete(){ if (!G.dispatch('complete')) return; end() }

// ---- learn: the mirrored answer layer (learnPaint) replaces the v9 ghost template
function drawSrc(){ if (learn() && LG.T) learnPaint(); else $('lmir').innerHTML = '' }

// ---- type mode
let lastInputT = 0, pendingCmd = null;
function hesitation(v){                    // pause before each command, kept for future per-command skill estimates
  const now = performance.now(), gap = lastInputT ? now - lastInputT : 0; lastInputT = now;
  const m = /\\([a-zA-Z]*)$/.exec(v);
  if (m && m[1] === '') pendingCmd = {gap};
  else if (pendingCmd && !m){ const c = /\\([a-zA-Z]+)[^a-zA-Z]*$/.exec(v); if (c){ const r = store.cmd[c[1]] || [0, 0]; store.cmd[c[1]] = [r[0] + 1, Math.round(r[1] + pendingCmd.gap)] } pendingCmd = null }
}
/* Answer checking: eqv-1 (eqv/eqv.js), one deterministic policy for every mode.
 *   T0 exact source, T1 normalised token stream, T2 KaTeX tree under the canon notation policy (canon.js),
 *   T3 MathJax tree and MathJax glyph geometry, both required, in a worker (eqv/worker.js).
 * T2 decides alone only for a target that was cross-checked offline (KaTeX and MathJax agree, not quarantined) and an
 * answer built only from commands seen in cross-checked targets; anything else that T2 matches goes to T3. A T3
 * disagreement is "ambiguous": never accepted, and the player may report it. Algebraic equality never counts. */
const canonOf = s => { try { return window.TexCanon ? TexCanon.canon(s, katex) : {ok: false} } catch { return {ok: false} } };
let EQ = null, eqW = null, eqWReady = null, eqSeq = 0; const eqWait = new Map();
function eqEngine(){
  if (EQ || !window.Eqv) return EQ;
  EQ = Eqv.create({canon: TexCanon, katex, verified: new Set(man?.eqv?.verified || []), worker: eqWorker});
  return EQ;
}
// the worker (MathJax, about 0.5 MB compressed) starts before gameplay, never on the first keystroke
function eqWarm(){
  if (eqWReady) return eqWReady;
  eqWReady = new Promise(res => {
    try { eqW = new Worker('eqv/worker.js') } catch { eqW = null; return res(false) }
    const to = setTimeout(() => res(false), 20000);
    eqW.onmessage = e => { const m = e.data || {};
      if (m.type === 'ready'){ clearTimeout(to); res(!m.error); return }
      const w = eqWait.get(m.id); if (w){ eqWait.delete(m.id); w(m) } };
    eqW.onerror = () => { clearTimeout(to); res(false) };
    eqW.postMessage({type: 'init'});
  });
  return eqWReady;
}
async function eqWorker(input, target){
  if (!(await eqWarm())) return {error: 'worker unavailable'};
  const id = ++eqSeq;
  return new Promise(res => { const to = setTimeout(() => { eqWait.delete(id); res({error: 'worker timeout'}) }, 5000);
    eqWait.set(id, m => { clearTimeout(to); res(m) }); eqW.postMessage({id, input, target}) });
}
let eqLast = null;   // the one slow check in flight: {v, attempt, cur}
// synchronous part; an answer that needs the slow tier is checked in the background and solves only if, when the
// result arrives, the same expression is still live (same attempt, same target) and the box still holds exactly v
function matches(v, at){
  if (!cur || !cur.EQ || v.length > (window.TexCanon?.CANON.maxLen || 1500)) return false;
  const d = eqEngine() ? EQ.decide(v, cur.EQ) : {state: norm(v) === cur.t ? 'accept' : 'reject'};
  cur.eq = d.state;
  if (d.state === 'accept') return true;
  if (d.state === 'pending' && at !== undefined){
    const me = {v, at, attempt: cur.attempt, c: cur}; eqLast = me;
    EQ.check(v, cur.EQ).then(r => {
      if (eqLast !== me || cur !== me.c || cur.attempt !== me.attempt || G.state !== 'ACTIVE' || $('inp').value !== v) return;   // stale
      cur.eq = r.state;
      if (r.state === 'accept') solve(me.at);
      else if (r.state === 'ambiguous'){ $('msg').textContent = 'this form could not be confirmed as the same notation: type it as shown'; offerReport() }
    });
  }
  return false;
}
/* Physical typing statistics (score-4, edit-1; independent of which valid spelling the player uses or the order it
 * was built in):
 *   entered    characters the player inserted by typing (IME text counts once, when committed)
 *   deleted    characters removed (backspace, delete, replacing a selection)
 *   accuracy   1 − corrections ÷ entered, where a correction is a deleted character that did not fit the target where
 *              it stood (editor.js); moving or rebuilding correct source is restructuring, not a correction
 *   efficiency accepted answer length ÷ entered (shown apart from accuracy)
 *   gross wpm  (entered − corrections) ÷ 5 per minute of typing; net wpm = accepted answer length ÷ 5 per minute
 *   reading    time from presentation to the first input
 * Accuracy and wpm are only computed for finished expressions, never from a half-typed buffer. Learn-mode ghosts and
 * caret movement are never typing.
 * Pasted, dropped and hint-inserted text is never counted as typing. */
const KS = {entered: 0, deleted: 0, firstAt: 0, compFrom: null,
  reset(){ this.entered = 0; this.deleted = 0; this.firstAt = 0; this.compFrom = null },
  first(at){ if (!this.firstAt) this.firstAt = at ?? Clock.now() }};
function diffLen(a, b){ let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++; return {removed: a.length - i - j, added: b.length - i - j} }
let prevVal = '', ES = Editor.session();
/* The answer box is never constrained: every edit is accepted as the browser makes it (insert anywhere, select and
 * replace, delete, undo/redo, several lines), and editor.js records what happened. In learn mode the same box is
 * hidden under the source template and align.js places what was typed onto the target. Grading happens on the whole
 * buffer (canonical key), so the order the source was built in never matters. */
function onInput(e){
  if (!cur || G.state !== 'ACTIVE') return;
  const at = Clock.now(), el = $('inp'), v = el.value, type = e?.inputType || '';
  lastInputAt = at;
  const composing = !!(e?.isComposing || type === 'insertCompositionText');
  const op = Editor.record(ES, v, type, at, composing, CONFIG.score.pasteJump, el.selectionStart);
  KS.compFrom = ES.comp; KS.entered = ES.ins; KS.deleted = ES.del; typed = ES.ins;
  if (op && op.kind === 'type' && op.ins){ markStart(at); KS.first(at) }
  if (op && op.kind === 'paste') pasted = true;
  if (op && op.del){ clearTimeout(onInput.w); const es = ES, t = cur.t; onInput.w = setTimeout(() => { if (ES === es) Editor.warm(es, t, TexAlign) }, 120) }
  prevVal = v; lastLen = v.length; keys++; hesitation(v);
  el.rows = Math.min(8, Math.max(1, (v.match(/\n/g) || []).length + 1));
  if (learn()) learnInput();
  if (!v.trim()){ $('pv').textContent = ''; return }
  // the preview tolerates incomplete source: a failed render shows an ellipsis and never touches the buffer or caret
  const h = kh(v);
  $('pv').innerHTML = h ? h.replace('class="katex-display"', 'class=""') : '<span style="color:var(--dim)">…</span>';
  // an answer is judged only once composed text is committed, so IME input is counted before it can finish the equation
  if (h && !composing && ES.comp === null && !(learn() && LS.mode === 'chunks') && matches(v, at)) solve(at);
}
// the answer box's listeners are delegated from its container: a contest swaps in one textarea per problem (each
// keeps its own text, caret, selection and undo history), and whichever one is the current #inp gets these events
const onInp = (type, f) => $('blindbox').addEventListener(type, e => { if (e.target && e.target.id === 'inp') f(e) });
onInp('input', onInput);
onInp('compositionend', () => onInput({inputType: 'insertText', isComposing: false}));
onInp('keydown', e => { if (learn() && cur && G.state === 'ACTIVE' && LG.T){ if (LS.mode === 'chunks' && chunkKey(e)) return; if (e.key === 'Enter' && e.altKey) return e.preventDefault(); if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && LS.stage && LS.stage !== 'worked'){ e.preventDefault(); return learnCheck() } learnKey(e) } });
document.addEventListener('selectionchange', () => { if (document.activeElement === $('inp') && learn() && LG.T) learnFollow() });
onInp('focusin', () => { if (learn() && LG.T) learnPaint() });
onInp('focusout', () => { if (learn() && LG.T) learnPaint() });
onInp('scroll', () => { $('lmir').scrollTop = $('inp').scrollTop });
$('inp').setAttribute('autocomplete', 'off'); $('inp').setAttribute('autocorrect', 'off'); $('inp').setAttribute('maxlength', '1500');
// competitive: no pasting or dropping text into the answer (a deterrent in this browser, not a guarantee)
{ const el = {addEventListener: onInp};
  const block = e => { if (!(runCfg?.competitive || ranked())) return; e.preventDefault(); note('pasting is off in competitive play') };
  el.addEventListener('paste', block); el.addEventListener('drop', block); el.addEventListener('dragover', e => { if (runCfg?.competitive) e.preventDefault() });
  el.addEventListener('beforeinput', e => { if ((runCfg?.competitive || ranked()) && /^insertFrom(Paste|Drop|Yank)/.test(e.inputType)){ e.preventDefault(); note('pasting is off in competitive play') } });
}
// ---- answer review (review-1): each expression's source is shown as tokens; clicking one draws its fragment
const isMistake = r => r.kind === 'skipped' || r.kind === 'timeout' || r.I > 0;
let RV = null;
function renderReview(items){
  if (!RV && window.Review) RV = Review.attach($('r-list'), {dotsAs, sig, sameSig});
  RV?.close();
  $('r-list').innerHTML = items.map(r => {
    let srcH = esc(r.e);
    try { srcH = Review.sourceHTML(r.e, TexStruct.build(r.e)) } catch {}
    return `<li class="${isMistake(r) ? 'miss' : ''}" data-src="${esc(r.e)}"><span class="rv-eq">${kinline(r.e)}</span> <span class="s">${r.kind} · ${tier(r.D)} · ${r.pts} pts${r.I > 0 ? ' · credit ' + Math.round(credit(r.I) * 100) + '%' : ''}</span>`
      + `<code class="rv-src" aria-label="LaTeX answer: choose a piece to see what it draws">${srcH}</code>`
      + `<a href="https://arxiv.org/abs/${esc(r.p[0])}" target="_blank" rel="noopener">${richTitle(r.p[1])}</a> <span class="s">· ${esc(r.p[2])} · arXiv:${esc(r.p[0])}</span></li>`;
  }).join('');
  // the review opens by itself when there is something to review
  $('r-hist').open = items.some(isMistake);
}
// a message that stays until the next one (for things the player must not miss)
function sticky(t){ lastMsg = t; $('msg').textContent = t }
function note(t){ $('msg').textContent = t; clearTimeout(note.t); note.t = setTimeout(() => { if ($('msg').textContent === t) $('msg').textContent = lastMsg }, 2200) }

// ---- finishing an equation (one attempt). The controller refuses a second submit, skip or timeout for the same
// attempt, so an answer and a timeout arriving together are scored once: whichever the controller accepts first.
function finish(kind, at){
  const ev = kind === 'skipped' ? 'skip' : kind === 'timeout' ? 'timeout' : 'submit';
  if (!G.dispatch(ev)) return false;
  exprDL = null;
  const endAt = at ?? Clock.now(), ms = started ? Math.max(0, endAt - started) : 0;
  // score-4: accuracy = 1 − corrections / characters typed, where a correction is a deleted character that did not fit
  // the target where it stood (editor.js); rebuilding or moving correct source is not a correction
  const ed = Editor.summary(ES, $('inp').value, cur.t, TexAlign), a = ed.accuracy;
  if (kind === 'solved' && pasted) kind = 'pasted';
  const I = kind === 'solved' || kind === 'pasted' ? curInfo() : 0;     // a skip's shown answer is not a hint
  const base = baseOf(cur.D, cur.T);
  // skipping (or timing out) forfeits a fifth of the equation's points: dearer than trying, cheaper than a full reveal
  // costs in time. In survival a skip already costs a life, so it is not charged twice.
  if (runCfg.contest && kind === 'solved'){ CT.sv[cur.ct] = Math.max(0, Math.round((at ?? Clock.now()) - matchDL.start)); delete CT.st[cur.ct]; ctPersist() }
  const sc = runCfg.contest ? {pts: 0, core: 0, base: 0} : kind === 'solved' ? points(cur.D, cur.T, ms, a, I, streak)
    : {pts: kind === 'pasted' || runCfg.mode === 'survival' || runCfg.mode === 'learn' ? 0 : -Math.round(CONFIG.score.skipFrac * base), core: 0, base};
  round.pts += sc.pts; round.core += sc.core; round.base += sc.base; round.info += I;
  const ansLen = $('inp').value.length;
  const obs = {att: cur.attempt, eid: cur.sid || cur.id, pid: cur.p[0], cat: cur.p[3] || '', D: cur.D, T: cur.T, kind,
    ms: Math.round(ms), read: KS.firstAt && presentAt ? Math.max(0, Math.round(KS.firstAt - presentAt)) : null,
    lim: round.sv ? Math.round(runLimit(cur.T, round.sv.k) * 1000) : null, sid: cur.sid, lic: cur.lic, entered: ed.entry, deleted: ed.deleted, corr: ed.corrections, restr: ed.restructured, eff: +ed.efficiency.toFixed(3), undo: ed.undo, ev: ed.version,
    len: ansLen, acc: +a.toFixed(3), pts: sc.pts, I: +I.toFixed(3), im: runCfg.im, mode: runCfg.mode, at: Date.now(), sv: SCORING_VERSION, cv: CAL_VERSION};
  round.list.push({e: cur.t, p: cur.p, kind, D: cur.D, pts: sc.pts, k: cur.k, I, obs});
  if (runCfg.diff === 'adaptive' && kind !== 'pasted') irtUpdate(runCfg.im, cur.D, outcome(kind === 'solved', I, a, ms, cur.T));
  if (kind === 'solved'){
    lastMsg = $('msg').textContent = `last: +${sc.pts} pts · ${(ms / 1000).toFixed(1)}s${I > 0 ? ` · credit ${Math.round(credit(I) * 100)}%` : ''}${streak >= 2 ? ` · streak ${streak + 1}` : ''}`;
    // wpm counts what the player physically typed minus corrected-away text (insert/delete loops earn nothing), so a
    // shorter equivalent spelling is faster but not "more wpm"; ghosts and caret movement are never typing
    round.solved++; round.chars += Math.max(0, ed.entry - ed.corrections); round.net += ansLen; round.ms += ms; streak = I > 0 ? 0 : streak + 1;
  } else if (kind === 'pasted'){
    lastMsg = $('msg').textContent = 'pasted answer: no points'; round.solved++; streak = 0;
  } else { round.skips++; streak = 0; if (runCfg.mode !== 'survival') lastMsg = `skipped: ${sc.pts} pts` }
  round.ok += Math.max(0, ed.entry - ed.corrections); round.bad += ed.corrections;
  round.entered += obs.entered || 0; round.deleted += obs.deleted || 0;
  if (runCfg.mode === 'learn') tutorRecord(kind);
  recordObs(obs);
  if (runCfg.rated) ratedObs(obs);
  let over = false;
  if (round.sv){
    const sv = round.sv; sv.k++;
    if (kind === 'solved') sv.maxD = Math.max(sv.maxD, cur.D); else sv.miss++;
    if (sv.miss > CONFIG.survival.lives) over = true;
  }
  if (runCfg.contest){ const nx = ctNext(); if (nx < 0) over = true; else CT.cur = nx; ctRender() }
  save(); upd(); mpProgress();
  G.dispatch('accept');
  const N = runCfg.n, wait = kind === 'solved' || kind === 'pasted' ? 250 : round.sv ? CONFIG.survival.gap + 600 : 1100;
  if (over || (N && round.list.length >= N) || Clock.expired(matchDL)) G.after(wait, complete, 'run');
  else G.after(wait, present, 'run');
  return true;
}
function solve(at){
  if (G.state !== 'ACTIVE') return;
  // an answer completed after its deadline does not count (the deadline check uses the input's own time)
  if (exprDL && !Clock.accepts(exprDL, at ?? Clock.now())) return timeout();
  if (matchDL && !Clock.accepts(matchDL, at ?? Clock.now())) return;
  exitHintMode(false); const st = $('stage'); st.classList.remove('flash'); void st.offsetWidth; st.classList.add('flash'); finish('solved', at);
}
function offerReport(){
  const v = $('inp').value.trim(); $('b-report').hidden = true;
  if (!v || !kh(v)) return;
  lastReport = {t: cur.t, v: v.slice(0, 1500), id: cur.id, ver: window.TexCanon?.CANON.version, at: Date.now()}; $('b-report').hidden = false;
  clearTimeout(offerReport.t); offerReport.t = setTimeout(() => { $('b-report').hidden = true }, 12000);
}
let lastReport = null;
$('b-report').onclick = async () => {
  if (!lastReport) return; $('b-report').hidden = true;
  store.reports = [...(store.reports || []), lastReport].slice(-50); save();
  try { if (LB.db){ const ref = LB.db.doc('reports/' + LB.uid), snap = await ref.get(), items = snap.exists ? [...(snap.data().items || [])] : []; await ref.set({items: [...items, lastReport].slice(-30)}) } } catch {}
  note('thanks: saved for review'); lastReport = null; focusIn();
};
function skip(){
  if (!cur || G.state !== 'ACTIVE') return;
  if (learn() && LS.mode === 'chunks') return chunkReveal();
  if (runCfg?.contest){ const nx = ctNext(); if (nx >= 0 && nx !== CT.cur) ctSwitch(nx); else note('no other open problem'); return }
  exitHintMode(false); cur.skipPos = pos; offerReport();
  $('stage').classList.add('skipped');
  $('msg').textContent = 'answer: ' + cur.t;
  finish('skipped');
}
const wpm = () => round.ms > 0 ? Math.round(round.chars / 5 / (round.ms / 60000)) : 0;
const netWpm = () => round.ms > 0 ? Math.round(round.net / 5 / (round.ms / 60000)) : 0;
const accP = () => { const a = round.ok + round.bad; return a ? Math.round(round.ok / a * 100) : 100 };
// round performance: points earned before the streak bonus ÷ points available (skips and pastes count as available)
const performance_ = () => round.base ? Math.round(1000 * round.core / round.base) : 0;
function upd(){
  if (!round) return;
  if (learn()) lstatsPaint();
  $('s-pts').textContent = round.pts.toLocaleString(); $('s-rat').textContent = round.base ? performance_() : '–';
  $('s-wpm').textContent = wpm(); $('s-acc').textContent = accP() + '%';
  $('s-done').textContent = round.solved; $('s-str').textContent = streak;
  if (round.sv){ $('s-life').textContent = `${round.sv.miss}/${CONFIG.survival.lives}`; const b = store.surv.best; $('s-best').textContent = b ? b.c : '–' }
  else { const pb = pbOf(round.class); $('s-best').textContent = pb ? pb.pts.toLocaleString() : '–' }
}

// ---------------------------------------------------------------- results + sharing
let lastResult = null;
// a best of many restarted runs is mostly luck of the draw (simulated: best of 5 ≈ +65% over one run), so compete
// results also show the median of the player's last 10 completed runs at the same setting
function typicalText(key){
  const xs = (store.hist || []).filter(h => h.k === key && h.v === SCORING_VERSION).slice(-10).map(h => h.pts).sort((a, b) => a - b);
  if (xs.length < 3) return '';
  const m = xs.length % 2 ? xs[xs.length >> 1] : Math.round((xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2);
  return ` · median of your last ${xs.length}: ${m.toLocaleString()}`;
}
function end(){
  if (!G.dispatch('results')) return;
  exitHintMode(false); hideConfirm();
  $('stage').classList.remove('late', 'cd', 'crit', 'shk');
  const key = round.class, pb = pbOf(key), w = wpm(), a = accP(), sv = round.sv;
  let nb = false;
  if (sv){ nb = survRecord(); }
  $('r-tcr').hidden = true;
  if (sv && runCfg.rated) ratedFinish(sv.miss > CONFIG.survival.lives ? 'failed' : 'completed').then(r => showTcrLine(r));
  else if (runCfg.mode !== 'learn'){
    nb = round.solved >= 3 && (!pb || round.pts > pb.pts);
    if (nb){ store.pb3[key] = {pts: round.pts, perf: performance_(), wpm: w, acc: a, at: Date.now(), v: SCORING_VERSION, corpus: runCfg.corpus}; save() }
  }
  const hardest = round.list.filter(r => r.kind === 'solved').slice().sort((x, y) => y.D - x.D)[0] || round.list.slice().sort((x, y) => y.D - x.D)[0];
  const lvl = runCfg.diff === 'adaptive' && round.irt0 ? [levelOf(round.irt0), levelOf(irtState(runCfg.im))] : null;
  const secs = round.t0 ? Math.round((Date.now() - round.t0) / 1000) : 0;
  const verified = false;   // no backend: all scores are computed in this browser
  lastResult = {key, pts: round.pts, perf: performance_(), net: netWpm(), wpm: w, acc: a, solved: round.solved, skips: round.skips, hints: round.hints,
    infoAvg: round.list.length ? round.info / round.list.length : 0, secs, nb, hardest, lvl, seed: round.seed, verified,
    competitive: runCfg.ranked, place: null, sv: sv ? {c: round.solved, n: sv.k, reach: tier(sv.maxD || 1)} : null};
  if (round.list.length) { store.hist = [...(store.hist || []), {at: Date.now(), m: runCfg.mode, wpm: w, net: netWpm(), acc: a, pts: round.pts, perf: performance_(), n: round.solved, v: SCORING_VERSION, k: key}].slice(-200); save() }
  $('r-title').textContent = sv ? `run over: ${round.solved} cleared` : runCfg.mode === 'multi' ? 'match complete' : runCfg.mode === 'compete' ? 'time\'s up' : 'round complete';
  $('r-sub').textContent = (nb ? (sv ? (runCfg.rated ? 'best rated run · ' : 'new personal best · ') : `new personal best: ${round.pts.toLocaleString()} pts · `) : '') + key + (runCfg.ranked ? ' · local result, not verified' : '') + (lvl ? ` · adaptive level ${lvl[0]} → ${lvl[1]}` : '')
    + (sv ? ` · reached ${tier(sv.maxD || 1)} · ${sv.miss > CONFIG.survival.lives ? 'four mistakes' : 'ended'}` : '')
    + (!sv && runCfg.mode === 'compete' ? typicalText(key) : '');
  $('rw-hint').hidden = !!sv; $('rw-skip').firstChild.textContent = sv ? 'mistakes' : 'skipped';
  $('r-pts').textContent = round.pts.toLocaleString(); $('r-rat').textContent = performance_();
  $('r-wpm').textContent = w; $('r-acc').textContent = a + '%'; $('r-sol').textContent = round.solved;
  $('r-hint').textContent = round.hints ? `${round.hints} · −${Math.round((1 - credit(lastResult.infoAvg)) * 100)}%` : '0';
  $('r-skip').textContent = round.skips;
  $('r-lb').hidden = !sv; if (sv) renderBoards();
  renderReview(round.list.filter(r => r.kind !== 'earlier'));
  const L = runCfg.mode === 'learn'; $('r-stats').hidden = L; $('r-learn').hidden = !L; if (L){ $('r-title').textContent = 'session complete'; $('r-sub').textContent = 'learn · untimed'; learnResults() }
  $('r-mp').hidden = cfg.mode !== 'multi'; mpStandings();
  $('sharerow').hidden = true;
  $('r-menu').textContent = cfg.mode === 'multi' ? 'leave room' : 'change settings';
  $('r-again').textContent = cfg.mode === 'multi' ? 'back to room' : 'next round'; $('r-again').insertAdjacentHTML('beforeend', '<kbd>↵</kbd>');
  $('over').classList.add('show'); $('r-again').focus();
  renderAnalysis(); upd(); mpProgress(true);
}
// ---------------------------------------------------------------- observations + analysis charts
// One record per finished expression, kept in this browser (newest 3,000), used for the post-round analysis, the
// profile charts and the completion-time model. Fields: attempt id, expression id, paper id, category, difficulty,
// model time, observed and reading time, characters entered and deleted, accuracy, points, hint information,
// outcome, scoring and calibration versions. Nothing here is sent anywhere.
function recordObs(o){ store.obs.push(o); if (store.obs.length > 3000) store.obs.splice(0, store.obs.length - 3000) }
const MARK = {solved: 'dot', assisted: 'ring', pasted: 'ring', skipped: 'x', timeout: 'tri'};
const kindOf = o => o.kind === 'solved' && o.I > 0 ? 'assisted' : o.kind;
// minimal monochrome SVG plot: points with outcome markers, optional connecting line, axis labels, sample size
function plot({pts, w = 320, h = 130, xl, yl, line = false, logx = false, logy = false, diag = false, band = null}){
  const P = pts.filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]) && (!logx || p[0] > 0) && (!logy || p[1] > 0));
  if (!P.length) return `<div class="chart k">${esc(yl)}: no observations yet</div>`;
  const tx = logx ? Math.log10 : v => v, ty = logy ? Math.log10 : v => v;
  let xs = P.map(p => tx(p[0])), ys = P.map(p => ty(p[1]));
  if (band) ys = ys.concat(band.flatMap(b => [ty(b[1]), ty(b[2])]).filter(Number.isFinite));
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (diag){ x0 = y0 = Math.min(x0, y0); x1 = y1 = Math.max(x1, y1) }
  if (x1 === x0){ x0 -= 1; x1 += 1 } if (y1 === y0){ y0 -= 1; y1 += 1 }
  const L = 38, B = 22, sx = v => L + (v - x0) / (x1 - x0) * (w - L - 8), sy = v => h - B - (v - y0) / (y1 - y0) * (h - B - 8);
  const fmt = v => { const r = logx || logy ? 10 ** v : v; return Math.abs(r) >= 100 ? Math.round(r) : +r.toFixed(1) };
  let g = `<line x1="${L}" y1="${h - B}" x2="${w - 8}" y2="${h - B}" class="ax"/><line x1="${L}" y1="8" x2="${L}" y2="${h - B}" class="ax"/>`;
  g += `<text x="${L - 4}" y="12" class="tl" text-anchor="end">${fmt(y1)}</text><text x="${L - 4}" y="${h - B}" class="tl" text-anchor="end">${fmt(y0)}</text>`;
  g += `<text x="${L}" y="${h - 6}" class="tl">${fmt(x0)}</text><text x="${w - 8}" y="${h - 6}" class="tl" text-anchor="end">${fmt(x1)}</text>`;
  if (diag) g += `<line x1="${sx(x0)}" y1="${sy(y0)}" x2="${sx(x1)}" y2="${sy(y1)}" class="dg"/>`;
  if (band) g += `<path class="bd" d="${band.map((b, i) => (i ? 'L' : 'M') + sx(tx(b[0])) + ' ' + sy(ty(b[2]))).join('')}${band.slice().reverse().map(b => 'L' + sx(tx(b[0])) + ' ' + sy(ty(b[1]))).join('')}Z"/>`;
  if (line && P.length > 1) g += `<polyline class="ln" points="${P.map(p => sx(tx(p[0])) + ',' + sy(ty(p[1]))).join(' ')}"/>`;
  for (const p of P){ const X = sx(tx(p[0])), Y = sy(ty(p[1])), m = p[2] || 'dot';
    g += m === 'dot' ? `<circle cx="${X}" cy="${Y}" r="2.6" class="pt"/>` : m === 'ring' ? `<circle cx="${X}" cy="${Y}" r="3" class="rg"/>`
      : m === 'x' ? `<path d="M${X - 3} ${Y - 3}L${X + 3} ${Y + 3}M${X + 3} ${Y - 3}L${X - 3} ${Y + 3}" class="xx"/>` : `<path d="M${X} ${Y - 3.5}L${X + 3.5} ${Y + 3}L${X - 3.5} ${Y + 3}Z" class="rg"/>` }
  return `<figure class="chart"><figcaption>${esc(yl)} <span class="k">vs ${esc(xl)} · n = ${P.length}</span></figcaption><svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(yl)} against ${esc(xl)}, ${P.length} observations">${g}</svg></figure>`;
}
const LEGEND = '<div class="k legend">● solved · ○ solved with hints or pasted · ▲ timed out (time is a lower bound) · × skipped. Missing values are not drawn.</div>';
function renderAnalysis(){
  const L = round.list.filter(r => r.obs).map(r => r.obs);
  const m = Calib.fit(store.obs.filter(o => o.im === runCfg.im));
  const ex = L.map((o, i) => ({o, i: i + 1, k: kindOf(o)}));
  const solvedTyped = ex.filter(e => e.k === 'solved' || e.k === 'assisted');
  const wpmOf = o => o.ms > 0 && o.entered ? o.entered / 5 / (o.ms / 60000) : NaN;
  const peakW = Math.max(0, ...solvedTyped.map(e => wpmOf(e.o)).filter(Number.isFinite));
  const reads = L.map(o => o.read).filter(v => v != null);
  const corr = round.entered ? Math.round(round.deleted / round.entered * 100) : 0;
  $('r-an-body').innerHTML = `<div class="lb"><div>gross ${wpm()} wpm · net ${netWpm()} wpm · peak ${Math.round(peakW)} wpm · ${round.entered} characters entered · corrections ${corr}% · median reading time ${reads.length ? (reads.sort((a, b) => a - b)[reads.length >> 1] / 1000).toFixed(1) + ' s' : '–'}</div></div>`
    + LEGEND + '<div class="charts">'
    + plot({pts: solvedTyped.map(e => [e.i, wpmOf(e.o), MARK[e.k]]), xl: 'expression #', yl: 'wpm', line: true})
    + plot({pts: ex.filter(e => e.k !== 'skipped' && e.k !== 'timeout').map(e => [e.i, e.o.acc * 100, MARK[e.k]]), xl: 'expression #', yl: 'accuracy %', line: true})
    + plot({pts: ex.map(e => [e.i, e.o.D, MARK[e.k]]), xl: 'expression #', yl: 'difficulty', line: true})
    + plot({pts: ex.filter(e => e.k !== 'skipped').map(e => [e.i, (e.k === 'timeout' ? e.o.lim : e.o.ms) / 1000, MARK[e.k]]), xl: 'expression #', yl: 'completion time s', band: ex.map(e => [e.i, Calib.quantile(m, e.o.T, .1), Calib.quantile(m, e.o.T, .9)])})
    + plot({pts: ex.filter(e => e.k !== 'skipped').map(e => [Calib.quantile(m, e.o.T, .5), (e.k === 'timeout' ? e.o.lim : e.o.ms) / 1000, MARK[e.k]]), xl: 'predicted median s', yl: 'observed time s', logx: true, logy: true, diag: true})
    + '</div><div class="k">The band is the 10–90% range predicted by the completion-time model (' + esc(Calib.VERSION) + (m.fitted ? `, fitted to ${m.n} of your observations` : ', not yet fitted: baseline') + ').</div>';
}
function renderLongCharts(){
  const O = store.obs, ex = O.map(o => ({o, k: kindOf(o)})), solved = ex.filter(e => e.k === 'solved' || e.k === 'assisted');
  const wpmOf = o => o.ms > 0 && o.entered ? o.entered / 5 / (o.ms / 60000) : NaN;
  const H = (store.hist || []).filter(h => h.perf != null);
  const roll = H.map((h, i) => { const w = H.slice(Math.max(0, i - 9), i + 1); return [i + 1, w.reduce((a, b) => a + b.perf, 0) / w.length] });
  const rh = (RT.doc?.hist || []).map((x, i) => [i + 1, x.rating]);
  const band = (RT.doc?.hist || []).filter(x => x.rd != null).map((x, i) => [i + 1, x.rating - 2 * x.rd, x.rating + 2 * x.rd]);
  const surv = (store.surv.log || []).map((r, i) => [i + 1, r.c]);
  const cmds = Object.entries(store.cmd || {}).filter(([c, v]) => v[0] >= 3 && man.rare[c] != null).map(([c, v]) => [man.rare[c], v[1] / v[0] / 1000]);
  const m = Calib.fit(O.filter(o => o.im === 'blind'));
  return LEGEND + '<div class="charts">'
    + plot({pts: roll, xl: 'round #', yl: 'performance (rolling 10)', line: true})
    + plot({pts: rh, xl: 'rating day #', yl: 'unofficial rating (±2 RD)', line: true, band: band.length ? band : null})
    + plot({pts: surv, xl: 'survival run #', yl: 'equations cleared', line: true})
    + plot({pts: ex.filter(e => e.k !== 'skipped').map(e => [e.o.D, (e.k === 'timeout' ? e.o.lim : e.o.ms) / 1000, MARK[e.k]]), xl: 'difficulty', yl: 'completion time s', logy: true})
    + plot({pts: solved.map(e => [e.o.D, wpmOf(e.o), MARK[e.k]]), xl: 'difficulty', yl: 'wpm'})
    + plot({pts: solved.map(e => [wpmOf(e.o), e.o.acc * 100, MARK[e.k]]), xl: 'wpm', yl: 'accuracy %'})
    + plot({pts: ex.filter(e => e.o.im === 'blind' && e.k !== 'skipped').map(e => [Calib.quantile(m, e.o.T, .5), (e.k === 'timeout' ? e.o.lim : e.o.ms) / 1000, MARK[e.k]]), xl: 'predicted median s', yl: 'observed time s', logx: true, logy: true, diag: true})
    + plot({pts: cmds, xl: 'command rarity', yl: 'mean pause before command s'})
    + '</div>';
}

function challengeHash(){
  if (!lastResult || diffSetting() === 'adaptive' || cfg.mode === 'multi' || surv() || learn()) return null;
  const m = {practice: 'p', compete: 'c'}[cfg.mode], d = {any: 'x', easy: 'e', medium: 'm', hard: 'h', brutal: 'b'}[diffSetting()];
  return `#c-${m}${d}${cfg.mode === 'compete' ? cfg.time : cfg.n}-${lastResult.seed.toString(36)}`;
}
function shareText(){
  const r = lastResult; if (!r) return '';
  const h = r.hardest, ch = challengeHash();
  const L = [`${APP} · ${r.key}${r.competitive ? ' (local, unverified)' : ''}`];
  if (r.sv) L.push(`survival: ${r.sv.c} cleared of ${r.sv.n} · reached ${r.sv.reach}`);
  L.push(`${r.pts.toLocaleString()} pts · performance ${r.perf} · ${r.wpm} wpm · ${r.acc}% acc`,
    r.sv ? `${r.skips} mistakes · ${Math.floor(r.secs / 60)}:${String(r.secs % 60).padStart(2, '0')}`
      : `${r.solved} solved · ${r.skips} skipped · ${r.hints} hints${r.hints ? ` (−${Math.round((1 - credit(r.infoAvg)) * 100)}% credit)` : ''} · ${Math.floor(r.secs / 60)}:${String(r.secs % 60).padStart(2, '0')}`);
  if (r.lvl) L.push(`adaptive level ${r.lvl[0]} → ${r.lvl[1]}`);
  if (r.place) L.push(`placed ${r.place[0]} of ${r.place[1]} in a private room`);
  if (r.nb) L.push('personal best');
  if (h) L.push(`hardest (${tier(h.D)}): ${h.e}`, `from "${h.p[1]}", ${h.p[2]}, arXiv:${h.p[0]}`);
  L.push(APP_URL + (ch || ''));
  return L.join('\n');
}
async function copyText(t, ok){ try { await navigator.clipboard.writeText(t); note(ok) } catch { note('copy was blocked here; select the text instead') ; $('sharebox').value = t; $('sharebox').hidden = false; $('sharebox').select() } }
async function sharePNG(){
  const r = lastResult; if (!r) return;
  try { await document.fonts.load('600 20px "JetBrains Mono"'); await document.fonts.load('800 20px "JetBrains Mono"') } catch {}
  const c = document.createElement('canvas'), W = 1200, H = 630; c.width = W; c.height = H; const g = c.getContext('2d');
  const F = (w, s) => `${w} ${s}px "JetBrains Mono", ui-monospace, monospace`;
  g.fillStyle = '#0a0a0b'; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.012)'; for (let y = 0; y < H; y += 4) g.fillRect(0, y + 3, W, 1);
  g.strokeStyle = '#232327'; g.lineWidth = 2; g.strokeRect(24, 24, W - 48, H - 48);
  g.fillStyle = '#fff'; g.font = F(800, 40); g.fillText(APP, 64, 104);
  g.fillStyle = '#a6a9b0'; g.font = F(400, 20); g.fillText(r.key + (r.competitive ? ' · local, unverified' : ''), 64, 144);
  const stats = r.sv ? [['cleared', r.sv.c], ['reached', r.sv.reach], ['points', r.pts.toLocaleString()], ['wpm', r.wpm], ['acc', r.acc + '%']]
    : [['points', r.pts.toLocaleString()], ['performance', r.perf], ['wpm', r.wpm], ['acc', r.acc + '%'], ['solved', r.solved]];
  stats.forEach(([k, v], i) => { const x = 64 + i * 210; g.fillStyle = '#80838a'; g.font = F(400, 18); g.fillText(k, x, 214); g.fillStyle = '#d9dadd'; g.font = F(600, 52); g.fillText(String(v), x, 270) });
  g.fillStyle = '#a6a9b0'; g.font = F(400, 19);
  const line2 = r.sv ? [`${r.skips} mistakes`] : [`${r.hints} hints${r.hints ? ` (−${Math.round((1 - credit(r.infoAvg)) * 100)}% credit)` : ''}`, `${r.skips} skipped`]; line2.push(`${Math.floor(r.secs / 60)}:${String(r.secs % 60).padStart(2, '0')}`);
  if (r.lvl) line2.push(`level ${r.lvl[0]} → ${r.lvl[1]}`); if (r.place) line2.push(`placed ${r.place[0]}/${r.place[1]}`); if (r.nb) line2.push('personal best');
  g.fillText(line2.join('  ·  '), 64, 318);
  if (r.hardest){
    g.fillStyle = '#80838a'; g.font = F(400, 17); g.fillText(`hardest equation · ${tier(r.hardest.D)}`, 64, 380);
    g.fillStyle = '#fff'; g.font = F(400, 22); wrap(g, r.hardest.e, 64, 414, W - 128, 30, 3);
    g.fillStyle = '#a6a9b0'; g.font = F(400, 17); wrap(g, `${r.hardest.p[1]} · ${r.hardest.p[2]} · arXiv:${r.hardest.p[0]}`, 64, 520, W - 128, 24, 2);
  }
  g.fillStyle = '#80838a'; g.font = F(400, 16); g.fillText(APP_URL.replace('https://', ''), 64, H - 56);
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  const dl = await (window.claude?.use ? claude.use('downloads') : null);
  if (dl){ try { await dl.save({filename: 'latextype-result.png', data: blob}); return note('image saved') } catch {} }
  try { await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]); return note('image copied') } catch {}
  const img = $('shareimg'); img.src = URL.createObjectURL(blob); img.hidden = false; note('right-click the image to save it');
}
function wrap(g, text, x, y, maxW, lh, maxLines){
  let line = '', n = 0;
  for (const ch of text){ if (g.measureText(line + ch).width > maxW){ g.fillText(line, x, y + n * lh); line = ''; if (++n >= maxLines) return } line += ch }
  if (line) g.fillText(n === maxLines - 1 && line.length > 3 ? line : line, x, y + n * lh);
}
$('r-share').onclick = () => { $('sharerow').hidden = !$('sharerow').hidden; $('sh-chal').hidden = !challengeHash(); $('sh-inv').hidden = !(cfg.mode === 'multi' && MP.code); $('sh-native').hidden = !navigator.share };
$('sh-text').onclick = () => copyText(shareText(), 'results copied');
$('sh-png').onclick = sharePNG;
$('sh-chal').onclick = () => copyText(APP_URL + challengeHash(), 'challenge link copied');
$('sh-inv').onclick = () => copyText(APP_URL + '#room-' + MP.code.toLowerCase(), 'invite link copied');
$('sh-native').onclick = async () => { try { await navigator.share({title: APP, text: shareText()}) } catch { note('sharing is not available here') } };

// ---------------------------------------------------------------- multiplayer (platform "room" capability)
/* Flow: multiplayer → room browser → create or join → waiting lobby → ready check → countdown → match → results →
 * back to the lobby (rematch). Rooms are named channels of the artifact's live room; every page publishes one
 * presence object. The host's presence carries the room state; there is no server, so the host is only a best-effort
 * authority, every score is peer-reported, and a modified client can lie. Host migration uses an epoch: a state from a
 * lower epoch is ignored, and of two pages that both claim to host, the higher epoch (then the earlier joiner) wins.
 * Public rooms advertise in the artifact-wide base room; an ad disappears when its host leaves or stops refreshing it.
 * Private rooms are never advertised and use longer codes. Identity is the platform user id plus a per-tab session id
 * (SID); display names are labels made unique inside a room by ident.js. */
const SID = (() => { let s = ss.get('ltx-sid'); if (!s){ s = crypto.randomUUID(); ss.set('ltx-sid', s) } return s })();
if (!store.guest || !Ident.isGuest(store.guest)) { store.guest = Ident.guestName(); save() }
const uname = () => Ident.clean(store.uname) || store.guest;
const MP = {api: null, room: null, code: null, host: false, st: null, offset: 0, peers: [], unsub: [], pid: SID, j: 0, name: '',
  startLocal: 0, racing: false, hostMissingSince: 0, hb: 0, ready: false, spec: false, lobby: [], lobbyOn: false, rated: null,
  pr: null, seen: {}, names: new Map(), applied: {}, filters: {diff: 'all', slots: 'any', fmt: 'all'}, view: 'browser', adAt: 0};
const CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = (n = 6) => Array.from(crypto.getRandomValues(new Uint32Array(n)), v => CODE_CH[v % CODE_CH.length]).join('');
// standardized ranked conditions (v9): timed is one-on-one, 2 minutes, mixed difficulty, no hints; contest is 3–8 players, 10 minutes, 5 problems
// v9 formats: timed (solve as many as possible before the clock ends) and contest (a fixed problem set, first three
// solvers of each problem score). The v8 race format can no longer be created; a room hosted by an older page that
// still uses it is shown as "race (old)" and plays as before.
const RANKED_CFG = {im: 'blind', diff: 'any', n: '10', fmt: 'timed', time: '120', hints: 'off', cap: 2};
const RANKED_CONTEST = {im: 'blind', diff: 'any', n: '10', fmt: 'contest', time: '600', np: '5', hints: 'off', cap: 8};
const rankedCfg = fmt => fmt === 'contest' ? RANKED_CONTEST : RANKED_CFG;
const ROOM_DEFAULT = () => ({im: 'blind', diff: 'any', n: '10', rules: 'casual', fmt: 'timed', time: '120', np: '5', hints: 'on', cap: CONFIG.mp.capDefault});
function rateOK(){
  const now = Date.now(), R = CONFIG.mp.rate; store.rl = (store.rl || []).filter(t => now - t < R.perMs);
  if (store.rl.length >= R.n) return false; store.rl.push(now); save(); return true;
}
function setView(v){
  MP.view = v;
  for (const c of ['view-play', 'view-browser', 'view-lobby', 'view-race', 'view-config']) document.body.classList.toggle(c, c === 'view-' + v);
  $('mp').hidden = !(v === 'browser' || v === 'lobby');
  $('mp-out').hidden = v !== 'browser'; $('mp-lobby').hidden = v !== 'lobby';
  $('opp').hidden = v !== 'race';
  $('b-concede').hidden = !(v === 'race' && MP.racing && !MP.spec);
  if (v === 'browser'){ lobbyWatch(); renderIdent() }
  if (v === 'lobby') renderLobby();
}
const mpView = v => setView(v === 'out' ? 'browser' : v);
function mpMsg(t){ $('mp-msg').textContent = t }
async function mpApi(){
  if (MP.api) return MP.api;
  MP.api = window.claude?.use ? await Promise.race([claude.use('room'), new Promise(r => setTimeout(() => r(null), 15000))]) : null;
  return MP.api;
}
function me(){ return {v: 3, pid: MP.pid, uid: LB.uid || null, name: MP.name.slice(0, Ident.MAXLEN), j: MP.j, host: MP.host, now: Date.now(),
  st: MP.host ? MP.st : null, pr: MP.pr || null, ready: MP.ready && MP.st ? MP.st.cfgVer : -1, spec: MP.spec,
  r: MP.st?.cfg.rules === 'ranked' && MP.st.cfg.fmt !== 'contest' ? RT.cur() : null, mc: MP.st?.cfg.rules === 'ranked' && MP.st.cfg.fmt === 'contest' ? MC.cur() : null} }
const push = () => MP.room?.presence(me()).catch(() => {});
function persist(){ if (MP.code) ss.set('ltx-mp', {code: MP.code, pid: MP.pid, name: MP.name, j: MP.j, st: MP.st, pr: MP.pr, spec: MP.spec, at: Date.now()}) }
const displayName = p => MP.names.get(p.presence?.pid) || Ident.clean(p.presence?.name) || 'player';
const avatarHTML = (name, id) => kinline('\\' + Ident.avatarOf(name, id));       // only whitelisted symbol commands reach KaTeX
// ---- identity panel (browser): guest name, regenerate, custom name
function renderIdent(){
  const n = uname();
  $('mp-ava').innerHTML = avatarHTML(n, LB.uid || SID); $('mp-me').textContent = n;
  $('mp-name').placeholder = store.guest; if (document.activeElement !== $('mp-name')) $('mp-name').value = store.uname || '';
  $('mp-regen').disabled = !!MP.room;
  $('mp-status').textContent = 'guest · this browser';
  const cd = MatchRules.cooldownLeft(store.rel, Date.now());
  $('mp-rel').textContent = cd ? `ranked rooms available again in ${Math.ceil(cd / 1000)} s (left matches recently)` : '';
}
$('mp-regen').onclick = () => { if (MP.room) return; store.guest = Ident.guestName(); save(); renderIdent(); RT.saveName() };
$('mp-name').addEventListener('change', () => { store.uname = Ident.clean($('mp-name').value); save(); renderIdent(); RT.saveName() });
// the name editor is hidden until asked for
function nameBox(open){ $('mp-namebox').hidden = !open; $('mp-chname').setAttribute('aria-expanded', open); $('mp-chname').hidden = open; if (open) $('mp-name').focus() }
$('mp-chname').onclick = () => nameBox(true);
$('mp-namedone').onclick = () => { store.uname = Ident.clean($('mp-name').value); save(); renderIdent(); RT.saveName(); nameBox(false); $('mp-chname').focus() };
$('mp-name').addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); $('mp-namedone').click() } else if (e.key === 'Escape'){ e.stopPropagation(); nameBox(false); $('mp-chname').focus() } });
// room creation panel: one primary action opens it; settings that a ruleset fixes are not shown
const NC = {rules: 'casual', vis: 'public', cap: '8', fmt: 'timed', diff: 'any', n: '10', time: '120', np: '5', im: 'blind', hints: 'on'};
function ncPaint(){
  for (const k of Object.keys(NC)) { const g = $('nc-' + k); if (g) g.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.v === NC[k]); b.setAttribute('aria-pressed', b.dataset.v === NC[k]) }) }
  const rk = NC.rules === 'ranked'; $('nc-casual').hidden = rk; $('nc-ranked').hidden = !rk;
  $('nc-np').hidden = NC.fmt !== 'contest'; timeButtons($('nc-time'), NC.fmt, NC); $('nc-ranked').textContent = rankedText(NC.fmt);
}
function cfgPanel(open){ $('mp-cfgpanel').hidden = !open; $('mp-new').hidden = open; $('mp-new').setAttribute('aria-expanded', open); if (open){ ncPaint(); $('mp-rname').focus() } else $('mp-new').focus({preventScroll: true}) }
for (const k of Object.keys(NC)) $('nc-' + k)?.addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.hidden) return; NC[k] = b.dataset.v;
  if (k === 'fmt' && !(NC.fmt === 'contest' ? CONFIG.mp.contestTimes : CONFIG.mp.timedTimes).includes(+NC.time)) NC.time = NC.fmt === 'contest' ? '600' : '120'; ncPaint() });
// the duration choices depend on the format; buttons for the other format are hidden, never removed
function timeButtons(g, fmt, c){ const ok = fmt === 'contest' ? CONFIG.mp.contestTimes : CONFIG.mp.timedTimes; g.querySelectorAll('button').forEach(b => { b.hidden = !ok.includes(+b.dataset.v) }) }
const rankedText = fmt => fmt === 'contest'
  ? 'Ranked contest uses fixed rules: 3 to 8 players, 10 minutes, 5 problems, mixed difficulty, no hints. The room is private; share its code. Results change your unofficial contest rating.'
  : 'Ranked timed uses fixed rules: two players, 2 minutes, mixed difficulty, no hints. The room is private; share its code. Results change your unofficial multiplayer rating.';
$('mp-new').onclick = () => cfgPanel(true);
$('mp-cancel').onclick = () => cfgPanel(false);
const codeErr = t => { $('mp-codeerr').textContent = t || '' };
$('mp-joincode').addEventListener('input', () => codeErr(''));
$('mp-joincode').addEventListener('blur', () => { if (!$('mp-joincode').value) codeErr('') });
// ---- public room browser (base room presence)
async function lobbyWatch(){
  const api = await mpApi(); if (!api?.onPeers){ renderBrowse(); return }
  if (MP.lobbyOn) return renderBrowse();
  MP.lobbyOn = true; api.onPeers(ch => { MP.lobby = ch.peers; renderBrowse() }); renderBrowse();
  clearInterval(lobbyWatch.t); lobbyWatch.t = setInterval(renderBrowse, 5000);     // drop ads that went stale
}
function lobbyAd(force){
  const api = MP.api; if (!api?.presence) return;
  const st = MP.st, live = MP.room ? livePeers() : [];
  const ad = MP.host && st && st.cfg.vis === 'public' && !st.expired ? {code: st.code, room: st.name, host: MP.name.slice(0, Ident.MAXLEN),
    n: racers().length, cap: st.cfg.cap, diff: st.cfg.diff, len: st.cfg.n, fmt: st.cfg.fmt, time: st.cfg.time, np: st.cfg.np, im: st.cfg.im, hints: st.cfg.hints,
    rules: st.cfg.rules, status: st.status === 'lobby' ? 'waiting' : 'in progress', at: Date.now()} : null;
  const key = JSON.stringify(ad && {...ad, at: 0});
  if (!force && key === MP.adKey) return; MP.adKey = key;
  api.presence({ad}).catch(() => {});
}
const AD_STALE = 20000;
const durText = t => +t >= 60 ? (+t / 60) + ' min' : t + ' s';
const fmtText = a => a.fmt === 'contest' ? `contest · ${esc(durText(a.time))} · ${esc(a.np || 5)} problems` : a.fmt === 'race' ? 'race (old)' : `timed · ${esc(durText(a.time))}`;
function renderBrowse(){
  if (MP.view !== 'browser') return;
  const now = Date.now(), F = MP.filters;
  let ads = (MP.lobby || []).filter(p => !p.sameTab && now - (p.updatedAt || 0) < AD_STALE).map(p => p.presence?.ad)
    .filter(a => a && /^[A-Z2-9]{6}$/.test(a.code || '') && (!a.at || now - a.at < 60000));
  const total = ads.length;
  ads = ads.filter(a => (F.diff === 'all' || a.diff === F.diff) && (F.fmt === 'all' || a.fmt === F.fmt) && (F.slots === 'any' || (+a.n < +a.cap && a.status === 'waiting'))
    && (!F.im || F.im === 'all' || (a.im || 'blind') === F.im) && (!F.rules || F.rules === 'all' || (a.rules || 'casual') === F.rules));
  const row = a => { const full = +a.n >= +a.cap, playing = a.status !== 'waiting';
    return `<tr><td>${esc(Ident.clean(a.room) || 'room')}${a.rules === 'ranked' ? ' <span class="k">· ranked</span>' : ''}</td><td>${esc(Ident.clean(a.host))}</td><td>${esc(a.n)}/${esc(a.cap)}</td><td>${esc(diffLabel(a.diff))}</td>`
      + `<td>${fmtText(a)}${a.hints === 'off' ? ' · no hints' : ''}</td>`
      + `<td>${playing ? `<button class="linkbtn" data-watch="${esc(a.code)}">watch</button>` : full ? '<span class="k">full</span>' : `<button data-join="${esc(a.code)}">join</button>`}</td></tr>` };
  $('mp-browse').innerHTML = ads.length
    ? `<table class="rooms"><thead><tr><th>room</th><th>host</th><th>players</th><th>difficulty</th><th>format</th><th></th></tr></thead><tbody>${ads.map(row).join('')}</tbody></table>`
    : total ? `<div class="k empty">no rooms match these filters · <button class="linkbtn" data-act="clearf">clear filters</button></div>`
    : `<div class="k empty">no public rooms available · <button class="linkbtn" data-act="new">create room</button></div>`;
}
$('mp-browse').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.act === 'new') return cfgPanel(true);
  if (b.dataset.act === 'clearf'){ for (const [g, k] of FILTERS) { MP.filters[k] = k === 'slots' ? 'any' : 'all'; $(g).querySelectorAll('button').forEach((x, i) => { x.classList.toggle('on', i === 0); x.setAttribute('aria-pressed', i === 0) }) } return renderBrowse() }
  if (b.dataset.join) joinRoom(b.dataset.join); else if (b.dataset.watch) joinRoom(b.dataset.watch, false, true) });
const FILTERS = [['mf-diff', 'diff'], ['mf-slots', 'slots'], ['mf-fmt', 'fmt'], ['mf-rules', 'rules']];
for (const [g, k] of FILTERS) $(g).addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; MP.filters[k] = b.dataset.v;
  $(g).querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b) }); renderBrowse();
});
// ---- rooms
async function openRoom(code){
  const api = await mpApi(); if (!api){ mpMsg(window.claude?.standalone ? 'could not reach a room relay right now: check your connection and try again in a minute' : 'live rooms are not available in this view'); return null }
  try { MP.room = await api.join('ltx-' + code.toLowerCase()) } catch (e){ mpMsg('could not open the room (' + (e.code || 'error') + ')'); return null }
  MP.code = code; MP.unsub.forEach(u => u()); MP.unsub = [MP.room.onPeers(onPeers)];
  clearInterval(MP.hb); MP.hb = setInterval(() => { push(); hostDuties(); renderPeers(); if (MP.host) lobbyAd(true) }, CONFIG.mp.hb);
  return MP.room;
}
async function leaveRoom(msg, how){
  // leaving while racing is an abandonment (best effort: the other players see it in this page's last presence)
  if (MP.racing && MP.pr && MP.pr.state === 'racing' && !MP.spec){ forfeitSelf('abandoned'); await new Promise(r => setTimeout(r, 300)) }
  clearInterval(MP.hb); MP.unsub.forEach(u => u()); MP.unsub = [];
  if (MP.host && MP.st){ MP.st = null; MP.host = false; lobbyAd() }
  try { await MP.room?.leave() } catch {}
  Object.assign(MP, {room: null, code: null, host: false, st: null, racing: false, pr: null, peers: [], ready: false, spec: false, seen: {}, names: new Map()});
  ss.del('ltx-mp'); ss.del('ltx-ct'); $('opp').innerHTML = ''; ctClear();
  if (G.inRun()) G.dispatch('abandon', {why: 'left room'});
  G.dispatch('leave') || G.dispatch('browse');
  $('over').classList.remove('show');
  if (cfg.mode === 'multi') setView('browser'); if (msg) mpMsg(msg);
}
const livePeers = () => MP.peers.filter(p => p.presence?.pid && p.kind === 'viewer');
const racers = () => livePeers().filter(p => !p.presence.spec);
const byJoin = (a, b) => (a.presence.j - b.presence.j) || String(a.presence.pid).localeCompare(String(b.presence.pid));
const hostRank = (a, b) => ((b.presence.st?.epoch || 0) - (a.presence.st?.epoch || 0)) || byJoin(a, b);
function onPeers(ch){
  MP.peers = ch.peers;
  const live = livePeers(), now = Date.now();
  for (const p of live) MP.seen[p.presence.pid] = {pr: p.presence.pr, lastSeen: p.updatedAt || now, present: true, name: p.presence.name, uid: p.presence.uid};
  for (const pid of Object.keys(MP.seen)) if (!live.some(p => p.presence.pid === pid)) MP.seen[pid].present = false;
  // a duplicate tab copied this tab's session id: the later one takes a new id
  const dup = live.find(p => !p.sameTab && p.presence.pid === MP.pid && p.presence.j <= MP.j);
  if (dup){ MP.pid = crypto.randomUUID(); ss.set('ltx-sid', MP.pid); MP.j = Date.now(); push(); persist() }
  MP.names = Ident.resolve(live.map(p => ({pid: p.presence.pid, j: p.presence.j, name: p.presence.name})));
  const mine = MP.names.get(MP.pid);
  if (mine && mine !== MP.name && Ident.isGuest(MP.name) && Ident.isGuest(mine) && !MP.racing){ MP.name = mine; store.guest = mine; save(); push() }
  const hosts = live.filter(p => p.presence.host && p.presence.st && p.presence.st.code === MP.code).sort(hostRank);
  const h = hosts[0];
  if (h && !h.sameTab){
    if (MP.host){ MP.host = false; push() }
    MP.offset = h.presence.now - (h.updatedAt || now);
    adoptState(h.presence.st); MP.hostMissingSince = 0;
  } else if (!h && MP.st && !MP.host){
    MP.hostMissingSince = MP.hostMissingSince || now;
  }
  if (MP.host){ lobbyAd(); ctHost() }
  renderPeers(); ctRender(); ctSync(); if (MP.view === 'lobby') renderLobby();
}
function adoptState(st){
  if (!st || st.code !== MP.code) return;
  if (MP.st && (st.epoch || 0) < (MP.st.epoch || 0)) return;                  // stale state from before a host migration
  const prev = MP.st; MP.st = st; persist();
  if (st.ver && man && st.ver !== corpusId()){ mpMsg('your copy of the game has a different equation bank: reload to join this room'); return }
  if ((st.kick || []).includes(MP.pid)) return leaveRoom('the host removed you from the room');
  if (prev && prev.cfgVer !== st.cfgVer && MP.ready){ MP.ready = false; G.dispatch('invalidate'); push(); mpMsg('the room settings changed: confirm ready again') }
  const inRoster = (st.roster || []).some(r => r.pid === MP.pid);
  if ((st.status === 'countdown' || st.status === 'race') && st.match){
    if (inRoster && !MP.racing && !MP.spec && MP.pr?.m !== st.match) beginRace();
    else if (!inRoster && !MP.racing){ MP.spec = true; setView('race'); $('eq').innerHTML = '<span class="load">watching the race</span>'; $('tag').textContent = 'watching'; renderPeers() }
  }
  if (st.result && st.result.match && !MP.applied[st.result.match]) applyResult(st.result);
  if (st.status === 'lobby' && prev && prev.status !== 'lobby' && MP.spec && !MP.racing && MP.view === 'race') setView('lobby');
  if (!prev || JSON.stringify(prev.cfg) !== JSON.stringify(st.cfg)) paintAll();
}
function hostDuties(){
  if (!MP.room) return;
  const now = Date.now();
  if (!MP.host && MP.hostMissingSince && now - MP.hostMissingSince > CONFIG.mp.hostGone && MP.st){
    // migration: the first remaining roster member (or the earliest joiner) takes over with a higher epoch
    const roster = MP.st.roster || [], live = livePeers();
    const cand = (roster.map(r => live.find(p => p.presence.pid === r.pid)).filter(Boolean)[0]) || live.slice().sort(byJoin)[0];
    if (cand && cand.sameTab){
      MP.host = true; MP.hostMissingSince = 0;
      MP.st = {...MP.st, epoch: (MP.st.epoch || 0) + 1, go: MP.st.go ? MP.st.go - MP.offset : 0};
      MP.offset = 0; push(); lobbyAd(); mpMsg('the host left; you are now hosting');
    }
  }
  if (MP.host && MP.st){
    const st = MP.st, age = now - st.created;
    if (st.status === 'lobby' && age > CONFIG.mp.inviteMin * 60e3 && !st.expired){ MP.st = {...st, expired: true}; push(); lobbyAd() }
    if (st.status === 'countdown' && now > st.go + CD_MS){ MP.st = {...st, status: 'race'}; push(); lobbyAd() }
    if ((st.status === 'race' || st.status === 'countdown') && st.match){
      ctHost();
      let res = matchState(now);
      if (res.final && MP.st.cfg.fmt === 'contest'){ ctHost(true); res = matchState(now) }      // flush pending solves first
      if (res.final){
        const order = res.order.map(r => ({pid: r.pid, place: r.place, status: r.status, pts: r.pts, i: r.i, reconnected: r.reconnected, ...(r.tb ? {s: -r.tb[0]} : {})}));
        MP.st = {...MP.st, status: 'lobby', seed: newSeed(), go: 0, result: {match: st.match, cancelled: res.cancelled, order,
          rows: res.rows.map(r => ({pid: r.pid, status: r.status})), at: now}, cfgVer: (st.cfgVer || 0) + 1};
        push(); lobbyAd(); adoptState(MP.st);
      }
    }
    if (MP.st?.expired && MP.st.status === 'lobby' && livePeers().length <= 1) leaveRoom('the invitation expired and the room was closed');
  }
}
// this page's view of the current match, from the frozen roster and the latest (or last seen) presence of each player
function matchState(now = Date.now()){
  const st = MP.st, reports = {};
  for (const r of st.roster || []){
    const s = MP.seen[r.pid], pr = s?.pr && s.pr.m === st.match ? s.pr : null;
    reports[r.pid] = {state: pr?.state || 'racing', pts: pr?.pts || 0, i: pr?.i || 0, at: pr?.at || 0, lastSeen: s?.lastSeen || st.go || now,
      present: !!s?.present, lastProgress: pr?.lp || st.go + CD_MS || now, reconnected: !!pr?.rc};
  }
  if (st.cfg.fmt === 'contest' && st.ct?.probs){
    // contest: points and tie-breaks come from the host's podium places, not from what each page reports
    for (const r of Contest.standings(st.ct.claims || {}, st.ct.probs, (st.roster || []).map(x => x.pid))) if (reports[r.pid]) Object.assign(reports[r.pid], {pts: r.pts, tb: [-r.solved, r.time], i: Math.max(reports[r.pid].i, r.solved)});
  }
  return MatchRules.resolve(st.roster || [], reports, now, {...MatchRules.POLICY, grace: CONFIG.mp.grace});
}
async function createRoom(vis, opts){
  if (!rateOK()) return mpMsg('too many rooms just now; wait a few minutes');
  MP.name = uname(); MP.j = Date.now(); MP.spec = false; MP.ready = false;
  const rname = Ident.clean($('mp-rname').value) || (MP.name + "'s room");
  for (let tries = 0; tries < 5; tries++){
    const code = newCode(vis === 'private' ? 8 : 6); if (!await openRoom(code)) return;
    await new Promise(r => setTimeout(r, 1200));
    if (livePeers().some(p => !p.sameTab)){ await MP.room.leave().catch(() => {}); continue }
    MP.host = true;
    let base = ROOM_DEFAULT(); base.diff = cfg.diff === 'adaptive' ? 'any' : cfg.diff; base.vis = vis;
    if (opts){ base = opts.rules === 'ranked' ? {...base, ...rankedCfg(opts.fmt), rules: 'ranked', vis: 'private'} : {...base, rules: 'casual', vis: opts.vis, cap: +opts.cap, fmt: opts.fmt, diff: opts.diff, n: opts.n, time: opts.time, np: opts.np, im: opts.im, hints: opts.hints} }
    MP.st = {code, name: rname.slice(0, 32), seed: newSeed(), cfg: base, cfgVer: 1, status: 'lobby', created: Date.now(), go: 0, ver: corpusId(),
      kick: [], epoch: 1, roster: [], match: null, result: null};
    push(); persist(); G.dispatch('join'); setView('lobby'); paintAll(); lobbyAd(); return;
  }
  mpMsg('could not find a free room code; try again');
}
async function joinRoom(code, rejoin, watch){
  code = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z2-9]{6}([A-Z2-9]{2})?$/.test(code)) return rejoin || watch ? mpMsg('room codes have six or eight letters or digits') : codeErr('a room code has 6 or 8 letters and digits');
  if (!rejoin && !rateOK()) return mpMsg('too many attempts just now; wait a few minutes');
  if (!rejoin){ MP.name = uname(); MP.j = Date.now(); MP.spec = !!watch; MP.ready = false }
  mpMsg('joining ' + code + '…');
  if (!await openRoom(code)) return;
  push();
  const t0 = Date.now();
  while (!MP.st && Date.now() - t0 < 6000) await new Promise(r => setTimeout(r, 250));
  if (!MP.st){ await leaveRoom(''); mpMsg(''); return codeErr('no open room with that code') }
  if (!rejoin){
    if (MP.st.expired){ await leaveRoom(''); mpMsg(''); return codeErr('that invitation has expired') }
    if (MP.st.cfg.rules === 'ranked' && MatchRules.cooldownLeft(store.rel, Date.now()) && !MP.spec){ MP.spec = true; push(); mpMsg('you left ranked matches recently: watching until the cooldown ends') }
    else if (MP.st.status !== 'lobby' && !MP.spec){ MP.spec = true; push(); mpMsg('that match has already started: you are watching') }
    else if (!MP.spec && racers().filter(p => !p.sameTab).length >= MP.st.cfg.cap){ MP.spec = true; push(); mpMsg('the room is full: you are watching') }
    else mpMsg(MP.spec ? 'watching' : '');
  }
  if (G.state !== 'RECONNECTING') G.dispatch('join');
  setView(MP.racing || (MP.spec && MP.st.status !== 'lobby') ? 'race' : 'lobby');
}
function slotHTML(p){
  const n = displayName(p), x = p.presence, idle = Date.now() - (p.updatedAt || 0) > CONFIG.mp.hb * 3;
  const ready = x.host || x.ready === MP.st.cfgVer;
  return `<div class="slot${p.sameTab ? ' me' : ''}"><div class="av">${avatarHTML(n, x.uid || x.pid)}</div><div class="nm">${esc(n)}</div>`
    + `<div class="k">${x.host ? 'host · ' : ''}${ready ? 'ready' : 'not ready'}${idle ? ' · connection lost' : ''}${x.r ? ' · ' + Math.round(x.r.rating) : ''}</div>`
    + `${MP.host && !p.sameTab ? `<button class="linkbtn" data-kick="${esc(x.pid)}">remove</button>` : ''}</div>`;
}
function renderLobby(){
  if (!MP.st || MP.view !== 'lobby') return;
  const st = MP.st, c = st.cfg, rk = c.rules === 'ranked';
  $('mp-rn').textContent = Ident.clean(st.name) || 'room'; $('mp-code').textContent = st.code; $('mp-vis').textContent = c.vis === 'private' ? 'private · not listed' : 'public · listed';
  for (const [g, k] of LOBBY_GROUPS)
    $(g).querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.v === String(c[k])); b.setAttribute('aria-pressed', b.dataset.v === String(c[k])); b.disabled = !MP.host || (rk && k !== 'rules' && k !== 'fmt') });
  $('mp-np').hidden = c.fmt !== 'contest'; timeButtons($('mp-time'), c.fmt, c); $('mp-n').hidden = c.fmt !== 'race';
  const rs = racers().sort(byJoin), sp = livePeers().filter(p => p.presence.spec);
  const ready = p => p.presence.host || p.presence.ready === st.cfgVer;
  const allReady = rs.every(ready), enough = rs.length >= 2;
  $('mp-slots').innerHTML = rs.map(slotHTML).join('') + Array.from({length: Math.max(0, Math.min(+c.cap, 30) - rs.length)}, () => '<div class="slot empty"><div class="av">·</div><div class="nm k">open</div></div>').join('');
  $('mp-specs').textContent = sp.length ? 'watching: ' + sp.map(displayName).join(', ') : '';
  $('mp-start').hidden = !MP.host; $('mp-start').disabled = !allReady || !enough || rs.length > +c.cap;
  $('mp-start').textContent = st.result ? 'start rematch' : 'start match';
  $('mp-ready').hidden = MP.host || MP.spec; $('mp-ready').classList.toggle('on', MP.ready); $('mp-ready').textContent = MP.ready ? 'ready ✓' : 'ready?';
  $('mp-spec').textContent = MP.spec ? 'join as player' : 'watch instead'; $('mp-spec').hidden = MP.host;
  $('mp-wait').textContent = !enough ? 'waiting for at least two players' : !allReady ? 'waiting for everyone to be ready' : MP.host ? 'everyone is ready' : 'waiting for the host to start';
  if (st.expired) $('mp-wait').textContent = 'invitation expired · waiting for host';
  $('mp-rk').hidden = !rk; $('mp-rk').textContent = rk ? rankedText(c.fmt) : '';
  $('mp-last').innerHTML = st.result ? resultHTML(st.result) : '';
}
function renderPeers(){
  if (!MP.room) return;
  if (MP.view === 'lobby') renderLobby();
  if (MP.racing || MP.spec){
    const st = MP.st; if (!st) return;
    const N = +st.cfg.n, timed = st.cfg.fmt === 'timed', live = livePeers(), now = Date.now();
    const rows = (st.roster || []).filter(r => r.pid !== MP.pid).map(r => ({r, p: live.find(q => q.presence.pid === r.pid), s: MP.seen[r.pid]}))
      .map(o => ({name: MP.names.get(o.r.pid) || Ident.clean(o.r.name) || 'player', pr: (o.s?.pr?.m === st.match ? o.s.pr : null) || {i: 0, pts: 0}, present: !!o.p, upd: o.p?.updatedAt || 0}))
      .sort((a, b) => (b.pr.pts || 0) - (a.pr.pts || 0));
    $('opp').innerHTML = rows.map(o => {
      const pr = o.pr, idle = o.present && now - o.upd > CONFIG.mp.idle && pr.state === 'racing';
      const tag = pr.state === 'done' ? ' · done' : pr.state === 'conceded' ? ' · conceded' : pr.state === 'abandoned' ? ' · left' : !o.present ? ' · disconnected' : idle ? ' · idle' : '';
      const ctst = st.cfg.fmt === 'contest', np = st.ct?.probs?.length || +st.cfg.np || 5;
      const w = ctst ? Math.min(100, (pr.i || 0) / np * 100) : timed ? Math.min(100, (pr.pts || 0) / 20) : Math.min(100, (pr.i || 0) / N * 100);
      return `<div class="op"><span class="nm">${esc(o.name)}</span><span class="tr"><i style="width:${w}%"></i></span><span>${ctst ? (pr.i || 0) + '/' + np + ' solved' : timed ? (pr.i || 0) + ' done' : (pr.i || 0) + '/' + N} · ${pr.pts || 0} pts${tag}</span></div>`;
    }).join('');
  }
  if ($('over').classList.contains('show')) mpStandings();
}
$('mp-slots').addEventListener('click', e => { const b = e.target.closest('[data-kick]'); if (!b || !MP.host) return; MP.st = {...MP.st, kick: [...(MP.st.kick || []), b.dataset.kick].slice(-50)}; push() });
const STATUS_TXT = {NORMAL_COMPLETION: 'finished', WALKOVER: 'won by walkover', VOLUNTARY_CONCESSION: 'conceded', VOLUNTARY_ABANDONMENT: 'left',
  DISCONNECT_TIMEOUT: 'disconnected', AFK_TIMEOUT: 'inactive', NETWORK_DISCONNECTION: 'reconnecting', RACING: 'racing', MATCH_CANCELLED: 'cancelled'};
function resultHTML(res){
  const nm = pid => MP.names.get(pid) || Ident.clean((MP.st?.roster || []).find(r => r.pid === pid)?.name) || 'player';
  if (res.cancelled) return '<span class="k">last match: cancelled (no meaningful play), unrated</span>';
  const ctst = res.order.some(r => r.s != null);
  return `<span class="k">last match · ${ctst ? 'contest · unofficial: places assigned by the host page' : 'peer-reported, not verified'}</span>` + res.order.map(r => `<div>${r.place}. ${esc(nm(r.pid))}${r.pid === MP.pid ? ' (you)' : ''} · ${r.pts} pts${r.s != null ? ` · ${r.s} solved` : ''} · ${STATUS_TXT[r.status] || ''}${r.reconnected ? ' · reconnected' : ''}</div>`).join('');
}
function mpStandings(){
  if (cfg.mode !== 'multi' || !MP.st){ $('r-mp').innerHTML = ''; return }
  const st = MP.st, res = st.result && st.result.match === MP.pr?.m ? st.result : null;
  if (res){ $('r-mp').innerHTML = resultHTML(res) + (MP.rated ? `<div class="rk">${esc(MP.rated)}</div>` : ''); const me_ = res.order.find(r => r.pid === MP.pid); if (lastResult && me_) lastResult.place = [me_.place, res.order.length]; return }
  if (!st.roster?.length){ $('r-mp').innerHTML = ''; return }
  const ms = matchState();
  $('r-mp').innerHTML = '<span class="k">match in progress · waiting for every player to finish, concede or time out</span>'
    + ms.rows.map(r => `<div>${esc(MP.names.get(r.pid) || Ident.clean((st.roster.find(x => x.pid === r.pid) || {}).name) || 'player')}${r.pid === MP.pid ? ' (you)' : ''} · ${r.pts} pts · ${STATUS_TXT[r.status] || ''}</div>`).join('')
    + (MP.rated ? `<div class="rk">${esc(MP.rated)}</div>` : '');
}
function mpProgress(done){
  if (cfg.mode !== 'multi' || !MP.room || !round || MP.spec || !MP.pr) return;
  const ctDone = runCfg?.contest && CT.on && ctNext() < 0;
  const state = MP.pr.state !== 'racing' ? MP.pr.state : (done || ctDone || (runCfg?.n > 0 && round.list.length >= runCfg.n) || (runCfg?.timed && Clock.expired(matchDL))) ? 'done' : 'racing';
  const cs = runCfg?.contest ? ctScore() : null;
  MP.pr = {...MP.pr, i: cs ? Object.keys(CT.sv).length : round.list.length, pts: cs ? cs.pts : round.pts, state, at: state !== 'racing' ? (MP.pr.at || Date.now()) : 0, lp: Date.now(), wpm: wpm(), acc: accP(), h: round.hints,
    ...(runCfg?.contest ? {sv: {...CT.sv}} : {})};
  push(); persist();
}
// the player gives up: concede (stays a normal loss) or abandonment (left the match)
function forfeitSelf(kind){
  if (!MP.pr || MP.pr.state !== 'racing') return;
  MP.pr = {...MP.pr, state: kind, at: Date.now()}; push(); persist();
  const st = MP.st, meaningful = (st.roster || []).some(r => (MP.seen[r.pid]?.pr?.m === st.match && (MP.seen[r.pid].pr.i || 0) > 0)) || round?.list.length > 0;
  const status = kind === 'conceded' ? 'VOLUNTARY_CONCESSION' : 'VOLUNTARY_ABANDONMENT';
  relIncident(status, st.match, {sinceStart: Date.now() - (st.go + CD_MS), progress: round?.list.length || 0}, st.cfg.rules === 'ranked');
  // a forfeit is a loss to every opponent; applied now so closing the page cannot avoid it (unless nothing was played)
  if (st.rated && st.rated[MP.pid] && st.cfg.fmt === 'contest'){
    if (meaningful) mcApply(st.match, Object.entries(st.rated).map(([pid, o]) => pid === MP.pid ? {id: 'me', rank: 2} : {id: o.uid, mu: o.mu, sigma: o.sigma, rank: 1}));
    else mcClearPending(st.match);
  } else if (st.rated && st.rated[MP.pid]){
    if (meaningful) rtApply(st.match, Object.entries(st.rated).filter(([pid]) => pid !== MP.pid).map(([, o]) => ({opp: o.uid, rating: o.rating, rd: o.rd, score: 0})));
    else rtClearPending(st.match);
  }
}
function relIncident(status, match, ctx, rankedMatch){
  store.relSeen = store.relSeen || {};
  if (store.relSeen[match]) return; 
  if (!MatchRules.qualifies(status, ctx)) return;
  const r = MatchRules.record(store.rel, status, rankedMatch, Date.now()); store.rel = r.hist;
  store.relSeen[match] = 1; const ks = Object.keys(store.relSeen); if (ks.length > 100) delete store.relSeen[ks[0]];
  save(); note(r.cooldown ? `left a match: ranked rooms paused for ${Math.round(r.cooldown / 1000)} s` : 'left a match: this is a warning');
}
function applyResult(res){
  MP.applied[res.match] = true;
  const st = MP.st, mine = res.order.find(r => r.pid === MP.pid), row = (res.rows || []).find(r => r.pid === MP.pid);
  if (MP.pr?.m === res.match){
    if (row && MatchRules.qualifies(row.status, {})) relIncident(row.status, res.match, {}, st.cfg.rules === 'ranked');
    if (mine && (mine.status === 'NORMAL_COMPLETION' || mine.status === 'WALKOVER')){ store.rel = MatchRules.complete(store.rel); save() }
    const rated = st.rated || MP.ratedFrozen;
    if (rated && rated[MP.pid] && st.cfg.fmt === 'contest'){
      if (res.cancelled) mcClearPending(res.match); else if (mine) mcApply(res.match, mcField(rated, res.order));
    } else if (rated && rated[MP.pid]){
      if (res.cancelled) rtClearPending(res.match);
      else if (mine) rtApply(res.match, MatchRules.scoresFor(res.order, MP.pid).filter(g => rated[g.pid]).map(g => ({opp: rated[g.pid].uid, rating: rated[g.pid].rating, rd: rated[g.pid].rd, score: g.score})));
    }
    // the match is decided: a player still racing (walkover) stops here
    if (G.inRun()) complete();
  }
  MP.racing = false; mpStandings(); if (MP.view === 'lobby') renderLobby();
}
async function beginRace(skipTo = 0, resume){
  const st = MP.st;
  MP.racing = true; MP.rated = null; MP.ready = false; MP.ratedFrozen = st.rated || null;
  MP.pr = {m: st.match, i: skipTo, pts: resume?.pts || 0, state: 'racing', at: 0, lp: Date.now(), rc: !!resume};
  setView('race'); push();
  MP.startLocal = Clock.now() + (st.go - MP.offset + CD_MS - Date.now());
  if (st.rated && st.rated[MP.pid]){ const opp = Object.entries(st.rated).filter(([pid]) => pid !== MP.pid).map(([, o]) => o); if (st.cfg.fmt === 'contest') mcEscrow(st.match, opp); else rtEscrow(st.match, opp) }
  await startRound({skipToIndex: skipTo, resume: !!resume});
  if (resume && round){ round.pts = resume.pts || 0; for (let i = 0; i < skipTo; i++) round.list.push({kind: 'earlier', e: '', p: ['', '', ''], D: 0, pts: 0, I: 0}); upd() }
  renderPeers();
}
$('mp-create').onclick = () => { cfgPanel(false); $('mp-cfgpanel').hidden = true; createRoom(NC.rules === 'ranked' ? 'private' : NC.vis, {...NC}) };
$('mp-join').onclick = () => joinRoom($('mp-joincode').value);
$('mp-joincode').addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); joinRoom($('mp-joincode').value) } });
$('mp-leave').onclick = () => leaveRoom('');
$('mp-copycode').onclick = () => copyText(MP.code, 'room code copied');
$('mp-copylink').onclick = () => copyText(APP_URL + '#room-' + MP.code.toLowerCase(), 'invite link copied');
$('mp-ready').onclick = () => {
  if (!MP.st) return;
  if (!MP.ready && MP.st.cfg.rules === 'ranked' && MatchRules.cooldownLeft(store.rel, Date.now())) return mpMsg('ranked play is paused for you for ' + Math.ceil(MatchRules.cooldownLeft(store.rel, Date.now()) / 1000) + ' s');
  MP.ready = !MP.ready; G.dispatch(MP.ready ? 'ready' : 'unready'); push(); renderLobby();
};
$('mp-spec').onclick = () => {
  if (!MP.spec && !MP.host){ MP.spec = true; MP.ready = false; G.dispatch('unready') }
  else if (MP.spec && racers().filter(p => !p.sameTab).length < MP.st.cfg.cap && MP.st.status === 'lobby') MP.spec = false;
  else if (MP.spec) return mpMsg('the room is full or playing');
  push(); renderLobby();
};
$('mp-start').onclick = () => {
  if (!MP.host || !MP.st || MP.st.status !== 'lobby') return;
  const st = MP.st, rs = racers().sort(byJoin);
  if (rs.length < 2) return mpMsg('at least two players are needed');
  if (!rs.every(p => p.presence.host || p.presence.ready === st.cfgVer)) return mpMsg('not everyone is ready');
  if (st.cfg.rules === 'ranked' && MatchRules.cooldownLeft(store.rel, Date.now())) return mpMsg('ranked play is paused for you for a moment');
  const roster = rs.slice(0, +st.cfg.cap).map(p => ({pid: p.presence.pid, uid: p.presence.uid || null, name: Ident.clean(p.presence.name)}));
  const rk = st.cfg.rules === 'ranked', ctst = st.cfg.fmt === 'contest';
  if (rk && ctst && roster.length < 3) return mpMsg('a ranked contest needs at least three players');
  const rated = rk && !ctst && roster.length === 2 ? Object.fromEntries(rs.filter(p => p.presence.uid && p.presence.r && roster.some(r => r.pid === p.presence.pid)).map(p => [p.presence.pid, {uid: p.presence.uid, rating: p.presence.r.rating, rd: p.presence.r.rd}]))
    : rk && ctst ? Object.fromEntries(rs.filter(p => p.presence.uid && p.presence.mc && roster.some(r => r.pid === p.presence.pid)).map(p => [p.presence.pid, {uid: p.presence.uid, mu: p.presence.mc.mu, sigma: p.presence.mc.sigma}])) : null;
  // a ranked match starts only once every player's rating is known, so it can never silently start unrated
  if (rk && (!rated || Object.keys(rated).length !== roster.length)) return mpMsg('waiting for every player\'s rating to load; press start again in a moment');
  MP.st = {...st, status: 'countdown', go: Date.now(), round: (st.round || 0) + 1, match: crypto.randomUUID(), roster, rated: rated && Object.keys(rated).length === roster.length ? rated : null, ct: null, result: null};
  push(); persist(); lobbyAd(); beginRace();
};
const LOBBY_GROUPS = [['mp-rules', 'rules'], ['mp-fmt', 'fmt'], ['mp-hints', 'hints'], ['mp-cap', 'cap'], ['mp-diff', 'diff'], ['mp-n', 'n'], ['mp-time', 'time'], ['mp-np', 'np']];
for (const [g, k] of LOBBY_GROUPS) $(g).addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !MP.host || b.disabled || b.hidden || MP.st.status !== 'lobby') return;
  let c = {...MP.st.cfg, [k]: k === 'cap' ? +b.dataset.v : b.dataset.v};
  if (k === 'fmt' && !(c.fmt === 'contest' ? CONFIG.mp.contestTimes : CONFIG.mp.timedTimes).includes(+c.time)) c.time = c.fmt === 'contest' ? '600' : '120';
  if (c.rules === 'ranked' && (k === 'rules' || k === 'fmt')) c = {...c, ...rankedCfg(c.fmt)};
  if (k === 'rules' && b.dataset.v === 'casual' && c.cap === 2) c.cap = CONFIG.mp.capDefault;
  MP.st = {...MP.st, cfg: c, cfgVer: (MP.st.cfgVer || 0) + 1}; push(); renderLobby(); paintAll(); lobbyAd();   // any change resets ready checks
});
$('b-concede').onclick = () => askConfirm('concede this match? it counts as a loss and you can leave straight away', 'concede', () => {
  forfeitSelf('conceded'); if (G.dispatch('concede')) { G.dispatch('results'); showForfeitResults('you conceded') }
});
function showForfeitResults(t){
  $('r-title').textContent = t; $('r-sub').textContent = 'the match continues for the others · peer-reported, not verified';
  $('r-list').innerHTML = ''; $('r-lb').hidden = true; $('r-mp').hidden = false; mpStandings(); $('sharerow').hidden = true;
  $('r-again').textContent = 'back to room'; $('r-again').insertAdjacentHTML('beforeend', '<kbd>↵</kbd>');
  $('over').classList.add('show'); $('r-again').focus(); MP.racing = false; setView('race');
}

// ---- contest play (contest.js). The problems are cards A, B, C… above the answer box, in a fixed order. Each problem
// has its own textarea (its own text, caret, selection and browser undo history), so moving between problems never
// loses a draft; a reward changing (someone else solving first) never touches the draft either. The match clock
// keeps running whatever is selected. Solves are reported in this page's presence ({problem: ms since the start});
// the host turns them into podium places (Contest.sequence) and publishes them in the room state.
const CT = {on: false, match: null, probs: [], x: {}, cur: 0, st: {}, tas: {}, sv: {}};
let baseInp = null;
function ctSetup(items, resume){
  baseInp = baseInp || $('inp');
  CT.on = true; CT.match = MP.st?.match || null; CT.st = {}; CT.tas = {};
  CT.probs = Contest.problemSet(items.map((x, k) => { const D = diff(x.T); return {id: x.id, D, base: baseOf(D, x.T), k} }));
  CT.x = Object.fromEntries(CT.probs.map(p => [p.L, items[p.k]]));
  const saved = ss.get('ltx-ct'), keep = saved && saved.match === CT.match ? saved : null;
  CT.sv = {...((resume || keep) && MP.pr?.m === CT.match ? MP.pr.sv || {} : {}), ...(keep?.sv || {})};
  baseInp.removeAttribute('id'); baseInp.hidden = true;
  for (const p of CT.probs){
    const ta = baseInp.cloneNode(false); ta.removeAttribute('id'); ta.hidden = true; ta.value = keep?.d?.[p.L] || ''; ta.dataset.ct = p.L;
    ta.setAttribute('aria-label', 'answer for problem ' + p.L); baseInp.parentNode.insertBefore(ta, baseInp.nextSibling); CT.tas[p.L] = ta;
  }
  const first = CT.probs.findIndex(p => CT.sv[p.L] == null); CT.cur = first < 0 ? 0 : first;
  const ta0 = CT.tas[CT.probs[CT.cur]?.L]; if (ta0){ ta0.id = 'inp'; ta0.hidden = false }     // there is always exactly one #inp
  $('ct').hidden = false; ctRender();
}
function ctClear(){
  if (!CT.on && !baseInp) return;
  for (const ta of Object.values(CT.tas)) ta.remove();
  if (baseInp){ baseInp.id = 'inp'; baseInp.hidden = false }
  Object.assign(CT, {on: false, probs: [], x: {}, st: {}, tas: {}, sv: {}, cur: 0}); $('ct').hidden = true; $('ct').innerHTML = '';
}
// the next open problem after the current one (cyclic); the current one only if it is the last open one; −1 if none
function ctNext(){
  const n = CT.probs.length;
  for (let k = 1; k <= n; k++){ const i = (CT.cur + k) % n; if (CT.sv[CT.probs[i].L] == null) return i }
  return -1;
}
// keep this problem's state (the textarea itself keeps text, caret, selection and undo)
function ctSave(){
  if (!CT.on || !cur?.ct) return;
  CT.st[cur.ct] = {...(CT.st[cur.ct] || {}), ES, revealed, revealedList: revealedList.slice(), pasted};
  ctPersist();
}
function ctPersist(){ if (CT.on) ss.set('ltx-ct', {match: CT.match, sv: CT.sv, d: Object.fromEntries(Object.entries(CT.tas).map(([L, ta]) => [L, ta.value.slice(0, 1500)])), at: Date.now()}) }
// called by present() for the selected problem: show its textarea and restore its editing statistics and hints
function ctAttach(){
  const p = CT.probs[CT.cur], L = p.L, ta = CT.tas[L], was = $('inp');
  if (was && was !== ta){ was.removeAttribute('id'); was.hidden = true }
  ta.id = 'inp'; ta.hidden = false; cur.ct = L;
  const sv = CT.st[L];
  if (sv?.ES){ ES = sv.ES; revealed = sv.revealed; revealedList = sv.revealedList || []; pasted = !!sv.pasted; drawHintline() }
  else { ES = Editor.session(); ES.prev = ta.value }
  prevVal = ta.value; KS.entered = ES.ins; KS.deleted = ES.del; typed = ES.ins;
  ta.rows = Math.min(8, Math.max(1, (ta.value.match(/\n/g) || []).length + 1));
  const h = ta.value.trim() ? kh(ta.value) : ''; $('pv').innerHTML = h ? h.replace('class="katex-display"', 'class=""') : ta.value.trim() ? '<span style="color:var(--dim)">…</span>' : '';
  $('tag').textContent = `problem ${L} · ` + tagText();
  ctRender();
}
function ctSwitch(i){
  if (!CT.on || G.state !== 'ACTIVE' || i === CT.cur || !CT.probs[i]) return;
  if (CT.sv[CT.probs[i].L] != null) return note('problem ' + CT.probs[i].L + ' is solved');
  exitHintMode(false); ctSave(); CT.cur = i;
  if (G.dispatch('switch')) present();
}
// what a card shows: identifier, difficulty, base reward, reward available now, podium places taken, own status
function ctRender(){
  if (!CT.on) return;
  const st = MP.st, claims = st?.ct?.claims || {}, nm = pid => pid === MP.pid ? 'you' : MP.names.get(pid) || Ident.clean((st?.roster || []).find(r => r.pid === pid)?.name) || 'player';
  $('ct').innerHTML = CT.probs.map((p, i) => {
    const c = Contest.card(p, claims, MP.pid, {solved: CT.sv[p.L] != null, draft: !!CT.tas[p.L]?.value.trim()});
    const pod = [0, 1, 2].map(k => c.claimed[k] ? `${k + 1} ${esc(nm(c.claimed[k]))}` : `${k + 1} —`).join(' · ');
    const me_ = c.status === 'placed' ? (c.place < 3 ? `you: place ${c.place + 1}` : 'you: solved, no reward left') : c.status === 'reported' ? 'you: solved, waiting for the host' : c.status === 'draft' ? 'you: draft' : 'you: not started';
    return `<button data-ct="${i}" class="${i === CT.cur ? 'on' : ''}${CT.sv[p.L] != null ? ' done' : ''}" aria-pressed="${i === CT.cur}">`
      + `<b>${p.L} · ${esc(tier(p.D))}</b><span class="rw">${c.now === p.base ? `${p.base} pts` : `${p.base} pts · now ${c.now}`}</span><span>${pod}</span><span>${me_}</span></button>`;
  }).join('');
}
$('ct').addEventListener('mousedown', e => { if (e.target.closest('[data-ct]')) e.preventDefault() });   // keep the caret in the answer box
$('ct').addEventListener('click', e => { const b = e.target.closest('[data-ct]'); if (!b) return; ctSwitch(+b.dataset.ct); focusIn() });
// own contest points and solves as the host has assigned them
function ctScore(pid = MP.pid){
  const st = MP.st; if (!st?.ct?.probs) return {pts: 0, solved: 0, time: 0};
  return Contest.standings(st.ct.claims || {}, st.ct.probs, (st.roster || []).map(r => r.pid)).find(r => r.pid === pid) || {pts: 0, solved: 0, time: 0};
}
// the podium changed: this player's contest points follow the host's places (shown and reported)
function ctSync(){
  if (!CT.on || !MP.pr || MP.pr.m !== MP.st?.match || !round) return;
  const sc = ctScore(); round.pts = sc.pts; upd();
  if (sc.pts !== MP.pr.pts){ MP.pr = {...MP.pr, pts: sc.pts}; push(); persist() }
}
// host: sequence the players' solve reports into podium places (idempotent; carried across host migration)
function ctHost(final = false){
  const st = MP.st;
  if (!MP.host || !st || st.cfg.fmt !== 'contest' || !st.match || !(st.status === 'race' || st.status === 'countdown')) return false;
  const probs = st.ct?.probs || (CT.on && CT.match === st.match ? CT.probs.map(({L, id, D, base}) => ({L, id, D, base})) : null);
  if (!probs) return false;
  const reports = {};
  for (const r of st.roster || []){ const pr = MP.seen[r.pid]?.pr; if (pr?.m === st.match && pr.sv) reports[r.pid] = pr.sv }
  if (CT.on && CT.match === st.match && (st.roster || []).some(r => r.pid === MP.pid)) reports[MP.pid] = {...CT.sv};
  const r = Contest.sequence(st.ct || Contest.fresh(), reports, (st.roster || []).map(x => x.pid), probs, +st.cfg.time * 1000, Date.now(), final);
  if (!r.changed && st.ct?.probs) return false;
  MP.st = {...st, ct: {...r.state, probs}}; push(); persist(); ctRender(); ctSync(); return true;
}

// ---- unofficial ranked ratings (Glicko-2, glicko2.js). One rating period = one UTC day. Ranked rooms are one-on-one.
// Each client updates only its own rating document. At the countdown it first writes a pending loss ("escrow") for the
// match; the real result replaces it. If the page closes before a result, the pending loss is applied the next time
// the game loads (after 20 minutes), so closing the page does not avoid a loss. All of this runs in players' browsers:
// a modified client can skip it, so these ratings are labelled unofficial.
const RT = {doc: null, loaded: false, busy: false, q: Promise.resolve()};
const dayOf = t => Math.floor(t / 864e5);
function rtState(d){
  const G2 = window.Glicko2; d = d || {}; const base = d.base || G2.newPlayer();
  return {base, day: d.day ?? dayOf(Date.now()), games: d.games || [], peak: d.peak || base.rating, hist: d.hist || [], w: d.w || 0, l: d.l || 0, dr: d.dr || 0, n: d.n || 0, ids: d.ids || [], name: d.name || '', pending: d.pending || null, mc: d.mc || null, recent: d.recent || []};
}
// close any finished periods: the stored day's games, then one empty period per idle day
function rtRoll(s, now = Date.now()){
  const G2 = window.Glicko2, today = dayOf(now);
  while (s.day < today){
    s.base = G2.rate(s.base, G2.periodGames(s.games, CONFIG.mp.perOpp, s.base, CONFIG.mp.maxE)); s.games = [];
    s.hist = [...s.hist, {day: s.day, rating: Math.round(s.base.rating), rd: Math.round(s.base.rd)}].slice(-120); s.day++;
    if (s.day < today - 400) s.day = today - 1;           // very long absence: RD is capped anyway
  }
  return s;
}
RT.cur = () => { if (!window.Glicko2) return null; const s = rtRoll(rtState(RT.doc)); const now = window.Glicko2.rate(s.base, window.Glicko2.periodGames(s.games, CONFIG.mp.perOpp, s.base, CONFIG.mp.maxE)); return {rating: s.games.length ? now.rating : s.base.rating, rd: s.games.length ? now.rd : window.Glicko2.rate(s.base, []).rd} };
async function rtLoad(){
  if (!LB.db || RT.loaded) return;
  try { const snap = await LB.db.doc('ratings/' + LB.uid).get(); RT.doc = snap.exists ? {...snap.data()} : null; RT.loaded = true } catch { return }
  const p = RT.doc?.pending;
  if (p && Date.now() - p.at > CONFIG.mp.escrowMs && !(RT.doc.ids || []).includes(p.match)) await rtApply(p.match, p.opp.map(o => ({opp: o.uid, rating: o.rating, rd: o.rd, score: 0})), true);
  const q = RT.doc?.mc?.pending;
  if (q && Date.now() - q.at > CONFIG.mp.escrowMs && !(RT.doc.mc.ids || []).includes(q.match)) await mcApply(q.match, [...q.field.map(o => ({...o, rank: 1})), {id: 'me', rank: 2}], true);
}
// writes to the rating document run one at a time
const rtSerial = f => (RT.q = RT.q.then(f, f));
RT.saveName = () => rtSerial(async () => { if (!LB.db) return; await rtLoad(); const s = rtState(RT.doc); s.name = uname(); RT.doc = s; try { await LB.db.doc('ratings/' + LB.uid).set(s) } catch {} ; try { const r = LB.db.doc('surv/' + LB.uid), x = await r.get(); if (x.exists) await r.set({...x.data(), name: s.name}) } catch {} });
const rtEscrow = (match, opp) => rtSerial(async () => {
  if (!LB.db) return; await rtLoad(); const s = rtRoll(rtState(RT.doc)); if (s.ids.includes(match)) return;
  s.pending = {match, at: Date.now(), opp: opp.map(o => ({uid: o.uid, rating: o.rating, rd: o.rd}))}; RT.doc = s;
  try { await LB.db.doc('ratings/' + LB.uid).set(s) } catch {}
});
const rtClearPending = match => rtSerial(async () => {
  if (!LB.db) return; await rtLoad(); const s = rtState(RT.doc); if (s.pending?.match !== match) return; s.pending = null; RT.doc = s;
  try { await LB.db.doc('ratings/' + LB.uid).set(s) } catch {}
});
const rtApply = (match, games, silent) => rtSerial(async () => {
  try {
    if (!LB.db || !games.length) return; await rtLoad(); const s = rtRoll(rtState(RT.doc)); if (s.ids.includes(match)) return;   // a match applies once
    const b0 = RT.doc ? RT.cur() : {rating: 1500, rd: 350}, n0 = s.n || 0, before = Math.round(b0.rating);
    // v9 rolling cap: at most perOpp7 rated games against the same opponent in any 7 days (on top of perOpp per day);
    // further games are recorded with x: 1 and not rated, so two accounts cannot farm each other by volume
    const wk = Date.now() - 7 * 864e5; s.recent = (s.recent || []).filter(r => r.at > wk);
    for (const g of games){ const capped = s.recent.filter(r => r.id === g.opp).length >= CONFIG.mp.perOpp7;
      s.games.push({match, id: g.opp, rating: g.rating, rd: g.rd, score: g.score, ...(capped ? {x: 1} : {})}); s.recent.push({id: g.opp, at: Date.now()}) }
    s.ids = [...s.ids, match].slice(-200); s.n++;
    const sc = games.reduce((a, g) => a + g.score, 0) / games.length; if (sc > .5) s.w++; else if (sc < .5) s.l++; else s.dr++;
    if (s.pending?.match === match) s.pending = null;
    s.name = uname(); RT.doc = s;
    const after = RT.cur(); s.peak = Math.max(s.peak, Math.round(after.rating)); RT.doc = s;
    await LB.db.doc('ratings/' + LB.uid).set(s);
    const prov = window.Glicko2.provisional(after);
    let tt = '';
    try { const t = await tcrMp(match, {rating: b0.rating, rd: b0.rd, n: n0}, {rating: after.rating, rd: after.rd, n: s.n}); if (t) tt = ' · ' + tcrText(t.after, t.before) } catch {}
    if (!silent) MP.rated = `unofficial rating ${before} → ${Math.round(after.rating)} (${after.rating >= before ? '+' : ''}${Math.round(after.rating) - before})${prov ? ' · provisional' : ''}${tt}`;
  } catch { if (!silent) MP.rated = 'rating could not be saved' }
  mpStandings();
});

// ---- unofficial contest rating M_C (plrate.js, Weng–Lin Plackett–Luce). Kept in the same rating document as M_T
// (field mc) and updated only by ranked contests, one joint update per contest; casual rooms never change it. Same
// escrow rule as M_T: a pending last place is written at the start and replaced by the real result.
const MC = {cur: () => { const m = RT.doc?.mc; return m ? {mu: m.mu, sigma: m.sigma, n: m.n || 0} : {...PLRate.fresh()} }};
const mcDoc = s => (s.mc = s.mc || {...PLRate.fresh(), ids: [], peak: PLRate.P.mu0, hist: [], pending: null, v: PLRate.VERSION});
const mcEscrow = (match, field) => rtSerial(async () => {
  if (!LB.db) return; await rtLoad(); const s = rtState(RT.doc), m = mcDoc(s); if (m.ids.includes(match)) return;
  m.pending = {match, at: Date.now(), field: field.map(o => ({id: o.uid, mu: o.mu, sigma: o.sigma}))}; RT.doc = s;
  try { await LB.db.doc('ratings/' + LB.uid).set(s) } catch {}
});
const mcClearPending = match => rtSerial(async () => {
  if (!LB.db) return; await rtLoad(); const s = rtState(RT.doc); if (s.mc?.pending?.match !== match) return; s.mc.pending = null; RT.doc = s;
  try { await LB.db.doc('ratings/' + LB.uid).set(s) } catch {}
});
// field: [{id, mu, sigma, rank}] for the opponents plus {id: 'me', rank}
const mcApply = (match, field, silent) => rtSerial(async () => {
  try {
    if (!LB.db || field.length < 2) return; await rtLoad(); const s = rtState(RT.doc), m = mcDoc(s); if (m.ids.includes(match)) return;
    const before = Math.round(m.mu), me_ = PLRate.rateMe(field.map(f => f.id === 'me' ? {...f, mu: m.mu, sigma: m.sigma} : f));
    m.mu = me_.mu; m.sigma = me_.sigma; m.n = (m.n || 0) + 1; m.ids = [...m.ids, match].slice(-200); m.peak = Math.max(m.peak || 0, Math.round(m.mu));
    m.hist = [...(m.hist || []), {at: Date.now(), mu: Math.round(m.mu), sigma: Math.round(m.sigma)}].slice(-120);
    if (m.pending?.match === match) m.pending = null; s.name = uname(); RT.doc = s;
    await LB.db.doc('ratings/' + LB.uid).set(s);
    if (!silent) MP.rated = `unofficial contest rating ${before} → ${Math.round(m.mu)} (${signed(m.mu - before)})${m.n < 5 ? ' · provisional' : ''}`;
  } catch { if (!silent) MP.rated = 'rating could not be saved' }
  mpStandings();
});
const mcField = (rated, order) => Object.entries(rated).map(([pid, o]) => ({id: pid === MP.pid ? 'me' : o.uid, mu: o.mu, sigma: o.sigma, rank: (order.find(r => r.pid === pid) || {place: 99}).place}));

// ---------------------------------------------------------------- confirmation (abandon, concede, restart)
// An in-page dialog, not a browser modal: competitive clocks keep running while it is open.
let confirmAct = null;
function askConfirm(text, okLabel, act){
  confirmAct = act; $('cf-text').textContent = text; $('cf-ok').textContent = okLabel; $('confirm').hidden = false; $('cf-no').focus();
}
function hideConfirm(){ $('confirm').hidden = true; confirmAct = null }
$('cf-no').onclick = () => { hideConfirm(); focusIn() };
$('cf-ok').onclick = () => { const a = confirmAct; hideConfirm(); if (a) a() };
$('confirm').addEventListener('keydown', e => { if (e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); hideConfirm(); focusIn() } });
// leaving a competitive run in progress needs confirmation; casual runs just end
// casual survival can be left or restarted freely; a rated attempt and a race in progress need a confirmation
const casualSurvRun = () => G.inRun() && runCfg?.mode === 'survival' && !runCfg.rated;
function guardLeave(text, act){
  if (G.inRun() && runCfg?.rated) return askConfirm(RATED_LEAVE, 'leave', () => { abandonRun(); act() });
  if (casualSurvRun()){ abandonRun(); return act() }
  if (competitiveRun() || (cfg.mode === 'multi' && MP.racing && !MP.spec)) return askConfirm(text, 'leave', () => { abandonRun(); act() });
  act();
}
const RATED_LEAVE = 'leave this rated attempt? it counts as a finished run: the equation on screen and every remaining life count as misses';
function abandonRun(){
  if (G.inRun() && runCfg?.rated) ratedFinish('abandoned', 'left the run');
  if (cfg.mode === 'multi' && MP.racing && MP.pr?.state === 'racing') forfeitSelf('abandoned');
  if (G.inRun()) G.dispatch('abandon');
  $('over').classList.remove('show');
}

// ---------------------------------------------------------------- input plumbing + settings
function focusIn(){ if ($('over').classList.contains('show') || $('prof').classList.contains('show') || !$('confirm').hidden || hintMode || G.state !== 'ACTIVE') return; $('inp').focus({preventScroll: true}) }

$('stage').addEventListener('click', () => { if (!hintMode) focusIn() });
document.addEventListener('keydown', e => {
  if ($('prof').classList.contains('show') || !$('confirm').hidden) return;
  if (e.repeat && (e.key === 'Escape' || e.key === 'Tab' || e.key === 'Enter')) { e.preventDefault(); return }   // held keys never repeat actions
  if ($('over').classList.contains('show')){ if (e.key === 'Enter' && !/^(BUTTON|INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)){ e.preventDefault(); again() } return }
  if (/^(mp-name|mp-joincode|mp-rname|pf-fb)$/.test(document.activeElement?.id)) return;
  if (G.state === 'CONFIGURATION'){ if (e.key === 'Enter'){ e.preventDefault(); startFromConfig() } return }
  if (hintMode){
    if (/^Arrow/.test(e.key)){ e.preventDefault(); return hintNav(e.key) }
    if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); return reveal(sel) }
    if (e.key === 'Escape' || e.key === 'Tab'){ e.preventDefault(); return exitHintMode() }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey){ exitHintMode() }   // typing returns to the answer box
    return;
  }
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)){ e.preventDefault(); return restart() }
  if (G.state !== 'ACTIVE') { if (e.key === 'Escape') e.preventDefault(); return }   // shortcuts act only on a live expression; Tab moves focus normally
  if (e.key === 'Tab'){ e.preventDefault(); enterHintMode() }
  else if (e.key === 'Escape'){ e.preventDefault(); skip() }
});
$('b-hint').onclick = e => { e.stopPropagation(); hintMode ? exitHintMode() : enterHintMode() };
$('b-skip').onclick = () => { skip(); focusIn() };
$('b-new').onclick = () => restart();
$('b-start').onclick = () => startFromConfig();
// a rated attempt starts only from the configuration screen, after an explicit commit
function startFromConfig(){ if (surv() && cfg.sfmt === 'rated') return ratedStart(); startRound() }
function restart(){
  if (cfg.mode === 'multi') return note('in a room, the host starts each match');
  if (G.state === 'VALIDATING') return;                                     // never restart while an answer is being scored
  if (G.inRun() && runCfg?.rated) return askConfirm(RATED_LEAVE, 'end attempt', () => { abandonRun(); G.dispatch('configure'); showConfig() });
  if (casualSurvRun()){ abandonRun(); G.dispatch('configure'); return startRound() }
  if (competitiveRun()) return askConfirm('restart? this run will be abandoned and not recorded', 'restart', () => { abandonRun(); G.dispatch('configure'); startRound() });
  if (competitiveSolo()){ if (G.inRun()) abandonRun(); if (G.state !== 'CONFIGURATION') G.dispatch('configure'); if (surv() && cfg.sfmt === 'rated') return showConfig(); return startRound() }
  startRound();
}
function again(){
  $('over').classList.remove('show');
  if (cfg.mode === 'multi'){
    MP.racing = false; MP.ready = false;
    if (MP.room){ G.dispatch('lobby'); setView('lobby') } else { G.dispatch('browse'); setView('browser') }
    return;
  }
  if (surv() && cfg.sfmt === 'rated'){ G.dispatch('configure'); return showConfig() }
  if (competitiveSolo()) return startRound();
  startRound();
}
$('r-again').onclick = again;
$('r-menu').onclick = () => {
  $('over').classList.remove('show');
  if (cfg.mode === 'multi'){ if (MP.room) leaveRoom(''); else { G.dispatch('browse'); setView('browser') } return }
  if (G.inRun()) abandonRun();
  G.dispatch('configure'); showConfig();
};
addEventListener('offline', () => { if (cfg.mode === 'multi' && G.inRun()) { G.dispatch('disconnect'); note('connection lost: your match clock keeps running') } });
addEventListener('online', () => { if (G.state === 'DISCONNECTED'){ G.dispatch('reconnect'); if (MP.room && MP.racing) { G.dispatch('resume'); presentAgain() } else G.dispatch('lobby') } });
async function presentAgain(){ if (G.state !== 'TRANSITIONING' || !cur) return; const x = {e: cur.raw, p: cur.p, T: cur.T, k: cur.k, id: cur.id, sid: cur.sid, lic: cur.lic, h: cur.ck?.hash, q: cur.xq}; const ni = nextItem; nextItem = async () => { nextItem = ni; return x }; await present() }

function showConfig(){
  // competitive solo modes wait on a configuration screen with an explicit start
  setView('config'); cur = null; round = newRound(); upd();
  const t = cfg.mode === 'compete' ? `compete · ${cfg.time}s · ${diffLabel(cfg.diff)} · no pasting · clock starts when each equation appears`
    : cfg.mode === 'survival' ? 'survival · each equation has its own time limit that tightens · 3 mistakes allowed, the 4th ends the run · no hints'
    : `${cfg.mode} · ${diffLabel(cfg.diff)} · ${cfg.n === '0' ? 'endless' : cfg.n + ' equations'} · choose settings above, then start`;
  const rated = cfg.mode === 'survival' && cfg.sfmt === 'rated', rt = rated ? ratedConfigText() : null;
  const sub = rated ? rt[1] : cfg.mode === 'survival' ? 'casual: no rating · restart or leave any time · settings are locked once the countdown starts' : 'settings are locked once the countdown starts';
  $('eq').innerHTML = `<div class="cfgmsg"><div>${esc(rated ? rt[0] : t)}</div><div class="k">${esc(sub)}</div></div>`;
  $('b-start').innerHTML = (rated ? 'commit and start' : 'start') + '<kbd>↵</kbd>'; $('b-start').disabled = rated && !ratedLeft();
  $('tag').textContent = cfg.mode; $('num').textContent = ''; $('prog').style.width = '0'; $('cite').innerHTML = ''; $('msg').textContent = '';
  $('b-start').focus({preventScroll: true});
}
function paintAll(){
  const paint = (g, val) => $(g).querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === val));
  paint('g-mode', cfg.mode); paint('g-len', cfg.diff); paint('g-n', cfg.n); paint('g-time', cfg.time);
  const multi = cfg.mode === 'multi';
  $('w-n').hidden = multi || timedMode() || surv(); $('w-time').hidden = multi || !timedMode(); $('w-len').hidden = multi || surv() || learn();
  $('g-len').querySelector('[data-v=adaptive]').hidden = cfg.mode === 'compete';
  $('w-field').hidden = !casualMode() || !man?.fields; $('w-sfmt').hidden = !surv(); paint('g-sfmt', cfg.sfmt);
  if (man?.fields && $('g-field').options.length !== Object.keys(man.fields).length + Object.keys(man.topics || {}).length + 1){
    const tot = Object.values(man.fields).reduce((a, b) => a + b, 0);
    $('g-field').innerHTML = `<option value="all">all fields (${tot.toLocaleString()})</option>` + Object.entries(man.fields).sort((a, b) => b[1] - a[1]).map(([f, n]) => `<option value="${esc(f)}">${esc(f)} (${n.toLocaleString()})</option>`).join('')
      + (man.topics && Object.keys(man.topics).length ? '<optgroup label="topics">' + Object.entries(man.topics).sort((a, b) => a[0].localeCompare(b[0])).map(([t, n]) => `<option value="topic:${esc(t)}">${esc(t)} (${n.toLocaleString()})</option>`).join('') + '</optgroup>' : '');
  }
  if ($('g-field').value !== cfg.field) $('g-field').value = cfg.field;
  fieldRe = cfg.field !== 'all' ? FIELD_RE() : null;
  document.querySelectorAll('.btns button').forEach(b => b.setAttribute('aria-pressed', b.classList.contains('on')));
  $('st-life').hidden = !surv(); $('l-best').textContent = surv() ? 'best run' : 'best round'; $('b-skip').firstChild.textContent = learn() ? 'show answer' : 'skip'; $('lstats').hidden = !learn(); if (learn()) lstatsPaint();
  $('b-hint').disabled = !hintsAllowed(); $('b-hint').style.opacity = hintsAllowed() ? '' : .4;
  $('stage').classList.toggle('ln', learn()); if (!learn()) $('learn').hidden = true;
  document.body.classList.toggle('scan', !!cfg.scan); $('b-scan').textContent = 'scanlines: ' + (cfg.scan ? 'on' : 'off');
  document.body.classList.toggle('m-learn', cfg.mode === 'learn'); $('blindbox').classList.add('show');
  $('stats').classList.toggle('ranked', ranked());
  $('b-new').hidden = multi;
}
// switching mode or settings: frozen during a competitive run (confirmation first), immediate otherwise
function applySetting(key, v){
  if (key === 'mode' && cfg.mode === 'multi' && v !== 'multi' && MP.room) leaveRoom('');
  cfg[key] = v; store.cfg3 = cfg; save(); paintAll(); enterMode();
}
function enterMode(){
  $('over').classList.remove('show'); hideConfirm();
  if (G.inRun()) G.dispatch('abandon');
  if (cfg.mode === 'multi'){ G.dispatch('browse'); cur = null; round = null; $('tag').textContent = 'multiplayer'; $('num').textContent = ''; setView(MP.room ? 'lobby' : 'browser'); if (MP.room) G.dispatch('join'); return }
  if (competitiveSolo()){ G.dispatch('configure'); showConfig(); return }
  setView('play'); G.dispatch('configure'); startRound();
}
function setGroup(g, key){
  $(g).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (cfg[key] === b.dataset.v && !(key === 'mode' && G.state === 'RESULTS')) { if (key !== 'mode') return }
    if (cfg.mode === 'multi' && key !== 'mode') return;
    guardLeave(key === 'mode' ? 'switch mode? the current run will be abandoned' : 'change settings? the current run will be abandoned', () => applySetting(key, b.dataset.v));
  });
}
setGroup('g-mode', 'mode'); setGroup('g-len', 'diff'); setGroup('g-n', 'n'); setGroup('g-time', 'time'); setGroup('g-sfmt', 'sfmt');
$('g-field').addEventListener('change', e => { const v = e.target.value; guardLeave('change settings? the current run will be abandoned', () => { resetPool(); applySetting('field', v) }, () => { e.target.value = cfg.field }) });
// a changed filter needs a fresh random pool (already-drawn items may not match it)
function resetPool(){ pool = []; poolOrder = [...Array(man.shards).keys()].sort(() => Math.random() - .5) }

// ---------------------------------------------------------------- rated survival + TCR (rated.js, tcr.js)
/* A rated attempt is committed before its first expression is visible and is consumed from that moment. Its sequence
 * is fixed at commit (stratified by difficulty, seeded by the attempt id). Every finished expression is written to the
 * attempt at once; leaving, restarting, switching mode or closing the page finalizes it as abandoned, with the
 * expression on screen and every remaining life counted as misses. The attempts and the TCR state live in their own
 * storage keys and change only inside one cross-tab lock, so a result is applied once however many tabs are open.
 * All of this runs in the player's browser: it is a fair-play aid for honest players, not tamper-proof enforcement. */
const RS = {a: null, seq: null, i: 0, beatT: 0, reapT: 0, busy: false, failLoad: false, last: null};
const RSTORE = Rated.makeStore(localStorage, navigator.locks, undefined, () => TCR.fresh());
const rtx = fn => RSTORE.tx(fn);
const ratedVersions = () => ({corpus: corpusId(), canon: window.TexCanon?.CANON.version || '', scoring: SCORING_VERSION, tcr: TCR.VERSION, est: TCR.EST,
  rated: Rated.VERSION, seq: Rated.SEQ, limits: 'surv-std-1'});
const ratedDoc = () => RSTORE.load();
const ratedLeft = (now = Date.now()) => Rated.left(ratedDoc().rated.attempts, now, CONFIG.rated.perDay);
const resetTime = (now = Date.now()) => new Date(Rated.nextReset(now)).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
// the multiplayer component M: the unofficial Glicko-2 record, when it has been loaded
function mNow(){ if (!RT.doc || !window.Glicko2) return null; const c = RT.cur(); return {rating: c.rating, rd: c.rd, n: rtState(RT.doc).n || 0} }
const tcrNow = (now = Date.now()) => TCR.composite(ratedDoc().tcr || TCR.fresh(), mNow(), now);
async function ratedStart(){
  if (RS.busy || G.state !== 'CONFIGURATION') return; RS.busy = true;
  try {
    await ratedReap();
    const now = Date.now();
    const r = await rtx(d => {
      const A = d.rated.attempts;
      if (A.some(a => Rated.LIVE(a.state) && !Rated.stale(a, now))) return {err: 'a rated attempt is already running in another tab'};
      if (Rated.left(A, now, CONFIG.rated.perDay) <= 0) return {err: `no rated attempts left today · the next one is available at ${resetTime(now)}`};
      const a = {id: 'ra-' + crypto.randomUUID(), state: 'created', created: now, owner: SID, beat: now, obs: [], miss: 0, seqT: null, versions: ratedVersions()};
      Rated.transition(a, 'committed', now);
      A.push(a); if (A.length > Rated.CONF.keep) A.splice(0, A.length - Rated.CONF.keep);
      return {a};
    });
    if (r.err){ showConfig(); sticky(r.err); return }
    RS.a = r.a; ratedBeat(true);
    await startRound({rated: r.a});
  } finally { RS.busy = false }
}
async function ratedPrepare(a, tok){
  try {
    if (RS.failLoad) throw new Error('test: bank unavailable');
    const seen = new Set(ratedDoc().rated.seen || []), r = Rated.rng(Rated.hash32(a.id)), order = [...Array(man.shards).keys()];
    for (let i = order.length - 1; i > 0; i--){ const j = r() * (i + 1) | 0; [order[i], order[j]] = [order[j], order[i]] }
    const items = [];
    for (const i of order.slice(0, CONFIG.rated.shards)){ items.push(...(await loadShard(i)).filter(allowed)); if (!G.valid(tok)) return false }
    const seq = Rated.buildSequence(items, a.id, {diffOf: diff, target: survTarget, exclude: seen});
    if (seq.length < CONFIG.rated.minSeq) throw new Error('too few expressions');
    RS.seq = seq; RS.i = 0;
    nextItem = async () => RS.seq[RS.i++] || null;
    await rtx(d => { const x = d.rated.attempts.find(y => y.id === a.id); if (!x || !Rated.LIVE(x.state)) return false; x.seqT = seq.map(y => y.T) });
    return true;
  } catch {
    // the only infrastructure failure this browser can verify: nothing was shown, so the attempt is refunded
    await rtx(d => { const x = d.rated.attempts.find(y => y.id === a.id), now = Date.now();
      if (!x || !Rated.transition(x, 'invalidated', now, {cause: 'equation bank could not be loaded'})) return false;
      d.tcr = TCR.apply(d.tcr || TCR.fresh(), {id: x.id, at: now, kind: 'void', reason: x.cause, versions: x.versions}).st });
    RS.a = null; ratedBeat(false);
    return false;
  }
}
function ratedActive(){ const id = RS.a?.id; if (id) rtx(d => { const x = d.rated.attempts.find(y => y.id === id); if (!x || !Rated.transition(x, 'active', Date.now())) return false }) }
function ratedObs(o){
  const id = RS.a?.id; if (!id) return;
  const c = {T: o.T, ms: o.ms, kind: o.kind === 'solved' ? 'solved' : o.kind === 'skipped' ? 'skipped' : 'timeout', lim: o.lim, sid: o.sid || String(o.eid)};
  rtx(d => { const x = d.rated.attempts.find(y => y.id === id); if (!x || !Rated.LIVE(x.state)) return false;
    x.obs.push(c); if (c.kind !== 'solved') x.miss++; x.beat = Date.now();
    d.rated.seen = [...(d.rated.seen || []), c.sid].slice(-Rated.CONF.seenMax) });
}
// finalize inside the lock: the result is computed from what was written to storage, so another tab (or a later
// visit) reaching the same attempt gets the same answer, and the attempt id makes the rating change apply once
function finalizeIn(d, id, end, cause, m, now){
  const x = d.rated.attempts.find(y => y.id === id); if (!x || !Rated.LIVE(x.state)) return null;
  if (end === 'abandoned' && x.miss > CONFIG.survival.lives) end = 'failed';            // the run had already ended
  const to = end === 'abandoned' ? 'abandoned' : 'completed';
  d.tcr = d.tcr || TCR.fresh();
  if (!x.seqT){                                                                         // nothing was ever shown
    Rated.transition(x, to, now, {end, cause: cause || null, est: null});
    d.tcr = TCR.apply(d.tcr, {id: x.id, at: now, kind: 'void', reason: 'ended before the first expression', versions: x.versions}).st;
    return {a: x, est: null};
  }
  const obs = x.obs.map(o => ({T: o.T, ms: o.ms, kind: o.kind, lim: o.lim}));
  let livesLeft = 0;
  if (to === 'abandoned'){
    const k = x.obs.length, T = x.seqT[k];
    if (T != null){ obs.push({T, kind: 'timeout', lim: Math.round(survLimit(T, k) * 1000)}); livesLeft = Math.max(0, CONFIG.survival.lives - x.miss) }
  }
  const r = TCR.apply(d.tcr, {id: x.id, at: now, kind: 'surv', obs, end: to === 'abandoned' ? 'abandoned' : end, livesLeft, m, versions: x.versions});
  d.tcr = r.st;
  Rated.transition(x, to, now, {end, cause: cause || null, est: r.est ? {R: Math.round(r.est.R), seR: Math.round(r.est.seR), n: r.est.n} : null});
  return {a: x, est: r.est, before: r.before, after: r.after, applied: r.applied};
}
function ratedFinish(end, cause){
  const a = RS.a; if (!a) return Promise.resolve(null);
  RS.a = null; ratedBeat(false);
  const m = mNow();
  return rtx(d => finalizeIn(d, a.id, end, cause, m, Date.now())).then(r => { RS.last = r; return r });
}
// heartbeat while an attempt is live; a stale one (page closed, crashed or frozen) is finalized as abandoned
function ratedBeat(on){
  clearInterval(RS.beatT); RS.beatT = 0;
  if (!on) return;
  RS.beatT = setInterval(() => { const id = RS.a?.id; if (!id) return ratedBeat(false);
    rtx(d => { const x = d.rated.attempts.find(y => y.id === id); if (!x || !Rated.LIVE(x.state)) return false; x.beat = Date.now() }) }, Rated.CONF.beatMs);
}
async function ratedReap(){
  const now = Date.now(), m = mNow(), mine = RS.a?.id;
  const out = await rtx(d => { const done = [];
    for (const x of d.rated.attempts) if (x.id !== mine && Rated.stale(x, now)){ const r = finalizeIn(d, x.id, 'abandoned', 'page closed or stopped responding', m, now); if (r) done.push(r) }
    return done.length ? done : false });
  return out || [];
}
// closing or reloading the page: mark the attempt stale at once so the next visit (or another tab) records it
addEventListener('pagehide', () => {
  if (!RS.a) return;
  try { const k = RSTORE.keys.rated, d = JSON.parse(localStorage.getItem(k) || 'null'), x = d?.attempts.find(y => y.id === RS.a.id); if (x && Rated.LIVE(x.state)){ x.beat = 0; localStorage.setItem(k, JSON.stringify(d)) } } catch {}
});
function signed(v){ v = Math.round(v); return (v >= 0 ? '+' : '−') + Math.abs(v) }
function tcrText(after, before){
  if (!after || after.status === 'unrated') return 'tcr unrated: it needs both rated survival runs and ranked timed matches';
  return `tcr ${Math.round(after.tcr)}${before && before.status !== 'unrated' ? ` (${signed(after.tcr - before.tcr)})` : ''}${after.status === 'provisional' ? ' · provisional' : ''}`;
}
function showTcrLine(r){
  if (!r || !$('over').classList.contains('show')) return;
  const el = $('r-tcr');
  if (!r.est){ el.textContent = 'rated attempt recorded · it ended before the first expression, so no rating changed'; el.hidden = false; return }
  el.textContent = `performance ${performance_()} · ${tcrText(r.after, r.before)} · survival skill ${Math.round(r.after.S)} (${signed(r.after.S - r.before.S)}) · computed in this browser, not an official rating`;
  el.hidden = false;
}
// a ranked room result also moves the TCR's multiplayer part (same match id: applied once)
function tcrMp(match, mBefore, mAfter){
  const now = Date.now();
  return rtx(d => { d.tcr = d.tcr || TCR.fresh(); const r = TCR.apply(d.tcr, {id: 'mp:' + match, at: now, kind: 'mp', mBefore, m: mAfter, versions: {scoring: SCORING_VERSION}}); if (!r.applied) return false; d.tcr = r.st; return r });
}
function ratedConfigText(){
  const left = ratedLeft(), per = CONFIG.rated.perDay, at = resetTime();
  if (!left) return [`rated survival · no rated attempts left today (${per} per day)`, `the next one is available at ${at} · casual survival is always open`];
  return [`rated survival · standard limits · no hints · no pasting · equations chosen for you · ${left} of ${per} rated attempts left today`,
    `starting commits an attempt: leaving, restarting or closing the page counts as a finished run · resets at ${at}`];
}

// ---------------------------------------------------------------- survival records + leaderboards
function survRecord(){
  const sv = round.sv;
  if (sv.fmt === 'rated'){
    // rated runs: their own record, every committed attempt included (abandoned ones are recorded by the attempt log)
    const R = store.survR = store.survR || {runs: 0, cleared: 0, best: null, top: []}, run = {c: round.solved, pts: round.pts, n: sv.k, reach: tier(sv.maxD || 1), at: Date.now()};
    R.runs++; R.cleared += run.c; R.top = [...R.top, run].sort((a, b) => b.c - a.c || b.pts - a.pts).slice(0, 10);
    store.surv.log = [...(store.surv.log || []), {c: run.c, at: run.at, f: 'rated'}].slice(-200);
    const nb = run.c > 0 && (!R.best || run.c > R.best.c); if (nb) R.best = run;
    save(); return nb;
  }
  if (sv.fmt === 'personal'){
    // personal limits: a separate local board; never sent to the shared board, since limits differ per player
    const P = store.survP = store.survP || {runs: 0, cleared: 0, best: null, top: []}, run = {c: round.solved, pts: round.pts, n: sv.k, reach: tier(sv.maxD || 1), at: Date.now(), model: runCfg.survModel?.version, fitted: !!runCfg.survModel?.fitted};
    P.runs++; P.cleared += run.c; P.top = [...P.top, run].sort((a, b) => b.c - a.c || b.pts - a.pts).slice(0, 10);
    store.surv.log = [...(store.surv.log || []), {c: run.c, at: run.at, f: 'personal'}].slice(-200);
    const nb = run.c > 0 && (!P.best || run.c > P.best.c || (run.c === P.best.c && run.pts > P.best.pts)); if (nb) P.best = run;
    save(); return nb;
  }
  const S = store.surv, run = {c: round.solved, pts: round.pts, n: sv.k, reach: tier(sv.maxD || 1), at: Date.now()};
  S.runs++; S.cleared += run.c;
  S.top = [...S.top, run].sort((a, b) => b.c - a.c || b.pts - a.pts).slice(0, 10);
  S.log = [...(S.log || []), {c: run.c, at: run.at, f: round.sv.fmt || 'standard'}].slice(-200);
  const nb = run.c > 0 && (!S.best || run.c > S.best.c || (run.c === S.best.c && run.pts > S.best.pts));
  if (nb){ S.best = run; LB.pending = lbSubmit(run) }
  save(); return nb;
}
// Shared board: one document per player (surv/<their id>), everyone reads, each writes only their own; scores are
// still computed in the player's browser, so the board is labelled unverified.
const LB = {db: null, user: null, uid: null, rows: null, busy: false};
const within = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
async function lbInit(){
  try {
    if (!window.claude?.use) return;
    const [db, user] = await Promise.all([within(claude.use('db'), 10000), within(claude.use('user'), 10000)]);
    if (!db || !user) return;
    const uid = await user.id(); if (!uid || !/^[A-Za-z0-9_\-.~:@+]{1,200}$/.test(uid)) return;
    Object.assign(LB, {db, user, uid});
    if (store.surv.best) lbSubmit(store.surv.best);
    rtLoad();
  } catch {}
}
async function lbSubmit(run){
  if (!LB.db || LB.busy) return; LB.busy = true;
  try {
    const ref = LB.db.doc('surv/' + LB.uid), snap = await ref.get(), d = snap.exists ? snap.data() : null;
    if (!d || run.c > d.c || (run.c === d.c && run.pts > d.pts)) await ref.set({c: run.c, pts: run.pts, reach: run.reach, at: run.at, name: uname()});
  } catch {} finally { LB.busy = false }
}
async function lbLoad(){
  if (!LB.db) return null;
  try {
    const q = await within(LB.db.collection('surv').orderBy('c', 'desc').limit(50).get(), 10000); if (!q) return null;
    const rows = q.docs.map(d => ({id: d.id, ...d.data()})).filter(r => Number.isFinite(r.c) && Number.isFinite(r.pts))
      .sort((a, b) => b.c - a.c || b.pts - a.pts).slice(0, 10);
    rows.forEach(r => r.name = typeof r.name === 'string' && r.name.trim() ? r.name.slice(0, 24) : 'player');
    return rows;
  } catch { return null }
}
async function renderBoards(){
  if (round?.sv?.fmt === 'rated'){
    const A = ratedDoc().rated.attempts.slice(-10).reverse();
    $('r-lb').innerHTML = `<span class="k">your rated attempts · this browser · newest first · abandoned and failed runs stay in the list</span>`
      + A.map(a => `<div>${new Date(a.committed || a.created).toLocaleString([], {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})} · ${a.state}${a.end && a.end !== a.state ? ' (' + esc(a.end) + ')' : ''} · ${(a.obs || []).filter(o => o.kind === 'solved').length} cleared${a.cause ? ' · ' + esc(a.cause) : ''}</div>`).join('');
    return;
  }
  if (round?.sv?.fmt === 'personal'){
    const P = store.survP || {runs: 0, cleared: 0, top: []};
    $('r-lb').innerHTML = `<span class="k">personal limits · your own board only · ${P.runs} run${P.runs === 1 ? '' : 's'} · limits from your completion-time model${runCfg?.survModel?.fitted ? ` (fitted to ${runCfg.survModel.n} observations)` : ' (not enough observations yet: baseline model)'}</span>`
      + P.top.map((r, i) => `<div>${i + 1}. ${r.c} cleared · ${r.pts.toLocaleString()} pts · reached ${esc(r.reach)} · ${new Date(r.at).toLocaleDateString()}</div>`).join('');
    return;
  }
  const S = store.surv, avg = S.runs ? (S.cleared / S.runs).toFixed(1) : '0';
  const local = S.top.map((r, i) => `<div>${i + 1}. ${r.c} cleared · ${r.pts.toLocaleString()} pts · reached ${esc(r.reach)} · ${new Date(r.at).toLocaleDateString()}</div>`).join('');
  const head = `<span class="k">your survival stats · ${S.runs} run${S.runs === 1 ? '' : 's'} · ${avg} cleared on average · best ${S.best ? S.best.c : 0}</span><span class="k">your top runs</span>${local}`;
  $('r-lb').innerHTML = head + (LB.db ? '<span class="k">shared board · loading…</span>' : '');
  await LB.pending; const rows = await lbLoad(); if (!LB.db) return;
  $('r-lb').innerHTML = head + '<span class="k">shared board · everyone who can open this game · unverified</span>' + (rows === null ? '<div>the shared board could not be reached</div>' : rows.length ? rows.map((r, i) => `<div>${i + 1}. ${esc(r.name)}${r.id === LB.uid ? ' (you)' : ''} · ${r.c} cleared · ${Number(r.pts).toLocaleString()} pts</div>`).join('') : '<div>no runs yet</div>');
}

// ---------------------------------------------------------------- learn mode: linked source ↔ math, explanations, recall
const EXPLAIN = {
  frac: 'fraction: \\frac{numerator}{denominator}', dfrac: 'display-size fraction', tfrac: 'text-size fraction', binom: 'binomial coefficient: \\binom{n}{k}',
  sqrt: 'square root; \\sqrt[n]{x} for an n-th root', sum: 'summation; limits go in _{…}^{…}', prod: 'product; limits in _{…}^{…}', int: 'integral; bounds in _{…}^{…}',
  iint: 'double integral', oint: 'contour integral', lim: 'limit; the approach goes in _{…}', limsup: 'limit superior', liminf: 'limit inferior', sup: 'supremum', inf: 'infimum', max: 'maximum', min: 'minimum',
  left: 'grows the next delimiter to fit; pairs with \\right', right: 'closes a \\left delimiter', big: 'fixed larger delimiter', Big: 'fixed larger delimiter', bigg: 'fixed larger delimiter', Bigg: 'fixed largest delimiter',
  mathbb: 'blackboard bold (ℝ, ℕ): \\mathbb{R}', mathcal: 'calligraphic letter: \\mathcal{A}', mathfrak: 'Fraktur letter: \\mathfrak{g}', mathscr: 'script letter', mathbf: 'bold upright', boldsymbol: 'bold, keeps italics and Greek', bm: 'bold symbol', mathrm: 'upright roman text', mathsf: 'sans-serif', mathit: 'italic', mathtt: 'typewriter',
  text: 'normal text inside math', operatorname: 'upright operator name with operator spacing', hat: 'hat accent over one symbol', widehat: 'wide hat over several symbols', tilde: 'tilde accent', widetilde: 'wide tilde', bar: 'short bar accent', overline: 'line over a whole group', underline: 'line under a group', vec: 'arrow accent', dot: 'dot accent (time derivative)', ddot: 'double dot accent',
  overbrace: 'brace above, label in ^{…}', underbrace: 'brace below, label in _{…}', overset: 'puts the first argument over the second', underset: 'puts the first argument under the second', stackrel: 'stacks the first argument over a relation',
  begin: 'starts an environment such as pmatrix or cases; close with \\end', end: 'ends the environment', cdot: 'centred dot (product)', cdots: 'centred dots', ldots: 'dots on the baseline', dots: 'dots, placed by context', vdots: 'vertical dots', ddots: 'diagonal dots',
  times: 'multiplication cross ×', otimes: 'tensor product ⊗', oplus: 'direct sum ⊕', circ: 'composition ∘', leq: 'less than or equal ≤', le: 'less than or equal ≤', geq: 'greater than or equal ≥', ge: 'greater than or equal ≥', neq: 'not equal ≠', ne: 'not equal ≠',
  approx: 'approximately ≈', sim: 'similar to ∼', simeq: 'asymptotically equal ≃', equiv: 'equivalent ≡', cong: 'congruent / isomorphic ≅', propto: 'proportional to ∝', ll: 'much less ≪', gg: 'much greater ≫', lesssim: 'less than up to a constant ≲', gtrsim: 'greater than up to a constant ≳',
  in: 'element of ∈', notin: 'not an element ∉', ni: 'contains as element ∋', subset: 'subset ⊂', subseteq: 'subset or equal ⊆', supset: 'superset ⊃', supseteq: 'superset or equal ⊇', cup: 'union ∪', cap: 'intersection ∩', bigcup: 'big union with limits', bigcap: 'big intersection with limits', setminus: 'set difference ∖', emptyset: 'empty set ∅', varnothing: 'empty set (round) ∅',
  to: 'arrow → (maps to a set)', rightarrow: 'arrow →', mapsto: 'maps-to arrow ↦', Rightarrow: 'implies ⇒', Leftrightarrow: 'if and only if ⇔', iff: 'if and only if (wide)', implies: 'implies (wide)', hookrightarrow: 'injection ↪', twoheadrightarrow: 'surjection ↠', longrightarrow: 'long arrow ⟶',
  forall: 'for all ∀', exists: 'there exists ∃', neg: 'not ¬', wedge: 'and / wedge ∧', vee: 'or / vee ∨', partial: 'partial derivative ∂', nabla: 'nabla / gradient ∇', infty: 'infinity ∞', ell: 'script l ℓ', hbar: 'h-bar ℏ', prime: 'prime ′ (usually just type \')',
  langle: 'left angle bracket ⟨', rangle: 'right angle bracket ⟩', lfloor: 'left floor ⌊', rfloor: 'right floor ⌋', lceil: 'left ceiling ⌈', rceil: 'right ceiling ⌉', vert: 'vertical bar |', Vert: 'double bar ‖ (norms)', mid: 'divides / such that, with spacing', '|': 'double bar ‖',
  mathrel: 'treat as a relation for spacing', quad: 'one em of space', qquad: 'two ems of space', ',': 'thin space', ';': 'medium space', '!': 'negative thin space', displaystyle: 'display-size style for what follows', limits: 'puts limits above and below',
  alpha: 'Greek α', beta: 'Greek β', gamma: 'Greek γ (\\Gamma for Γ)', delta: 'Greek δ (\\Delta for Δ)', epsilon: 'Greek ϵ', varepsilon: 'Greek ε (the curly form)', zeta: 'Greek ζ', eta: 'Greek η', theta: 'Greek θ', vartheta: 'Greek ϑ', kappa: 'Greek κ', lambda: 'Greek λ', mu: 'Greek μ', nu: 'Greek ν', xi: 'Greek ξ', pi: 'Greek π', rho: 'Greek ρ', varrho: 'Greek ϱ', sigma: 'Greek σ (\\Sigma for Σ)', tau: 'Greek τ', phi: 'Greek ϕ', varphi: 'Greek φ (the loopy form)', chi: 'Greek χ', psi: 'Greek ψ', omega: 'Greek ω (\\Omega for Ω)',
  Gamma: 'Greek Γ', Delta: 'Greek Δ', Theta: 'Greek Θ', Lambda: 'Greek Λ', Xi: 'Greek Ξ', Pi: 'Greek Π', Sigma: 'Greek Σ', Phi: 'Greek Φ', Psi: 'Greek Ψ', Omega: 'Greek Ω',
  log: 'upright log', ln: 'upright ln', exp: 'upright exp', sin: 'upright sin', cos: 'upright cos', tan: 'upright tan', det: 'determinant', dim: 'dimension', ker: 'kernel', deg: 'degree', arg: 'argument', Pr: 'probability operator', gcd: 'greatest common divisor', mod: 'modulo with spacing', pmod: 'modulo in parentheses', bmod: 'binary modulo',
  pm: 'plus-minus ±', mp: 'minus-plus ∓', ast: 'asterisk ∗', star: 'star ⋆', bullet: 'bullet ∙', dagger: 'dagger †', top: 'transpose / top ⊤', perp: 'perpendicular ⊥', parallel: 'parallel ∥', angle: 'angle ∠', triangle: 'triangle △', square: 'square □', backslash: 'backslash ∖', colon: 'colon with relation spacing', coloneqq: 'defined as ≔'
};
const LN = {hide0: new Set(), lk: [-1, -1], pin: null, toks: [], explain: store.lnExplain !== false, assist: new Set(), nHidden: 0};
/* Learn mode (learn-3: tutor-1 + struct-1). The aim is that the player can typeset unfamiliar research expressions
 * without help afterwards, not that they finish the expression in front of them. tutor.js picks a skill (a command,
 * a command family or a construction such as limits or a nested fraction) and a stage for every exercise, and cuts
 * a new exercise from the bank around that skill; a fragment is never shown twice.
 *   worked    worked example: the source is shown under the drawing, each piece linked to what it draws (point at
 *             either); the player retypes it with live feedback: finished structures are inked, and the hint line
 *             names the structure at the caret. Evidence: copying, which is never taken as evidence of knowledge.
 *   faded     partial completion: the answer box holds the source with the practised structures cut out (a dotted
 *             mark at each gap); the player fills the gaps from the drawing. Live ink, no hint line.
 *   recall    the drawing only. No feedback until the player asks for a check (↵); hints only on request.
 *   transfer  an unseen whole research expression that uses the skill among others; same rules as recall.
 *   review    a skill whose spaced review is due, on a new expression; same rules as recall.
 * After a check the drawing is inked as in the guided stages, so the player can correct the rest.
 * Hints (hint button, or Tab where there is no argument slot to jump to) are a ladder, one rung per press: the
 * structures the expression still needs, then its commands, then the empty template of the part at the caret, then
 * that part's source. Every skill a hint touched counts as assisted in this exercise. "Show answer" (esc) ends the
 * exercise and records what was still missing as a failure.
 * Editing aids (never required): Tab after a command inserts its empty argument groups; Tab and Shift+Tab move
 * between argument slots; { closes itself; } steps over a closing brace; Backspace in an empty {} removes both;
 * Alt+Up / Alt+Down widen and narrow the selection. Acceptance is the equivalence checker (eqv), as in every mode. */
const LG = {T: null, I: null, M: null, hOf: null, nodeH: null, focus: -1, slot: -1, selStack: [], hover: -1};
const LS = {mode: 'whole', stage: null, ex: null, K: new Map(), holes: [], segs: [], hint: 0, touched: new Set(), checks: 0, first: null, ink: true, msg: '', hintMsg: ''};
const STAGE_TAG = {worked: 'guided', faded: 'guided', recall: 'from memory', transfer: 'unseen expression', review: 'review', placement: 'show what you know'};
const STAGE_PH = {worked: 'retype the source shown above', faded: 'fill the gaps: the dim parts of the drawing', recall: 'type the LaTeX from memory · ↵ checks',
  transfer: 'type the LaTeX · ↵ checks', review: 'type the LaTeX from memory · ↵ checks', placement: 'type the LaTeX from memory · ↵ checks'};
const PH0 = $('inp').placeholder;
const TM = () => Tutor.model(store);
const keyCache = new Map();
function fragKey(B, id, s){
  s = (s ?? TexStruct.frag(B, id)).trim();
  if (!s) return 'empty';
  let k = keyCache.get(s);
  if (k === undefined){ const c = canonOf(s); k = c.ok ? c.key : 'raw:' + s.replace(/\s+/g, ''); if (keyCache.size > 20000) keyCache.clear(); keyCache.set(s, k) }
  return k;
}
const cmdName = (B, id) => B.N[id].k === 'cmd' ? B.N[id].name : B.N[id].k === 'leaf' ? (/^\\([a-zA-Z]+)$/.exec(TexStruct.frag(B, id).trim()) || [])[1] : null;
const daysText = ms => { const d = ms / 864e5; return d < 1 ? (d * 24 < 1 ? 'within the hour' : `in ${Math.round(d * 24)} h`) : `in ${Math.round(d)} day${Math.round(d) === 1 ? '' : 's'}` };
function learnTag(){
  const ex = LS.ex || {}, f = ex.focus ? Tutor.label(ex.focus) : '';
  let t = STAGE_TAG[LS.stage] || 'learn';
  if (LS.stage === 'review' && ex.focus){ const r = TM().sk[ex.focus]; if (r?.lastPractice) t += ` · last practised ${Math.max(1, Math.round((Date.now() - r.lastPractice) / 864e5))} d ago` }
  return f ? `${t} · ${f}` : t;
}
function learnSetup(){
  LN.toks = cur.toks; LN.pin = null; LN.lk = [-1, -1]; LN.assist = new Set(); LN.hide0 = new Set(); LN.nHidden = 0;
  LG.T = TexStruct.build(cur.t); LG.selStack = []; LG.focus = -1; LG.slot = -1; LG.hover = -1;
  for (const n of LG.T.N) fragKey(LG.T, n.id);
  // drawing pieces (\htmlData ids) <-> target structures with the same span
  LG.hOf = new Map(); LG.nodeH = new Map();
  if (A && mapOK){
    const bySpan = new Map(); for (const n of LG.T.N) if (n.k !== 'grp' && n.k !== 'seq' && n.k !== 'opt') { const k = n.s + ':' + n.e; if (!bySpan.has(k) || LG.T.N[bySpan.get(k)].depth > n.depth) bySpan.set(k, n.id) }
    A.spans.forEach(([s, e], h) => { const t = bySpan.get(s + ':' + e); if (t != null){ LG.hOf.set(h, t); LG.nodeH.set(t, h) } });
  }
  const ex = cur.ex || {stage: 'worked', focus: null, whole: true};
  LS.ex = ex; LS.stage = ex.stage; LS.K = Tutor.skillsOf(LG.T); LS.hint = 0; LS.nh = 0; LS.touched = new Set(); LS.checks = 0; LS.first = null; LS.msg = ''; LS.hintMsg = '';
  LS.holes = []; LS.segs = []; LS.mode = 'whole'; CH.list = []; CH.items = []; CH.steps = []; CH.i = -1;
  $('ln-opts').hidden = true; $('src').classList.remove('asm', 'worked'); $('inp').readOnly = false;
  const guided = LS.stage === 'worked' || LS.stage === 'faded' || ex.ask;
  LS.ink = false;
  $('eq').classList.remove('ink', 'done'); $('src').hidden = true; $('src').innerHTML = '';
  $('learn').hidden = false; $('lmir').hidden = false;
  $('tag').textContent = learnTag(); $('b-skip').firstChild.textContent = 'show answer';
  $('inp').placeholder = STAGE_PH[LS.stage] || PH0;
  if (guided && chunkSetup()) return;
  if (LS.stage === 'worked' || LS.stage === 'faded') LS.stage = 'recall';
  $('learn').hidden = false; $('lmir').hidden = false;
  $('tag').textContent = learnTag();
  $('inp').placeholder = STAGE_PH[LS.stage] || PH0;
}
// faded: the answer box starts with the source minus the gaps; the caret waits at the first gap
function learnStart(){
  if (LS.mode === 'chunks') return stepShow();
  if (LS.stage === 'faded' && LS.holes.length){
    const t = cur.t, H = LS.holes.slice().sort((a, b) => a[0] - b[0]), segs = []; let p = 0;
    for (const [s, e] of H){ segs.push(t.slice(p, s)); p = e }
    segs.push(t.slice(p));
    // a control word left next to a letter would merge with it: keep them apart with a space (math mode ignores it)
    for (let i = 0; i < segs.length - 1; i++) if (/\\[a-zA-Z]+$/.test(segs[i]) && /^[a-zA-Z]/.test(segs[i + 1])) segs[i] += ' ';
    LS.segs = segs;
    const pre = segs.join(''), el = $('inp');
    el.value = pre; prevVal = pre; ES.prev = pre; lastLen = pre.length;
    el.rows = Math.min(8, Math.max(1, (pre.match(/\n/g) || []).length + 1));
    el.setSelectionRange(segs[0].length, segs[0].length);
  }
  learnInput();
}
// positions of the faded gaps that are still empty (none once the player has edited the given parts)
function gapsNow(v){
  const out = [], S = LS.segs; if (S.length < 2 || !v.startsWith(S[0])) return out;
  let p = S[0].length;
  for (let i = 1; i < S.length; i++){
    const j = S[i] ? v.indexOf(S[i], p) : (i === S.length - 1 ? v.length : p);
    if (j < 0) break;
    if (j === p) out.push(p);
    p = j + S[i].length;
  }
  return out;
}
function learnInput(){
  if (!learn() || !cur || !LG.T) return;
  if (LS.mode === 'chunks') return chunkLive();
  const v = $('inp').value;
  LG.I = TexStruct.build(v); LG.M = TexStruct.match(LG.T, LG.I, fragKey);
  if (!LG.selStack.length || LG.selStack.v !== v) LG.selStack = [];
  // ink (guided stages, or after a check): a drawn piece is bright when its structure is complete
  const tS = LG.M.tS;
  for (const [h, t] of LG.hOf){ const el = nodeEl(h); if (el) el.classList.toggle('ok', LS.ink && tS[t] === 2) }
  $('eq').querySelectorAll('.bok').forEach(x => x.classList.remove('bok'));
  if (LS.ink) for (const n of LG.T.N) if (n.k === 'scr' && tS[n.id] !== 2 && tS[n.kids[0]] === 2 && LG.nodeH.has(n.id)){ const E = nodeEl(LG.nodeH.get(n.id)); if (E) Review.baseEls(E).forEach(x => x.classList.add('bok')) }
  $('eq').classList.toggle('done', LS.ink && tS[LG.T.root] === 2);
  learnFollow();
}
// the input node at the caret: the innermost whose content holds it (a caret right after "{" is inside that group)
function inputAt(c){
  const I = LG.I; let best = I.root;
  for (const n of I.N){ const [a, b] = TexStruct.inner(I, n.id); if (a <= c && c <= b && n.depth >= I.N[best].depth && (n.k !== 'leaf' || c < b)) best = n.id }
  return best;
}
function learnFollow(){
  if (!learn() || !cur || !LG.M || LS.mode === 'chunks') return;
  const T = LG.T, I = LG.I, M = LG.M;
  let f = -1, slot = -1;
  if (LN.pin != null) f = LN.pin;
  else {
    const c = $('inp').selectionStart;
    // from the caret upward to the first input piece that stands for a target piece
    for (let i = inputAt(c); i >= 0 && f < 0; i = I.N[i].par) if (M.iTo[i] >= 0) f = M.iTo[i];
    if (f >= 0 && (T.N[f].k === 'grp' || T.N[f].k === 'opt') && T.N[f].par >= 0 && T.N[T.N[f].par].k === 'cmd'){ slot = f; f = T.N[f].par }
    // a complete piece: talk about the closest unfinished structure around it
    while (f >= 0 && M.tS[f] === 2 && T.N[f].par >= 0){ slot = -1; f = T.N[f].par }
    if (f < 0 || f === T.root) f = nextMissing();
  }
  LG.focus = f; LG.slot = slot;
  // highlight in the drawing (only where the stage gives feedback): the slot at the caret if there is one, else the structure
  const show = LS.ink || LN.pin != null ? (slot >= 0 ? slot : f) : -1;
  $('eq').querySelectorAll('.lk').forEach(x => x.classList.remove('lk'));
  LN.lk = show >= 0 ? [T.N[show].s, T.N[show].e] : [-1, -1];
  for (const el of drawnEls(show)) el.classList.add('lk');
  learnPaint(); learnExplain();
}
// drawn elements that make up a target node: its own marked piece, the base part of its scripted atom, or for a
// group the pieces of its items
function drawnEls(t){
  if (t < 0 || !LG.T) return [];
  if (LG.nodeH.has(t)){ const el = nodeEl(LG.nodeH.get(t)); return el ? [el] : [] }
  const n = LG.T.N[t], P = n.par >= 0 ? LG.T.N[n.par] : null;
  if (n.role === 'base' && P?.k === 'scr' && LG.nodeH.has(P.id)){ const E = nodeEl(LG.nodeH.get(P.id)); return E ? Review.baseEls(E) : [] }
  const out = []; for (const k of n.kids) out.push(...drawnEls(k)); return out;
}
function nextMissing(){
  const T = LG.T, M = LG.M;
  for (const k of T.N[T.root].kids) if (M.tS[k] !== 2 && T.N[k].k !== 'sep') return k;
  return M.tS[T.root] === 2 ? -1 : T.root;
}
const ROLE_SYN = {frac: '\\frac{}{}', binom: '\\binom{}{}', sqrt: '\\sqrt{}', overset: '\\overset{}{}', underset: '\\underset{}{}', stackrel: '\\stackrel{}{}'};
// the empty template of a target structure: what it is made of, without its contents
function templateOf(t){
  const T = LG.T, n = T.N[t];
  if (n.k === 'scr'){ const b = TexStruct.frag(T, n.kids[0]).trim(); return b + n.kids.slice(1).map(k => T.N[k].role === 'subscript' ? '_{}' : T.N[k].role === 'superscript' ? '^{}' : '').join('') + (n.primes ? "'".repeat(n.primes) : '') }
  if (n.k === 'lr'){ const s = TexStruct.frag(T, t), m = /^\\left\s*(\\[a-zA-Z]+|\\.|.)/.exec(s), e = /\\right\s*(\\[a-zA-Z]+|\\.|.)\s*$/.exec(s); return `\\left${m ? m[1] : '('} … \\right${e ? e[1] : ')'}` }
  if (n.k === 'env') return `\\begin{${n.name}} … \\end{${n.name}}`;
  const c = cmdName(T, t); if (!c) return null;
  const cc = TexStruct.canonCmd(c), nArgs = n.kids.filter(k => T.N[k].k !== 'opt').length, opt = n.kids.some(k => T.N[k].k === 'opt');
  return ROLE_SYN[cc] && cc === c && !opt ? ROLE_SYN[cc] : '\\' + c + (opt ? '[]' : '') + '{}'.repeat(nArgs);
}
function partText(p){
  const pl = /^(delimiters|contents|entries|primes)$/.test(p.role);
  const what = {empty: pl ? 'are empty' : 'is empty', missing: pl ? 'are missing' : 'is missing', differs: pl ? 'differ' : 'differs', unclosed: 'needs its }', incomplete: pl ? 'are incomplete' : 'is incomplete'}[p.why] || p.why;
  return `${p.role} ${what}`;
}
// the hint line: in a worked example it names the structure at the caret; elsewhere it carries only what the player
// asked for (hints) and the result of a check
function learnExplain(){
  const T = LG.T, M = LG.M, f = LG.focus;
  let h = '';
  if (LS.hintMsg && LN.pin == null) h = LS.hintMsg;
  else if (LS.stage === 'worked' || LN.pin != null){
    if (M.tS[T.root] === 2) h = 'complete';
    else if (f >= 0){
      const n = T.N[f], begun = M.tS[f] === 1, kind = TexStruct.kindName(n);
      if (n.k === 'leaf' || n.k === 'grp' && n.par === T.root) h = `<span class="k">next</span> <code>${esc(TexStruct.frag(T, f).trim())}</code>`;
      else if (begun || n.k === 'scr' && M.tS[n.kids[0]] === 2){
        let parts = begun ? TexStruct.missing(T, LG.I, M, f) : n.kids.slice(1).filter(k => M.tS[k] !== 2).map(k => ({role: T.N[k].role, why: 'missing', id: k}));
        if (LG.slot >= 0){ const r = T.N[LG.slot].role; parts = [...parts.filter(p => p.role === r), ...parts.filter(p => p.role !== r)] }
        h = `${esc(kind)}` + (parts.length ? ': ' + parts.map(p => esc(partText(p))).join(' · ') : '');
      } else { const syn = templateOf(f); h = `<span class="k">next</span> ${esc(kind)}` + (syn ? ` <code>${esc(syn)}</code>` : '') }
      const c = cmdName(T, f), ex = c && EXPLAIN[c] ? EXPLAIN[c].replace(/:\s*\\.*$/, '') : '';
      if (ex && LN.explain) h += ` <span class="k">· ${esc(ex)}</span>`;
    }
  }
  else if (LS.msg) h = LS.msg;
  else h = `<span class="k">${LS.stage === 'faded' ? 'fill the gaps marked in the answer box · hint on request' : LS.stage === 'transfer' ? 'an expression you have not seen · ↵ checks · hint on request' : 'type it from memory · ↵ checks · hint on request'}</span>`;
  $('ln-exp').innerHTML = h || '&nbsp;';
  const s = Tutor.summary(TM(), Date.now());
  $('ln-mast').innerHTML = `${s.acquired} skills mastered · ${s.by.learning + s.by.practising} in progress · ${s.due.length} reviews due` + (LS.stage === 'worked' ? ` · <button class="linkbtn" id="ln-tog">explanations ${LN.explain ? 'on' : 'off'}</button>` : '');
}
// the answer box's mirrored layer: the same text, coloured by structure (by correctness only where the stage gives feedback)
function learnPaint(){
  const mir = $('lmir'), el = $('inp');
  if (learn() && LS.mode === 'chunks'){ mir.innerHTML = `<span class="hd">${esc(el.value)}</span>\u200b`; mir.style.height = el.offsetHeight + 'px'; mir.scrollTop = el.scrollTop; return }
  if (!learn() || !LG.I){ mir.innerHTML = ''; return }
  const I = LG.I, M = LG.M, v = I.src, cls = new Array(I.toks.length).fill('');
  const okNode = new Uint8Array(I.N.length);
  for (const n of I.N){ const t = M.iTo[n.id]; if (M.iUsed[n.id] || (t >= 0 && M.tS[t] === 2)) okNode[n.id] = 1 }
  const c = el.selectionStart, at = el === document.activeElement ? inputAt(c) : -1;
  const ht = LG.hover >= 0 ? LG.hover : LN.pin ?? -1, li = ht >= 0 ? M.tTo[ht] : -1;
  let cx = at; while (cx >= 0 && (I.N[cx].k === 'leaf' || I.N[cx].k === 'seq')) cx = cx === I.root ? -1 : I.N[cx].par;
  I.toks.forEach((t, i) => {
    const o = I.owner[i]; let ok = false;
    for (let x = o; x >= 0; x = I.N[x].par) if (okNode[x]){ ok = true; break }
    const n = I.N[o];
    let k = !LS.ink ? 'hd' : ok ? 'ok' : M.iTo[o] >= 0 ? 'hd' : 'pend';
    if (n.stray) k = 'bad';
    else if (t.k === 'open' && (n.k === 'grp' && n.open)) k += ' open';
    if (cx >= 0 && cx !== I.root && t.s >= I.N[cx].s && t.e <= I.N[cx].e) k += ' cx';
    if (li >= 0 && t.s >= I.N[li].s && t.e <= I.N[li].e) k += ' lk';
    cls[i] = k;
  });
  const gaps = new Set(LS.stage === 'faded' ? gapsNow(v) : []), GAP = '<span class="gap"></span>';
  const text = (a, b) => { let o = ''; for (let i = a; i < b; i++){ if (gaps.has(i)) o += GAP; o += esc(v[i]) } return o };
  let h = '', p = 0;
  I.toks.forEach((t, i) => { if (t.s > p) h += text(p, t.s); if (gaps.has(t.s)) h += GAP; h += `<span class="${cls[i]}">${esc(v.slice(t.s, t.e))}</span>`; p = t.e });
  h += text(p, v.length) + (gaps.has(v.length) && p <= v.length && !(I.toks.length && I.toks[I.toks.length - 1].s === v.length) ? GAP : '') + '\u200b';
  mir.innerHTML = h;
  mir.style.height = el.offsetHeight + 'px'; mir.scrollTop = el.scrollTop;
}
// skill -> every instance of it complete in the answer as it stands
function skillOK(){ const out = new Map(); for (const [id, ns] of LS.K) out.set(id, ns.every(n => LG.M.tS[n] === 2)); return out }
// a check (↵) in the unguided stages: the first one is the attempt that counts; after it the drawing is inked
function learnCheck(){
  if (LS.mode === 'chunks') return chunkCheck();
  if (!LG.M || !cur || LS.stage === 'worked' || LS.stage === 'faded' && LS.checks) return;
  LS.checks++;
  const st = skillOK(); if (!LS.first) LS.first = st;
  LS.ink = true; $('eq').classList.add('ink');
  const T = LG.T, parts = T.N[T.root].kids.filter(k => T.N[k].k !== 'sep' && TexStruct.frag(T, k).trim()), ok = parts.filter(k => LG.M.tS[k] === 2).length;
  LS.hintMsg = '';
  LS.msg = `${ok} of ${parts.length} parts right` + (ok < parts.length ? ' · the dim parts of the drawing are not right yet' : ' · check the spelling of what is left');
  learnInput();
}
// the hint ladder: each press gives the next rung and marks the skills it touched as assisted
function learnHint(){
  if (LS.mode === 'chunks') return chunkHint();
  if (!LG.M || !cur) return;
  const T = LG.T, M = LG.M, open = [...LS.K.entries()].filter(([, ns]) => !ns.every(n => M.tS[n] === 2));
  const touch = ids => { for (const id of ids) LS.touched.add(id) };
  let h = '';
  for (let guard = 0; guard < 4 && !h; guard++){
    const rung = Math.min(LS.hint, 3); LS.hint++;
    if (rung === 0){
      const ks = open.map(([id]) => id).filter(id => id[0] === 'k'), fs = open.map(([id]) => id).filter(id => id[0] === 'f');
      const ids = ks.length ? ks : fs; if (!ids.length) continue;
      h = `<span class="k">structures still needed</span> ${ids.map(id => esc(Tutor.label(id))).join(' · ')}`; touch(ids);
    } else if (rung === 1){
      const cs = open.map(([id]) => id).filter(id => id[0] === 'c'); if (!cs.length) continue;
      h = `<span class="k">commands still needed</span> ${cs.map(id => `<code>${esc(Tutor.label(id))}</code>`).join(' ')}`; touch(cs);
    } else {
      let f = LG.focus; if (f < 0) f = nextMissing();
      if (f < 0){ note('nothing is missing here'); return }
      if (rung === 2){
        let t = f; while (t >= 0 && !templateOf(t) && T.N[t].kids.length === 1) t = T.N[t].kids[0];
        const tp = t >= 0 ? templateOf(t) : null;
        if (!tp){ continue }
        h = `<span class="k">${esc(TexStruct.kindName(T.N[t]))} here</span> <code>${esc(tp)}</code>`;
        touch([...LS.K.entries()].filter(([, ns]) => ns.includes(t)).map(([id]) => id));
      } else {
        let t = LG.slot >= 0 && M.tS[LG.slot] !== 2 ? LG.slot : f;
        const parts = M.tS[f] === 1 ? TexStruct.missing(T, LG.I, M, f) : [];
        if (t === f && parts.length && parts[0].id !== f) t = parts[0].id;
        const [s, e] = TexStruct.inner(T, t); if (e <= s){ note('nothing is missing here'); return }
        for (let i = s; i < e; i++) revealed[i] = 1;
        revealedList.push(cur.t.slice(s, e)); drawHintline();
        h = `<span class="k">source of this part</span> <code>${esc(cur.t.slice(s, e))}</code>`;
        touch([...LS.K.entries()].filter(([, ns]) => ns.some(n => T.N[n].s >= s && T.N[n].e <= e || n === t)).map(([id]) => id));
        LS.hint = 3;                                             // further presses reveal the next missing part
      }
    }
  }
  if (!h) return note('nothing is missing here');
  round.hints++; streak = 0; LS.nh++; LS.hintMsg = h;
  for (const id of LS.touched) if (id.startsWith('c:')) LN.assist.add(id.slice(2));
  markStart(); learnFollow(); upd(); focusIn();
}
// ---- guided exercises (micro-1): the expression is taught chunk by chunk, each chunk highlighted in the drawing and
// practised with a micro-exercise suited to the player (micro.js); finished chunks are assembled into the line under
// the drawing and inked. Keyboard: 1–4 choose, ↵ check, tab hint, esc show this piece, alt+↵ type the whole expression.
const CH = {list: [], i: -1, steps: [], j: 0, done: new Set(), items: [], tries: 0, hinted: false, hr: 0, mcLeft: 1, sel: 0, wrong: new Set(), busy: false};
const STEP_TAG = {identify: 'recognise', predict: 'predict the drawing', complete: 'complete it', repair: 'repair it', build: 'build it', combine: 'put it together', choice: 'welcome'};
const curStep = () => LS.mode === 'chunks' ? CH.steps[CH.j] || null : null;
const curChunk = () => CH.list[CH.i] || null;
const chunkOverlap = (c, n) => !(n.e <= c.s || n.s >= c.e);
function chunkSetup(){
  const M = TM();
  const levelOf = ids => { let L = 1, fresh = false; for (const id of ids){ const r = M.sk[id]; L = Math.min(L, r ? r.L : Tutor.BKT.L0); if (!r || !r.n) fresh = true } return {L: ids.length ? L : 1, fresh} };
  CH.list = Micro.chunks(LG.T, LS.K, levelOf, LS.ex.focus);
  CH.done = new Set(); CH.items = []; CH.mcLeft = 1; CH.i = -1; CH.steps = []; CH.j = 0; CH.busy = false;
  if (!CH.list.length && !LS.ex.ask){ LS.mode = 'whole'; LS.stage = 'recall'; return false }
  LS.mode = 'chunks'; LS.ink = true; $('eq').classList.add('ink');
  $('src').hidden = false; $('src').classList.remove('worked'); $('src').classList.add('asm');
  if (LS.ex.ask){ CH.steps = [{type: 'choice', opts: ['I am new to LaTeX: teach me step by step', 'I know some LaTeX: let me show it'], answer: -1}]; CH.j = 0; stepShow(); return true }
  chunkNext();
  return true;
}
function chunkNext(){
  if (CH.j + 1 < CH.steps.length && CH.i >= 0){ CH.j++; return stepShow() }
  CH.i++; CH.j = 0;
  if (CH.i >= CH.list.length) return chunkFinish();
  const c = CH.list[CH.i];
  CH.steps = Micro.steps(c, {render: kh, mcLeft: CH.mcLeft});
  stepShow();
}
function stepShow(){
  const st = curStep(), c = curChunk(), el = $('inp');
  CH.tries = 0; CH.hinted = false; CH.hr = 0; CH.wrong = new Set(); CH.sel = 0; LS.hintMsg = '';
  if (st.type === 'identify' || st.type === 'predict') CH.mcLeft--;
  let v = '', caret = 0;
  if (st.type === 'complete'){ v = st.pre; caret = st.caret }
  else if (st.type === 'repair'){ v = st.bad; caret = v.length }
  el.value = v; prevVal = v; ES.prev = v; lastLen = v.length; el.rows = 1; el.readOnly = false;
  el.setSelectionRange(caret, caret);
  el.placeholder = Micro.MC(st.type) ? `press ${st.opts.map((_, k) => k + 1).join(', ')} to choose` : st.type === 'build' || st.type === 'combine' ? 'type the LaTeX for the highlighted piece · ↵ checks' : 'edit it · ↵ checks';
  $('pv').innerHTML = v && kh(v) ? kh(v).replace('class="katex-display"', 'class=""') : '';
  $('tag').textContent = `${STEP_TAG[st.type]}${c ? ` · piece ${CH.i + 1} of ${CH.list.length}` : ''}${LS.ex.focus ? ' · ' + Tutor.label(LS.ex.focus) : ''}`;
  $('b-skip').firstChild.textContent = 'show piece';
  chunkPaint(); stepPrompt(); learnPaint();
}
// the prompt for the current micro-exercise; beginners also get a line on what the command does
function stepPrompt(){
  const st = curStep(), c = curChunk();
  const what = c ? TexStruct.kindName(LG.T.N[c.node]) : '';
  const head = c?.head, ex = head && EXPLAIN[head] ? EXPLAIN[head].replace(/:\s*\\.*$/, '') : '';
  let h = '';
  if (st.type === 'choice') h = 'Before we start:';
  else if (st.type === 'identify') h = 'Which command draws the highlighted piece?';
  else if (st.type === 'predict') h = `Which drawing does <code>${esc(c.src)}</code> give?`;
  else if (st.type === 'complete') h = `Complete the ${esc(st.role)}${what && !/^(scripts|limits)$/.test(what) ? ' of this ' + esc(what) : ''}.` + (c.fresh && ex ? ` <span class="k">\\${esc(head)}: ${esc(ex)}</span>` : '');
  else if (st.type === 'repair') h = 'This LaTeX should draw the highlighted piece but does not (its drawing is under the box). Fix it.';
  else if (st.type === 'combine') h = 'Put it together: type the highlighted piece. Its inner pieces are in the line above.';
  else h = 'Type the LaTeX for the highlighted piece.';
  $('ln-exp').innerHTML = (LS.hintMsg ? LS.hintMsg + '<br>' : '') + h;
  const O = $('ln-opts');
  if (Micro.MC(st.type)){
    O.hidden = false;
    O.innerHTML = st.opts.map((o, k) => `<button data-i="${k}" class="${CH.wrong.has(k) ? 'no' : ''}${k === CH.sel ? ' sel' : ''}" tabindex="-1"><kbd>${k + 1}</kbd> ${st.type === 'predict' ? kinline(o.src) : st.type === 'identify' ? `<code>${esc(o)}</code>` : esc(o)}</button>`).join('');
  } else { O.hidden = true; O.innerHTML = '' }
  const s = Tutor.summary(TM(), Date.now());
  $('ln-mast').innerHTML = `${s.acquired} skills mastered · ${s.by.learning + s.by.practising} in progress · ${s.due.length} reviews due` + (st.type !== 'choice' ? ' · <span class="k">alt+↵ type the whole expression yourself</span>' : '');
}
// the drawing (finished and given parts inked, the current piece outlined) and the assembled line
function chunkPaint(){
  const T = LG.T, c = curChunk();
  const pending = CH.list.filter((x, i) => !CH.done.has(i));
  for (const [h, t] of LG.hOf){ const el = nodeEl(h); if (!el) continue; const n = T.N[t]; el.classList.toggle('ok', !pending.some(x => chunkOverlap(x, n))) }
  $('eq').querySelectorAll('.bok').forEach(x => x.classList.remove('bok'));
  $('eq').querySelectorAll('.lk').forEach(x => x.classList.remove('lk'));
  if (c) for (const el of drawnEls(c.node)) el.classList.add('lk');
  $('eq').classList.toggle('done', CH.i >= CH.list.length);
  const runs = Micro.assembled(cur.t, CH.list, CH.done, CH.i);
  $('src').innerHTML = runs.map(r => r.cls === 'cur' ? '<span class="box cur"></span>' : r.cls === 'todo' ? '<span class="box"></span>' : `<span class="${r.cls}">${esc(r.t)}</span>`).join('');
}
const chunkRight = (v, c) => { const a = canonOf(v.trim()), b = canonOf(c.src); return a.ok && b.ok ? a.key === b.key : norm(v).replace(/\s+/g, '') === norm(c.src).replace(/\s+/g, '') };
// typing steps: accepted as soon as the piece is right (equivalent spellings count)
function chunkLive(){
  const st = curStep(), c = curChunk(); learnPaint();
  if (!st || !c || Micro.MC(st.type) || CH.busy) return;
  if (chunkRight($('inp').value, c)) chunkCorrect();
}
function chunkCheck(){
  const st = curStep(), c = curChunk(); if (!st || !c || Micro.MC(st.type) || CH.busy) return;
  const v = $('inp').value;
  if (chunkRight(v, c)) return chunkCorrect();
  CH.tries++;
  let why = '';
  if (!v.trim()) why = 'nothing typed yet';
  else if (!kh(v)) why = 'this does not draw yet: check the braces and the command names';
  else {
    try {
      const T = TexStruct.build(c.src), I = TexStruct.build(v), M = TexStruct.match(T, I, fragKey), top = T.N[T.root].kids.length === 1 ? T.N[T.root].kids[0] : T.root;
      const parts = M.tS[top] === 1 ? TexStruct.missing(T, I, M, top) : [];
      why = parts.length ? parts.slice(0, 3).map(p => partText(p)).join(' · ') : 'it draws something else (compare the preview with the highlighted piece)';
    } catch { why = 'it draws something else' }
  }
  LS.hintMsg = `<span class="err">not yet:</span> ${esc(why)}${CH.tries >= 2 ? ' <span class="k">· tab for a hint, esc to see this piece</span>' : ''}`;
  stepPrompt();
}
function chunkChoose(k){
  const st = curStep(); if (!st || !Micro.MC(st.type) || CH.busy || k < 0 || k >= st.opts.length || CH.wrong.has(k)) return;
  if (st.type === 'choice'){ return placementChoice(k) }
  if (k === st.answer){
    const o = st.opts[k], c = curChunk();
    const head = st.type === 'identify' ? String(o).slice(1) : c.head, ex = head && EXPLAIN[head] ? EXPLAIN[head] : '';
    return chunkCorrect(st.type === 'identify' ? `right: <code>${esc(o)}</code>${ex ? ' · ' + esc(ex) : ''}` : 'right');
  }
  CH.tries++; CH.wrong.add(k);
  const o = st.opts[k];
  LS.hintMsg = st.type === 'identify' ? `<span class="err">not that one:</span> <code>${esc(o)}</code>${EXPLAIN[String(o).slice(1)] ? ' · ' + esc(EXPLAIN[String(o).slice(1)]) : ''}`
    : `<span class="err">not that one:</span> that drawing comes from <code>${esc(o.src)}</code>`;
  stepPrompt();
}
function chunkCorrect(msg){
  const st = curStep(), c = curChunk(); if (!st || !c) return;
  CH.busy = true;
  const ev0 = Micro.EVIDENCE[st.type], ev = CH.hinted && ev0 === 'recall' ? 'assisted' : ev0, ok = CH.tries === 0 && !CH.hinted;
  for (const id of c.skills) CH.items.push({id, ev, ok, legacy: id.startsWith('c:') && (mast2()[id.slice(2)]?.st || 0) >= 1});
  if (CH.j + 1 >= CH.steps.length) CH.done.add(CH.i);
  lastMsg = ''; note(msg ? '' : 'right'); if (msg) $('msg').innerHTML = msg;
  const at = cur.attempt;
  // a short beat so the inked piece and the message are seen, then straight on (no button to press)
  chunkPaint();
  setTimeout(() => { if (!cur || cur.attempt !== at || G.state !== 'ACTIVE' || LS.mode !== 'chunks') return; CH.busy = false; chunkNext() }, Micro.MC(st.type) ? 650 : 280);
}
// esc: show this piece (a failure for its skills), assemble it and go on
function chunkReveal(){
  const st = curStep(), c = curChunk(); if (!st || CH.busy) return;
  if (st.type === 'choice') return placementChoice(0);
  const ev = Micro.EVIDENCE[st.type];
  for (const id of c.skills) CH.items.push({id, ev, ok: false});
  CH.done.add(CH.i); CH.j = CH.steps.length;
  lastMsg = ''; $('msg').innerHTML = `this piece: <code>${esc(c.src)}</code>`;
  chunkPaint(); chunkNext();
}
function chunkHint(){
  const st = curStep(), c = curChunk(); if (!st || !c || CH.busy) return;
  CH.hinted = true; round.hints++; LS.nh++;
  if (Micro.MC(st.type)){
    const k = st.opts.findIndex((_, i) => i !== st.answer && !CH.wrong.has(i));
    if (k >= 0){ CH.wrong.add(k); LS.hintMsg = '<span class="k">one wrong choice taken away</span>' }
  } else if (CH.hr === 0){
    const tp = templateOf(c.node);
    LS.hintMsg = st.type === 'repair' ? `<span class="k">what is wrong</span> ${esc(st.why)}` : `<span class="k">${esc(TexStruct.kindName(LG.T.N[c.node]))}</span>${tp ? ` <code>${esc(tp)}</code>` : ''}`;
    CH.hr = 1;
  } else {
    LS.hintMsg = `<span class="k">the source of this piece</span> <code>${esc(c.src)}</code>`;
    revealedList.push(c.src); drawHintline();
  }
  for (const id of c.skills) LS.touched.add(id);
  stepPrompt(); upd(); focusIn();
}
// every piece done: the whole expression is assembled; it is accepted like any answer
function chunkFinish(){
  CH.i = CH.list.length; chunkPaint();
  const el = $('inp'); el.value = cur.t; prevVal = cur.t; ES.prev = cur.t;
  $('ln-opts').hidden = true; $('ln-exp').innerHTML = 'assembled';
  solve();
}
// alt+↵: skip the steps and type the whole expression (evidence as recall for the pieces not done yet)
function chunkWhole(){
  if (LS.mode !== 'chunks' || CH.busy) return;
  LS.mode = 'whole'; LS.stage = LS.ex.ask ? 'placement' : 'recall'; LS.ink = false; LS.first = null; LS.checks = 0;
  $('ln-opts').hidden = true; $('src').hidden = true; $('src').classList.remove('asm');
  $('eq').classList.remove('ink'); $('eq').querySelectorAll('.ok,.lk').forEach(x => x.classList.remove('ok', 'lk')); $('b-skip').firstChild.textContent = 'show answer';
  const el = $('inp'); el.value = ''; prevVal = ''; ES.prev = '';
  el.placeholder = STAGE_PH.recall; LS.hintMsg = ''; LS.msg = '';
  $('tag').textContent = learnTag();
  learnInput(); focusIn();
}
// the first time: new players start guided; players who know some LaTeX show it on unseen expressions first
function placementChoice(k){
  const M = TM(); M.asked = true;
  if (k === 1){ M.placement = 2; save(); LS.ex.ask = true; chunkWhole(); note('show what you know: type it from memory, ↵ checks') }
  else { save(); LS.ex.ask = false; CH.mcLeft = 1; CH.steps = []; CH.i = -1; if (!CH.list.length){ LS.ex.ask = false; chunkWhole(); return } chunkNext() }
}
$('ln-opts').addEventListener('click', e => { const b = e.target.closest('button'); if (b){ chunkChoose(+b.dataset.i); focusIn() } });
function chunkKey(e){
  const st = curStep(); if (!st) return false;
  if (e.key === 'Enter' && e.altKey){ e.preventDefault(); chunkWhole(); return true }
  if (Micro.MC(st.type)){
    if (/^[1-9]$/.test(e.key)){ e.preventDefault(); chunkChoose(+e.key - 1); return true }
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowLeft'){ e.preventDefault(); const n = st.opts.length; CH.sel = (CH.sel + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : n - 1)) % n; stepPrompt(); return true }
    if (e.key === 'Enter'){ e.preventDefault(); chunkChoose(CH.sel); return true }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey){ e.preventDefault(); return true }   // a choice step takes no typing
    if (e.key === 'Backspace' || e.key === 'Delete'){ e.preventDefault(); return true }
    return false;
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.isComposing){ e.preventDefault(); chunkCheck(); return true }
  return false;
}
// ---- learn editing aids (all optional; plain typing always works)
const insertText = s => { const el = $('inp'); el.focus({preventScroll: true}); if (!document.execCommand('insertText', false, s)) { el.setRangeText(s, el.selectionStart, el.selectionEnd, 'end'); el.dispatchEvent(new InputEvent('input', {inputType: 'insertText', data: s, bubbles: true})) } };
const setCaret = (a, b = a) => { $('inp').setSelectionRange(a, b); learnFollow() };
function slotStarts(){
  const I = LG.I || TexStruct.build($('inp').value), out = [];
  for (const n of I.N) if ((n.k === 'grp' && I.src[n.s] === '{' && !n.textual || n.k === 'grp' && n.textual || n.k === 'opt') && n.par >= 0 && (I.N[n.par].k === 'cmd' || I.N[n.par].k === 'scr')) out.push(n.s + 1);
  return [...new Set(out)].sort((a, b) => a - b);
}
function learnKey(e){
  const el = $('inp'), v = el.value, a = el.selectionStart, b = el.selectionEnd;
  if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey){
    if (!e.shiftKey && a === b){
      const m = /\\([a-zA-Z]+)$/.exec(v.slice(0, a)), next = v[a];
      if (m && next !== '{' && next !== '['){
        const spec = TexMap.ARGS[m[1]], n = m[1] === 'begin' ? 1 : Array.isArray(spec) ? spec[0] : spec || 0;
        if (n > 0){ e.preventDefault(); e.stopPropagation(); insertText('{}'.repeat(n)); setCaret(a + 1); return }
      }
      if (/[\^_]$/.test(v.slice(0, a)) && next !== '{'){ e.preventDefault(); e.stopPropagation(); insertText('{}'); setCaret(a + 1); return }
    }
    const S = slotStarts(), to = e.shiftKey ? [...S].reverse().find(x => x < a) : S.find(x => x > a);
    if (to != null){ e.preventDefault(); e.stopPropagation(); setCaret(to); return }
    return;                                                    // no slot that way: Tab stays the hint key
  }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.ctrlKey && !e.metaKey){
    e.preventDefault(); e.stopPropagation();
    const I = LG.I;
    if (e.key === 'ArrowDown'){ const prev = LG.selStack.pop(); if (prev) setCaret(prev[0], prev[1]); return }
    // smallest structure strictly larger than the selection
    let best = null;
    for (const n of I.N){
      if (a === b && n.k === 'leaf') continue;                // from a caret, start with the structure around it
      for (const [s0, e0] of [TexStruct.inner(I, n.id), [n.s, n.e]]){
        if (s0 <= a && e0 >= b && (e0 - s0) > (b - a) && (!best || e0 - s0 < best[1] - best[0])) best = [s0, e0];
      }
    }
    if (best){ LG.selStack.push([a, b]); LG.selStack.v = v; setCaret(best[0], best[1]) }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (e.key === '{' && a === b && (a === v.length || /[\s})\]^_&$,.;=+\-]/.test(v[a]))){ e.preventDefault(); e.stopPropagation(); insertText('{}'); setCaret(a + 1); return }
  if (e.key === '}' && a === b && v[a] === '}' && braceBalance(v) === 0){ e.preventDefault(); e.stopPropagation(); setCaret(a + 1); return }
  if (e.key === 'Backspace' && a === b && v[a - 1] === '{' && v[a] === '}' && v[a - 2] !== '\\'){ e.preventDefault(); e.stopPropagation(); el.setSelectionRange(a - 1, a + 1); insertText(''); if (el.value === v){ el.setRangeText('', a - 1, a + 1, 'end'); el.dispatchEvent(new InputEvent('input', {inputType: 'deleteContentBackward', bubbles: true})) } return }
}
function braceBalance(v){ let d = 0; for (let i = 0; i < v.length; i++){ if (v[i] === '\\'){ i++; continue } if (v[i] === '{') d++; else if (v[i] === '}') d-- } return d }
/* Legacy mastery records (mast-2 per command, famM per family) are kept read-only: a command the old learn mode
 * had marked familiar starts the new model with a higher prior (tutor.js BKT.L0familiar). */
function mast2(){
  if (!store.mast2){ store.mast2 = {}; for (const [c, m] of Object.entries(store.mastV1 || store.mast || {})) store.mast2[c] = {st: Math.min(1, m.st || 0), g: m.ok || 0, a: 0, i: 0, ex: [], days: [], from: 'mast-1'} }
  return store.mast2;
}
function famM(){ return store.famM || (store.famM = {}) }
function cmdTokens(t){ const out = []; const re = /\\([a-zA-Z]+|[,;!|])/g; let m; while ((m = re.exec(t))) out.push({s: m.index, e: m.index + m[0].length, c: m[1]}); return out }
/* Evidence from one finished learn exercise, per skill in it (tutor.js records it: BKT + FSRS):
 *   worked                          copy (a learning opportunity, not evidence of knowledge)
 *   faded, skill inside a gap       assisted; right = every instance right at the first check (or at the finish)
 *   faded, outside the gaps         copy
 *   recall / transfer / review      a skill a hint touched: assisted, right if finished; otherwise recall, or
 *                                   transfer on an unseen whole expression for a skill met before (a success a day
 *                                   or more after the skill was last practised becomes delayed-retention evidence)
 * Right means every instance of the skill was complete at the first check, or at the finish if there was no check;
 * an answer accepted as a whole counts every skill right (equivalent spellings included). Pasted answers are not
 * evidence. "Show answer" records what was not complete as a failure. */
function tutorRecord(kind, now = Date.now()){
  if (!LG.T || !LS.stage || kind === 'pasted') return null;
  const M = TM(), solved = kind === 'solved', fin = solved ? null : skillOK(), first = LS.first;
  const legacy = id => id.startsWith('c:') && (mast2()[id.slice(2)]?.st || 0) >= 1;
  const inGap = ns => LS.holes.some(([s, e]) => ns.some(n => LG.T.N[n].s >= s && LG.T.N[n].e <= e));
  const items = [];
  // guided: the micro-exercises' evidence; skills taught by none of them were given, so they get none
  if (LS.mode === 'chunks') items.push(...CH.items);
  const covered = new Set(CH.items.map(x => x.id));
  if (LS.mode !== 'chunks') for (const [id, ns] of LS.K){
    if (covered.has(id)) continue;
    const end = solved || fin.get(id), atFirst = first ? !!first.get(id) : end, hinted = LS.touched.has(id);
    let ev, ok;
    if (LS.stage === 'worked'){ ev = 'copy'; ok = end }
    else if (LS.stage === 'faded'){ if (!inGap(ns)){ ev = 'copy'; ok = end } else { ev = 'assisted'; ok = !hinted && (first ? first.get(id) : end) } }
    else if (hinted){ ev = 'assisted'; ok = end }
    else { ev = LS.stage === 'placement' ? 'transfer' : LS.stage !== 'recall' && LS.ex?.whole && M.sk[id]?.n ? 'transfer' : 'recall'; ok = first ? atFirst : end }
    items.push({id, ev, ok: !!ok, legacy: legacy(id)});
  }
  if (LS.mode === 'whole') items.unshift(...CH.items);
  const out = Tutor.record(M, items, now, {stage: LS.stage, focus: LS.ex?.focus, solved, firstTry: solved && !LS.nh && !LS.checks, hints: LS.nh, ctx: LS.ex?.ctx});
  save(); lstatsPaint();
  return out;
}
// learn: the tutor plans a skill and a stage, then cuts a new exercise from a sample of the bank
const LP = {freq: null, n: 0};
function learnFreq(){
  if (LP.freq && LP.n >= 250) return LP.freq;
  const f = new Map(); let n = 0;
  for (let k = 0; k < 400 && pool.length; k++){
    const x = pool[Math.random() * pool.length | 0]; if (!x || x.e.length > 600) continue;
    let B; try { B = TexStruct.build(norm(x.e)) } catch { continue }
    n++; for (const id of Tutor.skillsOf(B).keys()) f.set(id, (f.get(id) || 0) + 1);
  }
  LP.freq = f; LP.n = n; return f;
}
async function drawLearn(){
  if (pool.length < 600) await poolMore();
  if (pool.length < 4000) poolMore();
  const M = TM(), now = Date.now();
  if (round && !round.lsnap){ round.lsnap = {}; for (const [id, r] of Object.entries(M.sk)) round.lsnap[id] = Tutor.statusOf(r); round.lsince = now }
  const freq = learnFreq(), avail = new Set(freq.keys()), common = id => (freq.get(id) || 0) / Math.max(1, LP.n);
  const ask = !M.asked && !Object.keys(M.sk).length;
  for (let tries = 0; tries < 6 && avail.size; tries++){
    let P = Tutor.plan(M, now, avail, common); if (!P) break;
    // placement: a player who said they know some LaTeX shows it on unseen expressions before any teaching
    if (M.placement > 0 && P.stage !== 'review'){ const f = [...avail].filter(id => !Tutor.mastered(M.sk[id])).sort((a, b) => common(b) - common(a))[tries] || P.focus; P = {focus: f, stage: 'placement', why: 'placement'} }
    const sample = []; for (let k = 0; k < 1500 && pool.length; k++){ const x = pool[Math.random() * pool.length | 0]; sample.push({e: norm(x.e), p: x.p, src: x}) }
    const C = Tutor.candidates(M, P, sample, {drawable: f => !!kh(f), max: 30});
    if (!C.length){ avail.delete(P.focus); continue }
    const pick = C[Math.floor(Math.random() * Math.min(3, C.length))], x = pick.x.src;
    Tutor.remember(M, {e: pick.e, x: pick.x, focus: P.focus, intro: P.intro && P.stage !== 'placement'});
    if (P.stage === 'placement') M.placement--;
    const ratio = pick.e.length / Math.max(1, norm(x.e).length);
    return {e: pick.e, p: x.p, T: pick.whole ? x.T : Math.max(1, x.T * ratio), k: x.k, id: x.id, sid: pick.whole ? x.sid : null, h: pick.whole ? x.h : null, q: pick.whole ? x.q : undefined, lic: x.lic,
      ex: {stage: P.stage, focus: P.focus, why: P.why, whole: pick.whole, ctx: pick.ctx, ask}};
  }
  const x = pickAdaptive(runCfg.im, null);
  if (x){ x.ex = {stage: 'recall', focus: null, whole: true}; Tutor.remember(M, {e: norm(x.e), x, focus: null}) }
  return x;
}
// learn progress (replaces points, speed and streak in learn mode)
function lstatsPaint(){
  if (!learn()) return;
  const M = TM(), s = Tutor.summary(M, Date.now()), m = Tutor.measures(M);
  $('ls-mast').textContent = s.acquired; $('ls-prog').textContent = s.by.learning + s.by.practising; $('ls-due').textContent = s.due.length;
  $('ls-unseen').textContent = m.unseen.n ? `${m.unseen.firstTry}/${m.unseen.n}` : '–';
  $('ls-delay').textContent = m.delayed.n ? `${m.delayed.ok}/${m.delayed.n}` : '–';
}
// learn results: what was learned, what is weak, what comes back when; evaluation apart from tutorial completion
function learnResults(){
  const M = TM(), now = Date.now(), s = Tutor.summary(M, now), since = round.lsince || round.t0 || 0, m = Tutor.measures(M, since), all = Tutor.measures(M);
  const snap = round.lsnap || {}, rank = {new: 0, learning: 1, practising: 2, mastered: 3, retained: 4};
  const practised = new Set(); for (const x of (M.log || [])) if (x.at >= since) for (const [id] of x.items) practised.add(id);
  const sortIds = ids => [...ids].sort((a, b) => (a[0] === 'c') - (b[0] === 'c') || (a < b ? -1 : 1));
  const moved = sortIds([...practised].filter(id => rank[Tutor.statusOf(M.sk[id])] > rank[snap[id] || 'new']));
  const acquired = moved.filter(id => rank[Tutor.statusOf(M.sk[id])] >= 3);
  const lab = id => id.startsWith('c:') ? `<code>${esc(Tutor.label(id))}</code>` : esc(Tutor.label(id));
  const frac = (a, n) => n ? `${a} of ${n}` : 'none yet';
  const byStage = {}; for (const x of (M.log || [])) if (x.at >= since) byStage[x.stage] = (byStage[x.stage] || 0) + 1;
  const h = [];
  h.push(`<p><b>skills acquired this session</b> ${acquired.length ? acquired.map(lab).join(' · ') : 'none yet (a skill counts as acquired once it is solid on its own and on an unseen expression)'}</p>`);
  if (moved.length) h.push(`<p><b>progress</b> ${moved.filter(id => !acquired.includes(id)).slice(0, 14).map(id => `${lab(id)} <span class="k">${Tutor.statusOf(M.sk[id])}</span>`).join(' · ') || '<span class="k">see above</span>'}</p>`);
  h.push(`<p><b>needs work</b> ${s.weak.length ? s.weak.map(lab).join(' · ') : '<span class="k">nothing stands out yet</span>'}</p>`);
  h.push(`<p><b>coming back for review</b> ${s.due.length ? `${s.due.length} due now · ` : ''}${s.upcoming.length ? s.upcoming.map(u => `${lab(u.id)} <span class="k">${daysText(u.due - now)}</span>`).join(' · ') : '<span class="k">nothing scheduled yet</span>'}</p>`);
  h.push(`<p class="k">measured on exercises you had not seen: right first time ${frac(m.unseen.firstTry, m.unseen.n)} this session (${frac(all.unseen.firstTry, all.unseen.n)} overall) · unseen whole expressions ${frac(m.transfer.firstTry, m.transfer.n)} · recall a day or more later ${frac(all.delayed.ok, all.delayed.n)} overall</p>`);
  h.push(`<p class="k">exercises this session: ${[['worked', 'guided, early'], ['faded', 'guided, harder'], ['placement', 'placement'], ['recall', 'from memory'], ['transfer', 'unseen expression'], ['review', 'review']].filter(([k]) => byStage[k]).map(([k, w]) => `${byStage[k]} ${w}`).join(' · ') || 'none'} · tutorials finished ${m.tutorials.done} of ${m.tutorials.n} (practice, not a measure of learning) · ${s.acquired} skills mastered in all, ${s.by.retained} of them recalled after a delay</p>`);
  $('r-learn').innerHTML = h.join('');
}
$('learn').addEventListener('click', e => { if (e.target.id === 'ln-tog'){ LN.explain = !LN.explain; store.lnExplain = LN.explain; save(); learnFollow(); focusIn() } });
// the drawing: hover shows a piece, click pins it (the hint line and the hint button then speak about that piece)
const targetOfEl = el => { for (let x = el; x && x !== $('eq'); x = x.parentElement){ if (x.dataset?.h != null && LG.hOf?.has(+x.dataset.h)) return LG.hOf.get(+x.dataset.h) } return -1 };
// (in the unguided stages, before a check, the drawing does not say which typed piece stands for which drawn one)
function srcLight(t){ const S = $('src'); S.querySelectorAll('.tk.lk').forEach(x => x.classList.remove('lk')); if (t < 0 || S.hidden || !LG.T) return; const n = LG.T.N[t]; S.querySelectorAll('.tk').forEach(x => { const k = LG.T.toks[+x.dataset.t]; if (k && k.s >= n.s && k.e <= n.e) x.classList.add('lk') }) }
$('eq').addEventListener('pointermove', e => { if (!learn() || hintMode || LN.pin != null || !LG.T || !LS.ink || LS.mode === 'chunks') return; const t = targetOfEl(e.target); if (t < 0 || t === LG.hover) return; LG.hover = t; $('eq').querySelectorAll('.lk').forEach(x => x.classList.remove('lk')); for (const el of drawnEls(t)) el.classList.add('lk'); srcLight(t); learnPaint() });
$('eq').addEventListener('pointerleave', () => { if (learn() && LS.mode !== 'chunks'){ LG.hover = -1; srcLight(-1); learnFollow() } });
// worked example: pointing at a piece of the source lights up what it draws
const srcNode = el => { const tk = el?.closest?.('.tk'); if (!tk || !LG.T) return -1; let n = LG.T.owner[+tk.dataset.t]; while (n != null && n >= 0 && !drawnEls(n).length) n = LG.T.N[n].par; return n ?? -1 };
$('src').addEventListener('pointermove', e => { if (!learn() || LS.stage !== 'worked' || LS.mode === 'chunks' || !LG.T) return; const t = srcNode(e.target); if (t === LG.hover) return; LG.hover = t; $('eq').querySelectorAll('.lk').forEach(x => x.classList.remove('lk')); for (const el of drawnEls(t)) el.classList.add('lk'); srcLight(t) });
$('src').addEventListener('pointerleave', () => { if (learn() && LS.stage === 'worked' && LS.mode !== 'chunks'){ LG.hover = -1; srcLight(-1); learnFollow() } });
$('eq').addEventListener('click', e => { if (!learn() || hintMode || !LG.T || !LS.ink || LS.mode === 'chunks') return; const t = targetOfEl(e.target); LN.pin = LN.pin === t || t < 0 ? null : t; learnFollow() });

// ---------------------------------------------------------------- wide equations: scroll indicator
function eqBar(){
  const el = $('eq'), over = el.scrollWidth > el.clientWidth + 2;
  $('eqbar').hidden = !over; if (!over) return;
  const th = $('eqthumb'); th.style.left = (el.scrollLeft / el.scrollWidth * 100) + '%'; th.style.width = (el.clientWidth / el.scrollWidth * 100) + '%';
}
$('eq').addEventListener('scroll', eqBar, {passive: true}); addEventListener('resize', eqBar);
$('b-scan').onclick = () => { cfg.scan = !cfg.scan; store.cfg3 = cfg; save(); paintAll() };

// ---------------------------------------------------------------- boot + links (#c-… challenge, #room-… invite)
function readHash(){
  const h = location.hash.slice(1);
  let m = /^c-([pcy])([xemhb])(\d+)-([0-9a-z]+)$/.exec(h);
  if (m){
    cfg.mode = {p: 'practice', c: 'compete', y: 'practice'}[m[1]]; cfg.diff = {x: 'any', e: 'easy', m: 'medium', h: 'hard', b: 'brutal'}[m[2]];
    if (cfg.mode === 'compete'){ if (CONFIG.compete.times.includes(+m[3])) cfg.time = m[3] } else if (['10', '25', '50', '0'].includes(m[3])) cfg.n = m[3];
    return {seed: parseInt(m[4], 36) >>> 0, challenge: true};
  }
  m = /^room-([a-z0-9]{6}(?:[a-z0-9]{2})?)$/i.exec(h);
  if (m){ cfg.mode = 'multi'; return {room: m[1].toUpperCase()} }
  return {};
}
let pendingSeed = 0;
async function boot(){
  try {
    const r = await fetch('data/manifest.json'); man = await r.json(); eqEngine(); eqWarm();
    $('bank').textContent = `equation bank: ${man.count.toLocaleString()} equations from ${man.papers.toLocaleString()} arXiv papers`;
    poolOrder = [...Array(man.shards).keys()].sort(() => Math.random() - .5);
    const link = readHash(); paintAll(); lbInit();
    ratedReap().then(r => { if (r.length) sticky('an unfinished rated attempt was recorded as abandoned') }).catch(() => {});
    RS.reapT = setInterval(() => ratedReap().catch(() => {}), 5000);
    const saved = ss.get('ltx-mp');
    if (saved && Date.now() - saved.at < 30 * 60e3 && saved.code){                     // reconnect after a reload
      cfg.mode = 'multi'; paintAll(); G.dispatch('reconnect');
      Object.assign(MP, {pid: saved.pid || SID, name: saved.name, j: saved.j, spec: !!saved.spec});
      setView('browser'); mpMsg('reconnecting to room ' + saved.code + '…');
      await joinRoom(saved.code, true);
      const st = MP.st, pr = saved.pr;
      if (st && pr && pr.m === st.match && pr.state === 'racing' && (st.status === 'race' || st.status === 'countdown') && (st.roster || []).some(x => x.pid === MP.pid)){
        await beginRace(pr.i, {pts: pr.pts});
      } else if (MP.room){ G.dispatch('lobby'); setView(MP.spec && st?.status !== 'lobby' ? 'race' : 'lobby') }
      else { G.dispatch('browse'); setView('browser') }
      return;
    }
    if (cfg.mode === 'multi'){
      G.dispatch('browse'); setView('browser'); $('tag').textContent = 'multiplayer';
      if (link.room){ $('mp-joincode').value = link.room; mpMsg('press join to enter the room') }
      return;
    }
    if (link.seed) pendingSeed = link.seed;
    if (competitiveSolo()){ G.dispatch('configure'); showConfig(); if (link.challenge) note('challenge: press start for the same equations as the link'); return }
    setView('play');
    await startRound(link.seed ? {seed: link.seed} : {});
    if (link.challenge) note('challenge: same equations as the link you opened');
  } catch (err){ $('eq').textContent = 'could not load the equation bank'; console.error(err) }
}
addEventListener('hashchange', () => { const l = readHash(); paintAll(); if (l.seed){ pendingSeed = l.seed; enterMode() } else if (l.room){ cfg.mode = 'multi'; enterMode(); $('mp-joincode').value = l.room } });

// ---------------------------------------------------------------- profile, boards, privacy, feedback, data deletion
const curOf = d => { const G = window.Glicko2; if (!G) return null; const s = rtRoll(rtState(d)); const p = G.rate(s.base, G.periodGames(s.games, CONFIG.mp.perOpp, s.base, CONFIG.mp.maxE)); return {s, rating: s.games.length ? p.rating : s.base.rating, rd: s.games.length ? p.rd : G.rate(s.base, []).rd} };
const spark = xs => { if (!xs.length) return ''; const lo = Math.min(...xs), hi = Math.max(...xs), b = '▁▂▃▄▅▆▇█'; return xs.map(x => b[hi === lo ? 3 : Math.round((x - lo) / (hi - lo) * 7)]).join('') };
const avgOf = xs => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0;
async function rankedBoard(){
  if (!LB.db) return null;
  try {
    const q = await within(LB.db.collection('ratings').limit(200).get(), 10000); if (!q) return null;
    return q.docs.map(d => { const c = curOf(d.data()); return c && {id: d.id, name: typeof d.data().name === 'string' && d.data().name.trim() ? d.data().name.slice(0, 24) : 'player', rating: Math.round(c.rating), rd: c.rd, n: c.s.n} })
      .filter(r => r && r.n > 0 && !window.Glicko2.provisional(r)).sort((a, b) => b.rating - a.rating).slice(0, 10);
  } catch { return null }
}
function renderSources(){
  if (!man?.licences) { $('pf-src-body').innerHTML = '<div class="k">licence data is not in this equation bank</div>'; return }
  const L = man.licences, tot = Object.values(L).reduce((a, b) => a + b, 0), row = k => L[k] ? `<div>${esc(LIC_TEXT[k] || k)}: ${L[k].toLocaleString()} (${(100 * L[k] / tot).toFixed(1)}%)</div>` : '';
  $('pf-src-body').innerHTML = `<div class="k">every equation is cited to its arXiv paper. Bank ${esc(man.digest || '')}, built ${esc(man.built || '')}.</div>`
    + Object.keys(LIC_TEXT).map(row).join('')
    + `<div class="k">Equations quoted from papers under arXiv's non-exclusive licence, or with no recorded licence, are used as short attributed quotations; that is an assumption, not legal advice.</div>`
    + `<div class="ctl"><button id="pf-cons">${store.cons ? 'openly licensed only: on' : 'openly licensed only: off'}</button></div>`
    + `<div class="k">On: solo modes draw only from CC0 abstract text, CC0, public-domain, CC BY and CC BY-SA papers (${(man.conservative || 0).toLocaleString()} equations). Multiplayer always uses the whole bank so every player gets the same equations. To ask for an equation or paper to be removed, send feedback with its arXiv id.</div>`;
  $('pf-cons').onclick = () => { store.cons = !store.cons; save(); resetPool(); renderSources(); if (casualMode()) enterMode() };
}
// ---- profile: the TCR first, its parts behind "rating details"
function tcrBlock(){
  const now = Date.now(), d = ratedDoc(), st = d.tcr || TCR.fresh(), c = TCR.composite(st, mNow(), now), left = Rated.left(d.rated.attempts, now, CONFIG.rated.perDay);
  const ev = st.events.filter(e => e.kind !== 'void'), lastEv = ev[ev.length - 1];
  const delta = lastEv && lastEv.before.status !== 'unrated' && lastEv.after.status !== 'unrated' ? ' ' + signed(lastEv.after.tcr - lastEv.before.tcr) : '';
  const big = c.status === 'unrated' ? 'unrated' : `${Math.round(c.tcr)}${delta}${c.status === 'provisional' ? ' · provisional' : ''}`;
  if (!st.tcr2 && st.v) rtx(x => { x.tcr = TCR.migrate2(x.tcr || TCR.fresh(), now) });      // tcr-1 → tcr-2 record (kept side by side)
  const mc = RT.doc?.mc, c3 = TCR.composite3(st, mNow(), mc ? {mu: mc.mu, sigma: mc.sigma, n: mc.n} : null, now);
  const need = c.status === 'unrated' ? (!st.nS && !mNow()?.n ? 'play rated survival and ranked timed matches to get one' : !st.nS ? 'play a rated survival run to get one' : 'play a ranked timed match to get one')
    : c.status === 'provisional' ? `established after ${TCR.P.estS.attempts} rated survival runs and ${TCR.P.estM.matches} ranked matches (now ${st.nS} and ${mNow()?.n || 0})` : '';
  const rel = MatchRules.active(store.rel, now).length, cd = MatchRules.cooldownLeft(store.rel, now);
  const A = d.rated.attempts.slice(-8).reverse();
  const L = (k, v) => `<div><span class="k">${k}</span> ${v}</div>`;
  return `<div class="tcr"><span class="k">tex competitive rating</span> <b id="pf-tcr">${big}</b>${st.peak != null ? ` <span class="k">· peak ${Math.round(st.peak)}</span>` : ''}</div>`
    + (need ? `<div class="k">${need}</div>` : '')
    + L('rated survival attempts', `${left} / ${CONFIG.rated.perDay} left today · resets ${resetTime(now)}`)
    + `<details class="how" id="pf-tcrd"><summary>rating details</summary>`
    + L('survival skill', st.nS ? `${Math.round(st.S)} ± ${Math.round(c.rdS)} · ${st.nS} rated run${st.nS === 1 ? '' : 's'}` : 'no rated runs yet')
    + L('multiplayer skill (timed)', mNow()?.n ? `${Math.round(c.M)} ± ${Math.round(c.rdM)} · ${mNow().n} ranked match${mNow().n === 1 ? '' : 'es'}` : 'no ranked matches yet')
    + L('contest skill', mc?.n ? `${Math.round(mc.mu)} ± ${Math.round(mc.sigma)} · ${mc.n} ranked contest${mc.n === 1 ? '' : 's'}` : 'no ranked contests yet')
    + L('weighting', `${Math.round(c.w * 100)}% survival, ${100 - Math.round(c.w * 100)}% multiplayer (policy ${esc(c.policy)})`)
    + L('status', c.status)
    + L('three-part rating (experimental)', c3.tcr == null ? `not available until you have all three parts (missing: ${c3.missing.join(', ')})` : `${Math.round(c3.tcr)} ± ${Math.round(c3.rd)} · 30% survival, 35% timed, 35% contest · not used yet`)
    + (st.lat ? L('survival skill, latent estimate (shadow)', `${Math.round(st.lat.S)} ± ${Math.round(st.lat.rd)} · skips and abandonment as observed, without penalties`) : '')
    + L('reliability', `${rel ? rel + ' recent incident' + (rel === 1 ? '' : 's') : 'no recent incidents'}${cd ? ` · ranked queue cooldown ${Math.ceil(cd / 1000)} s` : ''} · kept apart from skill`)
    + L('versions', `${TCR.VERSION} · ${TCR.EST} (shadow ${TCR.EST2}) · ${TCR.VERSION2} experimental · ${Rated.VERSION} · ${SCORING_VERSION} · ${Editor.VERSION} · ${esc(window.TexCanon?.CANON.version || '')} · ${Glicko2.LOP} · ${PLRate.VERSION} · ${Contest.VERSION}`)
    + L('recent rated attempts', A.length ? '<br>' + A.map(a => `${new Date(a.committed || a.created).toLocaleDateString()} · ${a.state}${a.est ? ' · run estimate ' + a.est.R : ''}${a.cause ? ' · ' + esc(a.cause) : ''}`).join('<br>') : 'none yet')
    + `<div class="k">Computed in this browser from your own results. It is not an official rating and has no world rank, because there is no verified server or leaderboard behind it yet.</div>`
    + (st.events.some(e => e.kind !== 'void') ? `<div class="charts">${tcrCharts(st)}</div>` : '') + '</details>';
}
function tcrCharts(st){
  const E = st.events.filter(e => e.kind !== 'void');
  const tc = E.filter(e => e.after.status !== 'unrated').map((e, i) => [i + 1, e.after.tcr]);
  const sv = E.filter(e => e.kind === 'surv').map((e, i) => [i + 1, e.after.S]);
  const sb = E.filter(e => e.kind === 'surv').map((e, i) => [i + 1, e.after.S - 2 * e.after.rdS, e.after.S + 2 * e.after.rdS]);
  const mp = E.filter(e => e.kind === 'mp').map((e, i) => [i + 1, e.after.M]);
  const depth = (store.surv.log || []).filter(r => r.f === 'rated').map((r, i) => [i + 1, r.c]);
  return plot({pts: tc, xl: 'rating event #', yl: 'tcr', line: true})
    + plot({pts: sv, xl: 'rated run #', yl: 'survival skill (±2 rd)', line: true, band: sb.length ? sb : null})
    + plot({pts: mp, xl: 'ranked match #', yl: 'multiplayer skill', line: true})
    + plot({pts: depth, xl: 'rated run #', yl: 'rated run: cleared', line: true});
}
async function renderProfile(){
  renderSources();
  const H = store.hist || [], last = H.slice(-20), S = store.surv, line = (k, v) => `<div><span class="k">${k}</span> ${v}</div>`;
  $('pf-sub').textContent = `${uname()}${LB.uid ? '' : ' · this browser only'}`;
  const bests = Object.entries(store.pb3).filter(([, v]) => v.v === SCORING_VERSION).sort((a, b) => b[1].pts - a[1].pts).slice(0, 5).map(([k, v]) => `${esc(k)}: ${v.pts.toLocaleString()} pts · ${v.wpm} wpm · ${v.acc}%`).join('<br>') || 'none yet';
  const lv = ['blind', 'learn'].filter(m => store.irt[m]?.n).map(m => `${m === 'blind' ? 'type' : 'learn'} ${levelOf(store.irt[m])}`).join(' · ') || 'not measured yet';
  const ts = Tutor.summary(TM(), Date.now()), tm = Tutor.measures(TM());
  const c = RT.doc ? curOf(RT.doc) : null, s = c?.s;
  const rk = s && s.n ? `${Math.round(c.rating)}${window.Glicko2.provisional(c) ? ' · provisional' : ''} · peak ${Math.max(s.peak, Math.round(c.rating))} · ${s.w}–${s.l}–${s.dr} (W–L–D) in ${s.n} match${s.n === 1 ? '' : 'es'}${s.hist.length > 1 ? ' · ' + spark(s.hist.slice(-30).map(h => h.rating)) : ''}` : 'no ranked matches yet';
  const head = tcrBlock() + line('unofficial ranked rating', rk)
    + line('solo level', lv)
    + line('solo bests', '<br>' + bests)
    + line('survival', `casual ${S.runs} runs · best ${S.best ? S.best.c + ' cleared' : '–'}${store.survR ? ` · rated ${store.survR.runs} runs · best ${store.survR.best ? store.survR.best.c + ' cleared' : '–'}` : ''}`)
    + line(`last ${last.length} rounds`, last.length ? `${avgOf(last.map(h => h.wpm))} wpm ${spark(last.map(h => h.wpm))} · ${avgOf(last.map(h => h.acc))}% acc ${spark(last.map(h => h.acc))}` : 'none yet')
    + line('learn', `${ts.acquired} skills mastered · ${ts.by.learning + ts.by.practising} in progress · ${ts.due.length} reviews due · unseen right first time ${tm.unseen.n ? tm.unseen.firstTry + ' of ' + tm.unseen.n : '–'} · delayed recall ${tm.delayed.n ? tm.delayed.ok + ' of ' + tm.delayed.n : '–'}`)
    + `<details class="how"><summary>charts</summary>${renderLongCharts()}</details>`;
  $('pf-body').innerHTML = head + (LB.db ? '<span class="k">ranked board · established ratings only · unofficial</span><div>loading…</div>' : '');
  if (!LB.db) return;
  const rows = await rankedBoard(); if (!$('prof').classList.contains('show')) return;
  $('pf-body').innerHTML = head + '<span class="k">ranked board · established ratings only · unofficial</span>' + (rows === null ? '<div>the board could not be reached</div>' : rows.length ? rows.map((r, i) => `<div>${i + 1}. ${esc(r.name)}${r.id === LB.uid ? ' (you)' : ''} · ${r.rating} · ${r.n} matches</div>`).join('') : '<div>no established ratings yet</div>');
}
let delArmed = false;
function openProfile(){ delArmed = false; $('pf-del').textContent = 'delete my data'; $('pf-msg').textContent = ''; $('prof').classList.add('show'); $('pf-close').focus(); rtLoad().finally(renderProfile) }
function closeProfile(){ $('prof').classList.remove('show'); focusIn() }
const FB = {last: 0};
async function sendFeedback(){
  const t = $('pf-fb').value.trim().slice(0, 1000); if (!t) return;
  if (Date.now() - FB.last < 30000){ $('pf-msg').textContent = 'please wait a little before sending more'; return }
  FB.last = Date.now(); const item = {kind: 'feedback', text: t, at: Date.now(), v: man?.canon || ''};
  store.reports = [...(store.reports || []), item].slice(-50); save();
  let sent = false;
  try { if (LB.db){ const ref = LB.db.doc('reports/' + LB.uid), snap = await ref.get(), items = snap.exists ? [...(snap.data().items || [])] : []; await ref.set({items: [...items, item].slice(-30)}); sent = true } } catch {}
  $('pf-fb').value = ''; $('pf-msg').textContent = sent ? 'thanks, sent' : 'saved in this browser only (the game could not reach its storage)';
}
async function deleteData(){
  if (!delArmed){ delArmed = true; $('pf-del').textContent = 'press again to delete everything'; $('pf-msg').textContent = 'this removes your bests, history, ratings, board entries and reports, here and on the shared boards'; return }
  $('pf-del').disabled = true; let failed = 0;
  if (MP.room) try { await leaveRoom('') } catch {}
  if (LB.db) for (const c of ['ratings', 'surv', 'reports']) try { await LB.db.doc(c + '/' + LB.uid).delete() } catch { failed++ }
  for (const k of Object.keys(localStorage)) if (k === 'texterm' || k.startsWith('ltx')) localStorage.removeItem(k);
  try { sessionStorage.removeItem('ltx-mp') } catch {}
  for (const k of Object.keys(store)) delete store[k];
  $('pf-msg').textContent = failed ? `local data deleted; ${failed} shared entr${failed === 1 ? 'y' : 'ies'} could not be reached, try again later` : 'deleted. the page will now reload';
  $('pf-del').disabled = false; delArmed = false;
  if (!failed) setTimeout(() => location.reload(), 1200);
}
$('b-prof').addEventListener('click', openProfile);
$('pf-close').addEventListener('click', closeProfile);
$('pf-send').addEventListener('click', sendFeedback);
$('pf-del').addEventListener('click', deleteData);
$('prof').addEventListener('keydown', e => { if (e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); closeProfile() } });

// standalone builds (static hosting, no Claude room service) say so on the multiplayer page instead of offering rooms
if (window.LTX_STANDALONE && !window.LTX_RELAY){ document.body.classList.add('standalone'); $('mp-off').hidden = false }
window.__ltx = {G, get exprDL(){ return exprDL }, get matchDL(){ return matchDL }, get runCfg(){ return runCfg }, Clock, KS, Ident, MatchRules, Calib, get SID(){ return SID }, renderLongCharts, flushPending: d => flushPending(d), finish: (k, a) => finish(k, a), solve: a => solve(a), skip: () => skip(), restart: () => restart(), get pendingSeed(){ return pendingSeed }, relIncident, forfeitSelf, matchState: () => matchState(), openProfile, deleteData, rankedBoard, rtApply: (m, g) => rtApply(m, g), get hintMode(){ return hintMode }, canonOf, get typed(){ return typed }, matches: (v, at) => matches(v, at), eq: () => ({EQ, warm: eqWarm, get last(){ return eqLast }, loadShard}), get LN(){ return LN }, survLimit, survTarget, baseOf, points, LB, get started(){ return started }, timeout: () => timeout(), cfg, CONFIG, get cur(){ return cur }, get A(){ return A }, get mapOK(){ return mapOK }, curInfo: () => curInfo(), reveal: id => reveal(id), get round(){ return round }, irtState, store, startRound, MP, enterHintMode, infoWith, solveNow: () => solve(), tutorRecord: (k, n) => tutorRecord(k, n), Tutor, TM, get LS(){ return LS }, learnCheck: () => learnCheck(), CH, Micro, chunkChoose: k => chunkChoose(k), setSteps: a => { CH.steps = a; CH.j = 0; stepShow() }, chunkWhole: () => chunkWhole(), curStep: () => curStep(), curChunk: () => curChunk(), drawLearn: () => drawLearn(), gapsNow: v => gapsNow(v), learnResults: () => learnResults(),
  // test hook: replace the current target in place (same attempt) and rebuild its hint map
  testTarget(t, xc){ cur.raw = t; cur.t = norm(t); cur.ck = canonOf(cur.t); cur.EQ = eqEngine() ? EQ.prepare({src: cur.t, xc: !!xc, q: !xc}) : null; cur.toks = cmdTokens(cur.t); cur.errTok = new Set(); pos = 0; kx(cur.t, $('gT')); tSig = sig($('gT')); setupHints(); hintArm = null; return {mapOK, n: A ? A.spans.length : 0} },
  fresh(t, ex){ this.testTarget(t); cur.ex = ex || {stage: 'worked', focus: null, whole: true}; $('inp').value = ''; $('inp').rows = 1; ES = Editor.session(); prevVal = ''; revealed = new Uint8Array(cur.t.length); revealedList.length = 0; if (learn()) { learnSetup(); learnStart() } else { LG.T = null } return cur.t },
  get pos(){ return pos }, CT, Contest, PLRate, MC, push: () => push(), ctScore: () => ctScore(), TCR, Rated, RS, ratedDoc, ratedReap, ratedLeft, tcrNow, tcrMp, finalizeIn, costText, credit, get revealed(){ return revealed }, seqHint: () => seqHint(), learnHint: () => learnHint(), LG, TexStruct, famM: () => famM(), learnKey: e => learnKey(e), get ES(){ return ES }, Editor, TexAlign, mast2: () => mast2(), get hintArm(){ return hintArm }, setMapOK: v => { mapOK = v }};
boot();
}
