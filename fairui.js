/* \LaTeX\text{type} fair play screens (fair-ui-1): on a player's profile, runs held for review and one appeal each; for
 * staff, the review page, which replays how an answer was typed. The page only shows what the server sends: whether an
 * account is staff is decided by the server for every request. */
(function (root) {
  'use strict';
  const $ = id => document.getElementById(id), A = () => root.Account;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const when = t => new Date(t).toLocaleString([], {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'});
  const MODE = {surv: 'rated survival', timed: 'ranked set', match: 'ranked match', speed: 'ranked speed', endurance: 'ranked endurance', arena: 'ranked arena'};
  const WHY = {mismatch: 'the recorded typing does not produce the answer', clock: 'more typing time recorded than the server measured', paste: 'text was pasted or dropped in', scripted: 'a script changed the box',
    automation: 'the browser is driven by automation software', bulk: 'a long piece of text appeared at once', nokeys: 'text appeared without key presses', speed: 'faster than people type', missing: 'no typing record',
    even: 'every key at almost the same pace', flat: 'the pace does not depend on which keys follow each other', bursts: 'many keys in the same instant', holds: 'keys held for an identical, tiny time', restored: 'typing continued from saved text', exceptional: 'an exceptionally high rating'};
  const F = {list: null, state: 'open', level: 'hold', one: null, msg: '', timer: 0, arm: '', repaint: () => {}};

  // ---------------------------------------------------------------- the player's side
  function block(me){
    const f = me.fair; if (!f) return '';
    let h = '';
    if (f.staff) h += `<div class="pf-act"><button data-fair="open">fair play review${f.waiting ? ` (${f.waiting})` : ''}</button></div>`;
    const runs = (f.runs || []).filter(r => r.state !== 'cleared');
    if (f.state === 'restricted') h += `<h3>fair play</h3><p>Rated play is closed for this account after a review. Everything else stays open.</p>${f.appealed ? '<p class="k">Your appeal was received.</p>' : form('', 'appeal')}`;
    else if (runs.length) h += `<h3>runs under review</h3><ul class="fr-list">${runs.map(r => `<li><span class="fr-n">${MODE[r.mode] || esc(r.mode)}</span><span class="k">${when(r.at)}</span><span class="sp"></span>${r.state === 'confirmed' ? '<span class="k">not counted</span>' : ''}${r.appealed ? '<span class="k">your note was received</span>' : `<button class="linkbtn" data-fair="note" data-id="${r.id}">${r.state === 'confirmed' ? 'appeal' : 'add a note'}</button>`}</li>${F.arm === r.id ? `<li>${form(r.id, 'send')}</li>` : ''}`).join('')}</ul>
      <p class="k">Something about how these were typed needs a person to look. They count once cleared.</p>`;
    return h;
  }
  const form = (id, b) => `<form class="av-f" data-fair="appeal" data-id="${id}"><label for="fp-t" class="sr">what should the reviewer know?</label><input id="fp-t" maxlength="1000" placeholder="what should the reviewer know?" autocomplete="off"><button type="submit">${b}</button></form>`;

  // ---------------------------------------------------------------- staff
  const say = r => r.status === 200 ? '' : r.status === 403 ? 'This page is for staff.' : r.body.error === 'already_decided' ? 'That run was already decided.' : 'The game server did not answer.';
  async function load(){ const r = await A().call('fair_queue', {level: F.state === 'open' ? F.level : null, state: F.state}); F.list = r.status === 200 ? r.body.cases : []; F.msg = say(r); F.repaint() }
  function html(){
    if (F.one) return caseHTML(F.one);
    const tab = (l, s, lv) => `<button class="${F.state === s && (s !== 'open' || F.level === lv) ? 'on' : ''}" data-fair="tab" data-s="${s}" data-l="${lv || ''}">${l}</button>`;
    let h = `<div class="btns">${tab('held', 'open', 'hold')}${tab('worth a look', 'open', 'watch')}${tab('cleared', 'cleared')}${tab('confirmed', 'confirmed')}</div>${F.msg ? `<p class="k">${esc(F.msg)}</p>` : ''}`;
    if (!F.list) return h + '<p class="k">loading…</p>';
    return h + (F.list.length ? `<div class="av-scroll"><table class="lm-tab"><thead><tr><th>player</th><th>run</th><th>when</th><th>why</th><th></th></tr></thead><tbody>${F.list.map(c => `<tr><td>${esc(c.username)}${c.account === 'restricted' ? ' <span class="k">closed</span>' : ''}</td><td>${MODE[c.mode] || esc(c.mode)}</td><td>${when(c.at)}</td><td>${c.why.map(w => WHY[w] || esc(w)).join('; ')}${c.appeal ? ' <b>· appeal</b>' : ''}</td><td><button data-fair="case" data-id="${c.id}">open</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="k">Nothing here.</p>');
  }
  const finalText = t => { let s = t.b || ''; for (const [, p, d, i] of t.o) s = s.slice(0, p) + i + s.slice(p + d); return s };
  function caseHTML(c){
    const r = (c.sum && c.sum.rhythm) || {}, T = c.tapes || [];
    return `<button class="linkbtn" data-fair="back">all runs</button>
      <h3>${esc(c.username)} <span class="k">${MODE[c.mode] || esc(c.mode)} · ${when(c.at)} · TCR ${c.tcr ?? '–'}${c.account === 'restricted' ? ' · rated play closed' : ''}</span></h3>
      <ul>${c.why.map(w => `<li>${WHY[w] || esc(w)}</li>`).join('')}</ul>
      ${c.appeal ? `<p>Player: “${esc(c.appeal)}”</p>` : ''}${c.account_appeal ? `<p>Appeal of the closed account: “${esc(c.account_appeal)}”</p>` : ''}
      <p class="k">${c.sum ? `${c.sum.solved} solved, ${c.sum.checked} with a typing record` : ''}${r.n ? ` · ${r.n} key pairs · spread of pace ${r.sd} · link between keys and pace ${r.link}${r.hold != null ? ` · keys held ${r.hold} ms (middle), ${r.spread} ms spread` : ''}` : ''}</p>
      <div class="fp-play" id="fp-play" aria-live="off"></div>
      <div class="av-scroll"><table class="lm-tab"><thead><tr><th>#</th><th>answer</th><th>time</th><th>keys/s</th><th>away</th><th>marks</th><th></th></tr></thead><tbody>${T.map((x, i) => `<tr><td>${x.k + 1}</td><td><code>${esc(x.tape ? finalText(x.tape) : '')}</code></td><td>${x.feat.ms ? (x.feat.ms / 1000).toFixed(1) + ' s' : ''}</td><td>${x.feat.cps ?? ''}</td><td>${x.feat.away ? (x.feat.away / 1000).toFixed(1) + ' s' : ''}</td><td>${(x.sig || []).map(w => WHY[w] || esc(w)).join('; ')}</td><td>${x.tape ? `<button data-fair="play" data-i="${i}">replay</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
      ${F.msg ? `<p class="k" role="status">${esc(F.msg)}</p>` : ''}
      <div class="lk-act">${c.state === 'open' ? `<button class="on" data-fair="decide" data-s="cleared">clear: it counts</button><button data-fair="decide" data-s="confirmed">confirm: it does not count</button>` : `<span class="k">${c.state}</span>`}
        ${c.account === 'restricted' ? '<button data-fair="account" data-s="ok">reopen rated play</button>' : F.arm === 'close' ? '<button class="danger" data-fair="account" data-s="restricted">yes, close rated play for this account</button>' : '<button data-fair="arm">close rated play…</button>'}</div>`;
  }
  function play(t){
    clearTimeout(F.timer); const el = $('fp-play'); let s = t.b || '', i = 0;
    const step = () => { if (!el.isConnected) return; el.textContent = s + '▏'; if (i >= t.o.length){ el.textContent = s; return } const [dt] = t.o[i]; F.timer = setTimeout(() => { const [, p, d, ins] = t.o[i++]; s = s.slice(0, p) + ins + s.slice(p + d); step() }, Math.min(dt, 4000)) };
    step();
  }
  async function openCase(id){ const r = await A().call('fair_case', {case: id}); F.msg = say(r); F.arm = ''; if (r.status === 200) F.one = r.body.case; F.repaint() }
  async function click(b){
    const a = b.dataset.fair, d = b.dataset;
    if (a === 'open'){ F.one = null; F.list = null; root.AcctUI.open(null, 'review'); return load() }
    if (a === 'note'){ F.arm = F.arm === d.id ? '' : d.id; F.repaint(); return $('fp-t')?.focus() }
    if (a === 'tab'){ F.state = d.s; F.level = d.l || F.level; F.list = null; F.repaint(); return load() }
    if (a === 'case') return openCase(d.id);
    if (a === 'back'){ F.one = null; F.msg = ''; clearTimeout(F.timer); F.repaint(); return load() }
    if (a === 'play') return play(F.one.tapes[+d.i].tape);
    if (a === 'arm'){ F.arm = 'close'; return F.repaint() }
    if (a === 'decide'){ const r = await A().call('fair_decide', {case: F.one.id, state: d.s}); await openCase(F.one.id); F.msg = say(r) || (d.s === 'cleared' ? 'Cleared. The run now counts.' : 'Confirmed. The run does not count.'); return F.repaint() }
    if (a === 'account'){ const r = await A().call('fair_account', {case: F.one.id, state: d.s}); await openCase(F.one.id); F.msg = say(r) || (d.s === 'ok' ? 'Rated play is open again.' : `Rated play is closed.${r.body.refunds ? ` ${r.body.refunds} opponents got their points back.` : ''}`); return F.repaint() }
  }
  function init(repaint){
    F.repaint = repaint;
    $('acctv').addEventListener('click', e => { const b = e.target.closest('button[data-fair]'); if (b) click(b) });
    $('acctv').addEventListener('submit', async e => { const f = e.target.closest('form[data-fair]'); if (!f) return; e.preventDefault(); e.stopPropagation();
      const t = $('fp-t').value.trim(); if (t.length < 3) return; const r = await A().call('fair_appeal', {case: f.dataset.id || null, text: t}); F.arm = ''; if (r.status === 200) await A().init(); F.repaint() }, true);
  }
  root.FairUI = {VERSION: 'fair-ui-1', block, html, init};
})(window);
