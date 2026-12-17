/* \LaTeX\text{type} player identity: mathematical guest names, avatars and in-room name collision handling.
 * A display name is only a label. Identity is the platform user id (where the page has one) plus a per-tab session
 * id; a display name is never used to authenticate anyone. Inside the artifact there is no server, so global name
 * uniqueness cannot be guaranteed: names are only made unique within a room, deterministically, by every client
 * applying the same rule to the same roster.
 */
(function (root) {
  'use strict';
  // standalone symbols that KaTeX renders on their own; the only commands ever rendered as avatars
  const SYMBOLS = ['nabla', 'aleph', 'beth', 'gimel', 'daleth', 'varepsilon', 'otimes', 'oplus', 'odot', 'varnothing', 'infty',
    'partial', 'hbar', 'ell', 'wp', 'Re', 'Im', 'forall', 'exists', 'Delta', 'Gamma', 'Lambda', 'Omega', 'Phi', 'Psi', 'Sigma',
    'Theta', 'Xi', 'Pi', 'alpha', 'beta', 'gamma', 'delta', 'zeta', 'eta', 'theta', 'kappa', 'lambda', 'mu', 'xi', 'rho',
    'sigma', 'tau', 'varphi', 'chi', 'psi', 'omega', 'vartheta', 'star', 'dagger', 'sharp', 'flat', 'natural', 'clubsuit',
    'diamondsuit', 'heartsuit', 'spadesuit', 'boxplus', 'boxtimes', 'circledast', 'bigstar', 'lozenge', 'mho', 'eth',
    'top', 'bot', 'surd', 'complement', 'wr', 'amalg', 'bowtie', 'coprod', 'bigcup', 'bigcap', 'sqcup', 'triangle'];
  const SET = new Set(SYMBOLS);
  const GUEST = /^\\([a-zA-Z]+)(\d{2,3})$/;
  const MAXLEN = 24;
  const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 } return h >>> 0 };
  const rand = n => { if (root.crypto && crypto.getRandomValues) return crypto.getRandomValues(new Uint32Array(1))[0] % n; return Math.floor(Math.random() * n) };
  const pad = (n, w) => String(n).padStart(w, '0');
  function guestName(sym) { const s = sym && SET.has(sym) ? sym : SYMBOLS[rand(SYMBOLS.length)]; return '\\' + s + pad(rand(100), 2) }
  function isGuest(name) { const m = GUEST.exec(name || ''); return !!m && SET.has(m[1]) }
  // a custom name: trimmed, control characters removed, at most 24 characters. It is always shown escaped.
  function clean(name) { return String(name || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAXLEN) }
  // avatar symbol: the guest name's own symbol, or a whitelisted command the name starts with, else one picked from the id
  function avatarOf(name, id) {
    const m = /^\\([a-zA-Z]+)/.exec(name || '');
    if (m && SET.has(m[1])) return m[1];
    return SYMBOLS[fnv(String(id || name || '')) % SYMBOLS.length];
  }
  /* Unique display names inside one room. peers: [{pid, j, name}]. Earlier joiners (by join time, then pid) keep
   * their names; a later guest name that collides gets another suffix, chosen from a hash of its pid so every client
   * picks the same one: first among the 100 two-digit suffixes, then three-digit ones. A colliding custom name gets
   * "·2", "·3", … Returns Map pid -> display name. */
  function resolve(peers) {
    const out = new Map(), taken = new Set();
    const order = peers.slice().sort((a, b) => (a.j - b.j) || String(a.pid).localeCompare(String(b.pid)));
    for (const p of order) {
      let n = clean(p.name) || 'player';
      if (taken.has(n.toLowerCase())) {
        const m = GUEST.exec(n);
        if (m && SET.has(m[1])) {
          let found = null; const h = fnv(String(p.pid));
          for (let k = 0; k < 100 && !found; k++) { const c = '\\' + m[1] + pad((h + k * 37) % 100, 2); if (!taken.has(c.toLowerCase())) found = c }
          for (let k = 0; k < 1000 && !found; k++) { const c = '\\' + m[1] + pad((h + k * 37) % 1000, 3); if (!taken.has(c.toLowerCase())) found = c }
          n = found || n + '·' + (h % 1000);
        } else {
          let k = 2; while (taken.has((n + '·' + k).toLowerCase())) k++; n = n + '·' + k;
        }
      }
      taken.add(n.toLowerCase()); out.set(p.pid, n);
    }
    return out;
  }
  const api = {SYMBOLS, guestName, isGuest, clean, avatarOf, resolve, fnv, MAXLEN};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Ident = api;
})(typeof self !== 'undefined' ? self : this);
