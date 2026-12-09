// Numbers for the colourful mails (pb_hooks/mailStats.js) — pure functions, no docker.
// Holds the decisions of 9 Dec 2026: "done" = the LAST status change of the day (the My day rule),
// the weekend does not break a streak, badges 3/7/14/30, a record needs ≥3 and more than every other
// day of the week, and the mood priority celebrate → catchup → monday → busy → calm.
// Run: node product/tests/mail-stats.js
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
const S = require(path.join(global.__hooks, 'mailStats.js'));
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));
const row = (day, id, to, kind) => ({ day, kind: kind || 'node', item_id: id, to, map: 'm1', title: id });
const days = (spec) => { const o = {}; for (const [d, n] of Object.entries(spec)) o[d] = Array.from({ length: n }, (_, i) => ({ id: d + i })); return o; };

console.log('== calendar ==');
expect(S.weekday('2026-12-07') === 1 && S.weekday('2026-12-13') === 7, '7 Dec 2026 is a Monday, 13 Dec a Sunday');
expect(S.mondayOf('2026-12-13') === '2026-12-07' && S.mondayOf('2026-12-07') === '2026-12-07', 'Monday of the week');
expect(S.shift('2026-03-01', -1) === '2026-02-28' && S.shift('2026-12-31', 1) === '2027-01-01', 'day shifts across months and years');

console.log('== done = the last status change of the day ==');
// newest first, like the change log query
const by = S.doneByDay([
  row('2026-12-08', 'a', 'todo'), row('2026-12-08', 'a', 'done'),   // done, then reopened the same day → not done
  row('2026-12-08', 'b', 'done'), row('2026-12-08', 'b', 'todo'),   // reopened, then done again → done
  row('2026-12-08', 'c', 'done', 'task'), row('2026-12-08', 'c', 'done', 'node'), // the same id as task and node = two items
  row('2026-12-07', 'a', 'done'),                                     // a day earlier it was done → counts for that day
  row('2026-12-07', 'd', 'in_progress'),
]);
expect(S.series(by, '2026-12-08', 2).map((x) => x.value).join(',') === '1,3', `per day: 7 Dec 1, 8 Dec 3 (got ${S.series(by, '2026-12-08', 2).map((x) => x.value)})`);
expect(!(by['2026-12-08'] || []).some((x) => x.id === 'a'), 'ticked and reopened the same day = not done');

console.log('== streak: the weekend does not break it ==');
// Tue 8 Dec is today (still running, nothing yet); Mon done, weekend empty, Fri Thu Wed done, Tue 1 Dec empty
let b = days({ '2026-12-07': 2, '2026-12-04': 1, '2026-12-03': 4, '2026-12-02': 1 });
expect(S.streakOf(b, '2026-12-08', true) === 4, `Mon + (empty weekend skipped) + Fri Thu Wed = 4 (got ${S.streakOf(b, '2026-12-08', true)})`);
b = days({ '2026-12-07': 2, '2026-12-06': 1, '2026-12-04': 1 });
expect(S.streakOf(b, '2026-12-08', true) === 3, 'work on Sunday counts, empty Saturday skipped');
b = days({ '2026-12-07': 2, '2026-12-03': 5 });
expect(S.streakOf(b, '2026-12-08', true) === 1, 'an empty Friday (workday) ends the streak');
b = days({ '2026-12-08': 1, '2026-12-07': 1 });
expect(S.streakOf(b, '2026-12-08', true) === 2, 'work already done today counts too');
expect(S.streakOf({}, '2026-12-08', true) === 0, 'nothing done = 0');
const long = {}; for (let i = 1; i <= 45; i++) long[S.shift('2026-12-08', -i)] = [{ id: i }];
expect(S.streakOf(long, '2026-12-08', true) >= 30, `45 days in a row reach the 30-day badge (${S.streakOf(long, '2026-12-08', true)})`);

console.log('== badges and records ==');
expect(JSON.stringify(S.streakSteps(2)) === '{"step":0,"next":3}' && JSON.stringify(S.streakSteps(4)) === '{"step":3,"next":7}'
  && JSON.stringify(S.streakSteps(30)) === '{"step":30,"next":0}', 'streak steps 3/7/14/30 and the next one');
const w = (vals) => vals.map((v, i) => ({ day: 'd' + i, value: v }));
expect(S.isRecord(w([3, 2, 4, 5, 1, 0, 7])), '7 after a week of ≤5 is a record');
expect(!S.isRecord(w([3, 2, 4, 5, 1, 0, 5])), 'a tie with an earlier day is no record');
expect(!S.isRecord(w([0, 0, 0, 0, 0, 0, 2])), '2 tasks is no record (min 3)');
const db = S.dailyBadges({ record: false, overdue: 0, yesterday: 2, open: 3, allDueDone: true, streakStep: 3, newStreakStep: 0, brain: { count: 5, total: 11 } });
expect(db.map((x) => x.id).join(',') === 'zeroOverdue,allDue,streak3,brain', `daily badges, new ones first (${db.map((x) => x.id)})`);
expect(S.dailyBadges({ overdue: 0, yesterday: 0, open: 0 }).length === 0, 'nobody gets „zero overdue“ for having nothing at all');
expect(!S.dailyBadges({ overdue: 0, yesterday: 0, open: 0, brain: null }).some((x) => x.id === 'brain'), 'no brain badge for people who do not play');
const wb = S.weeklyBadges({ streakStep: 7, streakStepBefore: 3, total: 23, lastTotal: 17, best: 7, overdue: 2, brain: { count: 11, total: 11 } });
expect(wb.map((x) => x.id + (x.isNew ? '*' : '')).join(',') === 'streak7*,better*,recordWeek*,brain*', `weekly badges (${wb.map((x) => x.id)})`);
expect(!S.weeklyBadges({ streakStep: 3, streakStepBefore: 3, total: 5, lastTotal: 9, best: 2, overdue: 1 }).some((x) => x.isNew), 'a weaker week earns nothing new');

console.log('== mood of the day ==');
expect(S.pickMood({ record: true, overdue: 9, isMonday: true, today: 9 }) === 'celebrate', 'a record beats everything');
expect(S.pickMood({ newStreakStep: 7, overdue: 0 }) === 'celebrate', 'a new streak badge = celebrate');
expect(S.pickMood({ overdue: 3, isMonday: true, today: 9 }) === 'catchup', '3 overdue beat Monday');
expect(S.pickMood({ overdue: 2, isMonday: true, today: 9 }) === 'monday', 'Monday beats a busy day');
expect(S.pickMood({ overdue: 2, today: 5 }) === 'busy', '5 for today = busy');
expect(S.pickMood({ overdue: 0, today: 4 }) === 'calm', 'otherwise calm');

console.log('== sentences and on-time ==');
expect(S.pickIndex(12, '2026-12-09|u1') === S.pickIndex(12, '2026-12-09|u1'), 'the same person and day = the same sentence');
const spread = new Set(Array.from({ length: 30 }, (_, i) => S.pickIndex(12, `2026-12-${i}|u1`)));
expect(spread.size >= 8, `different days give different sentences (${spread.size} of 12 in 30 days)`);
expect(S.onTimePct([{ day: '2026-12-02', deadline: '2026-12-03' }, { day: '2026-12-04', deadline: '2026-12-03' }, { day: '2026-12-05', deadline: '' }]) === 50, 'on time: 1 of 2 with a due day = 50 %');
expect(S.onTimePct([{ day: '2026-12-02', deadline: '' }]) === null, 'no due days = no on-time number');

console.log(`\n${fail ? '🔴' : '🟢'} MAIL-STATS PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
