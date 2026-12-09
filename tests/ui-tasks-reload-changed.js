// UI e2e: a repeated load of the Tasks page downloads in full only the projects that changed.
//
// The page used to download ALL projects with their steps after every change of any of them (a
// colleague's save, its own row action, the return to the tab) — on a large account 9.95 MB after
// each action. Now the cheap listing (no steps) says what changed and only those projects are
// downloaded (frontend/src/lib/reloadChanged.js, hooks/useTasksPageData.js). Held here, with the
// requests for the collection of projects captured (their number, what they ask for, their size):
//   1) the first load downloads everything, as before;
//   2) nothing changed → the listing only; a colleague changes ONE project → that one alone is
//      downloaded and the table shows the change;
//   3) a deleted project and an unshared one leave the table, nothing is downloaded for it;
//   4) a new project appears, alone downloaded;
//   5) my own row action → its project alone is downloaded, the row keeps the new state;
//   6) a change of the title alone and of the sharing alone is seen;
//   7) a share the server writes WITHOUT moving the project's version (an invitation taken over
//      with its token — pb_hooks/helpers.js claimShareInvitesByToken → writeShareMirror) is seen
//      with no whole project downloaded;
//   8) the answer of my own action that comes AFTER a load already downloaded a newer version
//      of the same project puts older content on the screen — the next re-read downloads the
//      project again (the identity of the record on the screen is the signal).
// The live channel is BLOCKED: the page re-reads when the suite says so (the page's own signal
// `kb-map-changed`), so every re-read is one known load. The live path itself is held by
// ui-map-changed-signal.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ui-tasks-reload-changed.js
const H = require('./_harness');
const C = require('./_clovek');
const { expect, sleep } = H;

const TABLE = '[data-testid="obsah"] table tbody';
const ME = 'me@reload.cz';
const COLLEAGUE = 'colleague@reload.cz';
const NEWCOMER = 'newcomer@reload.cz';
const PEOPLE_FILTER = '[data-testid="tasks-filter-assignee"]';
const STEPS = 6;
const inTable = (page, text) => page.evaluate((sel, t) => ((document.querySelector(sel) || {}).textContent || '').includes(t), TABLE, text);
const rowOf = (page, title) => page.evaluateHandle((sel, tt) => [...document.querySelectorAll(`${sel} > tr`)].find((r) => ((r.querySelector('td:nth-child(2) span.text-sm') || {}).textContent || '') === tt) || null, TABLE, title);
// how many rows carry exactly this title of a step
const titleRows = (page, title) => page.evaluate((sel, tt) => [...document.querySelectorAll(`${sel} > tr`)].filter((r) => ((r.querySelector('td:nth-child(2) span.text-sm') || {}).textContent || '') === tt).length, TABLE, title);
// the headers of the projects, top to bottom (the table sorts the projects by their titles);
// a row's own link into the map carries `?node=` and is not a header
const headers = (page) => page.evaluate((sel) => [...document.querySelectorAll(`${sel} > tr a[href^="/map/"]`)].filter((a) => !(a.getAttribute('href') || '').includes('?')).map((a) => (a.textContent || '').trim()), TABLE);
const rowCount = (page) => page.evaluate((sel) => document.querySelectorAll(`${sel} > tr`).length, TABLE);
// the status button of a row: its text and whether the row has anything greyed as "not allowed"
const rowState = async (page, title) => {
  const row = (await rowOf(page, title)).asElement();
  if (!row) return null;
  return row.evaluate((r) => ({ status: ((r.querySelector('td:first-child button') || {}).textContent || '').trim(), denied: r.querySelectorAll('[data-denied]').length }));
};
const until = async (fn, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(100); } };
const kB = (n) => `${(n / 1024).toFixed(1)} kB`;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-tasks-reload', env: { KB_UVODNI_MAPA: 0 } });
  const api = inst.api;
  await inst.register(ME, { name: 'Me Tester' });
  await inst.register(COLLEAGUE, { name: 'Colleague Tester' });
  const T = await inst.login(ME);
  const TC = await inst.login(COLLEAGUE);

  // a project of STEPS steps, each with a long description — a full record is then much larger
  // than its line in the cheap listing and the sizes below mean something
  const base = { status: 'todo', collapsed: false, color: '', nodeType: 'normal', goalType: '', apexText: '', deadline: '', owner: '' };
  const project = (title, prefix) => {
    const nodes = [{ id: `${prefix}-top`, type: 'apexNode', position: { x: 0, y: 0 }, data: { ...base, description: '', nodeType: 'apex', apexText: title, title } }];
    const edges = [];
    for (let i = 1; i <= STEPS; i++) {
      nodes.push({ id: `${prefix}-${i}`, type: 'goalNode', position: { x: i * 260, y: 200 }, data: { ...base, title: `${prefix} step ${i}`, description: `${prefix}-${i} `.repeat(250) } });
      edges.push({ id: `e-${prefix}-${i}`, source: `${prefix}-top`, target: `${prefix}-${i}` });
    }
    return { title, nodes, edges };
  };
  const create = async (token, title, prefix) => (await api('POST', '/api/collections/goalmaps/records', { token, body: project(title, prefix) })).json;
  const share = (token, body) => api('POST', '/api/kb/share', { token, body: { quiet: true, ...body } });
  const stored = async (mapId, nodeId) => ((await api('GET', `/api/collections/goalmaps/records/${mapId}`, { token: T })).json.nodes || []).find((n) => n.id === nodeId);

  const mine = [];
  for (let i = 1; i <= 6; i++) mine.push(await create(T, `Own project ${i}`, `P${i}`));
  const readOnly = await create(TC, 'Colleague project for reading', 'CR');
  const lent = await create(TC, 'Colleague project lent for a while', 'CL');
  expect(mine.every((m) => !!m.id) && !!readOnly.id && !!lent.id, 'six projects of mine and two of the colleague exist');
  let r = await share(T, { action: 'share', mapId: mine[1].id, email: COLLEAGUE, permission: 'edit' });
  const r2 = await share(TC, { action: 'share', mapId: readOnly.id, email: ME, permission: 'read' });
  const r3 = await share(TC, { action: 'share', mapId: lent.id, email: ME, permission: 'edit' });
  expect(r.status === 200 && r2.status === 200 && r3.status === 200, `my project 2 is shared with the colleague, the colleague's two with me — one for reading, one for editing (${r.status}, ${r2.status}, ${r3.status})`);
  const allIds = mine.map((m) => m.id).concat(readOnly.id, lent.id).sort();
  const ROWS_AT_START = 8 * STEPS; // a row per step — the least the table must hold (headers come on top)

  const { page, chyby: errors } = await H.browser({ viewport: { width: 1400, height: 2400 } });
  await page.evaluateOnNewDocument((tk) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); localStorage.setItem('kb-lang', 'cs'); localStorage.setItem('kb-tasks-view', 'table'); localStorage.removeItem('kb-collapsed-projects'); }, T);
  // no live channel: every re-read below is started by the suite (or by the page's own row action)
  const cdp = await page.target().createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs', { urls: ['*/api/realtime*'] });

  // the requests for the LIST of projects (not one record by its id), with what came back
  const seen = [];
  let pending = 0;
  const isList = (u) => { try { return new URL(u).pathname === '/api/collections/goalmaps/records'; } catch { return false; } };
  page.on('request', (rq) => { if (rq.method() === 'GET' && isList(rq.url())) pending++; });
  page.on('requestfailed', (rq) => { if (rq.method() === 'GET' && isList(rq.url())) { pending--; seen.push({ failed: true, url: rq.url() }); } });
  page.on('response', async (res) => {
    const rq = res.request();
    if (rq.method() !== 'GET' || !isList(res.url())) return;
    const q = new URL(res.url()).searchParams;
    const entry = { status: res.status(), fields: q.get('fields') || '', filter: q.get('filter') || '', page: q.get('page') || '', bytes: 0, ids: [], withSteps: 0 };
    try {
      const body = await res.buffer();
      entry.bytes = body.length;
      const items = JSON.parse(body.toString('utf8')).items || [];
      entry.ids = items.map((m) => m.id).sort();
      entry.withSteps = items.filter((m) => Array.isArray(m.nodes) && m.nodes.length > 0).length;
    } catch (e) { entry.failed = true; }
    seen.push(entry);
    pending--;
  });
  // the page's cheap listing (phase 1) and its downloads of whole projects (no `fields`)
  const listings = () => seen.filter((x) => /shared_with_edit/.test(x.fields) && /updated/.test(x.fields) && /color/.test(x.fields));
  const fulls = () => seen.filter((x) => !x.fields);
  const filterIds = (x) => [...x.filter.matchAll(/id\s*=\s*"([^"]+)"/g)].map((m) => m[1]).sort();
  const quiet = async () => { let calm = 0; for (let i = 0; i < 200 && calm < 15; i++) { const n = seen.length; await sleep(100); calm = (pending === 0 && seen.length === n) ? calm + 1 : 0; } };
  // one re-read: started by `start` (default: the page's own signal), over when the listing came
  // and the requests fell silent
  const reload = async (start) => {
    await quiet();
    seen.length = 0;
    if (start) await start(); else await page.evaluate(() => window.dispatchEvent(new Event('kb-map-changed')));
    const came = await until(() => listings().length > 0, 12000);
    await quiet();
    return came;
  };
  const describe = () => seen.map((x) => (x.failed ? 'FAILED' : `${x.fields ? 'listing' : (x.filter ? `whole×${x.ids.length}` : `ALL×${x.ids.length}`)} ${kB(x.bytes)}`)).join(' · ') || 'none';

  console.log('== 1) the first load downloads everything ==');
  for (let attempt = 0; ; attempt++) {
    seen.length = 0;
    await page.goto(`${inst.base}/tasks`, { waitUntil: 'domcontentloaded' });
    try { await page.waitForFunction((sel, n) => document.querySelectorAll(`${sel} > tr`).length >= n, { timeout: 20000 }, TABLE, ROWS_AT_START); break; } catch (e) { if (attempt) throw e; }
  }
  await quiet();
  console.log(`     requests: ${describe()}`);
  expect(seen.length > 0 && seen.every((x) => !x.failed && x.status === 200), `every request for the projects succeeded (${seen.length})`);
  const firstListing = listings()[0];
  const firstFull = fulls()[0];
  // (an instance may add a record of its own to the listing — the 8 of the suite must all be there)
  const holdsAll = (x) => !!x && allIds.every((id) => x.ids.includes(id));
  const LISTED = firstListing ? firstListing.ids.length : 0;
  expect(listings().length === 1 && holdsAll(firstListing) && firstListing.withSteps === 0, `one cheap listing with all 8 projects, without steps (${listings().length} listing(s), ${LISTED} records)`);
  expect(fulls().length === 1 && !firstFull.filter && holdsAll(firstFull) && firstFull.ids.join() === firstListing.ids.join() && firstFull.withSteps >= 8, `one download of ALL whole projects, not narrowed to ids (${fulls().length} download(s), ${firstFull ? firstFull.ids.length : 0} records, filter "${firstFull ? firstFull.filter : ''}")`);
  const ALL_BYTES = firstFull ? firstFull.bytes : 0;
  expect(ALL_BYTES > 8 * 5000 && firstListing && ALL_BYTES > 5 * firstListing.bytes, `the whole projects are the heavy part: ${kB(ALL_BYTES)} against ${kB(firstListing ? firstListing.bytes : 0)} of the listing`);
  for (const t of ['Own project 1', 'Own project 6', 'P3 step 4', 'Colleague project for reading', 'CR step 2', 'Colleague project lent for a while', 'CL step 5']) {
    expect(await inTable(page, t), `the table shows "${t}"`);
  }
  const OWN = [1, 2, 3, 4, 5, 6].map((i) => `Own project ${i}`);
  const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  let heads = await headers(page);
  expect(sameList(heads, ['Colleague project for reading', 'Colleague project lent for a while', ...OWN]), `the headers of the 8 projects, each once, in the order of their titles (${heads.join(' | ')})`);
  for (const t of ['P2 step 3', 'P6 step 1', 'CL step 5', 'CR step 2', 'P5 step 4']) {
    const n = await titleRows(page, t);
    expect(n === 1, `exactly one row "${t}" (${n})`);
  }
  expect((await rowCount(page)) >= ROWS_AT_START, `the table holds the steps of all 8 projects (${await rowCount(page)} rows, at least ${ROWS_AT_START})`);
  // never empty during the re-reads below
  await page.evaluate((sel) => { window.__minRows = 1e9; window.__watch = setInterval(() => { const tb = document.querySelector(sel); window.__minRows = Math.min(window.__minRows, tb ? tb.querySelectorAll(':scope > tr').length : 0); }, 20); }, TABLE);

  console.log('== 2) nothing changed → the listing only; one project changed → that one only ==');
  let came = await reload();
  console.log(`     requests: ${describe()}`);
  expect(came && listings().length === 1 && listings()[0].ids.length === LISTED, 'a re-read with nothing changed asks for the cheap listing');
  expect(fulls().length === 0, `and downloads no whole project (${fulls().length} download(s), ${kB(fulls().reduce((s, x) => s + x.bytes, 0))})`);
  expect((await rowCount(page)) >= ROWS_AT_START && await inTable(page, 'P5 step 3'), 'the table is as it was');

  r = await api('POST', '/api/kb/node-update', { token: TC, body: { mapId: mine[1].id, nodeId: 'P2-3', data: { title: 'P2 step 3 — changed by the colleague' } } });
  expect(r.status === 200, `the colleague renames a step of project 2 through the API (${r.status})`);
  came = await reload();
  console.log(`     requests: ${describe()}`);
  let f = fulls();
  expect(came && listings().length === 1, 'the re-read asks for the cheap listing once');
  expect(f.length === 1 && filterIds(f[0]).join() === mine[1].id && f[0].ids.join() === mine[1].id && f[0].withSteps === 1, `ONE whole project is downloaded and it is project 2 (${f.length} download(s), asked for ${f[0] ? filterIds(f[0]).length : 0} id(s), got ${f[0] ? f[0].ids.length : 0})`);
  const ONE_BYTES = f[0] ? f[0].bytes : 0;
  expect(ONE_BYTES > 3000 && ONE_BYTES < ALL_BYTES / 4, `the download is ${kB(ONE_BYTES)} — a fraction of the ${kB(ALL_BYTES)} of the first load (limit: a quarter)`);
  let n1 = await titleRows(page, 'P2 step 3 — changed by the colleague');
  let n0 = await titleRows(page, 'P2 step 3');
  expect(n1 === 1 && n0 === 0, `the table shows the colleague's change: one row with the new title, none with the old one (${n1} / ${n0})`);
  const others = [await titleRows(page, 'P2 step 4'), await titleRows(page, 'P5 step 3'), await titleRows(page, 'CR step 2')];
  expect(others.every((n) => n === 1), `the other steps of that project and the other projects are there, once each (${others.join(', ')})`);
  heads = await headers(page);
  expect(sameList(heads, ['Colleague project for reading', 'Colleague project lent for a while', ...OWN]), `the headers did not move or double (${heads.join(' | ')})`);
  came = await reload();
  expect(came && fulls().length === 0, `the next re-read downloads nothing again — the new version is remembered (${describe()})`);

  console.log('== 3) a deleted project and an unshared one leave the table ==');
  r = await api('DELETE', `/api/collections/goalmaps/records/${mine[5].id}`, { token: T });
  const un = await share(TC, { action: 'unshare', mapId: lent.id, memberEmail: ME });
  expect((r.status === 204 || r.status === 200) && un.status === 200, `project 6 is deleted and the colleague takes the lent one back (${r.status}, ${un.status})`);
  expect((await api('GET', `/api/collections/goalmaps/records/${lent.id}`, { token: T })).status === 404, 'the server no longer gives me the lent project');
  came = await reload();
  console.log(`     requests: ${describe()}`);
  expect(came && listings()[0].ids.length === LISTED - 2 && !listings()[0].ids.includes(mine[5].id) && !listings()[0].ids.includes(lent.id), `the listing is two projects shorter (${LISTED} → ${listings()[0] ? listings()[0].ids.length : 0})`);
  expect(fulls().length === 0, `nothing whole is downloaded for a project that is gone (${fulls().length})`);
  n1 = await titleRows(page, 'P6 step 1');
  n0 = await titleRows(page, 'CL step 5');
  expect(n1 === 0 && n0 === 0 && !(await inTable(page, 'P6 step')) && !(await inTable(page, 'CL step')), `no row of the deleted and of the unshared project is left (${n1} / ${n0})`);
  heads = await headers(page);
  expect(sameList(heads, ['Colleague project for reading', ...OWN.slice(0, 5)]), `the headers: the 6 remaining projects, each once, in order (${heads.join(' | ')})`);
  expect(await inTable(page, 'Own project 5') && await inTable(page, 'P5 step 3') && await inTable(page, 'P2 step 3 — changed by the colleague') && await inTable(page, 'CR step 2'), 'the remaining projects stay, with what was downloaded earlier');

  console.log('== 4) a new project appears ==');
  const fresh = await create(T, 'Brand new project', 'NW');
  expect(!!fresh.id, 'a new project is created through the API');
  came = await reload();
  console.log(`     requests: ${describe()}`);
  f = fulls();
  expect(came && f.length === 1 && filterIds(f[0]).join() === fresh.id && f[0].ids.join() === fresh.id && f[0].withSteps === 1, `the new project alone is downloaded (${f.length} download(s), ${f[0] ? f[0].ids.length : 0} project(s))`);
  n1 = await titleRows(page, 'NW step 1');
  n0 = await titleRows(page, `NW step ${STEPS}`);
  expect(n1 === 1 && n0 === 1, `the table shows the steps of the new project, once each (${n1} / ${n0})`);
  heads = await headers(page);
  expect(sameList(heads, ['Brand new project', 'Colleague project for reading', ...OWN.slice(0, 5)]), `the new project's header stands where its title belongs — first (${heads.join(' | ')})`);

  console.log('== 5) my own row action → its project only ==');
  const beforeClick = await rowState(page, 'P4 step 2');
  expect(!!beforeClick && beforeClick.denied === 0, 'the row of my step is there and nothing in it is greyed');
  const posts = [];
  const onPost = (rq) => { if (rq.method() !== 'GET' && rq.url().includes('/api/')) posts.push(rq.url().replace(inst.base, '')); };
  page.on('request', onPost);
  came = await reload(async () => { await (await (await rowOf(page, 'P4 step 2')).asElement().$('td:first-child button')).click(); });
  page.off('request', onPost);
  console.log(`     requests: ${describe()} · writes: ${posts.join(', ')}`);
  expect(posts.length === 1 && /\/api\/kb\/node-update$/.test(posts[0]), `the action is one request to /node-update (${posts.join(', ') || 'none'})`);
  expect((await stored(mine[3].id, 'P4-2')).data.status === 'in_progress', 'the step is in progress on the server');
  f = fulls();
  expect(came && listings().length === 1, `the page re-reads by itself after the action — one cheap listing (${listings().length})`);
  expect(f.length === 1 && filterIds(f[0]).join() === mine[3].id && f[0].ids.join() === mine[3].id, `and ONE whole project, the one of the action (${f.length} download(s), ${f[0] ? f[0].ids.length : 0} project(s))`);
  expect(f[0] && f[0].bytes < ALL_BYTES / 4, `${kB(f[0] ? f[0].bytes : 0)} instead of ${kB(ALL_BYTES)}`);
  const afterClick = await rowState(page, 'P4 step 2');
  expect(!!afterClick && afterClick.status !== beforeClick.status, `the row shows the new state ("${beforeClick.status}" → "${afterClick ? afterClick.status : ''}")`);
  await sleep(2000);
  const later = await rowState(page, 'P4 step 2');
  expect(!!later && later.status === afterClick.status, 'and keeps it — the re-read did not put the old state back');
  came = await reload();
  expect(came && fulls().length === 0, `the next re-read downloads nothing (${describe()})`);

  console.log('== 6) the title alone, the sharing alone ==');
  r = await api('PATCH', `/api/collections/goalmaps/records/${mine[0].id}`, { token: T, body: { title: 'Renamed project 1' } });
  expect(r.status === 200, `project 1 is renamed through the API, nothing else changes (${r.status})`);
  came = await reload();
  console.log(`     requests (title): ${describe()}`);
  f = fulls();
  heads = await headers(page);
  expect(came && sameList(heads, ['Brand new project', 'Colleague project for reading', ...OWN.slice(1, 5), 'Renamed project 1']), `the table shows the new title once, the old one is gone and the project moved to its new place — last (${heads.join(' | ')})`);
  expect(f.length <= 1 && f.every((x) => filterIds(x).join() === mine[0].id), `at most that one project is downloaded for it (${f.length})`);
  n1 = await titleRows(page, 'P1 step 1');
  n0 = await titleRows(page, `P1 step ${STEPS}`);
  expect(n1 === 1 && n0 === 1, `its steps are still there, once each (${n1} / ${n0})`);

  const greyed = await rowState(page, 'CR step 2');
  expect(!!greyed && greyed.denied > 0, `a step of the project shared for reading has greyed actions (${greyed ? greyed.denied : 'no row'})`);
  r = await share(TC, { action: 'update_permission', mapId: readOnly.id, memberEmail: ME, permission: 'edit' });
  expect(r.status === 200, `the colleague raises my access to editing (${r.status})`);
  came = await reload();
  console.log(`     requests (sharing): ${describe()}`);
  f = fulls();
  expect(came && f.length <= 1 && f.every((x) => filterIds(x).join() === readOnly.id), `at most that one project is downloaded for it (${f.length})`);
  const allowed = await until(async () => { const s = await rowState(page, 'CR step 2'); return !!s && s.denied === 0; }, 5000);
  expect(allowed, 'the greyed actions of that step are allowed now — the new sharing reached the table');
  expect(await inTable(page, 'CR step 1') && await inTable(page, `CR step ${STEPS}`), 'the steps of that project are still there');

  console.log('== 7) a share written WITHOUT moving the project\'s version ==');
  // An address without an account gets a pending share (not in the project's record). When the
  // person signs up and presents the token of the invitation, the server writes the address into
  // the share columns with a plain UPDATE — `updated` stays. The page must see it from the cheap
  // listing alone. What shows it: the people filter offers the addresses the projects are shared with.
  const offered = async () => {
    if (!(await C.otevri(page, PEOPLE_FILTER))) return null;
    const list = await C.nabidka(page);
    await C.zavri(page);
    return (list || []).map((x) => x.email);
  };
  r = await share(T, { action: 'share', mapId: mine[2].id, email: NEWCOMER, permission: 'work', quiet: false });
  const inviteToken = decodeURIComponent(String((r.json || {}).invite_path || '').split('invite=')[1] || '');
  expect(r.status === 200 && inviteToken.length >= 20, `project 3 is shared with an address without an account; the answer carries the invitation link (${r.status}, token of ${inviteToken.length} characters)`);
  await inst.register(NEWCOMER, { name: 'Newcomer Tester' });
  const TN = await inst.login(NEWCOMER);
  came = await reload(); // whatever the sharing itself and the new account changed is read now
  let people = await offered();
  expect(came && Array.isArray(people) && people.includes(COLLEAGUE), `the people filter opens and offers the colleague (${people ? people.length : 'did not open'})`);
  expect(Array.isArray(people) && !people.includes(NEWCOMER), 'the newcomer is not offered yet — the share is pending and the account is new to this page');
  const versionOf = async () => (await api('GET', `/api/collections/goalmaps/records/${mine[2].id}`, { token: T })).json;
  const beforeClaim = await versionOf();
  r = await api('POST', '/api/kb/share-invite/claim', { token: TN, body: { token: inviteToken } });
  const afterClaim = await versionOf();
  expect(r.status === 200, `the newcomer takes the invitation over with its token (${r.status})`);
  expect((afterClaim.shared_with || []).includes(NEWCOMER) && !(beforeClaim.shared_with || []).includes(NEWCOMER), 'the address is in the project\'s share list now and was not before');
  expect(!!beforeClaim.updated && afterClaim.updated === beforeClaim.updated, `the project's version did NOT move (${beforeClaim.updated} → ${afterClaim.updated}) — the case this step is about`);
  came = await reload();
  console.log(`     requests: ${describe()}`);
  expect(came && listings().length === 1 && listings()[0].ids.includes(mine[2].id), 'the re-read asks for the cheap listing');
  expect(fulls().length === 0, `and downloads NO whole project (${fulls().length})`);
  people = await offered();
  expect(Array.isArray(people) && people.includes(NEWCOMER), `the people filter offers the newcomer now — the new sharing reached the page (${people ? people.join(', ') : 'did not open'})`);
  n1 = await titleRows(page, 'P3 step 4');
  expect(n1 === 1, `the steps of that project are still there (${n1})`);

  console.log('== 8) the answer of my action comes after a load already has a newer version ==');
  // The answer of /node-update is held back in the page (the server has stored the change). In
  // the meantime the same step is renamed elsewhere and the page re-reads: it downloads the
  // project in the newer version. Then the held answer arrives and the page puts ITS step (the
  // old title) into the list. The listing and the remembered version agree — only the record on
  // the screen is not the downloaded one any more. The re-read after the action must download it.
  await page.evaluate(() => {
    const real = window.fetch.bind(window);
    let open = null;
    const gate = new Promise((res) => { open = res; });
    window.__realFetch = window.fetch;
    window.__heldAnswers = 0;
    window.__release = () => open();
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : String((input && input.url) || input || '');
      const res = await real(input, init);
      if (/\/api\/kb\/node-update/.test(url)) { window.__heldAnswers++; await gate; }
      return res;
    };
  });
  const lateBefore = await rowState(page, 'P5 step 4');
  await quiet();
  await (await (await rowOf(page, 'P5 step 4')).asElement().$('td:first-child button')).click();
  const heldBack = await until(() => page.evaluate(() => window.__heldAnswers === 1), 8000);
  const onServer = await stored(mine[4].id, 'P5-4');
  expect(heldBack && onServer.data.status === 'in_progress', `my row action is stored on the server and its answer is held back in the page (${onServer.data.status})`);
  r = await api('POST', '/api/kb/node-update', { token: T, body: { mapId: mine[4].id, nodeId: 'P5-4', data: { title: 'P5 step 4 — renamed elsewhere' } } });
  expect(r.status === 200, `the same step is renamed elsewhere (${r.status})`);
  came = await reload();
  console.log(`     requests (the load in between): ${describe()}`);
  f = fulls();
  expect(came && f.length === 1 && f[0].ids.join() === mine[4].id, `the page re-reads and downloads project 5 in its newest version (${f.length})`);
  n1 = await titleRows(page, 'P5 step 4 — renamed elsewhere');
  expect(n1 === 1, `the row shows the new title (${n1})`);
  // was the old title really put back for a moment? (the proof that the scenario happened)
  await page.evaluate((sel) => { window.__sawOld = false; window.__watchOld = setInterval(() => { if ([...document.querySelectorAll(`${sel} > tr`)].some((r) => ((r.querySelector('td:nth-child(2) span.text-sm') || {}).textContent || '') === 'P5 step 4')) window.__sawOld = true; }, 10); }, TABLE);
  came = await reload(() => page.evaluate(() => window.__release()));
  console.log(`     requests (after the late answer): ${describe()}`);
  const sawOld = await page.evaluate(() => { clearInterval(window.__watchOld); window.fetch = window.__realFetch; return window.__sawOld; });
  expect(sawOld, 'the late answer put the old title back on the screen for a moment (the scenario really happened)');
  f = fulls();
  expect(came && listings().length === 1, 'the page re-reads by itself after the late answer');
  expect(f.length === 1 && filterIds(f[0]).join() === mine[4].id && f[0].ids.join() === mine[4].id, `and downloads project 5 AGAIN although its version is the remembered one (${f.length} download(s))`);
  n1 = await titleRows(page, 'P5 step 4 — renamed elsewhere');
  n0 = await titleRows(page, 'P5 step 4');
  expect(n1 === 1 && n0 === 0, `the row shows the server's title again, the old one is gone (${n1} / ${n0})`);
  const lateAfter = await rowState(page, 'P5 step 4 — renamed elsewhere');
  expect(!!lateBefore && !!lateAfter && lateAfter.status !== lateBefore.status, `and the state my action set ("${lateBefore ? lateBefore.status : ''}" → "${lateAfter ? lateAfter.status : ''}")`);
  came = await reload();
  expect(came && fulls().length === 0, `the next re-read downloads nothing (${describe()})`);

  console.log('== the whole run ==');
  const min = await page.evaluate(() => { clearInterval(window.__watch); return window.__minRows; });
  // the smallest honest table: 6 projects after the deletions, a row per step
  expect(min >= 6 * STEPS, `the table never emptied while it re-read (never under ${min} rows)`);
  const total = (await rowCount(page));
  expect(total >= 7 * STEPS, `7 projects at the end (${total} rows)`);
  expect(errors.filter((e) => !/realtime|ERR_BLOCKED_BY_CLIENT|Failed to load resource/i.test(e)).length === 0, `the console is clean apart from the blocked live channel (${errors.length}${errors.length ? ': ' + errors[0].slice(0, 140) : ''})`);
}, { nazev: 'UI-TASKS-RELOAD-CHANGED' });
