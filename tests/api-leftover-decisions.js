// API: three decisions of the whole-app analysis (round 5), owner 23 Dec 2026.
//   c11-2 / x6-3  A title or a description that is too long is REFUSED (400, nothing stored) instead of being cut
//                 silently; a step title holds 500 characters through the API as it does in the editor (was 200).
//   c11-3         A plan (planned_on) an API key writes on a step solved by SOMEBODY ELSE is said to that person.
//   c12-2         Time entries of a deleted member can be read by the administrator (GET /api/kb/time/former-members);
//                 the entries themselves stay personal.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/api-leftover-decisions.js
'use strict';
const H = require('./_harness');
const { sleep, expect } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'api-leftover-decisions', env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0 } });
  await inst.register('admin@example.com', { full_name: 'Petr Novák' });
  await inst.register('jana@example.com', { full_name: 'Jana Dvořáková' });
  await inst.register('ota@example.com', { full_name: 'Ota Malý' });
  const A = await inst.login('admin@example.com');
  const J = await inst.login('jana@example.com');
  const O = await inst.login('ota@example.com');
  const idOf = (tk) => JSON.parse(Buffer.from(tk.split('.')[1], 'base64url').toString()).id;
  const key = (await inst.api('POST', '/api/kb/api-keys', { token: A, body: { label: 'rw', scope: 'read_write' } })).json.token;
  expect(!!key, 'API key of the administrator');
  const v1 = (method, path, body) => inst.api(method, `/api/kb/v1${path}`, { token: `Bearer ${key}`, body });
  const day = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
  const find = (tree, title) => { for (const n of tree || []) { if (n.title === title) return n; const c = find(n.children, title); if (c) return c; } return null; };

  console.log('== c11-2: too long a text is refused, not cut ==');
  let r = await v1('POST', '/maps', { title: 'x'.repeat(201) });
  expect(r.status === 400 && /201/.test(r.json.error || '') && /200/.test(r.json.error || ''), `map title of 201 characters → 400 naming both numbers (${r.status} ${String(r.json.error).slice(0, 110)})`);
  r = await v1('POST', '/maps', { title: 'Stěhování', tree: [{ title: 'k'.repeat(501) }] });
  expect(r.status === 400, `a step title of 501 characters in the tree → 400 (${r.status})`);
  r = await v1('POST', '/maps', { title: 'Stěhování', tree: [{ title: 'Krabice', description: 'd'.repeat(10001) }] });
  expect(r.status === 400, `a step description of 10 001 characters in the tree → 400 (${r.status})`);
  const maps0 = (await v1('GET', '/maps')).json;
  expect(((maps0.maps || maps0) || []).length === 0, 'none of the refused calls created a map');
  const long500 = 'Dlouhý název '.repeat(40).slice(0, 500);
  r = await v1('POST', '/maps', { title: 'Stěhování', tree: [{ title: long500, owner: 'jana@example.com' }, { title: 'Moje krabice', owner: 'admin@example.com' }, { title: 'Volná krabice' }] });
  expect(r.status === 200 && !!r.json.id, `a map with a step title of 500 characters is created (${r.status} ${String(r.json.error || '').slice(0, 100)})`);
  const mapId = r.json.id;
  let m = (await v1('GET', `/maps/${mapId}`)).json;
  const longNode = find(m.tree, long500);
  expect(!!longNode, 'the 500 characters are stored whole (the API used to keep 200)');
  const jana = longNode || {};
  r = await v1('POST', `/maps/${mapId}/nodes/${jana.id}`, { base_updated: m.updated, title: 't'.repeat(501) });
  expect(r.status === 400, `update of a step title to 501 characters → 400 (${r.status})`);
  r = await v1('POST', `/maps/${mapId}/nodes/${jana.id}`, { base_updated: m.updated, description: 'd'.repeat(10001) });
  expect(r.status === 400, `update of a step description to 10 001 characters → 400 (${r.status})`);
  r = await v1('POST', `/maps/${mapId}/nodes`, { base_updated: m.updated, items: [{ title: 'n'.repeat(501) }] });
  expect(r.status === 400, `a new step with 501 characters → 400 (${r.status})`);
  r = await v1('POST', `/maps/${mapId}`, { title: 'y'.repeat(201) });
  expect(r.status === 400, `renaming the map to 201 characters → 400 (${r.status})`);
  r = await v1('POST', `/maps/${mapId}`, { description: 'z'.repeat(4001) });
  expect(r.status === 400, `a map description of 4 001 characters → 400 (${r.status})`);
  const m2 = (await v1('GET', `/maps/${mapId}`)).json;
  expect(m2.updated === m.updated && m2.title === 'Stěhování' && !!find(m2.tree, long500), 'after the refusals the map is exactly as it was');

  console.log('== c11-3: a plan written on somebody else\'s step is said to that person ==');
  const notes = async (tk) => ((await inst.api('GET', '/api/collections/notifications/records?perPage=100&sort=-created', { token: tk })).json.items || []);
  const planNotes = async (tk) => (await notes(tk)).filter((n) => /vám plánuje/i.test(JSON.stringify(n)));
  const before = (await planNotes(J)).length;
  m = (await v1('GET', `/maps/${mapId}`)).json;
  r = await v1('POST', `/maps/${mapId}/nodes/${jana.id}`, { base_updated: m.updated, planned_on: day(1) });
  expect(r.status === 200 && r.json.node.planned_on === day(1), `the key plans Jana's step for tomorrow (${r.status})`);
  await sleep(800);
  let pj = await planNotes(J);
  expect(pj.length === before + 1, `Jana has one notification about the plan (${pj.length - before})`);
  const text = JSON.stringify(pj[0] || {});
  const dm = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`; })(); // the notification writes the day the Czech way
  expect(text.includes(dm) && /projekt „Stěhování“/.test(text) && /Petr Novák/.test(text) && /…“/.test(text), `it names who, the day and the project, a long step name is shortened (${JSON.stringify({ text: (pj[0] || {}).text, params: (pj[0] || {}).params, text_key: (pj[0] || {}).text_key }).slice(0, 400)})`);
  m = (await v1('GET', `/maps/${mapId}`)).json;
  r = await v1('POST', `/maps/${mapId}/nodes/${jana.id}`, { base_updated: m.updated, planned_on: day(1) });
  await sleep(600);
  expect(r.status === 200 && (await planNotes(J)).length === before + 1, 'the same day written again → no second notification');
  const mine = find(m.tree, 'Moje krabice');
  const nobody = find(m.tree, 'Volná krabice');
  const adminBefore = (await planNotes(A)).length;
  m = (await v1('GET', `/maps/${mapId}`)).json;
  r = await v1('POST', `/maps/${mapId}/nodes/${mine.id}`, { base_updated: m.updated, planned_on: day(2) });
  m = (await v1('GET', `/maps/${mapId}`)).json;
  const r2 = await v1('POST', `/maps/${mapId}/nodes/${nobody.id}`, { base_updated: m.updated, planned_on: day(2) });
  await sleep(600);
  expect(r.status === 200 && r2.status === 200 && (await planNotes(A)).length === adminBefore && (await planNotes(J)).length === before + 1,
    'a plan on the key owner\'s own step and on a step without a solver notifies nobody');
  m = (await v1('GET', `/maps/${mapId}`)).json;
  r = await v1('POST', `/maps/${mapId}/nodes/${jana.id}`, { base_updated: m.updated, planned_on: '' });
  await sleep(600);
  expect(r.status === 200 && (await planNotes(J)).length === before + 1, 'clearing the plan notifies nobody');

  console.log('== c12-2: time entries of a deleted member ==');
  r = await inst.api('POST', '/api/kb/share', { token: A, body: { mapId, action: 'set_team_access', access: 'read' } });
  expect(r.status === 200, `the project is shared with the team, so Ota may track time on it (${r.status})`);
  const started = new Date(Date.now() - 3 * 3600000).toISOString();
  const ended = new Date(Date.now() - 2 * 3600000).toISOString();
  r = await inst.api('POST', '/api/collections/time_entries/records', { token: O, body: { owner: idOf(O), owner_email: 'ota@example.com', label: 'Balení krabic', started, ended, duration_min: 60, map: mapId, note: 'sklad' } });
  expect(r.status === 200, `Ota has a time entry (${r.status} ${JSON.stringify(r.json).slice(0, 140)})`);
  r = await inst.api('POST', '/api/collections/time_entries/records', { token: A, body: { owner: idOf(A), owner_email: 'admin@example.com', label: 'Porada', started, ended, duration_min: 60 } });
  expect(r.status === 200, 'the administrator has an entry of his own');
  r = await inst.api('GET', '/api/kb/time/former-members?count=1', { token: A });
  expect(r.status === 200 && r.json.count === 0, `before the deletion nothing is listed (${r.status} ${r.json.count})`);
  r = await inst.api('GET', '/api/kb/time/former-members', { token: J });
  expect(r.status === 403, `a member who is not an administrator gets 403 (${r.status})`);
  r = await inst.api('DELETE', `/api/collections/users/records/${idOf(O)}`, { token: A });
  expect(r.status === 204 || r.status === 200, `the administrator deletes Ota (${r.status} ${JSON.stringify(r.json || {}).slice(0, 140)})`);
  r = await inst.api('GET', '/api/kb/time/former-members?count=1', { token: A });
  expect(r.json.count === 1, `one entry of a former member (${r.json.count})`);
  r = await inst.api('GET', '/api/kb/time/former-members', { token: A });
  const e = (r.json.entries || [])[0] || {};
  expect(r.status === 200 && (r.json.entries || []).length === 1 && e.owner_email === 'ota@example.com' && e.label === 'Balení krabic' && e.duration_min === 60 && e.project === 'Stěhování' && e.note === 'sklad',
    `it carries who, what, how long and the project (${JSON.stringify(e).slice(0, 220)})`);
  const own = ((await inst.api('GET', '/api/collections/time_entries/records?perPage=50', { token: A })).json.items || []);
  expect(own.length === 1 && own[0].label === 'Porada', `the administrator's own list is still only his own (${own.map((x) => x.label).join(',')})`);
  const hers = ((await inst.api('GET', '/api/collections/time_entries/records?perPage=50', { token: J })).json.items || []);
  expect(hers.length === 0, 'and a member sees none of it');
});
