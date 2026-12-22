const CACHE = "ttt-offline-v26";
const ASSETS = [
  "/html/profile.html",
  "/html/index.html",
  "/css/style.css",
  "/css/profile.css",
  "/css/adaptive.css",
  "/css/ui.css",
  "/js/profile.js",
  "/js/pager.js",
  "/js/realtime.js",
  "/js/presence.js",
  "/js/connectivity.js",
  "/js/offline.js",
  "/js/install-offline.js",
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png",
];
let repair;
async function readyCache() {
  const c = await caches.open(CACHE);
  return (await Promise.all(ASSETS.map((p) => c.match(p)))).every(Boolean);
}
async function ensure() {
  if (repair) return repair;
  repair = (async () => {
    const c = await caches.open(CACHE);
    const missing = [];
    for (const p of ASSETS) if (!(await c.match(p))) missing.push(p);
    if (missing.length)
      await c.addAll(missing.map((p) => new Request(p, { cache: "reload" })));
    return await readyCache();
  })();
  try {
    return await repair;
  } finally {
    repair = null;
  }
}
self.addEventListener("install", (e) =>
  e.waitUntil(ensure().then(() => self.skipWaiting())),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      if (await readyCache())
        for (const k of await caches.keys())
          if (k.startsWith("ttt-offline-") && k !== CACHE)
            await caches.delete(k);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("message", (e) => {
  if (e.data?.type !== "OFFLINE_CHECK") return;
  e.waitUntil(
    (async () => {
      try {
        const ready = await ensure();
        e.ports[0]?.postMessage({ ready, version: CACHE });
      } catch (err) {
        e.ports[0]?.postMessage({ ready: false, error: String(err) });
      }
    })(),
  );
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  const p = u.pathname;
  const shell = ["/", "/profile", "/html/profile.html"].includes(p)
    ? "/html/profile.html"
    : ["/game", "/html/index.html"].includes(p)
      ? "/html/index.html"
      : null;
  if (e.request.mode === "navigate" && shell) {
    e.respondWith(
      (async () => {
        const c = await caches.open(CACHE);
        try {
          const r = await fetch(shell, { cache: "no-cache" });
          if (r.ok) {
            await c.put(shell, r.clone());
            return r;
          }
        } catch {}
        const saved = await c.match(shell);
        if (saved) return saved;
        return new Response("Первый запуск требует подключения к серверу.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      })(),
    );
    return;
  }
  if (ASSETS.includes(p)) {
    e.respondWith(
      (async () => {
        const c = await caches.open(CACHE);
        try {
          const r = await fetch(e.request, { cache: "no-cache" });
          if (r.ok) {
            await c.put(p, r.clone());
            return r;
          }
        } catch {}
        return (await c.match(p)) || new Response("Ресурс недоступен", { status: 503 });
      })(),
    );
    return;
  }
  if (e.request.mode === "navigate") {
    e.respondWith(
      fetch(e.request).catch(async () => {
        const c = await caches.open(CACHE);
        return (
          (await c.match("/html/profile.html")) ||
          new Response("Нет подключения", { status: 503 })
        );
      }),
    );
  }
});
