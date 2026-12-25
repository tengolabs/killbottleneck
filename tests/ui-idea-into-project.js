// UI + API: an idea put into a project keeps its plan, deadline and colour and does not vanish from My day
// (code analysis 6, F2-05 / S4-03; the owner's decision 5A).
//
// The rule: an idea that had a plan or a deadline becomes a task of the person who inserted it, so it stays
// in their My day (the server shows a task there only to its assignee); an idea without both has no
// assignee. It holds for every way in: the Tasks page, the open map (the arrow and the drop), and the
// assistant (one idea into a project, a new project from ideas) — whose card says what comes along.
// The assistant talks to a made-up model on this machine, never to a real one.
const H = require('./_harness');
const { expect, sleep } = H;

const JANA = 'jana@e2e.cz', PETR = 'petr@e2e.cz';
const day = (shift) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + shift); return d.toLocaleDateString('en-CA'); };
const cz = (ymd) => `${Number(ymd.slice(8))}. ${Number(ymd.slice(5, 7))}.`;

H.beh(async () => {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; // the browser and the server share the day
  const queue = [], calls = [];
  const say = (content) => ({ content });
  const call = (name, args) => ({ tool_calls: [{ function: { name, arguments: args } }] });
  const mock = await H.httpMock((req, res, body) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.startsWith('/api/tags')) return res.end(JSON.stringify({ models: [{ name: 'm-a' }] }));
    calls.push(JSON.parse(body || '{}'));
    const o = queue.shift() || say('(nic)');
    return res.end(JSON.stringify({ message: { role: 'assistant', content: o.content || '', ...(o.tool_calls ? { tool_calls: o.tool_calls } : {}) }, prompt_eval_count: 10, eval_count: 5, done: true, done_reason: 'stop' }));
  });
  const inst = await H.startInstance({ slug: 'ui-idea-into-project', addHostGateway: true, env: { TZ: tz, KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0, KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_AI_MAX_PER_HOUR: 600 } });
  await inst.register(JANA, { full_name: 'Jana Dvořáková', name: 'Jana Dvořáková' });
  await inst.register(PETR, { full_name: 'Petr Malý', name: 'Petr Malý' });
  const auth = (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: JANA, password: H.PW } })).json;
  const J = auth.token, me = auth.record.id, P = await inst.login(PETR);

  const project = async (title, token = J) => (await inst.api('POST', '/api/collections/goalmaps/records', { token, body: { title,
    nodes: [{ id: 'root', type: 'apexNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', title, apexText: title, status: 'todo' } }, { id: 'k1', type: 'goalNode', position: { x: 60, y: 260 }, data: { title: 'Krok jedna', status: 'todo' } }],
    edges: [{ id: 'e1', source: 'root', target: 'k1' }] } })).json;
  const idea = async (title, extra = {}) => (await inst.api('POST', '/api/collections/buffer_nodes/records', { token: J, body: { title, owner: me, ...extra } })).json;
  const ideas = async () => ((await inst.api('GET', '/api/collections/buffer_nodes/records?perPage=200', { token: J })).json.items || []);
  const hasIdea = async (title) => (await ideas()).some((x) => x.title === title);
  const step = async (mapId, title) => {
    const m = (await inst.api('GET', `/api/collections/goalmaps/records/${mapId}`, { token: J })).json;
    const n = (m.nodes || []).filter((x) => (x.data || {}).title === title);
    return n.length === 1 ? { ...n[0].data, under: ((m.edges || []).find((e) => e.target === n[0].id) || {}).source || '' } : null;
  };
  // where My day has it: "today node", "noDate idea"… ('' = nowhere)
  const inMyDay = async (title) => {
    const d = (await inst.api('GET', `/api/kb/my-day?today=${day(0)}`, { token: J })).json;
    return Object.entries(d.sections || {}).flatMap(([s, list]) => (Array.isArray(list) ? list : []).filter((x) => x.title === title && x.kind !== 'delegated').map((x) => `${s} ${x.kind}`)).join(', ');
  };
  const brief = (d) => (d ? `řešitel ${d.owner || '–'}, termín ${d.deadline || '–'}, plán ${d.plannedOn || '–'}, barva ${d.color || '–'}` : 'krok nenalezen');

  const HALA = await project('Hala');
  const CIZI = await project('Petrova dílna', P);
  await inst.api('POST', '/api/kb/share', { token: P, body: { action: 'share', mapId: CIZI.id, email: JANA, permission: 'edit', quiet: true } });
  // not to be offered (F2-10): a project I only read, an archived one, the structure of the organisation
  const ROZPOCET = await project('Rozpočet 2027', P);
  await inst.api('POST', '/api/kb/share', { token: P, body: { action: 'share', mapId: ROZPOCET.id, email: JANA, permission: 'read', quiet: true } });
  const LONI = await project('Loňský sklad');
  await inst.api('PATCH', `/api/collections/goalmaps/records/${LONI.id}`, { token: J, body: { archived: true } });
  const org = await inst.api('POST', '/api/kb/org-map', { token: J });
  expect(org.status < 300, `the structure of the organisation exists (${org.status})`);

  const { page, chyby: errors } = await H.browser({ viewport: { width: 1920, height: 1000 } });
  await page.goto(`${inst.base}/api/health`, { waitUntil: 'domcontentloaded' }); // the same origin without the app
  await page.evaluate((a) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: a.token, record: a.record })); localStorage.setItem('kb-mode', 'full'); localStorage.setItem(`kb-relax-rano:${a.record.id}`, new Date().toLocaleDateString('en-CA')); }, auth);

  console.log('== Tasks page: insert into a project ==');
  await idea('Zavolat dodavateli oken', { description: 'tel. v poznámkách', color: '#3b82f6', planned_on: day(0) });
  await idea('Podat žádost o dotaci', { deadline: day(12) });
  await idea('Nový nápis nad dveře', { description: 'třeba někdy' });
  await idea('Vyzvednout klíče u Petra', { planned_on: day(1) });
  await idea('Včera nestihnuté', { planned_on: day(-1) });
  expect(await inMyDay('Zavolat dodavateli oken') === 'today idea', `before: the idea planned for today is in My day (${await inMyDay('Zavolat dodavateli oken')})`);
  const place = async (title, projectTitle) => {
    await page.goto(`${inst.base}/tasks?view=table`, { waitUntil: 'networkidle2' });
    const row = await H.waitFor(async () => (await page.evaluateHandle((t) => [...document.querySelectorAll('tr')].find((r) => r.innerText.includes(t) && r.querySelector('button[title^="Vložit do projektu"]')) || null, title)).asElement(), { popis: `the row of the idea ${title}` });
    await row.hover();
    await (await row.$('button[title^="Vložit do projektu"]')).click();
    await page.waitForSelector('[role="dialog"]', { visible: true, timeout: 5000 });
    await sleep(300);
    const choice = await page.evaluateHandle((t) => [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.innerText.trim() === t), projectTitle);
    await choice.asElement().click();
    await H.waitFor(async () => !(await hasIdea(title)), { popis: `the idea ${title} left the buffer` });
    await sleep(400);
  };
  await place('Zavolat dodavateli oken', 'Hala');
  let s = await step(HALA.id, 'Zavolat dodavateli oken');
  expect(!!s && s.plannedOn === day(0) && s.owner === JANA && s.deadline === '', `planned for today → the plan came along and it is Jana's task (${brief(s)})`);
  expect(!!s && s.description === 'tel. v poznámkách' && s.color === '#3b82f6' && s.under === 'root', 'the note and the colour too, it hangs under the goal of the project');
  expect(await inMyDay('Zavolat dodavateli oken') === 'today node', `it stays in My day, now as a task (${await inMyDay('Zavolat dodavateli oken') || 'nowhere'})`);
  const shown = await H.waitFor(() => page.evaluate(() => [...document.querySelectorAll('tbody tr')].some((r) => r.innerText.includes('Zavolat dodavateli oken'))), { timeout: 6000 }).catch(() => false);
  expect(!!shown, 'the table shows the new task without a reload');
  await place('Podat žádost o dotaci', 'Hala');
  s = await step(HALA.id, 'Podat žádost o dotaci');
  expect(!!s && s.deadline === day(12) && s.owner === JANA && !s.plannedOn, `with a deadline → the deadline stays and it is Jana's task (${brief(s)})`);
  expect(await inMyDay('Podat žádost o dotaci') === 'later node', `in My day among the later ones (${await inMyDay('Podat žádost o dotaci') || 'nowhere'})`);
  await place('Nový nápis nad dveře', 'Hala');
  s = await step(HALA.id, 'Nový nápis nad dveře');
  expect(!!s && !s.owner && !s.deadline && !s.plannedOn, `without a plan and a deadline → no assignee, as before (${brief(s)})`);
  await place('Vyzvednout klíče u Petra', 'Petrova dílna');
  s = await step(CIZI.id, 'Vyzvednout klíče u Petra');
  expect(!!s && s.owner === JANA && s.plannedOn === day(1), `in a colleague's project the assignee is the person who inserted it, not the owner (${brief(s)})`);
  await place('Včera nestihnuté', 'Hala');
  s = await step(HALA.id, 'Včera nestihnuté');
  expect(!!s && s.owner === JANA && await inMyDay('Včera nestihnuté') === 'noDate node', `a plan that has passed counts too: the task does not fall out of My day (${brief(s)}; ${await inMyDay('Včera nestihnuté') || 'nowhere'})`);

  console.log('== the pickers offer only projects the task can go to ==');
  await idea('Nabídka projektů');
  const offeredFor = async (title) => {
    await page.goto(`${inst.base}/tasks?view=table`, { waitUntil: 'networkidle2' });
    const row = await H.waitFor(async () => (await page.evaluateHandle((t) => [...document.querySelectorAll('tr')].find((r) => r.innerText.includes(t) && r.querySelector('button[title^="Vložit do projektu"]')) || null, title)).asElement(), { popis: `the row of the idea ${title}` });
    await row.hover();
    await (await row.$('button[title^="Vložit do projektu"]')).click();
    await page.waitForSelector('[role="dialog"]', { visible: true, timeout: 5000 });
    await sleep(300);
    return page.evaluate(() => [...document.querySelectorAll('[role="dialog"] .overflow-y-auto button')].map((b) => b.innerText.trim()).sort().join(', '));
  };
  let offered = await offeredFor('Nabídka projektů');
  expect(offered === 'Hala, Petrova dílna', `an idea into a project: mine and the one I may edit — not the read-only, archived and organisation ones (${offered})`);
  const newTask = async (query) => {
    await page.goto(`${inst.base}/tasks?view=table${query}`, { waitUntil: 'networkidle2' });
    const b = await H.waitFor(async () => (await page.evaluateHandle(() => [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === 'Nový úkol') || null)).asElement(), { popis: 'the button New task' });
    await b.click();
    await page.waitForSelector('[data-testid="new-task-project"]', { visible: true, timeout: 5000 });
    await sleep(300);
    const chosen = await page.$eval('[data-testid="new-task-project"]', (x) => x.innerText.trim());
    await (await page.$('[data-testid="new-task-project"]')).click();
    await page.waitForSelector('[role="option"]', { visible: true, timeout: 5000 });
    const list = await page.evaluate(() => [...document.querySelectorAll('[role="option"]')].map((x) => x.innerText.trim()).sort().join(', '));
    // the list stays open, the next step loads a new page. An Escape in the very instant the list unfolds closes the
    // window as well, and its two history steps (lib/backLayers.js) race that load: it is aborted, or the old address
    // comes back (the regression before v1.22.0)
    return { chosen, list };
  };
  let n = await newTask(`&map=${HALA.id}`);
  expect(n.list === 'Hala, Petrova dílna' && n.chosen === 'Hala', `a new task: the same offer, the project the list is narrowed to is chosen (${n.list}; chosen ${n.chosen})`);
  n = await newTask(`&map=${ROZPOCET.id}`);
  expect(n.list === 'Hala, Petrova dílna' && n.chosen === 'Vyberte projekt', `narrowed to a project I only read: nothing is chosen, so the task does not land elsewhere unnoticed (chosen "${n.chosen}")`);
  await (async () => { for (const x of await ideas()) if (x.title === 'Nabídka projektů') await inst.api('DELETE', `/api/collections/buffer_nodes/records/${x.id}`, { token: J }); })();
  const mine = ((await inst.api('GET', '/api/collections/notifications/records?perPage=100', { token: J })).json.items || []).filter((n) => /Zavolat dodavateli|Podat žádost|Vyzvednout klíče/.test(JSON.stringify(n)));
  expect(mine.length === 0, `nobody gets a notification about their own task (${mine.map((n) => n.type).join(', ') || 'none'})`);

  console.log('== the open map: the arrow, the drop, and Undo ==');
  const openMap = async (id) => {
    await page.goto(`${inst.base}/map/${id}`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.react-flow__node[data-id="k1"]', { timeout: 45000 });
    await sleep(2000);
    if (!(await page.$('[data-testid="buffer-panel"]'))) await (await page.$('[data-testid="buffer-toggle"]')).click();
    await page.waitForSelector('[data-testid="buffer-item"]', { visible: true, timeout: 10000 });
  };
  const inPanel = (title) => H.waitFor(async () => (await page.evaluateHandle((t) => [...document.querySelectorAll('[data-testid="buffer-item"]')].find((x) => x.innerText.includes(t)) || null, title)).asElement(), { popis: `the idea ${title} in the panel` });
  await idea('Změřit garáž', { description: 'šířka vrat', color: '#ef4444', planned_on: day(0) });
  await idea('Objednat bagr', { deadline: day(5) });
  await idea('Lavička do parku');
  await openMap(HALA.id);
  const arrow = async (title) => {
    const item = await inPanel(title);
    await item.hover(); await sleep(300);
    await (await item.$('button[title^="Vložit do mapy"]')).click();
    await H.waitFor(async () => !(await hasIdea(title)), { timeout: 20000, popis: `the save with ${title}` });
  };
  await arrow('Změřit garáž');
  s = await step(HALA.id, 'Změřit garáž');
  expect(!!s && s.plannedOn === day(0) && s.owner === JANA && s.color === '#ef4444' && s.description === 'šířka vrat' && s.under === 'root', `the arrow: planned for today → plan and assignee (${brief(s)})`);
  expect(await inMyDay('Změřit garáž') === 'today node', `it stays in My day (${await inMyDay('Změřit garáž') || 'nowhere'})`);
  const undo = async () => { const b = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find((x) => (x.title || '').startsWith('Vrátit zpět') && !x.disabled && x.offsetParent) || null); if (!b.asElement()) return false; await b.asElement().click(); return true; };
  expect(await undo(), 'Undo after the save');
  await H.waitFor(async () => (await hasIdea('Změřit garáž')) && !(await step(HALA.id, 'Změřit garáž')), { timeout: 20000, popis: 'the idea is back' }).catch(() => {});
  const back = (await ideas()).find((x) => x.title === 'Změřit garáž') || {};
  expect(back.planned_on === day(0) && back.color === '#ef4444', `the idea is back in the buffer with its plan (plán ${back.planned_on || '–'}, barva ${back.color || '–'})`);
  await arrow('Lavička do parku');
  s = await step(HALA.id, 'Lavička do parku');
  expect(!!s && !s.owner && !s.plannedOn && !s.deadline, `the arrow: an idea without dates has no assignee (${brief(s)})`);
  const dragged = await page.evaluate((el) => {
    const dt = new DataTransfer();
    const ev = (type, target, x = 0, y = 0) => target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
    ev('dragstart', el);
    const pane = document.querySelector('.react-flow__pane'); const r = pane.getBoundingClientRect();
    ev('dragover', pane, r.left + r.width * 0.7, r.top + r.height * 0.7); ev('drop', pane, r.left + r.width * 0.7, r.top + r.height * 0.7);
    return dt.types.join(',');
  }, await inPanel('Objednat bagr'));
  await H.waitFor(async () => !(await hasIdea('Objednat bagr')), { timeout: 20000, popis: 'the save with the dropped idea' }).catch(() => {});
  s = await step(HALA.id, 'Objednat bagr');
  expect(!!s && s.deadline === day(5) && s.owner === JANA, `dropped on the canvas: deadline and assignee (${brief(s)}; ${dragged})`);

  console.log('== the assistant: one idea into a project ==');
  const tell = async (first, chatId = '') => {
    queue.length = 0; queue.push(first, first, say('Hotovo.')); // twice: a tool that was not offered is offered and asked for again
    const r = await inst.api('POST', '/api/kb/chat', { token: J, body: { chat_id: chatId, message: 'Dej ten nápad do projektu' } });
    const chat = r.json.chat || {};
    const card = ((chat.messages || [])[(chat.messages || []).length - 1] || { karty: [] }).karty.find((k) => k.type === 'akce');
    return { chat, card };
  };
  const confirm = async (t) => {
    queue.length = 0; queue.push(say('Hotovo.'));
    const r = await inst.api('POST', '/api/kb/chat/potvrdit', { token: J, body: { chat_id: t.chat.id, action_id: t.card.id, ok: true } });
    const done = ((r.json.chat || {}).messages || []).flatMap((m) => m.karty || []).find((k) => k.id === t.card.id) || {};
    const told = calls[calls.length - 1].messages.filter((m) => m.role === 'tool').map((m) => m.content).pop() || '';
    return { status: r.status, state: done.stav, told };
  };
  await idea('Zaplatit zálohu', { description: 'účet je v mailu', color: '#22c55e', deadline: day(20) });
  await idea('Zavolat tesařovi', { planned_on: day(0) });
  await idea('Fontána', { description: 'jen tak' });
  await idea('Starý plán', { planned_on: day(-6) });
  let t = await tell(call('add_idea_to_map', { idea_id: 'Zaplatit zálohu', map_id: 'Hala', parent_id: 'apex' }));
  expect(!!t.card && t.card.detail.includes(`termín ${cz(day(20))}`) && t.card.detail.includes('Jana Dvořáková'), `the card says what comes along: the deadline and the assignee ("${t.card && t.card.detail}")`);
  let r = await confirm(t);
  s = await step(HALA.id, 'Zaplatit zálohu');
  expect(r.state === 'hotovo' && !!s && s.deadline === day(20) && s.owner === JANA && s.color === '#22c55e' && s.description === 'účet je v mailu', `with a deadline: deadline, colour, note and assignee (${brief(s)})`);
  expect(!(await hasIdea('Zaplatit zálohu')) && await inMyDay('Zaplatit zálohu') === 'later node', `the idea is gone and the task is in My day (${await inMyDay('Zaplatit zálohu') || 'nowhere'})`);
  expect(r.told.includes(day(20)) && /Assignee: the user/.test(r.told), `the model is told the truth about it (${r.told.slice(0, 260)})`);
  t = await tell(call('add_idea_to_map', { idea_id: 'Zavolat tesařovi', map_id: 'Hala', parent_id: 'apex' }), t.chat.id);
  expect(!!t.card && t.card.detail.includes(`plán ${cz(day(0))}`), `the card says the plan ("${t.card && t.card.detail}")`);
  await confirm(t);
  s = await step(HALA.id, 'Zavolat tesařovi');
  expect(!!s && s.plannedOn === day(0) && s.owner === JANA && await inMyDay('Zavolat tesařovi') === 'today node', `planned for today: stays in My day today (${brief(s)})`);
  t = await tell(call('add_idea_to_map', { idea_id: 'Fontána', map_id: 'Hala', parent_id: 'apex' }), t.chat.id);
  expect(!!t.card && t.card.detail === 'jen tak', `without dates the card adds only the note, others will read it in the project ("${t.card && t.card.detail}")`);
  await confirm(t);
  s = await step(HALA.id, 'Fontána');
  expect(!!s && !s.owner && !s.deadline && !s.plannedOn, `without dates: no assignee (${brief(s)})`);
  t = await tell(call('add_idea_to_map', { idea_id: 'Starý plán', map_id: 'Hala', parent_id: 'apex' }), t.chat.id);
  r = await confirm(t);
  s = await step(HALA.id, 'Starý plán');
  expect(r.state === 'hotovo' && !!s && s.owner === JANA && !(t.card.detail || '').includes(cz(day(-6))) && await inMyDay('Starý plán') === 'noDate node', `a plan from last week does not break the insertion; the task stays Jana's (${r.state}; ${brief(s)}; card "${t.card && t.card.detail}")`);

  console.log('== the assistant: a new project from ideas ==');
  await idea('Objednat dort', { deadline: day(9), color: '#a855f7' });
  await idea('Pozvat hosty', { planned_on: day(2) });
  await idea('Balónky');
  t = await tell(call('create_project_from_ideas', { title: 'Oslava', idea_ids: ['Objednat dort', 'Pozvat hosty', 'Balónky'], outline: [{ title: 'Vybrat místo' }] }), t.chat.id);
  const rows = Object.fromEntries(((t.card && t.card.strom) || []).map((x) => [x.t, x]));
  expect((rows['Objednat dort'] || {}).d === day(9) && (rows['Objednat dort'] || {}).o === 'Jana Dvořáková' && (rows['Pozvat hosty'] || {}).p === day(2) && !(rows['Balónky'] || {}).o && !(rows['Vybrat místo'] || {}).o, `the card shows the deadline, the plan and the assignee at the ideas that have them (${JSON.stringify(t.card && t.card.strom)})`);
  expect(!!t.card && t.card.detail.includes(`termín ${cz(day(9))}`) && /Jana Dvořáková/.test(t.card.popis), `and so do its sentences ("${t.card && t.card.popis}" / "${t.card && t.card.detail}")`);
  r = await confirm(t);
  const OSLAVA = ((await inst.api('GET', `/api/collections/goalmaps/records?filter=${encodeURIComponent('title="Oslava"')}`, { token: J })).json.items || [])[0] || {};
  const cake = await step(OSLAVA.id, 'Objednat dort'), guests = await step(OSLAVA.id, 'Pozvat hosty'), balloons = await step(OSLAVA.id, 'Balónky'), place2 = await step(OSLAVA.id, 'Vybrat místo');
  expect(r.state === 'hotovo' && !!cake && cake.deadline === day(9) && cake.owner === JANA && cake.color === '#a855f7', `the deadline, the colour and the assignee (${brief(cake)})`);
  expect(!!guests && guests.plannedOn === day(2) && guests.owner === JANA, `the plan and the assignee (${brief(guests)})`);
  expect(!!balloons && !balloons.owner && !!place2 && !place2.owner, 'an idea without dates and a step of the model have no assignee');

  console.log('== English card ==');
  await inst.api('PATCH', `/api/collections/users/records/${me}`, { token: J, body: { language: 'en' } });
  await idea('Pay the deposit', { deadline: day(20) });
  t = await tell(call('add_idea_to_map', { idea_id: 'Pay the deposit', map_id: 'Hala', parent_id: 'apex' }));
  expect(!!t.card && /^deadline \d+ [A-Z][a-z]+ · assignee Jana Dvořáková$/.test(t.card.detail), `in English ("${t.card && t.card.detail}")`);

  const real = errors.filter((e) => !/ERR_NETWORK_CHANGED/.test(e));
  expect(real.length === 0, `no console errors (${real.slice(0, 3).join(' | ')})`);
}, { nazev: 'UI-IDEA-INTO-PROJECT' });
