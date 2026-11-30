// A meeting with invited people: its MOVE, a REMOVAL from it and its CANCELLATION are announced
// to the invited, not only the invitation (analysis 5, c8-6 / x11-1). Everything under the
// "event_invited" switch; exact counts — one notification, never two:
//   • moved → 1 row "from … to …"; moved again = the same row with the current time; moved back = no row
//   • removed → 1 row (it replaces a still unread invitation); invited again → 1 row (the invitation)
//   • cancelled → 1 row that says "Cancelled"; the unread invitation of that meeting does not stay next to it
//   • a whole series cancelled → 1 row; an event in the past → nothing
//   • invitations to two different meetings are two rows (they used to merge into "(×2)" of the first)
// Runs with the production coalescing window (10 min).
const H = require('./_harness');
const { expect } = H;

const day = (shift) => {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));
  d.setDate(d.getDate() + shift);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const cs = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return `${d}. ${m}. ${y}`; };

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'notify-events', env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0 } });
  const people = { jana: 'Jana Dvořáková', lucie: 'Lucie Marková', petr: 'Petr Svoboda', tomas: 'Tomáš Kolář' };
  const T = {};
  for (const k of Object.keys(people)) { await inst.register(`${k}@e2e.cz`, { full_name: people[k] }); T[k] = await inst.login(`${k}@e2e.cz`); }
  const bell = async (who, kind) => ((await inst.api('GET', '/api/collections/notifications/records?perPage=200&sort=created', { token: T[who] })).json.items || [])
    .filter((n) => !n.read && (kind === undefined || ((n.extra || {}).kind || '') === kind));
  const markRead = async (...who) => { for (const k of who) await inst.api('POST', '/api/kb/notifications/read-all', { token: T[k] }); };
  const save = (body, who = 'jana') => inst.api('POST', '/api/kb/events/save', { token: T[who], body });
  const remove = (id, who = 'jana') => inst.api('POST', '/api/kb/events/delete', { token: T[who], body: { id } });
  const D1 = day(1), D4 = day(4), D6 = day(6);

  console.log('== invitation ==');
  let r = await save({ title: 'Kontrolní den', day: D1, time: '10:00', participants: ['lucie@e2e.cz', 'petr@e2e.cz'] });
  const ev = r.json.event;
  let l = await bell('lucie');
  expect(r.status === 200 && l.length === 1 && l[0].text === `Jana Dvořáková vás zve na schůzku „Kontrolní den“ ${cs(D1)} 10:00`, `the invitation: a name and a readable date (${l[0] && l[0].text})`);
  r = await save({ title: 'Porada', day: D1, time: '15:00', participants: ['lucie@e2e.cz'] });
  const second = r.json.event;
  l = await bell('lucie');
  expect(l[1] && l[1].text === `Jana Dvořáková vás zve na schůzku „Porada“ ${cs(D1)} 15:00`, `a name without the word gets it: schůzku „Porada“ (${l[1] && l[1].text})`);
  expect(l.length === 2 && l.every((n) => !/×/.test(n.text)) && l[1].event_id === second.id, `an invitation to ANOTHER meeting is its own row (${l.length}: ${l.map((n) => n.text).join(' | ')})`);
  await markRead('lucie', 'petr');

  console.log('== moved ==');
  r = await save({ id: ev.id, day: D4, time: '14:00' });
  l = await bell('lucie'); let p = await bell('petr');
  expect(r.status === 200 && l.length === 1 && p.length === 1, `moved → each invited person gets exactly 1 row (Lucie ${l.length}, Petr ${p.length})`);
  expect(l[0] && l[0].type === 'event_invited' && l[0].event_id === ev.id && l[0].text === `Jana Dvořáková: schůzka „Kontrolní den“ přesunuta z ${cs(D1)} 10:00 na ${cs(D4)} 14:00`, `the text says from and to (${l[0] && l[0].text})`);
  expect((await bell('jana')).length === 0, 'the one who moved it gets nothing');
  await save({ id: ev.id, time: '16:00' });
  l = await bell('lucie');
  expect(l.length === 1 && l[0].text === `Jana Dvořáková: schůzka „Kontrolní den“ přesunuta z ${cs(D1)} 10:00 na ${cs(D4)} 16:00`, `moved again within the window: 1 row, from the time she knew to the current one (${l.length}: ${l[0] && l[0].text})`);
  await save({ id: ev.id, place: 'Vinohradská 12' });
  expect((await bell('lucie')).length === 1, 'a change of the place alone adds nothing');
  await save({ id: ev.id, day: D1, time: '10:00' });
  expect((await bell('lucie')).length === 0 && (await bell('petr')).length === 0, 'moved back to the original time before they read it → no row');

  console.log('== removed from the meeting ==');
  r = await save({ id: ev.id, participants: ['lucie@e2e.cz'] });
  p = await bell('petr');
  expect(r.status === 200 && p.length === 1 && p[0].text === `Jana Dvořáková: už nejste na schůzce „Kontrolní den“ ${cs(D1)} 10:00`, `removed → the removed person gets exactly 1 row (${p.length}: ${p[0] && p[0].text})`);
  expect((await bell('lucie')).length === 0, 'who stays gets nothing');
  await save({ id: ev.id, participants: ['lucie@e2e.cz', 'petr@e2e.cz'] });
  p = await bell('petr');
  expect(p.length === 1 && !(p[0].extra || {}).kind && /vás zve na schůzku/.test(p[0].text), `removed and invited again before he read it → ONE row, the invitation; "removed" does not stay next to it (${p.length}: ${p.map((n) => n.text).join(' | ')})`);
  await markRead('petr');
  await save({ id: ev.id, participants: ['lucie@e2e.cz', 'petr@e2e.cz', 'tomas@e2e.cz'] });
  expect((await bell('tomas')).length === 1, 'a newly invited person gets the invitation');
  await save({ id: ev.id, participants: ['lucie@e2e.cz', 'petr@e2e.cz'] });
  p = await bell('tomas');
  expect(p.length === 1 && (p[0].extra || {}).kind === 'removed', `invited and removed before he read it → ONE row (removed), the invitation does not stay next to it (${p.length}: ${p.map((n) => n.text).join(' | ')})`);

  console.log('== cancelled ==');
  await save({ id: ev.id, day: D4, time: '14:00' }); // an unread "moved" row for both
  r = await remove(ev.id);
  l = await bell('lucie'); p = await bell('petr');
  expect(r.status === 200 && l.length === 1 && p.length === 1, `cancelled → each invited person has exactly 1 unread row about it (Lucie ${l.length}, Petr ${p.length})`);
  expect(l[0] && (l[0].extra || {}).kind === 'cancelled' && l[0].text === `Jana Dvořáková: schůzka „Kontrolní den“ ${cs(D4)} 14:00 zrušena`, `…and it says clearly that the meeting is cancelled (${l[0] && l[0].text})`);
  await markRead('lucie', 'petr');

  r = await save({ title: 'Omyl', day: D6, time: '09:00', participants: ['lucie@e2e.cz'] });
  await remove(r.json.event.id);
  l = await bell('lucie');
  expect(l.length === 1 && (l[0].extra || {}).kind === 'cancelled' && / zrušena$/.test(l[0].text), `invited and cancelled before she read the invitation → ONE row, the cancellation; the stale invitation is gone (${l.length}: ${l.map((n) => n.text).join(' | ')})`);
  await markRead('lucie');

  r = await save({ title: 'Stará porada', day: day(-3), time: '09:00', participants: ['lucie@e2e.cz'] });
  await markRead('lucie');
  await remove(r.json.event.id);
  expect((await bell('lucie')).length === 0, 'tidying up a meeting in the past announces nothing');

  console.log('== a series ==');
  r = await inst.api('POST', '/api/kb/events/batch', { token: T.jana, body: { items: [2, 3, 5].map((i) => ({ title: 'Kurz', day: day(i), time: '08:00' })), participants: ['lucie@e2e.cz'] } });
  expect(r.status === 200 && (await bell('lucie')).length === 1, `a series of three → one invitation (${(await bell('lucie')).length})`);
  await markRead('lucie');
  const series = r.json.series;
  r = await inst.api('POST', '/api/kb/events/delete-series', { token: T.jana, body: { series: series } });
  l = await bell('lucie');
  expect(r.status === 200 && l.length === 1 && l[0].text === `Jana Dvořáková: schůzka „Kurz“ (3×, od ${cs(day(2))}) zrušena`, `the whole series cancelled → ONE row (${l.length}: ${l[0] && l[0].text})`);

  console.log('== a meeting whose name starts with "Schůzka" is called a meeting once ==');
  const NAME = 'Schůzka s klientem – Havlíkovi';
  const once = (t) => (t.match(/sch[ůu]zk/gi) || []).length === 1;
  await markRead('lucie', 'petr', 'tomas');
  r = await save({ title: NAME, day: D1, time: '10:00', participants: ['lucie@e2e.cz', 'petr@e2e.cz'] });
  const named = r.json.event;
  l = await bell('lucie');
  expect(l.length === 1 && l[0].text === `Jana Dvořáková vás zve na „${NAME}“ ${cs(D1)} 10:00` && once(l[0].text), `invited (${l[0] && l[0].text})`);
  await markRead('lucie', 'petr');
  r = await save({ id: named.id, title: NAME, day: D4, time: '14:00', participants: ['lucie@e2e.cz', 'petr@e2e.cz'] });
  l = await bell('lucie', 'moved');
  expect(l.length === 1 && l[0].text === `Jana Dvořáková: „${NAME}“ přesunuta z ${cs(D1)} 10:00 na ${cs(D4)} 14:00` && once(l[0].text), `moved (${l[0] && l[0].text})`);
  r = await save({ id: named.id, title: NAME, day: D4, time: '14:00', participants: ['lucie@e2e.cz'] });
  l = await bell('petr', 'removed');
  expect(l.length === 1 && l[0].text === `Jana Dvořáková: už nejste na „${NAME}“ ${cs(D4)} 14:00` && once(l[0].text), `removed (${l[0] && l[0].text})`);
  await markRead('lucie', 'petr');
  r = await remove(named.id);
  l = await bell('lucie', 'cancelled');
  expect(l.length === 1 && l[0].text === `Jana Dvořáková: „${NAME}“ ${cs(D4)} 14:00 zrušena` && once(l[0].text), `cancelled (${l[0] && l[0].text})`);
  r = await inst.api('POST', '/api/kb/events/batch', { token: T.jana, body: { items: [2, 3].map((i) => ({ title: 'schůzka týmu', day: day(i), time: '08:00' })), participants: ['tomas@e2e.cz'] } });
  l = await bell('tomas');
  expect(l.length === 1 && l[0].text === `Jana Dvořáková vás zve na „schůzka týmu“ (2×, od ${cs(day(2))})` && once(l[0].text), `a series, lower case (${l.length}: ${l[0] && l[0].text})`);
}, { nazev: 'NOTIFY-EVENTS' });
