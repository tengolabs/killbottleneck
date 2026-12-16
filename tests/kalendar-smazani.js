// KB-10 (external review 14. 12. 2026): deleting a calendar deletes ALL its events, or nothing.
//
// The route read at most 5 000 events, swallowed every failed delete, deleted the calendar anyway and reported
// the number READ. The relation events.calendar has no cascade, so whatever was left quietly moved into its
// owner's personal calendar. Guards: 0 / 5 000 / 5 001 events (the count is the number deleted, nothing is left
// anywhere, another calendar keeps its events); a failure in the middle (one event held by a required reference
// from a helper collection) leaves the calendar and every event as they were; a member gets 403.
// Run: KB_TEST_IMAGE=<image> node tests/kalendar-smazani.js
const H = require('./_harness');
const { expect } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'kalendar-smazani', env: { KB_UVODNI_MAPA: 0, KB_RATE_LIMITS: 0 } });
  const ST = await inst.superuser();
  await inst.register('a@e2e.cz'); await inst.register('c@e2e.cz');
  const A = await inst.login('a@e2e.cz'); const C = await inst.login('c@e2e.cz');
  const uid = (await inst.api('GET', '/api/collections/users/records?filter=' + encodeURIComponent('email="a@e2e.cz"'), { token: ST })).json.items[0].id;
  // batch API for the fixture only (5 001 single POSTs would take minutes)
  expect((await inst.api('PATCH', '/api/settings', { token: ST, body: { batch: { enabled: true, maxRequests: 500, timeout: 60, maxBodySize: 0 } } })).status === 200, 'dávkové API pro přípravu dat');
  const kalendar = async (name) => (await inst.api('POST', '/api/kb/calendars/save', { token: A, body: { name, kind: 'shared' } })).json.calendar.id;
  const naplnit = async (cal, n, nazev) => {
    for (let i = 0; i < n; i += 500) {
      const requests = Array.from({ length: Math.min(500, n - i) }, (_, j) => ({ method: 'POST', url: '/api/collections/events/records',
        body: { owner: uid, title: `${nazev} ${i + j}`, day: '2027-02-01', time: '', note: '', calendar: cal, remind: false, remind_before_min: 0, reminded_at: '', end_day: '', end_time: '', place: '' } }));
      const r = await inst.api('POST', '/api/batch', { token: ST, body: { requests } });
      if (r.status !== 200) throw new Error(`batch ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
    }
  };
  const pocet = async (filtr) => (await inst.api('GET', '/api/collections/events/records?perPage=1&filter=' + encodeURIComponent(filtr), { token: ST })).json.totalItems;
  const smaz = (token, id) => inst.api('POST', '/api/kb/calendars/delete', { token, body: { id } });
  const existuje = async (id) => (await inst.api('GET', `/api/collections/calendars/records/${id}`, { token: ST })).status === 200;

  const DRUHY = await kalendar('Druhý');
  await naplnit(DRUHY, 3, 'Druhý');

  for (const n of [0, 5000, 5001]) {
    console.log(`== kalendář s ${n} událostmi ==`);
    const cal = await kalendar(`Kal ${n}`);
    await naplnit(cal, n, `Kal${n}`);
    expect(await pocet(`calendar = "${cal}"`) === n, `${n} událostí připraveno`);
    const r = await smaz(A, cal);
    expect(r.status === 200 && r.json.events_deleted === n, `smazáno, hlášený počet = ${n} (${r.status}, ${r.json && r.json.events_deleted})`);
    expect(!(await existuje(cal)), 'kalendář je pryč');
    expect(await pocet(`title ~ "Kal${n} "`) === 0, `žádná jeho událost nezůstala — ani v osobním kalendáři (${await pocet(`title ~ "Kal${n} "`)})`);
    expect(await pocet(`calendar = "${DRUHY}"`) === 3, 'druhý kalendář má dál své 3 události');
  }

  console.log('== chyba uprostřed: nic se nesmaže ==');
  const cal = await kalendar('Držený');
  await naplnit(cal, 1200, 'Drž');
  const drzena = (await inst.api('GET', '/api/collections/events/records?perPage=1&sort=title&filter=' + encodeURIComponent('title = "Drž 700"'), { token: ST })).json.items[0];
  const evCol = (await inst.api('GET', '/api/collections/events', { token: ST })).json;
  const kol = await inst.api('POST', '/api/collections', { token: ST, body: { name: 'kb10_drzi', type: 'base', fields: [{ name: 'ev', type: 'relation', collectionId: evCol.id, required: true, cascadeDelete: false, maxSelect: 1 }] } });
  expect(kol.status === 200, `pomocná kolekce s povinnou vazbou (${kol.status})`);
  expect((await inst.api('POST', '/api/collections/kb10_drzi/records', { token: ST, body: { ev: drzena.id } })).status === 200, 'jedna událost uprostřed je držená');
  const r = await smaz(A, cal);
  expect(r.status >= 400 && r.status < 600 && !(r.json && r.json.success), `smazání selhalo a řekne to (${r.status} ${r.json && r.json.error})`);
  expect(await existuje(cal), 'kalendář zůstal');
  expect(await pocet(`calendar = "${cal}"`) === 1200, `všech 1 200 událostí zůstalo v kalendáři (${await pocet(`calendar = "${cal}"`)})`);
  expect(await pocet('title ~ "Drž " && calendar = ""') === 0, 'žádná se nepřesunula do osobního kalendáře');

  console.log('== člen kalendář nesmaže ==');
  const r2 = await smaz(C, cal);
  expect(r2.status === 403 && await existuje(cal), `člen: 403, kalendář zůstal (${r2.status})`);
}, { nazev: 'KALENDAR-SMAZANI' });
