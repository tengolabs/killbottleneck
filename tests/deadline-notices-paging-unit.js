// The daily deadline notice reads every active project exactly once, even when somebody saves a project
// while the run pages through them (offset paging, 200 per page). Sorted by `-updated`, a save moved the
// project to the front: the next page returned one project a second time (its steps counted twice in
// "N overdue") and skipped another (its people got no notice that day). The rule cron sorts by the immutable
// `created` for this reason (helpers.js, runAutomationRules).
// Before the fix (12 Dec 2026): map m0199 read twice and m0350 never — red.
// The old separate tasks are not read at all since v1.22.0 (a task is a step of a project).
// Run: node tests/deadline-notices-paging-unit.js (no docker)
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
global.$os = { getenv: () => '' };
const H = require(path.join(global.__hooks, 'helpers.js'));
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));

const N = 450;
const maps = Array.from({ length: N }, (_, i) => ({ id: 'm' + String(i).padStart(4, '0'), created: 1000 + i, updated: 100000 - i }));
const reads = {};
let goalmapPages = 0, taskReads = 0;
const rec = (o) => ({ id: o.id, getString: (k) => { if (k === 'nodes') { reads[o.id] = (reads[o.id] || 0) + 1; return '[]'; } return k === 'title' ? o.id : ''; } });
const order = (list, sort) => {
  const key = sort.replace(/^-/, '');
  const dir = sort.startsWith('-') ? -1 : 1;
  return list.slice().sort((a, b) => dir * ((a[key] || 0) - (b[key] || 0)));
};
const app = {
  store: () => { const s = {}; return { get: (k) => s[k], set: (k, v) => { s[k] = v; } }; },
  logger: () => ({ warn: () => {}, info: () => {} }),
  findRecordsByFilter: (c, filter, sort, limit, offset) => {
    if (c === 'tasks') taskReads++;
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
const never = maps.map((m) => m.id).filter((id) => !reads[id]);
expect(goalmapPages >= 3, `the run paged through the projects (${goalmapPages} pages)`);
expect(!twice.length, `no project read twice (${twice.join(',') || 'none'})`);
expect(!never.length, `no project skipped (${never.join(',') || 'none'})`);
expect(taskReads === 0, `the old separate tasks are not read (${taskReads} queries)`);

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
