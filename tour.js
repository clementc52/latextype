/* \LaTeX\text{type} walkthroughs (tour-1), on Driver.js 1.14 (vendor/driver, MIT).
 *
 * One short first-run walkthrough ("basics") with a sandboxed, untimed expression of its own, and one short walkthrough
 * per mode, shown the first time that mode is entered. Nothing here touches the game state: the sandbox has its own
 * input, preview, hint and skip, and checks answers with the same equivalence checker as the game (ctx.check), but
 * records nothing anywhere except which walkthroughs were finished or dismissed.
 *
 * State: localStorage 'ltx-tours' = {v: 1, s: {'<name>@<version>': {st: 'done' | 'dismissed' | 'covered', at}}}. A
 * walkthrough is identified by name and version, so a new feature gets a new version of one walkthrough without
 * replaying the others. Without storage, state lives in memory for the page (and the session flag below); gameplay
 * never depends on it. Signed-in players' state is also kept in their account's metadata (Account.prefs).
 *
 * A walkthrough never starts by itself during a run, over a dialog, or in a tab that opened with a multiplayer
 * invitation link (that tab gets no general onboarding at all; the next visit does). */
(function (root) {
  'use strict';
  const VERSION = 'tour-1', KEY = 'ltx-tours', SKEY = 'ltx-tour-tab';
  const IDS = {basics: 'basics@1', practice: 'practice@1', compete: 'compete@1', survival: 'survival@2', ranked: 'ranked@1', learn: 'learn@1',
    speed: 'speed@1', endurance: 'endurance@1', arena: 'arena@1', rankedhub: 'rankedhub@1', boards: 'boards@1'};
  const MENU = [['basics', 'basics'], ['practice', 'practice'], ['compete', 'compete'], ['survival', 'survival'], ['ranked', 'ranked play'], ['learn', 'learn'],
    ['speed', 'multiplayer: Speed'], ['endurance', 'multiplayer: Endurance'], ['arena', 'multiplayer: Arena'], ['rankedhub', 'ranked screen'], ['boards', 'leaderboards']];
  // walkthroughs of account pages (acctui.js): page name -> walkthrough
  const PAGE = {ranked: 'rankedhub', board: 'boards'}, PAGE_OF = {rankedhub: 'ranked', boards: 'board'};
  const $ = id => document.getElementById(id);
  const T = s => `[data-tour="${s}"]`;
  const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false } };

  // ---------------------------------------------------------------- persistence
  let mem = {v: 1, s: {}}, stored = true, tab = {};
  function load(){
    try { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); if (j && j.s && typeof j.s === 'object') mem = {v: 1, s: j.s} } catch { stored = false }
    try { tab = JSON.parse(sessionStorage.getItem(SKEY) || '{}') || {} } catch { tab = {} }
  }
  const writeTab = () => { try { sessionStorage.setItem(SKEY, JSON.stringify(tab)) } catch {} };
  function stateOf(name){ const e = mem.s[IDS[name]]; return e ? e.st : null }
  function mark(name, st){
    const id = IDS[name], cur = mem.s[id];
    if (cur && cur.st === 'done' && st !== 'done') return;          // a finished walkthrough stays finished
    mem.s[id] = {st, at: Date.now()};
    try { localStorage.setItem(KEY, JSON.stringify(mem)); stored = true } catch { stored = false }
    tab[id] = st; writeTab();
    push();
  }
  const seen = name => !!stateOf(name) || (!stored && !!tab[IDS[name]]);   // the tab copy only matters when storage is refused

  // account sync: the walkthrough state rides in the user's metadata (Supabase Auth), merged by id, newest wins
  let syncedFor = null, pushT = 0;
  const acct = () => root.Account;
  function merge(remote){
    let changed = false, extra = false;
    for (const [id, e] of Object.entries(remote || {})){
      if (!e || typeof e.st !== 'string' || !/^[a-z]+@\d+$/.test(id)) continue;
      const l = mem.s[id];
      if (!l || (e.at || 0) > (l.at || 0) && !(l.st === 'done' && e.st !== 'done')){ mem.s[id] = {st: e.st, at: +e.at || Date.now()}; changed = true }
    }
    for (const id of Object.keys(mem.s)) if (!remote || !remote[id]) extra = true;
    if (changed) try { localStorage.setItem(KEY, JSON.stringify(mem)) } catch {}
    return extra;
  }
  async function pull(){
    const A = acct(); if (!A || !A.prefs) return;
    const S = A.state(); const uid = S.session && S.session.uid;
    if (!uid || syncedFor === uid || S.backend !== 'up') return;
    syncedFor = uid;
    try { const r = await A.prefs(); if (r && r.ok && merge(r.data && r.data.ltx_tours)) push(true) } catch {}
  }
  function push(now){
    const A = acct(); if (!A || !A.prefs) return;
    const S = A.state(); if (!S.session || S.backend !== 'up') return;
    clearTimeout(pushT);
    pushT = setTimeout(() => { pushT = 0; A.prefs({ltx_tours: mem.s}).catch(() => {}) }, now ? 0 : 400);
  }

  // ---------------------------------------------------------------- engine
  let ctx = null, drv = null, active = null, forced = null, prevFocus = null, queue = Promise.resolve();
  const isActive = () => !!(drv && drv.isActive());
  function visible(sel){
    const el = document.querySelector(sel); if (!el) return false;
    const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  }
  // can a walkthrough start by itself now?
  // automated browsers (the game's older test suites) get no walkthrough unless a test asks for them
  const auto = () => !(navigator.webdriver && !(root.LTX_CONFIG && root.LTX_CONFIG.toursInTests));
  function quiet(){
    if (isActive() || tab.invite || !auto()) return false;
    if (ctx && ctx.busy && ctx.busy()) return false;
    if (document.querySelector('.over.show, .tcrpop') || ($('confirm') && !$('confirm').hidden)) return false;
    return true;
  }
  function config(extra){
    const rm = reduced();
    return {
      animate: !rm, duration: rm ? 0 : 180, smoothScroll: !rm, overlayColor: '#000', overlayOpacity: document.documentElement.dataset.theme === 'light' ? .4 : .62, stagePadding: 6, stageRadius: 6,
      popoverClass: 'ltx-tour', popoverOffset: 10, showProgress: true, progressText: '{{current}} / {{total}}',
      nextBtnText: 'next', prevBtnText: 'back', doneBtnText: 'done', closeBtnLabel: 'close walkthrough', allowKeyboardControl: true,
      ...extra
    };
  }
  /* run(name, steps, opts) -> Promise<'done' | 'dismissed' | 'interrupted'>. Steps whose element is not on screen are
   * dropped (a layout can hide a control); a walkthrough with no step left is not shown and not marked. */
  function run(name, steps, opts = {}){
    if (isActive()) stop();
    steps = steps.filter(s => !s.element || typeof s.element !== 'string' || visible(s.element) || s.waitForElement || (s.data && s.data.keep));
    if (!steps.length) return Promise.resolve('skipped');
    // no disabled "back" on a first step
    steps = steps.map((st, i) => i === 0 && st.popover && !st.popover.showButtons ? {...st, popover: {...st.popover, showButtons: ['next', 'close']}} : st);
    prevFocus = document.activeElement;
    document.body.classList.add('touring');
    return new Promise(done => {
      let how = 'interrupted';
      drv = root.driver.js.driver(config({
        steps,
        onPopoverRender: (p, o) => {
          p.wrapper.setAttribute('aria-label', 'walkthrough: ' + (o.state.activeStep?.popover?.title || name));
          if (o.index === 0 && opts.notNow){
            const b = document.createElement('button'); b.type = 'button'; b.className = 'driver-popover-footer-btn ltx-notnow'; b.textContent = 'not now';
            b.onclick = () => { how = 'dismissed'; drv.destroy() };
            p.footerButtons.prepend(b);
          }
          opts.onRender && opts.onRender(p, o);
        },
        onDestroyStarted: (el, step, o) => { if (o.reason === 'done') how = 'done'; else if (o.reason === 'close' || o.reason === 'escape' || o.reason === 'overlay') how = 'dismissed'; drv.destroy() },
        onDestroyed: () => {
          document.body.classList.remove('touring');
          active = null; drv = null;
          if (how === 'done' || how === 'dismissed') mark(name, how);
          opts.onEnd && opts.onEnd(how);
          restoreFocus(opts.focusAfter);
          done(how);
        }
      }));
      active = name;
      drv.drive();
    });
  }
  function stop(){ if (drv) { try { drv.destroy() } catch {} } }
  // focus goes back where it was, if that element is still on screen; otherwise to the caller's choice
  function restoreFocus(fallback){
    const el = prevFocus; prevFocus = null;
    setTimeout(() => {
      if (el && el.isConnected && el !== document.body && el.getClientRects().length && !el.closest('.driver-popover')){ try { el.focus({preventScroll: true}); return } catch {} }
      if (typeof fallback === 'function') fallback(); else if (ctx && ctx.focusBack) ctx.focusBack();
    }, 0);
  }
  // one walkthrough at a time; a request while one runs waits for it
  const later = f => { queue = queue.then(f, f); return queue };

  // ---------------------------------------------------------------- the sandbox (basics)
  const SB = [
    {src: 'x^2'},
    {src: 'a \\leq \\frac{1}{2}'},
    {src: '\\sqrt{x+1}', hints: ['\\sqrt{\\;\\cdot\\;}', '\\sqrt{x+1}'], hintSrc: ['\\sqrt{…}', '\\sqrt{x+1}']}
  ];
  const sb = {i: 0, hint: 0, want: null, t: 0, solved: false};
  function sbBuild(){
    if ($('tour-sb')) return $('tour-sb');
    const s = document.createElement('section'); s.id = 'tour-sb'; s.setAttribute('aria-label', 'walkthrough sandbox'); s.hidden = true;
    s.innerHTML = `<div class="tsb" data-tour="sb-play">
      <div class="stage tsb-stage"><span class="tag">walkthrough · not scored</span><div id="tsb-eq" aria-live="polite"></div></div>
      <div class="blind show"><textarea id="tsb-inp" rows="1" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="type the LaTeX for this equation" placeholder="type LaTeX"></textarea>
       <div class="prev"><span>preview</span><span id="tsb-pv"></span></div><div id="tsb-hl" class="tsb-hl"></div></div>
      <div class="ctl"><button id="tsb-hint" type="button">hint<kbd>tab</kbd></button><button id="tsb-skip" type="button">skip<kbd>esc</kbd></button><span class="msg" id="tsb-msg" role="status"></span></div></div>`;
    const main = document.querySelector('main'); main.insertBefore(s, main.firstChild);
    const ta = $('tsb-inp');
    ta.addEventListener('input', sbInput);
    ta.addEventListener('keydown', e => {
      if (e.key === 'Tab' && !e.shiftKey){ e.preventDefault(); e.stopPropagation(); sbHint() }
      else if (e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); sbSkip() }
      else if (e.key === 'Enter'){ e.preventDefault(); e.stopPropagation(); sbCheck(true) }
    });
    $('tsb-hint').onclick = () => { sbHint(); ta.focus() };
    $('tsb-skip').onclick = () => { sbSkip(); ta.focus() };
    return s;
  }
  function sbShow(on){ sbBuild().hidden = !on; document.body.classList.toggle('tour-sb', on) }
  function sbLoad(i, want, noFocus){
    sb.i = i; sb.hint = 0; sb.want = want; sb.solved = false;
    $('tsb-eq').innerHTML = ctx.kx(SB[i].src) || SB[i].src;
    $('tsb-inp').value = ''; $('tsb-inp').readOnly = false; $('tsb-pv').innerHTML = ''; $('tsb-hl').textContent = ''; $('tsb-msg').textContent = '';
    $('tsb-eq').parentElement.classList.remove('flash');
    if (!noFocus) setTimeout(() => { const ta = $('tsb-inp'); if (ta && !sbBuild().hidden) ta.focus({preventScroll: true}) }, 30);
  }
  function sbInput(){
    const v = $('tsb-inp').value;
    $('tsb-pv').innerHTML = v.trim() ? (ctx.kx(v) || '…') : '';
    clearTimeout(sb.t); sb.t = setTimeout(() => sbCheck(false), 150);
  }
  async function sbCheck(explicit){
    const v = $('tsb-inp').value, it = SB[sb.i]; if (sb.solved || !v.trim()) return;
    let st = 'reject'; try { st = await ctx.check(v, it.src) } catch {}
    if (v !== $('tsb-inp').value || sb.solved) return;
    if (st === 'accept'){
      sb.solved = true; $('tsb-inp').readOnly = true;
      const st2 = $('tsb-eq').parentElement; st2.classList.remove('flash'); void st2.offsetWidth; st2.classList.add('flash');
      $('tsb-msg').textContent = sb.want === 'alias' && /\\le(?![a-z])/.test(v) ? 'right: \\le and \\leq draw the same' : 'right';
      if (sb.want === 'solve' || sb.want === 'alias') setTimeout(() => drv && drv.moveNext(), reduced() ? 250 : 650);
    } else if (explicit){
      $('tsb-msg').textContent = st === 'incomplete' ? 'not finished yet' : 'not the same drawing yet';
      drv && drv.nudge(st === 'incomplete' ? 'Not finished yet.' : 'Not the same drawing yet.');
    }
  }
  function sbHint(){
    const it = SB[sb.i];
    if (!it.hints){ $('tsb-msg').textContent = 'no hint needed here'; return }
    sb.hint = Math.min(sb.hint + 1, it.hints.length);
    $('tsb-hl').textContent = it.hintSrc[sb.hint - 1];
    $('tsb-msg').textContent = sb.hint < it.hints.length ? 'hint · in a real round this costs part of the credit' : 'whole source shown';
    if (sb.want === 'hint') setTimeout(() => drv && drv.moveNext(), reduced() ? 300 : 900);
  }
  function sbSkip(){
    const it = SB[sb.i];
    $('tsb-hl').textContent = it.hintSrc ? it.hintSrc[it.hintSrc.length - 1] : it.src;
    $('tsb-msg').textContent = 'skipped · in a real round this costs points';
    sb.solved = true; $('tsb-inp').readOnly = true;
    setTimeout(() => drv && drv.moveNext(), reduced() ? 300 : 900);      // skipping any exercise moves the walkthrough on
  }

  function basicsSteps(){
    const play = T('sb-play');
    const sbStep = (i, want, title, instruction, description) => ({
      element: play, focus: 'element', data: {keep: 1}, popover: {title, description, instruction, side: 'bottom', align: 'start', showButtons: ['close']},
      onHighlightStarted: () => { sbShow(true); sbLoad(i, want) },
      onHighlighted: () => setTimeout(() => $('tsb-inp').focus({preventScroll: true}), 20)
    });
    return [
      {popover: {title: 'Welcome', description: 'Type the LaTeX for the equation shown. A one-minute try, not scored.', nextBtnText: 'start', showButtons: ['next', 'close']},
        onHighlightStarted: () => { sbShow(true); sbLoad(0, null, true) }},   // the sandbox shows, dimmed, behind the welcome
      sbStep(0, 'solve', 'Type it', 'Type <code>x^2</code>.', 'The preview draws what you type. A match is accepted as you type.'),
      sbStep(1, 'alias', 'Any spelling', 'Type it, using <code>\\le</code> for <code>\\leq</code>.', 'Anything that draws the same counts.'),
      sbStep(2, 'hint', 'Hint', 'Press <kbd>tab</kbd> for part of the source.', 'In a real round a hint costs part of the credit.'),
      sbStep(2, 'skip', 'Skip', 'Press <kbd>esc</kbd> to move on.', 'Skipping costs points and ends a streak.'),
      {element: T('modes'), popover: {title: 'Modes', side: 'bottom', align: 'start', description: `<dl class="ltx-modes">
        <dt>practice</dt><dd>untimed</dd><dt>compete</dt><dd>timed round</dd><dt>survival</dt><dd>a shrinking clock, 3 mistakes</dd>
        <dt>multiplayer</dt><dd>Speed · Endurance · Arena</dd><dt>learn</dt><dd>lessons</dd></dl>`},
        onHighlightStarted: () => sbShow(false)},
      {element: T('help'), popover: {title: 'Replay', description: 'Any walkthrough, any time.', side: 'bottom', align: 'end'}}
    ];
  }
  function runBasics(){
    sbBuild();
    return run('basics', basicsSteps(), {notNow: true, onEnd: how => { sbShow(false); sb.want = null; if ((how === 'done' || how === 'dismissed') && !seen('practice')) mark('practice', 'covered') }});
  }

  // ---------------------------------------------------------------- mode walkthroughs
  const P = (sel, title, description, extra) => ({element: T(sel), popover: {title, description, side: 'bottom', align: 'start', ...(extra || {})}});
  const STEPS = {
    practice: () => [
      P('difficulty', 'Difficulty', 'Pick a level and a round length.'),
      P('controls', 'Keys', '<kbd>tab</kbd> hint · <kbd>esc</kbd> skip · <kbd>ctrl ↵</kbd> restart', {side: 'top'}),
      P('start', 'Start', 'Nothing runs until you start the session.', {side: 'top'})
    ],
    compete: () => [
      P('duration', 'Round length', 'Solve as many as you can in this time.'),
      P('start', 'Start', 'The clock starts here. Pasting is off.', {side: 'top'})
    ],
    survival: () => [
      P('runs', 'Run type', 'casual and personal timing are unrated. rated and ranked set count toward your TCR.'),
      P('lives', 'Mistakes', 'Every clock is shorter than the last, and it never stops shrinking. 3 mistakes allowed; skips and timeouts count. No hints.'),
      P('start', 'Start', 'Nothing runs until you start.', {side: 'top'})
    ],
    ranked: () => (ctx.mode() === 'multi' ? [
      P('mx-rules', 'Ranked', 'Matchmaking with fixed settings. Counts toward your rating.'),
      P('mx-actions', 'Find a match', 'You can cancel while searching.')
    ] : [
      P('runs', 'Ranked', 'rated: one run toward your TCR. ranked set: 20 timed equations, 5 a day. Leaving counts as finished.'),
      ...(ctx.canRate && ctx.canRate() ? [] : [P('account', 'Account', 'Rated play needs a verified account.', {align: 'end'})])
    ]),
    learn: () => [
      document.querySelector(T('learn-ask')) ? P('learn-ask', 'Start here', 'Place me is a short test that skips what you know.')
        : P('learn-task', 'Exercises', '<kbd>↵</kbd> checks · <kbd>alt h</kbd> hint · <kbd>alt s</kbd> skip'),
      P('curriculum', 'Curriculum', 'Every lesson and command. <kbd>alt c</kbd>', {align: 'end'})
    ],
    speed: () => [
      P('mx-speed', 'Speed', 'Everyone gets the same sequence. Harder ones score more. <kbd>↵</kbd> submits, <kbd>alt s</kbd> skips.'),
      P('mx-actions', 'Play', 'Ranked: find a match. Casual: create or join a room.')
    ],
    endurance: () => [
      P('mx-endurance', 'Endurance', 'One expression per round, for everyone. The time allowed shrinks; miss it and you are out.'),
      P('mx-actions', 'Play', 'Ranked: find a match. Casual: create or join a room.')
    ],
    rankedhub: () => [
      P('rk-tcr', 'TCR', 'These four count toward your overall rating.'),
      P('rk-mp', 'Multiplayer', 'Each discipline has its own rating. Speed and Endurance also count toward your TCR.', {side: 'top'})
    ],
    boards: () => [
      P('lb-kind', 'Boards', 'Overall TCR or one discipline. The menu beside it picks global, country, university, friends or near your rating.')
    ],
    arena: () => [
      P('mx-arena', 'Arena', 'Ten problems open at once. The first three to solve each one score. <kbd>alt a</kbd>–<kbd>j</kbd> picks a problem.'),
      P('mx-actions', 'Play', 'Ranked: find a match. Casual: create or join a room.')
    ]
  };
  const MPN = new Set(['speed', 'endurance', 'arena']);
  const startMode = name => run(name, STEPS[name](), {onEnd: () => { if ((MPN.has(name) || name === 'ranked') && root.MPUI) setTimeout(() => root.MPUI.paint(), 0) }});

  // ---------------------------------------------------------------- hooks called by the game
  /* before the first round of the page: the basics walkthrough for a first visit. Resolves when it is over (or at once). */
  function firstRun(){
    if (!ctx) return Promise.resolve();
    if (forced === 'basics'){ forced = null; return later(runBasics) }
    if (seen('basics') || tab.invite || !quiet()) return Promise.resolve();
    return later(runBasics);
  }
  /* a mode was entered (its screen is drawn). gate(mode, go): for practice, the walkthrough runs before the round. */
  function enter(mode, go){
    const want = pick(mode);
    if (!want){ if (go) go(); return }
    later(async () => {
      if (want === 'learn') await waitFor(() => document.querySelector(T('learn-ask')) || document.querySelector('#ls-task .lk-kind, #ls-task textarea'), 4000);
      if (want === 'basics') await runBasics(); else await startMode(want);
    }).then(() => go && go());
  }
  function pick(mode){
    const f = forced; forced = null;
    if (f && (f === 'basics' || f === mode || (f === 'ranked' && mode === 'survival'))) return f;
    if (!quiet()) return null;
    if (STEPS[mode] && !seen(mode)) return mode;
    if (mode === 'survival' && ctx.rankedFmt && ctx.rankedFmt() && !seen('ranked')) return 'ranked';
    return null;
  }
  // the multiplayer home screen is showing with this discipline selected
  function mpHome(disc, ranked){
    if (tab.invite && forced !== disc && forced !== 'ranked') return;
    let want = null;
    if (forced === disc || forced === 'ranked'){ want = forced; forced = null }
    else if (!quiet()) return;
    else if (!seen(disc)) want = disc;
    else if (ranked && !seen('ranked')) want = 'ranked';
    if (want && !isActive()) later(() => startMode(want));
  }
  // an account page is showing (ranked, leaderboards)
  function page(pt){
    const name = PAGE[pt]; if (!name) return;
    let want = null;
    if (forced === name){ want = name; forced = null }
    else if (quiet() && !seen(name)) want = name;
    if (want && !isActive()) later(() => startMode(want));
  }
  const waitFor = (f, ms) => new Promise(res => { const t0 = Date.now(); (function poll(){ if (f() || Date.now() - t0 > ms) return res(); setTimeout(poll, 80) })() });

  // replay from the help menu: switch to the walkthrough's mode (the game confirms leaving a run), then run it
  const MODE_OF = {basics: 'practice', practice: 'practice', compete: 'compete', survival: 'survival', ranked: 'survival', learn: 'learn', speed: 'multi', endurance: 'multi', arena: 'multi'};
  function replay(name){
    if (!IDS[name]) return;
    closeMenu(false);
    forced = name;
    if (PAGE_OF[name]){ if (root.AcctUI) root.AcctUI.go(PAGE_OF[name]); return }
    ctx.goMode(MODE_OF[name], name);
    setTimeout(() => { if (forced === name && !isActive()) forced = null }, 5000);   // the mode could not show it (no game server, a room open…)
  }

  // ---------------------------------------------------------------- help control
  function menuOpen(){ return !!$('tour-menu') && !$('tour-menu').hidden }
  function buildHelp(){
    const acct = document.querySelector('.acct'); if (!acct || $('tour-help')) return;
    const b = document.createElement('button'); b.id = 'tour-help'; b.type = 'button'; b.className = 'linkbtn'; b.dataset.tour = 'help';
    b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', 'tour-menu');
    b.setAttribute('aria-label', 'walkthroughs'); b.title = 'walkthroughs'; b.textContent = '?';
    const m = document.createElement('div'); m.id = 'tour-menu'; m.className = 'tour-menu'; m.setAttribute('role', 'menu'); m.setAttribute('aria-label', 'walkthroughs'); m.hidden = true;
    m.innerHTML = MENU.map(([k, l]) => `<button type="button" role="menuitem" tabindex="-1" data-replay="${k}">${l}<span class="k">${stateOf(k) === 'done' ? ' ·' : ''}</span></button>`).join('');
    acct.prepend(m); acct.prepend(b);
    b.onclick = () => menuOpen() ? closeMenu(true) : openMenu();
    m.addEventListener('click', e => { const x = e.target.closest('[data-replay]'); if (x) replay(x.dataset.replay) });
    m.addEventListener('keydown', e => {
      const items = [...m.querySelectorAll('[role=menuitem]')], i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp'){ e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus() }
      else if (e.key === 'Home'){ e.preventDefault(); items[0].focus() } else if (e.key === 'End'){ e.preventDefault(); items[items.length - 1].focus() }
      else if (e.key === 'Escape' || e.key === 'Tab'){ e.preventDefault(); closeMenu(true) }
      e.stopPropagation();
    });
    document.addEventListener('pointerdown', e => { if (menuOpen() && !e.target.closest('#tour-menu, #tour-help')) closeMenu(false) }, true);
  }
  function openMenu(){
    const m = $('tour-menu'); if (!m) return;
    m.querySelectorAll('[data-replay]').forEach(x => { x.querySelector('.k').textContent = seen(x.dataset.replay) ? ' · seen' : '' });
    m.hidden = false; $('tour-help').setAttribute('aria-expanded', 'true');
    m.querySelector('[role=menuitem]').focus();
  }
  function closeMenu(refocus){ const m = $('tour-menu'); if (!m || m.hidden) return; m.hidden = true; $('tour-help').setAttribute('aria-expanded', 'false'); if (refocus) $('tour-help').focus() }

  /* the game's shortcuts must not act while a walkthrough or its menu has the keyboard (the sandbox has its own keys) */
  const owns = () => isActive() || menuOpen();

  // ---------------------------------------------------------------- init
  function init(c){
    ctx = c; load();
    // a tab opened by a multiplayer invitation (or rejoining a room) gets no general onboarding
    let inRoom = false; try { inRoom = !!(sessionStorage.getItem('ltx-mpx-room') || sessionStorage.getItem('ltx-mp')) } catch {}
    if (/(^#|[#&])room[-=]/i.test(location.hash) || inRoom){ tab.invite = 1; writeTab() }
    buildHelp();
    const A = acct(); if (A && A.onChange) A.onChange(() => { pull() }); pull();
    if (!root.driver || !root.driver.js) console.warn('walkthroughs: Driver.js did not load');
  }
  const api = {VERSION, IDS, init, firstRun, enter, mpHome, page, replay, active: owns, isActive, stop, stateOf, seen, mark,
    _sb: () => ({...sb, want: sb.want}), _cfg: () => drv && drv.getConfig(), SB, _mem: () => mem, get stored(){ return stored }};
  root.Tours = api;
})(typeof self !== 'undefined' ? self : this);
