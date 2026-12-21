/* \LaTeX\text{type} — learn mode tutor (tutor-1): skills, learner model, exercise choice and generation.
 *
 * Goal: the player can typeset unfamiliar research expressions without help afterwards. So every exercise is new
 * (never the same fragment twice), help is withdrawn as evidence of mastery grows, and progress is measured on
 * unseen exercises and on recall after a delay, never on how many tutorials were finished.
 *
 * Skills (knowledge components), three levels, extracted from the structure tree (struct.js):
 *   command       c:frac, c:mathbb, c:left …  (spellings that draw the same are one command: \le = \leq)
 *   family        f:fractions, f:fonts, f:big operators …
 *   construction  k:limits, k:sub, k:subsup, k:script-group, k:nested-script, k:fraction, k:nested-fraction,
 *                 k:fraction-in-script, k:root-index, k:left-right, k:matrix, k:cases, k:aligned, k:wide-accent,
 *                 k:font-arg, k:text, k:operatorname, k:stack, k:labelled-arrow, k:prime
 *
 * Exercise stages (worked-example fading, then retrieval practice):
 *   worked    guided: the expression is taught chunk by chunk with micro-exercises (micro.js) suited to a novice
 *   faded     guided: the same, with harder micro-exercises (repair, build from the drawing, combine)
 *   recall    the drawing only; feedback only when the player asks for a check; hints on demand
 *   transfer  an unseen whole research expression that uses the skill among others
 *   review    a skill whose spaced review is due (FSRS), on a new expression
 *   placement an unseen whole expression offered to a player who says they know some LaTeX (skips the basics)
 * Evidence per skill and attempt: copy, recognize (multiple choice), assisted (gap filled or source repaired, or a
 * hint touched the skill), recall, transfer, retention (recalled one day or more after it was last practised); each
 * is a success or a failure. Copying and recognising never count as knowing how to write a skill.

 * Learner model per skill (both models were checked before adoption; see README and tools/tutor/):
 *   BKT  P(known) after each piece of evidence, with fixed parameters per evidence type that satisfy
 *        1 − slip ≥ guess (no fitted parameters: there is no learner data yet). Copying is a learning
 *        opportunity only, never evidence of knowledge.
 *   FSRS memory stability and difficulty (FSRS-5 long-term formulas and default weights; same-day reviews are not
 *        modelled), started at the first unassisted success; schedules the next delayed review at 90% predicted recall.
 * Mastered = P(known) ≥ .95 and an unassisted success on an unseen whole expression (transfer).
 * Retained = mastered and a successful delayed recall (≥ 1 day later).
 */
(function (root) {
  'use strict';
  const S = root.TexStruct || (typeof require !== 'undefined' ? require('./struct.js') : null);
  const VERSION = 'tutor-1';

  // ---------------------------------------------------------------- skills
  const LABEL = {
    'k:limits': 'limits on big operators', 'k:sub': 'subscripts', 'k:sup': 'superscripts', 'k:subsup': 'sub- and superscript together',
    'k:script-group': 'scripts of several symbols (braces)', 'k:nested-script': 'scripts inside scripts', 'k:prime': 'primes',
    'k:fraction': 'fractions', 'k:nested-fraction': 'fractions inside fractions', 'k:fraction-in-script': 'fractions in scripts',
    'k:root-index': 'roots with an index', 'k:left-right': '\\left … \\right groups', 'k:matrix': 'matrices', 'k:cases': 'cases',
    'k:aligned': 'aligned lines', 'k:wide-accent': 'accents over several symbols', 'k:font-arg': 'font commands', 'k:text': 'text in math',
    'k:operatorname': 'named operators (\\operatorname)', 'k:stack': 'stacked symbols', 'k:labelled-arrow': 'labelled arrows'
  };
  const MATRIX = /^(pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|matrix|smallmatrix|array)\*?$/, ALIGNED = /^(aligned|align|gathered|split|alignat|alignedat|eqnarray|gather|multline)\*?$/;
  // skills of other learning tracks are namespaced: '<track>:<c|f|k>:<name>' (tikz:k:line, doc:k:section …). The maths
  // ids keep their original form (c:frac, k:fraction, u:greek) and meaning; namespaced ids never start with c: f: k: u:.
  const NS = /^([a-z][a-z0-9]*):([ckfu]):(.+)$/;
  const EXT = {};                                     // labels registered by tracks (addLabels)
  const nsOf = id => { const m = NS.exec(id); return m ? {track: m[1], lv: m[2], name: m[3]} : null };
  const domainOf = id => { const m = nsOf(id); return m ? m.track : 'math' };
  const label = id => { if (EXT[id]) return EXT[id]; const n = nsOf(id); if (n) return n.name.replace(/-/g, ' ');
    return id.startsWith('c:') ? '\\' + id.slice(2) : id.startsWith('f:') ? id.slice(2) : LABEL[id] || id.slice(2) };
  const level = id => { const n = nsOf(id), c = n ? n.lv : id[0]; return c === 'c' ? 'command' : c === 'f' ? 'family' : 'construction' };
  const addLabels = o => Object.assign(EXT, o);
  const cmdOf = (B, n) => n.k === 'cmd' ? n.name : n.k === 'leaf' ? (/^\\([a-zA-Z]+)\*?$/.exec(B.src.slice(n.s, n.e).trim()) || [])[1] : null;
  // skill -> target node ids that carry it (its instances)
  function skillsOf(B){
    const out = new Map(), add = (id, n) => { if (!out.has(id)) out.set(id, []); out.get(id).push(n) };
    const anc = n => { const a = []; for (let p = B.N[n].par; p >= 0; p = B.N[p].par) a.push(B.N[p]); return a };
    for (const n of B.N){
      const c = cmdOf(B, n);
      if (c && !/^(left|right|middle|begin|end|limits|nolimits|displaystyle|textstyle)$/.test(c)){
        const cc = S.canonCmd(c); add('c:' + cc, n.id); const f = S.family(cc); if (f !== 'symbols' && f !== 'spacing' && f !== 'styles') add('f:' + f, n.id);
      }
      const A = anc(n.id);
      if (n.k === 'scr'){
        const roles = n.kids.map(k => B.N[k].role), sub = roles.includes('subscript'), sup = roles.includes('superscript');
        const base = n.base && S.family(n.base) === 'big operators';
        if (base && (sub || sup)) add('k:limits', n.id);
        else if (sub && sup) add('k:subsup', n.id); else if (sub) add('k:sub', n.id); else if (sup) add('k:sup', n.id);
        if (n.primes) add('k:prime', n.id);
        if (n.kids.some(k => B.N[k].role !== 'base' && B.N[k].k === 'grp' && B.N[k].kids.length > 1)) add('k:script-group', n.id);
        if (A.some(a => a.role === 'subscript' || a.role === 'superscript')) add('k:nested-script', n.id);
        if (sup || sub){ add('f:scripts', n.id) }
      }
      if (n.k === 'cmd'){
        const cc = S.canonCmd(n.name), f = S.family(cc);
        if (cc === 'frac' || cc === 'binom'){
          add('k:fraction', n.id);
          if (A.some(a => a.k === 'cmd' && /^(frac|binom)$/.test(S.canonCmd(a.name)))) add('k:nested-fraction', n.id);
          if (A.some(a => a.role === 'subscript' || a.role === 'superscript')) add('k:fraction-in-script', n.id);
        }
        if (cc === 'sqrt' && n.kids.some(k => B.N[k].k === 'opt')) add('k:root-index', n.id);
        if (f === 'accents' && n.kids.some(k => B.N[k].k === 'grp' && B.N[k].kids.length > 1)) add('k:wide-accent', n.id);
        if (cc === 'operatorname') add('k:operatorname', n.id);
        else if (cc === 'text' || /^text(it|bf|sf|tt)$/.test(cc)) add('k:text', n.id);
        else if (f === 'fonts') add('k:font-arg', n.id);
        if (/^(overset|underset|stackrel)$/.test(cc)) add('k:stack', n.id);
        if (/^x[a-zA-Z]+$/.test(n.name)) add('k:labelled-arrow', n.id);
      }
      if (n.k === 'lr'){ add('k:left-right', n.id); add('f:delimiters', n.id) }
      if (n.k === 'env'){ add('f:environments', n.id); add('c:begin{' + n.name.replace(/\*$/, '') + '}', n.id);
        if (MATRIX.test(n.name)) add('k:matrix', n.id); else if (/^d?cases\*?$/.test(n.name)) add('k:cases', n.id); else if (ALIGNED.test(n.name)) add('k:aligned', n.id) }
    }
    return out;
  }

  // ---------------------------------------------------------------- BKT (per evidence type; fixed, constrained)
  // guess G and slip S satisfy 1 − S ≥ G (a correct answer is likelier when the skill is known); T is the chance to
  // learn from the opportunity. Copying (source visible) is not an observation of knowledge: only T applies.
  const BKT = {
    L0: .1, L0familiar: .3,
    copy: {T: .05}, recognize: {T: .03}, assisted: {G: .4, S: .1, T: .08}, recall: {G: .2, S: .1, T: .12}, transfer: {G: .15, S: .1, T: .1}, retention: {G: .15, S: .1, T: .1},
    mastered: .95, forget: true, Smem: 1
  };
  function bkt(L, ev, ok){
    const p = BKT[ev]; if (!p) return L;
    if (p.G != null){ const post = ok ? L * (1 - p.S) / (L * (1 - p.S) + (1 - L) * p.G) : L * p.S / (L * p.S + (1 - L) * (1 - p.G)); L = post }
    return Math.min(.999, L + (1 - L) * p.T);
  }

  // ---------------------------------------------------------------- FSRS-5 long-term model (default weights), time in days
  // checked against py-fsrs 4.1.2 (the FSRS-5 reference implementation) in tools/tutor/tutor_unit.js
  const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
  const F = 19 / 81, C = -0.5, RET = .9, DAY = 864e5;
  const R = (t, s) => Math.pow(1 + F * t / s, C);
  const interval = (s, r = RET) => Math.max(1, s / F * (Math.pow(r, 1 / C) - 1));
  const clampD = d => Math.min(10, Math.max(1, d));
  const D0 = g => clampD(W[4] - Math.exp(W[5] * (g - 1)) + 1);
  function fsrsInit(g, now){ const s = W[g - 1]; return {S: s, D: D0(g), last: now, due: now + interval(s) * DAY, reps: 1, lapses: g === 1 ? 1 : 0} }
  function fsrsReview(f, g, now){
    const t = Math.max(0, (now - f.last) / DAY);
    if (t < .5) return f;                                         // same day: not modelled here (FSRS-5 short-term terms left out); BKT still updates
    const r = R(t, f.S);
    let s;
    if (g === 1) s = Math.min(f.S / Math.exp(W[17] * W[18]), W[11] * Math.pow(f.D, -W[12]) * (Math.pow(f.S + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
    else s = f.S * (1 + (11 - f.D) * Math.pow(f.S, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * (g === 2 ? W[15] : 1) * (g === 4 ? W[16] : 1) * Math.exp(W[8]));
    const dd = -W[6] * (g - 3), d1 = f.D + dd * (10 - f.D) / 9, d = clampD(W[7] * D0(4) + (1 - W[7]) * d1);
    return {S: s, D: d, last: now, due: now + interval(s) * DAY, reps: f.reps + 1, lapses: f.lapses + (g === 1 ? 1 : 0), r: +r.toFixed(3)};
  }

  // ---------------------------------------------------------------- learner model
  function model(store){
    const M = store.tutor || (store.tutor = {v: VERSION, sk: {}, seen: [], log: [], recentPapers: [], lastFocus: []});
    if (!M.sk) M.sk = {};
    return M;
  }
  function rec(M, id, legacy){
    return M.sk[id] || (M.sk[id] = {L: legacy ? BKT.L0familiar : BKT.L0, ev: {copy: 0, recognize: 0, assisted: 0, recall: 0, transfer: 0, retention: 0, fail: 0}, n: 0, fs: null, first: null, last: null, lastPractice: null, ctx: []});
  }
  const mastered = r => !!r && r.L >= BKT.mastered && r.ev.transfer > 0;
  const retained = r => mastered(r) && r.ev.retention > 0;
  const statusOf = r => !r || !r.n ? 'new' : retained(r) ? 'retained' : mastered(r) ? 'mastered' : r.L >= .6 ? 'practising' : 'learning';
  /* record one attempt. items: [{id, ev, ok}] — ev is the evidence type for that skill in this attempt.
   * A success that came after the skill was last practised a day or more ago is retention evidence. */
  function record(M, items, now, meta = {}){
    const out = [];
    for (const it of items){
      const r = rec(M, it.id, it.legacy);
      let ev = it.ev;
      const gapDays = r.lastPractice ? (now - r.lastPractice) / DAY : 0;
      if ((ev === 'recall' || ev === 'transfer') && gapDays >= 1) ev = 'retention';
      const L0 = r.L;
      // forgetting (BKT is a no-forgetting model): after half a day or more, knowledge is discounted by the predicted
      // recall of the skill's memory (FSRS once it has one, else a weak default memory) before the new evidence
      if (BKT.forget && gapDays >= .5) r.L = Math.max(BKT.L0, r.L * R(gapDays, r.fs ? r.fs.S : BKT.Smem));
      r.L = bkt(r.L, ev, it.ok);
      // copying and recognising (multiple choice) are learning opportunities, never observations of knowing how to write it
      const obs = ev !== 'copy' && ev !== 'recognize';
      if (obs){ if (it.ok) r.ev[ev] = (r.ev[ev] || 0) + 1; else r.ev.fail++ } else if (it.ok) r.ev[ev] = (r.ev[ev] || 0) + 1;
      // memory: starts at the first unassisted success; every later scored use is a review
      const g = !it.ok ? 1 : ev === 'assisted' ? 2 : 3;
      if (obs){
        if (!r.fs){ if (it.ok && ev !== 'assisted') r.fs = fsrsInit(3, now) }
        else r.fs = fsrsReview(r.fs, g, now);
      }
      r.n++; r.first = r.first || now; r.last = now; r.lastPractice = now;
      if (meta.ctx){ r.ctx = [...new Set([...(r.ctx || []), meta.ctx])].slice(-8) }
      out.push({id: it.id, ev, ok: it.ok, L0: +L0.toFixed(3), L: +r.L.toFixed(3), due: r.fs ? r.fs.due : null});
    }
    // log (lesson-2 adds what the evaluation needs: task type, time taken, size of the target)
    M.log = [...(M.log || []), {at: now, ...(meta.track ? {track: meta.track} : {}), stage: meta.stage, focus: meta.focus, unseen: true, solved: !!meta.solved, firstTry: !!meta.firstTry, hints: meta.hints || 0, items: out.map(o => [o.id, o.ev, o.ok ? 1 : 0]),
      ...(meta.ctx ? {type: meta.ctx} : {}), ...(meta.ms ? {ms: Math.round(meta.ms)} : {}), ...(meta.size ? {size: meta.size} : {}), ...(meta.chars ? {chars: meta.chars} : {})}].slice(-1500);
    return out;
  }
  // evaluation measures, kept apart: completion of tutorials is not evidence of learning
  // per domain: the maths track by default (log entries without a track); other tracks pass their id
  function measures(M, since = 0, domain = 'math'){
    const L = (M.log || []).filter(x => x.at >= since && (x.track || 'math') === domain);
    const unseen = L.filter(x => x.stage === 'recall' || x.stage === 'transfer' || x.stage === 'review' || x.stage === 'placement');
    const ret = []; for (const x of L) for (const [id, ev, ok] of x.items) if (ev === 'retention') ret.push(ok);
    const tut = L.filter(x => x.stage === 'worked' || x.stage === 'faded');
    return {
      unseen: {n: unseen.length, firstTry: unseen.filter(x => x.firstTry).length},
      transfer: {n: L.filter(x => x.stage === 'transfer').length, firstTry: L.filter(x => x.stage === 'transfer' && x.firstTry).length},
      delayed: {n: ret.length, ok: ret.filter(Boolean).length},
      tutorials: {n: tut.length, done: tut.filter(x => x.solved).length}
    };
  }
  function summary(M, now, domain = 'math'){
    const ids = Object.keys(M.sk).filter(id => domainOf(id) === domain), by = {new: 0, learning: 0, practising: 0, mastered: 0, retained: 0};
    for (const id of ids) by[statusOf(M.sk[id])]++;
    const due = ids.filter(id => M.sk[id].fs && M.sk[id].fs.due <= now);
    const upcoming = ids.filter(id => M.sk[id].fs && M.sk[id].fs.due > now).sort((a, b) => M.sk[a].fs.due - M.sk[b].fs.due).slice(0, 6).map(id => ({id, due: M.sk[id].fs.due}));
    // weak: failed, or completed with help more often than without (being new is not a weakness)
    const weak = ids.filter(id => { const r = M.sk[id]; return r.n >= 2 && !mastered(r) && (r.ev.fail > 0 || r.ev.assisted > r.ev.recall + r.ev.transfer + r.ev.retention) })
      .sort((a, b) => (M.sk[b].ev.fail - M.sk[a].ev.fail) || (M.sk[a].L - M.sk[b].L)).slice(0, 5);
    return {by, acquired: by.mastered + by.retained, due, upcoming, weak};
  }

  // ---------------------------------------------------------------- policy: what to practise next
  const WORKING_SET = 3;
  function stageFor(r){
    if (!r || r.L < .3) return 'worked';
    if (r.L < .6) return 'faded';
    if (r.L < BKT.mastered) return 'recall';
    return r.ev.transfer > 0 ? 'recall' : 'transfer';
  }
  /* plan(M, now, available, commonness): available = skill ids present in the current pool sample; commonness(id)
   * in [0,1], 1 = most common in the bank. Order:
   *   1. a due review (lowest predicted recall first), on a new expression
   *   2. the working set: at most WORKING_SET introduced skills that are not mastered yet. While it has room, the most
   *      common skill not mastered yet joins it (at the stage its evidence allows: a skill already met as a companion
   *      can start beyond the worked example). Otherwise practice interleaves: never the previous focus, not its family
   *      when another is available, and the least recently practised first (spacing within the set).
   * A skill leaves the working set once mastered (which takes an unseen whole expression: stage transfer). */
  function plan(M, now, available, commonness, rnd = Math.random){
    const sk = M.sk, last = M.lastFocus || [];
    const due = Object.keys(sk).filter(id => available.has(id) && sk[id].fs && sk[id].fs.due <= now).sort((a, b) => R((now - sk[a].fs.last) / DAY, sk[a].fs.S) - R((now - sk[b].fs.last) / DAY, sk[b].fs.S));
    if (due.length) return {focus: due.find(id => id !== last[0]) || due[0], stage: 'review', why: 'due'};
    M.ws = (M.ws || []).filter(id => !mastered(sk[id]));
    const ws = M.ws.filter(id => available.has(id));
    const fam = id => id.startsWith('c:') ? 'f:' + S.family(id.slice(2)) : id;
    if (M.ws.length < WORKING_SET){
      const fresh = [...available].filter(id => !M.ws.includes(id) && !mastered(sk[id])).sort((a, b) => commonness(b) - commonness(a) || (a < b ? -1 : 1));
      if (fresh.length) return {focus: fresh[0], stage: stageFor(sk[fresh[0]]), why: 'new', intro: true};
    }
    if (ws.length){
      const a = ws.filter(id => id !== last[0] && fam(id) !== fam(last[0] || '')), b = ws.filter(id => id !== last[0]);
      const pool = (a.length ? a : b.length ? b : ws).slice().sort((x, y) => ((sk[x] && sk[x].lastPractice) || 0) - ((sk[y] && sk[y].lastPractice) || 0));
      const f = pool[rnd() < .8 ? 0 : Math.min(pool.length - 1, 1)];
      return {focus: f, stage: stageFor(sk[f]), why: 'working set'};
    }
    const any = [...available].filter(id => sk[id]); return any.length ? {focus: any[Math.floor(rnd() * any.length)], stage: 'recall', why: 'practice'} : null;
  }

  // ---------------------------------------------------------------- exercise generation from the bank
  const LEN = {worked: [6, 70], faded: [8, 90], recall: [5, 80], transfer: [18, 170], review: [10, 170], placement: [12, 90]};
  const fragKey = s => s.replace(/\s+/g, '');
  /* candidates(M, plan, items, opts): items are bank expressions {e, p, …}. For each one that uses the focus skill,
   * the exercise is a research fragment around one instance of it (worked, faded, recall) or the whole expression
   * (transfer, review; a large fragment when the expression is long). Each candidate carries its unknown-skill load
   * (skills other than the focus that the player has not met or does not know yet); the best is the one with the
   * fewest unknowns, the right length, a paper and a context not used recently, and never a fragment seen before. */
  function candidates(M, P, items, opts = {}){
    const seen = new Set(M.seen || []), recent = new Set((M.recentPapers || []).slice(-12)), out = [];
    const sk = M.sk, [lo, hi] = LEN[P.stage] || LEN.recall, whole = P.stage === 'transfer' || P.stage === 'review' || P.stage === 'placement';
    const drawable = opts.drawable || (() => true);
    for (const x of items){
      if (!x || typeof x.e !== 'string' || x.e.length > 600) continue;
      let B; try { B = S.build(x.e) } catch { continue }
      const K = skillsOf(B), inst = K.get(P.focus); if (!inst) continue;
      const units = new Set();
      if (whole && x.e.length <= hi) units.add(B.root);
      for (const n of inst){
        // climb to a unit with some context around the instance, within the length band
        let u = n; const len = id => S.frag(B, id).trim().length;
        while (B.N[u].par >= 0 && len(u) < (whole ? lo : Math.max(lo, 12)) && len(B.N[u].par) <= hi) u = B.N[u].par;
        while (B.N[u].k === 'grp' && B.N[u].par >= 0) u = B.N[u].par;      // a group alone is its command's argument: take the command
        if (len(u) >= lo && len(u) <= hi && B.N[u].k !== 'sep') units.add(u);
      }
      for (const u of units){
        const f = S.frag(B, u).trim(); if (seen.has(fragKey(f))) continue;
        if (!drawable(f)) continue;
        const FB = u === B.root ? B : S.build(f), FK = skillsOf(FB);
        if (!FK.has(P.focus)) continue;
        // skills carried by exactly the focus's own nodes (\frac, fractions and k:fraction on one node) are learned together
        const fset = new Set(FK.get(P.focus));
        const others = [...FK.keys()].filter(id => id !== P.focus && !FK.get(id).every(n => fset.has(n)));
        const unknown = others.filter(id => !sk[id] || sk[id].L < .5).length;
        const known = others.filter(id => sk[id] && sk[id].L >= .5).length;
        if (P.stage === 'transfer' && (u !== B.root && f.length < 30 || known < 1)) continue;
        // context of this instance: what it sits in (a fraction, a script, top level …), for interleaving contexts
        const fi = (FK.get(P.focus) || [])[0], par = fi != null && FB.N[fi].par >= 0 ? FB.N[FB.N[fi].par] : null;
        const ctx = par ? (par.role || par.k) : 'top';
        let score = -2.5 * Math.max(0, unknown - (whole ? 2 : 1)) - .8 * unknown + (whole ? .3 * Math.min(known, 4) : 0);
        const mid = (lo + hi) / 2; score -= Math.abs(f.length - mid) / (hi - lo);
        if (recent.has(x.p && x.p[0])) score -= 1.5;
        if (sk[P.focus] && (sk[P.focus].ctx || []).includes(ctx)) score -= .4;
        out.push({e: f, x, unit: u, whole: u === B.root, unknown, known, ctx, score, skills: [...FK.keys()]});
      }
      if (out.length >= (opts.max || 60)) break;
    }
    return out.sort((a, b) => b.score - a.score);
  }
  // holes for a faded exercise: backward fading, the last instance first; with more evidence, every instance
  function holes(B, focus, L){
    const inst = (skillsOf(B).get(focus) || []).filter(id => B.N[id].k !== 'seq');
    // a hole is a whole structure; nested instances are covered by their outermost one
    const top = inst.filter(id => !inst.some(o => o !== id && B.N[o].s <= B.N[id].s && B.N[o].e >= B.N[id].e));
    if (!top.length) return [];
    const k = L < .45 ? 1 : top.length;
    // a scripted atom keeps its base: the gap is its scripts (fill in the limits of \sum, not the \sum itself)
    return top.slice(-k).map(id => B.N[id].k === 'scr' && B.N[id].kids.length > 1 ? [B.N[B.N[id].kids[0]].e, B.N[id].e] : [B.N[id].s, B.N[id].e]);
  }
  function remember(M, ex){
    M.seen = [...(M.seen || []), fragKey(ex.e)].slice(-6000);
    if (ex.x && ex.x.p) M.recentPapers = [...(M.recentPapers || []), ex.x.p[0]].slice(-30);
    M.lastFocus = [ex.focus, ...(M.lastFocus || [])].slice(0, 6);
    if (ex.intro && ex.focus && !(M.ws || []).includes(ex.focus)) M.ws = [...(M.ws || []), ex.focus];
  }

  const api = {VERSION, skillsOf, label, level, LABEL, nsOf, domainOf, addLabels, BKT, bkt, W, R, interval, fsrsInit, fsrsReview, DAY, model, rec, record, mastered, retained, statusOf, measures, summary, plan, stageFor, candidates, holes, remember, fragKey, WORKING_SET};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Tutor = api;
})(typeof window !== 'undefined' ? window : globalThis);
