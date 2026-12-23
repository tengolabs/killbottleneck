// UI e2e (headless Chrome): two tabs of one browser share one sign-in (code analysis 6, F4-03).
//
// Somebody signed in as another person in a second tab, or signed out there, and the first tab did
// not notice: it went on showing Anna while everything it sent left as Petr, and after a sign-out it
// showed empty lists. Now the first tab starts again as whoever is signed in — and nothing done in it
// before that is lost or stored under the wrong name:
//   · a change waiting in the map is stored as Anna's, not as Petr's — also when it meets a colleague's change;
//   · a change that could not be stored: the browser asks before leaving, the page can stay and send it again;
//   · a text typed in an open window (or a form of the page): the tab asks first and the person can copy it (or save it);
//   · the tabs do not keep reloading each other, and a renewed sign-in of the same person changes nothing;
//   · a hidden tab starts again when somebody looks at it; a sign-in page keeps the address with its token.
//
// Two windows (side by side, both visible) and two tabs of one window (one hidden) of one browser context, the real
// sign-in form and menu. "Who sent it" is read from the sign-in that each request of the tab carried.
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');

const ANNA = 'anna@example.com';
const PETR = 'petr@example.com';
const idOf = (token) => { try { return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString()).id; } catch { return ''; } };

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-two-tabs', env: { KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0 } });
  await inst.register(ANNA, { full_name: 'Anna Nová' });
  await inst.register(PETR, { full_name: 'Petr Starý' });
  const a = await inst.login(ANNA), p = await inst.login(PETR);
  const WHO = { [idOf(a)]: 'Anna', [idOf(p)]: 'Petr' };
  const map = await E.zalozMapu(inst, a, 'Společný projekt');
  // Petr may edit it: a change sent under his name would be accepted
  await inst.api('POST', '/api/kb/share', { token: a, body: { action: 'share', mapId: map.id, email: PETR, permission: 'edit' } });
  await E.zalozMapu(inst, a, 'Annin projekt');
  await E.zalozMapu(inst, p, 'Petrův projekt');
  const db = () => E.mapaZDb(inst, a, map.id);

  const { browser, chyby } = await H.browser();
  // a window (stays visible next to the others) or a tab (hides the one before) of the same browser: one storage, one sign-in
  const openTab = async (type = 'window') => {
    const page = await browser.newPage({ type });
    await page.setViewport({ width: 1500, height: 900 });
    await page.evaluateOnNewDocument(() => { localStorage.setItem('kb-mode', 'full'); localStorage.setItem('kb-lang', 'cs'); });
    const T = { page, loads: 0, sent: [], asked: 0, stay: false, refuse: null };
    page.on('domcontentloaded', () => { T.loads += 1; });
    await page.setBypassServiceWorker(true); await page.setRequestInterception(true);
    page.on('request', (q) => {
      if (T.refuse && T.refuse(q)) q.respond({ status: 503, contentType: 'application/json', body: '{}' }).catch(() => {});
      else q.continue().catch(() => {});
    });
    page.on('request', (q) => { if (q.url().includes('/api/')) T.sent.push({ load: T.loads, method: q.method(), path: q.url().replace(inst.base, '').split('?')[0], who: WHO[idOf(q.headers().authorization)] || 'nobody' }); });
    page.on('dialog', (d) => { T.asked += 1; (T.stay ? d.dismiss() : d.accept()).catch(() => {}); }); // the browser's own "leave the page?"
    page.on('console', (m) => { if (m.type() === 'error' && !H.cizihoPuvodu(m)) chyby.push(m.text()); });
    page.on('pageerror', (e) => chyby.push(String(e)));
    await (await page.target().createCDPSession()).send('Page.setDownloadBehavior', { behavior: 'deny' }); // only who asks matters here
    T.path = () => new URL(page.url()).pathname;
    T.text = () => page.evaluate(() => document.body.innerText).catch(() => '');
    T.fillSignIn = async (mail) => {
      await page.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
      await page.waitForSelector('input[type="email"]', { visible: true, timeout: 15000 });
      await page.type('input[type="email"]', mail); await page.type('input[type="password"]', H.PW);
    };
    T.submit = () => page.click('button[type="submit"]');
    T.signIn = async (mail) => { await T.fillSignIn(mail); await T.submit(); return E.cekej(async () => T.path() === '/' && /projekt/.test(await T.text()), 15000, `signed in as ${mail}`); };
    T.signOut = async (menuOpen = false) => {
      if (!menuOpen) { await page.click('[data-user-menu]'); await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 8000 }); }
      const item = await page.evaluateHandle(() => [...document.querySelectorAll('[role="menuitem"]')].find((m) => m.innerText.trim() === 'Odhlásit se' || m.innerText.trim() === 'Odhlásit'));
      await item.asElement().click();
      return E.cekej(() => T.path() === '/login', 10000, 'signed out');
    };
    T.openMap = async () => {
      await page.goto(`${inst.base}/map/${map.id}`, { waitUntil: 'networkidle2' });
      await page.waitForSelector('.react-flow__node[data-id="k2"]', { timeout: 30000 }); await sleep(2000);
    };
    T.dragCard = async () => {
      const box = await (await page.$('.react-flow__node[data-id="k2"] h3')).boundingBox();
      const x = box.x + Math.min(20, box.width / 2), y = box.y + box.height / 2;
      await page.mouse.move(x, y); await page.mouse.down();
      for (let i = 1; i <= 8; i++) { await page.mouse.move(x + 9 * i, y + 5 * i); await sleep(15); }
      await page.mouse.up();
    };
    T.typeInWindow = async (text) => {
      await page.click('.react-flow__node[data-id="k1"]', { clickCount: 2 });
      await page.waitForSelector('[role="dialog"] #title', { visible: true, timeout: 8000 }); await sleep(400);
      await page.click('[role="dialog"] #title', { clickCount: 3 }); await page.keyboard.type(text);
    };
    T.windowText = () => page.evaluate(() => (document.querySelector('[role="dialog"] #title') || {}).value || '').catch(() => '');
    T.question = () => page.evaluate(() => (document.querySelector('[data-testid="potvrzeni-text"]') || {}).innerText || '').catch(() => '');
    T.saveWindow = async () => {
      const b = await page.evaluateHandle(() => [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.innerText.trim().startsWith('Uložit')) || null);
      await b.asElement().click();
      await page.waitForSelector('[role="dialog"]', { hidden: true, timeout: 5000 }).catch(() => {});
    };
    // My account → "Download all my data" (a request past the shared sender); returns whose sign-in it carried and the server's answer
    T.exportData = async (from) => {
      await page.click('[data-user-menu]'); await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 8000 });
      await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].find((m) => m.innerText.trim() === 'Můj účet').click());
      const button = await page.waitForSelector('[data-testid="account-export-all"]', { visible: true, timeout: 8000 });
      const answer = page.waitForResponse((r) => r.url().endsWith('/api/kb/export'), { timeout: 8000 }).then((r) => r.status()).catch(() => 'no answer');
      await button.click(); const status = await answer; await sleep(500);
      await page.keyboard.press('Escape'); await page.waitForSelector('[role="dialog"]', { hidden: true, timeout: 5000 }).catch(() => {});
      return `${T.sent.slice(from).filter((q) => q.path === '/api/kb/export').map((q) => q.who).join(', ')} ${status}`;
    };
    // what the browser reports when the person comes back to the tab
    T.comeBack = () => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
    T.asks = (ms = 10000) => E.cekej(async () => /V jiné kartě tohoto prohlížeče/.test(await T.question()), ms, 'the question');
    T.answer = (yes) => page.evaluate((id) => { const b = document.querySelector(`[data-testid="${id}"]`); if (b) b.click(); }, yes ? 'potvrzeni-ano' : 'potvrzeni-ne');
    return T;
  };
  const names = async (T) => ['Annin projekt', 'Petrův projekt'].filter((n) => T.now.includes(n)).join(' + ') || 'no project';
  const projects = async (T) => { T.now = await T.text(); return names(T); };
  const T1 = await openTab(), T2 = await openTab();

  console.log('== Petr signs in in the second window; Anna has just moved a card in the first one ==');
  {
    expect(await T1.signIn(ANNA) && (await projects(T1)) === 'Annin projekt', `the first window belongs to Anna (${await projects(T1)})`);
    await T1.openMap();
    await T2.fillSignIn(PETR);
    const before = E.uzel(await db(), 'k2').position;
    const from = T1.sent.length, load = T1.loads, load2 = T2.loads;
    await T1.dragCard();
    await T2.submit(); // well before the map saves itself (1.2 s after a change)
    const moved = await E.cekej(async () => T1.path() === '/' && (await projects(T1)) === 'Petrův projekt', 12000, 'the first window starts again');
    expect(moved, `the first window noticed and starts again as Petr (${T1.path()}, ${await projects(T1)})`);
    const after = E.uzel(await db(), 'k2').position;
    expect(after.x !== before.x || after.y !== before.y, 'the card Anna moved is stored where she left it');
    const old = T1.sent.slice(from).filter((q) => q.load === load);
    const writes = old.filter((q) => q.method === 'PATCH');
    expect(writes.length > 0 && writes.every((q) => q.who === 'Anna'), `and the change left as Anna's (${writes.map((q) => q.who).join(', ') || 'nothing sent'})`);
    expect(!old.some((q) => q.who !== 'Anna'), `nothing from her page left under another name (${[...new Set(old.filter((q) => q.who !== 'Anna').map((q) => `${q.who}: ${q.method} ${q.path}`))].slice(0, 3).join('; ') || 'nothing'})`);
    await sleep(3500);
    expect(T1.loads === load + 1 && T2.loads === load2 + 1, `the windows do not keep reloading each other (loads ${T1.loads - load} and ${T2.loads - load2})`);
    expect(T1.asked === 0, 'the browser did not have to ask about leaving');
  }

  console.log('== signing out in the second window ==');
  {
    const load = T1.loads;
    expect(await T2.signOut(), 'Petr signed out in the second window');
    const left = await E.cekej(() => T1.path() === '/login', 8000, 'the first window goes to the sign-in page');
    await sleep(800);
    expect(left, `the first window went to the sign-in page (${T1.path()})`);
    expect(/Přihlášení přestalo platit/.test(await T1.text()), 'and says why');
    await sleep(2500);
    expect(T1.loads === load + 1, `once (loads ${T1.loads - load})`);
    if (!left) { // what it looked like before: signed out, the page still open and empty
      await T1.page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' }).catch(() => {});
    }
  }

  console.log('== the change meets a colleague\'s one just as Anna signs out in the second window ==');
  {
    T1.refuse = (q) => q.url().includes('/api/realtime'); // nothing announces the colleague's change
    await T1.signIn(ANNA); await T1.openMap();
    await T2.page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
    const now = await db(), before = E.uzel(now, 'k2').position;
    const nodes = now.nodes.map((n) => (n.id === 'k1' ? { ...n, data: { ...n.data, title: 'Krok od Petra' } } : n));
    expect((await inst.api('PATCH', `/api/collections/goalmaps/records/${map.id}`, { token: p, body: { nodes } })).status === 200, 'premise: Petr renamed his step meanwhile');
    await T2.page.click('[data-user-menu]'); await T2.page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 8000 });
    await T1.dragCard();
    await T2.signOut(true);
    expect(await E.cekej(() => T1.path() === '/login', 10000, 'the sign-in page'), `the first window went to the sign-in page (${T1.path()})`);
    const after = await db(), at = E.uzel(after, 'k2').position;
    expect(E.nazev(after, 'k1') === 'Krok od Petra' && (at.x !== before.x || at.y !== before.y), `both changes are stored (${E.nazev(after, 'k1')}; the card ${at.x === before.x && at.y === before.y ? 'did NOT move' : 'moved'})`);
    T1.refuse = null;
  }

  console.log('== the change could not be stored: the browser asks, the page can stay and send it again ==');
  {
    await T1.signIn(ANNA); await T1.openMap();
    await T2.fillSignIn(PETR);
    const before = E.uzel(await db(), 'k2').position, load = T1.loads;
    T1.refuse = (q) => q.method() === 'PATCH'; T1.stay = true; T1.asked = 0;
    await T1.dragCard();
    await T2.submit();
    expect(await E.cekej(() => T1.asked > 0, 10000, 'the question of the browser') && T1.loads === load, `the browser asks before the page goes (${T1.asked}×)`);
    T1.refuse = null; const from = T1.sent.length;
    const again = await T1.page.$('[data-testid="save-error"] button'); if (again) await again.click().catch(() => {});
    const stored = await E.cekej(async () => { const at = E.uzel(await db(), 'k2').position; return at.x !== before.x || at.y !== before.y; }, 9000, 'the card in the database');
    const writes = T1.sent.slice(from).filter((q) => q.method === 'PATCH');
    expect(stored && writes.length > 0 && writes.every((q) => q.who === 'Anna'), `the page stayed and "Try again" stores the change, as Anna's (${writes.map((q) => q.who).join(', ') || 'nothing sent'})`);
    T1.stay = false; await sleep(600);
    await T1.comeBack();
    expect(await E.cekej(async () => T1.path() === '/' && (await projects(T1)) === 'Petrův projekt', 10000, 'starts again'), `then the tab starts again as Petr (${T1.path()}, ${await projects(T1)})`);
    await T2.signOut(); await sleep(500);
  }

  console.log('== a text typed in an open window: the first tab asks before it starts again ==');
  {
    await T1.signIn(ANNA); await T1.openMap();
    await T2.fillSignIn(PETR);
    await T1.typeInWindow('Rozepsaný název');
    const from = T1.sent.length, load = T1.loads;
    await T2.submit();
    const asks = await T1.asks();
    expect(asks && T1.loads === load, `it asks first (${(await T1.question()).slice(0, 60) || 'no question'})`);
    if (asks) { await T1.answer(false); await sleep(500); }
    expect((await T1.windowText()) === 'Rozepsaný název', `"Copy it first": the window and the text stay (${JSON.stringify(await T1.windowText())})`);
    if (await T1.windowText()) await T1.saveWindow();
    expect(await E.cekej(async () => E.nazev(await db(), 'k1') === 'Rozepsaný název', 8000, 'the text in the database'), `Anna can still save it (${E.nazev(await db(), 'k1')})`);
    const writes = T1.sent.slice(from).filter((q) => q.load === load && q.method === 'PATCH');
    expect(writes.length > 0 && writes.every((q) => q.who === 'Anna'), `under her name (${writes.map((q) => q.who).join(', ') || 'nothing sent'})`);
    const exported = await T1.exportData(from);
    expect(exported === 'Anna 200', `"Download all my data" on that page downloads hers, not Petr's (${exported})`);
    await T1.comeBack();
    expect(await E.cekej(async () => T1.path() === '/' && (await projects(T1)) === 'Petrův projekt', 10000, 'starts again'), `coming back to the tab with nothing open starts it again as Petr (${T1.path()}, ${await projects(T1)})`);
  }

  console.log('== the same with a sign-out: the text can be copied, nothing leaves the page any more ==');
  {
    await T2.signOut(); await sleep(500);
    await T1.signIn(ANNA); await T1.openMap();
    await T2.page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
    await T1.typeInWindow('Text po odhlášení');
    const load = T1.loads;
    await T2.signOut();
    const asks = await T1.asks();
    expect(asks && T1.loads === load, 'it asks first');
    if (asks) { await T1.answer(false); await sleep(500); }
    expect((await T1.windowText()) === 'Text po odhlášení', `the text stays on the screen (${JSON.stringify(await T1.windowText())})`);
    const from = T1.sent.length;
    await T1.comeBack();
    const again = await T1.asks(6000);
    expect(again, 'coming back to the tab asks again');
    if (again) await T1.answer(true);
    expect(await E.cekej(() => T1.path() === '/login', 8000, 'the sign-in page'), `"Load again" goes to the sign-in page (${T1.path()})`);
    const late = T1.sent.slice(from).filter((q) => q.load === load);
    expect(late.length === 0, `after the sign-out nothing left the page (${late.map((q) => `${q.who}: ${q.method} ${q.path}`).slice(0, 3).join('; ') || 'nothing'})`);
    expect(E.nazev(await db(), 'k1') !== 'Text po odhlášení', 'and nothing was stored');
  }

  console.log('== signed out, the text still open — and the same person signs in again ==');
  {
    await T1.signIn(ANNA); await T1.openMap();
    await T2.page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
    await T1.typeInWindow('Text po návratu');
    const load = T1.loads;
    await T2.signOut();
    if (await T1.asks()) { await T1.answer(false); await sleep(500); }
    await T2.signIn(ANNA);
    await T1.saveWindow();
    expect(await E.cekej(async () => E.nazev(await db(), 'k1') === 'Text po návratu', 8000, 'the text in the database') && T1.loads === load,
      `the first window goes on where it was and saves the text (${E.nazev(await db(), 'k1')}, loads ${T1.loads - load})`);
  }

  console.log('== two tabs of one window: the hidden one starts again when somebody looks at it ==');
  {
    const A1 = await openTab('tab');
    await A1.signIn(ANNA);
    await A1.page.goto(`${inst.base}/admin/users?oddil=org`, { waitUntil: 'networkidle2' });
    await A1.page.waitForSelector('#org-name', { visible: true, timeout: 15000 });
    await A1.page.click('#org-name', { clickCount: 3 }); await A1.page.keyboard.type('Rozepsaná firma');
    const A2 = await openTab('tab');
    const from = A1.sent.length, load = A1.loads;
    await A2.signIn(PETR); await sleep(1500);
    expect(await A1.page.evaluate(() => document.hidden), 'premise: the first tab is hidden behind the second one');
    expect(A1.loads === load && (await A1.page.evaluate(() => document.querySelector('#org-name')?.value)) === 'Rozepsaná firma', `it does not start again behind the person's back (loads ${A1.loads - load})`);
    await A1.page.evaluate(() => window.dispatchEvent(new Event('kb-native-resume'))); await sleep(800); // whatever a hidden page asks for
    const foreign = A1.sent.slice(from).filter((q) => q.who !== 'Anna');
    expect(foreign.length === 0, `what it sends meanwhile goes as Anna (${foreign.map((q) => `${q.who}: ${q.method} ${q.path}`).slice(0, 3).join('; ') || 'nothing under another name'})`);
    await A1.page.bringToFront();
    const asks = await A1.asks();
    expect(asks, 'a form of the page with a text being typed: coming back to the tab asks first');
    if (asks) await A1.answer(true);
    expect(await E.cekej(async () => A1.path() === '/' && (await projects(A1)) === 'Petrův projekt', 10000, 'starts again'), `"Load again" starts it again as Petr (${A1.path()}, ${await projects(A1)})`);

    // a link from an e-mail (a new password) was open there: its address must survive, and the page must work
    await A1.page.goto(`${inst.base}/reset-password?token=abc`, { waitUntil: 'networkidle2' });
    await A2.page.bringToFront(); await A2.signIn(ANNA);
    await A1.page.bringToFront(); await sleep(2500);
    expect(A1.page.url() === `${inst.base}/reset-password?token=abc`, `a page for a new password keeps its address (${A1.page.url().replace(inst.base, '')})`);
    await A1.fillSignIn(PETR); // she is signed in and looks at the sign-in form…
    await A2.page.bringToFront(); await A2.page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' }); await A2.signOut(); // …and signs out next to it
    await A1.page.bringToFront(); await sleep(800);
    await A1.submit();
    expect(await E.cekej(async () => A1.path() === '/' && (await projects(A1)) === 'Petrův projekt', 10000, 'signed in'), `the sign-in form of the first tab still works after a sign-out in the second one (${A1.path()}, ${await projects(A1)})`);
    await A1.page.close(); await A2.page.close();
  }

  console.log('== the same person in both windows: a renewed sign-in reloads nobody ==');
  {
    await T1.signIn(ANNA); await sleep(1000);
    const load = T1.loads, token = await T1.page.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
    await sleep(1100); // the renewed token differs by its time of issue
    await T2.page.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' }); await sleep(2500);
    const renewed = await T1.page.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')).token);
    expect(renewed !== token, 'premise: the second window renewed the sign-in');
    expect(T1.loads === load && T1.path() === '/' && (await projects(T1)) === 'Annin projekt', `the first window stays as it was (loads ${T1.loads - load}, ${await projects(T1)})`);
  }

  const real = chyby.filter((c) => !/favicon|ResizeObserver|status of (4\d\d|503)|ClientResponseError 503|User auth check failed/.test(c));
  expect(real.length === 0, `the console is clean (${real.slice(0, 2).join(' | ').slice(0, 240) || 'no errors'})`);
}, { nazev: 'UI-TWO-TABS-SIGN-IN' });
