// Upgrade: data from the last release (KB_STARY_IMAGE, v1.18.2) → the new image over the SAME volume. Covers the
// migration 1797959906_rules_signed_in.
// What is measured: a member was deleted while the OLD version was running, their records are ownerless in the data;
// after the upgrade a caller without a session gets none of them and signed-in people work as before; a rule emptied
// by hand (= public) does not break the start and is closed; a second start changes nothing. Without KB_STARY_IMAGE
// it is skipped:
//   KB_STARY_IMAGE=<image of the last release> KB_TEST_IMAGE=<new> node product/tests/upgrade-rules-signed-in.js
const H = require('./_harness');
const { expect } = H;
const { execSync } = require('child_process');
const STARY = process.env.KB_STARY_IMAGE || '';
const KEPT = ['invoices', 'loginlogs', 'clients', 'external_contacts', 'comments'];

H.beh(async () => {
  if (!STARY) {
    H.preskoceno('KB_STARY_IMAGE is not set; run it on purpose: KB_STARY_IMAGE=<image of the last release>');
    return;
  }
  const env = { KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0, TZ: 'Europe/Prague' };
  const VOL = 'kb-upg-rules-signed-in-data';
  execSync(`docker volume rm -f ${VOL} 2>/dev/null; true`);

  console.log(`== old version (${STARY}) ==`);
  const old = await H.startInstance({ slug: 'upg-rules-old', image: STARY, volume: VOL, env });
  const oldST = await old.superuser();
  await old.register('admin@up.cz', { name: 'Admin' });
  const leaving = await old.register('leaving@up.cz', { name: 'Leaving' });
  await old.register('colleague@up.cz', { name: 'Colleague' });
  const tokA = await old.login('admin@up.cz');
  const tokL = await old.login('leaving@up.cz');
  const map = (await old.api('POST', '/api/collections/goalmaps/records', { token: tokA, body: { title: 'TEAM-PROJECT', team_access: 'edit', edges: [],
    nodes: [{ id: 'R', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', apexText: 'TEAM-PROJECT', title: '', status: 'todo' } }] } })).json;
  const made = {};
  const make = async (col, token, body) => { const r = await old.api('POST', `/api/collections/${col}/records`, { token, body }); if (r.status !== 200) throw new Error(`${col}: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`); made[col] = r.json.id; };
  await make('invoices', oldST, { user: leaving.json.id, year: 2026, number: 1, cislo: '20260001', customer: { name: 'INVOICE-CUSTOMER' }, items: [{ name: 'Work', qty: 1, price: 1000 }], total: 1000, currency: 'CZK' });
  await make('loginlogs', tokL, {});
  await make('clients', tokL, { name: 'CLIENT-KEPT' });
  await make('external_contacts', tokL, { name: 'CONTACT-KEPT' });
  await make('comments', tokL, { goalmap: map.id, node_id: 'R', text: 'COMMENT-KEPT' });
  let r = await old.api('DELETE', `/api/collections/users/records/${leaving.json.id}`, { token: tokA });
  expect(r.status === 204, `old version: the member is deleted (${r.status})`);
  r = await old.api('GET', '/api/collections/invoices/records?perPage=50');
  expect(r.status === 200 && r.json.items.length === 1, `old version: the records are open (${r.json.items && r.json.items.length}) — otherwise the suite measures nothing`);
  const oldCols = (await old.api('GET', '/api/collections?perPage=300', { token: oldST })).json.items;
  // somebody opened a list by hand in the administration of the database
  r = await old.api('PATCH', `/api/collections/${oldCols.find((c) => c.name === 'reports').id}`, { token: oldST, body: { listRule: '' } });
  expect(r.status === 200 && r.json.listRule === '', `old version: reports.listRule emptied by hand (${r.status})`);
  execSync(`docker rm -f ${old.name}`, { stdio: 'ignore' });

  const rulesOf = async (inst) => (await inst.api('GET', '/api/collections?perPage=300', { token: await inst.superuser() })).json.items.filter((c) => !c.system)
    .map((c) => [c.name, c.listRule, c.viewRule, c.createRule, c.updateRule, c.deleteRule]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const noErrors = (inst, what) => {
    const logs = inst.logs(200);
    expect(!/(migrat\w*[^\n]*(error|fail)|panic|TypeError|ReferenceError|no such (column|table))/i.test(logs), `${what}: start without migration errors (${(logs.match(/[^\n]*(error|panic|no such)[^\n]*/i) || ['none'])[0].slice(0, 160)})`);
  };

  console.log('== new version over the same volume ==');
  let inst = await H.startInstance({ slug: 'upg-rules-new', volume: VOL, env });
  noErrors(inst, 'first start');
  const first = await rulesOf(inst);
  // by NAME, not by count: a release may add a collection (v1.20.0 adds oauth_refresh: 46 → 47) and nothing is lost by that
  const lost = oldCols.filter((c) => !c.system && !first.some((n) => n[0] === c.name)).map((c) => c.name);
  expect(!lost.length, `no collection got lost (${lost.join(', ') || first.length})`);
  expect(first.find((c) => c[0] === 'reports')[1] === '@request.auth.id != ""', 'the rule emptied by hand is closed to callers without a session');
  const ST = await inst.superuser();
  for (const col of KEPT) {
    const list = await inst.api('GET', `/api/collections/${col}/records?perPage=50`);
    const path = `/api/collections/${col}/records/${made[col]}`;
    const got = [(await inst.api('GET', path)).status, (await inst.api('PATCH', path, { body: { note: 'X', text: 'X', name: 'X' } })).status, (await inst.api('DELETE', path)).status];
    const kept = (await inst.api('GET', path, { token: ST })).status;
    expect((list.status !== 200 || list.json.items.length === 0) && got.every((s) => s >= 400) && kept === 200, `${col}: closed without a session, the record is still there (list ${list.json.items ? list.json.items.length : list.status}; ${got.join(', ')}; ${kept})`);
  }
  const A = await inst.login('admin@up.cz');
  const C = await inst.login('colleague@up.cz');
  const seen = async (token, col) => ((await inst.api('GET', `/api/collections/${col}/records?perPage=50`, { token })).json.items || []).map((x) => x.id);
  expect((await seen(A, 'invoices')).includes(made.invoices) && (await seen(A, 'loginlogs')).includes(made.loginlogs), 'the administrator from the old version sees the invoice and the login record');
  expect((await seen(C, 'goalmaps')).includes(map.id) && (await seen(C, 'clients')).includes(made.clients) && (await seen(C, 'comments')).includes(made.comments), 'the colleague sees the team project, the client and the comment');
  r = await inst.api('PATCH', `/api/collections/goalmaps/records/${map.id}`, { token: C, body: { title: 'TEAM-PROJECT 2' } });
  expect(r.status === 200 && r.json.title === 'TEAM-PROJECT 2', `…and still edits the team project (${r.status})`);
  execSync(`docker rm -f ${inst.name}`, { stdio: 'ignore' });

  console.log('== second start (migration already applied) ==');
  inst = await H.startInstance({ slug: 'upg-rules-new2', volume: VOL, env });
  noErrors(inst, 'second start');
  expect(JSON.stringify(await rulesOf(inst)) === JSON.stringify(first), 'the rules are the same as after the first start');
  execSync(`docker rm -f ${inst.name}`, { stdio: 'ignore' });
  execSync(`docker volume rm -f ${VOL} 2>/dev/null; true`);
}, { nazev: 'UPGRADE-RULES-SIGNED-IN' });
