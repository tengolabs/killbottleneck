// UI e2e (headless Chrome): one failed part must not leave an empty page (code analysis 6, F4-02).
//
// A file of the app that could not be fetched (offline, or gone after a new version was deployed) or one error while
// drawing made React remove everything: a blank window without a word or a button. Now the part that failed gives way
// to "This part did not load" and a button; what stands next to it keeps working.
//
// The app is the real build. "Gone" = the server's own answer to a file it does not have; "broken" = the real file with
// a component that throws while drawing; at the end the server really stops and the service worker is in charge.
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-boundary', env: { KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0 } });
  await inst.register('anna@example.com', { full_name: 'Anna Nová' });
  const A = await inst.login('anna@example.com');
  const uid = JSON.parse(Buffer.from(A.split('.')[1], 'base64url').toString()).id;
  const map = await E.zalozMapu(inst, A, 'Stavba pergoly');

  // the lazy parts of this build: file name + the letter App takes the component from (none = the default export)
  const text = async (path) => (await fetch(inst.base + path)).text();
  const main = await text(`/${/assets\/index-[\w-]+\.js/.exec(await text('/'))[0]}`);
  const part = async (name) => {
    const m = new RegExp(`import\\("\\./(${name}-[\\w-]+\\.js)"\\)(?:\\.then\\(\\w+=>\\w+\\.(\\w+)\\))?`).exec(main);
    if (!m) throw new Error(`the build has no lazy part ${name}`);
    const js = await text(`/assets/${m[1]}`), as = m[2] || 'default';
    const out = js.replace(new RegExp(`([\\w$]+) as ${as}([,}])(?![\\s\\S]* as ${as}[,}])`), `kbBroken as ${as}$2`);
    if (out === js) throw new Error(`${name}: the export was not found`);
    return { file: m[1], broken: `${out}\nfunction kbThrow(){throw new Error("broken on purpose")}\nvar kbBroken=${m[2] ? '{default:kbThrow}' : 'kbThrow'};` };
  };
  const P = {};
  for (const n of ['Tasks', 'Archive', 'AsistentPanel', 'RelaxVrstva', 'AgentSetupDialog', 'LiteApp']) P[n] = await part(n);
  const gone = await fetch(`${inst.base}/assets/Tasks-00000000.js`);
  const goneAnswer = { status: gone.status, contentType: gone.headers.get('content-type') || 'text/plain', body: await gone.text() };
  expect(goneAnswer.status >= 400 || !/javascript/.test(goneAnswer.contentType), `premise: a file the server does not have is no script (${goneAnswer.status}, ${goneAnswer.contentType})`);

  const { browser } = await H.browser();
  const open = async ({ viewport = { width: 1400, height: 900 }, store = {}, rules = true } = {}) => {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage(); await page.setViewport(viewport);
    await page.evaluateOnNewDocument((t, s) => {
      // only once: the app then keeps the whole sign-in there, and that is what an offline start lives on
      if (!localStorage.getItem('pocketbase_auth')) localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: {} }));
      localStorage.setItem('kb-mode', 'full');
      for (const k of Object.keys(s)) localStorage.setItem(k, s[k]);
    }, A, store);
    const T = { page, ctx, loads: 0, gone: '', broken: '' };
    page.on('domcontentloaded', () => { T.loads += 1; });
    page.on('dialog', (d) => { d.accept().catch(() => {}); });
    if (rules) {
      await page.setBypassServiceWorker(true); await page.setRequestInterception(true);
      page.on('request', (q) => {
        const file = q.url().split('/assets/')[1];
        const r = file && T.gone && file === P[T.gone].file ? goneAnswer
          : file && T.broken && file === P[T.broken].file ? { status: 200, contentType: 'text/javascript', body: P[T.broken].broken } : null;
        (r ? q.respond(r) : q.continue()).catch(() => {});
      });
    }
    T.go = async (path) => { await page.goto(inst.base + path, { waitUntil: 'networkidle2' }).catch(() => {}); await sleep(600); };
    T.path = () => new URL(page.url()).pathname;
    T.text = () => page.evaluate(() => (document.getElementById('root') || {}).innerText || '').catch(() => '');
    T.sees = (what, ms = 12000) => E.cekej(async () => (await T.text()).includes(what), ms, what);
    T.failed = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="part-failed"]')].map((el) => {
      const r = el.getBoundingClientRect(), b = el.querySelector('button'), br = b ? b.getBoundingClientRect() : null;
      return { text: el.innerText.replace(/\s+/g, ' ').trim(), corner: getComputedStyle(el).position === 'fixed', inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 1,
        overflow: document.documentElement.scrollWidth > innerWidth, w: Math.round(r.width), h: Math.round(r.height), button: br ? [Math.round(br.width), Math.round(br.height)] : null };
    })).catch(() => []);
    T.says = async (ms = 12000) => { await E.cekej(async () => (await T.failed()).length > 0, ms, 'the message'); return T.failed(); };
    T.click = (label, sel = 'button, a') => page.evaluate((l, s) => { const b = [...document.querySelectorAll(s)].find((x) => x.innerText.trim() === l); if (b) b.click(); return !!b; }, label, sel);
    T.reload = async () => { const n = T.loads; const ok = await T.click('Obnovit', '[data-testid="part-failed"] button'); await E.cekej(() => T.loads > n, 8000, 'loaded again'); await sleep(1200); return ok; };
    return T;
  };
  const SENTENCE = 'Tahle část se nenačetla';
  const what = async (T) => (await T.text()).replace(/\s+/g, ' ').slice(0, 60) || 'an empty page';

  console.log('== a page whose file is gone after a new version ==');
  {
    const T = await open(); await T.go('/');
    expect(await T.sees('Stavba pergoly'), 'premise: the projects are open');
    T.gone = 'Tasks';
    const loads = T.loads;
    expect(await T.click('Úkoly'), 'a click on „Úkoly“');
    let f = await T.says();
    expect(f.length === 1 && f[0].text === `${SENTENCE} Obnovit`, `a sentence and a button instead of an empty page (${await what(T)})`);
    expect(T.loads === loads + 1 && T.path() === '/tasks', `the page loaded itself again only once before that (${T.loads - loads}×, ${T.path()})`);
    await T.page.goBack().catch(() => {});
    expect(await T.sees('Stavba pergoly', 8000), `the browser's Back returns to the projects (${T.path()}, ${await what(T)})`);
    T.gone = '';
    await T.click('Úkoly'); await sleep(800);
    if ((await T.failed()).length) await T.reload();
    expect(await T.sees('Zásobník', 10000) || await T.sees('Můj den', 100), `and once the file is there, „Obnovit“ opens the page (${T.path()}, ${await what(T)})`);
    await T.ctx.close();
  }

  console.log('== an error while a page is being drawn ==');
  {
    const T = await open(); T.broken = 'Archive';
    await T.go('/archive');
    let f = await T.says();
    expect(f.length === 1 && f[0].text === `${SENTENCE} Obnovit` && !f[0].corner, `the sentence stands in place of the page (${await what(T)})`);
    expect(T.loads === 1, `without loading by itself (${T.loads - 1}×)`);
    expect(await T.reload(), 'the button works'); await sleep(1500);
    f = await T.failed();
    expect(f.length === 1 && T.loads === 2, `a page that stays broken does not reload round and round (${T.loads - 1}×, ${await what(T)})`);
    T.broken = ''; await T.reload();
    expect(!(await T.failed()).length && (await T.text()).length > 40, `once it is right, the button brings it back (${await what(T)})`);
    await T.ctx.close();
  }

  console.log('== an error in the assistant\'s panel leaves the page alone ==');
  {
    const T = await open(); T.broken = 'AsistentPanel';
    await T.go('/');
    const f = await T.says();
    expect(await T.sees('Stavba pergoly', 3000), `the projects are there (${await what(T)})`);
    expect(f.length === 1 && f[0].corner && f[0].inside && f[0].w < 400, `the sentence keeps to a corner (${JSON.stringify(f)})`);
    await T.page.evaluate(() => { const el = [...document.querySelectorAll('h2, h3, a, span, p, div')].filter((x) => x.children.length === 0).find((x) => x.innerText.trim() === 'Stavba pergoly'); if (el) el.click(); });
    expect(await T.page.waitForSelector('.react-flow__node[data-id="k2"]', { timeout: 12000 }).then(() => true).catch(() => false), `and a project opens (${T.path()})`);
    await T.ctx.close();
  }

  console.log('== an error on the map: the change that was waiting is stored ==');
  {
    const T = await open(); await T.go(`/map/${map.id}`);
    await T.page.waitForSelector('.react-flow__node[data-id="k2"]', { timeout: 30000 }); await sleep(2000);
    T.broken = 'AgentSetupDialog';
    const before = E.uzel(await E.mapaZDb(inst, A, map.id), 'k2').position;
    const box = await (await T.page.$('.react-flow__node[data-id="k2"] h3')).boundingBox();
    const x = box.x + Math.min(20, box.width / 2), y = box.y + box.height / 2;
    await T.page.mouse.move(x, y); await T.page.mouse.down();
    for (let i = 1; i <= 6; i++) { await T.page.mouse.move(x + 12 * i, y + 6 * i); await sleep(15); }
    await T.page.mouse.up();
    await T.page.click('[data-user-menu]'); await (await T.page.waitForSelector('[data-testid="menu-connect-agent"]', { timeout: 5000 })).click();
    const f = await T.says();
    expect(f.length === 1 && f[0].text === `${SENTENCE} Obnovit`, `the sentence stands in place of the map (${await what(T)})`);
    const moved = () => E.cekej(async () => { const p = E.uzel(await E.mapaZDb(inst, A, map.id), 'k2').position; return p.x !== before.x || p.y !== before.y; }, 6000, 'the card in the database');
    expect(await moved(), 'the card moved just before is stored');
    await T.ctx.close();
  }

  console.log('== an error anywhere else, and the lock of a break stays a lock ==');
  {
    const T = await open({ store: { [`kb-relax:${uid}`]: JSON.stringify({ scena: 'akvarium', start: Date.now(), konecV: 0, zamek: 'otiskpinu' }) } });
    T.broken = 'RelaxVrstva';
    await T.go('/');
    const f = await T.says();
    expect(f.length === 1 && f[0].text === `${SENTENCE} Obnovit`, `a sentence and a button (${await what(T)})`);
    expect(!(await T.text()).includes('Stavba pergoly'), 'nothing of the locked app shows behind it');
    await T.ctx.close();
  }

  console.log('== phone ==');
  for (const width of [390, 320]) {
    const phone = { width, height: 700, isMobile: true, hasTouch: true };
    const T = await open({ viewport: phone, store: { 'kb-mode': 'lite' } }); T.broken = 'LiteApp';
    await T.go('/lite');
    let f = await T.says();
    expect(f.length === 1 && !f[0].overflow && f[0].button && f[0].button[1] >= 44, `${width} px, a page: fits, the button is 44 px high (${JSON.stringify(f[0] || await what(T))})`);
    await T.ctx.close();
    const S = await open({ viewport: phone }); S.broken = 'AsistentPanel';
    await S.go('/');
    f = await S.says();
    expect(f.length === 1 && f[0].corner && f[0].inside && !f[0].overflow && f[0].button && f[0].button[1] >= 44, `${width} px, the corner: fits (${JSON.stringify(f[0] || await what(S))})`);
    await S.ctx.close();
  }

  console.log('== English ==');
  {
    await inst.api('PATCH', `/api/collections/users/records/${uid}`, { token: A, body: { language: 'en' } });
    const T = await open({ store: { 'kb-lang': 'en' } }); T.broken = 'Archive';
    await T.go('/archive');
    const f = await T.says();
    expect(f.length === 1 && f[0].text === 'This part did not load Reload', `the sentence and the button (${f.map((x) => x.text).join() || await what(T)})`);
    await T.ctx.close();
    await inst.api('PATCH', `/api/collections/users/records/${uid}`, { token: A, body: { language: 'cs' } });
  }

  console.log('== the server stops and the person clicks on a part they have not opened yet ==');
  {
    const T = await open({ rules: false }); await T.go('/'); await sleep(1500); // the first visit registers the service worker…
    await T.page.reload({ waitUntil: 'networkidle2' }); await sleep(1500); // …the second one fills its store
    expect(await T.sees('Stavba pergoly') && await T.page.evaluate(() => !!navigator.serviceWorker.controller), 'premise: the projects are open and the service worker is in charge');
    inst.pause();
    await T.click('Úkoly');
    const f = await T.says(20000);
    expect(f.length === 1 && f[0].text === `${SENTENCE} Obnovit`, `offline: a sentence and a button instead of an empty page (${T.path()}, ${await what(T)})`);
    await T.ctx.close();
  }
}, { nazev: 'UI-ERROR-BOUNDARY' });
