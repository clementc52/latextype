// Browser checks for the multiplayer screens (mp-ui-1): homepage with the three disciplines, the TCR gate for ranked
// play, peer rooms still reachable, casual Speed room from creation to results in two browsers, an Arena match with
// four browsers (board, claims seen by others, drafts kept across a reload), Endurance elimination and spectating,
// ranked matchmaking with a transparent queue.
// LOCAL EMULATION of the backend (server/test/emu.js): real Edge Function handlers on a real Postgres (PGlite), emulated
// Auth and PostgREST. Time is advanced by shifting stored timestamps. Not evidence about the deployed project.
// Serve the repo root (python3 -m http.server 8766) and run:
//   NODE_PATH=/home/user/work/node_modules node server/test/t32_multiplayer.js [url]
const puppeteer = require(process.env.PUPPETEER || '/home/user/work/node_modules/puppeteer-core');
const {makeBackend} = require('./emu.js');
const W = ms => new Promise(r => setTimeout(r, ms)); const R = [];
const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, i ? '· ' + String(i).slice(0, 300) : '') };
const URL = process.argv[2] || 'http://localhost:8766/', SHOTS = process.env.SHOTS || '';
const SB = 'https://emulated-project.supabase.co';
const GATE = 'A verified account is required. This mode contributes to your TeX Competitive Rating. Please register or sign in with a verified email address to participate in official competition.';
(async () => {
  const be = await makeBackend({items: 4});
  const b = await puppeteer.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server']});
  const errs = [];
  async function page(w = 1280){
    const ctx = await b.createBrowserContext(), p = await ctx.newPage();
    await p.setViewport({width: w, height: 1000}); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
    await p.setRequestInterception(true);
    p.on('request', async rq => {
      if (!rq.url().startsWith(SB)) return rq.continue();
      const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, apikey', 'access-control-allow-methods': 'POST, OPTIONS'};
      if (rq.method() === 'OPTIONS') return rq.respond({status: 204, headers: cors, body: ''});
      try { const [st, body] = await be.handle(rq.url(), rq.method(), rq.headers(), rq.postData()); rq.respond({status: st, headers: cors, contentType: 'application/json', body: body == null ? '' : JSON.stringify(body)}) }
      catch { rq.respond({status: 500, headers: cors, body: '{}'}) }
    });
    await p.evaluateOnNewDocument(sb => { window.LTX_CONFIG = {supabaseUrl: sb, supabaseAnonKey: 'publishable-test-key'} }, SB);
    await p.goto(URL, {waitUntil: 'networkidle0'}); await p.evaluate(() => { localStorage.clear(); sessionStorage.clear() }); await p.reload({waitUntil: 'networkidle0'}); await W(800);
    return p;
  }
  async function signUp(p, email, name){
    await p.evaluate(e => Account.sendCode(e, true), email); await W(200);
    const code = be.sent.filter(x => x.email === email).pop().code;
    await p.evaluate((e, c) => Account.verify(e, c), email, code); await W(300);
    await p.evaluate(n => Account.setUsername(n), name); await W(400);
  }
  const ev = (p, f, a) => p.evaluate(f, a), shot = async (p, n) => { if (SHOTS) await p.screenshot({path: `${SHOTS}/${n}.png`}) };
  const txt = p => ev(p, () => document.getElementById('mpx').innerText);
  const q = async (sql, a = []) => (await be.db.query(sql, a)).rows;
  async function shift(room, s){
    const iv = `${s} seconds`;
    await q(`update public.mp_rooms set ready_until = ready_until - $2::interval, updated_at = updated_at - $2::interval where id = $1`, [room, iv]);
    const m = (await q(`select match_id from public.mp_rooms where id = $1`, [room]))[0].match_id; if (!m) return;
    await q(`update public.mp_matches set start_at = start_at - $2::interval, end_at = end_at - $2::interval, round_at = round_at - $2::interval, round_deadline = round_deadline - $2::interval where id = $1`, [m, iv]);
    await q(`update public.mp_players set k_at = k_at - $2::interval where match = $1`, [m, iv]);
    await q(`update public.mp_subs set recv = recv - $2::interval where match = $1`, [m, iv]);
  }
  const roomOf = p => ev(p, () => MPUI.state.room);
  const matchOf = async room => (await q(`select match_id from public.mp_rooms where id = $1`, [room]))[0].match_id;
  const srcAt = async (m, k) => (await q(`select items -> $2::int ->> 'src' s from public.mp_matches where id = $1`, [m, k]))[0].s;
  const typeIn = async (p, s) => { await p.focus('#mx-inp'); await p.evaluate(v => { const t = document.getElementById('mx-inp'); t.value = v; t.dispatchEvent(new Event('input', {bubbles: true})) }, s) };

  // ---------------------------------------------------------------- guest: homepage and gate
  const g = await page();
  await g.click('#g-mode button[data-v=multi]'); await W(600);
  let t = await txt(g);
  ok('multiplayer opens the new homepage with three disciplines and their lines', /Speed/.test(t) && /Outtype everyone\./.test(t) && /Be the last standing\./.test(t) && /Every problem is a race\./.test(t), t.slice(0, 200));
  ok('each discipline card has its own icon', await ev(g, () => document.querySelectorAll('#mpx .mx-card svg').length === 3));
  ok('ranked shows a Find match button and no filler line (ported: filler removed)', !/Verified accounts/.test(t) && !/nobody searching/.test(t) && /Find Speed match/.test(t));
  await shot(g, 'm1_home_guest');
  await g.click('#mpx .mx-card[data-disc=arena]'); await W(200);
  t = await txt(g);
  ok('choosing Arena shows its ranked player range 6–16 (ported: shorter text)', /players 6–16/.test(t) && /Find Arena match/.test(t));
  await g.click('#mx-find'); await W(400);
  const gate = await ev(g, () => ({h: document.querySelector('#gate h2')?.textContent, p: document.querySelector('#gate p')?.textContent, b: [...document.querySelectorAll('#gate button')].map(x => x.textContent)}));
  ok('a guest asking for ranked play gets the gate before anything starts, with the new wording', gate.h === 'A verified account is required' && gate.p === GATE, gate.p);
  ok('the gate offers Create free account, Sign in, Continue unrated', gate.b.join('|') === 'Create free account|Sign in|Continue unrated', gate.b.join('|'));
  await shot(g, 'm2_gate');
  await g.click('#gate button[data-g=unrated]'); await W(400);
  t = await txt(g);
  ok('Continue unrated: back to the multiplayer homepage in casual, never a silent ranked start', /Create room/.test(t) && !(await q(`select 1 from public.mp_queue`)).length);
  await g.click('#mx-create'); await W(300);
  ok('a casual server room needs a free account; peer rooms stay available without one', /free account is needed for server rooms/.test(await txt(g)) && /peer room/.test(await txt(g)));
  await g.click('#mx-legacy'); await W(400);
  ok('peer rooms (no account, unrated) still open from here', await ev(g, () => !document.getElementById('mp-out').hidden && document.body.classList.contains('view-browser')));
  await g.click('#mp-new-srv'); await W(300);
  ok('and the way back to the new multiplayer is one click', await ev(g, () => document.body.classList.contains('view-mpx')));

  // ---------------------------------------------------------------- casual Speed room, two browsers
  const p1 = await page(), p2 = await page();
  await signUp(p1, 'm1@example.org', 'mia_one'); await signUp(p2, 'm2@example.org', 'max_two');
  for (const p of [p1, p2]){ await p.click('#g-mode button[data-v=multi]'); await W(400) }
  await p1.click('#mpx .btns.mx-tog button[data-rk="0"]'); await W(150);
  await p1.select('#mx-dur', '60'); await p1.click('#mx-create'); await W(1200);
  t = await txt(p1);
  const code = await ev(p1, () => document.querySelector('.mx-code')?.textContent);
  ok('creating a room opens its lobby with the code, copy buttons and settings', /^[A-Z2-9]{6}$/.test(code || '') && /copy invite link/.test(t) && /room settings/.test(t), code);
  ok('the lobby says how many more players are needed', /1 more player needed/.test(t));
  await shot(p1, 'm3_lobby_alone');
  await p2.type('#mx-code', code.toLowerCase()); await p2.click('#mx-joinb'); await W(1500);
  await W(2200);
  t = await txt(p1);
  ok('the second player appears in the host\'s lobby', /max_two/.test(t) && /players 2\//.test(t));
  await p1.click('#mx-start'); await W(1000);
  ok('ready check: the other player sees a ready button with a countdown', /Ready check/.test(await txt(p2)));
  await p2.click('#mx-ready'); await W(2500);
  ok('everyone ready: both see the countdown', /Speed/.test(await txt(p1)) && await ev(p1, () => !!document.querySelector('.mx-cd')));
  const room = await roomOf(p1), m = await matchOf(room);
  await shift(room, 6); await W(2500);
  const live = await ev(p1, () => ({eq: !!document.querySelector('#mx-eq .katex'), timer: document.getElementById('mx-timer')?.textContent, inp: !!document.getElementById('mx-inp')}));
  ok('live Speed screen: drawn expression, big timer, answer box', live.eq && /^\d:\d\d$/.test(live.timer || '') && live.inp, JSON.stringify(live));
  const s0 = await srcAt(m, 0);
  ok('the expression\'s source is nowhere in the page while it is live', !(await ev(p1, () => document.documentElement.outerHTML)).includes(s0) || s0.length < 6);
  await typeIn(p1, s0); await W(1800);
  const st1 = await ev(p1, () => ({stat: document.getElementById('mx-stat')?.innerText, k: MPUI.state.v.match.items[0].k}));
  ok('typing the correct answer moves on by itself (no Enter): score and next expression', st1.k === 1 && /score/.test(st1.stat), JSON.stringify(st1));
  await shot(p1, 'm4_speed_live');
  // (new, after the owner could not type normally) real key-by-key typing while polls and the other player's answers repaint the screen
  await p1.click('#mx-inp');
  const typing = p1.keyboard.type('\\langle a+b \\rangle \\cdot \\frac{x}{y}', {delay: 140});
  await W(900); await typeIn(p2, s0); await typing; await W(400);
  const typed = await ev(p1, () => ({v: document.getElementById('mx-inp').value, c: document.getElementById('mx-inp').selectionStart, f: document.activeElement?.id}));
  ok('(new) real typing during live updates: every key lands in order, the caret stays at the end, focus stays in the box', typed.v === '\\langle a+b \\rangle \\cdot \\frac{x}{y}' && typed.c === typed.v.length && typed.f === 'mx-inp', JSON.stringify(typed));
  await ev(p1, () => { const t = document.getElementById('mx-inp'); t.value = ''; t.dispatchEvent(new Event('input', {bubbles: true})) });
  await W(2200);
  ok('the opponent\'s standings show the new score', /mia_one/.test(await ev(p2, () => document.getElementById('mx-side')?.innerText || '')) && (await ev(p2, () => MPUI.state.v.match.players.find(x => x.name === 'mia_one').score)) > 0);
  await typeIn(p2, 'x+1'); await p2.keyboard.press('Enter'); await W(1200);
  ok('a wrong answer sent with Enter gets a plain note and changes nothing', /draws something different/.test(await ev(p2, () => document.getElementById('mx-note')?.textContent || '')));
  await shift(room, 62); await W(4500);
  t = await txt(p2);
  ok('time up: both see the results with standings and their place', /results/.test(t) && /Winner: mia_one/.test(t), t.slice(0, 300));
  ok('results list every played expression with its source and paper', await ev(p2, () => document.querySelectorAll('.mx-rev').length >= 1 && /arXiv:|code/.test(document.querySelector('.mx-rev').innerHTML)));
  await shot(p2, 'm5_speed_results');
  await p1.click('#mx-lobby'); await W(2500);
  ok('back to the lobby with the same members', /max_two/.test(await txt(p1)) && /Start ready check/.test(await txt(p1)));

  // ---------------------------------------------------------------- Arena, four browsers
  const p3 = await page(), p4 = await page();
  await signUp(p3, 'm3@example.org', 'ned_three'); await signUp(p4, 'm4@example.org', 'ola_four');
  await p1.select('#mx-rdisc', 'arena'); await W(1500);
  for (const p of [p3, p4]){ await p.click('#g-mode button[data-v=multi]'); await W(300); await p.type('#mx-code', code); await p.click('#mx-joinb'); await W(1200) }
  await W(2200);
  ok('Arena room: four players listed, the start button is enabled', /players 4\//.test(await txt(p1)) && await ev(p1, () => !document.getElementById('mx-start').disabled));
  await p1.click('#mx-start'); await W(800);
  for (const p of [p2, p3, p4]) { await W(1200); await p.click('#mx-ready').catch(() => {}) }
  await W(2500);
  const ar = await roomOf(p1), am = await matchOf(ar);
  await shift(ar, 6); await W(2600);
  const board = await ev(p3, () => ({n: document.querySelectorAll('.mx-prob').length, txt: document.querySelector('.mx-board')?.innerText}));
  ok('Arena board: ten problems A–J with credit and three empty places each', board.n === 10 && /level 1/.test(board.txt) && /1 —/.test(board.txt), board.n);
  await shot(p3, 'm6_arena_live');
  await typeIn(p1, await srcAt(am, 0)); await W(1500);
  await W(2200);
  const seen = await ev(p3, () => document.querySelector('.mx-prob[data-prob="0"]')?.innerText || '');
  ok('another player\'s claim on problem A appears on everyone\'s board with its place', /1 mia_one/.test(seen), seen);
  await p3.focus('#mx-inp'); await p3.keyboard.down('Alt'); await p3.keyboard.press('KeyC'); await p3.keyboard.up('Alt'); await W(300);
  ok('Alt+C switches to problem C instantly', await ev(p3, () => MPUI.state.cur === 2));
  await typeIn(p3, '\\frac{a}{'); await W(200);
  await p3.keyboard.down('Alt'); await p3.keyboard.press('KeyD'); await p3.keyboard.up('Alt'); await W(200);
  await p3.keyboard.down('Alt'); await p3.keyboard.press('KeyC'); await p3.keyboard.up('Alt'); await W(200);
  ok('each problem keeps its own draft when switching', await ev(p3, () => document.getElementById('mx-inp').value === '\\frac{a}{'));
  await W(8600);                                                  // drafts are saved to the server every 8 s
  await p3.reload({waitUntil: 'networkidle0'}); await W(800);
  await p3.click('#g-mode button[data-v=multi]'); await W(3000);
  await p3.keyboard.down('Alt'); await p3.keyboard.press('KeyC'); await p3.keyboard.up('Alt'); await W(300);
  ok('after a reload the player is back in the match and the draft of problem C is restored', await ev(p3, () => MPUI.state.screen === 'live' && document.getElementById('mx-inp')?.value === '\\frac{a}{'));
  ok('full scoreboard is available under the standings', await ev(p3, () => /full scoreboard/.test(document.getElementById('mx-side').innerText)));
  await shift(ar, 301); await W(4500);
  t = await txt(p4);
  ok('Arena results: credit, first/second/third claims, full scoreboard', /credit/.test(t) && /1st/.test(t) && /full scoreboard/.test(t) && /Winner: mia_one/.test(t), t.slice(0, 200));
  await shot(p4, 'm7_arena_results');

  // ---------------------------------------------------------------- Endurance: elimination becomes spectating
  await p1.click('#mx-lobby'); await W(2000);
  await p1.select('#mx-rdisc', 'endurance'); await W(1500);
  await p1.click('#mx-start'); await W(800);
  for (const p of [p2, p3, p4]) { await W(1000); await p.click('#mx-ready').catch(() => {}) }
  await W(2500);
  const er = await roomOf(p1), em = await matchOf(er);
  await shift(er, 6); await W(2600);
  const en = await ev(p2, () => ({timer: document.getElementById('mx-timer')?.textContent, stat: document.getElementById('mx-stat')?.innerText, next: document.getElementById('mx-next')?.textContent}));
  ok('Endurance screen: countdown, round, remaining, allowance and the next allowances', /^\d+\.\d$/.test(en.timer || '') && /round/.test(en.stat) && /remaining/.test(en.stat) && /next four/.test(en.next || ''), JSON.stringify(en));
  await shot(p2, 'm8_endurance_live');
  const e0 = await srcAt(em, 0);
  for (const p of [p1, p3, p4]) await typeIn(p, e0);
  await W(2000);
  ok('after solving, a calm wait state until the round ends', /Cleared round 1/.test(await txt(p1)));
  const T0 = (await q(`select (items -> 0 ->> 't')::real t from public.mp_matches where id = $1`, [em]))[0].t;
  await shift(er, Math.ceil(require('../../mp.js').enduranceDeadline(T0, 1)) + 1); await W(3000);
  t = await txt(p2);
  ok('missing the deadline: out, and now watching', /Out in round 1/.test(t) && /watching/.test(t), t.slice(0, 200));
  await shot(p2, 'm9_endurance_out');
  await p1.click('#mx-leave').catch(() => {});

  // ---------------------------------------------------------------- ranked queue
  const p5 = await page(), p6 = await page();
  await signUp(p5, 'm5@example.org', 'pat_five'); await signUp(p6, 'm6@example.org', 'quin_six');
  for (const p of [p5, p6]){ await p.click('#g-mode button[data-v=multi]'); await W(300) }
  await p5.click('#mx-find'); await W(300);
  const pop5 = await ev(p5, () => (document.querySelector('.tcrpop')?.innerText || '') + '|' + (document.querySelector('#mpx h2')?.textContent || ''));
  ok('(new) a verified player gets the small TCR reminder before joining the ranked queue', /TCR-contributing match/.test(pop5) && /Multiplayer$/.test(pop5), pop5);
  await p5.click('#tcrpop-nr'); await p5.click('#tcrpop-ok'); await W(1200);
  t = await txt(p5);
  ok('ranked queue: transparent status, players still needed, cancel and other disciplines', /1 more player needed/.test(t) && /Cancel/.test(t) && /Search Endurance instead/.test(t), t.slice(0, 200));
  await shot(p5, 'm10_queue');
  await p6.click('#mx-find'); await W(300); await p6.click('#tcrpop-ok'); await W(900);
  await q(`update public.mp_queue set joined_at = joined_at - interval '30 seconds'`);
  await W(7000);
  t = await txt(p5);
  ok('two players matched: a ranked room with a ready check, no host, no settings (ported: shorter room line)', /Ranked speed/.test(t) && !/official TCR/.test(t) && /Ready check/.test(t), t.slice(0, 200));

  await ev(p1, () => document.querySelector('#nav-board').click()); await W(1200);
  await ev(p1, () => document.querySelector('#acctv button[data-lbd=speed]').click()); await W(1200);
  const lb = await ev(p1, () => { document.querySelector('#acctv details').open = true; return document.getElementById('acctv').innerText });
  ok('(ported: ux-2) leaderboards: overall TCR plus separate Speed, Endurance and Arena boards; ordering explained under who is listed', /TCR/.test(lb) && /Speed/.test(lb) && /Endurance/.test(lb) && /Arena/.test(lb) && /conservative/.test(lb), lb.slice(0, 200));
  await ev(p1, () => AcctUI.go('profile')); await W(1200);
  ok('(ported: ux-2) profile lists the multiplayer ratings separately from the TCR', /multiplayer ratings/i.test(await ev(p1, () => document.getElementById('acctv').innerText)));
  await ev(p1, () => AcctUI.go('ranked')); await W(800);
  await ev(p1, () => document.querySelector('#acctv [data-a=p-mp-arena]').click()); await W(1200);
  ok('(new: ux-2) ranked Arena on the ranked screen opens multiplayer with Arena and ranked rules', await ev(p1, () => document.body.classList.contains('view-mpx') && MPUI.state.disc === 'arena' && MPUI.state.ranked));
  ok('no page errors', !errs.length, errs.join(' | '));
  console.log(`t32_multiplayer (local emulation): ${R.filter(Boolean).length}/${R.length} pass`);
  await b.close(); process.exit(R.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2) });
