// Weight of the Everyday view ("Základ", /base) on a phone — the counterpart of lite-bundle.js (Focus).
// The level belongs to the account, so an Everyday account gets /base on the phone too: what the first visit
// fetches matters there the way it matters for Focus. Measured like lite-bundle measures Focus:
//   - every JS file the page fetches, transferred (as this instance sends it) and unpacked (the work the phone
//     does whatever compresses in front of it); the ceiling is on the unpacked size;
//   - in a fresh browser context (empty HTTP cache), every request going past the service worker to the network —
//     public/sw.js caches on demand only ('/' and the manifest on install), so this is what a first visit downloads.
// Everyday has no map: the map is a visit to Expert (pages/GoalMapEditor with React Flow / @xyflow) and its code
// must not be fetched on /base — neither on the list nor on a project screen. A control measurement on /map/<id>
// proves the detector does recognise the map editor's code, so the "not fetched" checks cannot pass vacuously.
// The numbers are printed for the product owner; /lite (Focus) and the full app (Expert) are printed alongside
// for comparison only (no limit on them here — Focus has its own in lite-bundle.js).
const zlib = require('zlib');
const H = require('./_harness');
const { expect } = H;

const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true };
const DESKTOP = { width: 1400, height: 900 };
// Ceiling of the unpacked JS of /base on a phone, in kB (1 kB = 1024 B, as in lite-bundle.js).
// 16 Dec 2026, first measurement (branch feat/zaklad): 1120.2 kB = 1 147 091 B in 95 files, about 348 kB of it the
// assistant panel, which App.jsx (AsistentHost) mounted closed. The same day Everyday got the panel only when it
// opens, as Focus has it (and "/" no longer mounts it for an account that only passes through to its level):
// 774.4 kB = 793 009 B in 56 files, the same to the byte on every run; ceiling = that + 3 %, rounded up.
// Raise the ceiling only on purpose and say so, like LITE_MAX_KB.
const MAX_KB = Number(process.env.BASE_MAX_KB || 798);
// The map editor's code: React Flow's class names and package name. In the build only the GoalMapEditor chunk
// contains them; the chunk name is checked as well.
const MAP_CODE = /react-flow__|xyflow/;
const MAP_CHUNK = /(^|\/)GoalMapEditor-[^/]*\.js$/;

const kb = (b) => (b / 1024).toFixed(1);
const fileOf = (url) => new URL(url).pathname.split('/').pop();

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'base-bundle', env: { KB_UVODNI_MAPA: 0 } });
  const { api } = inst;
  const BASE = inst.base;

  // ---------- data: an Everyday account with a project; an account without a level (ui_level '', set explicitly)
  // for Focus and Expert ----------
  const account = async (email, fullName, uiLevel) => {
    const reg = await inst.register(email);
    const login = await api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: H.PW } });
    const who = { email, token: login.json && login.json.token, id: login.json && login.json.record && login.json.record.id };
    const patch = await api('PATCH', `/api/collections/users/records/${who.id}`, { token: who.token, body: { full_name: fullName, ui_level: uiLevel } });
    who.record = patch.json;
    who.ok = reg.status === 200 && login.status === 200 && patch.status === 200;
    return who;
  };
  const jana = await account('jana@bundle.e2e', 'Jana Nováková', 'base');
  const petr = await account('petr@bundle.e2e', 'Petr Svoboda', '');
  const step = (id, title, x, y, data = {}) => ({ id, type: 'goalNode', position: { x, y }, data: { title, status: 'todo', ...data } });
  const map = await api('POST', '/api/collections/goalmaps/records', { token: jana.token, body: {
    title: 'Stěhování skladu', owner: jana.id, owner_email: jana.email,
    nodes: [
      { id: 'A1', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', title: 'Stěhování skladu', apexText: 'Sklad v nové hale do konce ledna', status: 'todo' } },
      step('G1', 'Příprava', -300, 200), step('T1', 'Vyklidit regály', -350, 400, { owner: jana.email }),
      step('T2', 'Zabalit křehké zboží', -250, 400, { owner: jana.email }), step('S1', 'Pojištění přepravy', 300, 200),
    ],
    edges: [['A1', 'G1'], ['G1', 'T1'], ['G1', 'T2'], ['A1', 'S1']].map(([s, t]) => ({ id: `e-${s}-${t}`, source: s, target: t })),
  } });
  const P = map.json && map.json.id;
  expect(jana.ok && petr.ok && jana.record.ui_level === 'base' && petr.record.ui_level === '' && !!P, 'an Everyday account with a project, an account without a level');

  // ---------- measuring ----------
  const { browser } = await H.browser({ konzole: false });
  const errors = [];
  const total = (list, k) => list.reduce((s, r) => s + r[k], 0);
  const sum = (list) => {
    const js = list.filter((r) => /\.js(\?|$)/.test(r.url) && !/\/sw\.js(\?|$)/.test(r.url)); // the service worker is not page code
    const css = list.filter((r) => /\.css(\?|$)/.test(r.url));
    return { js, transfer: total(js, 'transfer'), decoded: total(js, 'decoded'), fromCache: js.filter((r) => !r.transfer).length, css: total(css, 'decoded') };
  };
  // one first visit: fresh context, service worker off; `then` continues on the same page (an SPA step) and its
  // extra files are measured separately
  // visit: the page comes from Everyday's "Open the map" (lib/uiLevel.js markBaseVisit) — without it a link to a map
  // sends an Everyday account to Everyday (base/MapLink.jsx)
  const measure = async (who, label, path, readySel, viewport, then, visit = false) => {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    // the app registers its service worker as on any first visit; every request of the page goes past it to the network
    await page.setBypassServiceWorker(true);
    await page.setViewport(viewport);
    page.on('console', (m) => { if (m.type() === 'error' && !H.cizihoPuvodu(m)) errors.push(`[${label}] ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`[${label}] ${String(e)}`));
    await page.evaluateOnNewDocument((token, record, v) => {
      localStorage.setItem('pocketbase_auth', JSON.stringify({ token, record }));
      localStorage.setItem('kb-lang', 'cs');
      localStorage.setItem('kb-lite-skin-hint', '1');
      if (v) sessionStorage.setItem('kb-base-visit', JSON.stringify({ back: '/base', title: '' }));
      try { performance.setResourceTimingBufferSize(2000); } catch { /* the default buffer is enough */ }
    }, who.token, who.record, visit);
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle2' });
    const ready = await page.waitForSelector(readySel, { visible: true, timeout: 20000 }).then(() => true, () => false);
    await page.waitForNetworkIdle({ idleTime: 1500, timeout: 20000 }).catch(() => {}); // lazy chunks after the first paint
    const snap = () => page.evaluate(() => performance.getEntriesByType('resource')
      .map((r) => ({ url: r.name, transfer: r.transferSize || 0, decoded: r.decodedBodySize || 0 })));
    const first = await snap();
    const out = { label, ready, where: new URL(page.url()).pathname, ...sum(first) };
    if (then) {
      out.then = { ready: await then(page) };
      await page.waitForNetworkIdle({ idleTime: 1500, timeout: 20000 }).catch(() => {});
      const seen = new Set(first.map((r) => r.url));
      Object.assign(out.then, { where: new URL(page.url()).pathname, ...sum((await snap()).filter((r) => !seen.has(r.url))) });
    }
    await ctx.close();
    return out;
  };
  // the code of the fetched files, for the map-editor detector and the gzip estimate (each file read once)
  const code = new Map();
  const codeOf = async (url) => {
    if (!code.has(url)) code.set(url, await fetch(url).then((r) => r.text()).catch(() => ''));
    return code.get(url);
  };
  const mapFiles = async (js) => {
    const hits = [];
    for (const r of js) if (MAP_CHUNK.test(new URL(r.url).pathname) || MAP_CODE.test(await codeOf(r.url))) hits.push(fileOf(r.url));
    return hits;
  };
  const gzipped = async (js) => { let s = 0; for (const r of js) s += zlib.gzipSync(await codeOf(r.url)).length; return s; };
  const line = (m, extra = '') => `${m.js.length} JS files: ${kb(m.transfer)} kB transferred, ${kb(m.decoded)} kB unpacked (${m.decoded} B)${extra}`;

  console.log('== /base on a phone: what the first visit fetches ==');
  const base = await measure(jana, '/base', '/base', `[data-testid="zb-proj"][data-id="${P}"]`, PHONE, async (page) => {
    await (await page.$(`[data-testid="zb-proj"][data-id="${P}"]`)).tap();
    return page.waitForSelector('[data-testid="zb-row"]', { visible: true, timeout: 15000 }).then(() => true, () => false);
  });
  const landing = await measure(jana, '"/" → /base', '/', `[data-testid="zb-proj"][data-id="${P}"]`, PHONE);
  const baseGz = await gzipped(base.js);
  console.log(`   /base (list)        : ${line(base, `, ≈ ${kb(baseGz)} kB gzipped (what a compressing proxy sends)`)}`);
  console.log(`                         CSS ${kb(base.css)} kB unpacked; ceiling ${MAX_KB} kB unpacked JS`);
  console.log(`                         files: ${base.js.map((r) => `${fileOf(r.url)} ${kb(r.decoded)}`).join(', ')}`);
  if (base.then) console.log(`   + a project (tap)   : ${base.then.js.length} more JS files, +${kb(base.then.decoded)} kB unpacked${base.then.js.length ? ` (${base.then.js.map((r) => fileOf(r.url)).join(', ')})` : ''}`);
  console.log(`   "/" → /base (phone) : ${line(landing)}`);
  expect(base.ready && base.where === '/base', `/base renders on a phone (${base.where})`);
  expect(!!base.then && base.then.ready && base.then.where === `/base/p/${P}`, `a tap opens the project screen (${base.then && base.then.where})`);
  expect(landing.ready && landing.where === '/base', `an Everyday account arriving at "/" lands in /base (${landing.where})`);
  expect(base.fromCache === 0 && landing.fromCache === 0 && base.js.length > 0, `a first visit: no JS from any cache (${base.fromCache}, ${landing.fromCache} files from cache)`);

  const onList = await mapFiles(base.js);
  const onProject = await mapFiles((base.then && base.then.js) || []);
  const onLanding = await mapFiles(landing.js);
  expect(!onList.length, `no map editor code fetched on /base${onList.length ? ` (${onList.join(', ')})` : ''}`);
  expect(!onProject.length, `no map editor code fetched on a project screen${onProject.length ? ` (${onProject.join(', ')})` : ''}`);
  expect(!onLanding.length, `no map editor code fetched arriving through "/"${onLanding.length ? ` (${onLanding.join(', ')})` : ''}`);
  expect(MAX_KB > 0 && base.decoded <= MAX_KB * 1024, `/base unpacks at most ${MAX_KB} kB of JS (measured ${kb(base.decoded)} kB = ${base.decoded} B)`);

  console.log('== the assistant panel: fetched when it opens, not with the first visit (as in Focus) ==');
  const PANEL_CHUNK = /(^|\/)AsistentPanel-[^/]*\.js$/;
  const panelIn = (js) => js.filter((r) => PANEL_CHUNK.test(new URL(r.url).pathname)).map((r) => fileOf(r.url));
  const panelEarly = panelIn(base.js).concat(panelIn((base.then && base.then.js) || []), panelIn(landing.js));
  expect(!panelEarly.length, `no assistant panel code on the list, a project or arriving through "/"${panelEarly.length ? ` (${panelEarly.join(', ')})` : ''}`);
  const withPanel = await measure(jana, '/base + assistant', '/base', '[data-testid="zb-nav-ai"]', PHONE, async (page) => {
    await (await page.$('[data-testid="zb-nav-ai"]')).tap();
    return page.waitForSelector('[data-testid="chat-panel"]', { visible: true, timeout: 15000 }).then(() => true, () => false);
  });
  const opened = panelIn((withPanel.then && withPanel.then.js) || []);
  console.log(`   + the assistant (tap): ${withPanel.then ? `${withPanel.then.js.length} more JS files, +${kb(withPanel.then.decoded)} kB unpacked` : 'not measured'}`);
  expect(!!withPanel.then && withPanel.then.ready && opened.length > 0, `opening the assistant fetches its panel — the detector works (${opened.join(', ') || 'nothing'})`);

  console.log('== control: the detector recognises the map editor where it is ==');
  const mapPage = await measure(jana, '/map', `/map/${P}`, '.react-flow', DESKTOP, null, true);
  const onMap = await mapFiles(mapPage.js);
  expect(mapPage.ready && onMap.length > 0, `on /map/<id> the map editor's code is found (${onMap.join(', ') || 'nothing'})`);

  console.log('== for comparison (no limit here) ==');
  const lite = await measure(petr, '/lite', '/lite', '[data-testid="lite-hlavicka"]', PHONE);
  const full = await measure(petr, 'Expert', '/', 'header [data-testid="level-switch"]', DESKTOP);
  console.log(`   /lite (Focus, phone)    : ${line(lite)}`);
  console.log(`   "/" (Expert, desktop)   : ${line(full)}`);
  console.log(`   /base = ${Math.round((base.decoded / lite.decoded) * 100)} % of Focus, ${Math.round((base.decoded / full.decoded) * 100)} % of Expert (unpacked JS)`);
  expect(lite.ready && full.ready, 'Focus and Expert rendered for the comparison');

  console.log('== console ==');
  expect(errors.length === 0, `no console errors and no page errors (${errors.length}${errors.length ? `: ${errors.slice(0, 3).join(' | ').slice(0, 400)}` : ''})`);
}, { nazev: 'BASE-BUNDLE' });
