/* Service worker de la Boîte à idées :
   1. reçoit ce que tu partages depuis une autre appli (bouton Partager) et le met de côté,
   2. garde une copie de l'appli pour qu'elle s'ouvre même avec un réseau faible. */
const VERSION = "bai-v8";
const SHELL = ["./", "index.html", "styles.css", "app.js", "afaire.js", "config.js", "vendor/supabase-2.119.1.js",
  "manifest.webmanifest", "icons/icone-192.png", "icons/icone-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("bai-partages", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("attente", { autoIncrement: true });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function garder(item) {
  const db = await idb();
  await new Promise((res, rej) => {
    const tx = db.transaction("attente", "readwrite");
    tx.objectStore("attente").add(item);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
  db.close();
}

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method === "POST" && url.origin === location.origin && url.pathname.endsWith("/partage")) {
    e.respondWith((async () => {
      try {
        const f = await e.request.formData();
        const photos = f.getAll("photos").filter(x => x && typeof x === "object" && x.size > 0);
        await garder({
          title: String(f.get("title") || ""), text: String(f.get("text") || ""), url: String(f.get("url") || ""),
          photos: photos.map(p => ({ blob: p, type: p.type || "image/jpeg", name: p.name || "" })), quand: Date.now()
        });
      } catch (err) { /* on ouvre quand même l'appli */ }
      return Response.redirect(new URL("./?partage=1", self.registration.scope).href, 303);
    })());
    return;
  }
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // Réseau d'abord (pour avoir toujours la dernière version), copie de secours sinon.
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("./"))));
});
