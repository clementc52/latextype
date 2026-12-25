// Fair play in a real browser: what tape.js records from real key events, common cheats run against the page, the held
// message, the player's note and the staff review page. LOCAL EMULATION of the backend (emu.js); limits are test values.
// The typist is SIMULATED (Chrome key events with a delay model). Serve the repo root on 8766, then:
//   NODE_PATH=/home/user/work/node_modules node server/test/t37_fairplay.js [url]
const puppeteer = require(process.env.PUPPETEER || '/home/user/work/node_modules/puppeteer-core');
const path = require('path'), {makeBackend} = require('./emu.js'), F = require(path.join(__dirname, '../supabase/functions/_shared/fairplay.js'));
const W = ms => new Promise(r => setTimeout(r, ms)), R = [], ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, i ? '· ' + String(i).slice(0, 300) : '') };
const URL = process.argv[2] || 'http://localhost:8766/', SHOTS = process.env.SHOTS || '', SB = 'https://emulated-project.supabase.co';
const P = {on: true, items: {clockMs: 1500, bulk: 20, keyShare: .5, maxCps: 60, minMsPerChar: 3}, run: {items: 2, share: .1, restored: 9}, robot: {n: 60, nAlone: 1e6, link: -99, sd: .12, burst: .5, hold: 4, spread: 1, votes: 2}};
(async () => {
  const be = await makeBackend({items: 2}), q = async (s, a) => (await be.db.query(s, a)).rows;
  await be.db.query(`insert into public.integrity_params (key, value) values ('fairplay', $1)`, [JSON.stringify(P)]);
  const launch = extra => puppeteer.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server', ...extra], ignoreDefaultArgs: extra.length ? ['--enable-automation'] : []});
  const [b, robot] = await Promise.all([launch(['--disable-blink-features=AutomationControlled', '--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36']), launch([])]);
  const errs = []; let asked = [];
  async function page(br){
    const p = await (await br.createBrowserContext()).newPage(); await p.setViewport({width: 1280, height: 1000}); p.on('pageerror', e => errs.push(e.message)); await p.setRequestInterception(true);
    p.on('request', async rq => { const u = rq.url(); if (!u.startsWith(SB)){ if (!u.startsWith(URL) && !u.startsWith('data:')) asked.push(u); return rq.continue() }
      const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, apikey', 'access-control-allow-methods': 'POST, OPTIONS'};
      if (rq.method() === 'OPTIONS') return rq.respond({status: 204, headers: cors, body: ''});
      try { const [st, body] = await be.handle(u, rq.method(), rq.headers(), rq.postData()); rq.respond({status: st, headers: cors, contentType: 'application/json', body: body == null ? '' : JSON.stringify(body)}) } catch { rq.respond({status: 500, headers: cors, body: '{}'}) } });
    await p.evaluateOnNewDocument(sb => { window.LTX_CONFIG = {supabaseUrl: sb, supabaseAnonKey: 'k'}; localStorage.setItem('ltx-tcr-noremind', '1'); sessionStorage.setItem('ltx-tour-tab', '{"invite":true}') }, SB); await p.goto(URL, {waitUntil: 'networkidle0'}); await W(400); return p }
  async function signUp(p, name){ const e = name + '@example.org'; await p.evaluate(x => Account.sendCode(x, true), e); await W(150); await p.evaluate((x, c) => Account.verify(x, c), e, be.sent.filter(x => x.email === e).pop().code); await W(200); await p.evaluate(n => Account.setUsername(n), name); await W(250) }
  const start = async p => { await p.click('#g-mode button[data-v=survival]'); await W(200); await p.click('#g-sfmt button[data-v=set]'); await W(250); await p.click('#b-start'); for (let i = 0; i < 40 && await p.evaluate(() => __ltx.G.state) !== 'ACTIVE'; i++) await W(100); await W(150) };
  const at = async n => (await q(`select a.id, a.k, a.seq -> (a.k - 1) ->> 'src' s from public.rated_attempts a join public.profiles p on p.id = a.user_id where p.username = $1 order by a.created_at desc limit 1`, [n]))[0];
  const leave = async p => { await p.evaluate(() => { document.activeElement && document.activeElement.blur() }); await p.evaluate(() => { const x = [...document.querySelectorAll('button')].find(b => /^(end run|end|quit|stop|abandon)/i.test(b.textContent.trim()) && b.offsetParent); x && x.click() }); };
  const rows = async n => q(`select t.k, t.sig, t.tape from public.key_tapes t join public.profiles p on p.id = t.user_id where p.username = $1 order by t.k`, [n]);
  async function each(p, n, name, f){ for (let i = 0; i < n; i++){ const x = await at(name); await f(p, x.s); for (let j = 0; j < 60 && (await at(name)).k === x.k; j++) await W(50); await W(260) } }
  const human = async (p, s) => { await p.focus('#inp'); await W(250 + 200 * Math.random()); let prev = 'x'; for (const c of s){ await W(18 + (/[{}_^\\A-Z+]/.test(c) ? 30 : 0) + 45 * Math.random() ** 2); await p.keyboard.press(c === '\n' ? 'Enter' : c, {delay: 14 + 14 * Math.random()}); prev = c } };

  // ---------------------------------------------------------------- a person
  const p1 = await page(b); await signUp(p1, 'typist'); await start(p1);
  await p1.focus('#inp'); await p1.keyboard.press('x', {delay: 20}); await p1.keyboard.press('Backspace', {delay: 20}); await each(p1, 3, 'typist', human); const r1 = await rows('typist');
  ok('real key presses, a correction included, give a record without marks', r1.length === 3 && r1.every(r => !r.sig.length), JSON.stringify(r1.map(r => r.sig)));
  ok('the record replays to the answer, with one key press per character and measured hold times', r1.every(r => F.valid(r.tape) && r.tape.kd >= r.tape.o.filter(o => o[4] === 't').length && r.tape.h.filter(h => h[1] > 5).length > .8 * r.tape.h.length), JSON.stringify(r1[0].tape).slice(0, 220));
  ok('the bot check runs from this site and asks no one else', !asked.some(u => /fpcdn|fingerprint/.test(u)), asked.slice(0, 3).join());
  const lag = await p1.evaluate(() => { const el = document.getElementById('inp'), t = performance.now(); for (let i = 0; i < 2000; i++) el.dispatchEvent(new KeyboardEvent('keyup', {key: 'a', bubbles: true})); return (performance.now() - t) / 2000 }); ok('recording costs under 0.1 ms per key event', lag < .1, lag.toFixed(4) + ' ms');

  // ---------------------------------------------------------------- cheats
  async function cheat(br, name, f, want){ const p = await page(br); await signUp(p, name); await start(p); await each(p, 3, name, f); const r = await rows(name); ok(`${want.join(' + ')}: found (${name})`, r.length === 3 && r.every(x => want.every(w => x.sig.includes(w))), JSON.stringify(r.map(x => x.sig))); return p }
  const set = (p, s) => p.evaluate(v => { const el = document.getElementById('inp'); el.value = v; el.dispatchEvent(new Event('input', {bubbles: true})) }, s);
  await cheat(b, 'userscript', set, ['scripted']);
  await cheat(b, 'slow_script', async (p, s) => { for (let i = 1; i <= s.length; i++){ await set(p, s.slice(0, i)); await W(8) } }, ['scripted']);
  await cheat(b, 'exec_insert', (p, s) => p.evaluate(v => { document.getElementById('inp').focus(); for (const c of v) document.execCommand('insertText', false, c) }, s), ['nokeys']);
  const auto = await cheat(robot, 'autobrowser', human, ['automation']);
  // the run ends: the page says that it is being reviewed
  const id = (await at('autobrowser')).id; const fin = await auto.evaluate(i => Account.call('rated_finish', {attempt: i, end: 'ended'}), id); ok('the automated run is held', fin.body.result.held === true, JSON.stringify(fin.body));
  ok('the result line says so in plain words', await auto.evaluate(r => /being reviewed/.test(srvExplain(r)), fin.body.result));
  await auto.evaluate(() => { Account.init() }); await W(300); await auto.reload({waitUntil: 'networkidle0'}); await W(400); await auto.evaluate(() => AcctUI.open(null, 'profile')); await W(500);
  ok('the profile lists the run under review and offers a note', await auto.evaluate(() => /runs under review/i.test(document.getElementById('acctv').innerText) && !!document.querySelector('button[data-fair=note]') && !document.querySelector('button[data-fair=open]')));
  await auto.click('button[data-fair=note]'); await W(150); await auto.type('#fp-t', 'I use a testing browser'); await auto.keyboard.press('Enter'); await W(700); ok('the note is sent once', await auto.evaluate(() => /your note was received/.test(document.getElementById('acctv').innerText)));
  if (SHOTS) await auto.screenshot({path: SHOTS + '/fp_player.png'});

  // ---------------------------------------------------------------- review page
  const st = await page(b); await signUp(st, 'referee'); await be.db.query(`insert into public.staff select id from public.profiles where username = 'referee'`); await st.evaluate(() => Account.init()); await W(400); await st.evaluate(() => AcctUI.open(null, 'profile')); await W(400);
  await st.click('button[data-fair=open]'); await W(600); ok('staff: the held run is listed with its reason and the player\'s note', await st.evaluate(() => { const t = document.getElementById('acctv').innerText; return /autobrowser/.test(t) && /automation software/.test(t) && /appeal/.test(t) }));
  await st.click('button[data-fair=case]'); await W(500); await st.click('button[data-fair=play]'); await W(2500); const mid = await st.evaluate(() => document.getElementById('fp-play').textContent); ok('an answer can be replayed as it was typed', mid.length > 0, mid);
  if (SHOTS) await st.screenshot({path: SHOTS + '/fp_review.png'});
  await st.click('button[data-fair=decide][data-s=cleared]'); await W(900); const dec = await st.evaluate(() => document.getElementById('acctv').innerText); ok('clearing it applies the result', (await q(`select 1 from public.rating_events e join public.profiles p on p.id = e.user_id where p.username = 'autobrowser'`)).length === 1 && /Cleared/.test(dec), dec.slice(-120) + JSON.stringify(await q('select source, kind from public.rating_events')));
  await st.evaluate(() => AcctUI.open(null, 'ranked')); await W(300); ok('the ranked page says what is recorded', /typed by hand/.test(await st.evaluate(() => document.getElementById('rk-fair').innerText)));
  if (SHOTS){ await st.setViewport({width: 390, height: 844}); await st.evaluate(() => AcctUI.open(null, 'review')); await W(300); await st.screenshot({path: SHOTS + '/fp_review_m.png'}) }

  // ---------------------------------------------------------------- ranked multiplayer: one record per expression
  { const [x, y] = await Promise.all([page(b), page(b)]); await signUp(x, 'racer_one'); await signUp(y, 'racer_two');
    for (const p of [x, y]){ await p.click('#g-mode button[data-v=multi]'); await W(500); await p.evaluate(() => { document.querySelector('[data-disc=speed]')?.click(); document.querySelector('[data-rk="1"]')?.click() }); await W(200); await p.click('#mx-find'); await W(900) }
    await q(`update public.mp_queue set joined_at = joined_at - interval '40 seconds'`);
    for (const p of [x, y]){ for (let i = 0; i < 40 && !(await p.evaluate(() => { const r = document.getElementById('mx-ready'); if (r) r.click(); return !!r })); i++) await W(250) }
    for (let i = 0; i < 60 && !(await x.evaluate(() => !!document.getElementById('mx-inp') && !!document.querySelector('#mx-eq .katex'))); i++) await W(250);
    for (let k = 0; k < 3; k++){ const s = (await q(`select m.items -> $1::int ->> 'src' s from public.mp_matches m order by created_at desc limit 1`, [k]))[0].s; await x.focus('#mx-inp'); await W(150); for (const c of s){ await W(14 + 20 * Math.random()); await x.keyboard.press(c, {delay: 14 + 12 * Math.random()}) } for (let j = 0; j < 40 && (await rows('racer_one')).length <= k; j++) await W(80); await W(250) }
    const r = await rows('racer_one'); ok('ranked multiplayer: each expression has its own clean record', r.length === 3 && r.every(z => !z.sig.length), JSON.stringify(r.map(z => [z.k, z.sig, z.tape && z.tape.b]))) }
  ok('no page errors', !errs.length, errs.join(' | '));
  console.log(`t37_fairplay (LOCAL EMULATION): ${R.filter(Boolean).length}/${R.length} pass`); await Promise.all([b.close(), robot.close()]); process.exit(R.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1) });
