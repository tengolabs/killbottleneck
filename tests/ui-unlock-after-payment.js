// An open app follows the lock of its instance without a reload (code analysis 6, F4-01).
// The administrator of a locked instance pays from the open app; a person confirms the payment hours later and the
// server is unlocked. The app had read /api/kb/config once: the strip „zápis je pozastavený“, the refused steps and
// the button „Zaplatit kartou“ (= an invitation to pay twice) stayed until somebody thought of reloading the page.
//
// The server is really swapped under the open pages: containers with a different environment over the same data
// (that is what an upgrade does), behind a small proxy, so the address the browser knows stays the same.
//   1) trial over → paid          2) subscription running → over → paid again      3) an own server never asks twice
const http = require('http');
const H = require('./_harness');
const { expect, sleep } = H;

const ADMIN = 'majitel@e2e.cz';
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const LINKS = JSON.stringify({ 'cloud-lite-year': 'https://buy.stripe.com/test_lite', 'cloud-lite-month': 'https://buy.stripe.com/test_lite_m' });
const HOSTED = { KB_HOSTED: 1, KB_SETUP_CODE: 'e2e-kod', KB_PAYMENT_LINKS: LINKS, KB_UVODNI_MAPA: 0 };

H.beh(async () => {
  let port = 0;
  let configs = 0;
  const proxy = http.createServer((req, res) => {
    if (req.url.startsWith('/api/kb/config')) configs++;
    const up = http.request({ host: '127.0.0.1', port, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
      r.on('aborted', () => res.destroy());
    });
    up.on('error', () => res.destroy());
    res.on('close', () => up.destroy());
    req.pipe(up);
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${proxy.address().port}`;
  const volume = `kb-e2e-ui-unlock-${proxy.address().port}`;
  let current = null;
  let n = 0;
  // the same data, another environment — as tenant-add.sh does on an upgrade
  const server = async (env) => {
    if (current) current.pause();
    current = await H.startInstance({ slug: `ui-unlock-${++n}`, volume, env: { ...HOSTED, ...env } });
    port = current.port;
    return current;
  };

  await server({});
  const r = await current.register(ADMIN, { setup_code: 'e2e-kod' });
  expect(r.status === 200, `the administrator exists (${r.status})`);
  const token = await current.login(ADMIN);
  const map = await current.api('POST', '/api/collections/goalmaps/records', { token, body: { title: 'Dílna', edges: [], nodes: [
    { id: 'g', type: 'apexNode', position: { x: 0, y: 0 }, data: { title: 'Dílna', status: 'todo' } },
    { id: 'k', type: 'goalNode', position: { x: 0, y: 160 }, data: { title: 'Objednat dřevo', status: 'todo', owner: ADMIN, deadline: day(0) } }] } });
  expect(map.status === 200, `a step for today exists (${map.status})`);

  const { browser, chyby } = await H.browser();
  const open = async (path, sel, { hidden = false } = {}) => {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    page.on('pageerror', (e) => chyby.push(String(e)));
    await page.evaluateOnNewDocument((tk, h) => {
      localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} }));
      try { localStorage.setItem('kb-relax-rano:' + JSON.parse(atob(tk.split('.')[1])).id, new Date().toLocaleDateString('en-CA')); } catch { /* test */ }
      window.__loads = (window.__loads || 0) + 1;
      if (h) { window.__hidden = true; Object.defineProperty(document, 'hidden', { get: () => window.__hidden }); Object.defineProperty(document, 'visibilityState', { get: () => (window.__hidden ? 'hidden' : 'visible') }); }
    }, token, hidden);
    await page.goto(BASE + path, { waitUntil: 'networkidle2', timeout: 60000 });
    if (sel) await page.waitForSelector(sel, { visible: true, timeout: 30000 });
    await page.evaluate(() => { window.__same = 'yes'; }); // gone after a reload
    return page;
  };
  const text = (p, sel = 'body') => p.$eval(sel, (el) => el.innerText).catch(() => '');
  const denied = (p) => p.$$eval('[data-denied]', (a) => a.length).catch(() => -1);
  const same = (p) => p.evaluate(() => window.__same === 'yes');
  const until = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(250); } return !!(await fn()); };
  const STRIP = /zápis je pozastavený/;
  const CART = '[data-testid="membership-section"]';

  console.log('== the trial is over: three open screens, all locked ==');
  await server({ KB_TRIAL_UNTIL: day(-2) });
  const cart = await open('/admin/users?oddil=platby', CART);
  const home = await open('/', null);
  const lite = await open('/lite', null, { hidden: true });
  expect(await until(async () => STRIP.test(await text(cart)) && STRIP.test(await text(home)) && STRIP.test(await text(lite))), 'the strip is on the payments page, on Home and in lite');
  expect(/Zkušební verze skončila/.test(await text(cart, CART)) && !!(await cart.$('[data-testid="pay-card"]')), 'the cart offers „Zaplatit kartou“');
  expect(await until(async () => (await denied(home)) > 0), `steps are greyed (${await denied(home)})`);

  console.log('== paid and unlocked under the open screens ==');
  await server({});
  expect(await until(async () => !STRIP.test(await text(cart)), 15000), 'payments page: the strip is gone by itself');
  expect(await until(async () => /Členství je aktivní/.test(await text(cart, CART)) && !(await cart.$('[data-testid="pay-card"]'))), 'the cart says the membership is active and no longer asks for a payment');
  expect(await until(async () => !STRIP.test(await text(home)) && (await denied(home)) === 0, 15000), `Home: no strip and the step can be worked with (greyed ${await denied(home)})`);
  expect(await same(cart) && await same(home), 'neither page was reloaded');
  expect(STRIP.test(await text(lite)), 'a hidden tab does not ask (it still shows the old state)…');
  await lite.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); });
  expect(await until(async () => !STRIP.test(await text(lite))), '…and unlocks as soon as the person returns to it');
  // a real write from the page that was locked
  const wrote = await home.evaluate(async (id, tk) => (await fetch(`/api/collections/goalmaps/records/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: tk }, body: JSON.stringify({ title: 'Dílna 2' }) })).status, map.json.id, token);
  expect(wrote === 200, `and the server really accepts writes (${wrote})`);

  console.log('== a running plan is locked and paid again ==');
  await server({ KB_PREDPLATNE_SKONCILO: 1 });
  expect(await until(async () => /Předplatné skončilo/.test(await text(home)), 15000), 'the end of the subscription shows on the open page, not only as a refused save');
  expect(await until(async () => /Předplatné skončilo/.test(await text(cart, CART)) && !!(await cart.$('[data-testid="pay-card"]')), 15000), 'the cart offers the payment again');
  await server({});
  expect(await until(async () => !/Předplatné skončilo/.test(await text(home)) && !/Předplatné skončilo/.test(await text(cart)), 15000), 'paid again → open again');
  expect(await same(home) && await same(cart), 'still without a reload');

  console.log('== an own server asks once, however often the person returns ==');
  await cart.close(); await home.close(); await lite.close();
  await server({ KB_HOSTED: null, KB_SETUP_CODE: null, KB_PAYMENT_LINKS: null });
  const own = await open('/', null);
  await sleep(1500);
  const before = configs;
  for (let i = 0; i < 3; i++) {
    await own.evaluate(() => { document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('kb-native-resume')); });
    await sleep(300);
  }
  await sleep(1000);
  expect(configs === before, `no further question about the config (${configs - before})`);
  expect(!STRIP.test(await text(own)), 'and no strip');

  // the swap itself cuts running requests; what must not appear is an error of the app
  const wrong = chyby.filter((c) => !/Failed to load resource|ERR_|NetworkError|Failed to fetch|EventSource/.test(c));
  expect(wrong.length === 0, `no error of the app (${wrong.slice(0, 2).join(' | ').slice(0, 200)})`);
  proxy.closeAllConnections?.(); proxy.close();
}, { nazev: 'UI-UNLOCK' });
