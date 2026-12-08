// UI e2e: the Tasks table draws in full only the rows near the screen (whole-app analysis 5, C4; wave 5 "speed").
//
// A row far from the screen is LIGHT (its title in a row of the same height, nothing else) and turns full for
// good when it comes within one screen of the viewport (components/tasks/table/RowWindow.jsx). The table used to
// draw ~60 elements for every row of every project at once. What must keep working, and is held here:
//   1) fewer full rows than rows, nothing light on the screen, far fewer elements on the page;
//   2) the browser's "find on page" still finds a task far below (a light row keeps the title as text);
//   3) scrolling fills the rows in before they are seen, the page does not change its length, the columns stay put;
//   4) a row that started light works like any other: status, person, "open in the map";
//   5) sorting, the search field, collapsing a project and a branch;
//   6) the keyboard: Tab walks row by row and never skips one;
//   7) the row for a new step at the end of a long project; a link narrowed to one step (?map=&node=);
//   8) printing draws every row; without IntersectionObserver every row is full from the start.
// The table has no dragging (the board and the timeline do — they are not touched by this change).
const H = require('./_harness');
const { expect, sleep } = H;

const pad = (n) => String(n).padStart(3, '0');
// a project of `count` steps: a top node, 10 branches, the rest spread under the branches
const project = (title, prefix, count) => {
  const base = { status: 'todo', description: '', collapsed: false, color: '', nodeType: 'normal', goalType: '', apexText: '', deadline: '', owner: '' };
  const nodes = [{ id: `${prefix}-top`, type: 'apexNode', position: { x: 0, y: 0 }, data: { ...base, nodeType: 'apex', apexText: `${title} top`, title: `${title} top` } }];
  const edges = [];
  for (let i = 1; i < count; i++) {
    const id = `${prefix}-${pad(i)}`;
    const parent = i <= 10 ? `${prefix}-top` : `${prefix}-${pad(((i - 11) % 10) + 1)}`;
    nodes.push({ id, type: 'goalNode', position: { x: (i % 10) * 260, y: 200 + Math.floor(i / 10) * 160 }, data: { ...base, title: `${prefix} step ${pad(count - i)}` } });
    edges.push({ id: `e-${id}`, source: parent, target: id });
  }
  return { title, nodes, edges };
};
const TABLE = '[data-testid="obsah"] table tbody';
const counts = (page) => page.evaluate((sel) => {
  const rows = [...document.querySelectorAll(`${sel} > tr`)];
  const onScreen = rows.filter((r) => { const b = r.getBoundingClientRect(); return b.bottom > 0 && b.top < window.innerHeight; });
  return { rows: rows.length, light: rows.filter((r) => r.hasAttribute('data-row-light')).length, lightOnScreen: onScreen.filter((r) => r.hasAttribute('data-row-light')).length,
    onScreen: onScreen.length, elements: document.getElementsByTagName('*').length, height: document.scrollingElement.scrollHeight };
}, TABLE);
const titles = (page) => page.evaluate((sel) => [...document.querySelectorAll(`${sel} > tr`)].map((r) => (r.querySelector('td:nth-child(2) span.text-sm') || {}).textContent || '').filter(Boolean), TABLE);
const settle = async (page) => { await sleep(350); await page.waitForFunction((sel) => ![...document.querySelectorAll(`${sel} > tr[data-row-light]`)].some((r) => { const b = r.getBoundingClientRect(); return b.bottom > 0 && b.top < window.innerHeight; }), { timeout: 5000 }, TABLE).catch(() => {}); await sleep(150); };
const rowOf = (page, title) => page.evaluateHandle((sel, tt) => [...document.querySelectorAll(`${sel} > tr`)].find((r) => ((r.querySelector('td:nth-child(2) span.text-sm') || {}).textContent || '') === tt) || null, TABLE, title);
const scrollTo = async (page, title) => { await page.evaluate((sel, tt) => { const r = [...document.querySelectorAll(`${sel} > tr`)].find((x) => ((x.querySelector('td:nth-child(2) span.text-sm') || {}).textContent || '') === tt); if (r) r.scrollIntoView({ block: 'center' }); }, TABLE, title); await settle(page); };
const columnX = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="obsah"] table thead th')].map((th) => Math.round(th.getBoundingClientRect().left)));

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-ukoly-okno', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register('rows@example.com', { name: 'Rows Tester' });
  const T = await inst.login('rows@example.com');
  const big = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T, body: project('Alpha long project', 'A', 181) })).json;
  const small = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T, body: project('Beta short project', 'B', 21) })).json;
  expect(!!big.id && !!small.id, `two projects are created (181 and 21 steps)`);
  const stored = async (mapId, nodeId) => ((await inst.api('GET', `/api/collections/goalmaps/records/${mapId}`, { token: T })).json.nodes || []).find((n) => n.id === nodeId);

  const { page, chyby: errors, novaStranka: newPage } = await H.browser({ viewport: { width: 1400, height: 900 } });
  const signIn = (p) => p.evaluateOnNewDocument((tk) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); localStorage.setItem('kb-lang', 'en'); localStorage.setItem('kb-tasks-view', 'table'); localStorage.removeItem('kb-collapsed-projects'); }, T);
  const open = async (p, path = '/tasks', minRows = 6) => {
    // one more try: a container started elsewhere on the machine changes the host's network and Chrome drops
    // the requests under way (ERR_NETWORK_CHANGED, see _harness.js) — the page then stays without its data
    for (let attempt = 0; ; attempt++) {
      await p.goto(`${inst.base}${path}`, { waitUntil: 'domcontentloaded' });
      try { await p.waitForFunction((sel, n) => document.querySelectorAll(`${sel} > tr`).length >= n, { timeout: 20000 }, TABLE, minRows); break; } catch (e) {
        console.log(`  … the table did not come (attempt ${attempt + 1}): ${await p.evaluate(() => `${window.location.pathname} | ${(document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 160)}`).catch(() => '?')} | console: ${errors.slice(-2).join(' | ').slice(0, 300) || 'clean'}`);
        if (attempt) throw e;
      }
    }
    await settle(p);
  };
  await signIn(page);

  console.log('== the table as it opens ==');
  await open(page);
  let c = await counts(page);
  // 202 step rows + 2 project headers + 1 gap + 2 rows for a new step
  expect(c.rows === 207, `every row of both projects is in the table (${c.rows})`);
  expect(c.light >= 100 && c.light < c.rows, `the rows far from the screen are light (${c.light} of ${c.rows})`);
  expect(c.onScreen >= 5 && c.lightOnScreen === 0, `nothing light on the screen (${c.onScreen} rows on it, ${c.lightOnScreen} light)`);
  expect(c.elements < 6500, `the page is made of far fewer elements than with every row full (${c.elements}; it was about 12 000)`);
  const start = c;
  const x0 = await columnX(page);

  console.log('== find on page ==');
  const found = await page.evaluate(() => { window.getSelection().removeAllRanges(); return window.find('A step 003'); });
  expect(found, 'the browser finds the title of a step far below');
  // window.find() selects the text but, unlike Ctrl+F, does not scroll a headless page — go where the match is
  await page.evaluate(() => { const n = window.getSelection().anchorNode; if (n && n.parentElement) n.parentElement.scrollIntoView({ block: 'center' }); });
  await settle(page);
  const hit = await rowOf(page, 'A step 003');
  expect(await hit.evaluate((r) => !!r && !r.hasAttribute('data-row-light') && r.getBoundingClientRect().top < window.innerHeight), 'and the row of the match, once on the screen, is a full row');

  console.log('== scrolling ==');
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle(page);
  const steps = Math.ceil(start.height / 700);
  let lightSeen = 0;
  for (let i = 1; i <= steps; i++) {
    await page.evaluate((y) => window.scrollTo(0, y), i * 700);
    await sleep(120);
    lightSeen += (await counts(page)).lightOnScreen;
  }
  await settle(page);
  c = await counts(page);
  expect(lightSeen === 0, `scrolling by a screen at a time never shows a light row (${lightSeen})`);
  expect(c.light === 0, `after the whole table was scrolled through every row is full (${c.light} light)`);
  // a light row has the usual height of a full one; single rows differ by a pixel or two (a badge, a second line)
  expect(Math.abs(c.height - start.height) <= start.height * 0.005, `the page keeps its length while the rows fill in (${start.height} → ${c.height} px)`);
  const x1 = await columnX(page);
  expect(x0.every((x, i) => Math.abs(x - x1[i]) <= 1), `the columns stay where they were (${x0.join(', ')} → ${x1.join(', ')})`);

  console.log('== a row that started light works ==');
  await open(page);
  expect(await (await rowOf(page, 'A step 004')).evaluate((r) => !!r && r.hasAttribute('data-row-light')), 'the step near the end of the long project starts light');
  await scrollTo(page, 'A step 004');
  let row = await rowOf(page, 'A step 004');
  expect(await row.evaluate((r) => !r.hasAttribute('data-row-light') && r.querySelectorAll('button').length >= 5), 'scrolled to, it is a full row with its buttons');
  await (await row.asElement().$('td:first-child button')).click();
  await sleep(900);
  expect((await stored(big.id, 'A-177')).data.status === 'in_progress', 'a click on its status changes the step on the server');
  row = await rowOf(page, 'A step 004');
  await (await row.asElement().$('[data-person-picker]')).click();
  await page.waitForSelector('[data-person-list] [data-email="rows@example.com"]', { timeout: 5000 });
  await page.click('[data-person-list] [data-email="rows@example.com"]');
  await sleep(1200);
  expect((await stored(big.id, 'A-177')).data.owner === 'rows@example.com', 'the person picker in the row assigns the step');

  console.log('== sorting ==');
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle(page);
  const before = await titles(page);
  await page.evaluate(() => [...document.querySelectorAll('[data-testid="obsah"] table thead th')].find((th) => /^(Task|Úkol)/.test(th.innerText.trim())).querySelector('button, [role="button"], span, div').click());
  await settle(page);
  let now = await titles(page);
  const branchKids = (list) => list.filter((x) => /^A step (0[0-9]{2}|1[0-6][0-9]|170)$/.test(x)); // children of the ten branches
  const kidsOf = (list, from, to) => list.slice(list.indexOf(from) + 1, list.indexOf(to));
  expect(now.length === before.length && now.join('|') !== before.join('|'), 'a click on the Task header reorders the rows');
  const firstBranch = kidsOf(now, 'A step 171', 'A step 172');
  expect(firstBranch.length === 17 && firstBranch.join('|') === [...firstBranch].sort().join('|'), `the steps of a branch are in the order of their names (${firstBranch.slice(0, 3).join(', ')}…)`);
  expect(branchKids(now).length === 170, 'no row was lost by sorting');
  c = await counts(page);
  expect(c.lightOnScreen === 0, 'what is on the screen after sorting is full');
  // back to the order of the map (third click)
  for (let i = 0; i < 2; i++) { await page.evaluate(() => [...document.querySelectorAll('[data-testid="obsah"] table thead th')].find((th) => /^(Task|Úkol)/.test(th.innerText.trim())).querySelector('button, [role="button"], span, div').click()); await settle(page); }
  expect((await titles(page)).join('|') === before.join('|'), 'the third click returns the order of the map');

  console.log('== search ==');
  const search = await page.$('[data-testid="obsah"] input[placeholder]');
  await search.click();
  await page.keyboard.type('A step 00', { delay: 30 });
  await settle(page);
  now = await titles(page);
  expect(now.filter((x) => /^A step 00[1-9]$/.test(x)).length === 9 && !now.some((x) => /^B step/.test(x)), `the search keeps the nine matching steps and drops the other project (${now.length} rows)`);
  c = await counts(page);
  expect(c.lightOnScreen === 0, 'the rows found are full');
  await search.click({ clickCount: 3 });
  await page.keyboard.press('Backspace');
  await settle(page);
  expect((await titles(page)).length === before.length, 'clearing the search brings every row back');

  console.log('== collapsing ==');
  const header = () => page.evaluateHandle((sel) => [...document.querySelectorAll(`${sel} > tr`)].find((r) => /Alpha long project/.test(r.innerText) && r.querySelector('td[colspan="6"]')), TABLE);
  await (await header()).asElement().click();
  await settle(page);
  now = await titles(page);
  expect(!now.some((x) => /^A step/.test(x)) && now.filter((x) => /^B step/.test(x)).length === 20, 'a click on the project header hides its rows, the other project stays');
  c = await counts(page);
  expect(c.lightOnScreen === 0, 'the other project moved up onto the screen and is full');
  await (await header()).asElement().click();
  await settle(page);
  expect((await titles(page)).length === before.length, 'and the second click brings them back');
  row = await rowOf(page, 'A step 180');
  await (await row.asElement().$('td:nth-child(2) button')).click();
  await settle(page);
  now = await titles(page);
  expect(now.length === before.length - 17, `collapsing a branch hides its 17 steps (${before.length - now.length})`);
  row = await rowOf(page, 'A step 180');
  await (await row.asElement().$('td:nth-child(2) button')).click();
  await settle(page);

  console.log('== keyboard ==');
  await open(page);
  const lightAtStart = (await counts(page)).light;
  await (await (await rowOf(page, 'Alpha long project top')).asElement().$('td:first-child button')).focus();
  const visited = [];
  for (let i = 0; i < 1200; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate((sel) => { const tr = document.activeElement && document.activeElement.closest(`${sel} > tr`); return tr ? [...tr.parentNode.children].indexOf(tr) : -1; }, TABLE);
    if (at < 0) break;
    if (visited[visited.length - 1] !== at) visited.push(at);
    if (visited.length > 60) break;
    if (i % 40 === 39) await sleep(60);
  }
  const jumps = visited.slice(1).map((v, i) => v - visited[i]);
  expect(visited.length > 60 && jumps.every((j) => j === 1), `Tab walks the rows one by one, past where the full rows ended at the start (${visited.length} rows, ${lightAtStart} were light; biggest step ${Math.max(...jumps)})`);
  const focused = await page.evaluate(() => { const b = document.activeElement.getBoundingClientRect(); return b.top >= 0 && b.bottom <= window.innerHeight; });
  expect(focused, 'and the focused control is on the screen');

  console.log('== the row for a new step, a link to one step ==');
  const quick = await page.evaluateHandle((sel) => { const ins = [...document.querySelectorAll(`${sel} > tr input`)]; return ins[0] || null; }, TABLE);
  expect(!!quick.asElement(), 'the row for a new step of the long project exists although the rows around it are light');
  await quick.asElement().evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settle(page);
  await quick.asElement().click();
  await page.keyboard.type('A fresh step from the table');
  await page.keyboard.press('Enter');
  await page.waitForFunction((sel) => [...document.querySelectorAll(`${sel} > tr`)].some((r) => /A fresh step from the table/.test(r.innerText)), { timeout: 10000 }, TABLE).catch(() => {});
  await settle(page);
  row = await rowOf(page, 'A fresh step from the table');
  expect(await row.evaluate((r) => !!r && !r.hasAttribute('data-row-light')), 'the step typed into it appears as a full row');
  expect(((await inst.api('GET', `/api/collections/goalmaps/records/${big.id}`, { token: T })).json.nodes || []).some((n) => n.data && n.data.title === 'A fresh step from the table'), 'and is stored in the project');
  await open(page, `/tasks?map=${big.id}&node=A-005`, 2);
  now = await titles(page);
  expect(now.length === 2 && now[1] === 'A step 176', `a link narrowed to one step shows the step under its project's top (${now.join(' › ')})`);
  expect((await counts(page)).light === 0, 'all of them full');
  const rowButtons = await (await rowOf(page, 'A step 176')).asElement().$$('td:last-child button');
  await rowButtons[rowButtons.length - 1].click();
  await page.waitForFunction(() => window.location.pathname.startsWith('/map/'), { timeout: 10000 }).catch(() => {});
  expect(await page.evaluate((id) => window.location.pathname === `/map/${id}` && /node=A-005/.test(window.location.search), big.id), '"open in the map" on the row leads to the step in the map');

  console.log('== printing, and a browser without IntersectionObserver ==');
  await open(page);
  expect((await counts(page)).light > 0, 'before printing the far rows are light');
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  c = await counts(page);
  expect(c.light === 0 && c.rows >= 207, `the print gets every row in full (${c.light} light of ${c.rows})`);
  const old = await newPage();
  await signIn(old);
  await old.evaluateOnNewDocument(() => { delete window.IntersectionObserver; });
  await open(old);
  c = await counts(old);
  expect(c.light === 0 && c.rows >= 207, `without IntersectionObserver every row is full from the start (${c.light} light of ${c.rows})`);
  await old.close();

  console.log('== a phone ==');
  const phone = await newPage();
  await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await signIn(phone);
  await open(phone);
  c = await counts(phone);
  const phoneStart = c;
  expect(c.rows >= 207 && c.light >= 100 && c.lightOnScreen === 0, `the same on a narrow screen: ${c.light} of ${c.rows} rows light, none of them on the screen`);
  const cells = await phone.evaluate((sel) => { const vis = (r) => [...r.children].filter((td) => getComputedStyle(td).display !== 'none').reduce((n, td) => n + (td.colSpan || 1), 0);
    return { light: vis(document.querySelector(`${sel} > tr[data-row-light]`)), full: vis(document.querySelector(`${sel} > tr[data-row-full]`)) }; }, TABLE);
  expect(cells.light === cells.full, `a light row spans the same columns as a full one (${cells.light} / ${cells.full})`);
  for (let y = 600; y < phoneStart.height + 600; y += 600) { await phone.evaluate((yy) => window.scrollTo(0, yy), y); await sleep(100); }
  await settle(phone);
  c = await counts(phone);
  expect(c.light === 0 && Math.abs(c.height - phoneStart.height) <= phoneStart.height * 0.01, `scrolled through, every row is full and the page kept its length (${phoneStart.height} → ${c.height} px)`);
  await phone.close();

  expect(errors.length === 0, `the console is clean (${errors.length}${errors.length ? ': ' + errors[0].slice(0, 140) : ''})`);
}, { nazev: 'UI-UKOLY-OKNO-RADKU' });
