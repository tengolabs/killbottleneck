// UI e2e: "every click shows at once that the app is working, a double tap doubles nothing, and a
// list that did not load does not say it is empty" (whole-app analysis 5, wave 4: x2-1, x2-2, x2-3).
// The places that had no "in flight" lock after v1.11.0 and the lists that turned a failed load
// into "nothing here" — all of them now go through hooks/useBusy.js and components/shared/ListState.jsx.
//   1) Home › archive icon on a project card   — double click sent the change twice ("Archive (2)" for one project)
//   2) Tasks › idea → project                  — double click put the idea into the project twice
//   3) Administration › org structure › "+"    — double click added two positions
//   4) Archive › restore                       — double click sent the change twice
//   5) lists: Notifications, Archive, Templates, org structure — a failed load said "nothing here"
//   6) Rules › "save as template"              — double click saved two templates
// For every action: a real double click → ONE request and one thing on the server; while a slowed
// answer is on its way the button says "working" and a second click does nothing; after a forged
// 500 the button is free again and the action can be repeated.
// Requests are slowed / forged in the browser (request interception); things are counted on the server.
const H = require('./_harness');
const { expect, sleep, PW } = H;

const USER = 'busy@e2e.cz';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-busy', env: { KB_UVODNI_MAPA: 0 } });
  const api = inst.api;
  await api('POST', '/api/collections/users/records', { body: { email: USER, password: PW, passwordConfirm: PW, language: 'cs' } });
  const auth = (await api('POST', '/api/collections/users/auth-with-password', { body: { identity: USER, password: PW } })).json;
  const T = auth.token;
  const makeMap = async (title, extra = {}) => (await api('POST', '/api/collections/goalmaps/records', { token: T, body: {
    title,
    nodes: [{ id: 'apex', type: 'apexNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', apexText: title, title, status: 'todo' } }],
    edges: [], ...extra,
  } })).json;
  const getMap = async (id) => (await api('GET', `/api/collections/goalmaps/records/${id}`, { token: T })).json;
  const archivedCount = async () => (await api('GET', '/api/collections/goalmaps/records?perPage=1&filter=' + encodeURIComponent('archived=true'), { token: T })).json.totalItems;

  const fast = await makeMap('Karta Rychla');
  const slow = await makeMap('Karta Pomala');
  const broken = await makeMap('Karta Chyba');
  const target = await makeMap('Cilovy Projekt');
  expect(!!fast.id && !!slow.id && !!broken.id && !!target.id, 'four projects exist');

  // ---------- browser: forging and counting ----------
  const { page, chyby } = await H.browser({ viewport: { width: 1440, height: 900 } });
  await page.evaluateOnNewDocument((t, rec) => {
    localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: rec }));
    localStorage.setItem('kb-lang', 'cs');
  }, T, auth.record);
  // rule = null | { match(rq) → bool, status (answer with it instead of the server), delay (ms; then let it through) }
  // watch = a predicate; every request it matches is counted in `seen` whatever the rule does
  const net = { rule: null, watch: null, seen: 0 };
  await page.setRequestInterception(true);
  page.on('request', (rq) => {
    if (net.watch && net.watch(rq)) net.seen++;
    const r = net.rule;
    if (r && r.match(rq)) {
      if (r.status) {
        const answer = () => rq.respond({ status: r.status, contentType: 'application/json', body: JSON.stringify({ status: r.status, message: 'Something went wrong while processing your request.', data: {} }) }).catch(() => {});
        if (r.delay) setTimeout(answer, r.delay); else answer();
        return;
      }
      if (r.delay) { setTimeout(() => rq.continue().catch(() => {}), r.delay); return; }
    }
    rq.continue().catch(() => {});
  });
  const reset = (watch) => { net.rule = null; net.watch = watch || null; net.seen = 0; };
  const open = async (path, selector) => {
    await page.goto(`${inst.base}${path}`, { waitUntil: 'networkidle2' });
    if (selector) await page.waitForSelector(selector, { timeout: 15000 });
    await sleep(700);
  };
  const centre = async (handle) => { const b = await handle.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  // a real double click: the second press follows at once, as the mouse does it
  const doubleClick = async (handle) => {
    const at = await centre(handle);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down(); await page.mouse.up();
    await page.mouse.down({ clickCount: 2 }); await page.mouse.up({ clickCount: 2 });
  };
  const clickAt = async (handle) => { const at = await centre(handle); await page.mouse.click(at.x, at.y); return at; };
  const redToasts = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="toast-viewport"] > *')]
    .filter((el) => /destructive/.test(el.className)).map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim()));
  const closeToasts = async () => { await page.evaluate(() => document.querySelectorAll('[data-testid="toast-viewport"] button[toast-close]').forEach((b) => b.click())); await sleep(300); };
  const bodyText = () => page.evaluate(() => document.body.innerText);
  // the button of ONE project card (found by the project's name above it)
  const cardButton = (name, title) => page.evaluateHandle((n, tt) => [...document.querySelectorAll(`button[title="${tt}"]`)].find((b) => {
    for (let el = b.parentElement, i = 0; el && i < 8; el = el.parentElement, i++) if ((el.innerText || '').includes(n)) return !(el.innerText || '').includes('Karta') || (el.innerText.match(/Karta|Cilovy/g) || []).length === 1;
    return false;
  }) || null, name, title);
  const state = (handle) => handle.evaluate((b) => ({ busy: b.getAttribute('aria-busy') === 'true', disabled: !!b.disabled, spinner: !!b.querySelector('.animate-spin') }));

  // ================= 1) Home › archive icon on a card =================
  console.log('== 1) Home › archive icon on a project card ==');
  const mapPatch = (rq) => rq.method() === 'PATCH' && /\/api\/collections\/goalmaps\/records\//.test(rq.url());
  await open('/', 'button[title="Archivovat"]');
  // a) real double click
  reset(mapPatch);
  let btn = await cardButton('Karta Rychla', 'Archivovat');
  expect(!!btn.asElement(), 'the card of "Karta Rychla" offers the archive icon');
  await doubleClick(btn.asElement());
  await sleep(2500);
  expect(net.seen === 1, `double click: the change was sent once (${net.seen}×)`);
  expect((await getMap(fast.id)).archived === true, 'and the project is archived on the server');
  let text = await bodyText();
  expect(/Archiv \(1\)/.test(text), `the page counts one archived project (${(text.match(/Archiv \(\d+\)/) || ['no link'])[0]})`);
  expect(page.url().replace(inst.base, '') === '/', `the second click did not open the project (${page.url().replace(inst.base, '')})`);
  // b) slow answer: the icon says "working", the second click does nothing
  reset(mapPatch);
  net.rule = { match: mapPatch, delay: 2000 };
  btn = await cardButton('Karta Pomala', 'Archivovat');
  let at = await clickAt(btn.asElement());
  await sleep(500);
  let st = await state(btn.asElement());
  expect(st.busy && st.spinner, `slow answer: the icon says "working" (${JSON.stringify(st)})`);
  await page.mouse.click(at.x, at.y);
  await sleep(3500);
  expect(net.seen === 1, `a second click during the wait sends nothing more (${net.seen}×)`);
  expect((await archivedCount()) === 2, 'two projects archived so far');
  expect(page.url().replace(inst.base, '') === '/', 'and the second click did not open the project');
  // c) forged failure: the icon is free again, the project stays, the action can be repeated
  await closeToasts();
  reset(mapPatch);
  net.rule = { match: mapPatch, status: 500 };
  btn = await cardButton('Karta Chyba', 'Archivovat');
  await clickAt(btn.asElement());
  await sleep(1500);
  let red = await redToasts();
  expect(red.length === 1 && /Archivace|archiv/i.test(red[0]), `failure is said (${JSON.stringify(red)})`);
  btn = await cardButton('Karta Chyba', 'Archivovat');
  st = btn.asElement() ? await state(btn.asElement()) : null;
  expect(!!st && !st.busy && !st.spinner, `after the failure the icon is free again (${JSON.stringify(st)})`);
  expect((await getMap(broken.id)).archived !== true, 'the project is not archived');
  reset(mapPatch);
  await closeToasts();
  await clickAt(btn.asElement());
  await sleep(2000);
  expect(net.seen === 1 && (await getMap(broken.id)).archived === true, `the repeated click archives it (${net.seen}×)`);

  // ================= 2) Tasks › idea → project =================
  console.log('== 2) Tasks › idea into a project ==');
  // the page adds the step through the route of the "New task" button, it does not write the whole map
  const stepAdd = (rq) => rq.method() === 'POST' && /\/api\/kb\/node-add(\?|$)/.test(rq.url());
  const idea = async (title) => (await api('POST', '/api/collections/buffer_nodes/records', { token: T, body: { title, owner: auth.record.id } })).json;
  const steps = async () => ((await getMap(target.id)).nodes || []).filter((n) => n.type === 'goalNode');
  const projectRow = () => page.evaluateHandle(() => [...document.querySelectorAll('[role="dialog"] button')].find((b) => /Cilovy Projekt/.test(b.innerText || '')) || null);
  const openPlace = async (id) => {
    await open(`/tasks?convert=${id}`);
    await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] button')].some((b) => /Cilovy Projekt/.test(b.innerText || '')), { timeout: 15000 });
    await sleep(500);
  };
  // a) real double click
  const i1 = await idea('Napad dvojklik');
  expect(!!i1.id, 'an idea in the buffer');
  await openPlace(i1.id);
  reset(stepAdd);
  await doubleClick((await projectRow()).asElement());
  await sleep(3000);
  let made = (await steps()).filter((n) => n.data.title === 'Napad dvojklik').length;
  expect(made === 1, `double click: the idea is in the project once (${made}×, changes sent ${net.seen}×)`);
  expect((await redToasts()).length === 0, `and nothing failed (${JSON.stringify(await redToasts())})`);
  // b) slow answer
  const i2 = await idea('Napad pomalu');
  await openPlace(i2.id);
  reset(stepAdd);
  net.rule = { match: stepAdd, delay: 2000 };
  let row = await projectRow();
  at = await clickAt(row.asElement());
  await sleep(600);
  st = await state(row.asElement());
  expect(st.disabled, `slow answer: the list of projects is locked (${JSON.stringify(st)})`);
  await page.mouse.click(at.x, at.y);
  await sleep(4000);
  made = (await steps()).filter((n) => n.data.title === 'Napad pomalu').length;
  expect(made === 1, `a second click during the wait adds nothing (${made}×)`);
  // c) forged failure → free again → repeat
  const i3 = await idea('Napad chyba');
  await openPlace(i3.id);
  await closeToasts();
  reset(stepAdd);
  net.rule = { match: stepAdd, status: 500 };
  row = await projectRow();
  await clickAt(row.asElement());
  await sleep(1500);
  red = await redToasts();
  row = await projectRow();
  st = row.asElement() ? await state(row.asElement()) : null;
  expect(red.length >= 1 && !!st && !st.disabled, `after the failure it is said and the list is free again (${JSON.stringify({ red, st })})`);
  reset(stepAdd);
  await closeToasts();
  if (row.asElement()) await clickAt(row.asElement());
  await sleep(3000);
  made = (await steps()).filter((n) => n.data.title === 'Napad chyba').length;
  expect(made === 1, `the repeated click puts the idea into the project once (${made}×)`);

  // ================= 3) Administration › org structure › "+" =================
  console.log('== 3) Administration › org structure › add a position ==');
  const org = await api('POST', '/api/kb/org-map', { token: T, body: {} });
  expect(org.status === 200, `org structure created (${org.status})`);
  const positions = async () => ((await api('GET', '/api/kb/org-structure', { token: T })).json.positions || []).length;
  const orgAdd = (rq) => rq.method() === 'POST' && /\/api\/kb\/org-structure\/add/.test(rq.url());
  // the structure is one of the sections (tabs) of the administration page
  const openOrg = async (selector) => {
    await open('/admin/users', '#oddil-tab-struktura');
    await page.click('#oddil-tab-struktura');
    await page.waitForSelector(selector, { visible: true, timeout: 15000 });
    await sleep(500);
  };
  await openOrg('[data-testid="org-add-root"]');
  // a) real double click
  reset(orgAdd);
  let before = await positions();
  await doubleClick(await page.$('[data-testid="org-add-root"]'));
  await sleep(3000);
  let after = await positions();
  expect(after === before + 1 && net.seen === 1, `double click: one position added (${before} → ${after}, sent ${net.seen}×)`);
  // b) slow answer
  reset(orgAdd);
  net.rule = { match: orgAdd, delay: 2000 };
  before = await positions();
  btn = await page.$('[data-testid="org-add-root"]');
  at = await clickAt(btn);
  await sleep(600);
  st = await state(btn);
  expect(st.disabled && st.spinner, `slow answer: the button is locked and says "working" (${JSON.stringify(st)})`);
  await page.mouse.click(at.x, at.y);
  await sleep(4000);
  after = await positions();
  expect(after === before + 1 && net.seen === 1, `a second click during the wait adds nothing (${before} → ${after}, sent ${net.seen}×)`);
  // c) forged failure → free again → repeat
  reset(orgAdd);
  net.rule = { match: orgAdd, status: 500 };
  before = await positions();
  btn = await page.$('[data-testid="org-add-root"]');
  await clickAt(btn);
  await sleep(1500);
  st = await state(btn);
  expect(!st.disabled && !st.spinner && (await positions()) === before, `after the failure the button is free again and nothing was added (${JSON.stringify(st)})`);
  reset(orgAdd);
  await clickAt(btn);
  await sleep(3000);
  after = await positions();
  expect(after === before + 1, `the repeated click adds one position (${before} → ${after})`);
  // d) the structure that did not load does not offer "Create" as if there were none
  const orgGet = (rq) => rq.method() === 'GET' && /\/api\/kb\/org-structure$/.test(rq.url().split('?')[0]);
  reset();
  net.rule = { match: orgGet, status: 500 };
  await openOrg('[data-testid="org-structure-section"]');
  await sleep(1000);
  let seen = await page.evaluate(() => ({ error: !!document.querySelector('[data-testid="org-structure-load-error"]'), retry: !!document.querySelector('[data-testid="org-structure-load-retry"]'), create: !!document.querySelector('[data-testid="org-create"]') }));
  expect(seen.error && seen.retry && !seen.create, `org structure that did not load: an error with "Zkusit znovu", no "Create" (${JSON.stringify(seen)})`);
  reset();
  if (seen.retry) await page.click('[data-testid="org-structure-load-retry"]');
  await page.waitForSelector('[data-testid="org-add-root"]', { timeout: 8000 }).catch(() => {});
  seen = await page.evaluate(() => ({ error: !!document.querySelector('[data-testid="org-structure-load-error"]'), table: !!document.querySelector('[data-testid="org-add-root"]') }));
  expect(!seen.error && seen.table, `"Zkusit znovu" loads the structure (${JSON.stringify(seen)})`);

  // ================= 4) Archive › restore, and the archive that did not load =================
  console.log('== 4) Archive: a failed load is not "empty"; restore once ==');
  const mapList = (rq) => rq.method() === 'GET' && /\/api\/collections\/goalmaps\/records/.test(rq.url());
  reset();
  net.rule = { match: mapList, status: 500 };
  await open('/archive');
  await sleep(1000);
  text = await bodyText();
  seen = await page.evaluate(() => ({ error: !!document.querySelector('[data-testid="archive-load-error"]'), retry: !!document.querySelector('[data-testid="archive-load-retry"]') }));
  expect(seen.error && seen.retry, `archive that did not load: an error with "Zkusit znovu" (${JSON.stringify(seen)})`);
  expect(!/Archiv je prázdný/.test(text), 'and it does not say "Archiv je prázdný"');
  expect(/Načtení se nepovedlo\./.test(text) && !/Something went wrong/.test(text), 'the error is the shared sentence, not the server\'s English');
  reset();
  if (seen.retry) await page.click('[data-testid="archive-load-retry"]');
  await page.waitForFunction(() => /Karta Rychla/.test(document.body.innerText), { timeout: 8000 }).catch(() => {});
  text = await bodyText();
  expect(/Karta Rychla/.test(text) && !(await page.$('[data-testid="archive-load-error"]')), '"Zkusit znovu" shows the archived projects');
  // restore: double click → one change
  reset(mapPatch);
  btn = await cardButton('Karta Rychla', 'Obnovit z archivu');
  expect(!!btn.asElement(), 'the archived card offers "Obnovit z archivu"');
  if (btn.asElement()) {
    await page.hover('button[title="Obnovit z archivu"]').catch(() => {});
    await doubleClick(btn.asElement());
    await sleep(2500);
    expect(net.seen === 1, `restore, double click: the change was sent once (${net.seen}×)`);
    expect((await getMap(fast.id)).archived !== true, 'and the project is back');
    expect(/\/archive$/.test(page.url()), `the second click did not open the project (${page.url().replace(inst.base, '')})`);
  }
  // restore on a slow answer says "working"
  reset(mapPatch);
  net.rule = { match: mapPatch, delay: 2000 };
  btn = await cardButton('Karta Pomala', 'Obnovit z archivu');
  if (btn.asElement()) {
    at = await clickAt(btn.asElement());
    await sleep(500);
    st = await state(btn.asElement());
    expect(st.busy && st.spinner, `restore on a slow answer says "working" (${JSON.stringify(st)})`);
    await page.mouse.click(at.x, at.y);
    await sleep(3500);
    expect(net.seen === 1, `and a second click during the wait sends nothing more (${net.seen}×)`);
  } else expect(false, 'the second archived card offers "Obnovit z archivu"');

  // ================= 5) Notifications and Templates that did not load =================
  console.log('== 5) Notifications, Templates: a failed load is not "nothing here" ==');
  const notifList = (rq) => rq.method() === 'GET' && /\/api\/collections\/notifications\/records/.test(rq.url());
  reset();
  net.rule = { match: notifList, status: 500 };
  await open('/notifications');
  await sleep(1000);
  text = await bodyText();
  seen = await page.evaluate(() => ({ error: !!document.querySelector('[data-testid="notifications-load-error"]'), retry: !!document.querySelector('[data-testid="notifications-load-retry"]') }));
  expect(seen.error && seen.retry && !/Zatím žádné notifikace/.test(text), `notifications that did not load: an error with "Zkusit znovu", not "Zatím žádné notifikace." (${JSON.stringify(seen)})`);
  reset();
  if (seen.retry) await page.click('[data-testid="notifications-load-retry"]');
  await sleep(1500);
  text = await bodyText();
  expect(!(await page.$('[data-testid="notifications-load-error"]')) && /Zatím žádné notifikace/.test(text), '"Zkusit znovu" loads the list — now it may say there are none');

  const tplList = (rq) => rq.method() === 'GET' && /\/api\/collections\/templates\/records/.test(rq.url());
  reset(tplList);
  net.rule = { match: tplList, status: 500 };
  await open('/?view=templates');
  await sleep(1000);
  text = await bodyText();
  seen = await page.evaluate(() => ({ error: !!document.querySelector('[data-testid="templates-load-error"]'), retry: !!document.querySelector('[data-testid="templates-load-retry"]') }));
  expect(net.seen > 0, `the templates were asked for (${net.seen}×)`);
  expect(seen.error && seen.retry && !/Zatím nejsou žádné šablony/.test(text), `templates that did not load: an error with "Zkusit znovu", not "Zatím nejsou žádné šablony" (${JSON.stringify(seen)})`);
  reset();
  if (seen.retry) await page.click('[data-testid="templates-load-retry"]');
  await sleep(2000);
  expect(!(await page.$('[data-testid="templates-load-error"]')), '"Zkusit znovu" loads the templates');

  // ================= 6) Rules › save a rule as a template =================
  console.log('== 6) Rules › "save as template" ==');
  const rule = await api('POST', '/api/kb/rules/save', { token: T, body: {
    map: target.id, name: 'Pravidlo Dvojklik', trigger: { type: 'node_created' }, actions: [{ type: 'notify', to: 'map_owner', message: 'novy krok' }],
  } });
  expect(rule.status === 200, `a rule exists (${rule.status})`);
  const templates = async () => ((await api('GET', '/api/kb/rule-templates', { token: T })).json.templates || []).filter((x) => x.name === 'Pravidlo Dvojklik').length;
  const tplSave = (rq) => rq.method() === 'POST' && /\/api\/kb\/rule-templates\/save/.test(rq.url());
  const openRules = async () => {
    await open(`/map/${target.id}`, '[data-testid="toolbar-rules"]');
    await sleep(1200);
    await page.evaluate(() => document.querySelector('[data-testid="toolbar-rules"]').click());
    await page.waitForSelector('[data-testid="rule-save-template"]', { visible: true, timeout: 10000 });
    await sleep(500);
  };
  await openRules();
  reset(tplSave);
  await doubleClick(await page.$('[data-testid="rule-save-template"]'));
  await sleep(2500);
  let saved = await templates();
  expect(saved === 1 && net.seen === 1, `double click: one template saved (${saved}×, sent ${net.seen}×)`);
  reset(tplSave);
  net.rule = { match: tplSave, delay: 2000 };
  btn = await page.$('[data-testid="rule-save-template"]');
  at = await clickAt(btn);
  await sleep(600);
  st = await state(btn);
  expect(st.disabled && st.spinner, `slow answer: the icon is locked and says "working" (${JSON.stringify(st)})`);
  await page.mouse.click(at.x, at.y);
  await sleep(3500);
  expect(net.seen === 1, `a second click during the wait sends nothing more (${net.seen}×)`);
  await closeToasts();
  reset(tplSave);
  net.rule = { match: tplSave, status: 500 };
  saved = await templates();
  await clickAt(btn);
  await sleep(1500);
  red = await redToasts();
  st = await state(btn);
  expect(red.length === 1 && !st.disabled && !st.spinner && (await templates()) === saved, `after the failure it is said and the icon is free again (${JSON.stringify({ red, st })})`);
  await page.keyboard.press('Escape');

  // the forged 500s are the only errors the console may hold
  const real = chyby.filter((c) => !/500|Failed to load resource|ClientResponseError/.test(c));
  expect(real.length === 0, `console without errors of its own (${real.slice(0, 2).join(' | ')})`);
}, { nazev: 'UI-BUSY-ONCE' });
