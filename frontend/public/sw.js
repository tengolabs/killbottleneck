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
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/manifest.webmanifest'])).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const cacheFirst = async (req) => {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) (await caches.open(SHELL)).put(req, res.clone());
  return res;
};

const networkFirst = async (req, cacheName, fallbackReq, htmlOnly) => {
  try {
    const res = await fetch(req);
    // htmlOnly: the offline shell under '/' must only ever be an HTML page — an attachment or a JSON
    // answer opened as a navigation used to overwrite it and the app then opened as a file offline
    const html = /text\/html/i.test(res.headers.get('content-type') || '');
    if (res.ok && (!htmlOnly || html)) (await caches.open(cacheName)).put(fallbackReq || req, res.clone());
    return res;
  } catch (err) {
    const hit = await caches.match(fallbackReq || req);
    if (hit) return hit;
    throw err;
  }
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
    e.respondWith(networkFirst(req, SHELL, new Request('/'), true));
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
    e.respondWith(networkFirst(req, DATA, new Request(url.origin + url.pathname)));
  }
});
