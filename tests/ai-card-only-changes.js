// What a Yes on the assistant's card really writes (review of 23 Dec 2026).
//
// The model likes to send a whole thing along with the one field it changes. The card said "rename the task", and the Yes
// wrote the old description over the line a colleague had added meanwhile. And a rule could be rewritten, an absence moved to
// other days or a task get more subtasks between the card and the Yes — which then counted for something the card never showed.
//
// 1. EVERY tool that compares: all of it the same → no card; one thing different → only that one waits for the Yes. An
//    argument that is not in the table below fails this suite: decide whether it changes something and write it down here
//    (and in storedAs of its tool — otherwise "the same name, another purpose" is answered with "nothing to change").
// 2. What a colleague has written meanwhile stays; so does what the first of two cards has just written.
// 3. A rule, an absence, a deleted task or calendar: the Yes counts for what the card showed. More of it → nothing is done.
//    What the user confirms on another card of the same reply is not "meanwhile".
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ai-card-only-changes.js
const path = require('path');
const H = require('./_harness');
const { expect } = H;

Object.assign(global, { __hooks: path.join(__dirname, '../server/pb_hooks'), $app: {}, $os: { getenv: () => '' }, $security: {}, $http: {} });
const TOOLS = require(path.join(global.__hooks, 'chat.js')).NASTROJE;

const queue = [];
const calls = [];
let callNo = 0;
const mockHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (!req.url.startsWith('/v1/chat/completions')) { res.statusCode = 404; res.end('{}'); return; }
  calls.push(JSON.parse(body));
  const o = queue.shift() || { content: 'OK.' };
  const message = { role: 'assistant', content: o.content || '' };
  if (o.calls) message.tool_calls = o.calls.map((c) => ({ id: `call_${++callNo}`, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }));
  res.end(JSON.stringify({ choices: [{ index: 0, message, finish_reason: o.calls ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 900, completion_tokens: 60 } }));
};
const call = (name, args) => ({ calls: [{ name, args }] });
const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const step = (id, title, data) => ({ id, type: id === 'root' ? 'apexNode' : 'goalNode', position: { x: 0, y: 0 }, data: Object.assign({ title, status: 'todo' }, id === 'root' ? { apexText: title } : {}, data) });
const edgesOf = (pairs) => pairs.map(([source, target], i) => ({ id: `e${i}`, source, target }));
// the words that open every group of tools; the mark of a transcript makes the direct tools wait for a Yes as well
const OPEN_ALL = '[Přepis obrázku] komentář, pravidlo, termín, schůzka v 9:00, kalendář, dovolená, faktura, klient, dokument, nastavení, organizace, struktura';

H.beh(async () => {
  const mock = await H.httpMock(mockHandler);
  const inst = await H.startInstance({ slug: 'ai-only-changes', addHostGateway: true, env: { KB_UVODNI_MAPA: 0, KB_AI_MAX_PER_HOUR: 900, KB_CHAT_PROVIDER: 'openai', KB_CHAT_URL: mock.base + '/v1', KB_CHAT_MODEL: 'm-a', KB_CHAT_TOKEN: 'sk-test-mock' } });
  for (const [mail, name] of [['admin@example.com', 'Petr'], ['jana@example.com', 'Jana'], ['eva@example.com', 'Eva']]) await inst.register(mail, { name });
  const A = await inst.login('admin@example.com');
  const api = (method, url, body, token) => inst.api(method, url, { token: token || A, body });
  const must = async (what, r) => { const x = await r; if (x.status >= 300) throw new Error(`${what}: ${x.status} ${JSON.stringify(x.json).slice(0, 300)}`); return x.json; };
  const turn = async (replies, message, { chat_id, unread } = {}) => {
    queue.length = 0; queue.push(...(unread ? [].concat(replies) : H.readRules(replies)), { content: '?' });
    const r = await api('POST', '/api/kb/chat', { chat_id, message: message || OPEN_ALL });
    const chat = (r.json || {}).chat || { messages: [], pending: [] };
    return { chat, told: ((calls[calls.length - 1] || {}).messages || []).filter((m) => m.role === 'tool').map((m) => String(m.content)).join('\n'),
      pending: chat.pending || [], cards: chat.messages.flatMap((m) => m.karty || []).filter((k) => k.type === 'akce') };
  };
  // → the cards as they ended up
  const say = async (r, which, ok = true) => {
    const p = await api('POST', '/api/kb/chat/potvrdit', Object.assign({ chat_id: r.chat.id, ok }, Array.isArray(which) ? { action_ids: which.map((i) => r.cards[i].id) } : { action_id: (r.cards[which] || {}).id }));
    return ((p.json.chat || {}).messages || []).flatMap((m) => m.karty || []).filter((k) => k.type === 'akce');
  };
  const yes = async (r) => (await say(r, 0))[0] || {};
  const confirm = async (name, args) => { const r = await turn(call(name, args)); const k = await yes(r); if (k.stav !== 'hotovo') throw new Error(`${name}: ${k.stav} ${k.vysledek || r.told.slice(0, 300)}`); return r; };
  const refused = (k) => k.stav === 'chyba' && /^Mezitím se to změnilo, proto se nic neprovedlo/.test(k.vysledek);
  const MAPS = '/api/collections/goalmaps/records';
  const list = async (what) => (await api('GET', `/api/collections/${what}/records?perPage=200`)).json.items || [];
  const rec = async (what, id) => (await api('GET', `/api/collections/${what}/records/${id}`)).json;
  const project = (title, nodes, pairs, more) => must(`project ${title}`, api('POST', MAPS, Object.assign({ title, nodes: [step('root', title)].concat(nodes), edges: edgesOf(pairs || nodes.map((n) => ['root', n.id])) }, more)));
  const edit = async (id, fn) => { const m = await rec('goalmaps', id); const g = fn(m); await must('the project is changed', api('PATCH', `${MAPS}/${id}`, { base_updated: m.updated, nodes: g.nodes || m.nodes, edges: g.edges || m.edges })); };
  const stepOf = async (id, nid) => ((await rec('goalmaps', id)).nodes.find((n) => n.id === nid) || { data: {} }).data;
  const setStep = (id, nid, data) => edit(id, (m) => ({ nodes: m.nodes.map((n) => (n.id === nid ? Object.assign({}, n, { data: Object.assign({}, n.data, data) }) : n)) }));

  // ---------- what the tools change ----------
  const users = Object.fromEntries((await list('users')).map((u) => [u.email, u.id]));
  const TEXT = 'řádek A\nřádek B';
  const flat = await project('Byt', [step('k', 'Kuchyň', { description: TEXT, status: 'in_progress', owner: 'jana@example.com', icon: '🍳', plannedOn: day(2), deadline: day(20) }), step('o', 'Obývák', { icon: '🛋️' })], undefined, { team_access: 'edit' });
  const idea = await must('idea', api('POST', '/api/collections/buffer_nodes/records', { title: 'Terasa', description: TEXT, owner: users['admin@example.com'] }));
  await turn(call('draft_text', { kind: 'email', title: 'Nabídka', subject: 'Nabídka oken', to: 'jana@example.com', text: TEXT }), 'Napiš e-mail');
  const doc = ((await api('GET', '/api/kb/chat/dokumenty')).json.dokumenty || [])[0] || {};
  const docNow = async () => { const j = (await api('GET', `/api/kb/chat/dokument/${doc.id}`)).json; return j.dokument || j; };
  const own = (await must('calendar', api('POST', '/api/kb/calendars/save', { name: 'Akce', kind: 'shared' }))).calendar;
  await must('calendar', api('POST', '/api/kb/calendars/save', { name: 'Jiné akce', kind: 'shared' }));
  const meeting = (await must('event', api('POST', '/api/kb/events/save', { title: 'Kolaudace', day: day(12), time: '10:00', end_time: '11:00', note: TEXT, place: 'U nás', remind: true, remind_before_min: 30, participants: ['jana@example.com'], calendar: own.id }))).event;
  const T1 = { type: 'node_status_changed', status: 'done' };
  const NOTE = [{ type: 'notify', to: 'jana@example.com', message: 'Hotovo' }];
  await confirm('create_rule', { map_id: 'Byt', name: 'Hlásit', node_id: 'Kuchyň', trigger: T1, conditions: [{ field: 'owner', op: 'eq', value: 'jana@example.com' }], actions: NOTE });
  await confirm('save_rule_template', { name: 'Vzor', trigger: T1, conditions: [{ field: 'status', op: 'eq', value: 'done' }], actions: NOTE });
  const rules = async () => (await api('GET', `/api/kb/rules?map=${flat.id}`)).json.rules || [];
  const templates = async () => (await api('GET', '/api/kb/rule-templates')).json.templates || [];
  await confirm('save_client', { name: 'Karel Novák', address: 'Krátká 2\n602 00 Brno', ico: '12345678', dic: 'CZ12345678', email: 'karel@example.com', currency: 'CZK', note: TEXT });
  const client = (await list('clients'))[0] || {};
  await confirm('update_member', { member: 'jana@example.com', role: 'manager', is_ai_manager: true, is_org_manager: true, deputy: 'eva@example.com' });
  await confirm('update_organization', { name: 'Stavby Petr', purpose: 'team' });
  await confirm('add_org_position', { title: 'Vedoucí' });
  await confirm('update_org_position', { position: 'Vedoucí', holder: 'jana@example.com', deputy: 'eva@example.com', position_kind: 'function' });

  console.log('== only what changes waits for the Yes ==');
  // which = says what the change is about; same = as it is stored; other = something else; together = goes as one
  const WHEN = ['new_day', 'time', 'end_day', 'end_time']; const RULE = ['name', 'node_id', 'trigger', 'conditions', 'actions'];
  const TABLE = {
    update_node: { which: { map_id: 'Byt', node_id: 'Kuchyň' }, says: ['note'],
      same: { title: 'Kuchyň', status: 'in_progress', description: `${TEXT}\n`, owner: 'Jana@example.com', icon: '🍳', planned_on: day(2), deadline: day(20) },
      other: { title: 'Kuchyně', status: 'done', description: 'řádek A', owner: 'eva@example.com', icon: '🪟', planned_on: '', deadline: day(21) } },
    set_node_icons: { which: { map_id: 'Byt' }, same: { items: [{ node_id: 'Kuchyň', icon: '🍳' }, { node_id: 'Obývák', icon: '🛋️' }] }, other: { items: [{ node_id: 'Kuchyň', icon: '🍳' }, { node_id: 'Obývák', icon: '📺' }] } },
    update_idea: { which: { idea: 'Terasa' }, same: { title: 'Terasa', description: TEXT }, other: { title: 'Terasa 2', description: 'řádek A' } },
    update_document: { which: { document: 'Nabídka' }, says: ['append'], same: { text: TEXT, title: 'Nabídka', subject: 'Nabídka oken', to: 'jana@example.com' }, other: { text: 'řádek A', title: 'Nabídka 2', subject: 'Jiný předmět', to: 'eva@example.com' } },
    update_event: { which: { event_id: 'Kolaudace' }, says: ['day'], together: [WHEN, ['remind', 'remind_before_min']],
      same: { title: 'Kolaudace', new_day: day(12), time: '10:00', end_time: '11:00', note: TEXT, place: 'U nás', participants: ['jana@example.com'], remind: true, remind_before_min: 30, calendar: 'Akce' },
      other: { title: 'Kolaudace domu', new_day: day(13), time: '10:30', end_time: '12:00', end_day: day(13), note: '', place: 'Na úřadě', participants: ['eva@example.com'], remind: false, remind_before_min: 60, calendar: 'Jiné akce' } },
    update_rule: { which: { map_id: 'Byt', rule_id: 'Hlásit' }, together: [RULE],
      same: { name: 'Hlásit', node_id: 'Kuchyň', trigger: T1, conditions: [{ field: 'owner', op: 'eq', value: 'Jana' }], actions: NOTE },
      other: { name: 'Hlásit hotové', node_id: 'Obývák', trigger: { type: 'node_status_changed', status: 'in_progress' }, conditions: [], actions: [{ type: 'notify', to: 'eva@example.com', message: 'Hotovo' }] } },
    save_rule_template: { which: { template_id: 'Vzor' }, together: [RULE],
      same: { name: 'Vzor', trigger: T1, conditions: [{ field: 'status', op: 'eq', value: 'done' }], actions: NOTE },
      other: { name: 'Vzor 2', trigger: { type: 'node_created' }, conditions: [], actions: [{ type: 'notify', to: 'map_owner', message: 'Hotovo' }] } },
    set_rule_enabled: { which: { map_id: 'Byt', rule_id: 'Hlásit' }, same: { enabled: true }, other: { enabled: false } },
    save_client: { which: { client: 'Karel Novák' }, says: ['client_id'], // its id is added when the card is drawn
     
      same: { name: 'Karel Novák', address: 'Krátká 2\n602 00 Brno', ico: '12345678', dic: 'CZ12345678', email: 'karel@example.com', currency: 'CZK', note: TEXT },
      other: { name: 'Karel Nový', address: 'Dlouhá 1', ico: '87654321', dic: '', email: 'jiny@example.com', currency: 'EUR', note: 'řádek A' } },
    update_member: { which: { member: 'jana@example.com' }, same: { role: 'manager', is_ai_manager: true, is_org_manager: true, deputy: 'eva@example.com' }, other: { role: 'user', is_ai_manager: false, is_org_manager: false, deputy: '' } },
    update_organization: { which: {}, same: { name: 'Stavby Petr', purpose: 'team' }, other: { name: 'Stavby Petr a syn', purpose: 'family' } },
    update_org_position: { which: { position: 'Vedoucí' }, same: { holder: 'jana@example.com', deputy: 'eva@example.com', position_kind: 'function', title: 'Vedoucí' }, other: { holder: '', deputy: '', position_kind: 'position', title: 'Vedoucí stavby' } },
  };
  for (const [name, t] of Object.entries(TABLE)) {
    const known = Object.keys(t.which).concat(t.says || [], Object.keys(t.same), Object.keys(t.other));
    const unknown = Object.keys(((TOOLS.find((x) => x.name === name) || {}).parameters || {}).properties || {}).filter((k) => !known.includes(k));
    let r = await turn(call(name, Object.assign({}, t.which, t.same)));
    const wrong = [];
    if (unknown.length) wrong.push(`does ${unknown.join(', ')} change something?`);
    if (r.cards.length || !/already (is exactly like|says exactly) this/.test(r.told)) wrong.push(`everything the same → ${(r.cards[0] || {}).popis || r.told.slice(0, 200)}`);
    for (const k of Object.keys(t.other)) {
      r = await turn(call(name, Object.assign({}, t.which, t.same, { [k]: t.other[k] })));
      const waits = Object.keys((r.pending[0] || {}).args || {}).filter((x) => !(x in t.which) && !(t.says || []).includes(x)).sort().join();
      const group = (t.together || []).find((g) => g.includes(k)) || [k];
      const want = Object.keys(Object.assign({}, t.same, { [k]: t.other[k] })).filter((x) => group.includes(x)).sort().join();
      if (r.cards.length !== 1 || waits !== want) wrong.push(`another ${k}: ${r.cards.length ? `waits ${waits}, not ${want}` : `no card (${r.told.slice(0, 160)})`}`);
    }
    expect(!wrong.length, `${name}: all of it the same → no card, one thing different → only that (${wrong.join(' · ') || `${Object.keys(t.other).length} arguments`})`);
  }
  {
    // hosted instances only; the comparison itself does not care
    const known = ['company', 'ico', 'dic', 'street', 'city', 'zip', 'email'];
    const more = Object.keys(((TOOLS.find((x) => x.name === 'set_billing') || {}).parameters || {}).properties || {}).filter((k) => !known.includes(k));
    expect(!more.length, `set_billing has no argument its comparison does not know (${more.join()})`);
  }

  console.log('== what a colleague has added meanwhile stays ==');
  {
    const added = `${TEXT}\nDŮLEŽITÉ od kolegyně`;
    const cases = [
      ['a task', 'update_node', { map_id: 'Byt', node_id: 'Kuchyň', title: 'Kuchyň a spíž', description: TEXT }, () => setStep(flat.id, 'k', { description: added }), async () => { const d = await stepOf(flat.id, 'k'); return [d.title, d.description]; }],
      ['an idea', 'update_idea', { idea: 'Terasa', title: 'Terasa s pergolou', description: TEXT }, () => api('PATCH', `/api/collections/buffer_nodes/records/${idea.id}`, { description: added }), async () => { const x = await rec('buffer_nodes', idea.id); return [x.title, x.description]; }],
      ['a document', 'update_document', { document: 'Nabídka', title: 'Nabídka oken a dveří', text: TEXT }, () => api('POST', '/api/kb/chat/dokument', { id: doc.id, text: added }), async () => { const x = await docNow(); return [x.title, x.text]; }],
      ['an event', 'update_event', { event_id: 'Kolaudace', title: 'Kolaudace bytu', note: TEXT, place: 'U nás' }, () => api('POST', '/api/kb/events/save', Object.assign({}, meeting, { note: added, place: 'U sousedů' })), async () => { const x = await rec('events', meeting.id); return [x.title, `${x.note}`, x.place]; }],
      ['a client', 'save_client', { client: 'Karel Novák', name: 'Karel Novák ml.', note: TEXT }, () => api('PATCH', `/api/collections/clients/records/${client.id}`, { note: added }), async () => { const x = await rec('clients', client.id); return [x.name, x.note]; }],
    ];
    for (const [what, tool, args, change, read] of cases) {
      const r = await turn(call(tool, args));
      const c = await change(); const k = await yes(r); const now = await read();
      expect(r.cards.length === 1 && !(c && c.status >= 300) && k.stav === 'hotovo' && now[0] === (args.title || args.name) && now[1] === added && (now[2] === undefined || now[2] === 'U sousedů'), `${what}: renamed, the line of a colleague is there (${k.stav || r.told.slice(0, 160)} ${k.stav === 'chyba' ? k.vysledek : ''} ${JSON.stringify(now)})`);
      expect(!/popis|poznámk|řádek|text/i.test(String((r.cards[0] || {}).popis)), `and the card spoke of the name only (${(r.cards[0] || {}).popis})`);
    }
  }

  console.log('== two cards of one reply about the same thing ==');
  {
    const now = (await docNow()).text;
    let r = await turn({ calls: [{ name: 'update_document', args: { document: doc.id, text: 'Podpis: Petr', append: true } }, { name: 'update_document', args: { document: doc.id, title: 'Nabídka s podpisem', text: now } }] });
    let k = await say(r, [0, 1]); const d = await docNow();
    expect(k.length === 2 && k.every((x) => x.stav === 'hotovo') && d.text === `${now}\n\nPodpis: Petr` && d.title === 'Nabídka s podpisem', `the end is added and the name changed, neither wipes out the other (${k.map((x) => x.stav).join()} ${JSON.stringify([d.title, d.text])})`);
    await confirm('set_rule_enabled', { map_id: 'Byt', rule_id: 'Hlásit', enabled: false });
    const change = { name: 'update_rule', args: { map_id: 'Byt', rule_id: 'Hlásit', name: 'Hlásit', node_id: 'Kuchyň', trigger: T1, conditions: [], actions: [{ type: 'notify', to: 'eva@example.com', message: 'Hotovo' }] } };
    const on = { name: 'set_rule_enabled', args: { map_id: 'Byt', rule_id: 'Hlásit', enabled: true } };
    r = await turn({ calls: [change, on] }); k = await say(r, [0, 1]); let [rule] = await rules();
    expect(k.length === 2 && k.every((x) => x.stav === 'hotovo') && rule.enabled === true && rule.actions[0].to === 'eva@example.com', `"change the rule" and "switch it on" confirmed together (${k.map((x) => `${x.stav} ${x.stav === 'chyba' ? x.vysledek : ''}`).join()} ${JSON.stringify([rule.enabled, rule.actions])})`);
    await confirm('set_rule_enabled', { map_id: 'Byt', rule_id: 'Hlásit', enabled: false });
    change.args.actions = [{ type: 'notify', to: 'jana@example.com', message: 'Hotovo' }];
    r = await turn({ calls: [change, on] }); await say(r, 0); k = await say(r, 1); [rule] = await rules();
    expect(k.length === 2 && k.every((x) => x.stav === 'hotovo') && rule.enabled === true && rule.actions[0].to === 'jana@example.com', `and one after the other (${k.map((x) => `${x.stav} ${x.stav === 'chyba' ? x.vysledek : ''}`).join()} ${JSON.stringify([rule.enabled, rule.actions])})`);
  }

  console.log('== a rule that has changed since the card ==');
  {
    const saveRule = async (more) => { const [r] = await rules(); await must('rule', api('POST', '/api/kb/rules/save', Object.assign({ map: flat.id }, r, more))); };
    const swap = { type: 'set_owner', target: 'o', owner: 'eva@example.com' };
    const change = { map_id: 'Byt', rule_id: 'Hlásit', name: 'Hlásit konec', node_id: 'Kuchyň', trigger: T1, actions: NOTE };
    let r = await turn(call('update_rule', change)); await saveRule({ actions: [swap] });
    let k = await yes(r); let [rule] = await rules();
    expect(r.cards.length === 1 && refused(k) && rule.name === 'Hlásit' && rule.actions[0].type === 'set_owner', `a rewrite: refused, the rule of the colleague stays (${k.stav} "${k.vysledek}" ${JSON.stringify([rule.name, rule.actions])})`);
    const told = String((((calls[calls.length - 1] || {}).messages || []).filter((m) => m.role === 'tool').pop() || {}).content || '');
    expect(/changed by somebody/.test(told) && /Nothing was done/.test(told), `and the assistant knows why (${told.slice(0, 200)})`);

    await saveRule({ enabled: false, actions: NOTE });
    r = await turn(call('set_rule_enabled', { map_id: 'Byt', rule_id: 'Hlásit', enabled: true })); await saveRule({ enabled: false, actions: [swap] });
    k = await yes(r); [rule] = await rules();
    expect(r.cards.length === 1 && refused(k) && rule.enabled === false, `switching on something else than the card described: refused (${k.stav} "${k.vysledek}" ${rule.enabled})`);
    await saveRule({ enabled: true, actions: NOTE });
    r = await turn(call('set_rule_enabled', { map_id: 'Byt', rule_id: 'Hlásit', enabled: false })); await saveRule({ enabled: true, actions: [swap] });
    k = await yes(r); [rule] = await rules();
    expect(k.stav === 'hotovo' && rule.enabled === false, `switching off is fine whatever it does now (${k.stav} ${rule.enabled})`);

    const [tpl] = await templates();
    r = await turn(call('save_rule_template', { template_id: 'Vzor', name: 'Vzor 3', trigger: T1, actions: NOTE }));
    await must('template', api('POST', '/api/kb/rule-templates/save', Object.assign({}, tpl, { actions: [{ type: 'notify', to: 'map_owner', message: 'Od kolegyně' }] })));
    k = await yes(r); const [after] = await templates();
    expect(r.cards.length === 1 && refused(k) && after.name === 'Vzor' && after.actions[0].message === 'Od kolegyně', `a template as well (${k.stav} "${k.vysledek}" ${JSON.stringify([after.name, after.actions])})`);
  }

  console.log('== the assistant reads the whole rule, so it changes only what it is asked to (24 Dec 2026) ==');
  {
    // update_rule takes the full shape, but the list said only "do notify": the model asked the user whom it goes to, or made it up
    const shop = await project('Dílna', [step('p', 'Příprava'), step('v', 'Výroba')]);
    const save = (more) => must('rule', api('POST', '/api/kb/rules/save', Object.assign({ map: shop.id, conditions: [], enabled: true }, more)));
    await save({ name: 'Hlídat', node_id: 'p', trigger: T1, conditions: [{ field: 'owner', op: 'ne', value: 'eva@example.com' }], actions: [{ type: 'notify', to: 'jana@example.com', message: 'Příprava je hotová' }, { type: 'set_deadline', target: 'v', relative_days: 7 }] });
    await save({ name: 'Ráno', enabled: false, trigger: { type: 'schedule', freq: 'weekly', weekday: 1, hour: 8 }, actions: [{ type: 'notify', to: 'map_owner', message: 'Co je nového?' }] });
    const stored = async (name) => ((await api('GET', `/api/kb/rules?map=${shop.id}`)).json.rules || []).find((x) => x.name === name);
    const line = (text, name) => text.split('\n').find((x) => x.startsWith(`• ${name} `)) || '';
    const shapeOf = (text, id) => { const m = text.split('\n').find((x) => x.startsWith(`${id}: {`)); return m ? JSON.parse(m.slice(id.length + 2)) : null; };
    let r = await turn(call('list_rules', { map_id: 'Dílna' }));
    expect(/Jana \(jana@example\.com\) gets a notification/.test(line(r.told, 'Hlídat')) && /"Příprava"/.test(line(r.told, 'Hlídat')) && /"Výroba"/.test(line(r.told, 'Hlídat')), `whom it goes to and which tasks, by their names (${line(r.told, 'Hlídat') || r.told.slice(0, 200)})`);
    expect(/the project owner gets a notification/.test(line(r.told, 'Ráno')) && /Every Monday at 8:00/i.test(line(r.told, 'Ráno')) && /DISABLED/.test(line(r.told, 'Ráno')), `also of a rule that is off (${line(r.told, 'Ráno')})`);
    const before = await stored('Hlídat'); const shape = shapeOf(r.told, before.id);
    expect(!!shape && JSON.stringify([shape.node_id, shape.trigger, shape.conditions, shape.actions]) === JSON.stringify([before.node_id, before.trigger, before.conditions, before.actions]), `the shape is there word for word (${JSON.stringify(shape)})`);
    // what a model does with it: another message, the rest as it was
    if (shape) {
      shape.actions[0].message = 'Hotovo, můžete začít';
      r = await turn(call('update_rule', Object.assign({ map_id: 'Dílna', rule_id: before.id, name: 'Hlídat' }, shape)));
      const k = await yes(r); const after = await stored('Hlídat');
      expect(k.stav === 'hotovo' && after.actions[0].message === 'Hotovo, můžete začít' && after.actions[0].to === 'jana@example.com' && JSON.stringify([after.node_id, after.trigger, after.conditions, after.actions[1]]) === JSON.stringify([before.node_id, before.trigger, before.conditions, before.actions[1]]), `only the message is different then (${k.stav} ${JSON.stringify(after.actions)})`);
    } else expect(false, 'only the message is different then');
    // An older answer of a tool is shortened for the model. The second change in one conversation, "send it to Eva instead", then
    // also emptied the text of the notification or made another one up (runs with the real model, 24 Dec 2026)
    const morning = await stored('Ráno');
    const toEva = call('update_rule', { map_id: 'Dílna', rule_id: 'Ráno', name: 'Ráno', trigger: morning.trigger, actions: [{ type: 'notify', to: 'eva@example.com', message: 'Přehled projektu' }] });
    const first = /^Error: read it with list_rules first/m;
    r = await turn(toEva, '', { unread: true });
    expect(!r.cards.length && first.test(r.told), `a rule nobody has read: no card, it has to be read (${(r.cards[0] || {}).popis || r.told.slice(0, 200)})`);
    r = await turn([call('list_rules', { map_id: 'Dílna' })], '', { unread: true });
    r = await turn([toEva, call('list_rules', { map_id: 'Dílna' }), call('update_rule', { map_id: 'Dílna', rule_id: morning.id, name: 'Ráno', trigger: morning.trigger, actions: [Object.assign({}, morning.actions[0], { to: 'eva@example.com' })] })], '', { unread: true, chat_id: r.chat.id });
    expect(r.cards.length === 1 && first.test(r.told), `read in an earlier message of the conversation: once more, then the card (${r.cards.length} cards)`);
    await yes(r); const later = await stored('Ráno');
    expect(later.actions[0].to === 'eva@example.com' && later.actions[0].message === 'Co je nového?', `and the text has stayed (${JSON.stringify(later.actions)})`);
    r = await turn([call('list_rules', { map_id: 'Byt' }), toEva], '', { unread: true });
    expect(!r.cards.length && first.test(r.told), `the rules of another project do not count (${(r.cards[0] || {}).popis || 'no card'})`);
    // long rules: every sentence, and the shapes that fit
    const items = Array.from({ length: 12 }, (_, i) => ({ title: `Krok ${i + 1}`, description: 'x'.repeat(450) }));
    for (const name of ['Velké 1', 'Velké 2']) await save({ name, trigger: T1, actions: [{ type: 'create_subnodes', parent: 'v', items }] });
    r = await turn(call('list_rules', { map_id: 'Dílna' }));
    const big = [await stored('Velké 1'), await stored('Velké 2')];
    expect(['Hlídat', 'Ráno', 'Velké 1', 'Velké 2'].every((n) => line(r.told, n)) && !!shapeOf(r.told, big[0].id) && !shapeOf(r.told, big[1].id) && /too long to show: Velké 2/.test(r.told), `long ones: all the sentences, the shape that does not fit is said to be missing (${r.told.length} characters, …${r.told.slice(-90)})`);
    r = await turn(call('list_rule_templates', {}));
    const [tpl] = await templates();
    expect(/ gets a notification/.test(line(r.told, tpl.name)) && JSON.stringify((shapeOf(r.told, tpl.id) || {}).actions) === JSON.stringify(tpl.actions), `a template the same way (${line(r.told, tpl.name) || r.told.slice(0, 200)})`);
    r = await turn(call('save_rule_template', { template_id: tpl.name, name: tpl.name, trigger: tpl.trigger, actions: [{ type: 'notify', to: 'map_owner', message: 'Přehled' }] }), '', { unread: true });
    expect(!r.cards.length && /^Error: read it with list_rule_templates first/m.test(r.told), `…and it has to be read before a change too (${(r.cards[0] || {}).popis || r.told.slice(0, 200)})`);
  }

  console.log('== who gets in when a rule is switched on ==');
  {
    const closed = await project('Soukromé', [step('a', 'Krok'), step('b', 'Jiný krok')]);
    await must('rule', api('POST', '/api/kb/rules/save', { map: closed.id, name: 'Předat dál', trigger: T1, conditions: [], actions: [{ type: 'set_owner', target: 'b', owner: 'eva@example.com' }], enabled: false }));
    const r = await turn(call('set_rule_enabled', { map_id: 'Soukromé', rule_id: 'Předat dál', enabled: true }));
    expect(/^Zapnout pravidlo „Předat dál“/.test((r.cards[0] || {}).popis) && /Eva \(eva@example\.com\) tím dostane přístup k projektu/.test(`${r.cards[0].popis} ${r.cards[0].detail}`), `the card says it, like when the rule is made (${(r.cards[0] || {}).popis} | ${(r.cards[0] || {}).detail})`);
    const off = await turn(call('set_rule_enabled', { map_id: 'Byt', rule_id: 'Hlásit', enabled: true }));
    expect(off.cards.length === 1 && !/přístup/.test(`${off.cards[0].popis} ${off.cards[0].detail}`), `a project the team can open anyway: nothing (${(off.cards[0] || {}).popis})`);
  }

  console.log('== an absence that has changed since the card ==');
  {
    const J = await inst.login('jana@example.com');
    const cal = (await must('calendar', api('POST', '/api/kb/calendars/save', { name: 'Dovolené', kind: 'absence', needs_approval: true }))).calendar;
    const ask = async (title, from) => (await must('absence', api('POST', '/api/kb/events/save', { title, day: day(from), end_day: day(from + 2), calendar: cal.id }, J))).event;
    const one = await ask('Hory', 30); const two = await ask('Moře', 50); const three = await ask('Lázně', 70);
    const decide = (event_id) => turn(call('decide_absence', { event_id, decision: 'approved' }));
    let r = await decide(one.id);
    expect(/Schválit nepřítomnost: Jana \(jana@example\.com\)/.test((r.cards[0] || {}).popis), `the card says whose it is, with the address (${(r.cards[0] || {}).popis || r.told.slice(0, 200)})`);
    await must('other days', api('POST', '/api/kb/events/save', Object.assign({}, one, { end_day: day(60) }), J));
    let k = await yes(r); let now = await rec('events', one.id);
    expect(refused(k) && now.status !== 'approved', `three days on the card, a month now → not approved (${k.stav} "${k.vysledek}" ${now.status})`);
    r = await decide(two.id); await must('decided', api('POST', '/api/kb/events/decide', { id: two.id, decision: 'rejected' }));
    k = await yes(r); now = await rec('events', two.id);
    expect(refused(k) && now.status === 'rejected', `somebody else has decided it → stays so (${k.stav} "${k.vysledek}" ${now.status})`);
    r = await decide(three.id); k = await yes(r); now = await rec('events', three.id);
    expect(k.stav === 'hotovo' && now.status === 'approved', `nothing has changed → approved (${k.stav} ${now.status})`);
  }

  console.log('== more would go than the card said ==');
  {
    const m = await project('Sklep', [step('a', 'Regály'), step('a1', 'Koupit'), step('a2', 'Sestavit'), step('b', 'Světla'), step('b1', 'Žárovky'), step('b2', 'Kabely'), step('c', 'Podlaha')], [['root', 'a'], ['root', 'b'], ['root', 'c'], ['a', 'a1'], ['a1', 'a2'], ['b', 'b1'], ['b', 'b2']]);
    const del = (node_id) => turn(call('delete_node', { map_id: 'Sklep', node_id }));
    const there = async (id) => (await rec('goalmaps', m.id)).nodes.some((n) => n.id === id);
    let r = await del('Regály');
    expect((r.cards[0] || {}).popis === 'Smazat úkol „Regály“ i s 2 podúkoly z projektu „Sklep“ — nejde vrátit', `how many subtasks go too, also those deeper (${(r.cards[0] || {}).popis})`);
    await edit(m.id, (g) => ({ nodes: g.nodes.concat(step('a3', 'Faktury za deset let')), edges: g.edges.concat({ id: 'x3', source: 'a2', target: 'a3' }) }));
    let k = await yes(r);
    expect(refused(k) && await there('a') && await there('a3'), `one more has come → nothing is deleted (${k.stav} "${k.vysledek}")`);
    r = await del('Světla'); await edit(m.id, (g) => ({ nodes: g.nodes.filter((n) => n.id !== 'b2'), edges: g.edges.filter((e) => e.target !== 'b2') }));
    k = await yes(r);
    expect(k.stav === 'hotovo' && !(await there('b')) && !(await there('b1')), `one less → it goes ahead (${k.stav} ${k.stav === 'chyba' ? k.vysledek : ''})`);
    r = await del('Podlaha');
    expect(/^Smazat úkol „Podlaha“ i s podúkoly/.test((r.cards[0] || {}).popis), `none yet: no number (${(r.cards[0] || {}).popis})`);
    await say(r, 0, false);

    const cal = (await must('calendar', api('POST', '/api/kb/calendars/save', { name: 'Zrušit', kind: 'shared' }))).calendar;
    const event = (title) => must('event', api('POST', '/api/kb/events/save', { title, day: day(15), calendar: cal.id }));
    await event('První'); r = await turn(call('delete_calendar', { calendar: 'Zrušit' })); await event('Druhá');
    k = await yes(r);
    const stays = (await list('events')).filter((e) => e.calendar === cal.id).length;
    expect(r.cards.length === 1 && refused(k) && stays === 2, `a calendar with one more event than the card said (${(r.cards[0] || {}).popis} → ${k.stav} "${k.vysledek}", ${stays} events)`);
    r = await turn(call('delete_calendar', { calendar: 'Zrušit' })); k = await yes(r);
    expect(k.stav === 'hotovo', `the new card has the right number (${(r.cards[0] || {}).popis} → ${k.stav})`);
  }

  console.log('== the whole text of what is deleted, the lines of a note ==');
  {
    const texts = [1, 2, 3].map((i) => `Popis číslo ${i}: ${'slovo '.repeat(120)}konec-${i}`);
    for (const [i, description] of texts.entries()) await must('idea', api('POST', '/api/collections/buffer_nodes/records', { title: `Sen ${i + 1}`, description, owner: users['admin@example.com'] }));
    let r = await turn(call('delete_ideas', { idea_ids: ['Sen 1', 'Sen 2', 'Sen 3'] }));
    const shown = JSON.stringify((r.cards[0] || {}).strom || []) + String((r.cards[0] || {}).detail || '');
    expect(r.cards.length === 1 && [1, 2, 3].every((i) => shown.includes(`konec-${i}`)), `the texts of the ideas that disappear are on the card to the last word (${shown.length} characters)`);
    await say(r, 0, false);
    // a conversation has room for one longest document, not for every text of a full idea buffer
    const long = [4, 5, 6, 7, 8];
    for (const i of long) await must('idea', api('POST', '/api/collections/buffer_nodes/records', { title: `Sen ${i}`, description: `${'slovo '.repeat(810)}konec-${i}`, owner: users['admin@example.com'] }));
    r = await turn(call('delete_ideas', { idea_ids: long.map((i) => `Sen ${i}`) }));
    const rows = (r.cards[0] || {}).strom || []; const all = JSON.stringify(rows);
    expect(rows.length === 5 && long.map((i) => all.includes(`konec-${i}`)).join() === 'true,true,true,true,false' && all.length < 21000, `texts too long together: whole as long as they fit, the rest shortened (${long.map((i) => all.includes(`konec-${i}`))}, ${all.length} characters)`);
    await say(r, 0, false);
    const note = (await rec('clients', client.id)).note;
    r = await turn(call('save_client', { client: client.id, note: `${note}\nPlatí předem` })); const c = (r.cards[0] || {}).changes || {};
    expect((c.added || []).join() === 'Platí předem' && !(c.removed || []).length, `the note of a client: the line that comes (${JSON.stringify(c)} ${(r.cards[0] || {}).popis || r.told.slice(0, 160)})`);
    await must('note', api('PATCH', `/api/collections/clients/records/${client.id}`, { note: `${note}\nOd kolegyně` }));
    const k = await yes(r);
    expect(k.stav === 'chyba' && /Text se od té doby změnil/.test(k.vysledek) && (await rec('clients', client.id)).note === `${note}\nOd kolegyně`, `and a note somebody has changed meanwhile is not overwritten (${k.stav} "${k.vysledek}")`);
  }
}, { nazev: 'AI-CARD-ONLY-CHANGES' });
