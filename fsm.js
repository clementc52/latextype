/* \LaTeX\text{type} game-state controller.
 * One explicit finite-state machine owns the game lifecycle. Every gameplay action is an event dispatched here;
 * an event that the transition table does not allow from the current state is refused (returns false) and changes
 * nothing. Each run gets an immutable runId, each issued expression an immutable attemptId, and each multiplayer
 * match an immutable matchId (set by the room host and passed in).
 *
 * Scoped resources: timers and listeners are registered against a scope ('state', 'attempt' or 'run'). Leaving the
 * scope cancels them, and a callback re-checks that its run and attempt are still current before it runs, so a
 * late or stale callback can never touch a later run.
 */
(function (root) {
  'use strict';
  const STATES = ['MENU', 'CONFIGURATION', 'ROOM_BROWSER', 'ROOM_LOBBY', 'READY', 'COUNTDOWN', 'ACTIVE', 'VALIDATING',
    'TRANSITIONING', 'DISCONNECTED', 'RECONNECTING', 'COMPLETED', 'ABANDONED', 'FORFEITED', 'RESULTS', 'REMATCH'];
  // from -> event -> to. Anything not listed is refused.
  const TABLE = {
    MENU:          {configure: 'CONFIGURATION', browse: 'ROOM_BROWSER', play: 'TRANSITIONING', reconnect: 'RECONNECTING'},
    CONFIGURATION: {configure: 'CONFIGURATION', start: 'COUNTDOWN', play: 'TRANSITIONING', browse: 'ROOM_BROWSER', reconnect: 'RECONNECTING'},
    ROOM_BROWSER:  {browse: 'ROOM_BROWSER', join: 'ROOM_LOBBY', configure: 'CONFIGURATION', play: 'TRANSITIONING', reconnect: 'RECONNECTING'},
    ROOM_LOBBY:    {ready: 'READY', unready: 'ROOM_LOBBY', invalidate: 'ROOM_LOBBY', countdown: 'COUNTDOWN', leave: 'ROOM_BROWSER', lobby: 'ROOM_LOBBY', join: 'ROOM_LOBBY',
                    disconnect: 'DISCONNECTED', configure: 'CONFIGURATION', play: 'TRANSITIONING', browse: 'ROOM_BROWSER'},
    READY:         {unready: 'ROOM_LOBBY', invalidate: 'ROOM_LOBBY', countdown: 'COUNTDOWN', leave: 'ROOM_BROWSER', lobby: 'ROOM_LOBBY', disconnect: 'DISCONNECTED',
                    configure: 'CONFIGURATION', play: 'TRANSITIONING', browse: 'ROOM_BROWSER'},
    COUNTDOWN:     {go: 'TRANSITIONING', abandon: 'ABANDONED', disconnect: 'DISCONNECTED', concede: 'FORFEITED', complete: 'COMPLETED'},
    // switch (v9 contest): leave the current problem unsolved, keeping its draft, and present another one
    ACTIVE:        {submit: 'VALIDATING', skip: 'VALIDATING', timeout: 'VALIDATING', complete: 'COMPLETED', abandon: 'ABANDONED',
                    concede: 'FORFEITED', disconnect: 'DISCONNECTED', restart: 'TRANSITIONING', switch: 'TRANSITIONING'},
    VALIDATING:    {accept: 'TRANSITIONING', complete: 'COMPLETED', abandon: 'ABANDONED', concede: 'FORFEITED', disconnect: 'DISCONNECTED'},
    TRANSITIONING: {present: 'ACTIVE', complete: 'COMPLETED', abandon: 'ABANDONED', concede: 'FORFEITED', disconnect: 'DISCONNECTED', restart: 'TRANSITIONING'},
    DISCONNECTED:  {reconnect: 'RECONNECTING', expire: 'FORFEITED', leave: 'ROOM_BROWSER', abandon: 'ABANDONED', complete: 'COMPLETED'},
    RECONNECTING:  {resume: 'TRANSITIONING', lobby: 'ROOM_LOBBY', join: 'RECONNECTING', fail: 'DISCONNECTED', results: 'RESULTS', expire: 'FORFEITED',
                    browse: 'ROOM_BROWSER', leave: 'ROOM_BROWSER', configure: 'CONFIGURATION', play: 'TRANSITIONING'},
    COMPLETED:     {results: 'RESULTS'},
    ABANDONED:     {results: 'RESULTS', configure: 'CONFIGURATION', browse: 'ROOM_BROWSER', play: 'TRANSITIONING', lobby: 'ROOM_LOBBY', start: 'COUNTDOWN',
                    leave: 'ROOM_BROWSER', countdown: 'COUNTDOWN', join: 'ROOM_LOBBY'},
    FORFEITED:     {results: 'RESULTS', lobby: 'ROOM_LOBBY', browse: 'ROOM_BROWSER', leave: 'ROOM_BROWSER'},
    RESULTS:       {rematch: 'REMATCH', start: 'COUNTDOWN', play: 'TRANSITIONING', configure: 'CONFIGURATION', browse: 'ROOM_BROWSER', lobby: 'ROOM_LOBBY',
                    countdown: 'COUNTDOWN', leave: 'ROOM_BROWSER', join: 'ROOM_LOBBY'},
    REMATCH:       {lobby: 'ROOM_LOBBY', countdown: 'COUNTDOWN', leave: 'ROOM_BROWSER'}
  };
  // states in which a run exists (settings frozen for competitive runs)
  const IN_RUN = new Set(['COUNTDOWN', 'ACTIVE', 'VALIDATING', 'TRANSITIONING', 'DISCONNECTED', 'RECONNECTING']);
  // events that start a new run (a fresh runId) when they lead into a run state from outside one
  const RUN_START = new Set(['start', 'play', 'countdown', 'restart', 'resume']);
  const uid = () => (root.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);

  function create(opts = {}) {
    const listeners = new Set(), scopes = {state: new Set(), attempt: new Set(), run: new Set()};
    const log = [];
    const ctl = {
      state: opts.initial || 'MENU', run: null, attempt: null, seq: 0,
      guards: {},          // event -> (ctx, ctl) => true | 'reason'
      inRun: () => IN_RUN.has(ctl.state),
      can(ev) { return !!(TABLE[ctl.state] && TABLE[ctl.state][ev]) },
      dispatch(ev, ctx = {}) {
        const to = TABLE[ctl.state] && TABLE[ctl.state][ev];
        if (!to) { log.push({t: Date.now(), ev, from: ctl.state, refused: 'not allowed'}); if (log.length > 300) log.shift(); return false }
        const g = ctl.guards[ev]; const gr = g ? g(ctx, ctl) : true;
        if (gr !== true) { log.push({t: Date.now(), ev, from: ctl.state, refused: gr || 'guard'}); if (log.length > 300) log.shift(); return false }
        const from = ctl.state;
        // leaving: the state scope always ends; leaving a run ends the attempt and run scopes
        end('state');
        const startsRun = RUN_START.has(ev) && IN_RUN.has(to) && (!IN_RUN.has(from) || ev === 'restart' || ev === 'resume');
        if (startsRun || (!IN_RUN.has(to) && ctl.run && !['COMPLETED', 'ABANDONED', 'FORFEITED', 'RESULTS', 'DISCONNECTED'].includes(to))) {
          end('attempt'); end('run');
        }
        if (['COMPLETED', 'ABANDONED', 'FORFEITED'].includes(to)) { end('attempt'); end('run'); }
        if (startsRun) {
          const frozen = ctx.frozen ? Object.freeze({...ctx.frozen}) : null;
          ctl.run = Object.freeze({id: uid(), kind: ctx.kind || 'solo', matchId: ctx.matchId || null, frozen, at: Date.now()});
          ctl.attempt = null;
        }
        if (ev === 'present') { end('attempt'); ctl.attempt = Object.freeze({id: uid(), n: (ctl.attempt ? ctl.attempt.n + 1 : 0), at: Date.now()}) }
        ctl.state = to; ctl.seq++;
        log.push({t: Date.now(), ev, from, to, run: ctl.run && ctl.run.id}); if (log.length > 300) log.shift();
        for (const f of listeners) { try { f({ev, from, to, ctx, run: ctl.run, attempt: ctl.attempt}) } catch (e) { console.error(e) } }
        return true;
      },
      // a token that says "this run / attempt is still the one I belong to"
      token(scope = 'attempt') { return {run: ctl.run && ctl.run.id, attempt: scope === 'attempt' ? ctl.attempt && ctl.attempt.id : undefined} },
      valid(tok) {
        if (!tok) return false;
        if ((ctl.run && ctl.run.id) !== tok.run) return false;
        if (tok.attempt !== undefined && (ctl.attempt && ctl.attempt.id) !== tok.attempt) return false;
        return true;
      },
      // timers bound to a scope; the callback runs only if its run/attempt is still current
      after(ms, fn, scope = 'attempt') {
        const tok = ctl.token(scope === 'state' ? 'attempt' : scope), stateSeq = ctl.seq;
        const h = setTimeout(() => { scopes[scope].delete(cancel); if (!ctl.valid(tok)) return; if (scope === 'state' && ctl.seq !== stateSeq) return; fn() }, ms);
        const cancel = () => clearTimeout(h); scopes[scope].add(cancel); return cancel;
      },
      every(ms, fn, scope = 'run') {
        const tok = ctl.token(scope === 'run' ? 'run' : 'attempt');
        const h = setInterval(() => { if (!ctl.valid(tok)) { clearInterval(h); return } fn() }, ms);
        const cancel = () => clearInterval(h); scopes[scope].add(cancel); return cancel;
      },
      own(cancel, scope = 'state') { scopes[scope].add(cancel); return cancel },
      // wrap an async continuation so it is dropped if the run or attempt changed meanwhile
      bind(fn, scope = 'attempt') { const tok = ctl.token(scope); return (...a) => ctl.valid(tok) ? fn(...a) : undefined },
      on(f) { listeners.add(f); return () => listeners.delete(f) },
      log: () => log.slice(),
      TABLE, STATES, IN_RUN
    };
    function end(scope) { for (const c of scopes[scope]) { try { c() } catch {} } scopes[scope].clear() }
    ctl.endScope = end;
    return ctl;
  }
  const api = {create, TABLE, STATES, IN_RUN};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GameFSM = api;
})(typeof self !== 'undefined' ? self : this);
