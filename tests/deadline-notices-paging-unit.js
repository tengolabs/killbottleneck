// The daily deadline notice reads every active project exactly once, even when somebody saves a project
// while the run pages through them (offset paging, 200 per page). Sorted by `-updated`, a save moved the
// project to the front: the next page returned one project a second time (its steps counted twice in
// "N overdue") and skipped another (its people got no notice that day). Tasks sorted by `deadline` had the
// same race with a deadline edited during the run. The rule cron sorts by the immutable `created` for this
// reason (helpers.js, runAutomationRules).
// Before the fix (12 Dec 2026): map m0199 read twice and m0350 never, task t0199 twice and t0350 never — red.
// Run: node tests/deadline-notices-paging-unit.js (no docker)
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
global.$os = { getenv: () => '' };
const H = require(path.join(global.__hooks, 'helpers.js'));
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));

const N = 450;
const maps = Array.from({ length: N }, (_, i) => ({ id: 'm' + String(i).padStart(4, '0'), created: 1000 + i, updated: 100000 - i }));
const tasks = Array.from({ length: N }, (_, i) => ({ id: 't' + String(i).padStart(4, '0'), created: 1000 + i, deadline: 100000 + i }));
const reads = {};
let goalmapPages = 0, taskPages = 0;
const rec = (o) => ({ id: o.id, getString: (k) => { if (k === 'nodes') { reads[o.id] = (reads[o.id] || 0) + 1; return '[]'; } return k === 'title' ? o.id : ''; } });
const trec = (o) => ({ id: o.id, getString: (k) => { if (k === 'assignee_email') { reads[o.id] = (reads[o.id] || 0) + 1; return 'a@example.com'; } return k === 'deadline' ? '2099-01-01' : ''; } });
const order = (list, sort) => {
  const key = sort.replace(/^-/, '');
  const dir = sort.startsWith('-') ? -1 : 1;
  return list.slice().sort((a, b) => dir * ((a[key] || 0) - (b[key] || 0)));
};
const app = {
  store: () => { const s = {}; return { get: (k) => s[k], set: (k, v) => { s[k] = v; } }; },
  logger: () => ({ warn: () => {}, info: () => {} }),
  findRecordsByFilter: (c, filter, sort, limit, offset) => {
    if (c === 'tasks') {
      const rows = order(tasks, sort || 'created').slice(offset, offset + limit).map(trec);
      // somebody moves the deadline of task #350 to the earliest one right after the first page
      if (++taskPages === 1) tasks[350].deadline = 1;
      return rows;
    }
    if (c !== 'goalmaps' || filter !== 'archived = false') return [];
    const rows = order(maps, sort || 'created').slice(offset, offset + limit).map(rec);
    // somebody saves project #350 right after the first page was read
    if (++goalmapPages === 1) maps[350].updated = 999999;
    return rows;
  },
  findFirstRecordByFilter: () => { throw new Error('not found'); },
  findRecordById: () => { throw new Error('not found'); },
};

H.runDeadlineNotices(app, { force: true });
const twice = Object.keys(reads).filter((k) => reads[k] > 1);
const never = maps.concat(tasks).map((m) => m.id).filter((id) => !reads[id]);
expect(goalmapPages >= 3 && taskPages >= 3, `the run paged through the projects and the tasks (${goalmapPages} + ${taskPages} pages)`);
expect(!twice.some((id) => id[0] === 'm'), `no project read twice (${twice.filter((id) => id[0] === 'm').join(',') || 'none'})`);
expect(!never.some((id) => id[0] === 'm'), `no project skipped (${never.filter((id) => id[0] === 'm').join(',') || 'none'})`);
expect(!twice.some((id) => id[0] === 't'), `no task read twice (${twice.filter((id) => id[0] === 't').join(',') || 'none'})`);
expect(!never.some((id) => id[0] === 't'), `no task skipped (${never.filter((id) => id[0] === 't').join(',') || 'none'})`);

// The notices ask who sees the project (S3-08). On a large instance that must cost a fixed number of queries per PERSON,
// never one per project or per step: 450 projects × 6 steps of 30 people → at most 30 + 30 queries.
const PEOPLE = 30;
const queries = { users: 0, map_shares: 0, other: 0 };
const steps = (i) => JSON.stringify(Array.from({ length: 6 }, (_, k) => ({ id: 's' + k, type: 'goalNode', data: { title: 's' + k, status: 'todo', owner: `p${(i * 6 + k) % PEOPLE}@example.com`, deadline: '2099-01-01' } })));
const mapRec = (o, i) => ({ id: o.id, getBool: () => false, getString: (k) => (k === 'nodes' ? steps(i) : k === 'owner' ? 'boss' : k === 'owner_email' ? 'boss@example.com' : '') });
H.runDeadlineNotices(Object.assign({}, app, {
  findRecordsByFilter: (c, filter, sort, limit, offset) => {
    if (c === 'goalmaps' && filter === 'archived = false') return maps.map(mapRec).slice(offset, offset + limit);
    if (c === 'map_shares') queries.map_shares++;
    return [];
  },
  findFirstRecordByFilter: (c, filter, params) => {
    if (c !== 'users') { queries.other++; throw new Error('not found'); }
    queries.users++;
    return { id: 'u-' + params.e, getString: () => params.e };
  },
}), { force: true });
expect(queries.users > 0 && queries.users <= PEOPLE && queries.map_shares <= PEOPLE && queries.other === 0,
  `the access check asks per person, not per project (${N} projects, ${N * 6} steps, ${PEOPLE} people → ${queries.users} + ${queries.map_shares} + ${queries.other} queries)`);

console.log(`\n${fail ? '🔴' : '🟢'} DEADLINE-NOTICES-PAGING-UNIT PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
