// Invoice numbers when several people invoice for ONE company (code analysis 6, S5-03, 22 Dec 2026).
//
// Everybody with their own supplier details has their own number series. Two colleagues who filled in the same company
// both got 20260001 with the same variable symbol, and so did one person who went from their own details back to the
// shared ones: a duplicate document for the accountant and payments nobody can tell apart. A new number now follows
// every invoice of that year with the same company ID; invoices already issued keep theirs.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/invoice-number-same-company.js
'use strict';
const H = require('./_harness');
const { expect } = H;

const queue = [];
const mockModel = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) return res.end(JSON.stringify({ models: [{ name: 'm-a' }] }));
  JSON.parse(body || '{}');
  const o = queue.shift() || { content: 'Hotovo.' };
  return res.end(JSON.stringify({ message: Object.assign({ role: 'assistant', content: '' }, o), prompt_eval_count: 10, eval_count: 5, done: true }));
};

H.beh(async () => {
  const mock = await H.httpMock(mockModel);
  const inst = await H.startInstance({ slug: 'invoice-same-company', addHostGateway: true, env: {
    KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0, KB_AI_MAX_PER_HOUR: 600, KB_CHAT_POTVRZENI: null,
  } });
  const year = new Date().getUTCFullYear();
  const token = {}, id = {};
  for (const who of ['admin', 'jana', 'petr', 'eva', 'ota', 'iva']) {
    await inst.register(`${who}@example.com`, { name: who });
    token[who] = await inst.login(`${who}@example.com`);
    id[who] = JSON.parse(Buffer.from(token[who].split('.')[1], 'base64url').toString()).id;
    const c = await inst.api('POST', '/api/collections/clients/records', { token: token[who], body: { name: `Odběratel ${who}`, address: 'Ulice 5, Brno', owner: id[who] } });
    if (c.status !== 200) throw new Error('client: ' + JSON.stringify(c.json));
  }
  const su = await inst.superuser();
  const details = (who, body, where = 'invoicing-profile/me') => inst.api('POST', `/api/kb/${where}`, { token: token[who], body });
  const company = (more) => ({ name: 'Truhlárna s. r. o.', address: 'Dílenská 1, Praha', ico: '27082440', bank_account: '19-2000145399/0800', country: 'CZ', ...more });
  // a card waiting for Yes (each in its own conversation) and the invoice it issues
  const propose = async (who) => {
    queue.push({ tool_calls: [{ function: { name: 'create_invoice', arguments: { client: `Odběratel ${who}`, items: [{ description: 'Stůl', quantity: 1, unit: 'ks', unit_price: 12000 }] } } }] });
    const r = await inst.api('POST', '/api/kb/chat', { token: token[who], body: { chat_id: '', message: 'Vystav fakturu za stůl' } });
    queue.length = 0;
    const card = ((r.json.chat || {}).messages || []).flatMap((m) => m.karty || []).filter((k) => k.type === 'akce').pop();
    if (!card) throw new Error(`no card for ${who}: ${JSON.stringify(r.json).slice(0, 400)}`);
    return { who, chat_id: r.json.chat.id, action_id: card.id };
  };
  const confirm = async (p) => {
    const r = await inst.api('POST', '/api/kb/chat/potvrdit', { token: token[p.who], body: { chat_id: p.chat_id, action_id: p.action_id, ok: true } });
    const card = ((r.json.chat || {}).messages || []).flatMap((m) => m.karty || []).find((k) => k.id === p.action_id);
    if (!card || card.stav !== 'hotovo') throw new Error(`not issued for ${p.who}: ${r.status} ${JSON.stringify(card || r.json).slice(0, 300)}`);
    const all = (await inst.api('GET', '/api/kb/chat/faktury', { token: token[p.who] })).json.faktury.filter((f) => f.user === id[p.who]);
    const last = all.sort((x, y) => (x.created < y.created ? 1 : -1))[0];
    return (await inst.api('GET', `/api/kb/chat/faktura/${last.id}`, { token: token[p.who] })).json.faktura;
  };
  const issue = async (who) => confirm(await propose(who));
  const seed = (who, body) => inst.api('POST', '/api/collections/invoices/records', { token: su, body: { user: id[who], serie: '', issued: `${body.year}-06-01`, due: `${body.year}-06-15`, customer: { name: 'X' }, items: [], total: 1, currency: 'CZK', cislo: `${body.year}${String(body.number).padStart(4, '0')}`, ...body } })
    .then((r) => { if (r.status !== 200) throw new Error('seed: ' + JSON.stringify(r.json)); return r.json; });

  console.log('== two people, one company: every invoice has its own number and variable symbol ==');
  expect((await details('jana', company())).status === 200 && (await details('petr', company({ ico: '270 82 440' }))).status === 200, 'both saved their own details of the same company');
  const j1 = await issue('jana');
  const p1 = await issue('petr');
  expect(j1.cislo === `${year}0001` && p1.cislo === `${year}0002`, `Jana ${j1.cislo}, Petr ${p1.cislo}`);
  expect(j1.vs !== p1.vs && p1.vs === `${year}0002`, `payments can be told apart (VS ${j1.vs} and ${p1.vs})`);
  const j2 = await issue('jana');
  expect(j2.cislo === `${year}0003`, `the next one of Jana follows Petr's (${j2.cislo})`);

  console.log('== a number prefix does not help the bank: the variable symbol leaves it out ==');
  expect((await details('petr', company({ prefix: 'P' }))).status === 200, 'Petr has his own prefix now');
  const p2 = await issue('petr');
  expect(p2.cislo === `P${year}0004` && p2.vs === `${year}0004`, `with a prefix: ${p2.cislo}, VS ${p2.vs}`);

  console.log('== from own details back to the shared ones of the same company ==');
  expect((await details('admin', company(), 'invoicing-profile')).status === 200, 'the shared details are the same company');
  expect((await details('jana', { smazat: true })).status === 200, 'Jana removed her own details');
  const j3 = await issue('jana');
  expect(j3.serie === 'spolecny' && j3.cislo === `${year}0005`, `the first invoice of the shared series follows (${j3.serie} ${j3.cislo})`);

  console.log('== another company and people without a company ID keep a series of their own ==');
  await details('eva', company({ name: 'Eva Malá', ico: '12345678' }));
  await details('ota', company({ name: 'Ota Bez', ico: '' }));
  await details('iva', company({ name: 'Iva Bez', ico: '' }));
  const e1 = await issue('eva'), o1 = await issue('ota'), i1 = await issue('iva');
  expect(e1.cislo === `${year}0001`, `another company ID starts at 1 (${e1.cislo})`);
  expect(o1.cislo === `${year}0001` && i1.cislo === `${year}0001` && o1.supplier.ico === undefined, `without a company ID nothing says it is one company (${o1.cislo}, ${i1.cislo})`);

  console.log('== the same company ID written differently ==');
  await details('ota', company({ name: 'Ota GmbH', ico: 'hrb-0042', country: 'DE', bank_account: '' }));
  await details('iva', company({ name: 'Ota GmbH', ico: 'HRB0042', country: 'DE', bank_account: '' }));
  const o2 = await issue('ota'), i2 = await issue('iva');
  expect(o2.number === 2 && i2.number === 3, `a dash and small letters are still the same company (${o2.cislo}, ${i2.cislo})`);

  console.log('== duplicates issued before the fix stay as they are, new numbers continue after the highest ==');
  const seeded = [
    await seed('petr', { serie: id.petr, year, number: 41, supplier: { name: 'Truhlárna s. r. o.', ico: '27082440' } }),
    await seed('jana', { serie: '', year, number: 41, supplier: { name: 'Truhlárna s. r. o.', ico: '27082440' } }),
  ];
  const j4 = await issue('jana');
  expect(j4.cislo === `${year}0042`, `the next number of the company (${j4.cislo})`);
  const after = await Promise.all(seeded.map((s) => inst.api('GET', `/api/collections/invoices/records/${s.id}`, { token: su })));
  expect(after.every((r, i) => r.json.cislo === `${year}0041` && r.json.number === 41 && r.json.updated === seeded[i].updated), 'issued invoices were not renumbered');

  console.log('== a new year starts at 1 again ==');
  await seed('eva', { serie: id.eva, year: year - 1, number: 57, supplier: { name: 'Eva Malá', ico: '12345678' } });
  await seed('petr', { serie: id.petr, year: year + 1, number: 9, supplier: { name: 'Eva Malá', ico: '12345678' } });
  const e2 = await issue('eva');
  expect(e2.cislo === `${year}0002`, `57 from last year and 9 from the next one do not count (${e2.cislo})`);

  console.log('== confirmed at the same moment ==');
  {
    const cards = [];
    for (let i = 0; i < 5; i++) { cards.push(await propose('jana')); cards.push(await propose('petr')); }
    const answers = await Promise.all(cards.map((p) => inst.api('POST', '/api/kb/chat/potvrdit', { token: token[p.who], body: { chat_id: p.chat_id, action_id: p.action_id, ok: true } })));
    expect(answers.every((r) => r.status === 200), `all ten confirmed (${answers.map((r) => r.status).join(' ')})`);
    const rows = (await inst.api('GET', '/api/kb/chat/faktury', { token: token.admin })).json.faktury.filter((f) => f.year === year && [id.jana, id.petr].includes(f.user) && f.number > 42);
    const numbers = rows.map((f) => f.number).sort((a, b) => a - b);
    expect(JSON.stringify(numbers) === JSON.stringify([43, 44, 45, 46, 47, 48, 49, 50, 51, 52]), `ten different numbers without a gap (${numbers.join(' ')})`);
    expect(new Set(rows.map((f) => f.user)).size === 2 && new Set(rows.map((f) => f.serie)).size === 2, 'they come from two people and two series');
  }
}, { nazev: 'INVOICE NUMBER SAME COMPANY' });
