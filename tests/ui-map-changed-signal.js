// The signal "the map changed" (analysis of the whole 5, package 2, finding x6-2).
//
// Promise: what a colleague, the assistant or I in another window change, I see within a few
// seconds everywhere — without F5. Before, Home / My day, Tasks and lite loaded once on opening.
//
// Part 1 (no browser): the live channel must not leak. A subscriber of `goalmaps/*` gets events
// ONLY for maps the list rule lets them read — nothing about a private map of somebody else
// (decisions 9 and 11), not even for the administrator, not for an anonymous client, not after
// the share is taken away.
// Part 2 (browser, two people): the boss changes maps over the API, the member's open screens
// follow by themselves; a burst is one reload; a hidden tab loads nothing and catches up.
const H = require('./_harness');
const { expect, sleep, PW } = H;

const LIMIT_MS = 8000; // "within a few seconds"
const GAP_OUT = 15500; // out of the damping window of the live channel (useLiveReload GAP_MS)

let api, BASE;
const register = async (email) => {
  await api('POST', '/api/collections/users/records', { body: { email, password: PW, passwordConfirm: PW, language: 'cs' } });
  const r = await api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: PW } });
  return { token: r.json.token, record: r.json.record, id: r.json.record.id, email };
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const step = (id, title, owner) => ({ id, type: 'goalNode', position: { x: 0, y: 200 }, data: { title, status: 'todo', owner, deadline: today() } });
const createMap = async (who, title, steps) => (await api('POST', '/api/collections/goalmaps/records', { token: who.token, body: {
  title, owner: who.id, owner_email: who.email,
  nodes: [{ id: 'R', type: 'apexNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', apexText: title, title: '', status: 'todo' } }].concat(steps || []),
  edges: (steps || []).map((s) => ({ id: `e-${s.id}`, source: 'R', target: s.id })),
} })).json;
// a save the way the editor does it: the fresh record, a change, `base_updated`
const patchMap = async (who, id, change) => {
  const m = (await api('GET', `/api/collections/goalmaps/records/${id}`, { token: who.token })).json;
  const body = Object.assign({ base_updated: m.updated }, typeof change === 'function' ? change(m) : change);
  return api('PATCH', `/api/collections/goalmaps/records/${id}`, { token: who.token, body });
};
const setStatus = (who, id, nodeId, status) => patchMap(who, id, (m) => ({ nodes: m.nodes.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, status } } : n)) }));

// a raw client of the PocketBase live channel (SSE) — what ANY client can get, not what the app asks for
async function liveClient(token, topics) {
  const ctrl = new AbortController();
  const res = await fetch(`${BASE}/api/realtime`, { signal: ctrl.signal, headers: { Accept: 'text/event-stream' } });
  const events = [];
  let clientId = '';
  let ready;
  const connected = new Promise((r) => { ready = r; });
  (async () => {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const ev = {};
          for (const ln of buf.slice(0, i).split('\n')) { const c = ln.indexOf(':'); if (c > 0) ev[ln.slice(0, c)] = ln.slice(c + 1).trim(); }
          buf = buf.slice(i + 2);
          if (ev.event === 'PB_CONNECT') { clientId = JSON.parse(ev.data).clientId; ready(); }
          else if (ev.event) { let data = null; try { data = JSON.parse(ev.data); } catch { /* not JSON */ } events.push({ topic: ev.event, data, raw: ev.data || '' }); }
        }
      }
    } catch { /* closed */ }
  })();
  await connected;
  const r = await fetch(`${BASE}/api/realtime`, { method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: token } : {}),
    body: JSON.stringify({ clientId, subscriptions: topics }) });
  return { events, status: r.status, close: () => ctrl.abort() };
}

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-map-signal', env: { KB_UVODNI_MAPA: 0 } });
  api = inst.api; BASE = inst.base;

  const boss = await register('boss@signal.cz');       // the first account = administrator
  const tom = await register('tom@signal.cz');         // a member the projects are shared with
  const stranger = await register('stranger@signal.cz'); // a member with no access to anything

  const project = await createMap(boss, 'PROJECT-SHARED', [step('a', 'STEP-ALPHA', tom.email), step('b', 'STEP-BETA', tom.email), step('h', 'STEP-HIDDEN', tom.email), step('w', 'STEP-WINDOW', tom.email)]);
  const toArchive = await createMap(boss, 'PROJECT-TO-ARCHIVE', [step('g', 'STEP-GAMMA', tom.email)]);
  const lost = await createMap(boss, 'PROJECT-UNSHARED', [step('u', 'STEP-UNSHARED', tom.email)]);
  expect(!!project.id && !!toArchive.id && !!lost.id, 'three projects of the boss exist');
  for (const m of [project, toArchive, lost]) {
    const r = await api('POST', '/api/kb/share', { token: boss.token, body: { action: 'share', mapId: m.id, email: tom.email, permission: 'work' } });
    expect(r.status === 200, `${m.title} shared with the member (${r.status})`);
  }

  // ───────────── Part 1: the live channel does not leak ─────────────
  console.log('== live channel: nobody hears about a map they cannot read ==');
  {
    const cStranger = await liveClient(stranger.token, ['goalmaps/*']);
    const cAnon = await liveClient('', ['goalmaps/*']);
    const cTom = await liveClient(tom.token, ['goalmaps/*']);
    const cBoss = await liveClient(boss.token, ['goalmaps/*']);
    expect(cStranger.status === 204 && cTom.status === 204 && cBoss.status === 204, `subscriptions accepted (${cStranger.status}/${cTom.status}/${cBoss.status})`);

    // a private map of the boss lives its whole life: created, changed, archived, deleted
    const secret = await createMap(boss, 'SECRET-PRIVATE-MAP', [step('s', 'SECRET-STEP', boss.email)]);
    // the stranger also asks for that one record by its id (the view rule)
    const cById = await liveClient(stranger.token, [`goalmaps/${secret.id}`]);
    let r = await patchMap(boss, secret.id, { title: 'SECRET-PRIVATE-MAP-2' });
    expect(r.status === 200, `the boss changed the private map (${r.status})`);
    r = await patchMap(boss, secret.id, { archived: true });
    expect(r.status === 200, `the boss archived the private map (${r.status})`);
    // a private map of the MEMBER: the administrator must not hear about it either (decision 9)
    const tomPrivate = await createMap(tom, 'TOM-PRIVATE-MAP', [step('t', 'TOM-PRIVATE-STEP', tom.email)]);
    r = await patchMap(tom, tomPrivate.id, { title: 'TOM-PRIVATE-MAP-2' });
    expect(r.status === 200, `the member changed his private map (${r.status})`);
    // the control: a change of the shared project
    r = await patchMap(boss, project.id, { description: 'control change' });
    expect(r.status === 200, `the boss changed the shared project (${r.status})`);
    // the share is taken away, then the map changes again
    r = await api('POST', '/api/kb/share', { token: boss.token, body: { action: 'unshare', mapId: lost.id, memberEmail: tom.email } });
    expect(r.status === 200, `the share was taken away (${r.status} ${JSON.stringify(r.json).slice(0, 80)})`);
    await sleep(700);
    const tomBefore = cTom.events.filter((e) => e.data && e.data.record && e.data.record.id === lost.id).length;
    r = await patchMap(boss, lost.id, { title: 'PROJECT-UNSHARED-RENAMED' });
    expect(r.status === 200, `the boss changed the map after taking the share away (${r.status})`);
    r = await api('DELETE', `/api/collections/goalmaps/records/${secret.id}`, { token: boss.token });
    expect(r.status === 204, `the boss deleted the private map (${r.status})`);
    await sleep(2000);

    const ids = (c) => c.events.map((e) => e.data && e.data.record && e.data.record.id);
    const all = (c) => c.events.map((e) => e.raw).join('\n');
    expect(cStranger.events.length === 0, `a member without access got NO event (${cStranger.events.length})`);
    expect(cById.events.length === 0, `not even when asking for the private map by its id (${cById.events.length})`);
    expect(cAnon.events.length === 0, `an anonymous client got NO event (${cAnon.events.length})`);
    expect(ids(cTom).includes(project.id), `control: the member DID get the change of the shared project (${cTom.events.length} events)`);
    expect(!ids(cTom).includes(secret.id) && !/SECRET/.test(all(cTom)), 'the member got nothing about the private map of the boss');
    expect(!ids(cBoss).includes(tomPrivate.id) && !/TOM-PRIVATE/.test(all(cBoss)), 'the administrator got nothing about the private map of the member');
    expect(ids(cBoss).includes(secret.id), 'control: the owner hears about their own private map');
    const tomAfter = cTom.events.filter((e) => e.data && e.data.record && e.data.record.id === lost.id).length;
    expect(tomAfter === tomBefore && !/UNSHARED-RENAMED/.test(all(cTom)), `after the share is taken away the member gets no further event of that map (${tomBefore} → ${tomAfter})`);
    for (const c of [cStranger, cAnon, cTom, cBoss, cById]) c.close();
    await api('DELETE', `/api/collections/goalmaps/records/${tomPrivate.id}`, { token: tom.token });
  }

  // ───────────── Part 2: the open screens follow ─────────────
  console.log('== two people: the member\'s open screens follow the boss ==');
  const { browser, chyby } = await H.browser({ konzole: true });
  const open = async (path, mobile, who = tom) => {
    const page = await browser.newPage();
    await page.setViewport(mobile ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1400, height: 900 });
    page.on('pageerror', (e) => chyby.push(String(e)));
    await page.evaluateOnNewDocument((t, rec) => {
      localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: rec }));
      localStorage.setItem('kb-lang', 'cs');
    }, who.token, who.record);
    const count = { myDay: 0, maps: 0 };
    page.on('request', (q) => {
      const u = q.url();
      if (u.includes('/api/kb/my-day')) count.myDay++;
      if (u.includes('/api/collections/goalmaps/records')) count.maps++;
    });
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle2' });
    await page.bringToFront();
    return { page, count };
  };
  const has = (page, text) => page.evaluate((t) => (document.body.innerText || '').includes(t), text);
  // how long until the page shows (or stops showing) the text — WITHOUT a reload; null = never
  const until = async (page, text, present) => {
    const t0 = Date.now();
    try { await page.waitForFunction((t, p) => (document.body.innerText || '').includes(t) === p, { timeout: LIMIT_MS, polling: 100 }, text, present); } catch { return null; }
    return Date.now() - t0;
  };
  const sec = (ms) => (ms === null ? `not within ${LIMIT_MS / 1000} s` : `${(ms / 1000).toFixed(1)} s`);

  // --- Home (My day)
  const home = await open('/');
  await home.page.waitForFunction(() => (document.body.innerText || '').includes('STEP-ALPHA'), { timeout: 15000 }).catch(() => {});
  expect(await has(home.page, 'STEP-ALPHA') && await has(home.page, 'STEP-GAMMA'), 'Home: My day shows the member\'s steps');
  await sleep(1500); // the live subscription is established
  let r = await setStatus(boss, project.id, 'a', 'done');
  expect(r.status === 200, `the boss ticked STEP-ALPHA off (${r.status})`);
  let ms = await until(home.page, 'STEP-ALPHA', false);
  expect(ms !== null, `Home: the ticked-off step left My day by itself (${sec(ms)})`);
  console.log(`   MEASURED home-foreign-change ${ms}`);

  // --- damping: a burst of changes is not an avalanche of reloads
  await sleep(GAP_OUT); // out of the previous window
  const before = { ...home.count };
  for (let i = 0; i < 6; i++) await patchMap(boss, project.id, { description: `burst ${i}` });
  await sleep(5000);
  const burst = { myDay: home.count.myDay - before.myDay, maps: home.count.maps - before.maps };
  expect(burst.myDay >= 1 && burst.myDay <= 2, `Home: 6 changes in a row = at most 2 reloads of My day (${burst.myDay})`);
  // one load of the cards = the count of archived + the page of live maps (2 requests)
  expect(burst.maps >= 2 && burst.maps <= 4, `Home: 6 changes in a row = at most 2 loads of the projects (${burst.maps} requests, 2 per load)`);

  // --- a hidden tab loads nothing and catches up on return
  await sleep(GAP_OUT);
  await home.page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__vis || 'visible' });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__vis === 'hidden' });
    window.__vis = 'hidden';
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });
  const hiddenBefore = home.count.myDay;
  r = await setStatus(boss, project.id, 'h', 'done');
  expect(r.status === 200, `the boss ticked STEP-HIDDEN off while the tab is hidden (${r.status})`);
  await sleep(4500);
  expect(home.count.myDay === hiddenBefore, `Home: a hidden tab loaded nothing (${home.count.myDay - hiddenBefore} requests)`);
  expect(await has(home.page, 'STEP-HIDDEN'), 'Home: the hidden tab still shows the old state');
  await home.page.evaluate(() => { window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); });
  ms = await until(home.page, 'STEP-HIDDEN', false);
  expect(ms !== null, `Home: back in the tab the change is there (${sec(ms)})`);
  console.log(`   MEASURED home-return ${ms}`);

  // --- the assistant's confirmed action in this window (kb-map-changed; finding c7-1)
  await sleep(GAP_OUT);
  const localBefore = home.count.myDay;
  await home.page.evaluate(() => window.dispatchEvent(new CustomEvent('kb-map-changed', { detail: { mapIds: [] } })));
  await sleep(2000);
  expect(home.count.myDay === localBefore + 1, `Home: an action of the assistant reloads My day once (${home.count.myDay - localBefore})`);

  // --- "me in another window": my own write elsewhere (finding c13-7 — the echo of my own change)
  await sleep(GAP_OUT);
  // the route of a worker ("the right comes from the work") — a server write outside the record API
  r = await api('POST', '/api/kb/node-status', { token: tom.token, body: { mapId: project.id, nodeId: 'w', status: 'done' } });
  expect(r.status === 200, `the member ticked STEP-WINDOW off in another window (${r.status})`);
  ms = await until(home.page, 'STEP-WINDOW', false);
  expect(ms !== null, `Home: my own change from another window shows by itself (${sec(ms)})`);
  console.log(`   MEASURED home-own-other-window ${ms}`);
  // Each open tab holds one live connection and the browser allows 6 per server (HTTP/1.1) —
  // a screen that is done is closed, otherwise the later ones would wait for a free connection.
  await home.page.close();

  // --- Tasks
  const tasks = await open('/tasks');
  await tasks.page.waitForFunction(() => (document.body.innerText || '').includes('STEP-BETA'), { timeout: 15000 }).catch(() => {});
  expect(await has(tasks.page, 'STEP-BETA') && !(await has(tasks.page, 'STEP-NEW')), 'Tasks: the list shows the member\'s step');
  await sleep(1500);
  r = await patchMap(boss, project.id, (m) => ({
    nodes: m.nodes.concat([step('n', 'STEP-NEW', tom.email)]), edges: (m.edges || []).concat([{ id: 'e-n', source: 'R', target: 'n' }]) }));
  expect(r.status === 200, `the boss added STEP-NEW for the member (${r.status})`);
  ms = await until(tasks.page, 'STEP-NEW', true);
  expect(ms !== null, `Tasks: the new step appeared by itself (${sec(ms)})`);
  console.log(`   MEASURED tasks-foreign-change ${ms}`);
  await tasks.page.close();

  // --- lite (phone): today
  const lite = await open('/lite', true);
  await lite.page.waitForFunction(() => (document.body.innerText || '').includes('STEP-GAMMA'), { timeout: 15000 }).catch(() => {});
  expect(await has(lite.page, 'STEP-GAMMA') && await has(lite.page, 'STEP-BETA'), 'lite: today shows the member\'s steps');
  await sleep(1500);
  r = await setStatus(boss, project.id, 'b', 'done');
  expect(r.status === 200, `the boss ticked STEP-BETA off (${r.status})`);
  ms = await until(lite.page, 'STEP-BETA', false);
  expect(ms !== null, `lite: the ticked-off step left the list by itself (${sec(ms)})`);
  console.log(`   MEASURED lite-foreign-change ${ms}`);
  // archiving by the boss (finding c13-3): the steps of the archived project leave
  await sleep(GAP_OUT);
  r = await patchMap(boss, toArchive.id, { archived: true });
  expect(r.status === 200, `the boss archived the project (${r.status})`);
  ms = await until(lite.page, 'STEP-GAMMA', false);
  expect(ms !== null, `lite: the steps of the archived project left by themselves (${sec(ms)})`);
  console.log(`   MEASURED lite-archive ${ms}`);
  await lite.page.close();

  // --- lite: messages
  const inbox = await open('/lite/inbox', true);
  await sleep(1500);
  expect(!(await has(inbox.page, 'STEP-INBOX')), 'lite messages: nothing about the new step yet');
  r = await patchMap(boss, project.id, (m) => ({
    nodes: m.nodes.concat([step('i', 'STEP-INBOX', tom.email)]), edges: (m.edges || []).concat([{ id: 'e-i', source: 'R', target: 'i' }]) }));
  expect(r.status === 200, `the boss assigned STEP-INBOX to the member (${r.status})`);
  ms = await until(inbox.page, 'STEP-INBOX', true);
  expect(ms !== null, `lite messages: the new message appeared by itself (${sec(ms)})`);
  console.log(`   MEASURED lite-inbox ${ms}`);
  await inbox.page.close();

  // --- My map (the computed view of my steps)
  const myMap = await open('/my-map');
  await myMap.page.waitForFunction(() => (document.body.innerText || '').includes('STEP-NEW'), { timeout: 15000 }).catch(() => {});
  expect(await has(myMap.page, 'STEP-NEW'), 'My map: shows the member\'s step');
  await sleep(GAP_OUT);
  r = await patchMap(boss, project.id, (m) => ({
    nodes: m.nodes.concat([step('m', 'STEP-MYMAP', tom.email)]), edges: (m.edges || []).concat([{ id: 'e-m', source: 'R', target: 'm' }]) }));
  expect(r.status === 200, `the boss added STEP-MYMAP for the member (${r.status})`);
  ms = await until(myMap.page, 'STEP-MYMAP', true);
  expect(ms !== null, `My map: the new step appeared by itself (${sec(ms)})`);
  console.log(`   MEASURED mymap-foreign-change ${ms}`);
  await myMap.page.close();

  // --- Archive
  const archive = await open('/archive');
  await archive.page.waitForFunction(() => (document.body.innerText || '').includes('PROJECT-TO-ARCHIVE'), { timeout: 15000 }).catch(() => {});
  expect(await has(archive.page, 'PROJECT-TO-ARCHIVE') && !(await has(archive.page, 'PROJECT-LATER')), 'Archive: shows the archived project');
  const later = await createMap(boss, 'PROJECT-LATER', [step('l', 'STEP-LATER', tom.email)]);
  r = await api('POST', '/api/kb/share', { token: boss.token, body: { action: 'share', mapId: later.id, email: tom.email, permission: 'work' } });
  await sleep(GAP_OUT);
  r = await patchMap(boss, later.id, { archived: true });
  expect(r.status === 200, `the boss archived another project (${r.status})`);
  ms = await until(archive.page, 'PROJECT-LATER', true);
  expect(ms !== null, `Archive: the newly archived project appeared by itself (${sec(ms)})`);
  console.log(`   MEASURED archive-foreign-change ${ms}`);
  await archive.page.close();

  // --- Organisation (administrator): the member changes a team project
  const team = await createMap(boss, 'PROJECT-TEAM', [step('o1', 'STEP-ORG', tom.email)]);
  r = await api('POST', '/api/kb/share', { token: boss.token, body: { action: 'set_team_access', mapId: team.id, access: 'edit' } });
  expect(r.status === 200, `a team project (${r.status})`);
  const org = await open('/organizace', false, boss);
  await org.page.waitForFunction(() => (document.body.innerText || '').includes('PROJECT-TEAM'), { timeout: 15000 }).catch(() => {});
  expect(await has(org.page, 'PROJECT-TEAM'), 'Organisation: shows the team project');
  await sleep(GAP_OUT);
  // the page draws what /api/kb/portfolio returns (the bell changes the text of the page too,
  // so the text alone would prove nothing) — measured: the overview is fetched again by itself
  const again = org.page.waitForResponse((q) => q.url().includes('/api/kb/portfolio') && q.status() === 200, { timeout: LIMIT_MS }).catch(() => null);
  const tOrg = Date.now();
  r = await api('POST', '/api/kb/node-status', { token: tom.token, body: { mapId: team.id, nodeId: 'o1', status: 'done' } });
  expect(r.status === 200, `the member finished the step of the team project (${r.status})`);
  const orgMs = (await again) ? Date.now() - tOrg : null;
  expect(orgMs !== null, `Organisation: the overview was loaded again by itself (${sec(orgMs)})`);
  console.log(`   MEASURED organisation-foreign-change ${orgMs}`);
  await org.page.close();

  // --- the editor: a colleague saved the map I have open (finding c5-4: it took 6–39 s)
  const edited = await createMap(boss, 'PROJECT-EDITED', [step('e1', 'STEP-EDITOR-OLD', tom.email)]);
  r = await api('POST', '/api/kb/share', { token: boss.token, body: { action: 'share', mapId: edited.id, email: tom.email, permission: 'edit' } });
  expect(r.status === 200, `a project shared for editing (${r.status})`);
  const editor = await open(`/map/${edited.id}`);
  await editor.page.waitForFunction(() => (document.body.innerText || '').includes('STEP-EDITOR-OLD'), { timeout: 15000 }).catch(() => {});
  expect(await has(editor.page, 'STEP-EDITOR-OLD'), 'editor: the shared map is open');
  await sleep(2500);
  r = await patchMap(boss, edited.id, (m) => ({
    nodes: m.nodes.concat([step('e2', 'STEP-EDITOR-NEW', boss.email)]), edges: (m.edges || []).concat([{ id: 'e-e2', source: 'R', target: 'e2' }]) }));
  expect(r.status === 200, `the boss added a step to the open map (${r.status})`);
  // either merged silently (the step is on the canvas) or announced by the strip — both without F5
  const t0 = Date.now();
  let seen = '';
  try {
    seen = await (await editor.page.waitForFunction(() => {
      const t = document.body.innerText || '';
      return t.includes('STEP-EDITOR-NEW') ? 'merged' : (t.includes('Mapu mezitím změnil někdo jiný') ? 'strip' : false);
    }, { timeout: LIMIT_MS, polling: 100 })).jsonValue();
  } catch { /* not within the limit */ }
  ms = seen ? Date.now() - t0 : null;
  expect(!!seen, `editor: the colleague's change arrived by itself (${seen || 'nothing'}, ${sec(ms)})`);
  console.log(`   MEASURED editor-foreign-change ${ms} ${seen}`);

  // --- the editor: my OWN action through the assistant. The server writes the map at once, the trusted
  // event (`kb-map-changed`) comes with the assistant's answer seconds later — the live channel is faster
  // and used to raise the strip "somebody else changed the map" over the person's own action, for good.
  {
    const own = await createMap(boss, 'PROJECT-OWN', [step('p1', 'STEP-OWN-OLD', boss.email)]);
    const ed = await open(`/map/${own.id}`, false, boss);
    await ed.page.waitForFunction(() => (document.body.innerText || '').includes('STEP-OWN-OLD'), { timeout: 15000 }).catch(() => {});
    expect(await has(ed.page, 'STEP-OWN-OLD'), 'editor: my own map is open');
    await sleep(2500);
    r = await patchMap(boss, own.id, (m) => ({
      nodes: m.nodes.concat([step('p2', 'STEP-FROM-ASSISTANT', boss.email)]), edges: (m.edges || []).concat([{ id: 'e-p2', source: 'R', target: 'p2' }]) }));
    expect(r.status === 200, `the assistant's route wrote a step to the open map (${r.status})`);
    await sleep(2500); // the model is still composing its answer; the live event has long arrived
    await ed.page.evaluate(() => window.dispatchEvent(new CustomEvent('kb-map-changed', { detail: { mapIds: [] } })));
    await ed.page.waitForFunction(() => (document.body.innerText || '').includes('STEP-FROM-ASSISTANT'), { timeout: LIMIT_MS, polling: 100 }).catch(() => {});
    await sleep(600);
    expect(await has(ed.page, 'STEP-FROM-ASSISTANT'), 'editor: the step added by the assistant is on the canvas after its answer');
    expect(!(await has(ed.page, 'Mapu mezitím změnil někdo jiný')), 'editor: no strip "somebody else changed the map" stays over my own action');
    await ed.page.close();
  }

  const errors = chyby.filter((e) => !e.includes('favicon') && !e.includes('ERR_NETWORK_CHANGED'));
  expect(errors.length === 0, `console without errors (${errors.length}${errors.length ? ': ' + errors[0].slice(0, 140) : ''})`);
}, { nazev: 'UI-MAP-CHANGED-SIGNAL' });
