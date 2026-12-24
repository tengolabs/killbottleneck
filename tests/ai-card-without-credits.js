// The weekly AI credits run out while the assistant's card is waiting (analysis 6, S4-08; decided by the product owner on
// 22 Dec 2026). "No" always goes through and so does "Yes" on a card the app finishes by itself: neither asks the model.
// The card used to hang there until Monday. What the model has to continue stays closed, the hourly limit stays too.
// And what "Done." of the app may be said about: a request of two things of which only one got its card is not done
// (review of 23 Dec 2026).
// The model is a mock; the credits are used up by a row in the log. SEE ALSO ai-kredity.js (the quota itself).
const H = require('./_harness');
const { expect, sleep } = H;
const SHOTS = process.env.KB_SHOTS || '';

const queue = [];
let calls = 0;
let heard = []; // what the tools answered, as the model got it last
const tool = (name, args) => ({ function: { name, arguments: args } });
const mockHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
  if (!req.url.startsWith('/api/chat')) { res.statusCode = 404; res.end('{}'); return; }
  heard = JSON.parse(body).messages.filter((m) => m.role === 'tool').map((m) => String(m.content)); calls++;
  const o = queue.shift() || { content: 'MODEL-CONTINUES' };
  res.end(JSON.stringify({ message: { role: 'assistant', content: o.content || '', ...(o.tool_calls ? { tool_calls: o.tool_calls } : {}) }, prompt_eval_count: 111, eval_count: 22, done: true }));
};

H.beh(async () => {
  const mock = await H.httpMock(mockHandler);
  const inst = await H.startInstance({ slug: 'card-no-credits', addHostGateway: true, env: {
    KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0,
    KB_CHAT_POTVRZENI: null, // the production default: the app finishes simple cards
    KB_AI_KVOTA_TYDEN: 20, KB_AI_MAX_PER_HOUR: 60,
  } });
  await inst.register('petr@e2e.cz', { full_name: 'Petr Novák' });
  const T = await inst.login('petr@e2e.cz');
  const me = (await inst.api('GET', '/api/collections/users/records', { token: T })).json.items[0].id;
  const step = (id, title) => ({ id, type: 'goalNode', position: { x: 0, y: 200 }, data: { title, status: 'todo', owner: 'petr@e2e.cz' } });
  const ids = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7', 'n8'];
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T, body: { title: 'Truhlářství', nodes: [
    { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Kuchyň', title: 'Kuchyň', status: 'todo' } }, ...ids.map((id) => step(id, `Krok ${id}`)),
    step('f1', 'Vystavit fakturu'), step('f2', 'Vystavit fakturu'), ...['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'].map((id) => step(id, `Úkol ${id}`))],
  edges: ids.map((id) => ({ id: `e-${id}`, source: 'root', target: id })) } })).json;
  const nodes = async () => (await inst.api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: T })).json.nodes;
  const has = async (id) => (await nodes()).some((n) => n.id === id);

  // one conversation with the given cards waiting
  const ask = async (tools, message = 'Udělej to', more = {}) => {
    queue.push({ tool_calls: tools });
    const r = await inst.api('POST', '/api/kb/chat', { token: T, body: Object.assign({ message, context: { route: '/' } }, more) });
    const chat = r.json.chat || {};
    const cards = (chat.messages || []).flatMap((m) => m.karty || []).filter((k) => k.type === 'akce' && k.stav === 'ceka').map((k) => k.id);
    return { id: chat.id, cards, status: r.status };
  };
  const answer = async (chat, card, ok, more = {}) => {
    const before = calls;
    const r = await inst.api('POST', '/api/kb/chat/potvrdit', { token: T, body: Object.assign({ chat_id: chat.id, ok, context: { route: '/' } }, more, Array.isArray(card) ? { action_ids: card } : { action_id: card }) });
    const msgs = (r.json && r.json.chat && r.json.chat.messages) || [];
    const last = msgs[msgs.length - 1] || {};
    return { status: r.status, code: r.json && r.json.code, calls: calls - before, last, text: String(last.content || ''), card: msgs.flatMap((m) => m.karty || []).find((k) => k.id === card) || {} };
  };
  const del = (id) => tool('delete_node', { map_id: map.id, node_id: id });
  const done = (id) => tool('update_node', { map_id: map.id, node_id: id, status: 'done' });

  console.log('== with credits nothing changes ==');
  const c0 = await ask([del('n8')]);
  expect(c0.status === 200 && c0.cards.length === 1, `a card is waiting (${c0.status}, ${c0.cards.length})`);
  let r = await answer(c0, c0.cards[0], false);
  expect(r.status === 200 && r.calls === 1 && r.text === 'MODEL-CONTINUES', `"No": the assistant offers something else, as before (${r.calls} call, ${r.text})`);

  console.log('== two things in one message and only one of them got its card ==');
  let c = await ask([done('a1'), done('Vystavit fakturu')], 'zavolat účetní i vystavit fakturu mám hotové');
  expect(c.cards.length === 1, `the invoice is there twice, so only the other step has a card (${c.cards.length})`);
  r = await answer(c, c.cards[0], true);
  expect(r.card.stav === 'hotovo' && r.calls === 1 && r.text === 'MODEL-CONTINUES' && heard.some((x) => /^Error: "Vystavit fakturu" is ambiguous/.test(x)), `after "Yes" the assistant hears about the invoice and goes on, no "Done." (${r.card.stav}, ${r.calls} calls, ${r.text})`);
  c = await ask([done('a2'), done('a2x')]);
  r = await answer(c, c.cards[0], true);
  expect(r.calls === 1 && r.text === 'MODEL-CONTINUES', `the same with a step that is not there (${r.calls} calls, ${r.text})`);
  c = await ask([tool('create_events', { items: [3, 5].map((n) => ({ title: 'Montáž', day: new Date(Date.now() + n * 86400000).toISOString().slice(0, 10), time: '10:00' })) }), done('Vystavit fakturu')], 'Dej mi do kalendáře dvě montáže a fakturu mám hotovou');
  r = await answer(c, c.cards[0], true);
  expect(c.cards.length === 1 && r.card.stav === 'hotovo' && r.calls === 1, `and beside events for the calendar (${r.card.stav}, ${r.calls} calls, ${r.text})`);
  c = await ask([done('a3'), done('a1')]);
  r = await answer(c, c.cards[0], true);
  expect(c.cards.length === 1 && r.calls === 0 && r.text === 'Hotovo.', `a step that was done already is no unfinished work: "Done." (${r.calls} calls, ${r.text})`);
  for (const together of [true, false]) {
    const [x, y] = together ? ['a4', 'a5'] : ['a5', 'a6'];
    c = await ask([tool('update_node', { map_id: map.id, node_id: x, description: 'Od asistenta' }), done(y)]);
    await inst.api('POST', '/api/kb/node-update', { token: T, body: { mapId: map.id, nodeId: x, data: { description: `Napsal člověk ${x}` } } });
    if (!together) await answer(c, c.cards[0], true);
    r = await answer(c, together ? c.cards : c.cards[1], true);
    expect(c.cards.length === 2 && r.calls === 1 && r.text === 'MODEL-CONTINUES' && r.last.app !== true, `two cards ${together ? 'at once' : 'one by one'}, the first fails: no "Done." after the second one (${r.calls} calls, ${r.text})`);
  }

  // the browser found the place in the PDF nowhere: the card failed, although what it tells the model is no "Error"
  c = await ask([tool('pdf_replace_text', { file: 'n.pdf', replacements: [{ page: 1, find: 'dub', replace: 'buk' }] }), done('a8')], 'Oprav v PDF dub na buk a úkol a8 mám hotový', { pdf_text: [{ page: 1, text: 'Dřevo: dub' }], pdf_name: 'n.pdf', pdf_pages: 1 });
  const pdf = await answer(c, c.cards[0], true, { vysledek: { provedeno: [], nenalezeno: [{ page: 1, find: 'dub', kod: 'nenalezeno' }] } });
  r = await answer(c, c.cards[1], true);
  expect(c.cards.length === 2 && pdf.card.stav === 'chyba' && r.calls === 1 && r.last.app !== true, `a PDF correction that found nothing, then a done task: no "Done." either (${pdf.card.stav}, ${r.calls} calls, ${r.text})`);

  // the cards are prepared while there are credits
  const refuse = await ask([del('n1')]);
  const simple = await ask([del('n2')]);
  const day = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const due = await ask([tool('update_node', { map_id: map.id, node_id: 'n7', deadline: day })]);
  const gone = await ask([tool('update_node', { map_id: map.id, node_id: 'n3', status: 'done' })]);
  const two = await ask([del('n4'), tool('update_node', { map_id: map.id, node_id: 'n5', status: 'done' })]);
  const events = await ask([tool('create_events', { items: [7, 14].map((n) => ({ title: 'Schůzka u zákazníka', day: new Date(Date.now() + n * 86400000).toISOString().slice(0, 10), time: '10:00' })) })], 'Dej mi do kalendáře dvě události: schůzky u zákazníka');
  const half = await ask([done('a7'), done('Vystavit fakturu')]);
  const onScreen = await ask([del('n6')]);
  expect([refuse, simple, due, gone, events, half, onScreen].every((x) => x.cards.length === 1) && two.cards.length === 2, `the cards are waiting (${[refuse, simple, due, gone, two, events, half, onScreen].map((c) => c.cards.length)})`);
  const su = await inst.superuser();
  const used = await inst.api('POST', '/api/collections/ai_chat_log/records', { token: su, body: { user: me, chat: 'x', provider: 'ollama', model: 'm-a', tokens_in: 1, tokens_out: 1, calls: 1, stav: 'ok', kredity: 50 } });
  const stopped = await inst.api('POST', '/api/kb/chat', { token: T, body: { message: 'Ahoj', context: { route: '/' } } });
  expect(used.status === 200 && stopped.status === 429 && stopped.json.code === 'ai_kvota', `the weekly credits are used up (${stopped.status} ${stopped.json.code})`);

  console.log('== "No" ==');
  r = await answer(refuse, refuse.cards[0], false);
  expect(r.status === 200 && r.calls === 0 && r.card.stav === 'zamitnuto', `goes through without the model (${r.status} ${r.code || ''}, ${r.calls} calls, ${r.card.stav})`);
  expect(await has('n1'), 'and nothing was deleted');
  expect(/^Dobře, neprovedu to\. .*vyčerpána.*Obnoví se v pondělí/.test(r.text) && !(r.last.karty || []).length, `the app says why the assistant stops here (${r.text.slice(0, 160)})`);

  console.log('== "Yes" on a card the app finishes by itself ==');
  r = await answer(simple, simple.cards[0], true);
  expect(r.status === 200 && r.calls === 0 && r.card.stav === 'hotovo' && !(await has('n2')), `the step is deleted without the model (${r.status} ${r.code || ''}, ${r.calls} calls, ${r.card.stav})`);
  expect(/^Hotovo\. .*vyčerpána/.test(r.text), `and the app says so (${r.text.slice(0, 90)})`);
  r = await answer(events, events.cards[0], true);
  expect(r.status === 200 && r.calls === 0 && r.card.stav === 'hotovo', `an event put into the calendar too (${r.status} ${r.code || ''}, ${r.card.stav})`);
  r = await answer(two, two.cards[0], true);
  expect(r.status === 200 && r.card.stav === 'hotovo' && r.last.app !== true, `one of two cards: done, the app waits for the other one (${r.status}, ${r.card.stav})`);
  r = await answer(two, two.cards[1], true);
  expect(r.status === 200 && r.calls === 0 && /^Hotovo\./.test(r.text), `the other one closes it (${r.status}, ${r.text.slice(0, 30)})`);
  r = await answer(half, half.cards[0], true);
  expect(r.status === 200 && r.calls === 0 && r.card.stav === 'hotovo' && /^Hotové je to, co bylo na kartě\. Zbytek požadavku zatím ne\. .*vyčerpána/.test(r.text), `a half of the request: the card goes through and the app does not say that all is done (${r.status}, ${r.text.slice(0, 110)})`);
  await inst.api('PATCH', `/api/collections/goalmaps/records/${map.id}`, { token: T, body: { nodes: (await nodes()).filter((n) => n.id !== 'n3'), edges: ids.filter((id) => !['n2', 'n3', 'n4'].includes(id)).map((id) => ({ id: `e-${id}`, source: 'root', target: id })) } });
  r = await answer(gone, gone.cards[0], true);
  expect(r.status === 200 && r.calls === 0 && r.card.stav === 'chyba' && /^Nepovedlo se to, důvod je na kartě\./.test(r.text) && !!r.card.vysledek, `the step is gone meanwhile: the card says why (${r.card.stav}: ${String(r.card.vysledek).slice(0, 70)})`);

  console.log('== what the model has to continue stays closed ==');
  const deadline = async () => ((await nodes()).find((n) => n.id === 'n7').data.deadline || '');
  r = await answer(due, due.cards[0], true);
  expect(r.status === 429 && r.code === 'ai_kvota' && r.calls === 0 && (await deadline()) === '', `a due date (the assistant would go on to offer a reminder) waits, nothing was written (${r.status} ${r.code})`);
  const still = (await inst.api('GET', `/api/kb/chat/detail/${due.id}`, { token: T })).json;
  expect(JSON.stringify(still).includes('"ceka"'), 'the card keeps waiting');
  r = await answer(due, due.cards[0], false);
  expect(r.status === 200 && r.card.stav === 'zamitnuto' && (await deadline()) === '', `but it can be refused (${r.status}, ${r.card.stav})`);

  console.log('== on the screen ==');
  const { page } = await H.browser();
  await page.evaluateOnNewDocument((tk, chat) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); localStorage.setItem('kb-chat-id', chat); }, T, onScreen.id);
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('[data-testid="chat-tab"]', { timeout: 15000 });
  await page.click('[data-testid="chat-tab"]');
  await page.waitForSelector('[data-testid="chat-akce-ne"]', { timeout: 10000 });
  await page.click('[data-testid="chat-akce-ne"]');
  await page.waitForSelector('[data-testid="chat-akce"][data-stav="zamitnuto"]', { timeout: 10000 }).catch(() => {});
  await sleep(500);
  const panel = await page.evaluate(() => ({ text: document.querySelector('[data-testid="chat-panel"]').innerText, state: document.querySelector('[data-testid="chat-akce"]').dataset.stav, error: !!document.querySelector('[data-testid="chat-chyba"]') }));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/karta-bez-kreditu.png` });
  expect(panel.state === 'zamitnuto' && !panel.error && panel.text.includes('Dobře, neprovedu to.') && panel.text.includes('Obnoví se v pondělí'), `"No" is taken, no red error, the reason is there (${panel.state}, error ${panel.error})`);

  console.log('== the hourly limit stays ==');
  let last = null, n = 0;
  for (; n < 70 && !(last && last.status === 429); n++) last = await inst.api('POST', '/api/kb/chat/potvrdit', { token: T, body: { chat_id: refuse.id, action_id: 'none', ok: false } });
  expect(last.status === 429 && last.json.code === 'ai_rate' && n > 20, `answers to cards still count into it (${last.status} ${last.json.code} after ${n})`);
}, { nazev: 'AI CARD WITHOUT CREDITS' });
