// UI e2e (headless Chrome): the Delete / Backspace key must not tear the tree apart
// (code analysis 6, F1-02).
//
// The canvas library knows only the VISIBLE lines and sends steps and lines to delete separately, so:
//   - a step that has to stay (a deadline set by somebody else, the goal of the project) stayed, but
//     all its lines were deleted and saved — the step and everything under it hung loose,
//   - after a collapsed step the hidden lines to its substeps stayed in the database, leading from a
//     step that no longer existed; the substeps could not be connected anywhere ("already has a parent").
// The bin on the card and "Delete selection" did it right all along; the key must end the same way.
//
// Real mouse and keyboard; what is stored is read from the database through the API.
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');

const ANNA = 'anna@example.com';
const PETR = 'petr@example.com';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-delete-key-tree', env: { KB_UVODNI_MAPA: 0, TZ: 'Europe/Prague' } });
  await inst.register(ANNA, { name: 'Anna Nová' });
  await inst.register(PETR, { name: 'Petr Starý' });
  const { browser, chyby } = await H.browser();
  const A = await E.clovek(browser, inst, ANNA, chyby);
  const P = await E.clovek(browser, inst, PETR, chyby);

  const day = (o) => new Date(Date.now() + o * 864e5).toLocaleDateString('en-CA', { timeZone: 'Europe/Prague' });
  const step = (id, title, x, y, data = {}) => ({ id, type: 'goalNode', position: { x, y }, data: { title, status: 'todo', ...data } });
  const newMap = async (title, steps, links) => {
    const r = await inst.api('POST', '/api/collections/goalmaps/records', { token: A.token, body: {
      title,
      nodes: [{ id: 'root', type: 'apexNode', position: { x: 420, y: 0 }, data: { title, apexText: title, nodeType: 'apex' } }, ...steps],
      edges: links.map(([s, t]) => ({ id: `${s}-${t}`, source: s, target: t })),
    } });
    if (r.status !== 200) throw new Error(`map not created: ${r.status}`);
    return r.json.id;
  };
  const db = (id) => E.mapaZDb(inst, A.token, id);
  const lines = (m) => (m.edges || []).map((e) => `${e.source}→${e.target}`).sort().join(' ');
  const steps = (m) => (m.nodes || []).map((n) => n.id).sort().join(' ');
  const loose = (m) => { const ids = new Set(m.nodes.map((n) => n.id)); return m.edges.filter((e) => !ids.has(e.source) || !ids.has(e.target)).map((e) => `${e.source}→${e.target}`); };
  const wait = (fn, what, ms = 8000) => E.cekej(fn, ms, what);
  const toastText = async (Q) => (await Q.toasty()).join(' | ');
  const quiet = async (Q) => { await wait(async () => (await Q.toasty()).length === 0, 'no notice', 15000); };
  // select a card by a click near its top edge (away from its buttons)
  const select = async (Q, id) => {
    const b = await (await Q.page.$(`.react-flow__node[data-id="${id}"] h3`)).boundingBox();
    await Q.page.mouse.click(b.x + Math.min(12, b.width / 2), b.y + b.height / 2);
    await sleep(350);
    return Q.page.evaluate((i) => !!document.querySelector(`.react-flow__node[data-id="${i}"].selected`), id);
  };
  // the selection frame (Shift + drag) around the given cards
  const frame = async (Q, ids) => {
    const r = await Q.page.evaluate((list) => {
      const b = list.map((i) => document.querySelector(`.react-flow__node[data-id="${i}"]`).getBoundingClientRect());
      return { x1: Math.min(...b.map((q) => q.left)) - 18, y1: Math.min(...b.map((q) => q.top)) - 14, x2: Math.max(...b.map((q) => q.right)) + 18, y2: Math.max(...b.map((q) => q.bottom)) + 14 };
    }, ids);
    await Q.page.keyboard.down('Shift');
    await Q.page.mouse.move(r.x1, r.y1); await Q.page.mouse.down();
    await Q.page.mouse.move((r.x1 + r.x2) / 2, (r.y1 + r.y2) / 2, { steps: 8 });
    await Q.page.mouse.move(r.x2, r.y2, { steps: 8 });
    await Q.page.mouse.up(); await Q.page.keyboard.up('Shift');
    await sleep(500);
    return Q.page.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].map((n) => n.getAttribute('data-id')).sort().join(' '));
  };
  const undo = async (Q) => { await Q.page.keyboard.down('Control'); await Q.page.keyboard.press('z'); await Q.page.keyboard.up('Control'); };

  console.log('== a step whose deadline somebody else set: it stays — and so do its lines ==');
  {
    const id = await newMap('Zakázka', [step('s', 'Smlouva', 60, 460), step('p1', 'Pod jedna', -140, 720), step('p2', 'Pod dva', 260, 720), step('b', 'Volný krok', 780, 460)],
      [['root', 's'], ['s', 'p1'], ['s', 'p2'], ['root', 'b']]);
    await inst.api('POST', '/api/kb/share', { token: A.token, body: { action: 'share', mapId: id, email: PETR, permission: 'edit' } });
    const set = await inst.api('POST', '/api/kb/node-update', { token: A.token, body: { mapId: id, nodeId: 's', data: { owner: PETR, deadline: day(5) } } });
    expect(set.status === 200, `premise: the deadline of "Smlouva" was set by Anna (${set.status})`);
    const before = await db(id);
    const all = 'root→b root→s s→p1 s→p2';
    expect(lines(before) === all, `premise: four lines (${lines(before)})`);
    await P.otevriMapu(id, 's');
    for (const key of ['Delete', 'Backspace']) {
      expect(await select(P, 's'), `Petr selected the step (${key})`);
      await P.page.keyboard.press(key);
      expect(await wait(async () => /Zadaný úkol nejde odstranit/.test(await toastText(P)), 'refusal', 4000), `${key}: he is told that an assigned step cannot be removed`);
      await sleep(2600); // the autosave would have gone out by now
      const m = await db(id);
      expect(steps(m) === 'b p1 p2 root s' && lines(m) === all, `${key}: the step and all its lines are still in the database (${lines(m) || 'no lines'})`);
      expect(!/smazán|smazal/i.test(await toastText(P)), `${key}: nothing claims that something was deleted (${(await toastText(P)).slice(0, 90)})`);
    }
    expect((await P.page.$$('.react-flow__edge')).length === 4, `and on the canvas too (${(await P.page.$$('.react-flow__edge')).length} lines)`);

    console.log('== the frame around that step and a step of one\'s own: the own one goes, the other stays connected ==');
    await quiet(P);
    await P.otevriMapu(id, 's');
    const sel = await frame(P, ['s', 'b']);
    expect(sel === 'b s', `the frame selected both steps (${sel})`);
    await P.page.keyboard.press('Delete');
    expect(await wait(async () => !E.uzel(await db(id), 'b'), 'b gone'), 'the own step is gone from the database');
    let m = await db(id);
    expect(lines(m) === 'root→s s→p1 s→p2', `the assigned step stayed with all its lines (${lines(m) || 'no lines'})`);
    const said = await toastText(P);
    expect(/Zadaný úkol nejde odstranit/.test(said) && /„Volný krok“ smazán/.test(said), `Petr is told both: what stayed and what went (${said.slice(0, 220)})`);
    await undo(P);
    expect(await wait(async () => lines(await db(id)) === all, 'undo'), 'Ctrl+Z brings the step back with its line');
    m = await db(id);
    expect(steps(m) === 'b p1 p2 root s', `nothing is missing (${steps(m)})`);
  }

  console.log('== the frame around the goal of the project: neither the goal nor its lines go ==');
  {
    const id = await newMap('Výstavba', [step('a', 'Krok A', 60, 320), step('b', 'Krok B', 780, 320)], [['root', 'a'], ['root', 'b']]);
    await A.otevriMapu(id, 'a');
    const sel = await frame(A, ['root']);
    expect(sel === 'root', `the frame selected only the goal (${sel})`);
    await A.page.keyboard.press('Delete');
    expect(await wait(async () => /Cíl projektu nejde smazat/.test(await toastText(A)), 'refusal', 4000), 'Anna is told that the goal cannot be deleted');
    await sleep(2600);
    const m = await db(id);
    expect(lines(m) === 'root→a root→b', `its lines stay in the database (${lines(m) || 'no lines'})`);
  }

  console.log('== a collapsed step: it goes with ALL its lines, the substeps can be connected elsewhere ==');
  {
    const id = await newMap('Provoz', [step('c', 'Sbalený krok', 60, 260, { collapsed: true }), step('c1', 'Pod jedna', -140, 520), step('c2', 'Pod dva', 260, 520), step('b', 'Jiný krok', 780, 260)],
      [['root', 'c'], ['c', 'c1'], ['c', 'c2'], ['root', 'b']]);
    await A.otevriMapu(id, 'c');
    expect((await A.uzlyNaPlatne()).sort().join(' ') === 'b c root', 'premise: the substeps are hidden');
    expect(await select(A, 'c'), 'Anna selected the collapsed step');
    await A.page.keyboard.press('Delete');
    expect(await wait(async () => !E.uzel(await db(id), 'c'), 'c gone'), 'the step is gone from the database');
    let m = await db(id);
    expect(loose(m).length === 0, `no line leads from a step that does not exist (${loose(m).join(' ') || 'none'})`);
    expect(steps(m) === 'b c1 c2 root', `the substeps stayed (${steps(m)})`);
    // drag a new line: from the other step (nothing hangs under it, its dot is free to grab) to the freed substep
    const dot = (nid, side) => A.page.evaluate((i, s) => { const h = document.querySelector(`.react-flow__node[data-id="${i}"] .react-flow__handle-${s}`); const r = h.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, nid, side);
    await quiet(A);
    await A.page.click('.react-flow__controls-fitview'); await sleep(900); // the substeps came up below the edge of the screen
    const from = await dot('b', 'bottom'), to = await dot('c1', 'top');
    await A.page.mouse.move(from.x, from.y); await A.page.mouse.down();
    await A.page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 8 });
    await A.page.mouse.move(to.x, to.y, { steps: 8 }); await sleep(200);
    await A.page.mouse.up(); await sleep(400);
    const said = await toastText(A);
    expect(await wait(async () => (await db(id)).edges.some((e) => e.source === 'b' && e.target === 'c1'), 'connected'), `the freed substep can be connected under another step (${said.slice(0, 120) || 'no message'})`);

    console.log('== …and Ctrl+Z right after the deletion brings everything back ==');
    const id2 = await newMap('Provoz dva', [step('c', 'Sbalený krok', 60, 260, { collapsed: true }), step('c1', 'Pod jedna', -140, 520), step('c2', 'Pod dva', 260, 520)], [['root', 'c'], ['c', 'c1'], ['c', 'c2']]);
    await A.otevriMapu(id2, 'c');
    await select(A, 'c'); await A.page.keyboard.press('Delete');
    await wait(async () => !E.uzel(await db(id2), 'c'), 'c gone');
    await undo(A);
    expect(await wait(async () => lines(await db(id2)) === 'c→c1 c→c2 root→c', 'undo'), `the step is back with all three lines (${lines(await db(id2))})`);
    m = await db(id2);
    expect(steps(m) === 'c c1 c2 root' && E.uzel(m, 'c').data.collapsed === true, 'and it is collapsed as before');
  }

  console.log('== a line selected on its own still goes by the key ==');
  {
    const id = await newMap('Jedna čára', [step('a', 'Krok A', 60, 320), step('b', 'Krok B', 780, 320)], [['root', 'a'], ['root', 'b']]);
    await A.otevriMapu(id, 'a');
    const mid = await A.page.evaluate(() => {
      const p = document.querySelector('.react-flow__edge[data-id="root-b"] .react-flow__edge-path'); const q = p.getPointAtLength(p.getTotalLength() * 0.3); const k = p.getScreenCTM();
      return { x: q.x * k.a + q.y * k.c + k.e, y: q.x * k.b + q.y * k.d + k.f };
    });
    await A.page.mouse.click(mid.x, mid.y); await sleep(400);
    expect(await A.page.evaluate(() => document.querySelector('.react-flow__edge[data-id="root-b"]').classList.contains('selected')), 'Anna selected the line with a click');
    await A.page.keyboard.press('Delete');
    expect(await wait(async () => lines(await db(id)) === 'root→a', 'line gone'), `the line is gone, the other stayed (${lines(await db(id))})`);
    expect(/Spojnice smazána/.test(await toastText(A)), `the notice speaks about the connection (${(await toastText(A)).slice(0, 90)})`);
  }

  const real = chyby.filter((c) => !/favicon|ResizeObserver/.test(c));
  expect(real.length === 0, `the console is clean (${real.slice(0, 2).join(' | ').slice(0, 200) || 'no errors'})`);
}, { nazev: 'UI-DELETE-KEY-TREE' });
