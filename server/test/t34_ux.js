// Browser checks for the account / ranked / leaderboard redesign (ux-2): header sign up and log in, the username menu,
// the profile (new, provisional, established), the ranked screen, leaderboards (signed out and in, your row, filters),
// friends search, settings, the sign-up nudge after practice, keyboard use, phone width, both themes, walkthroughs.
// LOCAL EMULATION of the backend (server/test/emu.js): real Edge Function handlers on a real Postgres (PGlite) with the
// repository's migrations; only Supabase Auth is emulated. Profile numbers for provisional / established players are
// set on the page (MOCKED rating summaries) because only rated play can produce them on the server.
// Serve the repo root (python3 -m http.server 8766) and run:
//   NODE_PATH=/home/user/work/node_modules node server/test/t34_ux.js [url]
const puppeteer = require(process.env.PUPPETEER || '/home/user/work/node_modules/puppeteer-core');
const {makeBackend} = require('./emu.js');
const W = ms => new Promise(r => setTimeout(r, ms)); const R = [];
const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, i ? '· ' + String(i).slice(0, 300) : '') };
const URL = process.argv[2] || 'http://localhost:8766/', SB = 'https://emulated-project.supabase.co';
const ALL = ['basics', 'practice', 'compete', 'survival', 'ranked', 'learn', 'speed', 'endurance', 'arena', 'rankedhub', 'boards'];
(async () => {
  const be = await makeBackend({items: 2});
  const b = await puppeteer.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server']});
  const errs = [];
  async function page({theme = 'dark', vp = {width: 1280, height: 1000}, tours = false} = {}){
    const ctx = await b.createBrowserContext(), p = await ctx.newPage();
    await p.setViewport(vp); p.on('pageerror', e => errs.push(e.message));
    await p.setRequestInterception(true);
    p.on('request', async rq => {
      if (!rq.url().startsWith(SB)) return rq.continue();
      const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, apikey', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS'};
      if (rq.method() === 'OPTIONS') return rq.respond({status: 204, headers: cors, body: ''});
      try { const [st, body] = await be.handle(rq.url(), rq.method(), rq.headers(), rq.postData()); rq.respond({status: st, headers: cors, contentType: 'application/json', body: body == null ? '' : JSON.stringify(body)}) }
      catch { rq.respond({status: 500, headers: cors, body: '{}'}) }
    });
    await p.evaluateOnNewDocument((sb, all, th, tours) => {
      window.LTX_CONFIG = {supabaseUrl: sb, supabaseAnonKey: 'publishable-test-key', toursInTests: tours};
      if (!sessionStorage.getItem('t34')){ localStorage.clear(); sessionStorage.setItem('t34', 1); localStorage.setItem('ltx-theme', th);
        const s = {}; for (const k of all) if (!tours || k === 'basics' || k === 'practice') s[k + '@1'] = {st: 'done', at: 1}; localStorage.setItem('ltx-tours', JSON.stringify({v: 1, s})) }
    }, SB, ALL, theme, tours);
    await p.goto(URL, {waitUntil: 'networkidle0'}); await W(900);
    return p;
  }
  const ev = (p, f, a) => p.evaluate(f, a), txt = p => ev(p, () => document.getElementById('acctv').innerText);
  const vis = (p, s) => ev(p, s => { const e = document.querySelector(s); return !!e && !e.hidden && e.getBoundingClientRect().width > 0 }, s);
  async function signUpUI(p, email, name){
    await p.type('#av-email', email); await p.keyboard.press('Enter'); await W(500);
    await p.type('#av-code', be.sent.filter(x => x.email === email).pop().code); await p.keyboard.press('Enter'); await W(900);
    if (name){ await p.type('#av-name', name); await p.keyboard.press('Enter'); await W(900) }
  }
  async function signUp(p, email, name){
    await ev(p, e => Account.sendCode(e, true), email); await W(200);
    await ev(p, ([e, c]) => Account.verify(e, c), [email, be.sent.filter(x => x.email === email).pop().code]); await W(300);
    await ev(p, n => Account.setUsername(n), name); await W(500);
  }
  // MOCKED: rating summaries as the server sends them, for display only
  const fake = (p, kind) => ev(p, kind => {
    const me = Account.state().me;
    const F = ['algebra', 'analysis', 'geometry', 'probability'].map((f, i) => ({field: f, tcr: 1400 + i * 30, rd: 140, n: i * 5}));
    const H = [1500, 1480, 1460, 1468].map((t, i, a) => ({at: Date.now() - (a.length - i) * 864e5, kind: 'surv', after: {tcr: t, status: 'provisional'}, detail: {explain: {delta: i ? t - a[i - 1] : 0, solved: 9, faster: 5, slower: 4, failed: 3}}}));
    me.rating = {prov3: {tcr: 1468, rd: 120, cons: 1228, status: 'provisional', n: 3, rank: 'finite', fields: F, modes: {surv: {tcr: 1468, rd: 130, n: 3}}, peak: 1500, next: {id: 'a0', name: 'ℵ₀', min: 1450, missing: ['the rating is not established yet']}},
      prov6: {tcr: 1468, rd: 170, cons: 1128, status: 'provisional', n: 6, rank: 'finite', fields: F, modes: {}, peak: 1500, next: {id: 'a0', name: 'ℵ₀', min: 1450, missing: ['the rating is not established yet']}},
      est: {tcr: 1712, rd: 60, cons: 1592, status: 'established', n: 9, rank: 'a0', fields: F, modes: {surv: {tcr: 1700, rd: 70, n: 6}}, peak: 1712, next: {id: 'a1', name: 'ℵ₁', min: 1650, missing: ['conservative rating 1592 of 1650']}}}[kind];
    me.records = {history: H, best_surv: 14, best_timed: null, matches: 0, wins: 0, tournaments: 0, podiums: 0};
    me.mp = {speed: {mu: 1520, sigma: 130, cons: 1260, n: 2, peak: 1520}};
    AcctUI.control(); AcctUI.go('profile');
  }, kind);

  // ---------------------------------------------------------------- signed out
  const p = await page();
  const hd = await ev(p, () => ({join: document.getElementById('acct-b').textContent, cls: document.getElementById('acct-b').className, login: !document.getElementById('acct-login').hidden,
    ranked: !document.getElementById('nav-ranked').hidden, board: !document.getElementById('nav-board').hidden, bg: getComputedStyle(document.getElementById('acct-b')).backgroundColor, lbg: getComputedStyle(document.getElementById('acct-login')).backgroundColor}));
  ok('signed out: the header shows ranked, leaderboards, log in and a filled sign up button', hd.join === 'sign up' && hd.login && hd.ranked && hd.board && hd.bg !== hd.lbg, JSON.stringify(hd));
  await p.click('#nav-ranked'); await W(500);
  let t = await txt(p);
  ok('signed out: the ranked screen opens from the header, with seven options and one primary action each', await ev(p, () => document.querySelectorAll('#acctv .rc').length === 7 && [...document.querySelectorAll('#acctv .rc')].every(c => c.querySelectorAll('button').length === 1)) && /needs a free account/.test(t), t.slice(0, 200));
  await p.click('#acctv [data-a=p-surv]'); await W(400);
  ok('signed out: a ranked action leads to sign up, saying why', await ev(p, () => !!document.getElementById('av-email')) && /Ranked play needs a free account/.test(await txt(p)));
  ok('sign up page: the five benefits, free, no password, and a way to keep practising', /Track your competitive rating/.test(await txt(p)) && /Challenge friends/.test(await txt(p)) && /Free, always/.test(await txt(p)) && /keep practising without an account/.test(await txt(p)) && !/uncertainty|conservative|RD/.test(await txt(p)));
  await p.keyboard.press('Escape'); await W(300);
  ok('Esc leaves the account page', await ev(p, () => !document.body.classList.contains('view-account')));
  await p.click('#nav-board'); await W(700);
  t = await txt(p);
  ok('signed out: leaderboards readable, concise empty state; other boards need sign-in', /Be among the first to earn a place on the leaderboard\./.test(t) && await ev(p, () => document.getElementById('lb-scope').disabled), t.slice(0, 200));
  ok('the eligibility rules are folded away by default', await ev(p, () => !document.querySelector('#acctv details').open));

  // ---------------------------------------------------------------- sign up through the page, from a ranked intent
  await p.click('#nav-ranked'); await W(400); await p.click('#acctv [data-a=p-duel]'); await W(300);
  await signUpUI(p, 'me@example.org', 'MathTest');
  ok('after verification and a username, the player is back on the ranked screen they came from', await ev(p, () => AcctUI.page === 'ranked' && document.body.classList.contains('view-account')) && /Ranked duel/.test(await txt(p)));
  const hd2 = await ev(p, () => ({t: document.getElementById('acct-b').textContent, login: document.getElementById('acct-login').hidden, menu: document.getElementById('acct-b').getAttribute('aria-haspopup')}));
  ok('signed in: the header shows the username as a menu; no sign up / log in', /MathTest/.test(hd2.t) && hd2.login && hd2.menu === 'menu', JSON.stringify(hd2));
  // keyboard: the menu
  await p.focus('#acct-b'); await p.keyboard.press('Enter'); await W(200);
  const m1 = await ev(p, () => document.activeElement.dataset.m); await p.keyboard.press('ArrowDown'); const m2 = await ev(p, () => document.activeElement.dataset.m);
  await p.keyboard.press('Escape'); await W(100);
  ok('keyboard: Enter opens the menu on its first item, arrows move, Esc closes and returns focus', m1 === 'profile' && m2 === 'ranked' && await ev(p, () => document.getElementById('acct-menu').hidden && document.activeElement.id === 'acct-b'), [m1, m2].join());
  await p.click('#acct-b'); await W(150); await p.click('#acct-menu [data-m=profile]'); await W(700);
  t = await txt(p);
  ok('new account profile: no number yet, one line saying how to get one, play ranked as the main action', /Play a ranked game to get your rating/.test(t) && await ev(p, () => document.querySelector('#acctv .pf-act button.on')?.textContent === 'play ranked') && /None yet/.test(t), t.slice(0, 200));

  // ---------------------------------------------------------------- MOCKED summaries: provisional and established
  await fake(p, 'prov3'); await W(300); t = await txt(p);
  ok('(mocked summary) provisional: 1468? with a subtle provisional label and placement 3 of 5; no ± or conservative on the surface', /1468\?/.test(t) && /provisional/i.test(t) && /placement · 3 of 5 games/.test(t) && !/±|conservative/.test(t.split('detailed statistics')[0]), t.slice(0, 200));
  ok('(mocked summary) recent change and a small rating graph', /−?\+?8/.test(t) && await ev(p, () => !!document.querySelector('#acctv .av-sp')));
  await fake(p, 'prov6'); await W(300); t = await txt(p);
  ok('(mocked summary) 6 events but still uncertain: placement does not claim five games settle it', /placement · a few more games/.test(t) && !/of 5 games/.test(t), t.slice(0, 200));
  await fake(p, 'est'); await W(300); t = await txt(p);
  ok('(mocked summary) established: 1712 without ?, rank symbol, progress toward the next rank', /1712/.test(t) && !/1712\?/.test(t) && await ev(p, () => !!document.querySelector('#acctv .pf-rank .rk-a0') && !!document.querySelector('#acctv .pf-bar[aria-valuenow]')), t.slice(0, 200));
  await ev(p, () => { document.querySelector('#acctv .av-adv').open = true }); t = await txt(p);
  ok('(mocked summary) detailed statistics keep everything: ±, conservative, fields, modes, history, how it works', /±/.test(t) && /conservative rating/.test(t) && /by mathematical field/.test(t) && /by mode/.test(t) && /rating history/.test(t) && /how the TCR works/.test(t));

  // ---------------------------------------------------------------- leaderboards with players, your row highlighted
  for (const [n, tcr] of [['alice', 1800], ['bobby', 1650]]){ const q = await page(); await signUp(q, n + '@example.org', n); await q.close();
    await be.db.query(`insert into public.ratings3 (user_id, state, tcr, rd, cons, status, rank, n, last_at) select id, '{}'::jsonb, $2::numeric, 60, $2::numeric - 120, 'established', 'a1', 12, now() from public.profiles where username = $1`, [n, tcr]) }
  await be.db.query(`insert into public.ratings3 (user_id, state, tcr, rd, cons, status, rank, n, last_at) select id, '{}'::jsonb, 1712, 60, 1592, 'established', 'a0', 9, now() from public.profiles where username = 'MathTest'`);
  await be.db.query(`update public.profiles set country = 'CA' where username = 'alice'`);
  await p.click('#nav-board'); await W(900);
  const lb = await ev(p, () => [...document.querySelectorAll('#acctv .av-lb tbody tr')].map(r => [r.className, r.getAttribute('aria-current'), r.innerText.replace(/\s+/g, ' ')]));
  ok('board: rank, player, rank symbol, TCR; country shown; your row highlighted', lb.length === 3 && /alice CA/.test(lb[0][2]) && lb[1][0] === 'me' && lb[1][1] === 'true' && /MathTest/.test(lb[1][2]) && /1712/.test(lb[1][2]), JSON.stringify(lb));
  ok('board: your place is stated in one line', /your place: 2 of 3/.test(await txt(p)));
  await p.select('#lb-scope', 'country'); await W(700);
  ok('board: the country board asks for a country when none is set, linking to settings', /Set your country/.test(await txt(p)) && await ev(p, () => !!document.querySelector('#acctv [data-a=to-settings]')));
  await p.select('#lb-scope', 'global'); await W(600);
  await ev(p, () => document.querySelector('#acctv [data-lbd=arena]').click()); await W(700);
  ok('board: the Arena board is empty with the short empty state', /Be among the first/.test(await txt(p)));

  // ---------------------------------------------------------------- friends, settings
  await ev(p, () => AcctUI.go('friends')); await W(600);
  await p.type('#fr-q', 'al'); await W(1100);
  ok('friends: typing a prefix finds players', await ev(p, () => !!document.querySelector('#acctv [data-fadd=alice]')));
  await ev(p, () => document.querySelector('#acctv [data-fadd=alice]').click()); await W(900);
  ok('friends: adding sends a request', /Request sent/.test(await txt(p)) && /sent: alice/.test(await txt(p)));
  await ev(p, () => AcctUI.go('settings')); await W(600);
  await ev(p, () => document.querySelector('#acctv [data-th=light]').click()); await W(300);
  ok('settings: the theme control switches the whole page', await ev(p, () => document.documentElement.dataset.theme === 'light' && localStorage.getItem('ltx-theme') === 'light'));
  await ev(p, () => document.querySelector('#acctv [data-th=dark]').click()); await W(200);
  await ev(p, () => document.querySelector('#acctv [data-set=remind]').click()); await W(200);
  ok('settings: the TCR reminder can be switched off here', await ev(p, () => localStorage.getItem('ltx-tcr-noremind') === '1'));
  ok('settings: delete is apart from everyday settings and asks for the username first', await ev(p, () => !!document.querySelector('#acctv .st-danger [data-a=delete]') && !document.getElementById('av-del')));
  ok('no email address appears anywhere', !(await ev(p, () => document.body.innerText.includes('@example.org'))));

  // ---------------------------------------------------------------- phone width, light theme contrast
  await p.setViewport({width: 390, height: 844}); await W(200);
  const wide = [];
  for (const pg of ['profile', 'ranked', 'board', 'friends', 'settings']){ await ev(p, pg => AcctUI.go(pg), pg); await W(500); if (await ev(p, () => document.documentElement.scrollWidth > 392)) wide.push(pg + ':' + await ev(p, () => [...document.querySelectorAll('#acctv *')].filter(e => e.getBoundingClientRect().right > 392).slice(0, 4).map(e => e.tagName + '.' + e.className + '#' + e.id + ' ' + Math.round(e.getBoundingClientRect().right)).join(';'))) }
  ok('phone width: no account page scrolls sideways', !wide.length, wide.join());
  await p.setViewport({width: 1280, height: 1000});
  const L = await page({theme: 'light'}); await L.click('#nav-board'); await W(700);
  ok('light theme: the selected board filter is readable (its text is the page background colour on an ink-coloured button)', await ev(L, () => { const c = getComputedStyle(document.querySelector('#acctv [data-lbd].on')); return c.color !== c.backgroundColor && c.color === getComputedStyle(document.body).backgroundColor }));

  // ---------------------------------------------------------------- the nudge after a practice session
  const N = await page();
  await N.keyboard.press('Enter'); await W(1500);
  for (let k = 0; k < 10; k++){ for (let j = 0; j < 30 && (await ev(N, () => __ltx.G.state)) !== 'ACTIVE'; j++) await W(150); if ((await ev(N, () => __ltx.G.state)) !== 'ACTIVE') break; await ev(N, () => __ltx.solveNow()); await W(500) }
  await W(1500);
  ok('after a finished practice session (signed out): one quiet sign-up offer on the results, not over the game', await ev(N, () => document.getElementById('over').classList.contains('show') && !document.getElementById('r-nudge').hidden) && /Keep your progress/.test(await ev(N, () => document.getElementById('r-nudge').innerText)));
  ok('the results keep "next round" focused; Enter still starts the next round', await ev(N, () => document.activeElement && document.activeElement.id !== 'r-nudge' && !document.activeElement.closest('#r-nudge')));
  await ev(N, () => document.querySelector('#r-nudge [data-n=no]').click()); await W(200);
  ok('"not now" hides it for this tab', await ev(N, () => document.getElementById('r-nudge').hidden && sessionStorage.getItem('ltx-nudge') === '1'));

  // ---------------------------------------------------------------- multiplayer panels never stay hidden (owner, 2026-12-20)
  const P = await page();
  const multi = () => ev(P, () => document.querySelector('#g-mode button[data-v=multi]').click());
  const cards = () => ev(P, () => !document.getElementById('mpx').hidden && document.querySelectorAll('#mpx .mx-card').length === 3);
  await multi(); await W(800);
  ok('multiplayer (signed out): Speed / Endurance / Arena panels shown', await cards());
  await ev(P, () => document.getElementById('mx-legacy').click()); await W(400);
  await multi(); await W(800);
  ok('multiplayer: after a peer-room visit, the multiplayer tab brings the panels back', await cards());
  await signUp(P, 'mpcards@example.org', 'mpcards'); await multi(); await W(800);
  ok('multiplayer (signed in): panels shown and no "play without an account" link', await cards() && !(await ev(P, () => !!document.getElementById('mx-legacy'))));
  await P.close();

  // ---------------------------------------------------------------- walkthroughs on the new pages
  const T = await page({tours: true});
  await T.click('#nav-ranked'); await W(1500);
  ok('walkthrough: the ranked screen explains TCR vs discipline ratings on first visit', await ev(T, () => Tours.isActive() && /TCR/.test(document.querySelector('.driver-popover-title')?.innerText || '')));
  await T.keyboard.press('Escape'); await W(500);
  ok('walkthrough: Esc closes the walkthrough without leaving the page', await ev(T, () => !Tours.isActive() && document.body.classList.contains('view-account')));
  await T.click('#tour-help'); await W(200); await ev(T, () => document.querySelector('[data-replay=boards]').click()); await W(1500);
  ok('walkthrough: the help menu replays the leaderboard walkthrough on the leaderboards page', await ev(T, () => Tours.isActive() && AcctUI.page === 'board'));
  await T.keyboard.press('Escape'); await W(300);

  ok('no page errors', !errs.length, errs.join(' | '));
  console.log(`t34_ux (local emulation; some profile summaries MOCKED on the page): ${R.filter(Boolean).length}/${R.length} pass`);
  await b.close(); process.exit(R.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1) });
