// Access rules: a caller without a session gets nothing, whatever the data looks like (migration 1797959906).
//
// `owner = @request.auth.id` must never be the only condition: the owner of a record that outlived its author's
// account is empty, and so is the id of a caller without a session. What is measured:
//   • EVERY rule of EVERY collection of the running instance starts with the guard `@request.auth.id != ""`. The few
//     deliberate exceptions are named below with the reason, so a new collection without the guard turns the suite red;
//   • a member with an invoice, a login record, a client, a shared contact and a comment is deleted by the
//     administrator: a caller without a session then lists nothing in ANY collection (asked for by its name or by its
//     id), reads none of the kept records and can neither change nor delete them;
//   • the records themselves stay, the administrator still works with them and a colleague sees no more than before.
const H = require('./_harness');
const { expect } = H;

const GUARD = '@request.auth.id != ""';
const RULES = ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule'];
const PUBLIC_ON_PURPOSE = {
  'users.createRule': 'self sign-up',
  'org_settings.listRule': 'name, logo and look of the organization on the sign-in page',
  'org_settings.viewRule': 'the same',
  'templates.listRule': 'built-in templates (owner "") are public; team templates are handed to an administrator, never ownerless',
  'templates.viewRule': 'the same',
};
const MEMBER = 'leaving@rules.cz';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'rulessigned', env: { KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0 } });
  const ST = await inst.superuser();
  const su = (method, path, body) => inst.api(method, path, { token: ST, body });
  const anon = (method, path, body) => inst.api(method, path, { body });
  const account = async (email, name) => { const r = await inst.register(email, { name }); return { id: r.json.id, email, token: await inst.login(email) }; };
  const admin = await account('admin@rules.cz', 'Admin');
  const member = await account(MEMBER, 'Leaving');
  const colleague = await account('colleague@rules.cz', 'Colleague');

  console.log('== every rule asks for a signed-in caller first ==');
  const cols = (await su('GET', '/api/collections?perPage=300')).json.items.filter((c) => !c.system);
  expect(cols.length > 30, `the instance has its collections (${cols.length})`);
  const open = [];
  const used = new Set();
  let rules = 0;
  for (const c of cols) {
    for (const r of RULES) {
      const rule = c[r];
      if (rule === null || rule === undefined) continue; // server only
      rules += 1;
      const key = `${c.name}.${r}`;
      if (PUBLIC_ON_PURPOSE[key]) { used.add(key); continue; }
      const text = String(rule).trim();
      if (text !== GUARD && !text.startsWith(`${GUARD} && `)) open.push(`${key}: ${text || '(empty = public)'}`);
      // `guard && a || b` lets `b` through without a session: an "||" may only stand inside brackets
      else if (orOutsideBrackets(text)) open.push(`${key}: "||" outside brackets: ${text}`);
    }
  }
  expect(open.length === 0, `all ${rules} rules start with the guard${open.length ? ` — ${open.length} do not:\n      ${open.join('\n      ')}` : ''}`);
  expect(used.size === Object.keys(PUBLIC_ON_PURPOSE).length, `the list of deliberate exceptions has no leftover (${used.size} of ${Object.keys(PUBLIC_ON_PURPOSE).length} in use)`);

  console.log('== a member leaves behind records of every kind that outlives the account ==');
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: admin.token, body: { title: 'TEAM-PROJECT', team_access: 'edit', edges: [],
    nodes: [{ id: 'R', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', apexText: 'TEAM-PROJECT', title: '', status: 'todo' } }] } })).json;
  const made = {};
  const make = async (col, token, body) => { const r = await inst.api('POST', `/api/collections/${col}/records`, { token, body }); if (r.status !== 200) throw new Error(`${col}: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`); made[col] = r.json; };
  await make('invoices', ST, { user: member.id, year: 2026, number: 1, cislo: '20260001', customer: { name: 'INVOICE-CUSTOMER' }, items: [{ name: 'Work', qty: 1, price: 1000 }], total: 1000, currency: 'CZK' });
  await make('loginlogs', member.token, {});
  await make('clients', member.token, { name: 'CLIENT-KEPT' });
  await make('external_contacts', member.token, { name: 'CONTACT-KEPT' });
  await make('comments', member.token, { goalmap: map.id, node_id: 'R', text: 'COMMENT-KEPT' });
  // `uploads` (attachments of the first versions) is missing here: nobody can add a record there any more, not even
  // the superuser; its rules are covered by the walk above.
  const ownerField = { invoices: 'user', loginlogs: 'user', comments: 'author', clients: 'owner', external_contacts: 'owner' };
  for (const [col, f] of Object.entries(ownerField)) expect(made[col][f] === member.id, `${col}: the record belongs to the member before the delete`);
  const seen = async (token, col) => { const r = await inst.api('GET', `/api/collections/${col}/records?perPage=200`, { token }); return r.status === 200 ? r.json.items.map((x) => x.id) : []; };
  const colleagueBefore = {};
  for (const c of cols) colleagueBefore[c.name] = (await seen(colleague.token, c.name)).length;

  const del = await inst.api('DELETE', `/api/collections/users/records/${member.id}`, { token: admin.token });
  expect(del.status === 204, `the administrator deletes the account (${del.status})`);
  for (const [col, f] of Object.entries(ownerField)) {
    const r = await su('GET', `/api/collections/${col}/records/${made[col].id}`);
    expect(r.status === 200 && !r.json[f], `${col}: the record stays and has no owner (${r.status}, "${r.json && r.json[f]}") — otherwise the next part measures nothing`);
  }

  console.log('== a caller without a session ==');
  for (const c of cols) {
    const byName = await anon('GET', `/api/collections/${c.name}/records?perPage=200`);
    const items = byName.status === 200 ? byName.json.items : [];
    if (c.name === 'templates') { expect(items.length > 0 && items.every((t) => !t.owner && !t.owner_email), `templates: only the built-in ones (${items.length})`); continue; }
    if (c.name === 'org_settings') continue; // public on purpose, no personal data
    if (items.length) expect(false, `${c.name}: the list gives out ${items.length} record(s)`);
    const byId = await anon('GET', `/api/collections/${c.id}/records?perPage=200`);
    if (byId.status === 200 && byId.json.items.length) expect(false, `${c.name} by the id of the collection: the list gives out ${byId.json.items.length} record(s)`);
  }
  expect(true, `lists of all ${cols.length} collections walked through`);
  for (const col of Object.keys(ownerField)) {
    const path = `/api/collections/${col}/records/${made[col].id}`;
    const statuses = [(await anon('GET', path)).status, (await anon('PATCH', path, { note: 'REWRITTEN', text: 'REWRITTEN', name: 'REWRITTEN' })).status, (await anon('DELETE', path)).status];
    expect(statuses.every((s) => s >= 400), `${col}: not read, changed nor deleted by id (${statuses.join(', ')})`);
    const after = await su('GET', `/api/collections/${col}/records/${made[col].id}`);
    expect(after.status === 200 && !JSON.stringify(after.json).includes('REWRITTEN'), `${col}: the record is untouched (${after.status})`);
  }

  console.log('== signed-in people ==');
  expect((await seen(admin.token, 'invoices')).includes(made.invoices.id), 'the administrator still sees the invoice of the former member');
  expect((await seen(admin.token, 'loginlogs')).includes(made.loginlogs.id), '…and the login record');
  const edit = await inst.api('PATCH', `/api/collections/clients/records/${made.clients.id}`, { token: admin.token, body: { note: 'taken over' } });
  expect(edit.status === 200, `…and takes care of the client (${edit.status})`);
  expect((await seen(colleague.token, 'clients')).includes(made.clients.id) && (await seen(colleague.token, 'comments')).includes(made.comments.id), 'a colleague still sees the shared client and the comment in the team project');
  for (const col of ['invoices', 'loginlogs']) expect((await seen(colleague.token, col)).length === colleagueBefore[col], `a colleague sees no more ${col} than before the delete (${colleagueBefore[col]})`);
}, { nazev: 'RULES-SIGNED-IN' });

// Is there an "||" that no bracket encloses? (The rules have no brackets inside quotes.)
function orOutsideBrackets(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') depth -= 1;
    else if (depth === 0 && text.startsWith('||', i)) return true;
  }
  return false;
}
