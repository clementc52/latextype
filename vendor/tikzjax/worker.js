/* Sandbox for the TikZ engine (run-tex.js, see NOTICE.md). Learner source is untrusted TeX: it can ask TeX to open
 * any file name (\input, \openin, \includegraphics …). run-tex.js resolves an unknown file by fetching
 * tex_files/<name>.gz and then <name> itself as a URL; here fetch only reaches this folder's engine files, with no
 * credentials, so learner source cannot make network requests, read other paths of the site or reach cookies and
 * tokens (a dedicated worker has no access to the page's storage anyway). TeX's own \write18 does nothing in this
 * engine (there is no shell). Runaway TeX is stopped by the page: it terminates this worker (learn/render.js). */
'use strict';
const ROOT = new URL('./', self.location.href).href;
const OK = /^(tex\.wasm\.gz|core\.dump\.gz|tex_files\/[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.gz)$/;
const realFetch = self.fetch.bind(self);
let blocked = 0;
self.fetch = (u) => {
  let url = null; try { url = new URL(String(u), ROOT) } catch {}
  const rel = url && url.origin === new URL(ROOT).origin && url.href.startsWith(ROOT) && !url.search && !url.hash ? url.href.slice(ROOT.length) : null;
  if (rel === null || !OK.test(rel)){ blocked++; self.postMessage({blocked: String(u).slice(0, 120)}); return Promise.reject(new Error('blocked')) }
  return realFetch(url.href, {credentials: 'omit', redirect: 'error'});
};
importScripts('run-tex.js');
for (const k of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'indexedDB', 'caches', 'importScripts', 'Worker', 'SharedWorker', 'BroadcastChannel']){
  try { Object.defineProperty(self, k, {value: undefined, configurable: false, writable: false}) } catch {}
}
