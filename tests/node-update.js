// The targeted route POST /api/kb/node-update — one step of a project changed without sending the
// whole project (the row actions outside the map editor: My Day, Tasks, the calendar, the phone view).
// API suite, no AI, no browser.
//
// The route replaces "download the project → change one step → PATCH all steps" (the OLD path, which
// stays for older clients). The rule of this suite: the route may never do MORE and never do
// SOMETHING ELSE than the old path. Most parts therefore run the same action twice — once the old
// way, once through the route — and compare what the server answered and what it stored.
//
//   1) rights: every field × every access level × my step / somebody else's step
//      (accepted or refused the same way, the same step stored) + the named refusals
//   2) an org chart: only its manager, the same as the old path
//   3) the expected value (compare-and-set of the calendar's due-date drag)
//   4) what follows a save — notifications, the change log, server stamps, rules, agents:
//      the same rows as after the old path (the mirror of the goalmaps update hook)
//   5) concurrency: 24 parallel changes of different fields in one project = 24 changes
//   6) malformed requests, a project the strict writer refuses (code "legacy_save")
//
// Run: KB_TEST_IMAGE=<image> node product/tests/node-update.js
const H = require('./_harness');
const { expect, sleep, PW } = H;

const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const waitFor = async (fn, tries = 30) => {
  for (let i = 0; i < tries; i++) { if (await fn()) return true; await sleep(200); }
  return false;
};
const sorted = (list) => list.slice().sort();
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

let webhookCalls = 0;

H.beh(async () => {
  const mock = await H.httpMock((req, res) => { webhookCalls++; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); });
  const inst = await H.startInstance({ slug: 'node-update', addHostGateway: true, env: { KB_UVODNI_MAPA: 0, KB_NOTIFY_DAILY_CAP: 5000 } });
  const api = inst.api;
  const reg = async (email) => {
    const r = await inst.register(email);
    if (r.status !== 200) throw new Error(`sign-up ${email}: ${r.status}`);
    return { id: r.json.id, email, token: await inst.login(email) };
  };
  const boss = await reg('boss@nu.cz'); // the first account = the administrator
  const me = await reg('me@nu.cz');
  const other = await reg('other@nu.cz');
  const stranger = await reg('stranger@nu.cz');
  const SU = await inst.superuser();

  const node = (id, title, data) => ({ id, type: 'goalNode', position: { x: 0, y: 200 }, data: Object.assign({ title, status: 'todo', nodeType: 'normal', description: '', color: '', deadline: '', goalType: '', apexText: '' }, data) });
  const apex = (title) => ({ id: 'R', type: 'apexNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', apexText: title, title, status: 'todo' } });
  const getMap = async (id, token) => (await api('GET', `/api/collections/goalmaps/records/${id}`, { token: token || SU })).json;
  const dataOf = (rec, id) => ((rec.nodes || []).find((n) => n.id === id) || {}).data;
  const nodeOf = (rec, id) => (rec.nodes || []).find((n) => n.id === id);
  const createMap = async (who, title, nodes, edges, extra) => {
    const r = await api('POST', '/api/collections/goalmaps/records', { token: who.token, body: Object.assign({ title, owner: who.id, owner_email: who.email, nodes, edges }, extra || {}) });
    if (r.status !== 200) throw new Error(`map ${title}: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
    return r.json.id;
  };
  const share = async (who, mapId, body) => {
    const r = await api('POST', '/api/kb/share', { token: who.token, body: Object.assign({ mapId }, body) });
    if (r.status !== 200) throw new Error(`share: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
  };

  // the route
  const route = (who, mapId, nodeId, data, more) => api('POST', '/api/kb/node-update', { token: who && who.token, body: Object.assign({ mapId, nodeId, data }, more || {}) });
  // the OLD path, the way the client did it (lib/taskActions.js before the route): load the project,
  // change the step, PATCH all steps with base_updated; a refused pure status change → /node-status
  const legacy = async (who, mapId, nodeId, data, more) => {
    const type = more && more.type;
    const got = await api('GET', `/api/collections/goalmaps/records/${mapId}`, { token: who.token });
    let r;
    if (got.status !== 200) r = got;
    else {
      const nodes = got.json.nodes.map((n) => (n.id === nodeId ? Object.assign({}, n, type ? { type } : {}, { data: Object.assign({}, n.data, data) }) : n));
      r = await api('PATCH', `/api/collections/goalmaps/records/${mapId}`, { token: who.token, body: { nodes, base_updated: got.json.updated } });
    }
    const statusOnly = !type && Object.keys(data).every((k) => k === 'status');
    if (statusOnly && (r.status === 403 || r.status === 404)) {
      r = await api('POST', '/api/kb/node-status', { token: who.token, body: { mapId, nodeId, status: data.status } });
    }
    return r;
  };
  const accepted = (r) => r.status >= 200 && r.status < 300 && !(r.json && r.json.error);

  // ---------------------------------------------------------------------------------------------
  console.log('== 1) rights: field × level × whose step — the route against the old path ==');
  const baseline = (title) => ({
    nodes: [
      apex(title),
      node('MINE', 'my step', { owner: me.email, deadline: inDays(5), assignedBy: boss.email }),
      node('OTHER', 'their step', { owner: other.email, deadline: inDays(6), assignedBy: boss.email }),
      node('MINE2', 'my step without a deadline', { owner: me.email }),
      node('OTHER2', 'their step without a deadline', { owner: other.email }),
    ],
    edges: ['MINE', 'OTHER', 'MINE2', 'OTHER2'].map((t) => ({ id: `e-${t}`, source: 'R', target: t })),
  });
  const LEVELS = ['owner', 'comanager', 'teamedit', 'work', 'read', 'teamread', 'none', 'public'];
  // a field = what is sent; `on` picks the step with / without a due date
  const FIELDS = {
    status: { data: { status: 'in_progress' } },
    statusDone: { data: { status: 'done' } },
    statusUnknown: { data: { status: 'blocked' } },
    plan: { data: { plannedOn: inDays(1) } },
    title: { data: { title: 'renamed' } },
    description: { data: { description: 'a new brief' } },
    owner: { data: (id) => ({ owner: id.startsWith('MINE') ? other.email : me.email }) },
    icon: { data: { icon: '🚀' } },
    color: { data: { color: '#ff0000' } },
    deadlineFirst: { data: { deadline: inDays(9) }, on: 'nodeadline' },
    deadlineChange: { data: { deadline: inDays(9) } },
    deadlineClear: { data: { deadline: '' } },
    waitForChildren: { data: { waitForChildren: true } },
    executor: { data: { executorKind: 'automation', executorName: 'bot' } },
    automationWanted: { data: { automationWanted: true, automationNote: 'please' } },
    assignedBy: { data: { assignedBy: 'me@nu.cz' } }, // a server stamp: never taken from the client
    statusAndPlan: { data: { status: 'in_progress', plannedOn: inDays(1) } },
    wholeDialog: { data: { nodeType: 'normal', title: 'from the dialog', description: 'text', status: 'in_progress', color: '', goalType: '', apexText: '', icon: '⭐' }, more: { type: 'goalNode' } },
    typeOnly: { data: {}, more: { type: 'goalNode' } },
  };
  let cases = 0;
  const wrongAll = [];
  const routeAnswers = {}; // `${level}/${whose}/${field}` → status + code
  for (const level of LEVELS) {
    const owner = level === 'owner' ? me : boss;
    const title = `P-${level}`;
    const b = baseline(title);
    const id = await createMap(owner, title, b.nodes, b.edges, level === 'public' ? { is_public: true } : {});
    if (level !== 'owner') await share(owner, id, { action: 'share', email: other.email, permission: 'work', quiet: true });
    if (level === 'comanager') await share(owner, id, { action: 'share', email: me.email, permission: 'edit', quiet: true });
    if (level === 'teamedit') await share(owner, id, { action: 'set_team_access', access: 'edit' });
    if (level === 'work') await share(owner, id, { action: 'share', email: me.email, permission: 'work', quiet: true });
    if (level === 'read') await share(owner, id, { action: 'share', email: me.email, permission: 'read', quiet: true });
    if (level === 'teamread') await share(owner, id, { action: 'set_team_access', access: 'read' });
    const reset = async () => {
      const cur = await getMap(id, owner.token);
      const r = await api('PATCH', `/api/collections/goalmaps/records/${id}`, { token: owner.token, body: Object.assign(baseline(title), { base_updated: cur.updated }) });
      if (r.status !== 200) throw new Error(`reset ${level}: ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
    };
    const wrong = [];
    for (const whose of ['mine', 'other']) {
      for (const name of Object.keys(FIELDS)) {
        const f = FIELDS[name];
        const nodeId = (whose === 'mine' ? 'MINE' : 'OTHER') + (f.on === 'nodeadline' ? '2' : '');
        const data = typeof f.data === 'function' ? f.data(nodeId) : f.data;
        await reset();
        const a = await legacy(me, id, nodeId, data, f.more);
        const afterLegacy = nodeOf(await getMap(id), nodeId);
        await reset();
        const b2 = await route(me, id, nodeId, data, f.more);
        const afterRoute = nodeOf(await getMap(id), nodeId);
        cases++;
        routeAnswers[`${level}/${whose}/${name}`] = `${b2.status}${b2.json && b2.json.code ? ':' + b2.json.code : ''}`;
        // the ONE intended difference: a status that does not exist. The old path stores whatever
        // it is sent at the edit level; the route refuses it for everybody (asserted below).
        if (name === 'statusUnknown') {
          if (accepted(b2) || afterRoute.data.status !== 'todo') wrong.push(`${whose}/${name}: the route took an unknown status (${b2.status})`);
          continue;
        }
        if (accepted(a) !== accepted(b2)) wrong.push(`${whose}/${name}: old path ${a.status}, route ${b2.status} ${JSON.stringify(b2.json || {}).slice(0, 100)}`);
        else if (JSON.stringify(afterLegacy) !== JSON.stringify(afterRoute)) wrong.push(`${whose}/${name}: stored step differs — old ${JSON.stringify(afterLegacy.data)} × route ${JSON.stringify(afterRoute.data)}`);
        else if (accepted(b2) && JSON.stringify(b2.json.node) !== JSON.stringify(afterRoute)) wrong.push(`${whose}/${name}: the answer does not carry the stored step`);
      }
    }
    expect(wrong.length === 0, `${level}: ${Object.keys(FIELDS).length * 2} actions — accepted / refused and stored the same as the old path${wrong.length ? ' — ' + wrong.slice(0, 4).join(' | ') + (wrong.length > 4 ? ` … and ${wrong.length - 4} more` : '') : ''}`);
    wrongAll.push(...wrong);
  }
  console.log(`     ${cases} cases compared`);
  const ans = (k) => routeAnswers[k];
  // the named rules, said out loud (parity alone would also pass if both paths were wrong the same way)
  expect(['owner', 'comanager', 'teamedit'].every((l) => ['status', 'plan', 'title', 'description', 'owner', 'icon', 'color', 'deadlineFirst', 'wholeDialog'].every((f) => ans(`${l}/other/${f}`) === '200')),
    'the edit levels (owner, co-manager, team edit) change every field of anybody\'s step');
  expect(['owner', 'comanager', 'teamedit'].every((l) => ans(`${l}/mine/statusUnknown`) === '400:bad_request' && ans(`${l}/other/statusUnknown`) === '400:bad_request'),
    `the edit levels cannot store a status that does not exist either (${ans('owner/mine/statusUnknown')})`);
  expect(ans('owner/other/deadlineChange') === '200' && ans('owner/other/deadlineClear') === '200', 'the owner changes and clears a due date');
  expect(ans('comanager/other/deadlineChange') === '400:refused' && ans('teamedit/mine/deadlineChange') === '400:refused' && ans('comanager/mine/deadlineClear') === '400:refused',
    `a due date set by somebody else is not changed by a co-manager or a team editor (${ans('comanager/other/deadlineChange')}, ${ans('teamedit/mine/deadlineChange')}, ${ans('comanager/mine/deadlineClear')})`);
  for (const l of ['work', 'read', 'teamread']) {
    expect(ans(`${l}/mine/status`) === '200' && ans(`${l}/mine/statusDone`) === '200', `${l}: the status of my own work goes through (${ans(`${l}/mine/status`)})`);
    expect(ans(`${l}/other/status`) === '403:own_work_only', `${l}: the status of somebody else's step is refused (${ans(`${l}/other/status`)})`);
    expect(ans(`${l}/mine/statusUnknown`) === '400:bad_request', `${l}: an unknown status is refused (${ans(`${l}/mine/statusUnknown`)})`);
    const others = Object.keys(FIELDS).filter((f) => !['status', 'statusDone', 'statusUnknown'].includes(f));
    const leaked = others.filter((f) => ans(`${l}/mine/${f}`) !== '403:status_only' || ans(`${l}/other/${f}`) !== '403:status_only');
    expect(leaked.length === 0, `${l}: nothing but the status — ${others.length} other fields refused on my step and on theirs${leaked.length ? ' — LEAKED: ' + leaked.map((f) => `${f}=${ans(`${l}/mine/${f}`)}/${ans(`${l}/other/${f}`)}`).join(', ') : ''}`);
  }
  expect(Object.keys(FIELDS).every((f) => ans(`none/mine/${f}`) === '404:map_not_found'), `no access to a private project: 404, the project is not given away (${ans('none/mine/status')})`);
  expect(Object.keys(FIELDS).every((f) => ans(`public/mine/${f}`) === '403:no_write_access'), `a public project of somebody else is a notice board, not a write access (${ans('public/mine/status')})`);
  {
    const r = await api('POST', '/api/kb/node-update', { body: { mapId: 'x', nodeId: 'y', data: { status: 'done' } } });
    expect(r.status === 401, `without a sign-in the route answers 401 (${r.status})`);
  }

  // ---------------------------------------------------------------------------------------------
  console.log('== 2) an org chart: only its manager ==');
  {
    const made = await api('POST', '/api/kb/org-map', { token: boss.token, body: {} });
    const orgId = made.json && (made.json.map ? made.json.map.id : made.json.id);
    expect(made.status === 200 && !!orgId, `the admin creates the org chart (${made.status})`);
    await api('POST', '/api/kb/org-structure/add', { token: boss.token, body: { parent_node_id: '' } });
    let org = await getMap(orgId);
    const pos = org.nodes.find((n) => n.type !== 'apexNode' && n.type !== 'note') || org.nodes[0];
    const tryBoth = async (who, data, label) => {
      const before = JSON.stringify((await getMap(orgId)).nodes);
      const a = await legacy(who, orgId, pos.id, data);
      const afterA = nodeOf(await getMap(orgId), pos.id);
      // put the chart back for the second run
      const cur = await getMap(orgId);
      if (JSON.stringify(cur.nodes) !== before) await api('PATCH', `/api/collections/goalmaps/records/${orgId}`, { token: boss.token, body: { nodes: JSON.parse(before), base_updated: cur.updated } });
      const b2 = await route(who, orgId, pos.id, data);
      const afterB = nodeOf(await getMap(orgId), pos.id);
      expect(accepted(a) === accepted(b2) && JSON.stringify(afterA.data) === JSON.stringify(afterB.data), `${label}: old path ${a.status}, route ${b2.status}${b2.json && b2.json.code ? ':' + b2.json.code : ''} — the same outcome`);
      return b2;
    };
    let r = await tryBoth(boss, { title: 'Head of production' }, 'the admin renames a position');
    expect(r.status === 200, `the admin's change of the org chart is accepted (${r.status})`);
    r = await tryBoth(boss, { holder: me.email, positionKind: 'function' }, 'the admin names a holder');
    expect(r.status === 200 && r.json.node.data.holder === me.email, 'the holder is stored');
    r = await tryBoth(boss, { holder: 'nobody@nowhere.cz' }, 'a holder who is not a member');
    expect(!accepted(r), `a holder who is not a member is refused (${r.status})`);
    r = await tryBoth(me, { title: 'Mine now' }, 'a plain member renames a position');
    expect(!accepted(r), `a plain member does not edit the org chart (${r.status})`);
    r = await tryBoth(me, { status: 'done' }, 'a plain member ticks a position');
    expect(!accepted(r), `…not even a status (${r.status})`);
    // a manager of the structure (the flag) edits; without the flag again not
    await api('PATCH', `/api/collections/users/records/${other.id}`, { token: boss.token, body: { is_org_manager: true } });
    const otherMgr = { id: other.id, email: other.email, token: await inst.login(other.email) };
    r = await tryBoth(otherMgr, { title: 'Head of sales' }, 'the manager of the structure renames a position');
    expect(r.status === 200, `the manager of the structure edits the org chart (${r.status})`);
    await api('PATCH', `/api/collections/users/records/${other.id}`, { token: boss.token, body: { is_org_manager: false } });
    other.token = await inst.login(other.email);
  }

  // ---------------------------------------------------------------------------------------------
  console.log('== 3) the expected value ==');
  {
    const b = baseline('Expected');
    const id = await createMap(boss, 'Expected', b.nodes, b.edges);
    const d0 = inDays(5), d1 = inDays(8), d2 = inDays(12);
    let r = await route(boss, id, 'MINE', { deadline: d1 }, { expected: { deadline: d0 } });
    expect(r.status === 200 && dataOf(await getMap(id), 'MINE').deadline === d1, `the step still holds the expected due date → changed (${r.status})`);
    const before = await getMap(id);
    r = await route(boss, id, 'MINE', { deadline: d2 }, { expected: { deadline: d0 } });
    expect(r.status === 409 && r.json.code === 'expected_mismatch' && r.json.field === 'deadline' && r.json.current === d1,
      `somebody changed it meanwhile → 409 with the field and the current value (${r.status} ${JSON.stringify(r.json)})`);
    const after = await getMap(id);
    expect(after.updated === before.updated && dataOf(after, 'MINE').deadline === d1, 'a refused change writes nothing (the same version, the same due date)');
    r = await route(boss, id, 'MINE2', { deadline: d2 }, { expected: { deadline: '' } });
    expect(r.status === 200 && dataOf(await getMap(id), 'MINE2').deadline === d2, `"expected: no due date" on a step without one → set (${r.status})`);
    r = await route(boss, id, 'MINE2', { deadline: '' }, { expected: { deadline: d2 } });
    expect(r.status === 200 && dataOf(await getMap(id), 'MINE2').deadline === '', `Undo of that change: back with the opposite expectation (${r.status})`);
    r = await route(boss, id, 'MINE2', { deadline: d1 }, { expected: { deadline: d2 } });
    expect(r.status === 409 && r.json.current === '', `an expectation against an empty field → 409, current "" (${r.status})`);
    r = await route(boss, id, 'MINE', { status: 'done' }, { expected: { deadline: d1, status: 'todo' } });
    expect(r.status === 200, `two expected fields, both hold → changed (${r.status})`);
    r = await route(boss, id, 'MINE', { status: 'todo' }, { expected: { deadline: d1, status: 'in_progress' } });
    expect(r.status === 409 && r.json.field === 'status', `two expected fields, one does not hold → 409 names it (${r.status} ${r.json && r.json.field})`);
    // only fields of a step can be expected: anything else is skipped, not compared with nothing
    const raw = (body) => api('POST', '/api/kb/node-update', { token: boss.token, body });
    r = await raw(JSON.parse(`{"mapId":"${id}","nodeId":"MINE","data":{"icon":"⭐"},"expected":{"__proto__":"x","constructor":"y","toString":"z","noSuchField":"q"}}`));
    expect(r.status === 200 && dataOf(await getMap(id), 'MINE').icon === '⭐', `expected keys that are no field of a step (__proto__, constructor, …) are skipped → 200 (${r.status} ${JSON.stringify(r.json).slice(0, 120)})`);
    r = await raw({ mapId: id, nodeId: 'MINE', data: { icon: '🚀' }, expected: ['deadline'] });
    expect(r.status === 200, `"expected" as a list is no expectation (${r.status})`);
    // the same expectation twice at the same moment: exactly one wins
    let exact = 0;
    for (let i = 0; i < 6; i++) {
      const cur = dataOf(await getMap(id), 'MINE2').deadline || '';
      const two = await Promise.all([inDays(20 + i), inDays(40 + i)].map((day) => route(boss, id, 'MINE2', { deadline: day }, { expected: { deadline: cur } })));
      const won = two.filter((x) => x.status === 200);
      const lost = two.filter((x) => x.status === 409 && x.json.code === 'expected_mismatch');
      if (won.length === 1 && lost.length === 1 && lost[0].json.current === won[0].json.node.data.deadline && dataOf(await getMap(id), 'MINE2').deadline === won[0].json.node.data.deadline) exact++;
      else console.log(`     round ${i}: ${two.map((x) => `${x.status}:${(x.json || {}).code || ''}`).join(' ')}`);
    }
    expect(exact === 6, `two parallel requests with the same expectation, 6 rounds: always one 200 and one 409 expected_mismatch carrying the winner's value (${exact}/6)`);
  }

  // ---------------------------------------------------------------------------------------------
  console.log('== 4) what follows a save: the same rows as after the old path ==');
  // an agent for the "step came up" trigger
  await api('PATCH', `/api/collections/users/records/${boss.id}`, { token: boss.token, body: { is_ai_manager: true } });
  boss.token = await inst.login(boss.email);
  {
    const r = await api('POST', '/api/kb/ai-agents/save', { token: boss.token, body: { name: 'bot', description: 'test', enabled: true, secret: 'tajemstvi-tajemstvi-tajemstvi-12', webhook_url: `http://host.docker.internal:${mock.port}/webhook/test` } });
    expect(r.status === 200, `the agent is saved (${r.status} ${JSON.stringify(r.json).slice(0, 120)})`);
    const r2 = await api('POST', '/api/kb/ai-agents/save', { token: boss.token, body: { name: 'bot2', description: 'test', enabled: true, secret: 'tajemstvi-tajemstvi-tajemstvi-34', webhook_url: `http://host.docker.internal:${mock.port}/webhook/test2` } });
    expect(r2.status === 200, `the second agent is saved (${r2.status})`);
  }
  const rows = async (collection, filter) => {
    const out = [];
    for (let page = 1; page < 20; page++) {
      const r = await api('GET', `/api/collections/${collection}/records?perPage=200&page=${page}&filter=${encodeURIComponent(filter)}`, { token: SU });
      const items = (r.json && r.json.items) || [];
      out.push(...items);
      if (items.length < 200) break;
    }
    return out;
  };
  const users = {};
  for (const u of [boss, me, other, stranger]) users[u.id] = u.email;
  // everything a save leaves behind, in a form two projects can be compared by
  const traces = async (mapId) => {
    const strip = (s) => String(s || '').split(mapId).join('<map>');
    const notes = (await rows('notifications', `map = "${mapId}"`).catch(() => []));
    const all = notes.length ? notes : (await rows('notifications', 'id != ""')).filter((n) => JSON.stringify(n).includes(mapId));
    return {
      notifications: all.map((n) => `${users[n.user] || n.user}|${n.type}|${n.node_id || ''}|${n.count || 1}|${strip(n.text)}`),
      changes: (await rows('map_changes', `map = "${mapId}"`)).map((c) => `${c.kind}|${c.item_id}|${c.field}|${c.from}|${c.to}|${c.actor_email}|${c.via ? c.via.replace(/rule:.*/, 'rule') : ''}`),
      ruleRuns: (await rows('rule_runs', `map = "${mapId}"`)).map((c) => `${c.status}|${c.trigger_type}|${c.node_id}`),
      agentRuns: (await rows('agent_runs', `map = "${mapId}"`)).map((c) => `${c.node_id}|${c.agent_name}|depth ${c.depth || 0}`),
      nodes: JSON.stringify(((await getMap(mapId)).nodes || []).map((n) => ({ id: n.id, type: n.type, data: n.data }))),
    };
  };
  // one scenario = two identical projects; `steps` run on both (once the old way, once the route)
  let traceSample = null;
  const scenario = async (label, build, steps, check) => {
    const made = { legacy: null, route: null };
    const out = {};
    for (const path of ['legacy', 'route']) {
      const b = build();
      const id = await createMap(boss, 'Follow-ups', b.nodes, b.edges);
      await share(boss, id, { action: 'share', email: me.email, permission: 'edit', quiet: true });
      await share(boss, id, { action: 'share', email: other.email, permission: 'work', quiet: true });
      if (b.rules) for (const rule of b.rules) {
        const rr = await api('POST', '/api/collections/automation_rules/records', { token: SU, body: Object.assign({ map: id, enabled: true }, rule) });
        if (rr.status !== 200) throw new Error(`rule: ${rr.status} ${JSON.stringify(rr.json).slice(0, 200)}`);
      }
      if (b.prepare) await b.prepare(id);
      const statuses = [];
      for (const s of steps) {
        const r = await (path === 'legacy' ? legacy : route)(s.who, id, s.node, s.data, s.more);
        statuses.push(r.status);
        if (s.wait) await sleep(s.wait);
      }
      await sleep(250);
      made[path] = id;
      out[path] = Object.assign(await traces(id), { statuses });
    }
    const L = out.legacy, R = out.route;
    if (!traceSample && R.notifications.length) traceSample = R.notifications[0];
    const diff = [];
    for (const k of ['notifications', 'changes', 'ruleRuns', 'agentRuns']) {
      if (!same(L[k], R[k])) diff.push(`${k}: old ${JSON.stringify(sorted(L[k]))} × route ${JSON.stringify(sorted(R[k]))}`);
    }
    if (L.nodes !== R.nodes) diff.push(`stored steps differ: old ${L.nodes} × route ${R.nodes}`);
    if (JSON.stringify(L.statuses.map((s) => s < 300)) !== JSON.stringify(R.statuses.map((s) => s < 300))) diff.push(`answers: old ${L.statuses} × route ${R.statuses}`);
    expect(diff.length === 0, `${label}: the route leaves the same notifications (${R.notifications.length}), change log (${R.changes.length}), rule runs (${R.ruleRuns.length}), agent runs (${R.agentRuns.length}) and steps as the old path${diff.length ? ' — ' + diff.join(' ‖ ') : ''}`);
    if (check) check(R, L, made);
    return R;
  };
  const has = (list, part) => list.some((x) => x.includes(part));

  await scenario('a new solver', () => ({ nodes: [apex('F'), node('A', 'Step A', { owner: '' })], edges: [{ id: 'e1', source: 'R', target: 'A' }] }),
    [{ who: boss, node: 'A', data: { owner: other.email } }],
    (R) => {
      expect(has(R.notifications, `${other.email}|node_assigned|`), `the new solver is told about the assignment (${JSON.stringify(R.notifications)})`);
      expect(has(R.changes, '|A|owner|'), `the change of the solver is in the change log (${JSON.stringify(R.changes)})`);
    });
  await scenario('the last sub-step done → the waiting step may start', () => ({
    nodes: [apex('F'), node('P', 'Parent', { owner: other.email, waitForChildren: true }), node('C', 'Child', { owner: me.email })],
    edges: [{ id: 'e1', source: 'R', target: 'P' }, { id: 'e2', source: 'P', target: 'C' }] }),
  [{ who: boss, node: 'C', data: { status: 'done' } }],
  (R) => {
    expect(R.notifications.some((n) => n.startsWith(`${other.email}|`) && n.includes('|P|')), `the solver of the unblocked step is told (${JSON.stringify(R.notifications)})`);
    expect(has(R.changes, '|C|status|'), 'the status change is in the change log');
  });
  await scenario('somebody else\'s step changed (brief and due date)', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: other.email, deadline: inDays(5), description: 'old brief' })],
    edges: [{ id: 'e1', source: 'R', target: 'A' }] }),
  [{ who: boss, node: 'A', data: { description: 'a new brief', deadline: inDays(9) } }],
  (R) => expect(R.notifications.some((n) => n.startsWith(`${other.email}|`)), `the solver is told that their step changed (${JSON.stringify(R.notifications)})`));
  await scenario('assigned work done by its solver (no edit level)', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: other.email, deadline: inDays(5) })],
    edges: [{ id: 'e1', source: 'R', target: 'A' }] }),
  [{ who: other, node: 'A', data: { status: 'done' } }],
  (R) => {
    expect(R.statuses[0] === 200, `the solver's tick is accepted (${R.statuses[0]})`);
    expect(R.notifications.some((n) => n.startsWith(`${boss.email}|`)), `the assigner is told the work is done (${JSON.stringify(R.notifications)})`);
    expect(has(R.changes, `|A|status|todo|done|${other.email}|`), 'the tick is logged under the solver');
  });
  await scenario('a request for automation, then the automation written', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: me.email })], edges: [{ id: 'e1', source: 'R', target: 'A' }] }),
  [{ who: me, node: 'A', data: { automationWanted: true, automationNote: 'please automate' } },
    { who: boss, node: 'A', data: { executorKind: 'automation', executorName: 'no-such-agent' } }],
  (R) => {
    const d = JSON.parse(R.nodes).find((n) => n.id === 'A').data;
    expect(d.automationWanted === false && d.executorKind === 'automation', `the request is dropped once the automation is written (${JSON.stringify({ w: d.automationWanted, k: d.executorKind, by: d.automationRequestedBy })})`);
    expect(R.notifications.some((n) => n.startsWith(`${boss.email}|`)), `the manager of the agents is told about the request (${JSON.stringify(R.notifications)})`);
    expect(R.notifications.some((n) => n.startsWith(`${me.email}|`)), 'the requester is told the automation runs');
  });
  await scenario('a request for automation is stamped with its author', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: other.email })], edges: [{ id: 'e1', source: 'R', target: 'A' }] }),
  [{ who: me, node: 'A', data: { automationWanted: true, automationNote: 'x', automationRequestedBy: 'forged@nu.cz' } }],
  (R) => expect(JSON.parse(R.nodes).find((n) => n.id === 'A').data.automationRequestedBy === me.email, 'the author of the request is the signed-in person, not what the client sent'));
  await scenario('the first due date stamps the assigner; a forged one is ignored', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: other.email })], edges: [{ id: 'e1', source: 'R', target: 'A' }] }),
  [{ who: me, node: 'A', data: { deadline: inDays(7), assignedBy: 'forged@nu.cz' } },
    { who: me, node: 'A', data: { deadline: inDays(8) } }],
  (R) => {
    expect(JSON.parse(R.nodes).find((n) => n.id === 'A').data.assignedBy === me.email, 'the assigner is the person who set the due date');
    expect(R.statuses[1] === 200, `the assigner then changes their own due date (${R.statuses[1]})`);
  });
  await scenario('a request for another due date is settled by the change of the due date', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: other.email, deadline: inDays(5), assignedBy: boss.email })],
    edges: [{ id: 'e1', source: 'R', target: 'A' }],
    prepare: async (id) => {
      const r = await api('POST', '/api/kb/deadline-requests', { token: other.token, body: { mapId: id, nodeId: 'A', action: 'request', date: inDays(10), note: 'late' } });
      if (r.status !== 200) throw new Error(`deadline request: ${r.status}`);
    } }),
  [{ who: boss, node: 'A', data: { deadline: inDays(10) } }],
  (R) => {
    const d = JSON.parse(R.nodes).find((n) => n.id === 'A').data;
    expect(d.deadlineChangeWanted === '' && d.deadline === inDays(10), 'the request is closed and the due date changed');
    expect(R.notifications.filter((n) => n.startsWith(`${other.email}|`)).length >= 1, `the requester is told (${JSON.stringify(R.notifications)})`);
  });
  await scenario('a rule "done → hand over + tell the owner"', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: me.email })], edges: [{ id: 'e1', source: 'R', target: 'A' }],
    rules: [{ name: 'Done → hand over', trigger: { type: 'node_status_changed', status: 'done' }, actions: [{ type: 'set_owner', owner: other.email }, { type: 'notify', to: 'map_owner', message: 'step finished' }] }] }),
  [{ who: me, node: 'A', data: { status: 'done' } }],
  (R) => {
    expect(R.ruleRuns.length === 1 && R.ruleRuns[0].startsWith('ok|node_status_changed|A'), `the rule ran once (${JSON.stringify(R.ruleRuns)})`);
    expect(JSON.parse(R.nodes).find((n) => n.id === 'A').data.owner === other.email, 'the rule handed the step over');
    expect(has(R.notifications, '|rule_notice|'), 'the rule\'s notice arrived');
    expect(has(R.changes, '|A|status|todo|done|'), `the tick that fired the rule is in the change log (${JSON.stringify(R.changes)})`);
  });
  await scenario('a rule "status in progress → set a due date" after a change of another field does not run', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: me.email })], edges: [{ id: 'e1', source: 'R', target: 'A' }],
    rules: [{ name: 'Started', trigger: { type: 'node_status_changed', status: 'in_progress' }, actions: [{ type: 'notify', to: 'map_owner', message: 'started' }] }] }),
  [{ who: me, node: 'A', data: { title: 'Renamed' } }, { who: me, node: 'A', data: { status: 'in_progress' } }, { who: me, node: 'A', data: { plannedOn: inDays(1) } }],
  (R) => expect(R.ruleRuns.length === 1, `one run for the one status change, none for the rename and the plan (${R.ruleRuns.length})`));
  const callsBefore = webhookCalls;
  await scenario('a step of an agent comes up (status "in progress")', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: boss.email, executorKind: 'automation', executorName: 'bot' })],
    edges: [{ id: 'e1', source: 'R', target: 'A' }] }),
  [{ who: boss, node: 'A', data: { status: 'in_progress' }, wait: 600 }],
  (R) => expect(R.agentRuns.length === 1 && R.agentRuns[0] === 'A|bot|depth 0', `the agent's run is queued (${JSON.stringify(R.agentRuns)})`));
  expect(await waitFor(() => webhookCalls - callsBefore === 2), `the agent's webhook was called once per path (${webhookCalls - callsBefore} calls for the two projects)`);
  await scenario('a rule hands the step to an agent\'s step owner and the agent is started once', () => ({
    nodes: [apex('F'), node('W', 'Waiting bot step', { owner: boss.email, waitForChildren: true, executorKind: 'automation', executorName: 'bot' }), node('C', 'Child', { owner: me.email })],
    edges: [{ id: 'e1', source: 'R', target: 'W' }, { id: 'e2', source: 'W', target: 'C' }],
    rules: [{ name: 'Unblocked', trigger: { type: 'node_unblocked' }, actions: [{ type: 'notify', to: 'map_owner', message: 'unblocked' }] }] }),
  [{ who: me, node: 'C', data: { status: 'done' }, wait: 600 }],
  (R) => {
    expect(R.agentRuns.length === 1 && R.agentRuns[0] === 'W|bot|depth 0', `the unblocked agent step is started once (${JSON.stringify(R.agentRuns)})`);
    expect(R.ruleRuns.length === 1, `the "unblocked" rule ran once (${JSON.stringify(R.ruleRuns)})`);
  });
  // The order "the step's own agent × a rule starting another agent on the same step": the update
  // hook queues the step's agent BEFORE the rules, so the rule's agent finds a run open and is not
  // queued. The control first: without an agent of its own the rule's agent IS queued (depth 1).
  const startBot2 = [{ name: 'Started → bot2', created_by: boss.email, trigger: { type: 'node_status_changed', status: 'in_progress' }, actions: [{ type: 'run_agent', agent_name: 'bot2' }] }];
  await scenario('a rule starts an agent on a person\'s step', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: boss.email })], edges: [{ id: 'e1', source: 'R', target: 'A' }], rules: startBot2 }),
  [{ who: boss, node: 'A', data: { status: 'in_progress' }, wait: 600 }],
  (R) => expect(R.agentRuns.length === 1 && R.agentRuns[0] === 'A|bot2|depth 1', `the rule's agent is queued, one level deep (${JSON.stringify(R.agentRuns)})`));
  await scenario('the step\'s own agent × a rule starting another agent on the same step', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: boss.email, executorKind: 'automation', executorName: 'bot' })],
    edges: [{ id: 'e1', source: 'R', target: 'A' }], rules: startBot2 }),
  [{ who: boss, node: 'A', data: { status: 'in_progress' }, wait: 600 }],
  (R, L) => {
    expect(R.agentRuns.length === 1 && R.agentRuns[0] === 'A|bot|depth 0', `the step's own agent runs and the rule's agent is not queued — the hook's order (route ${JSON.stringify(R.agentRuns)}, old path ${JSON.stringify(L.agentRuns)})`);
    expect(R.ruleRuns.length === 1, `the rule itself ran once (${JSON.stringify(R.ruleRuns)})`);
  });
  await scenario('the same values again — nothing happens', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: other.email, status: 'in_progress' })], edges: [{ id: 'e1', source: 'R', target: 'A' }] }),
  [{ who: boss, node: 'A', data: { status: 'in_progress', owner: other.email } }],
  // (the one notification is the assignment from the creation of the project, on both paths)
  (R) => expect(R.notifications.length === 1 && R.changes.length === 0, `no new notification and no change-log row for a change that changes nothing (${R.notifications.length}, ${R.changes.length})`));
  await scenario('the main goal edited from the step window', () => ({
    nodes: [apex('F'), node('A', 'Step A', {})], edges: [{ id: 'e1', source: 'R', target: 'A' }] }),
  [{ who: boss, node: 'R', data: { nodeType: 'apex', goalType: '', apexText: 'A new main goal', title: 'A new main goal', description: '', status: 'in_progress', color: '', icon: '🎯', deadline: inDays(30), owner: me.email }, more: { type: 'apexNode' } }],
  (R) => {
    const a = JSON.parse(R.nodes).find((n) => n.id === 'R');
    expect(a.type === 'apexNode' && a.data.apexText === 'A new main goal' && a.data.owner === me.email, 'the main goal carries the new text, solver and due date');
  });
  await scenario('Undo of a row action = the opposite action by the same route', () => ({
    nodes: [apex('F'), node('A', 'Step A', { owner: other.email, status: 'in_progress', plannedOn: inDays(2) })], edges: [{ id: 'e1', source: 'R', target: 'A' }] }),
  [{ who: other, node: 'A', data: { status: 'done' } }, { who: other, node: 'A', data: { status: 'in_progress' } },
    { who: boss, node: 'A', data: { plannedOn: inDays(1) } }, { who: boss, node: 'A', data: { plannedOn: inDays(2) } }],
  (R) => {
    const d = JSON.parse(R.nodes).find((n) => n.id === 'A').data;
    expect(d.status === 'in_progress' && d.plannedOn === inDays(2), 'done → back, plan → back: the step is exactly as before');
  });
  console.log(`     a notification row as compared: ${traceSample}`);

  // ---------------------------------------------------------------------------------------------
  console.log('== 5) concurrency: 24 parallel changes of different fields in one project ==');
  {
    const N = 30;
    const nodes = [apex('Concurrent')];
    const edges = [];
    for (let i = 0; i < N; i++) { nodes.push(node(`k${i}`, `Step ${i}`, { owner: i % 2 ? me.email : other.email })); edges.push({ id: `e${i}`, source: 'R', target: `k${i}` }); }
    const id = await createMap(boss, 'Concurrent', nodes, edges);
    await share(boss, id, { action: 'share', email: me.email, permission: 'edit', quiet: true });
    await share(boss, id, { action: 'share', email: other.email, permission: 'work', quiet: true });
    const change = (i) => [
      { status: 'done' }, { plannedOn: inDays(1) }, { title: `Renamed ${i}` }, { owner: boss.email }, { icon: '🚀' }, { description: `brief ${i}` },
    ][i % 6];
    const v0 = (await getMap(id)).updated;
    const res = await Promise.all(Array.from({ length: 24 }, (_, i) => route(i % 2 ? me : boss, id, `k${i}`, change(i))));
    const ok = res.filter((r) => r.status === 200).length;
    expect(ok === 24, `24 parallel changes of 6 different fields on 24 steps: all answered 200 (${ok}; others: ${res.filter((r) => r.status !== 200).map((r) => r.status + ':' + (r.json && r.json.code)).join(',')})`);
    const rec = await getMap(id);
    let stored = 0;
    for (let i = 0; i < 24; i++) {
      const c = change(i); const k = Object.keys(c)[0];
      if (dataOf(rec, `k${i}`)[k] === c[k]) stored++;
    }
    expect(stored === 24, `all 24 changes are stored — 24 changes = 24 changes (${stored})`);
    const versions = new Set(res.map((r) => r.json && r.json.updated));
    expect(versions.size === 24 && !versions.has(v0), `24 different versions of the project (${versions.size})`);
    const untouched = Array.from({ length: N - 24 }, (_, j) => dataOf(rec, `k${24 + j}`)).every((d) => d.status === 'todo' && d.title.startsWith('Step '));
    expect(untouched, 'the steps nobody touched stay as they were');

    // different fields of ONE step at the same moment
    const one = await Promise.all([
      route(boss, id, 'k29', { status: 'in_progress' }), route(me, id, 'k29', { plannedOn: inDays(2) }), route(boss, id, 'k29', { title: 'One step, many hands' }),
      route(me, id, 'k29', { icon: '⭐' }), route(boss, id, 'k29', { description: 'together' }), route(me, id, 'k29', { color: '#00ff00' }),
    ]);
    const d = dataOf(await getMap(id), 'k29');
    expect(one.every((r) => r.status === 200) && d.status === 'in_progress' && d.plannedOn === inDays(2) && d.title === 'One step, many hands' && d.icon === '⭐' && d.description === 'together' && d.color === '#00ff00',
      `6 parallel changes of 6 fields of ONE step: all six stay (${one.map((r) => r.status).join(',')})`);

    // the route against the status route and against collaborators ticking their own work
    const mix = await Promise.all(Array.from({ length: 24 }, (_, i) => (i % 3 === 0
      ? api('POST', '/api/kb/node-status', { token: boss.token, body: { mapId: id, nodeId: `k${i}`, status: 'in_progress' } })
      : i % 3 === 1 ? route(me, id, `k${i}`, { status: 'in_progress' })
        : route(i % 2 ? me : other, id, `k${i}`, { status: 'in_progress' }))));
    const rec2 = await getMap(id);
    const inProgress = Array.from({ length: 24 }, (_, i) => dataOf(rec2, `k${i}`).status).filter((s) => s === 'in_progress').length;
    expect(mix.every((r) => r.status === 200) && inProgress === 24, `24 parallel status changes by three people over two routes: 24 stored (${inProgress}; answers ${[...new Set(mix.map((r) => r.status))].join(',')})`);
    const logged = (await rows('map_changes', `map = "${id}" && field = "status" && to = "in_progress"`)).length;
    expect(logged === 25, `each of them is in the change log once (${logged} rows for 24 + 1 changes)`);

    // the editor's PATCH with a stale version against a row action: nothing silently overwritten
    const stale = await getMap(id, boss.token);
    const r1 = await route(me, id, 'k0', { title: 'Changed by a row action' });
    const r2 = await api('PATCH', `/api/collections/goalmaps/records/${id}`, { token: boss.token, body: { nodes: stale.nodes.map((n) => (n.id === 'k1' ? Object.assign({}, n, { data: Object.assign({}, n.data, { title: 'Editor' }) }) : n)), base_updated: stale.updated } });
    expect(r1.status === 200 && r2.status === 409 && dataOf(await getMap(id), 'k0').title === 'Changed by a row action', `an editor save based on the state before the row action gets 409 and overwrites nothing (${r1.status}, ${r2.status})`);
  }

  console.log('   — a row action against the editor\'s save of the whole project, with a rule and an agent —');
  {
    // The editor's PATCH of the record does not wait for the lock of the route, so a row action
    // can find the project changed between its read and its write: it must start again (the retry
    // inside withMapWrite) and still leave every follow-up exactly once.
    const N = 12;
    const nodes = [apex('Race')];
    const edges = [];
    for (let i = 0; i < N; i++) {
      nodes.push(node(`r${i}`, `Step ${i}`, Object.assign({ owner: me.email }, i === 0 ? { owner: boss.email, executorKind: 'automation', executorName: 'bot' } : {})));
      edges.push({ id: `e${i}`, source: 'R', target: `r${i}` });
    }
    nodes.push(node('ed', 'The editor writes here', { owner: boss.email }));
    edges.push({ id: 'e-ed', source: 'R', target: 'ed' });
    const id = await createMap(boss, 'Race', nodes, edges);
    await share(boss, id, { action: 'share', email: me.email, permission: 'edit', quiet: true });
    for (const rule of [
      { name: 'Started', created_by: boss.email, trigger: { type: 'node_status_changed', status: 'in_progress' }, actions: [{ type: 'notify', to: 'map_owner', message: 'started' }] },
      { name: 'Done', created_by: boss.email, trigger: { type: 'node_status_changed', status: 'done' }, actions: [{ type: 'set_deadline', relative_days: 3 }] },
    ]) {
      const rr = await api('POST', '/api/collections/automation_rules/records', { token: SU, body: Object.assign({ map: id, enabled: true }, rule) });
      if (rr.status !== 200) throw new Error(`rule: ${rr.status} ${JSON.stringify(rr.json).slice(0, 200)}`);
    }
    // every row action goes out around an editor's save of the whole project based on the state
    // read just before: whichever lands first, the other must cope (the route starts again on the
    // fresh state, the editor's save is merged or refused as stale). The editor's save is slower,
    // so the row action starts 0–44 ms AFTER it — somewhere in that sweep the save lands exactly
    // between the route's read and its write (from outside the three outcomes look the same:
    // what is asserted is that none of them loses a change or doubles a follow-up).
    let editorSaves = 0, editorConflicts = 0, lastEditorTitle = '', k = 0;
    const withEditor = async (rowAction) => {
      const cur = await getMap(id, boss.token);
      const title = `Editor ${++k}`;
      const [r, p] = await Promise.all([sleep((k * 4) % 48).then(rowAction), api('PATCH', `/api/collections/goalmaps/records/${id}`, { token: boss.token,
        body: { nodes: cur.nodes.map((n) => (n.id === 'ed' ? Object.assign({}, n, { data: Object.assign({}, n.data, { title }) }) : n)), edges: cur.edges, base_updated: cur.updated } })]);
      if (p.status === 200) { editorSaves++; lastEditorTitle = title; } else editorConflicts++;
      return r;
    };
    // every step started (rule 1 notifies, step r0 starts its agent), then finished (rule 2)
    const started = [], finished = [];
    for (let i = 0; i < N; i++) started.push(await withEditor(() => route(i % 2 ? me : boss, id, `r${i}`, { status: 'in_progress' })));
    for (let i = 1; i < N; i++) finished.push(await withEditor(() => route(i % 2 ? me : boss, id, `r${i}`, { status: 'done' })));
    // …and a burst: three row actions and an editor's save at the same moment, four times
    for (let w = 0; w < 4; w++) {
      const rs = await withEditor(() => Promise.all([0, 1, 2].map((j) => route(me, id, `r${1 + ((w * 3 + j) % (N - 1))}`, { icon: ['🚀', '⭐', '🔥', '✅'][w] }))));
      finished.push(...rs);
    }
    await sleep(400);
    const answers = started.concat(finished).map((r) => r.status);
    expect(answers.every((x) => x === 200), `${N} starts, ${N - 1} finishes and 12 icons by the route, each racing an editor's save of the whole project (${editorSaves} of those saved, ${editorConflicts} refused as stale): all 200 (${[...new Set(answers)].join(',')})`);
    expect(editorSaves >= 3, `the editor really saved in between (${editorSaves} saves)`);
    const rec = await getMap(id);
    const lost = [];
    for (let i = 1; i < N; i++) { const d = dataOf(rec, `r${i}`); if (d.status !== 'done' || !d.deadline || !d.icon) lost.push(`r${i}:${d.status}/${d.deadline || 'no due date'}`); }
    if (dataOf(rec, 'r0').status !== 'in_progress') lost.push(`r0:${dataOf(rec, 'r0').status}`);
    expect(lost.length === 0, `no change lost: every step holds its last status and the due date of the rule${lost.length ? ' — ' + lost.join(', ') : ''}`);
    expect(dataOf(rec, 'ed').title === lastEditorTitle, `the editor's last accepted save is stored as well (${dataOf(rec, 'ed').title} = ${lastEditorTitle})`);
    const perNode = (list, key) => { const c = {}; for (const x of list) c[key(x)] = (c[key(x)] || 0) + 1; return c; };
    const once = (counts, keys) => keys.every((k) => counts[k] === 1) && Object.keys(counts).length === keys.length;
    const ids = Array.from({ length: N }, (_, i) => `r${i}`);
    const runs = await rows('rule_runs', `map = "${id}"`);
    const startRuns = perNode(runs.filter((r) => r.trigger_type === 'node_status_changed' && r.rule_name === 'Started'), (r) => r.node_id);
    const doneRuns = perNode(runs.filter((r) => r.rule_name === 'Done'), (r) => r.node_id);
    expect(once(startRuns, ids) && once(doneRuns, ids.slice(1)) && runs.every((r) => r.status === 'ok'), `each rule ran exactly once per step (started ${JSON.stringify(startRuns)}, done ${JSON.stringify(doneRuns)})`);
    const log = await rows('map_changes', `map = "${id}" && field = "status"`);
    expect(once(perNode(log.filter((c) => c.to === 'in_progress'), (c) => c.item_id), ids) && once(perNode(log.filter((c) => c.to === 'done'), (c) => c.item_id), ids.slice(1)), `each status change is in the change log exactly once (${log.length} rows for ${2 * N - 1} changes)`);
    const notices = (await rows('notifications', 'type = "rule_notice"')).filter((n) => JSON.stringify(n).includes(id));
    expect(once(perNode(notices, (n) => n.node_id), ids), `the rule's notice came exactly once per started step (${notices.length} for ${N})`);
    const agentRuns = await rows('agent_runs', `map = "${id}"`);
    expect(agentRuns.length === 1 && agentRuns[0].node_id === 'r0', `the agent's step was started exactly once (${agentRuns.length})`);
  }

  // ---------------------------------------------------------------------------------------------
  console.log('== 6) malformed requests and a project the strict writer refuses ==');
  {
    const b = baseline('Shape');
    b.nodes.push({ id: 'NOTE', type: 'note', position: { x: 0, y: 0 }, width: 200, height: 100, data: { text: 'a note', color: '' } });
    const id = await createMap(boss, 'Shape', b.nodes, b.edges);
    const v = (await getMap(id)).updated;
    const bad = async (body, label, status, code) => {
      const r = await api('POST', '/api/kb/node-update', { token: boss.token, body: Object.assign({ mapId: id, nodeId: 'MINE' }, body) });
      expect(r.status === status && (r.json || {}).code === code, `${label} → ${status} ${code} (${r.status} ${(r.json || {}).code})`);
    };
    await bad({ data: [1, 2] }, 'data as a list', 400, 'bad_request');
    await bad({ data: 'status=done' }, 'data as text', 400, 'bad_request');
    await bad({ data: {} }, 'nothing to change', 400, 'bad_request');
    await bad({}, 'no data at all', 400, 'bad_request');
    await bad({ data: { status: 'done' }, type: 'note' }, 'a step turned into a note', 400, 'bad_request');
    await bad({ data: { status: 'done' }, nodeId: 'NOPE' }, 'an unknown step', 404, 'node_not_found');
    await bad({ data: { text: 'x' }, nodeId: 'NOTE' }, 'a note is not a step', 404, 'node_not_found');
    await bad({ data: { status: 'done' }, mapId: 'aaaaaaaaaaaaaaa' }, 'an unknown project', 404, 'map_not_found');
    await bad({ data: { status: 'done' }, mapId: '../../etc' }, 'a project id that is no id', 404, 'map_not_found');
    await bad({ data: { status: { evil: 1 } } }, 'a status that is an object', 400, 'bad_request');
    await bad({ data: { status: ['done'] } }, 'a status that is a list', 400, 'bad_request');
    await bad({ data: { status: 'finished' } }, 'a status that does not exist', 400, 'bad_request');
    await bad({ data: { status: '' } }, 'an empty status', 400, 'bad_request');
    await bad({ data: { title: 'x', status: 7 } }, 'a number as a status next to another field', 400, 'bad_request');
    expect((await getMap(id)).updated === v, 'none of the refused requests wrote into the project');
    // a body over 1 MB is refused by the route's body limit before anything is parsed (on a
    // connection of its own: the server stops reading and the connection is of no use afterwards)
    const big = await new Promise((resolve) => {
      const body = JSON.stringify({ mapId: id, nodeId: 'MINE', data: { description: 'x'.repeat(1100000) } });
      const u = new URL(`${inst.base}/api/kb/node-update`);
      const rq = require('http').request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', agent: false,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Authorization: boss.token, Connection: 'close' } }, (res) => { res.resume(); resolve(res.statusCode); });
      rq.on('error', (err) => resolve(`error ${err.code}`));
      rq.end(body);
    });
    expect(big === 413 && (await getMap(id)).updated === v, `a body over 1 MB → 413, nothing written (${big})`);
    // lengths are cut and unknown fields dropped, as on every other path
    let r = await route(boss, id, 'MINE', { title: 'T'.repeat(900), description: 'D'.repeat(20000), icon: '🚀'.repeat(40), hacked: 'x', position: { x: 1 } });
    const d = dataOf(await getMap(id), 'MINE');
    expect(r.status === 200 && d.title.length === 500 && d.description.length === 10000 && Array.from(d.icon).length === 16 && d.hacked === undefined && d.position === undefined,
      `lengths are cut and unknown fields dropped (${r.status}; title ${d.title.length}, description ${d.description.length}, icon ${Array.from(d.icon).length})`);
    const n = nodeOf(await getMap(id), 'MINE');
    expect(n.position.x === 0 && n.position.y === 200, 'the position of the step on the map is not touched');
    // the apex cannot be turned into a plain step
    r = await route(boss, id, 'R', { nodeType: 'normal' }, { type: 'goalNode' });
    expect(r.status === 400, `the main goal cannot be turned into a plain step (${r.status} ${JSON.stringify(r.json).slice(0, 100)})`);

    // A project whose STORED data the strict writer refuses (the same step id twice, a second
    // parent, a cycle). The update hook only refuses new damage, so the old path keeps saving such a
    // project; the route writes nothing and sends the client there with code "legacy_save".
    // The damage is written straight into the database — the API (rightly) does not let it in.
    const sql = (q) => inst.exec(`sqlite3 /app/pb_data/data.db "${q}"`);
    const DAMAGE = {
      'the same step id twice': (mid) => sql(`UPDATE goalmaps SET nodes = json_insert(nodes, '$[#]', json(json_extract(nodes, '$[1]'))) WHERE id = '${mid}'`),
      'a step with two parents': (mid) => sql(`UPDATE goalmaps SET edges = json_insert(edges, '$[#]', json_object('id', 'e-second', 'source', 'OTHER', 'target', 'MINE')) WHERE id = '${mid}'`),
      'a cycle': (mid) => sql(`UPDATE goalmaps SET edges = json_insert(json_remove(edges, '$[0]'), '$[#]', json_object('id', 'e-c1', 'source', 'OTHER', 'target', 'MINE'), '$[#]', json_object('id', 'e-c2', 'source', 'MINE', 'target', 'OTHER')) WHERE id = '${mid}'`),
    };
    for (const label of Object.keys(DAMAGE)) {
      const sound = baseline(label);
      const mid = await createMap(boss, label, sound.nodes, sound.edges);
      DAMAGE[label](mid);
      const stored = await getMap(mid);
      const damagedNow = label === 'the same step id twice' ? stored.nodes.filter((n) => n.id === 'MINE').length === 2
        : label === 'a step with two parents' ? stored.edges.filter((e) => e.target === 'MINE').length === 2
          : stored.edges.some((e) => e.source === 'MINE' && e.target === 'OTHER') && stored.edges.some((e) => e.source === 'OTHER' && e.target === 'MINE');
      expect(damagedNow, `${label}: the damaged project is stored (${stored.nodes.length} steps, ${stored.edges.length} links)`);
      const r3 = await route(boss, mid, 'MINE2', { status: 'done' });
      expect(r3.status === 400 && (r3.json || {}).code === 'legacy_save', `${label}: the route answers "take the old path" (${r3.status} ${(r3.json || {}).code})`);
      const kept = await getMap(mid);
      expect(dataOf(kept, 'MINE2').status === 'todo' && kept.updated === stored.updated, '…and wrote nothing');
      const r4 = await legacy(boss, mid, 'MINE2', { status: 'done' });
      expect(r4.status === 200 && dataOf(await getMap(mid), 'MINE2').status === 'done', `…and the old path still saves it (${r4.status} ${JSON.stringify(r4.json || {}).slice(0, 120)})`);
    }
  }
});
