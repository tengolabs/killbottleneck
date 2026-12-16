// KB-07 (external review 14. 12. 2026): reminders of events further down the 8-day window are not crowded out.
//
// The runner read ONE batch of 500 events "remind on, not yet reminded, day within 8 days", sorted by day and
// time. Events whose reminder is not due yet stay unstamped, so they stay at the front of the next run as well:
// 500 of them (a team with weekly events) pushed a later, already due reminder — e.g. one set 7 days ahead —
// out of every run. The runner now walks the whole window in batches.
//
// Fixture (controlled clock, KB_TEST_CLOCK=1, days far ahead so the real minute cron never sees them):
// N "filler" events on D0+1…D0+6 09:00 with the reminder at the start (not due at D0 10:00) and one target
// on D0+7 08:00 reminded 7 days ahead (due at D0 08:00). N = 499 / 500 / 501: the target must be reminded each
// time, exactly once; a repeated run sends nothing; no filler is stamped early. Also: an all-day event and the
// night the clocks go forward (reminder 60 min before 03:30 on 2027-03-28 fires at 01:30, not after the start).
const H = require('./_harness');
const { expect } = H;

const D0 = '2027-06-07';
const plusDny = (day, n) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'pripominky-davky', env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0, KB_NOTIFY_COALESCE_MIN: 0, KB_TEST_CLOCK: 1 } });
  const ST = await inst.superuser();
  await inst.register('a@e2e.cz');
  const uid = (await inst.api('GET', '/api/collections/users/records?filter=' + encodeURIComponent('email="a@e2e.cz"'), { token: ST })).json.items[0].id;
  const zaloz = async (body) => {
    const r = await inst.api('POST', '/api/collections/events/records', { token: ST, body: { owner: uid, remind: true, reminded_at: '', time: '', note: '', calendar: '', end_day: '', end_time: '', place: '', remind_before_min: 0, ...body } });
    if (r.status !== 200) throw new Error(`event not created (${r.status} ${JSON.stringify(r.json).slice(0, 200)})`);
    return r.json.id;
  };
  let vyplni = 0;
  const pridejVypln = async (n) => {
    for (let i = 0; i < n; i++, vyplni++) await zaloz({ title: `Výplň ${vyplni}`, day: plusDny(D0, 1 + (vyplni % 6)), time: '09:00' });
  };
  const spust = async (at) => (await inst.api('POST', '/api/kb/run-reminders', { token: ST, body: { at } })).json;
  const pripominek = async (eventId) => ((await inst.api('GET', '/api/collections/notifications/records?perPage=50&filter=' + encodeURIComponent(`type="reminder" && event_id="${eventId}"`), { token: ST })).json.items || []).length;
  const oznacene = async () => (await inst.api('GET', '/api/collections/events/records?perPage=1&filter=' + encodeURIComponent('title ~ "Výplň" && reminded_at != ""'), { token: ST })).json.totalItems;

  const cile = [];
  for (const [n, pridat] of [[499, 499], [500, 1], [501, 1]]) {
    console.log(`== ${n} nesplatných připomínek před splatnou (předstih 7 dní) ==`);
    await pridejVypln(pridat);
    const cil = await zaloz({ title: `Veletrh (${n})`, day: plusDny(D0, 7), time: '08:00', remind_before_min: 7 * 24 * 60 });
    cile.push(cil);
    await spust(`${D0} 10:00`);
    expect(await pripominek(cil) === 1, `${n} dřívějších nesplatných: připomínka 7 dní předem odešla právě jednou (${await pripominek(cil)})`);
    expect(await oznacene() === 0, `${n}: žádná nesplatná připomínka nebyla označena předčasně`);
  }
  const r = await spust(`${D0} 10:05`);
  expect(r.sent === 0 && (await Promise.all(cile.map(pripominek))).every((x) => x === 1), `opakovaný běh nic neposlal (${r.sent}), každá připomínka jednou`);

  console.log('== celodenní událost a noc přechodu na letní čas ==');
  const celodenni = await zaloz({ title: 'Celodenní', day: D0 });
  await spust(`${D0} 10:10`);
  expect(await pripominek(celodenni) === 1, 'celodenní událost: připomínka ráno odešla');
  const dst = await zaloz({ title: 'Po přechodu', day: '2027-03-28', time: '03:30', remind_before_min: 60 });
  await spust('2027-03-28 01:29');
  expect(await pripominek(dst) === 0, 'přechod času: v 01:29 ještě ne');
  await spust('2027-03-28 01:30');
  expect(await pripominek(dst) === 1, 'přechod času: v 01:30 (hodinu skutečného času před 03:30) odešla');
}, { nazev: 'PRIPOMINKY-DAVKY' });
