/* \LaTeX\text{type} multiplayer operations (mp-1) for the `game` Edge Function: rooms, lobbies, ready checks, ranked
 * matchmaking, submissions for Speed, Endurance and Arena, finalizing (standings, discipline ratings, official TCR).
 * Plain JavaScript with every dependency passed in (see handlers.js), so the same code runs in Deno and in the Node
 * tests. The rules themselves are in mp.js (MPRules); the database functions are in migrations/20261219000000_mp.sql.
 *
 * What the server decides, never the page: membership, settings, the expressions (chosen here, rendered here, sent one
 * at a time as HTML), start times, round deadlines, receipt times (database clock, stamped before judging), verdicts
 * (the same answer checker as the page), points, eliminations, Arena claims, standings, results and every rating.
 * Live state reaches the page by polling mp_view through the database API (no function invocation per poll).
 */
(function (root) {
  'use strict';
  const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const READY_S = 15, MAX_VOIDS = 2;

  function make(ctx){
    const {call, auth, limit, Fail, game, E, render, now, versions, applyObs} = ctx, MP = game.MP, TC = game.TexCanon;
    const rid = n => { let s = ''; const r = ctx.randomBytes(n); for (let i = 0; i < n; i++) s += CODE[r[i] % CODE.length]; return s };
    const diff = T => Math.max(1, Math.min(99, Math.round(100 * (1 - Math.exp(-T / 25)))));
    const hashOf = (salt, src) => { const c = TC.canon(src, game.katex); return c.ok ? TC.hashOf(salt + c.key) : null };
    const DISC = new Set(MP.DISCIPLINES);
    async function named(u){ const a = await call('my_account', {p_user: u.id}); if (!a.username) throw new Fail(409, 'username_needed'); return a }

    // ---------------------------------------------------------------- expressions for a match
    async function candidates(range, count, exclude){
      const lo = diff(range[0]), hi = diff(range[1]), target = Math.round((lo + hi) / 2), band = Math.max(1, Math.ceil((hi - lo) / 2));
      const rows = await call('rated_candidates', {p_targets: [target], p_band: band, p_per: Math.max(8, Math.ceil(count * 1.6)), p_exclude: exclude});
      return rows.filter(r => r.t >= range[0] - .5 && r.t <= range[1] + .5);
    }
    async function buildItems(disc, cfg, users){
      const exclude = await call('mp_recent_sids', {p_users: users}) || [];
      const salt = rid(10), used = new Set(exclude), out = [];
      let slots;
      if (disc === 'speed') { const n = Math.min(MP.SPEED.n, Math.ceil(cfg.dur / 3) + 20); slots = Array.from({length: n}, (_, k) => MP.speedTarget(k)) }
      else if (disc === 'endurance') slots = Array.from({length: 60}, () => MP.ENDURANCE.bands[cfg.band] || MP.ENDURANCE.bands.medium);
      else slots = MP.arenaBands();
      const byKey = new Map();
      for (const s of slots) { const k = s.join('-'); byKey.set(k, (byKey.get(k) || 0) + 1) }
      const pools = new Map();
      for (const [k, n] of byKey) { const range = k.split('-').map(Number); let rows = await candidates(range, n + 4, [...used]); if (rows.length < n) rows = rows.concat(await candidates(range, n + 4, [])); pools.set(k, rows.sort(() => ctx.random01() - .5)) }
      for (const s of slots) {
        const pool = pools.get(s.join('-'));
        let it = null;
        while (pool.length && !it) { const r = pool.shift(); if (used.has(r.sid)) continue; const html = render(r.src), h = hashOf(salt, r.src); if (!html || !h) continue; it = {sid: r.sid, src: r.src, html, t: r.t, h}; used.add(r.sid) }
        if (!it) throw new Fail(503, 'unavailable');
        if (disc === 'speed') it.pts = MP.speedPoints(it.t);
        if (disc === 'arena') it.credit = MP.arenaCredit(it.t);
        out.push(it);
      }
      return {items: out, salt};
    }
    function matchCfg(disc, ranked, roomCfg){
      const base = ranked ? {...MP.RANKED_CFG[disc]} : MP.casualCfg(disc, roomCfg || {});
      return {...base, min: MP.minPlayers(disc, ranked), countdown: 5,
        ...(disc === 'endurance' ? {sched: MP.ENDURANCE.schedule, rule: MP.ENDURANCE.rule, gap: MP.ENDURANCE.gapS, maxRounds: MP.ENDURANCE.maxRounds} : {}),
        ...(disc === 'arena' ? {mult: MP.ARENA.mult} : {})};
    }
    async function prepare(u, roomId){
      const r = await call('mp_room_get', {p_room: roomId});
      if (!r) throw new Fail(404, 'no_room');
      const cfg = matchCfg(r.disc, r.ranked, r.cfg);
      const {items, salt} = await buildItems(r.disc, cfg, r.players);
      return call('mp_ready_check', {p_user: u.id, p_room: roomId, p_min: cfg.min, p_items: items, p_salt: salt, p_cfg: cfg, p_rules: MP.VERSION,
        p_versions: {...versions('match'), mp: MP.VERSION, canon: TC.CANON.version}, p_secs: READY_S});
    }

    // ---------------------------------------------------------------- finalizing
    function standings(f){
      const P = f.players || [];
      if (f.disc === 'speed') return {order: MP.speedOrder(P.map(p => ({uid: p.uid, name: p.name, score: p.score, solved: p.solved, reachedMs: p.reached, left: p.left})))};
      if (f.disc === 'endurance') return {order: MP.enduranceOrder(P.map(p => ({uid: p.uid, name: p.name, out: p.alive ? null : p.out, cumMs: p.cum, solved: p.solved, why: p.why, left: p.left})))};
      const claims = MP.arenaClaims(f.id, f.items.map(it => ({credit: it.credit})), (f.accepted || []).map(a => ({uid: a.uid, idx: a.idx, recv: a.recv, id: a.id})), [], f.cfg.mult || MP.ARENA.mult);
      const tot = MP.arenaTotals(claims), solved = {};
      for (const a of f.accepted || []) solved[a.uid] = (solved[a.uid] || 0) + 1;
      const order = MP.arenaOrder(P.map(p => ({uid: p.uid, name: p.name, score: tot[p.uid]?.score || 0, c: tot[p.uid]?.c || [0, 0, 0], lastRecv: tot[p.uid]?.lastRecv || 0, solved: solved[p.uid] || 0, left: p.left})));
      return {order, claims: claims.map(list => list.map(c => ({uid: c.uid, place: c.place, credit: c.credit})))};
    }
    // tcr-3 observations from a Speed or Endurance match (same policy as the other rated modes)
    function obsOf(f, p){
      const it = Object.fromEntries((f.items || []).map(x => [x.sid, x])), out = [];
      for (const o of p.obs || []) {
        const x = it[o.sid] || {}, base = {T: o.T, field: x.field || '', b: x.b ?? 0, vb: x.vb ?? undefined, sid: o.sid};
        if (o.kind === 'void') continue;
        if (o.kind === 'solved' && o.ms > 0) out.push({...base, y: Math.log(Math.max(400, o.ms) / 1000), c: false});
        else if (o.lim > 0) out.push({...base, y: Math.log(o.lim / 1000), c: true});
      }
      // Speed: the expression on screen when time ran out is censored at the time spent on it (if any real time)
      if (f.disc === 'speed' && p.k < f.items.length && p.k_at && f.end) { const ms = f.end - p.k_at, x = f.items[p.k]; if (ms >= 2000) out.push({T: x.t, field: x.field || '', b: x.b ?? 0, vb: x.vb ?? undefined, sid: x.sid, y: Math.log(ms / 1000), c: true}) }
      return out;
    }
    async function finalize(id){
      const f = await call('mp_final_get', {p_match: id});
      if (f.status !== 'finalizing') return f.status;
      const st = standings(f), n = st.order.length;
      // fair play: a player whose answers were not typed by a person, as far as the record shows, is held for review. The
      // others are rated as if that player had not been there; the held player only if the result is not a gain
      const verdict = {};
      if (f.ranked && ctx.judge) await Promise.all(f.players.map(async p => { const solved = (f.accepted || []).filter(a => a.uid === p.uid).length; if (solved) verdict[p.uid] = await ctx.judge(p.uid, f.id, solved).catch(() => null) }));
      const heldOut = uid => verdict[uid] && verdict[uid].level === 'hold';
      const places = st.order.map(r => ({uid: r.uid, place: r.place}));
      let ratings = [];
      if (f.ranked && n >= 2) {
        const by = Object.fromEntries(f.players.map(p => [p.uid, p]));
        const prior = uid => { const d = by[uid].dr; return d ? {mu: +d.mu, sigma: +d.sigma} : {mu: MP.RATING.mu0, sigma: MP.RATING.sigma0} };
        const rated = order => { const ps = order.map(r => prior(r.uid)), up = MP.discUpdate(ps, order.map(r => r.place)); return Object.fromEntries(order.map((r, i) => [r.uid, up[i]])) };
        const all = rated(st.order), clean = st.order.filter(r => !heldOut(r.uid));
        const fairOnly = clean.length === n ? all : clean.length >= 2 ? rated(clean) : {};
        ratings = st.order.map(r => {
          const b = prior(r.uid); let a = heldOut(r.uid) ? all[r.uid] : fairOnly[r.uid]; if (!a) return null;
          if (heldOut(r.uid) && a.mu >= b.mu) { verdict[r.uid].dmu = Math.round((a.mu - b.mu) * 10) / 10; return null }
          return {uid: r.uid, place: r.place, n, before: {mu: Math.round(b.mu), sigma: Math.round(b.sigma)}, after: {mu: Math.round(a.mu * 10) / 10, sigma: Math.round(a.sigma * 10) / 10}} }).filter(Boolean);
      }
      const result = {disc: f.disc, ranked: f.ranked, rules: f.rules, n, order: st.order, claims: st.claims || null,
        endedAt: f.end, items: (f.items || []).length, ratings: ratings.map(r => ({uid: r.uid, before: r.before, after: r.after}))};
      const put = await call('mp_final_put', {p_match: id, p_result: result, p_places: places, p_ratings: ratings});
      // official TCR: Speed and Endurance expressions are server-timed, so they feed the one tcr-3 likelihood (mode
      // 'match'); Arena does not (free navigation makes time per problem unobservable): it has its own rating only
      if (put.applied && f.ranked)
        for (const p of f.players) {
          const obs = f.disc === 'arena' ? [] : obsOf(f, p), v = verdict[p.uid], held = heldOut(p.uid), detail = {disc: f.disc, match: id, place: places.find(x => x.uid === p.uid)?.place, of: n};
          const r = obs.length ? await applyObs(p.uid, 'mp:' + id, obs, detail, {ifLower: held}).catch(() => null) : null;
          if (v && v.level !== 'clear' && ctx.openCase) await ctx.openCase(p.uid, id, f.disc, v, held && (r?.held || v.dmu > 0) ? {source: 'mp:' + id, obs: r?.held ? obs : [], detail, disc: f.disc, dmu: v.dmu || 0} : null);
        }
      return 'results';
    }
    async function sweep(uid){ for (const id of (await call('mp_my_finalizing', {p_user: uid})) || []) { await call('mp_tick', {p_room: (await call('mp_final_get', {p_match: id})).room}).catch(() => null); await finalize(id).catch(() => null) } }

    // ---------------------------------------------------------------- operations
    const ops = {
      async mp_status(){ return call('mp_public', {}) },
      async mp_create(req){
        const u = await auth(req); await limit(u, 'room'); const a = await named(u);
        const disc = DISC.has(req.body.disc) ? req.body.disc : 'speed', vis = req.body.vis === 'private' ? 'private' : 'public';
        const name = String(req.body.name || (a.username + "'s room")).replace(/[\u0000-\u001f<>]/g, '').slice(0, 40) || 'Room';
        const cfg = MP.casualCfg(disc, req.body.cfg || {});
        for (let t = 0; t < 4; t++) {
          const code = rid(vis === 'private' ? 8 : 6);
          try { const id = await call('mp_room_create', {p_user: u.id, p_code: code, p_name: name, p_disc: disc, p_ranked: false, p_vis: vis, p_cfg: cfg, p_users: [u.id]}); return {room: id, code} }
          catch (e) { if (t === 3) throw e }
        }
      },
      async mp_join(req){ const u = await auth(req); await limit(u, 'room'); await named(u);
        return call('mp_room_join', {p_user: u.id, p_code: String(req.body.code || '').toUpperCase().slice(0, 8), p_spectate: req.body.spectate === true, p_cap: MP.ARENA.maxPlayers}) },
      async mp_leave(req){ const u = await auth(req); return call('mp_room_leave', {p_user: u.id, p_room: req.body.room}) },
      async mp_config(req){ const u = await auth(req); await limit(u, 'room');
        const disc = DISC.has(req.body.disc) ? req.body.disc : null, r = await call('mp_room_get', {p_room: req.body.room}); if (!r) throw new Fail(404, 'no_room');
        const d = disc || r.disc;
        return call('mp_room_config', {p_user: u.id, p_room: req.body.room, p_disc: disc, p_name: req.body.name ? String(req.body.name).replace(/[\u0000-\u001f<>]/g, '').slice(0, 40) : null,
          p_vis: ['public', 'private'].includes(req.body.vis) ? req.body.vis : null, p_cfg: MP.casualCfg(d, {...r.cfg, ...(req.body.cfg || {})})}) },
      async mp_member(req){ const u = await auth(req); await limit(u, 'room');
        return call('mp_member_set', {p_user: u.id, p_room: req.body.room, p_target: req.body.user || u.id, p_role: ['player', 'spectator'].includes(req.body.role) ? req.body.role : null,
          p_kick: req.body.kick === true, p_host: req.body.host === true, p_cap: MP.ARENA.maxPlayers}) },
      async mp_start(req){ const u = await auth(req); await limit(u, 'room'); return {match: await prepare(u, req.body.room)} },
      async mp_ready(req){ const u = await auth(req); return call('mp_set_ready', {p_user: u.id, p_room: req.body.room, p_ready: req.body.ready !== false}) },
      async mp_lobby(req){ const u = await auth(req); return call('mp_room_reset', {p_user: u.id, p_room: req.body.room}) },
      async mp_submit(req){
        const u = await auth(req); await limit(u, 'answer');
        const src = String(req.body.src || ''); if (src.length > 2000) throw new Fail(413, 'too_large');
        const b = await call('mp_sub_begin', {p_user: u.id, p_match: req.body.match, p_idx: +req.body.k, p_len: src.length});   // receipt time stamped here
        const d = E.decide(src, E.prepare({src: b.src, xc: true, q: ''}));
        const verdict = d.state === 'accept' ? 'accept' : d.state === 'ambiguous' && req.body.final === true ? 'ambiguous' : 'reject';
        const s = await call('mp_sub_end', {p_user: u.id, p_sub: b.sub, p_verdict: verdict, p_max_voids: MAX_VOIDS});
        if (s.state === 'accept' && b.ranked && ctx.integrity) ctx.integrity(u, req.body.match, +req.body.k, src, s.ms, req.body.tape);
        return {...s, verdict};
      },
      async mp_skip(req){ const u = await auth(req); await limit(u, 'answer'); return call('mp_skip', {p_user: u.id, p_match: req.body.match, p_k: +req.body.k}) },
      async mp_draft(req){ const u = await auth(req); await limit(u, 'draft');
        const d = {}; for (const [k, v] of Object.entries(req.body.drafts || {})) if (/^[0-9]$/.test(k) && typeof v === 'string') d[k] = v.slice(0, 2000);
        await call('mp_draft_save', {p_user: u.id, p_match: req.body.match, p_drafts: d}); return {ok: true} },
      async mp_result(req){ const u = await auth(req); await limit(u, 'read');
        const f = await call('mp_final_get', {p_match: req.body.match}); if (!f || !(f.players || []).some(p => p.uid === u.id)) throw new Fail(404, 'no_match');
        if (f.status === 'active') await call('mp_tick', {p_room: f.room});
        const status = await finalize(req.body.match);
        const c = f.ranked && status === 'results' ? await call('fp_ref', {p_user: u.id, p_ref: req.body.match}).catch(() => null) : null;
        return {status, mine: await call('mp_my_result', {p_user: u.id, p_match: req.body.match}), ...(c && c.held && c.state !== 'cleared' ? {held: true} : {})} },
      async mp_history(req){ const u = await auth(req); await limit(u, 'read'); await sweep(u.id); return {matches: await call('mp_history', {p_user: u.id, p_limit: 30}), ratings: await call('mp_ratings_get', {p_user: u.id})} },

      // ranked matchmaking by discipline: transparent status, real players only, never a casual substitute
      async mm2_join(req){
        const u = await auth(req); await limit(u, 'mm'); await named(u); if (ctx.fair) await ctx.fair(req, u);
        const disc = DISC.has(req.body.disc) ? req.body.disc : null; if (!disc) throw new Fail(400, 'bad_claim');
        await sweep(u.id);
        const dr = (await call('mp_ratings_get', {p_user: u.id}) || {})[disc], t = await call('rating3_get', {p_user: u.id});
        const rating = dr ? dr.mu : t && t.tcr != null ? +t.tcr : MP.RATING.mu0;
        const s = await call('mp_queue_step', {p_user: u.id, p_disc: disc, p_rating: rating, p_min: MP.minPlayers(disc, true), p_max: MP.maxPlayers(disc, true),
          p_base: MP.MM.base, p_rate: MP.MM.rate, p_wide: MP.MM.wide, p_wait_full: disc === 'arena' ? 45 : 20, p_stale_s: MP.MM.staleS, p_cap: 3,
          p_code: rid(8), p_cfg: {...MP.RANKED_CFG[disc], spectators: true}});
        if (s.formed) { try { await prepare(u, s.room) } catch (e) { /* the room closes by itself after its ready window; players re-queue */ } }
        return s.room ? {room: s.room} : s;
      },
      async mm2_leave(req){ const u = await auth(req); await call('mp_queue_leave', {p_user: u.id}); return {ok: true} }
    };
    return {ops, finalize, sweep, buildItems, standings, obsOf, matchCfg};
  }
  const api = {make, READY_S, MAX_VOIDS};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MPHandlers = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
