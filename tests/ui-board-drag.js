// UI: the board (Kanban) on the Tasks page — cards really move between the columns (code analysis 6, F2-07; decided by the
// product owner on 22 Dec 2026). Until then only leftover task records could be dragged and nobody has any, while an empty
// column said "Drag a task here" and the docs promised it.
//   • computer: a card dropped in another column changes the status of its step, stands there at once, goes back when the
//     save fails; dropped outside or in its own column it changes nothing; a press opens the task, Enter too
//   • the order in a column is by the due date and a drop moves the one card only: the page lists the projects by their last
//     change, so with their order every drop sent one project to the top and the cards of the others jumped
//   • the same rules as the status badge of the table: a waiting task asks first, a recurring one says its next due date
//     and offers no "Undo", a rule that moved the task on is named; who may not change the status learns why, nothing is sent
//   • phone: a swipe scrolls, a tap opens, holding the card lifts it and shows the three columns at the bottom of the screen
const H = require('./_harness');
const { odpovezOkno } = require('./_app-dialogy');
const { expect, sleep } = H;
const SHOTS = process.env.KB_SHOTS || ''; // a folder: pictures while dragging
const COLS = ['todo', 'in_progress', 'done'];

H.beh(async () => {
  const ENV = { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0 };
  let inst = await H.startInstance({ slug: 'ui-board-drag', env: ENV, volume: true });
  const people = { jana: 'jana@e2e.cz', lucie: 'lucie@e2e.cz', petr: 'petr@e2e.cz' };
  await inst.register(people.jana, { full_name: 'Jana Dvořáková' }); // the first account = admin
  await inst.register(people.lucie, { full_name: 'Lucie Marková' });
  await inst.register(people.petr, { full_name: 'Petr Novák' });
  const J = await inst.login(people.jana);
  const today = inst.exec('date +%F').trim();
  const plus = (n) => { const [y, m, d] = today.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)); };
  const key = (d) => d.toISOString().slice(0, 10);
  const node = (id, x, y, data) => ({ id, type: 'goalNode', position: { x, y }, data: Object.assign({ status: 'todo' }, data) });
  const apex = (title) => ({ id: 'root', type: 'apexNode', position: { x: 600, y: 0 }, data: { apexText: title, title, status: 'todo' } });
  const edges = (pairs) => pairs.map(([s, t]) => ({ id: `e-${s}-${t}`, source: s, target: t }));
  const mk = async (title, nodes, pairs) => (await inst.api('POST', '/api/collections/goalmaps/records', { token: J, body: { title, nodes, edges: edges(pairs) } })).json;
  const byt = await mk('Rekonstrukce bytu', [
    apex('Byt k nastěhování'),
    node('okna', 0, 220, { title: 'Objednat okna', owner: people.jana, deadline: key(plus(3)) }),
    node('obklady', 250, 220, { title: 'Vybrat obklady', owner: people.lucie, deadline: key(plus(6)) }),
    node('kuchyn', 500, 220, { title: 'Kuchyňská linka', owner: people.jana, waitForChildren: true }),
    node('zamerit', 500, 440, { title: 'Zaměřit kuchyň', owner: people.lucie }),
    node('podlahy', 750, 220, { title: 'Pokládka podlah', owner: people.petr, status: 'in_progress', deadline: key(plus(9)) }),
    node('uklid', 1000, 220, { title: 'Týdenní úklid', owner: people.jana, status: 'in_progress', deadline: today }),
    node('elektro', 1250, 220, { title: 'Revize elektřiny', owner: people.jana, status: 'done', deadline: key(plus(-8)) }),
  ], [['root', 'okna'], ['root', 'obklady'], ['root', 'kuchyn'], ['kuchyn', 'zamerit'], ['root', 'podlahy'], ['root', 'uklid'], ['root', 'elektro']]);
  const desk = await mk('Reklamace', [
    apex('Reklamace vyřízené'), node('D1', 0, 220, { title: 'Přijato' }), node('D2', 300, 220, { title: 'V řešení' }),
    node('R1', 0, 440, { title: 'Reklamace 118', owner: people.jana, status: 'in_progress' }),
  ], [['root', 'D1'], ['root', 'D2'], ['D1', 'R1']]);
  const rule = (body) => inst.api('POST', '/api/kb/rules/save', { token: J, body: Object.assign({ trigger: { type: 'node_status_changed', status: 'done' }, conditions: [] }, body) });
  const rec = await rule({ map: byt.id, name: 'Opakování: Týdenní úklid', node_id: 'uklid', actions: [{ type: 'set_status', status: 'todo' }, { type: 'set_deadline', advance: 'weekly' }] });
  const kan = await rule({ map: desk.id, name: 'Kanban: Přijato → V řešení', conditions: [{ field: 'parent', op: 'eq', value: 'D1' }], actions: [{ type: 'move_node', to: 'D2' }, { type: 'set_status', status: 'todo' }] });
  for (const [email, permission] of [[people.lucie, 'work'], [people.petr, 'read']]) await inst.api('POST', '/api/kb/share', { token: J, body: { action: 'share', mapId: byt.id, email, permission, quiet: true } });
  expect(!!byt.id && !!desk.id && rec.status === 200 && kan.status === 200, `two projects, a recurring task and a kanban rule are ready (${rec.status}, ${kan.status}${kan.status === 200 ? '' : ' ' + JSON.stringify(kan.json).slice(0, 160)})`);
  // the project without the carried card is the one changed last — a drop then changes which one that is
  await inst.api('PATCH', `/api/collections/goalmaps/records/${desk.id}`, { token: J, body: { color: '#22c55e' } });
  const stepOf = async (mapId, id) => (await inst.api('GET', `/api/collections/goalmaps/records/${mapId}`, { token: J })).json.nodes.find((n) => n.id === id).data;

  // ---- a browser window of one person; every write of a step is recorded, slowed down or failed on request ----
  const { browser, chyby: errors } = await H.browser();
  const open = async (email, viewport) => {
    const page = await (await browser.createBrowserContext()).newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !H.cizihoPuvodu(m)) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.setViewport(viewport);
    const w = { page, writes: [], mode: 'normal', email };
    await page.setRequestInterception(true);
    page.on('request', async (r) => {
      const write = r.method() === 'POST' && /\/api\/kb\/(node-update|node-status)/.test(r.url());
      if (write) {
        w.writes.push(JSON.parse(r.postData() || '{}'));
        if (w.mode === 'slow') await sleep(1500);
        if (w.mode === 'fail') { r.respond({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }); return; }
      }
      r.continue().catch(() => {});
    });
    await page.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('#email'); await page.type('#email', email); await page.type('#password', H.PW);
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
    await toBoard(w);
    return w;
  };
  const toBoard = async (w, query = '') => {
    await w.page.goto(`${inst.base}/tasks?view=board${query}`, { waitUntil: 'networkidle2' });
    await w.page.waitForSelector('[data-testid="board-card"]', { timeout: 20000 });
    await sleep(700); w.writes.length = 0;
  };
  const board = (w) => w.page.evaluate((cols) => Object.fromEntries(cols.map((s) => {
    const col = document.querySelector(`[data-testid="board-col-${s}"]`);
    const cards = [...col.querySelectorAll('[data-testid="board-card"]')];
    return [s, { titles: cards.map((c) => c.querySelector('p').innerText.trim()), counter: Number(col.querySelector('[data-testid="board-col-count"]').innerText) }];
  })), COLS);
  const columnOf = async (w, title) => { const b = await board(w); return COLS.filter((s) => b[s].titles.includes(title)).join('+'); };
  const inColumn = async (w, title, status) => { for (let i = 0; i < 40; i++) { if ((await columnOf(w, title)) === status) return true; await sleep(150); } return false; };
  const cardAt = async (w, title) => {
    await w.page.evaluate((t) => [...document.querySelectorAll('[data-testid="board-card"]')].find((x) => x.querySelector('p').innerText.trim() === t).scrollIntoView({ block: 'center' }), title);
    await sleep(120);
    return w.page.evaluate((t) => { const r = [...document.querySelectorAll('[data-testid="board-card"]')].find((x) => x.querySelector('p').innerText.trim() === t).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height }; }, title);
  };
  const columnX = (w, status) => w.page.evaluate((s) => { const r = document.querySelector(`[data-testid="board-col-${s}"]`).getBoundingClientRect(); return r.left + r.width / 2; }, status);
  const lifted = (w) => w.page.evaluate(() => !!document.querySelector('[data-testid="board-lifted"]'));
  // mouse: press the card, carry it sideways into the column at the same height (or to a given point), let go
  const drag = async (w, title, to, { point, release = true } = {}) => {
    const from = await cardAt(w, title);
    const end = point || { x: await columnX(w, to), y: from.y };
    await w.page.mouse.move(from.x, from.y); await w.page.mouse.down();
    await w.page.mouse.move(from.x + 10, from.y + 4, { steps: 3 }); await sleep(80);
    await w.page.mouse.move(end.x, end.y, { steps: 10 }); await sleep(150);
    const during = { lifted: await lifted(w), over: await w.page.evaluate(() => (document.querySelector('[data-board-over="true"]') || { dataset: {} }).dataset.testid || '') };
    if (release) { await w.page.mouse.up(); await sleep(80); }
    return during;
  };
  const notice = async (w, wanted = '') => {
    for (let i = 0; i < 30; i++) {
      const n = await w.page.evaluate(() => { const v = document.querySelector('[data-testid="action-notice"]'); return v ? { text: v.innerText.replace(/\s+/g, ' ').trim(), undo: !!v.querySelector('[data-testid="undo-action"]') } : { text: '', undo: false }; });
      if (n.text && n.text.includes(wanted)) return n;
      await sleep(100);
    }
    return { text: '', undo: false };
  };
  const said = async (w) => { for (let i = 0; i < 20; i++) { const t = await w.page.evaluate(() => [...document.querySelectorAll('[data-testid="toast-viewport"]:not([data-slot])')].map((v) => v.innerText.replace(/\s+/g, ' ').trim()).join(' ').trim()); if (t) return t; await sleep(100); } return ''; };
  // the text of the open window with what is in its fields (they are filled a moment after it appears)
  const windowOpen = async (w, title) => {
    await w.page.waitForFunction((t) => { const d = document.querySelector('[role="dialog"]'); return !!d && [d.innerText, ...[...d.querySelectorAll('input, textarea')].map((i) => i.value)].join(' ').includes(t); }, { timeout: 4000 }, title).catch(() => {});
    return w.page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); return d ? [...[...d.querySelectorAll('input, textarea')].map((i) => i.value), d.innerText].join(' ').replace(/\s+/g, ' ').trim() : ''; });
  };
  const closeWindow = async (w) => { await w.page.keyboard.press('Escape'); await w.page.waitForSelector('[role="dialog"]', { hidden: true, timeout: 5000 }).catch(() => {}); await sleep(250); };
  const shot = async (w, name) => { if (SHOTS) await w.page.screenshot({ path: `${SHOTS}/${name}.png` }); };

  console.log('== computer: a card moves to another column ==');
  const jana = await open(people.jana, { width: 1400, height: 900 });
  const before = await board(jana);
  const inOrder = { todo: ['Objednat okna', 'Vybrat obklady', 'Reklamace vyřízené', 'Přijato', 'V řešení', 'Byt k nastěhování', 'Kuchyňská linka', 'Zaměřit kuchyň'], in_progress: ['Týdenní úklid', 'Pokládka podlah', 'Reklamace 118'], done: ['Revize elektřiny'] };
  for (const s of COLS) expect(before[s].titles.join(' | ') === inOrder[s].join(' | '), `${s}: the nearest due date on top, below the undated ones by project (${before[s].titles.join(' | ')})`);
  let d = await drag(jana, 'Objednat okna', 'in_progress', { release: false });
  await shot(jana, 'pocitac-tazeni');
  expect(d.lifted && d.over === 'board-col-in_progress', `while dragging the card follows the mouse and the column under it is marked (${JSON.stringify(d)})`);
  await jana.page.mouse.up();
  expect(await inColumn(jana, 'Objednat okna', 'in_progress'), `the card stands in "In progress" (${await columnOf(jana, 'Objednat okna')})`);
  let n = await notice(jana, 'Objednat okna');
  await shot(jana, 'pocitac-presunuto');
  expect((await stepOf(byt.id, 'okna')).status === 'in_progress' && jana.writes.length === 1, `the status of the step is saved, with one write (${(await stepOf(byt.id, 'okna')).status}, ${jana.writes.length})`);
  expect(JSON.stringify(Object.keys(jana.writes[0]?.data || {})) === '["status"]', `and the write carries the status only (${JSON.stringify(jana.writes[0]?.data)})`);
  await sleep(1200); // the page reads the changed project again: that is when the cards jumped
  const after = await board(jana);
  expect(after.todo.counter === before.todo.counter - 1 && after.in_progress.counter === before.in_progress.counter + 1 && COLS.every((s) => after[s].counter === after[s].titles.length), `the counters follow (${COLS.map((s) => `${before[s].counter}→${after[s].counter}`).join(', ')})`);
  const others = (b) => COLS.map((s) => b[s].titles.filter((x) => x !== 'Objednat okna').join(' | ')).join(' || ');
  expect(others(after) === others(before), `the other cards stayed where they were (${others(before)} → ${others(after)})`);
  expect(n.text.includes('Přesunuto do sloupce Probíhá') && n.undo, `the notice names the column and the task and offers "Undo" (${n.text})`);
  if (n.undo) await jana.page.click('[data-testid="undo-action"]');
  expect(await inColumn(jana, 'Objednat okna', 'todo') && (await stepOf(byt.id, 'okna')).status === 'todo', `"Undo" puts it back (${await columnOf(jana, 'Objednat okna')}, ${(await stepOf(byt.id, 'okna')).status})`);

  console.log('== computer: the card does not jump back while the server is slow ==');
  jana.mode = 'slow'; jana.writes.length = 0;
  await drag(jana, 'Objednat okna', 'done');
  const seen = [];
  for (let i = 0; i < 24; i++) { seen.push(await columnOf(jana, 'Objednat okna')); await sleep(100); }
  expect(seen.every((s) => s === 'done') && jana.writes.length === 1, `it stands in "Done" from the drop until the answer and after it (${[...new Set(seen)].join(', ')}; ${jana.writes.length} write)`);
  expect((await board(jana)).done.titles.join(' | ') === 'Objednat okna | Revize elektřiny', `in "Done" the latest due date is on top (${(await board(jana)).done.titles.join(' | ')})`);
  jana.mode = 'normal';
  await drag(jana, 'Objednat okna', 'todo'); await inColumn(jana, 'Objednat okna', 'todo'); await sleep(400);

  console.log('== computer: a drop that means nothing changes nothing ==');
  jana.writes.length = 0;
  await drag(jana, 'Objednat okna', 'todo', { point: { x: await columnX(jana, 'todo') + 40, y: 700 } });
  await drag(jana, 'Objednat okna', '', { point: { x: 700, y: 30 } }); await sleep(400);
  expect(jana.writes.length === 0 && (await columnOf(jana, 'Objednat okna')) === 'todo' && !(await jana.page.$('[role="dialog"]')), `dropped in its own column and above the board: nothing is sent, no window opens (${jana.writes.length} writes, ${await columnOf(jana, 'Objednat okna')})`);
  // "Done" is the shortest column: the card lands there even when let go under its last card
  const under = await jana.page.evaluate(() => { const cards = document.querySelectorAll('[data-testid="board-col-done"] [data-testid="board-card"]'); return Math.min(innerHeight - 30, cards[cards.length - 1].getBoundingClientRect().bottom + 260); });
  d = await drag(jana, 'Objednat okna', 'done', { point: { x: await columnX(jana, 'done'), y: under } });
  expect(d.over === 'board-col-done' && await inColumn(jana, 'Objednat okna', 'done'), `let go under the last card of a short column it still lands there (${d.over || 'no column'}, ${await columnOf(jana, 'Objednat okna')})`);
  await drag(jana, 'Objednat okna', 'todo'); await inColumn(jana, 'Objednat okna', 'todo'); await sleep(400);

  console.log('== computer: a press opens the task ==');
  let at = await cardAt(jana, 'Objednat okna'); jana.writes.length = 0;
  await jana.page.mouse.click(at.x, at.y);
  let text = await windowOpen(jana, 'Objednat okna');
  expect(text.includes('Objednat okna'), `a click opens the window of the task (${text.slice(0, 60)})`);
  await closeWindow(jana);
  await jana.page.evaluate(() => { const c = [...document.querySelectorAll('[data-testid="board-card"]')].find((x) => x.querySelector('p').innerText.trim() === 'Objednat okna'); (c.closest('[tabindex]') || c).focus(); });
  await jana.page.keyboard.press('Enter');
  text = await windowOpen(jana, 'Objednat okna');
  expect(text.includes('Objednat okna'), `Enter on the focused card opens it too (${text.slice(0, 60)})`);
  await closeWindow(jana);
  const hint = await jana.page.evaluate(() => [...document.querySelectorAll('[data-testid="board-card"]')].map((c) => c.getAttribute('title') || (c.closest('[title]') || { title: '' }).title));
  expect(hint.every((x) => x.startsWith('Otevřít úkol') && !/v mapě/.test(x)), `the hint of a card says what the press does (${[...new Set(hint)].join(' | ')})`);

  console.log('== computer: a waiting task asks first ==');
  jana.writes.length = 0;
  await drag(jana, 'Kuchyňská linka', 'in_progress');
  let q = await odpovezOkno(jana.page, false).catch(() => '');
  await sleep(300);
  expect(/čeká na dokončení podúkolů/.test(q) && jana.writes.length === 0 && (await columnOf(jana, 'Kuchyňská linka')) === 'todo', `"No": nothing is sent and the card goes back (${q || 'no question'}; ${await columnOf(jana, 'Kuchyňská linka')})`);
  await drag(jana, 'Kuchyňská linka', 'in_progress');
  q = await odpovezOkno(jana.page, true).catch(() => '');
  expect(!!q && await inColumn(jana, 'Kuchyňská linka', 'in_progress') && (await stepOf(byt.id, 'kuchyn')).status === 'in_progress', `"Yes": it is saved (${(await stepOf(byt.id, 'kuchyn')).status})`);

  console.log('== computer: the same card carried on before the first answer ==');
  await drag(jana, 'Kuchyňská linka', 'todo'); await inColumn(jana, 'Kuchyňská linka', 'todo'); await sleep(400);
  jana.mode = 'slow'; jana.writes.length = 0;
  await drag(jana, 'Kuchyňská linka', 'in_progress');
  await odpovezOkno(jana.page, true).catch(() => '');
  await drag(jana, 'Kuchyňská linka', 'done');
  q = await odpovezOkno(jana.page, true, 700).catch(() => '');
  expect(!q, `it already stands in "In progress", so nothing is asked again (${q || 'no question'})`);
  n = await notice(jana, 'do sloupce Hotovo');
  jana.mode = 'normal';
  expect(n.undo && (await stepOf(byt.id, 'kuchyn')).status === 'done' && jana.writes.length === 2, `both moves are saved, the second one decides (${jana.writes.map((x) => x.data?.status).join(', ')}; ${n.text})`);
  if (n.undo) await jana.page.click('[data-testid="undo-action"]');
  expect(await inColumn(jana, 'Kuchyňská linka', 'in_progress') && (await stepOf(byt.id, 'kuchyn')).status === 'in_progress', `"Undo" takes back the second move only (${(await stepOf(byt.id, 'kuchyn')).status})`);

  console.log('== computer: a recurring task, and a rule that moves the task on ==');
  await sleep(500);
  await drag(jana, 'Týdenní úklid', 'done');
  const nextCs = plus(7).toLocaleDateString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  n = await notice(jana, 'Týdenní úklid');
  const w1 = await stepOf(byt.id, 'uklid');
  expect(w1.status === 'todo' && w1.deadline === key(plus(7)) && await inColumn(jana, 'Týdenní úklid', 'todo'), `dropped in "Done" it comes back for the next week (${w1.status}, ${w1.deadline}, ${await columnOf(jana, 'Týdenní úklid')})`);
  expect(n.text.replace(/\u00a0/g, ' ').includes(`Hotovo. Další termín ${nextCs}`) && !n.undo, `the notice says the next due date and offers no "Undo" (${n.text})`);
  await drag(jana, 'Reklamace 118', 'done');
  n = await notice(jana, 'Reklamace 118');
  const r1 = (await inst.api('GET', `/api/collections/goalmaps/records/${desk.id}`, { token: J })).json;
  expect(r1.nodes.find((x) => x.id === 'R1').data.status === 'todo' && r1.edges.some((e) => e.source === 'D2' && e.target === 'R1') && await inColumn(jana, 'Reklamace 118', 'todo'), 'the rule of the project sent the task on and the card stands where the rule put it');
  expect(/Pravidlo projektu/.test(n.text) && n.text.includes('Založeno') && !n.undo, `and the notice says so instead of "moved to Done" (${n.text})`);

  console.log('== computer: a failed save ==');
  jana.mode = 'fail'; await sleep(500);
  await drag(jana, 'Objednat okna', 'done');
  const why = await said(jana);
  await shot(jana, 'pocitac-chyba');
  expect(await inColumn(jana, 'Objednat okna', 'todo') && (await stepOf(byt.id, 'okna')).status === 'todo' && /nepovedl/.test(why), `the card goes back and the failure is said (${await columnOf(jana, 'Objednat okna')}; ${why.slice(0, 90)})`);
  jana.mode = 'normal';

  console.log('== computer: the board under a filter ==');
  await toBoard(jana, '&status=todo');
  await drag(jana, 'Objednat okna', 'in_progress');
  n = await notice(jana, 'Objednat okna'); await sleep(600);
  expect((await stepOf(byt.id, 'okna')).status === 'in_progress' && (await columnOf(jana, 'Objednat okna')) === '' && n.undo, `the filter "To do" is on: the moved card leaves the board and the notice still offers "Undo" (${n.text})`);
  if (n.undo) await jana.page.click('[data-testid="undo-action"]');
  expect(await inColumn(jana, 'Objednat okna', 'todo'), '"Undo" brings it back');
  await jana.page.browserContext().close();

  console.log('== collaborator and reader: only their own work ==');
  const lucie = await open(people.lucie, { width: 1400, height: 900 });
  d = await drag(lucie, 'Objednat okna', 'in_progress'); await sleep(200);
  let deny = await said(lucie);
  await shot(lucie, 'spolupracovnice-cizi');
  expect(!d.lifted && lucie.writes.length === 0 && (await columnOf(lucie, 'Objednat okna')) === 'todo', `collaborator, somebody else's task: the card stays and nothing is sent (${lucie.writes.length} writes)`);
  expect(deny.includes('Tento úkol není váš'), `and she learns why (${deny})`);
  await drag(lucie, 'Vybrat obklady', 'in_progress');
  expect(await inColumn(lucie, 'Vybrat obklady', 'in_progress') && (await stepOf(byt.id, 'obklady')).status === 'in_progress', `collaborator, her own task: it moves (${(await stepOf(byt.id, 'obklady')).status})`);
  const spoken = await lucie.page.evaluate(() => [...document.querySelectorAll('[id^="DndLiveRegion"]')].map((e) => e.textContent).join(' '));
  expect(/Vybrat obklady puštěno: sloupec Probíhá/.test(spoken), `a screen reader hears where the card went (${spoken})`);
  await lucie.page.browserContext().close();
  const petr = await open(people.petr, { width: 1400, height: 900 });
  await drag(petr, 'Objednat okna', 'done'); await sleep(200);
  deny = await said(petr);
  expect(petr.writes.length === 0 && deny.includes('Tento úkol není váš'), `reader, somebody else's task: nothing is sent and the reason is said (${deny})`);
  await drag(petr, 'Pokládka podlah', 'done');
  expect(await inColumn(petr, 'Pokládka podlah', 'done') && (await stepOf(byt.id, 'podlahy')).status === 'done', `reader, his own task: it moves (${(await stepOf(byt.id, 'podlahy')).status})`);
  await petr.page.browserContext().close();

  console.log('== phone 390 px: a finger ==');
  const phone = await open(people.jana, { width: 390, height: 844, isMobile: true, hasTouch: true });
  const touch = phone.page.touchscreen;
  await phone.page.evaluate(() => scrollTo(0, 0)); await sleep(200);
  const y0 = await phone.page.evaluate(() => scrollY);
  at = await phone.page.evaluate(() => { const c = [...document.querySelectorAll('[data-testid="board-card"]')].map((x) => x.getBoundingClientRect()).find((r) => r.top > 60 && r.bottom < innerHeight - 20) || document.querySelector('[data-testid="board-card"]').getBoundingClientRect(); return { x: c.left + 60, y: c.top + 20 }; });
  await touch.touchStart(at.x, at.y); for (let i = 1; i <= 12; i++) { await touch.touchMove(at.x, at.y - i * 25); await sleep(12); } await touch.touchEnd(); await sleep(500);
  const y1 = await phone.page.evaluate(() => scrollY);
  expect(y1 > y0 + 60 && phone.writes.length === 0 && !(await phone.page.$('[role="dialog"]')), `a swipe over a card scrolls the page and changes nothing (${y0} → ${y1} px, ${phone.writes.length} writes)`);
  at = await cardAt(phone, 'Objednat okna');
  await touch.tap(at.x, at.y);
  text = await windowOpen(phone, 'Objednat okna'); await closeWindow(phone);
  expect(text.includes('Objednat okna'), 'a tap opens the task');
  at = await cardAt(phone, 'Objednat okna');
  await touch.touchStart(at.x, at.y); await sleep(420); await touch.touchEnd();
  text = await windowOpen(phone, 'Objednat okna'); await closeWindow(phone);
  expect(text.includes('Objednat okna') && phone.writes.length === 0, 'a slow tap (the finger rested on the card, did not move) opens it as well');
  at = await cardAt(phone, 'Objednat okna');
  await touch.touchStart(at.x, at.y); await sleep(330); await touch.touchMove(at.x + 6, at.y + 14); await sleep(200);
  const bar = await phone.page.evaluate((cols) => cols.map((s) => { const e = document.querySelector(`[data-testid="board-drop-${s}"]`); if (!e) return null; const r = e.getBoundingClientRect(); return { s, x: r.left + r.width / 2, y: r.top + r.height / 2, h: Math.round(r.height), w: Math.round(r.width), inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.top > innerHeight / 2, text: e.innerText.trim() }; }).filter(Boolean), COLS);
  await shot(phone, 'telefon-tazeni');
  expect(bar.length === 3 && bar.every((b) => b.inside && b.h >= 44 && b.w >= 44), `holding the card shows the three columns at the bottom of the screen (${bar.map((b) => `${b.text} ${b.w}×${b.h}`).join(', ') || 'nothing'})`);
  const to = bar.find((b) => b.s === 'done') || { x: 330, y: 800 };
  for (let i = 1; i <= 10; i++) { await touch.touchMove(at.x + (to.x - at.x) * i / 10, at.y + (to.y - at.y) * i / 10); await sleep(25); }
  await sleep(150); await shot(phone, 'telefon-nad-hotovo');
  await touch.touchEnd();
  n = await notice(phone, 'Objednat okna'); await sleep(300); await shot(phone, 'telefon-presunuto');
  expect(await inColumn(phone, 'Objednat okna', 'done') && (await stepOf(byt.id, 'okna')).status === 'done', `let go over "Done" the task is done (${(await stepOf(byt.id, 'okna')).status})`);
  expect(n.text.includes('Přesunuto do sloupce Hotovo') && n.undo, `the notice is there on the phone too (${n.text})`);
  const reach = await phone.page.evaluate(() => { const u = document.querySelector('[data-testid="undo-action"]'); const r = u.getBoundingClientRect(); return [-21, 0, 21].map((dy) => u.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + dy))); });
  expect(reach.every(Boolean), `"Undo" takes a finger 44 px high (21 px above, the middle, 21 px below: ${reach.join(', ')})`);
  // the notice lies at the bottom edge, where the bar comes with the next card
  at = await cardAt(phone, 'Týdenní úklid');
  await touch.touchStart(at.x, at.y); await sleep(330); await touch.touchMove(at.x + 6, at.y + 14); await sleep(250);
  const free = await phone.page.evaluate((cols) => cols.filter((s) => { const e = document.querySelector(`[data-testid="board-drop-${s}"]`); if (!e) return false; const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }), COLS);
  await shot(phone, 'telefon-druha-karta');
  await touch.touchMove(at.x, at.y); await sleep(60); await touch.touchEnd(); await sleep(300); await closeWindow(phone);
  expect(free.length === 3, `lifting the next card puts the notice away, nothing lies over the bar (${free.join(', ') || 'covered'})`);
  const rest = await phone.page.evaluate((cols) => ({ bar: cols.some((s) => { const e = document.querySelector(`[data-testid="board-drop-${s}"]`); return e && e.getBoundingClientRect().height > 0; }), over: document.documentElement.scrollWidth - document.documentElement.clientWidth }), COLS);
  expect(!rest.bar && rest.over <= 0, `after the drop the bar is gone and nothing sticks out of the screen (${JSON.stringify(rest)})`);
  await phone.page.browserContext().close();

  console.log('== a locked instance (the trial is over) ==');
  inst = await H.startInstance({ slug: 'ui-board-drag', env: Object.assign({ KB_TRIAL_UNTIL: '2020-01-01' }, ENV), volume: true });
  const locked = await open(people.jana, { width: 1400, height: 900 });
  d = await drag(locked, 'Zaměřit kuchyň', 'in_progress'); await sleep(200);
  deny = await said(locked);
  expect(locked.writes.length === 0 && !d.lifted && /Zkušební doba skončila/.test(deny), `nothing is sent and the reason is the sentence of the strip (${deny})`);

  // 500 = the failure made here; 402 = the locked instance refusing its writes
  const real = errors.filter((e) => !/ERR_NETWORK_CHANGED|status of (500|402)/.test(e));
  expect(real.length === 0, `no console errors (${real.slice(0, 3).join(' | ')})`);
}, { nazev: 'UI-BOARD-DRAG' });
