/* ============================================================================
   YEN NEETHI 2K2VI — service worker
   ----------------------------------------------------------------------------
   The game pulls ~30 JS modules, ~20 GLB models, PBR textures, HDRIs and web
   fonts on every cold load. None of it changes between visits unless the cache
   query string changes, so a service worker turns a multi-megabyte cold start
   into a near-instant one.

   Strategy, deliberately conservative because a bad service worker can pin a
   broken build on every visitor:

     HTML            network-first, cache fallback. A new deploy is picked up on
                     the next load; offline still works from the last good copy.
     JS/CSS/GLB/etc  cache-first. Safe because every asset URL carries a manual
                     ?v=NNx cache-buster, so a changed file is a changed URL.
     Everything else network-only (backend API, analytics, cross-origin).

   Bump CACHE_VERSION on any deploy that changes the strategy itself. Asset
   changes do NOT need a bump — the ?v= query string already handles them.
   ========================================================================== */

var CACHE_VERSION = 'yn-v1';
var HTML_CACHE = CACHE_VERSION + '-html';
var ASSET_CACHE = CACHE_VERSION + '-assets';

/* Only these extensions are cached. Anything else is left to the network so the
   backend API and any third-party requests are never served stale. */
var ASSET_RE = /\.(?:js|css|glb|gltf|bin|jpg|jpeg|png|webp|hdr|woff2?|otf|ttf|mp3|svg|json)(?:\?|$)/i;

self.addEventListener('install', function (e) {
  // Take over as soon as possible; there is no precache list to populate.
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil((async function () {
    // Drop caches from older versions so a version bump actually frees space.
    var keys = await caches.keys();
    await Promise.all(keys.map(function (k) {
      if (k !== HTML_CACHE && k !== ASSET_CACHE) return caches.delete(k);
    }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;   // never touch cross-origin

  var isHTML = req.mode === 'navigate' ||
               (req.headers.get('accept') || '').indexOf('text/html') !== -1;

  if (isHTML) {
    e.respondWith((async function () {
      try {
        var fresh = await fetch(req);
        var c = await caches.open(HTML_CACHE);
        c.put(req, fresh.clone());
        return fresh;
      } catch (err) {
        var cached = await caches.match(req);
        if (cached) return cached;
        throw err;
      }
    })());
    return;
  }

  if (!ASSET_RE.test(url.pathname)) return;

  e.respondWith((async function () {
    var cached = await caches.match(req);
    if (cached) return cached;
    try {
      var res = await fetch(req);
      // Only cache successful, same-origin, non-opaque responses.
      if (res && res.status === 200 && res.type === 'basic') {
        var c = await caches.open(ASSET_CACHE);
        c.put(req, res.clone());
      }
      return res;
    } catch (err) {
      var fallback = await caches.match(req);
      if (fallback) return fallback;
      throw err;
    }
  })());
});
