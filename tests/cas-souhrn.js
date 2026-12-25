// KB-09 (external review 14. 12. 2026): "today / this week" of worked time counts only time that falls INTO the
// period. Unit, no Docker: frontend/src/lib/timeShare.js (souhrnCasu, used by components/time/TimeSummary.jsx).
//
// The summary limited only the START of the period: an entry of next Monday counted whole into this week, one of
// tomorrow into today, and so did the project and client breakdowns. Guards (local time Europe/Prague):
//   next Monday = 0 this week; tomorrow = 0 today, but in this week; Sunday 23:30–00:30 = 30 + 30;
//   an entry ending exactly at midnight is not today; both clock changes (a day of 23 and of 25 hours);
//   a running timer = 0; the breakdowns by project and client use the same share.
// Run: node tests/cas-souhrn.js
process.env.TZ = 'Europe/Prague';
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const ok = (c, m) => (c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)));

const src = fs.readFileSync(path.join(__dirname, '../frontend/src/lib/timeShare.js'), 'utf8');
const lib = new Function(src.replace(/^export /gm, '') + '\nreturn { souhrnCasu, hraniceObdobi };')();

// local "YYYY-MM-DD HH:MM" → Date; an entry as the server stores it (UTC ISO) with its real length in minutes
const loc = (s) => { const [d, t] = s.split(' '); const [y, m, dd] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(y, m - 1, dd, h, mi); };
const zaznam = (od, do_, extra = {}) => {
  const a = loc(od); const b = loc(do_);
  return { started: a.toISOString(), ended: b.toISOString(), duration_min: Math.round((b - a) / 60000), ...extra };
};
const names = { hiddenProject: 'nepřístupný projekt', noProject: 'bez projektu', deletedClient: 'smazaný klient' };
const souhrn = (now, entries, o = {}) => lib.souhrnCasu(entries, loc(now), { names, ...o });

console.log('== budoucí záznamy se do dneška ani týdne nepočítají ==');
// Wednesday 16. 12. 2026, 10:00
let s = souhrn('2026-12-16 10:00', [zaznam('2026-12-21 09:00', '2026-12-21 10:00')]);
ok(s.weekMin === 0 && s.todayMin === 0, `příští pondělí 60 min: týden 0, dnes 0 (je ${s.weekMin} / ${s.todayMin})`);
s = souhrn('2026-12-16 10:00', [zaznam('2026-12-17 09:00', '2026-12-17 10:00')]);
ok(s.weekMin === 60 && s.todayMin === 0, `zítra 60 min: týden 60, dnes 0 (je ${s.weekMin} / ${s.todayMin})`);
s = souhrn('2026-12-16 10:00', [zaznam('2026-12-16 08:00', '2026-12-16 09:30'), zaznam('2026-12-15 08:00', '2026-12-15 09:00')]);
ok(s.weekMin === 150 && s.todayMin === 90, `dnes 90 + včera 60: týden 150, dnes 90 (je ${s.weekMin} / ${s.todayMin})`);

console.log('== přes půlnoc a přes hranici týdne ==');
// Sunday 20. 12. 23:30 → Monday 21. 12. 00:30, seen on Sunday noon (the Monday half is next week)
s = souhrn('2026-12-20 12:00', [zaznam('2026-12-20 23:30', '2026-12-21 00:30')]);
ok(s.weekMin === 30 && s.todayMin === 30, `neděle 23:30–00:30 v neděli: týden 30, dnes 30 (je ${s.weekMin} / ${s.todayMin})`);
s = souhrn('2026-12-21 10:00', [zaznam('2026-12-20 23:30', '2026-12-21 00:30')]);
ok(s.weekMin === 30 && s.todayMin === 30, `totéž v pondělí: týden 30, dnes 30 (je ${s.weekMin} / ${s.todayMin})`);
s = souhrn('2026-12-16 10:00', [zaznam('2026-12-15 23:00', '2026-12-16 00:00')]);
ok(s.weekMin === 60 && s.todayMin === 0, `konec přesně o půlnoci: dnes 0, týden 60 (je ${s.weekMin} / ${s.todayMin})`);
s = souhrn('2026-12-16 10:00', [zaznam('2026-12-16 23:00', '2026-12-17 01:00')]);
ok(s.weekMin === 120 && s.todayMin === 60, `dnes 23:00 – zítra 01:00: dnes 60, týden 120 (je ${s.weekMin} / ${s.todayMin})`);

console.log('== přechody času (Praha) ==');
// 28. 3. 2027: 02:00 → 03:00 (the day has 23 hours); Saturday 23:00 → Sunday 04:00 = 4 real hours
s = souhrn('2027-03-28 12:00', [zaznam('2027-03-27 23:00', '2027-03-28 04:00')]);
ok(s.weekMin === 240 && s.todayMin === 180, `jarní přechod: dnes 180 (00–04 = 3 h skutečně), týden 240 (je ${s.weekMin} / ${s.todayMin})`);
// 31. 10. 2027 (Sunday): 03:00 → 02:00 (25 hours); Sunday 00:00 → Monday 01:00 = 26 real hours, Monday is next week
s = souhrn('2027-10-31 23:30', [zaznam('2027-10-31 00:00', '2027-11-01 01:00')]);
ok(s.weekMin === 1500 && s.todayMin === 1500, `podzimní přechod: neděle má 25 h → dnes 1500, týden 1500 (pondělní hodina mimo) (je ${s.weekMin} / ${s.todayMin})`);
const h = lib.hraniceObdobi(loc('2027-10-31 12:00'));
ok((h.tomorrow0 - h.today0) / 3600000 === 25 && h.nextWeek0.getDate() === 1, `hranice: den podzimního přechodu má 25 h, příští týden od 1. 11. (${(h.tomorrow0 - h.today0) / 3600000} h)`);

console.log('== běžící stopky a rozpad po projektech a klientech ==');
s = souhrn('2026-12-16 10:00', [{ started: loc('2026-12-16 09:00').toISOString(), ended: '', duration_min: 0 }]);
ok(s.weekMin === 0 && s.todayMin === 0, 'běžící stopky = 0 (započtou se po zastavení)');
s = souhrn('2026-12-16 10:00', [
  zaznam('2026-12-16 08:00', '2026-12-16 09:00', { map_id: 'm1', client_id: 'c1' }),
  zaznam('2026-12-22 08:00', '2026-12-22 12:00', { map_id: 'm1', client_id: 'c1' }), // next week
  zaznam('2026-12-20 23:30', '2026-12-21 00:30', { label: 'Úklid', client_id: 'c2' }),
], { mapTitle: { m1: 'Kavárna' }, clientById: { c1: { name: 'Novák', color: '#f00' }, c2: { name: 'Dvořák' } } });
const proj = Object.fromEntries(s.projects.map((p) => [p.name, p.min]));
const kl = Object.fromEntries(s.clients.map((c) => [c.name, c.min]));
ok(proj['Kavárna'] === 60 && proj['Úklid'] === 30 && s.weekMin === 90, `projekty: Kavárna 60 (ne 300), Úklid 30 (je ${JSON.stringify(proj)})`);
ok(kl['Novák'] === 60 && kl['Dvořák'] === 30 && s.clients.find((c) => c.name === 'Novák').color === '#f00', `klienti: Novák 60, Dvořák 30 (je ${JSON.stringify(kl)})`);

console.log('== the breakdown counts projects, not their names (code analysis 6, F2-09) ==');
s = souhrn('2026-12-16 10:00', [
  zaznam('2026-12-14 08:00', '2026-12-14 11:00', { map_id: 'a' }),
  zaznam('2026-12-15 08:00', '2026-12-15 09:00', { map_id: 'b' }),
  zaznam('2026-12-15 10:00', '2026-12-15 12:00', { map_id: 'c' }),
  zaznam('2026-12-15 12:00', '2026-12-15 12:30', { map_id: 'x' }), zaznam('2026-12-15 13:00', '2026-12-15 13:15', { map_id: 'y' }),
  zaznam('2026-12-15 14:00', '2026-12-15 14:10', { label: 'Střecha' }), zaznam('2026-12-15 15:00', '2026-12-15 15:05', {}),
], { mapTitle: { a: 'Střecha', b: 'Střecha', c: 'Hala' } });
ok(s.projects.map((p) => `${p.name} ${p.min}`).join(', ') === 'Střecha 180, Hala 120, Střecha 60, nepřístupný projekt 45, Střecha 10', `two projects of the same name are two rows, a note of the same wording is a third one, those without a name share one row (${s.projects.map((p) => `${p.name} ${p.min}`).join(', ')})`);
ok(new Set(s.projects.map((p) => p.key)).size === s.projects.length, 'every row has a key of its own');
s = souhrn('2026-12-16 10:00', [zaznam('2026-12-15 08:00', '2026-12-15 09:00', { client_id: 'k1' }), zaznam('2026-12-15 09:00', '2026-12-15 11:00', { client_id: 'k2' }), zaznam('2026-12-15 11:00', '2026-12-15 12:00', { client_id: 'k1' })], { clientById: { k1: { name: 'Novák', color: '#f00' }, k2: { name: 'Novák' } } });
ok(s.clients.map((c) => `${c.name} ${c.min} ${c.color || '–'}`).join(', ') === 'Novák 120 #f00, Novák 120 –' && s.projects.length === 1, `and so are two clients of the same name, each with its own colour (${s.clients.map((c) => `${c.name} ${c.min} ${c.color || '–'}`).join(', ')})`);

console.log(`\n${fail ? '🔴' : '🟢'} CAS-SOUHRN PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
