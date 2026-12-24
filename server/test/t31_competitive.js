// Browser checks for the competitive UI (tcr-3): server-drawn rated expressions, citations after each settled
// expression, the explanation after a rated event, the account page tabs (rating, play ranked, leaderboards,
// friends), and a ranked duel between two players in two browser contexts.
// LOCAL EMULATION of the backend (server/test/emu.js): real Edge Function handlers on a real Postgres (PGlite) with the
// repository's migrations; only Supabase Auth is emulated. Not evidence about the deployed project.
// Serve the repo root (python3 -m http.server 8766) and run:
//   NODE_PATH=/home/user/work/node_modules node server/test/t31_competitive.js [url]
const puppeteer = require(process.env.PUPPETEER || '/home/user/work/node_modules/puppeteer-core');
const {makeBackend} = require('./emu.js');
const W = ms => new Promise(r => setTimeout(r, ms)); const R = [];
const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, i ? '· ' + String(i).slice(0, 300) : '') };
const URL = process.argv[2] || 'http://localhost:8766/', SHOTS = process.env.SHOTS || '';
const SB = 'https://emulated-project.supabase.co';
(async () => {
  const be = await makeBackend({items: 2});
  const b = await puppeteer.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server']});
  const errs = [];
  let startHook = null;      // delays or fails rated_start, to see what the page shows meanwhile
  async function page(){
    const ctx = await b.createBrowserContext(), p = await ctx.newPage();
    await p.setViewport({width: 1280, height: 1000}); p.on('pageerror', e => errs.push(e.message));
    await p.setRequestInterception(true);
    p.on('request', async rq => {
      if (!rq.url().startsWith(SB)) return rq.continue();
      const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, apikey', 'access-control-allow-methods': 'POST, OPTIONS'};
      if (rq.method() === 'OPTIONS') return rq.respond({status: 204, headers: cors, body: ''});
      if (startHook && /"op":"rated_start"/.test(rq.postData() || '')){ const x = await startHook(); if (x) return rq.respond({status: x, headers: cors, contentType: 'application/json', body: '{"error":"unavailable"}'}) }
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
  const latestSrc = async uid => (await be.db.query(`select a.seq -> (a.k - 1) ->> 'src' as s, a.k from public.rated_attempts a join public.profiles p on p.id = a.user_id where p.username = $1 order by a.created_at desc limit 1`, [uid])).rows[0];

  // ---------------------------------------------------------------- a slow or failing start is visible
  { const p = await page(); await signUp(p, 'slow@example.org', 'slow_start');
    await p.click('#g-mode button[data-v=survival]'); await W(300); await p.click('#g-sfmt button[data-v=set]'); await W(400);
    const look = () => ev(p, () => ({eq: document.getElementById('eq').innerText.trim(), dis: document.getElementById('b-start').disabled, st: __ltx.G.state, msg: document.getElementById('msg').textContent}));
    startHook = async () => 503;
    await p.click('#b-start'); await W(300); await p.click('#tcrpop-nr'); await p.click('#tcrpop-ok'); await W(1500);
    const f = await look(); ok('(fast-start) a failed start says so and start can be pressed again', !f.dis && f.st === 'CONFIGURATION' && /did not answer/.test(f.msg), JSON.stringify(f));
    startHook = async () => { await W(2500); return 0 };
    await p.click('#b-start'); await W(250);
    const g = await look(); ok('(fast-start) pressing start shows "preparing…" at once while the server chooses', /preparing/.test(g.eq) && g.dis && !g.msg, JSON.stringify(g));
    await W(4000); const h = await look(); ok('(fast-start) …and the run begins when the answer comes', h.st === 'ACTIVE' && !/preparing/.test(h.eq), JSON.stringify(h));
    startHook = null; await p.close() }

  const p1 = await page();
  await signUp(p1, 'one@example.org', 'player_one');
  ok('signed in: the header shows the username', /player_one/.test(await ev(p1, () => document.getElementById('acct-b').textContent)));
  // ---------------------------------------------------------------- ranked set
  await p1.click('#g-mode button[data-v=survival]'); await W(300); await p1.click('#g-sfmt button[data-v=set]'); await W(400);
  const cfgTxt = await ev(p1, () => document.querySelector('#eq .cfgmsg')?.innerText || '');
  ok('the ranked set has its own configuration text: 20 expressions, attempts left (ported: shorter text)', /ranked set/.test(cfgTxt) && /20 expressions/.test(cfgTxt) && /left today/.test(cfgTxt), cfgTxt.slice(0, 160));
  await p1.click('#b-start'); await W(300); await p1.click('#tcrpop-nr'); await p1.click('#tcrpop-ok'); await W(4300);
  let it = await latestSrc('player_one');
  const play = await ev(p1, s => ({st: __ltx.G.state, html: document.documentElement.outerHTML.includes(s), drawn: !!document.querySelector('#eq .katex'), tag: document.getElementById('tag').textContent, cite: document.getElementById('cite').innerText}), it.s);
  ok('a ranked-set expression is drawn by the server; its source is nowhere in the page', play.st === 'ACTIVE' && play.drawn && (it.s.length < 8 || !play.html), JSON.stringify({...play, html: undefined}));
  ok('the tag shows the mode and the position in the set', /ranked set · 1 \/ 20/.test(play.tag), play.tag);
  ok('the citation line says the paper appears once the expression is settled', /paper appears once it is settled/.test(play.cite));
  await p1.focus('#inp'); await p1.keyboard.type(it.s, {delay: 10}); await W(2200);
  const after1 = await ev(p1, () => ({cite: document.getElementById('cite').innerHTML, st: __ltx.G.state, solved: __ltx.round.solved}));
  ok('typing the answer: the server accepts it (streamed checks, no Enter needed)', after1.solved === 1, JSON.stringify(after1).slice(0, 200));
  ok('the next expression shows the previous expression\'s paper with an arXiv link', /previous expression/.test(after1.cite) && /arxiv\.org\/abs\//.test(after1.cite), after1.cite.slice(0, 200));
  await shot(p1, 'c1_set_citation');
  // a wrong answer submitted with Enter stays open with a plain note
  await p1.focus('#inp'); await p1.keyboard.type('x+1', {delay: 10}); await p1.keyboard.press('Enter'); await W(900);
  ok('a wrong answer with Enter is not accepted; the expression stays open', await ev(p1, () => __ltx.G.state === 'ACTIVE' && __ltx.round.list.length === 1 && /not the same|not finished|could not be confirmed/.test(document.getElementById('msg').textContent)));
  for (let k = 1; k < 20; k++){ await ev(p1, () => __ltx.G.state === 'ACTIVE' && __ltx.skip()); await W(1900) }
  await W(2500);
  const res = await ev(p1, () => ({over: document.getElementById('over').classList.contains('show'), title: document.getElementById('r-title').textContent, tcr: document.getElementById('r-tcr').textContent, rv: document.getElementById('r-list').innerText}));
  ok('the set ends after 20 expressions with its own title', res.over && /ranked set: 1 of 20 solved/.test(res.title), res.title);
  ok('the results explain the rating change in words: TCR, status, solved and missed, server', /first rated event: TCR \d+/.test(res.tcr) && /provisional/.test(res.tcr) && /1 solved/.test(res.tcr) && /19 missed/.test(res.tcr) && /game server/.test(res.tcr), res.tcr);
  ok('the review lists each expression with its source and paper once settled', /arXiv:/.test(res.rv) && res.rv.includes(it.s.slice(0, 6)), res.rv.slice(0, 160));
  ok('no scoring formula is shown', !/log|Φ|σ|exp\(/.test(res.tcr));
  await shot(p1, 'c2_set_result');
  await ev(p1, () => document.getElementById('over').classList.remove('show'));
  await ev(p1, () => Account.init()); await W(400);
  ok('(ported: ux-2, 1468? as on Lichess) the header shows the TCR and that it is provisional', await ev(p1, () => /\d+\?/.test(document.getElementById('acct-b').textContent) && /provisional/.test(document.getElementById('acct-b').getAttribute('aria-label'))), await ev(p1, () => document.getElementById('acct-b').textContent));
  // ---------------------------------------------------------------- account page
  await ev(p1, () => AcctUI.go('profile')); await W(900);
  const rt0 = await ev(p1, () => document.getElementById('acctv').innerText);
  const rt = await ev(p1, () => { const d = document.querySelector('#acctv .av-adv'); d.open = true; return document.getElementById('acctv').innerText });
  // (ported: ux-2) the profile leads with the rating; the statistics are behind "detailed statistics"
  ok('(ported: ux-2) profile: the TCR as 1234?, provisional, placement progress, play ranked; no ± or conservative rating before the details are opened', /\d+\?/.test(rt0) && /provisional/i.test(rt0) && /placement/.test(rt0) && /play ranked/.test(rt0) && !/±|conservative/.test(rt0.split('detailed statistics')[0]), rt0.slice(0, 200));
  ok('(ported: ux-2) detailed statistics: TCR with ±, conservative rating, next rank requirements', /±/.test(rt) && /conservative rating/.test(rt) && /A rank needs an established rating/.test(rt), rt.slice(0, 200));
  ok('(ported: ux-2) detailed statistics: fields, history with a reason, how it works; personal bests on the profile', /by mathematical field/.test(rt) && /rating history/.test(rt) && /1 solved/.test(rt) && /personal bests/i.test(rt0) && /how the TCR works/.test(rt));
  ok('rating tab: learning is shown as separate from the TCR', !/learning/.test(rt) || /never changes it/.test(rt));
  await shot(p1, 'c3_rating_tab');
  await p1.click('#nav-board'); await W(900);
  const lb = await ev(p1, () => document.getElementById('acctv').innerText + '|' + [...document.querySelectorAll('#lb-scope option')].map(o => o.textContent).join(','));
  ok('(ported: ux-2) leaderboards from the header: five scopes in one menu; a provisional player is not on the global board; who is listed is one click away', /global/.test(lb) && /near my rating/.test(lb) && /university/.test(lb) && /who is listed/.test(lb) && /not on this board yet/.test(lb), lb.slice(0, 240));
  ok('(new: ux-2) selected rating filter is readable: dark text on the light selected button', await ev(p1, () => { const b = document.querySelector('#acctv [data-lbd].on'), c = getComputedStyle(b); return c.color !== c.backgroundColor && c.color === getComputedStyle(document.body).backgroundColor }));
  await p1.select('#lb-scope', 'nearby'); await W(900);
  ok('nearby board lists the player', /player_one/.test(await ev(p1, () => document.querySelector('#acctv .av-lb')?.innerText || '')));
  await shot(p1, 'c4_board');
  // ---------------------------------------------------------------- duel between two players
  const p2 = await page();
  await signUp(p2, 'two@example.org', 'player_two');
  await be.db.query(`delete from public.ratings3`);   // equal ratings so the two are paired at once
  await p1.click('#nav-ranked'); await W(900);
  const pt = await ev(p1, () => document.getElementById('acctv').innerText);
  ok('(ported: ux-2) ranked screen: survival, set, duel, tournaments, ranked Speed, Endurance and Arena, each with one action', /Rated survival/.test(pt) && /Ranked set/.test(pt) && /Ranked duel/.test(pt) && /Tournaments/.test(pt) && /Ranked Speed/.test(pt) && /Ranked Endurance/.test(pt) && /Ranked Arena/.test(pt)
    && await ev(p1, () => [...document.querySelectorAll('#acctv .rc')].every(c => c.querySelectorAll('button').length === 1 && c.querySelector('svg'))), pt.slice(0, 200));
  await shot(p1, 'c5_play_tab');
  await ev(p1, () => document.querySelector('#acctv [data-a=p-duel]').click()); await W(900);
  ok('finding a match: the player waits in the queue and can cancel', /searching · cancel/.test(await ev(p1, () => document.getElementById('acctv').innerText)));
  await p2.click('#nav-ranked'); await W(700);
  await ev(p2, () => document.querySelector('#acctv [data-a=p-duel]').click()); await W(300); await p2.click('#tcrpop-ok'); await W(4200);
  const w1 = await ev(p1, () => ({view: document.body.className, eq: document.getElementById('eq').innerText})), w2 = await ev(p2, () => ({view: document.body.className, eq: document.getElementById('eq').innerText}));
  ok('both players are taken to the duel, with the opponent named and a countdown to the server\'s start', /view-play/.test(w1.view) && /view-play/.test(w2.view) && (/against player_two|ranked duel/.test(w1.eq) || /starting/.test(await ev(p1, () => document.getElementById('tag').textContent))), JSON.stringify([w1.eq, w2.eq]).slice(0, 200));
  await W(9000);
  const d1 = await ev(p1, () => ({st: __ltx.G.state, tag: document.getElementById('tag').textContent}));
  ok('the duel starts at the server\'s time; the tag shows the opponent\'s progress', d1.st === 'ACTIVE' && /ranked duel · 1 \/ 10/.test(d1.tag) && /player_two: 0 solved/.test(d1.tag), JSON.stringify(d1));
  await shot(p1, 'c6_duel');
  for (let k = 0; k < 10; k++){
    const a = await latestSrc('player_one'); await p1.focus('#inp'); await p1.keyboard.type(a.s, {delay: 3}); await W(1500);
    await ev(p2, () => __ltx.G.state === 'ACTIVE' && __ltx.skip()); await W(1700);
  }
  await W(6000);
  const r1 = await ev(p1, () => ({title: document.getElementById('r-title').textContent, m: document.getElementById('srv-mres')?.innerText || '', tcr: document.getElementById('r-tcr').textContent}));
  ok('duel results: places, both players, and that places do not feed the TCR separately', /ranked duel: 10 of 10 solved/.test(r1.title) && /1st player_one/.test(r1.m) && /player_two/.test(r1.m) && /same way in every mode/.test(r1.m), JSON.stringify(r1).slice(0, 300));
  ok('duel results offer a rematch', await ev(p1, () => !!document.getElementById('srv-rematch')));
  await shot(p1, 'c7_duel_result');
  const evs = (await be.db.query(`select kind, count(*)::int n from public.rating_events where kind = 'match' group by kind`)).rows;
  ok('the server rated the duel once per player', evs[0] && evs[0].n === 2, JSON.stringify(evs));
  // friends
  await ev(p1, () => document.getElementById('over').classList.remove('show'));
  await p1.click('#acct-b'); await W(200); await p1.click('#acct-menu [data-m=friends]'); await W(700);
  await p1.type('#fr-q', 'player_t'); await W(1200);
  ok('(new: ux-2) friends: searching a username prefix finds the player', await ev(p1, () => !!document.querySelector('#acctv [data-fadd=player_two]')));
  await ev(p1, () => document.querySelector('#acctv [data-fadd=player_two]').click()); await W(900);
  ok('(ported: ux-2) friend request sent from the search result', /request sent/i.test(await ev(p1, () => document.getElementById('acctv').innerText)));
  await ev(p2, () => document.getElementById('over').classList.remove('show'));
  await ev(p2, () => AcctUI.go('friends')); await W(900);
  ok('the other player sees the request and can accept it', await ev(p2, () => !!document.querySelector('#acctv [data-fadd=player_one]')));
  await ev(p2, () => document.querySelector('#acctv [data-fadd=player_one]').click()); await W(900);
  ok('(ported: ux-2) accepted: both are friends, with the friend\'s rating and a challenge button', await ev(p2, () => /player_one/.test(document.querySelector('#acctv .fr-list')?.innerText || '') && !!document.querySelector('#acctv [data-duel=player_one]')));
  // privacy
  await ev(p2, () => AcctUI.go('settings')); await W(600);
  const pv = await ev(p2, () => document.getElementById('acctv').innerText);
  ok('(ported: ux-2) settings: profile, preferences, privacy, account, data and delete as separate groups; country search, university verify, visibility toggles', ['PROFILE', 'PREFERENCES', 'PRIVACY', 'ACCOUNT AND SECURITY', 'DATA', 'DELETE ACCOUNT'].every(h => pv.toUpperCase().includes(h)) && /country/.test(pv) && /university/.test(pv) && /show my verified university/.test(pv) && /public leaderboards/.test(pv) && await ev(p2, () => document.querySelectorAll('#av-ctys option').length > 200));
  await ev(p2, () => { document.getElementById('av-cty').value = 'Canada' }); await ev(p2, () => document.querySelector('#acctv [data-f=country] button[type=submit]').click()); await W(900);
  ok('(new: ux-2) choosing a country by name saves its code', await ev(p2, () => Account.state().me.profile.country === 'CA'));
  ok('no email address appears on either page', !(await ev(p1, () => document.body.innerText.includes('@example.org'))) && !(await ev(p2, () => document.body.innerText.includes('@example.org'))));
  await p1.setViewport({width: 390, height: 844}); await ev(p1, () => AcctUI.go('profile')); await W(500);
  ok('phone width: the account page fits without sideways scrolling', await ev(p1, () => document.documentElement.scrollWidth <= 392));
  await shot(p1, 'c8_phone');
  ok('no page errors', !errs.length, errs.join(' | '));
  console.log(`t31_competitive (LOCAL EMULATION of the backend; two browser contexts): ${R.filter(Boolean).length}/${R.length} pass`);
  await b.close(); process.exit(R.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1) });
