// Client × server parity of "what may I do with this step" (analysis 5, x7-1 / x7-3).
// For every access level (owner, co-manager, team edit, collaborate, read, none) and for my own and
// somebody else's step, every action is really SENT to the server as that person:
//   what frontend/src/lib/permissions.js allows, the server must accept,
//   what it denies, the server must refuse.
// A change of a server rule without the client (or the other way round) turns this suite red.
// Second part: a locked instance (KB_PREDPLATNE_SKONCILO=1) refuses every one of the actions.
// The one decided difference between the two ways below (Richard 17 Dec 2026): a collaborator plans
// their own work and adds a step through today's routes only — the old way saves the whole project,
// which stays with the edit level (the older apps that use it do not offer either action). The same for
// renaming, removing and stashing a step the collaborator added themselves (Richard 23 Dec 2026) — the third part
// below creates such a step as the collaborator and sends the actions to it. The fourth part: where a collaborator adds
// (under the goal or their own step, Richard 24 Dec 2026), through the routes and the API.
const fs = require('fs');
const path = require('path');
const H = require('./_harness');
const { expect, PW } = H;

const permSrc = fs.readFileSync(path.join(__dirname, '../frontend/src/lib/permissions.js'), 'utf8');
const P = new Function(permSrc.replace(/^export /gm, '') + '\nreturn { LEVELS, STEP_ACTIONS, projectLevel, stepPermissions };')();

const tomorrow = () => { const d = new Date(Date.now() + 86400000); return d.toISOString().slice(0, 10); };
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

H.beh(async () => {
  let inst = await H.startInstance({ slug: 'step-perms', volume: true, env: { KB_UVODNI_MAPA: 0 } });
  let api = inst.api;
  const reg = async (email) => {
    await api('POST', '/api/collections/users/records', { body: { email, password: PW, passwordConfirm: PW, language: 'cs' } });
    const r = await api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: PW } });
    return { token: r.json.token, id: r.json.record.id, email };
  };
  const boss = await reg('boss@perm.cz');
  const me = await reg('me@perm.cz');
  const other = await reg('other@perm.cz');

  const node = (id, title, data) => ({ id, type: 'goalNode', position: { x: 0, y: 200 }, data: Object.assign({ title, status: 'todo', nodeType: 'normal', description: '', color: '', deadline: '', goalType: '', apexText: '' }, data) });
  const baseline = (title) => ({
    nodes: [
      { id: 'R', type: 'apexNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', apexText: title, title: '', status: 'todo' } },
      node('MINE', 'my step', { owner: me.email, deadline: inDays(5), assignedBy: boss.email }),
      node('OTHER', 'their step', { owner: other.email, deadline: inDays(6), assignedBy: boss.email }),
      node('MINE2', 'my step without a deadline', { owner: me.email }),
      node('OTHER2', 'their step without a deadline', { owner: other.email }),
    ],
    edges: ['MINE', 'OTHER', 'MINE2', 'OTHER2'].map((t) => ({ id: `e-${t}`, source: 'R', target: t })),
  });

  // one project per level, owned by `boss` (for "owner" the project is mine)
  const setup = async (level) => {
    const who = level === 'owner' ? me : boss;
    const title = `P-${level}`;
    const m = (await api('POST', '/api/collections/goalmaps/records', { token: who.token, body: Object.assign({ title, owner: who.id, owner_email: who.email }, baseline(title)) })).json;
    const share = (body) => api('POST', '/api/kb/share', { token: who.token, body: Object.assign({ mapId: m.id }, body) });
    // `other` always sees the project as a collaborator (their steps must be valid assignees)
    await share({ action: 'share', email: other.email, permission: 'work', quiet: true });
    let r = { status: 200 };
    if (level === 'comanager') r = await share({ action: 'share', email: me.email, permission: 'edit', quiet: true });
    if (level === 'edit') r = await share({ action: 'set_team_access', access: 'edit' });
    if (level === 'work') r = await share({ action: 'share', email: me.email, permission: 'work', quiet: true });
    if (level === 'read') r = await share({ action: 'share', email: me.email, permission: 'read', quiet: true });
    if (r.status !== 200) throw new Error(`share for ${level} failed: ${r.status} ${JSON.stringify(r.json).slice(0, 120)}`);
    return { id: m.id, who, title };
  };
  const reset = async (p) => {
    const cur = (await api('GET', `/api/collections/goalmaps/records/${p.id}`, { token: p.who.token })).json;
    const r = await api('PATCH', `/api/collections/goalmaps/records/${p.id}`, { token: p.who.token, body: Object.assign(baseline(p.title), { base_updated: cur.updated }) });
    if (r.status !== 200) throw new Error(`reset failed: ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
  };
  // the map as `me` sees it, and a save of changed nodes the way the client does it (with base_updated)
  const saveNodes = async (p, change) => {
    const got = await api('GET', `/api/collections/goalmaps/records/${p.id}`, { token: me.token });
    const cur = got.status === 200 ? got.json : Object.assign({ updated: '' }, baseline(p.title));
    const next = change({ nodes: cur.nodes || [], edges: cur.edges || [] });
    return api('PATCH', `/api/collections/goalmaps/records/${p.id}`, { token: me.token, body: Object.assign(next, got.status === 200 ? { base_updated: cur.updated } : {}) });
  };
  const patchNode = (p, id, data) => saveNodes(p, (m) => ({ nodes: m.nodes.map((n) => (n.id === id ? Object.assign({}, n, { data: Object.assign({}, n.data, data) }) : n)) }));

  const nodeUpdate = (p, id, data) => api('POST', '/api/kb/node-update', { token: me.token, body: { mapId: p.id, nodeId: id, data } });
  let shareSeq = 0; // a fresh address every time (the same one twice is refused as a duplicate)
  // every action = what the client really sends for it; returns the last status
  // lib/taskActions.js patchNodeData changes one step two ways, and BOTH stay in service:
  //   route  — the targeted route /api/kb/node-update (today's client)
  //   legacy — save the whole map, a refused pure status change → /node-status (older clients, the
  //            Windows / Android app, and the fallback of today's client)
  // The whole table below runs once per way (tests/node-update.js compares them field by field).
  let way = 'route';
  const change = (p, id, data) => {
    if (way === 'route') return nodeUpdate(p, id, data);
    return patchNode(p, id, data).then((r) => (r.status >= 400 && Object.keys(data).join() === 'status'
      ? api('POST', '/api/kb/node-status', { token: me.token, body: { mapId: p.id, nodeId: id, status: data.status } }) : r));
  };
  // MINE / OTHER carry a deadline: the removal goes to their twin without one (MINE2 / OTHER2); a created step itself
  const removable = (id) => (/^(MINE|OTHER)$/.test(id) ? `${id}2` : id);
  const SEND = {
    status: (p, id) => change(p, id, { status: 'in_progress' }),
    plan: (p, id) => change(p, id, { plannedOn: tomorrow() }),
    // the details beyond the name (the name is `rename`, its own action since a collaborator renames a step they added)
    edit: (p, id) => change(p, id, { description: 'changed' }),
    rename: (p, id) => change(p, id, { title: 'renamed' }),
    assign: (p, id) => change(p, id, { owner: id.startsWith('MINE') ? other.email : me.email }),
    icon: (p, id) => change(p, id, { icon: '🚀' }),
    // today's client adds through /api/kb/node-add (lib/mapNodes.js addNodeToMap), the old one saved the whole project
    addChild: (p, id) => (way === 'route'
      ? api('POST', '/api/kb/node-add', { token: me.token, body: { mapId: p.id, parentId: id, title: 'new sub-goal' } })
      : saveNodes(p, (m) => ({ nodes: m.nodes.concat([node('NEW', 'new sub-goal', {})]), edges: m.edges.concat([{ id: 'e-NEW', source: id, target: 'NEW' }]) }))),
    // remove a step without a deadline (a step with a deadline has one more rule: only its assigner): today's client
    // through /node-update `remove` (api/kbSend.js nodeRemove), the old one saved the whole project without it
    delete: (p, id) => (way === 'route'
      ? api('POST', '/api/kb/node-update', { token: me.token, body: { mapId: p.id, nodeId: removable(id), remove: true } })
      : saveNodes(p, (m) => ({ nodes: m.nodes.filter((n) => n.id !== removable(id)), edges: m.edges.filter((e) => e.target !== removable(id)) }))),
    defer: (p, id) => SEND.delete(p, id), // stash = the idea (my own record) + the same removal from the map
    attach: (p, id) => api('POST', '/api/collections/node_files/records', { token: me.token, body: { map: p.id, node_id: id, url: 'https://example.com/doc', name: 'doc', size: 0 } }),
    deadlineRequest: (p, id) => api('POST', '/api/kb/deadline-requests', { token: me.token, body: { mapId: p.id, nodeId: id, action: 'request', date: inDays(9), note: 'x' } }),
    comment: (p, id) => api('POST', '/api/collections/comments/records', { token: me.token, body: { goalmap: p.id, node_id: id, text: 'a comment' } }),
    share: (p, id) => api('POST', '/api/kb/share', { token: me.token, body: { action: 'share', mapId: p.id, email: `third-${id.toLowerCase()}-${++shareSeq}@perm.cz`, permission: 'read', quiet: true } }),
  };
  const accepted = (r) => r.status >= 200 && r.status < 300 && !(r.json && r.json.error);
  // what only today's routes let a collaborator do (see the header)
  const routeOnly = (level, action) => level === 'work' && ['plan', 'addChild', 'rename', 'delete', 'defer'].includes(action);

  const projects = {};
  for (const level of P.LEVELS) {
    console.log(`== ${level} ==`);
    const p = await setup(level);
    projects[level] = p;
    // the level the CLIENT reads from the project's data is the level we set on the server
    const seen = await api('GET', `/api/collections/goalmaps/records/${p.id}`, { token: me.token });
    const dto = seen.status === 200 ? { created_by_id: seen.json.owner, created_by: seen.json.owner_email, shared_with: seen.json.shared_with || [], shared_with_edit: seen.json.shared_with_edit || [], shared_with_work: seen.json.shared_with_work || [], team_access: seen.json.team_access || '' } : null;
    expect(P.projectLevel(dto, me) === level, `the client reads the level „${level}“ from the project's data (got ${P.projectLevel(dto, me)})`);
    for (const whose of ['mine', 'other']) {
      const id = whose === 'mine' ? 'MINE' : 'OTHER';
      const perms = P.stepPermissions({ level, mine: whose === 'mine' });
      for (way of ['route', 'legacy']) {
        const line = [];
        const wrong = [];
        for (const action of P.STEP_ACTIONS) {
          await reset(p);
          const r = await SEND[action](p, id);
          line.push(`${action}:${r.status}`);
          const want = !!perms[action] && !(way === 'legacy' && routeOnly(level, action));
          if (accepted(r) !== want) wrong.push(`${action}: client ${perms[action] ? 'ALLOWS' : 'DENIES'}${want === !!perms[action] ? '' : ' (route only)'}, server ${r.status} ${JSON.stringify(r.json || {}).slice(0, 120)}`);
        }
        const allowed = P.STEP_ACTIONS.filter((a) => perms[a]).length;
        expect(wrong.length === 0, `${level}/${whose}, ${way}: ${allowed} allowed = accepted, ${P.STEP_ACTIONS.length - allowed} denied = refused (${line.join(' ')})${wrong.length ? ' — ' + wrong.join(' | ') : ''}`);
      }
      way = 'route';
    }
  }

  console.log('== work: a step the collaborator ADDED — rename, remove and stash it while it is theirs (Richard 23 Dec 2026) ==');
  {
    const p = projects.work;
    const ADDED_ACTIONS = ['status', 'plan', 'edit', 'rename', 'delete', 'defer', 'assign', 'icon'];
    for (const whose of ['added', 'addedOther']) {
      const perms = P.stepPermissions({ level: 'work', mine: whose === 'added', added: true });
      for (way of ['route', 'legacy']) {
        const line = [];
        const wrong = [];
        for (const action of ADDED_ACTIONS) {
          await reset(p);
          const made = await api('POST', '/api/kb/node-add', { token: me.token, body: { mapId: p.id, parentId: 'auto', title: 'my added step' } });
          const id = made.json && made.json.nodeId;
          if (made.status !== 200 || !id) { wrong.push(`${action}: the collaborator could not add the step (${made.status})`); continue; }
          if (!made.json.node || made.json.node.data.addedBy !== me.email) wrong.push(`${action}: the stored step is not stamped as added by the collaborator (${JSON.stringify((made.json.node || {}).data || {}).slice(0, 80)})`);
          if (whose === 'addedOther') {
            const h = await api('POST', '/api/kb/node-update', { token: boss.token, body: { mapId: p.id, nodeId: id, data: { owner: other.email } } });
            if (h.status !== 200) { wrong.push(`${action}: handing the step over failed (${h.status})`); continue; }
          }
          const r = await SEND[action](p, id);
          line.push(`${action}:${r.status}`);
          const want = !!perms[action] && !(way === 'legacy' && routeOnly('work', action));
          if (accepted(r) !== want) wrong.push(`${action}: client ${perms[action] ? 'ALLOWS' : 'DENIES'}${want === !!perms[action] ? '' : ' (route only)'}, server ${r.status} ${JSON.stringify(r.json || {}).slice(0, 120)}`);
        }
        expect(wrong.length === 0, `work/${whose}, ${way}: client = server (${line.join(' ')})${wrong.length ? ' — ' + wrong.join(' | ') : ''}`);
      }
      way = 'route';
    }
  }

  console.log('== work: a new step goes under the goal or under the collaborator\'s own step, not under somebody else\'s (Richard 24 Dec 2026) ==');
  {
    // under somebody else's step the new one made that step a group: its due date fell out of its owner's My day
    const p = projects.work;
    const add = (parentId) => api('POST', '/api/kb/node-add', { token: me.token, body: { mapId: p.id, parentId, title: 'a new step' } });
    for (const [parentId, want, what] of [
      ['auto', true, 'the goal (auto)'], ['R', true, 'the goal by its id'],
      ['MINE', true, 'my own step'], ['MINE2', true, 'my own step without a due date'],
      ['OTHER', false, 'somebody else\'s step'], ['OTHER2', false, 'somebody else\'s step without a due date'],
      ['', false, 'no parent (a loose step next to the goal)'],
    ]) {
      await reset(p);
      const r = await add(parentId);
      expect(accepted(r) === want, `/node-add under ${what}: ${want ? 'accepted' : 'refused'} (${r.status} ${JSON.stringify(r.json || {}).slice(0, 110)})`);
      if (!want) expect(r.status === 403 && r.json && r.json.code === 'work_parent' && /pod cíl projektu nebo pod svůj vlastní úkol/.test(r.json.error || ''), `… 403 work_parent with the sentence that says where it can go`);
    }
    await reset(p);
    const made = await add('auto');
    const under = made.json && made.json.nodeId ? await add(made.json.nodeId) : { status: 0 };
    expect(accepted(under), `/node-add under a step the collaborator added themselves (theirs): accepted (${under.status})`);
    const after = (await api('GET', `/api/collections/goalmaps/records/${p.id}`, { token: boss.token })).json;
    expect(!(after.edges || []).some((x) => x.source === 'OTHER' || x.source === 'OTHER2'), 'somebody else\'s steps stayed without sub-steps (not one refused add slipped in)');

    // the API: a key acting for the collaborator — the same rule; nested items under their new item are fine
    const key = await api('POST', '/api/flowmap/api-keys', { token: me.token, body: { label: 'perm', scope: 'read_write' } });
    expect(key.status === 200 && !!(key.json && key.json.token), `the collaborator gets a read_write key (${key.status})`);
    const v1add = async (body) => {
      const m = await api('GET', `/api/kb/v1/maps/${p.id}`, { bearer: key.json.token });
      return api('POST', `/api/kb/v1/maps/${p.id}/nodes`, { bearer: key.json.token, body: Object.assign({ base_updated: (m.json || {}).updated }, body) });
    };
    for (const [body, want, what] of [
      [{ items: [{ title: 'v1 at the top' }] }, true, 'parent_id left out (under the goal)'],
      [{ parent_id: 'R', items: [{ title: 'v1 under the goal' }] }, true, 'the goal by its id'],
      [{ parent_id: 'MINE', items: [{ title: 'v1 mine', children: [{ title: 'v1 nested' }] }] }, true, 'my own step, with a nested item'],
      [{ parent_id: 'OTHER', items: [{ title: 'v1 theirs' }] }, false, 'somebody else\'s step'],
      [{ parent_id: 'OTHER2', items: [{ title: 'v1 theirs', children: [{ title: 'v1 nested' }] }] }, false, 'somebody else\'s step, with a nested item'],
    ]) {
      await reset(p);
      const r = await v1add(body);
      expect(accepted(r) === want, `v1 add under ${what}: ${want ? 'accepted' : 'refused'} (${r.status} ${JSON.stringify(r.json || {}).slice(0, 110)})`);
      if (!want) expect(r.status === 403 && /pod cíl projektu \(parent_id vynechte\)/.test((r.json || {}).error || ''), '… 403 with the sentence for the API (leave parent_id out)');
    }
    // the goal is the goal node, never "the first step" (checkup 25 Dec 2026): a project without a goal node (founded
    // through the REST collection or an imported file) and one whose goal is an old goalNode with nodeType "apex" behind
    // a loose step — the server took their first root for the goal, somebody's plain step, and added under it
    const shared = async (title, nodes, edges) => {
      const m = (await api('POST', '/api/collections/goalmaps/records', { token: boss.token, body: { title, owner: boss.id, owner_email: boss.email, nodes, edges } })).json;
      const s = m && m.id ? await api('POST', '/api/kb/share', { token: boss.token, body: { action: 'share', mapId: m.id, email: me.email, permission: 'work', quiet: true } }) : { status: 0 };
      return s.status === 200 ? m : null;
    };
    const parentIn = async (mapId, nodeId) => { const e = (((await api('GET', `/api/collections/goalmaps/records/${mapId}`, { token: boss.token })).json || {}).edges || []).find((x) => x.target === nodeId); return e ? e.source : ''; };
    const kidsIn = async (mapId, id) => (((await api('GET', `/api/collections/goalmaps/records/${mapId}`, { token: boss.token })).json || {}).edges || []).filter((x) => x.source === id).length;
    const addIn = (mapId, parentId, title) => api('POST', '/api/kb/node-add', { token: me.token, body: { mapId, parentId, title } });
    const v1In = async (mapId, body) => {
      const m = await api('GET', `/api/kb/v1/maps/${mapId}`, { bearer: key.json.token });
      return api('POST', `/api/kb/v1/maps/${mapId}/nodes`, { bearer: key.json.token, body: Object.assign({ base_updated: (m.json || {}).updated }, body) });
    };
    const NG = await shared('No goal', [node('B', 'the boss\'s step', { owner: boss.email, deadline: inDays(3) }), node('D', 'another step'), node('C', 'under D')],
      [{ id: 'e-D-C', source: 'D', target: 'C' }]);
    expect(!!NG, 'a project without a goal node, shared with the collaborator');
    const ngAuto = await addIn(NG.id, 'auto', 'quick add, no goal');
    expect(accepted(ngAuto) && ngAuto.json.nodeId && await parentIn(NG.id, ngAuto.json.nodeId) === '',
      `no goal node: the quick add ("auto") makes a step at the top, not under the boss's first step (${ngAuto.status}, parent "${ngAuto.json && ngAuto.json.nodeId ? await parentIn(NG.id, ngAuto.json.nodeId) : '?'}")`);
    const ngB = await addIn(NG.id, 'B', 'under the boss\'s first step');
    expect(ngB.status === 403 && (ngB.json || {}).code === 'work_parent', `no goal node: under the boss's first step by its id: 403 work_parent (${ngB.status})`);
    const ngV1 = await v1In(NG.id, { parent_id: 'B', items: [{ title: 'v1 under the first step' }] });
    expect(ngV1.status === 403 && (ngV1.json || {}).code === 'work_parent', `no goal node: v1 under the boss's first step: 403 work_parent (${ngV1.status} ${JSON.stringify(ngV1.json || {}).slice(0, 90)})`);
    const ngTop = await v1In(NG.id, { items: [{ title: 'v1 at the top' }] });
    expect(accepted(ngTop), `no goal node: v1 with parent_id left out puts it at the top (${ngTop.status})`);
    expect(await kidsIn(NG.id, 'B') === 0, 'the boss\'s first step stayed a task, not a group (its due date stays in his My day)');
    const OG = await shared('Old goal', [node('F', 'a loose step of the boss', { owner: boss.email, deadline: inDays(4) }),
      { id: 'OG', type: 'goalNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', apexText: 'Old goal', title: '', status: 'todo' } }], []);
    expect(!!OG, 'a project whose goal is an old goalNode with nodeType "apex", behind a loose step');
    const ogAuto = await addIn(OG.id, 'auto', 'quick add, old goal');
    expect(accepted(ogAuto) && ogAuto.json.nodeId && await parentIn(OG.id, ogAuto.json.nodeId) === 'OG',
      `old goal: the quick add goes under the goal (${ogAuto.status}, parent "${ogAuto.json && ogAuto.json.nodeId ? await parentIn(OG.id, ogAuto.json.nodeId) : '?'}")`);
    const ogGoal = await addIn(OG.id, 'OG', 'under the old goal');
    const ogF = await addIn(OG.id, 'F', 'under the loose step');
    expect(accepted(ogGoal) && ogF.status === 403 && (ogF.json || {}).code === 'work_parent' && await kidsIn(OG.id, 'F') === 0,
      `old goal: under the goal by its id accepted (${ogGoal.status}), under the boss's loose step 403 (${ogF.status})`);

    // an editor still adds anywhere (the rule is the collaborator's only)
    await reset(projects.comanager);
    const ed = await api('POST', '/api/kb/node-add', { token: me.token, body: { mapId: projects.comanager.id, parentId: 'OTHER', title: 'an editor\'s sub-step' } });
    expect(accepted(ed), `a co-manager adds under somebody else's step (${ed.status})`);
    await reset(p);
  }

  console.log('== locked instance (subscription over) ==');
  {
    for (const level of P.LEVELS) await reset(projects[level]);
    inst.pause();
    const locked = await H.startInstance({ slug: 'step-perms-lock', volume: inst.volume, env: { KB_UVODNI_MAPA: 0, KB_PREDPLATNE_SKONCILO: 1 } });
    api = locked.api;
    const cfg = await api('GET', '/api/kb/config');
    expect(cfg.json && cfg.json.subscription_ended === true, 'the config says the subscription is over');
    for (const level of ['owner', 'comanager', 'work']) {
      const p = projects[level];
      const perms = P.stepPermissions({ level, mine: true, locked: 'subscription.ended' });
      const line = [];
      let ok = true;
      for (const action of P.STEP_ACTIONS) {
        const r = await SEND[action](p, 'MINE');
        line.push(`${action}:${r.status}`);
        if (accepted(r) !== !!perms[action]) { ok = false; console.log(`     ${action}: client ${perms[action]}, server ${r.status}`); }
      }
      expect(ok, `locked, ${level}: every action denied by the client and refused by the server (${line.join(' ')})`);
    }
  }
}, { nazev: 'STEP PERMISSIONS × SERVER' });
