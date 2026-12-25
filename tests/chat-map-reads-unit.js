// How much the assistant reads to list or resolve maps — without docker, over a database in memory that counts the reads.
// A map list for the system message or a title lookup needs id / title / number / access only: neither the nodes JSON of up
// to 200 maps may be parsed for that, nor whole maps loaded (24 Dec 2026: an instance ran out of memory with 25 messages at
// once). list_maps, the search and a colleague's work do need the nodes — of one map after another, each once.
// Before the change (12 Dec 2026, 6 maps): mapyUzivatele 6 nodes reads, mapaId by title 6, praceClovekaText
// 6 findRecordById + 12 nodes reads — the suite was red.
const { fakeApp, globals } = require('./_fake-app');

let ok = 0, fail = 0;
const expect = (c, m) => { console.log(`  ${c ? '✅' : '❌'} ${m}`); c ? ok++ : fail++; };

const ME = 'u1';
const N = 6;
const uzly = (i) => [
  { id: 'root', type: 'apexNode', data: { title: `Cíl ${i}` } },
  { id: 'a', type: 'goalNode', data: { title: `Krok Jany ${i}`, owner: 'jana@example.com', status: 'todo', deadline: '2026-12-01' } },
  { id: 'b', type: 'goalNode', data: { title: `Hotovo ${i}`, owner: 'jana@example.com', status: 'done' } },
];
const mapy = Array.from({ length: N }, (_, i) => ({ id: `m${i}`, title: `Projekt ${i}`, owner: ME, team_access: '', archived: false, kind: '', project_number: i + 1, updated: '2026-12-01 10:00:00.000Z', nodes: uzly(i) }));
const app = fakeApp({ goalmaps: mapy, map_shares: [], users: [{ id: ME, email: 'me@example.com' }] });
globals(app);
const auth = app.findRecordById('users', ME);
const pocet = app.count;
const nuluj = () => { pocet.nodes = 0; pocet.byId = 0; pocet.rows = 0; };

const SPOL = require('../server/pb_hooks/chat-spolecne.js');
const { praceClovekaText } = require('../server/pb_hooks/chat-tym.js');

console.log('== map list and title lookup do not parse nodes ==');
nuluj();
const seznam = SPOL.mapyUzivatele(app, auth, false);
expect(seznam.length === N && seznam[0].title && seznam[0].access === 'owner', `mapyUzivatele lists ${N} maps with title and access`);
expect(pocet.nodes === 0 && pocet.byId === 0 && pocet.rows === 1, `mapyUzivatele loads no whole map (${pocet.byId}) and parses no nodes (${pocet.nodes})`);
nuluj();
const id = SPOL.mapaId(app, auth, 'Projekt 4');
expect(id === 'm4', `mapaId by title finds the map (${id})`);
expect(pocet.nodes === 0 && pocet.byId === 0, `mapaId by title loads no whole map (${pocet.byId}) and parses no nodes (${pocet.nodes})`);

console.log('== a colleague\'s work reads every map once ==');
nuluj();
const text = praceClovekaText(app, auth, { email: 'jana@example.com', name: 'Jana' }, '2026-12-12');
expect(pocet.byId === N, `praceClovekaText loads each map once, one after another (${pocet.byId} × findRecordById)`);
expect(pocet.nodes === N, `praceClovekaText parses each map's nodes once (${pocet.nodes} for ${N} maps)`);
const ocekavany = `Open work of Jana <jana@example.com> in the projects the user can see (${N}, overdue ${N}):\n`
  + mapy.map((m, i) => `• Krok Jany ${i} (map: Projekt ${i}, deadline 2026-12-01 OVERDUE`).join('|');
expect(text.startsWith(ocekavany.split('\n')[0]) && mapy.every((m, i) => text.includes(`• Krok Jany ${i} (map: Projekt ${i}, deadline 2026-12-01 OVERDUE`)) && !/Hotovo/.test(text),
  'praceClovekaText text unchanged: header, one overdue line per map, done steps left out');

console.log('== the search reads every map once ==');
{
  const { hledejProjekty } = require('../server/pb_hooks/chat-hledani.js');
  nuluj();
  const found = hledejProjekty(app, auth, 'Krok Jany', 'active');
  expect(found.length === N && found.every((p) => p.open === 1 && p.celkem === 2 && p.uzly.length === 1), `every map with such a step, with its counts (${found.length}: ${JSON.stringify(found.map((p) => [p.open, p.celkem, p.uzly.length]))})`);
  expect(pocet.byId === N && pocet.nodes === N, `each map loaded and parsed once (${pocet.byId}, ${pocet.nodes})`);
  nuluj();
  const byNumber = hledejProjekty(app, auth, '#3', 'active');
  expect(byNumber.length === 1 && byNumber[0].num === 3 && byNumber[0].open === 1 && byNumber[0].celkem === 2 && pocet.byId === 1, `by its number: only that map is loaded, the counts are there (${JSON.stringify(byNumber.map((p) => [p.num, p.open, p.celkem]))}, ${pocet.byId})`);
}
console.log('== a light row obeys the same rights as the whole map ==');
{
  const row = (id, title, number, more) => Object.assign({ id, title, owner: 'u2', team_access: '', archived: false, kind: '', project_number: number, updated: '2026-12-01 10:00:00.000Z', nodes: uzly(1), edges: [] }, more);
  const db = fakeApp({ users: [{ id: ME, email: 'me@example.com' }],
    goalmaps: [row('priv', 'Hidden', 71), row('team', 'For the team', 72, { team_access: 'read' }), row('shared', 'Shared with me', 73), row('old', 'Shared and archived', 74, { archived: true })],
    map_shares: [{ map: 'shared', email: 'me@example.com', permission: 'edit' }, { map: 'old', email: 'me@example.com', permission: 'read' }, { map: 'priv', email: 'jana@example.com', permission: 'edit' }] });
  const me = db.findRecordById('users', ME);
  const all = (ref) => SPOL.mapaId(db, me, ref);
  expect(['priv', '#71', '71', 'Hidden', '#71 Hidden'].every((ref) => all(ref) === '') && SPOL.titulMapy(db, me, 'priv') === 'priv' && !SPOL.pojmenovani(db, me).nazevMapy('priv').includes('Hidden'), 'a private map of somebody else: not found by id, number or title, and its title is never said');
  expect(all('team') === 'team' && all('#72') === 'team' && all('For the team') === 'team' && all('shared') === 'shared' && all('Shared with me') === 'shared', 'one of the team or shared with me: found by id, number and title');
  expect(all('Shared and archived') === 'old' && all('#74') === 'old' && !SPOL.mapyUzivatele(db, me, false).some((m) => m.id === 'old'), 'an archived one is found by its title and number, and is not among the active ones');
  expect(SPOL.mapyUzivatele(db, me, false).map((m) => `${m.id}:${m.access}`).join() === 'team:read,shared:edit', `the list says how I may work with each (${SPOL.mapyUzivatele(db, me, false).map((m) => `${m.id}:${m.access}`)})`);
}
expect(!app.unknown.length, `the database in memory understood every question${app.unknown.length ? ': no — ' + app.unknown.join(' | ') : ''}`);

// The outline of a project that is one long chain (review of 23 Dec 2026): the text of a branch was joined again on every level
// above it — half a gigabyte for 998 steps, all the memory a hosted instance has. One get_map brought the instance down.
console.log('== the outline of a deep project ==');
{
  const { renderMap } = require('../server/pb_hooks/mcp-tools.js');
  const TITLE = 'Krok s názvem '.repeat(36).slice(0, 480);
  let tree = null;
  for (let i = 998; i >= 0; i--) tree = { id: i ? `c${i}` : 'root', type: i ? 'goal' : 'apex', title: i ? `${i} ${TITLE}` : 'Cíl', status: 'todo', description: i === 30 ? 'popis' : '', children: tree ? [tree] : [] };
  let joined = 0;
  const join = Array.prototype.join;
  Array.prototype.join = function (...a) { const r = join.apply(this, a); joined += r.length; return r; };
  let text2 = '';
  try { text2 = renderMap({ id: 'm', title: 'Hluboký', updated: '', tree: [tree] }); } finally { Array.prototype.join = join; }
  const rows = text2.split('\n').filter((x) => x.includes('[ ]'));
  expect(rows.length === 999 && joined < 8 * text2.length, `every step has its line and the text is put together once (${rows.length} lines, ${text2.length} characters, ${joined} joined)`);
  const indent = (r) => /^ */.exec(r)[0].length;
  expect(indent(rows[3]) === 6 && indent(rows[20]) === 40 && indent(rows[998]) === 40 && !/level/.test(rows[20]) && /\(id: c21, level 21\)/.test(rows[21]) && /level 998\)/.test(rows[998]), `below the twentieth level the line says its level instead of moving on (${rows[21].slice(-24)})`);
  expect(text2.includes(`${' '.repeat(40)}    ↳ popis`), 'a description stays under its step');
}

console.log(`\n${fail ? '🔴' : '🟢'} CHAT-MAP-READS-UNIT PASS ${ok} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
