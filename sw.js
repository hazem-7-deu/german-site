var CACHE = 'gx-audio-v2';
var HTML_TIMEOUT = 4000;

self.addEventListener('install', function () { self.skipWaiting(); });

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
      .then(function () {
        // Nudge any open page onto the new build, so a visitor who kept the old
        // page open does not have to reload by hand. Best effort: not every
        // browser lets a worker navigate its clients.
        return self.clients.matchAll({ type: 'window' }).then(function (list) {
          list.forEach(function (c) {
            try { c.navigate(c.url); } catch (e) {}
          });
        });
      })
  );
});

function fromNetwork(req, cache) {
  return new Promise(function (resolve, reject) {
    var done = false;
    var timer = setTimeout(function () {
      if (!done) { done = true; reject(new Error('timeout')); }
    }, HTML_TIMEOUT);
    fetch(req, { cache: 'no-store' }).then(function (r) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (r && r.ok && r.status === 200) { try { cache.put(req, r.clone()); } catch (err) {} }
      resolve(r);
    }).catch(function (err) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(err);
    });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var u = new URL(req.url);
  if (u.origin !== location.origin) return;

  var accept = req.headers.get('accept') || '';
  var isHTML = req.mode === 'navigate' || accept.indexOf('text/html') >= 0;

  if (isHTML) {
    // Always try the network first, so a returning visitor gets the new page
    // without a hard refresh; fall back to the stored copy when offline.
    e.respondWith(
      caches.open(CACHE).then(function (cache) {
        return fromNetwork(req, cache).catch(function () {
          return cache.match(req, { ignoreSearch: true }).then(function (hit) {
            if (hit) return hit;
            return fetch(req);
          });
        });
      })
    );
    return;
  }

  if (u.pathname.indexOf('/a/') < 0) return;

  // A range request is a seek. Serving it from a cached full body makes the
  // player jump back to the start, so let the network answer those.
  if (req.headers.get('range')) return;

  e.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (r) {
          if (r && r.ok && r.status === 200) { try { cache.put(req, r.clone()); } catch (err) {} }
          return r;
        });
      });
    })
  );
});
