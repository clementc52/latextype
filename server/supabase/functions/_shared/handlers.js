/* \LaTeX\text{type} backend request handlers (acct-1). Plain JavaScript with every dependency passed in, so the same
 * code runs in the Supabase Edge Function (functions/game/index.ts) and in the Node tests (server/test), where the
 * database is a real Postgres (PGlite) with the same migration and only Supabase Auth is emulated.
 *
 * deps = {
 *   rpc(name, args) -> result          calls a SECURITY DEFINER function with the service role; throws {code} on raise
 *   getUser(jwt) -> {id, email_confirmed_at} | null   asks Supabase Auth (a revoked or expired session gives null)
 *   deleteUser(id)                     Supabase Auth admin delete (cascades to every table)
 *   game: {TCR, Rated, Eqv, TexCanon, katex, verified: Set}   the same modules the page uses
 *   now() -> ms                        only for event timestamps; attempt timing uses the database clock
 * }
 * A request is {op, ...}. Every operation that can create a rated attempt, submit a rated result or change a rating
 * requires a valid session of a user with a verified email address. Anything unexpected answers 503, so the page
 * fails closed: rated play stops, unrated play is untouched. */
(function (root) {
  'use strict';
  const VERSION = 'acct-1';
  // must equal app.js CONFIG.survival and CONFIG.rated (checked by server/test/server_unit.js)
  const SURV = {lives: 3, d0: 12, dStep: 4, dMax: 96, band: 5, read: 2.5, allow0: 3.2, allowStep: .075, allowMin: 1.35};
  const RATED = {perDay: 5, seqLen: 60, staleS: 120, graceMs: 1500, perBand: 40, excludeAttempts: 40};
  const CAPS = {accounts: true, survival: true, ranked_timed: false, ranked_contest: false, learning_sync: true};
  const LIMITS = {answer: [60, 240], rated: [60, 60], account: [3600, 30], export: [3600, 5], learn: [60, 20]};

  const survTarget = k => Math.min(SURV.dMax, SURV.d0 + SURV.dStep * k);
  const survAllow = k => Math.max(SURV.allowMin, SURV.allow0 - SURV.allowStep * k);
  const survLimit = (T, k) => SURV.read + T * survAllow(k);
  const diff = T => Math.max(1, Math.min(99, Math.round(100 * (1 - Math.exp(-T / 25)))));

  class Fail extends Error { constructor(status, code){ super(code); this.status = status; this.code = code } }
  const CLIENT = {not_verified: 403, bad_username: 400, username_taken: 409, attempt_running: 409, daily_limit: 429, no_attempt: 404,
    attempt_over: 409, sequence_done: 409, not_pending: 409, bad_claim: 400, too_large: 413, sync_off: 409, version_conflict: 409};

  function make(deps){
    const {rpc, getUser, deleteUser, game} = deps, now = deps.now || Date.now;
    const E = game.Eqv.create({canon: game.TexCanon, katex: game.katex, verified: game.verified});
    const call = async (name, args) => {
      try { return await rpc(name, args) }
      catch (e) { const c = e && (e.code || e.message); if (CLIENT[c]) throw new Fail(CLIENT[c], c); throw new Fail(503, 'unavailable') }
    };
    async function auth(req){
      const h = req.headers && (req.headers.authorization || req.headers.Authorization) || '';
      const jwt = /^Bearer (.+)$/.exec(h)?.[1];
      if (!jwt) throw new Fail(401, 'signed_out');
      let u; try { u = await getUser(jwt) } catch { throw new Fail(503, 'unavailable') }
      if (!u || !u.id) throw new Fail(401, 'signed_out');                       // expired, revoked or forged
      if (!u.email_confirmed_at) throw new Fail(403, 'not_verified');
      return u;
    }
    async function limit(u, bucket){ const [w, n] = LIMITS[bucket]; if (!(await call('rl_hit', {p_user: u.id, p_bucket: bucket, p_window_s: w, p_max: n}))) throw new Fail(429, 'rate_limited') }

    // ---- rated survival
    async function rate(u, attempt, end, reason){
      const ea = await call('end_attempt', {p_user: u.id, p_attempt: attempt, p_end: end, p_reason: reason || null});
      if (ea.rated) return {already: true};
      const T = game.TCR, at = now();
      for (let tries = 0; tries < 4; tries++){
        const acct = await call('my_account', {p_user: u.id}), r = acct.rating || {version: 0, state: {}, glicko: null};
        const st = r.state && r.state.ids ? r.state : T.fresh();
        const g = r.glicko || {rating: 1500, rd: 350, n: 0}, m = g.n ? {rating: g.rating, rd: g.rd, n: g.n} : null;
        let ev;
        if (!ea.k) ev = {id: attempt, at, kind: 'void', reason: 'ended before the first expression', versions: ea.versions};
        else {
          let fin = ea.end === 'abandoned' || end === 'abandoned' ? 'abandoned' : ea.miss > SURV.lives ? 'failed' : 'completed';
          if (fin === 'abandoned' && ea.miss > SURV.lives) fin = 'failed';
          const obs = (ea.obs || []).map(o => ({T: o.T, ms: o.ms, kind: o.kind, lim: o.lim}));
          let livesLeft = 0;
          if (fin === 'abandoned'){
            const k = obs.length, Tk = ea.seq_t[k];
            if (Tk != null){ obs.push({T: Tk, kind: 'timeout', lim: Math.round(survLimit(Tk, k) * 1000)}); livesLeft = Math.max(0, SURV.lives - ea.miss) }
          }
          ev = {id: attempt, at, kind: 'surv', obs, end: fin, livesLeft, m, versions: ea.versions};
        }
        const res = T.apply(st, ev);
        if (!res.applied) return {already: true};
        const after = res.after || {}, status = after.status || 'unrated';
        try {
          const out = await call('apply_rating', {p_user: u.id, p_source: 'surv:' + attempt, p_kind: ev.kind, p_expect: r.version || 0, p_state: res.st,
            p_tcr: status === 'unrated' ? null : Math.round(after.tcr), p_status: status, p_before: res.before || null, p_after: after,
            p_detail: res.est ? {R: Math.round(res.est.R), seR: Math.round(res.est.seR), n: res.est.n, end: ev.end} : {end: ev.kind},
            p_versions: {tcr: T.VERSION, est: T.EST, server: VERSION, ...(ev.versions || {})}, p_attempt: attempt});
          return {applied: out.applied, before: res.before, after, est: res.est ? {R: Math.round(res.est.R), seR: Math.round(res.est.seR), n: res.est.n} : null};
        } catch (e) { if (e.code !== 'version_conflict') throw e }                // another finish raced this one: recompute
      }
      throw new Fail(503, 'unavailable');
    }
    async function reap(u){ for (const id of (await call('stale_attempts', {p_user: u.id, p_stale_s: RATED.staleS})) || []) await rate(u, id, 'abandoned', 'page closed or stopped responding') }
    async function buildSeq(u){
      const targets = [...new Set(Array.from({length: RATED.seqLen}, (_, k) => survTarget(k)))];
      const exclude = await call('recent_sids', {p_user: u.id, p_attempts: RATED.excludeAttempts}) || [];
      const rows = await call('rated_candidates', {p_targets: targets, p_band: SURV.band, p_per: RATED.perBand, p_exclude: exclude});
      const items = rows.map(r => ({e: r.src, T: r.t, h: r.h, sid: r.sid, id: r.sid}));
      const seed = 'srv-' + (deps.random ? deps.random() : cryptoId());                     // secret: never sent to the page
      const seq = game.Rated.buildSequence(items, seed, {diffOf: diff, target: survTarget, n: RATED.seqLen});
      return seq.map((x, k) => ({sid: x.sid, src: x.e, t: x.T, h: x.h, lim: Math.round(survLimit(x.T, k) * 1000)}));
    }
    const ops = {
      async status(){ return {ok: true, version: VERSION, caps: CAPS} },
      async me(req){ const u = await auth(req); return {id: u.id, ...(await call('my_account', {p_user: u.id})), perDay: RATED.perDay} },
      async username(req){ const u = await auth(req); await limit(u, 'account'); return {username: await call('set_username', {p_user: u.id, p_name: String(req.body.name || '')})} },
      async settings(req){ const u = await auth(req); await limit(u, 'account'); const b = req.body;
        await call('set_settings', {p_user: u.id, p_sync: typeof b.sync === 'boolean' ? b.sync : null, p_public: typeof b.public === 'boolean' ? b.public : null}); return {ok: true} },
      async export(req){ const u = await auth(req); await limit(u, 'export'); return {exported_at: new Date(now()).toISOString(), data: await call('export_account', {p_user: u.id})} },
      async delete(req){ const u = await auth(req); await limit(u, 'account');
        const a = await call('my_account', {p_user: u.id});
        if (!a.username || req.body.confirm !== a.username) throw new Fail(400, 'confirm_username');
        try { await deleteUser(u.id) } catch { throw new Fail(503, 'unavailable') }
        return {deleted: true} },
      async learn_get(req){ const u = await auth(req); await limit(u, 'learn'); const x = await call('export_account', {p_user: u.id}); return {doc: x.learning || null, version: (await call('my_account', {p_user: u.id})).learning_version || 0} },
      async learn_put(req){ const u = await auth(req); await limit(u, 'learn'); return {version: await call('save_learning', {p_user: u.id, p_doc: req.body.doc, p_expect: +req.body.expect || 0})} },
      async rated_start(req){
        const u = await auth(req); await limit(u, 'rated');
        const a = await call('my_account', {p_user: u.id}); if (!a.username) throw new Fail(409, 'username_needed');
        await reap(u);
        const seq = await buildSeq(u);
        if (seq.length < 20) throw new Fail(503, 'unavailable');
        const id = await call('start_attempt', {p_user: u.id, p_seq: seq, p_per_day: RATED.perDay, p_stale_s: RATED.staleS,
          p_versions: {canon: game.TexCanon.CANON.version, tcr: game.TCR.VERSION, rated: game.Rated.VERSION, server: VERSION, limits: 'surv-std-1'}});
        return {attempt: id, lives: SURV.lives, left: RATED.perDay - a.attempts_today - 1};
      },
      async rated_next(req){ const u = await auth(req); await limit(u, 'answer'); return await call('reveal', {p_user: u.id, p_attempt: req.body.attempt}) },
      async rated_answer(req){
        const u = await auth(req); await limit(u, 'answer');
        const src = String(req.body.src || ''); if (src.length > 2000) throw new Fail(413, 'too_large');
        const it = await call('reveal', {p_user: u.id, p_attempt: req.body.attempt});
        if (!it.again || it.k !== req.body.k) throw new Fail(409, 'not_pending');
        const d = E.decide(src, E.prepare({src: it.src, xc: true, q: ''}));
        const s = await call('settle', {p_user: u.id, p_attempt: req.body.attempt, p_k: it.k, p_claim: 'answer', p_ok: d.state === 'accept', p_grace_ms: RATED.graceMs, p_lives: SURV.lives});
        return {...s, verdict: d.state === 'accept' ? 'accept' : d.state === 'incomplete' ? 'incomplete' : d.state === 'reject' ? 'reject' : 'ambiguous', ...(s.over ? {result: await rate(u, req.body.attempt, 'ended')} : {})};
      },
      async rated_skip(req){ return settleClaim(req, 'skip') },
      async rated_timeout(req){ return settleClaim(req, 'timeout') },
      async rated_finish(req){ const u = await auth(req); await limit(u, 'rated'); return {result: await rate(u, req.body.attempt, req.body.end === 'abandoned' ? 'abandoned' : 'ended', req.body.end === 'abandoned' ? 'left the run' : null)} }
    };
    async function settleClaim(req, claim){
      const u = await auth(req); await limit(u, 'answer');
      const s = await call('settle', {p_user: u.id, p_attempt: req.body.attempt, p_k: +req.body.k, p_claim: claim, p_ok: false, p_grace_ms: RATED.graceMs, p_lives: SURV.lives});
      return {...s, ...(s.over ? {result: await rate(u, req.body.attempt, 'ended')} : {})};
    }
    // req = {headers, body}; returns {status, body}
    async function handle(req){
      const op = req.body && req.body.op;
      if (!Object.prototype.hasOwnProperty.call(ops, op)) return {status: 404, body: {error: 'unknown_op'}};
      try { return {status: 200, body: await ops[op](req)} }
      catch (e) { if (e instanceof Fail) return {status: e.status, body: {error: e.code}}; return {status: 503, body: {error: 'unavailable'}} }
    }
    return {handle, ops, rate};
  }
  function cryptoId(){ const a = new Uint8Array(16); (root.crypto || require('crypto').webcrypto).getRandomValues(a); return Array.from(a, b => b.toString(16).padStart(2, '0')).join('') }
  const api = {VERSION, SURV, RATED, CAPS, LIMITS, make, survLimit, survTarget, diff};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GameHandlers = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
