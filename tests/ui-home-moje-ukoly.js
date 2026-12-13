// Home counts MY tasks from all of them, not from the first 500 of the organisation (external review 12 Dec 2026).
// useTasks loaded the org's newest 500 tasks and Home counted "my open" (the badge "moje: N") and "where I take
// part" from that page — in an org above 500 visible tasks an older task of mine was simply not there: the project
// fell out of "Kde působím" and lost its badge. Home now loads only the tasks assigned to the user, every page.
// The tasks collection only holds older data now (users create steps in the maps; createRule null since
// migration 1787250000), so the suite creates the tasks as the superuser, the way such data exists.
// Setup: Jana's team map, Petr's ONE task on it created first, then 510 newer tasks of Jana → Petr sees 511.
const H = require('./_harness');
const { expect, sleep } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-home-moje-ukoly', env: { KB_RATE_LIMITS: 0, KB_UVODNI_MAPA: 0 } });
  await inst.register('jana@example.com', { name: 'Jana' });
  await inst.register('petr@example.com', { name: 'Petr' });
  const J = await inst.login('jana@example.com');
  const P = await inst.login('petr@example.com');

  const uzly = [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Velký projekt', title: 'Velký projekt', status: 'todo' } },
    { id: 'n1', type: 'goalNode', position: { x: 0, y: 200 }, data: { title: 'Krok', status: 'todo' } }];
  let r = await inst.api('POST', '/api/collections/goalmaps/records', { token: J, body: { title: 'Velký projekt', team_access: 'read', nodes: uzly, edges: [{ id: 'e1', source: 'root', target: 'n1' }] } });
  expect(r.status === 200, `Jana's team map created (${r.status})`);
  const mapa = r.json.id;
  const ST = await inst.superuser();
  const uidJ = (await inst.api('GET', `/api/collections/users/records?filter=${encodeURIComponent("email='jana@example.com'")}`, { token: ST })).json.items[0].id;
  const ukol = (title, komu) => ({ title, status: 'todo', map: mapa, assignee_email: komu, owner: uidJ, owner_email: 'jana@example.com' });
  r = await inst.api('POST', '/api/collections/tasks/records', { token: ST, body: ukol('Petrův úkol', 'petr@example.com') });
  expect(r.status === 200, `Petr's task created first, so it is the OLDEST (${r.status}: ${JSON.stringify(r.json).slice(0, 120)})`);
  await sleep(1100); // created_date has a millisecond resolution, the rest must be clearly newer
  const N = 510;
  for (let i = 0; i < N; i += 30) {
    await Promise.all(Array.from({ length: Math.min(30, N - i) }, (_, k) =>
      inst.api('POST', '/api/collections/tasks/records', { token: ST, body: ukol(`Janin úkol ${i + k}`, 'jana@example.com') })));
  }
  r = await inst.api('GET', '/api/collections/tasks/records?perPage=1', { token: P });
  expect(r.json.totalItems === N + 1, `Petr sees ${N + 1} tasks of the organisation (${r.json.totalItems})`);
  r = await inst.api('GET', `/api/collections/tasks/records?perPage=500&sort=-created,id`, { token: P });
  expect(!r.json.items.some((t) => t.assignee_email === 'petr@example.com'), 'his task is NOT in the newest 500 — the case of the review');

  const { page, chyby } = await H.browser({ viewport: { width: 1400, height: 900 } });
  await page.evaluateOnNewDocument((tk) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); }, P);
  await page.goto(`${inst.base}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-user-menu]', { timeout: 45000 });
  let stav = null;
  for (let i = 0; i < 40; i++) {
    stav = await page.evaluate(() => {
      const text = document.body.innerText;
      const velke = text.toUpperCase(); // section headings are upper-cased by CSS
      const kde = velke.indexOf('KDE PŮSOBÍM');
      const org = velke.indexOf('PROJEKTY ORGANIZACE');
      const projekt = velke.indexOf('VELKÝ PROJEKT', kde >= 0 ? kde : 0);
      return { kde, org, projekt, badge: /moje:\s*1\b/.test(text), text: text.slice(0, 600) };
    });
    if (stav.kde >= 0 && stav.badge) break;
    await sleep(500);
  }
  expect(stav.kde >= 0 && stav.projekt > stav.kde && (stav.org < 0 || stav.projekt < stav.org),
    `the project is under "Kde působím", not under the org's projects (sections at ${stav.kde} / ${stav.org}, project at ${stav.projekt})`);
  expect(stav.badge, `its badge says "moje: 1" (${stav.badge ? 'shown' : stav.text.replace(/\n/g, ' | ')})`);
  expect(chyby.length === 0, `console clean (${chyby.slice(0, 2).join(' | ')})`);
}, { nazev: 'UI-HOME-MOJE-UKOLY' });
