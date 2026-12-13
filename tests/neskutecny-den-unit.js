// novyNeskutecnyDen (helpers.js): a deadline or plan newly written to a step that is not a day of the calendar
// is refused on every save path (create, map PATCH, v1SaveMapData under /node-update, /node-add, v1 and MCP).
// Only CHANGED values count, so a project that already holds such a day from before keeps saving.
// External review 12 Dec 2026 (tips after v1.17.1). Run: node tests/neskutecny-den-unit.js (no docker)
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
global.$os = { getenv: () => '' };
const { novyNeskutecnyDen } = require(path.join(global.__hooks, 'helpers.js'));
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));

const krok = (id, data) => ({ id, type: 'goalNode', data: Object.assign({ title: 'Krok ' + id }, data) });

console.log('== new values ==');
expect(novyNeskutecnyDen([], [krok('a', { deadline: '2027-12-31', plannedOn: '2028-02-29' })]) === null, 'real days → null');
expect(novyNeskutecnyDen([], [krok('a', { deadline: '', plannedOn: '' })]) === null, 'empty deadline and plan → null');
let r = novyNeskutecnyDen([], [krok('a', { deadline: '2026-02-30' })]);
expect(r && r.date === '2026-02-30' && r.id === 'Krok a', `new step with 2026-02-30 → named step and date (${JSON.stringify(r)})`);
r = novyNeskutecnyDen([krok('a', {})], [krok('a', { plannedOn: '2025-02-29' })]);
expect(r && r.date === '2025-02-29', `plan changed to 2025-02-29 → refused (${JSON.stringify(r)})`);
r = novyNeskutecnyDen([], [krok('a', { deadline: '27. 11. 2026' })]);
expect(r && r.date === '27. 11. 2026', 'a wrong shape is refused too');

console.log('== stored values keep saving ==');
const stary = [krok('a', { deadline: '2026-02-30' }), krok('b', { deadline: '2026-05-01' })];
expect(novyNeskutecnyDen(stary, [krok('a', { deadline: '2026-02-30', title: 'renamed' }), krok('b', { deadline: '2026-05-02' })]) === null,
  'a step that already held 2026-02-30 saves unchanged next to another edit');
r = novyNeskutecnyDen(stary, [krok('a', { deadline: '2026-02-31' })]);
expect(r && r.date === '2026-02-31', 'changing it to another unreal day is refused');
expect(novyNeskutecnyDen(stary, [krok('a', { deadline: '2026-03-02' })]) === null, 'fixing it to a real day saves');
const pinned = [krok('p', { pinnedOn: '2026-02-30' })];
expect(novyNeskutecnyDen(pinned, [krok('p', { plannedOn: '2026-02-30' })]) === null,
  'an old pinnedOn 2026-02-30 that becomes plannedOn on the next save is not new');
expect(novyNeskutecnyDen(pinned, [krok('p', { pinnedOn: '2026-02-30' })]) === null, 'the same pinnedOn sent unchanged saves');
r = novyNeskutecnyDen([], [krok('p', { pinnedOn: '2027-02-29' })]);
expect(r && r.date === '2027-02-29', 'a new pinnedOn (the old name of the plan) 2027-02-29 → refused');

console.log(`\n${fail ? '🔴' : '🟢'} NESKUTECNY-DEN-UNIT PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
