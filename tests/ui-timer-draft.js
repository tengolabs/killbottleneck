// UI: what is being filled in at the running timer in the header survives a trip to another window
// (code analysis 6, F2-04).
//
// Coming back to the tab re-reads the running entry (so that a timer closed elsewhere does not keep
// ticking, F6-04). The re-read used to put the server's values over the open form: the note, the
// project and the client were gone and "Stop" recorded a time without them. Now a field the person
// has changed stays as it is; an untouched one follows the server.
//
// The last part: time on a project that was archived meanwhile keeps its name in the header, the panel and
// "Worked time" (F2-09), and the pickers offer neither the archived projects nor the structure of the
// organisation (F2-10).
const H = require('./_harness');
const { expect, sleep } = H;

const JANA = 'jana@e2e.cz';
const NOTE = 'Telefonát s Novákem o reklamaci oken';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-timer-draft', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register(JANA, { full_name: 'Jana Dvořáková', name: 'Jana Dvořáková' });
  await inst.register('petr@e2e.cz', { full_name: 'Petr Malý', name: 'Petr Malý' });
  const P = await inst.login('petr@e2e.cz');
  const auth = (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: JANA, password: H.PW } })).json;
  const J = auth.token;
  const create = async (collection, body) => (await inst.api('POST', `/api/collections/${collection}/records`, { token: J, body })).json;
  const project = (title) => create('goalmaps', { title, nodes: [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', title, apexText: title, status: 'todo' } }], edges: [] });
  const HALA = await project('Hala'), WEB = await project('Web');
  const NOVAK = await create('clients', { name: 'Novák s.r.o.' });
  expect(!!HALA.id && !!WEB.id && !!NOVAK.id, 'two projects and a client created');

  const { browser, page, chyby: errors } = await H.browser();
  await page.goto(`${inst.base}/api/health`, { waitUntil: 'domcontentloaded' }); // the same origin without the app
  await page.evaluate((a) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: a.token, record: a.record })); localStorage.setItem('kb-mode', 'full'); }, auth);
  let reads = 0;
  page.on('response', (r) => { if (r.request().method() === 'GET' && /\/time_entries\/records\?/.test(r.url())) reads++; });
  await page.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('button[title="Spustit stopky (přiřadíte později)"]', { visible: true, timeout: 15000 });

  const entries = async () => (await inst.api('GET', '/api/collections/time_entries/records?sort=-started', { token: J })).json.items || [];
  const button = async (test) => (await page.evaluateHandle((s) => [...document.querySelectorAll('button')].find((b) => new RegExp(s).test(`${b.title}|${b.innerText.trim()}`) && b.offsetParent) || null, test)).asElement();
  const start = async () => {
    await (await H.waitFor(() => button('^Spustit stopky'), { popis: 'the button that starts the timer' })).click();
    await H.waitFor(async () => (await entries()).some((e) => !e.ended), { popis: 'the timer runs' });
    await sleep(400);
  };
  // the button shows the running time; its title is what is measured
  const openForm = async () => { await (await H.waitFor(() => button('[|][0-9]+:[0-9][0-9]'), { popis: 'the running time in the header' })).click(); await page.waitForSelector('#timer-note', { visible: true, timeout: 5000 }); await sleep(500); };
  const choose = async (index, option) => { // 0 = project, 1 = client
    const box = await page.evaluateHandle((i) => document.querySelector('#timer-note').closest('[data-radix-popper-content-wrapper]').querySelectorAll('[role="combobox"]')[i], index);
    await box.asElement().click();
    await page.waitForSelector('[role="option"]', { visible: true, timeout: 5000 });
    await sleep(200);
    const o = await page.evaluateHandle((t) => [...document.querySelectorAll('[role="option"]')].find((x) => x.innerText.trim() === t), option);
    await o.asElement().click();
    await sleep(300);
  };
  const form = () => page.evaluate(() => {
    const note = document.querySelector('#timer-note');
    if (!note) return null;
    return [note.value, ...[...note.closest('[data-radix-popper-content-wrapper]').querySelectorAll('[role="combobox"]')].map((x) => x.innerText.trim())].join(' | ');
  });
  // the person leaves for another tab and returns; true = the page really asked for the running entry again
  const leaveAndReturn = async () => {
    const other = await browser.newPage();
    await other.goto('about:blank'); await other.bringToFront(); await sleep(300);
    const before = reads;
    await other.close(); await page.bringToFront();
    await page.evaluate(() => window.dispatchEvent(new Event('focus'))); // headless Chrome does not fire it on bringToFront
    const read = await H.waitFor(() => reads > before, { timeout: 5000 }).then(() => true).catch(() => false);
    await sleep(700);
    return read;
  };

  console.log('== note, project and client filled in, a trip to another window and back ==');
  await start();
  await openForm();
  expect(await form() === ' | Bez projektu | Bez klienta', `the form is empty at first (${await form()})`);
  await page.type('#timer-note', NOTE);
  await choose(0, 'Hala');
  await choose(1, 'Novák s.r.o.');
  const filled = `${NOTE} | Hala | Novák s.r.o.`;
  expect(await form() === filled, `filled in (${await form()})`);
  expect(await leaveAndReturn(), 'coming back re-reads the running entry');
  expect(await form() === filled, `after the return everything is still there (${await form()})`);
  expect(await leaveAndReturn() && await form() === filled, `and after the second return too (${await form()})`);
  await (await button('\\|Zastavit$')).click();
  await H.waitFor(async () => (await entries()).every((e) => e.ended), { popis: 'the timer stopped' }).catch(() => {});
  let last = (await entries())[0] || {};
  expect(last.note === NOTE && last.map === HALA.id && last.client === NOVAK.id, `"Stop" records the note, the project and the client (${JSON.stringify({ note: last.note, map: last.map === HALA.id, client: last.client === NOVAK.id })})`);

  console.log('== a note alone: it is kept as an idea, as the guide promises ==');
  await start();
  await openForm();
  await page.type('#timer-note', 'Zavolat zpět do pojišťovny');
  expect(await leaveAndReturn(), 'another trip and back');
  await (await button('\\|Zastavit$')).click();
  await H.waitFor(async () => (await entries()).every((e) => e.ended), { popis: 'the timer stopped' }).catch(() => {});
  const ideas = ((await inst.api('GET', '/api/collections/buffer_nodes/records', { token: J })).json.items || []).map((x) => x.title);
  expect(ideas.includes('Zavolat zpět do pojišťovny'), `the note of a time without a project is in the ideas (${JSON.stringify(ideas)})`);

  console.log('== meanwhile the project was assigned elsewhere: an untouched field follows the server ==');
  await start();
  await openForm();
  await page.type('#timer-note', 'Rozepsáno');
  const running = (await entries()).find((e) => !e.ended);
  await inst.api('PATCH', `/api/collections/time_entries/records/${running.id}`, { token: J, body: { map: WEB.id } });
  expect(await leaveAndReturn(), 'coming back re-reads the running entry');
  expect(await form() === 'Rozepsáno | Web | Bez klienta', `the typed note stays and the project assigned on another device shows (${await form()})`);
  await (await button('\\|Zastavit$')).click();
  await H.waitFor(async () => (await entries()).every((e) => e.ended), { popis: 'the timer stopped' }).catch(() => {});
  last = (await entries())[0] || {};
  expect(last.note === 'Rozepsáno' && last.map === WEB.id, `"Stop" does not take the project away (${JSON.stringify({ note: last.note, web: last.map === WEB.id })})`);

  console.log('== a different timer runs after the return: the form belongs to it ==');
  await start();
  await openForm();
  await page.type('#timer-note', 'K prvnímu měření');
  await inst.api('POST', '/api/collections/time_entries/records', { token: J, body: { started: new Date().toISOString(), ended: '', note: 'Druhé měření', label: 'Hala', map: HALA.id } });
  expect(await leaveAndReturn(), 'coming back re-reads the running entry');
  expect(await form() === 'Druhé měření | Hala | Bez klienta', `the form shows the entry that runs now (${await form()})`);

  console.log('== time on a project that is archived or no longer mine (F2-09), and what the pickers offer (F2-10) ==');
  const spent = (map, from, to) => create('time_entries', { map, started: new Date(Date.now() - from * 60000).toISOString(), ended: new Date(Date.now() - to * 60000).toISOString() });
  const SKLAD = await project('Loňský sklad'), DILNA = await project('Stará dílna');
  const DUM = (await inst.api('POST', '/api/collections/goalmaps/records', { token: P, body: { title: 'Petrův dům', nodes: [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', title: 'Petrův dům', status: 'todo' } }], edges: [] } })).json;
  const share = (action) => inst.api('POST', '/api/kb/share', { token: P, body: { action, mapId: DUM.id, email: JANA, memberEmail: JANA, permission: 'work', quiet: true } });
  await share('share');
  await spent(SKLAD.id, 60, 40);
  await spent(HALA.id, 40, 28);
  await spent(DUM.id, 28, 21);
  await spent(DILNA.id, 21, 17);
  for (const m of [SKLAD, DILNA]) await inst.api('PATCH', `/api/collections/goalmaps/records/${m.id}`, { token: J, body: { archived: true } });
  await share('unshare');
  const org = await inst.api('POST', '/api/kb/org-map', { token: J });
  const dum = await inst.api('GET', `/api/collections/goalmaps/records/${DUM.id}`, { token: J });
  expect(org.status < 300 && dum.status === 404, `two projects archived, one not shared any more, the structure of the organisation created (${org.status}, ${dum.status})`);

  const optionsOf = async (box) => { // the first one is "no project", the rest by name
    await box.click();
    await page.waitForSelector('[role="option"]', { visible: true, timeout: 5000 });
    await sleep(200);
    const list = await page.evaluate(() => [...document.querySelectorAll('[role="option"]')].map((x) => x.innerText.trim()));
    await page.keyboard.press('Escape');
    await sleep(300);
    return [list[0], ...list.slice(1).sort()].join(', ');
  };
  // the entries as the person sees them: { '20 min': { name, box } }
  const entryPickers = async () => {
    const out = {};
    for (const box of await page.$$('[data-testid="time-entry-project"]')) {
      const [time, name] = await box.evaluate((el) => {
        let row = el;
        while (row && !/[0-9]+ min/.test(row.innerText)) row = row.parentElement;
        return [(row.innerText.match(/[0-9]+ min/) || [''])[0], el.innerText.trim()];
      });
      out[time] = { name, box };
    }
    return out;
  };
  const said = (o) => ['20 min', '12 min', '7 min', '4 min'].map((k) => `${k} ${(o[k] || {}).name}`).join(', ');
  const EXPECTED = '20 min Loňský sklad, 12 min Hala, 7 min (nepřístupný projekt), 4 min Stará dílna';

  await page.reload({ waitUntil: 'networkidle2' });
  await openForm();
  const inHeader = await page.evaluateHandle(() => document.querySelector('#timer-note').closest('[data-radix-popper-content-wrapper]').querySelector('[role="combobox"]'));
  let list = await optionsOf(inHeader.asElement());
  expect(list === 'Bez projektu, Hala, Web', `the timer in the header offers the live projects only (${list})`);
  await (await button('\\|Zastavit$')).click();
  await H.waitFor(async () => (await entries()).every((e) => e.ended), { popis: 'the timer stopped' }).catch(() => {});

  await page.click('[data-user-menu]');
  const item = await H.waitFor(async () => (await page.evaluateHandle(() => [...document.querySelectorAll('[role="menuitem"]')].find((x) => x.innerText.trim() === 'Odpracovaný čas') || null)).asElement(), { popis: 'Worked time in the menu' });
  await item.click();
  await page.waitForSelector('[role="dialog"] [data-testid="time-by-project"]', { visible: true, timeout: 10000 });
  await sleep(500);
  const sums = await page.$eval('[data-testid="time-by-project"]', (el) => [...el.children].slice(1).map((r) => r.innerText.replace(/\s+/g, ' ').trim()).join(', '));
  expect(sums === 'Loňský sklad 20 min, Hala 12 min, (nepřístupný projekt) 7 min, Stará dílna 4 min', `Worked time names the archived projects and counts each one apart (${sums})`);
  let rows = await entryPickers();
  expect(said(rows) === EXPECTED, `its entries say their project (${said(rows)})`);
  list = await optionsOf(rows['20 min'].box);
  expect(list === 'Bez projektu, Hala, Loňský sklad, Web', `the entry of an archived project offers that one and the live ones (${list})`);
  list = await optionsOf(rows['12 min'].box);
  expect(list === 'Bez projektu, Hala, Web', `an entry of a live project does not offer the archived ones (${list})`);
  await page.keyboard.press('Escape');
  await H.waitFor(() => page.evaluate(() => !document.querySelector('[role="dialog"]')), { popis: 'Worked time closed' });

  await page.click('button[title^="Měření času"]');
  await page.waitForSelector('[data-testid="time-entry-project"]', { visible: true, timeout: 10000 });
  await sleep(700);
  rows = await entryPickers();
  expect(said(rows) === EXPECTED, `the panel on the left says the same (${said(rows)})`);

  const real = errors.filter((e) => !/ERR_NETWORK_CHANGED/.test(e));
  expect(real.length === 0, `no console errors (${real.slice(0, 3).join(' | ')})`);
}, { nazev: 'UI-TIMER-DRAFT' });
