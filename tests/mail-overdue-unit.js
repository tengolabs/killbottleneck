// Overdue in the colourful mails — one truth with the bell (rule "overdue — one count", tests/one-overdue-number.js).
// buildMyDay files a step past its deadline that the person planned for a day ahead under that day and counts it in
// counts.overduePlanned. The ⏰ tile keeps the My day number (by the plan, like Home), but the badges are claims:
// 🧹 "nothing overdue" and 🎯 "everything due yesterday done" must not appear while a step is past its deadline.
// Before the fix (12 Dec 2026) the daily and the weekly mail showed 🧹 and 🎯 with such a step open — red.
// Run: node tests/mail-overdue-unit.js (no docker)
process.env.TZ = 'UTC';
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
global.$os = { getenv: () => '' };
const S = require(path.join(global.__hooks, 'mailStats.js'));
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));

// B: due 11 Dec, finished 11 Dec. A: due 11 Dec, still open, planned for 12 Dec (sits under "today").
const rec = (o) => ({ id: o.id, getString: (k) => (o[k] === undefined ? '' : String(o[k])) });
const app = {
  // the due dates moved by a rule are asked for apart (mailStats.js, movedByRules): there are none here
  findRecordsByFilter: (c, filter) => (c === 'map_changes' && !/field = "deadline"/.test(filter)
    ? [rec({ id: 'c1', created: '2026-12-11 15:00:00.000Z', kind: 'node', item_id: 'b', to: 'done', map: 'm1', title: 'B' })] : []),
  findRecordById: (c, id) => {
    if (c === 'goalmaps' && id === 'm1') return rec({ id: 'm1', title: 'Projekt', nodes: JSON.stringify([
      { id: 'a', type: 'goalNode', data: { title: 'A', deadline: '2026-12-11', status: 'todo' } },
      { id: 'b', type: 'goalNode', data: { title: 'B', deadline: '2026-12-11', status: 'done' } }]), edges: '[]' });
    throw new Error('not found');
  },
};
const user = { id: 'u1', email: () => 'me@example.com' };
const A = { kind: 'node', id: 'a', mapId: 'm1', title: 'A', deadline: '2026-12-11', planned: '2026-12-12' };
const my = (withA) => ({ sections: { overdue: [], today: withA ? [A] : [], tomorrow: [], week: [], blocking: [] },
  counts: { overdue: 0, overduePlanned: withA ? 1 : 0 } });
const ids = (b) => b.map((x) => x.id).join(',');

console.log('== daily mail, 12 Dec 2026 ==');
const ctl = S.dailyStats(app, user, my(false), new Date('2026-12-12T07:00:00Z'));
expect(/zeroOverdue/.test(ids(ctl.badges)) && /allDue/.test(ids(ctl.badges)), `control: nothing open → 🧹 and 🎯 (${ids(ctl.badges)})`);
const d = S.dailyStats(app, user, my(true), new Date('2026-12-12T07:00:00Z'));
expect(d.overdue === 0, `⏰ tile keeps the My day number by the plan (${d.overdue})`);
expect(!/zeroOverdue/.test(ids(d.badges)), `planned step past its deadline → no 🧹 "nothing overdue" (${ids(d.badges)})`);
expect(!/allDue/.test(ids(d.badges)), `step due yesterday still open → no 🎯 "everything due yesterday done" (${ids(d.badges)})`);

console.log('== weekly mail, Monday 14 Dec 2026 ==');
const wctl = S.weeklyStats(app, user, my(false), new Date('2026-12-14T07:00:00Z'));
expect(/zeroOverdue/.test(ids(wctl.badges)), `control: nothing open → 🧹 (${ids(wctl.badges)})`);
const w = S.weeklyStats(app, user, my(true), new Date('2026-12-14T07:00:00Z'));
expect(!/zeroOverdue/.test(ids(w.badges)), `planned step past its deadline → no 🧹 (${ids(w.badges)})`);

console.log(`\n${fail ? '🔴' : '🟢'} MAIL-OVERDUE-UNIT PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
