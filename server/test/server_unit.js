// Backend tests (acct-1, tcr3-1). LOCAL EMULATION: the database is a real PostgreSQL 17 (PGlite, in process) running
// the repository's migrations unchanged; Supabase Auth is EMULATED (users are rows in a stub auth.users table and a
// session token is looked up in a map), and the Edge Function's handlers run in Node instead of Deno. These tests
// say nothing about a deployed Supabase project: rerun the live checks in server/README.md after deploying.
// Checks marked "(ported, tcr-3)" were rewritten when tcr-1 was replaced; the originals are in git history.
// Run: NODE_PATH=<dir with @electric-sql/pglite and katex> node server/test/server_unit.js
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const {makeBackend} = require('./emu.js');
const H = require(path.join(ROOT, 'server/supabase/functions/_shared/handlers.js'));

let pass = 0, fail = 0;
const ok = (name, cond, info = '') => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' · ' + info : ''}`) };

(async () => {
  const be = await makeBackend({items: 2});
  const db = be.db, rpcE = be.rpc, G = be.G;
  ok('both migrations apply to PostgreSQL 17 unchanged', true);
  async function rpc(name, args, role = 'service_role'){
    if (role === 'service_role') return rpcE(name, args);
    throw new Error('use asUser for client roles');
  }
  async function asUser(uid, role, sql, params = []){
    await db.exec(`set role ${role}`); await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid || '']);
    try { return {rows: (await db.query(sql, params)).rows} } catch (e) { return {err: e.message} } finally { await db.exec('reset role') }
  }
  const items = (await db.query('select count(*)::int n from public.rated_items')).rows[0].n;
  const srcOf = async att => (await db.query(`select seq -> (k - 1) ->> 'src' s from public.rated_attempts where id = $1`, [att])).rows[0].s;

  // emulated Auth: users and sessions
  const sessions = new Map(); let n = 0;
  async function user(email, verified = true){
    const id = require('crypto').randomUUID();
    await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, $3)', [id, email, verified ? new Date().toISOString() : null]);
    const tok = 'tok-' + (++n); sessions.set(tok, id); return {id, tok, email};
  }
  const getUser = async jwt => { const id = sessions.get(jwt); if (!id) return null; const r = await db.query('select id, email, email_confirmed_at from auth.users where id = $1', [id]); return r.rows[0] || null };
  const deleteUser = async id => { await db.query('delete from auth.users where id = $1', [id]) };
  let rpcImpl = rpc;
  const S = H.make({rpc: (a, b) => rpcImpl(a, b), getUser, deleteUser, game: G, random: () => require('crypto').randomUUID(), adminKey: 'test-admin-key'});
  const req = (tok, body) => S.handle({headers: tok ? {authorization: 'Bearer ' + tok} : {}, body});

  ok('rated bank loaded from the game data (rows with a canonical hash, not quarantined)', items > 9000, items + ' rows');

  // ---------------------------------------------------------------- configuration drift
  const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const sv = /survival: \{lives: (\d+),/.exec(app);
  ok('(ported: surv-2) server survival lives equal the page\'s; timing comes from mp.js on both sides', sv && +sv[1] === H.SURV.lives && G.MP.SURVIVAL.lives === H.SURV.lives && /MPRules\.survivalDeadline/.test(app));
  ok('server daily allowance equals the page\'s (CONFIG.rated.perDay)', new RegExp(`rated: \\{perDay: ${H.RATED.perDay}\\b`).test(app));
  const shared = ['tcr.js', 'tcr3.js', 'rated.js', 'canon.js', 'eqv/eqv.js', 'glicko2.js'].filter(f => fs.readFileSync(path.join(ROOT, f), 'utf8') !== fs.readFileSync(path.join(ROOT, 'server/supabase/functions/_shared/game', path.basename(f)), 'utf8'));
  ok('the Edge Function bundles the same game modules as the page (tools/server/sync_shared.js)', !shared.length, shared.join(' '));

  // ---------------------------------------------------------------- database access rules (RLS + grants)
  const A = await user('alice@example.org'), B = await user('bob@example.org'), U = await user('unverified@example.org', false);
  ok('public status needs no session, and reports which rated modes the server runs', (await req(null, {op: 'status'})).body.caps.survival === true && (await req(null, {op: 'status'})).body.caps.ranked_timed === false);
  ok('no session: 401', (await req(null, {op: 'me'})).status === 401);
  ok('a forged or revoked session: 401', (await req('tok-forged', {op: 'rated_start'})).status === 401);
  ok('unverified email: rated start refused (403 not_verified)', (await req(U.tok, {op: 'rated_start'})).body.error === 'not_verified');
  ok('verified but no username yet: rated start refused (409 username_needed)', (await req(A.tok, {op: 'rated_start'})).body.error === 'username_needed');
  ok('username set', (await req(A.tok, {op: 'username', name: 'alice_1'})).body.username === 'alice_1');
  ok('usernames are unique ignoring case (409)', (await req(B.tok, {op: 'username', name: 'ALICE_1'})).body.error === 'username_taken');
  ok('invalid usernames are refused (400)', (await req(B.tok, {op: 'username', name: 'b<script>'})).body.error === 'bad_username');
  await req(B.tok, {op: 'username', name: 'bob'});
  ok('unverified users cannot take a username either', (await req(U.tok, {op: 'username', name: 'ghost'})).status === 403);

  const anonP = await asUser(null, 'anon', 'select * from public.public_profiles');
  ok('anyone can read usernames (public_profiles view); it holds no email column (ported, tcr-3)', anonP.rows && anonP.rows.length === 2 && !Object.keys(anonP.rows[0]).some(k => /mail/.test(k)), JSON.stringify(anonP.err || ''));
  ok('the profiles table itself (country, affiliation) is not readable by clients (tcr-3)', /permission denied/.test((await asUser(null, 'anon', 'select * from public.profiles')).err || '') && /permission denied/.test((await asUser(A.id, 'authenticated', 'select * from public.profiles')).err || ''));
  ok('no client can read auth.users (emails)', /permission denied/.test((await asUser(A.id, 'authenticated', 'select email from auth.users')).err || ''));
  ok('clients cannot read rated attempts (sequences are secret)', /permission denied/.test((await asUser(A.id, 'authenticated', 'select * from public.rated_attempts')).err || ''));
  ok('clients cannot read the rated bank', /permission denied/.test((await asUser(A.id, 'authenticated', 'select * from public.rated_items limit 1')).err || ''));
  ok('clients cannot write tcr-3 ratings', /permission denied/.test((await asUser(A.id, 'authenticated', `insert into public.ratings3 (user_id, state) values ('${A.id}', '{}')`)).err || ''));
  ok('clients cannot read matches, queues, integrity parameters or flags', (await Promise.all(['matches', 'match_queue', 'integrity_params', 'integrity_flags', 'checker_corrections', 'university_domains', 'item_params', 'match_players'].map(t => asUser(A.id, 'authenticated', `select * from public.${t}`)))).every(r => /permission denied/.test(r.err || '')));
  ok('clients cannot call tcr-3 functions directly (apply_rating3, settle, pair_or_enqueue)', /permission denied/.test((await asUser(A.id, 'authenticated', `select public.settle('${A.id}', '${A.id}', 0, 'skip', false, 0, 3)`)).err || '') && /permission denied/.test((await asUser(null, 'anon', `select public.queue_leave('${A.id}')`)).err || ''));
  ok('clients cannot write ratings', /permission denied/.test((await asUser(A.id, 'authenticated', `insert into public.ratings (user_id, tcr_state) values ('${A.id}', '{}')`)).err || ''));
  ok('clients cannot change their username around the server', /permission denied/.test((await asUser(A.id, 'authenticated', `update public.profiles set username = 'zzz' where id = '${A.id}'`)).err || ''));
  ok('clients cannot call rating functions directly (apply_rating)', /permission denied/.test((await asUser(A.id, 'authenticated', `select public.apply_rating('${A.id}', 'x', 'surv', 0, '{}', 1, 'provisional', null, null, null, '{}', null)`)).err || ''));
  ok('anon cannot start attempts directly', /permission denied/.test((await asUser(null, 'anon', `select public.start_attempt('${A.id}', '[]', 5, 120, '{}')`)).err || ''));

  // ---------------------------------------------------------------- rated survival, server-authoritative
  const st = await req(A.tok, {op: 'rated_start'});
  ok('rated start: an attempt is committed on the server, the sequence is not sent', st.status === 200 && /^[0-9a-f-]{36}$/.test(st.body.attempt) && !JSON.stringify(st.body).includes('src'), JSON.stringify(st.body));
  const att = st.body.attempt;
  ok('one live attempt at a time (409 attempt_running)', (await req(A.tok, {op: 'rated_start'})).body.error === 'attempt_running');
  ok('another user cannot see or play this attempt', (await req(B.tok, {op: 'rated_next', attempt: att})).body.error === 'no_attempt');
  const r0 = (await req(A.tok, {op: 'rated_next', attempt: att})).body;
  ok('first expression revealed as a server rendering with its time limit; its source and paper are not sent (ported, tcr-3)', r0.k === 0 && /katex/.test(r0.html || '') && !('src' in r0) && !('sid' in r0) && r0.limit_ms > 2500 && r0.again === false, `limit ${r0.limit_ms} ms`);
  r0.src = await srcOf(att);
  const r0b = (await req(A.tok, {op: 'rated_next', attempt: att})).body;
  ok('asking again returns the same expression and does not reset its clock', r0b.k === 0 && r0b.again === true && r0b.html === r0.html);
  const part = (await req(A.tok, {op: 'rated_answer', attempt: att, k: 0, src: r0.src.slice(0, Math.max(1, r0.src.length >> 1))})).body;
  ok('an unfinished answer sent while typing leaves the expression open (tcr-3)', part.settled === false, JSON.stringify(part));
  const wrong = (await req(A.tok, {op: 'rated_answer', attempt: att, k: 0, src: r0.src + 'x'})).body;
  ok('a wrong answer is rejected by the server and the expression stays open', wrong.settled === false && wrong.verdict !== 'accept', JSON.stringify(wrong));
  const right = (await req(A.tok, {op: 'rated_answer', attempt: att, k: 0, src: r0.src})).body;
  ok('the right answer, checked on the server with the same engine as the page, is solved', right.settled && right.kind === 'solved' && right.verdict === 'accept', JSON.stringify(right).slice(0, 200));
  ok('once settled, the server returns the expression\'s source and paper for the citation (tcr-3)', right.item && right.item.src === r0.src && /\d{4}\.\d{4,5}|\//.test(right.item.aid) && right.item.title && right.item.field, JSON.stringify(right.item).slice(0, 200));
  ok('replaying the same answer is refused (409 not_pending)', (await req(A.tok, {op: 'rated_answer', attempt: att, k: 0, src: r0.src})).body.error === 'not_pending');
  const r1 = (await req(A.tok, {op: 'rated_next', attempt: att})).body; r1.src = await srcOf(att);
  const early = (await req(A.tok, {op: 'rated_timeout', attempt: att, k: 1})).body;
  ok('a timeout claimed before the server\'s limit is not accepted', early.settled === false && early.early === true);
  await db.query(`update public.rated_attempts set shown_at = now() - interval '10 minutes' where id = $1`, [att]);
  const late = (await req(A.tok, {op: 'rated_answer', attempt: att, k: 1, src: r1.src})).body;
  ok('a right answer after the limit (server time) counts as a timeout', late.settled && late.kind === 'timeout' && late.miss === 1, JSON.stringify(late));
  const r2 = (await req(A.tok, {op: 'rated_next', attempt: att})).body;
  const sk = (await req(A.tok, {op: 'rated_skip', attempt: att, k: r2.k})).body;
  ok('a skip costs a life', sk.kind === 'skipped' && sk.miss === 2);
  const fin = (await req(A.tok, {op: 'rated_finish', attempt: att, end: 'abandoned'})).body;
  ok('leaving: the attempt ends as abandoned and the official TCR changes once, with an explanation (ported, tcr-3)', fin.result && fin.result.applied === true && fin.result.after.n === 1 && fin.result.explain && fin.result.explain.solved === 1 && fin.result.explain.failed >= 3, JSON.stringify(fin.result.explain));
  ok('abandoning counts the expression on screen and every unused life as missed (tcr-3)', (await db.query(`select detail from public.rating_events where source = $1`, ['surv:' + att])).rows[0].detail.padded >= 1);
  ok('finishing twice changes nothing (idempotent)', (await req(A.tok, {op: 'rated_finish', attempt: att})).body.result.already === true);
  const ev = (await db.query('select * from public.rating_events where user_id = $1', [A.id])).rows;
  ok('one audit event with before, after and versions', ev.length === 1 && ev[0].source === 'surv:' + att && ev[0].versions.server === H.VERSION && ev[0].after);
  const me = (await req(A.tok, {op: 'me'})).body;
  const r3 = (await db.query('select state, tcr from public.ratings3 where user_id = $1', [A.id])).rows[0];
  const ao = (await rpc('attempt_obs', {p_user: A.id, p_attempt: att}))[0];
  const replay = G.TCR3.apply(G.TCR3.fresh(), {id: att, at: r3.state.last, mode: 'surv', obs: S.obsOf(ao)}).st;
  ok('the stored tcr-3 rating replays exactly from the stored attempt (ported, tcr-3)', Math.abs(replay.mu[0] - r3.state.mu[0]) < 1e-12 && me.rating.tcr === Math.round(+r3.tcr), `TCR ${me.rating.tcr}`);
  ok('a user can read their own events but not another user\'s', (await asUser(A.id, 'authenticated', 'select * from public.rating_events')).rows.length === 1 && (await asUser(B.id, 'authenticated', 'select * from public.rating_events')).rows.length === 0);
  const A3 = {p_user: A.id, p_kind: 'surv', p_state: {}, p_sum: {tcr: 1, rd: 1, cons: 1, status: 'provisional', n: 1}, p_before: null, p_after: null, p_detail: null, p_versions: {}, p_attempt: null};
  ok('applying a tcr-3 event with a stale version is refused (atomic, no lost update) (ported, tcr-3)', await rpc('apply_rating3', {...A3, p_source: 'surv:x', p_expect: 0}).then(() => false, e => e.code === 'version_conflict'));
  ok('applying the same tcr-3 source twice is a no-op (replay protection) (ported, tcr-3)', (await rpc('apply_rating3', {...A3, p_source: 'surv:' + att, p_expect: 1})).applied === false);
  // the tcr-1 function stays in the schema (not called since tcr-3); its row was never written, so version 5 is the stale one here
  ok('legacy apply_rating (tcr-1, no longer called) still refuses a stale version (ported, tcr-3)', await rpc('apply_rating', {p_user: A.id, p_source: 'surv:x', p_kind: 'surv', p_expect: 5, p_state: {}, p_tcr: 1, p_status: 'provisional', p_before: null, p_after: null, p_detail: null, p_versions: {}, p_attempt: null}).then(() => false, e => e.code === 'version_conflict'));
  ok('applying the same source twice is a no-op (replay protection)', (await rpc('apply_rating', {p_user: A.id, p_source: 'surv:' + att, p_kind: 'surv', p_expect: 1, p_state: {}, p_tcr: 1, p_status: 'provisional', p_before: null, p_after: null, p_detail: null, p_versions: {}, p_attempt: null})).applied === false);

  // a full run to its end: three misses then the fourth ends it
  const st2 = (await req(A.tok, {op: 'rated_start'})).body.attempt;
  let last = null;
  for (let k = 0; k < 4; k++){ await req(A.tok, {op: 'rated_next', attempt: st2}); last = (await req(A.tok, {op: 'rated_skip', attempt: st2, k})).body }
  ok('the fourth miss ends the run on the server and rates it', last.over === true && last.result && last.result.applied === true);
  ok('after the end nothing more can be revealed', (await req(A.tok, {op: 'rated_next', attempt: st2})).body.error === 'attempt_over');

  // surv-2: one band, Endurance's timing without floor, versioned, extended before it runs out
  const sq = (await db.query('select seq, versions from public.rated_attempts where id = $1', [st2])).rows[0], [blo, bhi] = G.MP.SURVIVAL.bands[G.MP.SURVIVAL.ratedBand];
  ok('surv-2: every expression of a rated survival run is from the rated band (medium)', sq.seq.every(x => x.t >= blo - .5 && x.t <= bhi + .5), sq.seq.map(x => x.t).slice(0, 8).join(','));
  ok('surv-2: expression k gets the shared deadline of round k + 1 (mp.js survivalDeadline)', sq.seq.every((x, k) => x.lim === Math.round(G.MP.survivalDeadline(x.t, k + 1) * 1000)));
  ok('surv-2: deadlines shrink relative to each expression\'s calibrated time, below the old 1.35 floor by round 30', sq.seq.every((x, k) => k === 0 || x.lim / (x.t + G.MP.R0) < sq.seq[k - 1].lim / (sq.seq[k - 1].t + G.MP.R0)) && sq.seq[29].lim / 1000 / (sq.seq[29].t + G.MP.R0) < .5);
  ok('surv-2: the attempt records its timing rules (versions.limits)', sq.versions.limits === 'surv-2');
  const st5 = (await req(A.tok, {op: 'rated_start'})).body.attempt;
  await db.query(`update public.rated_attempts set seq = (select jsonb_agg(x order by i) from jsonb_array_elements(seq) with ordinality s(x, i) where i <= 6) where id = $1`, [st5]);
  await req(A.tok, {op: 'rated_next', attempt: st5}); const ex = (await req(A.tok, {op: 'rated_skip', attempt: st5, k: 0})).body;
  const sq5 = (await db.query('select seq from public.rated_attempts where id = $1', [st5])).rows[0].seq;
  ok('surv-2: no round cap: a run near the end of its sequence is extended on the server after the expression settles', ex.settled && !ex.over && sq5.length === 6 + H.SURV.chunk, sq5.length);
  ok('surv-2: appended expressions continue the round count and never repeat one of the run', sq5.slice(6).every((x, i) => x.lim === Math.round(G.MP.survivalDeadline(x.t, 7 + i) * 1000)) && new Set(sq5.map(x => x.sid)).size === sq5.length);
  ok('surv-2: extension is service-only', /permission denied/.test((await asUser(A.id, 'authenticated', `select public.extend_attempt_seq('${A.id}', '${st5}', '[]')`)).err || ''));
  await req(A.tok, {op: 'rated_finish', attempt: st5, end: 'abandoned'});
  await db.query(`insert into public.rated_attempts (user_id, state, seq, versions, mode, k, miss, created_at) values ($1, 'completed', '[]', '{"limits": "surv-std-1"}', 'surv', 60, 4, now() - interval '2 days')`, [A.id]);
  const rec = (await req(A.tok, {op: 'me'})).body.records;
  ok('surv-2: records under the earlier rules are kept apart (best_surv_v1), never mixed into the surv-2 best', rec.best_surv_v1 === 56 && rec.best_surv !== 56 && rec.surv_rules === 'surv-2', JSON.stringify({b: rec.best_surv, v1: rec.best_surv_v1}));

  // stale: the page closed mid-run -> the next start finalizes it as abandoned first
  const st3 = (await req(A.tok, {op: 'rated_start'})).body.attempt;
  await req(A.tok, {op: 'rated_next', attempt: st3});
  await db.query(`update public.rated_attempts set last_seen = now() - interval '1 hour' where id = $1`, [st3]);
  const st4 = await req(A.tok, {op: 'rated_start'});
  const s3 = (await db.query('select state, rated, end_reason from public.rated_attempts where id = $1', [st3])).rows[0];
  ok('a run abandoned by closing the page is finalized (abandoned, rated) before the next one starts', st4.status === 200 && s3.state === 'abandoned' && s3.rated, JSON.stringify(s3) + ' ' + JSON.stringify(st4));
  await req(A.tok, {op: 'rated_finish', attempt: st4.body.attempt, end: 'abandoned'});
  await req(A.tok, {op: 'rated_start'}).then(r => req(A.tok, {op: 'rated_finish', attempt: r.body.attempt, end: 'abandoned'}));
  for (let i = 0; i < H.RATED.perDay; i++){ const r = await req(A.tok, {op: 'rated_start'}); if (r.status !== 200) break; await req(A.tok, {op: 'rated_finish', attempt: r.body.attempt, end: 'abandoned'}) }
  const nToday = (await db.query(`select count(*)::int n from public.rated_attempts where user_id = $1 and mode = 'surv' and created_at > now() - interval '1 day'`, [A.id])).rows[0].n;
  ok(`(ported: surv-2) daily allowance enforced on the server (429 daily_limit after ${H.RATED.perDay})`, nToday === H.RATED.perDay && (await req(A.tok, {op: 'rated_start'})).body.error === 'daily_limit', nToday);
  const seqs = (await db.query('select seq from public.rated_attempts where user_id = $1 order by created_at', [A.id])).rows.map(r => r.seq.map(x => x.sid));
  ok('no expression repeats across a player\'s rated attempts', new Set(seqs.flat()).size === seqs.flat().length, `${seqs.length} attempts`);
  const voided = (await db.query(`select kind from public.rating_events where user_id = $1 order by id`, [A.id])).rows.map(r => r.kind);
  ok('an attempt left before its first expression is recorded and changes no rating (void)', voided.includes('void'), voided.join(','));

  // ---------------------------------------------------------------- tcr-3: ranked set
  const C = await user('carol@uni.example.edu'), D = await user('dave@example.org'), E = await user('erin@example.org');
  for (const [u, n] of [[C, 'carol'], [D, 'dave'], [E, 'erin']]) await req(u.tok, {op: 'username', name: n});
  const ts = (await req(C.tok, {op: 'rated_start', mode: 'timed', cid: 'cid-press-0001', reveal: true})).body;
  ok('ranked set: 20 expressions, no lives, its own daily allowance', ts.mode === 'timed' && ts.n === 20 && ts.lives === null && ts.left === 4, JSON.stringify(ts));
  // fast-start: a start whose answer was lost is asked again with the same id and resumes; a different press is refused
  const tsR = (await req(C.tok, {op: 'rated_start', mode: 'timed', cid: 'cid-press-0001', reveal: true}));
  ok('(fast-start) the same start asked again resumes the same attempt, same first expression, clock not reset, no extra attempt used', tsR.status === 200 && tsR.body.attempt === ts.attempt && tsR.body.resumed === true && tsR.body.left === 4 && tsR.body.first && tsR.body.first.k === ts.first.k && tsR.body.first.html === ts.first.html && tsR.body.first.again === true, JSON.stringify(tsR.body).slice(0, 300));
  ok('(fast-start) another press while it runs is still refused (409 attempt_running)', (await req(C.tok, {op: 'rated_start', mode: 'timed', cid: 'cid-press-0002'})).body.error === 'attempt_running');
  ok('(fast-start) a survival start with that id does not take over the ranked set', (await req(C.tok, {op: 'rated_start', mode: 'surv', cid: 'cid-press-0001'})).body.error === 'attempt_running');
  const cand = (await db.query(`select * from public.rated_candidates(array[20, 60], 3, 30, array[]::text[])`)).rows;
  ok('(fast-start) candidates: distinct, inside the bands, drawn at random', cand.length >= 30 && new Set(cand.map(r => r.sid)).size === cand.length && cand.every(r => Math.abs(r.d - 20) <= 3 || Math.abs(r.d - 60) <= 3)
    && (await db.query(`select * from public.rated_candidates(array[20], 3, 30, array[]::text[])`)).rows.map(r => r.sid).join() !== (await db.query(`select * from public.rated_candidates(array[20], 3, 30, array[]::text[])`)).rows.map(r => r.sid).join(), cand.length);
  let tl = null, tsMiss = 0;
  for (let k = 0; k < 20; k++){
    const it = (await req(C.tok, {op: 'rated_next', attempt: ts.attempt})).body;
    if (k % 2 === 0) tl = (await req(C.tok, {op: 'rated_answer', attempt: ts.attempt, k, src: await srcOf(ts.attempt)})).body;
    else { tl = (await req(C.tok, {op: 'rated_skip', attempt: ts.attempt, k})).body; tsMiss++ }
    if (k === 6) ok('ranked set: seven expressions in with three misses, the set is still running (no lives)', !tl.over && tl.miss === 3, JSON.stringify(tl).slice(0, 120));
  }
  ok('ranked set: ends after the 20th expression and is rated once, as mode timed', tl.over === true && tl.result && tl.result.applied && tl.result.mode === 'timed', JSON.stringify(tl.result && tl.result.explain));
  ok('ranked set: 10 solved and 10 missed in the explanation', tl.result.explain.solved === 10 && tl.result.explain.failed === 10);
  const cMe = (await req(C.tok, {op: 'me'})).body;
  ok('me: rating summary with TCR, RD, conservative rating, status, fields, modes and next rank', cMe.rating && cMe.rating.tcr > 0 && cMe.rating.rd > 0 && cMe.rating.cons === cMe.rating.tcr - 2 * cMe.rating.rd || Math.abs(cMe.rating.cons - (cMe.rating.tcr - 2 * cMe.rating.rd)) <= 1, JSON.stringify(cMe.rating).slice(0, 160));
  ok('me: field evidence adds up to the expressions played', cMe.rating.fields.reduce((a, f) => a + f.n, 0) === 20 && cMe.rating.modes.timed && cMe.rating.modes.timed.n === 1 && !cMe.rating.modes.surv);
  ok('me: one rated event is provisional (never established from one set)', cMe.rating.status === 'provisional' && cMe.rating.rank === 'finite' && cMe.rating.next && cMe.rating.next.missing.length);
  ok('me: per-mode counts for today and records', cMe.today.timed === 1 && cMe.perDay.timed === H.TIMED.perDay && cMe.records.best_timed === 10);

  // void: an ambiguous answer is left out only when submitted (Enter), and at most twice per attempt
  const vs = (await req(D.tok, {op: 'rated_start', mode: 'timed'})).body.attempt;
  for (let k = 0; k < 3; k++){ await req(D.tok, {op: 'rated_next', attempt: vs}); const v = await rpc('settle', {p_user: D.id, p_attempt: vs, p_k: k, p_claim: 'void', p_ok: false, p_grace_ms: 1500, p_lives: 9999});
    if (k < 2) ok(`void ${k + 1}: the expression is left out and costs no miss`, v.settled && v.kind === 'void' && v.miss === 0);
    else ok('a third void in one attempt is refused: the expression stays open', v.settled === false && v.void_cap === true, JSON.stringify(v)) }
  await req(D.tok, {op: 'rated_finish', attempt: vs, end: 'abandoned'});
  const dEv = (await db.query(`select detail from public.rating_events where source = $1`, ['timed:' + vs])).rows[0].detail;
  ok('abandoning a ranked set counts every unplayed expression as missed (no selective abandonment)', dEv.padded === 18 && dEv.items === 0, JSON.stringify(dEv).slice(0, 120));
  const dS = (await req(D.tok, {op: 'rated_start', mode: 'timed'})).body.attempt;
  await req(D.tok, {op: 'rated_finish', attempt: dS, end: 'abandoned'});
  ok('a set left before its first expression is void: no rating change', (await db.query(`select kind from public.rating_events where source = $1`, ['timed:' + dS])).rows[0].kind === 'void');

  // fast-start: a start whose answer never reached the page (nothing heard after it) must not cost rating
  const dL = (await req(D.tok, {op: 'rated_start', mode: 'timed', reveal: true})).body.attempt;
  await db.query(`update public.rated_attempts set last_seen = now() - interval '1 hour' where id = $1`, [dL]);
  const tcr0 = (await req(D.tok, {op: 'me'})).body.rating.tcr;
  const dL2 = (await req(D.tok, {op: 'rated_start', mode: 'timed'})).body;
  ok('(fast-start) a start the page never answered to is void: no rating change, but it uses one of the day\'s attempts', (await db.query(`select kind from public.rating_events where source = $1`, ['timed:' + dL])).rows[0].kind === 'void' && (await req(D.tok, {op: 'me'})).body.rating.tcr === tcr0 && dL2.left === 1, JSON.stringify(dL2).slice(0, 160));
  await req(D.tok, {op: 'rated_finish', attempt: dL2.attempt, end: 'abandoned'});

  // ---------------------------------------------------------------- tcr-3: ranked duels
  await db.query(`delete from public.ratings3 where user_id = any($1::uuid[])`, [[D.id, E.id]]);   // equal ratings for pairing
  const q1 = (await req(D.tok, {op: 'mm_join'})).body;
  ok('matchmaking: the first player waits in the queue', q1.queued === true);
  const q2 = (await req(E.tok, {op: 'mm_join'})).body;
  ok('matchmaking: a second player of similar rating is paired into one match', !!q2.match);
  const q1b = (await req(D.tok, {op: 'mm_join'})).body;
  ok('the waiting player finds the same match when polling', q1b.match === q2.match);
  const mid = q2.match, jD = (await req(D.tok, {op: 'match_join', match: mid})).body, jE = (await req(E.tok, {op: 'match_join', match: mid})).body;
  ok('both players join; the match view lists them with no rating exposed beyond rounded TCR', jD.attempt && jE.attempt && jD.view.players.length === 2 && jD.view.n === H.MATCH.n);
  ok('a third player cannot join a duel', ['no_match', 'match_full'].includes((await req(C.tok, {op: 'match_join', match: mid})).body.error));
  ok('nothing is revealed before the server\'s start time (425 not_started)', (await req(D.tok, {op: 'rated_next', attempt: jD.attempt})).status === 425);
  const seqD = (await db.query(`select seq from public.rated_attempts where id = $1`, [jD.attempt])).rows[0].seq, seqE = (await db.query(`select seq from public.rated_attempts where id = $1`, [jE.attempt])).rows[0].seq;
  ok('both players get the identical sequence', JSON.stringify(seqD.map(x => x.sid)) === JSON.stringify(seqE.map(x => x.sid)));
  await db.query(`update public.matches set start_at = now() - interval '1 second' where id = $1`, [mid]);
  for (let k = 0; k < H.MATCH.n; k++){
    await req(D.tok, {op: 'rated_next', attempt: jD.attempt}); await req(D.tok, {op: 'rated_answer', attempt: jD.attempt, k, src: await srcOf(jD.attempt)});
  }
  // E throws the match: plays two, then leaves
  for (let k = 0; k < 2; k++){ await req(E.tok, {op: 'rated_next', attempt: jE.attempt}); await req(E.tok, {op: 'rated_answer', attempt: jE.attempt, k, src: await srcOf(jE.attempt)}) }
  await req(E.tok, {op: 'rated_finish', attempt: jE.attempt, end: 'abandoned'});
  const mv = (await req(D.tok, {op: 'match_view', match: mid})).body;
  ok('the match finishes with places: the full solver first, the leaver second', mv.state === 'done' && mv.players[0].username === 'dave' && mv.players[0].place === 1 && mv.players[1].place === 2, JSON.stringify(mv.players.map(p => [p.username, p.place, p.solved])));
  const mevD = (await db.query(`select detail from public.rating_events where source = $1`, ['match:' + jD.attempt])).rows[0].detail;
  ok('a duel rates each player on their own expressions only: a thrown match gives the opponent nothing extra', mevD.items === H.MATCH.n && mevD.padded === 0 && mevD.explain.solved === H.MATCH.n);
  const mevE = (await db.query(`select detail from public.rating_events where source = $1`, ['match:' + jE.attempt])).rows[0].detail;
  ok('the leaver\'s unplayed expressions count as missed', mevE.items === 2 && mevE.padded === H.MATCH.n - 2);
  ok('match history and records', (await req(D.tok, {op: 'matches'})).body.matches[0].place === 1 && (await req(D.tok, {op: 'me'})).body.records.wins === 1);
  const rm1 = (await req(D.tok, {op: 'rematch', match: mid})).body, rm2 = (await req(E.tok, {op: 'rematch', match: mid})).body;
  ok('rematch: the first request waits; the second creates a new match for the same two players', rm1.waiting === true && !!rm2.match && rm2.match !== mid, JSON.stringify([rm1, rm2]));
  // repeated opponents: after the per-week cap the same two players are no longer paired
  for (let i = 0; i < 2; i++){ const a = (await req(D.tok, {op: 'mm_join'})).body; const b = (await req(E.tok, {op: 'mm_join'})).body; if (b.match) await db.query(`update public.matches set state = 'done' where id = $1`, [b.match]) }
  const capQ = (await req(D.tok, {op: 'mm_join'})).body, capQ2 = (await req(E.tok, {op: 'mm_join'})).body;
  ok('repeated-opponent cap: the same pair is not matched again within the week', capQ.queued === true && capQ2.queued === true, JSON.stringify([capQ, capQ2]));
  await req(D.tok, {op: 'mm_leave'}); await req(E.tok, {op: 'mm_leave'});

  // ---------------------------------------------------------------- tcr-3: tournaments
  const tn = (await req(C.tok, {op: 'tournaments'})).body.tournaments;
  ok('tournaments are scheduled ahead by the server (Wednesday and Saturday slots)', tn.length >= 2 && tn.every(t => t.n === H.TOURN.n && t.state === 'scheduled'), tn.map(t => t.title + ' ' + t.start_at).join(', '));
  const tid = tn[0].id, tj = (await req(C.tok, {op: 'match_join', match: tid})).body, tj2 = (await req(D.tok, {op: 'match_join', match: tid})).body;
  ok('players join a tournament before it starts; it is not revealed early', tj.attempt && tj2.attempt && (await req(C.tok, {op: 'rated_next', attempt: tj.attempt})).status === 425);
  await db.query(`update public.matches set join_until = now() - interval '1 second', start_at = now() - interval '2 seconds' where id = $1`, [tid]);
  ok('joining after the join window closes is refused', (await req(E.tok, {op: 'match_join', match: tid})).status >= 400);

  // ---------------------------------------------------------------- tcr-3: friends, privacy, affiliation, leaderboards
  ok('friend request to an unknown name: 404', (await req(C.tok, {op: 'friend_add', name: 'nobody_here'})).body.error === 'no_user');
  const f1 = (await req(C.tok, {op: 'friend_add', name: 'dave'})).body, f2 = (await req(D.tok, {op: 'friend_add', name: 'carol'})).body;
  ok('friend request, then the other side accepts', f1.state === 'pending' && f2.state === 'accepted');
  ok('each player sees only their own friend rows', (await asUser(E.id, 'authenticated', 'select * from public.friends')).rows.length === 0 && (await asUser(C.id, 'authenticated', 'select * from public.friends')).rows.length === 1);
  ok('bad country codes are refused', (await req(C.tok, {op: 'profile_set', country: 'Canada'})).body.error === 'bad_country');
  await req(C.tok, {op: 'profile_set', country: 'ca'});
  await db.query(`insert into public.university_domains (domain, name, country) values ('example.edu', 'Example University', 'US')`);
  const av = (await req(C.tok, {op: 'aff_verify'})).body, avD = (await req(D.tok, {op: 'aff_verify'})).body;
  ok('affiliation is verified from the sign-in address\'s domain (subdomains included); other domains are not', av.verified === true && av.affiliation === 'Example University' && avD.verified === false);
  const pubC = (await asUser(null, 'anon', `select * from public.public_profiles where username = 'carol'`)).rows[0];
  ok('the public profile shows country and verified university, never the email', pubC.country === 'CA' && pubC.affiliation === 'Example University' && !JSON.stringify(pubC).includes('@'));
  await req(C.tok, {op: 'profile_set', show_affiliation: false});
  ok('hiding the university removes it from the public profile', (await asUser(null, 'anon', `select * from public.public_profiles where username = 'carol'`)).rows[0].affiliation == null);
  // make carol established for the global board (direct state: the board reads stored ratings)
  await db.query(`update public.ratings3 set status = 'established', tcr = 1600, rd = 70 where user_id = $1`, [C.id]);
  const lbG = (await req(C.tok, {op: 'leaderboard', scope: 'global'})).body;
  ok('global board: established ratings only, the player\'s own place', lbG.rows.length >= 1 && lbG.rows.every(r => r.status === 'established') && lbG.me && lbG.me.pos >= 1 && lbG.provisional >= 1, JSON.stringify(lbG).slice(0, 160));
  ok('country board uses the player\'s country', (await req(C.tok, {op: 'leaderboard', scope: 'country'})).body.value === 'CA');
  ok('friends board lists the player and their accepted friends', (await req(C.tok, {op: 'leaderboard', scope: 'friends'})).body.rows.map(r => r.username).sort().join() === 'carol,dave');
  const dT = Math.round(+(await db.query('select tcr from public.ratings3 where user_id = $1', [D.id])).rows[0].tcr), nb = (await req(D.tok, {op: 'leaderboard', scope: 'nearby'})).body.rows;
  ok('nearby board: players within 150 points, provisional included', nb.some(r => r.me) && nb.every(r => Math.abs(r.tcr - dT) <= 150) && nb.some(r => r.status === 'provisional'), JSON.stringify(nb.map(r => [r.username, r.tcr])));
  // ux-2: anonymous global boards and username search for friends
  const anonB = await req(null, {op: 'leaderboard', scope: 'friends'});
  ok('signed out: the global board is readable (other scopes fall back to global), with no "me"', anonB.status === 200 && anonB.body.scope === 'global' && anonB.body.rows.some(r => r.username === 'carol') && anonB.body.me == null, JSON.stringify(anonB.body).slice(0, 160));
  ok('signed out: a discipline board is readable too', (await req(null, {op: 'leaderboard', disc: 'speed'})).status === 200);
  const us = (await req(D.tok, {op: 'user_search', q: 'CA'})).body.users || [];
  ok('username search: prefix, case-insensitive, with friend state', us.length === 1 && us[0].username === 'carol' && us[0].friend === 'accepted', JSON.stringify(us));
  ok('username search: needs 2 characters, never lists yourself, treats % and _ literally', ((await req(D.tok, {op: 'user_search', q: 'c'})).body.users || []).length === 0
    && !((await req(D.tok, {op: 'user_search', q: 'da'})).body.users || []).some(u => u.username === 'dave') && ((await req(D.tok, {op: 'user_search', q: '%a'})).body.users || []).length === 0);
  ok('username search needs a signed-in player', (await req(null, {op: 'user_search', q: 'ca'})).status === 401);
  await req(C.tok, {op: 'settings', public: false});
  ok('a private profile is not found by search', ((await req(D.tok, {op: 'user_search', q: 'car'})).body.users || []).length === 0);
  ok('a private profile disappears from every board', !(await req(D.tok, {op: 'leaderboard', scope: 'global'})).body.rows.some(r => r.username === 'carol'));
  await db.query(`update public.ratings3 set last_at = now() - interval '90 days' where user_id = $1`, [C.id]); await req(C.tok, {op: 'settings', public: true});
  ok('an inactive player (60 days) is not on the global board', !(await req(D.tok, {op: 'leaderboard', scope: 'global'})).body.rows.some(r => r.username === 'carol'));

  // ---------------------------------------------------------------- tcr-3: integrity, recompute, migration
  await db.query(`insert into public.integrity_params (key, value) values ('maxCps', '1'::jsonb), ('minKeys', '3'::jsonb)`);   // test values only; real values live only in the deployed database
  const ia = (await req(E.tok, {op: 'rated_start', mode: 'timed'})).body.attempt; await req(E.tok, {op: 'rated_next', attempt: ia});
  await req(E.tok, {op: 'rated_answer', attempt: ia, k: 0, src: await srcOf(ia), ks: {n: 50, span: 1000, first: 300, cv: .5, paste: true}});
  const fl = (await db.query(`select kind from public.integrity_flags where user_id = $1`, [E.id])).rows.map(r => r.kind);
  ok('implausible typing telemetry is flagged for review (not auto-punished)', fl.includes('speed') && fl.includes('paste'), fl.join(','));
  const handlersSrc = fs.readFileSync(path.join(ROOT, 'server/supabase/functions/_shared/handlers.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'server/supabase/migrations/20261218100000_tcr3.sql'), 'utf8');
  ok('no integrity threshold values are in the repository (only their names)', !/maxCps['"]?\s*[:,=]\s*\d|insert into public\.integrity_params/.test(handlersSrc));
  ok('operator recompute needs the admin key', (await req(D.tok, {op: 'admin_recompute', user: D.id})).status === 403);
  const F = await user('frank@example.org'); await req(F.tok, {op: 'username', name: 'frank'});
  for (let j = 0; j < 2; j++){ const fa = (await req(F.tok, {op: 'rated_start', mode: j ? 'surv' : 'timed'})).body.attempt;
    for (let k = 0; k < 6; k++){ await req(F.tok, {op: 'rated_next', attempt: fa}); if (k % 3) await req(F.tok, {op: 'rated_answer', attempt: fa, k, src: await srcOf(fa)}); else await req(F.tok, {op: 'rated_skip', attempt: fa, k}) }
    await req(F.tok, {op: 'rated_finish', attempt: fa, end: 'abandoned'}) }
  const before = (await db.query('select tcr, rd from public.ratings3 where user_id = $1', [F.id])).rows[0];
  const rc = await S.handle({headers: {'x-admin-key': 'test-admin-key'}, body: {op: 'admin_recompute', user: F.id, why: 'test'}});
  ok('recompute from stored attempts reproduces the stored rating (auditable)', rc.status === 200 && Math.abs(rc.body.rating.tcr - +before.tcr) <= 1 && Math.abs(rc.body.rating.rd - +before.rd) <= 1, `${(+before.tcr).toFixed(1)} vs ${rc.body.rating.tcr}`);
  await db.query(`insert into public.checker_corrections (attempt_id, k, decision, ms, note) values ($1, 1, 'solved', 4000, 'test correction')`, [jE.attempt]);
  const eB = (await db.query('select tcr from public.ratings3 where user_id = $1', [E.id])).rows[0].tcr;
  const rcE = await S.handle({headers: {'x-admin-key': 'test-admin-key'}, body: {op: 'admin_recompute', user: E.id, why: 'confirmed checker correction'}});
  ok('a confirmed checker correction changes the rating on recompute', rcE.status === 200 && Math.round(+eB) !== rcE.body.rating.tcr, `${Math.round(+eB)} -> ${rcE.body.rating.tcr}`);
  ok('a recompute is logged as a rating event with its reason', (await db.query(`select detail from public.rating_events where user_id = $1 and kind = 'recompute'`, [E.id])).rows.some(r => r.detail.why === 'confirmed checker correction'));

  // ---------------------------------------------------------------- fail closed
  rpcImpl = async () => { throw new Error('connection refused') };
  ok('database down: rated start answers 503 (the page closes rated play)', (await req(B.tok, {op: 'rated_start'})).status === 503);
  rpcImpl = rpc;
  ok('auth service down: 503, never a silent unrated attempt', await H.make({rpc, getUser: async () => { throw new Error('down') }, deleteUser, game: G}).handle({headers: {authorization: 'Bearer ' + B.tok}, body: {op: 'rated_start'}}).then(r => r.status === 503));

  // ---------------------------------------------------------------- rate limits
  let lim = 0; for (let i = 0; i < 7; i++) if ((await req(B.tok, {op: 'export'})).status === 429) lim++;
  ok('rate limited per user (export: 5 per hour)', lim === 2);

  // ---------------------------------------------------------------- learning sync (optional)
  ok('learning sync is off until the user turns it on', (await req(B.tok, {op: 'learn_put', doc: {sk: {}}, expect: 0})).body.error === 'sync_off');
  await req(B.tok, {op: 'settings', sync: true});
  const v1 = (await req(B.tok, {op: 'learn_put', doc: {sk: {'c:frac': {L: .5}}}, expect: 0})).body.version;
  ok('learning progress saved and read back', v1 === 1 && (await req(B.tok, {op: 'learn_get'})).body.doc.sk['c:frac'].L === .5);
  ok('a stale write from another device is refused (409), not silently merged', (await req(B.tok, {op: 'learn_put', doc: {sk: {}}, expect: 0})).body.error === 'version_conflict');

  // ---------------------------------------------------------------- export and deletion
  sessions.set('tok-a2', A.id);
  const exp = (await req('tok-a2', {op: 'export'})).body;
  ok('personal data export holds the profile, rating, events and attempts', exp.data.profile.username === 'alice_1' && exp.data.rating_events.length >= 3 && exp.data.rated_attempts.length >= 5);
  ok('the export holds no rated sequences (other players\' future problems)', !JSON.stringify(exp).includes('"seq"'));
  ok('deletion needs the username typed as confirmation', (await req(A.tok, {op: 'delete', confirm: 'nope'})).body.error === 'confirm_username');
  const del = (await req(A.tok, {op: 'delete', confirm: 'alice_1'})).body;
  const left = await Promise.all(['profiles where id', 'ratings where user_id', 'ratings3 where user_id', 'rating_events where user_id', 'rated_attempts where user_id', 'account_settings where user_id', 'match_players where user_id'].map(t => db.query(`select count(*)::int as n from public.${t} = $1`, [A.id]).then(r => r.rows[0].n)));
  ok('account deletion removes every row about the user', del.deleted && left.every(x => x === 0), left.join(','));
  ok('a deleted user\'s session no longer works', (await req(A.tok, {op: 'me'})).status === 401);

  // ---------------------------------------------------------------- fast-1: no checking time on the clock, instant confirmation
  {
    const Z = await user('fast@example.com'); await req(Z.tok, {op: 'username', name: 'fastone'});
    const st = (await req(Z.tok, {op: 'rated_start', reveal: true})).body;
    const f = st.first || {};
    ok('fast-1: rated_start with reveal returns the first expression (html, limit, salt, hash; no source)', f.k === 0 && !!f.html && f.limit_ms > 0 && typeof f.salt === 'string' && f.salt.length >= 8 && !!f.hc && !('src' in f) && !('sid' in f), JSON.stringify(Object.keys(f)));
    const src0 = await srcOf(st.attempt), c0 = G.TexCanon.canon(src0, G.katex);
    ok('fast-1: the hash is the salted canonical hash of the expression (the page can confirm a right answer at once)', c0.ok && G.TexCanon.hashOf(f.salt + c0.key) === f.hc);
    // checking time does not count: the settle step is held back 1.5 s, the answer is timed at receipt
    rpcImpl = async (n, a) => { if (n === 'settle') await new Promise(r => setTimeout(r, 1500)); return rpc(n, a) };
    const t0 = Date.now();
    const r0 = (await req(Z.tok, {op: 'rated_answer', attempt: st.attempt, k: 0, src: src0, final: true, next: true})).body;
    const wall = Date.now() - t0; rpcImpl = rpc;
    ok('fast-1: an answer is timed when it reached the server, not after checking (1.5 s settle delay not counted)', r0.kind === 'solved' && wall >= 1500 && r0.ms < wall - 1200, `ms ${r0.ms} wall ${wall}`);
    ok('fast-1: the answer that settles an expression brings the next one (k 1, html, hash)', r0.next && r0.next.k === 1 && !!r0.next.html && !!r0.next.hc && !('src' in r0.next));
    const sk = (await req(Z.tok, {op: 'rated_skip', attempt: st.attempt, k: 1, next: true})).body;
    ok('fast-1: a skip also brings the next one', sk.settled && sk.next && sk.next.k === 2);
    const nx = (await req(Z.tok, {op: 'rated_next', attempt: st.attempt})).body;
    ok('fast-1: rated_next shows the already revealed expression again (same k, clock not restarted)', nx.k === 2 && nx.again === true && nx.hc === sk.next.hc);
    // the session cache never lets a start or an account operation through for a deleted user
    await req(Z.tok, {op: 'rated_finish', attempt: st.attempt, end: 'abandoned'});
    await req(Z.tok, {op: 'rated_next', attempt: st.attempt}); await req(Z.tok, {op: 'delete', confirm: 'fastone'});
    const after = await req(Z.tok, {op: 'rated_next', attempt: st.attempt});
    ok('fast-1: after deleting the account, the cached session no longer works', after.status === 401, after.status + ' ' + JSON.stringify(after.body));
  }
  console.log(`server_unit (local emulation: real Postgres, emulated Auth): ${pass}/${pass + fail} pass`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
