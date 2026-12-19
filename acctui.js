/* \LaTeX\text{type} account screens (acct-ui-1): the account control in the header, the account page (create free
 * account, sign in, profile, rating history, privacy settings, export, deletion) and the gate that replaces the game
 * area when a TCR-affecting mode is chosen without a verified account.
 * ctx (from app.js): {setView(v), resume(intent), unrated(intent), local(): {tcr, runs} unofficial browser history,
 *                     learning(): {stage, measures}, esc}
 * Wording of the gate is the owner's (task G): keep it. */
(function (root) {
  'use strict';
  const A = () => root.Account, $ = id => document.getElementById(id);
  const U = {ctx: null, tab: 'create', step: 'email', email: '', msg: '', busy: false, delArm: false, back: null, pt: 'rating', lb: 'global', lbData: null, fr: null, tn: null, mm: null, queued: false};
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  // ranks (ranks-2, tcr3.js): Finite, then the alephs. Set in the math font; each has one plain line. A rank is held
  // only with an established rating, judged on the conservative rating (TCR − 2 RD) plus breadth for the top three.
  const R3 = () => root.TCR3;
  const IDENT = {finite: 'Every rating starts here.', a0: 'Countably fast.', a1: 'Past the countable.', a2: 'Fluent across most notation.',
    a3: 'Strong in four fields or more.', a4: 'Fast and exact in six fields, in two modes.', aw: 'The limit: every field, two modes, sustained and statistically certain.'};
  const rankName = id => ((R3() && R3().RANKS.find(r => r.id === id)) || {name: id === 'finite' ? 'Finite' : ''}).name;
  const rankOf = r => !r || r.status !== 'established' ? null : r.rank || 'finite';
  const rankSym = id => `<span class="rk rk-${esc(id)}" aria-label="rank ${esc(rankName(id))}">${esc(rankName(id))}</span>`;
  const KINDS = {mp_ranked: 'ranked multiplayer', survival: 'rated survival', rated_set: 'the ranked set', ranked_duel: 'ranked duels', ranked_timed: 'ranked timed rooms', ranked_contest: 'ranked contests'};
  const MODE = {surv: 'rated survival', timed: 'ranked set', match: 'duels and tournaments'};
  const FIELD = f => f.replace(/\b\w/, c => c.toUpperCase());
  const when = t => new Date(t).toLocaleString([], {weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
  const pm = (v, rd) => `${Math.round(v)} <span class="k">± ${Math.round(2 * rd)}</span>`;

  function init(ctx){
    U.ctx = ctx;
    $('acct-b').addEventListener('click', () => { open(); loadTab() });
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
      const r = me.rating || {}, rk = rankOf(r), has = r.tcr != null && r.status !== 'unrated';
      b.innerHTML = `${esc(me.username)}<span class="k">${rk ? ' · ' + esc(rankName(rk)) : ''}${has ? ' · TCR ' + r.tcr + (r.status === 'provisional' ? ' provisional' : '') + (r.inactive ? ' inactive' : '') : ''}</span>`;
      b.setAttribute('aria-label', `account: ${me.username}${has ? ', TCR ' + r.tcr + ', ' + r.status : ''}`);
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
    else if (!me.username) h += profileHTML(me);
    else { h += pageTabs() + ({rating: () => ratingHTML(me), play: () => playHTML(me), board: boardHTML, friends: friendsHTML, settings: () => profileHTML(me)}[U.pt] || (() => ratingHTML(me)))() }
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
    h += `<h3>privacy</h3><label class="av-c"><input type="checkbox" data-set="public" ${set.public_profile !== false ? 'checked' : ''}> show my username and rating on public leaderboards</label>
      <label class="av-c"><input type="checkbox" data-set="sync" ${set.sync_learning ? 'checked' : ''}> keep my learning progress in my account, to continue on other devices</label>
      ${affHTML(me.profile || {})}
      <div class="lk-act"><button data-a="export">download my data</button><button data-a="signout">sign out</button><button class="linkbtn" data-a="signoutall">sign out on every device</button><span class="sp"></span><button class="linkbtn" data-a="delete">delete account</button></div>`;
    if (U.delArm) h += `<form class="av-f" data-f="del"><label for="av-del">type your username to delete the account, its rating history and synced progress for good</label><input id="av-del" autocomplete="off" spellcheck="false"><button type="submit">delete for good</button></form>`;
    return h + localHTML();
  }
  function affHTML(pr){
    return `<form class="av-f" data-f="country"><label for="av-cty">country, as a two-letter code (optional; for the country board)</label><input id="av-cty" maxlength="2" spellcheck="false" autocomplete="country" pattern="[A-Za-z]{2}" value="${esc(pr.country || '')}"><button type="submit">save</button></form>
      <label class="av-c"><input type="checkbox" data-set="show_country" ${pr.show_country !== false ? 'checked' : ''}> show my country next to my name</label>
      <p class="k">University: ${pr.affiliation_verified ? `<b>${esc(pr.affiliation)}</b>, verified from your email address's domain. <button class="linkbtn" data-a="aff-clear">remove</button>` : 'not set. It can only be verified from the domain of the email address you signed in with, which is checked against a public list of university domains and never shown. <button class="linkbtn" data-a="aff-verify">check my address</button>'}</p>
      <label class="av-c"><input type="checkbox" data-set="show_affiliation" ${pr.show_affiliation !== false ? 'checked' : ''}> show my verified university next to my name</label>`;
  }
  function pageTabs(){
    const T = [['rating', 'rating'], ['play', 'play ranked'], ['board', 'leaderboards'], ['friends', 'friends'], ['settings', 'profile and privacy']];
    return `<div class="lm-tabs av-tabs" role="tablist">${T.map(([k, t]) => `<button role="tab" data-pt="${k}" aria-selected="${U.pt === k}" class="${U.pt === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  }
  // ---------------------------------------------------------------- rating
  function ratingHTML(me){
    const r = me.rating, rec = me.records || {}, L = U.ctx.learning ? U.ctx.learning() : null;
    let h = '';
    if (!r || r.status === 'unrated') h += `<div class="av-tcr"><div class="av-big">unrated</div></div>`;
    else {
      const rk = rankOf(r);
      h += `<div class="av-tcr"><div class="av-big">${r.tcr}<span class="av-pm">± ${2 * r.rd}</span></div>
        <div class="av-st">${r.status}${r.inactive ? ' · inactive (no rated play for 60 days; not on leaderboards until you play again)' : ''} · conservative rating ${r.cons} · ${r.n} rated event${r.n === 1 ? '' : 's'}${r.peak != null ? ' · peak ' + r.peak : ''}</div>
        <div class="av-rank">${rk ? rankSym(rk) + ` <span class="k">${esc(IDENT[rk] || '')}</span>` : '<span class="k">Ranks are given once the rating is established (uncertainty ± 160 or less and at least 5 rated events).</span>'}</div>
        ${r.next ? `<p class="k">next: ${rankSym(r.next.id)} · ${esc(IDENT[r.next.id] || '')} · still needed: ${esc((r.next.missing || []).join('; ') || 'more rated play')}</p>` : ''}</div>`;
      const modes = Object.entries(r.modes || {}).filter(([, v]) => v);
      if (modes.length) h += `<h3>by mode</h3><table class="lm-tab"><thead><tr><th>mode</th><th>estimate</th><th>events</th></tr></thead><tbody>${modes.map(([k, v]) => `<tr><td>${MODE[k] || k}</td><td>${pm(v.tcr, v.rd)}</td><td>${v.n}</td></tr>`).join('')}</tbody></table>
`;
      const F = (r.fields || []).slice().sort((x, y) => y.n - x.n);
      h += `<h3>by mathematical field</h3><table class="lm-tab"><thead><tr><th>field</th><th>estimate</th><th>expressions</th></tr></thead><tbody>${F.map(f => `<tr><td>${esc(FIELD(f.field))}</td><td>${f.n ? pm(f.tcr, f.rd) : '<span class="k">no evidence yet</span>'}</td><td>${f.n}${f.n && f.n < 15 ? ' <span class="k">(15 count toward ranks)</span>' : ''}</td></tr>`).join('')}</tbody></table>`;
    }
    const hist = (rec.history || []).filter(e => e.after && e.after.tcr != null);
    if (hist.length) h += `<h3>history</h3>${spark(hist.map(e => +e.after.tcr), 'TCR')}<table class="lm-tab"><thead><tr><th>date</th><th>event</th><th>change</th><th>TCR after</th><th>why</th></tr></thead><tbody>${hist.slice(-15).reverse().map(histRow).join('')}</tbody></table>`;
    else h += '<p class="k">none yet</p>';
    h += `<h3>personal bests</h3><table class="lm-tab"><tbody>
      <tr><th>rated survival</th><td>${rec.best_surv != null ? rec.best_surv + ' cleared' : '<span class="k">none yet</span>'}</td></tr>
      <tr><th>ranked set</th><td>${rec.best_timed != null ? rec.best_timed + ' of 20 solved' : '<span class="k">none yet</span>'}</td></tr>
      <tr><th>duels</th><td>${rec.matches ? `${rec.wins} won of ${rec.matches}` : '<span class="k">none yet</span>'}</td></tr>
      <tr><th>tournaments</th><td>${rec.tournaments ? `${rec.tournaments} played · ${rec.podiums} in the top three` : '<span class="k">none yet</span>'}</td></tr></tbody></table>`;
    const ach = achievements(me, L);
    if (ach.length) h += `<h3>achievements</h3><ul class="av-ach">${ach.map(a => `<li>${esc(a)}</li>`).join('')}</ul>`;
    const D = me.mp || {}, DN = {speed: 'Speed', endurance: 'Endurance', arena: 'Arena'};
    h += `<h3>multiplayer disciplines</h3>${Object.keys(D).length ? `<table class="lm-tab"><thead><tr><th>discipline</th><th>rating</th><th>conservative</th><th>ranked matches</th><th>peak</th></tr></thead><tbody>${['speed', 'endurance', 'arena'].filter(k => D[k]).map(k => `<tr><td>${DN[k]}</td><td>${pm(D[k].mu, D[k].sigma)}</td><td>${D[k].cons}</td><td>${D[k].n}${D[k].sigma > 110 || D[k].n < 5 ? ' <span class="k">provisional</span>' : ''}</td><td>${D[k].peak ?? ''}</td></tr>`).join('')}</tbody></table>` : ''}
      <p class="k">${Object.keys(D).length ? '' : 'No ranked Speed, Endurance or Arena match yet. '}Each discipline has its own rating from ranked places (one update from the whole ranking). The TCR above is separate: Speed and Endurance feed it through the time taken on each expression; Arena does not.</p>`;
    if (L) h += `<h3>learning</h3><p class="k">${esc(L.text)} Learning progress is separate from the TCR and never changes it.</p>`;
    h += `<details class="how"><summary>how the TCR works</summary><p class="k">The game server times each expression you are given and compares that time with how long the expression should take, given its length, structure and rarity of notation. Faster than expected for your current rating moves the rating up; slower, a miss or running out of time moves it down. Easy expressions solved quickly prove little; hard ones solved quickly prove a lot. Playing more does not raise it by itself: it only makes it more certain. The ± is twice the rating deviation, so the true value is very likely inside it. Ranks use the conservative rating (TCR minus that margin), so they need both skill and evidence. Model version tcr-3, ranks version ranks-2; every rating can be recomputed from the stored attempts.</p></details>`;
    return h + localHTML();
  }
  function histRow(e){
    const d = e.detail || {}, x = d.explain || {}, a = e.after || {};
    const what = {surv: 'rated survival', timed: 'ranked set', match: d.match ? 'ranked match' : 'match', recompute: 'recomputed', void: 'void'}[e.kind] || e.kind;
    const why = e.kind === 'recompute' ? esc(d.why || 'recomputed from stored attempts') : e.kind === 'void' ? 'nothing was shown, so nothing counted'
      : `${x.solved ?? '?'} solved${x.solved ? `, ${x.faster} faster and ${x.slower} slower than expected` : ''}${x.failed ? `, ${x.failed} missed` : ''}${d.end === 'abandoned' ? ' · left early: the rest counted as missed' : ''}`;
    return `<tr><td>${esc(new Date(e.at).toLocaleDateString())}</td><td>${what}</td><td>${x.delta != null ? (x.delta >= 0 ? '+' : '−') + Math.abs(x.delta) : ''}</td><td>${Math.round(a.tcr)}${a.status === 'provisional' ? ' <span class="k">prov.</span>' : ''}</td><td class="k">${why}</td></tr>`;
  }
  function achievements(me, L){
    const out = [], r = me.rating || {}, rec = me.records || {};
    if (r.status === 'established') out.push('established rating');
    const f = (r.fields || []).filter(x => x.n >= 15).length;
    if (f >= 4) out.push(`rated evidence in ${f} of 8 fields`);
    if (Object.values(r.modes || {}).filter(m => m && m.n >= 3).length >= 2) out.push('rated in two modes');
    if (rec.wins) out.push(`${rec.wins} duel${rec.wins === 1 ? '' : 's'} won`);
    if (rec.podiums) out.push(`${rec.podiums} tournament podium${rec.podiums === 1 ? '' : 's'}`);
    const rk = rankOf(r); if (rk && rk !== 'finite') out.push(`rank ${rankName(rk)} held`);
    if (L && L.stage) out.push(`learning stage reached: ${L.stage}`);
    return out;
  }
  // ---------------------------------------------------------------- play ranked
  function playHTML(me){
    const S = A().state(), c = S.caps || {}, t = me.today || {}, p = me.perDay || {};
    const left = m => Math.max(0, (p[m] || 0) - (t[m] || 0));
    let h = `<table class="lm-tab av-play"><tbody>
      <tr><th>rated survival</th><td>three mistakes allowed, limits tighten · ${left('surv')} of ${p.surv || 0} left today</td><td><button data-a="p-surv" ${c.survival && left('surv') ? '' : 'disabled'}>start</button></td></tr>
      <tr><th>ranked set</th><td>20 expressions of rising difficulty, each with its own limit · ${left('timed')} of ${p.timed || 0} left today</td><td><button data-a="p-set" ${c.rated_set && left('timed') ? '' : 'disabled'}>start</button></td></tr>
      <tr><th>ranked duel</th><td>paired with a player of similar rating · 10 expressions, the same for both · ${left('match')} of ${p.match || 0} left today</td><td>${U.queued ? '<button data-a="p-cancel">searching · cancel</button>' : `<button data-a="p-duel" ${c.ranked_duel && left('match') ? '' : 'disabled'}>find a match</button>`}</td></tr>
      </tbody></table>`;
    const fr = (U.fr || []).filter(f => f.state === 'accepted');
    h += `<h3>duel a friend</h3>${fr.length ? `<div class="lk-act">${fr.map(f => `<button data-duel="${esc(f.username)}" ${c.ranked_duel && !U.queued ? '' : 'disabled'}>${esc(f.username)}${f.tcr != null ? ' · ' + f.tcr : ''}</button>`).join('')}</div>` : ''}`;
    h += '<h3>tournaments</h3>';
    if (!U.tn) h += '<p class="k">loading…</p>';
    else if (!U.tn.length) h += '<p class="k">No tournament is scheduled right now.</p>';
    else h += `<table class="lm-tab"><thead><tr><th>tournament</th><th>starts</th><th>players</th><th></th></tr></thead><tbody>${U.tn.map(x => {
      const soon = Date.parse(x.start_at) - Date.now() < 10 * 60e3, open = Date.now() < Date.parse(x.join_until) && x.state === 'scheduled';
      return `<tr><td>${esc(x.title || 'tournament')} · ${x.n} expressions</td><td>${esc(when(x.start_at))}</td><td>${x.players}</td><td>${open && soon ? `<button data-tour="${esc(x.id)}" ${c.tournaments ? '' : 'disabled'}>${x.joined ? 'rejoin' : 'join'}</button>` : open ? '<span class="k">opens 10 minutes before</span>' : '<span class="k">closed</span>'}</td></tr>` }).join('')}</tbody></table>
      `;
    if (U.mm && U.mm.length) h += `<h3>recent matches</h3><table class="lm-tab"><tbody>${U.mm.slice(0, 8).map(m => `<tr><td>${m.kind === 'duel' ? 'duel' : esc(m.title || 'tournament')}</td><td>${esc(when(m.start_at))}</td><td>${m.place ? 'placed ' + m.place + ' of ' + m.players : m.state === 'scheduled' ? 'not finished' : ''}</td></tr>`).join('')}</tbody></table>`;
    return h;
  }
  // ---------------------------------------------------------------- leaderboards
  function boardHTML(){
    const S = [['global', 'global'], ['country', 'country'], ['university', 'university'], ['friends', 'friends'], ['nearby', 'near my rating']];
    const DS = [['overall', 'overall TCR'], ['speed', 'Speed'], ['endurance', 'Endurance'], ['arena', 'Arena']], dsc = U.lbd || 'overall';
    let h = `<div class="lk-act av-scope">${DS.map(([k, t]) => `<button data-lbd="${k}" class="${dsc === k ? 'on' : ''}">${t}</button>`).join('')}</div><div class="lk-act av-scope">${S.map(([k, t]) => `<button data-lb="${k}" class="${U.lb === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    const d = U.lbData;
    if (!d) return h + '<p class="k">loading…</p>';
    if (d.error) return h + `<p class="k">${esc(d.error)}</p>`;
    if ((U.lb === 'country' || U.lb === 'university') && !d.value) return h + `<p class="k">${U.lb === 'country' ? 'Set your country in profile and privacy to see this board.' : 'Verify a university email address in profile and privacy to see this board.'}</p>`;
    if (d.disc) return h + (d.rows.length ? `<table class="lm-tab av-lb"><thead><tr><th>#</th><th>player</th><th>rating</th><th>conservative</th><th>matches</th></tr></thead><tbody>${d.rows.map(r => `<tr class="${r.me ? 'me' : ''}"><td>${r.pos}</td><td>${esc(r.username)}${r.country ? ' <span class="k">' + esc(r.country) + '</span>' : ''}</td><td>${pm(r.rating, r.rd)}${r.established ? '' : ' <span class="k">provisional</span>'}</td><td>${r.cons}</td><td>${r.n}</td></tr>`).join('')}</tbody></table>` : '<p class="k">Nobody is on this board yet.</p>')
      + `<p class="k">${d.me ? 'your place: ' + d.me.pos + ' of ' + d.total : 'you are not on this board'} · ordered by conservative rating (rating − 2 × uncertainty)${U.lb === 'global' || U.lb === 'country' || U.lb === 'university' ? ' · established players only (5 ranked matches, uncertainty ≤ 110)' : ''}.</p>`;
    h += d.rows.length ? `<table class="lm-tab av-lb"><thead><tr><th>#</th><th>player</th><th>rank</th><th>TCR</th><th>events</th></tr></thead><tbody>${d.rows.map(r => `<tr class="${r.me ? 'me' : ''}"><td>${r.pos}</td><td>${esc(r.username)}${r.country ? ' <span class="k">' + esc(r.country) + '</span>' : ''}</td><td>${r.status === 'established' ? rankSym(r.rank || 'finite') : '<span class="k">provisional</span>'}</td><td>${pm(r.tcr, r.rd)}</td><td>${r.n}</td></tr>`).join('')}</tbody></table>`
      : '<p class="k">Nobody is on this board yet.</p>';
    h += `<p class="k">${d.value ? esc(d.value) + ' · ' : ''}${d.me ? 'your place: ' + d.me.pos + ' of ' + d.total : 'you are not on this board'}${U.lb !== 'nearby' && U.lb !== 'friends' ? ` · established ratings only (${d.provisional} provisional players not listed) · players inactive for 60 days are hidden` : ''}. Only usernames and, if they choose, country and verified university are shown.</p>`;
    return h;
  }
  // ---------------------------------------------------------------- friends
  function friendsHTML(){
    let h = `<form class="av-f" data-f="friend"><label for="av-fr">add a friend by username</label><input id="av-fr" maxlength="20" spellcheck="false" autocomplete="off" pattern="[A-Za-z0-9_]{3,20}" required><button type="submit">send request</button></form>`;
    const F = U.fr;
    if (!F) return h + '<p class="k">loading…</p>';
    if (!F.length) return h + '<p class="k">No friends yet.</p>';
    return h + `<table class="lm-tab"><tbody>${F.map(f => `<tr><td>${esc(f.username)}</td><td>${f.state === 'accepted' ? (f.tcr != null ? 'TCR ' + f.tcr : 'unrated') : f.incoming ? 'wants to be your friend' : 'request sent'}</td><td>${f.state !== 'accepted' && f.incoming ? `<button data-fadd="${esc(f.username)}">accept</button> ` : ''}<button class="linkbtn" data-frm="${esc(f.username)}">${f.state === 'accepted' ? 'remove' : f.incoming ? 'decline' : 'cancel'}</button></td></tr>`).join('')}</tbody></table>`;
  }
  async function loadTab(){
    const k = U.pt;
    if (k === 'board'){ U.lbData = null; paint(); const r = await A().call('leaderboard', {scope: U.lb, ...(U.lbd && U.lbd !== 'overall' ? {disc: U.lbd} : {})}); U.lbData = r.status === 200 ? r.body : {error: 'Leaderboards cannot be loaded right now.'} }
    else if (k === 'friends' || k === 'play'){
      const [f, t, m] = await Promise.all([A().call('friends'), k === 'play' ? A().call('tournaments') : null, k === 'play' ? A().call('matches') : null]);
      U.fr = f.status === 200 ? f.body.friends : []; if (t) U.tn = t.status === 200 ? t.body.tournaments : []; if (m) U.mm = m.status === 200 ? m.body.matches : [];
    } else return;
    if (U.pt === k && !$('acctv').hidden) paint();
  }
  function spark(v, what = 'rating'){
    if (v.length < 2) return '';
    const w = 320, h = 60, lo = Math.min(...v) - 20, hi = Math.max(...v) + 20, x = i => 4 + i * (w - 8) / (v.length - 1), y = t => h - 4 - (t - lo) / (hi - lo) * (h - 8);
    return `<svg class="av-sp" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${what} over time, from ${Math.round(v[0])} to ${Math.round(v[v.length - 1])}"><polyline fill="none" stroke="currentColor" stroke-width="1.5" points="${v.map((t, i) => x(i).toFixed(1) + ',' + y(t).toFixed(1)).join(' ')}"/></svg>`;
  }
  function localHTML(){
    const L = U.ctx.local ? U.ctx.local() : null;
    if (!L || !L.runs) return '';
    return `<details class="how"><summary>unofficial history in this browser</summary><p class="k">${L.runs} run${L.runs === 1 ? '' : 's'} from before accounts (not counted)</p></details>`;
  }
  async function onSubmit(f){
    const k = f.dataset.f; if (U.busy) return;
    U.busy = true;
    try {
      if (k === 'email'){ U.email = $('av-email').value.trim(); const r = await A().sendCode(U.email, U.tab === 'create'); U.msg = r.msg; if (r.ok) U.step = 'code' }
      else if (k === 'code'){ const r = await A().verify(U.email, $('av-code').value); if (r.ok){ U.step = 'email'; U.msg = 'Signed in.' } else U.msg = r.msg }
      else if (k === 'name'){ const r = await A().setUsername($('av-name').value.trim()); U.msg = r.status === 200 ? 'Saved.' : {username_taken: 'That username is taken.', bad_username: 'Use 3 to 20 letters, digits or _.', rate_limited: 'Too many changes; try later.'}[r.body.error] || 'Could not save it right now.' }
      else if (k === 'friend'){ const r = await A().call('friend_add', {name: $('av-fr').value.trim()}); U.msg = r.status === 200 ? (r.body.state === 'accepted' ? 'You are now friends.' : 'Request sent.') : r.body.error === 'no_user' ? 'No player has that username.' : 'The request could not be sent right now.'; await loadTab() }
      else if (k === 'country'){ const v = $('av-cty').value.trim(); const r = await A().call('profile_set', {country: v}); U.msg = r.status === 200 ? 'Saved.' : 'Use a two-letter country code, such as CA.'; if (r.status === 200) await A().init() }
      else if (k === 'del'){ const v = $('av-del').value; const r = await A().deleteAccount(v); U.msg = r.status === 200 ? 'Your account was deleted.' : r.body.error === 'confirm_username' ? 'That is not your username.' : 'The account could not be deleted right now. Nothing was changed.'; U.delArm = r.status !== 200 && U.delArm }
    } finally { U.busy = false }
    paint(); focusFirst();
  }
  async function onClick(e){
    const b = e.target.closest('button,input[type=checkbox]'); if (!b) return;
    if (b.dataset.tab){ U.tab = b.dataset.tab; U.step = 'email'; U.msg = ''; paint(); return focusFirst() }
    if (b.dataset.set === 'show_country' || b.dataset.set === 'show_affiliation'){ const r = await A().call('profile_set', {[b.dataset.set]: b.checked}); U.msg = r.status === 200 ? 'Saved.' : 'Could not save the setting right now.'; await A().init(); return paint() }
    if (b.dataset.set){ const on = b.checked; const r = await A().settings(b.dataset.set === 'sync' ? {sync: on} : {public: on}); U.msg = r.status === 200 ? 'Saved.' : 'Could not save the setting right now.'; return paint() }
    if (b.dataset.pt){ U.pt = b.dataset.pt; U.msg = ''; paint(); b.focus && $('acctv').querySelector(`[data-pt="${U.pt}"]`)?.focus(); return loadTab() }
    if (b.dataset.lb){ U.lb = b.dataset.lb; return loadTab() }
    if (b.dataset.lbd){ U.lbd = b.dataset.lbd; return loadTab() }
    if (b.dataset.duel){ const f = b.dataset.duel; return confirmTcr(async () => queued(await U.ctx.queue(f))) }
    if (b.dataset.tour){ const t = b.dataset.tour; return confirmTcr(() => { U.back = null; U.ctx.match(t) }) }
    if (b.dataset.fadd){ await A().call('friend_add', {name: b.dataset.fadd}); return loadTab() }
    if (b.dataset.frm){ await A().call('friend_remove', {name: b.dataset.frm}); return loadTab() }
    const a = b.dataset.a; if (!a) return;
    if (a === 'close') return close();
    if (a === 'p-surv' || a === 'p-set'){ U.back = null; return U.ctx.play(a === 'p-set' ? 'set' : 'rated') }
    if (a === 'p-duel') return confirmTcr(async () => queued(await U.ctx.queue(null)));
    if (a === 'p-cancel'){ U.ctx.queueStop(); U.queued = false; U.msg = 'Stopped searching.'; return paint() }
    if (a === 'aff-verify'){ const r = await A().call('aff_verify'); U.msg = r.status !== 200 ? 'It could not be checked right now.' : r.body.verified ? `Verified: ${r.body.affiliation}.` : 'Your sign-in address is not on the list of university domains.'; await A().init(); return paint() }
    if (a === 'aff-clear'){ await A().call('aff_clear'); U.msg = 'Removed.'; await A().init(); return paint() }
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
  function queued(r){
    if (!r) return;
    if (r.error){ U.msg = r.error; return paint() }
    if (r.queued){ U.queued = true; U.msg = 'Searching for a player of similar rating. You can keep this page open or practise; the match opens when someone is found.'; return paint() }
    U.queued = false; U.back = null;
  }
  function matchFound(){ U.queued = false }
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
      <p>A verified account is required. This mode contributes to your TeX Competitive Rating. Please register or sign in with a verified email address to participate in official competition.</p>
      ${note ? `<p class="k" role="status">${esc(note)}</p>` : ''}
      <div class="lk-act">${st === 'username' ? '<button class="on" data-g="name">choose a username</button>' : st === 'closed' ? '' : `<button class="on" data-g="create" ${avail ? '' : 'disabled'}>Create free account</button><button data-g="signin" ${avail ? '' : 'disabled'}>Sign in</button>`}<button data-g="unrated" class="${st === 'closed' || !avail ? 'on' : ''}">Continue unrated</button></div>`;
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
  // A small reminder before anything that changes the TCR; "don't remind me again" is kept in this browser
  const NOREMIND = 'ltx-tcr-noremind';
  function confirmTcr(go){
    let skip = !!(root.LTX_CONFIG && root.LTX_CONFIG.localRatedForTests);   // the old browser-only test engine: no reminder
    try { skip = skip || localStorage.getItem(NOREMIND) === '1' } catch {}
    if (skip) return go();
    const old = document.querySelector('.tcrpop'); if (old) old.remove();
    const back = document.activeElement, el = document.createElement('div');
    el.className = 'tcrpop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'tcrpop-t');
    el.innerHTML = `<div class="card"><p id="tcrpop-t">This is a TCR-contributing match. Do you wish to proceed?</p>
      <label><input type="checkbox" id="tcrpop-nr"> do not remind me again</label>
      <div class="ctl"><button class="on" id="tcrpop-ok">proceed</button><button id="tcrpop-no">cancel</button></div></div>`;
    const done = ok => {
      if (ok && el.querySelector('#tcrpop-nr').checked) try { localStorage.setItem(NOREMIND, '1') } catch {}
      el.remove(); document.removeEventListener('keydown', key, true);
      if (ok) go(); else if (back && back.focus) back.focus({preventScroll: true});
    };
    const key = e => { if (e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); done(false) }
      else if (e.key === 'Enter' && e.target.id !== 'tcrpop-no' && e.target.id !== 'tcrpop-nr'){ e.preventDefault(); e.stopPropagation(); done(true) } };
    el.addEventListener('click', e => { if (e.target === el) done(false); else if (e.target.id === 'tcrpop-ok') done(true); else if (e.target.id === 'tcrpop-no') done(false) });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(el); el.querySelector('#tcrpop-ok').focus({preventScroll: true});
  }
  const api = {confirmTcr, init, open: (t, pt) => { if (pt) U.pt = pt; open(t); loadTab() }, close, gate, control, rankOf, rankName, matchFound, get gateOpen(){ return !!G }, gateKind: () => G && G.kind};
  root.AcctUI = api;
})(typeof self !== 'undefined' ? self : this);
