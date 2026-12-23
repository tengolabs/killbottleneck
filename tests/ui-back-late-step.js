// UI e2e: a window closed by its own button never takes the person off the page — even on a slow device.
//
// A window (dialog, panel) opened in the app owns one "guard" entry of the browser history, so
// the phone's back closes it. Closed by its own button, the app steps over that guard by itself
// (history.go(-1)). The step is asynchronous and the app waited for it one second; on a busy
// device it arrives later, and it was then read as the person's own "back" from a leftover
// guard and carried on with ANOTHER back — the page left by itself (the lite view fell back to
// Home right after its start; ui-relax fell on it now and then under a full regression).
// The delay is forged here: the page's history.go waits before it really goes.
//   1) the control: without a delay closing a window keeps the page;
//   2) a step 1.6 s late: the page stays, the history is one clean entry (one back = Home);
//   3) the same and a second window opened before the late step lands: it stays open, the
//      page stays, back closes the window first and only then leaves.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ui-back-late-step.js
const H = require('./_harness');
const { expect, sleep } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-back-late', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register('me@late.cz', { name: 'Me Tester' });
  const T = await inst.login('me@late.cz');
  const base = { status: 'todo', description: '', collapsed: false, color: '', nodeType: 'normal', goalType: '', apexText: '', deadline: '', owner: 'me@late.cz' };
  const nodes = [{ id: 'R', type: 'apexNode', position: { x: 0, y: 0 }, data: { ...base, nodeType: 'apex', apexText: 'Project', title: 'Project' } }];
  const edges = [];
  for (let i = 0; i < 4; i++) { nodes.push({ id: `s${i}`, type: 'goalNode', position: { x: i * 240, y: 200 }, data: { ...base, title: `Step number ${i}` } }); edges.push({ id: `e${i}`, source: 'R', target: `s${i}` }); }
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T, body: { title: 'Project', nodes, edges } })).json;
  expect(!!map.id, 'a project with steps');

  const { page } = await H.browser({ viewport: { width: 1400, height: 800 } });
  await page.evaluateOnNewDocument((tk) => {
    localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} }));
    localStorage.setItem('kb-lang', 'en'); localStorage.setItem('kb-mode', 'full');
    localStorage.setItem('kb-tasks-view', 'table'); localStorage.setItem('kb-collapsed-projects', '[]');
    // the forged slow device: the app's own history step really starts `__goDelay` ms later
    const go = window.history.go.bind(window.history);
    window.history.go = (n) => { const d = Number(sessionStorage.getItem('goDelay') || 0); if (d) setTimeout(() => go(n), d); else go(n); };
    const back = window.history.back.bind(window.history);
    window.history.back = () => { const d = Number(sessionStorage.getItem('backDelay') || 0); if (d) setTimeout(back, d); else back(); };
  }, T);
  const TABLE = '[data-testid="obsah"] table tbody';
  const start = async (delay) => {
    await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
    await page.evaluate((d) => sessionStorage.setItem('goDelay', String(d)), delay);
    // Tasks as the next entry of the history: Home stays under it
    await page.goto(`${inst.base}/tasks`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction((sel) => document.querySelectorAll(`${sel} > tr`).length >= 4, { timeout: 30000 }, TABLE);
    await sleep(800);
  };
  const openStep = async (i) => {
    await page.evaluate((sel, tt) => { const tr = [...document.querySelectorAll(`${sel} > tr`)].find((r) => (r.textContent || '').includes(tt)); tr.querySelector('button svg.lucide-pencil').closest('button').click(); }, TABLE, `Step number ${i}`);
    await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
    await sleep(400);
  };
  const dialogs = () => page.evaluate(() => document.querySelectorAll('[role="dialog"]').length);
  const path = () => page.evaluate(() => location.pathname);
  const closeByKey = async () => { await page.keyboard.press('Escape'); await sleep(300); };

  console.log('== the control: no delay ==');
  await start(0);
  await openStep(0);
  await closeByKey();
  await sleep(2500);
  expect((await dialogs()) === 0 && (await path()) === '/tasks', `the window is closed and the page stays (${await path()})`);
  await page.goBack({ waitUntil: 'networkidle2' }).catch(() => {});
  await sleep(800);
  expect((await path()) === '/', `one back leaves to Home (${await path()})`);

  console.log('== the app\'s own step arrives 1.6 s late ==');
  await start(1600);
  await openStep(1);
  await closeByKey();
  await sleep(4000); // the wait of 1 s ran out, then the step landed
  expect((await dialogs()) === 0, 'the window is closed');
  expect((await path()) === '/tasks', `the page did NOT leave by itself (${await path()})`);
  await page.evaluate(() => sessionStorage.setItem('goDelay', '0'));
  await page.goBack({ waitUntil: 'networkidle2' }).catch(() => {});
  await sleep(800);
  expect((await path()) === '/', `and one back leaves to Home — no leftover entry (${await path()})`);

  console.log('== a second window opened before the late step lands ==');
  await start(1600);
  await openStep(2);
  await closeByKey();
  await sleep(1200); // the wait ran out, the step is still on its way
  await openStep(3);
  await sleep(3000); // the late step landed under the open window
  expect((await dialogs()) === 1 && (await path()) === '/tasks', `the second window stays open on the same page (${await dialogs()} open, ${await path()})`);
  await page.evaluate(() => sessionStorage.setItem('goDelay', '0'));
  await page.goBack().catch(() => {});
  await sleep(1500);
  expect((await dialogs()) === 0 && (await path()) === '/tasks', `back closes the window and keeps the page (${await dialogs()} open, ${await path()})`);
  await page.goBack({ waitUntil: 'networkidle2' }).catch(() => {});
  await sleep(1000);
  expect((await path()) === '/', `the next back leaves to Home (${await path()})`);

  // A window left by a navigation of the app (the step window's "show in the map") leaves its history entry
  // behind. Back from the new page lands on that leftover and the app steps over it by itself — that step late:
  for (const delay of [0, 1500]) {
    console.log(`== back over a leftover entry of a closed window, the app's step ${delay ? `${delay} ms late` : 'in time (the control)'} ==`);
    await start(0);
    await openStep(delay ? 1 : 0);
    await page.evaluate(() => document.querySelector('[role="dialog"] .kb-window-foot button svg.lucide-external-link').closest('button').click());
    const left = await page.waitForFunction(() => location.pathname !== '/tasks', { timeout: 15000 }).then(() => true, () => false);
    expect(left, `"show in the map" leaves Tasks (${await path()})`);
    await sleep(2500);
    await page.evaluate((d) => sessionStorage.setItem('backDelay', String(d)), delay);
    await page.goBack().catch(() => {});
    await sleep(delay + 2500);
    expect((await path()) === '/tasks', `back returns to Tasks and stays there (${await path()})`);
    expect((await dialogs()) === 0, 'no window is open');
    await page.evaluate(() => sessionStorage.setItem('backDelay', '0'));
    await page.goBack({ waitUntil: 'networkidle2' }).catch(() => {});
    await sleep(1000);
    expect((await path()) === '/', `the next back leaves to Home (${await path()})`);
  }
}, { nazev: 'UI-BACK-LATE-STEP' });
