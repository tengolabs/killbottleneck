// UI e2e (headless Chrome): what the server settles while it saves a map gets back onto the canvas (code analysis 6, F1-03).
//
// The server closes a request on its own: the person who looks after automations picks one for the step → the wish is
// done; the assigner moves the deadline → the request for another one is done. It answered with the cleaned step, but the
// editor did not put that on the canvas — it kept the old request and sent it along with the next edit of ANY step. The
// wish came back, this time in the name of the person who had settled it, and the badge "deadline request" stayed.
// The same way the editor did not learn who had set a deadline: a colleague who set one in somebody else's project
// could not correct their own typo until they reloaded the page.
//
// Two people in two browser contexts, real mouse and keyboard, the database read through the API.
//   KB_TEST_IMAGE=<image> node product/tests/ui-settled-requests.js
const path = require('path');
const { pathToFileURL } = require('url');
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');

const SEF = 'sef@example.com';
const PETR = 'petr@example.com';

H.beh(async () => {
  console.log('== the two functions behind it ==');
  const { settledFields, withSettledFields } = await import(pathToFileURL(path.join(__dirname, '..', 'frontend', 'src', 'lib', 'mergeMap.js')).href);
  const n = (id, data) => ({ id, type: 'goalNode', position: { x: 0, y: 0 }, data: { title: id, ...data } });
  const sent = [n('a', { automationWanted: true, automationNote: 'x', assignedBy: '' }), n('b', { deadlineChangeWanted: '2027-01-20' }), n('c', {}), n('new', { automationWanted: true })];
  const stored = [n('a', { automationWanted: false, automationNote: '', assignedBy: SEF }), n('b', { deadlineChangeWanted: '2027-01-20', assignedBy: '' }), n('c', { title: 'changed by a rule', assignedBy: '' })];
  const settled = settledFields(sent, stored);
  expect([...settled.keys()].join() === 'a', `only the step the server really touched is taken (${[...settled.keys()].join()})`);
  const canvas = [{ ...sent[0], data: { ...sent[0].data, title: 'renamed meanwhile', automationNote: 'written meanwhile' } }, sent[1], sent[2]];
  const after = withSettledFields(canvas, settled);
  expect(after[0].data.automationWanted === false && after[0].data.assignedBy === SEF, 'the closed wish and the assigner are laid onto the canvas');
  expect(after[0].data.title === 'renamed meanwhile' && after[0].data.automationNote === 'written meanwhile', 'what the person wrote while the save was on its way stays');
  expect(after[1] === canvas[1] && after[2] === canvas[2], 'untouched steps stay the very same objects (nothing is redrawn)');

  const inst = await H.startInstance({ slug: 'ui-settled-requests', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register(SEF, { name: 'Šéf' });
  await inst.register(PETR, { name: 'Petr' });
  const { browser, chyby } = await H.browser();
  const S = await E.clovek(browser, inst, SEF, chyby);
  const P = await E.clovek(browser, inst, PETR, chyby);
  const den = (plus) => new Date(Date.now() + plus * 86400000).toISOString().slice(0, 10);
  const zaloz = async (title, k1) => {
    const nodes = E.NODES().map((x) => (x.id === 'k1' ? { ...x, data: { ...x.data, ...k1 } } : x));
    const m = await E.zalozMapu(inst, S.token, title, { nodes });
    const r = await inst.api('POST', '/api/kb/share', { token: S.token, body: { action: 'share', mapId: m.id, email: PETR, permission: 'edit' } });
    if (r.status !== 200) throw new Error(`share failed: ${r.status}`);
    return m;
  };
  const db = (id) => E.mapaZDb(inst, S.token, id);
  const data = async (mapId, id) => (E.uzel(await db(mapId), id) || {}).data || {};
  const ceka = (fn, what, ms = 10000) => E.cekej(fn, ms, what);
  const zapisy = (Q) => { const list = []; Q.page.on('request', (r) => { if (r.method() === 'PATCH' && /collections\/goalmaps/.test(r.url())) list.push(r.url()); }); return list; };
  const zapisyS = zapisy(S); const zapisyP = zapisy(P);
  const kategorie = async (Q, name) => { await Q.klikText(name, '[role="dialog"]'); await sleep(300); };
  const ulozDialog = (Q) => Q.klikText('Uložit', '[role="dialog"]');
  const dialogText = (Q) => Q.page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')].map((x) => x.innerText || '').join('\n'));
  // opens the calendar with a real click, goes to the next month and picks a day
  const vyberDen = async (Q, selector, day) => {
    if (!(await Q.page.$(selector))) return 'no field';
    if (await Q.page.$eval(selector, (b) => b.disabled)) return 'locked';
    await Q.page.click(selector);
    await Q.page.waitForSelector('[data-radix-popper-content-wrapper] table', { timeout: 5000 });
    const dalsi = await Q.page.evaluateHandle(() => [...document.querySelectorAll('[data-radix-popper-content-wrapper] button')].find((b) => /next|další/i.test(`${b.getAttribute('name') || ''} ${b.getAttribute('aria-label') || ''}`)) || null);
    if (dalsi.asElement()) { await dalsi.asElement().click(); await sleep(200); }
    const bunka = await Q.page.evaluateHandle((d) => [...document.querySelectorAll('[data-radix-popper-content-wrapper] table button')].find((b) => (b.innerText || '').trim() === d && !b.disabled) || null, String(day));
    if (!bunka.asElement()) return 'no day';
    await bunka.asElement().click();
    await sleep(300);
    return 'ok';
  };
  // an edit of ANOTHER step → its save carries the whole map
  const upravJiny = async (Q, mapId) => {
    const pred = (await data(mapId, 'k2')).status || 'todo';
    if (!(await Q.klikStav('k2'))) return false;
    const ok = await ceka(async () => ((await data(mapId, 'k2')).status || 'todo') !== pred, 'k2 in DB');
    await sleep(1500);
    return ok;
  };

  console.log('== a wish for an automation: settled once, it does not come back ==');
  const A = await zaloz('Přání', {});
  const r = await inst.api('PATCH', `/api/collections/goalmaps/records/${A.id}`, { token: P.token, body: { nodes: (await db(A.id)).nodes.map((x) => (x.id === 'k1' ? { ...x, data: { ...x.data, automationWanted: true, automationNote: 'pořád dokola' } } : x)) } });
  expect(r.status === 200 && (await data(A.id, 'k1')).automationRequestedBy === PETR, `Petr wishes for an automation of k1 (${(await data(A.id, 'k1')).automationRequestedBy})`);
  await S.otevriMapu(A.id);
  expect(await S.otevriDialog('k1'), 'Šéf: the window of k1');
  await kategorie(S, 'Automatizace');
  const druh = await S.page.evaluateHandle(() => [...document.querySelectorAll('[role="dialog"] button')].filter((b) => (b.innerText || '').trim() === 'Automatizace').pop() || null);
  await druh.asElement().click();
  await S.page.waitForSelector('#executor-name', { timeout: 5000 });
  await S.page.type('#executor-name', 'Faktury z pošty');
  const predUlozenim = zapisyS.length;
  expect(await ulozDialog(S), 'Šéf: picks the automation › "Uložit" (the switch of the wish left as it was)');
  expect(await ceka(async () => (await data(A.id, 'k1')).executorName === 'Faktury z pošty', 'automation in DB'), 'the automation is saved');
  let d = await data(A.id, 'k1');
  expect(d.automationWanted === false && d.automationRequestedBy === '', 'the server closed the wish');
  await sleep(3500);
  expect(zapisyS.length === predUlozenim + 1, `taking the answer over sends nothing more (${zapisyS.length - predUlozenim} write)`);
  expect(await S.otevriDialog('k1'), 'Šéf: the window of k1 again, no reload');
  await kategorie(S, 'Automatizace');
  const prani = await S.page.evaluate(() => (document.querySelector('[role="dialog"] [role="switch"][aria-label="Chtěl bych tu automatizaci"]') || { getAttribute: () => '?' }).getAttribute('aria-checked'));
  expect(prani === 'false', `the window no longer shows the wish (${prani})`);
  await S.page.keyboard.press('Escape'); await sleep(400);
  expect(await upravJiny(S, A.id), 'Šéf: changes the status of ANOTHER step');
  d = await data(A.id, 'k1');
  expect(d.automationWanted === false && d.automationRequestedBy === '' && !d.automationNote, `the wish did NOT come back (wanted=${d.automationWanted} by="${d.automationRequestedBy}")`);

  console.log('== a request for another deadline: settled by moving the deadline of the selected steps ==');
  const B = await zaloz('Žádost', { deadline: den(40), owner: PETR });
  const z = await inst.api('POST', '/api/kb/deadline-requests', { token: P.token, body: { mapId: B.id, nodeId: 'k1', action: 'request', date: den(50) } });
  expect(z.status === 200 && (await data(B.id, 'k1')).deadlineChangeRequestedBy === PETR, 'Petr asks for another deadline of k1');
  await S.otevriMapu(B.id);
  const stitek = () => S.page.evaluate(() => /Žádost o termín/.test((document.querySelector('.react-flow__node[data-id="k1"]') || {}).innerText || ''));
  expect(await stitek(), 'Šéf sees the badge of the request on the card');
  const box = await (await S.page.$('.react-flow__node[data-id="k1"]')).boundingBox();
  await S.page.keyboard.down('Shift');
  await S.page.mouse.move(box.x - 25, box.y - 25); await S.page.mouse.down();
  await S.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
  await S.page.mouse.move(box.x + box.width + 25, box.y + box.height + 25, { steps: 8 });
  await S.page.mouse.up(); await S.page.keyboard.up('Shift');
  await S.page.waitForSelector('[data-bulk-open]', { timeout: 8000 });
  await S.page.click('[data-bulk-open]');
  await S.page.waitForSelector('[data-bulk-dialog]', { timeout: 8000 }); await sleep(400);
  await S.page.click('[data-bulk-toggle="termin"]'); await sleep(300);
  expect(await vyberDen(S, '[data-bulk-field="termin"] .pl-10 button', 15) === 'ok', 'Šéf: "Upravit vybrané" › "Změnit termín" › the 15th of next month');
  await S.page.click('[data-bulk-pouzit]');
  expect(await ceka(async () => (await data(B.id, 'k1')).deadline !== den(40), 'deadline in DB'), 'the new deadline is saved');
  d = await data(B.id, 'k1');
  expect(!d.deadlineChangeWanted && !d.deadlineChangeRequestedBy, 'the server closed the request');
  await sleep(1500);
  expect(!(await stitek()), 'the badge is gone from the card at once');
  expect(await upravJiny(S, B.id), 'Šéf: changes the status of ANOTHER step');
  d = await data(B.id, 'k1');
  expect(!d.deadlineChangeWanted && !d.deadlineChangeRequestedBy, `the request did NOT come back (wanted="${d.deadlineChangeWanted}" by="${d.deadlineChangeRequestedBy}")`);
  const znovu = await inst.api('POST', '/api/kb/deadline-requests', { token: P.token, body: { mapId: B.id, nodeId: 'k1', action: 'request', date: den(70) } });
  expect(znovu.status === 200, `Petr can ask again (${znovu.status} ${(znovu.json || {}).error || ''})`);

  console.log('== who set a deadline may correct it right away, without a reload ==');
  const C = await zaloz('Překlep v termínu', {});
  await P.otevriMapu(C.id);
  expect(await P.otevriDialog('k1'), 'Petr (editor in the project of Šéf): the window of k1');
  await kategorie(P, 'Zadání');
  expect(await vyberDen(P, '#deadline', 15) === 'ok', 'Petr sets the first deadline');
  const predP = zapisyP.length;
  expect(await ulozDialog(P), 'Petr: "Uložit"');
  expect(await ceka(async () => !!(await data(C.id, 'k1')).deadline, 'deadline in DB'), 'the deadline is saved');
  const prvni = (await data(C.id, 'k1')).deadline;
  expect((await data(C.id, 'k1')).assignedBy === PETR, 'the server noted Petr as the one who set it');
  await sleep(3500);
  expect(zapisyP.length === predP + 1, `one save, nothing more (${zapisyP.length - predP})`);
  expect(await P.otevriDialog('k1'), 'Petr: the window again, no reload');
  await kategorie(P, 'Zadání');
  expect(!/Termín smí změnit jen zadavatel/.test(await dialogText(P)), 'the window does not say that somebody else set it');
  const oprava = await vyberDen(P, '#deadline', 16);
  expect(oprava === 'ok', `the deadline can be corrected (${oprava})`);
  if (oprava === 'ok') {
    await ulozDialog(P);
    expect(await ceka(async () => (await data(C.id, 'k1')).deadline !== prvni, 'second deadline in DB'), 'the corrected deadline is saved');
  } else { await P.page.keyboard.press('Escape'); expect(false, 'the corrected deadline is saved'); }

  console.log('== Undo takes back what the person did, not what the server noted ==');
  await sleep(2000);
  expect(await P.klikTitulek('Vrátit zpět'), 'Petr: "Vrátit zpět"');
  expect(await ceka(async () => (await data(C.id, 'k1')).deadline === prvni, 'first deadline back'), `the previous deadline is back (${(await data(C.id, 'k1')).deadline})`);
  expect((await data(C.id, 'k1')).assignedBy === PETR, 'Petr still is the one who set it');
  expect((await P.pruhUlozeni()) === null, 'no save failed');

  const cizi = chyby.filter((x) => !/status of (400|403|404|409)/.test(x));
  expect(cizi.length === 0, `no errors in the console (${cizi.slice(0, 3).join(' | ')})`);
});
