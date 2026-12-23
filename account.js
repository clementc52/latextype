/* \LaTeX\text{type} accounts (acct-1): passwordless email sign-in through Supabase Auth, and the client side of the
 * `game` Edge Function (official TCR, server-run rated survival, data export, deletion, optional learning sync).
 *
 * The page holds only the project URL and its publishable (anon) key, both public by design: every table is behind
 * row level security and every rating change happens on the server (server/supabase). No privileged key is here.
 * With no backend configured, or when it cannot be reached, Account.canRate() is false and the page keeps rated
 * modes closed (fail closed); casual play and Learn never call this module.
 *
 * Sign-in: the user types an email address, receives a 6-digit code (Supabase "email OTP"), and types it here.
 * The same flow creates the account (with create = true) and verifies the address in one step. Messages never say
 * whether an address has an account (no account enumeration). */
(function (root) {
  'use strict';
  const VERSION = 'acct-1', KEY = 'ltx-session', INTENT = 'ltx-intent';
  const C = Object.assign({supabaseUrl: '', supabaseAnonKey: '', timeoutMs: 8000}, root.LTX_CONFIG || {});
  const S = {backend: C.supabaseUrl && C.supabaseAnonKey ? 'checking' : 'none', caps: {}, session: null, me: null, err: ''};
  const subs = new Set(), emit = () => { for (const f of subs) try { f(S) } catch {} };
  const base = () => C.supabaseUrl.replace(/\/+$/, '');

  async function req(path, {method = 'POST', body, token, timeout = C.timeoutMs, keepalive = false} = {}){
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeout);
    try {
      const r = await fetch(base() + path, {method, signal: ac.signal, keepalive, headers: {apikey: C.supabaseAnonKey, 'content-type': 'application/json',
        authorization: 'Bearer ' + (token || C.supabaseAnonKey)}, body: body === undefined ? undefined : JSON.stringify(body)});
      let j = null; try { j = await r.json() } catch {}
      return {status: r.status, body: j || {}};
    } catch { return {status: 0, body: {error: 'unreachable'}} }
    finally { clearTimeout(t) }
  }
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null') } catch { return null } };
  const keep = s => { S.session = s; try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY) } catch {} };
  const sessOf = b => b && b.access_token ? {access: b.access_token, refresh: b.refresh_token, exp: Date.now() + (b.expires_in || 3600) * 1000, uid: b.user && b.user.id} : null;

  async function refresh(){
    const s = S.session; if (!s || !s.refresh) return false;
    const r = await req('/auth/v1/token?grant_type=refresh_token', {body: {refresh_token: s.refresh}});
    if (r.status === 200 && r.body.access_token){ keep(sessOf(r.body)); return true }
    if (r.status >= 400 && r.status < 500){ keep(null); S.me = null }          // revoked or expired: signed out
    return false;
  }
  async function token(){
    if (!S.session) return null;
    if (Date.now() > S.session.exp - 60e3) await refresh();
    return S.session && S.session.access;
  }
  // a call to the game function. Network or server failure resolves to {status: 0 | 5xx}: callers fail closed.
  async function call(op, body = {}, opts = {}){
    if (S.backend !== 'up') return {status: 0, body: {error: 'unavailable'}};
    const tk = await token();
    let r = await req('/functions/v1/game', {body: {op, ...body}, token: tk || undefined, keepalive: !!opts.keepalive, ...(opts.timeout ? {timeout: opts.timeout} : {})});
    if (r.status === 401 && S.session && await refresh()) r = await req('/functions/v1/game', {body: {op, ...body}, token: S.session.access});
    if (r.status === 401){ keep(null); S.me = null; emit() }
    if (r.status === 0 || r.status >= 500){ S.err = 'unavailable' }
    return r;
  }
  // a database function through the database API (only mp_view is open to signed-in users; it checks membership itself)
  async function rpc(fn, args = {}){
    if (S.backend !== 'up') return {status: 0, body: {}};
    const tk = await token(); if (!tk) return {status: 401, body: {}};
    let r = await req('/rest/v1/rpc/' + fn, {body: args, token: tk, timeout: 6000});
    if (r.status === 401 && await refresh()) r = await req('/rest/v1/rpc/' + fn, {body: args, token: S.session.access, timeout: 6000});
    return r;
  }
  async function loadMe(){
    if (!S.session){ S.me = null; return }
    const r = await call('me');
    S.me = r.status === 200 ? r.body : r.status === 401 ? null : S.me;
  }
  async function init(){
    if (S.backend === 'none'){ emit(); return S }
    const st = await req('/functions/v1/game', {body: {op: 'status'}});
    S.backend = st.status === 200 && st.body.ok ? 'up' : 'down'; S.caps = st.status === 200 ? st.body.caps || {} : {};
    keep(load());
    if (S.backend === 'up' && S.session) await loadMe();
    emit(); return S;
  }
  // email OTP: create = true registers (and verifies) a new address; false signs in an existing one
  const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,}$/;
  async function sendCode(email, create){
    email = String(email || '').trim().toLowerCase();
    if (!EMAIL.test(email)) return {ok: false, msg: 'That does not look like an email address.'};
    if (S.backend !== 'up') return {ok: false, msg: 'Accounts are not available right now. Casual play and Learn work as usual.'};
    const r = await req('/auth/v1/otp', {body: {email, create_user: !!create}});
    if (r.status === 429) return {ok: false, msg: 'Too many codes were requested. Wait a minute, then try again.'};
    if (r.status === 0 || r.status >= 500) return {ok: false, msg: 'The sign-in service did not answer. Try again in a moment.'};
    // 200, or a refusal for an unknown address: the same answer either way, so nobody can test which addresses exist
    return {ok: true, msg: create ? 'If this address can be registered, a 6-digit code is on its way. It expires in 10 minutes.'
      : 'If this address has an account, a 6-digit code is on its way. It expires in 10 minutes.'};
  }
  async function verify(email, code){
    email = String(email || '').trim().toLowerCase(); code = String(code || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(code)) return {ok: false, msg: 'The code has 6 digits.'};
    const r = await req('/auth/v1/verify', {body: {type: 'email', email, token: code}});
    if (r.status === 200 && r.body.access_token){ keep(sessOf(r.body)); await loadMe(); emit(); return {ok: true} }
    if (r.status === 429) return {ok: false, msg: 'Too many tries. Wait a few minutes, then ask for a new code.'};
    if (r.status === 0 || r.status >= 500) return {ok: false, msg: 'The sign-in service did not answer. Try again in a moment.'};
    return {ok: false, msg: 'That code is not valid or has expired. Ask for a new one.'};
  }
  async function signOut(everywhere = false){
    const tk = S.session && S.session.access;
    if (tk) await req('/auth/v1/logout' + (everywhere ? '?scope=global' : ''), {token: tk});   // revokes the refresh token(s)
    keep(null); S.me = null; emit();
  }
  async function setUsername(name){ const r = await call('username', {name}); if (r.status === 200) await loadMe(), emit(); return r }
  async function settings(o){ const r = await call('settings', o); if (r.status === 200) await loadMe(), emit(); return r }
  // small client preferences (walkthrough state) in the user's own Auth metadata: prefs() reads, prefs(o) merges o in
  async function prefs(o){
    if (S.backend !== 'up') return {ok: false};
    const tk = await token(); if (!tk) return {ok: false};
    const r = o === undefined ? await req('/auth/v1/user', {method: 'GET', token: tk, timeout: 6000}) : await req('/auth/v1/user', {method: 'PUT', body: {data: o}, token: tk, timeout: 6000});
    return r.status === 200 ? {ok: true, data: r.body.user_metadata || {}} : {ok: false};
  }
  async function exportData(){ return call('export') }
  async function deleteAccount(confirm){ const r = await call('delete', {confirm}); if (r.status === 200){ keep(null); S.me = null; emit() } return r }

  // the state of an account for one TCR-affecting kind: 'survival' | 'ranked_timed' | 'ranked_contest'
  function gateState(kind){
    if (C.localRatedForTests) return 'ok';                // automated tests of the browser-only engine; never set by the site
    if (S.backend === 'none') return 'no_backend';
    if (S.backend === 'checking') return 'checking';
    if (S.backend === 'down') return 'down';
    if (!S.session || !S.me) return 'signed_out';
    if (!S.me.verified) return 'not_verified';
    if (!S.me.username) return 'username';
    if (!S.caps[kind]) return 'closed';
    return 'ok';
  }
  const canRate = kind => gateState(kind) === 'ok';
  const local = () => !!C.localRatedForTests;
  // the activity a gate interrupted, kept for this tab only, so verification returns there with the same settings
  const saveIntent = x => { try { sessionStorage.setItem(INTENT, JSON.stringify({...x, at: Date.now()})) } catch {} };
  const takeIntent = () => { try { const x = JSON.parse(sessionStorage.getItem(INTENT) || 'null'); sessionStorage.removeItem(INTENT); return x && Date.now() - x.at < 3600e3 ? x : null } catch { return null } };
  const peekIntent = () => { try { return JSON.parse(sessionStorage.getItem(INTENT) || 'null') } catch { return null } };

  const api = {VERSION, init, state: () => S, onChange: f => (subs.add(f), () => subs.delete(f)), call, rpc, prefs, sendCode, verify, signOut, setUsername, settings,
    exportData, deleteAccount, gateState, canRate, local, saveIntent, takeIntent, peekIntent, refresh, configured: () => S.backend !== 'none', _S: S, _C: C};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Account = api;
})(typeof self !== 'undefined' ? self : this);
