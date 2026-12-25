// Fair play tests (fair-1): attacks on rated play, and people typing normally, against the real handlers on a real
// PostgreSQL (PGlite) with the repository's migrations. LOCAL EMULATION: Auth is emulated and people are SIMULATED (a
// typing model: slower on shifted and symbol keys, random spread). The limits below are test values; the real ones
// exist only in the deployed database. Run: NODE_PATH=<dir with pglite and katex> node server/test/fair_unit.js
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', '..'), {makeBackend} = require('./emu.js');
const H = require(path.join(ROOT, 'server/supabase/functions/_shared/handlers.js')), F = require(path.join(ROOT, 'server/supabase/functions/_shared/fairplay.js'));
let pass = 0, fail = 0; const ok = (n, c, i = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}${i ? ' · ' + String(i).slice(0, 260) : ''}`) };
const TESTP = {on: true, items: {clockMs: 1000, bulk: 20, keyShare: .5, maxCps: 40, minMsPerChar: 5}, run: {items: 2, share: .1, restored: 5},
  robot: {n: 150, nAlone: 300, link: 2, sd: .2, burst: .3, hold: 6, spread: 3, votes: 2}, pause: {runs: 3, days: 7}, watch: {tcr: 5000}};
let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }, ga = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.283185 * rnd());
// ---- typists
const EXTRA = {shift: .55, 'shift-shift': .35, symbol: .4, digit: .35, 'after symbol': .2, 'same finger': .25, 'same hand': .1, space: .05, 'after space': .1, 'same key': -.1, 'other hand': 0};
const person = (a, b) => [Math.exp(4.75 + (a ? EXTRA[F.pairKind(a, b)] : 2) + .38 * ga()), Math.max(25, 105 + 25 * ga())];
const TYPE = {
  person, even: () => [55 + 3 * rnd(), 1], jitter: () => [40 + 90 * rnd(), 20 + 60 * rnd()],
  shuffled: () => { const a = 'abcdefghijklmnop{}_^\\+-=', i = () => a[Math.floor(rnd() * a.length)]; return person(i(), i()) }                 // human delays, dealt out at random
};
function tape(src, how, {fix = 0} = {}){
  const o = [], h = []; let p = 0, at = 900 + 500 * rnd(), prev = null;
  o.first = at;
  for (const c of src){
    if (fix && rnd() < fix){ const [d, u] = how(prev, 'x'); o.push([at || d, p, 0, 'x', 't']); h.push([d, u]); at = 0; o.push([220 + 80 * rnd(), p, 1, '', 'd']); h.push([240, 90]); prev = null }
    const [d, u] = how(prev, c); o.push([at || d, p, 0, c, 't']); h.push([at || d, u]); at = 0; p += c.length; prev = c }
  return {v: 1, d: Math.round(o.reduce((s, x) => s + x[0], 0)) + 5, o, h, kd: h.length, un: 0, s: 'k', bl: [0, 0]};
}
(async () => {
  // ---------------------------------------------------------------- the pure checks
  const s0 = '\\frac{a_{1}+b^{2}}{c}', t0 = tape(s0, person, {fix: .1});
  ok('replaying the edits gives the answer, corrections included', F.replay(t0).text === s0);
  ok('ordinary typing has no marks', !F.item(t0, s0, t0.d + 300, TESTP).sig.length, F.item(t0, s0, t0.d + 300, TESTP).sig.join());
  const sig = (t, src = s0, ms = 60000) => F.item(t, src, ms, TESTP).sig;
  ok('no record, or a malformed one: missing', sig(null)[0] === 'missing' && sig({v: 1, d: 1, o: [['x']], h: []})[0] === 'missing' && sig({...t0, o: 'x'})[0] === 'missing');
  ok('a record of other text: mismatch', sig(tape('x+y', person)).includes('mismatch'));
  ok('more typing time than the server measured: clock', sig(t0, s0, t0.d - 5000).includes('clock'));
  ok('one block of text: bulk and no key presses', ['bulk', 'nokeys'].every(x => sig({...t0, o: [[900, 0, 0, s0, 't']], h: [], kd: 0}).includes('bulk')));
  ok('pasted, scripted and automated input are named', sig({...t0, o: [[900, 0, 0, s0, 'p']]}).includes('paste') && sig({...t0, un: 4}).includes('scripted') && sig({...t0, au: 'webdriver'}).includes('automation'));
  ok('text without key presses (inserted by an extension): nokeys; a phone keyboard is not held to that', sig({...t0, kd: 0, h: []}).includes('nokeys') && !sig({...t0, kd: 0, h: [], s: 't'}).includes('nokeys'));
  const TXT = Array.from({length: 14}, (_, i) => ['\\int_{0}^{\\infty}e^{-x^{2}}dx=\\sqrt{\\pi}', '\\sum_{n=1}^{\\infty}\\frac{1}{n^{2}}', 'f(x)=\\alpha x+\\beta', '\\mathbb{E}[X_{i}]\\leq C\\log n'][i % 4]);
  const judge = how => F.judge(TXT.map((s, k) => { const t = tape(s, how); return {k, sig: F.item(t, s, t.d + 300, TESTP).sig, tape: t} }), TXT.length, TESTP);
  let held = 0; for (let i = 0; i < 400; i++) held += judge(person).level === 'hold'; ok('400 simulated people: none held', held === 0, held);
  for (const k of ['even', 'jitter', 'shuffled']){ let c = 0; for (let i = 0; i < 100; i++) c += judge(TYPE[k]).level === 'hold'; ok(`100 "${k}" autotypers: at least 95 held`, c >= 95, c) }
  { const some = (how, a, z) => TXT.slice(a, z).map((s, k) => { const t = tape(s, how); return {k, sig: [], tape: t} }); let a = 0, h = 0, w = 0;
    for (let i = 0; i < 60; i++){ const past = [...some(TYPE.shuffled, 0, 14), ...some(TYPE.shuffled, 0, 14)].map(x => x.tape), mine = [...some(person, 0, 14), ...some(person, 0, 14)].map(x => x.tape); a += F.judge(some(TYPE.shuffled, 0, 4), 4, TESTP).level === 'hold'; h += F.judge(some(TYPE.shuffled, 0, 4), 4, TESTP, past).level === 'hold'; w += F.judge(some(person, 0, 4), 4, TESTP, mine).level === 'hold' }
    ok('runs too short to judge alone are judged with the player\'s last runs', a === 0 && h >= 50 && w === 0, `${a} alone, ${h} with history, people ${w}`) }
  ok('without limits in the database nothing is judged', F.judge([{k: 0, sig: ['paste'], tape: null}], 1, null).level === 'clear');
  ok('mailboxes: case, +tags and Gmail dots are one person; dots elsewhere are not', F.mailKey('A.b+x@GMail.com') === F.mailKey('ab@googlemail.com') && F.mailKey('a.b@example.org') !== F.mailKey('ab@example.org'));

  // ---------------------------------------------------------------- the server
  const be = await makeBackend({items: 2}), db = be.db, q = async (s, a) => (await db.query(s, a)).rows, sessions = new Map();
  async function user(email, name){ const id = crypto.randomUUID(), tok = 'tok-' + id; await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email]); sessions.set(tok, id); await req(tok, {op: 'username', name}); return {id, tok, name} }
  const S = H.make({rpc: be.rpc, game: be.G, random: () => crypto.randomUUID(), adminKey: 'k', getUser: async j => sessions.has(j) ? (await q('select id, email, email_confirmed_at from auth.users where id = $1', [sessions.get(j)]))[0] : null, deleteUser: async id => { await db.query('delete from auth.users where id = $1', [id]) }});
  async function req(tok, body){ return S.handle({headers: {authorization: 'Bearer ' + tok}, body}) }
  const A0 = await user('early@example.org', 'early'); ok('no limits stored: rated play works as before', (await req(A0.tok, {op: 'rated_start', mode: 'timed'})).status === 200);
  await db.query(`insert into public.integrity_params (key, value) values ('fairplay', $1)`, [JSON.stringify(TESTP)]);
  const S2 = H.make({rpc: be.rpc, game: be.G, random: () => crypto.randomUUID(), adminKey: 'k', getUser: async j => sessions.has(j) ? (await q('select id, email, email_confirmed_at from auth.users where id = $1', [sessions.get(j)]))[0] : null, deleteUser: async id => { await db.query('delete from auth.users where id = $1', [id]) }});
  S.handle = S2.handle;
  // one ranked set; how(src) gives the record; the attempt's clock is moved back by the time typing would have taken
  async function run(u, how, {solve = 20, slack = 400} = {}){
    const st = await req(u.tok, {op: 'rated_start', mode: 'timed', fp: 1}); if (st.status !== 200) return st.body;
    const id = st.body.attempt; let last;
    for (let k = 0; k < 20; k++){
      await req(u.tok, {op: 'rated_next', attempt: id});
      const src = (await q(`select seq -> (k - 1) ->> 'src' s from public.rated_attempts where id = $1`, [id]))[0].s;
      if (k >= solve){ last = await req(u.tok, {op: 'rated_skip', attempt: id, k}); continue }
      const t = how(src); await db.query(`update public.rated_attempts set shown_at = now() - make_interval(secs => $2), limit_ms = 900000 where id = $1`, [id, ((t && t.d) || 4000) / 1000 + slack / 1000]);
      last = await req(u.tok, {op: 'rated_answer', attempt: id, k, src, final: true, tape: t});
      if (last.body.kind !== 'solved') console.log('  not solved', k, src, JSON.stringify(last.body).slice(0, 200));
    }
    return {id, ...last.body.result};
  }
  const tcr = async u => { const r = (await q('select tcr from public.ratings3 where user_id = $1', [u.id]))[0]; return r ? +r.tcr : null };
  const quick = s => tape(s, (a, b) => { const [d, u] = person(a, b); return [d * .55, u * .8] });

  const old = await user('old@example.org', 'oldpage'); ok('a page too old to record typing is asked to reload (426)', (await req(old.tok, {op: 'rated_start', mode: 'timed'})).body.error === 'update_needed');
  const P = await user('person@example.org', 'person'); const r1 = await run(P, quick);
  ok('a person\'s run counts at once', r1.applied === true && !r1.held && await tcr(P) > 0, JSON.stringify(r1).slice(0, 160));
  ok('…with no case opened, and its typing records stored', !(await q('select 1 from public.fair_cases where user_id = $1', [P.id])).length && (await q('select count(*)::int n from public.key_tapes where user_id = $1', [P.id]))[0].n === 20);
  const cheats = {'no typing record': () => null, 'pasted text': s => ({v: 1, d: 3000, o: [[2500, 0, 0, s, 'p']], h: [], kd: 0, un: 0, s: 'k'}), 'a script setting the box': s => ({v: 1, d: 3000, o: [[2500, 0, 0, s, 'x']], h: [], kd: 0, un: 2, s: 'k'}),
    'an even autotyper': s => tape(s, TYPE.even), 'an autotyper with human delays at random': s => tape(s, TYPE.shuffled), 'browser automation': s => ({...tape(s, person), au: 'webdriver'}), 'a record of other text': () => tape('x', person)};
  const users = {}; let i = 0;
  for (const [n, how] of Object.entries(cheats)){ const u = users[n] = await user(`bot${++i}@example.org`, 'bot_' + i), r = await run(u, how); ok(`${n}: held, no rating`, r.held === true && await tcr(u) === null, JSON.stringify(r).slice(0, 140)) }
  { const u = await user('fast@example.org', 'forger'), r = await run(u, s => { const t = tape(s, person); return t }, {slack: -3000}); ok('a record longer than the server\'s own time: held', r.held === true) }
  const one = await user('one@example.org', 'one_odd'); { let k = 0; const r = await run(one, s => k++ ? quick(s) : ({...quick(s), un: 1})); const c = (await q('select level, held from public.fair_cases where user_id = $1', [one.id]))[0]; ok('one odd answer in a run: it counts, and is only marked as worth a look', r.applied === true && c.level === 'watch' && c.held === null, JSON.stringify(c)) }
  { const b = await tcr(P); await q(`update public.rated_attempts set created_at = created_at - interval '2 days' where user_id = $1`, [P.id]); const r = await run(P, cheats['pasted text'], {solve: 2}); ok('a held run that lowers the rating counts at once (no way to void a bad run)', r.applied === true && await tcr(P) < b, `${b} -> ${await tcr(P)}`) }

  // ---- the player's view, appeals, review
  const B = users['pasted text'], me = (await req(B.tok, {op: 'me'})).body.fair;
  ok('the player is told that the run is under review, not why', me.runs.length === 1 && me.runs[0].state === 'open' && !/paste|why|sum/.test(JSON.stringify(me)), JSON.stringify(me));
  { const m = (await req(B.tok, {op: 'me'})).body; ok('a held run gives no rating and no personal best', await tcr(B) === null && m.records.best_timed == null, JSON.stringify(m.rating)) }
  ok('review operations are refused to players', (await Promise.all(['fair_queue', 'fair_case', 'fair_decide', 'fair_account'].map(op => req(B.tok, {op, case: me.runs[0].id, state: 'cleared'})))).every(r => r.status === 403));
  ok('one note per run', (await req(B.tok, {op: 'fair_appeal', case: me.runs[0].id, text: 'I used a snippet tool'})).status === 200 && (await req(B.tok, {op: 'fair_appeal', case: me.runs[0].id, text: 'again'})).status === 404);
  ok('…and only for one\'s own run', (await req(P.tok, {op: 'fair_appeal', case: me.runs[0].id, text: 'not mine'})).status === 404);
  const R = await user('referee@example.org', 'referee'); await db.query('insert into public.staff values ($1)', [R.id]);
  const list = (await req(R.tok, {op: 'fair_queue', level: 'hold', state: 'open'})).body.cases;
  ok('staff see held runs, appeals first', list.length >= 8 && list[0].appeal === 'I used a snippet tool', list.length);
  const c1 = (await req(R.tok, {op: 'fair_case', case: list[0].id})).body.case; ok('a case carries the reasons and the typing records to replay', c1.why.includes('paste') && c1.tapes.length === 20 && c1.held === true);
  const d1 = await req(R.tok, {op: 'fair_decide', case: list[0].id, state: 'cleared'}); ok('clearing a run applies its result', d1.status === 200 && d1.body.result.applied === true && await tcr(B) > 0, await tcr(B));
  ok('a case is decided once', (await req(R.tok, {op: 'fair_decide', case: list[0].id, state: 'cleared'})).status === 409);
  const again = await req(B.tok, {op: 'rated_finish', attempt: c1.ref}); ok('finishing the cleared run again changes nothing', again.body.result.already === true || again.body.result.applied === false, JSON.stringify(again.body).slice(0, 120));
  const E = users['an even autotyper'], ce = list.find(c => c.username === E.name);
  await req(R.tok, {op: 'fair_decide', case: ce.id, state: 'confirmed'}); ok('a confirmed run never counts, also not when the rating is rebuilt', await tcr(E) === null && (await S.handle({headers: {'x-admin-key': 'k'}, body: {op: 'admin_recompute', user: E.id}})).body.rating.n === 0);
  await req(E.tok, {op: 'fair_appeal', case: ce.id, text: 'please look again'}); ok('an appeal reopens a confirmed run once', (await q('select state from public.fair_cases where id = $1', [ce.id]))[0].state === 'open');
  await req(R.tok, {op: 'fair_account', case: ce.id, state: 'restricted'});
  ok('a closed account cannot play rated, but the rest works', (await req(E.tok, {op: 'rated_start', mode: 'surv', fp: 1})).body.error === 'restricted' && (await req(E.tok, {op: 'me'})).status === 200);
  await req(E.tok, {op: 'delete', confirm: E.name}); const E2 = await user('bot4@example.org', 'reborn'); ok('deleting the account and signing up again does not reopen rated play', (await req(E2.tok, {op: 'rated_start', mode: 'surv', fp: 1})).body.error === 'restricted');
  ok('staff cannot close their own account by mistake', (await (async () => { await db.query(`insert into public.fair_cases (user_id, ref, mode, level) values ($1, $2, 'timed', 'hold')`, [R.id, crypto.randomUUID()]); const c = (await q('select id from public.fair_cases where user_id = $1', [R.id]))[0]; return req(R.tok, {op: 'fair_account', case: c.id, state: 'restricted'}) })()).status === 400);
  await db.query(`update public.ratings3 set status = 'established', last_at = now()`); const board = async () => (await req(R.tok, {op: 'leaderboard', scope: 'global'})).body.rows.map(r => r.username);
  const had = (await board()).includes('bot_2'); const cb = list[0]; await req(R.tok, {op: 'fair_account', case: cb.id, state: 'restricted'}); const gone = !(await board()).includes('bot_2'); await req(R.tok, {op: 'fair_account', case: cb.id, state: 'ok'}); ok('leaderboards leave out closed accounts, and reopening brings them back', had && gone && (await board()).includes('bot_2'));
  ok('three held runs waiting: rated play pauses until they are reviewed', await (async () => { const u = users['no typing record']; for (let j = 0; j < 2; j++) await db.query(`insert into public.fair_cases (user_id, ref, mode, level) values ($1, $2, 'timed', 'hold')`, [u.id, crypto.randomUUID()]); return (await req(u.tok, {op: 'rated_start', mode: 'surv', fp: 1})).body.error === 'under_review' })());

  // ---- accounts
  const g1 = await user('some.body@gmail.com', 'gm_one'), g2 = await user('somebody+2@gmail.com', 'gm_two'); await req(g1.tok, {op: 'rated_start', mode: 'surv', fp: 1});
  ok('a second account on the same mailbox cannot play rated', (await req(g2.tok, {op: 'rated_start', mode: 'surv', fp: 1})).body.error === 'second_account');
  await db.query(`insert into public.disposable_domains values ('throwaway.test')`); const tw = await user('x@mail.throwaway.test', 'thrower'); ok('throwaway addresses cannot play rated', (await req(tw.tok, {op: 'rated_start', mode: 'surv', fp: 1})).body.error === 'throwaway_email');
  ok('addresses are stored only as a hash', /^[0-9a-f]{64}$/.test((await q('select mail_key from public.rated_identity where user_id = $1', [g1.id]))[0].mail_key));

  // ---- multiplayer: a bot wins a ranked Speed match against two people
  const mp = S2.mp, ps = [await user('m1@example.org', 'm_one'), await user('m2@example.org', 'm_two'), await user('m3@example.org', 'm_bot')];
  const match = crypto.randomUUID(), base = {id: match, status: 'finalizing', disc: 'speed', ranked: true, rules: 'mp-1', room: crypto.randomUUID(), end: 1000, cfg: {}, items: Array.from({length: 12}, (_, k) => ({sid: 's' + k, t: 10, pts: 10}))};
  const sc = [50, 40, 120], n = [5, 4, 12]; let put = null, applied = [];
  for (let u = 0; u < 3; u++) for (let k = 0; k < n[u]; k++){ const s = TXT[k], t = u < 2 ? quick(s) : cheats['pasted text'](s); await be.rpc('fp_tape_put', {p_user: ps[u].id, p_ref: match, p_k: k, p_sig: F.item(t, s, t.d + 300, TESTP).sig, p_feat: {}, p_tape: t}) }
  const fake = require(path.join(ROOT, 'server/supabase/functions/_shared/mp_handlers.js')).make({game: be.G, E: {}, render: () => '', now: Date.now, versions: () => ({}), randomBytes: x => new Uint8Array(x), random01: Math.random,
    judge: async (uid, ref, solved) => F.judge(await be.rpc('fp_tapes', {p_user: uid, p_ref: ref}), solved, TESTP), openCase: async (...a) => applied.push(['case', ...a]), applyObs: async (uid, s, obs, d, o) => { applied.push(['obs', uid, o.ifLower]); return o.ifLower ? {held: true} : {applied: true} },
    call: async (f, a) => f === 'mp_final_get' ? {...base, players: ps.map((p, j) => ({uid: p.id, name: p.name, score: sc[j], solved: n[j], reached: 100 * j, k: n[j], k_at: 990, dr: null, obs: base.items.slice(0, n[j]).map(x => ({sid: x.sid, T: 10, kind: 'solved', ms: 8000}))})), accepted: ps.flatMap((p, j) => Array.from({length: n[j]}, (_, k) => ({uid: p.id, idx: k, recv: k, id: k}))) } : f === 'mp_final_put' ? (put = a, {applied: true}) : null});
  await fake.finalize(match);
  const got = Object.fromEntries(put.p_ratings.map(r => [r.uid, r.after.mu - r.before.mu]));
  ok('(finalizer with a stubbed database) the bot\'s win is not rated; the people are rated as if it had not been there', got[ps[2].id] === undefined && got[ps[0].id] > 0 && got[ps[1].id] < 0, JSON.stringify(Object.values(got)));
  const kase = applied.find(x => x[0] === 'case'); ok('…a case keeps what was withheld', kase && kase[1] === ps[2].id && kase[5].dmu > 0 && kase[5].obs.length > 0); ok('…and nobody in the room is told', !/held/.test(JSON.stringify(put.p_result)));
  // refunds when an account is closed
  await db.query(`insert into public.mp_ratings (user_id, disc, mu, sigma, n, version) values ($1, 'speed', 1450, 100, 1, 1)`, [ps[0].id]);
  for (const [u, pl, a, b] of [[2, 1, 1500, 1560], [0, 2, 1500, 1450]]) await db.query(`insert into public.mp_rating_events (user_id, disc, match, place, n, before, after, rules) values ($1, 'speed', $2, $3, 2, $4, $5, 'mp-1')`, [ps[u].id, base.room, pl, JSON.stringify({mu: a}), JSON.stringify({mu: b})]);
  const rf = await be.rpc('fp_account', {p_user: ps[2].id, p_state: 'restricted'}), rf2 = await be.rpc('fp_account', {p_user: ps[2].id, p_state: 'restricted'}); ok('closing an account gives opponents their lost points back, once', rf === 1 && rf2 === 0 && +(await q(`select mu from public.mp_ratings where user_id = $1`, [ps[0].id]))[0].mu === 1500);

  // ---- access, privacy, repository
  const asUser = async (role, sql) => { await db.exec(`set role ${role}`); try { await db.query(sql); return true } catch { return false } finally { await db.exec('reset role') } };
  const T = ['key_tapes', 'fair_cases', 'fair_status', 'fair_refunds', 'staff', 'rated_identity', 'disposable_domains', 'closed_mailboxes']; let open = [];
  for (const t of T) for (const r of ['anon', 'authenticated']) if (await asUser(r, `select * from public.${t}`)) open.push(t); ok('clients cannot read any fair play table', !open.length, open.join());
  const fns = (await q(`select p.oid::regprocedure::text s from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'fp\\_%' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`)); ok('…or call any fair play function', !fns.length, fns.map(x => x.s).join());
  await db.query(`update public.key_tapes set created_at = now() - interval '20 days' where user_id in ($1, $2)`, [P.id, users['browser automation'].id]); await be.rpc('fp_purge', {p_user: P.id, p_keep: 4});
  ok('typing records go after 14 days, except those of an open case', !(await q('select 1 from public.key_tapes where user_id = $1 and ref = $2', [P.id, r1.id])).length && (await q('select count(*)::int n from public.key_tapes where user_id = $1', [users['browser automation'].id]))[0].n === 20);
  ok('the data export includes the player\'s typing records', Array.isArray((await req(one.tok, {op: 'export'})).body.data.typing_records));
  const pub = ['server/supabase/functions/_shared/fairplay.js', 'server/supabase/functions/_shared/handlers.js', 'server/supabase/migrations/20261225000000_fairplay.sql', 'tape.js', 'fairui.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  ok('no real limit is in the repository', !/insert into public\.integrity_params|(maxCps|minMsPerChar|nAlone|keyShare)['"]?\s*[:=]\s*[\d.]/.test(pub));
  console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
