// What follows a stored change of a project is ONE list (helpers.js afterMapSave), whichever way the change
// was saved: the map editor (PATCH of the record), the row actions (/node-update, /node-status, /node-add),
// the public API, the callback of an agent, a rule. Each way used to carry its own copy of the list and the
// copies had drifted apart:
//  - a rule that gave a step to somebody else told nobody and did not let the new solver into the project;
//  - a rule that finished the last sub-step left the waiting person, and the waiting agent, without a word —
//    in two of the four ways of ticking the step before it;
//  - deleting the last open sub-step through the API did not start the agent that waited for it;
//  - two agents started each other through rules without an end.
// The ways are compared with each other here: the next one that leaves a step of the list out turns this red.
const H = require('./_harness');
const { expect, waitFor } = H;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

H.beh(async () => {
  const hooks = []; // what the agents received
  const mock = await H.httpMock((req, res, body) => {
    try { hooks.push(JSON.parse(body)); } catch { hooks.push({}); }
    res.statusCode = req.url === '/broken' ? 500 : 200;
    res.setHeader('Content-Type', 'application/json');
    setTimeout(() => res.end('{"accepted":true}'), req.url === '/slow' ? 4000 : 0);
  });
  const inst = await H.startInstance({ slug: 'after-save', addHostGateway: true, env: { FLOWMAP_PUBLIC_URL: 'https://kb.example.com',
    KB_NOTIFY_DAILY_CAP: 1000, KB_NOTIFY_EMAIL_DAILY_CAP: 100 } }); // three people get far more notices here than anybody would in a day
  const { api } = inst;
  const who = {}; // account id → the name used below
  for (const name of ['boss', 'worker', 'other']) who[(await inst.register(`${name}@example.com`, { name })).json.id] = name;
  const BOSS = await inst.login('boss@example.com'), OTHER = await inst.login('other@example.com');
  const su = await inst.superuser();
  const key = (await api('POST', '/api/kb/api-keys', { token: BOSS, body: { label: 'suite', scope: 'read_write' } })).json.token;
  for (const [name, path, more] of [['Robot', 'hook'], ['Robot 2', 'hook'], ['Robot broken', 'broken'], ['Robot slow', 'slow'], ['Robot off', 'hook', { enabled: false }], ['Robot of others', 'hook', { allowed_emails: ['other@example.com'] }]]) {
    const r = await api('POST', '/api/kb/ai-agents/save', { token: BOSS, body: { name, enabled: true, secret: 'agent-secret', webhook_url: `${mock.base}/${path}`, ...more } });
    if (r.status !== 200) throw new Error(`agent ${name}: ${r.status} ${JSON.stringify(r.json)}`);
  }

  // ---------- projects, what a change caused, the ways of making it ----------
  const node = (id, data, i) => ({ id, type: 'goalNode', position: { x: i * 320, y: 150 }, data: { title: id, status: 'todo', ...data } });
  const APEX = { id: 'apex', type: 'apexNode', position: { x: 0, y: 0 }, data: { title: 'Goal', apexText: 'Goal' } };
  const project = async (steps, links) => {
    const nodes = [APEX]
      .concat(Object.keys(steps).map((id, i) => node(id, steps[id], i)));
    const r = await api('POST', '/api/collections/goalmaps/records', { token: BOSS, body: {
      title: 'Project', nodes, edges: links.map(([s, t]) => ({ id: `${s}-${t}`, source: s, target: t })) } });
    if (r.status !== 200) throw new Error(`project: ${r.status} ${JSON.stringify(r.json)}`);
    return r.json.id;
  };
  const rule = async (map, on, actions, name = 'Handover', trigger = { type: 'node_status_changed', status: 'done' }) => {
    const r = await api('POST', '/api/kb/rules/save', { token: BOSS, body: { map, name, node_id: on, enabled: true, trigger, actions } });
    if (r.status !== 200) throw new Error(`rule: ${r.status} ${JSON.stringify(r.json)}`);
  };
  const read = async (map) => (await api('GET', `/api/collections/goalmaps/records/${map}`, { token: su })).json;
  const data = async (map, id) => (await read(map)).nodes.find((n) => n.id === id).data;
  const rows = async (collection, map) => (await api('GET', `/api/collections/${collection}/records?perPage=200&sort=created&filter=${encodeURIComponent(`map="${map}"`)}`, { token: su })).json.items;
  // told: "<who> <type>" of every new notice about a step, "×2" when it was said twice (the bell merges it into one row); texts: "<who>: <text>"; runs: "<step> <agent>" of every new run
  const caused = async (map, act) => {
    const known = {};
    for (const c of ['notifications', 'agent_runs']) for (const x of await rows(c, map)) known[x.id] = true;
    const r = await act();
    const notices = (await rows('notifications', map)).filter((x) => !known[x.id] && /^node_/.test(x.type));
    return { http: r.status, body: r.json, told: notices.map((x) => `${who[x.user]} ${x.type}${x.count > 1 ? ` ×${x.count}` : ''}`).sort(),
      texts: notices.map((x) => `${who[x.user]}: ${x.text}`),
      runs: (await rows('agent_runs', map)).filter((x) => !known[x.id]).map((x) => `${x.node_id} ${x.agent_name}`).sort() };
  };
  const editor = (map, change) => async () => {
    const m = await read(map);
    return api('PATCH', `/api/collections/goalmaps/records/${map}`, { token: BOSS, body: { base_updated: m.updated, nodes: m.nodes, edges: m.edges, ...change(m) } });
  };
  const set = (map, id, patch) => editor(map, (m) => ({ nodes: m.nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)) }));
  const v1 = (map, path, body) => async () => api('POST', `/api/kb/v1/maps/${map}${path}`, { bearer: key, body: { base_updated: (await read(map)).updated, ...body } });
  const row = (path, body) => () => api('POST', `/api/kb/${path}`, { token: BOSS, body });
  const callback = (hook) => () => api('POST', '/api/kb/agent-callback', { body: { run_id: hook.run_id, run_token: hook.run_token, status: 'done' } });
  const hookFor = (map, id, from) => waitFor(() => hooks.slice(from).find((h) => h.map_id === map && h.node_id === id), { popis: `the webhook of the step ${id}` });
  // each way prepares what it needs and gives back the one request that finishes the step
  const FINISH = {
    editor: async (map, id) => set(map, id, { status: 'done' }),
    'node-update': async (map, id) => row('node-update', { mapId: map, nodeId: id, data: { status: 'done' } }),
    'node-status': async (map, id) => row('node-status', { mapId: map, nodeId: id, status: 'done' }),
    api: async (map, id) => v1(map, `/nodes/${id}`, { status: 'done' }),
    agent: async (map, id) => {
      const from = hooks.length;
      await set(map, id, { executorKind: 'automation', executorName: 'Robot 2', status: 'in_progress' })();
      return callback(await hookFor(map, id, from));
    },
  };
  const REMOVE = {
    editor: (map, id) => editor(map, (m) => ({ nodes: m.nodes.filter((n) => n.id !== id), edges: m.edges.filter((x) => x.source !== id && x.target !== id) })),
    'node-update': (map, id) => row('node-update', { mapId: map, nodeId: id, remove: true }),
    api: (map, id) => v1(map, `/nodes/${id}/delete`, {}),
  };
  const ROBOT = { executorKind: 'automation', executorName: 'Robot' }; // a step done by an agent
  const ADD = {
    editor: (map) => editor(map, (m) => ({ nodes: m.nodes.concat([node('new', { ...ROBOT, status: 'in_progress' }, 5)]), edges: m.edges.concat([{ id: 'apex-new', source: 'apex', target: 'new' }]) })),
    'node-add': (map) => row('node-add', { mapId: map, title: 'new', parentId: 'apex', data: { ...ROBOT, status: 'in_progress' } }),
    api: (map) => v1(map, '/nodes', { parent_id: 'apex', items: [{ title: 'new', status: 'in_progress', executor_kind: 'automation', executor_name: 'Robot' }] }),
  };
  const WAITING = [{ person: { owner: 'worker@example.com', waitForChildren: true }, robot: { ...ROBOT, waitForChildren: true }, a: {}, b: {} },
    [['apex', 'person'], ['apex', 'robot'], ['person', 'a'], ['robot', 'b']]];

  console.log('== a person or an agent changes a step: the same consequences by every way ==');
  for (const way of Object.keys(FINISH)) {
    const map = await project(...WAITING);
    let c = await caused(map, await FINISH[way](map, 'a'));
    expect(c.http === 200 && same(c.told, ['worker node_unblocked']) && !c.runs.length, `${way}: the last sub-step done → who waited for it is told, once (${c.http} ${c.told}; ${c.runs})`);
    c = await caused(map, await FINISH[way](map, 'b'));
    expect(c.http === 200 && !c.told.length && same(c.runs, ['robot Robot']), `${way}: the last sub-step done → the agent that waited for it starts, once (${c.http} ${c.told}; ${c.runs})`);
  }
  for (const way of Object.keys(REMOVE)) {
    const map = await project(...WAITING);
    const p = await caused(map, REMOVE[way](map, 'a')), r = await caused(map, REMOVE[way](map, 'b'));
    expect(p.http === 200 && r.http === 200 && same(p.told, ['worker node_unblocked']) && same(r.runs, ['robot Robot']),
      `${way}: the last open sub-step deleted → the person is told and the agent starts (${p.http} ${p.told}; ${r.http} ${r.runs})`);
  }
  for (const way of Object.keys(ADD)) {
    const map = await project({ a: {} }, [['apex', 'a']]);
    const c = await caused(map, ADD[way](map));
    expect(c.http === 200 && c.runs.length === 1 && / Robot$/.test(c.runs[0]), `${way}: a step of an agent added "In progress" → the agent starts, once (${c.http} ${c.runs})`);
  }
  {
    const c = await api('POST', '/api/kb/v1/maps', { bearer: key, body: { title: 'From the API', tree: [
      { title: 'agent', status: 'in_progress', executor_kind: 'automation', executor_name: 'Robot' },
      { title: 'one', owner: 'other@example.com' }, { title: 'two', owner: 'other@example.com' }, { title: 'mine', owner: 'boss@example.com' }] } });
    const told = (await rows('notifications', c.json.id)).filter((x) => /^node_/.test(x.type));
    expect(c.status === 200 && !(await rows('agent_runs', c.json.id)).length, `api: a project just created starts no agent, like a copy or an import in the app (${c.status})`);
    expect(told.length === 1 && who[told[0].user] === 'other' && same(c.json.shared, ['other@example.com']), `api: its solver is told once and let in (${told.map((x) => who[x.user])}; ${JSON.stringify(c.json.shared)})`);
    expect(c.status === 200 && (await read(c.json.id)).updated === c.json.updated, 'api: the answer carries the version after the sharing');
  }
  {
    const r = await api('POST', '/api/collections/goalmaps/records', { token: BOSS, body: { title: 'Empty', nodes: [], edges: [] } });
    const c = await caused(r.json.id, editor(r.json.id, () => ({ nodes: [APEX, node('r', { ...ROBOT, status: 'in_progress' }, 0)], edges: [{ id: 'apex-r', source: 'apex', target: 'r' }] })));
    expect(r.status === 200 && c.http === 200 && same(c.runs, ['r Robot']), `editor: an empty project is no new project, its first step of an agent starts (${r.status} ${c.http} ${c.runs})`);
  }

  console.log('== a rule hands the work over: the new solver is told by the rule\'s name and let in ==');
  for (const way of Object.keys(FINISH)) {
    const map = await project({ a: {}, b: { owner: 'worker@example.com' } }, [['apex', 'a'], ['apex', 'b']]);
    await rule(map, 'a', [{ type: 'set_owner', target: 'b', owner: 'other@example.com' }]);
    const before = (await api('GET', `/api/collections/goalmaps/records/${map}`, { token: OTHER })).status;
    const c = await caused(map, await FINISH[way](map, 'a'));
    const after = (await api('GET', `/api/collections/goalmaps/records/${map}`, { token: OTHER })).status;
    expect(c.http === 200 && same(c.told, ['other node_assigned', 'worker node_unassigned']), `${way}: the new solver and the previous one are told, once each (${c.http} ${c.told})`);
    expect(c.texts.length === 2 && c.texts.every((x) => x.includes('„Handover“') && !x.includes('boss')), `${way}: the texts name the rule, not the person who ticked (${c.texts.join(' | ')})`);
    expect(before === 404 && after === 200, `${way}: the new solver can open the project (${before} → ${after})`);
  }
  {
    // the board of the Kanban guide: the finished card moves to the next column and gets the next solver
    const map = await project({ d1: {}, d2: {}, card: { owner: 'worker@example.com' } }, [['apex', 'd1'], ['apex', 'd2'], ['d1', 'card']]);
    await rule(map, 'card', [{ type: 'move_node', to: 'd2' }, { type: 'set_owner', owner: 'other@example.com' }, { type: 'set_status', status: 'todo' }]);
    const c = await caused(map, await FINISH['node-update'](map, 'card'));
    const d = await data(map, 'card');
    expect(d.owner === 'other@example.com' && d.status === 'todo', `the card went on (${d.owner}, ${d.status})`);
    expect(same(c.told, ['other node_assigned']), `the next solver is told; who has just finished the card is not told it was taken away (${c.told})`);
  }

  {
    const map = await project({ a: {}, b: {} }, [['apex', 'a'], ['apex', 'b']]);
    await rule(map, 'a', [{ type: 'create_subnodes', items: [{ title: 'one', owner: 'other@example.com' }, { title: 'two', owner: 'other@example.com' }] }]);
    let c = await caused(map, await FINISH['node-update'](map, 'a'));
    const seen = (await api('GET', `/api/collections/goalmaps/records/${map}`, { token: OTHER })).status;
    expect(same(c.told, ['other node_assigned']) && /one.*two/.test(c.texts[0]) && seen === 200, `sub-steps founded by a rule: their solver is told once about all of them and let in (${c.texts}; ${seen})`);
    await rule(map, 'b', [{ type: 'set_owner', owner: 'other@example.com' }, { type: 'set_deadline', date: '2031-05-06' }, { type: 'set_status', status: 'todo' }]);
    c = await caused(map, await FINISH['node-update'](map, 'b'));
    expect(same(c.told, ['other node_assigned']) && /6\. ?5\. ?2031/.test(c.texts[0]), `a new solver and a new due date from one rule = one message with the date (${c.texts})`);
  }

  console.log('== a rule finishes the last sub-step: who waited for it learns about it by every way ==');
  for (const way of Object.keys(FINISH)) {
    const map = await project({ tick: {}, ...WAITING[0] }, [['apex', 'tick']].concat(WAITING[1]));
    await rule(map, 'tick', [{ type: 'set_status', target: 'a', status: 'done' }, { type: 'set_status', target: 'b', status: 'done' }]);
    const act = await FINISH[way](map, 'tick'), from = hooks.length;
    const c = await caused(map, act);
    expect(c.http === 200 && same(c.told, ['worker node_unblocked']) && same(c.runs, ['robot Robot']), `${way}: the person is told and the agent starts, once each (${c.http} ${c.told}; ${c.runs})`);
    expect(!!(await hookFor(map, 'robot', from).catch(() => null)), `${way}: the agent is called right after the save, it does not wait for the minute cron`);
  }
  {
    const map = await project({ a: {}, r1: ROBOT, r2: ROBOT, r3: ROBOT, r4: ROBOT }, ['a', 'r1', 'r2', 'r3', 'r4'].map((id) => ['apex', id]));
    await rule(map, 'a', ['r1', 'r2', 'r3', 'r4'].map((id) => ({ type: 'set_status', target: id, status: 'in_progress' })));
    const from = hooks.length;
    const c = await caused(map, await FINISH['node-update'](map, 'a'));
    const pending = (await rows('agent_runs', map)).filter((x) => x.status === 'pending');
    expect(c.runs.length === 4 && hooks.length - from === 3 && pending.length === 1, `a rule that sets four agents off: the request calls three, one waits (${c.runs.length} runs, ${hooks.length - from} called, ${pending.length} waiting)`);
    // the minute cron, by hand; it takes only what has waited for 20 s
    await api('PATCH', `/api/collections/agent_runs/records/${(pending[0] || {}).id}`, { token: su, body: { started: '2026-01-01 00:00:00.000Z' } });
    await api('POST', '/api/crons/agent_run_dispatch', { token: su });
    expect(!!(await waitFor(() => hooks.length - from === 4, { popis: 'the fourth call' }).catch(() => null)), 'the cron calls the one that waited');
  }
  {
    const map = await project({ robot: ROBOT }, [['apex', 'robot']]);
    await rule(map, 'robot', [{ type: 'set_status', status: 'in_progress' }, { type: 'run_agent', agent_name: 'Robot 2' }]);
    const c = await caused(map, await FINISH['node-update'](map, 'robot'));
    expect(same(c.runs, ['robot Robot 2']), `a rule that names the agent itself starts that one, not the step's own (${c.runs})`);
  }
  for (const name of ['Nobody', 'Robot off', 'Robot of others']) {
    const map = await project({ robot: ROBOT }, [['apex', 'robot']]);
    await rule(map, 'robot', [{ type: 'set_status', status: 'in_progress' }, { type: 'run_agent', agent_name: name }]);
    const c = await caused(map, await FINISH['node-update'](map, 'robot'));
    expect(same(c.runs, ['robot Robot']), `a rule that names an agent which cannot run ("${name}") leaves the step its own one (${c.runs})`);
  }
  {
    // the run of the agent that has just finished is closed before the rules of that save: it used to be still open, so a
    // second agent on the same step never started, while the log of the rule said it did (code analysis 6, S1-04)
    const map = await project({ robot: ROBOT }, [['apex', 'robot']]);
    const act = await FINISH.agent(map, 'robot'), first = (await rows('agent_runs', map)).pop();
    await rule(map, 'robot', [{ type: 'run_agent', agent_name: 'Robot' }]);
    const c = await caused(map, act), log = (await rows('rule_runs', map)).pop() || {};
    const runs = await rows('agent_runs', map), closed = runs.find((x) => x.id === first.id);
    expect(c.http === 200 && same(c.runs, ['robot Robot']) && log.status === 'ok' && !!log.agent_run, `an agent finished a step and a rule calls another one on it → it starts (${c.http} ${c.runs}; ${log.status} ${log.detail})`);
    expect(closed.status === 'done' && !!closed.finished && !closed.token_hash && (await data(map, 'robot')).status === 'done', `the finished run is closed and its token no longer works (${closed.status})`);
  }
  for (const [name, why] of [['Nobody', /„Nobody“ mezi agenty není/], ['Robot off', /„Robot off“ je vypnutý/], ['Robot of others', /spustit nesmí/]]) {
    const map = await project({ a: {} }, [['apex', 'a']]);
    await rule(map, 'a', [{ type: 'run_agent', agent_name: name }]);
    const c = await caused(map, await FINISH['node-update'](map, 'a')), log = (await rows('rule_runs', map)).pop() || {};
    expect(!c.runs.length && log.status === 'skipped' && why.test(log.detail), `a rule whose agent cannot run ("${name}") does not log a green OK (${log.status}: ${log.detail})`);
  }
  {
    const map = await project({ a: {} }, [['apex', 'a']]);
    await rule(map, 'a', [{ type: 'create_subnodes', items: [{ title: 'one', automation_wanted: true }] }]);
    await (await FINISH['node-update'](map, 'a'))();
    const asks = (await rows('notifications', map)).filter((x) => x.type === 'ai_request').map((x) => `${who[x.user]}: ${x.text}`);
    expect(asks.length === 1 && asks[0].includes('„Handover“'), `a wish for an automation founded by a rule names the rule, not the owner of the project (${asks})`);
  }

  console.log('== "you can start" is said about the step as the rules left it ==');
  for (const way of Object.keys(FINISH)) {
    const after = async (actions) => {
      const map = await project(...WAITING);
      await rule(map, 'person', actions, 'Unblocked', { type: 'node_unblocked' });
      return caused(map, await FINISH[way](map, 'a'));
    };
    const closed = await after([{ type: 'set_status', status: 'done' }]);
    const again = await after([{ type: 'create_subnodes', items: [{ title: 'check' }] }]);
    const passed = await after([{ type: 'set_owner', owner: 'other@example.com' }]);
    const map = await project(...WAITING), repeat = [{ type: 'set_deadline', advance: 'weekly' }, { type: 'set_status', status: 'todo' }];
    for (const id of ['a', 'b']) await rule(map, id, repeat, 'Repeat');
    const weekly = await caused(map, await FINISH[way](map, 'a')), robot = await caused(map, await FINISH[way](map, 'b'));
    const next = [(await data(map, 'a')).status, (await data(map, 'b')).status];
    expect(same(weekly.told, ['worker node_unblocked']) && same(robot.runs, ['robot Robot']) && same(next, ['todo', 'todo']),
      `${way}: a repeated sub-step done and opened again for the next time → the person is told and the agent starts (${weekly.told}; ${robot.runs}; ${next})`);
    const start = (c) => c.told.filter((x) => / node_unblocked/.test(x)).length;
    expect(closed.http === 200 && !start(closed) && again.http === 200 && !start(again), `${way}: a rule closed the step or gave it another sub-step → nobody is told to start (${closed.told}; ${again.told})`);
    expect(same(passed.told, ['other node_assigned', 'other node_unblocked', 'worker node_unassigned']), `${way}: a rule passed the step on → its new solver is told to start (${passed.told})`);
  }

  console.log('== the agent of a step belongs to the step: it starts when its turn comes, whatever the rules do then ==');
  for (const way of Object.keys(FINISH)) {
    const map = await project(...WAITING);
    await rule(map, 'robot', [{ type: 'set_status', status: 'done' }], 'Unblocked', { type: 'node_unblocked' });
    const c = await caused(map, await FINISH[way](map, 'b'));
    expect(c.http === 200 && same(c.runs, ['robot Robot']), `${way}: a rule closes the step at once → its agent starts all the same (${c.http} ${c.runs})`);
  }
  {
    const START = { editor: (map) => set(map, 'robot', { status: 'in_progress' }), 'node-update': (map) => row('node-update', { mapId: map, nodeId: 'robot', data: { status: 'in_progress' } }),
      'node-status': (map) => row('node-status', { mapId: map, nodeId: 'robot', status: 'in_progress' }), api: (map) => v1(map, '/nodes/robot', { status: 'in_progress' }) };
    for (const way of Object.keys(START)) {
      const map = await project({ robot: ROBOT }, [['apex', 'robot']]);
      await rule(map, 'robot', [{ type: 'run_agent', agent_name: 'Robot 2' }], 'Started', { type: 'node_status_changed', status: 'in_progress' });
      const c = await caused(map, START[way](map));
      const log = (await rows('rule_runs', map)).pop() || {};
      expect(c.http === 200 && same(c.runs, ['robot Robot']), `${way}: a rule calls another agent for the step just started → the step's own one has the turn (${c.http} ${c.runs})`);
      expect(log.status === 'skipped' && /už agent běží/.test(log.detail), `${way}: and the log of the rule says why (${log.status}: ${log.detail})`);
    }
  }

  {
    const map = await project(...WAITING);
    await rule(map, 'person', [{ type: 'set_status', status: 'todo' }], 'Repeat');
    const c = await caused(map, await FINISH['node-update'](map, 'person'));
    expect(c.http === 200 && (await data(map, 'person')).status === 'todo' && !c.told.some((x) => / node_unblocked/.test(x)), `a waiting step finished by hand and opened again by its rule → nobody is told to start (${c.told})`);
  }
  {
    // the id of a step is any text: one that every object "has" must not look like a step just unblocked
    const map = await project({ constructor: { ...ROBOT, waitForChildren: true }, a: {}, b: {} }, [['apex', 'constructor'], ['constructor', 'a'], ['apex', 'b']]);
    const c = await caused(map, await FINISH.editor(map, 'b'));
    expect(c.http === 200 && !c.runs.length, `a step called "constructor" still waits for its sub-step (${c.http} ${c.runs})`);
  }

  console.log('== an uploaded file ==');
  {
    const map = await project({ broken: { ...ROBOT, executorName: 'Robot broken' }, r: ROBOT }, [['apex', 'broken'], ['apex', 'r']]);
    await rule(map, 'broken', [{ type: 'set_status', status: 'in_progress' }, { type: 'set_status', target: 'r', status: 'in_progress' }], 'File', { type: 'file_uploaded' });
    const from = hooks.length;
    const c = await caused(map, async () => {
      const form = new FormData();
      for (const [k, v] of [['map', map], ['node_id', 'broken'], ['name', 'a.txt']]) form.set(k, v);
      form.set('file', new Blob(['x']), 'a.txt');
      const r = await fetch(`${inst.base}/api/collections/node_files/records`, { method: 'POST', headers: { Authorization: BOSS }, body: form });
      return { status: r.status, json: await r.json() };
    });
    const failures = (await rows('notifications', map)).filter((x) => x.type === 'agent_failed').length;
    expect(c.http === 200 && same(c.runs, ['broken Robot broken', 'r Robot']) && failures === 1, `the agent of the step runs once and its failure is told once, whatever a rule does with the step (${c.http} ${c.runs}; ${failures})`);
    expect(!!(await hookFor(map, 'r', from).catch(() => null)), 'an agent set off by the rule is called right after the upload, it does not wait for the minute cron');
  }

  console.log('== two agents that start each other through rules stop ==');
  {
    const map = await project({ x: ROBOT, y: { executorKind: 'automation', executorName: 'Robot 2' } }, [['apex', 'x'], ['apex', 'y']]);
    await rule(map, 'x', [{ type: 'set_status', target: 'y', status: 'in_progress' }], 'There');
    await rule(map, 'y', [{ type: 'set_status', target: 'x', status: 'in_progress' }], 'Back');
    let from = hooks.length, rounds = 0;
    await set(map, 'x', { status: 'in_progress' })();
    for (; rounds < 8; rounds++) {
      const hook = await waitFor(() => hooks.slice(from).find((h) => h.map_id === map), { timeout: 3000, popis: 'the next agent' }).catch(() => null);
      if (!hook) break;
      from = hooks.length;
      const r = await callback(hook)();
      if (r.status !== 200) throw new Error(`callback: ${r.status} ${JSON.stringify(r.json)}`);
    }
    const log = (await rows('rule_runs', map)).map((x) => `${x.status}@${x.depth}`);
    expect(rounds === 4 && same(log.slice().sort(), ['ok@0', 'ok@1', 'ok@2', 'skipped@3']), `the chain ends at the depth the documentation promises (${rounds} agent runs; ${log})`);
  }

  console.log('== a slow mail server holds up nobody ==');
  {
    const sink = await H.smtpSink({ greetAfter: 3000 });
    await sink.zapoj(inst, su);
    const worker = Object.keys(who).find((id) => who[id] === 'worker');
    // the e-mail leaves with the minute tick — also for who does not want these notices in the bell
    for (const [bell, way] of [[true, 'node-update'], [false, 'node-update'], [false, 'node-status'], [false, 'agent']]) {
      await api('PATCH', `/api/collections/users/records/${worker}`, { token: su, body: { notify_prefs: { node_unblocked: { in_app: bell, email: true } } } });
      const map = await project(...WAITING), before = sink.maily.length, finish = await FINISH[way](map, 'a'), t0 = Date.now();
      const r = await finish(), ms = Date.now() - t0;
      const notice = async () => (await rows('notifications', map)).find((x) => x.type === 'node_unblocked') || {};
      const waits = await notice();
      await sink.tick();
      const all = await waitFor(() => sink.maily.length - before, { popis: 'the e-mail' }).catch(() => 0);
      const row = await notice();
      expect(r.status === 200 && ms < 2500 && waits.emailed === false && all === 1 && row.emailed === (bell || undefined), `${way}, the bell ${bell ? 'on' : 'off'}: nobody waits for the mail server (saved in ${ms} ms), the e-mail follows, once (${all}), and ${bell ? 'the notice knows it' : 'leaves no row behind'} (${row.emailed})`);
    }
  }

  console.log('== a queued run is sent once ==');
  {
    // the request calls a slow agent first (4 s), so its second run falls to the minute cron as well: whoever of the two
    // takes it first calls the agent (another 4 s), the other one leaves it alone
    const SLOW = { ...ROBOT, executorName: 'Robot slow' };
    const cron = () => api('POST', '/api/crons/agent_run_dispatch', { token: su });
    for (const ahead of ['the cron', 'the request']) {
      const map = await project({ a: {}, first: SLOW, r: SLOW }, [['apex', 'a'], ['apex', 'first'], ['apex', 'r']]);
      await rule(map, 'a', ['first', 'r'].map((target) => ({ type: 'set_status', target, status: 'in_progress' })));
      const from = hooks.length, request = (await FINISH['node-status'](map, 'a'))();
      const run = await waitFor(async () => (await rows('agent_runs', map)).find((x) => x.node_id === 'r'), { popis: 'the queued run' });
      await api('PATCH', `/api/collections/agent_runs/records/${run.id}`, { token: su, body: { started: '2026-01-01 00:00:00.000Z' } });
      if (ahead === 'the cron') await cron();
      const hook = await hookFor(map, 'r', from), open = await Promise.race([request.then(() => false), H.sleep(20).then(() => true)]);
      if (ahead === 'the request') await cron();
      await request;
      await H.sleep(500);
      const calls = hooks.slice(from).filter((h) => h.map_id === map && h.node_id === 'r').length, r = await callback(hook)();
      expect(open && calls === 1 && r.status === 200, `${ahead} takes a queued run first → its agent is called once and may answer (request still open ${open}, ${calls} calls, answer ${r.status})`);
    }
  }

  // a step of the list that throws is only logged, never shown to anybody: the suite must not pass over it
  await waitFor(async () => (await api('GET', '/api/logs?perPage=1', { token: su })).json.totalItems > 0, { popis: 'the server log' });
  await H.sleep(3500); // the server writes its log in batches
  const failed = (await api('GET', `/api/logs?perPage=5&filter=${encodeURIComponent('message ~ "after saving a project" || message ~ "sharing with the new solvers"')}`, { token: su })).json;
  expect(failed.totalItems === 0, `no step of the list failed on the way (${failed.totalItems}: ${(failed.items || []).map((x) => `${x.message} ${JSON.stringify(x.data)}`).join('; ').slice(0, 300)})`);
}, { nazev: 'AFTER-SAVE' });
