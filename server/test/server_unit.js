// Backend tests (acct-1). LOCAL EMULATION: the database is a real PostgreSQL 17 (PGlite, in process) running the
// repository's migration unchanged; Supabase Auth is EMULATED (users are rows in a stub auth.users table and a
// session token is looked up in a map), and the Edge Function's handlers run in Node instead of Deno. These tests
// say nothing about a deployed Supabase project: rerun the live checks in server/README.md after deploying.
// Run: NODE_PATH=<dir with @electric-sql/pglite and katex> node server/test/server_unit.js
const path = require('path'), fs = require('fs'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const {PGlite} = require('@electric-sql/pglite');
const katex = require(path.join(ROOT, 'kx', 'katex.min.js'));
const G = {TCR: require(path.join(ROOT, 'tcr.js')), Rated: require(path.join(ROOT, 'rated.js')), TexCanon: require(path.join(ROOT, 'canon.js')), Eqv: require(path.join(ROOT, 'eqv', 'eqv.js')), katex};
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manifest.json'))); G.verified = new Set(man.eqv.verified);
const H = require(path.join(ROOT, 'server/supabase/functions/_shared/handlers.js'));
const {rows: itemRows} = require(path.join(ROOT, 'tools/server/load_items.js'));

let pass = 0, fail = 0;
const ok = (name, cond, info = '') => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' · ' + info : ''}`) };

const AUTH_STUB = `
create schema auth;
create table auth.users (id uuid primary key, email text unique not null, email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;`;
const JSONB = /^p_(seq|state|before|after|detail|versions|doc)$/, INTA = /^p_targets$/, TEXTA = /^p_exclude$/;
const SETOF = new Set(['rated_candidates', 'stale_attempts']);

(async () => {
  const db = new PGlite();
  await db.exec(AUTH_STUB);
  await db.exec(fs.readFileSync(path.join(ROOT, 'server/supabase/migrations/20261218000000_accounts_rated.sql'), 'utf8'));
  ok('the migration applies to PostgreSQL 17 unchanged', true);
  const pgArr = a => '{' + a.map(x => '"' + String(x).replace(/"/g, '') + '"').join(',') + '}';
  async function rpc(name, args, role = 'service_role'){
    const ks = Object.keys(args), vals = ks.map(k => JSONB.test(k) ? JSON.stringify(args[k]) : INTA.test(k) || TEXTA.test(k) ? pgArr(args[k]) : args[k]);
    const sig = ks.map((k, i) => `${k} => $${i + 1}${JSONB.test(k) ? '::jsonb' : INTA.test(k) ? '::integer[]' : TEXTA.test(k) ? '::text[]' : ''}`).join(', ');
    await db.exec(`set role ${role}`);
    try {
      const r = SETOF.has(name) ? await db.query(`select * from public.${name}(${sig})`, vals) : await db.query(`select public.${name}(${sig}) as r`, vals);
      return SETOF.has(name) ? (name === 'stale_attempts' ? r.rows.map(x => x.stale_attempts) : r.rows) : r.rows[0].r;
    } catch (e) { throw Object.assign(new Error(e.message), {code: e.message}) }
    finally { await db.exec('reset role') }
  }
  async function asUser(uid, role, sql, params = []){
    await db.exec(`set role ${role}`); await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid || '']);
    try { return {rows: (await db.query(sql, params)).rows} } catch (e) { return {err: e.message} } finally { await db.exec('reset role') }
  }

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
  const S = H.make({rpc: (a, b) => rpcImpl(a, b), getUser, deleteUser, game: G, random: () => require('crypto').randomUUID()});
  const req = (tok, body) => S.handle({headers: tok ? {authorization: 'Bearer ' + tok} : {}, body});

  // load two shards of the real bank
  const items = itemRows(2);
  for (let i = 0; i < items.length; i += 500){
    const ch = items.slice(i, i + 500), vals = [], ph = [];
    ch.forEach((r, j) => { ph.push(`($${j * 6 + 1}, $${j * 6 + 2}, $${j * 6 + 3}, $${j * 6 + 4}, $${j * 6 + 5}, $${j * 6 + 6})`); vals.push(r.sid, r.src, r.t, r.d, r.h, r.st) });
    await db.query(`insert into public.rated_items (sid, src, t, d, h, st) values ${ph.join(',')}`, vals);
  }
  ok('rated bank loaded from the game data (rows with a canonical hash, not quarantined)', items.length > 9000, items.length + ' rows');

  // ---------------------------------------------------------------- configuration drift
  const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const sv = /survival: \{lives: (\d+), d0: (\d+), dStep: (\d+), dMax: (\d+), band: (\d+), read: ([\d.]+), allow0: ([\d.]+), allowStep: ([\d.]+), allowMin: ([\d.]+)/.exec(app);
  ok('server survival limits equal the page\'s (app.js CONFIG.survival)', sv && [H.SURV.lives, H.SURV.d0, H.SURV.dStep, H.SURV.dMax, H.SURV.band, H.SURV.read, H.SURV.allow0, H.SURV.allowStep, H.SURV.allowMin].join() === sv.slice(1).map(Number).join());
  ok('server daily allowance equals the page\'s (CONFIG.rated.perDay)', new RegExp(`rated: \\{perDay: ${H.RATED.perDay}\\b`).test(app));
  const shared = ['tcr.js', 'rated.js', 'canon.js', 'eqv/eqv.js', 'glicko2.js'].filter(f => fs.readFileSync(path.join(ROOT, f), 'utf8') !== fs.readFileSync(path.join(ROOT, 'server/supabase/functions/_shared/game', path.basename(f)), 'utf8'));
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

  const anonP = await asUser(null, 'anon', 'select * from public.profiles');
  ok('anyone can read usernames; profiles hold no email column', anonP.rows && anonP.rows.length === 2 && !Object.keys(anonP.rows[0]).some(k => /mail/.test(k)));
  ok('no client can read auth.users (emails)', /permission denied/.test((await asUser(A.id, 'authenticated', 'select email from auth.users')).err || ''));
  ok('clients cannot read rated attempts (sequences are secret)', /permission denied/.test((await asUser(A.id, 'authenticated', 'select * from public.rated_attempts')).err || ''));
  ok('clients cannot read the rated bank', /permission denied/.test((await asUser(A.id, 'authenticated', 'select * from public.rated_items limit 1')).err || ''));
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
  ok('first expression revealed with its time limit (server clock starts now)', r0.k === 0 && r0.src && r0.limit_ms > 2500 && r0.again === false, `limit ${r0.limit_ms} ms`);
  const r0b = (await req(A.tok, {op: 'rated_next', attempt: att})).body;
  ok('asking again returns the same expression and does not reset its clock', r0b.k === 0 && r0b.again === true && r0b.src === r0.src);
  const wrong = (await req(A.tok, {op: 'rated_answer', attempt: att, k: 0, src: r0.src + 'x'})).body;
  ok('a wrong answer is rejected by the server and the expression stays open', wrong.settled === false && wrong.verdict !== 'accept', JSON.stringify(wrong));
  const right = (await req(A.tok, {op: 'rated_answer', attempt: att, k: 0, src: r0.src})).body;
  ok('the right answer, checked on the server with the same engine as the page, is solved', right.settled && right.kind === 'solved' && right.verdict === 'accept', JSON.stringify(right));
  ok('replaying the same answer is refused (409 not_pending)', (await req(A.tok, {op: 'rated_answer', attempt: att, k: 0, src: r0.src})).body.error === 'not_pending');
  const r1 = (await req(A.tok, {op: 'rated_next', attempt: att})).body;
  const early = (await req(A.tok, {op: 'rated_timeout', attempt: att, k: 1})).body;
  ok('a timeout claimed before the server\'s limit is not accepted', early.settled === false && early.early === true);
  await db.query(`update public.rated_attempts set shown_at = now() - interval '10 minutes' where id = $1`, [att]);
  const late = (await req(A.tok, {op: 'rated_answer', attempt: att, k: 1, src: r1.src})).body;
  ok('a right answer after the limit (server time) counts as a timeout', late.settled && late.kind === 'timeout' && late.miss === 1, JSON.stringify(late));
  const r2 = (await req(A.tok, {op: 'rated_next', attempt: att})).body;
  const sk = (await req(A.tok, {op: 'rated_skip', attempt: att, k: r2.k})).body;
  ok('a skip costs a life', sk.kind === 'skipped' && sk.miss === 2);
  const fin = (await req(A.tok, {op: 'rated_finish', attempt: att, end: 'abandoned'})).body;
  ok('leaving: the attempt ends as abandoned and the official TCR state changes once', fin.result && fin.result.applied === true && fin.result.est && fin.result.est.n >= 3, JSON.stringify(fin.result.est));
  ok('finishing twice changes nothing (idempotent)', (await req(A.tok, {op: 'rated_finish', attempt: att})).body.result.already === true);
  const ev = (await db.query('select * from public.rating_events where user_id = $1', [A.id])).rows;
  ok('one audit event with before, after and versions', ev.length === 1 && ev[0].source === 'surv:' + att && ev[0].versions.server === H.VERSION && ev[0].after);
  const me = (await req(A.tok, {op: 'me'})).body;
  const replay = G.TCR.apply(G.TCR.fresh(), {...me.rating.state.events[0], kind: 'surv', est: me.rating.state.events[0].est}).st;
  ok('the stored rating replays from its event log', Math.abs(replay.S - me.rating.state.S) < 1e-9, `S ${me.rating.state.S.toFixed(1)}`);
  ok('a user can read their own events but not another user\'s', (await asUser(A.id, 'authenticated', 'select * from public.rating_events')).rows.length === 1 && (await asUser(B.id, 'authenticated', 'select * from public.rating_events')).rows.length === 0);
  ok('applying an event with a stale version is refused (atomic, no lost update)', await rpc('apply_rating', {p_user: A.id, p_source: 'surv:x', p_kind: 'surv', p_expect: 0, p_state: {}, p_tcr: 1, p_status: 'provisional', p_before: null, p_after: null, p_detail: null, p_versions: {}, p_attempt: null}).then(() => false, e => e.code === 'version_conflict'));
  ok('applying the same source twice is a no-op (replay protection)', (await rpc('apply_rating', {p_user: A.id, p_source: 'surv:' + att, p_kind: 'surv', p_expect: 1, p_state: {}, p_tcr: 1, p_status: 'provisional', p_before: null, p_after: null, p_detail: null, p_versions: {}, p_attempt: null})).applied === false);

  // a full run to its end: three misses then the fourth ends it
  const st2 = (await req(A.tok, {op: 'rated_start'})).body.attempt;
  let last = null;
  for (let k = 0; k < 4; k++){ await req(A.tok, {op: 'rated_next', attempt: st2}); last = (await req(A.tok, {op: 'rated_skip', attempt: st2, k})).body }
  ok('the fourth miss ends the run on the server and rates it', last.over === true && last.result && last.result.applied === true);
  ok('after the end nothing more can be revealed', (await req(A.tok, {op: 'rated_next', attempt: st2})).body.error === 'attempt_over');

  // stale: the page closed mid-run -> the next start finalizes it as abandoned first
  const st3 = (await req(A.tok, {op: 'rated_start'})).body.attempt;
  await req(A.tok, {op: 'rated_next', attempt: st3});
  await db.query(`update public.rated_attempts set last_seen = now() - interval '1 hour' where id = $1`, [st3]);
  const st4 = await req(A.tok, {op: 'rated_start'});
  const s3 = (await db.query('select state, rated, end_reason from public.rated_attempts where id = $1', [st3])).rows[0];
  ok('a run abandoned by closing the page is finalized (abandoned, rated) before the next one starts', st4.status === 200 && s3.state === 'abandoned' && s3.rated, JSON.stringify(s3));
  await req(A.tok, {op: 'rated_finish', attempt: st4.body.attempt, end: 'abandoned'});
  await req(A.tok, {op: 'rated_start'}).then(r => req(A.tok, {op: 'rated_finish', attempt: r.body.attempt, end: 'abandoned'}));
  ok('daily allowance enforced on the server (429 daily_limit after 5)', (await req(A.tok, {op: 'rated_start'})).body.error === 'daily_limit');
  const seqs = (await db.query('select seq from public.rated_attempts where user_id = $1 order by created_at', [A.id])).rows.map(r => r.seq.map(x => x.sid));
  ok('no expression repeats across a player\'s rated attempts', new Set(seqs.flat()).size === seqs.flat().length, `${seqs.length} attempts`);
  const voided = (await db.query(`select kind from public.rating_events where user_id = $1 order by id`, [A.id])).rows.map(r => r.kind);
  ok('an attempt left before its first expression is recorded and changes no rating (void)', voided.includes('void'), voided.join(','));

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
  const left = await Promise.all(['profiles where id', 'ratings where user_id', 'rating_events where user_id', 'rated_attempts where user_id', 'account_settings where user_id'].map(t => db.query(`select count(*)::int as n from public.${t} = $1`, [A.id]).then(r => r.rows[0].n)));
  ok('account deletion removes every row about the user', del.deleted && left.every(x => x === 0), left.join(','));
  ok('a deleted user\'s session no longer works', (await req(A.tok, {op: 'me'})).status === 401);

  console.log(`server_unit (local emulation: real Postgres, emulated Auth): ${pass}/${pass + fail} pass`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
