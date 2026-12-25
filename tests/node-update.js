// The targeted route POST /api/kb/node-update — one step of a project changed without sending the
// whole project (the row actions outside the map editor: My Day, Tasks, the calendar, the phone view).
// API suite, no AI, no browser.
//
// The route replaces "download the project → change one step → PATCH all steps" (the OLD path, which
// stays for older clients). The rule of this suite: the route may never do MORE and never do
// SOMETHING ELSE than the old path. Most parts therefore run the same action twice — once the old
// way, once through the route — and compare what the server answered and what it stored.
// The one decided exception (Richard 17 Dec 2026): a collaborator ("work" share) plans their own
// work and adds tasks that are their own through the routes only — the old path is the save of
// the whole project, which stays with the edit level (older apps do not offer either).
//
//   1) rights: every field × every access level × my step / somebody else's step
//      (accepted or refused the same way, the same step stored) + the named refusals
//   2) an org chart: only its manager, the same as the old path
//   3) the expected value (compare-and-set of the calendar's due-date drag)
//   4) what follows a save — notifications, the change log, server stamps, rules, agents:
//      the same rows as after the old path (the mirror of the goalmaps update hook)
//   5) concurrency: 24 parallel changes of different fields in one project = 24 changes
//   6) malformed requests, a project the strict writer refuses (code "legacy_save")
//   7) `remove: true` — a step taken out (the row's delete and stash): level × step against the
//      old path, what is stored, the guards, the follow-ups, concurrency
//   8) POST /api/kb/node-add — a new step: the stored project (every step, its place on the map,
//      every link) is the one the old path stores, in each of the three layout styles; who may
//      add; the answer, the follow-ups, the refusals, ten steps at once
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
    addedBy: { data: { addedBy: 'other@nu.cz' } }, // the same for who added the step (Richard 23 Dec 2026)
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
        // the decided exception: a collaborator plans their own work through the route only (asserted below)
        if (level === 'work' && whose === 'mine' && (name === 'plan' || name === 'statusAndPlan')) {
          if (!accepted(b2) || accepted(a) || afterRoute.data.plannedOn !== data.plannedOn || (data.status && afterRoute.data.status !== data.status)) {
            wrong.push(`${whose}/${name}: route ${b2.status} old ${a.status}, stored ${JSON.stringify(afterRoute.data).slice(0, 120)}`);
          }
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
    // a collaborator also plans their own work (Richard 17 Dec 2026); a reader does not
    const plans = l === 'work' ? ['plan', 'statusAndPlan'] : [];
    if (l === 'work') {
      expect(plans.every((f) => ans(`work/mine/${f}`) === '200' && ans(`work/other/${f}`) === '403:own_work_only'),
        `work: the plan of my own work goes through, of somebody else's step it is refused (${plans.map((f) => `${f} ${ans(`work/mine/${f}`)}/${ans(`work/other/${f}`)}`).join(', ')})`);
    } else {
      expect(['plan', 'statusAndPlan'].every((f) => ans(`${l}/mine/${f}`) === '403:status_only'), `${l}: a reader does not plan, not even their own work (${ans(`${l}/mine/plan`)})`);
    }
    // a collaborator renames only a step they added themselves (Richard 23 Dec 2026); these steps the owner added
    const renames = l === 'work' ? ['title'] : [];
    if (l === 'work') {
      expect(ans('work/mine/title') === '403:own_added_only' && ans('work/other/title') === '403:own_added_only',
        `work: a step the owner added is not renamed by a collaborator, not even their own work; the refusal names the rule (${ans('work/mine/title')}/${ans('work/other/title')})`);
    }
    const others = Object.keys(FIELDS).filter((f) => !['status', 'statusDone', 'statusUnknown'].concat(plans, renames).includes(f));
    const leaked = others.filter((f) => ans(`${l}/mine/${f}`) !== '403:status_only' || ans(`${l}/other/${f}`) !== '403:status_only');
    expect(leaked.length === 0, `${l}: nothing but the status${l === 'work' ? ' and the plan' : ''} — ${others.length} other fields refused on my step and on theirs${leaked.length ? ' — LEAKED: ' + leaked.map((f) => `${f}=${ans(`${l}/mine/${f}`)}/${ans(`${l}/other/${f}`)}`).join(', ') : ''}`);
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

  console.log('== 7) taking a step out (remove: true) — the route against the old path ==');
  {
    // the OLD path of the row's delete / stash (hooks/useMapNodeActions.js before the route):
    // load the project, drop the step and its links, PATCH all steps and links with base_updated
    const legacyRemove = async (who, mapId, nodeId) => {
      const got = await api('GET', `/api/collections/goalmaps/records/${mapId}`, { token: who.token });
      if (got.status !== 200) return got;
      return api('PATCH', `/api/collections/goalmaps/records/${mapId}`, { token: who.token, body: {
        nodes: got.json.nodes.filter((n) => n.id !== nodeId),
        edges: got.json.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
        base_updated: got.json.updated } });
    };
    const routeRemove = (who, mapId, nodeId, more) => api('POST', '/api/kb/node-update', { token: who && who.token, body: Object.assign({ mapId, nodeId, remove: true }, more || {}) });
    // a project with a sub-step under the step that goes: MINE2 → CHILD
    const withChild = (title) => {
      const b = baseline(title);
      b.nodes.push(node('CHILD', 'a sub-step', { owner: other.email }));
      b.edges.push({ id: 'e-CHILD', source: 'MINE2', target: 'CHILD' });
      return b;
    };
    const setLevel = async (id, level) => {
      if (level !== 'owner') await share(boss, id, { action: 'share', email: other.email, permission: 'work', quiet: true });
      if (level === 'comanager') await share(boss, id, { action: 'share', email: me.email, permission: 'edit', quiet: true });
      if (level === 'teamedit') await share(boss, id, { action: 'set_team_access', access: 'edit' });
      if (level === 'work') await share(boss, id, { action: 'share', email: me.email, permission: 'work', quiet: true });
      if (level === 'read') await share(boss, id, { action: 'share', email: me.email, permission: 'read', quiet: true });
      if (level === 'teamread') await share(boss, id, { action: 'set_team_access', access: 'read' });
    };
    const shapeOf = (rec) => ({ nodes: sorted(rec.nodes.map((n) => n.id)).join(','), edges: sorted(rec.edges.map((e) => `${e.source}>${e.target}`)).join(',') });
    // level × which step: both paths must agree on "allowed" and on what the project holds after
    const STEPS = { MINE: 'my step with a due date from the owner', MINE2: 'my step without a due date (it has a sub-step)', OTHER2: "a colleague's step without a due date", R: 'the main goal' };
    let agree = 0; let total = 0; const disagreed = [];
    for (const level of LEVELS) {
      for (const stepId of Object.keys(STEPS)) {
        const who = level === 'owner' ? boss : level === 'none' || level === 'public' ? stranger : me;
        const res = {};
        for (const path of ['route', 'old']) {
          const b = withChild(`Remove ${level} ${stepId} ${path}`);
          const id = await createMap(boss, b.nodes[0].data.title, b.nodes, b.edges, level === 'public' ? { is_public: true } : {});
          await setLevel(id, level);
          const before = shapeOf(await getMap(id));
          const r = path === 'route' ? await routeRemove(who, id, stepId) : await legacyRemove(who, id, stepId);
          const after = shapeOf(await getMap(id));
          res[path] = { ok: accepted(r), status: r.status, changed: before.nodes !== after.nodes, after };
        }
        total++;
        const same2 = res.route.ok === res.old.ok && res.route.after.nodes === res.old.after.nodes && res.route.after.edges === res.old.after.edges && res.route.changed === res.route.ok;
        if (same2) agree++; else disagreed.push(`${level}/${stepId}: route ${res.route.status} ${res.route.after.nodes} | old ${res.old.status} ${res.old.after.nodes}`);
      }
    }
    expect(agree === total, `the route allows and stores exactly what the old path does: ${agree} of ${total} combinations of level × step${disagreed.length ? ' — ' + disagreed.join(' ; ') : ''}`);

    // what exactly is stored
    const b = withChild('Remove shape');
    const id = await createMap(boss, 'Remove shape', b.nodes, b.edges);
    let r = await routeRemove(boss, id, 'MINE2');
    let rec = await getMap(id);
    expect(r.status === 200 && r.json.removed === true && r.json.node === null && r.json.updated === rec.updated, `the answer: removed, no step, the new version (${r.status} ${JSON.stringify(r.json).slice(0, 120)})`);
    expect(!nodeOf(rec, 'MINE2') && !!nodeOf(rec, 'CHILD') && !rec.edges.some((e) => e.source === 'MINE2' || e.target === 'MINE2'), 'the step and its links are gone, its sub-step stays (detached)');
    expect(nodeOf(rec, 'MINE').position.y === 200 && nodeOf(rec, 'OTHER').data.deadline === inDays(6), 'nothing else of the project moved');
    const logged = await rows('map_changes', `map = "${id}" && item_id = "MINE2"`);
    expect(logged.length >= 1 && logged.every((c) => c.actor_email === boss.email), `the change log holds the removal under my name (${logged.map((c) => c.kind).join(',')})`);
    r = await routeRemove(boss, id, 'MINE2');
    expect(r.status === 404 && r.json.code === 'node_not_found' && (await getMap(id)).updated === rec.updated, `a step that is gone already → 404 node_not_found, nothing written (${r.status} ${r.json.code})`);
    r = await routeRemove(boss, id, 'R');
    expect(r.status === 400 && !!nodeOf(await getMap(id), 'R'), `the main goal cannot be removed (${r.status} ${r.json.code})`);
    // a removal carries nothing else
    r = await routeRemove(boss, id, 'OTHER2', { data: { status: 'done' } });
    expect(r.status === 400 && r.json.code === 'bad_request', `remove with data → 400 bad_request (${r.status} ${r.json.code})`);
    r = await routeRemove(boss, id, 'OTHER2', { type: 'goalNode' });
    expect(r.status === 400 && r.json.code === 'bad_request' && !!nodeOf(await getMap(id), 'OTHER2'), `remove with a type → 400 bad_request, nothing removed (${r.status})`);
    r = await api('POST', '/api/kb/node-update', { token: boss.token, body: { mapId: id, nodeId: 'OTHER2', remove: 'true', data: { title: 'kept' } } });
    expect(r.status === 200 && dataOf(await getMap(id), 'OTHER2').title === 'kept', 'only the boolean true removes — "true" as text is an ordinary change');
    r = await api('POST', '/api/kb/node-update', { body: { mapId: id, nodeId: 'OTHER2', remove: true } });
    expect(r.status === 401 && !!nodeOf(await getMap(id), 'OTHER2'), `without a sign-in → 401 (${r.status})`);
    // a step with a due date given by somebody else: a co-manager may not take it out, the assigner may
    const g = baseline('Remove guard');
    const gid = await createMap(boss, 'Remove guard', g.nodes, g.edges);
    await share(boss, gid, { action: 'share', email: me.email, permission: 'edit', quiet: true });
    r = await routeRemove(me, gid, 'OTHER');
    expect(r.status === 400 && r.json.code === 'refused' && !!nodeOf(await getMap(gid), 'OTHER'), `a co-manager cannot remove a step whose due date the owner gave (${r.status} ${r.json.code}: ${String(r.json.error).slice(0, 80)})`);
    r = await routeRemove(boss, gid, 'OTHER');
    expect(r.status === 200 && !nodeOf(await getMap(gid), 'OTHER'), 'the owner can');
    // removing the last unfinished sub-step unblocks its parent: the same notification as the old path
    const unblock = async (path) => {
      const u = baseline(`Unblock ${path}`);
      u.nodes.push(node('PARENT', 'waits for its sub-step', { owner: other.email, waitForChildren: true }), node('LAST', 'the last open sub-step', { owner: me.email }));
      u.edges.push({ id: 'e-P', source: 'R', target: 'PARENT' }, { id: 'e-L', source: 'PARENT', target: 'LAST' });
      const uid = await createMap(boss, `Unblock ${path}`, u.nodes, u.edges);
      await share(boss, uid, { action: 'share', email: other.email, permission: 'work', quiet: true });
      const n0 = (await rows('notifications', `user = "${other.id}"`)).length;
      const rr = path === 'route' ? await routeRemove(boss, uid, 'LAST') : await legacyRemove(boss, uid, 'LAST');
      await sleep(1500);
      return { ok: accepted(rr), added: (await rows('notifications', `user = "${other.id}"`)).length - n0 };
    };
    const uOld = await unblock('old');
    const uNew = await unblock('route');
    expect(uOld.ok && uNew.ok && uOld.added >= 1 && uOld.added === uNew.added, `removing the last open sub-step notifies the parent's assignee the same way (old ${uOld.added}, route ${uNew.added})`);
    // a damaged project → the old path, as for a change
    const d = baseline('Remove damaged');
    const did = await createMap(boss, 'Remove damaged', d.nodes, d.edges);
    inst.exec(`sqlite3 /app/pb_data/data.db "UPDATE goalmaps SET edges = json_insert(edges, '$[#]', json_object('id', 'e-second', 'source', 'OTHER', 'target', 'MINE')) WHERE id = '${did}'"`);
    r = await routeRemove(boss, did, 'MINE2');
    expect(r.status === 400 && r.json.code === 'legacy_save' && !!nodeOf(await getMap(did), 'MINE2'), `a damaged project → "take the old path", nothing removed (${r.status} ${r.json.code})`);
    // two people remove two different steps at once: both are gone, nothing else is
    const c = withChild('Remove both');
    const cid = await createMap(boss, 'Remove both', c.nodes, c.edges);
    await share(boss, cid, { action: 'share', email: me.email, permission: 'edit', quiet: true });
    const both = await Promise.all([routeRemove(boss, cid, 'OTHER2'), routeRemove(me, cid, 'CHILD'), route(boss, cid, 'MINE', { status: 'in_progress' })]);
    rec = await getMap(cid);
    expect(both.every((x) => x.status === 200) && !nodeOf(rec, 'OTHER2') && !nodeOf(rec, 'CHILD') && dataOf(rec, 'MINE').status === 'in_progress' && rec.nodes.length === 4,
      `two removals and a change at once: all three stored (${both.map((x) => x.status).join(',')}; ${rec.nodes.length} steps left)`);
  }

  console.log('== 8) a new step (/node-add) — the route against the old path ==');
  {
    const { layoutTree } = await import(require('url').pathToFileURL(require('path').join(__dirname, '../frontend/src/lib/treeLayout.js')).href);
    const STYLES = { classic: {}, compact: { stagger: 2 }, bands: { bands: 2 } };
    const routeAdd = (who, body) => api('POST', '/api/kb/node-add', { token: who && who.token, body });
    // the OLD path, the way the client did it (lib/mapNodes.js addNodeToMap before the route)
    const legacyAdd = async (who, mapId, parentNodeId, title, data, style) => {
      const got = await api('GET', `/api/collections/goalmaps/records/${mapId}`, { token: who.token });
      if (got.status !== 200) return got;
      const fresh = got.json;
      let parentId = parentNodeId;
      if (parentId === 'auto') {
        const targets = new Set(fresh.edges.map((e) => e.target));
        const roots = fresh.nodes.filter((n) => n.type !== 'note' && !targets.has(n.id));
        parentId = (roots.find((r) => r.type === 'apexNode') || roots[0] || {}).id || null;
      }
      const parent = parentId ? fresh.nodes.find((n) => n.id === parentId) : null;
      const newNode = { id: 'node-legacy', type: 'goalNode', position: { x: 0, y: 0 }, data: Object.assign({ title, status: 'todo', description: '', collapsed: false, color: (parent && parent.data.color) || '', nodeType: 'normal', goalType: '', apexText: '', deadline: '', owner: '' }, data || {}) };
      let nodes = fresh.nodes.concat([newNode]);
      const edges = parentId ? fresh.edges.concat([{ id: 'edge-legacy', source: parentId, target: 'node-legacy', type: 'deletable' }]) : fresh.edges;
      const positions = layoutTree(nodes, edges, 'vertical', STYLES[style] || STYLES.compact);
      nodes = nodes.map((n) => (positions[n.id] ? Object.assign({}, n, { position: positions[n.id] }) : n));
      return api('PATCH', `/api/collections/goalmaps/records/${mapId}`, { token: who.token, body: { nodes, edges, base_updated: fresh.updated } });
    };
    // a wider project, so that the three styles really differ: the main goal → 3 groups → steps
    const wide = (title) => {
      const b = baseline(title);
      for (const g of ['MINE', 'OTHER', 'MINE2']) for (let i = 1; i <= 3; i++) { b.nodes.push(node(`${g}-${i}`, `${g} part ${i}`, {})); b.edges.push({ id: `e-${g}-${i}`, source: g, target: `${g}-${i}` }); }
      b.nodes.find((n) => n.id === 'MINE2').data.color = '#00aa00';
      // a note in the shape the editor stores it (lib/cleanMap.js: the size also inside data)
      b.nodes.push({ id: 'NOTE', type: 'note', position: { x: 900, y: 40 }, width: 200, height: 100, data: { text: 'a note', color: '', width: 200, height: 100 } });
      return b;
    };
    // everything of the project except the ids the two paths name differently and the stamps of time
    const picture = (rec, newId) => {
      const name = (id) => (id === newId ? 'NEW' : id);
      return JSON.stringify({
        nodes: rec.nodes.map((n) => ({ id: name(n.id), type: n.type, x: Math.round(n.position.x), y: Math.round(n.position.y), data: Object.assign({}, n.data, { assignedAt: n.data.assignedAt ? 'set' : undefined }) })).sort((a, b) => (a.id < b.id ? -1 : 1)),
        // a link is its two ends: the shared writer stores links as { id, source, target } (as the
        // API, the assistant and the rules always did) — the old path kept the editor's `type`,
        // which the editor sets itself on every load (pages/GoalMapEditor.jsx)
        edges: rec.edges.map((e) => `${name(e.source)}>${name(e.target)}`).sort(),
      });
    };
    const CASES = [
      { label: 'under the main goal ("auto"), plain', parent: 'auto', data: {} },
      { label: 'under a coloured step, with an assignee and a due date', parent: 'MINE2', data: { owner: other.email, deadline: inDays(4) } },
      { label: 'under a leaf, planned for today (the phone quick add)', parent: 'OTHER-2', data: { owner: me.email, deadline: '', plannedOn: inDays(0) } },
      { label: 'without a parent', parent: '', data: {} },
    ];
    let same8 = 0; let all8 = 0; const diff8 = [];
    for (const style of Object.keys(STYLES)) {
      for (const c of CASES) {
        const pics = {};
        for (const path of ['route', 'old']) {
          const b = wide(`Add ${style}`); // the same project for both paths
          const id = await createMap(boss, 'Add', b.nodes, b.edges);
          await share(boss, id, { action: 'share', email: other.email, permission: 'work', quiet: true });
          const r = path === 'route'
            ? await routeAdd(boss, { mapId: id, parentId: c.parent, title: 'a new step', data: c.data, style })
            : await legacyAdd(boss, id, c.parent || null, 'a new step', c.data, style);
          const rec = await getMap(id);
          const added = rec.nodes.find((n) => n.data && n.data.title === 'a new step');
          pics[path] = accepted(r) && added ? picture(rec, added.id) : `refused ${r.status} ${JSON.stringify(r.json).slice(0, 80)}`;
        }
        all8++;
        if (pics.route === pics.old && !pics.route.startsWith('refused')) same8++;
        else {
          // name what differs, not two long pictures
          let what = `ROUTE ${pics.route.slice(0, 160)} OLD ${pics.old.slice(0, 160)}`;
          try {
            const a = JSON.parse(pics.route); const o = JSON.parse(pics.old);
            const byId = (list) => Object.fromEntries(list.map((x) => [x.id, JSON.stringify(x)]));
            const an = byId(a.nodes); const on = byId(o.nodes);
            const ids = [...new Set([...Object.keys(an), ...Object.keys(on)])].filter((k) => an[k] !== on[k]);
            what = `${ids.length} step(s) differ; ${ids[0]}: ROUTE ${String(an[ids[0]]).slice(0, 700)} OLD ${String(on[ids[0]]).slice(0, 700)}; links equal: ${JSON.stringify(a.edges) === JSON.stringify(o.edges)}`;
          } catch (e) { /* a refusal is already text */ }
          diff8.push(`${style} / ${c.label}: ${what}`);
        }
      }
    }
    expect(same8 === all8, `the stored project is the same as after the old path — every step with its data and its place on the map, the two ends of every link: ${same8} of ${all8} (3 styles × 4 places)${diff8.length ? ' — ' + diff8[0] : ''}`);
    // the styles really differ (otherwise the comparison above would hold nothing)
    const placeOf = async (style) => {
      const b = wide(`Style ${style}`);
      const id = await createMap(boss, 'Style', b.nodes, b.edges);
      await routeAdd(boss, { mapId: id, parentId: 'auto', title: 'a new step', style });
      return (await getMap(id)).nodes.filter((n) => n.type !== 'note').map((n) => `${Math.round(n.position.x)},${Math.round(n.position.y)}`).join(' ');
    };
    const pc = await placeOf('classic'); const pk = await placeOf('compact'); const pu = await placeOf('nonsense');
    expect(pc !== pk, 'the classic and the compact style lay the same project out differently');
    expect(pu === pk, 'an unknown style is the style of a new project (compact)');

    // who may add: exactly who the old path lets
    let agree = 0; let total = 0; const bad = [];
    for (const level of LEVELS) {
      const who = level === 'owner' ? boss : level === 'none' || level === 'public' ? stranger : me;
      const res = {};
      for (const path of ['route', 'old']) {
        const b = baseline(`AddLevel ${level} ${path}`);
        const id = await createMap(boss, 'AddLevel', b.nodes, b.edges, level === 'public' ? { is_public: true } : {});
        if (level !== 'owner') await share(boss, id, { action: 'share', email: other.email, permission: 'work', quiet: true });
        if (level === 'comanager') await share(boss, id, { action: 'share', email: me.email, permission: 'edit', quiet: true });
        if (level === 'teamedit') await share(boss, id, { action: 'set_team_access', access: 'edit' });
        if (level === 'work') await share(boss, id, { action: 'share', email: me.email, permission: 'work', quiet: true });
        if (level === 'read') await share(boss, id, { action: 'share', email: me.email, permission: 'read', quiet: true });
        if (level === 'teamread') await share(boss, id, { action: 'set_team_access', access: 'read' });
        const r = path === 'route' ? await routeAdd(who, { mapId: id, parentId: 'auto', title: 'a new step' }) : await legacyAdd(who, id, 'auto', 'a new step', {}, 'compact');
        res[path] = { ok: accepted(r), status: r.status, count: (await getMap(id)).nodes.length };
      }
      total++;
      // the decided exception: a collaborator adds through the route, the old path (the whole project's save) refuses
      const fine = level === 'work' ? res.route.ok && !res.old.ok && res.route.count === 6
        : res.route.ok === res.old.ok && res.route.count === res.old.count && (res.route.count === 6) === res.route.ok;
      if (fine) agree++; else bad.push(`${level}: route ${res.route.status}/${res.route.count} old ${res.old.status}/${res.old.count}`);
    }
    expect(agree === total, `the route lets add exactly who the old path does, and a collaborator too: ${agree} of ${total} levels${bad.length ? ' — ' + bad.join(' ; ') : ''}`);

    // a collaborator's new step is their own work (Richard 17 Dec 2026): it is put on them, a plan, a description, a
    // status and the icon go with it; a due date, somebody else or anything more is refused and nothing is written.
    // It goes under the project's goal or under a step of their own, not under somebody else's (Richard 24 Dec 2026).
    {
      const bw = baseline('Collaborator adds');
      const idw = await createMap(boss, 'Collaborator adds', bw.nodes, bw.edges);
      await share(boss, idw, { action: 'share', email: me.email, permission: 'work', quiet: true });
      const v0 = (await getMap(idw)).updated;
      let rw = await routeAdd(me, { mapId: idw, parentId: 'OTHER', title: 'under their step', data: { plannedOn: inDays(0) } });
      expect(rw.status === 403 && (rw.json || {}).code === 'work_parent' && (await getMap(idw)).updated === v0,
        `a collaborator does not add under somebody else's step: 403 work_parent, nothing written (${rw.status} ${(rw.json || {}).code})`);
      rw = await routeAdd(me, { mapId: idw, parentId: 'auto', title: 'my own step', data: { plannedOn: inDays(0), description: 'why', icon: '🚀'.repeat(20), status: 'in_progress' } });
      const sw = nodeOf(await getMap(idw), (rw.json || {}).nodeId);
      expect(rw.status === 200 && sw && sw.data.owner === me.email && sw.data.plannedOn === inDays(0) && sw.data.description === 'why' && sw.data.status === 'in_progress'
        && Array.from(sw.data.icon || '').length === 16 && !sw.data.deadline && !sw.data.assignedBy,
        `a collaborator adds a step under the goal: on them, with its plan, description, status and a short icon (${rw.status} ${sw && JSON.stringify(sw.data).slice(0, 220)})`);
      rw = await routeAdd(me, { mapId: idw, parentId: 'auto', title: 'nobody named' });
      expect(rw.status === 200 && nodeOf(await getMap(idw), rw.json.nodeId).data.owner === me.email, 'a step sent without a person is theirs too (else nobody could tick it off)');
      rw = await routeAdd(me, { mapId: idw, parentId: 'auto', title: 'myself named', data: { owner: me.email } });
      expect(rw.status === 200 && nodeOf(await getMap(idw), rw.json.nodeId).data.owner === me.email, 'naming themselves is fine');
      // what Focus's quick add sends (lite/LiteQuickAdd.jsx): an empty due date is no due date — empty fields set nothing
      rw = await routeAdd(me, { mapId: idw, parentId: 'auto', title: 'from Focus', data: { owner: me.email, deadline: '', plannedOn: inDays(0), color: '', automationWanted: false } });
      const fw = rw.status === 200 ? nodeOf(await getMap(idw), rw.json.nodeId) : null;
      expect(!!fw && fw.data.owner === me.email && !fw.data.deadline && fw.data.plannedOn === inDays(0) && !fw.data.color,
        `empty fields set nothing: the quick add of Focus (deadline "") goes through, on them, planned for today (${rw.status} ${(rw.json || {}).code || ''})`);
      const vw = (await getMap(idw)).updated;
      for (const [data, label] of [[{ owner: other.email }, 'on somebody else'], [{ owner: 'ME@nu.cz' }, 'on an address that differs in case'], [{ deadline: inDays(3) }, 'with a due date'],
        [{ color: '#ff0000' }, 'with a colour'], [{ executorKind: 'automation' }, 'for an automation'], [{ assignedBy: me.email }, 'with an assigner stamp'],
        [{ addedBy: other.email }, 'with an added-by stamp']]) {
        rw = await routeAdd(me, { mapId: idw, parentId: 'auto', title: 'x', data });
        expect(rw.status === 403 && (rw.json || {}).code === 'work_scope', `a collaborator's step ${label} → 403 work_scope (${rw.status} ${(rw.json || {}).code})`);
      }
      expect((await getMap(idw)).updated === vw, 'none of the refused steps was written');
      rw = await legacyAdd(me, idw, 'auto', 'by the old path', {}, 'compact');
      expect(!accepted(rw), `the old path (the save of the whole project) still refuses a collaborator (${rw.status})`);
      const logw = await rows('map_changes', `map = "${idw}" && item_id = "${sw && sw.id}"`);
      expect(logw.length >= 1 && logw.every((c) => c.actor_email === me.email), `the change log holds the step under the collaborator's name (${logw.length})`);

      // Richard 23 Dec 2026: the collaborator renames and removes a step they ADDED themselves, while it is still their
      // work; a removal only while nothing hangs under it. A step somebody else added stays as it was.
      const removeStep = (who, mapId, nodeId) => api('POST', '/api/kb/node-update', { token: who.token, body: { mapId, nodeId, remove: true } });
      const codeOf = (x) => `${x.status}${x.json && x.json.code ? ':' + x.json.code : ''}`;
      expect(!!sw && sw.data.addedBy === me.email, `the stored step is stamped as added by the collaborator (${sw && sw.data.addedBy})`);
      let ru = await route(me, idw, sw.id, { title: '  renamed by me  ' });
      expect(ru.status === 200 && dataOf(await getMap(idw), sw.id).title === 'renamed by me' && ru.json.node.data.title === 'renamed by me',
        `the collaborator renames a step they added, the name trimmed (${codeOf(ru)})`);
      ru = await route(me, idw, sw.id, { title: 'x'.repeat(260) });
      expect(ru.status === 200 && dataOf(await getMap(idw), sw.id).title.length === 200, `a long name is cut to 200 characters (${codeOf(ru)})`);
      let v1 = (await getMap(idw)).updated;
      ru = await route(me, idw, sw.id, { title: '   ' });
      expect(ru.status === 400 && ru.json.code === 'bad_request' && (await getMap(idw)).updated === v1, `an empty name → 400 bad_request, nothing written (${codeOf(ru)})`);
      ru = await route(me, idw, sw.id, { title: 'with a brief', description: 'more' });
      expect(ru.status === 403 && ru.json.code === 'status_only' && (await getMap(idw)).updated === v1, `a name together with more (a description) → 403 status_only, nothing written (${codeOf(ru)})`);
      ru = await route(me, idw, sw.id, { addedBy: other.email });
      expect(ru.status === 403 && (await getMap(idw)).updated === v1, `the stamp itself is not theirs to change (${codeOf(ru)})`);
      // a step somebody else added: not even one that is the collaborator's work (MINE2 — on them, added by the owner)
      ru = await route(me, idw, 'MINE2', { title: 'not mine to rename' });
      expect(ru.status === 403 && ru.json.code === 'own_added_only' && /přejmenovat|rename/.test(ru.json.error) && dataOf(await getMap(idw), 'MINE2').title !== 'not mine to rename',
        `a step the owner added is not renamed, even when it is the collaborator's work (${codeOf(ru)}: ${String((ru.json || {}).error).slice(0, 90)})`);
      ru = await removeStep(me, idw, 'MINE2');
      expect(ru.status === 403 && ru.json.code === 'own_added_only' && !!nodeOf(await getMap(idw), 'MINE2'), `…nor removed (${codeOf(ru)})`);
      // the stamp is the server's: the owner sending one (the route or the old path) does not hand the right over
      ru = await route(boss, idw, 'MINE2', { addedBy: me.email });
      const forgedOld = await legacy(boss, idw, 'MINE2', { addedBy: me.email });
      ru = Object.assign(ru, { after: await route(me, idw, 'MINE2', { title: 'still not mine' }) });
      expect(dataOf(await getMap(idw), 'MINE2').addedBy === boss.email && ru.after.status === 403,
        `the owner cannot hand the stamp to somebody (route ${ru.status}, old path ${forgedOld.status}; stored ${dataOf(await getMap(idw), 'MINE2').addedBy}; the collaborator still ${codeOf(ru.after)})`);
      // handed over to a colleague: no longer theirs, so no longer theirs to rename or remove; handed back, it is again
      await route(boss, idw, sw.id, { owner: other.email });
      ru = await route(me, idw, sw.id, { title: 'handed over' });
      let rm = await removeStep(me, idw, sw.id);
      expect(ru.status === 403 && ru.json.code === 'own_added_only' && rm.status === 403 && rm.json.code === 'own_added_only' && !!nodeOf(await getMap(idw), sw.id),
        `added by them but handed to a colleague: neither renamed nor removed (${codeOf(ru)}, ${codeOf(rm)})`);
      await route(boss, idw, sw.id, { owner: me.email });
      ru = await route(me, idw, sw.id, { title: 'mine again' });
      expect(ru.status === 200 && dataOf(await getMap(idw), sw.id).title === 'mine again', `handed back: renamed again (${codeOf(ru)})`);
      // with a sub-step under it: only the owner or an editor removes it (it would detach the work under it)
      const kid = await routeAdd(me, { mapId: idw, parentId: sw.id, title: 'a sub-step of mine' });
      rm = await removeStep(me, idw, sw.id);
      expect(kid.status === 200 && rm.status === 403 && rm.json.code === 'has_children' && !!nodeOf(await getMap(idw), sw.id),
        `a step with a sub-step is not removed by the collaborator (${kid.status}; ${codeOf(rm)})`);
      rm = await removeStep(me, idw, kid.json.nodeId);
      expect(rm.status === 200 && !nodeOf(await getMap(idw), kid.json.nodeId), `the sub-step itself (added by them, theirs, nothing under it) goes (${codeOf(rm)})`);
      rm = await removeStep(me, idw, sw.id);
      const gone = await getMap(idw);
      expect(rm.status === 200 && !nodeOf(gone, sw.id) && !gone.edges.some((ed) => ed.source === sw.id || ed.target === sw.id), `then the step goes too, with its links (${codeOf(rm)})`);
      const logRm = await rows('map_changes', `map = "${idw}" && item_id = "${sw.id}" && field = "deleted"`);
      expect(logRm.length === 1 && logRm[0].actor_email === me.email, `the change log holds the removal under the collaborator's name (${logRm.map((c) => c.actor_email).join(',')})`);
      // a step from before the stamp (no addedBy, e.g. on an instance that is already running): the old rule, editors only
      const old = await routeAdd(me, { mapId: idw, parentId: 'auto', title: 'from before the stamp' });
      inst.exec(`sqlite3 /app/pb_data/data.db "UPDATE goalmaps SET nodes = (SELECT json_group_array(json(CASE WHEN json_extract(value, '$.id') = '${old.json.nodeId}' THEN json_remove(value, '$.data.addedBy') ELSE value END)) FROM json_each(goalmaps.nodes)) WHERE id = '${idw}'"`);
      const unstamped = nodeOf(await getMap(idw), old.json.nodeId);
      ru = await route(me, idw, old.json.nodeId, { title: 'renamed old' });
      rm = await removeStep(me, idw, old.json.nodeId);
      expect(!!unstamped && unstamped.data.addedBy === undefined && ru.status === 403 && rm.status === 403 && !!nodeOf(await getMap(idw), old.json.nodeId),
        `a step without the stamp is neither renamed nor removed by the collaborator, though it is theirs (${unstamped && JSON.stringify(unstamped.data.addedBy)}; ${codeOf(ru)}, ${codeOf(rm)})`);
      await route(boss, idw, old.json.nodeId, { status: 'in_progress' });
      expect(!dataOf(await getMap(idw), old.json.nodeId).addedBy, `a later save does not stamp it with whoever saved (${JSON.stringify(dataOf(await getMap(idw), old.json.nodeId).addedBy)})`);
      // a reader (a collaborator moved down to reading) renames and removes nothing, not even what they added
      const later = await routeAdd(me, { mapId: idw, parentId: 'auto', title: 'added while collaborating' });
      await share(boss, idw, { action: 'update_permission', memberEmail: me.email, permission: 'read' });
      v1 = (await getMap(idw)).updated;
      ru = await route(me, idw, later.json.nodeId, { title: 'renamed as a reader' });
      rm = await removeStep(me, idw, later.json.nodeId);
      expect(later.status === 200 && ru.status === 403 && ru.json.code === 'status_only' && rm.status === 403 && rm.json.code === 'status_only' && (await getMap(idw)).updated === v1,
        `a reader neither renames nor removes a step they added (${codeOf(ru)}, ${codeOf(rm)})`);
    }

    // the answer, the follow-ups and the refusals
    const b = wide('Add answer');
    const id = await createMap(boss, 'Add answer', b.nodes, b.edges);
    await share(boss, id, { action: 'share', email: other.email, permission: 'work', quiet: true });
    const n0 = (await rows('notifications', `user = "${other.id}"`)).length;
    let r = await routeAdd(boss, { mapId: id, parentId: 'MINE2', title: '  a step for a colleague  ', data: { owner: other.email, deadline: inDays(3), hacked: 'x', addedBy: other.email } });
    let rec = await getMap(id);
    const st = nodeOf(rec, (r.json || {}).nodeId);
    expect(r.status === 200 && st && r.json.updated === rec.updated && r.json.node.id === st.id && r.json.edge.source === 'MINE2' && r.json.edge.target === st.id,
      `the answer carries the stored step, its link and the new version (${r.status} ${JSON.stringify(r.json).slice(0, 140)})`);
    expect(st && st.data.color === '#00aa00' && st.data.status === 'todo' && st.data.owner === other.email && st.data.assignedBy === boss.email && st.data.hacked === undefined
      && st.data.addedBy === boss.email,
      `the step takes its parent's colour, is stamped with its assigner and with who added it (whatever was sent) and unknown fields are dropped (${st && JSON.stringify(st.data).slice(0, 220)})`);
    await sleep(1500);
    expect((await rows('notifications', `user = "${other.id}"`)).length === n0 + 1, 'the assignee is told once');
    const log8 = await rows('map_changes', `map = "${id}" && item_id = "${st && st.id}"`);
    expect(log8.length >= 1 && log8.every((c) => c.actor_email === boss.email), `the change log holds the new step under my name (${log8.map((c) => c.kind + ':' + c.field).join(',')})`);
    const v8 = rec.updated;
    const refuse = async (body, label, status, code) => {
      const rr = await routeAdd(boss, Object.assign({ mapId: id, parentId: 'auto', title: 'x' }, body));
      expect(rr.status === status && (rr.json || {}).code === code, `${label} → ${status} ${code} (${rr.status} ${(rr.json || {}).code})`);
    };
    await refuse({ title: '   ' }, 'an empty title', 400, 'bad_request');
    await refuse({ title: 7 }, 'a title that is a number', 400, 'bad_request');
    await refuse({ data: [1] }, 'data as a list', 400, 'bad_request');
    await refuse({ data: { status: 'finished' } }, 'a status that does not exist', 400, 'bad_request');
    await refuse({ parentId: { evil: 1 } }, 'a parent that is an object', 400, 'bad_request');
    await refuse({ parentId: 'NOPE' }, 'an unknown parent', 404, 'parent_not_found');
    await refuse({ parentId: 'NOTE' }, 'a note as a parent', 404, 'parent_not_found');
    await refuse({ mapId: 'aaaaaaaaaaaaaaa' }, 'an unknown project', 404, 'map_not_found');
    expect((await getMap(id)).updated === v8, 'none of the refused requests wrote into the project');
    r = await api('POST', '/api/kb/node-add', { body: { mapId: id, parentId: 'auto', title: 'x' } });
    expect(r.status === 401, `without a sign-in → 401 (${r.status})`);
    r = await routeAdd(boss, { mapId: id, parentId: 'auto', title: 'T'.repeat(900), data: { description: 'D'.repeat(20000) } });
    const long = nodeOf(await getMap(id), (r.json || {}).nodeId);
    expect(r.status === 200 && long.data.title.length === 500 && long.data.description.length === 10000, `lengths are cut as on every other path (${long && long.data.title.length}, ${long && long.data.description.length})`);
    // the title is the checked one: `data` cannot put another (or an empty one) over it
    r = await routeAdd(boss, { mapId: id, parentId: 'auto', title: 'the real title', data: { title: '' } });
    expect(r.status === 200 && nodeOf(await getMap(id), r.json.nodeId).data.title === 'the real title', 'a title inside data does not override the title of the request');
    r = await routeAdd(boss, { mapId: id, parentId: 'auto', title: 'folded', data: { collapsed: { big: 'x'.repeat(5000) } } });
    expect(r.status === 200 && nodeOf(await getMap(id), r.json.nodeId).data.collapsed === true, '"collapsed" is stored as yes/no, not as whatever was sent');
    // "auto" in a project whose main goal carries the name of a built-in property
    const odd = { nodes: [Object.assign(apex('Odd'), { id: 'constructor' }), node('A', 'a step', {})], edges: [{ id: 'e-A', source: 'constructor', target: 'A' }] };
    const oid = await createMap(boss, 'Odd', odd.nodes, odd.edges);
    r = await routeAdd(boss, { mapId: oid, parentId: 'auto', title: 'under the main goal' });
    expect(r.status === 200 && (r.json.edge || {}).source === 'constructor', `"auto" finds a main goal whose id is "constructor" (${r.status} ${JSON.stringify((r.json || {}).edge || r.json).slice(0, 100)})`);
    // ten steps added at once by two people: ten steps, ten different ids, every one linked
    const c = baseline('Add at once');
    const cid = await createMap(boss, 'Add at once', c.nodes, c.edges);
    await share(boss, cid, { action: 'share', email: me.email, permission: 'edit', quiet: true });
    const many = await Promise.all(Array.from({ length: 10 }, (_, i) => routeAdd(i % 2 ? me : boss, { mapId: cid, parentId: 'auto', title: `at once ${i}` })));
    rec = await getMap(cid);
    const addedNow = rec.nodes.filter((n) => /^at once /.test(n.data.title || ''));
    expect(many.every((x) => x.status === 200) && addedNow.length === 10 && new Set(rec.nodes.map((n) => n.id)).size === rec.nodes.length && addedNow.every((n) => rec.edges.filter((e) => e.target === n.id && e.source === 'R').length === 1),
      `ten steps added at once: all stored, ids unique, each linked once (${many.map((x) => x.status).join(',')}; ${addedNow.length})`);
    const spots = new Set(rec.nodes.map((n) => `${Math.round(n.position.x)},${Math.round(n.position.y)}`));
    expect(spots.size === rec.nodes.length, 'and no two steps lie on the same spot');
    // a damaged project → the old path
    const d = baseline('Add damaged');
    const did = await createMap(boss, 'Add damaged', d.nodes, d.edges);
    inst.exec(`sqlite3 /app/pb_data/data.db "UPDATE goalmaps SET edges = json_insert(edges, '$[#]', json_object('id', 'e-second', 'source', 'OTHER', 'target', 'MINE')) WHERE id = '${did}'"`);
    r = await routeAdd(boss, { mapId: did, parentId: 'auto', title: 'x' });
    expect(r.status === 400 && r.json.code === 'legacy_save' && (await getMap(did)).nodes.length === 5, `a damaged project → "take the old path", nothing added (${r.status} ${r.json.code})`);
  }
});
