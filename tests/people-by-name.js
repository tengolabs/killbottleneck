// API e2e: a person is shown by name wherever the server has it — not "—" and not a bare e-mail.
//   · a page shared with the team carries its author's name even when the account keeps it in
//     `full_name` only (accounts edited in My account; the list said "from —");
//   · "who is away" carries the name next to the e-mail (the phone calendar showed the address).
//
// Run: KB_TEST_IMAGE=<image> node product/tests/people-by-name.js
const H = require('./_harness');
const { expect } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'people-by-name', env: { KB_UVODNI_MAPA: 0 } });
  const regA = await inst.register('author@name.cz', { name: 'Petr' });
  await inst.register('member@name.cz', { name: 'Jana Malá' });
  const A = await inst.login('author@name.cz');
  const B = await inst.login('member@name.cz');
  const me = (await inst.api('POST', '/api/collections/users/auth-refresh', { token: A })).json.record;
  expect(!!me.id, `the author's account (${regA && regA.status})`);

  console.log('== the author keeps the name in full_name only ==');
  let r = await inst.api('PATCH', `/api/collections/users/records/${me.id}`, { token: A, body: { name: '', full_name: 'Petr Novák' } });
  expect(r.status === 200 && r.json.name === '' && r.json.full_name === 'Petr Novák', `name emptied, full_name set (${r.status})`);
  const key = (await inst.api('POST', '/api/kb/api-keys', { token: A, body: { label: 'agent', scope: 'read_write' } })).json.token;
  r = await inst.api('POST', '/api/kb/v1/pages', { bearer: key, body: { title: 'Report', html: '<!doctype html><html><body><h1>Report</h1></body></html>' } });
  const id = r.json.page && r.json.page.id;
  expect(r.status === 200 && !!id, `a page (${r.status})`);
  r = await inst.api('POST', '/api/kb/chat/stranka/tym', { token: A, body: { id, team_visible: true } });
  expect(r.status === 200, 'visible to the team');
  r = await inst.api('GET', '/api/kb/chat/stranky?skupina=tym', { token: B });
  const p = (r.json.stranky || [])[0] || {};
  expect(p.id === id && p.owner_name === 'Petr Novák', `the member sees the author by name ("${p.owner_name}")`);

  console.log('== who is away: the name next to the e-mail ==');
  const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const cal = (await inst.api('POST', '/api/kb/calendars/save', { token: A, body: { name: 'Absences', kind: 'absence' } })).json.calendar;
  expect(!!(cal && cal.id), 'an absence calendar');
  r = await inst.api('POST', '/api/kb/events/save', { token: B, body: { title: 'Holiday', day: day(1), end_day: day(2), calendar: cal.id } });
  expect(r.status === 200, `the member writes a holiday (${r.status} ${JSON.stringify(r.json).slice(0, 120)})`);
  r = await inst.api('GET', `/api/kb/away?from=${day(0)}&to=${day(6)}`, { token: A });
  const away = (r.json.away || r.json.absences || r.json.items || (Array.isArray(r.json) ? r.json : []));
  const a = away.find((x) => x.email === 'member@name.cz') || {};
  expect(a.name === 'Jana Malá', `the absence carries the name (${JSON.stringify(a).slice(0, 160)}; keys of the answer: ${Object.keys(r.json || {}).join(',')})`);
}, { nazev: 'PEOPLE-BY-NAME' });
