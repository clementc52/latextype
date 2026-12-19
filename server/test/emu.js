// LOCAL EMULATION of the backend for browser tests: the real migration on a real Postgres (PGlite), the real Edge
// Function handlers, and an EMULATED Supabase Auth (email OTP, sessions, refresh, logout). The page talks to it
// through intercepted requests, exactly as it would talk to a Supabase project. Not evidence about a deployment.
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', '..');
const {PGlite} = require('@electric-sql/pglite');

async function makeBackend({items = 2, adminKey = null, now = null} = {}){
  const katex = require(path.join(ROOT, 'kx', 'katex.min.js'));
  const G = {TCR3: require(path.join(ROOT, 'tcr3.js')), TCR: require(path.join(ROOT, 'tcr.js')), Rated: require(path.join(ROOT, 'rated.js')), TexCanon: require(path.join(ROOT, 'canon.js')), Eqv: require(path.join(ROOT, 'eqv', 'eqv.js')), MP: require(path.join(ROOT, 'mp.js')), katex};
  G.verified = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manifest.json'))).eqv.verified);
  const H = require(path.join(ROOT, 'server/supabase/functions/_shared/handlers.js'));
  const db = new PGlite();
  await db.exec(`create schema auth;
    create table auth.users (id uuid primary key, email text unique not null, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    grant usage on schema public to anon, authenticated, service_role; grant usage on schema auth to anon, authenticated, service_role;`);
  for (const f of fs.readdirSync(path.join(ROOT, 'server/supabase/migrations')).sort()) await db.exec(fs.readFileSync(path.join(ROOT, 'server/supabase/migrations', f), 'utf8'));
  const R = require(path.join(ROOT, 'tools/server/load_items.js')).rows(items);
  const COLS = ['sid', 'src', 't', 'd', 'h', 'st', 'aid', 'field', 'kind', 'title', 'au', 'lic'];
  for (let i = 0; i < R.length; i += 400){ const ch = R.slice(i, i + 400), v = [], ph = []; ch.forEach((r, j) => { ph.push('(' + COLS.map((_, c) => '$' + (j * COLS.length + c + 1)).join(',') + ')'); COLS.forEach(c => v.push(r[c])) }); await db.query(`insert into public.rated_items (${COLS.join(',')}) values ${ph.join(',')}`, v) }
  // argument types of every public function, from the catalog (so new functions need no test changes)
  const SIG = {}, SETOF = new Set();
  for (const r of (await db.query(`select p.proname, pg_get_function_identity_arguments(p.oid) a, p.proretset from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`)).rows){
    SIG[r.proname] = Object.fromEntries((r.a || '').split(',').map(x => x.trim()).filter(Boolean).map(x => { const [k, ...t] = x.split(' '); return [k, t.join(' ')] }));
    if (r.proretset) SETOF.add(r.proname);
  }
  const pgArr = a => '{' + a.map(x => '"' + String(x).replace(/"/g, '') + '"').join(',') + '}';
  let down = false;
  async function rpc(name, args){
    if (down) throw new Error('connection refused');
    const ty = SIG[name] || {}, ks = Object.keys(args);
    const vals = ks.map(k => args[k] == null ? null : ty[k] === 'jsonb' ? JSON.stringify(args[k]) : /\[\]$/.test(ty[k] || '') ? pgArr(args[k]) : args[k]);
    const sig = ks.map((k, i) => `${k} => $${i + 1}::${ty[k] || 'text'}`).join(', ');
    await db.exec('set role service_role');
    try { const r = SETOF.has(name) ? await db.query(`select * from public.${name}(${sig})`, vals) : await db.query(`select public.${name}(${sig}) as r`, vals);
      return SETOF.has(name) ? (name === 'stale_attempts' ? r.rows.map(x => x.stale_attempts) : r.rows) : r.rows[0].r }
    catch (e) { throw Object.assign(new Error(e.message), {code: e.message}) } finally { await db.exec('reset role') }
  }
  // emulated Supabase Auth
  const codes = new Map(), access = new Map(), refresh = new Map(), sent = [];
  const userBy = async email => (await db.query('select * from auth.users where email = $1', [email])).rows[0];
  const issue = uid => { const a = 'at-' + crypto.randomBytes(12).toString('hex'), r = 'rt-' + crypto.randomBytes(12).toString('hex'); access.set(a, uid); refresh.set(r, uid); return {access_token: a, refresh_token: r, expires_in: 3600, token_type: 'bearer', user: {id: uid}} };
  const S = H.make({rpc, game: G, random: () => crypto.randomUUID(), adminKey, ...(now ? {now} : {}),
    getUser: async jwt => { const id = access.get(jwt); if (!id) return null; return (await db.query('select * from auth.users where id = $1', [id])).rows[0] || null },
    deleteUser: async id => { await db.query('delete from auth.users where id = $1', [id]); for (const [k, v] of access) if (v === id) access.delete(k) }});
  const meta = new Map();
  const auth = {
    // emulated GET/PUT /auth/v1/user: the user's own metadata (PUT merges data into it, as Supabase Auth does)
    async '/auth/v1/user'(b, h, m){ const uid = access.get((h.authorization || '').replace('Bearer ', '')); if (!uid) return [401, {code: 'bad_jwt'}];
      const cur = meta.get(uid) || {}; if (m === 'PUT'){ const nx = {...cur, ...(b.data || {})}; meta.set(uid, nx); return [200, {id: uid, user_metadata: nx}] } return [200, {id: uid, user_metadata: cur}] },
    async '/auth/v1/otp'(b){
      const email = String(b.email || '').toLowerCase(); let u = await userBy(email);
      if (!u && !b.create_user) return [422, {code: 'otp_disabled', msg: 'Signups not allowed for otp'}];
      if (!u){ await db.query('insert into auth.users (id, email) values ($1, $2)', [crypto.randomUUID(), email]); u = await userBy(email) }
      const c = String(crypto.randomInt(0, 1e6)).padStart(6, '0'); codes.set(email, c); sent.push({email, code: c}); return [200, {}];
    },
    async '/auth/v1/verify'(b){
      const email = String(b.email || '').toLowerCase();
      if (b.type !== 'email' || !codes.has(email) || codes.get(email) !== b.token) return [403, {code: 'otp_expired', msg: 'Token has expired or is invalid'}];
      codes.delete(email); await db.query('update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where email = $1', [email]);
      return [200, issue((await userBy(email)).id)];
    },
    async '/auth/v1/token'(b){ const uid = refresh.get(b.refresh_token); if (!uid) return [400, {code: 'refresh_token_not_found'}]; refresh.delete(b.refresh_token); return [200, issue(uid)] },
    async '/auth/v1/logout'(b, h){ const uid = access.get((h.authorization || '').replace('Bearer ', '')); if (uid){ for (const [k, v] of access) if (v === uid) access.delete(k); for (const [k, v] of refresh) if (v === uid) refresh.delete(k) } return [204, null] }
  };
  async function handle(url, method, headers, body){
    const u = new URL(url), b = body ? JSON.parse(body) : {};
    if (u.pathname === '/functions/v1/game'){ if (method === 'OPTIONS') return [204, null]; const r = await S.handle({headers, body: b}); return [r.status, r.body] }
    const f = auth[u.pathname]; if (f) return f(b, headers, method);
    // EMULATED PostgREST: POST /rest/v1/rpc/<fn> runs the function as the role the token gives (anon without one)
    const m = /^\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(u.pathname);
    if (m && method === 'POST'){
      if (down) return [503, {message: 'connection refused'}];
      const tok = (headers.authorization || headers.Authorization || '').replace('Bearer ', ''), uid = access.get(tok) || null;
      if (tok && !uid && tok !== 'anon') return [401, {code: 'PGRST301', message: 'JWT expired'}];
      const ty = SIG[m[1]] || {}, ks = Object.keys(b);
      const vals = ks.map(k => b[k] == null ? null : ty[k] === 'jsonb' ? JSON.stringify(b[k]) : b[k]);
      const sig = ks.map((k, i) => `${k} => $${i + 1}::${ty[k] || 'text'}`).join(', ');
      await db.exec(uid ? 'set role authenticated' : 'set role anon');
      try {
        await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid || '']);
        const r = await db.query(`select public.${m[1]}(${sig}) as r`, vals); return [200, r.rows[0].r];
      } catch (e){ return [/permission denied/.test(e.message) ? 401 : 400, {code: e.code || 'P0001', message: e.message}] }
      finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claim.sub', '', false)`) }
    }
    return [404, {error: 'not found'}];
  }
  return {handle, db, sent, codes, access, meta, setDown: v => { down = v }, H, S, rpc, G, issue, userBy};
}
module.exports = {makeBackend};
