// Home counts MY open tasks of every project and sorts the projects by whether I work in them.
// The badge "moje: N" and the section "Kde působím" (where I take part) used to be counted from the old task records —
// from the organisation's newest 500, so in a larger one my older task was not there and the project lost both (external
// review 12 Dec 2026). A task is a step of a project now and Home reads the steps of all projects.
// Setup: Jana's two projects shared with the team. In the big one Petr has two open tasks and one done among 300 of
// Jana's; in the other he has none.
const H = require('./_harness');
const { expect, sleep } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-home-moje-ukoly', env: { KB_RATE_LIMITS: 0, KB_UVODNI_MAPA: 0 } });
  await inst.register('jana@example.com', { name: 'Jana' });
  await inst.register('petr@example.com', { name: 'Petr' });
  const J = await inst.login('jana@example.com');
  const P = await inst.login('petr@example.com');

  const projekt = async (title, kroky) => {
    const nodes = [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: title, title, status: 'todo' } }]
      .concat(kroky.map((d, i) => ({ id: `n${i}`, type: 'goalNode', position: { x: i * 260, y: 200 }, data: { status: 'todo', ...d } })));
    const r = await inst.api('POST', '/api/collections/goalmaps/records', { token: J, body: { title, team_access: 'read', nodes, edges: kroky.map((_, i) => ({ id: `e${i}`, source: 'root', target: `n${i}` })) } });
    expect(r.status === 200, `Jana's project „${title}“ created, ${kroky.length} tasks (${r.status})`);
  };
  const petr = (title, status = 'todo') => ({ title, status, owner: 'petr@example.com' });
  await projekt('Velký projekt', [petr('Petrův úkol')]
    .concat(Array.from({ length: 300 }, (_, i) => ({ title: `Janin úkol ${i}`, owner: 'jana@example.com' })))
    .concat([petr('Petrův druhý', 'in_progress'), petr('Petrův hotový', 'done')]));
  await projekt('Janin projekt', [{ title: 'Jen Jana', owner: 'jana@example.com' }, { title: 'Zatím nikdo' }]);

  const { page, chyby } = await H.browser({ viewport: { width: 1400, height: 900 } });
  const stare = [];
  page.on('request', (rq) => { if (/\/api\/collections\/(tasks|task_comments)\//.test(rq.url())) stare.push(rq.url()); });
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
      return { kde, org, velky: velke.indexOf('VELKÝ PROJEKT', kde >= 0 ? kde : 0), janin: velke.indexOf('JANIN PROJEKT', kde >= 0 ? kde : 0),
        badge: (text.match(/moje:\s*\d+/g) || []).join(', '), text: text.slice(0, 600) };
    });
    if (stav.kde >= 0 && stav.badge) break;
    await sleep(500);
  }
  expect(stav.kde >= 0 && stav.org > stav.kde && stav.velky > stav.kde && stav.velky < stav.org,
    `the project he works in is under „Kde působím“ (sections at ${stav.kde} / ${stav.org}, project at ${stav.velky})`);
  expect(stav.janin > stav.org, `the one where he has no task is under the organisation's projects (${stav.janin})`);
  expect(stav.badge === 'moje: 2', `his open tasks are counted, the done one is not (${stav.badge || stav.text.replace(/\n/g, ' | ')})`);
  expect(stare.length === 0, `Home does not ask for the old task records (${stare.length})`);
  expect(chyby.length === 0, `console clean (${chyby.slice(0, 2).join(' | ')})`);
}, { nazev: 'UI-HOME-MOJE-UKOLY' });
