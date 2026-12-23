// UI e2e (headless Chrome): a project made from the template GALLERY with "Použít šablonu"
// (code analysis 6, F1-04 and F1-07). The other way — New project → From a template — was right.
//
//   F1-04  the address changes outside the router, which keeps thinking the map is called "new"; the
//          Share window asked the server for that name: "Mapa nenalezena", nobody listed, nobody could
//          be invited until the page was reloaded. The same for a project started from an empty draft.
//   F1-07  the gallery passes the template on field by field and the kind of the map was missing: a
//          template of a PROCESS made an ordinary project and its repeating steps belonged to nobody,
//          so they never showed up in anybody's My day.
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');
const C = require('./_clovek');

const ANNA = 'anna@example.com';
const PETR = 'petr@example.com';
const JANA = 'jana@example.com';
const PROCES = 'Týdenní provoz kanceláře';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-template-gallery', env: { KB_UVODNI_MAPA: 0, TZ: 'Europe/Prague' } });
  for (const [mail, name] of [[ANNA, 'Anna Nová'], [PETR, 'Petr Starý'], [JANA, 'Jana Malá']]) await inst.register(mail, { full_name: name });
  const { browser, chyby } = await H.browser();
  const A = await E.clovek(browser, inst, ANNA, chyby);
  const page = A.page;
  const asked = []; // what the Share window asked the server and how it answered
  page.on('response', (r) => { if (/\/api\/kb\/share$/.test(r.url())) asked.push(`${(JSON.parse(r.request().postData() || '{}')).action} ${r.status()}`); });

  const db = (id) => E.mapaZDb(inst, A.token, id);
  const wait = (fn, what, ms = 10000) => E.cekej(fn, ms, what);
  const has = (re) => page.evaluate((s) => [...document.querySelectorAll('button')].some((b) => new RegExp(s).test(b.innerText || '')), re);
  let preview = null; // what the preview said: the kind on the goal's card, how many steps claim they do not repeat
  // gallery → "Otevřít šablonu" on the card → "Použít šablonu" in the preview; returns the id of the new project
  const fromGallery = async (title) => {
    await page.goto(`${inst.base}/?view=templates`, { waitUntil: 'networkidle2' });
    await page.waitForFunction((t) => [...document.querySelectorAll('h3')].some((x) => x.innerText.trim() === t), { timeout: 45000 }, title);
    const open = await page.evaluateHandle((t) => {
      let el = [...document.querySelectorAll('h3')].find((x) => x.innerText.trim() === t);
      while (el && ![...el.querySelectorAll('button')].some((b) => /Otevřít šablonu/.test(b.innerText))) el = el.parentElement;
      return [...el.querySelectorAll('button')].find((b) => /Otevřít šablonu/.test(b.innerText));
    }, title);
    await open.asElement().click();
    await page.waitForSelector('.react-flow__node', { timeout: 45000 });
    await wait(() => has('Použít šablonu'), 'preview'); await sleep(800);
    preview = await page.evaluate(() => ({ goal: ((document.querySelector('.react-flow__node') || {}).innerText || '').trim().split('\n')[0], oneOff: document.querySelectorAll('[data-testid="node-process-plain"]').length }));
    await A.klikText('Použít šablonu');
    await wait(async () => !(await has('Použít šablonu')), 'project', 30000);
    await wait(async () => /\/map\/[a-z0-9]{15}$/.test(await page.evaluate(() => location.pathname)), 'address');
    return page.evaluate(() => location.pathname.split('/').pop());
  };
  const openShare = async () => {
    asked.length = 0;
    if (!(await A.klikText('Sdílet', 'header'))) return '';
    await page.waitForSelector('[data-testid="share-member-select"]', { timeout: 8000 }).catch(() => {});
    await wait(async () => asked.some((x) => x.startsWith('list')), 'list'); await sleep(600);
    return page.evaluate(() => (document.querySelector('[role="dialog"]') || {}).innerText || '');
  };
  const invite = async (mail, id) => {
    if (!(await C.vyber(page, '[data-testid="share-member-select"]', mail).catch(() => false))) return false;
    if (!(await A.klikText('Pozvat', '[role="dialog"]'))) return false;
    return wait(async () => ((await db(id)).shared_with || []).includes(mail), 'shared_with', 6000);
  };
  const close = async () => { await page.keyboard.press('Escape'); await page.waitForSelector('[role="dialog"]', { hidden: true, timeout: 5000 }).catch(() => {}); await sleep(300); };
  const drag = async (id, mapId) => {
    const before = E.uzel(await db(mapId), id).position;
    const box = await (await page.$(`.react-flow__node[data-id="${id}"] h3`)).boundingBox();
    const x = box.x + Math.min(20, box.width / 2), y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(x + 6 * i, y + 4 * i); await sleep(25); }
    await page.mouse.up();
    return wait(async () => { const p = E.uzel(await db(mapId), id).position; return p.x !== before.x || p.y !== before.y; }, 'move');
  };

  console.log('== a template of a process → a process, and its repeating steps belong to the person who made it ==');
  const id = await fromGallery(PROCES);
  {
    expect(preview.goal === 'Proces' && preview.oneOff === 0, `the preview already shows a process and does not claim that its steps do not repeat (${JSON.stringify(preview)})`);
    const m = await db(id);
    expect(m.title === PROCES && m.nodes.length > 3, `the project is in the database (${m.title}, ${(m.nodes || []).length} cards)`);
    expect(m.kind === 'process', `it is a process (${m.kind || 'an ordinary project'})`);
    expect(await page.$eval('[data-testid="map-style-chip"]', (e) => e.dataset.kind).catch(() => '') === 'process', 'and the chip at its name says so');
    const rules = ((await inst.api('GET', `/api/kb/rules?map=${id}`, { token: A.token })).json || {}).rules || [];
    const repeating = [...new Set(rules.filter((r) => (r.actions || []).some((a) => a.type === 'set_deadline')).map((r) => r.node_id))];
    expect(repeating.length >= 2, `the template brought its repeating steps (${repeating.length})`);
    const state = (mm) => repeating.map((i) => { const d = (E.uzel(mm, i) || {}).data || {}; return `${d.title}: ${d.owner || 'nobody'}, ${d.deadline || 'no deadline'}`; });
    const mine = (mm) => repeating.every((i) => { const d = (E.uzel(mm, i) || {}).data || {}; return d.owner === ANNA && /^\d{4}-\d{2}-\d{2}$/.test(d.deadline || ''); });
    expect(mine(m), `each has its first deadline and Anna as the assignee (${state(m).join(' | ')})`);
    const labels = () => page.$$eval('[data-testid="node-rhythm-label"]', (l) => l.map((e) => e.innerText.trim()));
    expect(await wait(async () => (await labels()).length === repeating.length, 'labels', 6000), `every repeating step says how often it comes back (${(await labels()).join(' | ')})`);
    // the canvas must hold the same: moving a single card saves the whole canvas over the database
    expect(await drag(repeating[0], id), `Anna moved the card "${E.uzel(m, repeating[0]).data.title}"`);
    await sleep(1500);
    const after = await db(id);
    expect(mine(after), `the assignee and the deadline survived that save (${state(after).join(' | ')})`);
  }

  console.log('== right after "Použít šablonu", without a reload, the project can be shared ==');
  {
    const id2 = await fromGallery(PROCES);
    const w = await openShare();
    expect(!/nenalezena|nepodařilo načíst/i.test(w) && asked.includes('list 200'), `the Share window knows the project (${asked.join(', ')}; ${w.replace(/\s+/g, ' ').slice(0, 90)})`);
    expect(await invite(PETR, id2), `Anna invited Petr (${asked.join(', ')})`);
    await close();
    expect((await inst.api('GET', `/api/collections/goalmaps/records/${id2}`, { token: await inst.login(PETR) })).status === 200, 'and Petr can open the project');
  }

  console.log('== a template of my own with an assignee: the window lists who got access with the project ==');
  {
    const t = await inst.api('POST', '/api/collections/templates/records', { token: A.token, body: {
      title: 'Nástup kolegy', node_type: 'mise', goal: 'Nástup kolegy', visibility: 'personal',
      ai_nodes: [{ id: 'k', title: 'Nástup kolegy', parentId: null }, { id: 'a', title: 'Připravit stůl', parentId: 'k', owner: PETR }, { id: 'b', title: 'Založit účty', parentId: 'k' }] } });
    expect(t.status === 200, `premise: the template is saved (${t.status})`);
    const id3 = await fromGallery('Nástup kolegy');
    const m = await db(id3);
    expect(m.kind === '', 'an ordinary template still makes an ordinary project');
    expect((m.shared_with || []).includes(PETR), 'Petr got access with his step (in the database)');
    const w = await openShare();
    expect(/Petr Starý/.test(w), `the Share window lists him (${w.replace(/\s+/g, ' ').slice(0, 160)})`);
    expect(await invite(JANA, id3), 'and Jana can be added');
    await close();
  }

  console.log('== a project started from an empty draft can be shared right away as well ==');
  {
    await page.goto(`${inst.base}/map/new`, { waitUntil: 'networkidle2' });
    await wait(() => has('Vytvořit cíl projektu'), 'draft'); await sleep(500);
    await A.klikText('Vytvořit cíl projektu');
    await page.waitForSelector('[role="dialog"] #title', { timeout: 8000 });
    await page.type('[role="dialog"] #title', 'Nový sklad');
    await A.klikText('Uložit', '[role="dialog"]');
    expect(await wait(async () => /\/map\/[a-z0-9]{15}$/.test(await page.evaluate(() => location.pathname)), 'created'), 'the project was created by its first card');
    const id4 = await page.evaluate(() => location.pathname.split('/').pop());
    await sleep(1500);
    await openShare();
    expect(asked.includes('list 200') && await invite(PETR, id4), `Anna invited Petr (${asked.join(', ')})`);
  }

  const real = chyby.filter((c) => !/favicon|ResizeObserver/.test(c));
  expect(real.length === 0, `the console is clean (${real.slice(0, 2).join(' | ').slice(0, 200) || 'no errors'})`);
}, { nazev: 'UI-TEMPLATE-FROM-GALLERY' });
