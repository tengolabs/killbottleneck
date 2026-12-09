// UI e2e: after a row action the Tasks page shows the server's state of the OTHER steps too.
//
// A row action (status, person, plan, …) is one small request for one step
// (/api/kb/node-update) and the page puts the stored step into its list at once. The rest of
// the list is what the page read earlier — a colleague's change made meanwhile would stay
// unseen (a parent "waiting" for a sub-step the colleague has already ticked). The page
// therefore re-reads the projects quietly after its own action (hooks/useLiveReload.js
// reloadAfterOwnChange). The live channel is BLOCKED here: with it the change would arrive by
// itself and the suite would hold nothing.
//   1) a colleague's change is not seen while nothing happens (the test's own control);
//   2) my row action on ANOTHER step → within a few seconds the colleague's change is seen;
//   3) nothing blinks and nothing is thrown away: the rows never disappear, the scroll
//      position, the search field and an opened step window stay;
//   4) the action itself stays one small request; one quiet re-read follows.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ui-row-action-fresh.js
const H = require('./_harness');
const { expect, sleep } = H;

const TABLE = '[data-testid="obsah"] table tbody';
const rowOf = (page, title) => page.evaluateHandle((sel, tt) => [...document.querySelectorAll(`${sel} > tr`)].find((r) => ((r.querySelector('td:nth-child(2) span.text-sm') || {}).textContent || '') === tt) || null, TABLE, title);
const hasRow = (page, title) => page.evaluate((sel, tt) => [...document.querySelectorAll(`${sel} > tr`)].some((r) => (r.textContent || '').includes(tt)), TABLE, title);

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-row-fresh', env: { KB_UVODNI_MAPA: 0 } });
  const api = inst.api;
  await inst.register('me@fresh.cz', { name: 'Me Tester' });
  await inst.register('colleague@fresh.cz', { name: 'Colleague Tester' });
  const T = await inst.login('me@fresh.cz');
  const TC = await inst.login('colleague@fresh.cz');
  const base = { status: 'todo', description: '', collapsed: false, color: '', nodeType: 'normal', goalType: '', apexText: '', deadline: '', owner: '' };
  const nodes = [{ id: 'R', type: 'apexNode', position: { x: 0, y: 0 }, data: { ...base, nodeType: 'apex', apexText: 'Shared project', title: 'Shared project' } }];
  const edges = [];
  const add = (id, title, parent, data) => { nodes.push({ id, type: 'goalNode', position: { x: nodes.length * 240, y: 200 }, data: { ...base, title, ...data } }); edges.push({ id: `e-${id}`, source: parent, target: id }); };
  add('P', 'Parent waiting for its part', 'R', { owner: 'me@fresh.cz', waitForChildren: true });
  add('C', 'Part of the colleague', 'P', { owner: 'colleague@fresh.cz' });
  add('M', 'My other step', 'R', { owner: 'me@fresh.cz' });
  for (let i = 0; i < 40; i++) add(`f${i}`, `Filler step ${String(i).padStart(2, '0')}`, 'R', {});
  const map = (await api('POST', '/api/collections/goalmaps/records', { token: T, body: { title: 'Shared project', nodes, edges } })).json;
  const shared = await api('POST', '/api/kb/share', { token: T, body: { action: 'share', mapId: map.id, email: 'colleague@fresh.cz', permission: 'edit', quiet: true } });
  expect(!!map.id && shared.status === 200, `a project shared with a colleague for editing (${shared.status})`);
  const stored = async (id) => ((await api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: T })).json.nodes || []).find((n) => n.id === id);
  const colleague = (nodeId, data) => api('POST', '/api/kb/node-update', { token: TC, body: { mapId: map.id, nodeId, data } });

  const { page, chyby: errors } = await H.browser({ viewport: { width: 1400, height: 700 } });
  await page.evaluateOnNewDocument((tk) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); localStorage.setItem('kb-lang', 'en'); localStorage.setItem('kb-tasks-view', 'table'); localStorage.removeItem('kb-collapsed-projects'); }, T);
  // no live channel: what the page shows of other people's work is only what it reads itself
  const cdp = await page.target().createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs', { urls: ['*/api/realtime*'] });
  const sent = [];
  page.on('request', (rq) => { if (rq.url().includes('/api/')) sent.push({ method: rq.method(), url: rq.url().replace(inst.base, ''), bytes: (rq.postData() || '').length, at: Date.now() }); });
  for (let attempt = 0; ; attempt++) {
    await page.goto(`${inst.base}/tasks`, { waitUntil: 'domcontentloaded' });
    try { await page.waitForFunction((sel) => document.querySelectorAll(`${sel} > tr`).length >= 40, { timeout: 20000 }, TABLE); break; } catch (e) { if (attempt) throw e; }
  }
  await sleep(1500);

  console.log('== the control: without the live channel a colleague\'s change stays unseen ==');
  let r = await colleague('C', { status: 'done', title: 'Part of the colleague — finished' });
  expect(r.status === 200, `the colleague finishes and renames the sub-step through the API (${r.status})`);
  await sleep(4000);
  expect(!(await hasRow(page, 'Part of the colleague — finished')), 'four seconds later the page still shows the old state (nothing told it)');

  console.log('== my row action on another step ==');
  // a state the re-read must not throw away: a search, a scroll position, the rows themselves
  await page.evaluate(() => { window.__minRows = 1e9; const tb = document.querySelector('[data-testid="obsah"] table tbody'); window.__watch = setInterval(() => { window.__minRows = Math.min(window.__minRows, tb.isConnected ? tb.querySelectorAll(':scope > tr').length : 0); }, 20); });
  await page.evaluate(() => document.scrollingElement.scrollTo(0, 260));
  await sleep(500);
  const before = await page.evaluate((sel) => ({ y: Math.round(document.scrollingElement.scrollTop), rows: document.querySelectorAll(`${sel} > tr`).length }), TABLE);
  sent.length = 0;
  const t0 = Date.now();
  const row = await rowOf(page, 'My other step');
  await (await row.asElement().$('td:first-child button')).click();
  let seenAfter = 0;
  for (let i = 0; i < 80 && !seenAfter; i++) { if (await hasRow(page, 'Part of the colleague — finished')) seenAfter = Date.now() - t0; else await sleep(100); }
  expect((await stored('M')).data.status === 'in_progress', 'my click changed my step on the server');
  expect(seenAfter > 0 && seenAfter < 8000, `the colleague's change is on the page ${(seenAfter / 1000).toFixed(1)} s after my click (limit 8 s)`);
  await sleep(1200);
  const after = await page.evaluate((sel) => ({ y: Math.round(document.scrollingElement.scrollTop), rows: document.querySelectorAll(`${sel} > tr`).length, min: window.__minRows }), TABLE);
  await page.evaluate(() => clearInterval(window.__watch));
  expect(after.min >= before.rows - 1 && after.rows === before.rows, `the table never emptied while it re-read (${before.rows} rows before, never under ${after.min}, ${after.rows} after)`);
  expect(Math.abs(after.y - before.y) <= 2, `the scroll position stayed (${before.y} → ${after.y} px)`);
  const posts = sent.filter((x) => x.method !== 'GET');
  const reads = sent.filter((x) => x.method === 'GET' && /\/api\/collections\/goalmaps\/records/.test(x.url));
  expect(posts.length === 1 && /\/api\/kb\/node-update$/.test(posts[0].url) && posts[0].bytes < 400, `the action itself is one small request (${posts.map((x) => `${x.method} ${x.url} ${x.bytes} B`).join(', ')})`);
  expect(reads.length >= 1 && reads.length <= 2 && reads.every((x) => x.at >= posts[0].at), `one quiet re-read of the projects follows it (${reads.length} request${reads.length === 1 ? '' : 's'}: the list without and with the steps)`);
  console.log(`     requests after the click: ${sent.map((x) => `${x.method} ${x.url.split('?')[0]}`).join(' · ')}`);

  console.log('== an opened step window survives the re-read ==');
  r = await colleague('C', { title: 'Part of the colleague — second change' });
  const mine = await rowOf(page, 'My other step');
  await mine.asElement().hover();
  await (await mine.asElement().$('td:nth-child(2) button.shrink-0')).click(); // the pencil next to the title
  let dialog = null;
  try { dialog = await page.waitForSelector('[role="dialog"]', { timeout: 5000 }); } catch (e) { /* asserted below */ }
  expect(!!dialog, 'the step window opens from the pencil of the row');
  if (dialog) {
    // a second row action is not reachable under the window — the page's own signal does the same
    await page.evaluate(() => window.dispatchEvent(new Event('kb-map-changed')));
    let seen = false;
    for (let i = 0; i < 80 && !seen; i++) { seen = await hasRow(page, 'Part of the colleague — second change'); if (!seen) await sleep(100); }
    expect(seen, 'the list behind the window is re-read');
    expect(!!(await page.$('[role="dialog"]')), 'and the window stays open');
  }
  console.log('== a sub-step added from a row: one small request, nothing of the project sent back ==');
  await page.keyboard.press('Escape');
  await sleep(600);
  sent.length = 0;
  const parentRow = (await rowOf(page, 'My other step')).asElement();
  await parentRow.hover();
  const plus = await parentRow.evaluateHandle((r) => [...r.querySelectorAll('button')].find((b) => /podúkol/i.test(b.getAttribute('title') || b.getAttribute('aria-label') || '')) || null);
  expect(!!plus.asElement(), 'the row has its "+" for a sub-step');
  if (plus.asElement()) {
    await plus.asElement().click();
    let opened = null;
    try { opened = await page.waitForSelector('[role="dialog"]', { timeout: 8000 }); } catch (e) { /* asserted below */ }
    expect(!!opened, 'the window of the new sub-step opens');
    await sleep(1500);
    const now = (await api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: T })).json;
    const child = now.nodes.find((n) => n.data && n.data.title === 'Nový podúkol');
    expect(!!child && now.edges.some((e) => e.source === 'M' && e.target === child.id), 'the sub-step is in the project on the server, under my step');
    expect(!!child && !now.nodes.some((n) => n.id !== child.id && n.type !== 'note' && Math.round(n.position.x) === Math.round(child.position.x) && Math.round(n.position.y) === Math.round(child.position.y)), 'and lies on a spot of its own on the map');
    const writes = sent.filter((x) => x.method !== 'GET');
    const adds = writes.filter((x) => /\/api\/kb\/node-add$/.test(x.url));
    const wholeProject = writes.filter((x) => /\/api\/collections\/goalmaps\/records/.test(x.url));
    expect(adds.length === 1 && adds[0].bytes < 300 && wholeProject.length === 0, `the addition is one small request, the project is not sent back (${writes.map((x) => `${x.method} ${x.url.split('?')[0]} ${x.bytes} B`).join(', ')})`);
    await page.keyboard.press('Escape');
    await sleep(800);
    expect(await hasRow(page, 'Nový podúkol'), 'the new sub-step is a row of the table');
  }

  console.log('== stashing a step from its row: one small request, nothing of the project sent back ==');
  await page.keyboard.press('Escape');
  await sleep(600);
  sent.length = 0;
  const victim = (await rowOf(page, 'My other step')).asElement();
  await victim.hover();
  const stashBtn = await victim.evaluateHandle((r) => [...r.querySelectorAll('button')].find((b) => /Odložit/.test(b.getAttribute('title') || b.getAttribute('aria-label') || '')) || null);
  expect(!!stashBtn.asElement(), 'the row has its stash icon');
  if (stashBtn.asElement()) {
    await stashBtn.asElement().click();
    const yes = await page.waitForSelector('[data-testid="potvrzeni-dialog"][data-state="open"] [data-testid="potvrzeni-ano"]', { timeout: 5000 }).catch(() => null);
    expect(!!yes, 'the app asks first (it cannot be taken back here)');
    if (yes) await yes.click();
    let gone = false;
    // the stashed idea may show under the same title; a row of a project's step is the one with the "+" for a sub-step
    const stepRows = () => page.evaluate((sel) => [...document.querySelectorAll(`${sel} > tr`)].filter((r) => ((r.querySelector('td:nth-child(2) span.text-sm') || {}).textContent || '') === 'My other step' && [...r.querySelectorAll('button')].some((b) => /podúkol/i.test(b.getAttribute('title') || ''))).length, TABLE);
    for (let i = 0; i < 80 && !gone; i++) { gone = (await stepRows()) === 0; if (!gone) await sleep(100); }
    expect(gone, 'the row of the step leaves the table');
    await sleep(1500);
    expect(!(await stored('M')), 'the step is out of the project on the server');
    const ideas = (await api('GET', '/api/collections/buffer_nodes/records?perPage=50', { token: T })).json.items || [];
    expect(ideas.filter((i) => i.title === 'My other step').length === 1, `and is in the buffer once (${ideas.map((i) => i.title).join(', ')})`);
    const writes = sent.filter((x) => x.method !== 'GET');
    const removal = writes.filter((x) => /\/api\/kb\/node-update$/.test(x.url));
    const wholeProject = writes.filter((x) => /\/api\/collections\/goalmaps\/records/.test(x.url));
    expect(removal.length === 1 && removal[0].bytes < 200 && wholeProject.length === 0, `the removal is one small request, the project is not sent back (${writes.map((x) => `${x.method} ${x.url.split('?')[0]} ${x.bytes} B`).join(', ')})`);
    expect(await hasRow(page, 'Part of the colleague — second change'), "the colleague's steps stay in the table");
  }
  expect(errors.filter((e) => !/realtime|ERR_BLOCKED_BY_CLIENT|Failed to load resource/i.test(e)).length === 0, `the console is clean apart from the blocked live channel (${errors.length}${errors.length ? ': ' + errors[0].slice(0, 140) : ''})`);
}, { nazev: 'UI-ROW-ACTION-FRESH' });
