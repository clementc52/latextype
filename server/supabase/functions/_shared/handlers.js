/* \LaTeX\text{type} backend request handlers (acct-1 + tcr3-1). Plain JavaScript with every dependency passed in, so
 * the same code runs in the Supabase Edge Function (functions/game/index.ts) and in the Node tests (server/test),
 * where the database is a real Postgres (PGlite) with the same migrations and only Supabase Auth is emulated.
 *
 * deps = {
 *   rpc(name, args) -> result          calls a SECURITY DEFINER function with the service role; throws {code} on raise
 *   getUser(jwt) -> {id, email, email_confirmed_at} | null   asks Supabase Auth (a revoked or expired session gives null)
 *   deleteUser(id)                     Supabase Auth admin delete (cascades to every table)
 *   game: {TCR3, Rated, Eqv, TexCanon, katex, verified: Set}   the same modules the page uses
 *   now() -> ms                        only for event timestamps; attempt timing uses the database clock
 *   adminKey                           optional secret for the admin recompute operation (environment, never in the page)
 * }
 * A request is {op, ...}. Every operation that can create a rated attempt, submit a rated result or change a rating
 * requires a valid session of a user with a verified email address. Anything unexpected answers 503, so the page
 * fails closed: rated play stops, unrated play is untouched.
 *
 * RATED MODES (all server-authoritative: the server chooses the expressions, keeps them secret until revealed one at a
 * time, times every expression with the database clock, checks every answer and computes the rating):
 *   surv   rated survival (surv-2): one difficulty band (medium), the time allowance shrinks every expression by the
 *          timing rule shared with multiplayer Endurance (mp.js timeLimit, no floor, no round cap), 3 mistakes allowed,
 *          the 4th ends the run; 5 a day. The sequence is extended on the server before it runs out.
 *   timed  ranked timed set: a 20-expression parallel form (difficulty blueprint 10–86), no lives, 5 a day
 *   match  ranked duels (matchmaking by TCR, identical sequence for both players) and tournaments (scheduled,
 *          identical sequence for every entrant)
 * Every mode feeds the same tcr-3 likelihood (per-expression times), so nothing is counted twice and a lost match
 * cannot transfer rating to the winner. Expressions are sent as server-rendered HTML (no LaTeX source, no MathML); the
 * source and its citation are sent once the expression has been settled. */
(function (root) {
  'use strict';
  const VERSION = 'mp-1';
  // timing and band come from mp.js (MP.SURVIVAL); lives must equal app.js CONFIG.survival (checked by server_unit)
  const SURV = {lives: 3, rules: 'surv-2', chunk: 40, extendAt: 10};
  const RATED = {perDay: 5, seqLen: 60, staleS: 120, graceMs: 1500, perBand: 40, excludeAttempts: 40};
  const TIMED = {n: 20, d0: 10, dStep: 4, band: 3, read: 2.5, allow: 2.4, perDay: 5};
  const MATCH = {n: 10, d0: 20, dStep: 5, band: 3, read: 2.5, allow: 2.2, perDay: 40, startMs: 8000, joinMs: 60000, slackMs: 30000,
    base: 100, rate: 4, cap: 3, queueStaleS: 20};
  const TOURN = {n: 15, d0: 15, dStep: 5, band: 3, read: 2.5, allow: 2.4, joinMs: 60000, slackMs: 60000, max: 500,
    slots: [{dow: 3, h: 23, title: 'Wednesday tournament'}, {dow: 6, h: 16, title: 'Saturday tournament'}]};
  // ranked_timed / ranked_contest are the old peer-to-peer ranked rooms: they stay closed (not server-authoritative)
  const CAPS = {accounts: true, survival: true, rated_set: true, ranked_duel: true, tournaments: true, leaderboards: true, learning_sync: true,
    ranked_timed: false, ranked_contest: false, mp_rooms: true, mp_speed: true, mp_endurance: true, mp_arena: true, mp_ranked: true};
  const LIMITS = {answer: [60, 600], rated: [60, 60], account: [3600, 30], export: [3600, 5], learn: [60, 20], mm: [60, 90], read: [60, 120], social: [3600, 60], room: [60, 40], draft: [60, 40]};

  const diff = T => Math.max(1, Math.min(99, Math.round(100 * (1 - Math.exp(-T / 25)))));

  const KEEP_RUNS = 4;                                     // typing records kept per player (runs)
  class Fail extends Error { constructor(status, code){ super(code); this.status = status; this.code = code } }
  const CLIENT = {not_verified: 403, bad_username: 400, username_taken: 409, attempt_running: 409, daily_limit: 429, no_attempt: 404, no_case: 404,
    attempt_over: 409, sequence_done: 409, not_pending: 409, bad_claim: 400, too_large: 413, sync_off: 409, version_conflict: 409,
    not_started: 425, no_match: 404, match_full: 409, bad_country: 400, no_user: 404,
    no_room: 404, not_host: 403, room_busy: 409, room_full: 409, room_closed: 403, not_member: 403, not_enough_players: 409, not_player: 403,
    not_active: 425, time_up: 409, already_solved: 409, username_needed: 409};

  function make(deps){
    const {rpc, getUser, deleteUser, game} = deps, now = deps.now || Date.now, T3 = game.TCR3;
    const E = game.Eqv.create({canon: game.TexCanon, katex: game.katex, verified: game.verified});
    const call = async (name, args) => {
      try { return await rpc(name, args) }
      catch (e) { const c = e && (e.code || e.message); if (CLIENT[c]) throw new Fail(CLIENT[c], c); throw new Fail(503, 'unavailable') }
    };
    // during a run, a verified session is remembered for a few seconds, so a burst of answers does not ask Auth every
    // time; starting a run and every account operation always ask Auth
    const seen = new Map(), SEEN_MS = 15000, FAST = new Set(['rated_answer', 'rated_next', 'rated_skip', 'rated_timeout']);
    async function auth(req){
      const h = req.headers && (req.headers.authorization || req.headers.Authorization) || '';
      const jwt = /^Bearer (.+)$/.exec(h)?.[1];
      if (!jwt) throw new Fail(401, 'signed_out');
      const fast = FAST.has(req.body && req.body.op);
      const c = fast && seen.get(jwt); if (c && now() - c.at < SEEN_MS) return c.u;
      let u; try { u = await getUser(jwt) } catch { throw new Fail(503, 'unavailable') }
      if (!u || !u.id) throw new Fail(401, 'signed_out');                       // expired, revoked or forged
      if (!u.email_confirmed_at) throw new Fail(403, 'not_verified');
      if (seen.size > 500) seen.clear();
      seen.set(jwt, {u, at: now()});
      return u;
    }
    async function limit(u, bucket){ const [w, n] = LIMITS[bucket]; if (!(await call('rl_hit', {p_user: u.id, p_bucket: bucket, p_window_s: w, p_max: n}))) throw new Fail(429, 'rate_limited') }
    const versions = mode => ({canon: game.TexCanon.CANON.version, tcr: T3.VERSION, items: T3.ITEMS, scale: T3.SCALE.version, ranks: T3.RANKS_VERSION,
      rated: game.Rated.VERSION, server: VERSION, limits: mode === 'surv' ? SURV.rules : mode === 'timed' ? 'timed-1' : 'match-1'});
    const render = src => { try { return game.katex.renderToString(src, {displayMode: true, output: 'html', throwOnError: false, strict: 'ignore', trust: false}) } catch { return '' } };

    // ---------------------------------------------------------------- tcr-3 observations from a stored attempt
    // policy: skip = timeout; ambiguous or corrected-void = left out; corrected-solved = solved at the corrected time;
    // abandoned survival = the expression on screen + one more per unused life as timeouts; abandoned timed set or
    // match = every unplayed expression as a timeout; abandoned before the first expression = void
    function obsOf(a){
      const out = [];
      for (const o of a.obs || []) {
        if (o.kind === 'void' || o.fix === 'void') continue;
        const field = o.field || '', base = {T: o.T, field, b: o.b ?? 0, vb: o.vb ?? undefined, sid: o.sid};
        if (o.fix === 'solved' && o.fix_ms > 0) out.push({...base, y: Math.log(o.fix_ms / 1000), c: false});
        else if (o.kind === 'solved' && o.ms > 0) out.push({...base, y: Math.log(o.ms / 1000), c: false});
        else if (o.lim > 0) out.push({...base, y: Math.log(o.lim / 1000), c: true});
      }
      // an attempt left before its first expression was shown reveals nothing and counts nothing (void). The same holds
      // when the page was never heard from after the start (no answer, no "leave"): most likely the start never reached
      // it. It still uses one of the day's attempts, and at most its first expression was seen.
      const silent = a.end === LOST && a.k <= 1 && !(a.obs || []).length && !a.match;
      if (a.state === 'abandoned' && a.seq && a.k > 0 && !silent) {
        const done = (a.obs || []).length, miss = (a.obs || []).filter(o => o.kind !== 'solved' && o.kind !== 'void').length;
        const rest = a.mode === 'surv' ? (a.seq[done] ? Array(1 + Math.max(0, SURV.lives - miss)).fill(a.seq[done]) : []) : a.seq.slice(done);
        for (const s of rest) if (s && s.t > 0 && s.lim > 0) out.push({T: s.t, field: s.field || '', y: Math.log(s.lim / 1000), c: true, sid: s.sid, pad: true});
      }
      return out;
    }
    function sumOf(st, at){
      const s = T3.summary(st, at), rk = T3.rankOf(s, st);
      return {tcr: Math.round(s.tcr), rd: Math.round(s.rd), cons: Math.round(s.conservative), status: s.status, rank: rk.rank.id, n: s.n, inactive: s.inactive,
        fields: s.fields.map(f => ({field: f.field, tcr: Math.round(f.tcr), rd: Math.round(f.rd), n: f.n})),
        modes: Object.fromEntries(Object.entries(s.modes).map(([k, v]) => [k, v && {tcr: Math.round(v.tcr), rd: Math.round(v.rd), n: v.n}])),
        peak: st.peak == null ? null : Math.round(st.peak), next: rk.next ? {id: rk.next.id, name: rk.next.name, min: rk.next.min, missing: rk.reasons} : null};
    }
    const stateOf = r => r && r.state && r.state.v === T3.VERSION ? r.state : T3.fresh();

    const LOST = 'page closed or stopped responding';
    async function rate(uid, attempt, end, reason){
      const ea = await call('end_attempt2', {p_user: uid, p_attempt: attempt, p_end: end, p_reason: reason || null});
      if (ea.rated) return {already: true};
      const a = (await call('attempt_obs', {p_user: uid, p_attempt: attempt}) || [])[0];
      const obs = a ? obsOf(a) : [], at = now(), solved = a ? (a.obs || []).filter(o => o.kind === 'solved').length : 0;
      const v = solved ? await judge(uid, attempt, solved) : {level: 'clear'};
      if (v.level === 'hold') { const c = await call('fp_ref', {p_user: uid, p_ref: attempt}); if (c && c.held && c.state !== 'cleared') return {held: true, mode: ea.mode} }
      for (let tries = 0; tries < 4; tries++) {
        const r = await call('rating3_get', {p_user: uid}), st = stateOf(r);
        const ev = {id: attempt, at, mode: ea.mode, obs};
        const res = T3.apply(st, ev);
        if (!res.applied) return {already: true};
        const sum = sumOf(res.st, at), before = r && r.state && r.state.v ? sumOf(st, at) : {tcr: null, rd: null, status: 'unrated', rank: 'finite'};
        const kind = obs.length ? ea.mode : 'void';
        const detail = {mode: ea.mode, end: a?.state, items: obs.filter(o => !o.pad).length, padded: obs.filter(o => o.pad).length, explain: res.explain, match: ea.match || null};
        // a run held for review never raises a rating until someone has looked at it; a result that lowers it counts now
        if (v.level === 'hold' && (before.tcr == null || before.status === 'unrated' || sum.tcr >= before.tcr)) {
          await openCase(uid, attempt, ea.mode, v, {obs, mode: ea.mode, source: ea.mode + ':' + attempt, attempt});
          if (ea.match) await call('finish_match', {p_match: ea.match}).catch(() => null);
          return {held: true, mode: ea.mode, before};
        }
        try {
          const out = await call('apply_rating3', {p_user: uid, p_source: ea.mode + ':' + attempt, p_kind: kind, p_expect: r ? r.version : 0, p_state: res.st,
            p_sum: sum, p_before: before, p_after: sum, p_detail: detail, p_versions: {...versions(ea.mode), ...(ea.versions || {})}, p_attempt: attempt});
          if (ea.match) await call('finish_match', {p_match: ea.match}).catch(() => null);
          const top = v.p && v.p.watch && sum.status === 'established' && sum.tcr >= v.p.watch.tcr;
          if (v.level !== 'clear' || top) await openCase(uid, attempt, ea.mode, v.level !== 'clear' ? v : {...v, level: 'watch', why: ['exceptional']});
          return {applied: out.applied, mode: ea.mode, before, after: sum, explain: res.explain};
        } catch (e) { if (e.code !== 'version_conflict') throw e }
      }
      throw new Fail(503, 'unavailable');
    }
    // finished runs that count (a run held for review does not start a rating)
    async function counted(uid){ const l = await call('attempt_obs', {p_user: uid, p_attempt: null}) || []; if (!l.length) return false; const out = new Set(await call('fp_out', {p_user: uid}) || []); return l.some(a => !out.has(a.id)) }
    // rebuild a rating from every stored attempt (tcr-1 → tcr-3 migration, confirmed checker corrections)
    async function recompute(uid, why){
      const list = await call('attempt_obs', {p_user: uid, p_attempt: null}) || [];
      let st = T3.fresh(); const at = now(), out = new Set(await call('fp_out', {p_user: uid}) || []);      // held or confirmed runs stay out
      for (const a of list) { if (out.has(a.id)) continue; const obs = obsOf(a); if (!obs.length) continue; st = T3.apply(st, {id: a.id, at: Date.parse(a.at || a.created) || at, mode: a.mode, obs}).st }
      const sum = sumOf(st, at);
      await call('set_rating3', {p_user: uid, p_state: st, p_sum: sum, p_detail: {why, attempts: list.length}, p_versions: versions('surv')});
      return sum;
    }
    // apply tcr-3 observations that do not come from a stored attempt (multiplayer Speed and Endurance matches)
    // opt: {mode, attempt} for a cleared run; {ifLower: true} applies the result only when it does not raise the rating
    async function applyObs(uid, source, obs, detail, opt = {}){
      const at = now();
      for (let tries = 0; tries < 4; tries++) {
        const r = await call('rating3_get', {p_user: uid}), st = stateOf(r);
        const res = T3.apply(st, {id: opt.attempt || source, at, mode: opt.mode || 'match', obs});
        if (!res.applied) return {already: true};
        const sum = sumOf(res.st, at), before = r && r.state && r.state.v ? sumOf(st, at) : {tcr: null, rd: null, status: 'unrated', rank: 'finite'};
        if (opt.ifLower && (before.tcr == null || before.status === 'unrated' || sum.tcr >= before.tcr)) return {held: true, before};
        try {
          const out = await call('apply_rating3', {p_user: uid, p_source: source, p_kind: opt.mode || 'mp', p_expect: r ? r.version : 0, p_state: res.st, p_sum: sum, p_before: before, p_after: sum,
            p_detail: {mode: opt.mode || 'match', ...detail, items: obs.length, explain: res.explain}, p_versions: versions(opt.mode || 'match'), p_attempt: opt.attempt || null});
          return {applied: out.applied, before, after: sum, explain: res.explain};
        } catch (e) { if (e.code !== 'version_conflict') throw e }
      }
      throw new Fail(503, 'unavailable');
    }
    async function reap(uid){ for (const id of (await call('stale_attempts', {p_user: uid, p_stale_s: RATED.staleS})) || []) await rate(uid, id, 'abandoned', LOST) }

    // ---------------------------------------------------------------- sequences
    async function pool(targets, band, uid){
      const exclude = uid ? await call('recent_sids', {p_user: uid, p_attempts: RATED.excludeAttempts}) || [] : [];
      return (await call('rated_candidates', {p_targets: targets, p_band: band, p_per: RATED.perBand, p_exclude: exclude})).map(r => ({e: r.src, T: r.t, h: r.h, sid: r.sid, id: r.sid}));
    }
    const seed = () => 'srv-' + (deps.random ? deps.random() : cryptoId());       // secret: never sent to the page
    // rated survival: expressions of the rated band only; expression k (from 0) gets the deadline of round k + 1
    const survBand = () => { const [lo, hi] = game.MP.SURVIVAL.bands[game.MP.SURVIVAL.ratedBand], a = diff(lo), b = diff(hi); return {lo, hi, target: Math.round((a + b) / 2), band: Math.max(1, Math.ceil((b - a) / 2))} };
    async function survSeq(uid, from = 0, n = RATED.seqLen, avoid = []){
      const B = survBand(), exclude = uid ? await call('recent_sids', {p_user: uid, p_attempts: RATED.excludeAttempts}) || [] : [];
      const rows = (await call('rated_candidates', {p_targets: [B.target], p_band: B.band, p_per: Math.ceil(n * 2.5), p_exclude: [...exclude, ...avoid]}))
        .filter(r => r.t >= B.lo - .5 && r.t <= B.hi + .5).map(r => ({e: r.src, T: r.t, h: r.h, sid: r.sid, id: r.sid}));
      return salted(game.Rated.buildSequence(rows, seed(), {diffOf: diff, target: () => B.target, n, band: B.band})
        .map((x, i) => ({sid: x.sid, src: x.e, t: x.T, h: x.h, lim: Math.round(game.MP.survivalDeadline(x.T, from + i + 1) * 1000)})));
    }
    // no round cap: after an expression is settled (between expressions, never on a clock), a survival run near the end
    // of its sequence gets more expressions appended
    async function survExtend(uid, attempt, mode, s){
      if (mode !== 'surv' || !s.settled || s.over) return;
      const seq = (((await call('attempt_obs', {p_user: uid, p_attempt: attempt}) || [])[0] || {}).seq || []);
      if (seq.length - s.k > SURV.extendAt) return;
      const more = await survSeq(uid, seq.length, SURV.chunk, seq.map(x => x.sid));
      if (more.length) await call('extend_attempt_seq', {p_user: uid, p_attempt: attempt, p_more: more});
    }
    async function formSeq(C, uid){
      const target = k => Math.min(96, C.d0 + C.dStep * k);
      const items = await pool([...new Set(Array.from({length: C.n}, (_, k) => target(k)))], C.band, uid);
      return salted(game.Rated.buildSequence(items, seed(), {diffOf: diff, target, n: C.n, band: C.band}).map(x => ({sid: x.sid, src: x.e, t: x.T, h: x.h, lim: Math.round((C.read + C.allow * x.T) * 1000)})));
    }
    const seqTime = seq => seq.reduce((s, x) => s + x.lim, 0);
    // each expression carries its canonical hash with a salt (as in multiplayer): the page can confirm a right answer at
    // once, before the server's verdict arrives; only the server's verdict counts
    const hashOf = (salt, src) => { try { const c = game.TexCanon.canon(src, game.katex); return c.ok ? game.TexCanon.hashOf(salt + c.key) : null } catch { return null } };
    const salted = seq => { const salt = seed().slice(4, 20); return seq.map(x => ({...x, salt, hc: hashOf(salt, x.src)})) };
    // the next expression, revealed now and sent with the answer that settled the previous one (one round trip less)
    async function nextOf(uid, attempt){ try { const it = await call('reveal', {p_user: uid, p_attempt: attempt}); const {src, sid, ...rest} = it; return {...rest, html: render(src)} } catch { return null } }

    // ---------------------------------------------------------------- fair play (fairplay.js; every limit lives in the database)
    const FP = game.FairPlay || root.FairPlay || (typeof require === 'function' ? require('./fairplay.js') : null);
    let IP = null, ipAt = 0; const writing = new Map();
    async function limits(){
      if (!IP || now() - ipAt > 300000) { const r = await call('integrity_get', {}).catch(() => null); if (r || !IP) IP = r || {}; ipAt = now() }
      return IP.fairplay && IP.fairplay.on ? IP.fairplay : null;
    }
    // may this account play rated now? Also refuses a page too old to record how answers are typed.
    async function fair(req, u){
      const p = await limits(); if (!p) return;
      if (!(req.body.fp >= 1)) throw new Fail(426, 'update_needed');
      const k = FP.mailKey(u.email), z = p.pause || {};
      const g = await call('fp_gate', {p_user: u.id, p_key: k && await sha(k), p_domain: k ? k.split('@')[1] : '', p_pause_runs: z.runs ?? null, p_pause_days: z.days ?? null});
      if (g !== 'ok') throw new Fail(403, g);
    }
    async function sha(t){ const b = await (root.crypto || require('crypto').webcrypto).subtle.digest('SHA-256', new TextEncoder().encode('ltx:' + t)); return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('') }
    // an accepted answer: check its typing record and store it after the reply (the player never waits for this)
    function integrity(u, ref, k, src, ms, tape){
      const job = (async () => {
        const p = await limits(); if (!p) return;
        const {sig, ...feat} = FP.item(tape, src, ms, p), ok = FP.valid(tape);
        await call('fp_tape_put', {p_user: u.id, p_ref: ref, p_k: k, p_sig: sig, p_feat: {...feat, len: src.length, ms}, p_tape: ok ? tape : null});
      })().catch(() => null);
      const list = writing.get(ref) || new Set(); writing.set(ref, list); list.add(job);
      job.finally(() => { list.delete(job); if (!list.size) writing.delete(ref) });
      if (deps.defer) deps.defer(job);
    }
    async function judge(uid, ref, solved){
      const p = await limits(); if (!p) return {level: 'clear', p: null};
      await Promise.all([...(writing.get(ref) || [])]);
      const [rows, past] = await Promise.all([call('fp_tapes', {p_user: uid, p_ref: ref}), call('fp_past', {p_user: uid, p_ref: ref, p_runs: 3}).catch(() => [])]);
      return {...FP.judge(rows || [], solved, p, past || []), p};
    }
    // a run that needs a look: opened once per run; `held` is what was withheld, applied if the run is cleared
    async function openCase(uid, ref, mode, v, held){ return call('fp_open', {p_user: uid, p_ref: ref, p_mode: mode, p_level: v.level, p_why: v.why, p_sum: v.sum || {}, p_held: held || null}).catch(() => null) }
    async function cite(sid){ try { return await call('item_cite', {p_sid: sid}) } catch { return null } }

    // ---------------------------------------------------------------- matches and tournaments
    async function myTcr(uid){ const r = await call('rating3_get', {p_user: uid}); return r && r.tcr != null ? +r.tcr : 1500 }
    async function newDuel(users, rematchOf){
      const seq = await formSeq(MATCH, null), start = now() + MATCH.startMs;
      return call('create_match', {p_kind: 'duel', p_users: users, p_seq: seq, p_start: new Date(start).toISOString(), p_join_until: new Date(start + MATCH.joinMs).toISOString(),
        p_deadline: new Date(start + seqTime(seq) + MATCH.slackMs).toISOString(), p_title: null, p_max: 2, p_rematch: rematchOf || null});
    }
    async function ensureTournaments(){
      const list = await call('tournaments_upcoming', {p_user: null}) || [];
      const t = now(), have = new Set(list.map(x => Date.parse(x.start_at)));
      for (let d = 0; d < 8; d++) for (const s of TOURN.slots) {
        const day = new Date(t + d * 864e5); if (day.getUTCDay() !== s.dow) continue;
        const start = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), s.h);
        if (start < t || have.has(start)) continue;
        const seq = await formSeq(TOURN, null);
        await call('create_match', {p_kind: 'tournament', p_users: [], p_seq: seq, p_start: new Date(start).toISOString(), p_join_until: new Date(start + TOURN.joinMs).toISOString(),
          p_deadline: new Date(start + TOURN.joinMs + seqTime(seq) + TOURN.slackMs).toISOString(), p_title: s.title, p_max: TOURN.max, p_rematch: null});
        have.add(start);
      }
    }
    async function settleMatch(id){
      const od = await call('match_overdue', {p_match: id}) || [];
      for (const x of od) await rate(x.user, x.attempt, 'abandoned', 'match deadline passed');
      return call('finish_match', {p_match: id});
    }

    // ---------------------------------------------------------------- operations
    const ops = {
      async status(){ return {ok: true, version: VERSION, caps: CAPS, tcr: T3.VERSION, ranks: T3.RANKS.map(r => ({id: r.id, name: r.name, min: r.min}))} },
      async me(req){
        const u = await auth(req);
        if (mp) await mp.sweep(u.id).catch(() => null);
        let r = await call('rating3_get', {p_user: u.id});
        const a = await call('my_account', {p_user: u.id});
        if (!r && a.attempts_today >= 0 && await counted(u.id)) { await recompute(u.id, 'tcr-1 to tcr-3 migration'); r = await call('rating3_get', {p_user: u.id}) }
        const st = stateOf(r), sum = r && r.state && r.state.v ? sumOf(st, now()) : null;
        const rec = await call('my_records', {p_user: u.id}), today = await call('attempts_count', {p_user: u.id});
        return {id: u.id, verified: a.verified, username: a.username, settings: a.settings, learning_version: a.learning_version,
          rating: sum, records: rec, today, perDay: {surv: RATED.perDay, timed: TIMED.perDay, match: MATCH.perDay}, profile: await call('my_profile', {p_user: u.id}).catch(() => null),
          mp: await call('mp_ratings_get', {p_user: u.id}).catch(() => null), fair: await call('fp_mine', {p_user: u.id}).catch(() => null)};
      },
      async username(req){ const u = await auth(req); await limit(u, 'account'); return {username: await call('set_username', {p_user: u.id, p_name: String(req.body.name || '')})} },
      async settings(req){ const u = await auth(req); await limit(u, 'account'); const b = req.body;
        await call('set_settings', {p_user: u.id, p_sync: typeof b.sync === 'boolean' ? b.sync : null, p_public: typeof b.public === 'boolean' ? b.public : null}); return {ok: true} },
      async profile_set(req){ const u = await auth(req); await limit(u, 'account'); const b = req.body;
        await call('set_profile', {p_user: u.id, p_country: typeof b.country === 'string' ? b.country.toUpperCase() : null,
          p_show_country: typeof b.show_country === 'boolean' ? b.show_country : null, p_show_aff: typeof b.show_affiliation === 'boolean' ? b.show_affiliation : null}); return {ok: true} },
      async aff_verify(req){ const u = await auth(req); await limit(u, 'account'); return await call('verify_affiliation', {p_user: u.id}) },
      async aff_clear(req){ const u = await auth(req); await limit(u, 'account'); await call('clear_affiliation', {p_user: u.id}); return {ok: true} },
      async export(req){ const u = await auth(req); await limit(u, 'export'); return {exported_at: new Date(now()).toISOString(), data: {...await call('export_account', {p_user: u.id}), ...(await call('export_account_mp', {p_user: u.id}).catch(() => ({}))), ...(await call('fp_export', {p_user: u.id}).catch(() => ({})))}} },
      async delete(req){ const u = await auth(req); await limit(u, 'account');
        const a = await call('my_account', {p_user: u.id});
        if (!a.username || req.body.confirm !== a.username) throw new Fail(400, 'confirm_username');
        try { await deleteUser(u.id); for (const [j, c] of seen) if (c.u.id === u.id) seen.delete(j) } catch { throw new Fail(503, 'unavailable') }
        return {deleted: true} },
      async learn_get(req){ const u = await auth(req); await limit(u, 'learn'); const x = await call('export_account', {p_user: u.id}); return {doc: x.learning || null, version: (await call('my_account', {p_user: u.id})).learning_version || 0} },
      async learn_put(req){ const u = await auth(req); await limit(u, 'learn'); return {version: await call('save_learning', {p_user: u.id, p_doc: req.body.doc, p_expect: +req.body.expect || 0})} },

      // rated survival and ranked timed sets
      async rated_start(req){
        const u = await auth(req); await limit(u, 'rated');
        const mode = req.body.mode === 'timed' ? 'timed' : 'surv';
        const a = await call('my_account', {p_user: u.id}); if (!a.username) throw new Fail(409, 'username_needed');
        await fair(req, u);
        await reap(u.id);
        // cid: the page's id for this press of start. If its request timed out after the attempt was made, the page asks
        // again with the same cid and gets that attempt back (its clock keeps running) instead of "attempt running"
        const cid = typeof req.body.cid === 'string' && /^[A-Za-z0-9-]{8,40}$/.test(req.body.cid) ? req.body.cid : null;
        const resume = async () => {
          if (!cid) return null;
          const o = await call('open_attempt', {p_user: u.id, p_stale_s: RATED.staleS}).catch(() => null);
          return o && o.cid === cid && o.mode === mode && !o.match ? o : null;
        };
        const reply = async (id, n, extra = {}) => {
          const today = await call('attempts_count', {p_user: u.id});
          // reveal: the first expression comes with the start (its clock starts now), saving a round trip
          return {attempt: id, mode, lives: mode === 'surv' ? SURV.lives : null, n, left: (mode === 'surv' ? RATED.perDay : TIMED.perDay) - (today[mode] || 0), ...extra,
            ...(req.body.reveal === true ? {first: await nextOf(u.id, id)} : {})};
        };
        const was = await resume(); if (was) return reply(was.id, mode === 'surv' ? null : TIMED.n, {resumed: true});
        const seq = mode === 'surv' ? await survSeq(u.id) : await formSeq(TIMED, u.id);
        if (seq.length < (mode === 'surv' ? 20 : TIMED.n)) throw new Fail(503, 'unavailable');
        let id;
        try { id = await call('start_attempt2', {p_user: u.id, p_mode: mode, p_seq: seq, p_per_day: mode === 'surv' ? RATED.perDay : TIMED.perDay, p_stale_s: RATED.staleS, p_versions: {...versions(mode), ...(cid ? {cid} : {})}, p_match: null}) }
        catch (e) { const w = e && e.code === 'attempt_running' ? await resume() : null; if (w) return reply(w.id, mode === 'surv' ? null : TIMED.n, {resumed: true}); throw e }
        const tidy = call('fp_purge', {p_user: u.id, p_keep: KEEP_RUNS}).catch(() => null); if (deps.defer) deps.defer(tidy);
        return reply(id, seq.length);
      },
      async rated_next(req){ const u = await auth(req); await limit(u, 'answer');
        const it = await call('reveal', {p_user: u.id, p_attempt: req.body.attempt});
        const {src, sid, ...rest} = it; return {...rest, html: render(src)} },     // the item id would identify the source in the public bank
      async rated_answer(req){
        const u = await auth(req); await limit(u, 'answer');
        const src = String(req.body.src || ''); if (src.length > 2000) throw new Fail(413, 'too_large');
        const it = await call('reveal', {p_user: u.id, p_attempt: req.body.attempt});
        if (!it.again || it.k !== req.body.k) throw new Fail(409, 'not_pending');
        const d = E.decide(src, E.prepare({src: it.src, xc: true, q: ''}));
        const verdict = d.state === 'accept' ? 'accept' : d.state === 'incomplete' ? 'incomplete' : d.state === 'reject' ? 'reject' : 'ambiguous';
        // the page sends its answer as it changes (no source is on the page to check against); an ambiguous result is
        // left out (void) only when the player submits it with Enter, never while typing
        const claim = verdict === 'ambiguous' && req.body.final === true ? 'void' : 'answer';
        const s = await call('settle', {p_user: u.id, p_attempt: req.body.attempt, p_k: it.k, p_claim: claim, p_ok: verdict === 'accept', p_grace_ms: RATED.graceMs, p_lives: it.mode === 'surv' ? SURV.lives : 9999, p_recv: new Date(req.recv || now()).toISOString()});
        if (s.settled && verdict === 'accept') integrity(u, req.body.attempt, it.k, src, s.ms, req.body.tape);
        await survExtend(u.id, req.body.attempt, it.mode, s).catch(() => null);
        return {...s, verdict, ...(s.settled ? {item: await cite(it.sid)} : {}), ...(s.over ? {result: await rate(u.id, req.body.attempt, 'ended')} : {}),
          ...(s.settled && !s.over && req.body.next === true ? {next: await nextOf(u.id, req.body.attempt)} : {})};
      },
      async rated_skip(req){ return settleClaim(req, 'skip') },
      async rated_timeout(req){ return settleClaim(req, 'timeout') },
      async rated_finish(req){ const u = await auth(req); await limit(u, 'rated'); return {result: await rate(u.id, req.body.attempt, req.body.end === 'abandoned' ? 'abandoned' : 'ended', req.body.end === 'abandoned' ? 'left the run' : null)} },

      // matchmaking: join (optionally only with one friend), poll, leave
      async mm_join(req){
        const u = await auth(req); await limit(u, 'mm');
        const a = await call('my_account', {p_user: u.id}); if (!a.username) throw new Fail(409, 'username_needed');
        await fair(req, u);
        await reap(u.id);
        let only = null;
        if (req.body.friend) { const fl = await call('friend_list', {p_user: u.id}) || []; const f = fl.find(x => x.state === 'accepted' && x.username.toLowerCase() === String(req.body.friend).toLowerCase()); if (!f) throw new Fail(404, 'no_user'); only = await call('user_id_by_name', {p_name: f.username}) }
        const opp = await call('pair_or_enqueue', {p_user: u.id, p_tcr: await myTcr(u.id), p_base: MATCH.base, p_rate: MATCH.rate, p_cap: MATCH.cap, p_only: only, p_stale_s: MATCH.queueStaleS});
        if (opp) return {match: await newDuel([u.id, opp])};
        const mine = (await call('my_matches', {p_user: u.id}) || []).find(m => m.kind === 'duel' && m.state === 'scheduled' && !m.attempt);
        return mine ? {match: mine.id} : {queued: true};
      },
      async mm_leave(req){ const u = await auth(req); await call('queue_leave', {p_user: u.id}); return {ok: true} },
      async match_join(req){ const u = await auth(req); await limit(u, 'mm'); await fair(req, u);
        const att = await call('join_match', {p_user: u.id, p_match: req.body.match, p_stale_s: RATED.staleS, p_versions: versions('match')});
        return {attempt: att, view: await call('match_view', {p_user: u.id, p_match: req.body.match})} },
      async match_view(req){ const u = await auth(req); await limit(u, 'read');
        const v = await call('match_view', {p_user: u.id, p_match: req.body.match}); if (!v) throw new Fail(404, 'no_match');
        if (v.state === 'scheduled' && Date.parse(v.deadline) < now()) { await settleMatch(v.id); return call('match_view', {p_user: u.id, p_match: v.id}) }
        if (v.state === 'scheduled' && v.players.length && v.players.every(p => p.state === 'completed' || p.state === 'abandoned')) { await call('finish_match', {p_match: v.id}); return call('match_view', {p_user: u.id, p_match: v.id}) }
        return v },
      async matches(req){ const u = await auth(req); await limit(u, 'read'); return {matches: await call('my_matches', {p_user: u.id})} },
      async rematch(req){ const u = await auth(req); await limit(u, 'mm');
        const r = await call('request_rematch', {p_user: u.id, p_match: req.body.match});
        if (r.ready) return {match: await newDuel(r.users, req.body.match)};
        return {waiting: true, match: r.next || null} },
      async tournaments(req){ const u = await auth(req); await limit(u, 'read'); await ensureTournaments(); return {tournaments: await call('tournaments_upcoming', {p_user: u.id})} },

      // social and leaderboards
      async friend_add(req){ const u = await auth(req); await limit(u, 'social'); return call('friend_request', {p_user: u.id, p_name: String(req.body.name || '')}) },
      async friend_remove(req){ const u = await auth(req); await limit(u, 'social'); await call('friend_remove', {p_user: u.id, p_name: String(req.body.name || '')}); return {ok: true} },
      async user_search(req){ const u = await auth(req); await limit(u, 'read'); const q = String(req.body.q || '').slice(0, 20);
        return {users: q.trim().length < 2 ? [] : await call('user_search', {p_user: u.id, p_q: q})} },
      async friends(req){ const u = await auth(req); await limit(u, 'read'); return {friends: await call('friend_list', {p_user: u.id})} },
      async leaderboard(req){
        // signed out (or not yet verified): the global boards only, read anonymously
        let u = null; try { u = await auth(req) } catch (e) { if (!(e instanceof Fail) || (e.status !== 401 && e.status !== 403)) throw e }
        if (u) await limit(u, 'read');
        const scope = !u ? 'global' : ['global', 'country', 'university', 'friends', 'nearby'].includes(req.body.scope) ? req.body.scope : 'global';
        if (!u){ const disc = ['speed', 'endurance', 'arena'].includes(req.body.disc) ? req.body.disc : null;
          return disc ? call('mp_leaderboard', {p_user: null, p_disc: disc, p_scope: 'global', p_value: '', p_limit: 50}) : call('leaderboard', {p_user: null, p_scope: 'global', p_value: '', p_limit: 50}) }
        if (['speed', 'endurance', 'arena'].includes(req.body.disc)) return call('mp_leaderboard', {p_user: u.id, p_disc: req.body.disc, p_scope: scope, p_value: String(req.body.value || ''), p_limit: Math.min(100, +req.body.limit || 50)});
        return call('leaderboard', {p_user: u.id, p_scope: scope, p_value: String(req.body.value || ''), p_limit: Math.min(100, +req.body.limit || 50)}) },

      // fair play: one appeal per held run or closed account; review by staff (the staff table decides, never the page)
      async fair_appeal(req){ const u = await auth(req); await limit(u, 'social'); const t = String(req.body.text || '').trim(); if (t.length < 3) throw new Fail(400, 'bad_claim');
        await call('fp_appeal', {p_user: u.id, p_case: req.body.case || null, p_text: t.slice(0, 1000)}); return {ok: true} },
      async fair_queue(req){ await staff(req); return {cases: await call('fp_queue', {p_level: ['hold', 'watch'].includes(req.body.level) ? req.body.level : null, p_state: ['open', 'cleared', 'confirmed'].includes(req.body.state) ? req.body.state : 'open'})} },
      async fair_case(req){ await staff(req); const c = await call('fp_case', {p_case: req.body.case}); if (!c) throw new Fail(404, 'no_case'); const {held, ...rest} = c; return {case: {...rest, held: !!held}} },
      async fair_decide(req){
        const u = await staff(req), d = await call('fp_decide', {p_case: req.body.case, p_by: u.id, p_state: String(req.body.state), p_note: String(req.body.note || '')});
        if (!d) throw new Fail(409, 'already_decided');
        const h = d.held; let result = null;
        if (req.body.state === 'cleared' && h && h.obs && h.obs.length) result = await applyObs(d.user, h.source, h.obs, {cleared: true, ...(h.detail || {})}, {mode: h.mode, attempt: h.attempt || null});
        return {ok: true, result} },
      async fair_account(req){ const u = await staff(req), c = await call('fp_case', {p_case: req.body.case}); if (!c) throw new Fail(404, 'no_case');
        if (c.user === u.id) throw new Fail(400, 'bad_claim');
        return {ok: true, refunds: await call('fp_account', {p_user: c.user, p_state: req.body.state === 'restricted' ? 'restricted' : 'ok'})} },

      // operator: recompute a player's rating after confirmed checker corrections (needs the server's admin key)
      async admin_recompute(req){
        if (!deps.adminKey || req.headers['x-admin-key'] !== deps.adminKey) throw new Fail(403, 'forbidden');
        return {rating: await recompute(String(req.body.user), String(req.body.why || 'checker correction'))};
      }
    };
    async function staff(req){ const u = await auth(req); await limit(u, 'read'); if (!(await call('fp_staff', {p_user: u.id}))) throw new Fail(403, 'forbidden'); return u }
    const MPH = root.MPHandlers || (typeof require === 'function' ? require('./mp_handlers.js') : null);
    const mp = MPH && game.MP ? MPH.make({call, auth, limit, Fail, game, E, render, now, versions, applyObs, integrity, fair, judge, openCase,
      randomBytes: n => { const a = new Uint8Array(n); (root.crypto || require('crypto').webcrypto).getRandomValues(a); return a }, random01: Math.random}) : null;
    if (mp) Object.assign(ops, mp.ops);
    async function settleClaim(req, claim){
      const u = await auth(req); await limit(u, 'answer');
      const it = await call('reveal', {p_user: u.id, p_attempt: req.body.attempt});
      const s = await call('settle', {p_user: u.id, p_attempt: req.body.attempt, p_k: +req.body.k, p_claim: claim, p_ok: false, p_grace_ms: RATED.graceMs, p_lives: it.mode === 'surv' ? SURV.lives : 9999});
      await survExtend(u.id, req.body.attempt, it.mode, s).catch(() => null);
      return {...s, ...(s.settled ? {item: await cite(it.sid)} : {}), ...(s.over ? {result: await rate(u.id, req.body.attempt, 'ended')} : {}),
        ...(s.settled && !s.over && req.body.next === true ? {next: await nextOf(u.id, req.body.attempt)} : {})};
    }
    // req = {headers, body}; returns {status, body}
    async function handle(req){
      req.recv = now();                                   // receipt time, before signing in and checking
      const op = req.body && req.body.op;
      if (!Object.prototype.hasOwnProperty.call(ops, op)) return {status: 404, body: {error: 'unknown_op'}};
      try { return {status: 200, body: await ops[op](req)} }
      catch (e) { if (e instanceof Fail) return {status: e.status, body: {error: e.code}}; return {status: 503, body: {error: 'unavailable'}} }
    }
    return {handle, ops, rate, recompute, obsOf, mp, applyObs};
  }
  function cryptoId(){ const a = new Uint8Array(16); (root.crypto || require('crypto').webcrypto).getRandomValues(a); return Array.from(a, b => b.toString(16).padStart(2, '0')).join('') }
  const api = {VERSION, SURV, RATED, TIMED, MATCH, TOURN, CAPS, LIMITS, make, diff};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GameHandlers = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
