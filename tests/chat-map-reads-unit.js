// How much the assistant reads to list or resolve maps — without docker, against a counting fake app.
// A map list for the system message or a title lookup needs id / title / number / access only; parsing
// the nodes JSON of up to 200 maps for that is waste (only list_maps prints node counts — covered by
// ai-chat.js). A colleague's work reads each map once.
// Before the change (12 Dec 2026, 6 maps): mapyUzivatele 6 nodes reads, mapaId by title 6, praceClovekaText
// 6 findRecordById + 12 nodes reads — the suite was red.
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');

let ok = 0, fail = 0;
const expect = (c, m) => { console.log(`  ${c ? '✅' : '❌'} ${m}`); c ? ok++ : fail++; };

const ME = 'u1';
const N = 6;
const pocet = { nodes: 0, byId: 0, shares: 0 };
const uzly = (i) => JSON.stringify([
  { id: 'root', type: 'apexNode', data: { title: `Cíl ${i}` } },
  { id: 'a', type: 'goalNode', data: { title: `Krok Jany ${i}`, owner: 'jana@example.com', status: 'todo', deadline: '2026-12-01' } },
  { id: 'b', type: 'goalNode', data: { title: `Hotovo ${i}`, owner: 'jana@example.com', status: 'done' } },
]);
const mapy = Array.from({ length: N }, (_, i) => ({ id: `m${i}`, title: `Projekt ${i}`, owner: ME, team_access: '', archived: false, kind: '', project_number: i + 1, updated: '2026-12-01 10:00:00.000Z', nodes: uzly(i) }));
const rec = (o) => ({
  id: o.id,
  getString: (k) => { if (k === 'nodes') pocet.nodes++; return o[k] === undefined ? '' : String(o[k]); },
  get: (k) => o[k], getBool: (k) => !!o[k],
});
const app = {
  findRecordById: (c, id) => { if (c === 'goalmaps') { pocet.byId++; const m = mapy.find((x) => x.id === id); if (m) return rec(m); } throw new Error('not found'); },
  findFirstRecordByFilter: (c) => { if (c === 'map_shares') pocet.shares++; throw new Error('not found'); },
  findRecordsByFilter: (c, f, s, l, o, p) => {
    if (c === 'map_shares') { if (!/^email =/.test(f)) pocet.shares++; return []; }
    if (c === 'goalmaps') return mapy.filter((m) => m.archived === !!p.ar).map(rec);
    return [];
  },
};
const auth = { id: ME, email: () => 'me@example.com', getString: () => '' };
const nuluj = () => { pocet.nodes = 0; pocet.byId = 0; pocet.shares = 0; };

const SPOL = require('../server/pb_hooks/chat-spolecne.js');
const { praceClovekaText } = require('../server/pb_hooks/chat-tym.js');

console.log('== map list and title lookup do not parse nodes ==');
nuluj();
const seznam = SPOL.mapyUzivatele(app, auth, false);
expect(seznam.length === N && seznam[0].title && seznam[0].access === 'owner', `mapyUzivatele lists ${N} maps with title and access`);
expect(pocet.nodes === 0, `mapyUzivatele parses no nodes (${pocet.nodes})`);
nuluj();
const id = SPOL.mapaId(app, auth, 'Projekt 4');
expect(id === 'm4', `mapaId by title finds the map (${id})`);
expect(pocet.nodes === 0, `mapaId by title parses no nodes (${pocet.nodes})`);

console.log('== a colleague\'s work reads every map once ==');
nuluj();
const text = praceClovekaText(app, auth, { email: 'jana@example.com', name: 'Jana' }, '2026-12-12');
expect(pocet.byId === 0, `praceClovekaText loads no map a second time (${pocet.byId} × findRecordById)`);
expect(pocet.nodes === N, `praceClovekaText parses each map's nodes once (${pocet.nodes} for ${N} maps)`);
const ocekavany = `Open work of Jana <jana@example.com> in the projects the user can see (${N}, overdue ${N}):\n`
  + mapy.map((m, i) => `• Krok Jany ${i} (map: Projekt ${i}, deadline 2026-12-01 OVERDUE`).join('|');
expect(text.startsWith(ocekavany.split('\n')[0]) && mapy.every((m, i) => text.includes(`• Krok Jany ${i} (map: Projekt ${i}, deadline 2026-12-01 OVERDUE`)) && !/Hotovo/.test(text),
  'praceClovekaText text unchanged: header, one overdue line per map, done steps left out');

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
