/* \LaTeX\text{type} account screens (acct-ui-1): the account control in the header, the account page (create free
 * account, sign in, profile, rating history, privacy settings, export, deletion) and the gate that replaces the game
 * area when a TCR-affecting mode is chosen without a verified account.
 * ctx (from app.js): {setView(v), resume(intent), unrated(intent), local(): {tcr, runs} unofficial browser history,
 *                     learning(): {stage, measures}, esc}
 * Wording of the gate is the owner's (task G): keep it. */
(function (root) {
  'use strict';
  const A = () => root.Account, $ = id => document.getElementById(id);
  const U = {ctx: null, tab: 'create', step: 'email', email: '', msg: '', busy: false, delArm: false, back: null};
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  // mathematical ranks (ranks-1): names for official TCR bands; shown only once the rating is established
  const RANKS = [[1300, 'lemma'], [1500, 'proposition'], [1700, 'theorem'], [1900, 'principal theorem'], [Infinity, 'fundamental theorem']];
  const rankOf = (tcr, status) => status !== 'established' || tcr == null ? null : RANKS.find(r => tcr < r[0])[1];
  const KINDS = {survival: 'rated survival', ranked_timed: 'ranked timed matches', ranked_contest: 'ranked contests'};

  function init(ctx){
    U.ctx = ctx;
    $('acct-b').addEventListener('click', () => open());
    $('acctv').addEventListener('click', onClick);
    $('acctv').addEventListener('submit', e => { e.preventDefault(); onSubmit(e.target) });
    $('acctv').addEventListener('keydown', e => { if (e.key === 'Escape'){ e.preventDefault(); close() } });
    $('gate').addEventListener('click', onGate);
    A().onChange(() => { control(); if (!$('acctv').hidden) paint(); if (!$('gate').hidden) gatePaint(); afterSignIn() });
    control();
  }
  // ---------------------------------------------------------------- header control
  function control(){
    const S = A().state(), me = S.me, b = $('acct-b');
    if (me && me.username){
      const r = me.rating || {}, rk = rankOf(r.tcr, r.status);
      b.innerHTML = `${esc(me.username)}<span class="k">${rk ? ' · ' + esc(rk) : ''}${r.tcr != null && r.status !== 'unrated' ? ' · TCR ' + Math.round(r.tcr) + (r.status === 'provisional' ? '?' : '') : ''}</span>`;
      b.setAttribute('aria-label', `account: ${me.username}${r.tcr != null ? ', TCR ' + Math.round(r.tcr) : ''}`);
    } else if (me){ b.textContent = 'choose a username'; b.setAttribute('aria-label', 'account: choose a username') }
    else { b.textContent = 'sign in / register'; b.setAttribute('aria-label', 'sign in or register') }
  }
  // ---------------------------------------------------------------- the account page
  function open(tab){ U.back = U.back || document.body.className.match(/view-(\w+)/)?.[1] || 'play'; if (tab) U.tab = tab; U.msg = ''; U.delArm = false; U.ctx.setView('account'); paint(); focusFirst() }
  function close(){ const v = U.back; U.back = null; U.ctx.back(v) }
  function focusFirst(){ const el = $('acctv').querySelector('input,button.on,button'); if (el) el.focus({preventScroll: true}) }
  function unavailable(S){
    return `<p>${S.backend === 'none' ? 'Accounts are not switched on in this build of the game yet' : S.backend === 'checking' ? 'Checking the account service…' : 'The account service cannot be reached right now'}.
      Rated modes stay closed until it is available. Practice, casual survival, casual rooms and Learn need no account and work as usual.</p>`;
  }
  function paint(){
    const S = A().state(), me = S.me;
    let h = `<div class="av-h"><h2 id="av-title">${me ? 'your account' : 'account'}</h2><span class="sp"></span><button class="linkbtn" data-a="close">back<kbd>esc</kbd></button></div>`;
    if (S.backend !== 'up') h += unavailable(S) + localHTML();
    else if (!me) h += signHTML();
    else h += profileHTML(me);
    h += `<div class="msg" id="av-msg" role="status" aria-live="polite">${esc(U.msg)}</div>`;
    $('acctv').innerHTML = h;
  }
  function signHTML(){
    const c = U.tab === 'create';
    let h = `<div class="lm-tabs" role="tablist"><button role="tab" data-tab="create" aria-selected="${c}" class="${c ? 'on' : ''}">create free account</button><button role="tab" data-tab="signin" aria-selected="${!c}" class="${!c ? 'on' : ''}">sign in</button></div>`;
    if (U.step === 'email') h += `<form class="av-f" data-f="email"><label for="av-email">email address</label><input id="av-email" type="email" autocomplete="email" inputmode="email" required maxlength="254" value="${esc(U.email)}">
      <button class="on" type="submit" ${U.busy ? 'disabled' : ''}>${c ? 'send a code to verify it' : 'send a sign-in code'}<kbd>↵</kbd></button></form>
      <p class="k">${c ? 'Free, with no password, no adverts and no paid tiers.' : 'No password:'} We email a 6-digit code each time you sign in. Your address is used only to sign in and is never shown to other players. An account is needed only for modes that change your TeX Competitive Rating; learning and casual play stay open without one.</p>`;
    else h += `<form class="av-f" data-f="code"><label for="av-code">6-digit code sent to ${esc(U.email)}</label><input id="av-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required>
      <button class="on" type="submit" ${U.busy ? 'disabled' : ''}>verify<kbd>↵</kbd></button></form>
      <p class="k">The code expires in 10 minutes. <button class="linkbtn" data-a="again">send a new code</button> <button class="linkbtn" data-a="other">use another address</button></p>`;
    return h + localHTML();
  }
  function profileHTML(me){
    const r = me.rating || {status: 'unrated'}, st = r.state || {}, rk = rankOf(r.tcr, r.status), set = me.settings || {};
    let h = '';
    if (!me.username) h += `<form class="av-f" data-f="name"><label for="av-name">choose a public username (3 to 20 letters, digits or _)</label><input id="av-name" maxlength="20" autocomplete="nickname" spellcheck="false" required pattern="[A-Za-z0-9_]{3,20}"><button class="on" type="submit">save<kbd>↵</kbd></button></form>
      <p class="k">Other players see this name, never your email address.</p>`;
    else h += `<p><b>${esc(me.username)}</b> <button class="linkbtn" data-a="rename">change username</button></p><form class="av-f" data-f="name" hidden id="av-rn"><label for="av-name">new username</label><input id="av-name" maxlength="20" spellcheck="false" pattern="[A-Za-z0-9_]{3,20}" value="${esc(me.username)}"><button type="submit">save</button></form>`;
    h += `<h3>TeX Competitive Rating</h3><table class="lm-tab"><tbody>
      <tr><th>official TCR</th><td>${r.status === 'unrated' || r.tcr == null ? 'unrated: it combines rated survival with ranked matches' + (A().state().caps.ranked_timed ? '' : ', which the game server does not run yet') : Math.round(r.tcr) + (r.status === 'provisional' ? ' (provisional)' : '')}</td></tr>
      <tr><th>rank</th><td>${rk ? esc(rk) : 'shown once the rating is established'}</td></tr>
      <tr><th>survival skill</th><td>${st.nS ? Math.round(st.S) + ' ± ' + Math.round(st.rdS || 0) + ' after ' + st.nS + ' rated run' + (st.nS === 1 ? '' : 's') : 'no rated runs yet'}</td></tr>
      <tr><th>rated attempts today</th><td>${me.attempts_today || 0} of ${me.perDay || 5}</td></tr></tbody></table>`;
    const hist = (me.history || []).filter(e => e.after && e.after.S != null);
    h += hist.length ? `<h3>rating history</h3>${spark(hist.map(e => e.after.S), 'survival skill')}<table class="lm-tab"><thead><tr><th>date</th><th>event</th><th>survival skill after</th><th>TCR after</th></tr></thead><tbody>${hist.slice(-12).reverse().map(e => `<tr><td>${esc(new Date(e.at).toLocaleDateString())}</td><td>${e.kind === 'surv' ? 'rated survival' : e.kind === 'mp' ? 'ranked match' : 'void'}</td><td>${Math.round(e.after.S)}</td><td>${e.after.status && e.after.status !== 'unrated' && e.after.tcr != null ? Math.round(e.after.tcr) : 'unrated'}</td></tr>`).join('')}</tbody></table>`
      : '<p class="k">Rating history appears after your first rated run.</p>';
    const L = U.ctx.learning ? U.ctx.learning() : null;
    if (L) h += `<h3>learning</h3><p>${esc(L.text)}</p>`;
    const ach = achievements(me, L);
    if (ach.length) h += `<h3>achievements</h3><ul class="av-ach">${ach.map(a => `<li>${esc(a)}</li>`).join('')}</ul>`;
    h += `<h3>privacy</h3><label class="av-c"><input type="checkbox" data-set="public" ${set.public_profile !== false ? 'checked' : ''}> show my username and rating on public leaderboards</label>
      <label class="av-c"><input type="checkbox" data-set="sync" ${set.sync_learning ? 'checked' : ''}> keep my learning progress in my account, to continue on other devices</label>
      <div class="lk-act"><button data-a="export">download my data</button><button data-a="signout">sign out</button><button class="linkbtn" data-a="signoutall">sign out on every device</button><span class="sp"></span><button class="linkbtn" data-a="delete">delete account</button></div>`;
    if (U.delArm) h += `<form class="av-f" data-f="del"><label for="av-del">type your username to delete the account, its rating history and synced progress for good</label><input id="av-del" autocomplete="off" spellcheck="false"><button type="submit">delete for good</button></form>`;
    return h + localHTML();
  }
  function achievements(me, L){
    const out = [], st = (me.rating || {}).state || {};
    if (st.nS) out.push(`${st.nS} rated survival run${st.nS === 1 ? '' : 's'} completed`);
    if (st.peak != null) out.push(`peak TCR ${Math.round(st.peak)}`);
    if (L && L.stage) out.push(`learning stage reached: ${L.stage}`);
    return out;
  }
  function spark(v, what = 'rating'){
    if (v.length < 2) return '';
    const w = 320, h = 60, lo = Math.min(...v) - 20, hi = Math.max(...v) + 20, x = i => 4 + i * (w - 8) / (v.length - 1), y = t => h - 4 - (t - lo) / (hi - lo) * (h - 8);
    return `<svg class="av-sp" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${what} over time, from ${Math.round(v[0])} to ${Math.round(v[v.length - 1])}"><polyline fill="none" stroke="currentColor" stroke-width="1.5" points="${v.map((t, i) => x(i).toFixed(1) + ',' + y(t).toFixed(1)).join(' ')}"/></svg>`;
  }
  function localHTML(){
    const L = U.ctx.local ? U.ctx.local() : null;
    if (!L || !L.runs) return '';
    return `<details class="how"><summary>unofficial history in this browser</summary><p class="k">${L.runs} earlier rated run${L.runs === 1 ? '' : 's'} computed in this browser${L.tcr != null ? ' (local TCR ' + Math.round(L.tcr) + ')' : ''}. These were never verified, so they are not and cannot be added to an official TCR.</p></details>`;
  }
  async function onSubmit(f){
    const k = f.dataset.f; if (U.busy) return;
    U.busy = true;
    try {
      if (k === 'email'){ U.email = $('av-email').value.trim(); const r = await A().sendCode(U.email, U.tab === 'create'); U.msg = r.msg; if (r.ok) U.step = 'code' }
      else if (k === 'code'){ const r = await A().verify(U.email, $('av-code').value); if (r.ok){ U.step = 'email'; U.msg = 'Signed in.' } else U.msg = r.msg }
      else if (k === 'name'){ const r = await A().setUsername($('av-name').value.trim()); U.msg = r.status === 200 ? 'Saved.' : {username_taken: 'That username is taken.', bad_username: 'Use 3 to 20 letters, digits or _.', rate_limited: 'Too many changes; try later.'}[r.body.error] || 'Could not save it right now.' }
      else if (k === 'del'){ const v = $('av-del').value; const r = await A().deleteAccount(v); U.msg = r.status === 200 ? 'Your account was deleted.' : r.body.error === 'confirm_username' ? 'That is not your username.' : 'The account could not be deleted right now. Nothing was changed.'; U.delArm = r.status !== 200 && U.delArm }
    } finally { U.busy = false }
    paint(); focusFirst();
  }
  async function onClick(e){
    const b = e.target.closest('button,input[type=checkbox]'); if (!b) return;
    if (b.dataset.tab){ U.tab = b.dataset.tab; U.step = 'email'; U.msg = ''; paint(); return focusFirst() }
    if (b.dataset.set){ const on = b.checked; const r = await A().settings(b.dataset.set === 'sync' ? {sync: on} : {public: on}); U.msg = r.status === 200 ? 'Saved.' : 'Could not save the setting right now.'; return paint() }
    const a = b.dataset.a; if (!a) return;
    if (a === 'close') return close();
    if (a === 'again'){ const r = await A().sendCode(U.email, U.tab === 'create'); U.msg = r.msg; return paint() }
    if (a === 'other'){ U.step = 'email'; U.msg = ''; paint(); return focusFirst() }
    if (a === 'rename'){ $('av-rn').hidden = false; return $('av-name').focus() }
    if (a === 'signout' || a === 'signoutall'){ await A().signOut(a === 'signoutall'); U.msg = 'Signed out.'; return paint() }
    if (a === 'delete'){ U.delArm = true; paint(); return $('av-del').focus() }
    if (a === 'export'){
      const r = await A().exportData();
      if (r.status !== 200){ U.msg = 'The export could not be made right now.'; return paint() }
      const url = URL.createObjectURL(new Blob([JSON.stringify(r.body, null, 1)], {type: 'application/json'}));
      const l = document.createElement('a'); l.href = url; l.download = 'latextype-account.json'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
      U.msg = 'Downloaded. It holds everything stored about your account.'; return paint();
    }
  }
  // ---------------------------------------------------------------- the gate
  let G = null;
  function gate(kind, intent){ G = {kind, intent}; A().saveIntent({kind, ...intent}); U.ctx.setView('gate'); gatePaint(); $('gate').querySelector('button:not([disabled])').focus({preventScroll: true}) }
  function gatePaint(){
    if (!G) return;
    const st = A().gateState(G.kind), S = A().state();
    const note = {no_backend: 'Accounts are not switched on in this build of the game yet, so this mode is closed for now.',
      checking: 'Checking the account service…', down: 'The account service cannot be reached right now, so this mode is closed. Try again later.',
      not_verified: 'Your email address is not verified yet.', username: 'Choose a public username to continue.',
      closed: `You are signed in, but ${KINDS[G.kind] || 'this mode'} ${G.kind === 'survival' ? 'is' : 'are'} not running on the game server yet, so ${G.kind === 'survival' ? 'it stays' : 'they stay'} closed.`,
      signed_out: '', ok: ''}[st];
    const avail = S.backend === 'up';
    $('gate').innerHTML = `<h2 id="gate-title">A verified account is required</h2>
      <p>This mode contributes to your TeX Competitive Rating (TCR). To maintain fair competition and keep your rating history, please register or sign in with a verified email address.</p>
      ${note ? `<p class="k" role="status">${esc(note)}</p>` : ''}
      <div class="lk-act">${st === 'username' ? '<button class="on" data-g="name">choose a username</button>' : st === 'closed' ? '' : `<button class="on" data-g="create" ${avail ? '' : 'disabled'}>Create free account</button><button data-g="signin" ${avail ? '' : 'disabled'}>Sign in</button>`}<button data-g="unrated" class="${st === 'closed' || !avail ? 'on' : ''}">Continue unrated</button></div>
      <p class="k">Free: no adverts, subscriptions or paid tiers. Learning, practice and casual play never need an account.</p>`;
  }
  function onGate(e){
    const b = e.target.closest('button'); if (!b || !G) return;
    const g = b.dataset.g;
    if (g === 'create' || g === 'signin' || g === 'name'){ U.back = 'gate'; return open(g === 'signin' ? 'signin' : 'create') }
    if (g === 'unrated'){ const x = G; G = null; A().takeIntent(); U.ctx.unrated(x.intent) }
  }
  // after a successful sign-in: back to the activity the gate interrupted, with its settings
  function afterSignIn(){
    const x = A().peekIntent(); if (!x || !A().canRate(x.kind)) return;
    A().takeIntent(); G = null; U.back = null; U.msg = '';
    U.ctx.resume(x);
  }
  const api = {init, open, close, gate, control, rankOf, RANKS, get gateOpen(){ return !!G }, gateKind: () => G && G.kind};
  root.AcctUI = api;
})(typeof self !== 'undefined' ? self : this);
