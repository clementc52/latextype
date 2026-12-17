/* \LaTeX\text{type} clocks.
 * All elapsed time comes from one monotonic source, Clock.now() (milliseconds, performance.now() based). Browsers can
 * stop performance.now() while a device sleeps; Clock compares it with wall time on every check and adds any gap
 * larger than a second, so competitive clocks keep running through sleep, like the wall clock would.
 * Nothing counts down by decrementing: every displayed or enforced time is derived from a deadline.
 *
 * Deadline rule (deterministic): an answer is accepted when the input event that completed it happened at or before
 * the deadline (inputAt <= at). The visual countdown reads the same deadline, so it shows 0.0 exactly when acceptance
 * ends. A check that runs late (a throttled background tab) still judges by the recorded input time.
 */
(function (root) {
  'use strict';
  const perf = () => (root.performance ? performance.now() : Date.now());
  let skew = 0, lastP = perf(), lastW = Date.now();
  function sync() {
    const p = perf(), w = Date.now(), gap = (w - lastW) - (p - lastP);
    if (gap > 1000) skew += gap;                 // the monotonic clock stood still (sleep): catch up with wall time
    lastP = p; lastW = w;
  }
  const Clock = {
    now() { sync(); return perf() + skew },
    sync,
    get skew() { return skew },
    // a deadline is {at, len}: at = Clock time when acceptance ends
    deadline(len, from) { const s = from ?? Clock.now(); return {start: s, at: s + len, len} },
    left(d, t) { return d ? Math.max(0, d.at - (t ?? Clock.now())) : Infinity },
    accepts(d, inputAt) { return !d || inputAt <= d.at },
    expired(d, t) { return !!d && (t ?? Clock.now()) > d.at },
    // test hook: simulate a sleep of ms milliseconds during which perf did not advance
    _simulateSleep(ms) { lastW -= ms }
  };
  if (root.document) {
    root.document.addEventListener('visibilitychange', sync);
    root.addEventListener && root.addEventListener('focus', sync);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = Clock; else root.Clock = Clock;
})(typeof self !== 'undefined' ? self : this);
