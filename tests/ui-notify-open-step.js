// UI: a click on the notification "X assigned you the step …" opens THE STEP — the map centred on
// it and the step's window open (analysis 5, c3-5: it used to end on the map, 4 clicks from the work).
// The same address is the button of the notification e-mail, so it is opened directly as well.
const H = require('./_harness');
const { expect, sleep } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-notify-open-step', env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0 } });
  await inst.register('jana@e2e.cz', { full_name: 'Jana Dvořáková' });
  await inst.register('lucie@e2e.cz', { full_name: 'Lucie Marková' });
  const J = await inst.login('jana@e2e.cz');
  const node = (id, x, data) => ({ id, type: 'goalNode', position: { x, y: 220 }, data: Object.assign({ status: 'todo' }, data) });
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: J, body: { title: 'Rekonstrukce bytu', nodes: [
    { id: 'root', type: 'apexNode', position: { x: 300, y: 0 }, data: { apexText: 'Byt', title: 'Byt', status: 'todo' } },
    node('k0', 0, { title: 'Cizí krok' }), node('k1', 300, { title: 'Zaměření pro kuchyň', owner: 'lucie@e2e.cz', deadline: '2031-12-04' }), node('k2', 600, { title: 'Jiný krok' }),
  ], edges: ['k0', 'k1', 'k2'].map((id) => ({ id: 'e-' + id, source: 'root', target: id })) } })).json;
  await inst.api('POST', '/api/kb/share', { token: J, body: { action: 'share', mapId: map.id, email: 'lucie@e2e.cz', permission: 'work', quiet: true } });

  const { page, chyby: errors } = await H.browser();
  await page.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#email'); await page.type('#email', 'lucie@e2e.cz'); await page.type('#password', H.PW);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
  await sleep(1200);

  console.log('== the bell → the notification → the step ==');
  const bellButton = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find((x) => x.querySelector('svg.lucide-bell')));
  await bellButton.asElement().click();
  await page.waitForFunction(() => /vám přiřazuje úkol/.test(document.body.innerText), { timeout: 8000 }).catch(() => {});
  const text = await page.evaluate(() => { const el = [...document.querySelectorAll('[data-testid^="bell-item-"]')].find((x) => /vám přiřazuje úkol/.test(x.innerText)); return el ? el.innerText : ''; });
  expect(/Jana Dvořáková vám přiřazuje úkol „Zaměření pro kuchyň“ v projektu „Rekonstrukce bytu“, termín 4\. 12\. 2031/.test(text), `the bell shows the human text (${text.replace(/\s+/g, ' ').slice(0, 160)})`);
  const item = await page.evaluateHandle(() => [...document.querySelectorAll('[data-testid^="bell-item-"]')].find((x) => /vám přiřazuje úkol/.test(x.innerText)));
  await item.asElement().click();
  const dialogText = () => page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); return d ? d.innerText : ''; });
  await page.waitForFunction(() => { const d = document.querySelector('[role="dialog"]'); return d && /Zaměření pro kuchyň/.test(d.innerText); }, { timeout: 15000 }).catch(() => {});
  let o = await dialogText();
  expect(/Zaměření pro kuchyň/.test(o), `the click opened the window of THAT step (${o.replace(/\s+/g, ' ').slice(0, 120) || 'no window'})`);
  expect(!/Cizí krok|Jiný krok/.test(o), 'not another step');
  // the window a collaborator gets is the short one — it reads like the rest of the app
  // (wave 1 review: it showed "2031-12-04" and the assignee's address)
  expect(/4\. 12\. 2031/.test(o) && !/2031-12-04/.test(o), 'the due date in the window is „4. 12. 2031“, not the stored ISO day');
  expect(/Lucie Marková/.test(o) && !/lucie@e2e\.cz/.test(o), 'the assignee is shown by name');
  let url = new URL(page.url());
  expect(url.pathname === `/map/${map.id}` && url.searchParams.get('node') === 'k1' && !url.searchParams.has('open'), `the address is the map with the step; "open" left it (${url.pathname}${url.search})`);

  console.log('== reload does not open the window again; the e-mail address opens it ==');
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(2500);
  expect((await dialogText()) === '', 'after a reload the map shows the step highlighted, the window stays closed');
  await page.goto(`${inst.base}/map/${map.id}?node=k1&open=1`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => { const d = document.querySelector('[role="dialog"]'); return d && /Zaměření pro kuchyň/.test(d.innerText); }, { timeout: 15000 }).catch(() => {});
  o = await dialogText();
  expect(/Zaměření pro kuchyň/.test(o), 'the address from the e-mail (…&open=1) opens the step\'s window too');
  console.log('== a notification about a comment opens the task with its thread ==');
  await page.keyboard.press('Escape');
  const c = await inst.api('POST', '/api/collections/comments/records', { token: J, body: { goalmap: map.id, node_id: 'k1', text: 'Vezměte s sebou laser.' } });
  expect(c.status === 200, `Jana comments on Lucie's task (${c.status})`);
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await sleep(1200);
  const bell2 = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find((x) => x.querySelector('svg.lucide-bell')));
  await bell2.asElement().click();
  await page.waitForFunction(() => /komentuje úkol/.test(document.body.innerText), { timeout: 8000 }).catch(() => {});
  const row = await page.evaluateHandle(() => [...document.querySelectorAll('[data-testid^="bell-item-"]')].find((x) => /komentuje úkol/.test(x.innerText)) || null);
  expect(!!row.asElement(), 'the bell shows „… komentuje úkol …“');
  if (row.asElement()) await row.asElement().click();
  await page.waitForFunction(() => { const d = document.querySelector('[role="dialog"]'); return d && /Vezměte s sebou laser/.test(d.innerText); }, { timeout: 15000 }).catch(() => {});
  o = await dialogText();
  expect(/Zaměření pro kuchyň/.test(o) && /Vezměte s sebou laser\./.test(o), `the click opened the task's window with the comment in it (${o.replace(/\s+/g, ' ').slice(0, 140) || 'no window'})`);
  url = new URL(page.url());
  expect(url.pathname === `/map/${map.id}` && url.searchParams.get('node') === 'k1' && !url.searchParams.has('open'), `the same address shape as an assignment (${url.pathname}${url.search})`);

  expect(errors.length === 0, `console without errors (${errors.length}) ${errors.slice(0, 3).join(' | ')}`);
}, { nazev: 'UI-NOTIFY-OPEN-STEP' });
