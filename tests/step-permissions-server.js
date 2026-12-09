// Client × server parity of "what may I do with this step" (analysis 5, x7-1 / x7-3).
// For every access level (owner, co-manager, team edit, collaborate, read, none) and for my own and
// somebody else's step, every action is really SENT to the server as that person:
//   what frontend/src/lib/permissions.js allows, the server must accept,
//   what it denies, the server must refuse.
// A change of a server rule without the client (or the other way round) turns this suite red.
// Second part: a locked instance (KB_PREDPLATNE_SKONCILO=1) refuses every one of the actions.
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
  const SEND = {
    status: (p, id) => change(p, id, { status: 'in_progress' }),
    plan: (p, id) => change(p, id, { plannedOn: tomorrow() }),
    edit: (p, id) => change(p, id, { title: 'renamed' }),
    assign: (p, id) => change(p, id, { owner: id.startsWith('MINE') ? other.email : me.email }),
    icon: (p, id) => change(p, id, { icon: '🚀' }),
    addChild: (p, id) => saveNodes(p, (m) => ({ nodes: m.nodes.concat([node('NEW', 'new sub-goal', {})]), edges: m.edges.concat([{ id: 'e-NEW', source: id, target: 'NEW' }]) })),
    // remove a step without a deadline (a step with a deadline has one more rule: only its assigner)
    delete: (p, id) => saveNodes(p, (m) => ({ nodes: m.nodes.filter((n) => n.id !== `${id.replace(/2$/, '')}2`), edges: m.edges.filter((e) => e.target !== `${id.replace(/2$/, '')}2`) })),
    defer: (p, id) => SEND.delete(p, id), // stash = the idea (my own record) + the same removal from the map
    attach: (p, id) => api('POST', '/api/collections/node_files/records', { token: me.token, body: { map: p.id, node_id: id, url: 'https://example.com/doc', name: 'doc', size: 0 } }),
    deadlineRequest: (p, id) => api('POST', '/api/kb/deadline-requests', { token: me.token, body: { mapId: p.id, nodeId: id, action: 'request', date: inDays(9), note: 'x' } }),
    comment: (p, id) => api('POST', '/api/collections/comments/records', { token: me.token, body: { goalmap: p.id, node_id: id, text: 'a comment' } }),
    share: (p, id) => api('POST', '/api/kb/share', { token: me.token, body: { action: 'share', mapId: p.id, email: `third-${id.toLowerCase()}-${++shareSeq}@perm.cz`, permission: 'read', quiet: true } }),
  };
  const accepted = (r) => r.status >= 200 && r.status < 300 && !(r.json && r.json.error);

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
          if (accepted(r) !== !!perms[action]) wrong.push(`${action}: client ${perms[action] ? 'ALLOWS' : 'DENIES'}, server ${r.status} ${JSON.stringify(r.json || {}).slice(0, 120)}`);
        }
        const allowed = P.STEP_ACTIONS.filter((a) => perms[a]).length;
        expect(wrong.length === 0, `${level}/${whose}, ${way}: ${allowed} allowed = accepted, ${P.STEP_ACTIONS.length - allowed} denied = refused (${line.join(' ')})${wrong.length ? ' — ' + wrong.join(' | ') : ''}`);
      }
      way = 'route';
    }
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
