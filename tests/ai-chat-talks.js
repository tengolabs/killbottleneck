// The assistant talks a new undertaking through before it creates the project, and its reply is a whole reply (25 Dec 2026).
// Against a fake model (a queue of replies). Holds: a) the instructions say so in both languages, together with what cannot be
// done outside the app; b) a bare announcement sent with the chips ("let me sum it up") is not the end of the turn — the model
// is asked for the reply itself, once; c) a longer reply that ends with a question and brings nothing to click gets the chips
// from the model, not "What next?"; d) what must NOT cost another call: a short complete reply after something was done, a reply
// after a confirmed card, a reply without a question.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ai-chat-talks.js
const H = require('./_harness');
const { expect } = H;

const queue = [];
const calls = [];
const call = (name, args) => ({ function: { name, arguments: args } });
const chips = (...s) => call('suggest_next', { suggestions: s });
const model = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
  if (!req.url.startsWith('/api/chat')) { res.statusCode = 404; res.end('{}'); return; }
  calls.push(JSON.parse(body));
  const o = queue.shift() || { content: '(empty queue)' };
  res.end(JSON.stringify({ message: { role: 'assistant', ...o }, prompt_eval_count: 111, eval_count: 22, done: true }));
};
const system = () => (calls[calls.length - 1].messages.find((m) => m.role === 'system') || {}).content || '';
const LONG = 'Nejdřív bych ověřil místo a čísla, protože na nich stojí celý rozpočet i velikost provozu. Potom prostory a povolení, které trvají nejdéle a nejvíc se podcení. '
  + 'Vybavení až po schválených úpravách, jinak se nemusí vejít. Nakonec lidé a zkušební provoz, aby první dny nebyly na ostro.';

H.beh(async () => {
  const mock = await H.httpMock(model);
  const inst = await H.startInstance({ slug: 'chat-talks', addHostGateway: true, env: { KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0, KB_AI_MAX_PER_HOUR: 600, KB_AI_KVOTA_TYDEN: 500 } });
  await inst.register('admin@example.com', { name: 'Petr' });
  await inst.register('en@example.com', { name: 'Ann', language: 'en' });
  const A = await inst.login('admin@example.com');
  const E = await inst.login('en@example.com');
  const turn = async (replies, message, token = A) => {
    queue.length = 0; queue.push(...replies); const before = calls.length;
    const r = await inst.api('POST', '/api/kb/chat', { token, body: { message, context: { route: '/' } } });
    const chat = (r.json || {}).chat || { messages: [] };
    const last = chat.messages.slice(chat.messages.map((m) => m.role).lastIndexOf('user') + 1).filter((m) => m.role === 'assistant');
    return { chat, asked: calls.length - before, texts: last.map((m) => m.content).filter(Boolean), chips: last.flatMap((m) => m.karty || []).filter((k) => k.type === 'navrhy').flatMap((k) => k.items), cards: last.flatMap((m) => m.karty || []) };
  };

  console.log('== the instructions, both languages ==');
  await turn([{ content: 'x' }], 'Založ projekt na kavárnu');
  expect(/NOVÝ ZÁMĚR/.test(system()) && /Založit projekt takhle/.test(system()) && !/ROVNOU zavolej create_project s outline/.test(system()), 'Czech: talk first, then create');
  expect(/Ven z aplikace nic neuděláš/.test(system()) && /vždy vykej/.test(system()), 'Czech: nothing outside the app, polite address');
  await turn([{ content: 'x' }], 'Create a project for a cafe', E);
  expect(/NEW UNDERTAKING/.test(system()) && /Create the project like this/.test(system()) && !/create_project with the outline RIGHT AWAY/.test(system()), 'English: talk first, then create');
  expect(/You can do nothing outside the app/.test(system()), 'English: nothing outside the app');

  console.log('== a bare announcement is not the reply ==');
  let r = await turn([{ content: 'Mám přehled úkolů, teď to shrnu.', tool_calls: [chips('Poradit')] }, { content: LONG, tool_calls: [chips('Naplánovat zítřek', 'Rozdělit úkol')] }], 'Proč nic nedotahuju?');
  expect(r.asked === 2 && r.texts.length === 1 && r.texts[0].startsWith('Nejdřív bych ověřil'), `the model is asked for the reply, the announcement disappears (${r.asked}×, ${r.texts.length} texts)`);
  expect(r.chips.join('|') === 'Naplánovat zítřek|Rozdělit úkol', `chips of the whole reply (${r.chips.join('|')})`);
  r = await turn([{ content: 'Teď to shrnu.', tool_calls: [chips('A')] }, { content: 'Hned to bude.', tool_calls: [chips('B')] }, { content: 'NEVER' }], 'Proč nic nedotahuju?');
  expect(r.asked === 2 && !r.texts.join().includes('NEVER'), `asked only once per turn (${r.asked}×)`);
  r = await turn([{ content: LONG, tool_calls: [chips('Dál')] }, { content: 'NEVER' }], 'Poraď');
  expect(r.asked === 1 && r.texts[0] === LONG, 'a whole reply with chips ends the turn at once');

  console.log('== a promise without a tool is not the reply ==');
  r = await turn([{ content: 'Schvaluji Lucčinu žádost.' }, { tool_calls: [call('list_maps', {})] }, { content: 'Lucka žádnou žádost nemá.', tool_calls: [chips('Zeptat se Lucky')] }], 'Schval Lucce posun termínu');
  expect(r.asked === 3 && r.texts.length === 1 && /žádnou žádost nemá/.test(r.texts[0]), `asked to really do it, the empty promise disappears (${r.asked}×, ${r.texts.join(' | ')})`);
  r = await turn([{ content: 'Rozumím, nechám to být.' }, { tool_calls: [chips('Co dál')] }, { content: 'NEVER' }], 'Nech to být');
  expect(r.asked === 2 && r.texts.join() === 'Rozumím, nechám to být.' && r.chips.join() === 'Co dál', `nothing to do → the reply stays, with chips (${r.asked}×, ${r.texts.join(' | ')})`);
  r = await turn([{ content: 'Podívám se na to.' }, { content: 'Podívám se na to hned.' }, { content: 'NEVER' }], 'Co je nového?');
  expect(r.asked === 2, `only once per turn (${r.asked}×)`);
  r = await turn([{ content: 'Máte pravdu, díky.' }, { content: 'NEVER' }], 'Jsi šikovný');
  expect(r.asked === 1, `a short reply that promises nothing (${r.asked}×)`);
  for (const whole of ['Začněte zaměřením.', 'Zatím nic nehoří.', 'Klienti kupují hlavně okna.', 'Před otevřením zbývá jen úklid.']) {
    r = await turn([{ content: whole }, { content: 'NEVER' }], 'Čím mám začít?');
    expect(r.asked === 1 && r.texts.join() === whole, `"${whole}" promises nothing (${r.asked}×, ${r.texts.join(' | ')})`);
  }
  for (const promise of ['Zapisuji to do projektu.', 'Hned to zařídím.', 'Termín vám posouvám na pátek.', 'Teď se na to podívám.']) {
    r = await turn([{ content: promise }, { content: 'Hotovo.', tool_calls: [chips('Dál')] }, { content: 'NEVER' }], 'Zařiď to');
    expect(r.asked === 2, `"${promise}" is a promise (${r.asked}×)`);
  }
  r = await turn([{ content: "I'll check the calendar." }, { tool_calls: [call('get_my_day', {})] }, { content: 'Nothing today.', tool_calls: [chips('Tomorrow')] }], 'Anything today?', E);
  expect(r.asked === 3 && r.texts.join() === 'Nothing today.', `English as well (${r.asked}×, ${r.texts.join(' | ')})`);

  console.log('== a short overview on several lines is the reply, not an announcement ==');
  const OVERVIEW = 'Hotové: zatím nic.\nStojí: nic neblokuje.\nHoří: dnes je jediný úkol.\nZapíšu „Poslat poptávku“ na dnešek: stačí říct.';
  r = await turn([{ content: OVERVIEW }, { content: 'NEVER' }], 'Jak na tom je mapa?');
  expect(r.asked === 1 && r.texts.join() === OVERVIEW, `"I'll write it down" at its end does not make it disappear (${r.asked}×, ${r.texts.join(' | ')})`);
  r = await turn([{ content: OVERVIEW, tool_calls: [chips('Zapsat')] }, { content: 'NEVER' }], 'Jak na tom je mapa?');
  expect(r.asked === 1 && r.texts.join() === OVERVIEW && r.chips.join() === 'Zapsat', `the same with chips (${r.asked}×, ${r.texts.join(' | ')})`);
  r = await turn([{ content: OVERVIEW, tool_calls: [call('open_tools', { group: 'terminy' })] }, { content: 'NEVER' }], 'Jak na tom je mapa, a termíny?');
  expect(r.texts.join() === OVERVIEW, `the same next to a group that is already open (${r.asked}×, ${r.texts.join(' | ')})`);

  const owner = JSON.parse(Buffer.from(A.split('.')[1], 'base64').toString()).id;
  console.log('== a group it already has ==');
  r = await turn([{ content: 'Hledám žádost.', tool_calls: [call('open_tools', { group: 'terminy' })] }, { tool_calls: [call('list_maps', {})] }, { content: 'Žádná tu není.', tool_calls: [chips('Dál')] }], 'Schval posun termínu');
  expect(r.asked === 3 && r.texts.join() === 'Žádná tu není.', `asking for an open group with a sentence next to it is not the reply (${r.asked}×, ${r.texts.join(' | ')})`);
  r = await turn([{ content: 'Hledám.', tool_calls: [call('open_tools', { group: 'terminy' })] }, { content: 'Hledám znovu.', tool_calls: [call('open_tools', { group: 'terminy' })] }, { content: 'x' }, { content: 'NEVER' }], 'Schval posun termínu');
  expect(r.asked <= 3, `and it does not go round and round (${r.asked}×)`);

  console.log('== a waiting deadline request is visible ==');
  const M = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: { title: 'Dílna', owner, nodes: [{ id: 'a', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Dílna', title: 'Dílna' } },
    { id: 'b', type: 'goalNode', position: { x: 0, y: 200 }, data: { title: 'Nafotit', status: 'todo', deadline: '2027-01-02', owner: 'admin@example.com', deadlineChangeWanted: '2027-01-09', deadlineChangeNote: 'nemoc' } }, { id: 'c', type: 'goalNode', position: { x: 200, y: 200 }, data: { title: 'Bez žádosti', status: 'todo' } }], edges: [{ id: 'e1', source: 'a', target: 'b' }, { id: 'e2', source: 'a', target: 'c' }] } })).json;
  await turn([{ tool_calls: [call('get_map', { map_id: M.id })] }, { content: 'x' }], 'Co je v Dílně?');
  const shown = String((calls[calls.length - 1].messages.filter((m) => m.role === 'tool').pop() || {}).content);
  expect(/asks for the deadline 2027-01-09[^\n]*nemoc/.test(shown) && (shown.match(/asks for the deadline/g) || []).length === 1, `get_map says who asks for what, only where somebody does (${shown.slice(0, 300)})`);

  r = await turn([{ tool_calls: [call('create_event', { title: 'Porada', day: '2027-01-08', time: '9:00', end_time: '9:30' })] }, { content: 'x' }], 'Naplánuj poradu 8. 1. v 9:00');
  expect(r.cards.some((k) => k.type === 'akce' && k.name === 'create_event') && !calls[calls.length - 1].messages.some((m) => m.role === 'tool' && /not valid/.test(m.content)), 'the time 9:00 is taken as 09:00');

  console.log('== the day of a new step ==');
  const D = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  r = await turn([{ tool_calls: [call('add_nodes', { map_id: M.id, parent_id: 'apex', items: [{ title: 'Zavolat fotografovi', planned_on: D, children: [{ title: 'Najít číslo', planned_on: '' }] }, { title: 'Koupit papír' }] })] }], 'Přidej do Dílny úkoly');
  const schema = (name) => (((calls[calls.length - 1].tools || []).find((t) => t.function.name === name) || {}).function || {}).parameters || {};
  const asked = {};
  asked.add_nodes = schema('add_nodes');
  await turn([{ content: 'x' }], 'Založ nový projekt z nápadů v zásobníku');
  for (const name of ['create_project', 'create_project_from_ideas']) asked[name] = schema(name);
  for (const name of Object.keys(asked)) {
    const item = (asked[name].$defs || {}).treeItem || { properties: { planned_on: {} } };
    expect((item.required || []).join() === 'title,planned_on' && /ALWAYS fill it in[^]*Empty string when no day/.test(item.properties.planned_on.description), `${name}: the model has to say the day of every step, or that there is none`);
  }
  const waiting = r.cards.find((k) => k.type === 'akce') || {};
  expect((waiting.strom || []).map((x) => x.p || '-').join() === `${D},-,-`, `the card shows the day; an empty or missing one is no error (${JSON.stringify(waiting.strom)})`);
  await inst.api('POST', '/api/kb/chat/potvrdit', { token: A, body: { chat_id: r.chat.id, action_id: waiting.id, ok: true } });
  const saved = (await inst.api('GET', `/api/collections/goalmaps/records/${M.id}`, { token: A })).json.nodes.filter((n) => /fotografovi|číslo|papír/.test(n.data.title));
  expect(saved.length === 3 && saved.filter((n) => n.data.plannedOn === D).length === 1, `the day is in the project (${saved.map((n) => `${n.data.title} ${n.data.plannedOn || '-'}`).join(', ')})`);
  expect(/U NOVÉHO úkolu dej ten den rovnou do planned_on/.test(system()), 'Czech: the day of a new step');
  await turn([{ content: 'x' }], 'Hello', E);
  expect(/For a NEW task put the day straight into planned_on/.test(system()), 'English: the day of a new step');

  console.log('== everyday sentences open the right tools ==');
  const offered = async (message, tool, token) => { await turn([{ content: 'x' }], message, token); return (calls[calls.length - 1].tools || []).some((t) => t.function.name === tool); };
  for (const [message, tool, token] of [['Co se v rekonstrukci bytu změnilo za poslední dva týdny?', 'get_project_changes'], ['V mapě to skoro nepřečtu, chci větší písmo.', 'set_preference'],
    ['Je toho moc, chci jednodušší zobrazení.', 'set_preference'], ['Zvětši mi texty v mapě.', 'set_preference'], ['Je to na mě složité.', 'set_preference'], ['Pohnulo se něco na webu?', 'get_project_changes'], ['V poptávce oken změň počet.', 'update_document'],
    ['Kdo u nás bude v lednu chybět?', 'who_is_away'], ['Můžu v lednu počítat s Lucií?', 'who_is_away'], ['Lucie žádá o focení později.', 'decline_deadline_request'], ['Vedoucím výroby je Petr.', 'update_org_position'], ['Kavárna U Mostu má adresu Mostní 8.', 'save_client'], ["What's new in the web project?", 'get_project_changes', E]]) expect(await offered(message, tool, token), `"${message}" → ${tool}`);
  expect(/Do paměti NEPATŘÍ/.test((await turn([{ content: 'x' }], 'Ahoj'), system())), 'Czech: facts with their own place do not go to memory');
  expect(/does NOT belong in memory/.test((await turn([{ content: 'x' }], 'Hello', E), system())), 'English: the same');

  console.log('== one of two ideas ==');
  const idea = async (title) => (await inst.api('POST', '/api/collections/buffer_nodes/records', { token: A, body: { title, owner } })).json.id;
  await idea('Koupit vrtačku'); await idea('Koupit vrtacku'); const g1 = await idea('Lepidlo'); await idea('Lepidlo');
  const del = async (ref) => ((await turn([{ tool_calls: [call('delete_ideas', { idea_ids: [ref] })] }], 'Smaž jednu')).cards.find((k) => k.type === 'akce') || {}).strom || [];
  let rows = await del('Koupit vrtacku');
  expect(rows.length === 1, `titles that differ only in accents are two ideas, the card takes one (${rows.length})`);
  await turn([{ tool_calls: [call('list_ideas', {})] }, { content: 'x' }], 'Co mám v nápadech?');
  const told = calls[calls.length - 1].messages.filter((m) => m.role === 'tool').pop().content;
  expect(told.includes(`id ${g1}`) && !/vrtacku \(id/.test(told), 'the list names the id only where the title is not enough');
  rows = await del(g1);
  expect(rows.length === 1, `one of two ideas with the same title goes by its id (${rows.length})`);

  console.log('== a question needs something to click ==');
  r = await turn([{ content: `${LONG} Máte už vybrané místo?` }, { content: 'NEVER', tool_calls: [chips('Mám místo', 'Teprve hledám', 'Založit projekt takhle')] }], 'Chci otevřít kavárnu');
  expect(r.asked === 2 && r.chips.join('|') === 'Mám místo|Teprve hledám|Založit projekt takhle', `the model adds the chips (${r.chips.join('|')})`);
  expect(r.texts.length === 1 && /vybrané místo\?$/.test(r.texts[0]), 'the reply stays as it was, no second bubble');
  r = await turn([{ content: `${LONG} Máte už vybrané místo?` }, { content: 'Nic dalšího.' }], 'Chci otevřít kavárnu');
  expect(r.chips.length > 0, `the model does not listen → the app still gives something to click (${r.chips.join('|')})`);

  console.log('== what must not cost another call ==');
  r = await turn([{ content: LONG }], 'Poraď');
  expect(r.asked === 1, `a reply without a question (${r.asked}×)`);
  r = await turn([{ content: 'Máte se dobře?' }], 'Ahoj');
  expect(r.asked === 1, `a short question (${r.asked}×)`);
  r = await turn([{ tool_calls: [call('draft_text', { kind: 'note', title: 'Zpráva', text: 'Schůzka je v deset.' })] }, { content: 'Text je v Dokumentech.', tool_calls: [chips('Připomenout')] }, { content: 'NEVER' }], 'Pošli Lucii SMS');
  expect(r.asked === 2 && !r.texts.join().includes('NEVER'), `a short reply after something was done (${r.asked}×)`);
  r = await turn([{ tool_calls: [call('create_project', { title: 'Stěhování', goal: 'Přestěhováno', outline: [{ title: 'Sbalit' }] })] }], 'Založ projekt Stěhování s úkolem sbalit');
  const card = r.cards.find((k) => k.type === 'akce') || {};
  queue.length = 0; queue.push({ content: 'Projekt je založený.', tool_calls: [chips('Naplánovat')] }, { content: 'NEVER' }); const before = calls.length;
  const p = await inst.api('POST', '/api/kb/chat/potvrdit', { token: A, body: { chat_id: r.chat.id, action_id: card.id, ok: true } });
  expect(p.status === 200 && calls.length - before === 1, `a short reply after a confirmed card (${p.status}, ${calls.length - before}×)`);
}, { nazev: 'AI-CHAT-TALKS' });
