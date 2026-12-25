/* Service worker — kvůli tomu, aby se FlowMap dal přidat na plochu telefonu
 * a aby se poslední „Můj den" dal přečíst i bez signálu.
 *
 * ZÁMĚRNĚ MINIMÁLNÍ. Tři pravidla a nic víc:
 *   1) hashované soubory z /assets/ = cache-first (jméno nese hash, nikdy se nemění),
 *   2) navigace a index.html = network-first, cache jen jako záchrana offline
 *      (jinak by po nasazení lidem zůstala stará appka — server proto index
 *      taky zakazuje cachovat, viz pb_hooks/main.pb.js),
 *   3) GET /api/kb/my-day = network-first s uloženou poslední odpovědí,
 *      takže offline vidím poslední stav místo prázdné obrazovky.
 *
 * ZÁPIS OFFLINE SE NEŘEŠÍ. Fronta změn a řešení konfliktů je přesně ten druh
 * složitosti, kvůli které nástroje ztloustnou — a lite režim je o opaku.
 * Bez signálu se akce prostě nepovede a uživatel to pozná hned.
 */
// ⚠️ Zvednout při KAŽDÉ výměně souboru, který se cachuje jménem bez hashe —
// tedy /icon-*.png a manifest. Aktivace maže všechny cache s jinou verzí,
// takže bez zvednutí by lidem s nainstalovanou PWA zůstala stará ikona napořád
// (pravidlo /icon-* je cache-first). v2 = nasazení značky killBottleneck 2026-08-04; v3 = manifest start_url "/"
// (ikona na ploše otevře zobrazení účtu, 2026-12-24).
const VERSION = 'v3';
const SHELL = `kb-shell-${VERSION}`;
const DATA = `kb-data-${VERSION}`;

self.addEventListener('install', (e) => {
  self.skipWaiting(); // nová verze nesmí čekat na zavření všech karet
  // Writes bypass the worker entirely (static routing, Chromium 123+). Without it Chrome hands even a POST to the fetch
  // event below first, and a keepalive request sent while the page goes away — the delayed delete in Everyday
  // (base/pendingRemoval.js) sends it in pagehide — was dropped on a reload or another address: it never left the
  // browser (25 Dec 2026). Not in waitUntil: a refused route must not fail the install and keep the old worker.
  if (e.addRoutes) {
    try {
      Promise.resolve(e.addRoutes(['POST', 'PUT', 'PATCH', 'DELETE'].map((m) => ({ condition: { requestMethod: m }, source: 'network' }))))
        .catch((err) => console.warn('sw: addRoutes', err));
    } catch (err) { console.warn('sw: addRoutes', err); }
  }
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/manifest.webmanifest'])).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isHtml = (res) => /text\/html/i.test(res.headers.get('content-type') || '');

let outdated = false; // the server no longer has a file of the saved page: that page is older than the server
let hanging = false; // the last page went out from the saved copy, because the network had not answered

const cacheFirst = async (req) => {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  // a file the server no longer has comes back as the home page with 200: kept under the name of a piece of code, it
  // would break that part of the app in this browser for good
  if (isHtml(res)) outdated = true;
  else if (res.ok) (await caches.open(SHELL)).put(req, res.clone());
  return res;
};

// Every release brings files with new names and nothing else takes the old ones away. Once too many lie here, the
// server's list of its own files (vite.config.js) says which ones still count — not what the page asked for: Chrome
// takes files out of its memory without telling the worker. Of the others the newest stay, for a tab left open on the
// release before. Only after a page came from the server; without the list nothing is deleted.
const dropOldFiles = async (cache) => {
  const files = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith('/assets/')); // in the order they came
  if (files.length <= 500) return;
  const current = new Set((await (await fetch('/files.json', { cache: 'no-store' })).json()).map((f) => `/${f}`));
  const old = files.filter((r) => !current.has(new URL(r.url).pathname));
  await Promise.all(old.slice(0, -150).map((r) => cache.delete(r)));
};

// A network that hangs (a weak signal, a stuck server) is not an error and nothing fails for minutes: after `limit` ms
// the saved copy goes out, when there is one. No limit = only an error brings the saved copy. An answer that comes after
// the limit is not kept — a page of a newer release would lie here without its files, and My day could belong to
// a person who has signed out in the meantime.
const networkFirst = async (req, limit, cacheName, key, page) => {
  let gaveUp = false;
  const answer = fetch(req).then(async (res) => {
    // page: the offline shell under '/' must only ever be an HTML page — an attachment or a JSON
    // answer opened as a navigation used to overwrite it and the app then opened as a file offline
    if (res.ok && !gaveUp && (!page || isHtml(res))) {
      const cache = await caches.open(cacheName);
      cache.put(key, res.clone());
      if (page) { outdated = false; hanging = false; dropOldFiles(cache).catch(() => {}); }
    }
    return res;
  });
  const failed = answer.then(() => false, () => true);
  if (await (limit ? Promise.race([failed, new Promise((r) => { setTimeout(() => r(true), limit); })]) : failed)) {
    const hit = await caches.match(key);
    if (hit) { gaveUp = true; if (page) hanging = true; return hit; }
  }
  return answer;
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return; // zápisy jdou vždy rovnou na server
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // ⚠️ Navigace se ukládá pod klíč '/' = offline shell aplikace. Stránky asistenta (/p/<token>,
  // cizí HTML v sandboxu) a návod pro agenta (/agent-setup) by ho přepsaly cizím obsahem →
  // SW je NEOBSLUHUJE vůbec (14. 10. 2026).
  if (url.pathname.startsWith('/p/') || url.pathname.startsWith('/agent-setup')) return;
  // Relax (15. 10. 2026): načtení scény do iframe je taky navigace — bez výjimky by networkFirst uložil
  // /relax/*.html pod klíč „/“ (offline by se místo aplikace otevřelo akvárium a offline iframe by dostal
  // index.html → aplikace vnořená sama do sebe). Scény jdou vždy po síti; offline relax není.
  // Brain training games (/brain/*.html, 9 Nov 2026) are iframes too — same rule.
  if (req.destination === 'iframe' || url.pathname.startsWith('/relax/') || url.pathname.startsWith('/brain/')) return;
  if (req.mode === 'navigate') {
    // server answers opened in a tab (attachments, exports, OAuth redirects, the admin UI) are not the app
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/_/')) return;
    // outdated: the app reloads itself to get the new release (main.jsx) — the old page again would not help
    e.respondWith(networkFirst(req, outdated ? 0 : 4000, SHELL, new Request('/'), true));
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icon-')) {
    e.respondWith(cacheFirst(req));
    return;
  }
  // PŘECHOD: service worker může běžet ze staré verze i po aktualizaci,
  // proto zná obě cesty — jinak by offline „Můj den" po vydání zmizel
  if (url.pathname === '/api/kb/my-day' || url.pathname === '/api/flowmap/my-day') {
    // klíč bez ?today= — offline chceme poslední známý stav, ne miss kvůli datu
    // The limit only for the first one after a start on a hanging network. Any other time the person waits for the fresh
    // one: after a tick on a slow network the saved copy would show the task as not done.
    e.respondWith(networkFirst(req, hanging ? 3000 : 0, DATA, new Request(url.origin + url.pathname)));
    hanging = false;
  }
});
