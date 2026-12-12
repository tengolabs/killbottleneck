// My day (buildMyDay) reads the nodes JSON of every visible map once — without docker, against a counting fake app.
// It runs after every row action in My day and for the assistant's get_my_day; up to 500 maps each time.
// Before the change (12 Dec 2026): 2 nodes reads per map (the node lookup and the work loop parsed it
// separately) — the suite was red. The output is checked against fixed facts so the change cannot alter it.
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
global.$os = { getenv: () => '' };

let ok = 0, fail = 0;
const expect = (c, m) => { console.log(`  ${c ? '✅' : '❌'} ${m}`); c ? ok++ : fail++; };

const ME = 'u1', EMAIL = 'me@example.com';
let nodesReads = 0;
const mapa = (i, extra) => Object.assign({ id: `m${i}`, title: `Projekt ${i}`, owner: ME, owner_email: EMAIL, team_access: '', archived: false, kind: '', updated: '2026-12-01 10:00:00.000Z',
  nodes: JSON.stringify([
    { id: 'root', type: 'apexNode', data: { title: `Cíl ${i}` } },
    { id: 'a', type: 'goalNode', data: { title: `Po termínu ${i}`, owner: EMAIL, status: 'todo', deadline: '2026-12-10' } },
    { id: 'b', type: 'goalNode', data: { title: `Dnes ${i}`, owner: EMAIL, status: 'todo', deadline: '2026-12-12' } },
    { id: 'c', type: 'goalNode', data: { title: `Naplánováno ${i}`, owner: EMAIL, status: 'todo', deadline: '2026-12-09', plannedOn: '2026-12-13' } },
    { id: 'd', type: 'goalNode', data: { title: `Hotovo ${i}`, owner: EMAIL, status: 'done', deadline: '2026-12-01' } },
    { id: 'e', type: 'goalNode', data: { title: `Cizí ${i}`, owner: 'jana@example.com', status: 'todo', deadline: '2026-12-10' } },
  ]),
  edges: JSON.stringify([{ id: 'e1', source: 'root', target: 'a' }, { id: 'e2', source: 'root', target: 'b' }]) }, extra || {});
const mapy = [mapa(0), mapa(1), mapa(2, { kind: 'process' }), mapa(3, { archived: true })];
const rec = (o) => ({ id: o.id, getString: (k) => { if (k === 'nodes') nodesReads++; return o[k] === undefined ? '' : String(o[k]); }, get: (k) => o[k], getBool: (k) => !!o[k], getInt: (k) => Number(o[k]) || 0 });
const app = {
  findRecordsByFilter: (c) => (c === 'goalmaps' ? mapy.map(rec) : []),
  findRecordById: () => { throw new Error('not found'); },
  findFirstRecordByFilter: () => { throw new Error('not found'); },
};

const H = require(process.env.KB_HELPERS || '../server/pb_hooks/helpers.js');
const d = H.buildMyDay(app, ME, EMAIL, { today: '2026-12-12' });
if (process.env.KB_DUMP) { console.log(JSON.stringify(d)); process.exit(0); }

console.log('== nodes parsed once per map ==');
const visible = mapy.filter((m) => !m.archived).length;
expect(nodesReads === visible, `${nodesReads} nodes reads for ${visible} active maps (archived skipped)`);

console.log('== output facts ==');
const titles = (s) => (d.sections[s] || []).map((i) => i.title).sort().join('|');
expect(titles('overdue') === 'Po termínu 0|Po termínu 1|Po termínu 2', `overdue section (${titles('overdue')})`);
expect(titles('today') === 'Dnes 0|Dnes 1|Dnes 2', `today section (${titles('today')})`);
expect(titles('tomorrow') === 'Naplánováno 0|Naplánováno 1|Naplánováno 2', `planned-overdue step sits under its plan day (${titles('tomorrow')})`);
expect(d.counts.overduePlanned === 3, `overduePlanned counts the planned overdue steps (${d.counts.overduePlanned})`);
expect(titles('delegated') === 'Cizí 0|Cizí 1|Cizí 2', `a colleague's overdue step in my map is delegated (${titles('delegated')})`);
expect(!JSON.stringify(d.sections).includes('Hotovo') && !JSON.stringify(d.sections).includes('Projekt 3'), 'done steps and the archived map left out');

console.log(`\n${fail ? '🔴' : '🟢'} MY-DAY-PARSE-UNIT PASS ${ok} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
