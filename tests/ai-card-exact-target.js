// A confirmation card of the assistant changes exactly the thing it showed (code analysis 6, S4-05, 22 Dec 2026).
//
// The card used to remember only the NAME ("Delete the project Web"). When the project was gone by the time the user
// pressed Yes, the name was looked up again, fell back to a partial match and "Web pro Novákovi" was deleted instead.
// Since then the card carries the exact id of everything it points at (project, step, event, rule, calendar, template,
// idea, document); when the thing is gone, nothing happens, the card says so and the model is told.
//
// Covered: deleted meanwhile (nothing similar is touched), renamed meanwhile (the original is changed, not the newcomer
// with its old name), a step proposed on an earlier card of the same reply ("Do all" still works), a card waiting from
// before the change (no ids — runs as it used to).
//
// Against a FAKE ollama (a queue of answers) — no real model.
// Run: KB_TEST_IMAGE=<image> node product/tests/ai-card-exact-target.js
const H = require('./_harness');
const { expect } = H;

const queue = [];
const calls = [];
const tool = (name, args) => ({ tool_calls: [{ function: { name, arguments: args } }] });
const text = (s) => ({ content: s });
const mockHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
  if (!req.url.startsWith('/api/chat')) { res.statusCode = 404; res.end('{}'); return; }
  const b = JSON.parse(body);
  calls.push(b);
  // a tool whose group is not open yet: the app opens the group and asks the model again → the same answer once more
  const next = queue[0];
  const offered = (b.tools || []).map((x) => x.function.name);
  const waits = next && next.tool_calls && next.tool_calls.some((c) => !offered.includes(c.function.name));
  const o = (waits ? next : queue.shift()) || text('(empty queue)');
  const message = { role: 'assistant', content: o.content || '' };
  if (o.tool_calls) message.tool_calls = o.tool_calls;
  res.end(JSON.stringify({ message, prompt_eval_count: 11, eval_count: 2, done: true, done_reason: 'stop' }));
};
const toolResults = (v) => v.messages.filter((m) => m.role === 'tool').map((m) => String(m.content));
const day = (shift) => { const d = new Date(Date.now() + shift * 86400000); return d.toISOString().slice(0, 10); };

H.beh(async () => {
  const mock = await H.httpMock(mockHandler);
  const inst = await H.startInstance({ slug: 'ai-card-exact-target', addHostGateway: true, env: {
    KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0, KB_AI_MAX_PER_HOUR: 600,
  } });
  const ST = await inst.superuser();
  await inst.register('admin@example.com', { name: 'Petr' });
  const A = await inst.login('admin@example.com');
  const me = JSON.parse(Buffer.from(A.split('.')[1], 'base64url').toString()).id;

  const api = (method, path, body) => inst.api(method, path, { token: A, body });
  const maps = '/api/collections/goalmaps/records';
  // steps: { id: title } or { id: [title, parent] }
  const makeMap = async (title, steps) => {
    const list = Object.entries(steps || {}).map(([id, v]) => ({ id, title: [].concat(v)[0], parent: [].concat(v)[1] || 'root' }));
    const r = await api('POST', maps, { title,
      nodes: [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: title, title, status: 'todo' } }]
        .concat(list.map((s, i) => ({ id: s.id, type: 'goalNode', position: { x: i * 280, y: 200 }, data: { title: s.title, status: 'todo' } }))),
      edges: list.map((s) => ({ id: 'e-' + s.id, source: s.parent, target: s.id })) });
    if (r.status !== 200) throw new Error(`map ${title}: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
    return r.json;
  };
  const readMap = async (id) => { const r = await api('GET', `${maps}/${id}`); return r.status === 200 ? r.json : null; };
  const step = (m, id) => ((m && m.nodes) || []).find((n) => n.id === id) || null;
  const removeStep = async (mapId, id) => { const m = await readMap(mapId); const r = await api('PATCH', `${maps}/${mapId}`, { base_updated: m.updated, nodes: m.nodes.filter((n) => n.id !== id), edges: m.edges.filter((e) => e.source !== id && e.target !== id) }); if (r.status !== 200) throw new Error('removeStep ' + r.status); };
  const setStep = async (mapId, id, data) => { const m = await readMap(mapId); const r = await api('PATCH', `${maps}/${mapId}`, { base_updated: m.updated, edges: m.edges, nodes: m.nodes.map((n) => (n.id === id ? Object.assign({}, n, { data: Object.assign({}, n.data, data) }) : n)) }); if (r.status !== 200) throw new Error('setStep ' + r.status); };

  // the model proposes → a card (or null and what the model was told instead)
  const propose = async (call, message) => {
    queue.length = 0; queue.push(...H.readRules(call), text('…'));
    const r = await api('POST', '/api/kb/chat', { message: message || 'Udělej to prosím' });
    const chat = (r.json || {}).chat || { messages: [] };
    const cards = chat.messages.flatMap((m) => m.karty || []).filter((k) => k.type === 'akce');
    if (!cards.length) console.log(`     (no card: ${r.status} ${JSON.stringify(calls.length ? toolResults(calls[calls.length - 1]) : r.json).slice(0, 400)})`);
    return { chat, cards, card: cards[cards.length - 1] || null };
  };
  // the user presses Yes → the card after it and what the model was told
  const confirm = async (p, ids) => {
    queue.length = 0; queue.push(text('Dobře.'));
    const from = calls.length;
    const body = ids ? { chat_id: p.chat.id, action_ids: ids, ok: true } : { chat_id: p.chat.id, action_id: p.card.id, ok: true };
    const r = await api('POST', '/api/kb/chat/potvrdit', body);
    const cards = (((r.json || {}).chat || {}).messages || []).flatMap((m) => m.karty || []).filter((k) => k.type === 'akce');
    const told = calls.length > from ? toolResults(calls[calls.length - 1]).pop() : '';
    return { status: r.status, cards, card: p.card ? cards.find((k) => k.id === p.card.id) || {} : {}, told: String(told || '') };
  };
  // the card ended without doing anything: failed state, a human sentence for the user, a plain error for the model
  const nothingDone = (r, what, noun) => {
    expect(r.status === 200 && r.card.stav === 'chyba', `${what}: the card did nothing (${r.status} ${r.card.stav})`);
    expect(noun.test(r.card.vysledek || '') && /už neexistuje/.test(r.card.vysledek || '') && !/Error|[a-z]+_id/.test(r.card.vysledek || ''), `${what}: the card says in plain Czech that it is gone ("${String(r.card.vysledek || '').slice(0, 140)}")`);
    expect(/^Error/.test(r.told) && /no longer/.test(r.told), `${what}: the assistant was told, so it can say it ("${r.told.slice(0, 120)}")`);
  };

  console.log('== project: deleted between the card and Yes ==');
  {
    const web = await makeMap('Web');
    const webN = await makeMap('Web pro Novákovi', { x1: 'Důležitá práce' });
    let p = await propose(tool('delete_project', { map_id: 'Web' }), 'Smaž projekt Web');
    expect(!!p.card && /„Web“/.test(p.card.popis), `card: ${p.card && p.card.popis}`);
    await api('DELETE', `${maps}/${web.id}`);
    let r = await confirm(p);
    expect(!!(await readMap(webN.id)), 'delete_project: the similarly named project "Web pro Novákovi" is still there');
    nothingDone(r, 'delete_project', /^Projekt/);

    const shop = await makeMap('Obchod');
    const shopBrno = await makeMap('Obchod Brno', { s1: 'Regály' });
    p = await propose(tool('rename_project', { map_id: 'Obchod', title: 'Starý obchod' }), 'Přejmenuj projekt Obchod na Starý obchod');
    await api('DELETE', `${maps}/${shop.id}`);
    r = await confirm(p);
    expect((await readMap(shopBrno.id)).title === 'Obchod Brno', 'rename_project: "Obchod Brno" keeps its name');
    nothingDone(r, 'rename_project', /^Projekt/);

    const gar = await makeMap('Garáž', { g1: 'Vrata' });
    const gar2 = await makeMap('Garáž u chaty', { g2: 'Vrata' });
    p = await propose(tool('add_nodes', { map_id: 'Garáž', parent_id: 'Vrata', items: [{ title: 'Objednat vrata' }] }), 'Přidej pod Vrata krok Objednat vrata');
    await api('DELETE', `${maps}/${gar.id}`);
    r = await confirm(p);
    expect((await readMap(gar2.id)).nodes.length === 2, 'add_nodes: no step was added to "Garáž u chaty"');
    nothingDone(r, 'add_nodes', /^Projekt/);
  }

  console.log('== step: deleted between the card and Yes ==');
  const site = await makeMap('Stavba', {
    dep: 'Zaplatit zálohu', depE: 'Zaplatit zálohu elektrikáři', paint: 'Vymalovat', paintC: 'Vymalovat strop',
    done: 'Předat', doneK: 'Předat klíče', floor: 'Podlaha', floorB: 'Podlaha v koupelně', tiles: 'Obklady',
    win: 'Okna', winR: 'Okna do ložnice', roof: 'Střecha', roofG: 'Střecha garáže', lamp: 'Světla' });
  {
    let p = await propose(tool('delete_node', { map_id: 'Stavba', node_id: 'Zaplatit zálohu' }), 'Smaž úkol Zaplatit zálohu');
    expect(!!p.card, `card: ${p.card && p.card.popis}`);
    await removeStep(site.id, 'dep');
    let r = await confirm(p);
    expect(!!step(await readMap(site.id), 'depE'), 'delete_node: "Zaplatit zálohu elektrikáři" is still there');
    nothingDone(r, 'delete_node', /^Úkol/);

    p = await propose(tool('update_node', { map_id: 'Stavba', node_id: 'Vymalovat', status: 'done', description: 'bílou' }), 'Označ Vymalovat jako hotové');
    await removeStep(site.id, 'paint');
    r = await confirm(p);
    const strop = step(await readMap(site.id), 'paintC').data;
    expect(strop.status === 'todo' && !strop.description, 'update_node: "Vymalovat strop" was not ticked off');
    nothingDone(r, 'update_node', /^Úkol/);

    p = await propose(tool('move_node', { map_id: 'Stavba', node_id: 'Obklady', parent_id: 'Podlaha' }), 'Přesuň Obklady pod Podlaha');
    await removeStep(site.id, 'floor');
    r = await confirm(p);
    expect((await readMap(site.id)).edges.find((e) => e.target === 'tiles').source === 'root', 'move_node: "Obklady" did not move under "Podlaha v koupelně"');
    nothingDone(r, 'move_node', /^Úkol/);

    // icons for several steps: the missing one is left out, the similar one keeps its icon, the rest is done
    p = await propose(tool('set_node_icons', { map_id: 'Stavba', items: [{ node_id: 'Okna', icon: '🪟' }, { node_id: 'Obklady', icon: '🧱' }] }), 'Dej krokům ikony');
    expect(!!p.card, `card: ${p.card && p.card.popis}`);
    await removeStep(site.id, 'win');
    r = await confirm(p);
    const m = await readMap(site.id);
    expect(r.card.stav === 'hotovo' && step(m, 'tiles').data.icon === '🧱' && !step(m, 'winR').data.icon, `set_node_icons: "Obklady" has its icon, "Okna do ložnice" was left alone (${r.card.stav} ${JSON.stringify([step(m, 'tiles').data.icon, step(m, 'winR').data.icon])})`);
  }

  console.log('== event: deleted between the card and Yes ==');
  const ev = async (title, extra) => { const r = await api('POST', '/api/kb/events/save', Object.assign({ title, day: day(5), time: '10:00' }, extra || {})); if (r.status !== 200) throw new Error('event ' + JSON.stringify(r.json)); return r.json.event; };
  const evRead = async (id) => { const r = await api('GET', `/api/collections/events/records/${id}`); return r.status === 200 ? r.json : null; };
  {
    let gone = await ev('Porada'); let other = await ev('Porada s klientem', { time: '14:00' });
    let p = await propose(tool('delete_event', { event_id: 'Porada' }), 'Smaž z kalendáře událost Porada');
    expect(!!p.card, `card: ${p.card && p.card.popis}`);
    await api('POST', '/api/kb/events/delete', { id: gone.id });
    let r = await confirm(p);
    expect(!!(await evRead(other.id)), 'delete_event: "Porada s klientem" is still in the calendar');
    nothingDone(r, 'delete_event', /^Událost/);

    gone = await ev('Zubař', { time: '08:00' }); other = await ev('Zubař s dětmi', { time: '16:00' });
    p = await propose(tool('update_event', { event_id: 'Zubař', time: '09:30' }), 'Posuň událost Zubař na 9:30');
    await api('POST', '/api/kb/events/delete', { id: gone.id });
    r = await confirm(p);
    expect((await evRead(other.id)).time === '16:00', 'update_event: "Zubař s dětmi" keeps its time');
    nothingDone(r, 'update_event', /^Událost/);
  }

  console.log('== rule: deleted between the card and Yes ==');
  const TRIG = { type: 'node_status_changed', status: 'done' };
  const NOTE = [{ type: 'notify', to: 'map_owner', message: 'Hotovo' }];
  const rule = async (name, extra) => { const r = await api('POST', '/api/kb/rules/save', Object.assign({ map: site.id, name, trigger: TRIG, actions: NOTE }, extra || {})); if (r.status !== 200) throw new Error('rule ' + JSON.stringify(r.json)); return r.json.rule; };
  const rules = async () => (await api('GET', `/api/kb/rules?map=${site.id}`)).json.rules || [];
  const dropRule = async (id) => { const r = await api('POST', '/api/kb/rules/delete', { id }); if (r.status !== 200) throw new Error('rules/delete ' + r.status); };
  {
    let gone = await rule('Úklid'); let other = await rule('Úklid starých úkolů');
    let p = await propose(tool('delete_rule', { map_id: 'Stavba', rule_id: 'Úklid' }), 'Smaž pravidlo Úklid');
    expect(!!p.card, `card: ${p.card && p.card.popis}`);
    await dropRule(gone.id);
    let r = await confirm(p);
    expect((await rules()).some((x) => x.id === other.id), 'delete_rule: "Úklid starých úkolů" is still there');
    nothingDone(r, 'delete_rule', /^Pravidlo/);

    gone = await rule('Hlášení'); other = await rule('Hlášení majiteli');
    p = await propose(tool('set_rule_enabled', { map_id: 'Stavba', rule_id: 'Hlášení', enabled: false }), 'Vypni pravidlo Hlášení');
    await dropRule(gone.id);
    r = await confirm(p);
    expect(((await rules()).find((x) => x.id === other.id) || {}).enabled === true, 'set_rule_enabled: "Hlášení majiteli" stays switched on');
    nothingDone(r, 'set_rule_enabled', /^Pravidlo/);

    // a rule on ONE step whose step is gone: it must not quietly become a rule of the whole project
    const one = await rule('Po předání', { node_id: 'done' });
    p = await propose(tool('update_rule', { map_id: 'Stavba', rule_id: 'Po předání', node_id: 'Předat', name: 'Po předání', trigger: TRIG, actions: [{ type: 'notify', to: 'map_owner', message: 'Předáno' }] }), 'Uprav pravidlo Po předání, ať napíše Předáno');
    expect(!!p.card, `card: ${p.card && p.card.popis}`);
    await removeStep(site.id, 'done');
    r = await confirm(p);
    const after = (await rules()).find((x) => x.id === one.id);
    expect(!after || (after.node_id === 'done' && after.actions[0].message === 'Hotovo'), `update_rule: the rule was not moved to another step or to the whole project (${JSON.stringify(after && [after.node_id, after.actions[0].message])})`);
    nothingDone(r, 'update_rule', /^Úkol/);

    // a step named inside the rule ("then move it under …")
    const before = (await rules()).length;
    p = await propose(tool('create_rule', { map_id: 'Stavba', name: 'Hotová světla', node_id: 'Světla', trigger: TRIG, actions: [{ type: 'move_node', to: 'Střecha' }] }), 'Vytvoř pravidlo: až budou Světla hotová, přesuň je pod Střecha');
    expect(!!p.card, `card: ${p.card && p.card.popis}`);
    await removeStep(site.id, 'roof');
    r = await confirm(p);
    expect((await rules()).length === before, 'create_rule: no rule pointing at "Střecha garáže" was created');
    nothingDone(r, 'create_rule', /^Úkol/);
  }

  console.log('== shared calendar: deleted between the card and Yes ==');
  {
    const cal = async (name) => { const r = await api('POST', '/api/kb/calendars/save', { name, kind: 'shared' }); if (r.status !== 200) throw new Error('calendar ' + JSON.stringify(r.json)); return r.json.calendar; };
    const list = async () => (await api('GET', '/api/kb/calendars')).json.calendars.map((c) => c.name);
    let gone = await cal('Dílna'); await cal('Dílna Brno');
    let p = await propose(tool('delete_calendar', { calendar: 'Dílna' }), 'Smaž sdílený kalendář Dílna');
    expect(!!p.card, `card: ${p.card && p.card.popis}`);
    await api('POST', '/api/kb/calendars/delete', { id: gone.id });
    let r = await confirm(p);
    expect((await list()).includes('Dílna Brno'), 'delete_calendar: "Dílna Brno" with its events is still there');
    nothingDone(r, 'delete_calendar', /^Kalendář/);

    gone = await cal('Sklad'); const other = await cal('Sklad Ostrava');
    p = await propose(tool('create_event', { title: 'Inventura', day: day(9), calendar: 'Sklad' }), 'Přidej do kalendáře Sklad událost Inventura');
    await api('POST', '/api/kb/calendars/delete', { id: gone.id });
    r = await confirm(p);
    const inv = (await api('GET', `/api/collections/events/records?filter=${encodeURIComponent('title="Inventura"')}`)).json.items || [];
    expect(!inv.length, `create_event: nothing was written into another calendar (${inv.map((x) => x.calendar === other.id ? 'Sklad Ostrava' : x.calendar || 'personal').join()})`);
    nothingDone(r, 'create_event', /^Kalendář/);
  }

  console.log('== idea, document, rule template: deleted between the card and Yes ==');
  {
    const idea = async (title) => (await api('POST', '/api/collections/buffer_nodes/records', { title, owner: me })).json;
    let gone = await idea('Logo'); let other = await idea('Logo na auto');
    let p = await propose(tool('update_idea', { idea: 'Logo', title: 'Nové logo' }), 'Přejmenuj nápad Logo na Nové logo');
    expect(!!p.card, `card: ${p.card && p.card.popis}`);
    await api('DELETE', `/api/collections/buffer_nodes/records/${gone.id}`);
    let r = await confirm(p);
    expect((await api('GET', `/api/collections/buffer_nodes/records/${other.id}`)).json.title === 'Logo na auto', 'update_idea: "Logo na auto" keeps its title');
    nothingDone(r, 'update_idea', /^Nápad/);

    gone = await idea('Plot'); other = await idea('Plot u silnice');
    p = await propose(tool('add_idea_to_map', { idea_id: 'Plot', map_id: 'Stavba', parent_id: 'apex' }), 'Dej nápad Plot do projektu Stavba');
    await api('DELETE', `/api/collections/buffer_nodes/records/${gone.id}`);
    r = await confirm(p);
    expect((await api('GET', `/api/collections/buffer_nodes/records/${other.id}`)).status === 200 && !(await readMap(site.id)).nodes.some((n) => /Plot/.test(n.data.title)), 'add_idea_to_map: "Plot u silnice" stays in the stash');
    nothingDone(r, 'add_idea_to_map', /^Nápad/);

    // two documents with the same title (the assistant asks which one — ai-same-names.js): the card is about the newer one
    const doc = async (body) => {
      queue.length = 0; queue.push(tool('draft_text', { kind: 'other', title: 'Zápis z porady', text: body }), text('Je v dokumentech.'));
      const x = await api('POST', '/api/kb/chat', { message: 'Napiš zápis z porady' });
      return { id: (x.json.chat.messages.flatMap((m) => m.karty || []).find((k) => k.type === 'koncept') || {}).doc_id };
    };
    const older = await doc('starší zápis'); await H.sleep(1100); const newer = await doc('novější zápis');
    expect(!!older.id && !!newer.id && older.id !== newer.id, 'two documents called "Zápis z porady"');
    p = await propose(tool('delete_document', { document: newer.id }), 'Smaž dokument Zápis z porady');
    expect(!!p.card, `card: ${p.card && p.card.popis}`);
    await api('POST', '/api/kb/chat/dokument/smazat', { id: newer.id });
    r = await confirm(p);
    expect((await api('GET', `/api/kb/chat/dokument/${older.id}`)).status === 200, 'delete_document: the older document with the same title is still there');
    nothingDone(r, 'delete_document', /^Dokument/);

    const tpl = async (name) => { const x = await api('POST', '/api/kb/rule-templates/save', { name, trigger: TRIG, actions: NOTE }); return x; };
    let t1 = await tpl('Uvítání'); const t2 = await tpl('Uvítání zákazníka');
    if (t1.status === 200 && t2.status === 200) {
      p = await propose(tool('delete_rule_template', { template_id: 'Uvítání' }), 'Smaž šablonu pravidla Uvítání');
      expect(!!p.card, `card: ${p.card && p.card.popis}`);
      await api('POST', '/api/kb/rule-templates/delete', { id: t1.json.template.id });
      r = await confirm(p);
      expect(((await api('GET', '/api/kb/rule-templates')).json.templates || []).some((x) => x.id === t2.json.template.id), 'delete_rule_template: "Uvítání zákazníka" is still in the library');
      nothingDone(r, 'delete_rule_template', /^Šablona/);
    } else expect(false, `rule templates could not be created (${t1.status} ${JSON.stringify(t1.json)})`);
  }

  console.log('== renamed between the card and Yes: the original is changed, not the newcomer with its name ==');
  {
    const first = await makeMap('Zahrada', { z1: 'Zasít trávu', z2: 'Posekat' });
    let p = await propose(tool('archive_project', { map_id: 'Zahrada', archived: true }), 'Archivuj projekt Zahrada');
    await api('PATCH', `${maps}/${first.id}`, { title: 'Zahrada 2026' });
    const second = await makeMap('Zahrada', { y1: 'Zasít trávu' });
    let r = await confirm(p);
    expect(r.card.stav === 'hotovo' && (await readMap(first.id)).archived === true && (await readMap(second.id)).archived === false, `archive_project: the project from the card was archived, the new "Zahrada" was not (${r.card.stav})`);

    p = await propose(tool('update_node', { map_id: 'Zahrada', node_id: 'Zasít trávu', status: 'done' }), 'Označ Zasít trávu jako hotové');
    const m = await readMap(second.id);
    await api('PATCH', `${maps}/${second.id}`, { base_updated: m.updated, nodes: m.nodes.map((n) => (n.id === 'y1' ? Object.assign({}, n, { data: Object.assign({}, n.data, { title: 'Zasít trávu vzadu' }) }) : n)).concat([{ id: 'y9', type: 'goalNode', position: { x: 600, y: 200 }, data: { title: 'Zasít trávu', status: 'todo' } }]), edges: m.edges.concat([{ id: 'e-y9', source: 'root', target: 'y9' }]) });
    r = await confirm(p);
    const po = await readMap(second.id);
    expect(r.card.stav === 'hotovo' && step(po, 'y1').data.status === 'done' && step(po, 'y9').data.status === 'todo', `update_node: the step from the card is done, the new one with its old name is not (${r.card.stav} ${step(po, 'y1').data.status} ${step(po, 'y9').data.status})`);
  }

  console.log('== "Do all": a step proposed on the first card is still found by its title ==');
  {
    const board = await makeMap('Nábor', { c1: 'Pavel', c2: 'Pavel starší' });
    const two = { tool_calls: [
      { function: { name: 'add_nodes', arguments: { map_id: 'Nábor', parent_id: 'apex', items: [{ title: 'Pozvaní' }] } } },
      { function: { name: 'move_node', arguments: { map_id: 'Nábor', node_id: 'Pavel', parent_id: 'Pozvaní' } } } ] };
    const p = await propose(two, 'Založ sloupec Pozvaní a přesuň do něj Pavla');
    expect(p.cards.length === 2, `two cards (${p.cards.map((k) => k.name).join()})`);
    // the candidate is renamed before Yes — the card still means the same one
    await setStep(board.id, 'c1', { title: 'Pavel Novák' });
    const r = await confirm(p, p.cards.map((k) => k.id));
    const m = await readMap(board.id);
    const col = m.nodes.find((n) => n.data.title === 'Pozvaní');
    expect(r.cards.every((k) => k.stav === 'hotovo') && !!col && m.edges.find((e) => e.target === 'c1').source === col.id && m.edges.find((e) => e.target === 'c2').source === 'root', `both cards done, the right person moved under the new step (${r.cards.map((k) => `${k.stav} ${k.vysledek}`).join(' | ').slice(0, 300)})`);
  }

  console.log('== a card waiting from before the change (no ids) still works ==');
  {
    const m = await makeMap('Starý rozhovor', { o1: 'Zavolat mamce' });
    const p = await propose(tool('update_node', { map_id: 'Starý rozhovor', node_id: 'Zavolat mamce', status: 'done' }), 'Označ Zavolat mamce jako hotové');
    const rec = (await inst.api('GET', `/api/collections/ai_chats/records/${p.chat.id}`, { token: ST })).json;
    const old = rec.pending.map((x) => ({ id: x.id, toolCallId: x.toolCallId, name: x.name, args: x.args, popis: x.popis, stav: x.stav }));
    expect((await inst.api('PATCH', `/api/collections/ai_chats/records/${p.chat.id}`, { token: ST, body: { pending: old } })).status === 200, 'the waiting card was turned into the old shape');
    const r = await confirm(p);
    expect(r.card.stav === 'hotovo' && step(await readMap(m.id), 'o1').data.status === 'done', `the old card was carried out (${r.status} ${r.card.stav} ${r.card.vysledek})`);
  }

  console.log('== imported project: the goal really has the id "apex", which the tools read as a keyword ==');
  {
    const made = await api('POST', maps, { title: 'Z Trella', nodes: [{ id: 'apex', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Rekonstrukce bytu', title: 'Rekonstrukce bytu', status: 'todo' } }, { id: 't1', type: 'goalNode', position: { x: 0, y: 200 }, data: { title: 'Vybrat dlažbu', status: 'todo' } }], edges: [{ id: 'e1', source: 'apex', target: 't1' }] });
    let p = await propose(tool('update_node', { map_id: 'Z Trella', node_id: 'Rekonstrukce bytu', description: 'do jara' }), 'Doplň k cíli Rekonstrukce bytu popis do jara');
    let r = await confirm(p);
    expect(r.card.stav === 'hotovo' && step(await readMap(made.json.id), 'apex').data.description === 'do jara', `the goal can still be changed by its title (${r.card.stav} ${r.card.vysledek})`);
    p = await propose(tool('add_nodes', { map_id: 'Z Trella', parent_id: 'apex', items: [{ title: 'Objednat dlažbu' }] }), 'Přidej do projektu Z Trella krok Objednat dlažbu');
    r = await confirm(p);
    expect(r.card.stav === 'hotovo' && (await readMap(made.json.id)).nodes.some((n) => n.data.title === 'Objednat dlažbu'), `the keyword "apex" still means the top of the project (${r.card.stav} ${r.card.vysledek})`);
  }

  console.log('== every tool that waits for Yes: no reference left out of the binding ==');
  {
    const { NASTROJE } = require('../server/pb_hooks/chat.js');
    const { TARGET_ARGS } = require('../server/pb_hooks/chat-targets.js');
    // idea_ids: create_project_from_ideas (bound) and delete_ideas (the ids are the arguments); builtin_id = a skin of the app
    const known = Object.keys(TARGET_ARGS).concat(['node_id', 'parent_id', 'reminder_id', 'idea_ids', 'builtin_id']);
    const left = NASTROJE.filter((n) => n.kind === 'write').flatMap((n) => Object.keys(n.parameters.properties).filter((k) => /_ids?$/.test(k) && !known.includes(k)).map((k) => `${n.name}.${k}`));
    expect(NASTROJE.filter((n) => n.kind === 'write').length > 40 && !left.length, `a new reference has to be added to chat-targets.js (${left.join(', ') || 'none missing'})`);
  }

  console.log('== the ids stay on the server side: the model still sees names only ==');
  {
    const m = await makeMap('Utajené číslo', { 'node-1766400000000-7': 'Koupit barvu' });
    const p = await propose(tool('update_node', { map_id: 'Utajené číslo', node_id: 'Koupit barvu', status: 'done' }), 'Označ Koupit barvu jako hotové');
    const r = await confirm(p);
    const seen = JSON.stringify(calls[calls.length - 1].messages.filter((x) => x.role !== 'system'));
    expect(r.card.stav === 'hotovo' && !seen.includes('node-1766400000000-7') && !seen.includes(m.id), 'neither the step id nor the project id got into the conversation of the model');
  }
}, { nazev: 'AI CARD EXACT TARGET' });
