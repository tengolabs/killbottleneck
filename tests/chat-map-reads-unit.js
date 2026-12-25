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

// The same chain as an MCP answer (renderMap with { fold: true }): a long project is folded to its top levels.
// The fold is found from ONE walk. Drawing the project again for every level it could be folded to (the first
// version of the folding, 23 Dec 2026) repeated the cost above for each of the 998 levels.
// The in-app assistant calls renderMap without options and must keep getting the plain outline: it has no node_id
// to open a folded branch or to read a cut description with.
console.log('== the same chain folded for an MCP answer ==');
{
  const { renderMap } = require('../server/pb_hooks/mcp-tools.js');
  const TITLE = 'Krok s názvem '.repeat(36).slice(0, 480);
  const LONG = 'Dlouhý popis kroku. '.repeat(30).trim(); // 599 characters
  let tree = null;
  for (let i = 998; i >= 0; i--) tree = { id: i ? `c${i}` : 'root', type: i ? 'goal' : 'apex', title: i ? `${i} ${TITLE}` : 'Cíl', status: i > 990 ? 'done' : 'todo', description: i === 5 ? LONG : '', children: tree ? [tree] : [] };
  const m = { id: 'm', title: 'Hluboký', updated: '', tree: [tree] };
  const counted = (fn) => {
    let joined = 0;
    const join = Array.prototype.join;
    Array.prototype.join = function (...a) { const r = join.apply(this, a); joined += r.length; return r; };
    try { const text = fn(); return { text, joined }; } finally { Array.prototype.join = join; }
  };
  const bodyOf = (t) => t.slice(t.indexOf('[ ] Cíl (id: root'));
  const plain = counted(() => renderMap(m));
  const folded = counted(() => renderMap(m, { fold: true }));
  const branch = counted(() => renderMap(m, { fold: true, full: true }));

  const plainRows = bodyOf(plain.text).split('\n').filter((x) => /\[[ ✓]\] /.test(x));
  expect(plainRows.length === 999 && !/more inside|\[Long |more characters/.test(plain.text) && plain.text.includes(`↳ ${LONG.slice(0, 160)}\n`),
    'without options nothing is folded and a long description is the plain cut at 160 characters (the in-app assistant)');

  const said = folded.text.match(/\[Long project: (\d+) tasks, folded to the top (\d+) level\(s\) to fit one answer\./) || [];
  const levels = Number(said[2]);
  const body = bodyOf(folded.text);
  const lines = body.split('\n');
  const foldLine = (n) => `${' '.repeat(40)}    … ${999 - n} more inside (8 done), not shown`;
  expect(Number(said[1]) === 998 && levels > 20 && levels < 998 && body.length <= 40000 && lines.filter((x) => x.includes('[ ] ')).length === levels,
    `as an MCP answer the chain is folded to what fits: ${levels} of 999 levels, ${body.length} characters`);
  expect(lines[lines.length - 1] === foldLine(levels) && lines[lines.length - 2] === plainRows[levels - 1],
    `the last shown step carries the count of what is folded under it (${lines[lines.length - 1].trim()})`);
  const oneMore = body.length - foldLine(levels).length + plainRows[levels].length + 1 + foldLine(levels + 1).length;
  expect(oneMore > 40000, `it is the deepest fold that fits: one more level would take ${oneMore} characters`);
  expect(folded.text.includes(`↳ ${LONG.slice(0, 160)}… (+${LONG.length - 160} more characters — get_map with node_id reads it all)`),
    'an MCP answer says how to read the rest of a cut description');
  expect(folded.joined < 8 * plain.text.length, `the fold comes from one walk over the project (${folded.joined} joined for ${plain.text.length} characters of outline)`);
  expect(/\[Long branch: 998 tasks, folded to the top \d+ level\(s\)/.test(branch.text) && bodyOf(branch.text).length <= 40000 && branch.joined < 16 * plain.text.length,
    `a branch opened whole folds the same way, from two walks at most (${branch.joined} joined)`);
}

// The task that was ASKED FOR always comes with its whole description. When its branch did not fit, the description
// was cut again with "get_map with node_id reads it all" — the very call the agent had just made, so it went round
// in a circle (review of 25 Dec 2026). Only the tasks under it are cut.
console.log('== a branch too long to read whole: the task asked for keeps its full description ==');
{
  const { renderMap } = require('../server/pb_hooks/mcp-tools.js');
  const WHOLE = 'Celý popis zadání, řádek po řádku. '.repeat(143).trim(); // ~5000 characters
  const SUB = 'Popis podúkolu. '.repeat(40).trim(); // 639 characters
  const kids = [];
  for (let i = 1; i <= 300; i++) kids.push({ id: `k${i}`, type: 'goal', title: `Podúkol ${i}`, status: 'todo', description: SUB, children: [] });
  // 100 subtasks: whole they take 70 000 characters, with their descriptions cut they fit
  const node = { id: 'big', type: 'goal', title: 'Velký úkol', status: 'todo', description: WHOLE, children: kids.slice(0, 100) };
  const text = renderMap({ id: 'm', title: 'Projekt', updated: '', tree: [node] }, { fold: true, full: true });
  const rootLines = text.slice(text.indexOf('[ ] Velký úkol (id: big)')).split('\n').slice(0, 2).join('\n');
  expect(WHOLE.length > 4900 && rootLines.includes(`↳ ${WHOLE}`) && !/more characters/.test(rootLines),
    `the task asked for comes with all ${WHOLE.length} characters of its description, no "read it with node_id" on itself`);
  expect(text.includes(`↳ ${SUB.slice(0, 160)}… (+${SUB.length - 160} more characters — get_map with node_id reads it all)`) && /\[Long branch: 101 tasks\. Descriptions/.test(text),
    'the tasks under it are cut and say how to read the rest');
  expect(text.length <= 40000 + 600, `the answer still fits (${text.length} characters)`);
  // the goal of a project is asked for the same way; with 300 subtasks even the cut ones do not fit and the list ends early
  const apex = { id: 'root', type: 'apex', title: 'Cíl', status: 'todo', description: WHOLE, children: kids };
  const whole = renderMap({ id: 'm', title: 'Projekt', updated: '', tree: [apex] }, { fold: true });
  const asked = renderMap({ id: 'm', title: 'Projekt', updated: '', tree: [apex] }, { fold: true, full: true });
  expect(/more characters — get_map with node_id reads it all/.test(whole.split('\n').find((l) => l.includes('↳ Celý popis')) || '')
    && asked.includes(`↳ ${WHOLE}`) && /Only the first \d+ of \d+ lines fit one answer/.test(asked) && asked.length <= 40000 + 600,
    `the whole project cuts the goal's description and get_map with the goal's node_id reads all of it (${asked.length} characters)`);
}

console.log(`\n${fail ? '🔴' : '🟢'} CHAT-MAP-READS-UNIT PASS ${ok} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
