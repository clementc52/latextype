/* Standalone room service (relay-1). Outside Claude there is no platform "room" capability, so the static build
 * provides the same API shape on top of a public MQTT-over-WebSocket broker. Rooms are presence-only, exactly like the
 * platform API the game was written for: every page publishes one presence object per room, and every page sees the
 * latest presence of every other page.
 *
 *   topic   latextype/r1/<room name>    one topic per named room (the room browser uses '__base__')
 *   message {t:'p', peer, presence}     a page's whole presence (sent on change and every HEARTBEAT ms)
 *           {t:'hi', peer}              a page joined: everyone republishes at once so it sees them quickly
 *           {t:'bye', peer}             a page left
 *   expiry  a peer not heard from for EXPIRE ms is dropped
 *
 * Brokers are public and unauthenticated: anyone can read or write these topics. Nothing private is sent (guest
 * names, avatars, room settings, match progress), and results stay labelled unofficial. Ratings and history are
 * kept in this browser (localStorage), with the same document API the game uses inside Claude.
 * Relays are tried in order; window.LTX_RELAYS overrides the list (tests use a local broker). */
(function(){
  if (window.claude) return;
  const RELAYS = window.LTX_RELAYS || ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
  const PFX = 'latextype/r1/', HEARTBEAT = 4000, EXPIRE = 12000, VERSION = 'relay-1';
  const peerId = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  let client = null, connecting = null;
  const handlers = new Map();   // topic -> message handler
  function connect(){
    if (connecting) return connecting;
    connecting = (async () => {
      for (const url of RELAYS){
        const c = await new Promise(res => {
          let done = false; const cl = mqtt.connect(url, {clientId: 'ltx_' + peerId + '_' + Math.random().toString(36).slice(2, 6), clean: true, connectTimeout: 6000, reconnectPeriod: 2000, keepalive: 30});
          const fin = v => { if (!done){ done = true; res(v) } };
          cl.once('connect', () => fin(cl));
          setTimeout(() => { if (!done){ cl.end(true); fin(null) } }, 7000);
        });
        if (c){
          c.on('message', (topic, buf) => { const h = handlers.get(topic); if (!h) return; let m; try { m = JSON.parse(buf.toString()) } catch { return } if (m && m.peer !== peerId) h(m) });
          c.on('connect', () => { for (const t of handlers.keys()) c.subscribe(t) });   // after a reconnect
          window.__ltxRelay = {url, VERSION}; return c;
        }
      }
      connecting = null; return null;
    })();
    return connecting;
  }
  function NamedRoom(name, cl){
    const topic = PFX + name; let mine = {}; const peers = new Map(), subs = new Set(); let left = false;
    const snapshot = () => Object.freeze([...peers.values()]);
    const emit = (joined = [], gone = []) => { const ps = snapshot(); for (const f of subs) try { f({peers: ps, joined, left: gone, updated: []}) } catch (e) { console.error(e) } };
    const self = () => ({peer: peerId, by: null, isMe: true, sameTab: true, kind: 'viewer', guest: false, presence: Object.freeze({...mine}), updatedAt: Date.now()});
    const send = m => { if (!left && cl.connected) cl.publish(topic, JSON.stringify({...m, peer: peerId}), {qos: 0}) };
    peers.set(peerId, self());
    handlers.set(topic, m => {
      if (left) return;
      if (m.t === 'p' && m.presence && typeof m.presence === 'object'){
        const isNew = !peers.has(m.peer);
        const p = {peer: m.peer, by: null, isMe: false, sameTab: false, kind: 'viewer', guest: false, presence: Object.freeze(m.presence), updatedAt: Date.now()};
        peers.set(m.peer, p); emit(isNew ? [p] : []);
      } else if (m.t === 'hi') send({t: 'p', presence: mine});
      else if (m.t === 'bye' && peers.has(m.peer)){ const p = peers.get(m.peer); peers.delete(m.peer); emit([], [p]) }
    });
    cl.subscribe(topic);
    const beat = setInterval(() => {
      send({t: 'p', presence: mine}); const now = Date.now(), gone = [];
      for (const [k, p] of peers) if (k !== peerId && now - p.updatedAt > EXPIRE){ peers.delete(k); gone.push(p) }
      if (gone.length) emit([], gone);
    }, HEARTBEAT);
    const bye = () => send({t: 'bye'});
    addEventListener('pagehide', bye);
    send({t: 'hi'});
    return {name,
      presence: async patch => { mine = {...mine, ...patch}; peers.set(peerId, self()); send({t: 'p', presence: mine}); emit() },
      peers: snapshot,
      onPeers: f => { subs.add(f); setTimeout(() => f({peers: snapshot(), joined: snapshot(), left: [], updated: []})); return () => subs.delete(f) },
      emit: async () => {}, on: () => () => {}, connected: () => cl.connected, onConnection: () => () => {},
      leave: async () => { bye(); left = true; clearInterval(beat); removeEventListener('pagehide', bye); handlers.delete(topic); cl.unsubscribe(topic) }};
  }
  let base = null;
  const api = cl => ({join: async name => { const r = NamedRoom(name, cl); await r.presence({}); return r },
    presence: p => (base || (base = NamedRoom('__base__', cl))).presence(p),
    onPeers: f => (base || (base = NamedRoom('__base__', cl))).onPeers(f),
    peers: () => (base || (base = NamedRoom('__base__', cl))).peers()});
  // documents in this browser (ratings, rated attempts, reports): same API as the platform database, own data only
  const DB = 'ltx-db/';
  const snap = (id, d) => ({id, exists: !!d, data: () => d ? Object.freeze({...d}) : undefined, metadata: {fromCache: false, hasPendingWrites: false}});
  const docRef = path => ({path, id: path.split('/').pop(),
    get: async () => { const v = localStorage.getItem(DB + path); return snap(path.split('/').pop(), v ? JSON.parse(v) : undefined) },
    set: async d => { localStorage.setItem(DB + path, JSON.stringify(d)) }, delete: async () => { localStorage.removeItem(DB + path) }});
  const all = () => { const o = {}; for (let i = 0; i < localStorage.length; i++){ const k = localStorage.key(i); if (k.startsWith(DB)) try { o[k.slice(DB.length)] = JSON.parse(localStorage.getItem(k)) } catch {} } return o };
  const query = (col, ord, lim) => ({orderBy: (f, dir) => query(col, [f, dir], lim), limit: n => query(col, ord, n),
    get: async () => { let rows = Object.entries(all()).filter(([k]) => k.startsWith(col + '/') && k.split('/').length === col.split('/').length + 1).map(([k, d]) => snap(k.split('/').pop(), d));
      if (ord) rows.sort((a, b) => (ord[1] === 'desc' ? -1 : 1) * (a.data()[ord[0]] - b.data()[ord[0]])); if (lim) rows = rows.slice(0, lim); return {docs: rows, size: rows.length, empty: !rows.length} }});
  const db = {doc: docRef, collection: col => ({...query(col), doc: id => docRef(col + '/' + id)})};
  const ids = window.LTX_UID_PER_TAB ? sessionStorage : localStorage;   // tests run several players in one browser profile
  let uid = null; try { uid = ids.getItem('ltx-uid') } catch {}   // storage can be refused (private modes): a per-page id then
  if (!uid){ uid = 'b' + Math.random().toString(36).slice(2, 12); try { ids.setItem('ltx-uid', uid) } catch {} }
  window.__ltxDb = {all, clear: () => { for (const k of Object.keys(localStorage)) if (k.startsWith(DB)) localStorage.removeItem(k) }};
  const user = {id: async () => uid, profiles: async ids => Object.fromEntries(ids.map(i => [i, {}]))};
  window.LTX_RELAY = VERSION;
  window.claude = {standalone: true, use: async n => n === 'room' ? (window.mqtt ? (await connect().then(c => c ? api(c) : null)) : null) : n === 'db' ? db : n === 'user' ? user : null};
})();
