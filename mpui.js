/* \LaTeX\text{type} multiplayer screens (mp-ui-1): the multiplayer homepage with the three disciplines, ranked
 * matchmaking, public rooms, room lobbies, the live Speed, Endurance and Arena screens, spectating and results.
 *
 * Everything shown here comes from the game server: the page never decides a score, a place, a deadline or a claim.
 * Writes go through the `game` Edge Function (Account.call); the live state is read by polling mp_view through the
 * database API (Account.rpc) about once a second during a match. The page holds no expression source while a match
 * runs; it receives rendered HTML and, for each expression, a hash of its canonical form with a match salt, so it can
 * send an answer the moment it matches (the server still judges every answer). Other spellings are sent after a
 * short pause, and Enter sends at once.
 *
 * Rules and numbers come from mp.js (MPRules), the same module the server uses. Casual server rooms need a free
 * account (no rating); peer rooms without an account remain available from this screen (unrated). */
(function (root) {
  'use strict';
  const $ = id => document.getElementById(id);
  const MP = () => root.MPRules, A = () => root.Account;
  const ICON = {
    speed: '<svg class="ic-speed" viewBox="0 0 32 32" aria-hidden="true"><path d="M4 11h13M8 16h15M4 21h11M21 9l7 7-7 7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>',
    endurance: '<svg class="ic-endurance" viewBox="0 0 32 32" aria-hidden="true"><path d="M9 4h14M9 28h14M10 4c0 7 12 9 12 12s-12 5-12 12M22 4c0 7-12 9-12 12s12 5 12 12" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M13 25h6" stroke="currentColor" stroke-width="2.4"/></svg>',
    arena: '<svg class="ic-arena" viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.4"><rect x="4" y="4" width="6" height="6"/><rect x="13" y="4" width="6" height="6"/><rect x="22" y="4" width="6" height="6"/><rect x="4" y="13" width="6" height="6"/><rect x="13" y="13" width="6" height="6"/><rect x="22" y="13" width="6" height="6"/><rect x="4" y="22" width="6" height="6"/><rect x="13" y="22" width="6" height="6"/><rect x="22" y="22" width="6" height="6"/></g><g fill="currentColor" class="ic-pick"><rect x="5.5" y="5.5" width="3" height="3"/><rect x="23.5" y="14.5" width="3" height="3"/><rect x="14.5" y="23.5" width="3" height="3"/></g></svg>'
  };
  const DISC = {
    speed: {name: 'Speed', motto: 'Outtype everyone.', what: 'The same sequence for everyone, one fixed duration. Harder expressions are worth more. Highest score wins.'},
    endurance: {name: 'Endurance', motto: 'Be the last standing.', what: 'Everyone gets the same expression each round. The time allowed shrinks; miss a deadline and you are out.'},
    arena: {name: 'Arena', motto: 'Every problem is a race.', what: 'Ten problems open at once. Only the first three to solve each one score. Choose well.'}
  };
  const U = {ctx: null, screen: 'home', disc: 'speed', ranked: true, set: {dur: null, band: 'medium', cap: null}, status: null, room: null, v: null, ver: -1,
    poll: 0, busy: false, err: '', msg: '', q: null, qTimer: 0, offset: 0, rtt: null, conn: 'ok', fails: 0, open: false,
    inp: '', pending: null, inflight: false, lastSent: '', auto: 0, cur: 0, drafts: {}, dirty: false, draftT: 0, attempts: 0, rejects: 0, keys: 0,
    typedFrom: 0, result: null, resultFor: null, seenStart: 0, ks: null, elimNote: ''};
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const now = () => Date.now() + U.offset;
  const fmtT = ms => { ms = Math.max(0, ms); const s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') };
  const fmtS = ms => (Math.max(0, ms) / 1000).toFixed(1);
  const kx = src => { try { return root.katex.renderToString(src, {displayMode: true, throwOnError: false, strict: 'ignore', trust: false, output: 'html'}) } catch { return '' } };
  const rankTxt = r => r && root.AcctUI && AcctUI.rankName ? AcctUI.rankName(r) : r || '';
  const signedIn = () => { const S = A().state(); return S.backend === 'up' && !!S.me && !!S.me.username };
  const meId = () => A().state().me?.id;

  // ---------------------------------------------------------------- server access
  async function call(op, body){ const r = await A().call(op, body); if (r.status === 0 || r.status >= 500) U.conn = 'lost'; return r }
  async function view(){
    if (!U.room) return null;
    const t0 = Date.now(), r = await A().rpc('mp_view', {p_room: U.room, p_rtt: U.rtt == null ? null : Math.round(U.rtt)});
    const t1 = Date.now();
    if (r.status !== 200){ U.fails++; U.conn = U.fails > 2 ? 'lost' : 'slow';
      if (r.status === 400 && /not_member|no_room/.test(r.body?.message || '')){ U.room = null; U.v = null; U.screen = 'home'; U.msg = 'You are no longer in that room.'; stopPoll() }
      return null }
    U.fails = 0; U.rtt = U.rtt == null ? t1 - t0 : U.rtt * .7 + (t1 - t0) * .3; U.conn = U.rtt > 600 ? 'slow' : 'ok';
    U.offset = U.offset ? U.offset * .8 + (r.body.now - (t0 + t1) / 2) * .2 : r.body.now - (t0 + t1) / 2;
    return r.body;
  }
  function stopPoll(){ clearTimeout(U.poll); U.poll = 0 }
  function schedule(){
    stopPoll(); if (!U.room) return;
    const st = U.v?.match?.status, fast = st === 'active' || st === 'countdown' || U.v?.room?.status === 'ready';
    U.poll = setTimeout(tick, fast ? 1000 : 2000);
  }
  async function tick(){
    const v = await view();
    if (v){ const prevMatch = U.v?.match?.id, prevStatus = U.v?.match?.status; U.v = v; onState(prevMatch, prevStatus) }
    paint(); schedule();
  }
  function onState(prevMatch, prevStatus){
    const m = U.v.match, rs = U.v.room.status;
    if (m && m.id !== prevMatch){ U.drafts = {}; U.cur = 0; U.inp = ''; U.attempts = 0; U.rejects = 0; U.result = null; U.resultFor = null; U.keys = 0; U.elimNote = '' }
    if (m && m.mine?.drafts && !Object.keys(U.drafts).length) U.drafts = {...m.mine.drafts};
    if (rs === 'countdown' || rs === 'active') U.screen = 'live';
    else if (rs === 'finalizing' || rs === 'results') U.screen = 'results';
    else if (U.screen === 'live' || U.screen === 'results' && rs !== 'results') U.screen = 'room';
    if (m && (m.status === 'finalizing' || m.status === 'results') && U.resultFor !== m.id && amPlayer()){ U.resultFor = m.id; loadResult(m.id) }
    if (m && m.status === 'active' && prevStatus !== 'active') setTimeout(() => $('mx-inp')?.focus({preventScroll: true}), 30);
  }
  async function loadResult(id, tries = 0){
    const r = await call('mp_result', {match: id});
    if (r.status !== 200){ U.resultFor = null; return }
    U.result = r.body; const v = await view(); if (v) U.v = v; paint();
    // another player's page may have finished the match a moment earlier and still be writing the rating changes
    const m = U.v?.match, want = m?.ranked && !r.body.held && (!r.body.mine?.dr || (m.disc !== 'arena' && !r.body.mine?.tcr));
    if (want && tries < 4 && U.resultFor === id) setTimeout(() => loadResult(id, tries + 1), 1200 * (tries + 1));
  }
  const amPlayer = () => !!U.v?.match?.players?.some(p => p.uid === U.v.me);
  const meP = () => U.v?.match?.players?.find(p => p.uid === U.v.me);

  // ---------------------------------------------------------------- answers
  function canonHash(src){ try { const c = root.TexCanon.canon(src, root.katex); return c.ok ? root.TexCanon.hashOf(U.v.match.salt + c.key) : null } catch { return null } }
  function curItem(){
    const m = U.v?.match; if (!m || m.status !== 'active' || !m.items) return null;
    if (m.disc === 'arena') return m.items[U.cur] || null;
    return m.items[0] || null;
  }
  function balanced(s){ let d = 0; for (const c of s){ if (c === '{') d++; else if (c === '}' && --d < 0) return false } return d === 0 }
  function onInput(e){
    const ta = e.target, it = curItem(); if (!it) return;
    U.inp = ta.value; U.keys++;
    if (U.v.match.disc === 'arena'){ U.drafts[it.k] = ta.value; U.dirty = true }
    $('mx-pv').innerHTML = ta.value.trim() ? kx(ta.value) : '';
    clearTimeout(U.auto);
    if (!ta.value.trim()) return;
    if (it.h && canonHash(ta.value) === it.h) return send(it.k, ta.value, false);
    if (balanced(ta.value)) U.auto = setTimeout(() => { if (U.inp === ta.value && ta.value !== U.lastSent) send(it.k, ta.value, false) }, 900);
  }
  function onKey(e){
    if (root.Tours && root.Tours.active()) return;
    const m = U.v?.match;
    if (e.key === 'Enter' && !e.shiftKey && e.target.id === 'mx-inp'){ e.preventDefault(); const it = curItem(); if (it && e.target.value.trim()) send(it.k, e.target.value, true); return }
    if (!m || m.status !== 'active') return;
    if (m.disc === 'speed' && e.altKey && (e.key === 's' || e.key === 'S' || e.code === 'KeyS')){ e.preventDefault(); return skip() }
    if (m.disc === 'arena' && e.altKey){
      const L = (e.code || '').replace('Key', ''), i = 'ABCDEFGHIJ'.indexOf(L);
      if (i >= 0){ e.preventDefault(); return choose(i) }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft'){ e.preventDefault(); return choose((U.cur + (e.key === 'ArrowRight' ? 1 : 9)) % 10) }
    }
  }
  async function send(k, src, final){
    if (U.inflight){ U.pending = {k, src, final}; return }
    if (!final && src === U.lastSent) return;
    U.inflight = true; U.lastSent = src; U.attempts += final ? 1 : 0;
    const r = await call('mp_submit', {match: U.v.match.id, k, src, final, tape: root.Tape && U.v.match.ranked ? root.Tape.take(U.v.match.id + ':' + k) : null});
    U.inflight = false;
    if (r.status === 200){
      const b = r.body;
      if (b.state === 'accept' || b.state === 'void'){
        U.msg = b.state === 'void' ? 'The checker could not decide on that answer: it is left out (no points, no penalty).' : praise();
        if (U.v.match.disc === 'speed' && b.next){ U.v.match.items = [b.next]; resetInput() }
        else if (U.v.match.disc === 'arena'){ (U.v.match.mine.solved = U.v.match.mine.solved || []).push(k); delete U.drafts[k]; U.dirty = true; const nx = nextOpen(); if (nx >= 0) U.cur = nx; resetInput(true) }
        else if (U.v.match.disc === 'endurance'){ U.done = U.v.match.round_item; U.doneMs = b.ms; resetInput() }
        const v = await view(); if (v) U.v = v; paint();
      } else if (final){ U.rejects++; flash('not yet: that draws something different') }
    } else if (r.status === 409 && r.body.error === 'already_solved'){ /* already counted */ }
    else if (r.status === 409 && r.body.error === 'time_up'){ flash('too late for this one') }
    else if (r.status === 409 || r.status === 425){ const v = await view(); if (v){ U.v = v; paint() } }
    else if (r.status === 0 || r.status >= 500) flash('connection problem: your answer was not received. It will be sent again.');
    if (U.pending){ const p = U.pending; U.pending = null; if (p.k === curItem()?.k) send(p.k, p.src, p.final) }
  }
  function nextOpen(){ const m = U.v.match, solved = new Set(m.mine?.solved || []); for (let d = 1; d <= 10; d++){ const j = (U.cur + d) % 10; if (!solved.has(j) && !exhausted(j)) return j } return -1 }
  const claimsOf = j => (U.v?.match?.claims || []).filter(c => c.idx === j);
  const exhausted = j => claimsOf(j).length >= 3;
  function resetInput(keepDraft){ U.inp = keepDraft ? U.drafts[U.cur] || '' : ''; U.lastSent = ''; U.keys = 0; const ta = $('mx-inp'); if (ta){ ta.value = U.inp; $('mx-pv').innerHTML = U.inp ? kx(U.inp) : ''; ta.focus({preventScroll: true}) } }
  const PRAISE = ['Correct. Good job!', 'Correct. Well done!', 'Correct. Nice work!', 'Correct. Great job!', 'Correct. Excellent!', 'Correct. Keep it up!'];
  let praiseLast = -1;
  function praise(){ let i = Math.floor(Math.random() * PRAISE.length); if (i === praiseLast) i = (i + 1) % PRAISE.length; praiseLast = i; return PRAISE[i] }
  function flash(t){ U.msg = t; const el = $('mx-note'); if (el) el.textContent = t }
  async function skip(){ const it = curItem(); if (!it) return; const r = await call('mp_skip', {match: U.v.match.id, k: it.k}); if (r.status === 200 && r.body.next){ U.v.match.items = [r.body.next]; resetInput(); paint() } }
  function choose(i){ if (!U.v?.match || U.v.match.disc !== 'arena') return; U.cur = i; U.lastSent = ''; paint(); resetInput(true) }
  async function saveDrafts(){ if (!U.dirty || U.v?.match?.disc !== 'arena' || U.v.match.status !== 'active') return; U.dirty = false; const d = {}; for (const [k, v] of Object.entries(U.drafts)) d[k] = v; await call('mp_draft', {match: U.v.match.id, drafts: d}) }

  // ---------------------------------------------------------------- actions
  async function refreshStatus(){ const r = await A().call('mp_status'); if (r.status === 200){ U.status = r.body; if (U.screen === 'home' || U.screen === 'browse') paint() } }
  function needAccount(ranked, intent){
    if (ranked){ if (!A().canRate('mp_ranked')){ U.ctx.gate('mp_ranked', {mode: 'multi', mpx: intent}); return true } return false }
    if (!signedIn()){ U.screen = 'account'; U.want = intent; paint(); return true }
    return false;
  }
  async function findMatch(){
    if (needAccount(true, {disc: U.disc, ranked: true, find: true})) return;
    const go = () => { U.screen = 'queue'; U.q = {disc: U.disc, since: Date.now(), s: null}; paint(); queueStep() };
    return root.AcctUI && root.AcctUI.confirmTcr ? root.AcctUI.confirmTcr(go) : go();
  }
  async function queueStep(){
    clearTimeout(U.qTimer); if (U.screen !== 'queue' || !U.q) return;
    const r = await call('mm2_join', {disc: U.q.disc, fp: 1});
    if (r.status === 200 && r.body.room){ U.q = null; return enterRoom(r.body.room) }
    if (FAIR[r.body?.error]){ U.q = null; U.screen = 'home'; U.err = FAIR[r.body.error]; return paint() }
    if (r.status === 200) U.q.s = r.body; else U.q.err = r.status === 429 ? 'Too many requests: waiting a moment.' : r.status === 0 || r.status >= 500 ? 'The game server cannot be reached. Ranked play is paused; casual play and practice still work.' : (r.body.error || 'error');
    paint(); U.qTimer = setTimeout(queueStep, 3000);
  }
  async function cancelQueue(){ clearTimeout(U.qTimer); U.q = null; await call('mm2_leave'); U.screen = 'home'; paint() }
  async function createRoom(){
    if (needAccount(false, {disc: U.disc, create: true})) return;
    const cfg = U.disc === 'endurance' ? {band: U.set.band, cap: U.set.cap} : {dur: U.set.dur || MP().RANKED_CFG[U.disc].dur, cap: U.set.cap};
    const r = await call('mp_create', {disc: U.disc, cfg, vis: $('mx-vis')?.value === 'private' ? 'private' : 'public'});
    if (r.status === 200) return enterRoom(r.body.room);
    U.err = errText(r); paint();
  }
  async function joinCode(code, spectate){
    if (needAccount(false, {join: code})) return;
    const r = await call('mp_join', {code, spectate: !!spectate});
    if (r.status === 200) return enterRoom(r.body.room);
    U.err = errText(r); paint();
  }
  async function enterRoom(id){ U.room = id; U.screen = 'room'; U.v = null; U.err = ''; U.msg = ''; try { sessionStorage.setItem('ltx-mpx-room', id) } catch {} await tick(); history.replaceState(null, '', location.pathname + location.search + '#room=' + (U.v?.room?.code || '')) }
  async function leave(){
    const m = U.v?.match;
    if (m && (m.status === 'active' || m.status === 'countdown') && amPlayer() && !confirm(m.ranked ? 'Leave this ranked match? It counts as played with what you have so far.' : 'Leave this match?')) return;
    const id = U.room; U.room = null; U.v = null; stopPoll(); try { sessionStorage.removeItem('ltx-mpx-room') } catch {}
    U.screen = 'home'; paint(); history.replaceState(null, '', location.pathname + location.search);
    await call('mp_leave', {room: id}); refreshStatus();
  }
  const FAIR = {update_needed: 'The game was updated: reload the page to play ranked.', restricted: 'Rated play is closed for this account after a fair play review.', under_review: 'Rated play is paused while your runs are reviewed.',
    second_account: 'You already have a rated account with this email address.', throwaway_email: 'Rated play needs a permanent email address.'};
  function errText(r){
    const e = r.body?.error || '';
    return {room_full: 'That room is full.', no_room: 'No open room has that code.', not_host: 'Only the host can do that.', room_busy: 'A match is running in that room. You can watch.',
      not_enough_players: 'Not enough players are present yet.', username_needed: 'Choose a public username first (account page).', rate_limited: 'Too many requests: wait a moment.',
      room_closed: 'That room does not accept spectators.'}[e] || (r.status === 0 || r.status >= 500 ? 'The game server cannot be reached right now.' : 'Something went wrong (' + esc(e || r.status) + ').');
  }
  async function act(op, body){ const r = await call(op, {room: U.room, ...body}); if (r.status !== 200) U.err = errText(r); else U.err = ''; const v = await view(); if (v) U.v = v; paint() }

  // ---------------------------------------------------------------- rendering
  // the live screen is rebuilt only when what it shows changes shape; everything else is patched in place
  const liveKey = () => [U.v.match.id, U.cur, curItem()?.k ?? '', U.v.match.status, U.v.match.round_item ?? '', U.done ?? '', meP()?.alive ?? '', (U.v.match.mine?.solved || []).length, U.v.match.disc === 'arena' && exhausted(U.cur)].join(':');
  function paint(){
    const sec = $('mpx'); if (!sec || !U.open) return;
    const keepFocus = document.activeElement && sec.contains(document.activeElement) ? document.activeElement.id : null;
    if (U.screen === 'live' && sec.querySelector('.mx-live') && U.v?.match && sec.dataset.m === liveKey()){
      paintLiveParts(); return;                                   // keep the answer box untouched while typing
    }
    sec.dataset.m = U.screen === 'live' && U.v?.match ? liveKey() : '';
    const html = ({home: homeHTML, queue: queueHTML, browse: browseHTML, room: roomHTML, live: liveHTML, results: resultsHTML, account: accountHTML}[U.screen] || homeHTML)();
    // unchanged content is not rebuilt, so a click or an open menu is never interrupted by a poll
    // a rebuild must never move the caret: keep the answer box's text, selection and scroll across it
    const ta0 = $('mx-inp'), sel = ta0 && document.activeElement === ta0 ? [ta0.value, ta0.selectionStart, ta0.selectionEnd, ta0.scrollTop] : null;
    if (U.screen === 'home' && sec.firstChild && root.Tours && root.Tours.isActive()) return;   // a walkthrough is pointing at this screen
    if (html !== U.lastHTML || !sec.firstChild){ U.lastHTML = html; sec.innerHTML = html } else return;
    if (U.screen === 'home' && !U.room && U.ctx.home) U.ctx.home(U.disc, U.ranked);
    const ta1 = $('mx-inp');
    if (sel && ta1){ if (ta1.value !== sel[0] && U.inp === sel[0]) ta1.value = sel[0]; ta1.focus({preventScroll: true}); const n = ta1.value.length; ta1.setSelectionRange(Math.min(sel[1], n), Math.min(sel[2], n)); ta1.scrollTop = sel[3] }
    if (U.screen === 'live') paintLiveParts();
    if (!(sel && ta1)){ if (keepFocus && $(keepFocus)) $(keepFocus).focus({preventScroll: true});
    else if (U.screen === 'live' && $('mx-inp')){ const t = $('mx-inp'); t.focus({preventScroll: true}); t.setSelectionRange(t.value.length, t.value.length) } }
  }
  const latTxt = ms => ms < 120 ? 'fast' : ms < 350 ? 'fair latency' : 'high latency';
  const head = t => `<div class="mx-head"><h2>${t}</h2><span class="sp"></span>${connHTML()}</div>`;
  function connHTML(){ if (!U.room) return ''; const t = U.conn === 'ok' ? `connected${U.rtt != null ? ' · ' + latTxt(U.rtt) : ''}` : U.conn === 'slow' ? 'slow connection' : 'connection lost: reconnecting'; return `<span class="mx-conn ${U.conn}" role="status">${t}</span>` }
  function homeHTML(){
    const s = U.status, q = s?.queue || {}, M = MP();
    const card = d => `<button class="mx-card${U.disc === d ? ' on' : ''}" data-disc="${d}" data-tour="mx-${d}" aria-pressed="${U.disc === d}">${ICON[d]}<b>${DISC[d].name}</b><i>${DISC[d].motto}</i><span>${DISC[d].what}</span>
      ${U.ranked && q[d] ? `<em>${q[d]} searching</em>` : ''}</button>`;
    const durs = U.disc === 'speed' ? M.SPEED.durations : U.disc === 'arena' ? M.ARENA.durations : null;
    const dur = U.ranked ? M.RANKED_CFG[U.disc].dur : U.set.dur || M.RANKED_CFG[U.disc].dur;
    const minP = M.minPlayers(U.disc, U.ranked), maxP = M.maxPlayers(U.disc, U.ranked);
    return `${head('Multiplayer')}
      <div class="mx-cards" role="group" aria-label="discipline">${card('speed')}${card('endurance')}${card('arena')}</div>
      <div class="mx-row"><div class="btns mx-tog" role="group" aria-label="rules" data-tour="mx-rules"><button data-rk="1" class="${U.ranked ? 'on' : ''}">ranked</button><button data-rk="0" class="${U.ranked ? '' : 'on'}">casual</button></div>
        ${durs ? `<label class="mx-sel">duration <select id="mx-dur" ${U.ranked ? 'disabled' : ''}>${durs.map(x => `<option value="${x}" ${x === dur ? 'selected' : ''}>${x >= 60 ? x / 60 + ' min' : x + ' s'}</option>`).join('')}</select></label>` : ''}
        ${U.disc === 'endurance' ? `<label class="mx-sel">difficulty <select id="mx-band" ${U.ranked ? 'disabled' : ''}>${Object.keys(M.ENDURANCE.bands).map(b => `<option ${b === (U.ranked ? M.ENDURANCE.defaultBand : U.set.band) ? 'selected' : ''}>${b}</option>`).join('')}</select></label>` : ''}
        <span class="k">players ${minP}–${maxP}</span></div>
      <div class="mx-row" data-tour="mx-actions">${U.ranked ? `<button class="on" id="mx-find">Find ${DISC[U.disc].name} match</button>` : `<button class="on" id="mx-create">Create room</button><label class="mx-sel">visibility <select id="mx-vis"><option value="public">public</option><option value="private">private</option></select></label>`}
        <button id="mx-browse">Browse rooms</button>
        <span class="mx-join"><input id="mx-code" maxlength="8" placeholder="room code" autocomplete="off" spellcheck="false" aria-label="room code"><button id="mx-joinb">Join</button></span></div>
      ${U.err ? `<p class="err" role="alert">${esc(U.err)}</p>` : ''}${U.msg ? `<p class="k" role="status">${esc(U.msg)}</p>` : ''}
      <p class="k">${s && s.online ? `${s.online} in rooms · ${s.playing} playing · ` : ''}${signedIn() ? '' : '<button class="linkbtn" id="mx-legacy">play without an account</button>'}</p>
      <details class="mx-how"><summary>how each discipline is scored</summary>${howHTML()}</details>`;
  }
  function howHTML(){
    const M = MP();
    return `<p><b>Speed.</b> Each expression is worth points fixed before the match from its difficulty (not from what you type: an equivalent or longer spelling earns the same). You move on the moment the server accepts your answer. Ranked: ${M.SPEED.rankedDur / 60} minutes. Ties: more solved, then who reached the score first.</p>
      <p><b>Endurance.</b> One difficulty for the whole match; each round everyone gets the same expression and the same deadline, which shrinks round by round. If every survivor misses the same round, nobody is out and a new expression is played at the same allowance. Players out in the same round are ordered by their total solving time.</p>
      <p><b>Arena.</b> Ten problems open for ${M.ARENA.durS / 60} minutes (ranked). The first three distinct players whose correct answer the server receives score 100 %, 70 % and 40 % of the problem's credit; after that the problem is exhausted. Order is by when the server received the answer, never by when it finished checking it.</p>
      <p>Ranked results change your discipline rating (one update from the whole ranking, so a big match does not count as many duels) and, for Speed and Endurance, your TCR through the times of each expression.</p>`;
  }
  function accountHTML(){
    return `${head('A free account is needed for server rooms')}<p>Casual rooms run on the game server, which needs to know who is in them. No rating changes in casual rooms, and accounts are free.</p>
      <div class="mx-row"><button class="on" id="mx-signup">Create free account</button><button id="mx-signin">Sign in</button><button id="mx-legacy">Use a peer room instead (no account)</button><button class="linkbtn" id="mx-home">back</button></div>`;
  }
  function queueHTML(){
    const q = U.q || {}, s = q.s || {}, M = MP(), d = q.disc || U.disc, wait = Math.round((Date.now() - (q.since || Date.now())) / 1000);
    return `${head(`${ICON[d]} Searching for a ranked ${DISC[d].name} match`)}
      <p class="mx-big" role="status">${s.need ? `${s.need} more player${s.need > 1 ? 's' : ''} needed` : s.queued ? 'starting soon' : 'joining the queue…'}</p>
      <p class="k">${s.waiting != null ? `${s.waiting} searching · ` : ''}${wait} s</p>
      ${q.err ? `<p class="err" role="alert">${esc(q.err)}</p>` : ''}
      <div class="mx-row"><button id="mx-qcancel">Cancel</button>${M.DISCIPLINES.filter(x => x !== d).map(x => `<button data-qswitch="${x}">Search ${DISC[x].name} instead</button>`).join('')}</div>`;
  }
  function browseHTML(){
    const rooms = (U.status?.rooms || []);
    return `${head('Public rooms')}<div class="mx-row"><button id="mx-home">back</button><button id="mx-refresh">refresh</button></div>
      ${rooms.length ? `<table class="mx-tbl"><thead><tr><th>room</th><th>discipline</th><th>players</th><th>status</th><th></th></tr></thead><tbody>${rooms.map(r => `<tr><td>${esc(r.name)} <span class="k">${esc(r.host)}</span></td><td>${DISC[r.disc]?.name || ''}${r.cfg?.dur ? ' · ' + (r.cfg.dur >= 60 ? r.cfg.dur / 60 + ' min' : r.cfg.dur + ' s') : r.cfg?.band ? ' · ' + esc(r.cfg.band) : ''}</td>
        <td>${r.players}/${r.cfg?.cap || '?'}${r.spectators ? ' · ' + r.spectators + ' watching' : ''}</td><td>${r.status === 'lobby' ? 'waiting' : 'playing'}</td>
        <td><button data-join="${esc(r.code)}">${r.status === 'lobby' && r.players < (r.cfg?.cap || 99) ? 'join' : 'watch'}</button></td></tr>`).join('')}</tbody></table>` : '<p class="k">No public rooms are open right now. Create one, or invite friends to a private room with its code.</p>'}`;
  }
  function memberRow(mb, room){
    const host = room.host === mb.uid, dr = mb.dr ? ` · ${DISC[room.disc].name} ${mb.dr.mu}${mb.dr.n < 5 ? '?' : ''}` : '';
    const ready = room.status === 'ready' ? (mb.ready ? 'ready' : 'not ready') : '';
    return `<li class="${mb.online ? '' : 'off'}"><b>${esc(mb.name)}</b>${host ? ' <span class="k">host</span>' : ''} <span class="k">${esc(rankTxt(mb.rank))}${mb.tcr != null ? ' · TCR ' + mb.tcr + (mb.tstatus === 'provisional' ? '?' : '') : ''}${dr}</span>
      <span class="sp"></span><span class="k">${ready}${mb.online ? (mb.rtt ? ' · ' + latTxt(mb.rtt) : '') : ' · offline'}</span>
      ${U.v.room.host === U.v.me && mb.uid !== U.v.me && !room.ranked && (room.status === 'lobby') ? `<button class="linkbtn" data-host="${mb.uid}">make host</button><button class="linkbtn" data-kick="${mb.uid}">remove</button>` : ''}</li>`;
  }
  function roomHTML(){
    if (!U.v) return `${head('Room')}<p class="k">connecting…</p>`;
    const r = U.v.room, M = MP(), players = U.v.members.filter(m => m.role === 'player'), specs = U.v.members.filter(m => m.role === 'spectator');
    const me = U.v.members.find(m => m.uid === U.v.me), isHost = r.host === U.v.me, minP = M.minPlayers(r.disc, r.ranked), cap = r.cfg.cap || M.maxPlayers(r.disc, r.ranked);
    const need = Math.max(0, minP - players.filter(p => p.online).length);
    const link = location.origin + location.pathname + '#room=' + r.code;
    const settings = r.disc === 'endurance' ? `difficulty ${esc(r.cfg.band)}` : `${r.cfg.dur >= 60 ? r.cfg.dur / 60 + ' min' : r.cfg.dur + ' s'}`;
    return `${head(`${ICON[r.disc]} ${esc(r.name)}`)}
      <p class="k">${DISC[r.disc].name} · ${r.ranked ? 'ranked' : 'casual'} · ${settings} · players ${minP}–${cap} · ${r.vis}</p>
      <div class="mx-row">${r.ranked ? '' : `<span>code <b class="mx-code">${esc(r.code)}</b></span><button id="mx-copy">copy code</button><button id="mx-copylink" data-link="${esc(link)}">copy invite link</button>`}<span class="sp"></span><button id="mx-leave">leave</button></div>
      ${isHost && !r.ranked && (r.status === 'lobby') ? `<details class="mx-adv" open><summary>room settings (host)</summary><div class="mx-row">
        <label class="mx-sel">discipline <select id="mx-rdisc">${M.DISCIPLINES.map(d => `<option value="${d}" ${d === r.disc ? 'selected' : ''}>${DISC[d].name}</option>`).join('')}</select></label>
        ${r.disc === 'endurance' ? `<label class="mx-sel">difficulty <select id="mx-rband">${Object.keys(M.ENDURANCE.bands).map(b => `<option ${b === r.cfg.band ? 'selected' : ''}>${b}</option>`).join('')}</select></label>`
          : `<label class="mx-sel">duration <select id="mx-rdur">${(r.disc === 'speed' ? M.SPEED.durations : M.ARENA.durations).map(x => `<option value="${x}" ${x === r.cfg.dur ? 'selected' : ''}>${x >= 60 ? x / 60 + ' min' : x + ' s'}</option>`).join('')}</select></label>`}
        <label class="mx-sel">max players <select id="mx-rcap">${Array.from({length: M.maxPlayers(r.disc, false) - M.minPlayers(r.disc, false) + 1}, (_, i) => i + M.minPlayers(r.disc, false)).map(x => `<option ${x === cap ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <label class="mx-sel">visibility <select id="mx-rvis"><option ${r.vis === 'public' ? 'selected' : ''}>public</option><option ${r.vis === 'private' ? 'selected' : ''}>private</option></select></label>
        <label class="mx-sel">spectators <select id="mx-rspec"><option value="1" ${r.cfg.spectators !== false ? 'selected' : ''}>allowed</option><option value="0" ${r.cfg.spectators === false ? 'selected' : ''}>no</option></select></label></div></details>` : ''}
      <h3>players ${players.length}/${cap}</h3><ul class="mx-list">${players.map(p => memberRow(p, r)).join('') || '<li class="k">nobody yet</li>'}</ul>
      ${specs.length ? `<h3>watching</h3><ul class="mx-list">${specs.map(p => memberRow(p, r)).join('')}</ul>` : ''}
      ${need ? `<p class="mx-big" role="status">${need} more player${need > 1 ? 's' : ''} needed</p>` : ''}
      ${r.note ? `<p class="k" role="status">${esc(r.note)}</p>` : ''}
      ${r.status === 'ready' ? `<p class="mx-big" role="status">Ready check: <span id="mx-rl"></span> s</p><div class="mx-row">${me?.role === 'player' ? `<button class="on" id="mx-ready" ${me.ready ? 'disabled' : ''}>${me.ready ? 'ready' : 'I am ready'}</button>` : '<span class="k">you are watching</span>'}</div>`
        : !r.ranked ? `<div class="mx-row">${isHost ? `<button class="on" id="mx-start" ${need ? 'disabled' : ''}>Start ready check</button>` : '<span class="k">waiting for the host to start</span>'}
          ${me?.role === 'player' ? '<button class="linkbtn" id="mx-watch">watch instead</button>' : '<button class="linkbtn" id="mx-play">play</button>'}</div>` : ''}
      ${U.err ? `<p class="err" role="alert">${esc(U.err)}</p>` : ''}
      <details class="mx-how"><summary>rules</summary>${howHTML()}</details>`;
  }
  function standingsHTML(m, compact){
    const P = m.players || [], me = U.v.me;
    if (m.disc === 'arena'){
      const tot = {}; for (const c of m.claims || []){ const t = tot[c.uid] || (tot[c.uid] = {s: 0, c: [0, 0, 0]}); t.s += Math.round((m.items?.[c.idx]?.credit || 0) * [1, .7, .4][c.place]); t.c[c.place]++ }
      const rows = P.map(p => ({...p, s: tot[p.uid]?.s || 0, c: tot[p.uid]?.c || [0, 0, 0]})).sort((a, b) => b.s - a.s || b.c[0] - a.c[0] || b.c[1] - a.c[1]);
      return `<table class="mx-tbl mx-std"><thead><tr><th>#</th><th>player</th><th>credit</th><th>1st</th><th>2nd</th><th>3rd</th></tr></thead><tbody>${rows.map((p, i) => `<tr class="${p.uid === me ? 'me' : ''}${p.online ? '' : ' off'}"><td>${i + 1}</td><td>${esc(p.name)} <span class="k">${esc(rankTxt(p.rank))}</span></td><td>${p.s}</td><td>${p.c[0]}</td><td>${p.c[1]}</td><td>${p.c[2]}</td></tr>`).join('')}</tbody></table>
        ${compact ? '' : `<details><summary>full scoreboard</summary>${scoreboardHTML(m, rows)}</details>`}`;
    }
    if (m.disc === 'endurance'){
      const rows = P.slice().sort((a, b) => (b.alive - a.alive) || ((b.out || 0) - (a.out || 0)) || (a.cum - b.cum));
      return `<table class="mx-tbl mx-std"><thead><tr><th>player</th><th>state</th><th>cleared</th></tr></thead><tbody>${rows.map(p => `<tr class="${p.uid === me ? 'me' : ''}${p.alive ? '' : ' out'}"><td>${esc(p.name)}</td><td>${p.alive ? (p.done_round ? 'solved this round' : p.online ? 'typing' : 'offline') : 'out in round ' + p.out}</td><td>${p.solved}</td></tr>`).join('')}</tbody></table>`;
    }
    const rows = P.slice().sort((a, b) => b.score - a.score || b.solved - a.solved || (a.reached ?? 1e12) - (b.reached ?? 1e12));
    const top = Math.max(1, ...rows.map(p => p.score));
    return `<table class="mx-tbl mx-std"><thead><tr><th>#</th><th>player</th><th>score</th><th>solved</th><th class="mx-barh">progress</th></tr></thead><tbody>${rows.map((p, i) => `<tr class="${p.uid === me ? 'me' : ''}${p.online ? '' : ' off'}"><td>${i + 1}</td><td>${esc(p.name)}${p.left ? ' <span class="k">left</span>' : ''}</td><td>${p.score}</td><td>${p.solved}</td><td class="mx-barh"><i style="width:${Math.round(100 * p.score / top)}%"></i></td></tr>`).join('')}</tbody></table>`;
  }
  function scoreboardHTML(m, rows){
    const by = {}; for (const c of m.claims || []) by[c.uid + ':' + c.idx] = c.place + 1;
    return `<table class="mx-tbl mx-sb"><thead><tr><th>player</th>${'ABCDEFGHIJ'.split('').map(L => `<th>${L}</th>`).join('')}</tr></thead><tbody>${rows.map(p => `<tr><td>${esc(p.name)}</td>${'ABCDEFGHIJ'.split('').map((_, j) => `<td>${by[p.uid + ':' + j] ? ['1st', '2nd', '3rd'][by[p.uid + ':' + j] - 1] : ''}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  function boardHTML(m){
    const solved = new Set(m.mine?.solved || []), names = Object.fromEntries((m.players || []).map(p => [p.uid, p.name]));
    return `<div class="mx-board" role="listbox" aria-label="problems (Alt+A to Alt+J)">${(m.items || []).map((it, j) => {
      const cl = claimsOf(j), ex = cl.length >= 3, mine = cl.find(c => c.uid === U.v.me), st = solved.has(j) ? (mine ? `you: ${['1st', '2nd', '3rd'][mine.place]}` : 'solved · no credit left') : U.drafts[j] ? 'draft' : '';
      const slots = [0, 1, 2].map(k => cl[k] ? `<span class="mx-slot f${cl[k].provisional ? ' prov' : ''}" title="${['1st', '2nd', '3rd'][k]}: ${esc(cl[k].name)}${cl[k].provisional ? ' (pending)' : ''}">${k + 1} ${esc(String(cl[k].name).slice(0, 8))}</span>` : `<span class="mx-slot">${k + 1} —</span>`).join('');
      return `<button role="option" aria-selected="${U.cur === j}" class="mx-prob${U.cur === j ? ' cur' : ''}${ex ? ' ex' : ''}${solved.has(j) ? ' done' : ''}" data-prob="${j}">
        <b>${'ABCDEFGHIJ'[j]}</b><span class="k">level ${(j >> 1) + 1} · ${it.credit}</span><span class="mx-slots">${slots}</span><span class="k">${ex ? 'exhausted' : ''}${ex && st ? ' · ' : ''}${st}</span></button>` }).join('')}</div>`;
  }
  function liveHTML(){
    const m = U.v?.match; if (!m) return `${head('Match')}<p class="k">connecting…</p>`;
    const play = amPlayer() && !meP()?.left && (m.disc !== 'endurance' || meP()?.alive);
    const it = curItem();
    if (m.status === 'countdown') return `${head(`${ICON[m.disc]} ${DISC[m.disc].name}${m.ranked ? ' · ranked' : ''}`)}<div class="mx-cd" role="timer" id="mx-timer">${Math.max(0, Math.ceil((m.start - now()) / 1000))}</div><p class="k">${DISC[m.disc].motto} ${amPlayer() ? '' : 'You are watching.'}</p>${standingsHTML(m, true)}`;
    const input = play && it ? `<div class="mx-eq" id="mx-eq">${it.html || ''}</div>
      <textarea id="mx-inp" rows="2" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="type the LaTeX for this expression" placeholder="type the LaTeX">${esc(m.disc === 'arena' ? U.drafts[it.k] || '' : U.inp)}</textarea>
      <div class="prev"><span>preview</span><span id="mx-pv"></span></div>
      <p class="k" id="mx-note" aria-live="polite">${esc(U.msg)}</p>` : '';
    let main;
    if (m.disc === 'speed') main = `<div class="mx-live"><div class="mx-top"><div class="mx-timer" id="mx-timer" role="timer"></div><div class="mx-stat" id="mx-stat"></div></div>${input}
        ${play ? `<div class="mx-row"><button id="mx-skip">skip <kbd>Alt+S</kbd></button><span class="k">Enter submits; a correct answer moves on by itself.</span></div>` : `<p class="k">${amPlayer() ? 'You left this match.' : 'You are watching.'}${m.ranked && !amPlayer() ? ' Expressions are hidden from spectators until the end.' : ''}</p>`}</div>`;
    else if (m.disc === 'endurance'){
      const me = meP(), waitDone = play && me?.done_round;
      main = `<div class="mx-live"><div class="mx-top"><div class="mx-timer" id="mx-timer" role="timer"></div><div class="mx-stat" id="mx-stat"></div></div>
        <div class="mx-allow" aria-hidden="true"><i id="mx-allowbar"></i></div><p class="k" id="mx-next"></p>
        ${waitDone ? `<div class="mx-wait"><p class="mx-big">Cleared round ${m.round}.</p><p class="k">${U.doneMs ? 'in ' + fmtS(U.doneMs) + ' s. ' : ''}Waiting for the others.</p></div>`
          : play ? input : me && !me.alive ? `<div class="mx-wait"><p class="mx-big">Out in round ${me.out}.</p><p class="k">You are now watching the rest of the match.</p>${!m.ranked && it ? `<div class="mx-eq">${it.html}</div>` : ''}</div>` : `<p class="k">You are watching.${m.ranked ? ' Expressions are hidden from spectators until the end.' : ''}</p>${!m.ranked && it ? `<div class="mx-eq">${it.html}</div>` : ''}`}</div>`;
    } else main = `<div class="mx-live"><div class="mx-top"><div class="mx-timer" id="mx-timer" role="timer"></div><div class="mx-stat" id="mx-stat"></div></div><div id="mx-boardw">${boardHTML(m)}</div>
        ${play && it ? `<h3>problem ${'ABCDEFGHIJ'[U.cur]} · ${it.credit} credit${exhausted(U.cur) ? ' · exhausted' : ''}</h3>${(m.mine?.solved || []).includes(U.cur) ? '<p class="k">You solved this one.</p>' + (it.html ? `<div class="mx-eq">${it.html}</div>` : '') : input}`
          : `<p class="k">${amPlayer() ? 'You left this match.' : 'You are watching.'}${m.ranked && !amPlayer() ? ' Problems are hidden from spectators until the end.' : ''}</p>`}
        <p class="k">Alt+A … Alt+J or Alt+←/→ switch problems; drafts are kept.</p></div>`;
    return `${head(`${ICON[m.disc]} ${DISC[m.disc].name}${m.ranked ? ' · ranked' : ''}`)}<div class="mx-grid">${main}<aside class="mx-side" id="mx-side">${standingsHTML(m)}</aside></div>
      <div class="mx-row"><span class="sp"></span><button class="linkbtn" id="mx-leave">${amPlayer() ? 'leave match' : 'stop watching'}</button></div>`;
  }
  function paintLiveParts(){
    const m = U.v?.match; if (!m) return;
    const t = $('mx-timer'), s = $('mx-stat'), side = $('mx-side');
    if (m.status === 'countdown'){ if (t) t.textContent = Math.max(0, Math.ceil((m.start - now()) / 1000)); return }
    if (side) side.innerHTML = standingsHTML(m);
    const me = meP();
    if (m.disc === 'speed'){
      if (t) t.textContent = fmtT(m.end - now());
      if (s && me){ const rows = m.players.slice().sort((a, b) => b.score - a.score || b.solved - a.solved); const pos = rows.findIndex(p => p.uid === me.uid) + 1;
        const mins = Math.max(1 / 60, (now() - m.start) / 60000), acc = U.attempts ? Math.round(100 * (U.attempts - U.rejects) / U.attempts) : 100;
        s.innerHTML = `<span><b>${me.score}</b>score</span><span><b>${pos}/${rows.length}</b>position</span><span><b>${me.solved}</b>solved</span><span><b>${acc}%</b>accuracy</span><span title="informative only: never scored"><b>${Math.round((me.solved * 6) / mins)}</b>expr/min</span>${curItem() ? `<span><b>${curItem().pts}</b>this one</span>` : ''}` }
    } else if (m.disc === 'endurance'){
      const left = m.deadline - now(), total = m.deadline - m.round_at, pre = now() < m.round_at;
      if (t) t.textContent = pre ? 'next round in ' + fmtS(m.round_at - now()) : fmtS(left);
      const bar = $('mx-allowbar'); if (bar) bar.style.width = (pre ? 100 : Math.max(0, Math.min(100, 100 * left / total))) + '%';
      const alive = m.players.filter(p => p.alive).length;
      if (s) s.innerHTML = `<span><b>${m.round}</b>round</span><span><b>${alive}</b>remaining</span><span><b>${m.players.length - alive}</b>eliminated</span><span><b>${fmtS(total)} s</b>allowed</span>`;
      const nx = $('mx-next'); if (nx && m.next_lims) nx.textContent = 'allowance for a typical expression, this round and the next four: ' + m.next_lims.map(x => fmtS(x) + ' s').join(' · ');
    } else {
      if (t) t.textContent = fmtT(m.end - now());
      const bw = $('mx-boardw'); if (bw) bw.innerHTML = boardHTML(m);
      if (s && me){ const tot = (m.claims || []).filter(c => c.uid === me.uid); s.innerHTML = `<span><b>${tot.reduce((a, c) => a + Math.round((m.items[c.idx]?.credit || 0) * [1, .7, .4][c.place]), 0)}</b>credit</span><span><b>${tot.length}</b>claims</span><span><b>${(m.mine?.solved || []).length}/10</b>solved</span><span><b>${(m.items || []).filter((_, j) => exhausted(j)).length}</b>exhausted</span>` }
    }
  }
  function resultsHTML(){
    const m = U.v?.match; if (!m) return `${head('Results')}<p class="k">loading…</p>`;
    if (m.status === 'finalizing' || !m.result) return `${head('Results')}<p class="mx-big" role="status">results…</p>`;
    const res = m.result, me = res.order.find(r => r.uid === U.v.me), win = res.order.filter(r => r.place === 1).map(r => esc(r.name)).join(', ');
    const mine = U.result?.mine || {};
    const tcr = mine.tcr ? `<p>TCR <b>${mine.tcr.before?.tcr ?? '—'}</b> → <b>${mine.tcr.after?.tcr}</b></p>` : '';
    const dr = mine.dr ? `<p>${DISC[res.disc].name} rating <b>${Math.round(mine.dr.before.mu)}</b> → <b>${Math.round(mine.dr.after.mu)}</b></p>` : '';
    const held = U.result?.held ? '<p>This match is being reviewed. Your rating will be updated after the review.</p>' : '';
    let table;
    if (res.disc === 'speed') table = `<table class="mx-tbl"><thead><tr><th>#</th><th>player</th><th>score</th><th>solved</th></tr></thead><tbody>${res.order.map(r => `<tr class="${r.uid === U.v.me ? 'me' : ''}"><td>${r.place}</td><td>${esc(r.name)}${r.left ? ' <span class="k">left</span>' : ''}</td><td>${r.score}</td><td>${r.solved}</td></tr>`).join('')}</tbody></table>`;
    else if (res.disc === 'endurance') table = `<table class="mx-tbl"><thead><tr><th>#</th><th>player</th><th>result</th><th>cleared</th><th>solving time</th></tr></thead><tbody>${res.order.map(r => `<tr class="${r.uid === U.v.me ? 'me' : ''}"><td>${r.place}</td><td>${esc(r.name)}</td><td>${r.out == null ? 'last standing' : 'out in round ' + r.out + (r.why === 'left' ? ' (left)' : '')}</td><td>${r.solved}</td><td>${fmtS(r.cumMs)} s</td></tr>`).join('')}</tbody></table>`;
    else table = `<table class="mx-tbl"><thead><tr><th>#</th><th>player</th><th>credit</th><th>1st</th><th>2nd</th><th>3rd</th><th>solved</th></tr></thead><tbody>${res.order.map(r => `<tr class="${r.uid === U.v.me ? 'me' : ''}"><td>${r.place}</td><td>${esc(r.name)}</td><td>${r.score}</td><td>${r.c[0]}</td><td>${r.c[1]}</td><td>${r.c[2]}</td><td>${r.solved}</td></tr>`).join('')}</tbody></table>
      <details><summary>full scoreboard</summary>${scoreboardHTML({claims: (res.claims || []).flatMap((l, j) => l.map(c => ({...c, idx: j})))}, res.order)}</details>`;
    const extra = me ? (res.disc === 'speed' ? `<p class="k">You scored ${me.score} from ${me.solved} expressions${U.attempts ? `, ${Math.round(100 * (U.attempts - U.rejects) / U.attempts)} % of your Enter submissions correct` : ''}.</p>`
      : res.disc === 'endurance' ? `<p class="k">${me.out == null ? 'You were the last standing.' : `You were eliminated in round ${me.out}${me.why === 'deadline' ? ' (deadline)' : ''}.`} You cleared ${me.solved} expressions in ${fmtS(me.cumMs)} s of solving time.</p>`
      : `<p class="k">You secured ${me.c[0] + me.c[1] + me.c[2]} of the ${res.items * 3} scoring places and solved ${me.solved} problems.${(res.claims || []).some((l, j) => l.length >= 3 && !l.some(c => c.uid === me.uid) && (m.mine?.solved || []).includes(j)) ? ' Some problems you solved were already exhausted.' : ''}</p>`) : '';
    const review = (m.review || []).map((x, i) => `<details class="mx-rev"><summary>${res.disc === 'arena' ? 'ABCDEFGHIJ'[i] : '#' + (i + 1)} · ${x.pts ?? x.credit ?? ''}${x.pts ? ' points' : x.credit ? ' credit' : ''}</summary><div class="mx-eq">${x.html || ''}</div><code>${esc(x.src)}</code>
      ${x.cite?.aid ? `<p class="k">${esc(x.cite.title)}${x.cite.au ? ' — ' + esc(x.cite.au) : ''} · <a href="https://arxiv.org/abs/${encodeURIComponent(x.cite.aid)}" target="_blank" rel="noopener">arXiv:${esc(x.cite.aid)}</a>${x.cite.lic ? ' · ' + esc(x.cite.lic) : ''}</p>` : ''}</details>`).join('');
    return `${head(`${ICON[res.disc]} ${DISC[res.disc].name} results`)}
      <p class="mx-big">${me ? (me.place === 1 ? 'You won.' : `You finished ${me.place} of ${res.n}.`) : ''} Winner: ${win}.</p>${held}${tcr}${dr}${extra}${table}
      <h3>expressions</h3>${review || '<p class="k">none</p>'}
      <div class="mx-row">${U.v.room.ranked ? `<button class="on" id="mx-again">Find another ${DISC[res.disc].name} match</button><button id="mx-leave">leave</button>` : `<button class="on" id="mx-lobby">Back to the lobby</button><button id="mx-leave">leave room</button>`}</div>`;
  }

  // ---------------------------------------------------------------- events
  function onClick(e){
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.disc){ U.disc = b.dataset.disc; U.set.dur = null; U.err = ''; return paint() }
    if (b.dataset.rk != null){ U.ranked = b.dataset.rk === '1'; U.err = ''; return paint() }
    if (b.dataset.join) return joinCode(b.dataset.join, false);
    if (b.dataset.prob != null) return choose(+b.dataset.prob);
    if (b.dataset.qswitch){ U.q = {disc: b.dataset.qswitch, since: Date.now()}; return queueStep() }
    if (b.dataset.kick) return act('mp_member', {user: b.dataset.kick, kick: true});
    if (b.dataset.host) return act('mp_member', {user: b.dataset.host, host: true});
    const id = b.id;
    if (id === 'mx-find') return findMatch();
    if (id === 'mx-create') return createRoom();
    if (id === 'mx-browse'){ U.screen = 'browse'; paint(); return refreshStatus() }
    if (id === 'mx-refresh') return refreshStatus();
    if (id === 'mx-home'){ U.screen = 'home'; U.err = ''; return paint() }
    if (id === 'mx-joinb') return joinCode($('mx-code').value.trim(), false);
    if (id === 'mx-legacy') return U.ctx.legacy();
    if (id === 'mx-signup' || id === 'mx-signin') return U.ctx.account(id === 'mx-signin' ? 'signin' : 'create', {mode: 'multi', mpx: U.want || {}});
    if (id === 'mx-qcancel') return cancelQueue();
    if (id === 'mx-leave') return leave();
    if (id === 'mx-copy'){ navigator.clipboard?.writeText(U.v.room.code); b.textContent = 'copied'; return }
    if (id === 'mx-copylink'){ navigator.clipboard?.writeText(b.dataset.link); b.textContent = 'copied'; return }
    if (id === 'mx-start') return act('mp_start');
    if (id === 'mx-ready') return act('mp_ready', {ready: true});
    if (id === 'mx-watch') return act('mp_member', {role: 'spectator'});
    if (id === 'mx-play') return act('mp_member', {role: 'player'});
    if (id === 'mx-lobby') return act('mp_lobby');
    if (id === 'mx-skip') return skip();
    if (id === 'mx-again'){ const d = U.v.room.disc; leave().then(() => { U.disc = d; U.ranked = true; findMatch() }); return }
  }
  function onChange(e){
    const t = e.target;
    if (t.id === 'mx-dur'){ U.set.dur = +t.value; return }
    if (t.id === 'mx-band'){ U.set.band = t.value; return }
    const r = U.v?.room;
    if (t.id === 'mx-rdisc') return act('mp_config', {disc: t.value, cfg: {}});
    if (t.id === 'mx-rdur') return act('mp_config', {cfg: {dur: +t.value}});
    if (t.id === 'mx-rband') return act('mp_config', {cfg: {band: t.value}});
    if (t.id === 'mx-rcap') return act('mp_config', {cfg: {cap: +t.value}});
    if (t.id === 'mx-rvis') return act('mp_config', {vis: t.value});
    if (t.id === 'mx-rspec') return act('mp_config', {cfg: {spectators: t.value === '1'}});
    if (t.id === 'mx-code') return;
    void r;
  }

  // ---------------------------------------------------------------- lifecycle
  function init(ctx){
    U.ctx = ctx;
    const sec = $('mpx');
    sec.addEventListener('click', onClick);
    sec.addEventListener('change', onChange);
    if (root.Tape) root.Tape.follow(() => { const m = U.v?.match, it = m?.ranked ? curItem() : null; return it ? m.id + ':' + it.k : null });     // typing record of ranked answers
    sec.addEventListener('input', e => { if (e.target.id === 'mx-inp') onInput(e) });
    sec.addEventListener('keydown', onKey);
    sec.addEventListener('keydown', e => { if (e.target.id === 'mx-code' && e.key === 'Enter'){ e.preventDefault(); joinCode(e.target.value.trim(), false) } });
    setInterval(() => { if (U.open && U.screen === 'live') paintLiveParts(); else if (U.open && U.screen === 'room' && U.v?.room?.status === 'ready') { const el = $('mx-rl'); if (el) el.textContent = Math.max(0, Math.ceil((U.v.room.ready_until - now()) / 1000)) } }, 200);
    setInterval(saveDrafts, 8000);
    addEventListener('pagehide', () => { if (U.dirty) saveDrafts() });
  }
  function open(intent){
    U.open = true;
    const code = /#room=([A-Za-z2-9]{6,8})/.exec(location.hash)?.[1];
    let saved = null; try { saved = sessionStorage.getItem('ltx-mpx-room') } catch {}
    if (intent){ if (intent.disc) U.disc = intent.disc; if (intent.ranked != null) U.ranked = !!intent.ranked; if (intent.join){ paint(); return joinCode(intent.join) } if (intent.find){ paint(); return findMatch() } if (intent.create){ U.ranked = false; paint(); return createRoom() } }
    if (U.room){ paint(); return tick() }
    if (saved && A().state().session){ U.room = saved; paint(); return tick() }        // reconnect to the room this tab was in
    if (code && A().state().backend === 'up'){ U.screen = 'home'; paint(); return joinCode(code) }
    paint(); refreshStatus();
  }
  function close(){ U.open = false; if (U.screen === 'queue') cancelQueue() }
  const api = {init, open, close, paint, get state(){ return U }, ICON, DISC};
  root.MPUI = api;
})(typeof self !== 'undefined' ? self : this);
