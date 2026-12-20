// Browser checks for the walkthroughs (tour-1, tour.js on Driver.js): the first-run basics in its sandbox, typed key by
// key; returning visitors; skipped, dismissed and interrupted walkthroughs; one walkthrough per mode, stored apart and
// versioned; replay from the help menu; keyboard, focus, reduced motion, phone layout; no localStorage; game timers
// and runs left alone; multiplayer invitation links not obstructed; walkthrough state synced through the account.
// LOCAL EMULATION of the backend (server/test/emu.js) for accounts and multiplayer: real Edge Function handlers on a real
// Postgres (PGlite), emulated Auth (including /auth/v1/user metadata) and PostgREST. Not evidence about the deployment.
// Serve the repo root (python3 -m http.server 8766) and run:
//   NODE_PATH=/home/user/work/node_modules node server/test/t33_tours.js [url]
const puppeteer = require(process.env.PUPPETEER || '/home/user/work/node_modules/puppeteer-core');
const {makeBackend} = require('./emu.js');
const W = ms => new Promise(r => setTimeout(r, ms)); const R = [];
const ok = (n, c, i = '') => { R.push(!!c); console.log(c ? 'PASS' : 'FAIL', n, i ? '· ' + String(i).slice(0, 300) : '') };
const URL = process.argv[2] || 'http://localhost:8766/', SHOTS = process.env.SHOTS || '';
const SB = 'https://emulated-project.supabase.co';
(async () => {
  const be = await makeBackend({items: 4});
  const b = await puppeteer.launch({executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server']});
  const errs = [];
  // a fresh browser profile; opts: {w, h, hash, noStorage, backend, reduced, keep (do not clear storage)}
  async function page(o = {}){
    const ctx = o.ctx || await b.createBrowserContext(), p = await ctx.newPage();
    await p.setViewport({width: o.w || 1280, height: o.h || 900, ...(o.mobile ? {isMobile: true, hasTouch: true, deviceScaleFactor: 1} : {})});
    p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
    if (o.reduced) await p.emulateMediaFeatures([{name: 'prefers-reduced-motion', value: 'reduce'}]);
    await p.setRequestInterception(true);
    p.on('request', async rq => {
      if (!rq.url().startsWith(SB)) return rq.continue();
      const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, apikey', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS'};
      if (rq.method() === 'OPTIONS') return rq.respond({status: 204, headers: cors, body: ''});
      try { const [st, body] = await be.handle(rq.url(), rq.method(), rq.headers(), rq.postData()); rq.respond({status: st, headers: cors, contentType: 'application/json', body: body == null ? '' : JSON.stringify(body)}) }
      catch { rq.respond({status: 500, headers: cors, body: '{}'}) }
    });
    await p.evaluateOnNewDocument((sb, backend, noStorage) => {
      window.LTX_CONFIG = {toursInTests: true, ...(backend ? {supabaseUrl: sb, supabaseAnonKey: 'publishable-test-key'} : {})};
      if (noStorage){ for (const k of ['getItem', 'setItem', 'removeItem']) Storage.prototype[k] = function (){ throw new DOMException('denied', 'SecurityError') } }
    }, SB, !!o.backend, !!o.noStorage);
    if (!o.keep){ await p.goto(URL, {waitUntil: 'domcontentloaded'}); if (!o.noStorage) await p.evaluate(() => { localStorage.clear(); sessionStorage.clear() }); await p.goto('about:blank') }
    await p.goto(URL + (o.hash || ''), {waitUntil: 'networkidle0'}); await W(900);
    return p;
  }
  const ev = (p, f, a) => p.evaluate(f, a), shot = async (p, n) => { if (SHOTS) await p.screenshot({path: `${SHOTS}/${n}.png`}) };
  const startSession = async q => { const y = await pop(q); if (y.G === 'CONFIGURATION' && y.focus === 'b-start'){ await q.keyboard.press('Enter'); await W(900) } return y };   // (ported: practice waits on "start session")
  const pop = p => ev(p, () => ({on: !!(window.Tours && Tours.isActive()), title: document.querySelector('.driver-popover-title')?.innerText || '', instr: document.querySelector('.driver-popover-instruction')?.innerText || '',
    fb: document.querySelector('.driver-popover-feedback')?.innerText || '', focus: document.activeElement?.id || document.activeElement?.className || '', G: __ltx.G.state, idx: null}));
  const typeKeys = async (p, s) => { for (const ch of s) await p.keyboard.type(ch, {delay: 25}) };
  const waitTitle = async (p, t, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms){ const x = await pop(p); if (x.title === t) return x; await W(80) } return pop(p) };
  const store = p => ev(p, () => { try { const s = JSON.parse(localStorage.getItem('texterm') || '{}'); return {obs: (s.obs || []).length, rounds: (s.hist || s.rounds || []).length, tut: JSON.stringify(s.tutor || s.mast || null).length} } catch { return null } });
  const tours = p => ev(p, () => { try { return JSON.parse(localStorage.getItem('ltx-tours') || '{}').s || {} } catch { return {} } });
  const mode = async (p, m) => { await p.click(`#g-mode button[data-v=${m}]`); await W(700) };
  const clickBtn = async (p, sel) => { await p.click(sel); await W(350) };

  // ---------------------------------------------------------------- 1. first visit: basics, typed for real
  const a = await page();
  let x = await waitTitle(a, 'Welcome');
  const ready = await ev(a, () => ({bank: /equations from/.test(document.getElementById('bank').textContent), katex: !!window.katex, eq: document.getElementById('eq').innerText}));
  ok('first visit: the welcome appears once the bank and renderer are ready, with nothing presented behind it', x.on && ready.bank && ready.katex && x.G !== 'ACTIVE', JSON.stringify({x, ready}));
  const before = await store(a);
  await shot(a, 't1_welcome');
  await a.keyboard.press('Enter'); await W(500);
  x = await pop(a);
  ok('start goes to the sandbox: the answer box has the keyboard', x.title === 'Type it' && x.focus === 'tsb-inp' && /x\^2/.test(x.instr), JSON.stringify(x));
  await typeKeys(a, 'x^3'); await a.keyboard.press('Enter'); await W(500);
  x = await pop(a);
  ok('a wrong answer says so and stays on the step', x.title === 'Type it' && /not the same/i.test(x.fb), JSON.stringify(x));
  for (let i = 0; i < 3; i++) await a.keyboard.press('Backspace');
  await typeKeys(a, 'x^'); await W(150);
  const pv = await ev(a, () => document.getElementById('tsb-pv').innerHTML.length > 0);
  await typeKeys(a, '2'); await W(1200);
  x = await pop(a);
  ok('typing x^2 draws a live preview and is accepted as typed (no Enter needed)', pv && x.title === 'Any spelling', JSON.stringify(x));
  await shot(a, 't2_alias');
  await typeKeys(a, 'a \\le \\frac{1}{2}'); await W(400);
  const msg = await ev(a, () => document.getElementById('tsb-msg').textContent); await W(900);
  x = await pop(a);
  ok('\\le for \\leq is accepted and the walkthrough says they draw the same', /draw the same/.test(msg) && x.title === 'Hint', msg + ' ' + JSON.stringify(x));
  await a.keyboard.press('Tab'); await W(300);
  const hl = await ev(a, () => document.getElementById('tsb-hl').textContent); await W(1000);
  x = await pop(a);
  ok('tab shows part of the source and moves on', /\\sqrt/.test(hl) && x.title === 'Skip', hl + ' ' + JSON.stringify(x));
  await a.keyboard.press('Escape'); await W(1300);
  x = await pop(a);
  ok('esc skips inside the sandbox without closing the walkthrough', x.on && x.title === 'Modes', JSON.stringify(x));
  await shot(a, 't3_modes');
  await a.keyboard.press('ArrowLeft'); await W(500);
  x = await pop(a);
  const sbBack = await ev(a, () => !document.getElementById('tour-sb').hidden);
  ok('keyboard: ← goes back a step (the sandbox returns)', x.title === 'Skip' && sbBack, JSON.stringify(x));
  await a.keyboard.press('Escape'); await W(1200);   // skip again from the sandbox
  await a.keyboard.press('ArrowRight'); await W(500);
  x = await pop(a);
  ok('keyboard: → moves forward', x.title === 'Replay', JSON.stringify(x));
  await a.keyboard.press('Enter'); await W(1200);
  const d0 = await startSession(a); x = await pop(a);
  const after = await store(a), t1 = await tours(a);
  ok('(ported: practice waits on "start session") done: the start screen has focus, nothing runs before Enter; then the round starts with the answer box focused', d0.G === 'CONFIGURATION' && d0.focus === 'b-start' && !x.on && x.G === 'ACTIVE' && x.focus === 'inp', JSON.stringify([d0, x]));
  ok('the walkthrough changed no score, round, observation or mastery data', JSON.stringify(before) === JSON.stringify(after), JSON.stringify([before, after]));
  ok('stored: basics done (versioned id), practice covered by it', t1['basics@1']?.st === 'done' && t1['practice@1']?.st === 'covered', JSON.stringify(t1));

  // ---------------------------------------------------------------- 2. returning visitor; walkthroughs per mode
  await a.reload({waitUntil: 'networkidle0'}); await W(900);
  const r0 = await startSession(a); x = await pop(a);
  ok('(ported: practice waits on "start session") returning visitor: no welcome; the start screen has focus and Enter starts the round', !r0.on && r0.G === 'CONFIGURATION' && r0.focus === 'b-start' && !x.on && x.G === 'ACTIVE', JSON.stringify([r0, x]));
  await mode(a, 'compete');
  x = await waitTitle(a, 'Round length');
  ok('compete, first time: its walkthrough on the settings screen, clock not started', x.on && x.G === 'CONFIGURATION', JSON.stringify(x));
  await a.keyboard.press('ArrowRight'); await W(400);
  x = await pop(a);
  // Enter on the focused "done" button must finish the walkthrough, not start the round behind it
  await a.keyboard.press('Enter'); await W(600);
  x = await pop(a);
  ok('Enter while the walkthrough has the keyboard finishes it and does not start the timed round', !x.on && x.G === 'CONFIGURATION' && /start/.test(x.focus + (await ev(a, () => document.activeElement?.dataset.tour || ''))), JSON.stringify(x));
  await a.keyboard.press('Enter'); await W(700);
  x = await pop(a);
  ok('after it, Enter starts the round as usual', /^(ACTIVE|COUNTDOWN)$/.test(x.G), JSON.stringify(x));
  // a tour never starts by itself during a run
  const during = await ev(a, () => { Tours.enter('survival'); return Tours.isActive() });
  ok('no walkthrough starts by itself during a run', !during, String(during));
  await ev(a, () => { document.getElementById('b-new').click() }); await W(300);
  if (await ev(a, () => !document.getElementById('confirm').hidden)) await clickBtn(a, '#cf-ok');
  await mode(a, 'survival');
  if (await ev(a, () => !document.getElementById('confirm').hidden)){ await clickBtn(a, '#cf-ok'); await W(500) }
  x = await waitTitle(a, 'Run type');
  ok('survival, first time: its own walkthrough', x.on, JSON.stringify(x));
  await a.click('.driver-popover-close-btn'); await W(500);
  let t2 = await tours(a);
  ok('closing it stores "dismissed" for survival only; compete stays done', t2['survival@2']?.st === 'dismissed' && t2['compete@1']?.st === 'done', JSON.stringify(t2));
  await mode(a, 'compete'); await mode(a, 'survival'); await W(300);
  x = await pop(a);
  ok('re-entering modes shows nothing again', !x.on, JSON.stringify(x));
  await clickBtn(a, '#g-sfmt button[data-v=rated]'); await W(500);
  x = await waitTitle(a, 'Ranked');
  ok('ranked play, first time: its walkthrough (account needed, shown with the account control)', x.on, JSON.stringify(x));
  await shot(a, 't4_ranked');
  await a.keyboard.press('Escape'); await W(500);
  await clickBtn(a, '#g-sfmt button[data-v=standard]');
  await mode(a, 'learn');
  x = await waitTitle(a, 'Start here', 6000);
  const learnKeys = await ev(a, () => { const e = new KeyboardEvent('keydown', {key: '1', bubbles: true}); document.activeElement.dispatchEvent(e); return document.querySelector('[data-ask]') !== null });
  ok('learn, first time: points at the start choice; its number keys do not act behind the walkthrough', x.on && learnKeys, JSON.stringify(x));
  await shot(a, 't5_learn');
  await a.keyboard.press('ArrowRight'); await W(400); await a.keyboard.press('Enter'); await W(500);
  t2 = await tours(a);
  ok('learn walkthrough finished and stored', t2['learn@1']?.st === 'done', JSON.stringify(t2));

  // ---------------------------------------------------------------- 3. versions, help menu, replay, run protection
  await ev(a, () => { const j = JSON.parse(localStorage.getItem('ltx-tours')); delete j.s['compete@1']; j.s['compete@0'] = {st: 'done', at: 1}; localStorage.setItem('ltx-tours', JSON.stringify(j)) });
  await a.reload({waitUntil: 'networkidle0'}); await W(900);
  await mode(a, 'practice'); await mode(a, 'compete');
  x = await waitTitle(a, 'Round length');
  const bas = await tours(a);
  ok('a new version of one walkthrough (compete@1 over compete@0) shows it again, basics stays done', x.on && bas['basics@1']?.st === 'done', JSON.stringify(bas));
  await a.keyboard.press('Escape'); await W(400);
  await a.click('#tour-help'); await W(200);
  let m = await ev(a, () => ({open: !document.getElementById('tour-menu').hidden, f: document.activeElement?.dataset.replay, exp: document.getElementById('tour-help').getAttribute('aria-expanded')}));
  await a.keyboard.press('ArrowDown'); await a.keyboard.press('ArrowDown');
  const f2 = await ev(a, () => document.activeElement?.dataset.replay);
  await a.keyboard.press('Escape'); await W(200);
  const back = await ev(a, () => document.activeElement?.id);
  ok('help menu: opens with focus on the first item, arrows move, Esc closes and gives focus back', m.open && m.f === 'basics' && m.exp === 'true' && f2 === 'compete' && back === 'tour-help', JSON.stringify({m, f2, back}));
  await shot(a, 't6_menu');
  // replay during a timed round: the game asks first; "keep playing" leaves the run and the clock alone
  await a.keyboard.press('Enter'); await W(800);     // starts the compete round (focus is on the help button: click start instead)
  if (!/^(ACTIVE|COUNTDOWN)$/.test((await pop(a)).G)){ await ev(a, () => document.getElementById('b-start').click()); await W(800) }
  const t0 = await ev(a, () => __ltx.G.state);
  await a.click('#tour-help'); await W(150); await ev(a, () => document.querySelector('[data-replay=practice]').click()); await W(400);
  const conf = await ev(a, () => !document.getElementById('confirm').hidden);
  await clickBtn(a, '#cf-no');
  x = await pop(a);
  ok('replay during a timed run asks first; keeping playing leaves the run running and no walkthrough', /^(ACTIVE|COUNTDOWN)$/.test(t0) && conf && !x.on && x.G === t0 || x.G === 'ACTIVE' && conf && !x.on, JSON.stringify({t0, conf, x}));
  await a.click('#tour-help'); await W(150); await ev(a, () => document.querySelector('[data-replay=practice]').click()); await W(300);
  await clickBtn(a, '#cf-ok'); await W(600);
  x = await waitTitle(a, 'Difficulty');
  ok('replay after confirming: switches to practice and shows its walkthrough (even though covered)', x.on && x.G !== 'ACTIVE', JSON.stringify(x));
  await a.keyboard.press('Escape'); await W(700);
  const r1 = await startSession(a); x = await pop(a);
  ok('(ported: practice waits on "start session") after a dismissed replay the start button has focus; Enter starts the round with the answer box focused', r1.G === 'CONFIGURATION' && r1.focus === 'b-start' && !x.on && x.G === 'ACTIVE' && x.focus === 'inp', JSON.stringify([r1, x]));
  await a.click('#tour-help'); await W(150); await ev(a, () => document.querySelector('[data-replay=basics]').click()); await W(800);
  x = await waitTitle(a, 'Welcome');
  ok('basics can be replayed from the menu', x.on, JSON.stringify(x));
  await a.click('.ltx-notnow'); await W(700);
  t2 = await tours(a);
  ok('"not now" on a replay keeps basics done (a finished walkthrough stays finished)', t2['basics@1']?.st === 'done' && /CONFIGURATION|ACTIVE/.test((await pop(a)).G), JSON.stringify(t2));
  await a.close();

  // ---------------------------------------------------------------- 4. skipped and interrupted first runs
  const s = await page();
  await waitTitle(s, 'Welcome'); await s.click('.ltx-notnow'); await W(700);
  await startSession(s); x = await pop(s);
  ok('(ported: through "start session") "not now": dismissed, the round starts', !x.on && x.G === 'ACTIVE' && (await tours(s))['basics@1']?.st === 'dismissed', JSON.stringify(x));
  await s.reload({waitUntil: 'networkidle0'}); await W(900);
  ok('a dismissed welcome does not come back', !(await pop(s)).on);
  await s.close();
  const i = await page();
  await waitTitle(i, 'Welcome'); await i.keyboard.press('Enter'); await W(400); await typeKeys(i, 'x^');
  await i.reload({waitUntil: 'networkidle0'}); await W(900);
  x = await waitTitle(i, 'Welcome');
  ok('interrupted (page closed mid-way): the welcome is offered again from the start', x.on, JSON.stringify(x));
  await i.keyboard.press('Escape'); await W(600);
  ok('Esc on the welcome dismisses it', (await tours(i))['basics@1']?.st === 'dismissed');
  await i.close();

  // ---------------------------------------------------------------- 5. no localStorage, phone, reduced motion
  const n = await page({noStorage: true});
  x = await waitTitle(n, 'Welcome');
  await n.keyboard.press('Enter'); await W(300); await typeKeys(n, 'x^2'); await W(1200);
  const n2 = await pop(n);
  await n.click('.driver-popover-close-btn'); await W(700);
  await startSession(n); x = await pop(n);
  ok('localStorage unavailable: the walkthrough runs, closes, and the game plays', n2.title === 'Any spelling' && !x.on && x.G === 'ACTIVE' && !(await ev(n, () => Tours.stored)), JSON.stringify([n2, x]));
  await n.close();
  const ph = await page({w: 390, h: 844, mobile: true, reduced: true});
  x = await waitTitle(ph, 'Welcome');
  const cfg = await ev(ph, () => Tours._cfg());
  await ph.keyboard.press('Enter'); await W(400);
  const fit = await ev(ph, () => { const r = document.querySelector('.driver-popover').getBoundingClientRect(), t = document.getElementById('tsb-inp').getBoundingClientRect(); return {l: r.left, r: r.right, w: innerWidth, sw: document.documentElement.scrollWidth, inp: t.width} });
  await shot(ph, 't7_phone');
  ok('phone: the popover fits the screen, no sideways scrolling, the sandbox box is usable', fit.l >= 0 && fit.r <= fit.w && fit.sw <= fit.w + 1 && fit.inp > 300, JSON.stringify(fit));
  ok('reduced motion: no animation', cfg && cfg.animate === false && cfg.duration === 0, JSON.stringify(cfg && {animate: cfg.animate, duration: cfg.duration}));
  await ph.click('.driver-popover-close-btn'); await W(600);
  const hb = await ev(ph, () => { const r = document.getElementById('tour-help').getBoundingClientRect(); return {w: r.width, h: r.height, x: r.right <= innerWidth} });
  ok('phone: the help control stays on screen and big enough to tap', hb.x && hb.w >= 32 && hb.h >= 32, JSON.stringify(hb));
  await ph.close();

  // ---------------------------------------------------------------- 6. invitations and multiplayer
  const inv = await page({hash: '#room=ABCDEF', backend: true});
  x = await pop(inv);
  const flag = await ev(inv, () => JSON.parse(sessionStorage.getItem('ltx-tour-tab') || '{}').invite);
  ok('a multiplayer invitation link: no welcome, no multiplayer walkthrough in that tab', !x.on && flag === 1 && await ev(inv, () => !Tours.seen('basics')), JSON.stringify(x));
  await inv.close();
  const old = await page({hash: '#room-abcdef'});
  ok('an old peer-room invitation link: no welcome either', !(await pop(old)).on);
  await old.close();

  const u = await page({backend: true});
  await waitTitle(u, 'Welcome'); await ev(u, () => Tours.stop()); await W(600);
  const pr = await pop(u); await ev(u, () => Tours.stop()); await W(500);   // the practice walkthrough follows an interrupted basics
  ok('stopped by the page (not by the player): nothing stored, and practice gets its own walkthrough', !(await tours(u))['basics@1'] && pr.title === 'Difficulty', JSON.stringify(pr));
  await ev(u, () => Account.sendCode('tour@example.org', true)); await W(200);
  const code = be.sent.filter(y => y.email === 'tour@example.org').pop().code;
  await ev(u, c => Account.verify('tour@example.org', c), code); await W(300); await ev(u, () => Account.setUsername('touring1')); await W(800);
  await mode(u, 'multi'); await W(600);
  x = await waitTitle(u, 'Speed', 5000);
  ok('multiplayer home: Speed walkthrough for the selected discipline', x.on, JSON.stringify(x));
  await shot(u, 't8_speed');
  const poll = await ev(u, async () => { const a0 = document.querySelector('[data-tour="mx-speed"]'); await MPUI.paint(); return document.querySelector('[data-tour="mx-speed"]') === a0 });
  ok('the multiplayer screen is not rebuilt under the walkthrough', poll);
  await u.keyboard.press('ArrowRight'); await W(300); await u.keyboard.press('Enter'); await W(700);
  await u.click('[data-disc=arena]'); await W(500);
  x = await waitTitle(u, 'Arena');
  ok('choosing Arena the first time shows the Arena walkthrough', x.on, JSON.stringify(x));
  await u.keyboard.press('Escape'); await W(500);
  await u.click('[data-disc=endurance]'); await W(500);
  x = await waitTitle(u, 'Endurance');
  ok('and Endurance its own', x.on, JSON.stringify(x));
  await u.keyboard.press('Escape'); await W(1500);
  const mt = be.meta.get([...be.access.values()][0]) || {};
  const remote = Object.values(Object.fromEntries([...be.meta.entries()])).map(v => v.ltx_tours || {}).find(v => v['speed@1']);
  ok('signed in: walkthrough state is saved to the account (Auth user metadata)', remote && remote['speed@1']?.st === 'done' && remote['arena@1']?.st === 'dismissed', JSON.stringify(remote || mt));
  await u.close();
  // the same account in a new browser: state arrives with sign-in
  const v = await page({backend: true});
  await waitTitle(v, 'Welcome'); await ev(v, () => Tours.stop()); await W(500); await ev(v, () => Tours.stop()); await W(400);
  await ev(v, () => Account.sendCode('tour@example.org', false)); await W(200);
  const code2 = be.sent.filter(y => y.email === 'tour@example.org').pop().code;
  await ev(v, c => Account.verify('tour@example.org', c), code2); await W(1000);
  const tv = await tours(v);
  ok('registered account on a new device: synced state arrives after sign-in', tv['speed@1']?.st === 'done' && tv['arena@1']?.st === 'dismissed', JSON.stringify(tv));
  await v.close();

  // ---------------------------------------------------------------- 7. the sandbox expressions against the game's checker
  const c = await page();
  await ev(c, () => Tours.stop());
  const chk = await ev(c, async () => {
    const out = [];
    const cases = [['x^2', 'x^2', 'accept'], ['x^{2}', 'x^2', 'accept'], ['x^3', 'x^2', 'reject'], ['x2', 'x^2', 'reject'],
      ['a \\le \\frac{1}{2}', 'a \\leq \\frac{1}{2}', 'accept'], ['a\\leq\\frac12', 'a \\leq \\frac{1}{2}', 'accept'], ['a \\leqslant \\frac{1}{2}', 'a \\leq \\frac{1}{2}', 'reject'], ['a < \\frac{1}{2}', 'a \\leq \\frac{1}{2}', 'reject'],
      ['\\sqrt{x+1}', '\\sqrt{x+1}', 'accept'], ['\\sqrt{1+x}', '\\sqrt{x+1}', 'reject'], ['\\sqrt x+1', '\\sqrt{x+1}', 'reject']];
    for (const s of Tours.SB) cases.push([s.src, s.src, 'accept']);
    for (const [i, t, want] of cases){ const st = await window.__lessonCheck(i, t); out.push([i, t, want, st]) }
    return out;
  });
  const bad = chk.filter(r => r[2] !== r[3]);
  ok(`every sandbox expression and its expected variants go through the game's checker as intended (${chk.length} cases)`, !bad.length, JSON.stringify(bad));
  await c.close();

  ok('no page errors', !errs.length, errs.join(' | '));
  await b.close();
  console.log(`t33_tours: ${R.filter(Boolean).length}/${R.length} pass`);
  process.exit(R.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1) });
