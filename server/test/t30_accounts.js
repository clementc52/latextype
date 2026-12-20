// Browser checks for accounts and the TCR gate (acct-1, acct-ui-1), in real headless Chrome on the real page.
// Part A: the page with no backend configured (config.js values blanked by injection): TCR-affecting modes must be closed (fail closed)
//         while practice, casual survival, casual rooms and Learn stay open. No mocks.
// Part B: LOCAL EMULATION of the backend (server/test/emu.js): the page's requests to the Supabase URL are answered
//         by the real Edge Function handlers on a real Postgres with the repository's migration; only Supabase Auth
//         (email codes, sessions) is emulated. Covers sign-up by code, the gate's return to the intended activity,
//         a server-run rated survival run, sign-out, enumeration-safe messages, outage, export and deletion.
// Serve the repo root (python3 -m http.server 8766) and run:
//   NODE_PATH=/home/user/work/node_modules node server/test/t30_accounts.js [url]
const puppeteer = require(process.env.PUPPETEER || '/home/user/work/node_modules/puppeteer-core');
const {makeBackend} = require('./emu.js');
const W = ms => new Promise(r => setTimeout(r, ms)); const R = [];
const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, i ? '· ' + String(i).slice(0, 300) : '') };
const URL = process.argv[2] || 'http://localhost:8766/', SHOTS = process.env.SHOTS || '';
const SB = 'https://emulated-project.supabase.co';
// gate wording changed by the owner on 2026-12-18 (multiplayer redesign); the previous wording is in git history (ported)
const GATE_TEXT = 'A verified account is required. This mode contributes to your TeX Competitive Rating. Please register or sign in with a verified email address to participate in official competition.';
(async () => {
  const b = await puppeteer.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server']});
  const p = await b.newPage(); await p.setViewport({width: 1280, height: 1000}); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.evaluateOnNewDocument(() => { window.LTX_CONFIG = {supabaseUrl: '', supabaseAnonKey: ''} });
  const ev = (f, a) => p.evaluate(f, a), shot = async n => { if (SHOTS) await p.screenshot({path: `${SHOTS}/${n}.png`}) };
  const vis = sel => ev(s => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0 }, sel);
  const gate = () => ev(() => { const g = document.getElementById('gate'); return {shown: document.body.classList.contains('view-gate') && !g.hidden, h: g.querySelector('h2')?.textContent, p: g.querySelector('p')?.textContent.replace(/\s+/g, ' ').trim(),
    btns: [...g.querySelectorAll('button')].map(x => [x.textContent.trim(), x.disabled]), note: g.querySelector('[role=status]')?.textContent || ''} });
  async function mode(v){ await p.click(`#g-mode button[data-v=${v}]`); await W(400) }
  async function sfmt(v){ await p.click(`#g-sfmt button[data-v=${v}]`); await W(400) }

  // ---------------------------------------------------------------- A. no backend (the page as deployed now)
  await p.goto(URL, {waitUntil: 'networkidle0'}); await ev(() => { localStorage.clear(); sessionStorage.clear() }); await p.reload({waitUntil: 'networkidle0'}); await W(600);
  // (ported: ux-2 header) with no account service the header offers no sign-up, ranked or leaderboard links: nothing there would work
  ok('(ported: ux-2) A: with no backend the header shows no sign up / log in / ranked / leaderboards (they would lead nowhere)', await ev(() => ['acct-b', 'acct-login', 'nav-ranked', 'nav-board'].every(id => document.getElementById(id).hidden)) && await vis('header .acct'));
  await mode('survival'); await sfmt('rated');
  let g = await gate();
  ok('A: rated survival without an account: the game area is replaced by the gate', g.shown && !(await vis('#stage')) && !(await vis('#blindbox')) && !(await vis('#b-start')));
  ok('A: the gate says "A verified account is required" with the owner\'s wording (ported: new wording)', g.h === 'A verified account is required' && g.p === GATE_TEXT, g.p);
  ok('A: three choices: Create free account, Sign in, Continue unrated', JSON.stringify(g.btns.map(x => x[0])) === '["Create free account","Sign in","Continue unrated"]');
  ok('(ported: ux-2 wording) A: with no backend, registration is unavailable and says so (fail closed, not a dead end)', g.btns[0][1] && g.btns[1][1] && !g.btns[2][1] && /not available/.test(g.note), g.note);
  ok('A: no rated attempt was created behind the gate', await ev(() => !JSON.parse(localStorage.getItem('ltx-rated') || '{"attempts":[]}').attempts.length));
  await shot('a1_gate_no_backend');
  await p.click('#gate button[data-g=unrated]'); await W(500);
  const un = await ev(() => ({sfmt: __ltx.cfg.sfmt, view: document.body.className, start: document.getElementById('b-start').textContent, msg: document.getElementById('msg').textContent}));
  ok('A: Continue unrated is an explicit switch to casual survival, and says so', un.sfmt === 'standard' && /view-config/.test(un.view) && /^start/.test(un.start) && /casual survival/.test(un.msg), JSON.stringify(un));
  await p.reload({waitUntil: 'networkidle0'}); await W(500); await sfmt('rated');
  await ev(() => { const b = document.getElementById('b-start'); b.style.display = 'inline-block'; b.disabled = false; b.click() }); await W(500);
  ok('A: forcing the hidden start button still starts nothing rated (the start path re-checks the gate)', (await gate()).shown && await ev(() => !__ltx.runCfg || !__ltx.runCfg.rated));
  await mode('practice'); await W(800);
  await ev(() => { if (__ltx.G.state === 'CONFIGURATION') document.getElementById('b-start').click() }); await W(800);   // (ported: practice now starts on "start session")
  ok('A: practice works without an account', await ev(() => !!document.querySelector('#eq .katex')) && await vis('#inp'));
  await mode('learn'); await W(800);
  ok('A: Learn works without an account', await ev(() => !!document.querySelector('#lesson [data-ask], #ls-eq .katex')));
  await mode('multi'); await W(500);
  await ev(() => { document.getElementById('mp-cfgpanel').hidden = false; document.querySelector('#nc-rules button[data-v=ranked]').click() }); await W(400);
  g = await gate();
  ok('A: choosing ranked rules for a room opens the same gate', g.shown && g.h === 'A verified account is required');
  await p.click('#gate button[data-g=unrated]'); await W(400);
  ok('A: Continue unrated from rooms keeps casual rules', await ev(() => document.querySelector('#nc-rules button.on')?.dataset.v === 'casual'));
  await ev(() => AcctUI.open('create')); await W(300);
  ok('(ported: ux-2 wording) A: the account page says accounts are not available, and what still works', /not available/.test(await ev(() => document.getElementById('acctv').innerText)) && /Practice, Learn and casual play work without one/.test(await ev(() => document.getElementById('acctv').innerText)));
  await p.keyboard.press('Escape'); await W(300);

  // ---------------------------------------------------------------- B. local emulation of the backend
  const be = await makeBackend({items: 2});
  let outage = false;
  await p.setRequestInterception(true);
  p.on('request', async rq => {
    if (!rq.url().startsWith(SB)) return rq.continue();
    const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, apikey', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS'};
    if (rq.method() === 'OPTIONS') return rq.respond({status: 204, headers: cors, body: ''});
    if (outage) return rq.respond({status: 503, headers: cors, contentType: 'application/json', body: '{"error":"unavailable"}'});
    try { const [st, body] = await be.handle(rq.url(), rq.method(), rq.headers(), rq.postData()); rq.respond({status: st, headers: cors, contentType: 'application/json', body: body == null ? '' : JSON.stringify(body)}) }
    catch (e) { rq.respond({status: 500, headers: cors, body: '{}'}) }
  });
  await p.evaluateOnNewDocument(sb => { window.LTX_CONFIG = {supabaseUrl: sb, supabaseAnonKey: 'publishable-test-key'} }, SB);
  await p.goto(URL, {waitUntil: 'networkidle0'}); await ev(() => { localStorage.clear(); sessionStorage.clear() }); await p.reload({waitUntil: 'networkidle0'}); await W(800);
  ok('B: the page finds the backend and its capabilities', await ev(() => Account.state().backend === 'up' && Account.state().caps.survival === true));
  await mode('survival'); await sfmt('rated'); await W(300);
  g = await gate();
  ok('B: signed out: the gate offers Create free account and Sign in', g.shown && !g.btns[0][1] && !g.btns[1][1], JSON.stringify(g.btns));
  await p.click('#gate button[data-g=create]'); await W(300);
  ok('B: Create free account opens registration by email', await ev(() => document.body.classList.contains('view-account') && !!document.getElementById('av-email')));
  await p.type("#av-email", "Learner@Example.org"); await p.keyboard.press("Enter"); await W(600);
  const m1 = await ev(() => document.getElementById('av-msg').textContent);
  ok('B: a 6-digit code is sent; the message does not reveal whether the address exists', /If this address can be registered/.test(m1) && be.sent.length === 1 && be.sent[0].email === 'learner@example.org', m1);
  await p.type('#av-code', '000000'); await p.keyboard.press('Enter'); await W(500);
  ok('B: a wrong code is refused with a plain message', /not valid or has expired/.test(await ev(() => document.getElementById('av-msg').textContent)) && await ev(() => !Account.state().session));
  await ev(() => { document.getElementById('av-code').value = '' });
  await p.type('#av-code', be.sent[0].code); await p.keyboard.press('Enter'); await W(800);
  ok('B: the right code signs in and verifies the address; a username is asked for next', await ev(() => !!Account.state().me && Account.state().me.verified && !!document.getElementById('av-name')));
  await p.type('#av-name', 'Learner_1'); await p.keyboard.press('Enter'); await W(1200);
  const back = await ev(() => ({mode: __ltx.cfg.mode, sfmt: __ltx.cfg.sfmt, view: document.body.className, start: document.getElementById('b-start').textContent, cfgmsg: document.querySelector('#eq .cfgmsg')?.innerText || ''}));
  ok('B: after verification the player is back on rated survival with the same settings, ready to commit', back.mode === 'survival' && back.sfmt === 'rated' && /view-config/.test(back.view) && /start/.test(back.start) && /rated survival/.test(back.cfgmsg), JSON.stringify(back));
  ok('B: the header shows the username (no rank until the rating is established)', /Learner_1/.test(await ev(() => document.getElementById('acct-b').textContent)));
  ok('(new: ux-2) B: signed in, the header has no sign up / log in, and the username opens a menu', await ev(() => document.getElementById('acct-login').hidden && document.getElementById('acct-b').getAttribute('aria-haspopup') === 'menu'));
  await shot('b1_rated_config_signed_in');
  // a server-run rated run
  await p.click('#b-start'); await W(400);
  const pop = await ev(() => (document.querySelector('.tcrpop')?.innerText || '') + '|' + __ltx.G.state);
  ok('B (new): a verified player starting a rated run gets the small TCR reminder first, and nothing starts behind it', /TCR-contributing match/.test(pop) && /do not remind me again/.test(pop) && /\|CONFIGURATION$/.test(pop), pop);
  await p.click('#tcrpop-no'); await W(300);
  ok('B (new): cancel on the reminder starts nothing', !(await ev(() => !!document.querySelector('.tcrpop'))) && (await ev(() => __ltx.G.state)) === 'CONFIGURATION');
  await p.click('#b-start'); await W(300); await p.click('#tcrpop-ok'); await W(4500);
  const run = await ev(() => ({st: __ltx.G.state, cite: document.getElementById('cite').innerText, t: __ltx.cur && __ltx.cur.t, rated: __ltx.runCfg && __ltx.runCfg.rated, drawn: !!document.querySelector('#eq .katex')}));
  // tcr-3 (ported): the page receives only the server's rendering, never the source, so the check types the source read from the database
  ok('B: committing starts a rated run whose expressions come from the server, drawn without their source on the page', run.rated && run.st === 'ACTIVE' && /game server/.test(run.cite) && run.t === '' && run.drawn, JSON.stringify(run).slice(0, 200));
  const src0 = (await be.db.query(`select seq -> (k - 1) ->> 'src' as s from public.rated_attempts order by created_at desc limit 1`)).rows[0].s;
  await p.focus('#inp'); await p.keyboard.type(src0, {delay: 15}); await W(2000);
  const solved = (await be.db.query(`select obs from public.rated_attempts order by created_at desc limit 1`)).rows[0].obs;
  ok('B: the answer is checked and timed by the server: solved', solved.length === 1 && solved[0].kind === 'solved', JSON.stringify(solved));
  for (let i = 0; i < 4; i++){ await W(900); await ev(() => __ltx.G.state === 'ACTIVE' && __ltx.skip()); await W(1800) }
  await W(2500);
  const res = await ev(() => ({over: document.getElementById('over').classList.contains('show'), tcr: document.getElementById('r-tcr').textContent}));
  const evs = (await be.db.query(`select kind, after from public.rating_events`)).rows;
  ok('B: four misses end the run; the server rates it once and the results explain the TCR change', res.over && /TCR \d+/.test(res.tcr) && /game server/.test(res.tcr) && evs.length === 1 && evs[0].kind === 'surv', res.tcr);
  ok('B: nothing about the rated run was computed in this browser', await ev(() => !JSON.parse(localStorage.getItem('ltx-rated') || '{"attempts":[]}').attempts.length));
  await shot('b2_rated_result');
  await ev(() => { document.getElementById('over').classList.remove('show') });
  // the profile page
  await p.click('#acct-b'); await W(200);
  const items = await ev(() => [...document.querySelectorAll('#acct-menu [data-m]')].map(b => b.dataset.m).join());
  ok('(new: ux-2) B: the username menu offers profile, ranked, friends, settings and sign out', items === 'profile,ranked,friends,settings,signout', items);
  await p.click('#acct-menu [data-m=profile]'); await W(800);
  const prof = await ev(() => document.getElementById('acctv').innerText), adv = await ev(() => { const d = document.querySelector('#acctv .av-adv'); d.open = true; return d.innerText });
  await p.click('#acct-b'); await W(200); await p.click('#acct-menu [data-m=settings]'); await W(500);
  const prof2 = await ev(() => document.getElementById('acctv').innerText);
  // (ported: ux-2) the profile leads with the TCR; uncertainty, fields and history sit in "detailed statistics"; settings are their own page
  ok('(ported: ux-2) B: the profile shows the TCR and play ranked; uncertainty, history and fields are under detailed statistics; settings have privacy and data', /Learner_1/.test(await ev(() => document.getElementById('acct-b').textContent)) && /TCR/.test(prof) && /play ranked/.test(prof) && !/±/.test(prof.split('detailed statistics')[0]) && /±/.test(adv) && /rating history/.test(adv) && /by mathematical field/.test(adv) && /PRIVACY/i.test(prof2) && /download my data/.test(prof2), prof.slice(0, 200));
  ok('B: the email address appears nowhere on the page', !(await ev(() => document.body.innerText.toLowerCase().includes('learner@example.org'))));
  await shot('b3_profile');
  await p.click('#acctv [data-a=export]'); await W(800);
  ok('B: personal data export downloads', /Downloaded/.test(await ev(() => document.getElementById('av-msg').textContent)));
  await p.click('#acctv [data-set=sync]'); await W(1000);
  ok('B: learning sync is an opt-in setting saved to the account', await ev(() => Account.state().me.settings.sync_learning === true));
  await p.click('#acctv [data-a=signout]'); await W(600);
  ok('(ported: ux-2 header) B: sign out revokes the session and the header offers sign up and log in again', await ev(() => !Account.state().session && document.getElementById('acct-b').textContent === 'sign up' && !document.getElementById('acct-login').hidden) && be.access.size === 0);
  // enumeration: the same message for an unknown address
  await p.click('#acct-login'); await W(300);
  await ev(() => { document.getElementById('av-email').value = '' }); await p.type('#av-email', 'nobody@example.org'); await p.keyboard.press('Enter'); await W(800);
  const mU = await ev(() => document.getElementById('av-msg').textContent);
  await ev(() => document.querySelector('#acctv [data-a=other]')?.click()); await W(200);
  await ev(() => { document.getElementById('av-email').value = '' }); await p.type('#av-email', 'learner@example.org'); await p.keyboard.press('Enter'); await W(600);
  const mK = await ev(() => document.getElementById('av-msg').textContent);
  ok('B: signing in with an unknown and a known address gives the same message (no account enumeration)', mU === mK && /If this address has an account/.test(mU), mU + ' | ' + mK);
  await p.type('#av-code', be.sent[be.sent.length - 1].code); await p.keyboard.press('Enter'); await W(1000);
  ok('B: signing in again restores the account', await ev(() => Account.state().me?.username === 'Learner_1'));
  // outage: rated closes, unrated stays
  outage = true; await p.reload({waitUntil: 'networkidle0'}); await W(1200);
  await mode('practice'); await mode('survival'); await sfmt('rated'); await W(300);
  g = await gate();
  ok('B: backend unreachable: rated survival is closed and says why (fail closed)', g.shown && /cannot be reached/.test(g.note) && g.btns[0][1], g.note);
  await p.click('#gate button[data-g=unrated]'); await W(300);
  await mode('practice'); await W(800);
  await ev(() => { if (__ltx.G.state === 'CONFIGURATION') document.getElementById('b-start').click() }); await W(800);   // (ported: practice now starts on "start session")
  ok('B: during the outage practice still works', await ev(() => !!document.querySelector('#eq .katex')));
  outage = false; await p.reload({waitUntil: 'networkidle0'}); await W(1200);
  // deletion
  await ev(() => AcctUI.go('settings')); await W(600);
  await p.click('#acctv [data-a=delete]'); await W(300);
  await p.type('#av-del', 'Learner_1'); await p.keyboard.press('Enter'); await W(1000);
  const left = (await be.db.query(`select (select count(*) from auth.users)::int as u, (select count(*) from public.rating_events)::int as e, (select count(*) from public.profiles)::int as p`)).rows[0];
  ok('B: account deletion removes the account and its rating history', /deleted/.test(await ev(() => document.getElementById('av-msg').textContent)) && left.u === 0 && left.e === 0 && left.p === 0, JSON.stringify(left));
  // layout and keyboard
  await p.keyboard.press('Escape'); await W(300); await mode('survival'); await sfmt('rated'); await W(300);
  await p.setViewport({width: 390, height: 844}); await W(300);
  ok('B: phone width: the gate fits without sideways scrolling', await ev(() => document.documentElement.scrollWidth <= 392 && document.getElementById('gate').getBoundingClientRect().right <= 392));
  await shot('b4_gate_phone');
  await p.setViewport({width: 1280, height: 1000});
  ok('B: the gate takes keyboard focus on its first available button', await ev(() => document.activeElement?.closest('#gate') != null));
  ok('no page errors', !errs.length, errs.join(' | '));
  console.log(`t30_accounts (A: no backend, real page; B: local emulation of the backend): ${R.filter(Boolean).length}/${R.length} pass`);
  await b.close(); process.exit(R.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1) });
