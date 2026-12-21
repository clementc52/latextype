// Browser checks for Survival surv-2: one difficulty band per run, the deadline rule shared with multiplayer Endurance
// (mp.js), no hints, skips and timeouts as mistakes, records per rules version and band, and a rated run that goes
// past its first server sequence (no round cap). LOCAL EMULATION of the backend (server/test/emu.js): real handlers on
// a real Postgres (PGlite) with the repository migrations; only Supabase Auth is emulated.
// Serve the repo root (python3 -m http.server 8766) and run:
//   NODE_PATH=/home/user/work/node_modules node server/test/t35_survival.js [url]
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
  async function page(lag = 0){
    const ctx = await b.createBrowserContext(), p = await ctx.newPage();
    await p.setViewport({width: 1280, height: 1000}); p.on('pageerror', e => errs.push(e.message));
    await p.setRequestInterception(true);
    p.on('request', async rq => {
      if (!rq.url().startsWith(SB)) return rq.continue();
      const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, apikey', 'access-control-allow-methods': 'POST, OPTIONS'};
      if (rq.method() === 'OPTIONS') return rq.respond({status: 204, headers: cors, body: ''});
      try { const [st, body] = await be.handle(rq.url(), rq.method(), rq.headers(), rq.postData()); if (lag) await W(lag); rq.respond({status: st, headers: cors, contentType: 'application/json', body: body == null ? '' : JSON.stringify(body)}) }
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
  const st = p => ev(p, () => __ltx.G.state);
  const waitActive = async p => { for (let k = 0; k < 60 && (await st(p)) !== 'ACTIVE' && (await st(p)) !== 'RESULTS'; k++) await W(150) };

  // ---------------------------------------------------------------- casual survival
  const p = await page();
  await ev(p, () => { localStorage.setItem('ltx-tours', JSON.stringify({v: 1, s: Object.fromEntries(['basics', 'practice', 'compete', 'survival', 'ranked', 'learn'].map(k => [k + (k === 'survival' ? '@2' : '@1'), {st: 'done', at: 1}]))})); __ltx.store.surv = {runs: 7, cleared: 300, best: {c: 120, pts: 1, at: 1}, top: []} });
  await p.click('#g-mode button[data-v=survival]'); await W(500);
  ok('casual survival: a difficulty choice (easy, medium, hard), medium by default', await ev(p, () => !document.getElementById('w-sband').hidden && [...document.querySelectorAll('#g-sband button')].map(b => b.dataset.v).join() === 'easy,medium,hard' && document.querySelector('#g-sband .on').dataset.v === 'medium'));
  await p.click('#g-sband button[data-v=hard]'); await W(500);
  await p.click('#b-start'); await W(400); await waitActive(p);
  const [hlo, hhi] = await ev(p, () => __ltx.survBand('hard'));
  const e0 = await ev(p, () => ({T: __ltx.cur.T, len: __ltx.exprDL.len, want: Math.round(window.MPRules.survivalDeadline(__ltx.cur.T, 1) * 1000), tag: document.getElementById('tag').textContent, hint: document.getElementById('b-hint').disabled}));
  ok('the run stays in the chosen band (hard: corpus time 14–24 s)', e0.T >= hlo && e0.T <= hhi, JSON.stringify(e0));
  ok('the first deadline is the shared rule (mp.js survivalDeadline, round 1)', Math.abs(e0.len - e0.want) < 2, JSON.stringify(e0));
  ok('the tag names the band, hints are off', /^hard/.test(e0.tag) && e0.hint, e0.tag);
  const rows = [];
  for (let k = 0; k < 4 && (await st(p)) === 'ACTIVE'; k++){
    rows.push(await ev(p, () => ({T: __ltx.cur.T, len: __ltx.exprDL.len, k: __ltx.round.sv.k, want: Math.round(window.MPRules.survivalDeadline(__ltx.cur.T, __ltx.round.sv.k + 1) * 1000)})));
    const t0 = Date.now(); await ev(p, () => __ltx.skip()); await waitActive(p); rows[rows.length - 1].gap = Date.now() - t0;
  }
  ok('every expression stays in the band; each deadline is round k + 1 of the shared rule', rows.every(r => r.T >= hlo && r.T <= hhi) && rows.every((r, i) => r.k === i && Math.abs(r.len - r.want) < 2), JSON.stringify(rows.map(r => r.T)));
  ok('the allowance (deadline ÷ (T + r0)) shrinks every expression, a miss resets nothing', rows.every((r, i) => i === 0 || r.len / (r.T + 1.5) < rows[i - 1].len / (rows[i - 1].T + 1.5)), JSON.stringify(rows.map(r => +(r.len / 1000 / (r.T + 1.5)).toFixed(3))));
  ok('skips count as mistakes; the fourth mistake ends the run', await st(p) === 'RESULTS' && await ev(p, () => __ltx.round.sv.miss === 4));
  ok('short pause after a mistake (under 1.5 s before the next expression)', rows.slice(0, 3).every(r => r.gap < 1500), JSON.stringify(rows.map(r => r.gap)));
  const bk = await ev(p, () => ({hard: __ltx.store.sv2?.b?.['standard:hard'], med: __ltx.store.sv2?.b?.['standard:medium'], old: __ltx.store.surv, lb: document.getElementById('r-lb').textContent}));
  ok('records: the run is kept under surv-2 for hard only; the earlier rules\' records are untouched and not compared', bk.hard?.runs === 1 && !bk.med && bk.old.runs === 7 && bk.old.best.c === 120 && /hard · 1 run/.test(bk.lb), JSON.stringify({hard: bk.hard?.runs, old: bk.old, lb: bk.lb.slice(0, 60)}));
  await ev(p, () => __ltx.openProfile()); await W(800);
  const pf = await ev(p, () => document.getElementById('pf-body').textContent);
  ok('profile: survival bests by band, earlier rules listed apart', /casual hard · 1 runs · best 0/.test(pf) && /before surv-2 \(other rules\): casual best 120/.test(pf), (pf.match(/survival[^]*?(?=last )/) || [''])[0].slice(0, 200));
  await ev(p, () => document.getElementById('pf-close').click()); await W(200);
  await ev(p, () => document.getElementById('r-again')?.click()); await W(300);
  await p.click('#g-sfmt button[data-v=rated]'); await W(400);
  ok('rated survival: no difficulty choice (always the rated band)', await ev(p, () => document.getElementById('w-sband').hidden));

  // ---------------------------------------------------------------- rated survival on the (emulated) server
  const q = await page();
  await signUp(q, 'surv@example.org', 'survivor');
  await ev(q, () => localStorage.setItem('ltx-tours', JSON.stringify({v: 1, s: Object.fromEntries(['basics', 'practice', 'compete', 'survival', 'ranked', 'learn'].map(k => [k + (k === 'survival' ? '@2' : '@1'), {st: 'done', at: 1}]))})));
  await q.click('#g-mode button[data-v=survival]'); await W(300); await q.click('#g-sfmt button[data-v=rated]'); await W(400);
  await q.click('#b-start'); await W(300); await q.click('#tcrpop-ok'); await W(3500); await waitActive(q);
  const att = (await be.db.query(`select a.id, a.seq, a.versions from public.rated_attempts a join public.profiles p on p.id = a.user_id where p.username = 'survivor' order by a.created_at desc limit 1`)).rows[0];
  const r0 = await ev(q, () => ({len: __ltx.exprDL.len, tag: document.getElementById('tag').textContent, hint: document.getElementById('b-hint').disabled}));
  ok('rated: the server sets the deadline of round 1 by the shared rule; the page uses it', Math.abs(r0.len - att.seq[0].lim) < 2 && att.seq[0].lim === Math.round(window_mp().survivalDeadline(att.seq[0].t, 1) * 1000), JSON.stringify({len: r0.len, lim: att.seq[0].lim}));
  ok('rated: medium band, rules surv-2 recorded on the attempt, hints off', /^medium · rated survival · 1/.test(r0.tag) && att.versions.limits === 'surv-2' && r0.hint, r0.tag);
  // cut the server sequence to 3 expressions: solving them must not end the run (no round cap)
  await be.db.query(`update public.rated_attempts set seq = (select jsonb_agg(x order by i) from jsonb_array_elements(seq) with ordinality s(x, i) where i <= 3) where id = $1`, [att.id]);
  const srcAt = async k => (await be.db.query(`select seq -> $2::int ->> 'src' s from public.rated_attempts where id = $1`, [att.id, k])).rows[0].s;
  for (let k = 0; k < 5; k++){
    await waitActive(q); if ((await st(q)) !== 'ACTIVE') break;
    await q.focus('#inp'); await q.keyboard.type(await srcAt(k), {delay: 4}); await W(1800);
  }
  const after = await ev(q, () => ({st: __ltx.G.state, solved: __ltx.round.solved, tag: document.getElementById('tag').textContent}));
  const n2 = (await be.db.query('select jsonb_array_length(seq) n, state from public.rated_attempts where id = $1', [att.id])).rows[0];
  ok('rated: the run continues past the first sequence (extended on the server; no round cap)', after.st === 'ACTIVE' && after.solved >= 4 && n2.n > 3 && n2.state === 'active', JSON.stringify({...after, n: n2.n}));
  await ev(q, () => __ltx.skip()); await W(1200); await waitActive(q);
  ok('rated: a skip is a mistake on the server too', (await be.db.query('select miss from public.rated_attempts where id = $1', [att.id])).rows[0].miss === 1);

  // ---------------------------------------------------------------- fast-1: no wait to start, no wait to confirm
  {
    const f = await page();
    await ev(f, () => localStorage.setItem('ltx-tours', JSON.stringify({v: 1, s: Object.fromEntries(['basics', 'practice', 'compete', 'survival', 'ranked', 'learn'].map(k => [k + (k === 'survival' ? '@2' : '@1'), {st: 'done', at: 1}]))})));
    await f.click('#g-mode button[data-v=survival]'); await W(400);
    const t0 = Date.now(); await f.click('#b-start');
    for (let k = 0; k < 100 && (await st(f)) !== 'ACTIVE'; k++) await W(20);
    const dt = Date.now() - t0;
    ok('fast-1: casual survival starts at once (no countdown, no wait for the whole bank)', (await st(f)) === 'ACTIVE' && dt < 700, dt + ' ms');
    const t1 = await ev(f, () => __ltx.cur.t); await f.focus('#inp'); await f.keyboard.type(t1, {delay: 2});
    const c0 = Date.now(); for (let k = 0; k < 50 && (await ev(f, () => __ltx.round.solved)) < 1; k++) await W(10);
    ok('fast-1: casual: a right answer counts the moment it is typed', (await ev(f, () => __ltx.round.solved)) === 1 && Date.now() - c0 < 150, (Date.now() - c0) + ' ms');
    await f.close();
  }
  {
    const LAG = 800, z = await page(LAG);   // every answer from the (emulated) server arrives 0.8 s late
    await signUp(z, 'fast@example.org', 'quickone');
    await ev(z, () => localStorage.setItem('ltx-tours', JSON.stringify({v: 1, s: Object.fromEntries(['basics', 'practice', 'compete', 'survival', 'ranked', 'learn'].map(k => [k + (k === 'survival' ? '@2' : '@1'), {st: 'done', at: 1}]))})));
    await z.click('#g-mode button[data-v=survival]'); await W(300); await z.click('#g-sfmt button[data-v=rated]'); await W(400);
    await z.click('#b-start'); await W(300); const t0 = Date.now(); await z.click('#tcrpop-ok');
    for (let k = 0; k < 300 && (await st(z)) !== 'ACTIVE'; k++) await W(20);
    const dt = Date.now() - t0;
    ok('fast-1: rated survival starts after one server round trip (first expression comes with the start)', (await st(z)) === 'ACTIVE' && dt < 2 * LAG + 600, dt + ' ms');
    const za = (await be.db.query(`select a.id from public.rated_attempts a join public.profiles p on p.id = a.user_id where p.username = 'quickone' order by a.created_at desc limit 1`)).rows[0].id;
    const srcZ = async () => (await be.db.query(`select seq -> (k - 1) ->> 'src' s from public.rated_attempts where id = $1`, [za])).rows[0].s;
    const gaps = [], confirm = [];
    for (let k = 0; k < 3; k++){
      await z.focus('#inp'); const s0 = await srcZ(); await z.keyboard.type(s0, {delay: 2});
      const c0 = Date.now(); for (let i = 0; i < 100 && (await ev(z, () => __ltx.round.solved)) < k + 1; i++) await W(10);
      confirm.push(Date.now() - c0);
      const g0 = Date.now(); for (let i = 0; i < 300 && ((await st(z)) !== 'ACTIVE' || (await ev(z, () => __ltx.cur.srvK)) !== k + 1); i++) await W(20);
      gaps.push(Date.now() - g0);
    }
    ok('fast-1: rated: a right answer counts on the page at once, without waiting for the server (0.8 s away)', confirm.every(c => c < 200), JSON.stringify(confirm));
    ok('fast-1: rated: the next expression follows after one round trip (it comes with the verdict)', gaps.every(g => g < LAG + 700), JSON.stringify(gaps));
    const obs = (await be.db.query('select obs, miss from public.rated_attempts where id = $1', [za])).rows[0];
    ok('fast-1: rated: the server counted all three as solved, no mistakes', obs.obs.length >= 3 && obs.obs.slice(0, 3).every(o => o.kind === 'solved') && obs.miss === 0, JSON.stringify(obs.obs.map(o => o.kind)));
    await z.close();
  }

  ok('no page errors', !errs.length, errs.join(' | '));
  console.log(`t35_survival (local emulation): ${R.filter(Boolean).length}/${R.length} pass`);
  await b.close(); process.exit(R.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1) });
function window_mp(){ return require('../../mp.js') }
