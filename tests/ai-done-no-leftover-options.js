// API e2e: after a confirmed action the assistant's "Done." does not offer the leftover options of its question.
//
// The assistant asked ("Mark it done?" — "Yes, mark it" / "No, leave it"), the person clicked "Yes", the
// assistant proposed the action, the person confirmed the card. The app answered "Done." by itself and
// under it offered "No, leave it" — the other option of a question that was just settled.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ai-done-no-leftover-options.js
const H = require('./_harness');
const { expect } = H;

const queue = [];
const tool = (name, args) => ({ tool_calls: [{ function: { name, arguments: args } }] });
const mockHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
  if (!req.url.startsWith('/api/chat')) { res.statusCode = 404; res.end('{}'); return; }
  JSON.parse(body);
  const o = queue.shift() || { content: '(the queue is empty)' };
  const message = { role: 'assistant', content: o.content || '' };
  if (o.tool_calls) message.tool_calls = o.tool_calls;
  res.end(JSON.stringify({ message, prompt_eval_count: 111, eval_count: 22, done: true }));
};

H.beh(async () => {
  const mock = await H.httpMock(mockHandler);
  const inst = await H.startInstance({ slug: 'ai-done', addHostGateway: true, env: { KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0 } });
  await inst.register('me@done.cz', { name: 'Me' });
  const A = await inst.login('me@done.cz');
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: {
    title: 'Workshop', nodes: [
      { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Kitchen', title: 'Kitchen', status: 'todo' } },
      { id: 'n1', type: 'goalNode', position: { x: 0, y: 200 }, data: { title: 'Send the inquiry', status: 'todo', owner: 'me@done.cz' } },
    ], edges: [{ id: 'e1', source: 'root', target: 'n1' }] } })).json;
  expect(!!map.id, 'a project');

  const YES = 'Yes, mark it done';
  const NO = 'No, leave it open';
  queue.push(tool('ask_user', { questions: [{ text: 'Mark the inquiry as done?', options: [YES, NO] }] }));
  let r = await inst.api('POST', '/api/kb/chat', { token: A, body: { message: 'The inquiry went out', context: { route: '/' } } });
  let chat = r.json.chat;
  expect(r.status === 200 && chat.messages[chat.messages.length - 1].karty.some((k) => k.type === 'otazky'), `the assistant asks with two options (${r.status})`);

  queue.push(tool('update_node', { map_id: map.id, node_id: 'n1', status: 'done' }));
  r = await inst.api('POST', '/api/kb/chat', { token: A, body: { chat_id: chat.id, message: YES } });
  chat = r.json.chat;
  const card = (chat.messages[chat.messages.length - 1].karty || []).find((k) => k.type === 'akce');
  expect(!!card, `the answer "Yes" brings an action card to confirm (${JSON.stringify((chat.messages[chat.messages.length - 1].karty || []).map((k) => k.type))})`);

  queue.push({ content: 'Marked as done.' }); // read only when the model closes the turn, not the app
  r = await inst.api('POST', '/api/kb/chat/potvrdit', { token: A, body: { chat_id: chat.id, action_id: card.id, ok: true } });
  chat = r.json.chat;
  const last = chat.messages[chat.messages.length - 1];
  const chips = ((last.karty || []).find((k) => k.type === 'navrhy') || {}).items || [];
  expect(r.status === 200 && last.role === 'assistant', `the turn is closed (${r.status}, by ${last.app ? 'the app' : 'the model'}: "${String(last.content).slice(0, 40)}")`);
  const node = (await inst.api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: A })).json.nodes.find((n) => n.id === 'n1');
  expect(node.data.status === 'done', 'the step is done');
  expect(chips.length > 0, `there is something to click (${JSON.stringify(chips)})`);
  expect(!chips.includes(NO) && !chips.includes(YES), `the options of the settled question are not offered again (${JSON.stringify(chips)})`);
}, { nazev: 'AI-DONE-NO-LEFTOVER-OPTIONS' });
