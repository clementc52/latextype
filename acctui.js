/* \LaTeX\text{type} account screens (ux-2, replaces acct-ui-1's tabbed page).
 *   header: "ranked" and "leaderboards" always; signed out "log in" and "sign up"; signed in, a username menu
 *   pages (one section, #acctv): join (sign up / log in / choose a username), profile, ranked, board, friends, settings
 *   the gate that replaces the game area when a TCR-affecting mode is chosen without a verified account (owner's wording)
 * Presentation only: every number comes from the server's summary (tcr-3, mp-1); nothing here changes a rating.
 * ctx (from app.js): {setView(v), back(v), resume(intent), unrated(intent), play(fmt), mp(intent), queue(friend), queueStop(),
 *                     match(id), local(): {tcr, runs}, learning(): {stage, text}, theme(): 'light'|'dark', setTheme(t), scan(), setScan(on)} */
(function (root) {
  'use strict';
  const A = () => root.Account, $ = id => document.getElementById(id);
  const U = {ctx: null, pt: 'profile', tab: 'create', step: 'email', email: '', msg: '', busy: false, delArm: false, back: null,
    lb: 'global', lbd: 'overall', lbData: null, fr: null, tn: null, mm: null, queued: false, q: '', found: null, qT: 0};
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

  // ---------------------------------------------------------------- ranks and numbers (ranks-2, tcr3.js)
  const R3 = () => root.TCR3;
  const RANKS = () => (R3() && R3().RANKS) || [{id: 'finite', name: 'Finite', min: -Infinity}];
  const IDENT = {finite: 'Every rating starts here.', a0: 'Countably fast.', a1: 'Past the countable.', a2: 'Fluent across most notation.',
    a3: 'Strong in four fields or more.', a4: 'Fast and exact in six fields, in two modes.', aw: 'The limit: every field, two modes, sustained and statistically certain.'};
  const rankName = id => (RANKS().find(r => r.id === id) || {name: id === 'finite' ? 'Finite' : ''}).name;
  const rankOf = r => !r || r.status !== 'established' ? null : r.rank || 'finite';
  const rankSym = id => `<span class="rk rk-${esc(id)}" title="rank ${esc(rankName(id))}" aria-label="rank ${esc(rankName(id))}">${esc(rankName(id))}</span>`;
  // 1468? while provisional (as on Lichess); a dash before any rated play
  const rnum = (v, prov) => v == null ? '–' : Math.round(v) + (prov ? '<span class="prov" title="provisional">?</span>' : '');
  const discProv = d => d.sigma > 110 || d.n < 5;
  const DN = {speed: 'Speed', endurance: 'Endurance', arena: 'Arena'};
  const MODE = {surv: 'rated survival', timed: 'ranked set', match: 'duels and tournaments'};
  const FIELD = f => f.replace(/\b\w/, c => c.toUpperCase());
  const when = t => new Date(t).toLocaleString([], {weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
  const pm = (v, rd) => `${Math.round(v)} <span class="k">± ${Math.round(2 * rd)}</span>`;
  const signed = d => (d >= 0 ? '+' : '−') + Math.abs(Math.round(d));

  // ---------------------------------------------------------------- icons (monochrome strokes, like the discipline icons)
  const sv = p => `<svg viewBox="0 0 32 32" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6">${p}</g></svg>`;
  const ICON = {
    surv: sv('<path d="M5 26V6M5 26h22"/><path d="M9 22l5-7 4 4 7-11"/><path d="M22 8h3v3"/>'),
    set: sv('<rect x="5" y="20" width="4" height="7"/><rect x="11" y="15" width="4" height="12"/><rect x="17" y="10" width="4" height="17"/><rect x="23" y="5" width="4" height="22"/>'),
    duel: sv('<path d="M4 11h20M19 6l5 5-5 5M28 21H8M13 16l-5 5 5 5"/>'),
    tourn: sv('<path d="M4 6h7v8h7M4 22h7v-8M18 14h10"/><path d="M4 10h0M4 18h0"/>'),
    user: sv('<circle cx="16" cy="11" r="5"/><path d="M6 27c1-6 5-9 10-9s9 3 10 9"/>')
  };
  const dIcon = d => (root.MPUI && root.MPUI.ICON && root.MPUI.ICON[d]) || '';

  // ---------------------------------------------------------------- setup and header
  function init(ctx){
    U.ctx = ctx;
    $('acct-b').addEventListener('click', e => { const me = A().state().me; if (me && me.username) return menu(); go(me ? 'profile' : 'join', 'create') });
    $('acct-login').addEventListener('click', () => go('join', 'signin'));
    $('nav-ranked').addEventListener('click', () => go('ranked'));
    $('nav-board').addEventListener('click', () => go('board'));
    $('acct-menu').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b) return; menu(false);
      if (b.dataset.m === 'signout') return signOut(false); go(b.dataset.m) });
    $('acct-menu').addEventListener('keydown', e => {
      const it = [...$('acct-menu').querySelectorAll('button')], i = it.indexOf(document.activeElement);
      if (e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); menu(false); $('acct-b').focus() }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp'){ e.preventDefault(); it[(i + (e.key === 'ArrowDown' ? 1 : -1) + it.length) % it.length].focus() }
    });
    document.addEventListener('pointerdown', e => { if (!$('acct-menu').hidden && !e.target.closest('#acct-menu, #acct-b')) menu(false) }, true);
    $('acctv').addEventListener('click', onClick);
    $('acctv').addEventListener('input', onInput);
    $('acctv').addEventListener('change', onChange);
    $('acctv').addEventListener('submit', e => { e.preventDefault(); onSubmit(e.target) });
    $('acctv').addEventListener('keydown', e => { if (root.Tours && root.Tours.active()) return; if (e.key === 'Escape' && !e.target.closest('select')){ e.preventDefault(); close() } });
    $('gate').addEventListener('click', onGate);
    A().onChange(() => { control(); if (!$('acctv').hidden) paint(); if (!$('gate').hidden) gatePaint(); afterSignIn() });
    if (root.FairUI) root.FairUI.init(paint);
    control();
  }
  function control(){
    const S = A().state(), me = S.me, b = $('acct-b'), lg = $('acct-login'), on = S.backend !== 'none';
    $('nav-ranked').hidden = $('nav-board').hidden = !on;
    if (me && me.username){
      const r = me.rating || {}, has = r.tcr != null && r.status !== 'unrated', prov = r.status === 'provisional';
      b.className = 'linkbtn hb-user'; b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', String(!$('acct-menu').hidden));
      b.innerHTML = `${esc(me.username)}${has ? ` <span class="hb-r">${rnum(r.tcr, prov)}</span>` : ''}`;
      b.setAttribute('aria-label', `${me.username}${has ? ', TCR ' + r.tcr + (prov ? ' provisional' : '') : ''}: menu`);
      lg.hidden = true;
    } else {
      b.className = 'hb-join'; b.removeAttribute('aria-haspopup'); b.removeAttribute('aria-expanded');
      b.textContent = me ? 'choose a username' : 'sign up'; b.setAttribute('aria-label', me ? 'choose a username' : 'sign up, free');
      lg.hidden = !!me || !on; b.hidden = !on;
    }
  }
  function menu(show){
    const m = $('acct-menu'), open = show == null ? m.hidden : show;
    if (open){
      m.innerHTML = ['profile', 'ranked', 'friends', 'settings'].map(k => `<button type="button" role="menuitem" data-m="${k}">${k === 'ranked' ? 'play ranked' : k}</button>`).join('')
        + '<hr><button type="button" role="menuitem" data-m="signout">sign out</button>';
      m.hidden = false; m.querySelector('button').focus({preventScroll: true});
    } else m.hidden = true;
    $('acct-b').setAttribute('aria-expanded', String(open));
  }

  // ---------------------------------------------------------------- the page
  function go(pt, tab){ if (tab) { U.tab = tab; U.step = 'email' } U.pt = pt; open() }
  function open(tab){
    if (tab === 'create' || tab === 'signin'){ U.tab = tab; U.step = 'email'; if (!A().state().me) U.pt = 'join' }
    U.back = U.back || document.body.className.match(/view-(\w+)/)?.[1] || 'play'; if (U.back === 'account') U.back = 'play';
    U.msg = ''; U.delArm = false; U.ctx.setView('account'); paint(); focusFirst(); load();
    if (root.Tours && root.Tours.page) root.Tours.page(U.pt);
  }
  function close(){ const v = U.back; U.back = null; U.ctx.back(v) }
  function focusFirst(){ const el = $('acctv').querySelector('[data-first]') || $('acctv').querySelector('input:not([type=checkbox]),button.on,select,button'); if (el) el.focus({preventScroll: true}) }
  function page(){
    const S = A().state(), me = S.me;
    if (S.backend !== 'up') return ['account', unavailable(S)];
    if (me && !me.username) return ['choose a username', nameHTML()];
    if (U.pt === 'ranked') return ['ranked', rankedHTML(me)];
    if (U.pt === 'board') return ['leaderboards', boardHTML(me)];
    if (!me) return [U.tab === 'create' ? 'create your free account' : 'log in', joinHTML()];
    if (U.pt === 'friends') return ['friends', friendsHTML()];
    if (U.pt === 'review' && root.FairUI && me.fair && me.fair.staff) return ['fair play review', root.FairUI.html()];
    if (U.pt === 'settings') return ['settings', settingsHTML(me)];
    return [esc(me.username), profileHTML(me)];
  }
  function paint(){
    const [t, body] = page();
    $('acctv').dataset.pt = U.pt;
    $('acctv').innerHTML = `<div class="av-h"><h2 id="av-title">${t}</h2><span class="sp"></span><button class="linkbtn" data-a="close">back<kbd>esc</kbd></button></div>${body}
      <div class="msg" id="av-msg" role="status" aria-live="polite">${esc(U.msg)}</div>`;
  }
  function unavailable(S){
    return `<p class="k">${S.backend === 'none' ? 'Accounts are not available in this copy of the game.' : S.backend === 'checking' ? 'Connecting…' : 'Accounts cannot be reached right now. Try again later.'}
      Practice, Learn and casual play work without one.</p>`;
  }

  // ---------------------------------------------------------------- sign up / log in / username
  function joinHTML(){
    const c = U.tab === 'create';
    if (U.step === 'code') return `<form class="av-f" data-f="code"><label for="av-code">enter the 6-digit code we sent to ${esc(U.email)}</label>
      <input id="av-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required data-first>
      <button class="on" type="submit" ${U.busy ? 'disabled' : ''}>verify<kbd>↵</kbd></button></form>
      <p class="k"><button class="linkbtn" data-a="again">send a new code</button> <button class="linkbtn" data-a="other">use another address</button></p>`;
    return `${c ? `<ul class="av-why">
        <li>Track your competitive rating</li><li>Save your learning progress across devices</li><li>Compete on global and university leaderboards</li>
        <li>Challenge friends</li><li>Play ranked games and tournaments</li></ul>` : ''}
      <form class="av-f" data-f="email"><label for="av-email">email</label><input id="av-email" type="email" autocomplete="email" inputmode="email" required maxlength="254" value="${esc(U.email)}" data-first>
      <button class="on" type="submit" ${U.busy ? 'disabled' : ''}>${c ? 'sign up' : 'send code'}<kbd>↵</kbd></button></form>
      <p class="k">${c ? 'Free, always. No password: we email you a code.' : 'No password: we email you a 6-digit code.'}
        ${c ? '<button class="linkbtn" data-a="to-signin">I have an account</button>' : '<button class="linkbtn" data-a="to-create">create a free account</button>'}</p>
      <p class="k"><button class="linkbtn" data-a="close">keep practising without an account</button></p>`;
  }
  function nameHTML(){
    return `<form class="av-f" data-f="name"><label for="av-name">your public name: 3 to 20 letters, digits or _</label><input id="av-name" maxlength="20" autocomplete="nickname" spellcheck="false" required pattern="[A-Za-z0-9_]{3,20}" data-first><button class="on" type="submit">save<kbd>↵</kbd></button></form>
      <p class="k">Other players see this name, never your email.</p>`;
  }

  // ---------------------------------------------------------------- profile
  function lastChange(me){
    const h = ((me.records || {}).history || []).filter(e => e.detail && e.detail.explain && e.detail.explain.delta != null);
    return h.length ? h[h.length - 1].detail.explain.delta : null;
  }
  function rankBlock(r){
    const rk = rankOf(r);
    if (!r || r.status === 'unrated') return '';
    if (!rk) return `<div class="pf-rank"><span class="k">rank after placement</span></div>`;
    const L = RANKS(), i = L.findIndex(x => x.id === rk), cur = L[i], nx = r.next && L.find(x => x.id === r.next.id);
    let h = `<div class="pf-rank">${rankSym(rk)}<span class="k">${esc(IDENT[rk] || '')}</span></div>`;
    if (nx){
      const lo = Number.isFinite(cur.min) ? cur.min : nx.min - 200, f = Math.max(0, Math.min(1, (r.cons - lo) / (nx.min - lo)));
      h += `<div class="pf-next"><div class="pf-bar" role="progressbar" aria-label="progress toward ${esc(nx.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(100 * f)}"><i style="width:${(100 * f).toFixed(1)}%"></i></div><span class="k">next ${rankSym(nx.id)}</span></div>`;
    }
    return h;
  }
  function placement(r){
    if (!r || r.status === 'unrated') return `<p class="k">Play a ranked game to get your rating.</p>`;
    if (r.status !== 'provisional') return '';
    const n = Math.min(5, r.n), dots = Array.from({length: 5}, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
    return `<div class="pf-place"><span class="pf-dots" aria-hidden="true">${dots}</span><span class="k">${r.n < 5 ? `placement · ${r.n} of 5 games` : 'placement · a few more games'}</span></div>`;
  }
  function profileHTML(me){
    const r = me.rating, rec = me.records || {}, has = r && r.status !== 'unrated' && r.tcr != null, d = has ? lastChange(me) : null, pr = me.profile || {};
    let h = `<div class="pf">
      <div class="pf-id">${pr.country && pr.show_country !== false ? `<span class="k">${esc(pr.country)}</span>` : ''}${pr.affiliation_verified && pr.show_affiliation !== false ? `<span class="k">${esc(pr.affiliation)}</span>` : ''}</div>
      <div class="pf-main"><div class="pf-big" aria-label="TCR ${has ? r.tcr + (r.status === 'provisional' ? ', provisional' : '') : 'none yet'}">${has ? rnum(r.tcr, r.status === 'provisional') : '–'}</div>
        <div class="pf-side"><span class="pf-lbl">TCR${r && r.status === 'provisional' ? ' · provisional' : ''}${r && r.inactive ? ' · inactive' : ''}</span>${d != null ? `<span class="pf-d ${d >= 0 ? 'up' : 'dn'}">${signed(d)}</span>` : ''}</div></div>
      ${placement(r)}${rankBlock(r)}`;
    const hist = (rec.history || []).filter(e => e.after && e.after.tcr != null);
    if (hist.length >= 3) h += spark(hist.map(e => +e.after.tcr), 'TCR');
    h += `<div class="pf-act"><button class="on" data-a="to-ranked" data-first>play ranked</button><button data-a="to-board">leaderboards</button></div></div>`;
    // personal bests: only what exists
    const B = [];
    if (rec.best_surv != null) B.push([rec.best_surv, 'rated survival', 'cleared']);
    if (rec.best_surv_v1 != null) B.push([rec.best_surv_v1, 'rated survival, earlier rules', 'cleared']);   // never ranked with surv-2 runs
    if (rec.best_timed != null) B.push([`${rec.best_timed}/20`, 'ranked set', 'solved']);
    if (rec.matches) B.push([`${rec.wins}–${rec.matches - rec.wins}`, 'duels', 'won–lost']);
    if (rec.tournaments) B.push([rec.podiums, 'tournaments', `podiums of ${rec.tournaments}`]);
    h += `<h3>personal bests</h3>${B.length ? `<div class="pf-bests">${B.map(([v, t, s]) => `<div><b>${esc(v)}</b><span>${t}</span><span class="k">${s}</span></div>`).join('')}</div>` : '<p class="k">None yet.</p>'}`;
    const D = me.mp || {};
    h += `<h3>multiplayer ratings</h3><div class="pf-bests pf-disc">${['speed', 'endurance', 'arena'].map(k => `<div>${dIcon(k)}<b>${D[k] ? rnum(D[k].mu, discProv(D[k])) : '–'}</b><span>${DN[k]}</span></div>`).join('')}</div>`;
    if (root.FairUI) h += root.FairUI.block(me);
    return h + advancedHTML(me);
  }
  // everything statistical, folded away (all of acct-ui-1's detail is kept here)
  function advancedHTML(me){
    const r = me.rating, rec = me.records || {}, L = U.ctx.learning ? U.ctx.learning() : null;
    let h = '<details class="how av-adv"><summary>detailed statistics</summary>';
    if (r && r.status !== 'unrated'){
      h += `<table class="lm-tab"><tbody><tr><th>TCR</th><td>${pm(r.tcr, r.rd)}</td></tr><tr><th>status</th><td>${esc(r.status)}${r.inactive ? ' · inactive (no rated play for 60 days; hidden from boards until you play again)' : ''}</td></tr>
        <tr><th>conservative rating</th><td>${r.cons} <span class="k">(TCR − 2 × uncertainty; ranks use this)</span></td></tr><tr><th>rated events</th><td>${r.n}</td></tr>${r.peak != null ? `<tr><th>peak</th><td>${r.peak}</td></tr>` : ''}</tbody></table>`;
      if (r.next) h += `<p class="k">next rank ${rankSym(r.next.id)} at conservative ${r.next.min}: ${esc((r.next.missing || []).join('; ') || 'more rated play')}. A rank needs an established rating (uncertainty ± 160 or less and at least 5 rated events).</p>`;
      const modes = Object.entries(r.modes || {}).filter(([, v]) => v);
      if (modes.length) h += `<h4>by mode</h4><table class="lm-tab"><thead><tr><th>mode</th><th>estimate</th><th>events</th></tr></thead><tbody>${modes.map(([k, v]) => `<tr><td>${MODE[k] || k}</td><td>${pm(v.tcr, v.rd)}</td><td>${v.n}</td></tr>`).join('')}</tbody></table>`;
      const F = (r.fields || []).slice().sort((x, y) => y.n - x.n);
      h += `<h4>by mathematical field</h4><table class="lm-tab"><thead><tr><th>field</th><th>estimate</th><th>expressions</th></tr></thead><tbody>${F.map(f => `<tr><td>${esc(FIELD(f.field))}</td><td>${f.n ? pm(f.tcr, f.rd) : '<span class="k">no evidence yet</span>'}</td><td>${f.n}${f.n && f.n < 15 ? ' <span class="k">(15 count toward ranks)</span>' : ''}</td></tr>`).join('')}</tbody></table>`;
    }
    const D = me.mp || {};
    if (Object.keys(D).length) h += `<h4>multiplayer disciplines</h4><table class="lm-tab"><thead><tr><th>discipline</th><th>rating</th><th>conservative</th><th>ranked matches</th><th>peak</th></tr></thead><tbody>${['speed', 'endurance', 'arena'].filter(k => D[k]).map(k => `<tr><td>${DN[k]}</td><td>${pm(D[k].mu, D[k].sigma)}</td><td>${D[k].cons}</td><td>${D[k].n}${discProv(D[k]) ? ' <span class="k">provisional</span>' : ''}</td><td>${D[k].peak ?? ''}</td></tr>`).join('')}</tbody></table>`;
    h += `<p class="k">Each discipline has its own rating from ranked places. The TCR is separate: Speed and Endurance also feed it through the time taken on each expression; Arena does not.</p>`;
    const hist = (rec.history || []).filter(e => e.after && e.after.tcr != null);
    if (hist.length) h += `<h4>rating history</h4><div class="av-scroll"><table class="lm-tab"><thead><tr><th>date</th><th>event</th><th>change</th><th>TCR after</th><th>why</th></tr></thead><tbody>${hist.slice().reverse().map(histRow).join('')}</tbody></table></div>`;
    const ach = achievements(me, L);
    if (ach.length) h += `<h4>achievements</h4><ul class="av-ach">${ach.map(a => `<li>${esc(a)}</li>`).join('')}</ul>`;
    if (L) h += `<h4>learning</h4><p class="k">${esc(L.text)} Learning progress is separate from the TCR and never changes it.</p>`;
    h += `<h4>how the TCR works</h4><p class="k">The game server times each expression you are given and compares that time with how long the expression should take, given its length, structure and rarity of notation. Faster than expected for your current rating moves the rating up; slower, a miss or running out of time moves it down. Easy expressions solved quickly prove little; hard ones solved quickly prove a lot. Playing more does not raise it by itself: it only makes it more certain. The ± is twice the rating deviation, so the true value is very likely inside it. Ranks use the conservative rating (TCR minus that margin), so they need both skill and evidence. Model version tcr-3, ranks version ranks-2; every rating can be recomputed from the stored attempts.</p>`;
    return h + localHTML() + '</details>';
  }
  function histRow(e){
    const d = e.detail || {}, x = d.explain || {}, a = e.after || {};
    const what = {surv: 'rated survival', timed: 'ranked set', match: d.match ? 'ranked match' : 'match', recompute: 'recomputed', void: 'void'}[e.kind] || e.kind;
    const why = e.kind === 'recompute' ? esc(d.why || 'recomputed from stored attempts') : e.kind === 'void' ? 'nothing was shown, so nothing counted'
      : `${x.solved ?? '?'} solved${x.solved ? `, ${x.faster} faster and ${x.slower} slower than expected` : ''}${x.failed ? `, ${x.failed} missed` : ''}${d.end === 'abandoned' ? ' · left early: the rest counted as missed' : ''}`;
    return `<tr><td>${esc(new Date(e.at).toLocaleDateString())}</td><td>${what}</td><td>${x.delta != null ? signed(x.delta) : ''}</td><td>${Math.round(a.tcr)}${a.status === 'provisional' ? ' <span class="k">prov.</span>' : ''}</td><td class="k">${why}</td></tr>`;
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
  function spark(v, what = 'rating'){
    if (v.length < 2) return '';
    const w = 320, h = 56, lo = Math.min(...v) - 20, hi = Math.max(...v) + 20, x = i => 4 + i * (w - 8) / (v.length - 1), y = t => h - 4 - (t - lo) / (hi - lo) * (h - 8);
    return `<svg class="av-sp" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${what} over time, from ${Math.round(v[0])} to ${Math.round(v[v.length - 1])}"><polyline fill="none" stroke="currentColor" stroke-width="1.5" points="${v.map((t, i) => x(i).toFixed(1) + ',' + y(t).toFixed(1)).join(' ')}"/></svg>`;
  }
  function localHTML(){
    const L = U.ctx.local ? U.ctx.local() : null;
    if (!L || !L.runs) return '';
    return `<p class="k">${L.runs} unofficial run${L.runs === 1 ? '' : 's'} in this browser from before accounts (not counted).</p>`;
  }

  // ---------------------------------------------------------------- ranked
  function rankedHTML(me){
    const S = A().state(), c = S.caps || {}, t = (me && me.today) || {}, p = (me && me.perDay) || {}, out = !me;
    const left = m => Math.max(0, (p[m] || 0) - (t[m] || 0)), lt = m => out ? `${p[m] || (m === 'match' ? 40 : 5)} a day` : `${left(m)} of ${p[m] || 0} left today`;
    const r = me && me.rating, D = (me && me.mp) || {};
    const card = (id, icon, title, line, meta, btn, enabled, extra = '') => `<div class="rc" data-rc="${id}">${icon}<div class="rc-t"><b>${title}</b><span>${line}</span><em>${meta}</em></div>
      ${btn ? `<button class="on" data-a="${id}" ${enabled || out ? '' : 'disabled'}>${btn}</button>` : extra}</div>`;
    const tn = (U.tn || []).find(x => x.state === 'scheduled' && Date.now() < Date.parse(x.join_until));
    const tOpen = tn && Date.parse(tn.start_at) - Date.now() < 10 * 60e3;
    let h = me ? `<div class="rk-sum"><span><b>${r && r.status !== 'unrated' ? rnum(r.tcr, r.status === 'provisional') : '–'}</b> TCR</span>${['speed', 'endurance', 'arena'].map(k => `<span><b>${D[k] ? rnum(D[k].mu, discProv(D[k])) : '–'}</b> ${DN[k]}</span>`).join('')}</div>` : '';
    h += `<h3>TCR <span class="k">your overall rating</span></h3><div class="rcs" data-tour="rk-tcr">
      ${card('p-surv', ICON.surv, 'Rated survival', 'The clock shrinks with every expression. Three mistakes allowed.', lt('surv'), 'start', c.survival && left('surv'))}
      ${card('p-set', ICON.set, 'Ranked set', 'Twenty expressions of rising difficulty.', lt('timed'), 'start', c.rated_set && left('timed'))}
      ${card('p-duel', ICON.duel, 'Ranked duel', 'One opponent of similar rating, the same ten expressions.', lt('match'), U.queued ? null : 'find match', c.ranked_duel && left('match'), U.queued ? '<button data-a="p-cancel">searching · cancel</button>' : '')}
      ${card('p-tourn', ICON.tourn, 'Tournaments', 'Everyone plays the same set at the same time.', tn ? `next: ${esc(when(tn.start_at))}${tn.players ? ' · ' + tn.players + ' joined' : ''}` : U.tn ? 'Wednesdays and Saturdays' : '', tOpen ? (tn.joined ? 'rejoin' : 'join') : null, c.tournaments, tOpen ? '' : `<button disabled>${tn ? 'opens 10 min before' : 'none scheduled'}</button>`)}
      </div>
      <h3>multiplayer <span class="k">a rating for each discipline</span></h3><div class="rcs" data-tour="rk-mp">
      ${['speed', 'endurance', 'arena'].map(k => card('p-mp-' + k, dIcon(k), `Ranked ${DN[k]}`, {speed: 'Same sequence for everyone. Harder expressions score more.', endurance: 'One expression a round; the clock shrinks. Last one standing wins.', arena: 'Ten problems at once. The first three to solve each one score.'}[k], k === 'arena' ? `${DN[k]} rating` : `${DN[k]} rating · also TCR`, 'find match', c.mp_ranked !== false)).join('')}
      </div>`;
    if (me && U.mm && U.mm.length) h += `<details class="how"><summary>recent matches</summary><table class="lm-tab"><tbody>${U.mm.slice(0, 10).map(m => `<tr><td>${m.kind === 'duel' ? 'duel' : esc(m.title || 'tournament')}</td><td>${esc(when(m.start_at))}</td><td>${m.place ? 'placed ' + m.place + ' of ' + m.players : m.state === 'scheduled' ? 'not finished' : ''}</td></tr>`).join('')}</tbody></table></details>`;
    h += `<p class="k" id="rk-fair">Ranked answers are typed by hand. How you type them (timing, not other keys) is recorded to keep play fair, and deleted within 14 days unless a run is under review.</p>`;
    if (out) h += `<p class="k">Ranked play needs a free account. <button class="linkbtn" data-a="to-join">sign up</button></p>`;
    return h;
  }

  // ---------------------------------------------------------------- leaderboards
  function boardHTML(me){
    const DS = [['overall', 'TCR'], ['speed', 'Speed'], ['endurance', 'Endurance'], ['arena', 'Arena']];
    const SC = [['global', 'global'], ['country', 'country'], ['university', 'university'], ['friends', 'friends'], ['nearby', 'near my rating']];
    let h = `<div class="lb-ctl"><div class="btns" role="group" aria-label="rating" data-tour="lb-kind">${DS.map(([k, t]) => `<button data-lbd="${k}" class="${U.lbd === k ? 'on' : ''}" aria-pressed="${U.lbd === k}">${t}</button>`).join('')}</div>
      <label class="mx-sel">board <select id="lb-scope" ${me ? '' : 'disabled title="sign in for the other boards"'}>${SC.map(([k, t]) => `<option value="${k}" ${U.lb === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>`;
    const d = U.lbData;
    if (!d) return h + '<p class="k">loading…</p>';
    if (d.error) return h + `<p class="k">${esc(d.error)}</p>`;
    if ((U.lb === 'country' || U.lb === 'university') && !d.value && me) return h + `<p class="k">${U.lb === 'country' ? 'Set your country to see this board.' : 'Verify your university to see this board.'} <button class="linkbtn" data-a="to-settings">settings</button></p>`;
    const disc = !!d.disc;
    const rows = d.rows.map(r => {
      const v = disc ? rnum(r.rating, !r.established) : rnum(r.tcr, r.status === 'provisional');
      return `<tr class="${r.me ? 'me' : ''}"${r.me ? ' aria-current="true"' : ''}><td class="lb-pos">${r.pos}</td><td class="lb-name">${esc(r.username)}${r.country ? ` <span class="k lb-cty" title="country">${esc(r.country)}</span>` : ''}${r.affiliation ? ` <span class="k lb-uni" title="${esc(r.affiliation)}">${esc(short(r.affiliation))}</span>` : ''}</td>
        ${disc ? '' : `<td class="lb-rk">${r.status === 'established' ? rankSym(r.rank || 'finite') : ''}</td>`}<td class="lb-r">${v}</td></tr>`;
    }).join('');
    h += d.rows.length ? `<table class="lm-tab av-lb"><thead><tr><th>#</th><th>player</th>${disc ? '' : '<th>rank</th>'}<th>${disc ? 'rating' : 'TCR'}</th></tr></thead><tbody>${rows}</tbody></table>`
      : '<p class="lb-empty">Be among the first to earn a place on the leaderboard.</p>';
    h += `<p class="k">${d.value ? esc(d.value) + ' · ' : ''}${me ? (d.me ? `your place: ${d.me.pos} of ${d.total}` : 'you are not on this board yet') : '<button class="linkbtn" data-a="to-join">sign up</button> to get on the board'}</p>`;
    h += `<details class="how"><summary>who is listed</summary><p class="k">${disc ? 'Players with 5 or more ranked matches and a settled rating, ordered by conservative rating (rating − 2 × uncertainty).' : `Players with an established TCR (uncertainty ± 160 or less and at least 5 rated events)${d.provisional ? `; ${d.provisional} provisional player${d.provisional === 1 ? ' is' : 's are'} not listed yet` : ''}.`} Near my rating includes provisional players. Players with no rated play for 60 days are hidden. Only usernames and, if they choose, country and verified university are shown.</p></details>`;
    return h;
  }
  const short = s => { const w = String(s).split(/\s+/).filter(x => /^[A-Z]/.test(x) && !/^(Of|The|And|De|La)$/.test(x)); return w.length >= 2 ? w.map(x => x[0]).join('').slice(0, 6) : String(s).slice(0, 12) };

  // ---------------------------------------------------------------- friends
  function friendsHTML(){
    const c = A().state().caps || {}, F = U.fr;
    let h = `<form class="av-f fr-find" data-f="search" role="search"><label for="fr-q" class="sr">find players</label><input id="fr-q" maxlength="20" spellcheck="false" autocomplete="off" placeholder="find players by username" value="${esc(U.q)}" data-first></form>`;
    if (U.found && U.q.trim().length >= 2) h += U.found.length ? `<ul class="fr-list">${U.found.map(u => `<li><span class="fr-n">${esc(u.username)}</span><span class="k">${u.tcr != null ? rnum(u.tcr, u.status === 'provisional') : 'unrated'}</span><span class="sp"></span>${
      u.friend === 'accepted' ? '<span class="k">friend</span>' : u.friend === 'pending' ? (u.incoming ? `<button data-fadd="${esc(u.username)}">accept</button>` : '<span class="k">requested</span>') : `<button data-fadd="${esc(u.username)}">add</button>`}</li>`).join('')}</ul>` : '<p class="k">No player found.</p>';
    if (!F) return h + '<p class="k">loading…</p>';
    const inc = F.filter(f => f.state !== 'accepted' && f.incoming), acc = F.filter(f => f.state === 'accepted'), outg = F.filter(f => f.state !== 'accepted' && !f.incoming);
    if (inc.length) h += `<h3>requests</h3><ul class="fr-list">${inc.map(f => `<li><span class="fr-n">${esc(f.username)}</span><span class="sp"></span><button class="on" data-fadd="${esc(f.username)}">accept</button><button class="linkbtn" data-frm="${esc(f.username)}">decline</button></li>`).join('')}</ul>`;
    h += `<h3>friends</h3>${acc.length ? `<ul class="fr-list">${acc.map(f => `<li><span class="fr-n">${esc(f.username)}</span><span class="k">${f.tcr != null ? f.tcr : 'unrated'}</span><span class="sp"></span><button data-duel="${esc(f.username)}" ${c.ranked_duel && !U.queued ? '' : 'disabled'}>challenge</button><button class="linkbtn" data-frm="${esc(f.username)}" aria-label="remove ${esc(f.username)}">remove</button></li>`).join('')}</ul>` : '<p class="k">No friends yet. Find someone by username above.</p>'}`;
    if (outg.length) h += `<p class="k">sent: ${outg.map(f => `${esc(f.username)} <button class="linkbtn" data-frm="${esc(f.username)}">cancel</button>`).join(' · ')}</p>`;
    return h;
  }

  // ---------------------------------------------------------------- settings
  let CTY = null;
  function countries(){
    if (CTY) return CTY;
    const skip = new Set(['EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ', 'AC', 'CP', 'DG', 'EA', 'IC', 'TA', 'CQ']), out = [];
    try {
      const dn = new Intl.DisplayNames(['en'], {type: 'region'});
      for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++){ const k = String.fromCharCode(a, b); if (skip.has(k)) continue; const n = dn.of(k); if (n && n !== k && !/Unknown/.test(n)) out.push([k, n]) }
    } catch {}
    return CTY = out.sort((x, y) => x[1].localeCompare(y[1]));
  }
  const ctyName = k => (countries().find(([c]) => c === k) || [k, k])[1];
  function settingsHTML(me){
    const set = me.settings || {}, pr = me.profile || {}, th = U.ctx.theme ? U.ctx.theme() : 'dark', sc = U.ctx.scan ? U.ctx.scan() : false;
    let nr = false; try { nr = localStorage.getItem(NOREMIND) === '1' } catch {}
    const chk = (k, on, t) => `<label class="av-c"><input type="checkbox" data-set="${k}" ${on ? 'checked' : ''}> ${t}</label>`;
    return `<section class="st"><h3>profile</h3>
        <div class="st-row"><span class="st-l">username</span><b>${esc(me.username)}</b><button class="linkbtn" data-a="rename">change</button></div>
        <form class="av-f" data-f="name" hidden id="av-rn"><label for="av-name">new username</label><input id="av-name" maxlength="20" spellcheck="false" pattern="[A-Za-z0-9_]{3,20}" value="${esc(me.username)}"><button type="submit">save</button></form>
        <form class="av-f" data-f="country"><label for="av-cty">country</label><input id="av-cty" list="av-ctys" autocomplete="off" spellcheck="false" placeholder="search countries" value="${pr.country ? esc(ctyName(pr.country)) : ''}">
          <datalist id="av-ctys">${countries().map(([k, n]) => `<option value="${esc(n)}"></option>`).join('')}</datalist><button type="submit">save</button>${pr.country ? '<button type="button" class="linkbtn" data-a="cty-clear">clear</button>' : ''}</form>
        <div class="st-row"><span class="st-l">university</span>${pr.affiliation_verified ? `<b>${esc(pr.affiliation)}</b><span class="k">verified</span><button class="linkbtn" data-a="aff-clear">remove</button>`
          : `<span class="k">Verified from your sign-in email's domain.</span><button data-a="aff-verify">verify</button>`}</div>
      </section>
      <section class="st"><h3>preferences</h3>
        <div class="st-row"><span class="st-l">theme</span><div class="btns" role="group" aria-label="theme"><button data-th="dark" class="${th === 'dark' ? 'on' : ''}" aria-pressed="${th === 'dark'}">dark</button><button data-th="light" class="${th === 'light' ? 'on' : ''}" aria-pressed="${th === 'light'}">light</button></div></div>
        ${chk('scan', sc, 'scanlines')}${chk('remind', !nr, 'ask before a game that counts toward my TCR')}
      </section>
      <section class="st"><h3>privacy</h3>
        ${chk('public', set.public_profile !== false, 'show me on public leaderboards')}${chk('show_country', pr.show_country !== false, 'show my country next to my name')}
        ${chk('show_affiliation', pr.show_affiliation !== false, 'show my verified university next to my name')}${chk('sync', !!set.sync_learning, 'keep my learning progress in my account, for other devices')}
      </section>
      <section class="st"><h3>account and security</h3><div class="lk-act"><button data-a="signout">sign out</button><button data-a="signoutall">sign out on every device</button></div></section>
      <section class="st"><h3>data</h3><div class="lk-act"><button data-a="export">download my data</button></div>${localHTML()}</section>
      <section class="st st-danger"><h3>delete account</h3>${U.delArm ? `<form class="av-f" data-f="del"><label for="av-del">type your username to delete the account, its rating history and synced progress for good</label><input id="av-del" autocomplete="off" spellcheck="false"><button type="submit" class="danger">delete for good</button><button type="button" class="linkbtn" data-a="del-cancel">cancel</button></form>`
        : '<p class="k">Removes your account, rating history and synced progress. This cannot be undone.</p><button class="danger" data-a="delete">delete account…</button>'}</section>`;
  }

  // ---------------------------------------------------------------- data loading
  async function load(){
    const k = U.pt, S = A().state();
    if (S.backend !== 'up') return;
    if (k === 'board'){ U.lbData = null; paint(); const r = await A().call('leaderboard', {scope: S.me ? U.lb : 'global', ...(U.lbd !== 'overall' ? {disc: U.lbd} : {})}); U.lbData = r.status === 200 ? r.body : {error: 'Leaderboards cannot be loaded right now.'} }
    else if ((k === 'friends' || k === 'ranked') && S.me && S.me.username){
      const [f, t, m] = await Promise.all([A().call('friends'), k === 'ranked' ? A().call('tournaments') : null, k === 'ranked' ? A().call('matches') : null]);
      U.fr = f.status === 200 ? f.body.friends : []; if (t) U.tn = t.status === 200 ? t.body.tournaments : []; if (m) U.mm = m.status === 200 ? m.body.matches : [];
    } else return;
    if (U.pt === k && !$('acctv').hidden){ const a = document.activeElement && document.activeElement.id; paint(); if (a && $(a)) $(a).focus({preventScroll: true}) }
  }
  function onInput(e){
    if (e.target.id !== 'fr-q') return;
    U.q = e.target.value; clearTimeout(U.qT);
    U.qT = setTimeout(async () => {
      const q = U.q.trim(); if (q.length < 2){ U.found = null; return repaintKeep('fr-q') }
      const r = await A().call('user_search', {q}); if (q !== U.q.trim()) return;
      U.found = r.status === 200 ? r.body.users || [] : []; repaintKeep('fr-q');
    }, 250);
  }
  function repaintKeep(id){ const el = $(id), pos = el && el.selectionStart; paint(); const n = $(id); if (n){ n.focus({preventScroll: true}); if (pos != null) n.setSelectionRange(pos, pos) } }
  async function onChange(e){
    if (e.target.id === 'lb-scope'){ U.lb = e.target.value; await load(); $('lb-scope') && $('lb-scope').focus(); return }
    const b = e.target; if (!b.dataset || !b.dataset.set) return;
    const k = b.dataset.set, on = b.checked;
    if (k === 'scan'){ U.ctx.setScan && U.ctx.setScan(on); return }
    if (k === 'remind'){ try { on ? localStorage.removeItem(NOREMIND) : localStorage.setItem(NOREMIND, '1') } catch {} U.msg = 'Saved.'; return say() }
    const r = k === 'show_country' || k === 'show_affiliation' ? await A().call('profile_set', {[k]: on}) : await A().settings(k === 'sync' ? {sync: on} : {public: on});
    U.msg = r.status === 200 ? 'Saved.' : 'Could not save that right now.'; if (k === 'show_country' || k === 'show_affiliation') await A().init(); repaintKeep(null); const n = $('acctv').querySelector(`[data-set="${k}"]`); if (n) n.focus({preventScroll: true});
  }
  const say = () => { const m = $('av-msg'); if (m) m.textContent = U.msg };
  async function signOut(all){ await A().signOut(all); U.pt = 'profile'; U.msg = ''; control(); close() }

  async function onSubmit(f){
    const k = f.dataset.f; if (U.busy || k === 'search') return;
    U.busy = true;
    try {
      if (k === 'email'){ U.email = $('av-email').value.trim(); const r = await A().sendCode(U.email, U.tab === 'create'); U.msg = r.msg; if (r.ok) U.step = 'code' }
      else if (k === 'code'){ const r = await A().verify(U.email, $('av-code').value); if (r.ok){ U.step = 'email'; U.msg = ''; if (U.pt === 'join') U.pt = 'profile' } else U.msg = r.msg }
      else if (k === 'name'){ const r = await A().setUsername($('av-name').value.trim()); U.msg = r.status === 200 ? 'Saved.' : {username_taken: 'That username is taken.', bad_username: 'Use 3 to 20 letters, digits or _.', rate_limited: 'Too many changes; try later.'}[r.body.error] || 'Could not save it right now.' }
      else if (k === 'country'){
        const v = $('av-cty').value.trim(), hit = countries().find(([c, n]) => n.toLowerCase() === v.toLowerCase() || c === v.toUpperCase());
        if (!hit){ U.msg = 'Choose a country from the list.' }
        else { const r = await A().call('profile_set', {country: hit[0]}); U.msg = r.status === 200 ? 'Saved.' : 'Could not save that right now.'; if (r.status === 200) await A().init() }
      }
      else if (k === 'del'){ const v = $('av-del').value; const r = await A().deleteAccount(v); U.msg = r.status === 200 ? 'Your account was deleted.' : r.body.error === 'confirm_username' ? 'That is not your username.' : 'The account could not be deleted right now. Nothing was changed.'; U.delArm = r.status !== 200 && U.delArm }
    } finally { U.busy = false }
    paint(); focusFirst();
  }
  // a ranked action while signed out: remember it, then sign up (verification returns to it)
  function needJoin(intent){ if (A().state().me && A().state().me.username) return false; A().saveIntent(intent); U.tab = 'create'; U.step = 'email'; U.pt = 'join'; U.msg = 'Ranked play needs a free account.'; paint(); focusFirst(); return true }
  async function onClick(e){
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.lbd){ U.lbd = b.dataset.lbd; await load(); return $('acctv').querySelector(`[data-lbd="${U.lbd}"]`)?.focus() }
    if (b.dataset.th){ U.ctx.setTheme && U.ctx.setTheme(b.dataset.th); paint(); return $('acctv').querySelector(`[data-th="${b.dataset.th}"]`)?.focus() }
    if (b.dataset.duel){ const f = b.dataset.duel; return confirmTcr(async () => queued(await U.ctx.queue(f))) }
    if (b.dataset.fadd){ const r = await A().call('friend_add', {name: b.dataset.fadd}); U.msg = r.status === 200 ? (r.body.state === 'accepted' ? 'You are now friends.' : 'Request sent.') : 'That could not be sent right now.'; if (U.found) U.found = U.found.map(u => u.username === b.dataset.fadd ? {...u, friend: r.body.state || u.friend} : u); return load() }
    if (b.dataset.frm){ await A().call('friend_remove', {name: b.dataset.frm}); return load() }
    const a = b.dataset.a; if (!a) return;
    const nav = {'to-ranked': 'ranked', 'to-board': 'board', 'to-settings': 'settings'}[a];
    if (nav){ U.pt = nav; U.msg = ''; paint(); focusFirst(); if (root.Tours && root.Tours.page) root.Tours.page(nav); return load() }
    if (a === 'to-join' || a === 'to-create' || a === 'to-signin'){ U.pt = 'join'; U.tab = a === 'to-signin' ? 'signin' : 'create'; U.step = 'email'; U.msg = ''; paint(); return focusFirst() }
    if (a === 'close') return close();
    if (a === 'p-surv' || a === 'p-set'){ const fmt = a === 'p-set' ? 'set' : 'rated'; if (needJoin({kind: fmt === 'set' ? 'rated_set' : 'survival', mode: 'survival', sfmt: fmt})) return; U.back = null; return U.ctx.play(fmt) }
    if (a.startsWith('p-mp-')){ const d = a.slice(5); if (needJoin({kind: 'mp_ranked', mode: 'multi', mpx: {disc: d, ranked: true}})) return; U.back = null; return U.ctx.mp({disc: d, ranked: true, find: true}) }
    if (a === 'p-duel'){ if (needJoin({kind: 'ranked_duel', page: 'ranked'})) return; return confirmTcr(async () => queued(await U.ctx.queue(null))) }
    if (a === 'p-tourn'){ if (needJoin({kind: 'ranked_duel', page: 'ranked'})) return; const tn = (U.tn || []).find(x => x.state === 'scheduled' && Date.now() < Date.parse(x.join_until)); if (tn) return confirmTcr(() => { U.back = null; U.ctx.match(tn.id) }); return }
    if (a === 'p-cancel'){ U.ctx.queueStop(); U.queued = false; U.msg = 'Stopped searching.'; return paint() }
    if (a === 'aff-verify'){ const r = await A().call('aff_verify'); U.msg = r.status !== 200 ? 'It could not be checked right now.' : r.body.verified ? `Verified: ${r.body.affiliation}.` : 'Your sign-in email is not from a listed university domain.'; await A().init(); return paint() }
    if (a === 'aff-clear'){ await A().call('aff_clear'); U.msg = 'Removed.'; await A().init(); return paint() }
    if (a === 'cty-clear'){ const r = await A().call('profile_set', {country: ''}); U.msg = r.status === 200 ? 'Cleared.' : 'Could not save that right now.'; await A().init(); return paint() }
    if (a === 'again'){ const r = await A().sendCode(U.email, U.tab === 'create'); U.msg = r.ok ? 'A new code is on its way.' : r.msg; return paint() }
    if (a === 'other'){ U.step = 'email'; U.msg = ''; paint(); return focusFirst() }
    if (a === 'rename'){ const f = $('av-rn'); f.hidden = !f.hidden; if (!f.hidden) $('av-name').focus(); return }
    if (a === 'export'){ const r = await A().exportData(); if (r.status !== 200){ U.msg = 'The export could not be made right now.'; return paint() }
      const url = URL.createObjectURL(new Blob([JSON.stringify(r.body, null, 2)], {type: 'application/json'})), l = document.createElement('a'); l.href = url; l.download = 'latextype-account.json'; l.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); U.msg = 'Downloaded.'; return say() }
    if (a === 'signout') return signOut(false);
    if (a === 'signoutall') return signOut(true);
    if (a === 'delete'){ U.delArm = true; paint(); return $('av-del') && $('av-del').focus() }
    if (a === 'del-cancel'){ U.delArm = false; paint(); return }
  }
  function queued(r){
    if (!r) return;
    if (r.error){ U.msg = r.error; return paint() }
    if (r.queued){ U.queued = true; U.msg = 'Searching for an opponent. You can keep practising; the match opens when someone is found.'; return paint() }
    U.queued = false; U.back = null;
  }
  function matchFound(){ U.queued = false }

  // ---------------------------------------------------------------- the gate (owner's wording, unchanged)
  const KINDS = {mp_ranked: 'ranked multiplayer', survival: 'rated survival', rated_set: 'the ranked set', ranked_duel: 'ranked duels', ranked_timed: 'ranked timed rooms', ranked_contest: 'ranked contests'};
  let G = null;
  function gate(kind, intent){ G = {kind, intent}; A().saveIntent({kind, ...intent}); U.ctx.setView('gate'); gatePaint(); $('gate').querySelector('button:not([disabled])').focus({preventScroll: true}) }
  function gatePaint(){
    if (!G) return;
    const st = A().gateState(G.kind), S = A().state();
    const note = {no_backend: 'Accounts are not available in this copy of the game, so this mode is closed.',
      checking: 'Connecting…', down: 'Accounts cannot be reached right now, so this mode is closed. Try again later.',
      not_verified: 'Your email address is not verified yet.', username: 'Choose a public username to continue.',
      closed: `${KINDS[G.kind] || 'This mode'} ${G.kind === 'survival' ? 'is' : 'are'} not open on the game server yet.`,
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
  // after a successful sign-in: back to the activity that asked for it, with its settings
  function afterSignIn(){
    const x = A().peekIntent(); if (!x || !A().canRate(x.kind)) return;
    A().takeIntent(); G = null; U.back = null; U.msg = '';
    if (x.page){ U.pt = x.page; open(); return }
    U.ctx.resume(x);
  }
  // a small reminder before anything that changes the TCR (owner's wording); "do not remind me again" is kept in this browser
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

  // open(tab, pt): tab 'create' | 'signin' (sign-up page when signed out); pt a page name
  const api = {confirmTcr, init, open: (t, pt) => { if (pt) U.pt = pt; if (t === 'create' || t === 'signin') U.pt = A().state().me ? (pt || 'profile') : 'join'; open(t) }, go, close, gate, control, rankOf, rankName, matchFound,
    get gateOpen(){ return !!G }, gateKind: () => G && G.kind, get page(){ return U.pt }, _U: U};
  root.AcctUI = api;
})(typeof self !== 'undefined' ? self : this);
