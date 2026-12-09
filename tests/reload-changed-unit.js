// A repeated load of the projects downloads in full only what changed (frontend/src/lib/reloadChanged.js).
// The pure core: what to download, what to drop, the resulting order, the versions to remember —
// and the downloading itself against a forged entity. Without Docker.
// Run: node product/tests/reload-changed-unit.js
// (KB_TEST_PRODUCT_DIR=<another checkout of product/> measures that tree instead — the mutation proof.)
const path = require('path');
const { pathToFileURL } = require('url');
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));
const ROOT = process.env.KB_TEST_PRODUCT_DIR || path.join(__dirname, '..');
const KEYS = ['title', 'shared_with', 'color', 'archived'];
// a cheap record as the adapter makes it: the listing's fields + DEFAULTS for the rest
const cheap = (id, v, extra = {}) => ({ id, updated_date: v, title: `T-${id}`, shared_with: [], color: '', archived: false, nodes: [], edges: [], description: undefined, ...extra });
const full = (id, v, extra = {}) => ({ ...cheap(id, v), nodes: [{ id: `${id}-n1`, data: { title: `step of ${id}`, status: 'todo' } }], edges: [{ id: `${id}-e` }], description: `about ${id}`, ...extra });
const ids = (list) => list.map((m) => m.id).join(',');

(async () => {
  const R = await import(pathToFileURL(path.join(ROOT, 'frontend/src/lib/reloadChanged.js')).href);
  const { heldOf, changedIds, readAllInstead, assembleReload, heldAfter, overCurrent, idBatches, idFilter, fetchByIds, ID_BATCH, MAX_BATCHES } = R;

  console.log('== what to download ==');
  const shown = [full('a', 'v1'), full('b', 'v1'), full('c', 'v1'), full('d', 'v1')];
  const held = heldOf(shown);
  expect(changedIds(shown.map((m) => cheap(m.id, 'v1')), held, shown).length === 0, 'nothing changed → nothing is downloaded');
  let meta = [cheap('c', 'v2'), cheap('a', 'v1'), cheap('b', 'v1'), cheap('d', 'v1')];
  expect(ids(changedIds(meta, held, shown).map((id) => ({ id }))) === 'c', 'one project with another version → that one only');
  meta = [cheap('n', 'v1'), cheap('a', 'v1'), cheap('b', 'v1')];
  expect(changedIds(meta, held, shown).join() === 'n', 'a new project is downloaded; the ones that left the listing are not asked for');
  expect(changedIds([cheap('a', 'v1'), cheap('b', 'v1')], held, [shown[0]]).join() === 'b', 'a project the screen lost is downloaded again although its version is the held one');
  expect(changedIds([cheap('a', 'v0')], held, shown).join() === 'a', 'an OLDER version in the listing counts as a change too (the comparison is equality)');
  expect(changedIds([cheap('a', 'v1'), cheap('b', 'v1')], new Map(), shown).join() === 'a,b', 'nothing held → everything');
  expect(changedIds([], held, shown).length === 0 && changedIds(null, held, null).length === 0, 'an empty listing asks for nothing');

  console.log('== the resulting list ==');
  meta = [cheap('c', 'v2', { title: 'C renamed' }), cheap('n', 'v1'), cheap('b', 'v1', { shared_with: ['x@y.cz'], title: 'B from the listing' }), cheap('a', 'v1')];
  let wanted = changedIds(meta, held, shown);
  expect(wanted.join() === 'c,n', `the changed and the new one are wanted (${wanted.join()})`);
  const fetched = [full('n', 'v1'), full('c', 'v3', { title: 'C renamed', nodes: [{ id: 'c-new', data: { title: 'new step' } }] })];
  let out = assembleReload(meta, shown, wanted, fetched, KEYS);
  expect(ids(out) === 'c,n,b,a', `the order is the listing's and the project that left it (d) is dropped (${ids(out)})`);
  expect(out[0].nodes[0].id === 'c-new' && out[0].updated_date === 'v3', 'the changed project is the downloaded record (even when newer than the listing said)');
  expect(out[1].nodes.length === 1 && out[1].description === 'about n', 'the new project is the downloaded record');
  const b = out[2];
  expect(b.nodes.length === 1 && b.nodes[0].id === 'b-n1' && b.edges.length === 1 && b.description === 'about b', 'an unchanged project keeps its steps, edges and description (the defaults of the cheap record do not overwrite them)');
  expect(b.title === 'B from the listing' && b.shared_with.join() === 'x@y.cz', 'an unchanged project takes the listing\'s own fields (a share written without moving the version)');
  expect(out[3].nodes === shown[0].nodes, 'the steps of an unchanged project are the very same array (nothing is copied)');
  expect(shown[1].title === 'T-b' && shown[1].shared_with.length === 0, 'the held list itself is not modified');
  // a row action put a step into the screen's list meanwhile — the list given to assemble is the CURRENT one
  const acted = shown.map((m) => (m.id === 'a' ? { ...m, nodes: [{ id: 'a-n1', data: { title: 'step of a', status: 'done' } }] } : m));
  out = assembleReload(meta, acted, wanted, fetched, KEYS);
  expect(out[3].nodes[0].data.status === 'done', 'a step put in by a row action meanwhile stays in an unchanged project');
  out = assembleReload(meta, shown, wanted, [full('n', 'v1')], KEYS);
  expect(ids(out) === 'n,b,a', `a wanted project that did not arrive (deleted between the two requests) is left out, not shown stale (${ids(out)})`);
  out = assembleReload([cheap('a', 'v1'), cheap('b', 'v1')], [shown[0]], [], [], KEYS);
  expect(ids(out) === 'a', 'a project neither wanted nor on the screen is not invented from the cheap record');
  expect(assembleReload([], shown, [], [], KEYS).length === 0, 'an empty listing → an empty list');

  console.log('== the same objects where nothing differs ==');
  const sameMeta = shown.map((m) => cheap(m.id, 'v1'));
  expect(assembleReload(sameMeta, shown, [], [], KEYS) === shown, 'nothing changed at all → the very list the screen holds (nothing to redraw)');
  expect(assembleReload(sameMeta.map((m) => ({ ...m, shared_with: [] })), shown, [], [], KEYS) === shown, 'an equal array in a fresh object of the listing is not a difference');
  out = assembleReload([sameMeta[1], sameMeta[0], sameMeta[2], sameMeta[3]], shown, [], [], KEYS);
  expect(out !== shown && out[0] === shown[1] && out[1] === shown[0], 'another order → a new list of the same objects');
  out = assembleReload(sameMeta.map((m) => (m.id === 'b' ? { ...m, color: '#f00' } : m)), shown, [], [], KEYS);
  expect(out !== shown && out[1] !== shown[1] && out[1].color === '#f00' && out[0] === shown[0] && out[2] === shown[2] && out[3] === shown[3], 'one field of one project differs → that project is a new object, the others are the same ones');
  out = assembleReload(sameMeta.slice(0, 3), shown, [], [], KEYS);
  expect(out !== shown && out.length === 3 && out.every((m, i) => m === shown[i]), 'a project left the listing → a shorter list of the same objects');

  console.log('== what a load remembers ==');
  let list = assembleReload(meta, shown, wanted, fetched, KEYS);
  let next = heldAfter(list, held, fetched);
  expect([...next.keys()].sort().join() === 'a,b,c,n' && next.get('c').v === 'v3' && next.get('n').v === 'v1' && next.get('a').v === 'v1', 'the downloaded ones with their OWN version, the kept ones as they were, the dropped one forgotten');
  expect(list.every((m) => next.get(m.id).rec === m), 'and for each the very object the load puts on the screen (the overlaid one included)');
  const partial = assembleReload(meta, shown, wanted, [full('n', 'v1')], KEYS);
  expect(!heldAfter(partial, held, [full('n', 'v1')]).has('c'), 'a wanted project that did not arrive is forgotten — the next load asks for it again');
  // the round trip: after the load nothing is wanted while the listing says the same
  const meta2 = [cheap('c', 'v3', { title: 'C renamed' }), cheap('n', 'v1'), cheap('b', 'v1', { shared_with: ['x@y.cz'], title: 'B from the listing' }), cheap('a', 'v1')];
  expect(changedIds(meta2, next, list).length === 0, 'the next load with the same listing downloads nothing');
  expect(assembleReload(meta2, list, [], [], KEYS) === list, 'and gives the screen its own list back');
  expect(changedIds([cheap('c', 'v2')], next, list).join() === 'c', 'a listing that differs from the held version asks again');

  console.log('== a local write that came AFTER the load (the lost self-repair) ==');
  // The load downloaded project c in v3 and remembered it. Only then the answer of my OLDER action
  // arrives (a step added, removed, the old path of a row action) and writes content of v2 into
  // the screen's list. The listing and the remembered version both say v3 — without the identity
  // of the object the project would never be downloaded again.
  const stale = list.map((m) => (m.id === 'c' ? { ...m, nodes: [{ id: 'c-old', data: { title: 'content of v2' } }] } : m));
  expect(changedIds(meta2, next, stale).join() === 'c', 'the project written into locally is wanted although its version is the remembered one');
  const repaired = full('c', 'v3', { title: 'C renamed', nodes: [{ id: 'c-new', data: { title: 'new step' } }] });
  out = assembleReload(meta2, stale, ['c'], [repaired], KEYS);
  expect(out[0] === repaired && out[0].nodes[0].id === 'c-new', 'and the downloaded record replaces the stale content');
  next = heldAfter(out, next, [repaired]);
  expect(changedIds(meta2, next, out).length === 0, 'after which nothing is wanted again');
  // every kind of local write makes a new object: one step merged, the share lists, the title
  for (const [what, write] of [['a merged step', (m) => ({ ...m, nodes: m.nodes.slice() })], ['a share added', (m) => ({ ...m, shared_with: m.shared_with.concat('z@y.cz') })], ['the same content in a new object', (m) => ({ ...m })]]) {
    const cur = out.map((m) => (m.id === 'b' ? write(m) : m));
    expect(changedIds(meta2, next, cur).join() === 'b', `${what} → that project is wanted`);
  }
  // the write lands BETWEEN the decision and the assembly (the screen moved on from `base`)
  const base = out;
  const wantedNow = changedIds(meta2, next, base);
  const planned = assembleReload(meta2, base, wantedNow, [], KEYS);
  expect(wantedNow.length === 0 && planned === base && overCurrent(planned, base, base, wantedNow) === base, 'nothing happened meanwhile → the screen keeps its list');
  const moved = base.map((m) => (m.id === 'a' ? { ...m, nodes: [{ id: 'a-late', data: {} }] } : m));
  let onScreen = overCurrent(planned, base, moved, wantedNow);
  expect(onScreen === moved && onScreen[3].nodes[0].id === 'a-late', 'a write into a kept project meanwhile stays on the screen');
  expect(changedIds(meta2, heldAfter(planned, next, []), onScreen).join() === 'a', 'and the next load downloads that project (the remembered object is not the one on the screen)');
  // … and when that project was being downloaded, the download wins
  const meta3 = meta2.map((m) => (m.id === 'a' ? cheap('a', 'v2') : m));
  const a2 = full('a', 'v2');
  const planned3 = assembleReload(meta3, base, ['a'], [a2], KEYS);
  onScreen = overCurrent(planned3, base, moved, ['a']);
  expect(onScreen[3] === a2, 'a write into a project that is just being downloaded is replaced by the download');
  expect(changedIds(meta3, heldAfter(planned3, next, [a2]), onScreen).length === 0, 'and nothing is wanted afterwards');
  // an overlaid project and a write elsewhere at once
  const meta4 = meta2.map((m) => (m.id === 'n' ? { ...m, color: '#0f0' } : m));
  const planned4 = assembleReload(meta4, base, [], [], KEYS);
  onScreen = overCurrent(planned4, base, moved, []);
  expect(onScreen[1] === planned4[1] && onScreen[1].color === '#0f0' && onScreen[3] === moved[3] && onScreen[0] === base[0], 'the listing\'s new field goes to its project, the write stays in the other, the rest are the same objects');

  console.log('== many changed → one listing of everything ==');
  expect(MAX_BATCHES === 3, 'three requests by id at most');
  expect(readAllInstead(0, 0) === false && readAllInstead(0, 50) === false, 'nothing wanted → never');
  expect(readAllInstead(1, 8) === false && readAllInstead(4, 8) === false && readAllInstead(5, 8) === true, 'of 8 projects: 1 and 4 by id, 5 (more than half) with one listing');
  expect(readAllInstead(1, 1) === true && readAllInstead(1, 2) === false, 'the only project of an account → the listing (the same bytes, one request)');
  expect(readAllInstead(90, 1000) === false && readAllInstead(91, 1000) === true, 'of 1000 projects: 90 (three requests) by id, 91 with one listing');
  expect(readAllInstead(10, 100, 3) === true && readAllInstead(9, 100, 3) === false, 'the limit follows the size of a batch');

  console.log('== batches and the filter ==');
  const many = Array.from({ length: 65 }, (_, i) => `id${String(i).padStart(13, '0')}`);
  const batches = idBatches(many);
  expect(ID_BATCH === 30 && batches.length === 3 && batches[0].length === 30 && batches[2].length === 5 && batches.flat().join() === many.join(), '65 ids → 30 + 30 + 5, nothing lost, the order kept');
  expect(idBatches([]).length === 0, 'no ids → no batch');
  expect(idFilter(['abc', 'def']) === 'id="abc"||id="def"', `the filter of two ids (${idFilter(['abc', 'def'])})`);
  expect(idFilter(['a"b\\c']) === 'id="a\\"b\\\\c"', 'a quote and a backslash in an id are escaped');
  const longest = encodeURIComponent(idFilter(batches[0])).length;
  expect(longest < 1500, `a full batch of 15-character ids is ${longest} characters of URL (limit 1500)`);

  console.log('== downloading by id ==');
  const store = many.map((id) => full(id, 'v1'));
  const calls = [];
  const entity = {
    listPage: async (sort, page, perPage, opts) => {
      calls.push({ sort, page, perPage, filter: opts.rawFilter, fields: opts.fields });
      const want = new Set([...opts.rawFilter.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
      const items = store.filter((m) => want.has(m.id));
      return { items, page, perPage, totalItems: items.length, totalPages: 1 };
    },
  };
  let got = await fetchByIds(entity, many, '-updated_date,id');
  expect(got.length === 65 && new Set(got.map((m) => m.id)).size === 65, `65 ids → 65 records (${got.length})`);
  expect(calls.length === 3 && calls.every((c) => c.page === 1 && c.perPage === 30 && c.sort === '-updated_date,id' && c.fields === undefined), `in three requests of one page each, full records (${calls.length})`);
  calls.length = 0;
  got = await fetchByIds(entity, [], '-updated_date,id');
  expect(got.length === 0 && calls.length === 0, 'no ids → no request at all');
  got = await fetchByIds(entity, [many[3], 'gone-meanwhile'], '-updated_date,id');
  expect(got.length === 1 && got[0].id === many[3], 'an id the server does not return is simply missing');
  let thrown = null;
  try { await fetchByIds({ listPage: async () => { throw new Error('503'); } }, ['a'], 'id'); } catch (e) { thrown = e; }
  expect(thrown && thrown.message === '503', 'a failed request reaches the caller');

  console.log('== the screen dropped or put in a project while the load ran ==');
  {
    const b0 = [full('a', 'v1'), full('b', 'v1'), full('c', 'v1'), full('d', 'v1')];
    const fresh = full('c', 'v2');
    const lst = [b0[0], b0[1], fresh, b0[3]]; // what the load assembled from b0 (c was asked for)
    const dropped = b0.filter((m) => m.id !== 'b');
    expect(ids(overCurrent(lst, b0, dropped, ['c'])) === 'a,c,d', 'a project deleted on the screen meanwhile stays deleted');
    expect(ids(overCurrent(lst, b0, b0.filter((m) => m.id !== 'c'), ['c'])) === 'a,b,d', 'even the one that was just downloaded');
    const undone = full('z', 'v1');
    const withUndo = [undone, ...b0];
    const o2 = overCurrent(lst, b0, withUndo, ['c']);
    expect(ids(o2) === 'z,a,b,c,d' && o2[0] === undone && o2[3] === fresh, `a project put in on the screen meanwhile stays, in front (${ids(o2)})`);
    expect(overCurrent([...lst, undone], b0, withUndo, ['c']).filter((m) => m.id === 'z').length === 1, 'one the listing holds already is not doubled');
    expect(overCurrent(lst, b0, b0, ['c']) === lst, 'an untouched screen gets the assembled list itself');
  }

  calls.length = 0;
  await fetchByIds(entity, ['abc'], 'id', 30, 'archived != true');
  expect(calls[0].filter === '(id="abc") && (archived != true)', `the listing's own filter rides along (${calls[0].filter})`);

  console.log('== one repeated load of a screen (Home, the Archive, My map) ==');
  // a store of full records; a listing with `fields` returns them cheap, an id filter picks
  const db = new Map(['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => [id, full(id, 'v1', { rank: i })]));
  const seen = [];
  const maps = {
    listPage: async (sort, page, perPage, opts) => {
      seen.push({ fields: opts.fields, filter: opts.rawFilter || '' });
      let items = [...db.values()].sort((x, y) => x.rank - y.rank);
      if (/archived != true/.test(opts.rawFilter || '')) items = items.filter((m) => !m.archived);
      const idsIn = [...(opts.rawFilter || '').matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
      if (idsIn.length) items = items.filter((m) => idsIn.includes(m.id));
      if (opts.fields) items = items.map((m) => cheap(m.id, m.updated_date, { title: m.title, shared_with: m.shared_with, color: m.color, archived: m.archived }));
      return { items, page, perPage, totalItems: items.length, totalPages: 1 };
    },
  };
  const { loadChangedOnly, MAP_META_FIELDS, MAP_META_KEYS } = R;
  const LIVE = 'archived != true';
  const first = [...db.values()];
  expect(await loadChangedOnly(maps, new Map(), [], { sort: 'id', rawFilter: LIVE }) === null && seen.length === 0, 'nothing remembered → null without a request (the caller reads everything)');
  let heldNow = heldOf(first);
  let r = await loadChangedOnly(maps, heldNow, first, { sort: 'id', rawFilter: LIVE });
  expect(r && r.list === first, 'nothing changed → the very list the screen holds');
  expect(seen.length === 1 && seen[0].fields === MAP_META_FIELDS && seen[0].filter === LIVE, `with one cheap request under the listing's filter (${seen.length})`);
  expect(MAP_META_KEYS.includes('shared_with') && MAP_META_FIELDS.split(',').includes('updated'), 'the cheap listing carries the version and the share columns');
  seen.length = 0;
  db.set('c', full('c', 'v2', { rank: 2, title: 'C renamed' }));
  r = await loadChangedOnly(maps, heldNow, first, { sort: 'id', rawFilter: LIVE });
  expect(r && ids(r.list) === 'a,b,c,d,e,f' && r.list[2].title === 'C renamed' && r.list[2].nodes.length === 1, 'one project changed → it arrives whole, in its place');
  expect(r.list[0] === first[0] && r.list[5] === first[5], 'the others are the same objects');
  expect(seen.length === 2 && seen[1].fields === undefined && seen[1].filter === '(id="c") && (archived != true)', `the second request asks for that one project only (${seen[1] && seen[1].filter})`);
  expect(r.held.get('c').v === 'v2' && r.held.get('c').rec === r.list[2] && r.held.get('a').rec === first[0], 'what to remember: the new version of the changed one, the rest as before');
  const afterC = r.list; heldNow = r.held;
  db.set('e', { ...db.get('e'), archived: true, updated_date: 'v2' });
  r = await loadChangedOnly(maps, heldNow, afterC, { sort: 'id', rawFilter: LIVE });
  expect(r && ids(r.list) === 'a,b,c,d,f', 'a project that left the listing (archived) leaves the screen');
  const local = afterC.map((m) => (m.id === 'b' ? { ...m, title: 'written locally' } : m));
  r = await loadChangedOnly(maps, heldNow, afterC, { sort: 'id', rawFilter: LIVE });
  expect(r.over(local).find((m) => m.id === 'b').title === 'written locally', 'a write that came while the load ran stays on the screen');
  for (const id of ['a', 'b', 'd', 'f']) db.set(id, { ...db.get(id), updated_date: 'v9' });
  r = await loadChangedOnly(maps, heldNow, afterC, { sort: 'id', rawFilter: LIVE });
  expect(r === null, 'more than half changed → null (one plain listing is cheaper)');

  console.log(`${fail ? '🔴' : '🟢'} RELOAD-CHANGED-UNIT PASS ${pass} / FAIL ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
