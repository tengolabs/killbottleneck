// Undo of "Repair" on an already damaged map is stored too: the server remembers the lines a person's save took out of the stored damage and lets that person put exactly those lines back, adding no other damage per kind and node, no NEW line that damages the map, no damage per step the map did not have before the detaching save, and no line another person remembers (finding A31)
//
// Richard's decision "4A" of 22 Dec 2026. Before the fix (v1.18.7 and older) Undo drew the lines again, but its
// save was refused with 400 (err.invalidMapData, "… má více rodičů — mapa je strom"): the 13 Aug 2026 rule
// ("the server refuses only NEW damage") compared with the stored map, repaired by then, so the canvas showed the
// damaged map and the database kept the repaired one until a reload. Everything else about that rule stays: other
// damage is refused, a map that is not damaged behaves as before. The rule counts damage per node and kind (a
// second parent, a loop), not per line, so the order of the lines does not decide: a save may hold no more damage of
// a kind at a node than the stored map plus the lines put back carried when they were detached. A line whose step was
// deleted meanwhile does not come back, and a line that has been back in the stored map since it was detached is
// forgotten. Round 4: a save that holds less of a damage key than the stored map is remembered with every line of that
// damage FAMILY it took out (for a second parent of X every line into X, for a loop through X every line on it) and
// with its UNITS (how much less of the key it holds: two parent lines of a node are one second parent); a save may put
// back no more of a key than those units.
// Round 5 (on v1.18.4): no NEW line may damage a save that puts lines back, whichever line the walk flags: every line
// of the save that lies on a loop or is one of two or more parent lines of a step (whatever the order of the lines)
// must be a stored line, a remembered line put back, or a line the family of a line put back kept when it was
// detached (the editor's Undo in U3 still holds A → C after a colleague removed it, and reaches the conflict check as
// in round 4). Every damaging line a save removes is remembered, in a family or without one. The checks round 4 fails
// are marked "[round 5: stored in round 4]", "[round 5: allowed in round 4]" or "[round 5: new in the memory]" (they
// fail with round 4's server code and pass with round 5's).
// Round 6: every detaching save keeps, with its records, the damage per step of the map it was saved over (a snapshot:
// the steps with two or more parent lines and how many, the loops, the lines to a step itself; whatever the order of
// the lines). A save that puts lines back may hold no damage per step that the snapshot of the person's EARLIEST
// detaching save among the lines put back did not hold (N1: the walk names a line into a step that has a parent before
// it looks for a loop, so a line put back could close a NEW loop with a line stored after the Repair, A1/A1c/A1e/A1d,
// and a kept line could come back next to a loop or a second parent the map never had, K5o/K5c/K5f), and no line that
// another person remembers (N2: A3-last). The checks round 5 fails are marked "[round 6: stored in round 5]", "[round 6:
// allowed in round 5]" or "[round 6: new in the memory]"; the editor's silent merge of 3e (A1e) is refused now as
// kb-app refuses it (400 and "not saved"), and so is its twin with the owner's second device (A1d).
// The limits of the memory (v1.18.8): each of them only makes it remember less, so an Undo it would have allowed is
// refused with today's answer and the map is never damaged. The key of a line is JSON text of its id, source and
// target (QUAL-2: an id with U+0001 cannot make another line's key); a line with an id, source or target longer than
// 200 characters is not remembered (SEC-1: an id of megabytes is never copied into every family of a save); per map at
// most 524288 characters, and over that or the 2000 records the saving person's own oldest records go first, never
// another person's (SEC-4: a colleague's flood cannot push the owner's record out); all maps at most 8388608
// characters and 1024 maps (the least recently written go first) and expired entries go; the store's lock is held
// only to swap in a value computed outside it (SEC-2). The checks that the code without these limits fails are marked
// "[round 7: …]".
// The bounds of one save, other people's snapshots and the rows of the index: a save that would make more than 2000
// records or 20000 kept lines of its families is remembered as nothing. Both are counted before anything is built, so
// a legacy map with many loop keys in one loop (each step a line to itself, one loop through all) costs no more than
// the walk of the tree rule. What was remembered about the lines such a save detached goes, the saving person's other
// records of the map go too and the marker of records gone for room is set; for 24 h after it the entry counts as full
// and every detaching save is remembered as nothing (it would otherwise make room from its person's records). The
// 262144 characters of snapshots are kept when a save is written: the saving person's own records make room (the
// oldest first, a snapshot with the last record of its save), another person's snapshot never goes, and a save whose
// snapshot does not fit next to the others is remembered as nothing. After the index is written, its rows are checked
// against the entries they name, so no row names a map without an entry or counts fewer characters than its entry,
// also when another request writes or removes an entry meanwhile. The checks that the code without these bounds fails
// are marked "[round 8: …]".
// The stored lines are looked at only where they can name damage, so the memory adds no walk of the tree rule to the
// save of a sound map or of a map over the limits of a map (1000 steps, 2000 lines: validateMapData; a template run can
// store a bigger map): a stored map over the limits is read no further than the lengths of its lists and its save is
// remembered as nothing; a stored map with no damage by kinds is not walked, and where the step limit of the walk could
// flag a line it removed (a chain through steps that are not cards), its save is remembered as nothing too; a damaged
// map whose save removes no line that damages it is not walked either. A damaged map within the limits is remembered
// exactly as before. The checks that the code without this fails are marked "[round 9: …]".
//
// A map from before the tree check cannot be made through the API any more, so the damage is written straight
// into the database (sqlite3 in the container, past the hooks). Parts:
//  1) the rules of the memory on the helper functions themselves (taken out of helpers.js; a fake store and clock):
//     what counts as a detached line and its damage, exact match, one person, the damage a line put back carries,
//     the order of the lines (every order of a damaged map; a node with both kinds), the budget of the stored map,
//     a line whose step is gone, round 4 (the damage families and their units, what is remembered and the restore in
//     every order of the lines, M3/M4, the units case, the units when lines are forgotten), round 5 (the kinds of a
//     line against a definition of their own, the kept lines of a family, a damaging line in no family, U3 in every
//     order of the lines, NEW damaging lines next to lines put back: U1s, U5c, S4b, U7 and its mirror, R9; the
//     Delete key on a step and Ctrl+Z in every order), round 6 (the damage per step against a definition of its own,
//     the snapshots in the memory and their cap, K5o, K5c, K5f, A1, A1c, A3-last refused in every order of their lines,
//     A6-last allowed and reached by two allowed saves, the count of parent lines, the earliest snapshot: M5, M5r),
//     the lifetime, forgetting a line that is back, the caps, round 7 (keys with U+0001, long ids, a kept line and a
//     family named after a long id, an entry from before the JSON keys, the characters per map and the flood of
//     SEC-4, the SEC-1 cycles with a 1 MB id, the cap of all maps and expired entries, no write for a save that
//     brings nothing back, lost races, no JSON and no store call inside a setFunc callback), round 8 (legacy maps with
//     500 and 999 loop keys, the bounds counted before anything is built, a map just under them, what a save over them
//     takes with it and the entry that counts as full, the snapshots of another person and of the saving person, three
//     interleavings of another request with the index), round 9 (the walks counted: a map over the limits, sound maps,
//     a chain through steps that are not cards, a damaged map within the limits);
//  2) REST: the repair save, other damage after it, the same id with other ends, the same line twice, a
//     colleague, a colleague's save in between, forgetting, a map that is not damaged, the damage a line put back
//     carries in a map that changed (a loop where a second parent was detached, damage on a line nobody detached),
//     lines that came back without the memory, the order of the lines (O3, S1 and their twins; S2a/S2b and S4b
//     refused), a line whose step was deleted (X1), round 4 (M3, M4 and their twins; the units; a hand delete of
//     either parent line of C in both orders; the loop line the walk does not flag), round 5 (U1s, U5c, U7 and its
//     mirror, R9, U3's stale Undo answered 409; as in round 4: O2, S3, D1h; the Delete key on a step and Ctrl+Z
//     over REST), round 6 (K5o, K5c, K5f, A1, A1c, A3-last refused word for word with no base_updated and with a
//     fresh one; A6-last stored and its two-save twin; a third parent of C added meanwhile), round 7 (a line with a
//     201-character id not remembered, the line with U+0001 refused, the owner's record kept through the colleague's
//     flood, a colleague's 1 MB ids twenty times and the saves stay fast), round 8 (a legacy map with 500 loop keys:
//     Repair stored fast while the container's memory stays bounded, the Undo refused with today's answer word for
//     word, a later move fast), round 9 (the save that cuts a sound map of 3000 steps down, against a control save
//     whose walk costs nothing), a server restart;
//  3) the editor: Repair → Undo is stored (no 400, no "not saved") → reload; Repair → move → Undo twice;
//     a colleague's save between Repair and Undo; a colleague's change of the lines between Repair and Undo,
//     with the conflict dialog ("keep my changes"), and (round 6) refused with 400 and "not saved" when the colleague
//     or the owner's second device hung B under C and kept A → C (A1e, A1d: the database keeps their lines, the canvas
//     draws the Undo, as kb-app does); a kanban rule (U8g) or the person's
//     own assistant (U7f, a fake model on a second instance) moves the repaired step, its new line at the end,
//     then Undo; the same with B → C as the last line (U10, control); Repair once more from the notice still on
//     screen and Undo again (R8 the rule, R7 the assistant); on v1.18.4: the Delete key on a step whose line damages
//     the map, then Ctrl+Z.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const H = require('./_harness');

const { expect, sleep } = H;

// ---------- the texts of the app (from its catalogs, never typed in here) ----------
const I18N = path.join(__dirname, '..', 'frontend', 'src', 'i18n');
const catalogs = {};
const tr = (lang, key, vars = {}) => {
  if (!catalogs[lang]) catalogs[lang] = JSON.parse(fs.readFileSync(path.join(I18N, lang, 'editor.json'), 'utf8'));
  const v = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), catalogs[lang]);
  if (typeof v !== 'string') throw new Error(`i18n key ${lang}:${key} is missing`);
  return v.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, n) => (n in vars ? String(vars[n]) : all));
};

// ---------- the map of every part: apex → A, apex → B, A → C, F → G; the damage adds B → C and G → F ----------
const card = (id, x, y) => ({ id, type: 'goalNode', position: { x, y }, data: { title: `Card ${id}`, status: 'todo' } });
const NODES = () => [
  { id: 'R', type: 'apexNode', position: { x: 500, y: 0 }, data: { nodeType: 'apex', apexText: 'Goal', title: '', status: 'todo' } },
  card('A', 200, 380), card('B', 800, 380), card('C', 200, 760), card('F', 1300, 380), card('G', 1300, 760),
];
const CLEAN = () => [
  { id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: 'B' },
  { id: 'e3', source: 'A', target: 'C' }, { id: 'e4', source: 'F', target: 'G' },
];
const X1 = () => ({ id: 'x1', source: 'B', target: 'C' }); // C gets a second parent
const X2 = () => ({ id: 'x2', source: 'G', target: 'F' }); // a loop F → G → F
const X3 = () => ({ id: 'x3', source: 'F', target: 'C' }); // another second parent of C (a third parent with x1)
const CB = () => ({ id: 'cb', source: 'C', target: 'B' }); // a colleague hangs B under C
const DAMAGED = () => [...CLEAN(), X1(), X2()];
const L = (id) => [...CLEAN(), X1(), X2(), X3(), CB()].find((e) => e.id === id);
const only = (...ids) => ids.map((id) => ({ ...L(id) }));
const keys = (edges) => (edges || []).map((e) => `${e.id}:${e.source}>${e.target}`).sort().join(', ');
const CLEAN_KEYS = keys(CLEAN());
const DAMAGED_KEYS = keys(DAMAGED());

// ---------- the order of the lines (round 3): a step D, and the damaging line B → C in the MIDDLE of the lines ----------
// The walk of the tree rule flags the LATER of a node's parent lines. A rule or the assistant that moves C appends the
// new parent line at the end, and the editor's Undo puts B → C back at its old place, before that line: the new
// line is then the flagged one. The damage per kind and node is the same (m:C, c:F), only the order differs.
const NODES_D = () => [...NODES(), card('D', 800, 760)];
const ENDS = { e1: ['R', 'A'], e2: ['R', 'B'], e3: ['A', 'C'], e4: ['F', 'G'], e5: ['R', 'D'], x1: ['B', 'C'], x2: ['G', 'F'], x3: ['F', 'C'],
  x4: ['R', 'C'], dc: ['D', 'C'], dg: ['D', 'G'], cb: ['C', 'B'], cb2: ['C', 'B'], cf: ['C', 'F'], fc: ['F', 'C'], 'edge-rule-move-C': ['D', 'C'],
  'edge-asst-C': ['D', 'C'], re: ['R', 'E'], ec: ['E', 'C'],
  // round 5: the round-4 verifier's cases (U5c, U7, D1h, R9, S3), a loop of three steps (F → G → H → F) and A → B (H5)
  rh: ['R', 'H'], xhc: ['H', 'C'], xdc: ['D', 'C'], ch: ['C', 'H'], hc: ['H', 'C'], zhc: ['H', 'C'], zbc: ['B', 'C'], ef: ['E', 'F'],
  dr: ['D', 'R'], fg9: ['F', 'G'], fg2: ['F', 'G'], gh: ['G', 'H'], hf: ['H', 'F'], ab: ['A', 'B'],
  // round 6: the round-5 verifier's K5o / K5c (C → D → A), K5f (F → B, B → A, D → F)
  cd: ['C', 'D'], da: ['D', 'A'], fb: ['F', 'B'], ba: ['B', 'A'], df: ['D', 'F'] };
const lines = (...ids) => ids.map((id) => ({ id, source: ENDS[id][0], target: ENDS[id][1] }));
const CLEAN_D = () => lines('e1', 'e2', 'e3', 'e5', 'e4');
const DAMAGED_MID = () => lines('e1', 'e2', 'e3', 'x1', 'e5', 'e4', 'x2'); // the order of the verifier's probes p9/p10
const DAMAGED_LAST = () => lines('e1', 'e2', 'e3', 'e5', 'e4', 'x2', 'x1'); // B → C is the last line (control)
const order = (edges) => (edges || []).map((e) => e.id).join(',');
const without = (edges, ...ids) => edges.filter((e) => !ids.includes(e.id));
// round 4: a step E for a third parent of C (E → C)
const NODES_E = () => [...NODES_D(), card('E', 1100, 760)];
// round 5: a step H (the round-4 verifier's U5c, U7, D1h and S3 use it)
const NODES_H = () => [...NODES_E(), card('H', 1700, 760)];
// the lines of the editor's Undo of one step (lib/undoStep.js revertStep, its part for the lines): the lines the step
// added go, the lines it removed come back at their old place, on top of the lines as they are now
const undoLines = (before, after, current) => {
  const out = (current || []).filter((e) => !(after.some((a) => a.id === e.id) && !before.some((b) => b.id === e.id))).map((e) => ({ ...e }));
  for (const e of before) {
    if (after.some((x) => x.id === e.id) || out.some((x) => x.id === e.id)) continue;
    const at = Math.min(before.indexOf(e), out.length);
    out.splice(at < 0 ? out.length : at, 0, { ...e });
  }
  return out;
};

// ---------- part 1: the helper functions of the server, taken out of helpers.js ----------
function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('function not found in helpers.js: ' + name);
  let i = src.indexOf('{', start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) { i++; break; } }
  }
  return src.slice(start, i);
}
function extractConst(src, name) {
  const m = src.match(new RegExp('const ' + name + ' = ([^;]+);'));
  if (!m) throw new Error('constant not found in helpers.js: ' + name);
  return m[1];
}

function unitPart() {
  console.log('== 1) the rules of the memory (helpers.js functions, a fake store and clock) ==');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'pb_hooks', 'helpers.js'), 'utf8');
  // the extracted functions call each other by name: each one must be in this scope under its own name
  /* eslint-disable no-eval, no-unused-vars */
  const __hooks = path.join(__dirname, '..', 'server', 'pb_hooks'); // strukturaZhorsena reads its texts from i18n.js there
  const REPAIR_MEMORY_MS = eval(extractConst(src, 'REPAIR_MEMORY_MS'));
  const REPAIR_MEMORY_MAX = eval(extractConst(src, 'REPAIR_MEMORY_MAX'));
  const jsonVal = eval('(' + extractFn(src, 'jsonVal') + ')');
  const jePredekMapy = eval('(' + extractFn(src, 'jePredekMapy') + ')');
  const duvodOdmitnutiMapy = eval('(' + extractFn(src, 'duvodOdmitnutiMapy') + ')');
  const poskozeneHrany = eval('(' + extractFn(src, 'poskozeneHrany') + ')');
  const strukturaZhorsena = eval('(' + extractFn(src, 'strukturaZhorsena') + ')');
  const repairLineKey = eval('(' + extractFn(src, 'repairLineKey') + ')');
  const repairMemoryKey = eval('(' + extractFn(src, 'repairMemoryKey') + ')');
  const repairFamilyKey = eval('(' + extractFn(src, 'repairFamilyKey') + ')');
  const normalizeRepairMemory = eval('(' + extractFn(src, 'normalizeRepairMemory') + ')');
  const readRepairMemory = eval('(' + extractFn(src, 'readRepairMemory') + ')');
  const repairDamageOf = eval('(' + extractFn(src, 'repairDamageOf') + ')');
  const repairLoopComponents = eval('(' + extractFn(src, 'repairLoopComponents') + ')');
  // round 5 (missing in round 4's helpers: the checks that need them fail there)
  const repairDamageKinds = src.includes('function repairDamageKinds(') ? eval('(' + extractFn(src, 'repairDamageKinds') + ')') : null;
  const REPAIR_MEMORY_MAX_KEEP = src.includes('const REPAIR_MEMORY_MAX_KEEP = ') ? eval(extractConst(src, 'REPAIR_MEMORY_MAX_KEEP')) : null;
  // round 6 (missing in round 5's helpers: the checks that need them fail there)
  const optional = (name) => (src.includes('function ' + name + '(') ? eval('(' + extractFn(src, name) + ')') : null);
  const REPAIR_MEMORY_MAX_SNAP = src.includes('const REPAIR_MEMORY_MAX_SNAP = ') ? eval(extractConst(src, 'REPAIR_MEMORY_MAX_SNAP')) : null;
  const repairSnapKey = optional('repairSnapKey');
  const repairSnapSize = optional('repairSnapSize');
  const repairNodeDamage = optional('repairNodeDamage');
  const repairDamageCovered = optional('repairDamageCovered');
  // the limits of the memory (code without them lacks these: the checks that need them fail there)
  const constant = (name) => (src.includes('const ' + name + ' = ') ? eval(extractConst(src, name)) : null);
  const REPAIR_MEMORY_MAX_PART = constant('REPAIR_MEMORY_MAX_PART');
  const REPAIR_MEMORY_MAX_BYTES = constant('REPAIR_MEMORY_MAX_BYTES');
  const REPAIR_MEMORY_MAX_TOTAL = constant('REPAIR_MEMORY_MAX_TOTAL');
  const REPAIR_MEMORY_MAX_MAPS = constant('REPAIR_MEMORY_MAX_MAPS');
  const REPAIR_MEMORY_INDEX = constant('REPAIR_MEMORY_INDEX');
  const REPAIR_MEMORY_EMPTY = constant('REPAIR_MEMORY_EMPTY');
  const repairPartTooLong = optional('repairPartTooLong');
  const repairStoreGet = optional('repairStoreGet');
  const repairCas = optional('repairCas');
  const repairMemoryWrite = optional('repairMemoryWrite');
  const repairNoted = optional('repairNoted');
  const repairFit = optional('repairFit');
  const repairNewest = optional('repairNewest');
  const repairForgotten = optional('repairForgotten');
  const repairIndexRows = optional('repairIndexRows');
  const repairIndexOver = optional('repairIndexOver');
  const repairExpiredRow = optional('repairExpiredRow');
  const repairIndexUpdate = optional('repairIndexUpdate');
  const repairIndexCheck = optional('repairIndexCheck'); // the check of the index rows after a write (missing in code without it)
  // the stored lines looked at only where they can name damage (code without it lacks these: the checks that need them fail there)
  const REPAIR_MAP_MAX_STEPS = constant('REPAIR_MAP_MAX_STEPS');
  const REPAIR_MAP_MAX_LINES = constant('REPAIR_MAP_MAX_LINES');
  const repairStepLimitFlags = optional('repairStepLimitFlags');
  const detachedDamageLines = eval('(' + extractFn(src, 'detachedDamageLines') + ')');
  const repairUndoAllowed = eval('(' + extractFn(src, 'repairUndoAllowed') + ')');
  const noteRepairLines = eval('(' + extractFn(src, 'noteRepairLines') + ')');
  const forgetRepairLines = eval('(' + extractFn(src, 'forgetRepairLines') + ')');
  const forgetRepairMap = eval('(' + extractFn(src, 'forgetRepairMap') + ')');
  /* eslint-enable no-eval, no-unused-vars */

  // the PocketBase app store as the hooks use it (get / setFunc / remove), counting what touches it. PocketBase holds
  // the lock of the whole store while a setFunc callback runs (the collection cache lives in it too): the fake counts
  // every JSON.parse / JSON.stringify made inside a callback and every store call made from one (a deadlock there).
  // `race(key)`, when set, runs right before a callback, as another request that wrote between a read and a setFunc;
  // `calls`, when an array, gets { key, json } for every callback
  const makeStore = () => {
    const s = { m: new Map(), touched: 0, writes: 0, inside: false, jsonInside: 0, nested: 0, race: null, calls: null,
      get(k) { s.touched++; if (s.inside) s.nested++; return s.m.has(k) ? s.m.get(k) : null; },
      setFunc(k, fn) {
        s.touched++; s.writes++;
        if (s.inside) s.nested++;
        if (s.race) s.race(k);
        const { parse, stringify } = JSON;
        const json0 = s.jsonInside;
        JSON.parse = (...a) => { s.jsonInside++; return parse(...a); };
        JSON.stringify = (...a) => { s.jsonInside++; return stringify(...a); };
        s.inside = true;
        let v;
        try { v = fn(s.m.has(k) ? s.m.get(k) : null); } finally { s.inside = false; JSON.parse = parse; JSON.stringify = stringify; }
        if (s.calls) s.calls.push({ key: k, json: s.jsonInside - json0 });
        s.m.set(k, v);
        return v;
      },
      remove(k) { s.touched++; s.writes++; if (s.inside) s.nested++; s.m.delete(k); } };
    return s;
  };
  const store = makeStore();
  const app = { store: () => store };
  const rec = (id, edges) => ({ id, getString: (f) => (f === 'edges' ? JSON.stringify(edges) : '') });
  // the store entry of a map: { lines: [{ id, source, target, damage, by, at }], units: [{ damage, by, at, units, keep }],
  // snaps: [{ by, at, n, mp, loops, self }] } (round 5: `keep` = the lines the family kept; a damaging line in no family
  // has damage ""; round 6: one snapshot per detaching save, the damage per step of the map it was saved over)
  const entry = (mapId) => JSON.parse(store.m.get(repairMemoryKey(mapId)) || '{}');
  const memory = (mapId) => entry(mapId).lines || [];
  const units = (mapId) => entry(mapId).units || [];
  const snaps = (mapId) => entry(mapId).snaps || [];
  // the id of a line's key in `keep`: JSON text [id, source, target] (the code before the JSON keys joined them with U+0001; read both)
  const idOfKey = (k) => { try { const a = JSON.parse(k); if (Array.isArray(a)) return a[0]; } catch (e) { /* the old key */ } return String(k).split('\u0001')[0]; };
  const realNow = Date.now;
  let clock = Date.parse('2026-12-22T10:00:00Z');
  Date.now = () => clock;
  try {
    const nodes = NODES();
    // the decision of the update hook (main.pb.js): refused by the 13 Aug rule, and not an Undo the memory allows
    const refused = (userId, mapId, origEdges, edges) => !!strukturaZhorsena(nodes, origEdges, nodes, edges, 'cs')
      && !repairUndoAllowed(app, mapId, userId, nodes, origEdges, nodes, edges);
    // a save of `userId` from `from` to `to`, committed: the REST note, then the model hook (as the server does)
    const saved = (mapId, userId, from, to) => { forgetRepairLines(app, rec(mapId, to)); noteRepairLines(app, rec(mapId, to), rec(mapId, from), userId, nodes, from); };

    // the walk that names the damage of each line is the walk of the tree rule (poskozeneHrany)
    {
      let seed = 20261222;
      const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
      const ids = ['R', 'a', 'b', 'c', 'd', 'e', 'f', 'g'];
      const maps = [[nodes, DAMAGED()], [nodes, CLEAN()], [nodes, [X1(), ...CLEAN(), CB(), X2()]], [nodes, [...CLEAN(), X1(), X3(), CB(), X2(), X2()]]];
      for (let m = 0; m < 400; m++) {
        const n = 1 + rnd(ids.length);
        const ns = ids.slice(0, n).map((id) => ({ id, position: { x: 0, y: 0 } }));
        const es = [];
        for (let k = rnd(14); k > 0; k--) es.push({ id: 'l' + rnd(9), source: rnd(15) ? ids[rnd(n + 1)] || '' : '', target: ids[rnd(n + 1)] || 'zz' });
        maps.push([ns, es]);
      }
      let diff = '';
      for (const [ns, es] of maps) {
        const p = poskozeneHrany(ns, es);
        const d = repairDamageOf(ns, es);
        const same = JSON.stringify(d.map((f) => es[f.index].id)) === JSON.stringify(p.edgeIds)
          && JSON.stringify(d.filter((f) => f.damage.startsWith('m:')).map((f) => f.damage.slice(2))) === JSON.stringify(p.viceRodicu)
          && JSON.stringify(d.filter((f) => f.damage.startsWith('c:')).map((f) => f.damage.slice(2))) === JSON.stringify(p.vCyklu);
        if (!same && !diff) diff = `${JSON.stringify(es)} → ${JSON.stringify(p)} vs ${JSON.stringify(d)}`;
      }
      expect(!diff, `the damage of each line is named by the walk of the tree rule: the same lines, order and kinds as poskozeneHrany on ${maps.length} maps (${diff.slice(0, 200) || 'no difference'})`);
    }

    // what counts as a detached line, and the damage it carried
    const det = detachedDamageLines(nodes, DAMAGED(), CLEAN());
    expect(JSON.stringify(det) === JSON.stringify([{ ...X1(), damage: 'm:C' }, { ...X2(), damage: 'c:F' }]), `a save without the two extra lines detaches exactly x1 (a second parent of C) and x2 (a loop closed at F) (${JSON.stringify(det)})`);
    // round 4 (finding 31b): A → C is the parent line of C the walk does not flag in this order, but taking it out takes
    // the second parent away from C all the same; which of the two lines the walk flags depends on their order only
    const d31b = detachedDamageLines(nodes, DAMAGED(), DAMAGED().filter((e) => e.id !== 'e3'));
    expect(JSON.stringify(d31b) === JSON.stringify([{ id: 'e3', source: 'A', target: 'C', damage: 'm:C' }]) && JSON.stringify(d31b.units) === '{"m:C":1}',
      `removing A → C, the parent line of C the walk does not flag, takes the second parent away from C: remembered as one unit of m:C (round 4; ${JSON.stringify(d31b)} ${JSON.stringify(d31b.units)})`);
    expect(detachedDamageLines(nodes, DAMAGED(), DAMAGED().filter((e) => e.id !== 'e1')).length === 0, 'removing a line of no damage family (R → A) from a damaged map remembers nothing');
    expect(detachedDamageLines(nodes, CLEAN(), CLEAN().slice(0, 3)).length === 0, 'removing a line from a map that is not damaged remembers nothing');
    expect(detachedDamageLines(nodes, DAMAGED(), [...DAMAGED()].reverse()).length === 0, 'the same lines in another order detach nothing');

    // remembered for one person, put back exactly
    saved('m1', 'owner1', DAMAGED(), CLEAN());
    expect(!refused('owner1', 'm1', CLEAN(), DAMAGED()), "the owner's save with both lines back is allowed");
    expect(refused('colleague1', 'm1', CLEAN(), DAMAGED()), "a colleague's save puts back nothing of the owner's lines");
    expect(refused('owner1', 'm2', CLEAN(), DAMAGED()), 'the memory belongs to its map only');
    expect(refused('owner1', 'm1', CLEAN(), [...CLEAN(), { id: 'x1', source: 'A', target: 'C' }]) && refused('owner1', 'm1', CLEAN(), [...CLEAN(), { id: 'x9', source: 'B', target: 'C' }]),
      'the same id with other ends, or the same ends with another id, is not a remembered line');
    expect(refused('owner1', 'm1', CLEAN(), [...CLEAN(), X1(), X1()]), 'a remembered line matches one line of the save: a second copy is judged as new');
    const first = memory('m1')[0] || {};
    expect(Object.keys(first).sort().join(',') === 'at,by,damage,id,source,target' && first.by === 'owner1' && first.damage === 'm:C',
      `the memory holds the line, the damage it carried, the person and the time, nothing else of the map (${JSON.stringify(first)})`);
    // round 6: and one snapshot of the save, the damage per step of the map before it, nothing else of the map
    const snap1 = snaps('m1')[0] || {};
    expect(Object.keys(entry('m1')).sort().join(',') === 'lines,snaps,units' && snaps('m1').length === 1
      && Object.keys(snap1).sort().join(',') === 'at,by,loops,mp,n,self' && snap1.by === 'owner1' && memory('m1').every((x) => x.at === snap1.at)
      && JSON.stringify([snap1.mp, snap1.loops, snap1.self]) === '[[["C",2]],[["F","G"]],[]]' && snap1.n === JSON.stringify([snap1.mp, snap1.loops, snap1.self]).length,
    `[round 6: new in the memory] the records of the save share ONE snapshot: the damage per step of the map before the save (C with 2 parent lines, the loop of F and G, no line to a step itself), its size, the person and the time, nothing else of the map (${JSON.stringify(snaps('m1'))})`);

    // the damage a line put back carries (judged against what it carried when it was detached)
    expect(refused('owner1', 'm1', only('e1', 'cb', 'e4'), only('e1', 'cb', 'e4', 'x1', 'x2')),
      'D1: B hung under C meanwhile: x1 would come back as a LOOP closed at C, where it was a second parent of C: refused');
    expect(refused('owner1', 'm1', CLEAN(), only('x1', 'e1', 'cb', 'e4', 'x2')),
      'D3: the line put back takes the parent slot and cb, a line nobody detached, would be the damaged one: refused');
    expect(refused('owner1', 'm1', CLEAN(), [...DAMAGED(), X3()]), 'both lines back plus a third parent of C (x3, never detached): refused');
    expect(refused('owner1', 'm1', CLEAN(), [...CLEAN(), X1(), { id: 'y1', source: 'A', target: 'B' }]), 'x1 back together with new damage (A → B, a second parent of B): refused');
    expect(!refused('owner1', 'm1', only('e1', 'cb', 'e4'), only('e1', 'e4', 'x1', 'x2')),
      'the other parent of C and the line C → B gone meanwhile: x1 comes back as an ordinary line, x2 as the loop it was: allowed');
    // round 6 (A1/A1c, the round-5 verifier's finding 2): the walk names x1 the second parent of C (m:C) and never looks
    // for the loop B → C → B that x1 closes with C → B, a line stored after the repair: a loop the map never had
    expect(refused('owner1', 'm1', only('e1', 'e3', 'cb', 'e4'), only('e1', 'e3', 'cb', 'e4', 'x1', 'x2')),
      '[round 6: allowed in round 5] A1: B hung under C meanwhile, A → C kept: x1 would close a loop B → C → B the map did not have before the repair (the walk names m:C only): refused');
    saved('m6', 'owner1', DAMAGED(), DAMAGED().filter((e) => e.id !== 'x1'));
    expect(!refused('owner1', 'm6', DAMAGED().filter((e) => e.id !== 'x1'), DAMAGED()),
      'damage the stored map has already (the loop x2 still in it) may stay while x1 comes back: allowed');
    expect(refused('owner1', 'm6', DAMAGED().filter((e) => e.id !== 'x1'), [...DAMAGED(), X3()]),
      '…but not with a third parent of C next to it, although C has a second parent again (x3 never detached): refused');

    // round 3: the ORDER of the lines does not decide. Damage is counted per kind and node, as the 13 Aug rule counts
    // it: each "m:<node>" / "c:<node>" is a budget of the stored map's count plus the lines put back that carried it.
    {
      const nd = NODES_D();
      const refusedIn = (ns, userId, mapId, origEdges, edges) => !!strukturaZhorsena(ns, origEdges, ns, edges, 'cs')
        && !repairUndoAllowed(app, mapId, userId, ns, origEdges, ns, edges);
      const savedIn = (ns, mapId, userId, from, to) => { forgetRepairLines(app, rec(mapId, to)); noteRepairLines(app, rec(mapId, to), rec(mapId, from), userId, ns, from); };
      const damageNames = (ns, edges) => { const d = poskozeneHrany(ns, edges); return [...d.viceRodicu.map((x) => 'm:' + x), ...d.vCyklu.map((x) => 'c:' + x)].sort().join(','); };
      savedIn(nd, 'o1', 'owner1', DAMAGED_MID(), CLEAN_D());
      expect(memory('o1').map((x) => `${x.id} ${x.damage}`).join(',') === 'x1 m:C,x2 c:F', `the repair of the map with B → C in the middle detaches x1 (m:C) and x2 (c:F) (${memory('o1').map((x) => `${x.id} ${x.damage}`).join(',')})`);
      const allowed = (label, from, to) => expect(!refusedIn(nd, 'owner1', 'o1', from, to), `${label} [${order(to)}; the walk names ${damageNames(nd, to)}]`);
      allowed('O3: exactly the detached lines back, x1 first (the walk flags A → C, a line nobody detached): allowed', CLEAN_D(), lines('x1', 'e1', 'e2', 'e3', 'e5', 'e4', 'x2'));
      allowed('…O3 twin, the same lines in the order the stored map had: allowed', CLEAN_D(), DAMAGED_MID());
      allowed('S1: a colleague hung C under D meanwhile (the new line at the end); the Undo puts x1 back at its old place, before it: allowed', lines('e1', 'e2', 'e5', 'e4', 'dc'), lines('e1', 'e2', 'e5', 'x1', 'e4', 'dc', 'x2'));
      allowed('…S1b twin, x1 after the new line: allowed', lines('e1', 'e2', 'e5', 'e4', 'dc'), lines('e1', 'e2', 'e5', 'e4', 'dc', 'x1', 'x2'));
      // round 5: D → C is a NEW line that damages the map (C has the parents B and D): refused, whatever its place
      expect(refusedIn(nd, 'owner1', 'o1', CLEAN_D(), lines('e1', 'e2', 'x1', 'e5', 'e4', 'dc', 'x2')) && refusedIn(nd, 'owner1', 'o1', CLEAN_D(), lines('e1', 'e2', 'e5', 'e4', 'dc', 'x1', 'x2')),
        '[round 5: allowed in round 4] S2a/S2b: one save hangs C under D (a NEW line D → C, a second parent of C next to x1) and puts x1 and x2 back: refused, x1 before or after the new line');
      allowed('U8: a kanban rule moved C under D (edge-rule-move-C at the end); the editor\'s Undo body: allowed', lines('e1', 'e2', 'e5', 'e4', 'edge-rule-move-C'), lines('e1', 'e2', 'e5', 'x1', 'e4', 'edge-rule-move-C', 'x2'));
      // every order of the seven lines: allowed exactly when the walk names the detached damage (m:C + c:F); in the other
      // orders the walk of the 13 Aug rule closes the loop F → G → F at G (c:G), which is refused as today
      const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
      let yes = 0, no = 0, wrong = '';
      for (const p of perms(DAMAGED_MID())) {
        const names = damageNames(nd, p);
        const r = refusedIn(nd, 'owner1', 'o1', CLEAN_D(), p);
        if (r) no++; else yes++;
        if (!wrong && (names === 'c:F,m:C') === r) wrong = `${r ? 'refused' : 'allowed'} [${order(p)}] named ${names}`;
      }
      expect(!wrong && yes === 2520 && no === 2520,
        `all 5040 orders of the seven lines: allowed exactly the 2520 in which the walk names m:C + c:F, refused as today the 2520 in which it closes the loop at G instead (allowed ${yes}, refused ${no}; ${wrong || 'no exception'})`);
      // a node with BOTH kinds: F → C closes the loop C → F → C while C has no parent yet (c:C), x1 comes after A → C (m:C).
      // In another order the walk calls x1 the loop and F → C the second parent: the same damage per kind and node.
      const Q = lines('e1', 'cb', 'cf', 'fc', 'e3', 'x1');
      const QREP = lines('e1', 'cb', 'cf', 'e3');
      savedIn(nodes, 'q1', 'owner1', Q, QREP);
      // round 4: per damage family, not per flagged line: fc and x1 are both lines into C (m:C) and both lie on a loop
      // through C (C → F → C, C → B → C: c:C); the repair took one of each kind out, one unit each
      expect(memory('q1').map((x) => `${x.id} ${x.damage}`).sort().join(',') === 'fc c:C,fc m:C,x1 c:C,x1 m:C'
        && units('q1').map((u) => `${u.damage}=${u.units}`).sort().join(',') === 'c:C=1,m:C=1',
      `a map with a loop and a second parent at C: the repair detaches fc and x1, each a line into C (m:C) on a loop through C (c:C), one unit of each kind (${memory('q1').map((x) => `${x.id} ${x.damage}`).join(',')}; ${units('q1').map((u) => `${u.damage}=${u.units}`).join(',')})`);
      expect(!refusedIn(nodes, 'owner1', 'q1', QREP, Q), 'both lines back in their order: allowed');
      const Qswap = lines('e1', 'cb', 'cf', 'x1', 'e3', 'fc');
      expect(!refusedIn(nodes, 'owner1', 'q1', QREP, Qswap),
        `…and the same lines with x1 and fc swapped, where the walk names x1 the loop and fc the second parent (${damageNames(nodes, Qswap)}): allowed, the kinds are counted per node, not per line`);
      // the budget counts the stored map's damage as a number too: a save that puts lines back AND adds one more line of
      // a kind the stored map has at that node is refused as today (the 13 Aug rule refused it already)
      const four = [...CLEAN(), X1(), X3(), X2()];
      savedIn(nodes, 'b1', 'owner1', four, [...CLEAN(), X3()]);
      expect(!refusedIn(nodes, 'owner1', 'b1', [...CLEAN(), X3()], four), 'x1 and x2 back next to x3, a second parent of C the stored map still has: allowed');
      expect(refusedIn(nodes, 'owner1', 'b1', [...CLEAN(), X3()], [...four, ...lines('x4')]),
        '…plus another parent of C in the same save (x4): one more second parent of C than the stored map and x1 carry: refused as today');
      // a line whose step was deleted meanwhile does not come back (the editor never sends one: lib/undoStep.js "gone")
      savedIn(nodes, 'g1', 'owner1', DAMAGED(), CLEAN());
      const noB = nodes.filter((n) => n.id !== 'B');
      const noF = nodes.filter((n) => n.id !== 'F');
      expect(refusedIn(noB, 'owner1', 'g1', only('e1', 'e3', 'e4'), only('e1', 'e3', 'e4', 'x1', 'x2')),
        'X1: step B deleted meanwhile: x1 (B → C) would come back from a step that is gone: refused as today');
      expect(refusedIn(noF, 'owner1', 'g1', only('e1', 'e2', 'e3'), only('e1', 'e2', 'e3', 'x1', 'x2')),
        'X1t: step F deleted meanwhile: x2 (G → F) would point to a step that is gone: refused as today');
      expect(!refusedIn(nodes, 'owner1', 'g1', CLEAN(), DAMAGED()), '…with both steps there, the same person may put them back');
    }

    // round 4: the MEMORY side per damage family (the verifier's round-3 findings M3, M4, R7, R8). Which of a node's
    // parent lines the walk flags, and which parent chain it follows around a loop, depend on the order of the lines
    // (the editor's Undo puts a line back at its old place, a rule or the assistant appends a new parent line at the
    // end); what a save took out of the damage does not. Remembered per damage key the save holds less of: for "m:X"
    // every removed line into X, for "c:X" every removed line on a loop through X, with the save's units of the key
    // (how much less of it the save holds, at most one per line); a save may put back no more of a key than the
    // stored map holds plus the lines put back of that family, and never more than the person's units of it.
    {
      const nd = NODES_D();
      const ne = NODES_E();
      const refusedIn = (ns, userId, mapId, origEdges, edges) => !!strukturaZhorsena(ns, origEdges, ns, edges, 'cs')
        && !repairUndoAllowed(app, mapId, userId, ns, origEdges, ns, edges);
      const savedIn = (ns, mapId, userId, from, to) => { forgetRepairLines(app, rec(mapId, to)); noteRepairLines(app, rec(mapId, to), rec(mapId, from), userId, ns, from); };
      const ruleSave = (mapId, to) => forgetRepairLines(app, rec(mapId, to)); // a rule's write: the model hook only, no note
      const said = (d) => `${d.map((x) => `${x.id} ${x.damage}`).sort().join(',')} | ${Object.keys(d.units).sort().map((k) => `${k}=${d.units[k]}`).join(',')}`;
      const det = (ns, from, to) => said(detachedDamageLines(ns, from, to));
      const remembered = (mapId) => memory(mapId).map((x) => `${x.id} ${x.damage}`).sort().join(',');
      const unitsOf = (mapId) => units(mapId).map((u) => `${u.damage}=${u.units}`).sort().join(',');
      const named = (ns, edges) => { const d = poskozeneHrany(ns, edges); return [...d.viceRodicu.map((x) => 'm:' + x), ...d.vCyklu.map((x) => 'c:' + x)].sort().join(','); };
      const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((q) => [x, ...q])));

      // the families
      expect(det(nodes, DAMAGED(), DAMAGED().filter((e) => e.id !== 'e4')) === 'e4 c:F | c:F=1',
        `removing F → G, the line of the loop F → G → F the walk does not flag, takes the loop away: remembered as one unit of c:F (${det(nodes, DAMAGED(), DAMAGED().filter((e) => e.id !== 'e4'))})`);
      expect(det(nodes, DAMAGED(), DAMAGED().filter((e) => e.id !== 'e3' && e.id !== 'x1')) === 'e3 m:C,x1 m:C | m:C=1',
        `removing both parent lines of C: both remembered, ONE unit of m:C (C had one second parent) (${det(nodes, DAMAGED(), DAMAGED().filter((e) => e.id !== 'e3' && e.id !== 'x1'))})`);
      expect(det(nodes, DAMAGED(), [...CLEAN().filter((e) => e.id !== 'e3'), X2()]) === 'e3 m:C,x1 m:C | m:C=1',
        'the same with the loop kept: the loop is not in the save\'s units');
      const diamond = [{ id: 'fa', source: 'F', target: 'A' }, { id: 'fb', source: 'F', target: 'B' }, { id: 'ac', source: 'A', target: 'C' }, { id: 'bc', source: 'B', target: 'C' }, { id: 'cf', source: 'C', target: 'F' }];
      const diamond2 = [diamond[0], diamond[1], diamond[3], diamond[2], diamond[4]];
      const dd = (d) => det(nodes, d, d.filter((e) => e.id !== 'fa' && e.id !== 'fb'));
      expect(dd(diamond) === 'fa c:F,fb c:F | c:F=1' && dd(diamond2) === 'fa c:F,fb c:F | c:F=1',
        `two loops through F (F → A → C → F, F → B → C → F) and both F → A and F → B taken out: both remembered with c:F in both orders of A → C and B → C, although the walk follows one of them only (${dd(diamond)} / ${dd(diamond2)})`);
      expect(det(nodes, [...CLEAN(), { id: 'cc', source: 'C', target: 'C' }, X1()], CLEAN()) === 'cc c:C,x1 m:C | c:C=1,m:C=1',
        `a line from C to C itself is in the loop family of C, not among C's parent lines (${det(nodes, [...CLEAN(), { id: 'cc', source: 'C', target: 'C' }, X1()], CLEAN())})`);

      // what is remembered does not depend on the order of the stored lines (only the node the walk names a loop at
      // does): every one of the 5040 orders of the seven lines, five saves each
      {
        let wrong = '';
        for (const P of perms(DAMAGED_MID())) {
          const loop = named(nd, P).split(',').find((k) => k.startsWith('c:'));
          const want = [['e3', `e3 m:C | m:C=1`], ['x1', `x1 m:C | m:C=1`], ['e3,x1', `e3 m:C,x1 m:C | m:C=1`], ['x2', `x2 ${loop} | ${loop}=1`], ['e4', `e4 ${loop} | ${loop}=1`]];
          for (const [gone, w] of want) {
            const got = det(nd, P, P.filter((e) => !gone.split(',').includes(e.id)));
            if (got !== w && !wrong) wrong = `[${order(P)}] without ${gone}: ${got}, wanted ${w}`;
          }
        }
        expect(!wrong, `in all 5040 orders of the seven lines, removing A → C, B → C, both, G → F or F → G remembers the same lines and units, only named after the node the walk closes the loop at (${wrong || 'no exception'})`);
      }

      // the restore does not depend on it either: the editor flows R8 / R7 on the server in every order of the seven
      // lines (Repair of the lines the walk flags in that order; a rule moves C under D, its line at the end; Undo;
      // Repair again from the notice still on screen, with the ids flagged when the map was opened; Undo again), and a
      // hand delete of EITHER parent line of C followed by its Undo
      {
        let n = 0, firstRefused = 0, secondRefused = 0, handRefused = 0, ex = '';
        for (const P of perms(DAMAGED_MID())) {
          n++;
          // the maps of the previous order leave the store (all maps together have a cap)
          if (n > 1) for (const old of ['r' + (n - 1), `h${n - 1}e3`, `h${n - 1}x1`]) forgetRepairMap(app, old);
          const flagged = poskozeneHrany(nd, P).edgeIds;
          const repaired = P.filter((e) => !flagged.includes(e.id));
          savedIn(nd, 'r' + n, 'owner1', P, repaired);
          const moved = [...repaired.filter((e) => e.target !== 'C'), ...lines('edge-rule-move-C')];
          ruleSave('r' + n, moved);
          const undo1 = undoLines(P, repaired, moved);
          if (refusedIn(nd, 'owner1', 'r' + n, moved, undo1)) { firstRefused++; if (!ex) ex = `first Undo [${order(undo1)}] of [${order(P)}]`; continue; }
          savedIn(nd, 'r' + n, 'owner1', moved, undo1);
          const redo = undo1.filter((e) => !flagged.includes(e.id));
          savedIn(nd, 'r' + n, 'owner1', undo1, redo);
          const undo2 = undoLines(undo1, redo, redo);
          if (refusedIn(nd, 'owner1', 'r' + n, redo, undo2)) { secondRefused++; if (!ex) ex = `second Undo [${order(undo2)}] of [${order(P)}]`; }
          for (const gone of ['e3', 'x1']) {
            const id = `h${n}${gone}`;
            const kept = P.filter((e) => e.id !== gone);
            savedIn(nd, id, 'owner1', P, kept);
            const back = undoLines(P, kept, kept);
            if (refusedIn(nd, 'owner1', id, kept, back)) { handRefused++; if (!ex) ex = `Undo of deleting ${gone} [${order(back)}]`; }
          }
        }
        expect(firstRefused === 0 && secondRefused === 0,
          `R8 on the server in all ${n} orders of the seven lines: the Undo, and the Undo after Repair again from the notice still on screen, are allowed (refused: first ${firstRefused}, second ${secondRefused}; ${ex || 'no exception'})`);
        expect(handRefused === 0, `in all ${n} orders, deleting A → C or B → C by hand and its Undo: allowed in all ${2 * n} (refused ${handRefused}; ${ex || 'no exception'})`);
      }

      // M3 / M4 and their twins (the verifier's REST probe p13), one by one
      const MOVED = lines('e1', 'e2', 'e5', 'e4', 'edge-rule-move-C');
      const UNDO1 = lines('e1', 'e2', 'e5', 'x1', 'e4', 'edge-rule-move-C', 'x2'); // what the editor's Undo sends: x1 at its old place
      const UNDO1O = lines('e1', 'e2', 'e5', 'edge-rule-move-C', 'x1', 'e4', 'x2'); // twin: the moved line before x1
      for (const [tag, U] of [['M3', UNDO1], ['M3o', UNDO1O]]) {
        const id = tag;
        savedIn(nd, id, 'owner1', DAMAGED_MID(), CLEAN_D());
        ruleSave(id, MOVED);
        const first = !refusedIn(nd, 'owner1', id, MOVED, U);
        savedIn(nd, id, 'owner1', MOVED, U);
        savedIn(nd, id, 'owner1', U, MOVED);
        expect(first && remembered(id) === 'x1 m:C,x2 c:F' && unitsOf(id) === 'c:F=1,m:C=1',
          `${tag}: repair, a rule moves C under D, Undo [${order(U)}], the same two lines detached again: x1 and x2 remembered again, one unit each (${remembered(id)}; ${unitsOf(id)})`);
        expect(!refusedIn(nd, 'owner1', id, MOVED, U), `${tag}: …and the Undo of that second detaching save is allowed [${order(U)}; the walk names ${named(nd, U)}]`);
      }
      for (const [tag, U] of [['M4', UNDO1], ['M4o', UNDO1O]]) {
        const id = tag;
        savedIn(nd, id, 'owner1', DAMAGED_MID(), CLEAN_D());
        ruleSave(id, MOVED);
        savedIn(nd, id, 'owner1', MOVED, U);
        savedIn(nd, id, 'owner1', U, U.filter((e) => e.id !== 'x1'));
        expect(remembered(id) === 'x1 m:C' && !refusedIn(nd, 'owner1', id, U.filter((e) => e.id !== 'x1'), U),
          `${tag}: after the Undo [${order(U)}] the owner deletes B → C by hand (${named(nd, U).includes('m:C') ? 'the walk flags ' + poskozeneHrany(nd, U).edgeIds.filter((x) => x === 'x1' || x === 'edge-rule-move-C').join(',') : ''}): remembered (${remembered(id)}), its Undo is allowed`);
      }

      // the units: two parent lines of C carry ONE second parent
      const U2 = lines('e1', 'e2', 'e3', 'x1', 'e5', 're', 'e4');
      savedIn(ne, 'u1', 'owner1', U2, without(U2, 'e3', 'x1'));
      expect(remembered('u1') === 'e3 m:C,x1 m:C' && unitsOf('u1') === 'm:C=1', `both parent lines of C taken out by one save: both remembered, one unit of m:C (${remembered('u1')}; ${unitsOf('u1')})`);
      expect(refusedIn(ne, 'owner1', 'u1', without(U2, 'e3', 'x1'), [...U2, ...lines('ec')]),
        'the units: both lines back PLUS a third parent E → C: two second parents of C where one was taken out: refused');
      expect(refusedIn(ne, 'owner1', 'u1', without(U2, 'e3', 'x1'), [...lines('ec'), ...U2]), '…the same with E → C first: refused');
      expect(!refusedIn(ne, 'owner1', 'u1', without(U2, 'e3', 'x1'), U2), '…both lines back alone: allowed');
      expect(refusedIn(ne, 'owner1', 'u1', without(U2, 'e3', 'x1'), [...without(U2, 'x1'), ...lines('ec')]),
        '[round 5: allowed in round 4, the swap disclosed then] U1s: one of them back next to a NEW parent E → C: E → C is a new line that damages the map: refused');
      // the units follow the lines: one line of the family back (here by a rule) leaves one line and still one unit
      ruleSave('u1', without(U2, 'x1'));
      expect(remembered('u1') === 'x1 m:C' && unitsOf('u1') === 'm:C=1', `A → C back in the stored map is forgotten; B → C keeps the family's unit (${remembered('u1')}; ${unitsOf('u1')})`);
      expect(!refusedIn(ne, 'owner1', 'u1', without(U2, 'x1'), U2) && refusedIn(ne, 'owner1', 'u1', without(U2, 'x1'), [...U2, ...lines('ec')]),
        '…B → C may come back as the second parent of C, not together with E → C');
      savedIn(ne, 'u1', 'owner1', without(U2, 'x1'), U2);
      expect(!store.m.has(repairMemoryKey('u1')), 'when the last line of the family is back, the family and its unit leave the store');
      // three parent lines taken out (two units); two come back one by one; the family keeps no more units than lines
      const T3 = lines('e1', 'e2', 'e5', 're', 'e3', 'x1', 'dc');
      savedIn(ne, 'u2', 'owner1', T3, without(T3, 'e3', 'x1', 'dc'));
      expect(unitsOf('u2') === 'm:C=2', `three parent lines of C taken out: two units of m:C (${unitsOf('u2')})`);
      savedIn(ne, 'u2', 'owner1', without(T3, 'e3', 'x1', 'dc'), without(T3, 'x1', 'dc'));
      savedIn(ne, 'u2', 'owner1', without(T3, 'x1', 'dc'), without(T3, 'dc'));
      expect(remembered('u2') === 'dc m:C' && unitsOf('u2') === 'm:C=1', `two of them back: one line left, so one unit left (${remembered('u2')}; ${unitsOf('u2')})`);
      savedIn(ne, 'u2', 'owner1', without(T3, 'dc'), without(T3, 'e3', 'x1', 'dc'));
      expect(unitsOf('u2') === 'm:C=1,m:C=1' && refusedIn(ne, 'owner1', 'u2', without(T3, 'e3', 'x1', 'dc'), [...T3, ...lines('ec')]) && !refusedIn(ne, 'owner1', 'u2', without(T3, 'e3', 'x1', 'dc'), T3),
        `detached again (A → C, B → C: one more unit): all three back is allowed, all three plus E → C is refused (${unitsOf('u2')})`);
      // a line detached again leaves the family it was in before
      savedIn(ne, 'u3', 'owner1', U2, without(U2, 'e3', 'x1'));
      savedIn(ne, 'u3', 'owner1', without(U2, 'e3', 'x1'), U2);
      savedIn(ne, 'u3', 'colleague1', U2, without(U2, 'x1'));
      expect(remembered('u3') === 'x1 m:C' && units('u3').length === 1 && units('u3')[0].by === 'colleague1' && units('u3')[0].units === 1,
        `the owner's lines back, then the colleague detaches B → C: the family and its unit are the colleague's (${JSON.stringify(units('u3'))})`);
      // the lifetime: lines and units go together
      const at0 = clock;
      savedIn(ne, 'u4', 'owner1', U2, without(U2, 'e3', 'x1'));
      const later = readRepairMemory(store.m.get(repairMemoryKey('u4')), at0 + REPAIR_MEMORY_MS);
      expect(later.lines.length === 0 && later.units.length === 0 && readRepairMemory(store.m.get(repairMemoryKey('u4')), at0 + REPAIR_MEMORY_MS - 1).units.length === 1,
        'after 24 h the lines and their units are forgotten together');
      expect((later.snaps || []).length === 0 && (readRepairMemory(store.m.get(repairMemoryKey('u4')), at0 + REPAIR_MEMORY_MS - 1).snaps || []).length === 1,
        '[round 6: new in the memory] …and the snapshot of their save with them');
      // the record of the store: no more than the lines, the person, the time and the units; units never above the lines
      // (round 6: each with the snapshot of its save; a record without one goes, see the round-6 checks)
      const snapAt = (by, at, n = 2) => ({ by, at, n, mp: [], loops: [], self: [] });
      const raw = normalizeRepairMemory([{ id: 'x1', source: 'B', target: 'C', damage: 'm:C', by: 'o', at: 1 }], [{ damage: 'm:C', by: 'o', at: 1, units: 5 }, { damage: 'c:F', by: 'o', at: 1, units: 1 }], [snapAt('o', 1)]);
      expect(JSON.stringify(raw.units) === JSON.stringify([{ damage: 'm:C', by: 'o', at: 1, units: 1, keep: [] }]) && repairFamilyKey(raw.units[0]) === repairFamilyKey(raw.lines[0]),
        `[round 5: new in the memory, the kept lines] a family keeps no more units than lines, and a unit without a line goes (${JSON.stringify(raw.units)})`);
      // the loops of a map, found in one pass: the steps that reach each other share a component
      const comp = repairLoopComponents([...DAMAGED(), ...diamond, { id: 'cc', source: 'C', target: 'C' }, { id: 'p1', source: '__proto__', target: 'R' }]);
      const loopWith = (x) => Object.keys(comp).filter((n) => comp[n] === comp[x]).sort().join(',');
      expect(loopWith('F') === 'A,B,C,F,G' && loopWith('R') === 'R' && loopWith('__proto__') === '__proto__',
        `the steps on a loop with F (F → G → F, F → A → C → F, F → B → C → F) are A, B, C, F and G; R and a step "__proto__" lie on none (${loopWith('F')} | ${loopWith('R')} | ${loopWith('__proto__')})`);
    }

    // round 5 (on v1.18.4): no NEW line may damage a save that puts lines back, whichever line the walk flags. The walk
    // flags one line per damage and names it at one node; round 4 counted those names only, so a new line could hide
    // behind a name a line put back carried (the round-4 verifier's U5c, S4b, U7 and its mirror, and the swap U1s that
    // round 4 disclosed). Which lines damage a map does not depend on the order of its lines (repairDamageKinds: on a
    // loop "l", one of two or more parent lines of a step "p"); every such line of the save must be a stored line, a
    // remembered line put back, or a line the family of a line put back KEPT when it was detached (the editor's Undo
    // in U3 still holds A → C after a colleague removed it, and must reach the conflict check as in round 4). Every
    // damaging line a save removes is remembered, in a family or, where the walk names its damage elsewhere, without.
    try {
      const nd = NODES_D();
      const ne = NODES_E();
      const nh = NODES_H();
      const refusedIn = (ns, userId, mapId, origEdges, edges, after = ns) => !!strukturaZhorsena(ns, origEdges, after, edges, 'cs')
        && !repairUndoAllowed(app, mapId, userId, ns, origEdges, after, edges);
      const savedIn = (ns, mapId, userId, from, to) => { forgetRepairLines(app, rec(mapId, to)); noteRepairLines(app, rec(mapId, to), rec(mapId, from), userId, ns, from); };
      const remembered = (mapId) => memory(mapId).map((x) => `${x.id} ${x.damage || '-'}`).sort().join(',');
      const keptOf = (mapId) => units(mapId).map((u) => `${u.damage}:${(u.keep || []).map(idOfKey).sort().join('+')}`).sort().join(',');
      const named = (ns, edges) => { const d = poskozeneHrany(ns, edges); return [...d.viceRodicu.map((x) => 'm:' + x), ...d.vCyklu.map((x) => 'c:' + x)].sort().join(','); };
      const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((q) => [x, ...q])));

      // the kinds against a definition of their own (who reaches whom along the lines) on random maps, each in a second
      // order of its lines; and on a map whose lines all end at its steps, the walk flags a line exactly when some line
      // has a kind
      if (typeof repairDamageKinds !== 'function') expect(false, '[round 5] helpers.js has repairDamageKinds (the damage of a line whatever the order of the lines)');
      else {
        let seed = 20261223;
        const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
        let wrong = '', maps = 0;
        for (let m = 0; m < 400; m++) {
          const n = 2 + rnd(6);
          const ids = ['R', 'a', 'b', 'c', 'd', 'e', 'f'].slice(0, n);
          const es = [];
          for (let k = 1 + rnd(11); k > 0; k--) es.push({ id: 'l' + k, source: ids[rnd(n)], target: ids[rnd(n)] });
          const reach = (from, to) => {
            const seen = new Set([from]);
            const todo = [from];
            while (todo.length) {
              const x = todo.pop();
              if (x === to) return true;
              for (const e of es) if (e.source === x && !seen.has(e.target)) { seen.add(e.target); todo.push(e.target); }
            }
            return false;
          };
          const own = es.map((e) => (e.source === e.target ? 'l'
            : (reach(e.target, e.source) ? 'l' : '') + (es.filter((f) => f.target === e.target && f.source !== f.target).length >= 2 ? 'p' : '')));
          const got = repairDamageKinds(es);
          const idx = es.map((e, i) => i);
          for (let i = idx.length - 1; i > 0; i--) { const j = rnd(i + 1); [idx[i], idx[j]] = [idx[j], idx[i]]; }
          const other = repairDamageKinds(idx.map((i) => es[i]));
          const ns = ids.map((id) => ({ id, position: { x: 0, y: 0 } }));
          const walk = poskozeneHrany(ns, es).edgeIds.length > 0;
          maps++;
          if (wrong) continue;
          if (JSON.stringify(got) !== JSON.stringify(own)) wrong = `${JSON.stringify(es)}: ${JSON.stringify(got)} vs ${JSON.stringify(own)}`;
          else if (idx.some((i, k) => other[k] !== got[i])) wrong = `another order of ${JSON.stringify(es)} gives ${JSON.stringify(other)}`;
          else if (walk !== got.some((k) => k)) wrong = `${JSON.stringify(es)}: the walk ${walk ? 'flags' : 'does not flag'} a line, the kinds ${JSON.stringify(got)}`;
        }
        expect(!wrong, `[round 5] the kinds of the lines (on a loop, one of two or more parent lines) agree with a definition of their own on ${maps} random maps, do not depend on the order of the lines, and a map whose lines end at its steps has a line of some kind exactly when the walk of the 13 Aug rule flags a line (${wrong.slice(0, 200) || 'no difference'})`);
      }

      // a family remembers the lines it kept: the other parent lines of its node, the other lines on its loop
      savedIn(nodes, 'k1', 'owner1', DAMAGED(), CLEAN());
      const u0 = units('k1')[0] || {};
      expect(keptOf('k1') === 'c:F:e4,m:C:e3' && Object.keys(u0).sort().join(',') === 'at,by,damage,keep,units',
        `[round 5: new in the memory] the repair's families keep the lines they kept: A → C with the second parent of C, F → G with the loop F → G → F (${keptOf('k1')}; ${Object.keys(u0).sort().join(',')})`);

      // H5: a damaging line in no family is remembered too. A → B, C → B and B → C: the walk flags C → B as the second
      // parent of B and so never sees the loop B → C → B; one save takes out G → F (the loop family c:F) and B → C (a line
      // of that hidden loop: the walk's count of no key falls with it)
      const HID = lines('e1', 'ab', 'cb', 'x1', 'e4', 'x2');
      const HIDOUT = lines('e1', 'ab', 'cb', 'e4');
      savedIn(nodes, 'h5', 'owner1', HID, HIDOUT);
      expect(named(nodes, HID) === 'c:F,m:B' && remembered('h5') === 'x1 -,x2 c:F' && keptOf('h5') === 'c:F:e4',
        `[round 5: new in the memory] H5: B → C, a line of the loop B → C → B the walk hides behind the second parent of B (${named(nodes, HID)}), is remembered with no family, G → F with the loop family (${remembered('h5')}; ${keptOf('h5')})`);
      expect(!refusedIn(nodes, 'owner1', 'h5', HIDOUT, HID), 'H5: …and the Undo of that save is allowed: B → C is a line put back, not a new one');

      // U3 (3d): after the owner's repair a colleague removes A → C (and R → B) and hangs B under C; the owner's editor,
      // not reloaded, sends its Undo: it still holds the lines the colleague removed. The tree check must let it through
      // so that the conflict check answers (409, "keep my changes"), in every order of the six lines
      {
        let n = 0, bad = 0, ex = '';
        for (const P of perms(DAMAGED())) {
          n++;
          const id = 'u3-' + n;
          const flagged = poskozeneHrany(nodes, P).edgeIds;
          const fixed = P.filter((e) => !flagged.includes(e.id));
          savedIn(nodes, id, 'owner1', P, fixed);
          const theirs = [...fixed.filter((e) => e.target !== 'B' && e.target !== 'C'), CB()];
          savedIn(nodes, id, 'colleague1', fixed, theirs);
          if (refusedIn(nodes, 'owner1', id, theirs, P)) { bad++; if (!ex) ex = `[${order(P)}] over [${order(theirs)}]`; }
          forgetRepairMap(app, id); // the map leaves the store (all maps together have a cap)
        }
        expect(bad === 0, `[round 5] U3 in all ${n} orders of the six lines: the stale editor's Undo (the lines the colleague removed still in it) passes the tree check, so the conflict check answers (refused ${bad}; ${ex || 'no exception'})`);
      }
      savedIn(nodes, 'u3n', 'owner1', DAMAGED(), CLEAN());
      savedIn(nodes, 'u3n', 'colleague1', CLEAN(), only('e1', 'cb', 'e4'));
      expect(!refusedIn(nodes, 'owner1', 'u3n', only('e1', 'cb', 'e4'), DAMAGED()), "U3: the owner's stale Undo body over the colleague's lines passes the tree check");
      expect(refusedIn(nodes, 'owner1', 'u3n', only('e1', 'cb', 'e4'), [...only('e1', 'e2'), { id: 'ac9', source: 'A', target: 'C' }, ...only('e4', 'x1', 'x2')]),
        '[round 5: allowed in round 4] U3: the same with A → C under a NEW id (a new line, not one the repair kept): refused');
      expect(refusedIn(nodes, 'owner1', 'u3n', only('e1', 'cb', 'e4'), DAMAGED(), nodes.filter((x) => x.id !== 'A')),
        '[round 5: allowed in round 4] U3: a kept line whose step is not in the save (A → C without step A) does not count: refused');

      // the round-4 verifier's U5c: a partial Undo at C, then lines back with NEW lines elsewhere
      const FOUR = lines('e1', 'e2', 'e3', 'x1', 'e5', 'xdc', 'rh', 'xhc', 'e4', 'x2', 're');
      const FT = lines('e1', 'e2', 'e3', 'e5', 'rh', 'e4', 're');
      const U5P = lines('e1', 'e2', 'e3', 'e5', 'xdc', 'rh', 'e4', 're');
      savedIn(nh, 'u5', 'owner1', FOUR, FT);
      expect(!refusedIn(nh, 'owner1', 'u5', FT, U5P), 'U5c: part of the Undo (D → C back) is allowed');
      savedIn(nh, 'u5', 'owner1', FT, U5P);
      const U5EF = lines('e1', 'e2', 'e3', 'e5', 'xdc', 'rh', 'e4', 'x2', 're', 'ef');
      expect(refusedIn(nh, 'owner1', 'u5', U5P, U5EF),
        `[round 5: allowed in round 4] U5c: then G → F back with a NEW line E → F, a second parent of F the walk does not flag (it names ${named(nh, U5EF)}): refused`);
      expect(refusedIn(nh, 'owner1', 'u5', U5P, lines('e1', 'e2', 'e3', 'x1', 'e5', 'xdc', 'rh', 'e4', 're', 'dg'))
        && refusedIn(nh, 'owner1', 'u5', U5P, lines('e1', 'e2', 'e3', 'e5', 'xdc', 'rh', 'e4', 'x2', 're', 'dr')), 'U5c: …B → C back with a NEW D → G, or G → F back with a NEW loop D → R: refused');
      expect(!refusedIn(nh, 'owner1', 'u5', U5P, FOUR), 'U5c: …the rest back alone: allowed');
      // S4b in the verifier's order: the repaired map [R → A, F → G, R → B, A → C, R → D]; the save drops R → B and adds a
      // NEW C → B, which closes a loop B → C → B with B → C; the walk names only the damage the lines put back carried
      const S4D = lines('e1', 'e4', 'e2', 'e3', 'x1', 'e5', 'x2');
      const S4F = lines('e1', 'e4', 'e2', 'e3', 'e5');
      savedIn(nd, 's4', 'owner1', S4D, S4F);
      const S4B = lines('e1', 'e4', 'e5', 'cb2', 'e3', 'x2', 'x1');
      expect(named(nd, S4B) === 'c:F,m:C' && refusedIn(nd, 'owner1', 's4', S4F, S4B),
        `[round 5: allowed in round 4] S4b: x1 and x2 back, R → B out and a NEW line C → B (a loop B → C → B with x1) the walk hides behind m:C (${named(nd, S4B)}): refused`);
      expect(!refusedIn(nd, 'owner1', 's4', S4F, S4D), 'S4b: …the real Undo is allowed');
      // U7: B → C and H → C are both parent lines of C on a loop through C
      const D7 = lines('ch', 'hc', 'e1', 'e3', 'cb', 'x1', 'e4');
      savedIn(nh, 'u7', 'owner1', D7, without(D7, 'hc', 'x1'));
      expect(refusedIn(nh, 'owner1', 'u7', without(D7, 'hc', 'x1'), lines('ch', 'zhc', 'e1', 'e3', 'cb', 'x1', 'e4')),
        '[round 5: allowed in round 4] U7: B → C back with a NEW line H → C (zhc) first: refused');
      expect(refusedIn(nh, 'owner1', 'u7', without(D7, 'hc', 'x1'), lines('ch', 'hc', 'e1', 'e3', 'cb', 'zbc', 'e4')),
        '[round 5: allowed in round 4] U7m, its mirror: H → C back with a NEW line B → C (zbc): refused');
      expect(!refusedIn(nh, 'owner1', 'u7', without(D7, 'hc', 'x1'), D7), 'U7b: both back: allowed');
      // R9: a NEW line with the ends of a line on the loop (F → G under another id)
      savedIn(nd, 'r9', 'owner1', DAMAGED_MID(), CLEAN_D());
      expect(refusedIn(nd, 'owner1', 'r9', CLEAN_D(), lines('e1', 'e2', 'e3', 'x1', 'e5', 'fg9', 'x2')),
        '[round 5: allowed in round 4] R9: x1 and x2 back while F → G is replaced by a NEW line with the same ends (fg9): fg9 lies on the loop with x2: refused');
      expect(!refusedIn(nd, 'owner1', 'r9', CLEAN_D(), DAMAGED_MID()), 'R9: …the real Undo is allowed');
      // as in round 4: damage the lines put back did not carry is refused (O2: the walk closes the loop at G; D1h: B → C
      // was a parent line of C and would come back as a loop line only)
      savedIn(nd, 'o2', 'owner1', DAMAGED_MID(), CLEAN_D());
      const O2 = lines('x1', 'x2', 'e1', 'e2', 'e3', 'e5', 'e4');
      expect(refusedIn(nd, 'owner1', 'o2', CLEAN_D(), O2) && !!strukturaZhorsena(nd, DAMAGED_MID(), nd, O2, 'cs'),
        `O2: x1 and x2 put back at the front, where the walk closes the loop at G (${named(nd, O2)}), damage neither the stored map nor the map they came from had: refused, as kb-app refuses it on that map`);
      const D1H = lines('ch', 'hc', 'e1', 'e2', 'e3', 'x1');
      savedIn(nh, 'd1h', 'owner1', D1H, lines('ch', 'e1', 'e2', 'e3'));
      savedIn(nh, 'd1h', 'colleague1', lines('ch', 'e1', 'e2', 'e3'), lines('ch', 'e1', 'cb'));
      expect(refusedIn(nh, 'owner1', 'd1h', lines('ch', 'e1', 'cb'), lines('ch', 'e1', 'cb', 'x1')),
        `D1h: B → C was one of C's parent lines; back now it would only close a loop B → C → B (the walk names ${named(nh, lines('ch', 'e1', 'cb', 'x1'))}): refused`);

      // the Delete key (v1.18.4: a step goes with all its lines) on a step whose line damages the map, then Ctrl+Z, in
      // every order of the seven lines; and a hand delete of either line of the loop
      {
        let n = 0, stepRefused = 0, handRefused = 0, ex = '';
        for (const P of perms(DAMAGED_MID())) {
          n++;
          // the maps of the previous order leave the store (all maps together have a cap)
          if (n > 1) for (const old of ['B', 'C', 'F', 'G', 'e4', 'x2']) forgetRepairMap(app, (old.length === 1 ? 's' : 'l') + (n - 1) + old);
          for (const s of ['B', 'C', 'F', 'G']) {
            const id = `s${n}${s}`;
            const left = nd.filter((x) => x.id !== s);
            const kept = P.filter((e) => e.source !== s && e.target !== s);
            forgetRepairLines(app, rec(id, kept));
            noteRepairLines(app, rec(id, kept), rec(id, P), 'owner1', nd, P);
            const back = undoLines(P, kept, kept);
            if (!!strukturaZhorsena(left, kept, nd, back, 'cs') && !repairUndoAllowed(app, id, 'owner1', left, kept, nd, back)) { stepRefused++; if (!ex) ex = `Ctrl+Z of deleting step ${s} [${order(back)}]`; }
          }
          for (const gone of ['e4', 'x2']) {
            const id = `l${n}${gone}`;
            const kept = P.filter((e) => e.id !== gone);
            savedIn(nd, id, 'owner1', P, kept);
            const back = undoLines(P, kept, kept);
            if (refusedIn(nd, 'owner1', id, kept, back)) { handRefused++; if (!ex) ex = `Undo of deleting ${gone} [${order(back)}]`; }
          }
        }
        expect(stepRefused === 0, `in all ${n} orders of the seven lines, the Delete key on step B, C, F or G (the step with all its lines) and Ctrl+Z: allowed in all ${4 * n} (refused ${stepRefused}; ${ex || 'no exception'})`);
        expect(handRefused === 0, `in all ${n} orders, deleting F → G or G → F by hand and its Undo: allowed in all ${2 * n} (refused ${handRefused}; ${ex || 'no exception'})`);
      }

      // the record of the store: the kept lines go with their family; over the cap the oldest families lose theirs
      const fam = (at, k) => ({ damage: 'm:C', by: 'o', at, units: 1, keep: Array.from({ length: k }, (v, i) => JSON.stringify([`k${at}-${i}`, 'R', 'C'])) });
      const snapOf = (by, at) => ({ by, at, n: 2, mp: [], loops: [], self: [] }); // round 6: each save has its snapshot
      const n2 = normalizeRepairMemory([{ id: 'a', source: 'R', target: 'C', damage: 'm:C', by: 'o', at: 1 }, { id: 'b', source: 'R', target: 'C', damage: 'm:C', by: 'o', at: 2 }],
        [fam(1, 15000), fam(2, 10000)], [snapOf('o', 1), snapOf('o', 2)]);
      const keptCounts = n2.units.map((u) => (u.keep || []).length).join(',');
      expect(keptCounts === '0,10000' && n2.lines.length === 2 && REPAIR_MEMORY_MAX_KEEP === 20000,
        `[round 5: new in the memory] at most 20000 kept lines over the families of a map: the oldest family loses its kept lines, its lines stay (${keptCounts}; ${REPAIR_MEMORY_MAX_KEEP})`);
      const n3 = normalizeRepairMemory([{ id: 'x2', source: 'G', target: 'F', damage: '', by: 'o', at: 5 }], [{ damage: 'c:F', by: 'o', at: 5, units: 1, keep: [JSON.stringify(['e4', 'F', 'G'])] }], [snapOf('o', 5)]);
      expect(n3.lines.length === 1 && n3.units.length === 0, `a line with no family stays; a family without a line goes with its kept lines (${JSON.stringify(n3)})`);
    } catch (e) {
      expect(false, `[round 5] the checks of round 5 ran to the end (${String(e && e.message || e).slice(0, 200)})`);
    }

    // round 6 (on v1.18.4): a save that puts lines back may hold no damage per step that the map did not have right
    // before the person's EARLIEST detaching save of the lines put back (N1), and no line that another person remembers
    // (N2). The walk names a line into a step that already has a parent ("m:X") before it looks for a loop, so round 5 let
    // a line put back close a NEW loop with a line stored after the Repair (A1, A1c), and a kept line come back next to a
    // loop or a second parent the map never had (K5o, K5c, K5f); and the colleague's remembered D → C came back as a line
    // the owner's family kept (A3-last). Every detaching save keeps the damage per step of the map it was saved over (its
    // snapshot: the steps with two or more parent lines and how many, the loops, the lines to a step itself).
    const clockAtRound6 = clock; // the checks below move the clock; the lifetime checks after them count from here
    try {
      const nd = NODES_D();
      const ne = NODES_E();
      const refusedIn = (ns, userId, mapId, origEdges, edges, after = ns) => !!strukturaZhorsena(ns, origEdges, after, edges, 'cs')
        && !repairUndoAllowed(app, mapId, userId, ns, origEdges, after, edges);
      const savedIn = (ns, mapId, userId, from, to) => { forgetRepairLines(app, rec(mapId, to)); noteRepairLines(app, rec(mapId, to), rec(mapId, from), userId, ns, from); };
      const ruleSave = (mapId, to) => forgetRepairLines(app, rec(mapId, to)); // a rule's write: the model hook only, no note
      const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((q) => [x, ...q])));
      let seed = 20261224;
      const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
      const shuffled = (a) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = rnd(i + 1); [b[i], b[j]] = [b[j], b[i]]; } return b; };
      const dmg = (s) => JSON.stringify([s.mp, s.loops, s.self]);
      const atOf = (mapId, id) => (memory(mapId).find((x) => x.id === id) || {}).at;

      // (1) the damage per step against a definition of its own on random maps (lines to an id that is no card, lines to
      // a step itself, two copies of a line, a line without a valid end), and the same value in another order of the lines
      if (typeof repairNodeDamage !== 'function' || typeof repairDamageCovered !== 'function') {
        expect(false, '[round 6] helpers.js has repairNodeDamage and repairDamageCovered (the damage per step, whatever the order of the lines)');
      } else {
        let wrong = '', maps = 0;
        for (let m = 0; m < 400; m++) {
          const ids = ['R', 'a', 'b', 'c', 'd', 'e', 'zz'].slice(0, 2 + rnd(6));
          const es = [];
          for (let k = rnd(12); k > 0; k--) es.push({ id: 'l' + rnd(6), source: ids[rnd(ids.length)], target: ids[rnd(ids.length)] });
          if (rnd(5) === 0) es.push({ id: 'bad', source: '', target: ids[0] });
          const ok = es.filter((e) => typeof e.source === 'string' && typeof e.target === 'string' && e.source && e.target);
          const par = {};
          for (const e of ok) if (e.source !== e.target) par[e.target] = (par[e.target] || 0) + 1;
          const reach = (a, b) => {
            const seen = new Set([a]);
            const todo = [a];
            while (todo.length) {
              const x = todo.pop();
              if (x === b) return true;
              for (const e of ok) if (e.source === x && !seen.has(e.target)) { seen.add(e.target); todo.push(e.target); }
            }
            return false;
          };
          const ends = [...new Set(ok.flatMap((e) => [e.source, e.target]))].sort();
          const done = new Set();
          const loops = [];
          for (const x of ends) {
            if (done.has(x)) continue;
            const c = ends.filter((y) => reach(x, y) && reach(y, x));
            for (const y of c) done.add(y);
            if (c.length >= 2) loops.push(c);
          }
          loops.sort((p, q) => (p[0] < q[0] ? -1 : 1));
          const own = { mp: Object.keys(par).filter((x) => par[x] >= 2).sort().map((x) => [x, par[x]]), loops,
            self: [...new Set(ok.filter((e) => e.source === e.target).map((e) => e.source))].sort() };
          const got = repairNodeDamage(es);
          const other = repairNodeDamage(shuffled(es));
          maps++;
          if (wrong) continue;
          if (JSON.stringify(got) !== JSON.stringify(own)) wrong = `${JSON.stringify(es)}: ${JSON.stringify(got)} vs ${JSON.stringify(own)}`;
          else if (JSON.stringify(other) !== JSON.stringify(got)) wrong = `another order of ${JSON.stringify(es)} gives ${JSON.stringify(other)}`;
          else if (!repairDamageCovered(got, got)) wrong = `${JSON.stringify(es)} does not cover its own damage`;
        }
        expect(!wrong, `[round 6] the damage per step (the steps with two or more parent lines and how many, the loops of two or more steps, the lines to a step itself; every line with two ends counts, a card or not, as the walk counts it) agrees with a definition of its own on ${maps} random maps and does not depend on the order of the lines (${wrong.slice(0, 200) || 'no difference'})`);
        const cover = (now, was) => repairDamageCovered(repairNodeDamage(lines(...now)), repairNodeDamage(lines(...was)));
        expect(cover(['e1', 'e3', 'x1'], ['e1', 'e3', 'x1', 'dc']) && !cover(['e1', 'e3', 'x1', 'dc'], ['e1', 'e3', 'x1'])
          && cover(['e4', 'x2'], ['e4', 'x2', 'e3']) && !cover(['e1', 'e3', 'cb', 'x1'], ['e1', 'e2', 'e3', 'x1'])
          && !cover(['cd', 'da', 'e3', 'x1'], ['e1', 'e3', 'e2', 'x1']) && !cover(['e4', 'gh', 'hf', 'x2'], ['e4', 'x2'])
          && cover(['e4', 'gh', 'hf'], ['e4', 'gh', 'hf', 'x2']) && !cover(['e1', 'e3', 'x1', 'x3', 'e4', 'x2'], ['e1', 'e3', 'x1', 'e4', 'x2']),
        '[round 6] what covers what: fewer parent lines of C, a loop inside a loop of the map before; not a third parent of C, not a loop B → C → B or A → C → D → A the map before did not have, not a loop of F, G, H that is no part of a loop of the map before');
      }

      // (2) the snapshots in the memory: one per detaching save, shared by its records; it goes with the last record of its
      // save; a line detached again carries the snapshot of its latest detaching save
      savedIn(nodes, 's6', 'owner1', DAMAGED(), without(DAMAGED(), 'x2')); // the loop line G → F by hand
      clock += 1000;
      savedIn(nodes, 's6', 'owner1', without(DAMAGED(), 'x2'), CLEAN()); // then B → C
      expect(snaps('s6').length === 2 && dmg(snaps('s6')[0]) === '[[["C",2]],[["F","G"]],[]]' && dmg(snaps('s6')[1]) === '[[["C",2]],[],[]]'
        && atOf('s6', 'x2') === snaps('s6')[0].at && atOf('s6', 'x1') === snaps('s6')[1].at,
      `[round 6: new in the memory] two detaching saves keep two snapshots, each record the one of its own save (G → F: the map with the loop; B → C: the map without it) (${JSON.stringify(snaps('s6'))})`);
      ruleSave('s6', without(DAMAGED(), 'x2')); // B → C back in the stored map (any committed save)
      expect(snaps('s6').length === 1 && snaps('s6')[0].at === atOf('s6', 'x2'), `[round 6: new in the memory] the snapshot goes with the last record of its save (${JSON.stringify(snaps('s6'))})`);
      clock += 1000;
      const threeC = [...without(DAMAGED(), 'x2'), X3()];
      savedIn(nodes, 's6', 'owner1', threeC, without(threeC, 'x1')); // B → C detached again while C had three parent lines
      expect(snaps('s6').length === 2 && atOf('s6', 'x1') === snaps('s6')[1].at && dmg(snaps('s6')[1]) === '[[["C",3]],[],[]]',
        `[round 6: new in the memory] a line detached again carries the snapshot of its latest detaching save (C with three parent lines then) (${JSON.stringify(snaps('s6'))})`);
      const rOf = (id, at) => ({ id, source: 'B', target: 'C', damage: 'm:C', by: 'o', at });
      const sOf = (at, n) => ({ by: 'o', at, n, mp: [['C', 2]], loops: [], self: [] });
      const z1 = normalizeRepairMemory([rOf('a', 1), rOf('b', 2)], [{ damage: 'm:C', by: 'o', at: 1, units: 1, keep: [] }], [sOf(2, 20), sOf(3, 20)]);
      expect(z1.lines.map((x) => x.id).join(',') === 'a,b' && z1.units.map((u) => u.at).join(',') === '1' && (z1.snaps || []).map((s) => s.at).join(',') === '2',
        `[round 6: new in the memory] a record whose snapshot is gone stays (with its family's units: it keeps its line from other people) and a snapshot without a record goes (${JSON.stringify(z1)})`);
      const z2 = normalizeRepairMemory([rOf('a', 1), rOf('b', 2), rOf('c', 3)], [1, 2, 3].map((at) => ({ damage: 'm:C', by: 'o', at, units: 1, keep: [] })),
        [sOf(1, 100000), sOf(2, 100000), sOf(3, 100000)]);
      expect(REPAIR_MEMORY_MAX_SNAP === 262144 && (z2.snaps || []).map((s) => s.at).join(',') === '2,3' && z2.lines.map((x) => x.id).join(',') === 'a,b,c'
        && z2.units.map((u) => u.at).join(',') === '1,2,3',
      `[round 6: new in the memory] at most 262144 characters of snapshots per map: over it the oldest snapshot goes first, its records stay (${REPAIR_MEMORY_MAX_SNAP}; ${(z2.snaps || []).map((s) => s.at).join(',')}; ${z2.lines.map((x) => x.id).join(',')})`);
      {
        // the cap at work (stricter, never looser): the colleague deleted D → C by hand, then the owner the loop line
        // G → F; the colleague's snapshot is over the cap (made so here), the owner's is not. The colleague's D → C cannot
        // come back through the memory (no snapshot to compare with), and it stays the colleague's line: the owner's
        // Undo of G → F may not bring it along, not even where it damages nothing (C without A → C)
        const id = 'v6-cap';
        const s0 = lines('e1', 'e2', 'e5', 'e3', 'dc', 'e4', 'x2');
        clock += 1000;
        savedIn(nd, id, 'colleague1', s0, without(s0, 'dc'));
        clock += 1000;
        savedIn(nd, id, 'owner1', without(s0, 'dc'), without(s0, 'dc', 'x2'));
        const e = entry(id);
        const theirs = (e.snaps || []).find((s) => s.by === 'colleague1');
        if (theirs) theirs.n = REPAIR_MEMORY_MAX_SNAP;
        store.m.set(repairMemoryKey(id), JSON.stringify(e));
        const kept = readRepairMemory(store.m.get(repairMemoryKey(id)), clock);
        const stored = without(s0, 'dc', 'x2');
        const keptSnaps = kept.snaps || []; // (round 5 has none)
        expect(!!theirs && keptSnaps.map((s) => s.by).join(',') === 'owner1' && kept.lines.map((x) => `${x.by}:${x.id}`).sort().join(',') === 'colleague1:dc,owner1:x2',
          `[round 6: new in the memory] over the cap the colleague's older snapshot goes, the colleague's record of D → C stays (${keptSnaps.map((s) => s.by)}; ${kept.lines.map((x) => `${x.by}:${x.id}`)})`);
        expect(refusedIn(nd, 'colleague1', id, stored, without(s0, 'x2')), "[round 6: new in the memory] the colleague's Undo of D → C: its snapshot is gone, so it cannot restore: refused");
        expect(!refusedIn(nd, 'owner1', id, stored, without(s0, 'dc')), "the owner's Undo of G → F (its snapshot kept): allowed");
        expect(refusedIn(nd, 'owner1', id, stored, lines('e1', 'e2', 'e5', 'dc', 'e4', 'x2')),
          "[round 6: allowed in round 5] the owner's Undo of G → F with the colleague's D → C instead of A → C (D → C damages nothing there): D → C stays the colleague's line: refused");
      }

      // (3) the round-5 verifier's attacks, refused in every order of the lines of the save (K5f: 2000 random orders)
      const life = (tag, ns, start, steps) => { const id = 'v6-' + tag; let cur = start; for (const [who, to] of steps) { clock += 1000; savedIn(ns, id, who, cur, to); cur = to; } return { id, cur }; };
      const everyOrder = (ns, who, id, cur, body, max = 0) => {
        const orders = max ? Array.from({ length: max }, () => shuffled(body)) : perms(body);
        let no = 0, yes = '';
        for (const p of orders) { if (refusedIn(ns, who, id, cur, p)) no++; else if (!yes) yes = order(p); }
        return { n: orders.length, no, yes };
      };
      for (const [tag, ns, start, steps, body, label, max] of [
        ['K5o', nd, lines('e1', 'e3', 'e2', 'x1'), [['owner1', lines('e1', 'e3', 'e2')], ['owner1', lines('e1', 'e2')], ['owner1', lines('e2', 'cd', 'da')]], lines('e2', 'cd', 'da', 'x1', 'e3'),
          "K5o: after the repair the owner deleted A → C (a sound map) and hung A under D under C; B → C back with the kept A → C would close a NEW loop A → C → D → A (the walk names m:C)"],
        ['K5c', nd, lines('e1', 'e3', 'e2', 'x1'), [['owner1', lines('e1', 'e3', 'e2')], ['colleague1', lines('e2', 'cd', 'da')]], lines('e2', 'cd', 'da', 'x1', 'e3'),
          'K5c: the same, the colleague deleted A → C and hung A under D under C'],
        ['K5f', ne, lines('re', 'x1', 'e1', 'e5', 'fb', 'cf', 'ba', 'ab'), [['owner1', lines('re', 'x1', 'e1', 'e5', 'fb')], ['colleague1', lines('re', 'x1', 'e1', 'e5', 'df')]],
          lines('e5', 'x1', 'ba', 're', 'fb', 'ab', 'e1', 'cf', 'df'), 'K5f: C → F, B → A, A → B back with the kept F → B next to the colleague\'s D → F: F with two parent lines, which it never had', 2000],
        ['A1', nd, lines('e1', 'e2', 'e3', 'x1'), [['owner1', lines('e1', 'e2', 'e3')], ['owner1', lines('e1', 'e3', 'cb')]], lines('e1', 'e3', 'cb', 'x1'),
          "A1: the owner's second device hung B under C (A → C kept); B → C back would close a NEW loop B → C → B"],
        ['A1c', nd, lines('e1', 'e2', 'e3', 'x1'), [['owner1', lines('e1', 'e2', 'e3')], ['colleague1', lines('e1', 'e3', 'cb')]], lines('e1', 'e3', 'cb', 'x1'),
          'A1c: the same, the colleague hung B under C'],
        ['A3-last', nd, lines('e1', 'e2', 'e5', 'e3', 'x1', 'dc'), [['owner1', lines('e1', 'e2', 'e5', 'e3', 'dc')], ['colleague1', lines('e1', 'e2', 'e5', 'e3')]], lines('e1', 'e2', 'e5', 'x1', 'dc'),
          "A3-last: the owner deleted B → C, then the colleague D → C; the owner puts B → C back with the colleague's D → C (a line the owner's family kept) and without A → C: D → C is the colleague's to bring back"],
      ]) {
        const { id, cur } = life(tag, ns, start, steps);
        const r = everyOrder(ns, 'owner1', id, cur, body, max);
        expect(r.no === r.n, `[round 6: allowed in round 5] ${label}: refused in all ${r.n} ${max ? 'random ' : ''}orders of the lines of the save (refused ${r.no}${r.yes ? `; allowed [${r.yes}]` : ''})`);
      }
      {
        // N2 alone: the owner's own snapshot covers A3-last (C had three parent lines before the owner's delete), so only
        // the colleague's memory of D → C refuses it; the colleague may bring it back, and then the owner B → C
        const id = 'v6-A3-last';
        expect(repairDamageCovered && repairDamageCovered(repairNodeDamage(lines('e1', 'e2', 'e5', 'x1', 'dc')), repairNodeDamage(lines('e1', 'e2', 'e5', 'e3', 'x1', 'dc'))),
          '[round 6] A3-last: its damage per step lies within the owner\'s snapshot (C with three parent lines): N2 refuses it, not N1');
        expect(!refusedIn(nd, 'colleague1', id, lines('e1', 'e2', 'e5', 'e3'), lines('e1', 'e2', 'e5', 'e3', 'dc')), "A3: the colleague's own Undo of D → C is allowed");
        savedIn(nd, id, 'colleague1', lines('e1', 'e2', 'e5', 'e3'), lines('e1', 'e2', 'e5', 'e3', 'dc'));
        expect(!refusedIn(nd, 'owner1', id, lines('e1', 'e2', 'e5', 'e3', 'dc'), lines('e1', 'e2', 'e5', 'e3', 'x1', 'dc')), "A3: …and then the owner's Undo of B → C (C back to its three parent lines)");
      }

      // (4) A6-last is allowed (the map before the repair), in every order of its lines; its end state is reached by two
      // saves that are each allowed: the owner's own sound edit that hangs C under A again (the 13 Aug rule alone accepts
      // it), then the Undo of the repair
      {
        const A6 = lines('e1', 'e2', 'e5', 'e3', 'x1');
        const { id, cur } = life('A6', nd, A6, [['owner1', lines('e1', 'e2', 'e5', 'e3')], ['colleague1', lines('e1', 'e2', 'e5', 'dc')]]);
        expect(refusedIn(nd, 'owner1', id, cur, lines('e1', 'e2', 'e5', 'dc', 'e3', 'x1')), 'A6: B → C back with the kept A → C next to the colleague\'s D → C (C with three parent lines where it had two): refused');
        const r = everyOrder(nd, 'owner1', id, cur, A6);
        expect(r.no === 0, `A6-last: B → C back with the kept A → C and without D → C, the map before the repair: allowed in all ${r.n} orders (refused ${r.no})`);
        const two = life('A6t', nd, A6, [['owner1', lines('e1', 'e2', 'e5', 'e3')], ['colleague1', lines('e1', 'e2', 'e5', 'dc')]]);
        const step1 = lines('e1', 'e2', 'e5', 'e3');
        const sound = !strukturaZhorsena(nd, two.cur, nd, step1, 'cs');
        savedIn(nd, two.id, 'owner1', two.cur, step1);
        const undo = !refusedIn(nd, 'owner1', two.id, step1, A6);
        expect(sound && undo && keys(A6) === keys([...step1, ...lines('x1')]),
          `A6-last: the same end state through two allowed saves: the owner's sound edit that hangs C under A again (the 13 Aug rule alone ${sound ? 'accepts' : 'REFUSES'} it), then the Undo of the repair (${undo ? 'allowed' : 'REFUSED'})`);
      }

      // (5) the count of parent lines: C gets a third parent while the map is still damaged (the 13 Aug rule accepts it,
      // m:C is named already); the owner's Ctrl+Z of a hand-deleted loop line would leave C with three parent lines where
      // the map before the delete had two: refused (kb-app refuses that save too: the loop is new to its rule)
      {
        savedIn(nodes, 'v6-n1c', 'owner1', DAMAGED(), without(DAMAGED(), 'x2'));
        const plusX3 = [...without(DAMAGED(), 'x2'), X3()];
        const acceptedToday = !strukturaZhorsena(nodes, without(DAMAGED(), 'x2'), nodes, plusX3, 'cs');
        savedIn(nodes, 'v6-n1c', 'colleague1', without(DAMAGED(), 'x2'), plusX3);
        const undoX2 = undoLines(DAMAGED(), without(DAMAGED(), 'x2'), plusX3);
        expect(acceptedToday && !!strukturaZhorsena(nodes, plusX3, nodes, undoX2, 'cs') && refusedIn(nodes, 'owner1', 'v6-n1c', plusX3, undoX2),
          `[round 6: allowed in round 5] N1c: the owner deleted G → F by hand, the colleague added F → C, a third parent of C (the 13 Aug rule alone accepts it: ${acceptedToday}); the owner's Ctrl+Z [${order(undoX2)}] would leave C three parent lines where the map before the delete had two: refused`);
        savedIn(nodes, 'v6-n1d', 'owner1', DAMAGED(), without(DAMAGED(), 'x2'));
        expect(!refusedIn(nodes, 'owner1', 'v6-n1d', without(DAMAGED(), 'x2'), DAMAGED()), 'N1c control: the same Ctrl+Z without the third parent: allowed');
      }

      // (6) the snapshot of the EARLIEST detaching save among the lines put back: two lines detached one per save, both put
      // back in one save (a REST client; the editor sends two Undos, each allowed too)
      for (const [tag, firstGone, secondGone] of [['M5', 'x1', 'x2'], ['M5r', 'x2', 'x1']]) {
        const id = 'v6-' + tag;
        savedIn(nodes, id, 'owner1', DAMAGED(), without(DAMAGED(), firstGone));
        clock += 1000;
        savedIn(nodes, id, 'owner1', without(DAMAGED(), firstGone), CLEAN());
        expect(!refusedIn(nodes, 'owner1', id, CLEAN(), DAMAGED()),
          `${tag}: ${firstGone} then ${secondGone} detached one per save, both back in one save: allowed (the map before the earlier save had both damages; the later one had only ${secondGone === 'x1' ? 'the second parent of C' : 'the loop'})`);
        expect(!refusedIn(nodes, 'owner1', id, CLEAN(), without(DAMAGED(), firstGone)), `${tag}: …and the editor's first Undo (${secondGone} back) is allowed`);
      }
    } catch (e) {
      expect(false, `[round 6] the checks of round 6 ran to the end (${String(e && e.message || e).slice(0, 200)})`);
    } finally {
      clock = clockAtRound6;
    }

    // the lifetime
    clock += REPAIR_MEMORY_MS - 1000;
    expect(!refused('owner1', 'm1', CLEAN(), DAMAGED()), `still remembered just before the end of its lifetime (${REPAIR_MEMORY_MS / 3600000} h)`);
    clock += 2000;
    expect(refused('owner1', 'm1', CLEAN(), DAMAGED()), 'forgotten after its lifetime: the save is judged as before the fix');
    expect(REPAIR_MEMORY_MS === 24 * 3600000 && REPAIR_MEMORY_MAX === 2000, `lifetime 24 h, at most 2000 lines (the line limit of a map) (${REPAIR_MEMORY_MS} ms, ${REPAIR_MEMORY_MAX})`);

    // forgetting what is back in the stored map, whoever's save put it back; detaching again remembers again
    saved('m3', 'owner1', DAMAGED(), CLEAN());
    // the model hook does not know who saved: any committed save that holds x1 (here a colleague's) forgets it
    forgetRepairLines(app, rec('m3', [...CLEAN(), X1()]));
    expect(memory('m3').map((x) => x.id).join(',') === 'x2', `a line that is back in the stored map is forgotten, whoever's save put it back; the other stays (${memory('m3').map((x) => x.id).join(',')})`);
    forgetRepairLines(app, rec('m3', DAMAGED()));
    expect(!store.m.has(repairMemoryKey('m3')), 'when every line is back, the entry leaves the store');
    saved('m7', 'owner1', DAMAGED(), CLEAN());
    forgetRepairMap(app, 'm7');
    expect(!store.m.has(repairMemoryKey('m7')) && refused('owner1', 'm7', CLEAN(), DAMAGED()), 'a deleted map takes its remembered lines with it');
    saved('m3', 'owner1', DAMAGED(), CLEAN());
    expect(!refused('owner1', 'm3', CLEAN(), DAMAGED()), 'detached again = remembered again');
    saved('m3', 'owner1', DAMAGED(), CLEAN());
    expect(memory('m3').length === 2, 'detaching the same lines again does not double them');
    saved('m3', 'colleague1', DAMAGED(), CLEAN());
    expect(memory('m3').every((x) => x.by === 'colleague1') && memory('m3').length === 2 && refused('owner1', 'm3', CLEAN(), DAMAGED()),
      "a line detached again belongs to the person who detached it last (the colleague's detach replaces the owner's)");
    // C3: a line put back by the 13 Aug rule alone (C kept another second parent) is forgotten too
    const three = [...CLEAN(), X1(), X3(), X2()];
    saved('m5', 'owner1', three, three.filter((e) => e.id !== 'x1'));
    expect(memory('m5').map((x) => `${x.id} ${x.damage}`).join(',') === 'x1 m:C', `the owner deletes x1 while x3 stays a second parent of C: x1 is remembered (${memory('m5').map((x) => `${x.id} ${x.damage}`).join(',')})`);
    expect(!strukturaZhorsena(nodes, three.filter((e) => e.id !== 'x1'), nodes, three, 'cs'), 'its Undo passes the 13 Aug rule alone (C had a second parent already)');
    saved('m5', 'owner1', three.filter((e) => e.id !== 'x1'), three);
    expect(!store.m.has(repairMemoryKey('m5')), 'C3: …and x1, back in the stored map now, is forgotten');
    saved('m5', 'colleague1', three, CLEAN());
    expect(refused('owner1', 'm5', CLEAN(), [...CLEAN(), X1()]), "C3: after the colleague's repair the owner cannot put x1 back with the old memory");

    // the hot path
    let before = store.touched;
    forgetRepairLines(app, rec('m4', DAMAGED()));
    expect(store.touched - before === 1, `a save of a map with nothing remembered costs the model hook one read of the store (${store.touched - before} accesses)`);
    before = store.touched;
    noteRepairLines(app, rec('m4', DAMAGED()), rec('m4', DAMAGED()), 'owner1', nodes, DAMAGED());
    noteRepairLines(app, rec('m5', CLEAN()), rec('m5', CLEAN().slice(0, 3)), 'owner1', nodes, CLEAN().slice(0, 3));
    expect(store.touched === before, `a save with the same lines, or one that only adds a line, does not touch the store (${store.touched - before} accesses)`);
    let read = false;
    expect(detachedDamageLines(nodes, CLEAN(), () => { read = true; return []; }).length === 0 && !read,
      'a save of a map that was not damaged does not even read the saved lines (one walk of the tree rule over the stored ones)');

    // the cap: 2000 lines per map, the oldest go first
    const fan = (prefix, n) => { const out = []; for (let i = 0; i < n; i++) out.push({ id: prefix + i, source: 'R', target: 'C' }); return out; };
    const base = [{ id: 'p', source: 'A', target: 'C' }];
    saved('m9', 'owner1', [...base, ...fan('d', 1500)], base);
    clock += 1000;
    saved('m9', 'owner1', [...base, ...fan('f', 600)], base);
    const kept = memory('m9');
    expect(kept.length === 2000 && kept[0].id === 'd100' && kept[kept.length - 1].id === 'f599', `at most 2000 lines are remembered per map, the oldest go first (${kept.length}, first ${(kept[0] || {}).id})`);
    expect(units('m9').map((u) => u.units).join(',') === '1400,600', `…and the first family keeps no more units than its 1400 lines left (${units('m9').map((u) => u.units).join(',')})`);

    // ---------- the limits of the memory (v1.18.8; the checks marked [round 7: …]) ----------
    // Every check runs on its own: helpers that lack something a check needs fail that check, not the ones after it.
    const r7 = (label, fn) => {
      let r;
      try { r = fn(); } catch (e) { r = { ok: false, note: `threw ${String((e && e.message) || e).slice(0, 160)}` }; }
      if (typeof r === 'boolean') r = { ok: r, note: '' };
      expect(r.ok === true, `${label}${r.note ? ` (${r.note})` : ''}`);
    };
    const savedOn = (ns, mapId, userId, from, to, a = app) => { forgetRepairLines(a, rec(mapId, to)); noteRepairLines(a, rec(mapId, to), rec(mapId, from), userId, ns, from); };
    const refusedOn = (ns, userId, mapId, from, to, a = app) => !!strukturaZhorsena(ns, from, ns, to, 'cs') && !repairUndoAllowed(a, mapId, userId, ns, from, ns, to);
    const rawOf = (mapId, s = store) => s.m.get(repairMemoryKey(mapId)) || '';
    const INDEX = REPAIR_MEMORY_INDEX || 'map:repair-index'; // (code without the limits has no index)
    const indexRows = (s = store) => { try { return JSON.parse(s.m.get(INDEX) || 'null') || {}; } catch (e) { return {}; } };
    const indexTotal = (rows) => Object.keys(rows).reduce((t, id) => t + rows[id][0] + id.length + 48, 0);
    const shortId = (i) => (String(i).length > 24 ? `${String(i).slice(0, 4)}…(${String(i).length})` : String(i));
    const ns5 = (...ids) => [NODES()[0], ...ids.map((id) => card(id, 0, 0))];
    // the other person's save that writes the entry between a read and a setFunc (a lost race): one more record
    const racer = (s, key, count) => {
      let left = count, n = 0;
      return (k) => {
        if (k !== key || left <= 0) return;
        left--; n++;
        const e = JSON.parse(s.m.get(k) || '{"lines":[],"units":[],"snaps":[]}');
        e.lines.push({ id: 'z' + n, source: 'R', target: 'C', damage: '', by: 'colleague1', at: clock });
        s.m.set(k, JSON.stringify(e));
      };
    };

    r7('[round 7: allowed in round 6] QUAL-2: a line whose id holds U+0001 ("x\\u0001P": Q → C, never detached) is not the remembered line x ("P\\u0001Q" → C): refused', () => {
      const S = '\u0001';
      const ns = ns5('A', 'B', 'Q', 'C');
      const base = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: 'B' }, { id: 'e3', source: 'A', target: 'C' }, { id: 'eq', source: 'R', target: 'Q' }];
      const x = { id: 'x', source: 'P' + S + 'Q', target: 'C' };
      const crafted = { id: 'x' + S + 'P', source: 'Q', target: 'C' };
      savedOn(ns, 'r7-key', 'owner1', [...base, x], base);
      const remembered = memory('r7-key').some((r) => r.id === 'x' && r.source === 'P' + S + 'Q');
      const control = refusedOn(ns, 'owner1', 'r7-key', base, [...base, { id: 'y', source: 'Q', target: 'C' }]);
      const refusedCrafted = refusedOn(ns, 'owner1', 'r7-key', base, [...base, crafted]);
      const keysDiffer = repairLineKey(x) !== repairLineKey(crafted);
      return { ok: remembered && control && refusedCrafted && keysDiffer,
        note: `x remembered ${remembered}, a new second parent y: Q → C refused ${control}, the crafted line refused ${refusedCrafted}, the two keys differ ${keysDiffer}` };
    });

    r7('[round 7: allowed in round 6] a detached line whose id has 201 characters is not remembered, so its Undo is refused as before the fix; with 200 characters it is remembered and its Undo is allowed', () => {
      const big = (n) => ({ id: 'x1' + 'a'.repeat(n - 2), source: 'B', target: 'C' });
      const d201 = [...CLEAN(), big(201), X2()], d200 = [...CLEAN(), big(200), X2()];
      clock += 1000;
      savedOn(nodes, 'r7-l201', 'owner1', d201, CLEAN());
      savedOn(nodes, 'r7-l200', 'owner1', d200, CLEAN());
      const r201 = refusedOn(nodes, 'owner1', 'r7-l201', CLEAN(), d201);
      const r200 = refusedOn(nodes, 'owner1', 'r7-l200', CLEAN(), d200);
      const m201 = memory('r7-l201').map((x) => x.id), m200 = memory('r7-l200').map((x) => x.id);
      return { ok: r201 && !r200 && m201.join(',') === 'x2' && m200.length === 2,
        note: `201: the Undo refused ${r201}, remembered [${m201.map(shortId)}]; 200: the Undo refused ${r200}, remembered [${m200.map(shortId)}]` };
    });

    r7('[round 7: allowed in round 6] a detached line whose source or target id has 201 characters is not remembered either (nor the family named after such a target): its Undo is refused as before the fix', () => {
      const LB = 'B' + 'b'.repeat(200), LC = 'C' + 'c'.repeat(200);
      const nsS = ns5('A', LB, 'C');
      const sS = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: LB }, { id: 'e3', source: 'A', target: 'C' }];
      const xS = { id: 'x1', source: LB, target: 'C' };
      const nsT = ns5('A', 'B', LC);
      const sT = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: 'B' }, { id: 'e3', source: 'A', target: LC }];
      const xT = { id: 'x1', source: 'B', target: LC };
      clock += 1000;
      savedOn(nsS, 'r7-src', 'owner1', [...sS, xS], sS);
      savedOn(nsT, 'r7-tgt', 'owner1', [...sT, xT], sT);
      const rS = refusedOn(nsS, 'owner1', 'r7-src', sS, [...sS, xS]);
      const rT = refusedOn(nsT, 'owner1', 'r7-tgt', sT, [...sT, xT]);
      return { ok: rS && rT && memory('r7-src').length === 0 && memory('r7-tgt').length === 0 && units('r7-tgt').length === 0,
        note: `a long source: refused ${rS}, ${memory('r7-src').length} records; a long target: refused ${rT}, ${memory('r7-tgt').length} records, ${units('r7-tgt').length} families` };
    });

    r7('[round 7: new in the memory] a kept line whose id, source or target is longer than 200 characters is not among the lines its family kept', () => {
      const LG = 'L' + 'g'.repeat(200);
      const ns = [...NODES(), card(LG, 0, 0)];
      const st = [...CLEAN(), { id: 'rl', source: 'R', target: LG }, X1(), { id: 'xl', source: LG, target: 'C' }];
      clock += 1000;
      savedOn(ns, 'r7-keep', 'owner1', st, st.filter((e) => e.id !== 'x1'));
      const fam = units('r7-keep').find((u) => u.damage === 'm:C');
      const kept = fam ? fam.keep.map(idOfKey).sort() : [];
      return { ok: !!fam && kept.join(',') === 'e3' && memory('r7-keep').map((x) => x.id).join(',') === 'x1',
        note: `the family m:C kept [${kept.map(shortId)}], remembered [${memory('r7-keep').map((x) => shortId(x.id))}]` };
    });

    r7('[round 7: allowed in round 6] a loop family named after a step whose id has 201 characters is not remembered: its line Y → W is remembered with no family (no units), so its Undo is refused as before the fix', () => {
      const Z = 'Z' + 'z'.repeat(200);
      const ns = ns5(Z, 'Y', 'W');
      // the walk closes the loop Z → Y → W → Z at Z (c:Z…)
      const st = [{ id: 'l1', source: Z, target: 'Y' }, { id: 'l3', source: 'Y', target: 'W' }, { id: 'l2', source: 'W', target: Z }];
      const after = st.filter((e) => e.id !== 'l3');
      clock += 1000;
      savedOn(ns, 'r7-fam', 'owner1', st, after);
      const m = memory('r7-fam').map((x) => `${x.id} ${shortId(x.damage)}`).join(',');
      const r = refusedOn(ns, 'owner1', 'r7-fam', after, st);
      return { ok: m === 'l3 ' && units('r7-fam').length === 0 && r, note: `remembered [${m}], ${units('r7-fam').length} families, the Undo refused ${r}` };
    });

    r7('[round 7: new in the memory] an entry written before the keys were JSON text (U+0001 in its kept lines) loads, and its kept lines match no line any more: the stale Undo that needs A → C as a kept line is refused (stricter), the same Undo over an entry of today is allowed', () => {
      // the owner repairs, the colleague removes A → C, the owner's editor (not reloaded) sends its Undo with A → C in it
      clock += 1000;
      savedOn(nodes, 'r7-new', 'owner1', DAMAGED(), CLEAN());
      savedOn(nodes, 'r7-new', 'colleague1', CLEAN(), only('e1', 'e2', 'e4'));
      const today = !refusedOn(nodes, 'owner1', 'r7-new', only('e1', 'e2', 'e4'), DAMAGED());
      savedOn(nodes, 'r7-old', 'owner1', DAMAGED(), CLEAN());
      const e = entry('r7-old');
      for (const u of e.units || []) {
        u.keep = (u.keep || []).map((k) => { try { const a = JSON.parse(k); return Array.isArray(a) ? a.join('\u0001') : k; } catch (err) { return k; } });
      }
      store.m.set(repairMemoryKey('r7-old'), JSON.stringify(e));
      const loaded = readRepairMemory(store.m.get(repairMemoryKey('r7-old')), clock);
      savedOn(nodes, 'r7-old', 'colleague1', CLEAN(), only('e1', 'e2', 'e4'));
      const old = refusedOn(nodes, 'owner1', 'r7-old', only('e1', 'e2', 'e4'), DAMAGED());
      return { ok: today && loaded.lines.length === 2 && loaded.units.length === 2 && old,
        note: `over today's entry allowed ${today}; the old entry loads with ${loaded.lines.length} lines and ${loaded.units.length} families, the Undo refused ${old}` };
    });

    // SEC-4 (the 2000 records of a map shared by everyone on it)
    const FLOOD_E = () => [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: 'B' }, { id: 'e3', source: 'A', target: 'C' }];
    r7("[round 7: refused in round 6] SEC-4: the owner deletes B → C; a colleague adds 1990 parent lines into X and removes them, twice; the colleague's own oldest records make room, never the owner's: the owner's Undo of B → C is still allowed", () => {
      const ns = ns5('A', 'B', 'C', 'X');
      const e = [...FLOOD_E(), { id: 'e4', source: 'A', target: 'X' }];
      const x1 = { id: 'x1', source: 'B', target: 'C' }, x2 = { id: 'x2', source: 'B', target: 'X' };
      const after = [...e, x2];
      clock += 1000;
      savedOn(ns, 'r7-flood', 'owner1', [...e, x1, x2], after);
      for (const round of ['f', 'g']) {
        const extra = [];
        for (let i = 0; i < 1990; i++) extra.push({ id: round + i, source: 'R', target: 'X' });
        clock += 1000;
        savedOn(ns, 'r7-flood', 'colleague1', after, [...after, ...extra]);
        clock += 1000;
        savedOn(ns, 'r7-flood', 'colleague1', [...after, ...extra], after);
      }
      const m = memory('r7-flood');
      const allowed = !refusedOn(ns, 'owner1', 'r7-flood', after, [...e, x1, x2]);
      const mine = m.filter((x) => x.by === 'owner1').map((x) => x.id).join(',');
      const theirs = m.filter((x) => x.by === 'colleague1');
      const newest = (theirs[theirs.length - 1] || {}).id;
      return { ok: allowed && m.length <= 2000 && mine === 'x1' && newest === 'g1989' && theirs[0].id !== 'f0',
        note: `the owner's Undo allowed ${allowed}; ${m.length} records: the owner's [${mine}], the colleague's ${theirs.length} (oldest ${(theirs[0] || {}).id}, newest ${newest})` };
    });

    r7("[round 7: new in the memory] the characters per map: the colleague's two floods of 450 lines with ids of 190 characters into a step whose id has 190 characters; over 524288 characters the colleague's own oldest records make room, the owner's record stays and the owner's Undo is allowed", () => {
      const X = 'X' + 'x'.repeat(189);
      const big = (p) => p + '-' + 'y'.repeat(189 - p.length);
      const ns = ns5('A', 'B', 'C', X);
      const e = [...FLOOD_E(), { id: 'e4', source: 'A', target: X }];
      const x1 = { id: 'x1', source: 'B', target: 'C' }, x2 = { id: 'x2', source: 'B', target: X };
      const after = [...e, x2];
      clock += 1000;
      savedOn(ns, 'r7-bytes', 'owner1', [...e, x1, x2], after);
      for (const round of ['f', 'g']) {
        const extra = [];
        for (let i = 0; i < 450; i++) extra.push({ id: big(round + i), source: 'R', target: X });
        clock += 1000;
        savedOn(ns, 'r7-bytes', 'colleague1', after, [...after, ...extra]);
        clock += 1000;
        savedOn(ns, 'r7-bytes', 'colleague1', [...after, ...extra], after);
      }
      const len = rawOf('r7-bytes').length;
      const m = memory('r7-bytes');
      const theirs = m.filter((x) => x.by === 'colleague1');
      const allowed = !refusedOn(ns, 'owner1', 'r7-bytes', after, [...e, x1, x2]);
      const newest = (theirs[theirs.length - 1] || {}).id || '';
      return { ok: len <= 524288 && allowed && m.some((x) => x.by === 'owner1' && x.id === 'x1') && newest.startsWith('g449-') && theirs.length < 900 && theirs.length > 700,
        note: `the entry has ${len} characters; the owner's Undo allowed ${allowed}; the colleague keeps ${theirs.length} of 900 records (newest ${shortId(newest)})` };
    });

    r7("[round 7: new in the memory] one save whose new records alone do not fit into 524288 characters (1500 lines with ids of 190 characters): only as many of its newest records as fit are kept, the owner's earlier record stays", () => {
      const X = 'X' + 'x'.repeat(189);
      const big = (p) => p + '-' + 'y'.repeat(189 - p.length);
      const ns = ns5('A', 'B', 'C', X);
      const e = [...FLOOD_E(), { id: 'e4', source: 'A', target: X }];
      const x1 = { id: 'x1', source: 'B', target: 'C' }, x2 = { id: 'x2', source: 'B', target: X };
      const after = [...e, x2];
      clock += 1000;
      savedOn(ns, 'r7-one', 'owner1', [...e, x1, x2], after);
      const extra = [];
      for (let i = 0; i < 1500; i++) extra.push({ id: big('h' + i), source: 'R', target: X });
      clock += 1000;
      savedOn(ns, 'r7-one', 'colleague1', [...after, ...extra], after);
      const len = rawOf('r7-one').length;
      const m = memory('r7-one');
      const theirs = m.filter((x) => x.by === 'colleague1').map((x) => x.id);
      const n = theirs.length;
      const lastOnes = n > 0 && theirs[0] === big('h' + (1500 - n)) && theirs[n - 1] === big('h1499');
      return { ok: len <= 524288 && n > 0 && n < 1500 && lastOnes && m.some((x) => x.by === 'owner1' && x.id === 'x1'),
        note: `the entry has ${len} characters; ${n} of the 1500 records kept (${shortId(theirs[0])} … ${shortId(theirs[n - 1])}); the owner's record kept ${m.some((x) => x.by === 'owner1')}` };
    });

    r7('[round 7: new in the memory] SEC-1: 60 cycles of adding and removing a parent line of X while a line with an id of 1 MB stays in the map, and 60 cycles with a line of a 1 MB id each time: every entry stays within 524288 characters and the index within its cap', () => {
      const ns = ns5('A', 'B', 'X');
      const legacy = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: 'B' }, { id: 'e3', source: 'A', target: 'X' }, { id: 'x1', source: 'B', target: 'X' }];
      const runs = [
        { id: 'r7-sec1a', base: [...legacy, { id: 'p' + 'a'.repeat(1 << 20), source: 'R', target: 'X' }], line: (i) => ({ id: 's' + i, source: 'B', target: 'X' }) },
        { id: 'r7-sec1b', base: legacy, line: (i) => ({ id: 's' + i + '-' + 'b'.repeat(1 << 20), source: 'B', target: 'X' }) },
      ];
      const notes = [];
      let ok = true;
      for (const run of runs) {
        let max = 0, done = 0;
        for (let i = 1; i <= 60; i++) {
          const si = run.line(i);
          clock += 1000;
          savedOn(ns, run.id, 'colleague1', run.base, [...run.base, si]);
          clock += 1000;
          savedOn(ns, run.id, 'colleague1', [...run.base, si], run.base);
          max = Math.max(max, rawOf(run.id).length);
          if (max > 524288) break; // (code without the limits grows by about 1 MB a cycle: stop before it does more)
          done = i;
        }
        const rows = indexRows();
        const row = rows[run.id];
        const rowOk = rawOf(run.id) ? !!row && row[0] === rawOf(run.id).length : !row;
        ok = ok && done === 60 && max <= 524288 && rowOk;
        notes.push(`${run.id}: ${done} cycles, the largest entry ${max} characters, its row ${JSON.stringify(row || null)}`);
      }
      const rows = indexRows();
      const indexLen = (store.m.get(INDEX) || '').length;
      ok = ok && indexTotal(rows) <= 8388608 && indexLen > 0 && indexLen < 80 * Object.keys(rows).length;
      notes.push(`the index: ${indexLen} characters for ${Object.keys(rows).length} maps, counted ${indexTotal(rows)}`);
      return { ok, note: notes.join('; ') };
    });

    r7('[round 7: new in the memory] the model hook does not write the entry for a save that brings nothing of the memory back while nothing in it has expired; it writes once a line came back or a record expired', () => {
      clock += 1000;
      savedOn(nodes, 'r7-hot', 'owner1', DAMAGED(), CLEAN());
      let w = store.writes;
      forgetRepairLines(app, rec('r7-hot', only('e1', 'e2', 'e3', 'e4')));
      const nothing = store.writes - w;
      w = store.writes;
      forgetRepairLines(app, rec('r7-hot', [...CLEAN(), X1()]));
      const back = store.writes - w;
      const t0 = clock;
      savedOn(nodes, 'r7-exp', 'owner1', DAMAGED(), DAMAGED().filter((e) => e.id !== 'x1'));
      clock = t0 + REPAIR_MEMORY_MS - 60000;
      savedOn(nodes, 'r7-exp', 'owner1', DAMAGED().filter((e) => e.id !== 'x1'), CLEAN());
      clock = t0 + REPAIR_MEMORY_MS + 1000; // the record of x1 has expired, the one of x2 has not
      w = store.writes;
      forgetRepairLines(app, rec('r7-exp', CLEAN()));
      const expired = store.writes - w;
      const left = memory('r7-exp').map((x) => x.id).join(',');
      return { ok: nothing === 0 && back > 0 && expired > 0 && left === 'x2', note: `writes: nothing back ${nothing}, a line back ${back}, a record expired ${expired} (left [${left}])` };
    });

    r7('[round 7: new in the memory] a lost race (another save wrote the entry between the read and the swap): the save reads and computes again outside the lock, and the entry holds both saves', () => {
      const s = makeStore();
      const a = { store: () => s };
      const key = repairMemoryKey('r7-race');
      s.race = racer(s, key, 1);
      s.calls = [];
      clock += 1000;
      savedOn(nodes, 'r7-race', 'owner1', DAMAGED(), CLEAN(), a);
      const got = (JSON.parse(s.m.get(key) || '{}').lines || []).map((x) => `${x.by}:${x.id}`).sort().join(',');
      const swaps = s.calls.filter((c) => c.key === key);
      const json = s.calls.reduce((t, c) => t + c.json, 0);
      return { ok: got === 'colleague1:z1,owner1:x1,owner1:x2' && swaps.length === 2 && json === 0 && s.nested === 0,
        note: `the entry holds [${got}]; ${swaps.length} setFunc calls on it, JSON calls inside the lock ${json}, store calls inside ${s.nested}` };
    });

    r7('[round 7: new in the memory] three lost races in a row: the entry is computed under the lock as the last resort (JSON only in that fourth callback, no store call in it), and it holds all the saves', () => {
      const s = makeStore();
      const a = { store: () => s };
      const key = repairMemoryKey('r7-race3');
      s.race = racer(s, key, 3);
      s.calls = [];
      clock += 1000;
      savedOn(nodes, 'r7-race3', 'owner1', DAMAGED(), CLEAN(), a);
      const got = (JSON.parse(s.m.get(key) || '{}').lines || []).map((x) => `${x.by}:${x.id}`).sort().join(',');
      const swaps = s.calls.filter((c) => c.key === key);
      const others = s.calls.filter((c) => c.key !== key).reduce((t, c) => t + c.json, 0);
      return { ok: got === 'colleague1:z1,colleague1:z2,colleague1:z3,owner1:x1,owner1:x2' && swaps.length === 4 && swaps.slice(0, 3).every((c) => c.json === 0)
        && swaps[3].json > 0 && others === 0 && s.nested === 0,
      note: `the entry holds [${got}]; JSON calls inside each setFunc on it: ${swaps.map((c) => c.json).join(',')}; on the index ${others}; store calls inside ${s.nested}` };
    });

    r7('[round 7: new in the memory] a lost race on the index: the row another save wrote meanwhile stays, and the row of this map is added, with no JSON inside the lock', () => {
      const s = makeStore();
      const a = { store: () => s };
      let left = 1;
      s.race = (k) => {
        if (k !== INDEX || left <= 0) return;
        left--;
        const rows = JSON.parse(s.m.get(k) || '{}');
        rows.other = [100, clock, clock];
        s.m.set(k, JSON.stringify(rows));
      };
      s.calls = [];
      clock += 1000;
      savedOn(nodes, 'r7-irace', 'owner1', DAMAGED(), CLEAN(), a);
      const rows = indexRows(s);
      const json = s.calls.reduce((t, c) => t + c.json, 0);
      const own = rows['r7-irace'];
      return { ok: !!rows.other && !!own && own[0] === rawOf('r7-irace', s).length && json === 0 && s.nested === 0,
        note: `the rows ${Object.keys(rows).join(',')}; the row of the map ${JSON.stringify(own || null)}; JSON calls inside the lock ${json}` };
    });

    r7('[round 7: new in the memory] a deleted map, and an entry whose last lines came back, leave the index too', () => {
      clock += 1000;
      savedOn(nodes, 'r7-del', 'owner1', DAMAGED(), CLEAN());
      savedOn(nodes, 'r7-back', 'owner1', DAMAGED(), CLEAN());
      const had = !!indexRows()['r7-del'] && !!indexRows()['r7-back'];
      forgetRepairMap(app, 'r7-del');
      clock += 1000;
      savedOn(nodes, 'r7-back', 'owner1', CLEAN(), DAMAGED());
      const rows = indexRows();
      const gone = !rows['r7-del'] && !rows['r7-back'] && !store.m.has(repairMemoryKey('r7-del')) && !store.m.has(repairMemoryKey('r7-back'));
      return { ok: had && gone, note: `the rows were there ${had}; entries and rows gone ${gone}` };
    });

    // the cap of all maps: a store of its own (store.m starts empty here), so that only these maps count
    r7('[round 7: new in the memory] all maps together: over 8388608 characters the entries of the least recently written maps go first (a map written again moves to the end), never the map just written; the index stays small', () => {
      store.m.clear();
      const X = 'X' + 'x'.repeat(189);
      const ns = ns5('A', X);
      const base = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'A', target: X }];
      const fan = (p) => { const out = []; for (let i = 0; i < 1000; i++) out.push({ id: `${p}${i}-${'y'.repeat(180)}`, source: 'R', target: X }); return out; };
      const order = [];
      const write = (id, p) => { clock += 1000; savedOn(ns, id, 'owner1', [...base, ...fan(p)], base); if (order.includes(id)) order.splice(order.indexOf(id), 1); order.push(id); };
      let justWritten = true;
      for (let m = 1; m <= 20; m++) {
        write('g' + m, 'd');
        justWritten = justWritten && store.m.has(repairMemoryKey('g' + m));
        if (m === 10) write('g1', 'h');
      }
      const present = order.filter((id) => store.m.has(repairMemoryKey(id)));
      const goneIds = order.filter((id) => !store.m.has(repairMemoryKey(id)));
      const rows = indexRows();
      const real = present.reduce((t, id) => t + rawOf(id).length + id.length + 48, 0);
      const suffix = present.join(',') === order.slice(order.length - present.length).join(',');
      const sameRows = Object.keys(rows).sort().join(',') === present.slice().sort().join(',');
      const indexLen = (store.m.get(INDEX) || '').length;
      return { ok: goneIds.length > 0 && suffix && justWritten && present.includes('g1') && !present.includes('g2') && real <= 8388608 && indexTotal(rows) <= 8388608
        && sameRows && indexLen < 80 * present.length,
      note: `gone [${goneIds.join(',')}], kept ${present.length} maps (${real} characters with their rows), the index ${indexLen} characters, its rows match the entries ${sameRows}` };
    });

    const entryCount = () => [...store.m.keys()].filter((k) => k.startsWith('map:repair:')).length;
    r7('[round 7: new in the memory] when the index is written, the entries whose newest record has expired go from the store with their rows', () => {
      const before = entryCount();
      clock += REPAIR_MEMORY_MS + 1000;
      savedOn(nodes, 'r7-late', 'owner1', DAMAGED(), CLEAN());
      const left = [...store.m.keys()].filter((k) => k.startsWith('map:repair:'));
      const rows = Object.keys(indexRows());
      return { ok: before > 0 && left.join(',') === repairMemoryKey('r7-late') && rows.join(',') === 'r7-late',
        note: `${before} entries before, after a day the store keeps [${left.join(',')}] and the index [${rows.join(',')}]` };
    });

    r7('[round 7: new in the memory] at most 1024 maps keep an entry: over it the least recently written go, so the index stays within 64 KB', () => {
      store.m.clear();
      for (let m = 1; m <= 1100; m++) { clock += 10; savedOn(nodes, 'c' + m, 'owner1', DAMAGED(), CLEAN()); }
      const left = [...store.m.keys()].filter((k) => k.startsWith('map:repair:'));
      const rows = indexRows();
      const indexLen = (store.m.get(INDEX) || '').length;
      return { ok: left.length === 1024 && !store.m.has(repairMemoryKey('c76')) && store.m.has(repairMemoryKey('c77')) && store.m.has(repairMemoryKey('c1100'))
        && Object.keys(rows).length === 1024 && indexLen <= 65536,
      note: `${left.length} entries of 1100 maps (c76 kept ${store.m.has(repairMemoryKey('c76'))}, c77 kept ${store.m.has(repairMemoryKey('c77'))}), the index ${indexLen} characters` };
    });

    // ---------- the bounds of one save, other people's snapshots, the rows of the index (the checks marked [round 8: …]) ----------
    // Each check has a store of its own (the store above keeps counting for the SEC-2 check at the end of part 1).
    const own = () => {
      const s = makeStore();
      const removeIt = s.remove;
      s.beforeRemove = null; // (key) → runs right before a removal, as another request
      s.remove = (k) => { if (s.beforeRemove) s.beforeRemove(k); removeIt(k); };
      return { s, a: { store: () => s } };
    };
    const rawIn = (s, mapId) => s.m.get(repairMemoryKey(mapId)) || '';
    const entryIn = (s, mapId) => { try { return JSON.parse(rawIn(s, mapId) || '{}'); } catch (e) { return {}; } };
    const keysIn = (o) => Object.keys(o || {}).length;
    // another request right before a setFunc: `pick(key, n)` (n = the setFunc calls on that key so far) returns what it
    // runs, or null; the requests it runs are not watched themselves
    const inject = (s, pick) => {
      const per = {};
      const hook = (k) => {
        per[k] = (per[k] || 0) + 1;
        const run = pick(k, per[k]);
        if (!run) return;
        s.race = null;
        try { run(); } finally { s.race = hook; }
      };
      s.race = hook;
    };
    // every row of the index names an entry and counts its characters, and every entry has its row
    const rowsMatch = (s) => {
      const rows = indexRows(s);
      const keys = [...s.m.keys()].filter((k) => k.startsWith('map:repair:') && s.m.get(k) !== null && s.m.get(k) !== undefined);
      const bad = [];
      for (const k of keys) { const id = k.slice('map:repair:'.length); if (!rows[id] || rows[id][0] !== s.m.get(k).length) bad.push(`${shortId(id)}: entry ${s.m.get(k).length}, row ${rows[id] ? rows[id][0] : 'none'}`); }
      for (const id of Object.keys(rows)) if (!keys.includes(repairMemoryKey(id))) bad.push(`${shortId(id)}: row without an entry`);
      return { ok: bad.length === 0, note: bad.slice(0, 3).join('; ') || 'every row matches its entry' };
    };
    // a legacy map with n loop keys: R → s0 → s1 → … → s(n-1) (the tree), s(n-1) → s0 (one loop through every step) and
    // a line to itself on every step; Repair keeps the tree
    const loopMap = (n) => {
      const ns = [NODES()[0]];
      for (let i = 0; i < n; i++) ns.push(card('s' + i, 0, 0));
      const tree = [{ id: 't0', source: 'R', target: 's0' }];
      for (let i = 1; i < n; i++) tree.push({ id: 't' + i, source: 's' + (i - 1), target: 's' + i });
      const damage = [{ id: 'back', source: 's' + (n - 1), target: 's0' }];
      for (let i = 0; i < n; i++) damage.push({ id: 'self' + i, source: 's' + i, target: 's' + i });
      return { ns, tree, damage, all: [...tree, ...damage] };
    };
    const overBounds = (n, label) => {
      const { s, a } = own();
      const m = loopMap(n);
      const t0 = realNow();
      const d = detachedDamageLines(m.ns, m.all, m.tree, m.ns);
      const ms = realNow() - t0;
      const named = d.over ? keysIn(d.over) : 0;
      const built = `detachedDamageLines: ${d.length} records, ${keysIn(d.keep)} families, ${named} detached lines named, ${ms} ms`;
      // a result that large is not stored here (the store would only grow further)
      if (d.length > REPAIR_MEMORY_MAX) return { ok: false, note: built };
      savedOn(m.ns, label, 'owner1', m.all, m.tree, a);
      const e = entryIn(s, label);
      const undoRefused = refusedOn(m.ns, 'owner1', label, m.tree, m.all, a);
      return { ok: d.length === 0 && keysIn(d.units) === 0 && keysIn(d.keep) === 0 && named === n + 1 && ms < 1000
        && (e.lines || []).length === 0 && (e.units || []).length === 0 && (e.snaps || []).length === 0 && e.evicted > 0 && undoRefused && s.nested === 0,
      note: `${built}; the entry: ${(e.lines || []).length} records, ${(e.snaps || []).length} snapshots, marker ${e.evicted > 0 ? 'set' : 'not set'}; the owner's Undo of the Repair refused ${undoRefused}` };
    };
    r7('[round 8: new in the memory] R11: Repair of a legacy map with 500 loop keys (a line to itself on each of 500 steps, one loop through all of them) builds nothing large: no record and no family (the code before this fix built 250501 records), within a second; the map is not remembered, its marker is set and the Undo of the Repair is refused',
      () => overBounds(500, 'r8-500'));
    r7('[round 8: new in the memory] R11: the same with 999 loop keys (the code before this fix built 999001 records): no record, no family, within a second; not remembered, the Undo refused',
      () => overBounds(999, 'r8-999'));

    r7('[round 8: new in the memory] R11: the bounds count before anything is built: 45 loop keys make 2071 records (over 2000) and nothing is built; 40 lines to themselves removed from a loop that keeps 600 lines make 1600 records but 24000 kept lines (over 20000) and nothing is built either', () => {
      const m45 = loopMap(45);
      const d45 = detachedDamageLines(m45.ns, m45.all, m45.tree, m45.ns);
      // 600 steps on one loop (the tree and the line back stay), a line to itself on 40 of them, which the save removes
      const m600 = loopMap(600);
      const selves = m600.damage.filter((e) => e.id !== 'back').slice(0, 40);
      const stored = [...m600.tree, m600.damage[0], ...selves];
      const kept = [...m600.tree, m600.damage[0]];
      const dKeep = detachedDamageLines(m600.ns, stored, kept, m600.ns);
      return { ok: d45.length === 0 && keysIn(d45.keep) === 0 && d45.over && keysIn(d45.over) === 46
        && dKeep.length === 0 && keysIn(dKeep.keep) === 0 && dKeep.over && keysIn(dKeep.over) === 40,
      note: `45 keys: ${d45.length} records, ${keysIn(d45.keep)} families, ${d45.over ? keysIn(d45.over) : 0} lines named; 40 of 600: ${dKeep.length} records, ${keysIn(dKeep.keep)} families, ${dKeep.over ? keysIn(dKeep.over) : 0} lines named` };
    });

    r7('[round 8: new in the memory] R11: just under the bounds (44 loop keys and the second parent of s0 that the line back makes: 1981 records, 1893 kept lines) the save is remembered as the code before this fix remembered it (every detached line once per family in the order of the walk, one unit per key, the tree line into s0 kept by the family of the second parent and the 43 tree lines of the loop by each loop family), the kept lines of the loop are one list shared by its 44 loop families, and the Undo of the Repair is stored', () => {
      const { s, a } = own();
      const m = loopMap(44);
      const d = detachedDamageLines(m.ns, m.all, m.tree, m.ns);
      const keys = Object.keys(d.units);
      const cKeys = m.ns.slice(1).map((n) => 'c:' + n.id);
      const want = [];
      for (const e of m.damage) for (const k of (e.id === 'back' ? ['m:s0', ...cKeys] : cKeys)) want.push(`${e.id}|${k}`);
      const got = d.map((x) => `${x.id}|${x.damage}`);
      const loopKept = JSON.stringify(m.tree.slice(1).map(repairLineKey));
      const keepOk = JSON.stringify(d.keep['m:s0']) === JSON.stringify([repairLineKey(m.tree[0])]) && cKeys.every((k) => JSON.stringify(d.keep[k]) === loopKept);
      const shared = cKeys.every((k) => d.keep[k] === d.keep[cKeys[0]]);
      const unitsOk = keys.join(',') === ['m:s0', ...cKeys].join(',') && keys.every((k) => d.units[k] === 1);
      savedOn(m.ns, 'r8-44', 'owner1', m.all, m.tree, a);
      const e = entryIn(s, 'r8-44');
      const undoStored = !refusedOn(m.ns, 'owner1', 'r8-44', m.tree, m.all, a);
      return { ok: !d.over && got.length === 1981 && JSON.stringify(got) === JSON.stringify(want) && unitsOk && keepOk && shared
        && (e.lines || []).length === 1981 && (e.units || []).length === 45 && (e.snaps || []).length === 1 && !e.evicted && undoStored,
      note: `${d.length} records (in order ${JSON.stringify(got) === JSON.stringify(want)}), ${keys.length} keys (units ${unitsOk}), kept lines ${keepOk ? 'as expected' : 'differ'}, one shared list ${shared}; the entry ${(e.lines || []).length} records, ${(e.units || []).length} families, ${(e.snaps || []).length} snapshots; the Undo stored ${undoStored}` };
    });

    r7('[round 8: new in the memory] R11: a save over the bounds takes the saving person\'s other records with it and sets the marker; another person\'s record and snapshot stay and that person\'s Undo is stored; while the entry counts as full, a later detaching save is remembered as nothing and its person\'s other record goes too', () => {
      const { s, a } = own();
      const m = loopMap(60); // 60 × 61 = 3660 records: over
      // three more steps with a second parent each: x, y, z
      const ns = [...m.ns, card('x', 0, 0), card('y', 0, 0), card('z', 0, 0)];
      const sound = [...m.tree, { id: 'rx', source: 'R', target: 'x' }, { id: 'ry', source: 'R', target: 'y' }, { id: 'rz', source: 'R', target: 'z' }];
      const x2 = { id: 'x2', source: 's0', target: 'x' }, y2 = { id: 'y2', source: 's1', target: 'y' }, z2 = { id: 'z2', source: 's2', target: 'z' };
      let cur = [...sound, ...m.damage, x2, y2, z2];
      const step = (user, to) => { savedOn(ns, 'r8-full', user, cur, to, a); cur = to; };
      step('colleague1', cur.filter((e) => e !== x2)); // the colleague's repair of x
      step('owner1', cur.filter((e) => e !== y2)); // the owner's repair of y
      const before = entryIn(s, 'r8-full');
      step('owner1', cur.filter((e) => !m.damage.includes(e))); // the owner's Repair of the loop: over the bounds
      const e1 = entryIn(s, 'r8-full');
      const owners = (e1.lines || []).filter((x) => x.by === 'owner1').length;
      const colleagues = (e1.lines || []).filter((x) => x.by === 'colleague1').map((x) => x.id).join(',');
      const colleagueSnap = (e1.snaps || []).some((x) => x.by === 'colleague1');
      const colleagueUndo = !refusedOn(ns, 'colleague1', 'r8-full', cur, [...cur, x2], a);
      const ownerUndoRefused = refusedOn(ns, 'owner1', 'r8-full', cur, [...cur, y2], a);
      clock += 1000;
      step('colleague1', cur.filter((e) => e !== z2)); // the colleague's repair of z while the entry counts as full
      const e2 = entryIn(s, 'r8-full');
      return { ok: (before.lines || []).length === 2 && owners === 0 && colleagues === 'x2' && colleagueSnap && e1.evicted > 0 && e1.full > 0
        && colleagueUndo && ownerUndoRefused && (e2.lines || []).length === 0 && (e2.snaps || []).length === 0 && e2.full > e1.full,
      note: `before the Repair ${(before.lines || []).length} records; after it the owner's records ${owners}, the colleague's [${colleagues}] with a snapshot ${colleagueSnap}, marker ${e1.evicted > 0}, full ${e1.full > 0}; the colleague's Undo of x2 stored ${colleagueUndo}, the owner's Undo of y2 refused ${ownerUndoRefused}; after the colleague's repair of z ${(e2.lines || []).length} records, full again ${e2.full > e1.full}` };
    });

    // the owner repairs B → C; a colleague hangs a loop X ↔ Z on the map, detaches a short line into X while the loop
    // stands (its snapshot lists Z) and takes the loop away again; then the owner's Undo
    const snapRun = (Z) => {
      const { s, a } = own();
      const ns = ns5('A', 'B', 'C', 'X');
      const nsZ = [...ns, card(Z, 0, 0)];
      const base = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: 'B' }, { id: 'e3', source: 'A', target: 'C' }, { id: 'e4', source: 'A', target: 'X' }, { id: 'x1', source: 'B', target: 'X' }];
      const bc = { id: 'bc', source: 'B', target: 'C' };
      savedOn(ns, 'r8-snap', 'owner1', [...base, bc], base, a);
      const withZ = [...base, { id: 'xz', source: 'X', target: Z }, { id: 'zx', source: Z, target: 'X' }];
      const s1 = { id: 's1', source: 'B', target: 'X' };
      const z1 = !refusedOn(nsZ, 'colleague1', 'r8-snap', base, withZ, a);
      savedOn(nsZ, 'r8-snap', 'colleague1', base, withZ, a);
      const z2 = !refusedOn(nsZ, 'colleague1', 'r8-snap', withZ, [...withZ, s1], a);
      savedOn(nsZ, 'r8-snap', 'colleague1', withZ, [...withZ, s1], a);
      savedOn(nsZ, 'r8-snap', 'colleague1', [...withZ, s1], withZ, a);
      const m1 = entryIn(s, 'r8-snap');
      savedOn(nsZ, 'r8-snap', 'colleague1', withZ, base, a);
      const undoStored = !refusedOn(ns, 'owner1', 'r8-snap', base, [...base, bc], a);
      return { z1, z2, m1, undoStored, records: (m1.lines || []).map((x) => `${x.by === 'owner1' ? 'owner' : 'colleague'}:${x.id}`).join(','), snaps: (m1.snaps || []).map((x) => (x.by === 'owner1' ? 'owner' : 'colleague')).join(',') };
    };
    r7('[round 8: new in the memory] R12: with a step id Z of 270001 characters on the colleague\'s loop: the colleague\'s save whose snapshot does not fit next to the owner\'s is not remembered, the owner\'s record and snapshot stay and the owner\'s Undo of B → C is stored; with a short step id the colleague\'s save is remembered and the owner\'s Undo is stored as before this fix', () => {
      const long = snapRun('z' + 'q'.repeat(270000));
      const short = snapRun('Z');
      return { ok: long.z1 && long.z2 && long.records === 'owner:bc' && long.snaps === 'owner' && long.m1.evicted > 0 && long.undoStored
        && short.z1 && short.z2 && short.records === 'owner:bc,colleague:s1' && short.snaps === 'owner,colleague' && !short.m1.evicted && short.undoStored,
      note: `long Z: records [${long.records}], snapshots [${long.snaps}], marker ${long.m1.evicted > 0}, the owner's Undo stored ${long.undoStored}; short Z: records [${short.records}], snapshots [${short.snaps}], the owner's Undo stored ${short.undoStored}` };
    });

    // the damage of a step whose id has n characters, as a snapshot sees it: a line to itself (its loop and its line)
    const bigStep = (tag, n) => tag + 'w'.repeat(n - tag.length);
    r7('[round 8: new in the memory] R12: another person\'s snapshot never goes for room: after the colleague\'s save with a snapshot of about 150000 characters, the owner\'s save with one of about 130000 does not fit next to it and is not remembered (marker set); the colleague\'s record and snapshot stay and the colleague\'s Undo is stored', () => {
      const { s, a } = own();
      const W = bigStep('W', 150000), V = bigStep('V', 130000); // a line to itself lists its step once in a snapshot
      const ns = [...ns5('A', 'B', 'X', 'Y'), card(W, 0, 0), card(V, 0, 0)];
      const base = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: 'B' }, { id: 'e3', source: 'A', target: 'X' }, { id: 'e4', source: 'A', target: 'Y' }, { id: 'rw', source: 'R', target: W }, { id: 'rv', source: 'R', target: V }];
      const ww = { id: 'ww', source: W, target: W }, vv = { id: 'vv', source: V, target: V };
      const x1 = { id: 'x1', source: 'B', target: 'X' }, y1 = { id: 'y1', source: 'B', target: 'Y' };
      savedOn(ns, 'r8-fair', 'colleague1', [...base, ww, y1], [...base, ww], a); // the colleague detaches y1 while W has its line
      savedOn(ns, 'r8-fair', 'colleague1', [...base, ww], base, a); // W's line goes (too long to remember: no record)
      const cSnap = (entryIn(s, 'r8-fair').snaps || []).map((x) => x.n);
      savedOn(ns, 'r8-fair', 'owner1', [...base, vv, x1], [...base, vv], a); // the owner detaches x1 while V has its line
      const e = entryIn(s, 'r8-fair');
      const oSnapN = repairSnapSize(repairNodeDamage([...base, vv, x1]));
      savedOn(ns, 'r8-fair', 'owner1', [...base, vv], base, a); // V's line goes (no record)
      const colleagueUndo = !refusedOn(ns, 'colleague1', 'r8-fair', base, [...base, y1], a);
      const ownerUndoRefused = refusedOn(ns, 'owner1', 'r8-fair', base, [...base, x1], a);
      return { ok: cSnap.length === 1 && cSnap[0] > 130000 && oSnapN > 110000 && oSnapN <= REPAIR_MEMORY_MAX_SNAP && cSnap[0] + oSnapN > REPAIR_MEMORY_MAX_SNAP
        && (e.lines || []).map((x) => x.by + ':' + x.id).join(',') === 'colleague1:y1' && (e.snaps || []).map((x) => x.by).join(',') === 'colleague1' && e.evicted > 0
        && colleagueUndo && ownerUndoRefused,
      note: `the colleague's snapshot ${cSnap.join(',')} characters, the owner's ${oSnapN}; records [${(e.lines || []).map((x) => x.by + ':' + x.id).join(',')}], snapshots [${(e.snaps || []).map((x) => x.by).join(',')}], marker ${e.evicted > 0}; the colleague's Undo stored ${colleagueUndo}, the owner's refused ${ownerUndoRefused}` };
    });

    r7('[round 8: new in the memory] R12: the saving person\'s own records make room for the snapshots, the oldest first, and a snapshot goes with the last record of its save: the owner\'s earlier save (snapshot of about 150000 characters) goes when the next one (about 130000) comes, the next one stays and its Undo is stored', () => {
      const { s, a } = own();
      const W = bigStep('W', 150000), V = bigStep('V', 130000);
      const ns = [...ns5('A', 'B', 'X', 'Y'), card(W, 0, 0), card(V, 0, 0)];
      const base = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: 'B' }, { id: 'e3', source: 'A', target: 'X' }, { id: 'e4', source: 'A', target: 'Y' }, { id: 'rw', source: 'R', target: W }, { id: 'rv', source: 'R', target: V }];
      const ww = { id: 'ww', source: W, target: W }, vv = { id: 'vv', source: V, target: V };
      const x1 = { id: 'x1', source: 'B', target: 'X' }, y1 = { id: 'y1', source: 'B', target: 'Y' };
      savedOn(ns, 'r8-own', 'owner1', [...base, ww, y1], [...base, ww], a);
      savedOn(ns, 'r8-own', 'owner1', [...base, ww], base, a);
      clock += 1000;
      savedOn(ns, 'r8-own', 'owner1', [...base, vv, x1], [...base, vv], a);
      const e = entryIn(s, 'r8-own');
      const undoX = !refusedOn(ns, 'owner1', 'r8-own', [...base, vv], [...base, vv, x1], a);
      const undoYRefused = refusedOn(ns, 'owner1', 'r8-own', [...base, vv], [...base, vv, y1], a);
      return { ok: (e.lines || []).map((x) => x.id).join(',') === 'x1' && (e.snaps || []).length === 1 && e.evicted > 0 && undoX && undoYRefused,
      note: `records [${(e.lines || []).map((x) => x.id).join(',')}], ${(e.snaps || []).length} snapshots (${(e.snaps || []).map((x) => x.n).join(',')} characters), marker ${e.evicted > 0}; the Undo of x1 stored ${undoX}, of y1 refused ${undoYRefused}` };
    });

    r7('[round 8: new in the memory] R13: a save whose detached lines come back (another request) between its entry write and its index write leaves no row for the entry that went', () => {
      const { s, a } = own();
      savedOn(nodes, 'r8-z', 'colleague1', DAMAGED(), CLEAN(), a); // another map's row first: the index exists
      clock += 1000;
      let injected = false;
      inject(s, (k) => (k === INDEX && !injected ? () => { injected = true; forgetRepairLines(a, rec('r8-p', DAMAGED())); } : null));
      noteRepairLines(a, rec('r8-p', CLEAN()), rec('r8-p', DAMAGED()), 'owner1', nodes, DAMAGED()); // the REST note of the detaching save
      s.race = null;
      const rows = indexRows(s);
      const match = rowsMatch(s);
      return { ok: injected && !s.m.has(repairMemoryKey('r8-p')) && !rows['r8-p'] && match.ok && s.nested === 0,
        note: `the other request ran ${injected}; the entry ${s.m.has(repairMemoryKey('r8-p')) ? 'is there' : 'went'}, its row ${rows['r8-p'] ? JSON.stringify(rows['r8-p']) : 'none'}; ${match.note}` };
    });

    r7('[round 8: new in the memory] R13: the last resort of the index after three lost races, with a bigger save of the same map between its read of the entry and its write: the row counts the whole entry', () => {
      const { s, a } = own();
      const ns = ns5('A', 'B', 'X');
      const base = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: 'B' }, { id: 'e3', source: 'A', target: 'X' }, { id: 'x1', source: 'B', target: 'X' }];
      savedOn(ns, 'r8-m', 'owner1', [...base, { id: 'a1', source: 'B', target: 'X' }], base, a);
      const big = Array.from({ length: 300 }, (v, j) => ({ id: ('g' + j + '-').padEnd(150, 'y'), source: 'B', target: 'X' }));
      inject(s, (k, n) => {
        if (k !== INDEX) return null;
        if (n <= 3) return () => savedOn(ns, 'r8-o' + n, 'third1', [...base, { id: 'o' + n, source: 'B', target: 'X' }], base, a); // another map: the index changes
        if (n === 4) return () => savedOn(ns, 'r8-m', 'colleague1', [...base, ...big], base, a);
        return null;
      });
      savedOn(ns, 'r8-m', 'owner1', [...base, { id: 'a2', source: 'B', target: 'X' }], base, a);
      s.race = null;
      const rows = indexRows(s);
      const match = rowsMatch(s);
      return { ok: !!rows['r8-m'] && rows['r8-m'][0] === rawIn(s, 'r8-m').length && match.ok && s.nested === 0,
        note: `the entry ${rawIn(s, 'r8-m').length} characters, its row ${rows['r8-m'] ? rows['r8-m'][0] : 'none'}; ${match.note}` };
    });

    r7('[round 8: new in the memory] R13: a map pushed out over the cap of all maps whose entry another request writes again right before it is removed keeps no row without an entry', () => {
      const { s, a } = own();
      for (let m = 1; m <= REPAIR_MEMORY_MAX_MAPS; m++) { clock += 10; savedOn(nodes, 'r8-v' + m, 'owner1', DAMAGED(), CLEAN(), a); }
      let injected = false;
      s.beforeRemove = (k) => {
        if (injected || k !== repairMemoryKey('r8-v1')) return;
        injected = true;
        savedOn(nodes, 'r8-v1', 'colleague1', DAMAGED(), CLEAN(), a);
      };
      clock += 10;
      savedOn(nodes, 'r8-v-new', 'owner1', DAMAGED(), CLEAN(), a);
      s.beforeRemove = null;
      const rows = indexRows(s);
      const match = rowsMatch(s);
      return { ok: injected && match.ok && Object.keys(rows).length <= REPAIR_MEMORY_MAX_MAPS && s.nested === 0,
        note: `the other request ran ${injected}; ${Object.keys(rows).length} rows; ${match.note}` };
    });

    // ---------- the stored lines are looked at only where they can name damage (the checks marked [round 9: …]) ----------
    // The walks of the tree rule (repairDamageOf) and the line keys built (repairLineKey) are counted in a second copy of
    // the memory's code: the region of helpers.js from the tree rule to the end of the memory, taken out with a counter
    // at the top of those two functions. The checks save through that copy (each with a store of its own) and judge the
    // Undo with the functions above. A list of lines given as a Proxy counts the reads of its elements.
    const spied = (() => {
      const from = src.indexOf('function jePredekMapy(');
      const to = src.indexOf('\n// MCP/v1');
      const walkHead = 'function repairDamageOf(nodes, edges) {';
      const keyHead = 'function repairLineKey(e) {';
      if (from < 0 || to < from) return null;
      let region = src.slice(from, to);
      if (!region.includes(walkHead) || !region.includes(keyHead)) return null;
      region = region.replace(walkHead, walkHead + ' __spy.walks++;').replace(keyHead, keyHead + ' __spy.keys++;');
      const names = [...region.matchAll(/^function (\w+)\(/gm)].map((m) => m[1]);
      const consts = [...region.matchAll(/^const (\w+) = /gm)].map((m) => m[1]);
      const code = `const __spy = { walks: 0, keys: 0 };\n${extractFn(src, 'jsonVal')}\n${region}\nreturn { __spy, ${[...names, ...consts].join(', ')} };`;
      return new Function('__hooks', 'require', code)(__hooks, require); // eslint-disable-line no-new-func
    })();
    const counted = (list) => {
      const c = { reads: 0 };
      const p = new Proxy(list, { get(t, k, r) { if (typeof k === 'string' && /^\d+$/.test(k)) c.reads++; return Reflect.get(t, k, r); } });
      return { p, c };
    };
    // a save through the counting copy (the model hook, then the REST note): what it walked, read and built, and the entry
    const spiedSave = (ns, mapId, userId, from, to, a) => {
      const { p, c } = counted(from);
      spied.__spy.walks = 0;
      spied.__spy.keys = 0;
      spied.forgetRepairLines(a, rec(mapId, to));
      spied.noteRepairLines(a, rec(mapId, to), rec(mapId, from), userId, ns, p);
      return { walks: spied.__spy.walks, keys: spied.__spy.keys, reads: c.reads };
    };
    const spiedDetach = (ns, from, to) => {
      const { p, c } = counted(from);
      spied.__spy.walks = 0;
      spied.__spy.keys = 0;
      const d = spied.detachedDamageLines(ns, p, to, ns);
      return { d, walks: spied.__spy.walks, keys: spied.__spy.keys, reads: c.reads };
    };
    const noSpy = { ok: false, note: 'the memory\'s code could not be taken out of helpers.js with counters' };
    const steps = (n) => { const ns = [NODES()[0]]; for (let i = 1; i < n; i++) ns.push(card('c' + i, 0, 0)); return ns; };

    r7('[round 9: new in the memory] R16(a): a stored map over the limits of a map (validateMapData: 1000 steps, 2000 lines) is never remembered and no line of it is read: a damaged map of 1001 steps (a second parent of c2) and a damaged map of 999 steps with 2001 lines; the save that detaches the second parent reads only the lengths of the lists of the stored map (no element of its lines), walks nothing and builds no line key; nothing is remembered: the entry keeps no record and counts as full, and the Undo is refused', () => {
      if (!spied) return noSpy;
      const limitsOk = /nodes\.length > 1000\)/.test(extractFn(src, 'validateMapData')) && /edges\.length > 2000\)/.test(extractFn(src, 'validateMapData'))
        && REPAIR_MAP_MAX_STEPS === 1000 && REPAIR_MAP_MAX_LINES === 2000;
      const cases = [];
      { // 1001 steps: a star from the goal, and c1 → c2 (a second parent of c2)
        const ns = steps(1001);
        const star = ns.slice(1).map((n, i) => ({ id: 's' + i, source: 'R', target: n.id }));
        cases.push({ label: 'r9-1001', ns, from: [...star, { id: 'x1', source: 'c1', target: 'c2' }], to: star });
      }
      { // 999 steps with 2001 lines: the star, c1 → c2 and 1002 lines of steps to themselves
        const ns = steps(999);
        const star = ns.slice(1).map((n, i) => ({ id: 's' + i, source: 'R', target: n.id }));
        const selves = [];
        for (let i = 0; i < 1002; i++) selves.push({ id: 'y' + i, source: 'c' + (1 + (i % 998)), target: 'c' + (1 + (i % 998)) });
        cases.push({ label: 'r9-2001', ns, from: [...star, { id: 'x1', source: 'c1', target: 'c2' }, ...selves], to: [...star, ...selves] });
      }
      let ok = limitsOk;
      const notes = [];
      for (const k of cases) {
        const { s, a } = own();
        const direct = spiedDetach(k.ns, k.from, k.to);
        const saved = spiedSave(k.ns, k.label, 'owner1', k.from, k.to, a);
        const e = entryIn(s, k.label);
        const undoRefused = refusedOn(k.ns, 'owner1', k.label, k.to, k.from, a);
        const good = k.from.length === (k.label === 'r9-1001' ? 1001 : 2001) && direct.d.unread === true && direct.d.length === 0 && !direct.d.over
          && direct.reads === 0 && direct.walks === 0 && direct.keys === 0 && saved.reads === 0 && saved.walks === 0 && saved.keys === 0
          && (e.lines || []).length === 0 && (e.units || []).length === 0 && (e.snaps || []).length === 0 && e.full > 0 && e.evicted > 0
          && undoRefused && s.nested === 0 && s.jsonInside === 0;
        ok = ok && good;
        notes.push(`${k.ns.length} steps / ${k.from.length} lines: detachedDamageLines read ${direct.reads} lines, ${direct.walks} walks, ${direct.keys} keys, unread ${direct.d.unread === true}, ${direct.d.length} records; the save read ${saved.reads} lines, ${saved.walks} walks, ${saved.keys} keys; the entry ${(e.lines || []).length} records, full ${e.full > 0}; the Undo refused ${undoRefused}`);
      }
      return { ok, note: `limits as validateMapData's ${limitsOk}; ${notes.join('; ')}` };
    });

    r7('[round 9: new in the memory] R16(b): a sound stored map is never walked: a chain of 999 steps whose save removes its last line (the walk would climb 498501 steps) and a star of 999 steps whose save removes a line: no walk, nothing remembered, no entry; a sound map whose chain runs through three steps that are not cards past the step limit of the walk (it flags B → C as a loop, the code before this fix remembered it and stored its Undo): the save that removes B → C walks nothing and is not remembered (the entry keeps no record and counts as full), and its Undo is refused', () => {
      if (!spied) return noSpy;
      const notes = [];
      let ok = true;
      const ns = steps(999);
      const chain = ns.slice(1).map((n, i) => ({ id: 'h' + i, source: i ? ns[i].id : 'R', target: n.id }));
      const star = ns.slice(1).map((n, i) => ({ id: 's' + i, source: 'R', target: n.id }));
      for (const [label, from, to] of [['r9-chain', chain, chain.slice(0, -1)], ['r9-star', star, star.filter((e, i) => i !== 500)]]) {
        const { s, a } = own();
        const direct = spiedDetach(ns, from, to);
        const saved = spiedSave(ns, label, 'owner1', from, to, a);
        const good = direct.walks === 0 && direct.d.length === 0 && !direct.d.unread && !direct.d.over && saved.walks === 0
          && !s.m.has(repairMemoryKey(label)) && s.nested === 0;
        ok = ok && good;
        notes.push(`${label}: ${direct.walks} + ${saved.walks} walks, ${direct.d.length} records, entry ${s.m.has(repairMemoryKey(label))}`);
      }
      { // g1 → g2 → g3 → R → A → B → C: four cards (the step limit is 5), B lies 5 lines below g1
        const { s, a } = own();
        const dn = [NODES()[0], card('A', 0, 0), card('B', 0, 0), card('C', 0, 0)];
        const de = [{ id: 'd1', source: 'g1', target: 'g2' }, { id: 'd2', source: 'g2', target: 'g3' }, { id: 'd3', source: 'g3', target: 'R' },
          { id: 'd4', source: 'R', target: 'A' }, { id: 'd5', source: 'A', target: 'B' }, { id: 'd6', source: 'B', target: 'C' }];
        const flaggedByWalk = repairDamageOf(dn, de).map((f) => `${de[f.index].id}=${f.damage}`).join(',');
        const kindsNone = repairDamageKinds(de).every((x) => !x);
        const after = de.filter((e) => e.id !== 'd6');
        const direct = spiedDetach(dn, de, after);
        const saved = spiedSave(dn, 'r9-deep', 'owner1', de, after, a);
        const e = entryIn(s, 'r9-deep');
        const undoRefused = refusedOn(dn, 'owner1', 'r9-deep', after, de, a);
        const good = flaggedByWalk === 'd6=c:C' && kindsNone && direct.walks === 0 && direct.d.unread === true && direct.d.length === 0
          && saved.walks === 0 && (e.lines || []).length === 0 && e.full > 0 && e.evicted > 0 && undoRefused && s.nested === 0;
        ok = ok && good;
        notes.push(`deep chain: the walk flags ${flaggedByWalk}, no damage by kinds ${kindsNone}; ${direct.walks} + ${saved.walks} walks, unread ${direct.d.unread === true}; the entry ${(e.lines || []).length} records, full ${e.full > 0}; the Undo refused ${undoRefused}`);
      }
      return { ok, note: notes.join('; ') };
    });

    r7('[round 9: new in the memory] R16(c): a damaged map within the limits is remembered exactly as before: the owner\'s Repair (x1, x2) walks the stored and the saved lines once each and leaves the entry { x1 m:C, x2 c:F; m:C 1 unit keeping A → C, c:F 1 unit keeping F → G; the snapshot C with 2 parent lines, the loop F G } and the owner\'s Undo is stored; a save of the damaged map that only removes R → A (no damage) or only adds a line walks nothing and remembers nothing (the code before this fix walked the stored lines on every save that changed them)', () => {
      if (!spied) return noSpy;
      const { s, a } = own();
      const at = clock;
      const rep = spiedSave(nodes, 'r9-dmg', 'owner1', DAMAGED(), CLEAN(), a);
      const e = entryIn(s, 'r9-dmg');
      const want = {
        lines: [{ ...X1(), damage: 'm:C', by: 'owner1', at }, { ...X2(), damage: 'c:F', by: 'owner1', at }],
        units: [{ damage: 'm:C', by: 'owner1', at, units: 1, keep: [repairLineKey(L('e3'))] }, { damage: 'c:F', by: 'owner1', at, units: 1, keep: [repairLineKey(L('e4'))] }],
        snaps: [{ by: 'owner1', at, n: 26, mp: [['C', 2]], loops: [['F', 'G']], self: [] }],
      };
      const same = JSON.stringify(e) === JSON.stringify(want);
      const undoStored = !refusedOn(nodes, 'owner1', 'r9-dmg', CLEAN(), DAMAGED(), a);
      const o = own();
      const plain = spiedSave(nodes, 'r9-dmg2', 'owner1', DAMAGED(), without(DAMAGED(), 'e1'), o.a);
      const added = spiedSave(nodes, 'r9-dmg2', 'owner1', DAMAGED(), [...DAMAGED(), { id: 'n1', source: 'C', target: 'F' }], o.a);
      return { ok: same && rep.walks === 2 && undoStored && plain.walks === 0 && added.walks === 0 && !o.s.m.has(repairMemoryKey('r9-dmg2')) && s.nested === 0,
        note: `the Repair: ${rep.walks} walks, the entry as expected ${same}${same ? '' : ` (${JSON.stringify(e).slice(0, 400)})`}, the Undo stored ${undoStored}; R → A removed: ${plain.walks} walks; a line added: ${added.walks} walks; entry ${o.s.m.has(repairMemoryKey('r9-dmg2'))}` };
    });


    expect(store.jsonInside === 0 && store.nested === 0,
      `[round 7: new in the memory] SEC-2: on every path of part 1 above, no JSON.parse / JSON.stringify and no store call ran inside a setFunc callback: the lock of the store is held only to swap in a value computed outside it (JSON calls inside: ${store.jsonInside}, store calls inside: ${store.nested})`);
  } finally {
    Date.now = realNow;
  }
}

H.beh(async () => {
  // a broken helper must not stop the parts below: they check the running server on their own
  try { unitPart(); } catch (e) { expect(false, `the checks of the helper functions ran to the end (${String(e && e.message || e).slice(0, 160)})`); }

  // a memory cap for the container (code without the limits of the memory holds about 40 MB for one map in 2k and grows with it)
  const inst = await H.startInstance({ slug: 'map-repair-undo', env: { KB_UVODNI_MAPA: 0, KB_UPDATE_CHECK: 0, TZ: 'Europe/Prague' }, extraArgs: '--memory=1536m' });
  await inst.register('owner@example.com');
  await inst.register('colleague@example.com');
  await inst.register('third@example.com');
  const owner = await inst.login('owner@example.com');
  const colleague = await inst.login('colleague@example.com');
  // a person who never detaches anything: the answer a save gets without any memory = today's answer
  const third = await inst.login('third@example.com');

  const createMap = async (title, edges = CLEAN()) => {
    const r = await inst.api('POST', '/api/collections/goalmaps/records', { token: owner, body: { title, nodes: NODES(), edges } });
    return r.json && r.json.id;
  };
  // past the hooks: the lines are written straight into the database (a map from before the tree check)
  const damage = (id, edges = DAMAGED()) => {
    const json = JSON.stringify(edges).replace(/'/g, "''");
    execSync(`docker exec -i ${inst.name} sqlite3 /app/pb_data/data.db`, { input: `UPDATE goalmaps SET edges = '${json}' WHERE id = '${id}';\n` });
  };
  const get = async (id) => (await inst.api('GET', `/api/collections/goalmaps/records/${id}`, { token: owner })).json || {};
  const patch = (token, id, body) => inst.api('PATCH', `/api/collections/goalmaps/records/${id}`, { token, body });
  const share = (id, email) => inst.api('POST', '/api/kb/share', { token: owner, body: { action: 'share', mapId: id, email, permission: 'edit' } });
  const tree = (r) => r.status === 400 && /strom/.test(JSON.stringify(r.json || {}));
  const said = (r) => `${r.status} ${JSON.stringify(r.json || {}).slice(0, 140)}`;
  const posOf = (m, id) => ((m.nodes || []).find((n) => n.id === id) || {}).position || {};
  const damagedMap = async (title, edges = DAMAGED()) => {
    const id = await createMap(title);
    damage(id, edges);
    await share(id, 'colleague@example.com');
    await share(id, 'third@example.com');
    return id;
  };
  // the owner's save is refused exactly like the same save of a person without any memory (asked first, so that a
  // wrongly accepted save of the owner cannot change what the other person is judged against), and the map stays
  const refusedAsToday = async (label, id, body) => {
    const before = keys((await get(id)).edges);
    const today = await patch(third, id, body);
    const r = await patch(owner, id, body);
    const after = keys((await get(id)).edges);
    expect(tree(today) && tree(r) && JSON.stringify(r.json) === JSON.stringify(today.json) && after === before,
      `${label}: refused with today's answer word for word, the map stays (${said(r)} | without memory: ${said(today)}; ${after})`);
  };

  console.log('== 2) REST: the repair save is remembered, exactly those lines may come back, nothing else ==');
  {
    const id = await createMap('Damaged REST');
    expect(!!id, 'a clean map created');
    damage(id);
    expect(keys((await get(id)).edges) === DAMAGED_KEYS, `the database holds the damaged lines (${keys((await get(id)).edges)})`);
    expect((await share(id, 'colleague@example.com')).status === 200, 'the map is shared with a colleague for editing');
    let r = await patch(owner, id, { edges: CLEAN() });
    expect(r.status === 200 && keys((await get(id)).edges) === CLEAN_KEYS, `the owner's repair save (without x1 and x2) is stored (${said(r)})`);
    r = await patch(owner, id, { edges: [...CLEAN(), X1(), { id: 'y1', source: 'A', target: 'B' }] });
    // the colleague has no memory of this map: the colleague's answer to the same save is today's answer
    const today = await patch(colleague, id, { edges: [...CLEAN(), X1(), { id: 'y1', source: 'A', target: 'B' }] });
    expect(tree(r), `x1 back together with NEW damage (A → B, a second parent of B) is refused with the tree reason (${said(r)})`);
    expect(tree(today) && JSON.stringify(r.json) === JSON.stringify(today.json), `…with today's answer word for word, the one a person without the memory gets (${said(r)} | ${said(today)})`);
    r = await patch(owner, id, { edges: [...CLEAN(), { id: 'x1', source: 'A', target: 'C' }] });
    expect(tree(r), `the id of x1 with other ends (A → C) is not the remembered line: refused (${said(r)})`);
    r = await patch(owner, id, { edges: [...CLEAN(), { id: 'y2', source: 'B', target: 'C' }] });
    expect(tree(r), `the ends of x1 under another id (y2: B → C) are not the remembered line: refused (${said(r)})`);
    r = await patch(owner, id, { edges: [...CLEAN(), X1(), X1()] });
    expect(tree(r), `x1 twice: the second copy is new damage and is refused (${said(r)})`);
    r = await patch(colleague, id, { edges: [...CLEAN(), X1()] });
    expect(tree(r), `the colleague cannot put back the lines the owner detached (${said(r)})`);
    const moved = NODES().map((n) => (n.id === 'G' ? { ...n, position: { x: 1360, y: 760 } } : n));
    r = await patch(colleague, id, { nodes: moved });
    expect(r.status === 200, `a colleague's save between the repair and the Undo (G moved) is stored (${said(r)})`);
    expect(keys((await get(id)).edges) === CLEAN_KEYS, '…and the map is still repaired');
    r = await patch(owner, id, { edges: DAMAGED() });
    let m = await get(id);
    expect(r.status === 200 && keys(m.edges) === DAMAGED_KEYS, `the owner's Undo (x1 and x2 back) is stored (${said(r)}; ${keys(m.edges)})`);
    expect(posOf(m, 'G').x === 1360, `…and the colleague's move stays (G at x ${posOf(m, 'G').x})`);
    r = await patch(owner, id, { nodes: moved.map((n) => (n.id === 'A' ? { ...n, position: { x: 240, y: 380 } } : n)) });
    expect(r.status === 200, `the map damaged again keeps saving like before the repair (a move: ${said(r)})`);
    // a line that came back is forgotten: the colleague repairs now, the owner may not undo the colleague's repair
    r = await patch(colleague, id, { edges: CLEAN() });
    expect(r.status === 200 && keys((await get(id)).edges) === CLEAN_KEYS, `the colleague's repair save is stored (${said(r)})`);
    r = await patch(owner, id, { edges: DAMAGED() });
    expect(tree(r), `the owner's lines were forgotten when they came back: the owner cannot undo the colleague's repair (${said(r)})`);
    r = await patch(colleague, id, { edges: DAMAGED() });
    expect(r.status === 200 && keys((await get(id)).edges) === DAMAGED_KEYS, `the colleague undoes the colleague's own repair (${said(r)})`);
  }

  console.log('== 2b) a map that is NOT damaged behaves as before ==');
  {
    const id = await createMap('Clean REST');
    let r = await patch(owner, id, { edges: CLEAN().filter((e) => e.id !== 'e3') });
    expect(r.status === 200, `removing a line of a sound map (A → C) is stored (${said(r)})`);
    r = await patch(owner, id, { edges: [...CLEAN().filter((e) => e.id !== 'e3'), { id: 'e5', source: 'B', target: 'C' }] });
    expect(r.status === 200, `C hung under B instead is stored (${said(r)})`);
    r = await patch(owner, id, { edges: [...CLEAN().filter((e) => e.id !== 'e3'), { id: 'e5', source: 'B', target: 'C' }, CLEAN()[2]] });
    expect(tree(r), `the removed line A → C back as a second parent of C is refused: lines of a sound map are not remembered (${said(r)})`);
    r = await patch(owner, id, { edges: [...CLEAN(), { id: 'y3', source: 'C', target: 'R' }] });
    expect(tree(r), `a loop added to a sound map is refused (${said(r)})`);
    r = await inst.api('POST', '/api/collections/goalmaps/records', { token: owner, body: { title: 'Born damaged', nodes: NODES(), edges: DAMAGED() } });
    expect(tree(r), `creating a map with the damage is refused as before (${said(r)})`);
  }

  console.log('== 2d) a line put back must carry the damage it carried when it was detached; no other line may become damaged ==');
  {
    // D1: the colleague hangs B under C (and leaves C without a parent) between the owner's repair and Undo
    let id = await damagedMap('D1 loop through a colleague');
    let r = await patch(owner, id, { edges: CLEAN() });
    expect(r.status === 200, `D1 the owner's repair save is stored (${said(r)})`);
    r = await patch(colleague, id, { edges: only('e1', 'cb', 'e4') });
    expect(r.status === 200, `D1 the colleague hangs B under C, C becomes a root: a sound map (${said(r)})`);
    // what the editor's Undo sends then: x1 and x2 back at their places, on top of the map as it is
    await refusedAsToday('D1 the owner\'s Undo would make x1 a LOOP closed at C, where it was a second parent of C', id, { edges: only('e1', 'cb', 'e4', 'x1', 'x2') });
    // D2: the same by the owner alone, in one save
    id = await damagedMap('D2 loop in one save');
    r = await patch(owner, id, { edges: CLEAN() });
    expect(r.status === 200, `D2 the owner's repair save is stored (${said(r)})`);
    await refusedAsToday('D2 the owner hangs B under C and puts x1 and x2 back in one save', id, { edges: only('e1', 'cb', 'e4', 'x1', 'x2') });
    // D3: the order of the lines: x1 takes the parent slot of C and cb, a line nobody detached, would be the damaged one
    id = await damagedMap('D3 order');
    r = await patch(owner, id, { edges: CLEAN() });
    expect(r.status === 200, `D3 the owner's repair save is stored (${said(r)})`);
    await refusedAsToday('D3 x1 put back ahead of the other lines, cb would close the loop', id, { edges: only('x1', 'e1', 'cb', 'e4', 'x2') });
    // a third parent of C next to the line put back
    id = await damagedMap('Third parent');
    r = await patch(owner, id, { edges: CLEAN() });
    expect(r.status === 200, `the owner's repair save is stored (${said(r)})`);
    await refusedAsToday('both lines back plus a third parent of C (x3, never detached)', id, { edges: [...DAMAGED(), X3()] });
    r = await patch(owner, id, { edges: DAMAGED() });
    expect(r.status === 200 && keys((await get(id)).edges) === DAMAGED_KEYS, `after these refusals the owner's real Undo is still stored (${said(r)})`);
    // the approved flows when a colleague changed the lines meanwhile (the editor's conflict dialog and silent merge)
    id = await damagedMap('Colleague removed the parent');
    r = await patch(owner, id, { edges: CLEAN() });
    r = await patch(colleague, id, { edges: only('e1', 'cb', 'e4') });
    expect(r.status === 200, `the colleague hangs B under C and leaves C a root (${said(r)})`);
    r = await patch(owner, id, { edges: only('e1', 'e4', 'x1', 'x2') });
    expect(r.status === 200 && keys((await get(id)).edges) === keys(only('e1', 'e4', 'x1', 'x2')),
      `the owner keeps the owner's lines ("keep my changes"): x1 comes back as C's only parent, x2 as the loop it was: stored (${said(r)})`);
    // round 6 (A1c, the round-5 verifier's finding 2): the colleague keeps A → C; x1 back would close a loop B → C → B
    // with the colleague's C → B, a loop the map never had (the walk names m:C first and never sees it): refused, as the
    // editor's silent merge of the same Undo is refused (3e)
    id = await damagedMap('Colleague hung B under C');
    r = await patch(owner, id, { edges: CLEAN() });
    r = await patch(colleague, id, { edges: only('e1', 'e3', 'cb', 'e4') });
    expect(r.status === 200, `the colleague hangs B under C and keeps A → C (${said(r)})`);
    await refusedAsToday("[round 6: stored in round 5] A1c the owner's Undo merged with it would close a loop B → C → B that never existed (x1 with the colleague's C → B)", id,
      { edges: only('e1', 'e3', 'cb', 'e4', 'x1', 'x2') });
    // damage the stored map still has may stay: two repairs undone one by one
    id = await damagedMap('Two repairs');
    r = await patch(owner, id, { edges: DAMAGED().filter((e) => e.id !== 'x1') });
    expect(r.status === 200, `the owner deletes x1 by hand, the loop stays (${said(r)})`);
    r = await patch(owner, id, { edges: CLEAN() });
    expect(r.status === 200, `the owner repairs the rest (x2) (${said(r)})`);
    r = await patch(owner, id, { edges: DAMAGED().filter((e) => e.id !== 'x1') });
    expect(r.status === 200 && keys((await get(id)).edges) === keys(DAMAGED().filter((e) => e.id !== 'x1')), `Undo #1 puts x2 back (${said(r)})`);
    r = await patch(owner, id, { edges: DAMAGED() });
    expect(r.status === 200 && keys((await get(id)).edges) === DAMAGED_KEYS, `Undo #2 puts x1 back next to the loop the map has again (${said(r)})`);
  }

  console.log('== 2e) a line that has been back in the stored map since it was detached is forgotten, whoever put it back ==');
  {
    // C3: C has three parents; the owner deletes x1 and puts it back, the 13 Aug rule alone accepts that (x3 stays)
    const three = [...CLEAN(), X1(), X3(), X2()];
    let id = await damagedMap('C3 three parents', three);
    let r = await patch(owner, id, { edges: three.filter((e) => e.id !== 'x1') });
    expect(r.status === 200, `C3 the owner deletes only x1 (x3 stays a second parent of C) (${said(r)})`);
    r = await patch(owner, id, { edges: three });
    expect(r.status === 200 && keys((await get(id)).edges) === keys(three), `C3 the owner's Undo of that delete is stored (the 13 Aug rule alone) (${said(r)})`);
    r = await patch(colleague, id, { edges: CLEAN() });
    expect(r.status === 200 && keys((await get(id)).edges) === CLEAN_KEYS, `C3 the colleague repairs the whole map (${said(r)})`);
    await refusedAsToday("C3 the owner puts x1 back after the colleague's repair (x1 was back in the map since the owner detached it)", id, { edges: [...CLEAN(), X1()] });
    // C4: the colleague's save puts the owner's line back; later it goes again without being damage
    const four = [...CLEAN(), X1(), X3()];
    id = await damagedMap('C4 put back by a colleague', four);
    r = await patch(owner, id, { edges: four.filter((e) => e.id !== 'x1') });
    expect(r.status === 200, `C4 the owner deletes x1 (x3 stays a second parent of C) (${said(r)})`);
    r = await patch(colleague, id, { edges: four });
    expect(r.status === 200, `C4 the colleague puts x1 back (the 13 Aug rule alone) (${said(r)})`);
    r = await patch(colleague, id, { edges: four.filter((e) => e.id !== 'e3') });
    expect(r.status === 200, `C4 the colleague deletes A → C: x1 is C's parent now, x3 the second one (${said(r)})`);
    r = await patch(colleague, id, { edges: four.filter((e) => e.id !== 'e3' && e.id !== 'x1') });
    expect(r.status === 200 && keys((await get(id)).edges) === keys(only('e1', 'e2', 'e4', 'x3')), `C4 the colleague deletes x1, an ordinary line by then (${said(r)})`);
    await refusedAsToday('C4 the owner puts x1 back as a second parent of C (it was back in the map, put back by the colleague)', id, { edges: [...only('e1', 'e2', 'e4', 'x3'), X1()] });
  }

  console.log('== 2f) a deleted map takes its remembered lines with it: a new map under the same id does not inherit them ==');
  {
    const ID = 'a31repairsameid'; // a client may choose the id of a new record (15 characters a-z0-9)
    let r = await inst.api('POST', '/api/collections/goalmaps/records', { token: owner, body: { id: ID, title: 'Same id', nodes: NODES(), edges: CLEAN() } });
    expect(r.status === 200 && r.json.id === ID, `a map is created under an id the client chose (${said(r)})`);
    damage(ID);
    r = await patch(owner, ID, { edges: CLEAN() });
    expect(r.status === 200, `the owner's repair save is stored: x1 and x2 are remembered (${said(r)})`);
    r = await inst.api('DELETE', `/api/collections/goalmaps/records/${ID}`, { token: owner });
    expect(r.status === 204, `the owner deletes the map (${r.status})`);
    r = await inst.api('POST', '/api/collections/goalmaps/records', { token: owner, body: { id: ID, title: 'Same id again', nodes: NODES(), edges: CLEAN() } });
    expect(r.status === 200 && r.json.id === ID, `a new sound map is created under the same id (${said(r)})`);
    await share(ID, 'third@example.com');
    await refusedAsToday('x1 and x2 on the NEW map, which never held them', ID, { edges: DAMAGED() });
  }

  console.log('== 2g) the ORDER of the lines does not decide (damage per kind and node); a line whose step is gone does not come back ==');
  {
    const damagedMapD = async (title, edges = DAMAGED_MID(), nodes = NODES_D()) => {
      const r = await inst.api('POST', '/api/collections/goalmaps/records', { token: owner, body: { title, nodes, edges: CLEAN_D() } });
      const id = r.json && r.json.id;
      damage(id, edges);
      await share(id, 'colleague@example.com');
      await share(id, 'third@example.com');
      return id;
    };
    // the save is stored exactly as sent (the lines, in their order)
    const storedAsSent = async (label, id, edges, token = owner) => {
      const r = await patch(token, id, { edges });
      const now = (await get(id)).edges || [];
      const same = JSON.stringify(now.map((e) => [e.id, e.source, e.target])) === JSON.stringify(edges.map((e) => [e.id, e.source, e.target]));
      expect(r.status === 200 && same, `${label}: stored as sent (${said(r)}; database ${order(now)})`);
    };
    const repaired = async (label, id) => {
      const r = await patch(owner, id, { edges: CLEAN_D() });
      expect(r.status === 200 && order((await get(id)).edges) === order(CLEAN_D()), `${label}: the owner's repair save is stored (${said(r)})`);
    };
    // O3: exactly the detached lines back, B → C first: the walk flags A → C (a line nobody detached), m:C + c:F as before
    let id = await damagedMapD('O3 order');
    await repaired('O3', id);
    await storedAsSent('O3 the owner puts x1 and x2 back with x1 FIRST [x1,e1,e2,e3,e5,e4,x2]', id, lines('x1', 'e1', 'e2', 'e3', 'e5', 'e4', 'x2'));
    id = await damagedMapD('O3 twin');
    await repaired('O3 twin', id);
    await storedAsSent('O3 twin: the same lines in the order the stored map had [e1,e2,e3,x1,e5,e4,x2]', id, DAMAGED_MID());
    // S1: a colleague hangs C under D between the repair and the Undo (the new parent line at the end, as a rule or the
    // assistant writes it); the owner's Undo as the editor builds it puts x1 back at its old place, before that line
    id = await damagedMapD('S1 colleague re-hangs C');
    await repaired('S1', id);
    let r = await patch(colleague, id, { edges: lines('e1', 'e2', 'e5', 'e4', 'dc') });
    expect(r.status === 200, `S1 the colleague hangs C under D instead of A, a sound map (${said(r)})`);
    await storedAsSent("S1 the owner's Undo as lib/undoStep.js builds it [e1,e2,e5,x1,e4,dc,x2]", id, lines('e1', 'e2', 'e5', 'x1', 'e4', 'dc', 'x2'));
    id = await damagedMapD('S1b twin');
    await repaired('S1b', id);
    r = await patch(colleague, id, { edges: lines('e1', 'e2', 'e5', 'e4', 'dc') });
    expect(r.status === 200, `S1b the colleague hangs C under D (${said(r)})`);
    await storedAsSent('S1b twin: the same lines, x1 after dc [e1,e2,e5,e4,dc,x1,x2]', id, lines('e1', 'e2', 'e5', 'e4', 'dc', 'x1', 'x2'));
    // S2: the owner alone, in one save: C hung under D (a NEW line D → C, a second parent of C) and x1, x2 put back.
    // Round 5: refused, D → C is a new line that damages the map (round 4 stored it); S1 above, the colleague's move
    // and the editor's Undo, stays stored
    id = await damagedMapD('S2a one save');
    await repaired('S2a', id);
    await refusedAsToday('[round 5: stored in round 4] S2a one save hangs C under D and puts x1 and x2 back, x1 before dc [e1,e2,x1,e5,e4,dc,x2]', id, { edges: lines('e1', 'e2', 'x1', 'e5', 'e4', 'dc', 'x2') });
    await refusedAsToday('[round 5: stored in round 4] S2b twin: the same lines, x1 after dc [e1,e2,e5,e4,dc,x1,x2]', id, { edges: lines('e1', 'e2', 'e5', 'e4', 'dc', 'x1', 'x2') });
    await storedAsSent('…after those refusals the real Undo is stored', id, DAMAGED_MID());
    // what the budget still refuses, in orders that move the flag around
    id = await damagedMapD('Budget refusals');
    await repaired('Budget refusals', id);
    await refusedAsToday('a third parent of C (x3) BEFORE x1: one second parent of C more than x1 carried', id, { edges: lines('e1', 'e2', 'e3', 'x3', 'x1', 'e5', 'e4', 'x2') });
    await refusedAsToday('P3: x1 back with a NEW second parent of G (D → G) instead of x2', id, { edges: lines('e1', 'e2', 'e3', 'x1', 'e5', 'e4', 'dg') });
    await refusedAsToday('S4b: x1 early, A → C after it and C → B: a loop closed at B, which nothing detached', id, { edges: lines('e1', 'x1', 'e5', 'e4', 'x2', 'e3', 'cb2') });
    // round 5: the same lines in an order in which the walk names only the damage x1 and x2 carried (c:F, m:C) and
    // hides the loop B → C → B behind m:C; the NEW line C → B damages the map all the same
    await refusedAsToday('[round 5: stored in round 4] S4b in the order [e1,e4,e5,cb2,e3,x2,x1]: the walk names c:F and m:C only, the NEW line C → B closes a loop with x1', id, { edges: lines('e1', 'e4', 'e5', 'cb2', 'e3', 'x2', 'x1') });
    await storedAsSent('…after those refusals the real Undo is stored', id, DAMAGED_MID());
    // damage the stored map keeps (x3, never detached) counts once: it is a budget, not a licence for more of it
    id = await damagedMapD('Stored damage counts', lines('e1', 'e2', 'e3', 'x1', 'x3', 'e5', 'e4', 'x2'));
    r = await patch(owner, id, { edges: lines('e1', 'e2', 'e3', 'x3', 'e5', 'e4') });
    expect(r.status === 200, `the owner detaches x1 and x2 and keeps x3, a second parent of C (${said(r)})`);
    await refusedAsToday('x1 and x2 back next to x3 PLUS another parent of C (R → C): one second parent of C more than the stored map and x1 carry', id,
      { edges: lines('e1', 'e2', 'e3', 'x1', 'x3', 'e5', 'e4', 'x2', 'x4') });
    await storedAsSent('…x1 and x2 back next to x3 alone', id, lines('e1', 'e2', 'e3', 'x1', 'x3', 'e5', 'e4', 'x2'));
    // a pure reorder: the walk names x1 the loop at C and fc the second parent of C, the other way round than when
    // they were detached; per kind and node nothing changes
    id = await damagedMapD('Swapped names', lines('e1', 'cb', 'cf', 'fc', 'e3', 'x1'));
    r = await patch(owner, id, { edges: lines('e1', 'cb', 'cf', 'e3') });
    expect(r.status === 200, `the owner's repair detaches fc (a loop closed at C) and x1 (a second parent of C) (${said(r)})`);
    await storedAsSent('both lines back with x1 and fc swapped [e1,cb,cf,x1,e3,fc]', id, lines('e1', 'cb', 'cf', 'x1', 'e3', 'fc'));
    // note 5 of the round-2 verifier (X1): the step a remembered line starts or ends at was deleted meanwhile
    id = await damagedMapD('X1 step B deleted');
    await repaired('X1', id);
    r = await patch(colleague, id, { nodes: NODES_D().filter((n) => n.id !== 'B'), edges: lines('e1', 'e3', 'e5', 'e4') });
    expect(r.status === 200, `X1 the colleague deletes step B and R → B (${said(r)})`);
    await refusedAsToday('X1 the owner puts x1 (B → C, B is gone) and x2 back', id, { edges: lines('e1', 'e3', 'x1', 'e5', 'e4', 'x2') });
    id = await damagedMapD('X1t step F deleted');
    await repaired('X1t', id);
    r = await patch(colleague, id, { nodes: NODES_D().filter((n) => n.id !== 'F'), edges: lines('e1', 'e2', 'e3', 'e5') });
    expect(r.status === 200, `X1t the colleague deletes step F and F → G (${said(r)})`);
    await refusedAsToday('X1t the owner puts x1 and x2 (G → F, F is gone) back', id, { edges: lines('e1', 'e2', 'e3', 'x1', 'e5', 'x2') });

    console.log('== 2h) round 4: what a save takes out of the damage is remembered whatever the order of the lines (M3, M4 and their twins, either parent line of C, the units) ==');
    // M3 / M4: the server side of the editor flows R7 / R8 (the verifier's REST probe p13). Repair; the owner's assistant
    // moves C under D (chat.js move_node: a REST save of the owner, every line into C goes, the new line at the END);
    // the editor's Undo puts x1 back at its old place, BEFORE the new line, so the walk flags the new line; then the
    // same two lines are detached again (the Repair notice still on screen keeps the ids of the opening) or x1 is
    // deleted by hand; then Undo again. Twins: the same lines with the moved line before x1.
    const MOVED = lines('e1', 'e2', 'e5', 'e4', 'edge-asst-C');
    const UNDO1 = lines('e1', 'e2', 'e5', 'x1', 'e4', 'edge-asst-C', 'x2');
    const UNDO1O = lines('e1', 'e2', 'e5', 'edge-asst-C', 'x1', 'e4', 'x2');
    for (const [tag, U, again] of [['M3', UNDO1, ['x1', 'x2']], ['M3o', UNDO1O, ['x1', 'x2']], ['M4', UNDO1, ['x1']], ['M4o', UNDO1O, ['x1']]]) {
      id = await damagedMapD(`${tag} order`);
      await repaired(tag, id);
      r = await patch(owner, id, { edges: MOVED });
      expect(r.status === 200, `${tag} the owner's assistant moves C under D, the new line at the end (${said(r)})`);
      await storedAsSent(`${tag} the Undo [${order(U)}]`, id, U);
      r = await patch(owner, id, { edges: without(U, ...again) });
      expect(r.status === 200, `${tag} ${again.length === 2 ? 'Repair again from the notice still on screen detaches x1 and x2' : 'the owner deletes B → C by hand'} (${said(r)})`);
      await storedAsSent(`${tag} [round 4] the Undo of that ${again.length === 2 ? 'second repair' : 'delete'} [${order(U)}]`, id, U);
    }
    // the units: C with two parent lines has ONE second parent; both lines taken out, then both back plus a third parent
    const U2 = lines('e1', 'e2', 'e3', 'x1', 'e5', 're', 'e4');
    id = await damagedMapD('Units', U2, NODES_E());
    r = await patch(owner, id, { edges: without(U2, 'e3', 'x1') });
    expect(r.status === 200, `the owner deletes both parent lines of C (one second parent) (${said(r)})`);
    await refusedAsToday('the units: both parent lines of C back PLUS a third parent E → C (one second parent was taken out, two would come back)', id, { edges: [...U2, ...lines('ec')] });
    await refusedAsToday('…the same with E → C first', id, { edges: [...lines('ec'), ...U2] });
    await refusedAsToday('[round 5: stored in round 4] U1s: one of them (A → C) back next to a NEW parent E → C', id, { edges: [...without(U2, 'x1'), ...lines('ec')] });
    await storedAsSent('…both parent lines back alone', id, U2);
    // a hand delete of EITHER parent line of C, then its Undo, in both orders of the two lines (the walk flags the later)
    const H1 = lines('e1', 'e2', 'e3', 'x1', 'e5', 'e4'); // A → C before B → C: the walk flags B → C
    const H2 = lines('e1', 'e2', 'x1', 'e3', 'e5', 'e4'); // B → C before A → C: the walk flags A → C
    for (const [tag, stored, gone] of [['H1', H1, 'e3'], ['H2', H1, 'x1'], ['H3', H2, 'e3'], ['H4', H2, 'x1']]) {
      const flagged = stored.findIndex((e) => e.id === 'e3') > stored.findIndex((e) => e.id === 'x1') ? 'e3' : 'x1';
      id = await damagedMapD(`${tag} either parent`, stored);
      r = await patch(owner, id, { edges: without(stored, gone) });
      expect(r.status === 200, `${tag} stored [${order(stored)}]: the owner deletes ${gone === 'e3' ? 'A → C' : 'B → C'}, the line the walk ${gone === flagged ? 'flags' : 'does NOT flag'} (${said(r)})`);
      await storedAsSent(`${tag} [round 4] its Undo`, id, stored);
    }
    // the loop family: the line of a loop the walk does not flag (F → G; the walk flags G → F)
    id = await damagedMapD('Loop line');
    r = await patch(owner, id, { edges: without(DAMAGED_MID(), 'e4') });
    expect(r.status === 200, `the owner deletes F → G by hand, the line of the loop F → G → F the walk does not flag (${said(r)})`);
    await storedAsSent('L1 [round 4] the Undo of deleting F → G', id, DAMAGED_MID());
    console.log('== 2i) round 5: a NEW line that damages the map is refused next to lines put back, whatever the walk names; U3 reaches the conflict check; the Delete key on a step ==');
    // U5c: three second parents of C and the loop F → G → F repaired; part of the Undo (D → C) back; then lines back
    // together with a NEW second parent of F, of G, or a NEW loop
    const FOUR = lines('e1', 'e2', 'e3', 'x1', 'e5', 'xdc', 'rh', 'xhc', 'e4', 'x2', 're');
    id = await damagedMapD('U5c', FOUR, NODES_H());
    r = await patch(owner, id, { edges: lines('e1', 'e2', 'e3', 'e5', 'rh', 'e4', 're') });
    expect(r.status === 200, `U5c the owner's repair detaches B → C, D → C, H → C and G → F (${said(r)})`);
    await storedAsSent('U5c part of the Undo: D → C back', id, lines('e1', 'e2', 'e3', 'e5', 'xdc', 'rh', 'e4', 're'));
    await refusedAsToday('[round 5: stored in round 4] U5c then G → F back with a NEW line E → F (a second parent of F the walk does not flag)', id, { edges: lines('e1', 'e2', 'e3', 'e5', 'xdc', 'rh', 'e4', 'x2', 're', 'ef') });
    await refusedAsToday('U5c then B → C back with a NEW line D → G', id, { edges: lines('e1', 'e2', 'e3', 'x1', 'e5', 'xdc', 'rh', 'e4', 're', 'dg') });
    await refusedAsToday('U5c then G → F back with a NEW loop D → R', id, { edges: lines('e1', 'e2', 'e3', 'e5', 'xdc', 'rh', 'e4', 'x2', 're', 'dr') });
    await storedAsSent('U5c then the rest back', id, FOUR);
    // U7: H → C and B → C, each a parent line of C on a loop through C, taken out; one back with a NEW line of the other
    const D7 = lines('ch', 'hc', 'e1', 'e3', 'cb', 'x1', 'e4');
    id = await damagedMapD('U7', D7, NODES_H());
    r = await patch(owner, id, { edges: without(D7, 'hc', 'x1') });
    expect(r.status === 200, `U7 the owner deletes H → C and B → C (${said(r)})`);
    await refusedAsToday('[round 5: stored in round 4] U7 B → C back with a NEW loop line H → C (zhc) first', id, { edges: lines('ch', 'zhc', 'e1', 'e3', 'cb', 'x1', 'e4') });
    await refusedAsToday('[round 5: stored in round 4] U7m its mirror: H → C back with a NEW line B → C (zbc)', id, { edges: lines('ch', 'hc', 'e1', 'e3', 'cb', 'zbc', 'e4') });
    await storedAsSent('U7b both lines back', id, D7);
    // R9: x1 and x2 back while F → G is replaced by a NEW line with the same ends: a line of the loop with x2
    id = await damagedMapD('R9 re-created F → G');
    await repaired('R9', id);
    await refusedAsToday('[round 5: stored in round 4] R9 x1 and x2 back next to a NEW line F → G (fg9) instead of F → G', id, { edges: lines('e1', 'e2', 'e3', 'x1', 'e5', 'fg9', 'x2') });
    await storedAsSent('R9 …the real Undo is stored', id, DAMAGED_MID());
    // as in round 4: O2, x1 and x2 at the front: the walk closes the loop at G, damage neither map had (kb-app on the map
    // before the repair refuses the same save); S3: the colleague replaced F → G by fg2, the owner's Undo puts x2 before it
    id = await damagedMapD('O2 order');
    await repaired('O2', id);
    await refusedAsToday('O2 x1 and x2 put back at the front [x1,x2,e1,e2,e3,e5,e4]: the walk closes the loop at G (c:G)', id, { edges: lines('x1', 'x2', 'e1', 'e2', 'e3', 'e5', 'e4') });
    id = await damagedMapD('S3 colleague re-creates F → G', DAMAGED_MID(), NODES_H());
    await repaired('S3', id);
    r = await patch(colleague, id, { edges: lines('e1', 'e2', 'e3', 'e5', 'ch', 'fg2') });
    expect(r.status === 200, `S3 the colleague adds C → H and replaces F → G by fg2 (${said(r)})`);
    await refusedAsToday("S3 the owner's Undo as the editor builds it [e1,e2,e3,x1,e5,ch,x2,fg2]: the walk closes the loop at G (c:G)", id, { edges: lines('e1', 'e2', 'e3', 'x1', 'e5', 'ch', 'x2', 'fg2') });
    // as in round 4: D1h, B → C was one of C's parent lines; after the colleague's change it would only close a loop
    // B → C → B, damage it did not carry
    const D1H = lines('ch', 'hc', 'e1', 'e2', 'e3', 'x1');
    id = await damagedMapD('D1h', D1H, NODES_H());
    r = await patch(owner, id, { edges: lines('ch', 'e1', 'e2', 'e3') });
    expect(r.status === 200, `D1h the owner's repair detaches H → C and B → C (${said(r)})`);
    r = await patch(colleague, id, { edges: lines('ch', 'e1', 'cb') });
    expect(r.status === 200, `D1h the colleague hangs B under C and removes R → B and A → C (${said(r)})`);
    await refusedAsToday("D1h the owner's Undo would bring B → C back as a loop line only", id, { edges: lines('ch', 'e1', 'cb', 'x1') });
    // the Delete key (v1.18.4: a step goes with ALL its lines) on a step whose line damages the map, then Ctrl+Z, over
    // REST: step B (R → B, B → C), and step G of a loop of three steps (F → G, G → H)
    id = await damagedMapD('Delete step B');
    r = await patch(owner, id, { nodes: NODES_D().filter((n) => n.id !== 'B'), edges: without(DAMAGED_MID(), 'e2', 'x1') });
    expect(r.status === 200, `the owner deletes step B with its lines R → B and B → C (${said(r)})`);
    r = await patch(owner, id, { nodes: NODES_D(), edges: DAMAGED_MID() });
    let mm = await get(id);
    expect(r.status === 200 && order(mm.edges) === order(DAMAGED_MID()) && (mm.nodes || []).some((n) => n.id === 'B'),
      `Ctrl+Z brings step B and its lines back: stored (${said(r)}; ${order(mm.edges)})`);
    const LOOP3 = lines('e1', 'e2', 'e3', 'e5', 'e4', 'gh', 'hf');
    id = await damagedMapD('Delete step G of a loop', LOOP3, NODES_H());
    r = await patch(owner, id, { nodes: NODES_H().filter((n) => n.id !== 'G'), edges: without(LOOP3, 'e4', 'gh') });
    expect(r.status === 200, `the owner deletes step G with its lines F → G and G → H (${said(r)})`);
    r = await patch(owner, id, { nodes: NODES_H(), edges: LOOP3 });
    mm = await get(id);
    expect(r.status === 200 && order(mm.edges) === order(LOOP3) && (mm.nodes || []).some((n) => n.id === 'G'),
      `Ctrl+Z brings step G and its lines back (the walk names the loop at F, as before the delete): stored (${said(r)}; ${order(mm.edges)})`);
    // U3 over REST: after the owner's repair the colleague removes A → C and R → B and hangs B under C; the owner's
    // editor, not reloaded, sends its Undo with the time of the repaired map it knows: the tree check lets it through
    // (A → C is a line the family of B → C kept), so the conflict check answers 409 and the editor asks what to keep
    id = await createMap('U3 stale Undo over REST');
    damage(id);
    await share(id, 'colleague@example.com');
    r = await patch(owner, id, { edges: CLEAN() });
    const seen = (await get(id)).updated;
    expect(r.status === 200, `U3 the owner's repair is stored (${said(r)})`);
    r = await patch(colleague, id, { edges: only('e1', 'cb', 'e4') });
    expect(r.status === 200, `U3 the colleague hangs B under C and removes A → C (${said(r)})`);
    r = await patch(owner, id, { edges: DAMAGED(), base_updated: seen });
    expect(r.status === 409 && keys((await get(id)).edges) === keys(only('e1', 'cb', 'e4')),
      `U3 the owner's stale Undo (base_updated of the repaired map) is answered 409, the conflict, not 400; the colleague's lines stay (${said(r)}; ${keys((await get(id)).edges)})`);

    console.log('== 2j) round 6: no damage per step the map did not have before the detaching save (N1), no line another person remembers (N2) ==');
    // each refusal with no base_updated and with a fresh one (as an up-to-date editor sends it)
    const refusedBoth = async (label, rid, edges) => {
      await refusedAsToday(`${label} (no base_updated)`, rid, { edges });
      await refusedAsToday(`${label} (a fresh base_updated)`, rid, { edges, base_updated: (await get(rid)).updated });
    };
    const setUp = async (label, rid, steps) => {
      for (const [who, edges] of steps) {
        const rr = await patch(who === 'owner' ? owner : colleague, rid, { edges });
        expect(rr.status === 200, `${label}: the ${who}'s save [${order(edges)}] is stored (${said(rr)})`);
      }
    };
    // K5o / K5c: a line the Repair kept (A → C), deleted while the map was sound, comes back next to B → C and closes a
    // NEW loop A → C → D → A (the walk names m:C); K5f: a kept line hides a NEW second parent of F
    id = await damagedMapD('K5o', lines('e1', 'e3', 'e2', 'x1'));
    await setUp('K5o', id, [['owner', lines('e1', 'e3', 'e2')], ['owner', lines('e1', 'e2')], ['owner', lines('e2', 'cd', 'da')]]);
    await refusedBoth('[round 6: stored in round 5] K5o B → C back with the kept A → C would close a NEW loop A → C → D → A', id, lines('e2', 'cd', 'da', 'x1', 'e3'));
    id = await damagedMapD('K5c', lines('e1', 'e3', 'e2', 'x1'));
    await setUp('K5c', id, [['owner', lines('e1', 'e3', 'e2')], ['colleague', lines('e2', 'cd', 'da')]]);
    await refusedBoth('[round 6: stored in round 5] K5c the same after the colleague deleted A → C and hung A under D under C', id, lines('e2', 'cd', 'da', 'x1', 'e3'));
    id = await damagedMapD('K5f', lines('re', 'x1', 'e1', 'e5', 'fb', 'cf', 'ba', 'ab'), NODES_E());
    await setUp('K5f', id, [['owner', lines('re', 'x1', 'e1', 'e5', 'fb')], ['colleague', lines('re', 'x1', 'e1', 'e5', 'df')]]);
    await refusedBoth("[round 6: stored in round 5] K5f C → F, B → A, A → B back with the kept F → B next to the colleague's D → F (F with two parent lines it never had)", id,
      lines('e5', 'x1', 'ba', 're', 'fb', 'ab', 'e1', 'cf', 'df'));
    // A1: B hung under C with A → C kept, by the owner's second device (A1) or the colleague (A1c): B → C back would close
    // a NEW loop B → C → B
    id = await damagedMapD('A1', lines('e1', 'e2', 'e3', 'x1'));
    await setUp('A1', id, [['owner', lines('e1', 'e2', 'e3')], ['owner', lines('e1', 'e3', 'cb')]]);
    await refusedBoth("[round 6: stored in round 5] A1 B → C back would close a NEW loop B → C → B with the second device's C → B", id, lines('e1', 'e3', 'cb', 'x1'));
    id = await damagedMapD('A1c', lines('e1', 'e2', 'e3', 'x1'));
    await setUp('A1c', id, [['owner', lines('e1', 'e2', 'e3')], ['colleague', lines('e1', 'e3', 'cb')]]);
    await refusedBoth("[round 6: stored in round 5] A1c the same with the colleague's C → B", id, lines('e1', 'e3', 'cb', 'x1'));
    // A3-last (N2): D → C is the colleague's to bring back, also when the owner's save puts the owner's own B → C back
    id = await damagedMapD('A3-last', lines('e1', 'e2', 'e5', 'e3', 'x1', 'dc'));
    await setUp('A3-last', id, [['owner', lines('e1', 'e2', 'e5', 'e3', 'dc')], ['colleague', lines('e1', 'e2', 'e5', 'e3')]]);
    await refusedBoth("[round 6: stored in round 5] A3-last the owner puts B → C back with the colleague's remembered D → C (a line the owner's family kept) and without A → C", id,
      lines('e1', 'e2', 'e5', 'x1', 'dc'));
    await storedAsSent("A3 the colleague's own Undo of D → C", id, lines('e1', 'e2', 'e5', 'e3', 'dc'), colleague);
    await storedAsSent("A3 …then the owner's Undo of B → C", id, lines('e1', 'e2', 'e5', 'e3', 'x1', 'dc'));
    // A6-last: the map before the repair, the colleague's D → C gone again: stored; the same end state through two saves
    // that are each allowed (the owner's own sound edit that hangs C under A again, then the Undo of the repair)
    id = await damagedMapD('A6', lines('e1', 'e2', 'e5', 'e3', 'x1'));
    await setUp('A6', id, [['owner', lines('e1', 'e2', 'e5', 'e3')], ['colleague', lines('e1', 'e2', 'e5', 'dc')]]);
    await refusedAsToday("A6 B → C back with the kept A → C next to the colleague's D → C (C with three parent lines)", id, { edges: lines('e1', 'e2', 'e5', 'dc', 'e3', 'x1') });
    await storedAsSent('A6-last B → C back with the kept A → C and without D → C: the map before the repair', id, lines('e1', 'e2', 'e5', 'e3', 'x1'));
    id = await damagedMapD('A6 two saves', lines('e1', 'e2', 'e5', 'e3', 'x1'));
    await setUp('A6 two saves', id, [['owner', lines('e1', 'e2', 'e5', 'e3')], ['colleague', lines('e1', 'e2', 'e5', 'dc')]]);
    await storedAsSent("A6-last in two saves: the owner's own sound edit hangs C under A again", id, lines('e1', 'e2', 'e5', 'e3'));
    await storedAsSent('…then the Undo of the repair: the same end state', id, lines('e1', 'e2', 'e5', 'e3', 'x1'));
    // N1c: the count of parent lines (the colleague's third parent of C, accepted by the 13 Aug rule on the damaged map)
    id = await damagedMapD('N1c', DAMAGED_MID());
    await setUp('N1c', id, [['owner', without(DAMAGED_MID(), 'x2')], ['colleague', [...without(DAMAGED_MID(), 'x2'), ...lines('x3')]]]);
    await refusedBoth("[round 6: stored in round 5] N1c the owner's Ctrl+Z of G → F after the colleague added F → C (C with three parent lines where the map before the delete had two)", id,
      undoLines(DAMAGED_MID(), without(DAMAGED_MID(), 'x2'), [...without(DAMAGED_MID(), 'x2'), ...lines('x3')]));
    // M5: two lines detached one per save, both back in one save (the snapshot of the earlier save covers both)
    id = await damagedMapD('M5');
    await setUp('M5', id, [['owner', without(DAMAGED_MID(), 'x1')], ['owner', CLEAN_D()]]);
    await storedAsSent('M5 B → C, then G → F detached one per save, both back in one save', id, DAMAGED_MID());
  }

  console.log('== 2k) round 7: the limits of the memory (long ids, a line with U+0001, a colleague\'s flood, all maps together, 1 MB ids) ==');
  {
    const createWith = async (title, nodes, edges) => {
      const r = await inst.api('POST', '/api/collections/goalmaps/records', { token: owner, body: { title, nodes, edges } });
      return r.json && r.json.id;
    };
    // a map with these steps, created sound, its damage written past the hooks, shared with the colleague and the third person
    const damagedWith = async (title, nodes, sound, damaged) => {
      const id = await createWith(title, nodes, sound);
      damage(id, damaged);
      await share(id, 'colleague@example.com');
      await share(id, 'third@example.com');
      return id;
    };
    const short = (s) => String(s).replace(/([a-z])\1{20,}/g, (m, c) => `${c}…(${m.length})`);
    const keysOf = async (id) => short(keys((await get(id)).edges));
    // the owner's save of `edges` and the same save of a person without any memory (asked first): both refused with the
    // same answer and the map unchanged = refused as before the fix
    const asToday = async (id, edges) => {
      const before = await keysOf(id);
      const today = await patch(third, id, { edges });
      const r = await patch(owner, id, { edges });
      const after = await keysOf(id);
      return { ok: tree(today) && tree(r) && JSON.stringify(r.json) === JSON.stringify(today.json) && after === before, note: `${said(r)} | without memory: ${said(today)}` };
    };

    // a line with an id of 201 characters is not remembered; 200 characters are
    {
      const x1Long = (n) => ({ id: 'x1' + 'a'.repeat(n - 2), source: 'B', target: 'C' });
      const id201 = await damagedMap('Round 7 id of 201 characters', [...CLEAN(), x1Long(201), X2()]);
      const id200 = await damagedMap('Round 7 id of 200 characters', [...CLEAN(), x1Long(200), X2()]);
      const rep201 = await patch(owner, id201, { edges: CLEAN() });
      const rep200 = await patch(owner, id200, { edges: CLEAN() });
      const t201 = await asToday(id201, [...CLEAN(), x1Long(201), X2()]);
      const undo200 = await patch(owner, id200, { edges: [...CLEAN(), x1Long(200), X2()] });
      const now200 = (await get(id200)).edges || [];
      expect(rep201.status === 200 && rep200.status === 200 && t201.ok && undo200.status === 200 && now200.some((e) => e.id === x1Long(200).id),
        `[round 7: allowed in round 6] a detached line with an id of 201 characters is not remembered: the owner's Undo is refused with today's answer word for word and the map stays; with 200 characters the Undo is stored (repairs ${rep201.status}/${rep200.status}; 201: ${t201.note}; 200: ${said(undo200)})`);
    }

    // QUAL-2: a line whose id holds U+0001 must not pass for the remembered line whose source holds it
    {
      const S = '\u0001';
      const nq = [NODES()[0], card('A', 200, 380), card('B', 500, 380), card('Q', 800, 380), card('C', 200, 760)];
      const baseQ = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: 'B' }, { id: 'e3', source: 'A', target: 'C' }, { id: 'eq', source: 'R', target: 'Q' }];
      const idQ = await damagedWith('Round 7 U+0001', nq, baseQ, [...baseQ, { id: 'x', source: 'P' + S + 'Q', target: 'C' }]);
      const rep = await patch(owner, idQ, { edges: baseQ });
      const t = await asToday(idQ, [...baseQ, { id: 'x' + S + 'P', source: 'Q', target: 'C' }]);
      expect(rep.status === 200 && t.ok,
        `[round 7: allowed in round 6] QUAL-2: after the repair (x: "P\\u0001Q" → C detached) the owner's save of a NEW line "x\\u0001P": Q → C is refused with today's answer word for word and the map stays (repair ${said(rep)}; ${t.note})`);
    }

    // SEC-4: the colleague's flood does not push the owner's record out
    {
      const nx = [NODES()[0], card('A', 200, 380), card('B', 800, 380), card('C', 200, 760), card('X', 800, 760)];
      const eF = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: 'B' }, { id: 'e3', source: 'A', target: 'C' }, { id: 'e4', source: 'A', target: 'X' }];
      const x1F = { id: 'x1', source: 'B', target: 'C' }, x2F = { id: 'x2', source: 'B', target: 'X' };
      const idF = await damagedWith('Round 7 flood', nx, eF, [...eF, x1F, x2F]);
      const afterF = [...eF, x2F];
      const del = await patch(owner, idF, { edges: afterF });
      const rounds = [];
      for (const round of ['f', 'g']) {
        const extra = [];
        for (let i = 0; i < 1990; i++) extra.push({ id: round + i, source: 'R', target: 'X' });
        const a = await patch(colleague, idF, { edges: [...afterF, ...extra] });
        const b = await patch(colleague, idF, { edges: afterF });
        rounds.push(`${a.status}/${b.status}`);
      }
      const undo = await patch(owner, idF, { edges: [...eF, x1F, x2F] });
      const now = await keysOf(idF);
      expect(del.status === 200 && rounds.join(',') === '200/200,200/200' && undo.status === 200 && now === keys([...eF, x1F, x2F]),
        `[round 7: refused in round 6] SEC-4: the owner deletes B → C by hand; the colleague adds 1990 parent lines into X and removes them, twice; the colleague's own oldest records make room, never the owner's: the owner's Undo of B → C is stored (delete ${del.status}; the colleague's saves ${rounds.join(', ')}; the Undo ${said(undo)}; ${now})`);
    }

    // all maps together: 17 maps with about 513000 characters of memory each (780 detached lines with ids of 186
    // characters into a step with an id of 190), repaired in the order M2, M3, M1, M4 … M17: over 8388608 characters the
    // least recently written goes (M2, not M1, the map made first), and the others keep their memory
    {
      const X = 'X' + 'x'.repeat(189);
      const nl = [NODES()[0], card('A', 200, 380), card(X, 500, 760)];
      const baseL = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'A', target: X }];
      const fan = []; for (let i = 0; i < 780; i++) fan.push({ id: `d${i}-${'y'.repeat(184 - String(i).length)}`, source: 'R', target: X });
      const ids = [];
      for (let m = 1; m <= 17; m++) ids.push(await damagedWith(`Round 7 all maps M${m}`, nl, baseL, [...baseL, ...fan]));
      const writeOrder = [1, 2, 0, ...Array.from({ length: 14 }, (v, i) => i + 3)]; // M2, M3, M1, M4 … M17
      const reps = [];
      for (const i of writeOrder) reps.push((await patch(owner, ids[i], { edges: baseL })).status);
      const m2 = await asToday(ids[1], [...baseL, ...fan]);
      const others = [];
      for (const i of [0, 2, 16]) others.push((await patch(owner, ids[i], { edges: [...baseL, ...fan] })).status);
      expect(reps.every((s) => s === 200) && m2.ok && others.join(',') === '200,200,200',
        `[round 7: new in the memory] all maps together: the 17th map's memory takes the memory of all maps over 8388608 characters: the least recently written map (M2) loses its memory, its Undo is refused with today's answer word for word; the Undo of M1 (made first, written later), M3 and M17 is stored (repairs ${[...new Set(reps)].join(',')}; M2: ${m2.note.slice(0, 160)}; M1, M3, M17: ${others.join(',')})`);
    }

    // SEC-1: a colleague with edit rights adds and removes a line with an id of 1 MB, 20 times (a new id each time) while
    // a line with an id of 1 MB stays in the map; the saves stay as fast as the first one (the code before this fix
    // copied each id into the memory and read and wrote all of it on every save of the map)
    {
      const nm = [NODES()[0], card('A', 200, 380), card('B', 800, 380), card('X', 500, 760)];
      const eM = [{ id: 'e1', source: 'R', target: 'A' }, { id: 'e2', source: 'R', target: 'B' }, { id: 'e3', source: 'A', target: 'X' }];
      const x1M = { id: 'x1', source: 'B', target: 'X' };
      const idM = await damagedWith('Round 7 ids of 1 MB', nm, eM, [...eM, x1M]);
      const baseM = [...eM, x1M, { id: 'p' + 'a'.repeat(1 << 20), source: 'R', target: 'X' }];
      const timed = async (token, body) => { const t0 = Date.now(); const r = await patch(token, idM, body); return { status: r.status, ms: Date.now() - t0 }; };
      const addP = await timed(colleague, { edges: baseM });
      const times = [];
      let bad = '';
      for (let i = 1; i <= 20; i++) {
        const si = { id: `s${i}-${'b'.repeat(1 << 20)}`, source: 'B', target: 'X' };
        const a = await timed(colleague, { edges: [...baseM, si] });
        const b = await timed(colleague, { edges: baseM });
        if (a.status !== 200 || b.status !== 200) { bad = `cycle ${i}: ${a.status}/${b.status}`; break; }
        times.push(b.ms);
      }
      const first = times[0], last = times[times.length - 1];
      const moved = nm.map((n) => (n.id === 'A' ? { ...n, position: { x: 240, y: 380 } } : n));
      const ownerSave = await timed(owner, { nodes: moved });
      expect(addP.status === 200 && !bad && times.length === 20 && last <= 3 * first + 200 && ownerSave.status === 200,
        `[round 7: new in the memory] SEC-1: the colleague adds and removes a line with an id of 1 MB 20 times while one with an id of 1 MB stays in the map, and the saves stay fast: the last removal ${last} ms, at most 3 × ${first} + 200 = ${3 * first + 200} ms (all removals: ${times.join(', ')} ms; the owner's move after it ${ownerSave.status} in ${ownerSave.ms} ms${bad ? `; ${bad}` : ''})`);
    }
  }

  console.log('== 2l) round 8: a legacy map with 500 loop keys (a line to itself on every step, one loop through all of them) ==');
  {
    const N = 500;
    const nl = [NODES()[0]];
    for (let i = 0; i < N; i++) nl.push(card('s' + i, (i % 25) * 240, 380 + Math.floor(i / 25) * 380));
    const treeL = [{ id: 't0', source: 'R', target: 's0' }];
    for (let i = 1; i < N; i++) treeL.push({ id: 't' + i, source: 's' + (i - 1), target: 's' + i });
    const damageL = [{ id: 'back', source: 's' + (N - 1), target: 's0' }];
    for (let i = 0; i < N; i++) damageL.push({ id: 'self' + i, source: 's' + i, target: 's' + i });
    const created = await inst.api('POST', '/api/collections/goalmaps/records', { token: owner, body: { title: 'Round 8 loop keys', nodes: nl, edges: treeL } });
    const idL = created.json && created.json.id;
    damage(idL, [...treeL, ...damageL]);
    await share(idL, 'third@example.com');
    // the memory of the container: the resident set of its pocketbase process (docker top), sampled while a save runs
    const rssMiB = () => new Promise((resolve) => require('child_process').execFile('docker', ['top', inst.name, '-o', 'pid,rss,comm'], (err, out) => {
      if (err) { resolve(-1); return; }
      const rows = String(out).trim().split('\n').slice(1).map((l) => l.trim().split(/\s+/));
      const pb = rows.find((r) => r[2] === 'pocketbase') || rows[0];
      resolve(pb ? Math.round(Number(pb[1]) / 1024) : -1);
    }));
    const sampled = async (run) => {
      const before = await rssMiB();
      let peak = before;
      let running = true;
      const watch = (async () => { while (running) { const v = await rssMiB(); if (v > peak) peak = v; await sleep(100); } })();
      const t0 = Date.now();
      const r = await run();
      const ms = Date.now() - t0;
      running = false;
      await watch;
      const after = await rssMiB();
      return { r, ms, before, peak: Math.max(peak, after) };
    };
    const rep = await sampled(() => patch(owner, idL, { edges: treeL }));
    const health = await inst.api('GET', '/api/health');
    // the owner's Undo of the Repair, and the same save of the third person (no memory) first: today's answer
    const undoEdges = [...treeL, ...damageL];
    const beforeUndo = keys((await get(idL)).edges);
    const today = await patch(third, idL, { edges: undoEdges });
    const undo = await patch(owner, idL, { edges: undoEdges });
    const afterUndo = keys((await get(idL)).edges);
    const moved = nl.map((n) => (n.id === 's0' ? { ...n, position: { x: n.position.x + 40, y: n.position.y } } : n));
    const t1 = Date.now();
    const mv = await patch(owner, idL, { nodes: moved });
    const mvMs = Date.now() - t1;
    const grew = rep.peak - rep.before;
    expect(rep.r.status === 200 && rep.ms <= 5000 && rep.before > 0 && grew <= 150 && health.status === 200
      && tree(today) && tree(undo) && JSON.stringify(undo.json) === JSON.stringify(today.json) && afterUndo === beforeUndo
      && mv.status === 200 && mvMs <= 1000,
    `[round 8: new in the memory] R11: a legacy map with 500 loop keys: Repair is stored (200) in at most 5 s while the container's memory grows by at most 150 MiB (the code before this fix built 250501 records); the instance stays healthy; the owner's Undo of the Repair is refused with today's answer word for word and the map stays; a later move of a card is stored within 1 s (Repair ${rep.r.status} in ${rep.ms} ms, memory ${rep.before} → peak ${rep.peak} MiB (+${grew}); health ${health.status}; Undo ${said(undo)} | without memory: ${said(today)}; map unchanged ${afterUndo === beforeUndo}; move ${mv.status} in ${mvMs} ms)`);
  }

  console.log('== 2m) round 9: the save that cuts a sound map of 3000 steps down to the limits of a map costs what the same save costs without a walk of its stored lines ==');
  {
    const N = 3000;
    // a chain of N steps under the goal, written straight into the database (a map over the limits of a map: a
    // template run can store one); its steps are notes, so that the change log of the save that deletes them writes
    // no row per step and the save itself is cheap
    const nodesN = [NODES()[0]];
    for (let i = 1; i < N; i++) nodesN.push({ id: 'n' + i, type: 'note', position: { x: (i % 50) * 240, y: 380 + Math.floor(i / 50) * 200 }, data: {} });
    const chainN = [];
    for (let i = 1; i < N; i++) chainN.push({ id: 'k' + i, source: i === 1 ? 'R' : 'n' + (i - 1), target: 'n' + i });
    // its lines from the goal down: a walk of the tree rule over them climbs the whole chain above each line (N²/2
    // steps); from the last step up: the walk climbs nothing, so on any code this save costs what it costs without a
    // walk of the stored lines (the control). Everything else about the two maps and their saves is the same.
    const mapOf = async (title, edges) => {
      const id = await createMap(title, []);
      const nj = JSON.stringify(nodesN).replace(/'/g, "''");
      const ej = JSON.stringify(edges).replace(/'/g, "''");
      execSync(`docker exec -i ${inst.name} sqlite3 /app/pb_data/data.db`, { input: `UPDATE goalmaps SET nodes = '${nj}', edges = '${ej}' WHERE id = '${id}';\n` });
      return id;
    };
    const cut = { nodes: nodesN.slice(0, 11), edges: chainN.slice(0, 10) }; // within the limits, so the server takes it
    const timedCut = async (id) => { const t0 = Date.now(); const r = await patch(owner, id, cut); return { status: r.status, ms: Date.now() - t0 }; };
    // interleaved pairs, the control first; the first pair warms the instance up and does not count; the medians compared
    const PAIRS = 4;
    const control = [], chain = [];
    let bad = '';
    for (let i = 0; i < PAIRS && !bad; i++) {
      const idC = await mapOf(`Round 9 control ${i}`, chainN.slice().reverse());
      const idT = await mapOf(`Round 9 chain ${i}`, chainN);
      const stored = ((await get(idT)).nodes || []).length;
      const rc = await timedCut(idC);
      const rt = await timedCut(idT);
      if (stored !== N || rc.status !== 200 || rt.status !== 200) bad = `pair ${i}: ${stored} steps stored, saves ${rc.status}/${rt.status}`;
      else if (i) { control.push(rc.ms); chain.push(rt.ms); }
    }
    const median = (l) => { const s = l.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
    const mc = median(control), mt = median(chain);
    expect(!bad && chain.length === PAIRS - 1 && mt <= 1.5 * mc + 300,
      `[round 9: new in the memory] R16: the save that cuts a sound map of ${N} steps (its lines from the goal down) to 11 steps takes at most 1.5 × the same save of the same map with its lines from the last step up (whose walk costs nothing) + 300 ms, the medians of ${PAIRS - 1} interleaved pairs after a warm-up pair (the code before this fix walked the stored lines: N²/2 steps): ${mt} ms ≤ 1.5 × ${mc} + 300 = ${Math.round(1.5 * mc + 300)} ms (chain ${chain.join(', ')} ms; control ${control.join(', ')} ms${bad ? `; ${bad}` : ''})`);
  }

  console.log('== 2c) the memory lives in the server process only: after a restart the Undo is refused as before ==');
  {
    const id = await createMap('Damaged restart');
    damage(id);
    let r = await patch(owner, id, { edges: CLEAN() });
    expect(r.status === 200, `the repair save is stored (${said(r)})`);
    await inst.restart();
    r = await patch(owner, id, { edges: DAMAGED() });
    expect(tree(r), `after a restart of the server the lines are forgotten: the Undo save is refused as before the fix (${said(r)})`);
    expect(keys((await get(id)).edges) === CLEAN_KEYS, '…and the database keeps the repaired map');
    // the server's log (written out by the restart): neither remembering nor forgetting lines failed in part 2
    const sql = (q) => { try { return execSync(`docker exec -i ${inst.name} sqlite3 /app/pb_data/auxiliary.db`, { input: q + '\n' }).toString().trim(); } catch (e) { return 'error ' + String(e.message).slice(0, 80); } };
    const total = sql('SELECT count(*) FROM _logs;');
    const warned = sql("SELECT count(*) FROM _logs WHERE message LIKE '%detached lines%' OR message LIKE '%remembered lines%';");
    expect(Number(total) > 0 && warned === '0', `the server logged no failure of remembering or forgetting lines (${warned} of ${total} log rows)`);
  }

  // ---------- 3) the editor ----------
  const { page, chyby, novaStranka } = await H.browser({ viewport: { width: 1920, height: 1000 } });
  const authOf = async (email) => (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: H.PW } })).json;
  const ownerAuth = await authOf('owner@example.com');
  // A page leave over unsaved work asks first (beforeunload): note it and leave, so that a refused save does not
  // block the rest of the suite (on the unfixed release the reload after Undo stopped here)
  const leaveWarnings = [];
  const noteLeave = (p) => p.on('dialog', async (d) => { leaveWarnings.push(d.type()); try { await d.accept(); } catch { /* already gone */ } });
  noteLeave(page);
  await page.evaluateOnNewDocument((t, r) => {
    localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: r }));
    localStorage.setItem('kb-lang', 'cs');
  }, ownerAuth.token, ownerAuth.record);
  // a 400 of a refused save, as the browser and the app write it
  const refused = (list) => list.filter((c) => /400 \(Bad Request\)|Invalid map data|Neplatná data mapy|mapa je strom/.test(c));
  const open = async (p, id) => {
    await p.goto(`${inst.base}/map/${id}`, { waitUntil: 'networkidle2' });
    await p.waitForFunction(() => document.querySelectorAll('.react-flow__node').length >= 6, { timeout: 45000 }).catch(() => {});
    await sleep(1500);
  };
  const canvasEdges = (p) => p.evaluate(() => [...document.querySelectorAll('.react-flow__edge')].map((e) => e.getAttribute('data-id')).sort().join(','));
  const toasts = (p, onlyNew = false) => p.evaluate((fresh) => [...document.querySelectorAll('[data-testid="toast-viewport"] > div')]
    .filter((el) => !fresh || !el.hasAttribute('data-a31-seen'))
    .map((el) => (el.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean)).filter((l) => l.length), onlyNew);
  // marks the toasts on the screen now: toasts(p, true) then lists only the ones that came after
  const markToasts = (p) => p.evaluate(() => { for (const el of document.querySelectorAll('[data-testid="toast-viewport"] > div')) el.setAttribute('data-a31-seen', ''); });
  const NOTICE = (count) => [tr('cs', 'node.mapBroken'), tr('cs', 'node.mapBrokenHint', { count }), tr('cs', 'node.repairAction')].join(' | ');
  const undoButton = (p) => p.evaluate((title) => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.getAttribute('title') || '').startsWith(title) && x.offsetParent !== null);
    return b ? (b.disabled ? 'disabled' : 'enabled') : 'missing';
  }, tr('cs', 'toolbar.undoTitle'));
  const clickUndo = async (p) => {
    const h = await p.evaluateHandle((title) => [...document.querySelectorAll('button')]
      .find((x) => (x.getAttribute('title') || '').startsWith(title) && !x.disabled && x.offsetParent !== null) || null, tr('cs', 'toolbar.undoTitle'));
    const el = h.asElement();
    if (!el) return false;
    await el.click();
    return true;
  };
  const clickRepair = (p) => p.evaluate((label) => {
    const b = document.querySelector('[data-repair-map]');
    if (!b || (b.innerText || '').trim() !== label) return false;
    b.click();
    return true;
  }, tr('cs', 'node.repairAction'));
  const saveError = (p) => p.evaluate(() => { const b = document.querySelector('[data-testid="save-error"]'); return b ? `${b.getAttribute('data-kind')}: ${(b.innerText || '').slice(0, 120)}` : ''; });
  const waitDb = async (fn, ms = 10000) => { const t0 = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t0 > ms) return false; await sleep(250); } };
  const pageWith = async (id) => {
    const p = await novaStranka();
    noteLeave(p);
    await p.evaluateOnNewDocument((t, r) => {
      localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: r }));
      localStorage.setItem('kb-lang', 'cs');
    }, ownerAuth.token, ownerAuth.record);
    await open(p, id);
    return p;
  };
  const textOnPage = (p, text) => p.evaluate((x) => document.body.innerText.includes(x), text);
  // the card's title: a press there drags the card (buttons of the card lie elsewhere)
  const titleCenter = (p, id) => p.evaluate((nid) => {
    const n = document.querySelector(`.react-flow__node[data-id="${nid}"]`);
    if (!n) return null;
    const el = [...n.querySelectorAll('*')].find((x) => x.children.length === 0 && (x.textContent || '').trim() === `Card ${nid}`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + Math.min(20, r.width / 2), y: r.y + r.height / 2 };
  }, id);
  const dragBy = async (p, from, dx) => {
    await p.mouse.move(from.x, from.y);
    await p.mouse.down();
    await p.mouse.move(from.x + dx / 2, from.y, { steps: 6 });
    await p.mouse.move(from.x + dx, from.y, { steps: 6 });
    await sleep(150);
    await p.mouse.up();
  };

  console.log('== 3a) the editor: Repair → Undo is stored; the console has no 400; after a reload the map offers Repair again ==');
  {
    const id = await createMap('Damaged UI');
    damage(id);
    await open(page, id);
    const errorsAtStart = chyby.length;
    const list = (await toasts(page)).map((l) => l.join(' | '));
    expect(list.includes(NOTICE(2)), `the damaged map offers Repair (${JSON.stringify(list).slice(0, 200)})`);
    expect(await canvasEdges(page) === 'e1,e2,e3,e4,x1,x2', `the canvas draws all 6 lines (${await canvasEdges(page)})`);
    expect(await clickRepair(page), 'Repair is clicked');
    expect(await waitDb(async () => (await canvasEdges(page)) === 'e1,e2,e3,e4', 5000), `Repair detached x1 and x2 on the canvas (${await canvasEdges(page)})`);
    expect(await waitDb(async () => keys((await get(id)).edges) === CLEAN_KEYS), `the database holds the repaired map (${keys((await get(id)).edges)})`);
    expect(await undoButton(page) === 'enabled', `Repair is a step of Undo (${await undoButton(page)})`);
    await markToasts(page);
    expect(await clickUndo(page), 'Undo is clicked');
    expect(await waitDb(async () => (await canvasEdges(page)) === 'e1,e2,e3,e4,x1,x2', 5000), `Undo drew x1 and x2 again (${await canvasEdges(page)})`);
    expect(await waitDb(async () => keys((await get(id)).edges) === DAMAGED_KEYS), `the database holds the lines again after the Undo (${keys((await get(id)).edges)})`);
    await sleep(2500); // a refused save would show up by now (autosave 1.2 s)
    expect(refused(chyby.slice(errorsAtStart)).length === 0, `the console has no refused save (400) (${refused(chyby.slice(errorsAtStart)).join(' | ').slice(0, 240) || 'none'})`);
    expect(await saveError(page) === '', `the editor does not say "not saved" (${await saveError(page) || 'no banner'})`);
    // as before the fix: no new notice after the Undo (the one shown on opening lasts its 30 s; a reload shows it again)
    const after = (await toasts(page, true)).map((l) => l.join(' | '));
    expect(!after.some((l) => l.startsWith(tr('cs', 'node.mapBroken'))), `no new Repair notice after the Undo, as before the fix (${JSON.stringify(after).slice(0, 200) || 'none'})`);
    const warningsBefore = leaveWarnings.length;
    await open(page, id);
    expect(leaveWarnings.length === warningsBefore, `the reload does not warn about unsaved work (${leaveWarnings.slice(warningsBefore).join(', ') || 'no warning'})`);
    expect(await canvasEdges(page) === 'e1,e2,e3,e4,x1,x2', `after a reload the canvas draws all 6 lines (${await canvasEdges(page)})`);
    const again = (await toasts(page)).map((l) => l.join(' | '));
    expect(again.includes(NOTICE(2)), `after a reload the map offers Repair again (${JSON.stringify(again).slice(0, 200)})`);
    expect(keys((await get(id)).edges) === DAMAGED_KEYS, 'the database still holds the lines after the reload');
    const rest = chyby.slice(errorsAtStart);
    expect(rest.length === 0, `the console is clean in this part (${rest.join(' | ').slice(0, 240) || 'no errors'})`);
  }

  console.log('== 3b) the editor: Repair → a move → Undo → Undo; both steps are stored ==');
  {
    const id = await createMap('Damaged UI move');
    damage(id);
    await open(page, id);
    const errorsAtStart = chyby.length;
    const startF = posOf(await get(id), 'F');
    expect(await clickRepair(page), 'Repair is clicked');
    expect(await waitDb(async () => keys((await get(id)).edges) === CLEAN_KEYS), `the database holds the repaired map (${keys((await get(id)).edges)})`);
    const from = await titleCenter(page, 'F');
    expect(!!from, 'card F has a title to grab');
    if (from) await dragBy(page, from, 120);
    expect(await waitDb(async () => Math.abs((posOf(await get(id), 'F').x || 0) - startF.x) > 40), `the move of F is stored (${JSON.stringify(startF)} → ${JSON.stringify(posOf(await get(id), 'F'))})`);
    expect(await clickUndo(page), 'Undo #1 (the move) is clicked');
    expect(await waitDb(async () => posOf(await get(id), 'F').x === startF.x), `Undo #1 put F back in the database (${JSON.stringify(posOf(await get(id), 'F'))})`);
    expect(keys((await get(id)).edges) === CLEAN_KEYS, '…and the map is still repaired');
    expect(await clickUndo(page), 'Undo #2 (the repair) is clicked');
    expect(await waitDb(async () => keys((await get(id)).edges) === DAMAGED_KEYS), `Undo #2 put x1 and x2 back in the database (${keys((await get(id)).edges)})`);
    expect(posOf(await get(id), 'F').x === startF.x, 'F stays where it started');
    await sleep(2500);
    expect(await canvasEdges(page) === 'e1,e2,e3,e4,x1,x2', `the canvas draws all 6 lines (${await canvasEdges(page)})`);
    expect(refused(chyby.slice(errorsAtStart)).length === 0, `the console has no refused save (400) (${refused(chyby.slice(errorsAtStart)).join(' | ').slice(0, 240) || 'none'})`);
    expect(await saveError(page) === '', `the editor does not say "not saved" (${await saveError(page) || 'no banner'})`);
  }

  console.log("== 3c) the editor: a colleague's save between Repair and Undo ==");
  {
    const id = await createMap('Damaged UI colleague');
    damage(id);
    expect((await share(id, 'colleague@example.com')).status === 200, 'the map is shared with a colleague for editing');
    const p = await pageWith(id);
    const errorsAtStart = chyby.length;
    expect(await clickRepair(p), 'Repair is clicked');
    expect(await waitDb(async () => keys((await get(id)).edges) === CLEAN_KEYS), `the database holds the repaired map (${keys((await get(id)).edges)})`);
    const fresh = await get(id);
    const moved = (fresh.nodes || []).map((n) => (n.id === 'G' ? { ...n, position: { x: n.position.x + 80, y: n.position.y } } : n));
    const r = await patch(colleague, id, { nodes: moved, base_updated: fresh.updated });
    expect(r.status === 200, `the colleague moves G meanwhile (${said(r)})`);
    await sleep(2500); // the live channel brings the colleague's change to the owner's editor
    expect(await clickUndo(p), 'the owner clicks Undo');
    expect(await waitDb(async () => keys((await get(id)).edges) === DAMAGED_KEYS, 15000), `the database holds x1 and x2 again (${keys((await get(id)).edges)})`);
    const m = await get(id);
    expect(posOf(m, 'G').x === posOf(fresh, 'G').x + 80, `the colleague's move of G stays (${JSON.stringify(posOf(m, 'G'))})`);
    await sleep(2500);
    const mine = chyby.slice(errorsAtStart);
    expect(refused(mine).length === 0, `the console has no refused save (400) (${refused(mine).join(' | ').slice(0, 240) || 'none'})`);
    console.log(`  (info) console in this part: ${mine.join(' | ').slice(0, 300) || 'nothing'}`);
    expect(await saveError(p) === '', `the editor does not say "not saved" (${await saveError(p) || 'no banner'})`);
    await p.close();
  }

  // a colleague changes the LINES between the owner's Repair and Undo (REST, like another open editor would)
  const colleagueLines = async (id, edges) => {
    const cur = await get(id);
    return patch(colleague, id, { nodes: cur.nodes, edges, base_updated: cur.updated });
  };

  console.log('== 3d) the editor: the colleague hangs B under C and removes A → C meanwhile; Undo → conflict dialog → keep my changes ==');
  {
    const id = await createMap('Damaged UI conflict');
    damage(id);
    expect((await share(id, 'colleague@example.com')).status === 200, 'the map is shared with a colleague for editing');
    const p = await pageWith(id);
    const errorsAtStart = chyby.length;
    expect(await clickRepair(p), 'Repair is clicked');
    expect(await waitDb(async () => keys((await get(id)).edges) === CLEAN_KEYS), `the database holds the repaired map (${keys((await get(id)).edges)})`);
    await sleep(1500);
    const r = await colleagueLines(id, only('e1', 'cb', 'e4'));
    expect(r.status === 200, `the colleague hangs B under C, C becomes a root (${said(r)})`);
    await waitDb(() => textOnPage(p, tr('cs', 'banner.mapChanged')), 15000);
    expect(await clickUndo(p), 'the owner clicks Undo (of the Repair) without reloading');
    const dialog = await waitDb(() => textOnPage(p, tr('cs', 'conflict.title')), 10000);
    expect(dialog, `the editor asks what to keep (${tr('cs', 'conflict.title')})`);
    const kept = await p.evaluate((label) => { const b = [...document.querySelectorAll('button')].find((x) => (x.innerText || '').trim() === label); if (!b) return false; b.click(); return true; }, tr('cs', 'conflict.keepMine'));
    expect(kept, `"${tr('cs', 'conflict.keepMine')}" is clicked`);
    const stored = await waitDb(async () => {
      const db = (await get(id)).edges || [];
      return db.some((e) => e.id === 'x1') && db.some((e) => e.id === 'x2') && db.map((e) => e.id).sort().join(',') === await canvasEdges(p);
    }, 15000);
    const db = (await get(id)).edges || [];
    expect(stored, `the owner's lines are stored as the canvas shows them, x1 and x2 included (${keys(db)}; canvas ${await canvasEdges(p)})`);
    expect(!(db.some((e) => e.id === 'x1') && db.some((e) => e.id === 'cb')), 'the database does not end with a loop B → C → B that never existed (x1 together with cb)');
    await sleep(2500);
    const mine = chyby.slice(errorsAtStart);
    expect(refused(mine).length === 0, `the console has no refused save (400) (${refused(mine).join(' | ').slice(0, 240) || 'none'})`);
    console.log(`  (info) console in this part: ${mine.join(' | ').slice(0, 300) || 'nothing'}`);
    expect(await saveError(p) === '', `the editor does not say "not saved" (${await saveError(p) || 'no banner'})`);
    await p.close();
  }

  // round 6 (A1e, A1d: the round-5 verifier's finding 2 in the editor): the colleague, or the owner's second device,
  // hangs B under C and KEEPS A → C between the owner's Repair and Undo. The Undo would bring B → C back as a line that
  // closes a loop B → C → B with C → B, a loop the map never had; round 5 merged it without asking and stored that loop.
  // Now it is refused as kb-app refuses it: 400, "not saved"; the database keeps the re-hung lines, the canvas draws the
  // Undo (the conservative choice: a loop that never existed is new damage).
  const rejectedBanner = (p) => p.evaluate(() => { const b = document.querySelector('[data-testid="save-error"]'); return b ? `${b.getAttribute('data-kind')}: ${(b.innerText || '').replace(/\s+/g, ' ').trim()}` : ''; });
  const REJECTED_HEAD = tr('cs', 'saveState.unsaved.rejected', { reason: '\u0000' }).split('\u0000')[0];
  for (const [part, tag, who, title] of [['3e', 'A1e', 'the colleague', 'Damaged UI merge'], ['3e2', 'A1d', "the owner's second device", 'Damaged UI second device']]) {
    console.log(`== ${part}) the editor: ${who} hangs B under C and keeps A → C meanwhile; Undo → refused (400, "not saved"), as kb-app refuses it (${tag}) ==`);
    const id = await createMap(title);
    damage(id);
    expect((await share(id, 'colleague@example.com')).status === 200, 'the map is shared with a colleague for editing');
    const p = await pageWith(id);
    const errorsAtStart = chyby.length;
    expect(await clickRepair(p), 'Repair is clicked');
    expect(await waitDb(async () => keys((await get(id)).edges) === CLEAN_KEYS), `the database holds the repaired map (${keys((await get(id)).edges)})`);
    await sleep(1500);
    const cur = await get(id);
    const r = await patch(tag === 'A1d' ? owner : colleague, id, { nodes: cur.nodes, edges: only('e1', 'e3', 'cb', 'e4'), base_updated: cur.updated });
    expect(r.status === 200, `${tag}: ${who} hangs B under C (R → A → C → B), a sound tree (${said(r)})`);
    await sleep(3000);
    expect(await clickUndo(p), `${tag}: the owner clicks Undo (of the Repair) without reloading`);
    const theirs = keys(only('e1', 'e3', 'cb', 'e4'));
    const shown = await waitDb(async () => (await rejectedBanner(p)).startsWith('rejected: '), 15000);
    await sleep(2500); // a second save would show up by now (autosave 1.2 s)
    const db = (await get(id)).edges || [];
    const canvas = await canvasEdges(p);
    const banner = await rejectedBanner(p);
    const mine = chyby.slice(errorsAtStart);
    console.log(`  (info) ${tag}: canvas ${canvas}; database ${keys(db)}; conflict dialog ${await textOnPage(p, tr('cs', 'conflict.title')) ? 'shown' : 'not shown'}; console ${mine.join(' | ').slice(0, 300) || 'nothing'}`);
    expect(refused(mine).length > 0, `[round 6: stored in round 5] ${tag}: the save of the Undo is refused with 400 and the tree reason, as kb-app refuses it (${refused(mine).join(' | ').slice(0, 240) || 'no 400'})`);
    expect(shown && banner.startsWith(`rejected: ${REJECTED_HEAD}`) && /strom/.test(banner),
      `[round 6: stored in round 5] ${tag}: the editor says the changes are not saved, the server refused them (${banner.slice(0, 160) || 'no banner'})`);
    expect(keys(db) === theirs, `[round 6: stored in round 5] ${tag}: the database keeps the re-hung lines, no loop B → C → B that never existed (${keys(db)})`);
    expect(/(^|,)x1(,|$)/.test(canvas) && /(^|,)x2(,|$)/.test(canvas) && canvas !== db.map((e) => e.id).sort().join(','),
      `[round 6: stored in round 5] ${tag}: the canvas draws the Undo (x1, x2) and the database does not hold it: the two told apart, as kb-app does (canvas ${canvas}; database ${keys(db)})`);
    await p.close();
  }

  // ---------- round 3: a rule or the assistant moves the repaired step, then Undo (the order of the lines) ----------
  // Every map save a page sends, with the order of its lines and the answer (printed as evidence).
  const watchSaves = (p) => {
    const list = [];
    p.on('request', (rq) => {
      if (rq.method() !== 'PATCH' || !/\/api\/collections\/goalmaps\/records\//.test(rq.url())) return;
      let body = {}; try { body = JSON.parse(rq.postData() || '{}'); } catch { /* not JSON */ }
      list.push({ rq, edges: body.edges ? body.edges.map((e) => e.id) : null, status: null });
    });
    p.on('response', (rs) => { const s = list.find((x) => x.rq === rs.request()); if (s) s.status = rs.status(); });
    return { mark: () => list.length, since: (n) => list.slice(n).map((s) => `${s.status} [${(s.edges || ['(no lines)']).join(',')}]`).join(' ; ') || 'nothing' };
  };
  // the end of an Undo flow: the database holds x1 and x2 again and equals the canvas; no 400, no "not saved"
  const undoStored = async (p, label, dbEdges, errorsAtStart, saves, mark) => {
    const ok = await waitDb(async () => {
      const db = await dbEdges();
      return db.some((e) => e.id === 'x1') && db.some((e) => e.id === 'x2') && db.map((e) => e.id).sort().join(',') === await canvasEdges(p);
    }, 15000);
    await sleep(2500); // a refused save would show up by now (autosave 1.2 s)
    const db = await dbEdges();
    console.log(`  (info) ${label}: the editor sent ${saves.since(mark)}`);
    expect(ok, `${label}: the Undo is stored: the database holds x1 and x2 again and equals the canvas (${order(db)}; canvas ${await canvasEdges(p)})`);
    const mine = chyby.slice(errorsAtStart);
    expect(refused(mine).length === 0, `${label}: the console has no refused save (400) (${refused(mine).join(' | ').slice(0, 240) || 'none'})`);
    expect(await saveError(p) === '', `${label}: the editor does not say "not saved" (${await saveError(p) || 'no banner'})`);
  };
  // round 4 (R7 / R8): Repair once more from the notice of the opening, which stays on screen for 30 s and keeps the
  // ids the walk flagged at the opening (x1, x2). After the Undo, x1 sits before the moved line again, so the walk of
  // the stored map flags the moved line, not x1; then Undo again. Before round 4 that Undo was refused (400, "Uzel C
  // má více rodičů") and the editor said "not saved".
  const repairAgain = async (p, label, dbEdges, openedAt, saves) => {
    const before = await dbEdges();
    const shown = await p.evaluate(() => !!document.querySelector('[data-repair-map]'));
    expect(shown, `${label} the Repair notice of the opening is still on screen (${Math.round((Date.now() - openedAt) / 1000)} s after opening; it lasts 30 s)`);
    if (!shown) return;
    expect(await clickRepair(p), `${label} Repair is clicked again, in that notice`);
    const want = order(before.filter((e) => e.id !== 'x1' && e.id !== 'x2'));
    expect(await waitDb(async () => order(await dbEdges()) === want), `${label} the second repair is stored: x1 and x2 detached again (${order(await dbEdges())})`);
    const mark = saves.mark();
    const errorsBefore = chyby.length;
    expect(await clickUndo(p), `${label} the owner clicks Undo again`);
    await undoStored(p, `${label} [round 4] the Undo of the second repair`, dbEdges, errorsBefore, saves, mark);
  };
  // a kanban rule "a step done → move it under D"; a colleague marks C done after the owner's repair; the rule moves C
  // under D on the server (helpers.js: edges.push of edge-rule-move-C, AT THE END) and the owner's open editor merges
  // it without asking (the rule run is the evidence); then the owner undoes the repair
  // again (round 4, R8): after the Undo, Repair once more from the notice of the opening (still on screen for its 30 s,
  // with the ids flagged at the opening: x1 and x2), then Undo again
  const kanbanFlow = async (label, edges, again = false) => {
    const r0 = await inst.api('POST', '/api/collections/goalmaps/records', { token: owner, body: { title: `Damaged UI ${label}`, nodes: NODES_D(), edges: CLEAN_D() } });
    const id = r0.json && r0.json.id;
    damage(id, edges);
    await share(id, 'colleague@example.com');
    const rr = await inst.api('POST', '/api/kb/rules/save', { token: owner, body: { map: id, name: `${label} kanban`, trigger: { type: 'node_status_changed', status: 'done' }, actions: [{ type: 'move_node', to: 'D' }] } });
    expect(rr.status === 200 && rr.json && rr.json.rule, `${label} a kanban rule "a step done → move it under D" is saved (${rr.status})`);
    const openedAt = Date.now();
    const p = await pageWith(id);
    const saves = watchSaves(p);
    const errorsAtStart = chyby.length;
    expect(await clickRepair(p), `${label} Repair is clicked`);
    expect(await waitDb(async () => order((await get(id)).edges) === order(CLEAN_D())), `${label} the database holds the repaired map (${order((await get(id)).edges)})`);
    await sleep(1500);
    const cur = await get(id);
    const done = (cur.nodes || []).map((n) => (n.id === 'C' ? { ...n, data: { ...n.data, status: 'done' } } : n));
    const r = await patch(colleague, id, { nodes: done, base_updated: cur.updated });
    const after = (await get(id)).edges || [];
    const last = after[after.length - 1] || {};
    expect(r.status === 200 && last.source === 'D' && last.target === 'C' && !after.some((e) => e.id === 'e3'),
      `${label} the colleague marks C done and the rule moves C under D, the new line at the end (${said(r)}; ${order(after)})`);
    const merged = await waitDb(async () => (await canvasEdges(p)).split(',').includes(last.id) && !(await canvasEdges(p)).split(',').includes('e3'), 15000);
    expect(merged, `${label} the owner's editor merged the rule's move without asking (canvas ${await canvasEdges(p)}; strip ${await textOnPage(p, tr('cs', 'banner.mapChanged')) ? 'shown' : 'not shown'})`);
    const mark = saves.mark();
    const errorsBefore = chyby.length;
    expect(await clickUndo(p), `${label} the owner clicks Undo (of the Repair)`);
    await undoStored(p, label, async () => (await get(id)).edges || [], errorsBefore, saves, mark);
    const end = (await get(id)).edges || [];
    expect(end.some((e) => e.id === last.id) && !end.some((e) => e.id === 'e3'), `${label} the rule's move stays: C hangs under D, A → C is not back (${order(end)})`);
    if (again) await repairAgain(p, label, async () => (await get(id)).edges || [], openedAt, saves);
    expect(refused(chyby.slice(errorsAtStart)).length === 0, `${label} no refused save in the whole flow`);
    await p.close();
  };

  console.log('== 3k) on v1.18.4: the Delete key on a step whose line damages the map, then Ctrl+Z: stored (no 400, no "not saved") ==');
  {
    const id = await createMap('Damaged UI delete key');
    damage(id);
    const p = await pageWith(id);
    const errorsAtStart = chyby.length;
    // select a card by a click near the top of its title (away from its buttons), as ui-delete-key-tree.js does
    const select = async (nid) => {
      const h = await p.$(`.react-flow__node[data-id="${nid}"] h3`);
      if (!h) return false;
      const b = await h.boundingBox();
      await p.mouse.click(b.x + Math.min(12, b.width / 2), b.y + b.height / 2);
      await sleep(350);
      return p.evaluate((i) => !!document.querySelector(`.react-flow__node[data-id="${i}"].selected`), nid);
    };
    const ctrlZ = async () => { await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); };
    for (const [step, gone] of [['B', ['e2', 'x1']], ['G', ['e4', 'x2']]]) {
      expect(await select(step), `card ${step} is selected`);
      await p.keyboard.press('Delete');
      const deleted = await waitDb(async () => { const m = await get(id); return !(m.nodes || []).some((n) => n.id === step) && keys(m.edges) === keys(without(DAMAGED(), ...gone)); });
      expect(deleted, `the Delete key removed step ${step} with its lines ${gone.join(' and ')} (database ${keys((await get(id)).edges)})`);
      await sleep(1500);
      const errorsBefore = chyby.length;
      await ctrlZ();
      const back = await waitDb(async () => { const m = await get(id); return (m.nodes || []).some((n) => n.id === step) && keys(m.edges) === DAMAGED_KEYS; }, 15000);
      await sleep(2500); // a refused save would show up by now (autosave 1.2 s)
      const m = await get(id);
      expect(back, `Ctrl+Z brings step ${step} and its lines back, and the database stores them (${keys(m.edges)})`);
      expect(refused(chyby.slice(errorsBefore)).length === 0, `Ctrl+Z of deleting ${step}: the console has no refused save (400) (${refused(chyby.slice(errorsBefore)).join(' | ').slice(0, 240) || 'none'})`);
      expect(await saveError(p) === '', `Ctrl+Z of deleting ${step}: the editor does not say "not saved" (${await saveError(p) || 'no banner'})`);
    }
    expect(await canvasEdges(p) === 'e1,e2,e3,e4,x1,x2', `the canvas draws all 6 lines again (${await canvasEdges(p)})`);
    expect(refused(chyby.slice(errorsAtStart)).length === 0, 'no refused save in the whole flow');
    await p.close();
  }

  console.log('== 3f) [U8g] the editor: Repair → a kanban rule moves C under D (the new line at the end) → Undo; B → C sits in the middle of the lines ==');
  await kanbanFlow('U8g', DAMAGED_MID());
  console.log('== 3g) [U10] control: the same with B → C as the LAST line of the map ==');
  await kanbanFlow('U10', DAMAGED_LAST());
  console.log('== 3i) [R8] round 4: U8g, then Repair again from the notice still on screen (the ids of the opening) → Undo again ==');
  await kanbanFlow('R8', DAMAGED_MID(), true);

  console.log("== 3h) [U7f] the editor: Repair → the person's own assistant moves C under D (a confirmed card in the open editor) → Undo ==");
  try {
    // the assistant runs for real on its own instance, with a fake model that answers from a queue (as ai-chat-funkce.js);
    // its confirmed move_node writes the map through chat.js (PATCH with the person's own token, the new line at the
    // end) and the panel tells the open editor (kb-map-changed), which merges it as the person's own change
    const queue = [];
    const llm = await H.httpMock((req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
      const o = queue.shift() || { content: 'OK.' };
      const message = { role: 'assistant', content: o.content || '' };
      if (o.tool_calls) message.tool_calls = o.tool_calls;
      res.end(JSON.stringify({ message, prompt_eval_count: 100, eval_count: 20, done: true }));
    });
    const ai = await H.startInstance({ slug: 'map-repair-undo-ai', addHostGateway: true, env: { KB_UVODNI_MAPA: 0, KB_UPDATE_CHECK: 0, TZ: 'Europe/Prague', KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: llm.base, KB_CHAT_MODEL: 'm-a' } });
    await ai.register('owner@example.com');
    const aiToken = await ai.login('owner@example.com');
    const aiAuth = (await ai.api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'owner@example.com', password: H.PW } })).json;
    // again (round 4, R7): after the Undo, Repair once more from the notice of the opening, then Undo again
    const assistantFlow = async (label, TITLE, again = false) => {
      const r0 = await ai.api('POST', '/api/collections/goalmaps/records', { token: aiToken, body: { title: TITLE, nodes: NODES_D(), edges: CLEAN_D() } });
      const id = r0.json && r0.json.id;
      execSync(`docker exec -i ${ai.name} sqlite3 /app/pb_data/data.db`, { input: `UPDATE goalmaps SET edges = '${JSON.stringify(DAMAGED_MID()).replace(/'/g, "''")}' WHERE id = '${id}';\n` });
      const aiEdges = async () => ((await ai.api('GET', `/api/collections/goalmaps/records/${id}`, { token: aiToken })).json || {}).edges || [];
      expect(order(await aiEdges()) === order(DAMAGED_MID()), `${label} the damaged map on the assistant's instance (${order(await aiEdges())})`);
      const p = await novaStranka();
      noteLeave(p);
      await p.evaluateOnNewDocument((t, rcd) => {
        localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: rcd }));
        localStorage.setItem('kb-lang', 'cs');
        try { localStorage.setItem('kb-relax-rano:' + rcd.id, new Date().toLocaleDateString('en-CA')); } catch { /* no relax today */ }
      }, aiAuth.token, aiAuth.record);
      const saves = watchSaves(p);
      const openedAt = Date.now();
      await p.goto(`${ai.base}/map/${id}`, { waitUntil: 'networkidle2' });
      await p.waitForFunction(() => document.querySelectorAll('.react-flow__node').length >= 7, { timeout: 45000 }).catch(() => {});
      await sleep(again ? 500 : 1500);
      const errorsAtStart = chyby.length;
      expect(await clickRepair(p), `${label} Repair is clicked`);
      expect(await waitDb(async () => order(await aiEdges()) === order(CLEAN_D())), `${label} the database holds the repaired map (${order(await aiEdges())})`);
      if (!again) await sleep(1500);
      // the assistant's panel: open it, ask, confirm the card
      if (!(await p.$('[data-testid="chat-input"]'))) { const tab = await p.$('[data-testid="chat-tab"]'); if (tab) await tab.click(); }
      await p.waitForSelector('[data-testid="chat-input"]', { timeout: 15000 }).catch(() => {});
      const morning = await p.$('[data-testid="chat-porada-ne"]');
      if (morning) await morning.click();
      queue.push({ tool_calls: [{ function: { name: 'move_node', arguments: { map_id: TITLE, node_id: 'Card C', parent_id: 'Card D' } } }] });
      await p.click('[data-testid="chat-input"]');
      await p.keyboard.type('Přesuň krok Card C pod Card D');
      await p.keyboard.press('Enter');
      const card = await p.waitForSelector('[data-testid="chat-akce"][data-stav="ceka"]', { timeout: 20000 }).then(() => true).catch(() => false);
      expect(card, `${label} the assistant proposes the move as a card to confirm`);
      queue.push({ content: 'Hotovo.' });
      if (card) await p.click('[data-testid="chat-akce"][data-stav="ceka"] [data-testid="chat-akce-ano"]');
      const confirmed = await p.waitForSelector('[data-testid="chat-akce"][data-stav="hotovo"]', { timeout: 20000 }).then(() => true).catch(() => false);
      // the card may say "done" a moment before its save is read back: wait for the database (at most 10 s)
      await waitDb(async () => { const db = await aiEdges(); const z = db[db.length - 1] || {}; return z.source === 'D' && z.target === 'C'; });
      const after = await aiEdges();
      const last = after[after.length - 1] || {};
      expect(confirmed && last.source === 'D' && last.target === 'C' && /^edge-/.test(last.id) && !after.some((e) => e.id === 'e3'),
        `${label} the confirmed card moved C under D on the server, the new line at the end (${order(after)})`);
      const merged = await waitDb(async () => (await canvasEdges(p)).split(',').includes(last.id) && !(await canvasEdges(p)).split(',').includes('e3'), 15000);
      expect(merged, `${label} the open editor took the assistant's move over (canvas ${await canvasEdges(p)}; strip ${await textOnPage(p, tr('cs', 'banner.mapChanged')) ? 'shown' : 'not shown'})`);
      const mark = saves.mark();
      const errorsBefore = chyby.length;
      expect(await clickUndo(p), `${label} the owner clicks Undo (of the Repair)`);
      await undoStored(p, label, aiEdges, errorsBefore, saves, mark);
      const end = await aiEdges();
      expect(end.some((e) => e.id === last.id) && !end.some((e) => e.id === 'e3'), `${label} the assistant's move stays: C hangs under D, A → C is not back (${order(end)})`);
      if (again) await repairAgain(p, label, aiEdges, openedAt, saves);
      expect(refused(chyby.slice(errorsAtStart)).length === 0, `${label} no refused save in the whole flow`);
      await p.close();
    };
    await assistantFlow('U7f', 'Damaged UI assistant');
    console.log("== 3j) [R7] round 4: U7f, then Repair again from the notice still on screen (the ids of the opening) → Undo again ==");
    await assistantFlow('R7', 'Damaged UI assistant again', true);
    ai.stop();
  } catch (e) {
    expect(false, `the assistant flows U7f and R7 ran to the end (${String(e && e.message || e).slice(0, 200)})`);
  }
}, { nazev: 'MAP-REPAIR-UNDO' });
