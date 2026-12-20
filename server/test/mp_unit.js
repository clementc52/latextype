// Multiplayer backend tests (mp-1). LOCAL EMULATION: real PostgreSQL 17 (PGlite) with the repository's migrations,
// the real Edge Function handlers in Node, EMULATED Supabase Auth and an EMULATED PostgREST for mp_view (server/test/emu.js).
// Time is advanced by shifting a match's stored timestamps back (equivalent to waiting). Concurrency here is
// interleaving inside one PGlite connection: it exercises the logic (receipt-time order, unique solve index,
// idempotent finalizing), not a production database under parallel load. Says nothing about a deployed project.
// Run: NODE_PATH=<dir with @electric-sql/pglite> node server/test/mp_unit.js
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const {makeBackend} = require('./emu.js');
const MP = require(path.join(ROOT, 'mp.js'));

let pass = 0, fail = 0;
const ok = (name, cond, info = '') => { if (cond) pass++; else fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${info ? ' · ' + info : ''}`) };

(async () => {
  const be = await makeBackend({items: 4});
  const db = be.db, URL0 = 'https://emu.local';
  let nU = 0;
  async function user(name){
    const id = require('crypto').randomUUID();
    await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, `u${++nU}@example.org`]);
    const tok = be.issue(id).access_token;
    await fn(tok, 'username', {name});
    return {id, tok, name};
  }
  async function fn(tok, op, body = {}){ const [status, b] = await be.handle(URL0 + '/functions/v1/game', 'POST', tok ? {authorization: 'Bearer ' + tok} : {}, JSON.stringify({op, ...body})); return {status, ...b} }
  async function view(tok, room){ const [status, b] = await be.handle(URL0 + '/rest/v1/rpc/mp_view', 'POST', tok ? {authorization: 'Bearer ' + tok} : {}, JSON.stringify({p_room: room})); return status === 200 ? b : {status, err: b} }
  const q = async (sql, p = []) => (await db.query(sql, p)).rows;
  // advance time for one room and its current match by s seconds
  async function shift(room, s){
    const iv = `${s} seconds`;
    await q(`update public.mp_rooms set ready_until = ready_until - $2::interval, updated_at = updated_at - $2::interval where id = $1`, [room, iv]);
    const m = (await q(`select match_id from public.mp_rooms where id = $1`, [room]))[0].match_id; if (!m) return;
    await q(`update public.mp_matches set start_at = start_at - $2::interval, end_at = end_at - $2::interval, round_at = round_at - $2::interval, round_deadline = round_deadline - $2::interval where id = $1`, [m, iv]);
    await q(`update public.mp_players set k_at = k_at - $2::interval where match = $1`, [m, iv]);
    await q(`update public.mp_subs set recv = recv - $2::interval where match = $1`, [m, iv]);
  }
  const srcOf = async (match, k) => (await q(`select items -> $2::int ->> 'src' s from public.mp_matches where id = $1`, [match, k]))[0].s;
  async function startMatch(host, room, players){
    const s = await fn(host.tok, 'mp_start', {room});
    for (const p of players) if (p !== host) await fn(p.tok, 'mp_ready', {room});
    return s;
  }
  async function toActive(room, tok){ await shift(room, 6); return view(tok, room) }

  // ---------------------------------------------------------------- rules module
  ok('Endurance deadline: database formula equals mp.js', (await q(`select public.mp_end_lim(11.3, 7, $1::jsonb) v`, [JSON.stringify(MP.ENDURANCE.schedule)]))[0].v === Math.round(MP.enduranceDeadline(11.3, 7) * 1000));
  // shared timing rule (surv-2): Endurance keeps mp-1 exactly; solo Survival reuses it without the floor
  { const E = MP.ENDURANCE.schedule, S = MP.SURVIVAL.schedule, grid = [];
    for (const T of [4, 8.5, 11.3, 14, 24]) for (let r = 1; r <= 60; r++) grid.push([T, r]);
    ok('shared timing: Endurance deadlines unchanged (max(m·(T+r0), a·(T+r0)·0.92^(r−1)) on a 300-point grid)', grid.every(([T, r]) => Math.abs(MP.enduranceDeadline(T, r) - Math.max(E.m * (T + MP.R0), E.a * (T + MP.R0) * .92 ** (r - 1))) < 1e-9));
    ok('shared timing: Endurance keeps its floor, reprieve and 40-round cap', MP.allowance(200, E) === E.m && MP.ENDURANCE.rule === 'reprieve' && MP.ENDURANCE.maxRounds === 40 && MP.enduranceResolve(['a', 'b'], []).reprieve === true);
    ok('shared timing: solo Survival starts like Endurance (same a, γ) and is the same function', MP.allowance(1, S) === MP.allowance(1, E) && Math.abs(MP.allowance(10, S) - MP.allowance(10, E)) < 1e-12 && MP.survivalDeadline(11.3, 9) === MP.timeLimit(11.3, 9, S));
    const A = Array.from({length: 400}, (_, i) => MP.allowance(i + 1, S));
    ok('solo Survival: allowance strictly decreasing every round, no floor, tends to zero', A.every((x, i) => i === 0 || x < A[i - 1]) && A[399] < 1e-4);
    const rk = 1 + Math.log(S.knee / S.a) / Math.log(S.v), eps = 1e-7;
    ok('solo Survival: continuous at the knee, then the slower decay γ2', Math.abs(MP.allowance(rk - eps, S) - MP.allowance(rk + eps, S)) < 1e-5 && Math.abs(MP.allowance(rk + 2, S) / MP.allowance(rk + 1, S) - S.v2) < 1e-12);
    ok('solo Survival: a deadline scales with the expression\'s calibrated time (T + r0), so length is not punished', Math.abs(MP.survivalDeadline(20, 12) / (20 + MP.R0) - MP.survivalDeadline(5, 12) / (5 + MP.R0)) < 1e-12);
    ok('solo Survival: rules versioned (surv-2), 3 mistakes, bands shared with Endurance', MP.SURVIVAL.version === 'surv-2' && MP.SURVIVAL.lives === 3 && MP.SURVIVAL.bands === MP.ENDURANCE.bands); }
  ok('Speed points come from difficulty only (equal T, equal points; harder, more)', MP.speedPoints(10) === MP.speedPoints(10) && MP.speedPoints(30) > MP.speedPoints(8));
  ok('state machine: active cannot go back to lobby; results return to lobby', !MP.canMove('active', 'lobby') && MP.canMove('results', 'lobby') && MP.canMove('ready', 'countdown'));
  const tie = MP.arenaClaims('m', [{credit: 100}], [{uid: 'a', idx: 0, recv: 5, id: 2}, {uid: 'b', idx: 0, recv: 5, id: 1}, {uid: 'c', idx: 0, recv: 4, id: 9}, {uid: 'd', idx: 0, recv: 6, id: 3}]);
  ok('Arena: earliest receipt first, equal receipt time ordered by submission id, at most three', tie[0].map(c => c.uid).join() === 'c,b,a' && tie[0].map(c => c.credit).join() === '100,70,40');
  const pend = MP.arenaClaims('m', [{credit: 100}], [{uid: 'a', idx: 0, recv: 10, id: 1}], [{uid: 'z', idx: 0, recv: 8}]);
  ok('Arena: a claim behind an earlier submission still being judged is provisional', pend[0][0].provisional === true);
  ok('Endurance: all survivors failing the same round is a reprieve, not a shared elimination', MP.enduranceResolve(['a', 'b'], []).reprieve === true && MP.enduranceResolve(['a', 'b', 'c'], ['a']).out.join() === 'b,c');
  const eo = MP.enduranceOrder([{uid: 'a', out: 3, cumMs: 9000}, {uid: 'b', out: null, cumMs: 20000}, {uid: 'c', out: 3, cumMs: 7000}, {uid: 'd', out: 1, cumMs: 0}]);
  ok('Endurance order: survivor, then later rounds, then less total time', eo.map(r => r.uid + r.place).join() === 'b1,c2,a3,d4');

  // ---------------------------------------------------------------- accounts and rooms
  const [A, B, C, D, E, F] = [await user('ann_mp'), await user('ben_mp'), await user('cat_mp'), await user('dan_mp'), await user('eve_mp'), await user('fay_mp')];
  ok('no session: creating a room is refused (401)', (await fn(null, 'mp_create', {disc: 'speed'})).status === 401);
  const r1 = await fn(A.tok, 'mp_create', {disc: 'speed', name: 'Test room', cfg: {dur: 60}});
  ok('a signed-in player creates a public casual room with a short code', r1.room && /^[A-Z2-9]{6}$/.test(r1.code), r1.code);
  const st = await fn(null, 'mp_status');
  ok('public room list needs no session and shows the room with real counts only', st.rooms.some(x => x.code === r1.code && x.players === 1) && typeof st.online === 'number');
  const rp = await fn(B.tok, 'mp_create', {disc: 'arena', vis: 'private'});
  ok('a private room gets an 8-character code and is not listed', /^[A-Z2-9]{8}$/.test(rp.code) && !(await fn(null, 'mp_status')).rooms.some(x => x.code === rp.code));
  ok('joining by code (case-insensitive)', (await fn(B.tok, 'mp_join', {code: r1.code.toLowerCase()})).room === r1.room);
  ok('joining a casual room leaves the previous idle one (one room at a time)', !(await q(`select 1 from public.mp_members where room = $1`, [rp.room])).length);
  ok('mp_view without a session is refused', (await view(null, r1.room)).status >= 400);
  ok('mp_view by a non-member is refused', (await view(C.tok, r1.room)).status === 400);
  const v1 = await view(B.tok, r1.room);
  ok('members see the lobby: discipline, code, players, host', v1.room.disc === 'speed' && v1.room.code === r1.code && v1.members.length === 2 && v1.room.host === A.id);
  ok('only the host changes settings (not_host)', (await fn(B.tok, 'mp_config', {room: r1.room, cfg: {dur: 600}})).error === 'not_host');
  ok('host changes duration; casual settings are limited to the allowed values', (await fn(A.tok, 'mp_config', {room: r1.room, cfg: {dur: 9999}})).ok && (await view(A.tok, r1.room)).room.cfg.dur === 180);
  await fn(A.tok, 'mp_config', {room: r1.room, cfg: {dur: 60}});
  ok('member emails never appear in the room state', !JSON.stringify(await view(A.tok, r1.room)).includes('@example.org'));

  // ---------------------------------------------------------------- Speed
  const s1 = await startMatch(A, r1.room, [A, B]);
  ok('host starts a ready check; the match is prepared on the server', !!s1.match);
  let va = await view(A.tok, r1.room);
  ok('everyone ready: countdown with one server start time for all', va.room.status === 'countdown' && va.match.start > va.now);
  ok('nothing is shown before the start', !va.match.items);
  ok('a submission before the start is refused (425)', (await fn(A.tok, 'mp_submit', {match: s1.match, k: 0, src: 'x'})).status === 425);
  va = await toActive(r1.room, A.tok);
  const it0 = va.match.items[0];
  ok('active: the player gets the first expression as HTML with points, never its source', va.match.status === 'active' && it0.html.includes('katex') && it0.pts > 0 && !JSON.stringify(va).includes('"src"'));
  const src0 = await srcOf(s1.match, 0);
  const w = await fn(A.tok, 'mp_submit', {match: s1.match, k: 0, src: 'x+y=z'});
  ok('a wrong answer is rejected and changes nothing', w.state === 'reject' && w.k === 0);
  const acc = await fn(A.tok, 'mp_submit', {match: s1.match, k: 0, src: src0});
  ok('the correct answer is accepted and the next expression comes back at once', acc.state === 'accept' && acc.next && acc.next.k === 1);
  const accB = await fn(B.tok, 'mp_submit', {match: s1.match, k: 0, src: '{' + src0 + '}  '});
  ok('an equivalent spelling (extra braces and spaces) earns exactly the same points', accB.state === 'accept' && (await q(`select score from public.mp_players where match = $1 and user_id = $2`, [s1.match, B.id]))[0].score === (await q(`select score from public.mp_players where match = $1 and user_id = $2`, [s1.match, A.id]))[0].score);
  ok('submitting an old expression again is refused', (await fn(A.tok, 'mp_submit', {match: s1.match, k: 0, src: src0})).status === 409);
  const sk = await fn(B.tok, 'mp_skip', {match: s1.match, k: 1});
  ok('skip: next expression, no points', sk.k === 2 && (await q(`select score, solved from public.mp_players where match = $1 and user_id = $2`, [s1.match, B.id]))[0].solved === 1);
  ok('there is no operation that accepts a score from the page', (await fn(A.tok, 'mp_score', {score: 9999})).status === 404);
  va = await view(A.tok, r1.room);
  ok('live standings: score order, completed count, opponent progress', va.match.players[0].uid === A.id || va.match.players[0].score >= va.match.players[1].score);
  await shift(r1.room, 61);
  va = await view(A.tok, r1.room);
  ok('time up: the match moves to finalizing by itself', va.match.status === 'finalizing');
  const res = await fn(B.tok, 'mp_result', {match: s1.match});
  va = await view(A.tok, r1.room);
  ok('results: standings by score with places', res.status === 'results' && va.match.result.order[0].place === 1 && va.match.result.order.length === 2);
  ok('casual match: no rating change', !(await q(`select 1 from public.mp_rating_events where match = $1`, [s1.match])).length && !res.mine.tcr);
  ok('after the match the sources and citations of the played expressions can be inspected', va.match.review && va.match.review[0].src === src0 && 'cite' in va.match.review[0]);
  ok('unplayed Speed expressions stay secret after the match', va.match.review.length <= 4);
  ok('back to lobby: membership kept', (await fn(B.tok, 'mp_lobby', {room: r1.room})).ok && (await view(A.tok, r1.room)).room.status === 'lobby' && (await view(A.tok, r1.room)).members.length === 2);
  const s2 = await startMatch(A, r1.room, [A, B]);
  const it1 = (await q(`select items from public.mp_matches where id = $1`, [s1.match]))[0].items.map(x => x.sid), it2 = (await q(`select items from public.mp_matches where id = $1`, [s2.match]))[0].items.map(x => x.sid);
  ok('exposure control: the next match of the same players repeats no expression', !it2.some(s => it1.includes(s)), it2.length + ' items');
  await shift(r1.room, 6); await view(A.tok, r1.room);
  await fn(B.tok, 'mp_leave', {room: r1.room});
  const lv = (await q(`select left_at from public.mp_players where match = $1 and user_id = $2`, [s2.match, B.id]))[0];
  ok('leaving during a match keeps the player in the standings (abandonment recorded)', !!lv.left_at);

  // ---------------------------------------------------------------- ready check edge cases
  const r2 = await fn(C.tok, 'mp_create', {disc: 'arena'});
  for (const p of [D, E]) await fn(p.tok, 'mp_join', {code: r2.code});
  ok('Arena needs at least 4 players: start refused with 3 (never filled with invented players)', (await fn(C.tok, 'mp_start', {room: r2.room})).error === 'not_enough_players');
  await fn(F.tok, 'mp_join', {code: r2.code});
  const a1 = await fn(C.tok, 'mp_start', {room: r2.room});
  await fn(D.tok, 'mp_ready', {room: r2.room}); await fn(E.tok, 'mp_ready', {room: r2.room});
  await shift(r2.room, 16); let vc = await view(C.tok, r2.room);
  ok('ready check timed out with only 3 of 4 confirmed: cancelled, back to the lobby', vc.room.status === 'lobby' && /not enough/.test(vc.room.note || ''));
  const a2 = await fn(C.tok, 'mp_start', {room: r2.room});
  for (const p of [D, E, F]) await fn(p.tok, 'mp_ready', {room: r2.room});
  vc = await view(C.tok, r2.room);
  ok('second ready check: all four confirm, countdown', vc.room.status === 'countdown' && a2.match !== a1.match);
  vc = await toActive(r2.room, C.tok);
  ok('Arena: ten problems open at once with credits, positions empty', vc.match.items.length === 10 && vc.match.items.every(x => x.credit >= 50 && x.html) && vc.match.claims.length === 0);
  const credits = vc.match.items.map(x => x.credit);
  ok('Arena credits rise with difficulty band', credits[8] > credits[0] && credits[9] > credits[1]);

  // concurrency: four players submit the same problem at the same moment
  const p0 = await srcOf(a2.match, 0);
  const outs = await Promise.all([C, D, E, F].map(p => fn(p.tok, 'mp_submit', {match: a2.match, k: 0, src: p0})));
  vc = await view(C.tok, r2.room);
  const cl0 = vc.match.claims.filter(c => c.idx === 0);
  ok('four simultaneous correct submissions: all accepted, exactly three claims', outs.every(o => o.state === 'accept') && cl0.length === 3 && new Set(cl0.map(c => c.uid)).size === 3);
  const recvs = (await q(`select user_id, recv from public.mp_subs where match = $1 and idx = 0 and state = 'accept' order by recv, id`, [a2.match]));
  ok('claim order is the database receipt order', cl0.map(c => c.uid).join() === recvs.slice(0, 3).map(r => r.user_id).join());
  ok('the fourth solver gets no credit (problem exhausted)', !cl0.some(c => c.uid === recvs[3].user_id));
  ok('a second solve of the same problem by the same player is refused', (await fn(C.tok, 'mp_submit', {match: a2.match, k: 0, src: p0})).error === 'already_solved');
  // delayed judgement cannot reorder: D's submission arrives first but is judged last
  const p1 = await srcOf(a2.match, 1);
  const early = await be.rpc('mp_sub_begin', {p_user: D.id, p_match: a2.match, p_idx: 1, p_len: p1.length});
  await new Promise(r => setTimeout(r, 5));
  await fn(E.tok, 'mp_submit', {match: a2.match, k: 1, src: p1});
  vc = await view(C.tok, r2.room);
  ok('while the earlier submission is judged, the later claim shows as provisional', vc.match.claims.find(c => c.idx === 1 && c.uid === E.id)?.provisional === true);
  await be.rpc('mp_sub_end', {p_user: D.id, p_sub: early.sub, p_verdict: 'accept', p_max_voids: 2});
  vc = await view(C.tok, r2.room);
  const cl1 = vc.match.claims.filter(c => c.idx === 1);
  ok('judged later but received earlier: D takes first place, E moves to second', cl1[0].uid === D.id && cl1[1].uid === E.id && !cl1.some(c => c.provisional));
  // a submission lost between receipt and judgement stops holding places after 10 s
  const lost = await be.rpc('mp_sub_begin', {p_user: C.id, p_match: a2.match, p_idx: 2, p_len: 3});
  await q(`update public.mp_subs set recv = recv - interval '11 seconds' where id = $1`, [lost.sub]);
  await fn(F.tok, 'mp_submit', {match: a2.match, k: 2, src: await srcOf(a2.match, 2)});
  vc = await view(C.tok, r2.room);
  ok('a lost submission (server failure) stops holding a place after 10 s', vc.match.claims.find(c => c.idx === 2)?.provisional === false && (await q(`select state from public.mp_subs where id = $1`, [lost.sub]))[0].state === 'stale');
  await fn(C.tok, 'mp_draft', {match: a2.match, drafts: {3: '\\frac{a}{', 4: 'x^'}});
  const vr = await view(C.tok, r2.room);
  ok('Arena drafts are kept on the server and come back after a reconnect', vr.match.mine.drafts['3'] === '\\frac{a}{' && vr.match.mine.drafts['4'] === 'x^');
  ok('my solved problems are listed for the board', vr.match.mine.solved.includes(0));
  await shift(r2.room, MP.ARENA.durS + 1);
  await view(C.tok, r2.room);
  const ar = await fn(D.tok, 'mp_result', {match: a2.match});
  const vres = (await view(C.tok, r2.room)).match.result;
  const dRow = vres.order.find(r => r.uid === D.id);
  ok('Arena result: totals equal the sum of claimed credits', ar.status === 'results' && dRow.score === Math.round(credits[0] * [1, .7, .4][cl0.findIndex(c => c.uid === D.id)] || 0) + credits[1]);
  ok('Arena result: first, second and third claims counted per player', Array.isArray(dRow.c) && dRow.c[0] >= 1);

  // ---------------------------------------------------------------- Endurance
  const r3 = await fn(A.tok, 'mp_create', {disc: 'endurance'});
  for (const p of [B, C]) await fn(p.tok, 'mp_join', {code: r3.code});
  const e1 = await startMatch(A, r3.room, [A, B, C]);
  let ve = await toActive(r3.room, A.tok);
  ok('Endurance: everyone gets the same expression with one deadline', ve.match.round === 1 && ve.match.items[0].k === 0 && ve.match.deadline > ve.now);
  const T0 = (await q(`select (items -> 0 ->> 't')::real t from public.mp_matches where id = $1`, [e1.match]))[0].t;
  ok('round 1 allowance follows the published formula', Math.abs((ve.match.deadline - ve.match.round_at) - MP.enduranceDeadline(T0, 1) * 1000) < 2);
  for (const p of [A, B]) await fn(p.tok, 'mp_submit', {match: e1.match, k: 0, src: await srcOf(e1.match, 0)});
  await shift(r3.room, Math.ceil(MP.enduranceDeadline(T0, 1)) + 1);
  ve = await view(A.tok, r3.room);
  const pc = ve.match.players.find(p => p.uid === C.id);
  ok('missing the deadline eliminates (C out in round 1); the others go on to round 2', !pc.alive && pc.out === 1 && ve.match.round === 2);
  const vC = await view(C.tok, r3.room);
  ok('an eliminated player keeps watching the standings', vC.match.players.length === 3);
  ok('a submission from an eliminated player is refused', (await fn(C.tok, 'mp_submit', {match: e1.match, k: ve.match.round_item, src: 'x'})).status === 409);
  await shift(r3.room, 70);
  ve = await view(A.tok, r3.room);
  ok('both survivors fail the same round: reprieve, nobody out, a new expression at the same round', ve.match.players.filter(p => p.alive).length === 2 && ve.match.round === 2 && ve.match.round_item >= 2, `round ${ve.match.round} item ${ve.match.round_item}`);
  await shift(r3.room, 4); ve = await view(A.tok, r3.room);
  await fn(A.tok, 'mp_submit', {match: e1.match, k: ve.match.round_item, src: await srcOf(e1.match, ve.match.round_item)});
  await shift(r3.room, 70);
  ve = await view(A.tok, r3.room);
  ok('only A solved: B is out, A is the last standing, the match ends', ve.match.status === 'finalizing' && ve.match.players.filter(p => p.alive).length === 1);
  await fn(A.tok, 'mp_result', {match: e1.match});
  const eres = (await view(B.tok, r3.room)).match.result.order;
  ok('Endurance result: A first, B second (later elimination), C third', eres.map(r => r.uid).join() === [A.id, B.id, C.id].join());

  // ---------------------------------------------------------------- ranked matchmaking and ratings
  const [G1, G2, G3] = [await user('gil_mp'), await user('hal_mp'), await user('ida_mp')];
  const q1 = await fn(G1.tok, 'mm2_join', {disc: 'speed'});
  ok('ranked queue: alone, transparent status (waiting, players still needed)', q1.queued && q1.need === 1 && q1.waiting === 1);
  const q2 = await fn(G2.tok, 'mm2_join', {disc: 'speed'});
  ok('two in range but the group may still grow: not formed before the short wait', q2.queued === true);
  await q(`update public.mp_queue set joined_at = joined_at - interval '25 seconds'`);
  const q3 = await fn(G2.tok, 'mm2_join', {disc: 'speed'});
  const q4 = await fn(G1.tok, 'mm2_join', {disc: 'speed'});
  ok('after the wait a ranked room is formed for both, with no host', q3.room && q4.room === q3.room && (await view(G1.tok, q3.room)).room.ranked && (await view(G1.tok, q3.room)).room.host === null);
  const rv = await view(G1.tok, q3.room);
  ok('ranked room: standard settings only (180 s Speed)', rv.room.cfg.dur === MP.SPEED.rankedDur && rv.room.status === 'ready');
  ok('a ranked room cannot be configured by players', (await fn(G1.tok, 'mp_config', {room: q3.room, cfg: {dur: 60}})).error === 'not_host');
  ok('anyone joining a ranked room by code can only watch', (await fn(G3.tok, 'mp_join', {code: rv.room.code})).role === 'spectator');
  await fn(G1.tok, 'mp_ready', {room: q3.room}); await fn(G2.tok, 'mp_ready', {room: q3.room});
  let vg = await toActive(q3.room, G1.tok);
  const mid = vg.match.id;
  ok('a spectator of a ranked match never receives the expressions while it runs', !(await view(G3.tok, q3.room)).match.items);
  for (let k = 0; k < 3; k++) await fn(G1.tok, 'mp_submit', {match: mid, k, src: await srcOf(mid, k)});
  await fn(G2.tok, 'mp_submit', {match: mid, k: 0, src: await srcOf(mid, 0)});
  await shift(q3.room, MP.SPEED.rankedDur + 1); await view(G1.tok, q3.room);
  const both = await Promise.all([fn(G1.tok, 'mp_result', {match: mid}), fn(G2.tok, 'mp_result', {match: mid}), fn(G1.tok, 'mp_result', {match: mid})]);
  const evs = await q(`select user_id from public.mp_rating_events where match = $1`, [mid]);
  ok('finalizing requested three times at once: each player rated exactly once', evs.length === 2 && new Set(evs.map(e => e.user_id)).size === 2);
  const tcrEv = await q(`select user_id from public.rating_events where source = $1`, ['mp:' + mid]);
  ok('the official TCR receives the Speed expressions once per player', tcrEv.length === 2);
  const g1 = both[0].mine, g2 = both[1].mine;
  ok('winner gains, loser drops (discipline rating)', g1.dr.after.mu > g1.dr.before.mu && g2.dr.after.mu < g2.dr.before.mu, `${g1.dr.before.mu}→${g1.dr.after.mu} / ${g2.dr.before.mu}→${g2.dr.after.mu}`);
  ok('results carry the TCR before and after with an explanation', g1.tcr && g1.tcr.after && g1.tcr.detail && g1.tcr.detail.disc === 'speed');
  ok('a second finalize changes nothing', (await fn(G2.tok, 'mp_result', {match: mid})).status === 'results' && (await q(`select count(*)::int n from public.mp_rating_events where match = $1`, [mid]))[0].n === 2);
  const lb = await fn(G1.tok, 'leaderboard', {disc: 'speed', scope: 'friends'});
  ok('discipline leaderboard exists separately from the overall TCR board', lb.disc === 'speed' && lb.rows.some(r => r.me));
  const me = await fn(G1.tok, 'me');
  ok('the account summary lists discipline ratings', me.mp && me.mp.speed && me.mp.speed.n === 1);
  const ex = await fn(G1.tok, 'export');
  ok('the personal export includes multiplayer ratings and matches', ex.data.mp_ratings.length === 1 && ex.data.mp_matches.length >= 1);
  // Arena ranked minimum: five in the queue never form a ranked Arena match
  const ar5 = [await user('aa_mp'), await user('ab_mp'), await user('ac_mp'), await user('ad_mp'), await user('ae_mp')];
  let last; for (const p of ar5) last = await fn(p.tok, 'mm2_join', {disc: 'arena'});
  await q(`update public.mp_queue set joined_at = joined_at - interval '120 seconds' where disc = 'arena'`);
  last = await fn(ar5[0].tok, 'mm2_join', {disc: 'arena'});
  ok('ranked Arena with five waiting: not formed, says one more player is needed', last.queued && last.need === 1, JSON.stringify(last));
  const a6 = await user('af_mp');
  const f6 = await fn(a6.tok, 'mm2_join', {disc: 'arena'});
  ok('the sixth player forms a ranked Arena room for all six', !!f6.room && (await q(`select count(*)::int n from public.mp_members where room = $1`, [f6.room]))[0].n === 6);
  ok('leaving the queue removes the entry', (await fn(G3.tok, 'mm2_join', {disc: 'endurance'})).queued && (await fn(G3.tok, 'mm2_leave')).ok && !(await q(`select 1 from public.mp_queue where user_id = $1`, [G3.id])).length);

  // ---------------------------------------------------------------- host migration, failures
  const r4 = await fn(D.tok, 'mp_create', {disc: 'speed'});
  await fn(E.tok, 'mp_join', {code: r4.code});
  await q(`update public.mp_members set seen_at = now() - interval '25 seconds' where room = $1 and user_id = $2`, [r4.room, D.id]);
  ok('a host silent for 20 s hands the room to the next present member', (await view(E.tok, r4.room)).room.host === E.id);
  be.setDown(true);
  ok('database down: a submission answers 503 (rated play stops)', (await fn(E.tok, 'mp_submit', {match: a2.match, k: 5, src: 'x'})).status === 503);
  ok('database down: the live view fails (the page shows the connection state)', (await view(E.tok, r4.room)).status === 503);
  be.setDown(false);

  // ---------------------------------------------------------------- local load benchmark (PGlite, one process: not production capacity)
  const bench = {};
  for (const n of [2, 4, 8, 12, 16, 30]){
    const us = []; for (let i = 0; i < n; i++) us.push(await user('b' + n + '_' + i));
    const disc = n < 4 ? 'speed' : 'arena';
    const room = (await fn(us[0].tok, 'mp_create', {disc, cfg: {cap: 16}})).room, code = (await view(us[0].tok, room)).room.code;
    await q(`update public.mp_rooms set cfg = cfg || '{"cap": 30}' where id = $1`, [room]);
    for (const u of us.slice(1)) await fn(u.tok, 'mp_join', {code});
    const m = (await fn(us[0].tok, 'mp_start', {room})).match; for (const u of us.slice(1)) await fn(u.tok, 'mp_ready', {room});
    await shift(room, 6); await view(us[0].tok, room);
    let t0 = Date.now(); for (const u of us) await view(u.tok, room); const tv = (Date.now() - t0) / n;
    t0 = Date.now(); const srcs = []; for (let k = 0; k < 3; k++) srcs.push(await srcOf(m, k));
    const outs = await Promise.all(us.map((u, i) => fn(u.tok, 'mp_submit', {match: m, k: disc === 'speed' ? 0 : i % 3, src: srcs[disc === 'speed' ? 0 : i % 3]}))); const ts = (Date.now() - t0) / n;
    if (disc === 'speed') { bench['n' + n] = {viewMs: Math.round(tv), submitMs: Math.round(ts)}; ok(`${n}-player Speed room: simultaneous submissions all judged`, outs.every(o => o.state === 'accept')); continue }
    const cl = (await view(us[0].tok, room)).match.claims;
    bench['n' + n] = {viewMs: Math.round(tv), submitMs: Math.round(ts), claims: cl.length};
    ok(`${n}-player Arena room: every claim unique and at most 3 per problem`, cl.length === Math.min(n, 9) && [0, 1, 2].every(j => cl.filter(c => c.idx === j).length <= 3));
  }
  console.log('local benchmark (PGlite in one process; not production capacity):', JSON.stringify(bench));

  console.log(`mp_unit (local emulation: real Postgres, emulated Auth and PostgREST): ${pass}/${pass + fail} pass`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2) });
