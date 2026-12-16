// UI: the board (Kanban) on the Tasks page shows what the table shows under the same filters
// (decision 26 Nov 2026). Until then it took only nodes with a due date: a member with 17 open
// items saw 8 cards, a new admin "0 · 0 · 0, Drag a task here" above 34 table rows.
//   • number of cards === number of table rows that match the filter THEMSELVES (counted from the
//     data over the API) — no filter, My tasks, status, search; admin and member. The table also
//     keeps parent rows as the context of the outline; those are NOT cards (the board has no outline)
//   • under My tasks no card has another assignee; under the status "done" the "to do" column is empty
//   • an item without a due date is on the board; in a column the undated cards follow the dated ones
//   • the counter in a column header === the cards in that column
//   • "Drag a task here" only in a column that is really empty
const H = require('./_harness');
const { expect, sleep } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-nastenka-vse', env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0 } });
  await inst.register('jana@e2e.cz', { full_name: 'Jana Dvořáková' });   // the first account = admin
  await inst.register('lucie@e2e.cz', { full_name: 'Lucie Marková' });
  const J = await inst.login('jana@e2e.cz');
  const L = 'lucie@e2e.cz';
  const node = (id, x, data) => ({ id, type: 'goalNode', position: { x, y: 220 }, data: Object.assign({ status: 'todo' }, data) });
  const apex = (title) => ({ id: 'root', type: 'apexNode', position: { x: 300, y: 0 }, data: { apexText: title, title, status: 'todo' } });
  const edges = (pairs) => pairs.map(([s, t]) => ({ id: `e-${s}-${t}`, source: s, target: t }));
  // Project 1 (shared with Lucie): 8 rows = the apex + 7 nodes; 2 of them have a due date
  const P1 = (await inst.api('POST', '/api/collections/goalmaps/records', { token: J, body: { title: 'Rekonstrukce', nodes: [
    apex('Byt'),
    node('a1', 0, { title: 'Obklady s termínem', owner: L, deadline: '2031-12-04' }),
    node('a2', 200, { title: 'Malování bez termínu', owner: L }),
    node('a3', 400, { title: 'Podlahy bez termínu', owner: L, status: 'in_progress' }),
    node('a4', 600, { title: 'Kuchyň Jany', owner: 'jana@e2e.cz' }),
    node('a5', 800, { title: 'Elektřina hotová', owner: 'jana@e2e.cz', status: 'done', deadline: '2031-11-20' }),
    node('a6', 1000, { title: 'Volná věc' }),
    node('c1', 600, { title: 'Dřez pod kuchyní', owner: L }),
  ], edges: edges([['root', 'a1'], ['root', 'a2'], ['root', 'a3'], ['root', 'a4'], ['root', 'a5'], ['root', 'a6'], ['a4', 'c1']]) } })).json;
  await inst.api('POST', '/api/kb/share', { token: J, body: { action: 'share', mapId: P1.id, email: L, permission: 'work', quiet: true } });
  // Project 2 (Jana's own): 4 rows, NOT ONE due date — the "new admin" case
  const P2 = (await inst.api('POST', '/api/collections/goalmaps/records', { token: J, body: { title: 'Nový projekt bez termínů', nodes: [
    apex('Rozjezd'), node('b1', 0, { title: 'První věc' }), node('b2', 200, { title: 'Druhá věc' }), node('b3', 400, { title: 'Třetí věc', status: 'in_progress' }),
  ], edges: edges([['root', 'b1'], ['root', 'b2'], ['root', 'b3']]) } })).json;
  expect(!!P1.id && !!P2.id, 'two projects created');

  const { page, chyby: errors } = await H.browser();
  const signIn = async (email) => {
    await page.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('#email'); await page.type('#email', email); await page.type('#password', H.PW);
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
    await sleep(1000);
  };
  const open = async (view, query, search) => {
    await page.goto(`${inst.base}/tasks?view=${view}${query ? '&' + query : ''}`, { waitUntil: 'networkidle2' });
    await page.waitForSelector(view === 'board' ? '[data-testid="board-col-todo"]' : 'table, .text-center.py-16', { timeout: 10000 }).catch(() => {});
    if (search) {
      await page.type('input[placeholder="Hledat úkol…"]', search);
    }
    await sleep(700);
  };
  // rows of work in the table: node rows and task rows (project headers and the quick-add row are not work)
  const tableRows = () => page.evaluate(() => document.querySelectorAll('tbody tr.group.cursor-pointer').length);
  const board = () => page.evaluate(() => {
    const cols = ['todo', 'in_progress', 'done'].map((s) => {
      const col = document.querySelector(`[data-testid="board-col-${s}"]`);
      if (!col) return null;
      const cards = [...col.querySelectorAll('[data-testid="board-card"]')];
      return {
        status: s,
        cards: cards.length,
        counter: Number(col.querySelector('[data-testid="board-col-count"]').innerText.trim()),
        empty: !!col.querySelector('[data-testid="board-col-empty"]'),
        deadlines: cards.map((c) => c.getAttribute('data-deadline') || ''),
        assignees: cards.map((c) => c.getAttribute('data-assignee') || ''),
        titles: cards.map((c) => (c.querySelector('p') || {}).innerText || ''),
      };
    });
    return cols.every(Boolean) ? cols : [];
  });
  const total = (cols) => cols.reduce((a, c) => a + c.cards, 0);
  const brief = (cols) => cols.map((c) => c.cards).join(' · ');
  // what matches the filter itself, counted from the data the user gets over the API
  const matching = async (token, pred) => {
    const maps = (await inst.api('GET', '/api/collections/goalmaps/records?perPage=200', { token })).json.items || [];
    return maps.reduce((a, m) => a + (m.nodes || []).filter((n) => n.type !== 'note').filter((n) => pred(n.data || {}, m)).length, 0);
  };
  const title = (d) => d.title || d.apexText || '';
  // the same filter in both views; returns the board for further checks
  // A container started next to the suite (another run on the machine) makes Chrome drop the requests
  // in flight (ERR_NETWORK_CHANGED, docker veth) — such a measurement is repeated, never judged.
  const netNoise = () => errors.filter((e) => /ERR_NETWORK_CHANGED/.test(e)).length;
  const same = async (who, label, query, search, expectedRows, expected, pred) => {
    let rows, cols;
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = netNoise();
      await open('table', query, search);
      rows = await tableRows();
      await open('board', query, search);
      cols = await board();
      if (netNoise() === before) break;
      await sleep(2500);
    }
    const fromData = await matching(token, pred);
    expect(rows === expectedRows, `${who}, ${label}: the table is unchanged — it keeps its context rows (${rows}; expected ${expectedRows})`);
    expect(cols.length === 3 && fromData === expected && total(cols) === fromData,
      `${who}, ${label}: as many cards as rows that match the filter themselves (data ${fromData}, board ${total(cols)} = ${brief(cols)}; expected ${expected}; table with context ${rows})`);
    expect(cols.every((c) => c.counter === c.cards), `${who}, ${label}: the counter in each column header is the number of its cards (${cols.map((c) => `${c.counter}/${c.cards}`).join(' ')})`);
    expect(cols.every((c) => c.empty === (c.cards === 0)), `${who}, ${label}: "Drag a task here" only in a really empty column (${cols.map((c) => `${c.cards}${c.empty ? '+hint' : ''}`).join(' ')})`);
    return cols;
  };
  const undatedLast = (cols) => cols.every((c) => c.deadlines.every((d, i) => !d || c.deadlines.slice(0, i).every(Boolean)));

  console.log('== admin: every row of the table is a card ==');
  await signIn('jana@e2e.cz');
  let token = J;
  const all = () => true;
  let cols = await same('admin', 'no filter', '', '', 12, 12, all);
  const titles = cols.flatMap((c) => c.titles);
  expect(titles.includes('Malování bez termínu') && titles.includes('První věc') && titles.includes('Volná věc'), `items without a due date are on the board (${titles.join(', ')})`);
  expect(cols[0].deadlines.filter(Boolean).length === 1 && undatedLast(cols), `in a column the dated cards come first, the undated after them (${cols.map((c) => c.deadlines.map((d) => d || '—').join(',')).join(' | ')})`);
  expect(cols[0].titles[0] === 'Obklady s termínem', `the dated card leads the "to do" column (${cols[0].titles[0]})`);
  // screen reader (DeepSeek docs tester 16. 12. 2026): dnd-kit's built-in texts were English in a Czech app
  const srHint = await page.evaluate(() => [...document.querySelectorAll('[id^="DndDescribedBy"]')].map((e) => e.textContent).join(' | '));
  expect(/přetáhnete myší/.test(srHint) && !/space bar|pick up/i.test(srHint), `the board's screen-reader hint is Czech (${srHint})`);
  console.log('== admin: a project without a single due date is not an empty board ==');
  cols = await same('admin', 'project without due dates', `map=${P2.id}`, '', 4, 4, (d, m) => m.id === P2.id);
  expect(cols[0].cards === 3 && cols[1].cards === 1 && cols[2].cards === 0 && cols[2].empty, `3 · 1 · 0, the hint only in "done" (${brief(cols)})`);
  // the table: the apex (context) + her two nodes; the board: her two nodes
  cols = await same('admin', 'My tasks', 'assignee=me', '', 3, 2, (d) => d.owner === 'jana@e2e.cz');
  expect(cols.flatMap((c) => c.assignees).every((a) => a === 'jana@e2e.cz'), `admin, My tasks: no card with another assignee or without one (${cols.flatMap((c) => c.assignees).join(', ')})`);
  // the table: the apex kept for its done child + the child; the board: the done child only
  cols = await same('admin', 'status done', 'status=done', '', 2, 1, (d) => d.status === 'done');
  expect(cols[0].cards === 0 && cols[0].empty && cols[1].cards === 0 && cols[2].cards === 1, `status "done": the "to do" column is empty, no parent card in it (${brief(cols)})`);
  // the table: 3 + apex of P2, "Volná věc" + apex of P1; the board: the four hits
  await same('admin', 'search', '', 'věc', 6, 4, (d) => title(d).toLowerCase().includes('věc'));
  // nothing matches → the page shows its own empty state in every view, no board and no drag hint
  await open('table', '', 'zzz-nic');
  const noRows = await tableRows();
  await open('board', '', 'zzz-nic');
  const nothing = await page.evaluate(() => ({ cards: document.querySelectorAll('[data-testid="board-card"]').length, hints: document.querySelectorAll('[data-testid="board-col-empty"]').length }));
  expect(noRows === 0 && nothing.cards === 0 && nothing.hints === 0, `search without a hit: no rows, no cards, no "Drag a task here" (${noRows}, ${JSON.stringify(nothing)})`);

  console.log('== member: the same for her view ==');
  await signIn(L);
  token = await inst.login(L);
  cols = await same('member', 'no filter', '', '', 8, 8, all);
  // the table: her 4 nodes + the parent of one of them (Jana's) + the apex; the board: her 4 nodes
  cols = await same('member', 'My tasks', 'assignee=me', '', 6, 4, (d) => d.owner === L);
  const mine = cols.flatMap((c) => c.titles);
  expect(mine.length === 4 && ['Obklady s termínem', 'Malování bez termínu', 'Podlahy bez termínu', 'Dřez pod kuchyní'].every((x) => mine.includes(x)), `exactly her four items are cards, three of them without a due date (${mine.join(', ')})`);
  expect(cols.flatMap((c) => c.assignees).every((a) => a === L) && !mine.includes('Kuchyň Jany') && !mine.includes('Byt'), `member, My tasks: no card with another assignee — neither the parent of her item nor the apex (${cols.flatMap((c) => c.assignees).join(', ')})`);
  expect(undatedLast(cols), 'member: undated cards after the dated ones');
  cols = await same('member', 'status in progress', 'status=in_progress', '', 2, 1, (d) => d.status === 'in_progress');
  expect(cols[0].cards === 0 && cols[0].empty, `member, status "in progress": the "to do" column is empty (${brief(cols)})`);
  cols = await same('member', 'status done', 'status=done', '', 2, 1, (d) => d.status === 'done');
  expect(cols[0].cards === 0 && cols[0].empty && cols[2].cards === 1, `member, status "done": the "to do" column is empty (${brief(cols)})`);
  await same('member', 'search', '', 'bez termínu', 3, 2, (d) => title(d).toLowerCase().includes('bez termínu'));

  const real = errors.filter((e) => !/ERR_NETWORK_CHANGED/.test(e));
  expect(real.length === 0, `no console errors (${real.slice(0, 3).join(' | ')})`);
}, { nazev: 'UI-NASTENKA-VSE' });
