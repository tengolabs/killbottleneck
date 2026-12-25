// The administrator's switch "members may connect AI agents and use API keys" does NOT touch the built-in
// assistant (review of 25 Dec 2026). The assistant does its work through the v1 API with a key of its own that
// lives two minutes (chat-spolecne.js sDocasnymKlicem), and apiKeyAuth refused every key of a member while the
// switch was off — so a member's assistant could neither add nor tick off a task, although Organization
// settings says the switch is about agents and keys only.
// What the suite holds, with the switch off:
//  1) a member's hand-made key answers 403 (the switch really is off);
//  2) the same member's assistant still changes a task, adds one and puts an event into the calendar;
//  3) the way around is closed: a hand-made key that calls itself "ai-asistent" stays off — the assistant's
//     key is told by a field only the server sets, not by its name;
//  4) the assistant leaves no key behind.
// The model is a mock. Run: KB_TEST_IMAGE=<image> node product/tests/agents-access-assistant.js
const H = require('./_harness');
const { expect } = H;

const queue = [];
let heard = []; // what the tools answered, as the model got it last
const tool = (name, args) => ({ function: { name, arguments: args } });
const mockHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
  if (!req.url.startsWith('/api/chat')) { res.statusCode = 404; res.end('{}'); return; }
  heard = JSON.parse(body).messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
  const o = queue.shift() || { content: 'MODEL-CONTINUES' };
  res.end(JSON.stringify({ message: { role: 'assistant', content: o.content || '', ...(o.tool_calls ? { tool_calls: o.tool_calls } : {}) }, prompt_eval_count: 111, eval_count: 22, done: true }));
};
const OFF = /vypnul AI agenty a API klíče pro členy|turned off AI agents and API keys for members/;

H.beh(async () => {
  const mock = await H.httpMock(mockHandler);
  const inst = await H.startInstance({ slug: 'agents-access-assistant', addHostGateway: true, env: {
    KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0,
    KB_CHAT_POTVRZENI: null, // the production default: the app finishes simple cards
    KB_AI_KVOTA_TYDEN: 200, KB_AI_MAX_PER_HOUR: 60,
  } });
  const person = async (email, name) => {
    const r = await inst.register(email, { name, full_name: name });
    const a = await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: H.PW } });
    return { id: r.json.id, email, token: a.json.token, record: a.json.record };
  };
  // the first account of an instance is its administrator
  const admin = await person('admin@e2e.cz', 'Alena');
  const member = await person('clen@e2e.cz', 'Cyril');
  const T = member.token;
  const step = (id, title) => ({ id, type: 'goalNode', position: { x: 0, y: 200 }, data: { title, status: 'todo', owner: member.email } });
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T, body: { title: 'Zakázka', nodes: [
    { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Zakázka', title: 'Zakázka', status: 'todo' } },
    step('n1', 'Zavolat klientovi'), step('n2', 'Poslat nabídku')],
  edges: ['n1', 'n2'].map((id) => ({ id: `e-${id}`, source: 'root', target: id })) } })).json;
  const nodes = async () => (await inst.api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: T })).json.nodes;
  const keys = async () => ((await inst.api('GET', '/api/kb/api-keys', { token: T })).json.keys || []).map((k) => k.label);

  // two hand-made keys of the member, made while the switch is still on
  const newKey = async (label) => (await inst.api('POST', '/api/kb/api-keys', { token: T, body: { label, scope: 'read_write' } })).json.token;
  const keyPlain = await newKey('my-script');
  const keyNamed = await newKey('ai-asistent');
  const maps = (bearer) => inst.api('GET', '/api/kb/v1/maps', { bearer });
  expect((await maps(keyPlain)).status === 200 && (await maps(keyNamed)).status === 200, 'the switch is on: both hand-made keys of the member answer');

  // one request to the assistant with the given cards, every waiting card answered "Yes"
  const ask = async (tools, message) => {
    queue.length = 0;
    queue.push({ tool_calls: tools });
    const r = await inst.api('POST', '/api/kb/chat', { token: T, body: { message, context: { route: '/' } } });
    const chat = r.json.chat || {};
    const cards = (chat.messages || []).flatMap((m) => m.karty || []).filter((k) => k.type === 'akce' && k.stav === 'ceka').map((k) => k.id);
    let last = r;
    for (const id of cards) last = await inst.api('POST', '/api/kb/chat/potvrdit', { token: T, body: { chat_id: chat.id, ok: true, action_id: id, context: { route: '/' } } });
    const msgs = ((last.json || {}).chat || {}).messages || [];
    const text = JSON.stringify(msgs) + ' ' + heard.join(' ');
    return { status: r.status, cards: cards.length, done: msgs.flatMap((m) => m.karty || []).filter((k) => k.stav === 'hotovo').length, refused: OFF.test(text) };
  };

  console.log('== the switch is off for members ==');
  const flip = await inst.api('POST', '/api/kb/agents-access', { token: admin.token, body: { members: false } });
  let r = await maps(keyPlain);
  expect(flip.status === 200 && r.status === 403 && OFF.test((r.json || {}).error || ''), `1) the member's hand-made key answers 403 with the sentence (${r.status})`);

  console.log('== the member\'s assistant keeps working ==');
  let a = await ask([tool('update_node', { map_id: map.id, node_id: 'n1', status: 'done' })], 'Zavolat klientovi mám hotové');
  let n1 = (await nodes()).find((n) => n.id === 'n1');
  expect(a.status === 200 && a.cards === 1 && a.done === 1 && !a.refused && n1.data.status === 'done',
    `2) the assistant ticks a task off (${a.cards} card, ${a.done} done, refused: ${a.refused}, status: ${n1.data.status})`);
  a = await ask([tool('add_nodes', { map_id: map.id, parent_id: 'apex', items: [{ title: 'Domluvit termín montáže' }] })], 'Přidej úkol domluvit termín montáže');
  const added = (await nodes()).some((n) => (n.data || {}).title === 'Domluvit termín montáže');
  expect(a.cards === 1 && a.done === 1 && !a.refused && added, `2) the assistant adds a task (${a.cards} card, ${a.done} done, refused: ${a.refused}, in the project: ${added})`);
  const day = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  a = await ask([tool('create_event', { title: 'Schůzka s klientem', day, time: '10:00' })], 'Dej mi do kalendáře schůzku s klientem');
  const events = (await inst.api('GET', `/api/kb/events?from=${day}&to=${day}`, { token: T })).json;
  const inCalendar = JSON.stringify(events || {}).includes('Schůzka s klientem');
  expect(a.cards === 1 && a.done === 1 && !a.refused && inCalendar, `2) the assistant puts an event into the calendar (${a.cards} card, ${a.done} done, refused: ${a.refused}, in the calendar: ${inCalendar})`);

  console.log('== no way around, nothing left behind ==');
  r = await maps(keyNamed);
  expect(r.status === 403 && OFF.test((r.json || {}).error || ''), `3) a hand-made key that calls itself "ai-asistent" stays off (${r.status})`);
  r = await maps(keyPlain);
  expect(r.status === 403, `3) and the other hand-made key is still off after the assistant worked (${r.status})`);
  const left = await keys();
  expect(left.length === 2 && left.includes('my-script') && left.includes('ai-asistent'), `4) the assistant left no key behind (${left.join(', ')})`);
  const made = await inst.api('POST', '/api/kb/api-keys', { token: T, body: { label: 'another', scope: 'read' } });
  expect(made.status === 403, `3) the member still makes no new key (${made.status})`);
}, { nazev: 'AGENTS-ACCESS-ASSISTANT' });
