/*
 * FINEX Trader service worker — mobile companion (read-only) mode.
 *
 * Policy (real-money safety first):
 *  - NEVER cache or replay non-GET requests (orders, PIN, kill switch, settings).
 *  - /api/* GET: network-first with a short-lived cache fallback so positions,
 *    account status and prices stay viewable when connectivity drops; the UI
 *    already marks stale data via react-query. POST/PUT/DELETE go straight to
 *    the network and fail offline (fail-safe, not fail-open).
 *  - Static assets (/_next/static, /icons, /logo.svg): cache-first (immutable).
 *  - Navigations: network-first; fall back to the cached app shell.
 */

const VERSION = "finex-v1";
const SHELL_CACHE = `${VERSION}-shell`;
const STATIC_CACHE = `${VERSION}-static`;
const API_CACHE = `${VERSION}-api`;
const API_TTL_MS = 15_000; // api data older than 15s is dropped

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((c) => c.addAll(["/manifest.json", "/logo.svg", "/icons/icon-192.png"]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

function isStatic(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/logo.svg" ||
    url.pathname === "/robots.txt"
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Only same-origin.
  if (url.origin !== self.location.origin) return;

  // Trading actions & mutations: always live network, never cached/replayed.
  if (req.method !== "GET") return;

  // Skip the websocket upgrade route.
  if (url.pathname.startsWith("/api/ws")) return;

  // Static assets: cache-first.
  if (isStatic(url)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          if (res.ok) cache.put(req, res.clone());
          return res;
        } catch {
          return hit || Response.error();
        }
      })
    );
    return;
  }

  // API GETs: network-first with TTL cache fallback (read-only monitoring).
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(API_CACHE);
        try {
          const res = await fetch(req);
          if (res.ok) {
            cache.put(req, res.clone());
            cache.put(`${req.url}::ts`, new Response(String(Date.now())));
          }
          return res;
        } catch {
          const hit = await cache.match(req);
          const meta = await cache.match(`${req.url}::ts`);
          const ts = meta ? Number((await meta.text()) || 0) : 0;
          if (hit && ts && Date.now() - ts <= API_TTL_MS * 20) {
            // Stale data is acceptable for read-only monitoring, but not
            // infinitely stale (hard cap = 20 x TTL = 5 minutes).
            return new Response(hit.body, {
              status: 200,
              statusText: "OK (cached, possibly stale)",
              headers: { ...hit.headers, "sw-stale": "1" },
            });
          }
          return new Response(
            JSON.stringify({ error: "offline", message: "No connection — read-only cached data unavailable." }),
            { status: 503, headers: { "Content-Type": "application/json" } }
          );
        }
      })()
    );
    return;
  }

  // Navigations & everything else: network-first, fall back to shell.
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          return res;
        } catch {
          const shell = await caches.open(SHELL_CACHE);
          const hit = (await shell.match("/")) || (await caches.match("/"));
          return hit || Response.error();
        }
      })()
    );
  }
});
