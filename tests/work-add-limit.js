// A collaborator adds at most KB_WORK_ADD_MAX_PER_HOUR tasks an hour to other people's projects (Richard 24 Dec 2026):
// a script or an agent with a collaborator's key must not flood somebody else's project.
//   • the app (/api/kb/node-add) and the API (v1 POST /maps/{id}/nodes, which the assistant uses too) share ONE count,
//     a v1 tree counts every task in it
//   • a refused write (a wrong parent, a tree over the rest, one the save itself refuses) uses nothing up
//   • owners and editors are not limited
//   • above it 429 work_add_rate with a sentence in the person's language
// The suite starts the instance with a limit of 3 so it needs only a handful of writes.
const H = require('./_harness');
const { expect } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'work-add-limit', env: { KB_UVODNI_MAPA: 0, KB_WORK_ADD_MAX_PER_HOUR: 3 } });
  const { api } = inst;
  const reg = async (email, language = 'cs') => {
    await inst.register(email, { language });
    const r = await api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: H.PW } });
    return { token: r.json.token, id: r.json.record.id, email };
  };
  const boss = await reg('boss@limit.cz');
  const jana = await reg('jana@limit.cz');
  const petr = await reg('petr@limit.cz');
  const anna = await reg('anna@limit.cz', 'en');
  const eva = await reg('eva@limit.cz');
  const ota = await reg('ota@limit.cz');

  const node = (id, title, data) => ({ id, type: 'goalNode', position: { x: 0, y: 200 }, data: Object.assign({ title, status: 'todo', nodeType: 'normal' }, data || {}) });
  const map = (await api('POST', '/api/collections/goalmaps/records', { token: boss.token, body: {
    title: 'Sklad', owner: boss.id, owner_email: boss.email,
    nodes: [{ id: 'R', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', apexText: 'Sklad', title: '', status: 'todo' } }, node('B', 'Boss step', { owner: boss.email })],
    edges: [{ id: 'e-B', source: 'R', target: 'B' }],
  } })).json;
  for (const who of [jana, petr, anna, eva, ota]) {
    const r = await api('POST', '/api/kb/share', { token: boss.token, body: { action: 'share', mapId: map.id, email: who.email, permission: 'work', quiet: true } });
    expect(r.status === 200, `${who.email} collaborates on the project (${r.status})`);
  }
  const add = (who, parentId = 'auto', title = 'a task') => api('POST', '/api/kb/node-add', { token: who.token, body: { mapId: map.id, parentId, title } });
  const nodes = async () => ((await api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: boss.token })).json.nodes || []);
  const titled = async (title) => (await nodes()).filter((n) => n.data && n.data.title === title).length;

  console.log('== the app: three adds go, the fourth is refused with the sentence ==');
  for (let i = 1; i <= 3; i++) {
    const r = await add(jana, 'auto', `Jana ${i}`);
    expect(r.status === 200, `Jana's add ${i} of 3 is stored (${r.status})`);
  }
  const over = await add(jana, 'auto', 'Jana 4');
  expect(over.status === 429 && (over.json || {}).code === 'work_add_rate', `the fourth add in the hour: 429 work_add_rate (${over.status} ${JSON.stringify(over.json || {}).slice(0, 120)})`);
  expect(/nejvýš 3 úkolů za hodinu/.test((over.json || {}).error || ''), `… with the sentence that says the limit (${(over.json || {}).error})`);
  expect(await titled('Jana 4') === 0, 'and nothing of it is stored');

  console.log('== the owner is not limited ==');
  for (let i = 1; i <= 4; i++) {
    const r = await add(boss, 'auto', `Boss ${i}`);
    expect(r.status === 200, `the owner's add ${i} is stored (${r.status})`);
  }

  console.log('== a refused add uses nothing up ==');
  for (let i = 1; i <= 3; i++) {
    const r = await add(petr, 'B', `Under boss ${i}`);
    expect(r.status === 403 && (r.json || {}).code === 'work_parent', `Petr's add under the owner's step ${i}: 403 work_parent (${r.status})`);
  }
  for (let i = 1; i <= 3; i++) {
    const r = await add(petr, 'auto', `Petr ${i}`);
    expect(r.status === 200, `Petr's add ${i} of 3 still goes — the refused ones did not count (${r.status})`);
  }
  expect((await add(petr, 'auto', 'Petr 4')).status === 429, 'and his fourth is refused');

  console.log('== a write the save refuses gives its count back (checkup 25 Dec 2026) ==');
  // counted before the save, so a plan that is no day of the calendar (refused while saving) used the hour up
  for (let i = 1; i <= 2; i++) {
    const r = await api('POST', '/api/kb/node-add', { token: eva.token, body: { mapId: map.id, parentId: 'auto', title: `Eva bad plan ${i}`, data: { plannedOn: '2027-02-31' } } });
    expect(r.status === 400, `Eva's add with a plan of 31 February ${i}: refused by the save (${r.status} ${JSON.stringify(r.json || {}).slice(0, 90)})`);
  }
  for (let i = 1; i <= 3; i++) {
    const r = await add(eva, 'auto', `Eva ${i}`);
    expect(r.status === 200, `Eva's add ${i} of 3 still goes — the refused ones gave their count back (${r.status})`);
  }
  // the API: a tree that would take a project over its 1000 steps is refused by the save — its two count nothing
  const big = (await api('POST', '/api/collections/goalmaps/records', { token: boss.token, body: {
    title: 'Velký', owner: boss.id, owner_email: boss.email,
    nodes: [{ id: 'R', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', apexText: 'Velký', title: '', status: 'todo' } }]
      .concat(Array.from({ length: 998 }, (_, i) => node(`N${i}`, `Step ${i}`))),
    edges: Array.from({ length: 998 }, (_, i) => ({ id: `e-N${i}`, source: 'R', target: `N${i}` })),
  } })).json || {};
  const bigShare = big.id ? await api('POST', '/api/kb/share', { token: boss.token, body: { action: 'share', mapId: big.id, email: ota.email, permission: 'work', quiet: true } }) : { status: 0 };
  const otaKey = await api('POST', '/api/flowmap/api-keys', { token: ota.token, body: { label: 'limit', scope: 'read_write' } });
  expect(bigShare.status === 200 && !!(otaKey.json || {}).token, `a project of 999 steps shared with Ota, Ota has a key (${bigShare.status} ${otaKey.status})`);
  const v1to = async (mapId, items) => {
    const m = await api('GET', `/api/kb/v1/maps/${mapId}`, { bearer: otaKey.json.token });
    return api('POST', `/api/kb/v1/maps/${mapId}/nodes`, { bearer: otaKey.json.token, body: { base_updated: (m.json || {}).updated, items } });
  };
  const tooBig = await v1to(big.id, [{ title: 'Ota tree', children: [{ title: 'Ota child' }] }]);
  expect(tooBig.status === 400, `Ota's tree of two would be the 1001st step: refused by the save (${tooBig.status} ${JSON.stringify(tooBig.json || {}).slice(0, 90)})`);
  for (let i = 1; i <= 3; i++) {
    const r = await v1to(map.id, [{ title: `Ota ${i}` }]);
    expect(r.status === 200, `Ota's task ${i} of 3 through the API still goes — the refused tree gave its two back (${r.status})`);
  }

  console.log('== the API shares the count, a tree counts every task, the sentence in English ==');
  const key = await api('POST', '/api/flowmap/api-keys', { token: anna.token, body: { label: 'limit', scope: 'read_write' } });
  expect(key.status === 200 && !!(key.json || {}).token, `Anna gets a read_write key (${key.status})`);
  const v1add = async (items) => {
    const m = await api('GET', `/api/kb/v1/maps/${map.id}`, { bearer: key.json.token });
    return api('POST', `/api/kb/v1/maps/${map.id}/nodes`, { bearer: key.json.token, body: { base_updated: (m.json || {}).updated, items } });
  };
  let r = await v1add([{ title: 'Anna tree', children: [{ title: 'Anna child' }] }]);
  expect(r.status === 200, `a tree of two through the API is stored (2 of 3 used) (${r.status} ${JSON.stringify(r.json || {}).slice(0, 100)})`);
  r = await v1add([{ title: 'Anna too much', children: [{ title: 'Anna too much child' }] }]);
  expect(r.status === 429 && (r.json || {}).code === 'work_add_rate' && /at most 3 tasks an hour/.test((r.json || {}).error || ''),
    `another tree of two would be four: 429 with the English sentence (${r.status} ${(r.json || {}).error})`);
  expect(await titled('Anna too much') === 0 && await titled('Anna too much child') === 0, 'and nothing of that tree is stored');
  r = await v1add([{ title: 'Anna single' }]);
  expect(r.status === 200, `one more task fits exactly (3 of 3) (${r.status})`);
  const viaApp = await add(anna, 'auto', 'Anna in the app');
  expect(viaApp.status === 429, `then the app refuses her too — one count for the app and the API (${viaApp.status})`);
}, { nazev: 'WORK ADD LIMIT' });
