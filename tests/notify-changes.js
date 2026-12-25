// Notifications about a CHANGE and an END, not only about a beginning (analysis 5, x11-1).
// Who was told "this work is yours / you can open this project" is told as well when it changes
// or goes away — under the same switch, with the brakes that already exist:
//   A1  somebody else's step: due date moved, brief rewritten, step deleted → the solver
//       (repeated edits = ONE row with the current state; put back = no row; delete + undo = no row)
//   A3  assigned work done → the assigner; a project rule "done → notify" means NO second row
//   A4  access reduced / removed → the person (shared + removed = one row, the end); a project
//       archived → ONE row per person
//   A5  a comment reaches everybody who wrote in the thread; "(×2)" names both authors
// Counts are exact on purpose (=== 1): the point is one notification, never two.
// Runs with the production coalescing window (10 min).
const H = require('./_harness');
const { expect } = H;

const D1 = '2031-11-24', D2 = '2031-12-01', D3 = '2031-12-05';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'notify-changes', env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0 } });
  const people = { jana: 'Jana Dvořáková', lucie: 'Lucie Marková', petr: 'Petr Svoboda', tomas: 'Tomáš Kolář' };
  const T = {};
  for (const k of Object.keys(people)) { await inst.register(`${k}@e2e.cz`, { full_name: people[k] }); T[k] = await inst.login(`${k}@e2e.cz`); }
  const ST = await inst.superuser();

  const bell = async (who, filter) => ((await inst.api('GET', '/api/collections/notifications/records?perPage=200&sort=created', { token: T[who] })).json.items || []).filter(filter || (() => true));
  const ofKind = (kind) => (n) => n.type === 'node_assigned' && ((n.extra || {}).kind || '') === kind;
  const markRead = async (who) => inst.api('POST', '/api/kb/notifications/read-all', { token: T[who] });
  const node = (id, data) => ({ id, type: 'goalNode', position: { x: 0, y: 100 }, data: Object.assign({ title: id, status: 'todo' }, data) });
  const APEX = { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Cíl', title: 'Cíl', status: 'todo' } };
  // a project with its solvers shared in as collaborators, the way the editor does it on assignment
  // (`quiet` = no "shared with you" row next to "assigned to you")
  const makeMap = async (who, title, nodes) => {
    const m = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T[who], body: {
      title, nodes: [APEX].concat(nodes), edges: nodes.map((n) => ({ id: 'e-' + n.id, source: 'root', target: n.id })) } })).json;
    for (const email of new Set(nodes.map((n) => n.data.owner).filter((x) => x && x !== `${who}@e2e.cz`))) {
      await inst.api('POST', '/api/kb/share', { token: T[who], body: { action: 'share', mapId: m.id, email, permission: 'work', quiet: true } });
    }
    return m;
  };
  const load = async (id) => (await inst.api('GET', `/api/collections/goalmaps/records/${id}`, { token: ST })).json;
  // the editor's save: the whole graph with one change
  const save = async (who, id, change) => {
    const m = await load(id);
    const nodes = change(m.nodes);
    const ids = new Set(nodes.map((n) => n.id));
    return inst.api('PATCH', `/api/collections/goalmaps/records/${id}`, { token: T[who], body: { nodes, edges: m.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) } });
  };
  const patchNode = (nodeId, data) => (nodes) => nodes.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...data } } : n));
  const setStatus = (who, mapId, nodeId, status) => inst.api('POST', '/api/kb/node-status', { token: T[who], body: { mapId, nodeId, status } });
  const share = (who, body) => inst.api('POST', '/api/kb/share', { token: T[who], body });

  console.log('== A1: due date of somebody else\'s step ==');
  const P = await makeMap('jana', 'Rekonstrukce', [node('n1', { title: 'Zaměření', owner: 'lucie@e2e.cz', deadline: D1, description: 'Změřit kuchyň' })]);
  let l = await bell('lucie');
  expect(l.length === 1 && l[0].type === 'node_assigned', `the assignment itself: 1 row (${l.length})`);
  await markRead('lucie');

  let r = await save('jana', P.id, patchNode('n1', { deadline: D2 }));
  l = await bell('lucie', ofKind('changed'));
  expect(r.status === 200 && l.length === 1, `due date moved by the assigner → the solver gets exactly 1 row (${l.length})`);
  expect(l[0] && l[0].text === 'Jana Dvořáková: termín úkolu „Zaměření“ posunut z 24. 11. 2031 na 1. 12. 2031', `the text says who, what, from and to (${l[0] && l[0].text})`);
  expect(l[0] && l[0].map === P.id && l[0].node_id === 'n1', 'the row is bound to the step');
  expect((await bell('jana')).length === 0, 'the one who made the change gets nothing');

  await save('jana', P.id, patchNode('n1', { deadline: D3 }));
  l = await bell('lucie', ofKind('changed'));
  expect(l.length === 1 && l[0].text === 'Jana Dvořáková: termín úkolu „Zaměření“ posunut z 24. 11. 2031 na 5. 12. 2031' && !/×/.test(l[0].text),
    `a second move within the window: still 1 row, from the date she knew to the current one (${l.length}: ${l[0] && l[0].text})`);

  await save('jana', P.id, patchNode('n1', { deadline: D1 }));
  expect((await bell('lucie', ofKind('changed'))).length === 0, 'moved back to the original date before she read it → no row at all');

  console.log('== A1: brief ==');
  await save('jana', P.id, patchNode('n1', { title: 'Zaměření kuchyně', description: 'Změřit kuchyň i spíž' }));
  l = await bell('lucie', ofKind('changed'));
  expect(l.length === 1 && l[0].text === 'Jana Dvořáková: zadání úkolu „Zaměření kuchyně“ v projektu „Rekonstrukce“ upraveno', `brief rewritten → exactly 1 row (${l.length}: ${l[0] && l[0].text})`);
  await save('jana', P.id, patchNode('n1', { deadline: D2 }));
  l = await bell('lucie', ofKind('changed'));
  expect(l.length === 1 && l[0].text === 'Jana Dvořáková: termín úkolu „Zaměření kuchyně“ posunut z 24. 11. 2031 na 1. 12. 2031, upraveno i zadání',
    `due date on top of it: one row that says both (${l.length}: ${l[0] && l[0].text})`);
  await save('jana', P.id, patchNode('n1', { title: 'Zaměření', description: 'Změřit kuchyň' }));
  l = await bell('lucie', ofKind('changed'));
  expect(l.length === 1 && /termín úkolu „Zaměření“ posunut z 24\. 11\. 2031 na 1\. 12\. 2031$/.test(l[0].text), `brief put back: the row keeps only the due date (${l[0] && l[0].text})`);
  await markRead('lucie');

  console.log('== A1: the solver\'s own change, the API path, a granted request ==');
  r = await share('jana', { action: 'share', mapId: P.id, email: 'lucie@e2e.cz', permission: 'edit' });
  expect(r.status === 200, `the solver gets edit rights (${r.status})`);
  await markRead('lucie');
  r = await save('lucie', P.id, patchNode('n1', { description: 'Změřit kuchyň — zítra' }));
  expect(r.status === 200 && (await bell('lucie', (n) => !n.read)).length === 0, 'a change the solver makes to her own step is not announced to her');
  expect((await bell('jana')).length === 0, '…and not to the assigner either (no such rule)');

  const apiKey = (await inst.api('POST', '/api/kb/api-keys', { token: T.jana, body: { label: 'rw', scope: 'read_write' } })).json.token;
  const version = (await inst.api('GET', `/api/kb/v1/maps/${P.id}`, { bearer: apiKey })).json.updated;
  r = await inst.api('POST', `/api/kb/v1/maps/${P.id}/nodes/n1`, { bearer: apiKey, body: { deadline: D3, base_updated: version } });
  l = await bell('lucie', (n) => !n.read && ofKind('changed')(n));
  expect(r.status === 200 && l.length === 1 && /z 1\. 12\. 2031 na 5\. 12\. 2031$/.test(l[0].text), `the same change through the API key (v1 / MCP) → 1 row (${r.status}, ${l.length}: ${l[0] && l[0].text})`);
  await markRead('lucie');

  r = await inst.api('POST', '/api/kb/deadline-requests', { token: T.lucie, body: { action: 'request', mapId: P.id, nodeId: 'n1', date: D2, note: 'dřív' } });
  await save('jana', P.id, patchNode('n1', { deadline: D2 }));
  l = await bell('lucie', (n) => !n.read);
  expect(r.status === 200 && l.length === 1 && l[0].type === 'deadline_request_resolved',
    `her own request granted: only "your request has been resolved", no second row about the same date (${l.map((n) => n.type + '/' + ((n.extra || {}).kind || '')).join(', ')})`);
  await markRead('lucie'); await markRead('jana');

  console.log('== A1: taken away while a change is still unread ==');
  const U = await makeMap('jana', 'Odebrání', [node('u1', { title: 'Spárování', owner: 'lucie@e2e.cz', deadline: D1 })]);
  await markRead('lucie');
  await save('jana', U.id, patchNode('u1', { deadline: D2 }));
  await save('jana', U.id, patchNode('u1', { owner: '' }));
  l = await bell('lucie', (n) => !n.read);
  expect(l.length === 1 && l[0].type === 'node_unassigned', `due date moved and the step then taken away → ONE row (taken away), not two (${l.length}: ${l.map((n) => n.text).join(' | ')})`);
  await markRead('lucie');

  console.log('== A1: step deleted, undo ==');
  const removeNodes = (...ids) => (nodes) => nodes.filter((n) => !ids.includes(n.id));
  const before = await load(P.id);
  const assignedCount = async () => (await bell('lucie', ofKind(''))).length;
  const assignedBefore = await assignedCount();
  await save('jana', P.id, removeNodes('n1'));
  l = await bell('lucie', ofKind('deleted'));
  expect(l.length === 1 && l[0].text === 'Jana Dvořáková: úkol „Zaměření“ v projektu „Rekonstrukce“ smazán', `step with a solver deleted → the solver gets exactly 1 row (${l.length}: ${l[0] && l[0].text})`);
  // Ctrl+Z: the editor saves the graph with the step back
  await inst.api('PATCH', `/api/collections/goalmaps/records/${P.id}`, { token: T.jana, body: { nodes: before.nodes, edges: before.edges } });
  expect((await bell('lucie', ofKind('deleted'))).length === 0 && (await assignedCount()) === assignedBefore,
    `deleted and restored before she read it → no "deleted" and no new "assigned" (deleted ${(await bell('lucie', ofKind('deleted'))).length}, assigned ${await assignedCount()} vs ${assignedBefore})`);

  await save('jana', P.id, removeNodes('n1'));
  await markRead('lucie');
  await inst.api('PATCH', `/api/collections/goalmaps/records/${P.id}`, { token: T.jana, body: { nodes: before.nodes, edges: before.edges } });
  l = await bell('lucie', (n) => !n.read);
  expect(l.length === 1 && ofKind('')(l[0]) && /vám přiřazuje úkol „Zaměření“/.test(l[0].text), `she already read "deleted" → the restored step is announced once, as an assignment (${l.length}: ${l[0] && l[0].text})`);
  await markRead('lucie');

  const V = await makeMap('jana', 'Více kroků', [
    node('a', { title: 'Alfa', owner: 'lucie@e2e.cz' }), node('b', { title: 'Beta', owner: 'lucie@e2e.cz' }),
    node('c', { title: 'Gama', owner: 'lucie@e2e.cz' }), node('d', { title: 'Hotová', owner: 'lucie@e2e.cz', status: 'done' }),
    node('p', { title: 'Petrova', owner: 'petr@e2e.cz' })]);
  await markRead('lucie'); await markRead('petr');
  await save('jana', V.id, removeNodes('d'));
  expect((await bell('lucie', (n) => !n.read)).length === 0, 'a finished step deleted → nothing (it asks nothing of the solver)');
  await save('jana', V.id, removeNodes('a', 'b', 'c'));
  l = await bell('lucie', (n) => !n.read);
  expect(l.length === 1 && l[0].text === 'Jana Dvořáková: úkoly „Alfa“, „Beta“ a 1 další v projektu „Více kroků“ smazány', `three of her steps deleted at once → ONE row (${l.length}: ${l[0] && l[0].text})`);
  expect((await bell('petr', (n) => !n.read)).length === 0, 'the others in the project get nothing');

  // The details of a notice have a size limit and one that did not fit in was not saved at all: whoever added a step with an
  // endless id for her beforehand deleted her work without a word (review of 23 Dec 2026).
  console.log('== A1: the details do not fit in → the notice comes all the same ==');
  await markRead('lucie');
  for (const [what, extra] of [['one id of 210,000 characters', [node('x'.repeat(210000), { title: 'Nic', owner: 'lucie@e2e.cz' })]],
    ['900 ids of 250 characters', Array.from({ length: 900 }, (_, i) => node(`${i}-${'y'.repeat(245)}`, { title: `Nic ${i}`, owner: 'lucie@e2e.cz' }))]]) {
    const W = await makeMap('jana', `Dům ${what.slice(0, 3)}`, [node('w1', { title: 'Základy', owner: 'lucie@e2e.cz' })]);
    await markRead('lucie');
    const added = await save('jana', W.id, (nodes) => nodes.concat(extra));
    const news = await bell('lucie', (n) => !n.read && n.map === W.id);
    await markRead('lucie');
    const gone = await save('jana', W.id, (nodes) => nodes.filter((n) => n.id === 'root'));
    l = await bell('lucie', (n) => !n.read && n.map === W.id);
    expect(added.status === 200 && gone.status === 200 && news.length === 1 && l.length === 1 && /„Základy“/.test(l[0].text) && /smazán/.test(l[0].text), `${what}: she hears about the new work and about the deleted one (${added.status} ${news.length}, ${gone.status} ${l.length}: ${l[0] && l[0].text})`);
  }

  console.log('== A3: assigned work done ==');
  const H1 = await makeMap('jana', 'Hotovo bez pravidla', [node('h1', { title: 'Rozpočet', owner: 'lucie@e2e.cz', deadline: D1 }), node('h2', { title: 'Bez termínu', owner: 'lucie@e2e.cz' })]);
  await markRead('lucie'); await markRead('jana');
  r = await setStatus('lucie', H1.id, 'h1', 'done');
  let j = await bell('jana', (n) => !n.read);
  expect(r.status === 200 && j.length === 1 && ofKind('done')(j[0]) && j[0].text === 'Lucie Marková: úkol „Rozpočet“ v projektu „Hotovo bez pravidla“ je hotový' && j[0].node_id === 'h1',
    `the solver ticks the step → the assigner gets exactly 1 row (${j.length}: ${j[0] && j[0].text})`);
  expect((await bell('lucie', (n) => !n.read)).length === 0, 'the solver gets nothing about her own tick');
  await setStatus('lucie', H1.id, 'h1', 'todo');
  expect((await bell('jana', (n) => !n.read)).length === 0, 'ticked by mistake and reopened before the assigner read it → the row is gone');
  await setStatus('lucie', H1.id, 'h1', 'done');
  await setStatus('lucie', H1.id, 'h2', 'done');
  j = await bell('jana', (n) => !n.read);
  expect(j.length === 2 && j.every(ofKind('done')), `two different steps done → two rows, one per step (${j.length})`);
  await setStatus('jana', H1.id, 'h2', 'todo'); await markRead('jana');
  await setStatus('jana', H1.id, 'h2', 'done');
  expect((await bell('jana', (n) => !n.read)).length === 0, 'the assigner ticking it herself gets nothing');

  console.log('== A3: finished work returned to its solver (code analysis 6, S2-08) ==');
  {
    const unread = (n) => !n.read;
    const M = await makeMap('jana', 'Vrácení', ['v1', 'v2', 'v3', 'v4', 'v5'].map((id) => node(id, { title: `Krok ${id}`, owner: 'lucie@e2e.cz' })));
    for (const id of ['v1', 'v2', 'v3', 'v4']) await setStatus('lucie', M.id, id, 'done');
    await markRead('lucie'); await markRead('jana');
    await save('jana', M.id, patchNode('v1', { status: 'in_progress' }));
    l = await bell('lucie', unread);
    expect(l.length === 1 && ofKind('returned')(l[0]) && l[0].node_id === 'v1' && l[0].text === 'Jana Dvořáková: úkol „Krok v1“ v projektu „Vrácení“ se vám vrací k dopracování',
      `work she had finished is put back on her list → she hears of it, once (${l.length}: ${l[0] && l[0].text})`);
    expect((await bell('jana', unread)).length === 0, 'the one who returned it gets nothing');
    await setStatus('jana', M.id, 'v1', 'done');
    expect((await bell('lucie', unread)).length === 0, 'closed again before she read it → the row is gone');
    await setStatus('lucie', M.id, 'v2', 'todo');
    await setStatus('jana', M.id, 'v5', 'done'); await setStatus('jana', M.id, 'v5', 'todo');
    expect((await bell('lucie', unread)).length === 0, 'her own reopening, and a step the other one ticked by mistake and put back → nothing');
    await markRead('jana');
    await setStatus('lucie', M.id, 'v2', 'done'); await markRead('jana');
    await save('jana', M.id, (nodes) => nodes.map((n) => (['v2', 'v3', 'v4'].includes(n.id) ? { ...n, data: { ...n.data, status: 'todo' } } : n)));
    l = await bell('lucie', unread);
    expect(l.length === 1 && !l[0].node_id && l[0].text === 'Jana Dvořáková: úkoly „Krok v2“, „Krok v3“ a 1 další v projektu „Vrácení“ se vám vracejí k dopracování', `three returned by one write → one row that leads to the project (${l.length}: ${l[0] && l[0].text})`);
    await markRead('lucie');
    // a rule that opens a finished step again is not somebody returning the work
    const saved = await inst.api('POST', '/api/kb/rules/save', { token: T.jana, body: { map: M.id, name: 'Zpátky', node_id: 'v3', enabled: true, trigger: { type: 'node_status_changed', status: 'done' }, actions: [{ type: 'set_status', status: 'todo' }] } });
    await setStatus('lucie', M.id, 'v3', 'done');
    const v3 = (await load(M.id)).nodes.find((n) => n.id === 'v3').data.status;
    expect(saved.status === 200 && v3 === 'todo' && (await bell('lucie', unread)).length === 0, `a rule opened it again → nobody "returned" it (${saved.status}, ${v3}, ${(await bell('lucie', unread)).length})`);
    await markRead('lucie'); await markRead('jana');
  }

  // the assigner is whoever set the due date — not necessarily the project's owner
  const H2 = await makeMap('jana', 'Zadává Petr', [node('z1', { title: 'Obklady', owner: 'lucie@e2e.cz' })]);
  await share('jana', { action: 'share', mapId: H2.id, email: 'petr@e2e.cz', permission: 'edit' });
  await save('petr', H2.id, patchNode('z1', { deadline: D1 }));
  await markRead('lucie'); await markRead('jana'); await markRead('petr');
  await setStatus('lucie', H2.id, 'z1', 'done');
  expect((await bell('petr', (n) => !n.read)).filter(ofKind('done')).length === 1 && (await bell('jana', (n) => !n.read)).length === 0,
    `done goes to the one who assigned it (Petr), not to the owner (Petr ${(await bell('petr', (n) => !n.read)).length}, Jana ${(await bell('jana', (n) => !n.read)).length})`);

  console.log('== A3: a project rule "done → notify" must not double it ==');
  const R1 = await makeMap('jana', 'S pravidlem', [node('r1', { title: 'Zrcadlo', owner: 'lucie@e2e.cz', deadline: D1 }), node('r2', { title: 'Kování', owner: 'lucie@e2e.cz', deadline: D1 })]);
  r = await inst.api('POST', '/api/kb/rules/save', { token: T.jana, body: { map: R1.id, name: 'Hotový krok → dát vědět vlastníkovi',
    trigger: { type: 'node_status_changed', status: 'done' }, actions: [{ type: 'notify', to: 'map_owner', message: 'Krok je hotový' }] } });
  const rule = r.json.rule;
  await markRead('jana'); await markRead('lucie');
  await setStatus('lucie', R1.id, 'r1', 'done');
  j = await bell('jana', (n) => !n.read);
  expect(!!rule && j.length === 1 && j[0].type === 'rule_notice', `the rule tells the owner → exactly 1 notification in total, the rule's (${j.length}: ${j.map((n) => n.type + '/' + ((n.extra || {}).kind || '')).join(', ')})`);
  await inst.api('PATCH', `/api/collections/automation_rules/records/${rule.id}`, { token: ST, body: { enabled: false } });
  await markRead('jana');
  await setStatus('lucie', R1.id, 'r2', 'done');
  j = await bell('jana', (n) => !n.read);
  expect(j.length === 1 && ofKind('done')(j[0]), `the rule switched off → the default notification is back, again exactly 1 (${j.length}: ${j.map((n) => n.type).join(', ')})`);
  // a rule that tells somebody ELSE (the solver) silences the default too: the project decided
  // itself who hears about finished work — the conservative side of "never two for one tick"
  const R2 = await makeMap('jana', 'Pravidlo pro řešitele', [node('q1', { title: 'Lišty', owner: 'lucie@e2e.cz', deadline: D1 }), node('q2', { title: 'Parapety', owner: 'lucie@e2e.cz', deadline: D1 })]);
  r = await inst.api('POST', '/api/kb/rules/save', { token: T.jana, body: { map: R2.id, name: 'Jen Lišty', node_id: 'q1', trigger: { type: 'node_status_changed', status: 'done' },
    actions: [{ type: 'notify', to: 'node_owner', message: 'díky' }] } });
  await markRead('jana'); await markRead('lucie');
  await setStatus('lucie', R2.id, 'q1', 'done');
  j = await bell('jana', (n) => !n.read);
  expect(r.status === 200 && j.length === 0, `a "done → notify" rule of that step, whoever it tells, keeps the default silent (${j.length})`);
  await setStatus('lucie', R2.id, 'q2', 'done');
  j = await bell('jana', (n) => !n.read);
  expect(j.length === 1 && ofKind('done')(j[0]) && j[0].node_id === 'q2', `a step the rule does not cover is announced as usual, once (${j.length})`);

  console.log('== A4: access reduced / removed ==');
  const S = await makeMap('jana', 'Sdílený', [node('s1', { title: 'Krok' })]);
  const shareRows = (who) => (n) => n.type === 'map_shared' && n.map === S.id && !n.read && (who === undefined || ((n.extra || {}).kind || '') === who);
  await share('jana', { action: 'share', mapId: S.id, email: 'petr@e2e.cz', permission: 'edit' });
  await markRead('petr');
  r = await share('jana', { action: 'update_permission', mapId: S.id, memberEmail: 'petr@e2e.cz', permission: 'read' });
  let p = await bell('petr', shareRows());
  expect(r.status === 200 && p.length === 1 && p[0].text === 'Jana Dvořáková: váš přístup k projektu „Sdílený“ změněn na „Číst“', `level reduced → exactly 1 row with the new level (${p.length}: ${p[0] && p[0].text})`);
  await share('jana', { action: 'update_permission', mapId: S.id, memberEmail: 'petr@e2e.cz', permission: 'work' });
  p = await bell('petr', shareRows());
  expect(p.length === 1 && /na „Spolupracovat“$/.test(p[0].text), `changed again within the window: 1 row with the current level (${p.length}: ${p[0] && p[0].text})`);
  await share('jana', { action: 'update_permission', mapId: S.id, memberEmail: 'petr@e2e.cz', permission: 'edit' });
  expect((await bell('petr', shareRows())).length === 0, 'back at the level he knew → no row');
  await share('jana', { action: 'update_permission', mapId: S.id, memberEmail: 'petr@e2e.cz', permission: 'read' });
  await markRead('petr');
  await share('jana', { action: 'update_permission', mapId: S.id, memberEmail: 'petr@e2e.cz', permission: 'edit' });
  expect((await bell('petr', shareRows())).length === 0, 'a WIDER access through the picker stays silent (noise, as before)');

  r = await share('jana', { action: 'unshare', mapId: S.id, memberEmail: 'petr@e2e.cz' });
  p = await bell('petr', shareRows());
  expect(r.status === 200 && p.length === 1 && p[0].text === 'Jana Dvořáková: váš přístup k projektu „Sdílený“ odebrán', `removed from sharing → exactly 1 row (${p.length}: ${p[0] && p[0].text})`);
  await share('jana', { action: 'share', mapId: S.id, email: 'petr@e2e.cz', permission: 'edit' });
  p = await bell('petr', shareRows());
  expect(p.length === 1 && !(p[0].extra || {}).kind && /s vámi sdílí projekt „Sdílený“/.test(p[0].text), `removed and shared again before he read it → ONE row, "shared with you"; "removed" does not stay next to it (${p.length}: ${p.map((n) => n.text).join(' | ')})`);
  await share('jana', { action: 'share', mapId: S.id, email: 'tomas@e2e.cz', permission: 'read' });
  await share('jana', { action: 'unshare', mapId: S.id, memberEmail: 'tomas@e2e.cz' });
  p = await bell('tomas');
  expect(p.length === 1 && (p[0].extra || {}).kind === 'unshared', `shared and removed before he read it → ONE row (the end), not two (${p.length}: ${p.map((n) => n.text).join(' | ')})`);

  console.log('== A4: project archived ==');
  const AR = await makeMap('jana', 'Do archivu', [
    node('x1', { owner: 'lucie@e2e.cz' }), node('x2', { owner: 'lucie@e2e.cz' }), node('x3', { owner: 'lucie@e2e.cz', deadline: D1 }),
    node('x4', { owner: 'lucie@e2e.cz', status: 'done' }), node('x5', { owner: 'petr@e2e.cz' }), node('x6', { owner: 'jana@e2e.cz' })]);
  await markRead('lucie'); await markRead('petr'); await markRead('jana');
  r = await inst.api('PATCH', `/api/collections/goalmaps/records/${AR.id}`, { token: T.jana, body: { archived: true } });
  l = await bell('lucie', (n) => !n.read);
  expect(r.status === 200 && l.length === 1 && l[0].text === 'Jana Dvořáková: projekt „Do archivu“ archivován. Vaše 3 otevřené úkoly v něm zmizely z přehledu práce.',
    `archived with her 3 open steps → ONE row, not three (${l.length}: ${l[0] && l[0].text})`);
  p = await bell('petr', (n) => !n.read);
  expect(p.length === 1 && /Váš otevřený úkol v něm zmizel z přehledu práce\.$/.test(p[0].text) && (await bell('jana', (n) => !n.read)).length === 0, `the other solver 1 row, the one who archived none (${p.length})`);
  await inst.api('PATCH', `/api/collections/goalmaps/records/${AR.id}`, { token: T.jana, body: { archived: false } });
  expect((await bell('lucie', (n) => !n.read)).length === 0, 'restored before she read it → the row is gone');

  console.log('== A5: comments reach the whole thread ==');
  const K = await makeMap('jana', 'Diskuse', [node('k1', { title: 'Odstranění vad', owner: 'lucie@e2e.cz' })]);
  await share('jana', { action: 'share', mapId: K.id, email: 'petr@e2e.cz', permission: 'read' });
  await share('jana', { action: 'share', mapId: K.id, email: 'tomas@e2e.cz', permission: 'read' });
  for (const k of Object.keys(people)) await markRead(k);
  const comment = (who, text) => inst.api('POST', '/api/collections/comments/records', { token: T[who], body: { goalmap: K.id, node_id: 'k1', text } });
  const isComment = (n) => n.type === 'node_comment' && !n.read;
  await comment('lucie', 'Kdy přijde spárovačka?');
  j = await bell('jana', isComment);
  expect(j.length === 1 && j[0].text === 'Lucie Marková komentuje úkol „Odstranění vad“ v projektu „Diskuse“', `the solver comments → the owner 1 row with her NAME (${j.length}: ${j[0] && j[0].text})`);
  await comment('petr', 'Ve čtvrtek.');
  j = await bell('jana', isComment);
  expect(j.length === 1 && j[0].text === 'Lucie Marková a Petr Svoboda komentují úkol „Odstranění vad“ v projektu „Diskuse“ (×2)', `a second author: the coalesced row names BOTH (${j.length}: ${j[0] && j[0].text})`);
  l = await bell('lucie', isComment);
  expect(l.length === 1 && /^Petr Svoboda komentuje úkol/.test(l[0].text), `…and the first author is told about the answer (${l.length})`);
  await comment('jana', 'Díky oběma.');
  p = await bell('petr', isComment);
  expect(p.length === 1 && /^Jana Dvořáková komentuje úkol/.test(p[0].text), `who wrote in the thread earlier gets the next answer, though neither solver nor owner (${p.length}: ${p[0] && p[0].text})`);
  l = await bell('lucie', isComment);
  expect(l.length === 1 && l[0].text === 'Petr Svoboda a Jana Dvořáková komentují úkol „Odstranění vad“ v projektu „Diskuse“ (×2)', `the solver's row: both authors, counted (${l[0] && l[0].text})`);
  expect((await bell('tomas', isComment)).length === 0, 'who only sees the project and never wrote gets nothing');
  await comment('jana', 'A ještě jedna věc.');
  p = await bell('petr', isComment);
  expect(p.length === 1 && p[0].text === 'Jana Dvořáková komentuje úkol „Odstranění vad“ v projektu „Diskuse“ (×2)', `the same author twice: her name once, counted (${p[0] && p[0].text})`);
  await share('jana', { action: 'unshare', mapId: K.id, memberEmail: 'petr@e2e.cz' });
  await markRead('petr');
  await comment('lucie', 'Hotovo.');
  expect((await bell('petr', isComment)).length === 0, 'an earlier author who lost access to the project is not told about further comments');
}, { nazev: 'NOTIFY-CHANGES' });
