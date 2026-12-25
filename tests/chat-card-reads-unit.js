// How many times the assistant reads a project to prepare one card — without docker, a real turn over a database in memory.
// Every check of a card (is the step there, what is it called, what stands above it, who may change it, what is the card bound
// to…) used to load the project again, and every lookup by a title loaded ALL projects of the person with all their steps:
// a second of work in a project of a thousand steps and tens of megabytes of memory. Before the change (24 Dec 2026) the suite
// was red — with seven small projects 87 loads for one status, 407 for five cards of one reply.
// MUTATION PROOF: without readingOnce in the loop of chat.js the counts jump and the suite turns red.
const { fakeApp, globals } = require('./_fake-app');

let ok = 0, fail = 0;
const expect = (c, m) => { console.log(`  ${c ? '✅' : '❌'} ${m}`); c ? ok++ : fail++; };

const ME = { id: 'u1', email: 'me@example.com', name: 'Me' };
const step = (id, title, parent, data) => ({ node: { id, type: 'goalNode', position: { x: Number(id.slice(1)) || 0, y: 0 }, data: Object.assign({ title, status: 'todo' }, data) }, edge: { id: 'e' + id, source: parent, target: id } });
const project = (id, title, number, steps, more) => Object.assign({
  id, title, project_number: number, owner: ME.id, owner_email: ME.email, team_access: '', archived: false, kind: '', updated: '2026-12-24 08:00:00.000Z',
  nodes: [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { title: 'Goal of ' + title } }].concat(steps.map((s) => s.node)), edges: steps.map((s) => s.edge),
}, more);
// two customers with a step of the same name: the card has to find the right one by its parent
const steps = [step('c1', 'Novak', 'root'), step('c2', 'Dvorak', 'root'), step('s1', 'Invoice', 'c1'), step('s2', 'Invoice', 'c2'), step('s3', 'Print', 'c1', { description: 'two copies', deadline: '2027-01-10' })];
const others = Array.from({ length: 6 }, (_, i) => project('other' + i, 'Other ' + i, 10 + i, steps));
const app = fakeApp({ users: [ME], goalmaps: [project('m1', 'Orders', 1, steps)].concat(others), map_shares: [], ai_chats: [], ai_memory: [] });
globals(app);
const auth = app.findRecordById('users', 'u1');

const llm = require('../server/pb_hooks/llm.js');
let reply = null; // what the model says next
let asked = 0;
// chat-queue.js: a place in the line for work is held whenever a project is read, never while the model thinks
const places = { reading: [], thinking: [] };
let atWork = false;
const heldNow = () => String(app.store().get('chat:line:work') || '').split(',').filter(Boolean).length;
const watched = (fn) => { atWork = true; try { return fn(); } finally { atWork = false; } };
llm.llmChatTools = () => { asked++; places.thinking.push(heldNow()); atWork = false; try { return typeof reply === 'function' ? reply(asked) : reply; } finally { atWork = true; } };
for (const how of ['findRecordById', 'recordQuery']) {
  const real = app[how];
  app[how] = (c, ...rest) => { if (atWork && c === 'goalmaps') places.reading.push(heldNow()); return real(c, ...rest); };
}
const { chatRun, chatPotvrdit } = require('../server/pb_hooks/chat.js');
const cfg = { provider: 'openai', model: 'mock', url: 'http://mock/v1' };
const call = (name, args, i) => ({ id: 'call' + (i || 1), name, args });
const says = (...calls) => ({ content: '', toolCalls: calls });

function turn(message, model, context) {
  reply = model; asked = 0;
  Object.assign(app.count, { byId: 0, nodes: 0, rows: 0 });
  const dto = watched(() => chatRun(app, auth, { message, context: context || { route: '/' } }, cfg, 'en'));
  const last = dto.messages[dto.messages.length - 1];
  return { dto, cards: (last.karty || []).filter((k) => k.type === 'akce'), tools: dto.messages.filter((m) => m.role === 'tool').map((m) => m.content), count: Object.assign({}, app.count) };
}
const reads = (c) => `${c.byId} × loaded, ${c.nodes} × parsed, ${c.rows} light questions`;

console.log('== a message that needs no project ==');
{
  const t = turn('Hello', { content: 'Hi.', toolCalls: [] });
  expect(t.count.byId === 0 && t.count.nodes === 0, `the message itself loads no project (${reads(t.count)})`);
  const open = turn('Hello', { content: 'Hi.', toolCalls: [] }, { route: '/map/m1', map_id: 'm1' });
  expect(open.count.byId === 0 && open.count.nodes === 0, `nor with a project open: only its title is said (${reads(open.count)})`);
  const selected = turn('Hello', { content: 'Hi.', toolCalls: [] }, { route: '/map/m1', map_id: 'm1', node_id: 's2' });
  expect(selected.count.byId === 1 && selected.count.nodes === 1, `with a step selected it is read once — the step is called by its place (${reads(selected.count)})`);
}

console.log('== one card reads its project once ==');
const CARDS = [
  ['status of a step', call('update_node', { map_id: 'Orders', node_id: 'Novak / Invoice', status: 'done' }), /Invoice/],
  ['description and deadline', call('update_node', { map_id: '#1', node_id: 'Print', description: 'three copies', deadline: '2027-01-12' }), /Print/],
  ['assignee', call('update_node', { map_id: 'Orders', node_id: 'Dvorak / Invoice', owner: 'me' }), /Invoice/],
  ['new steps', call('add_nodes', { map_id: 'Orders', parent_id: 'Novak', items: [{ title: 'Send it' }, { title: 'File it' }] }), /Novak|Send it/],
  ['move', call('move_node', { map_id: 'Orders', node_id: 'Print', parent_id: 'Dvorak' }), /Move/],
  ['delete', call('delete_node', { map_id: 'Orders', node_id: 'Novak / Invoice' }), /Invoice/],
  ['icons', call('set_node_icons', { map_id: 'Orders', items: [{ node_id: 'Print', icon: '🖨️' }] }), /icon/i],
  ['rule', call('create_rule', { map_id: 'Orders', name: 'Done means printed', node_id: 'Print', trigger: { type: 'node_status_changed', status: 'done' }, actions: [{ type: 'notify', to: 'map_owner', message: 'Printed' }] }), /Print|rule/i],
];
for (const [what, c, says_] of CARDS) {
  const t = turn('Do it', says(c));
  const k = t.cards[0];
  expect(!!k && says_.test(k.popis), `${what}: there is a card (${k ? k.popis : t.tools.join(' | ').slice(0, 300)})`);
  expect(t.count.byId === 1 && t.count.nodes === 1, `${what}: the project is read once (${reads(t.count)})`);
}

console.log('== more cards of one reply share it ==');
{
  const t = turn('Tick them all off', says(...['Novak / Invoice', 'Dvorak / Invoice', 'Print', 'Novak', 'Dvorak'].map((n, i) => call('update_node', { map_id: 'Orders', node_id: n, status: 'done' }, i + 1))));
  expect(t.cards.length === 5 && t.count.byId === 1 && t.count.nodes === 1, `five cards of one project: read once (${t.cards.length} cards, ${reads(t.count)})`);
  const two = turn('Both', says(call('update_node', { map_id: 'Orders', node_id: 'Print', status: 'done' }, 1), call('update_node', { map_id: 'Other 3', node_id: 'Print', status: 'done' }, 2)));
  expect(two.cards.length === 2 && two.count.byId === 2 && two.count.nodes === 2, `cards of two projects: each read once (${reads(two.count)})`);
}

console.log('== what was read is not used after a change ==');
{
  // the model proposes, somebody renames the step, the model proposes again in the next message: the second card knows the new name
  turn('First', says(call('update_node', { map_id: 'Orders', node_id: 'Print', status: 'done' })));
  const row = app.findRecordById('goalmaps', 'm1');
  row.set('nodes', row.get('nodes').map((n) => (n.id === 's3' ? { ...n, data: { ...n.data, title: 'Print it twice' } } : n)));
  app.save(row);
  const t = turn('Second', says(call('update_node', { map_id: 'Orders', node_id: 'Print it twice', status: 'done' })));
  expect(t.cards.length === 1 && /Print it twice/.test(t.cards[0].popis), `the next message reads the project anew (${(t.cards[0] || {}).popis || t.tools.join(' | ')})`);
  // two rounds of one message: the project changes between them (the model thinks for seconds)
  let round = 0;
  const again = turn('Look and do', () => {
    round++;
    if (round === 1) return says(call('get_map', { map_id: 'Orders' }));
    const r = app.findRecordById('goalmaps', 'm1');
    r.set('nodes', r.get('nodes').map((n) => (n.id === 's3' ? { ...n, data: { ...n.data, title: 'Print it three times' } } : n)));
    app.save(r);
    return says(call('update_node', { map_id: 'Orders', node_id: 'Print it three times', status: 'done' }));
  });
  expect(again.cards.length === 1 && /three times/.test(again.cards[0].popis), `and so does every round of one message (${(again.cards[0] || {}).popis || again.tools.slice(-1)})`);
}

console.log('== two people at most work with projects at the same time ==');
{
  const seen = (list) => `${list.length} × ${[...new Set(list)].join('/')}`;
  expect(places.reading.length > 50 && places.reading.every((n) => n === 1), `a message holds one place whenever it reads (${seen(places.reading)})`);
  expect(places.thinking.length > 15 && places.thinking.every((n) => n === 0), `and none while the model thinks (${seen(places.thinking)})`);
  const t = turn('Do it', says(call('update_node', { map_id: 'Orders', node_id: 'Dvorak / Invoice', status: 'done' })));
  places.reading = [];
  reply = { content: 'All right.', toolCalls: [] };
  const no = watched(() => chatPotvrdit(app, auth, { chat_id: t.dto.id, action_id: t.dto.pending[0].id, ok: false }, cfg, 'en'));
  expect(!no.pending.length && places.reading.length > 0 && places.reading.every((n) => n === 1), `so does an answer to a card (${seen(places.reading)})`);
  expect(heldNow() === 0, 'nothing is held afterwards');
}

expect(!app.unknown.length, `the database in memory understood every question${app.unknown.length ? ': no — ' + app.unknown.join(' | ') : ''}`);

console.log(`\n${fail ? '🔴' : '🟢'} CHAT-CARD-READS-UNIT PASS ${ok} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
