// UI e2e: a repeated load of Home, of the Archive and of My map downloads in full only the
// projects that changed.
//
// The three screens keep whole projects and used to read ALL of them again, steps included,
// after every change of any (a colleague's save, a row action in My day, the return to the tab).
// Now the cheap listing (no steps) says what changed and only those projects are downloaded
// (frontend/src/lib/reloadChanged.js loadChangedOnly; pages/Home.jsx, pages/Archive.jsx,
// hooks/usePersonalMapView.js) — the same decision the Tasks page makes (ui-tasks-reload-changed).
// Held here for EACH of the three screens, with the requests for the collection of projects
// captured (their number, what they ask for, their filter, their size):
//   1) the first load downloads everything, as before (a plain listing, no `fields`);
//   2) nothing changed → the cheap listing only, no whole project;
//   3) a colleague changes ONE project → the cheap listing and ONE request narrowed to that
//      project's id; the screen shows the change (Home and Archive: the card's title; My map: a
//      renamed step of mine);
//   4) a project that left the listing leaves the screen and nothing is downloaded for it
//      (Home: archived by the colleague, deleted; Archive: restored; My map: deleted);
//   5) a project that entered the listing appears, alone downloaded (Home: created by me, shared
//      with me; Archive: archived; My map: created with a step of mine).
// Home and the Archive read under their own filter (`archived != true` / `archived = true`) and
// the request by id must carry it too; My map reads all projects, with no filter.
// Every listing holds 8 projects or more, so one or two changed ones stay under the half above
// which the page deliberately reads everything with one plain listing (readAllInstead).
// The live channel is BLOCKED: the page re-reads when the suite says so (the page's own signal
// `kb-map-changed`, hooks/useLiveReload.js — all three screens listen to it; the Archive calls
// useLiveReload(load) with the default collection `goalmaps`), so every re-read is one known
// load. The live path itself is held by ui-map-changed-signal.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ui-pages-reload-changed.js
const H = require('./_harness');
const { expect, sleep } = H;

const ME = 'me@pages.cz';
const COLLEAGUE = 'colleague@pages.cz';
const STEPS = 6;
const LIVE = 'archived != true';
const ARCHIVED = 'archived = true';
const until = async (fn, ms = 10000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return true; if (Date.now() > end) return false; await sleep(100); } };
const kB = (n) => `${(n / 1024).toFixed(1)} kB`;
// the titles of the project cards on the screen (Home, Archive), in the order of the page
const cards = (page) => page.evaluate(() => [...document.querySelectorAll('.kb-card h3')].map((h) => (h.textContent || '').trim()));
const cardCount = async (page, title) => (await cards(page)).filter((t) => t === title).length;
// how many nodes of My map carry this text
const mapNodes = (page, text) => page.evaluate((t) => [...document.querySelectorAll('.react-flow__node')].filter((n) => (n.textContent || '').includes(t)).length, text);

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-pages-reload', env: { KB_UVODNI_MAPA: 0 } });
  const api = inst.api;
  await inst.register(ME, { name: 'Me Tester' });
  await inst.register(COLLEAGUE, { name: 'Colleague Tester' });
  const T = await inst.login(ME);
  const TC = await inst.login(COLLEAGUE);

  // a project of STEPS steps, each with a long description — a full record is then much larger
  // than its line in the cheap listing and the sizes below mean something. Step 1 is MINE (My map
  // shows the open steps I own, in live projects).
  const base = { status: 'todo', collapsed: false, color: '', nodeType: 'normal', goalType: '', apexText: '', deadline: '', owner: '' };
  const project = (title, prefix) => {
    const nodes = [{ id: `${prefix}-top`, type: 'apexNode', position: { x: 0, y: 0 }, data: { ...base, description: '', nodeType: 'apex', apexText: title, title } }];
    const edges = [];
    for (let i = 1; i <= STEPS; i++) {
      nodes.push({ id: `${prefix}-${i}`, type: 'goalNode', position: { x: i * 260, y: 200 }, data: { ...base, owner: i === 1 ? ME : '', title: `${prefix} step ${i}`, description: `${prefix}-${i} `.repeat(250) } });
      edges.push({ id: `e-${prefix}-${i}`, source: `${prefix}-top`, target: `${prefix}-${i}` });
    }
    return { title, nodes, edges };
  };
  const create = async (token, title, prefix) => (await api('POST', '/api/collections/goalmaps/records', { token, body: project(title, prefix) })).json;
  const patch = (token, id, body) => api('PATCH', `/api/collections/goalmaps/records/${id}`, { token, body });
  const share = (token, body) => api('POST', '/api/kb/share', { token, body: { quiet: true, ...body } });

  // live: six of mine and two of the colleague shared with me; archived: five of mine and two
  // of the colleague shared with me
  const own = [];
  for (let i = 1; i <= 6; i++) own.push(await create(T, `Own project ${i}`, `O${i}`));
  const liveA = await create(TC, 'Colleague live A', 'CA');
  const liveB = await create(TC, 'Colleague live B', 'CB');
  const old = [];
  for (let i = 1; i <= 5; i++) old.push(await create(T, `Old project ${i}`, `A${i}`));
  const oldA = await create(TC, 'Colleague old A', 'XA');
  const oldB = await create(TC, 'Colleague old B', 'XB');
  expect([...own, liveA, liveB, ...old, oldA, oldB].every((m) => !!m.id), '15 projects exist: 6 of mine and 2 of the colleague to stay live, 5 of mine and 2 of the colleague for the archive');
  const shares = [];
  for (const m of [liveA, liveB, oldA, oldB]) shares.push((await share(TC, { action: 'share', mapId: m.id, email: ME, permission: 'read' })).status);
  expect(shares.every((s) => s === 200), `the colleague's four projects are shared with me (${shares.join(', ')})`);
  const arch = [];
  for (const m of old) arch.push((await patch(T, m.id, { archived: true })).status);
  for (const m of [oldA, oldB]) arch.push((await patch(TC, m.id, { archived: true })).status);
  expect(arch.every((s) => s === 200), `seven of them are archived through the API (${arch.join(', ')})`);
  // what each listing must hold now — kept up to date as the suite goes
  let liveIds = [...own, liveA, liveB].map((m) => m.id);
  let archIds = [...old, oldA, oldB].map((m) => m.id);

  const { page, chyby: errors } = await H.browser({ viewport: { width: 1400, height: 2400 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  await page.evaluateOnNewDocument((tk) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); localStorage.setItem('kb-lang', 'cs'); }, T);
  // no live channel: every re-read below is started by the suite
  const cdp = await page.target().createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs', { urls: ['*/api/realtime*'] });

  // the requests for the LIST of projects (not one record by its id), with what came back
  const seen = [];
  let pending = 0;
  const isList = (u) => { try { return new URL(u).pathname === '/api/collections/goalmaps/records'; } catch { return false; } };
  page.on('request', (rq) => { if (rq.method() === 'GET' && isList(rq.url())) pending++; });
  page.on('requestfailed', (rq) => { if (rq.method() === 'GET' && isList(rq.url())) { pending--; seen.push({ failed: true, url: rq.url(), fields: '', filter: '', perPage: '', ids: [], bytes: 0 }); } });
  page.on('response', async (res) => {
    const rq = res.request();
    if (rq.method() !== 'GET' || !isList(res.url())) return;
    const q = new URL(res.url()).searchParams;
    const entry = { status: res.status(), fields: q.get('fields') || '', filter: q.get('filter') || '', page: q.get('page') || '', perPage: q.get('perPage') || '', bytes: 0, ids: [], withSteps: 0 };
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
  // The three kinds of request the screens send:
  //   - the cheap listing (phase 1 of a repeated load): it carries `fields`, no steps;
  //   - a download of whole projects: no `fields` — ALL of them (the first load) or narrowed to ids;
  //   - Home's counter of archived projects: one record per page, read for its total only.
  const listings = () => seen.filter((x) => /shared_with_edit/.test(x.fields) && /updated/.test(x.fields) && /archived/.test(x.fields));
  const counters = () => seen.filter((x) => x.perPage === '1');
  const fulls = () => seen.filter((x) => !x.fields && x.perPage !== '1');
  const others = () => seen.filter((x) => !listings().includes(x) && !counters().includes(x) && !fulls().includes(x));
  const filterIds = (x) => [...x.filter.matchAll(/id\s*=\s*"([^"]+)"/g)].map((m) => m[1]).sort();
  const holds = (x, ids) => !!x && ids.every((id) => x.ids.includes(id));
  const lacks = (x, ids) => !!x && ids.every((id) => !x.ids.includes(id));
  const sum = (list) => list.reduce((s, x) => s + x.bytes, 0);
  const quiet = async () => { let calm = 0; for (let i = 0; i < 200 && calm < 15; i++) { const n = seen.length; await sleep(100); calm = (pending === 0 && seen.length === n) ? calm + 1 : 0; } };
  // one re-read: started by the page's own signal, over when the listing came and the requests
  // fell silent
  const reload = async () => {
    await quiet();
    seen.length = 0;
    await page.evaluate(() => window.dispatchEvent(new Event('kb-map-changed')));
    const came = await until(() => listings().length > 0, 12000);
    await quiet();
    return came;
  };
  const kind = (x) => (x.failed ? 'FAILED' : x.fields ? (listings().includes(x) ? `listing×${x.ids.length}` : `other(fields=${x.fields.slice(0, 30)})`) : x.perPage === '1' ? 'counter' : filterIds(x).length ? `whole×${x.ids.length}` : `ALL×${x.ids.length}`);
  const describe = () => seen.map((x) => `${kind(x)} ${kB(x.bytes)}`).join(' · ') || 'none';
  const allOk = () => seen.length > 0 && seen.every((x) => !x.failed && x.status === 200);

  // The checks every screen shares.
  //   name      the screen, for the messages
  //   own       the listing's own filter ('' = none)
  const checks = (name, own) => {
    const ownOk = (x) => (own ? x.filter === own : !x.filter);
    return {
      // 1) the first load: one plain listing of everything, no cheap listing before it
      first: (ids, perPage) => {
        const f = fulls();
        expect(allOk(), `${name}: every request for the projects succeeded (${seen.length})`);
        expect(f.length === 1 && !f[0].fields && filterIds(f[0]).length === 0 && ownOk(f[0]) && f[0].perPage === String(perPage) && f[0].page === '1',
          `${name}: the first load is ONE plain listing — no \`fields\`, not narrowed to ids, ${own ? `filter "${own}"` : 'no filter'}, pages of ${perPage} (${f.length} download(s), filter "${f[0] ? f[0].filter : ''}", perPage ${f[0] ? f[0].perPage : ''})`);
        expect(holds(f[0], ids) && f[0].withSteps >= ids.length, `${name}: it brings all ${ids.length} projects of the screen whole, with their steps (${f[0] ? f[0].ids.length : 0} records, ${f[0] ? f[0].withSteps : 0} with steps)`);
        return f[0] || { bytes: 0, ids: [] };
      },
      // 2) nothing changed
      nothing: (came, listed) => {
        const l = listings();
        expect(came && l.length === 1 && ownOk(l[0]) && l[0].withSteps === 0 && l[0].ids.length === listed, `${name}: a re-read with nothing changed asks for exactly ONE cheap listing — it carries \`fields\`, no steps, ${own ? `filter "${own}"` : 'no filter'}, ${listed} records (${l.length} listing(s), ${l[0] ? l[0].ids.length : 0} records, filter "${l[0] ? l[0].filter : ''}")`);
        expect(fulls().length === 0, `${name}: and downloads no whole project (${fulls().length} download(s), ${kB(sum(fulls()))})`);
        expect(others().length === 0, `${name}: nothing else asks for the list of projects (${others().length})`);
      },
      // 3) and 5) exactly one project is downloaded
      one: (came, id, what, allBytes) => {
        const l = listings();
        const f = fulls();
        expect(came && l.length === 1 && ownOk(l[0]) && l[0].withSteps === 0, `${name}: the re-read asks for the cheap listing once (${l.length})`);
        expect(f.length === 1 && !f[0].fields && filterIds(f[0]).join() === id && f[0].ids.join() === id && f[0].withSteps === 1,
          `${name}: ONE request for whole projects, narrowed to the id of ${what} and bringing that project alone (${f.length} download(s), asked for ${f[0] ? filterIds(f[0]).length : 0} id(s), got ${f[0] ? f[0].ids.length : 0})`);
        expect(f.length === 1 && (own ? f[0].filter.includes(`(${own})`) : f[0].filter === `id="${id}"`), `${name}: the request by id ${own ? `keeps the listing's own filter "${own}"` : 'carries the id and nothing else'} (filter: ${f[0] ? f[0].filter : ''})`);
        expect(f.length === 1 && f[0].bytes > 3000 && f[0].bytes < allBytes / 4, `${name}: the download is ${kB(f[0] ? f[0].bytes : 0)} — a fraction of the ${kB(allBytes)} of the first load (limit: a quarter)`);
      },
      // 4) projects left the listing
      gone: (came, ids, listed) => {
        const l = listings();
        expect(came && l.length === 1 && lacks(l[0], ids) && l[0].ids.length === listed, `${name}: the cheap listing no longer holds what left (${l[0] ? l[0].ids.length : 0} records, expected ${listed})`);
        expect(fulls().length === 0, `${name}: nothing whole is downloaded for a project that is gone (${fulls().length} download(s), ${kB(sum(fulls()))})`);
      },
      // after a change was read: the new version is remembered
      calm: (came) => expect(came && listings().length === 1 && fulls().length === 0, `${name}: the next re-read downloads nothing again — the new version is remembered (${describe()})`),
    };
  };
  const open = async (path, ready) => {
    for (let attempt = 0; ; attempt++) {
      seen.length = 0;
      await page.goto(`${inst.base}${path}`, { waitUntil: 'domcontentloaded' });
      if (await until(ready, 20000)) break;
      if (attempt) break;
    }
    await quiet();
  };
  let r;
  let came;

  // ------------------------------------------------------------------ Home
  console.log('== Home 1) the first load downloads everything ==');
  let c = checks('Home', LIVE);
  await open('/', async () => (await cards(page)).length >= 8);
  console.log(`     requests: ${describe()}`);
  let first = c.first(liveIds, 50);
  let ALL = first.bytes;
  expect(listings().length === 0, `Home: no cheap listing on the first load — it is as before (${listings().length})`);
  expect(lacks(first, archIds), 'Home: no archived project is in it');
  let shown = await cards(page);
  for (const t of ['Own project 1', 'Own project 6', 'Colleague live A', 'Colleague live B']) expect(shown.filter((x) => x === t).length === 1, `Home shows the card "${t}" once`);
  expect(!shown.some((x) => /^Old project|^Colleague old/.test(x)), 'Home shows no card of an archived project');
  const HOME_CARDS = shown.length;
  const homeCounter = counters()[0];
  expect(!!homeCounter && homeCounter.fields === 'id' && homeCounter.withSteps === 0, `the counter of archived projects reads the total only, no project with its steps (${counters().length} request(s), ${kB(sum(counters()))}, fields "${homeCounter && homeCounter.fields}")`);

  console.log('== Home 2) nothing changed → the cheap listing only ==');
  came = await reload();
  console.log(`     requests: ${describe()}`);
  c.nothing(came, first.ids.length);
  expect((await cards(page)).join('|') === shown.join('|'), 'Home: the cards are as they were');

  console.log('== Home 3) the colleague renames ONE project → that one only ==');
  r = await patch(TC, liveA.id, { title: 'Renamed live A' });
  expect(r.status === 200, `the colleague renames the shared project through the API (${r.status})`);
  came = await reload();
  console.log(`     requests: ${describe()}`);
  c.one(came, liveA.id, 'the renamed project', ALL);
  expect(await until(async () => (await cardCount(page, 'Renamed live A')) === 1 && (await cardCount(page, 'Colleague live A')) === 0, 5000), `Home shows the new title on the card, the old one is gone (${(await cards(page)).join(' | ')})`);
  shown = await cards(page);
  expect(shown.length === HOME_CARDS && shown.filter((x) => x === 'Own project 3').length === 1 && shown.filter((x) => x === 'Colleague live B').length === 1, `Home: the other cards stay, once each (${shown.length} cards)`);
  c.calm(await reload());

  console.log('== Home 4) an archived project and a deleted one leave ==');
  r = await patch(TC, liveB.id, { archived: true });
  const del = await api('DELETE', `/api/collections/goalmaps/records/${own[5].id}`, { token: T });
  expect(r.status === 200 && (del.status === 204 || del.status === 200), `the colleague archives the other shared project and my project 6 is deleted (${r.status}, ${del.status})`);
  liveIds = liveIds.filter((id) => id !== liveB.id && id !== own[5].id);
  archIds.push(liveB.id);
  came = await reload();
  console.log(`     requests: ${describe()}`);
  c.gone(came, [liveB.id, own[5].id], first.ids.length - 2);
  expect(await until(async () => (await cardCount(page, 'Colleague live B')) === 0 && (await cardCount(page, 'Own project 6')) === 0, 5000), 'Home: the cards of the archived and of the deleted project are gone');
  shown = await cards(page);
  expect(shown.length === HOME_CARDS - 2 && shown.includes('Renamed live A') && [1, 2, 3, 4, 5].every((i) => shown.filter((x) => x === `Own project ${i}`).length === 1), `Home: the six remaining cards stay, once each (${shown.join(' | ')})`);

  console.log('== Home 5) a new project of mine, a project newly shared with me ==');
  const fresh = await create(T, 'Brand new project', 'NW');
  expect(!!fresh.id, 'a new project of mine is created through the API');
  liveIds.push(fresh.id);
  came = await reload();
  console.log(`     requests (created): ${describe()}`);
  c.one(came, fresh.id, 'the new project', ALL);
  expect(await until(async () => (await cardCount(page, 'Brand new project')) === 1, 5000), 'Home shows the card of the new project, once');
  const lent = await create(TC, 'Newly shared project', 'NS');
  r = await share(TC, { action: 'share', mapId: lent.id, email: ME, permission: 'read' });
  expect(!!lent.id && r.status === 200, `the colleague creates a project and shares it with me (${r.status})`);
  liveIds.push(lent.id);
  came = await reload();
  console.log(`     requests (shared): ${describe()}`);
  c.one(came, lent.id, 'the newly shared project', ALL);
  expect(await until(async () => (await cardCount(page, 'Newly shared project')) === 1, 5000), 'Home shows the card of the newly shared project, once');
  shown = await cards(page);
  expect(shown.length === HOME_CARDS && new Set(shown).size === shown.length, `Home: ${HOME_CARDS} cards again, none doubled (${shown.join(' | ')})`);
  came = await reload();
  c.calm(came);
  expect(holds(listings()[0], liveIds) && listings()[0].ids.length === liveIds.length + (first.ids.length - 8), `Home: the listing holds exactly the live projects of the suite (${listings()[0] ? listings()[0].ids.length : 0})`);

  // --------------------------------------------------------------- Archive
  console.log('== Archive 1) the first load downloads everything ==');
  c = checks('Archive', ARCHIVED);
  await open('/archive', async () => (await cards(page)).length >= 8);
  console.log(`     requests: ${describe()}`);
  first = c.first(archIds, 200);
  ALL = first.bytes;
  expect(listings().length === 0, `Archive: no cheap listing on the first load — it is as before (${listings().length})`);
  expect(lacks(first, liveIds), 'Archive: no live project is in it');
  shown = await cards(page);
  for (const t of ['Old project 1', 'Old project 5', 'Colleague old A', 'Colleague old B', 'Colleague live B']) expect(shown.filter((x) => x === t).length === 1, `the Archive shows the card "${t}" once`);
  expect(!shown.some((x) => /^Own project|^Brand new|^Renamed live/.test(x)), 'the Archive shows no card of a live project');
  const ARCH_CARDS = shown.length;

  console.log('== Archive 2) nothing changed → the cheap listing only ==');
  came = await reload();
  console.log(`     requests: ${describe()}`);
  c.nothing(came, first.ids.length);
  expect((await cards(page)).join('|') === shown.join('|'), 'Archive: the cards are as they were');

  console.log('== Archive 3) the colleague renames ONE archived project → that one only ==');
  r = await patch(TC, oldA.id, { title: 'Renamed old A' });
  expect(r.status === 200, `the colleague renames the archived shared project through the API (${r.status})`);
  came = await reload();
  console.log(`     requests: ${describe()}`);
  c.one(came, oldA.id, 'the renamed project', ALL);
  expect(await until(async () => (await cardCount(page, 'Renamed old A')) === 1 && (await cardCount(page, 'Colleague old A')) === 0, 5000), `the Archive shows the new title on the card, the old one is gone (${(await cards(page)).join(' | ')})`);
  shown = await cards(page);
  expect(shown.length === ARCH_CARDS && shown.filter((x) => x === 'Old project 3').length === 1 && shown.filter((x) => x === 'Colleague old B').length === 1, `Archive: the other cards stay, once each (${shown.length} cards)`);
  c.calm(await reload());

  console.log('== Archive 4) a project restored from the archive leaves ==');
  r = await patch(T, old[4].id, { archived: false });
  expect(r.status === 200, `my archived project 5 is restored through the API (${r.status})`);
  archIds = archIds.filter((id) => id !== old[4].id);
  liveIds.push(old[4].id);
  came = await reload();
  console.log(`     requests: ${describe()}`);
  c.gone(came, [old[4].id], first.ids.length - 1);
  expect(await until(async () => (await cardCount(page, 'Old project 5')) === 0, 5000), 'Archive: the card of the restored project is gone');
  shown = await cards(page);
  expect(shown.length === ARCH_CARDS - 1 && shown.includes('Renamed old A') && [1, 2, 3, 4].every((i) => shown.filter((x) => x === `Old project ${i}`).length === 1), `Archive: the remaining cards stay, once each (${shown.join(' | ')})`);

  console.log('== Archive 5) a project archived now appears ==');
  r = await patch(T, own[4].id, { archived: true });
  expect(r.status === 200, `my live project 5 is archived through the API (${r.status})`);
  liveIds = liveIds.filter((id) => id !== own[4].id);
  archIds.push(own[4].id);
  came = await reload();
  console.log(`     requests: ${describe()}`);
  c.one(came, own[4].id, 'the project archived now', ALL);
  expect(await until(async () => (await cardCount(page, 'Own project 5')) === 1, 5000), 'the Archive shows the card of the project archived now, once');
  shown = await cards(page);
  expect(shown.length === ARCH_CARDS && new Set(shown).size === shown.length, `Archive: ${ARCH_CARDS} cards again, none doubled (${shown.join(' | ')})`);
  came = await reload();
  c.calm(came);
  expect(holds(listings()[0], archIds) && lacks(listings()[0], liveIds), 'Archive: the listing holds the archived projects of the suite and no live one');

  // ---------------------------------------------------------------- My map
  // live now: my projects 1–4, the colleague's renamed one, the two new ones, the restored one
  console.log('== My map 1) the first load downloads everything ==');
  c = checks('My map', '');
  const everything = () => liveIds.concat(archIds);
  await open('/my-map', async () => (await mapNodes(page, 'O1 step 1')) === 1 && (await mapNodes(page, 'CA step 1')) === 1);
  console.log(`     requests: ${describe()}`);
  first = c.first(everything(), 200);
  ALL = first.bytes;
  // the editor rebuilds My map once more when its side data arrive (the directory, the stash) —
  // such a rebuild is already a repeated read and must be a cheap one
  expect(fulls().length === 1 && others().length === 0, `My map: whatever else the opening asks of the list of projects is the cheap listing (${listings().length} listing(s), ${fulls().length} whole, ${others().length} other)`);
  for (const t of ['O1 step 1', 'O4 step 1', 'CA step 1', 'NW step 1', 'NS step 1', 'A5 step 1']) expect((await mapNodes(page, t)) === 1, `My map shows my step "${t}" once`);
  expect((await mapNodes(page, 'O2 step 2')) === 0, 'My map does not show a step that is not mine');
  expect((await mapNodes(page, 'A1 step 1')) === 0 && (await mapNodes(page, 'O5 step 1')) === 0, 'My map does not show my steps of archived projects');

  console.log('== My map 2) nothing changed → the cheap listing only ==');
  came = await reload();
  console.log(`     requests: ${describe()}`);
  c.nothing(came, first.ids.length);
  expect((await mapNodes(page, 'O1 step 1')) === 1 && (await mapNodes(page, 'CA step 1')) === 1, 'My map: the steps are as they were');

  console.log('== My map 3) the colleague renames ONE step of mine → its project only ==');
  r = await api('POST', '/api/kb/node-update', { token: TC, body: { mapId: liveA.id, nodeId: 'CA-1', data: { title: 'Renamed by the colleague' } } });
  expect(r.status === 200, `the colleague renames my step in the shared project through the API (${r.status})`);
  came = await reload();
  console.log(`     requests: ${describe()}`);
  c.one(came, liveA.id, 'the project of the renamed step', ALL);
  expect(await until(async () => (await mapNodes(page, 'Renamed by the colleague')) === 1 && (await mapNodes(page, 'CA step 1')) === 0, 5000), `My map shows the step under its new title, the old one is gone (${await mapNodes(page, 'Renamed by the colleague')} / ${await mapNodes(page, 'CA step 1')})`);
  expect((await mapNodes(page, 'O1 step 1')) === 1 && (await mapNodes(page, 'NW step 1')) === 1 && (await mapNodes(page, 'A5 step 1')) === 1, 'My map: my steps of the other projects stay, once each');
  c.calm(await reload());

  console.log('== My map 4) a deleted project leaves ==');
  r = await api('DELETE', `/api/collections/goalmaps/records/${own[3].id}`, { token: T });
  expect(r.status === 204 || r.status === 200, `my project 4 is deleted through the API (${r.status})`);
  liveIds = liveIds.filter((id) => id !== own[3].id);
  came = await reload();
  console.log(`     requests: ${describe()}`);
  c.gone(came, [own[3].id], first.ids.length - 1);
  expect(await until(async () => (await mapNodes(page, 'O4 step 1')) === 0, 5000), 'My map: my step of the deleted project is gone');
  expect((await mapNodes(page, 'O3 step 1')) === 1 && (await mapNodes(page, 'Renamed by the colleague')) === 1, 'My map: the other steps stay, with what was downloaded earlier');

  console.log('== My map 5) a new project with a step of mine appears ==');
  const late = await create(T, 'Late project', 'LT');
  expect(!!late.id, 'a new project is created through the API');
  liveIds.push(late.id);
  came = await reload();
  console.log(`     requests: ${describe()}`);
  c.one(came, late.id, 'the new project', ALL);
  expect(await until(async () => (await mapNodes(page, 'LT step 1')) === 1, 5000), 'My map shows my step of the new project, once');
  expect((await mapNodes(page, 'LT step 2')) === 0 && (await mapNodes(page, 'O1 step 1')) === 1, 'My map: only my step of it, and the others stay');
  came = await reload();
  c.calm(came);
  expect(holds(listings()[0], everything()) && listings()[0].ids.length === first.ids.length, `My map: the listing holds all projects, live and archived (${listings()[0] ? listings()[0].ids.length : 0})`);

  console.log('== the whole run ==');
  expect(pageErrors.length === 0, `no page error on any of the three screens (${pageErrors.length}${pageErrors.length ? ': ' + pageErrors[0].slice(0, 140) : ''})`);
  const loud = errors.filter((e) => !/realtime|ERR_BLOCKED_BY_CLIENT|Failed to load resource/i.test(e));
  expect(loud.length === 0, `the console is clean apart from the blocked live channel (${loud.length}${loud.length ? ': ' + loud[0].slice(0, 140) : ''})`);
}, { nazev: 'UI-PAGES-RELOAD-CHANGED' });
