// Sémantika řádkových akcí (frontend/src/lib/taskActions.js) — unit, bez dockeru.
// Hlídá to, co se nedá poznat z UI a co se při úpravách nejsnáz rozbije:
// plán počítaný ode DNEŠKA (ne od propadlého termínu), jeho samovolné vypršení
// změnou dne, a rozpoznání cíle (úkol × uzel mapy × nápad) ze dvou různých
// tvarů položky, které v aplikaci existují.
//
// ⚠️ Klíčové: plánování se NESMÍ dotknout termínu (rozhodnutí Richarda
// 27. 7. 2026) — proto tu žádná akce nemapuje na pole `deadline`.
// Funkce se vytahují ze zdrojáku (vzor cleanmap-parity.js) — soubor importuje
// datovou vrstvu přes alias @/, který mimo Vite neexistuje.
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const ok = (c, m) => (c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)));

function extractFn(src, name) {
  const start = src.search(new RegExp('(export )?function ' + name + '\\b'));
  if (start < 0) throw new Error('funkce nenalezena: ' + name);
  let i = src.indexOf('{', start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) { i++; break; } }
  }
  return src.slice(start, i).replace(/^export /, '');
}

const src = fs.readFileSync(path.join(__dirname, '../frontend/src/lib/taskActions.js'), 'utf8');
// The day itself (todayKey, dayKey, shiftDay) lives in lib/day.js since the "one key of the day" package —
// a pure module, taken whole (its function declarations land in this scope, as the import does in the app).
// pořadí = závislosti: planDate a planState volají todayKey, availableActions volá toTarget
/* eslint-disable no-eval, no-unused-vars */
eval(fs.readFileSync(path.join(__dirname, '../frontend/src/lib/day.js'), 'utf8').replace(/^export /gm, ''));
const planDate = eval('(' + extractFn(src, 'planDate') + ')');
const planState = eval('(' + extractFn(src, 'planState') + ')');
const toTarget = eval('(' + extractFn(src, 'toTarget') + ')');
const availableActions = eval('(' + extractFn(src, 'availableActions') + ')');
/* eslint-enable no-eval, no-unused-vars */

const expectedDay = (offset) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('en-CA');
};

console.log('== plánování (kdy to chci řešit) ==');
{
  ok(/^\d{4}-\d{2}-\d{2}$/.test(planDate('tomorrow')), `formát YYYY-MM-DD (${planDate('tomorrow')})`);
  ok(planDate('today') === expectedDay(0), 'dnes = dnešek');
  ok(planDate('tomorrow') === expectedDay(1), 'zítra = dnešek + 1 den');

  const nw = planDate('nextWeek');
  const nwDate = new Date(nw + 'T00:00:00');
  ok(nwDate.getDay() === 1, `příští týden padne na pondělí (${nw}, den ${nwDate.getDay()})`);
  const daysAhead = Math.round((nwDate - new Date(expectedDay(0) + 'T00:00:00')) / 86400000);
  ok(daysAhead >= 1 && daysAhead <= 7, `příští týden je 1–7 dní dopředu (${daysAhead})`);
  ok(daysAhead > 0, 'příští týden nikdy nevrátí dnešek');

  // JÁDRO: plán se počítá ode dneška. Propadlý úkol se naplánováním na zítra
  // musí dostat do budoucnosti, jinak tlačítko nic neřeší.
  ok(planDate('tomorrow') > expectedDay(0), 'plán vždy míří do budoucnosti');

  let threw = false;
  try { planDate('sometime'); } catch { threw = true; }
  ok(threw, 'neznámé naplánování vyhodí chybu (nezapíše tiše nesmysl)');
}

console.log('== stav plánu (vyprší sám, bez úklidu) ==');
{
  ok(planState(expectedDay(0)) === 'today', 'dnešní plán = today');
  ok(planState(expectedDay(1)) === 'tomorrow', 'zítřejší plán = tomorrow');
  ok(planState(expectedDay(5)) === 'later', 'vzdálenější plán = later');
  ok(planState(expectedDay(-1)) === '', 'včerejší plán NEPLATÍ (vyprší sám, bez cronu)');
  ok(planState('') === '' && planState(undefined) === '' && planState(null) === '',
    'prázdná hodnota = žádný plán');
}

console.log('== rozpoznání cíle (dva tvary položky) ==');
{
  // tvar „Můj den"
  const mydayTask = { kind: 'task', id: 'T1', raw: {} };
  const mydayNode = { kind: 'node', id: 'n5', mapId: 'M1' };
  const mydayIdea = { kind: 'idea', id: 'B1' };
  ok(JSON.stringify(toTarget(mydayTask)) === JSON.stringify({ kind: 'task', id: 'T1', mapId: '', nodeId: '' }),
    'Můj den: úkol → cíl typu task');
  ok(JSON.stringify(toTarget(mydayNode)) === JSON.stringify({ kind: 'node', id: 'n5', mapId: 'M1', nodeId: 'n5' }),
    'Můj den: uzel → cíl typu node (id uzlu = id položky)');
  ok(toTarget(mydayIdea).kind === 'idea', 'Můj den: nápad → cíl typu idea');

  // tvar stránky Úkoly
  const tableTask = { id: 'T2', map_id: 'M1', node_id: 'n9' };
  const tableNode = { id: 'node-item-M1-n9', isNode: true, map_id: 'M1', node_id: 'n9' };
  ok(toTarget(tableTask).kind === 'task' && toTarget(tableTask).id === 'T2',
    'Úkoly: úkol pověšený na uzel je pořád ÚKOL (píše se do tasks, ne do mapy)');
  ok(toTarget(tableNode).kind === 'node' && toTarget(tableNode).nodeId === 'n9'
    && toTarget(tableNode).mapId === 'M1',
    'Úkoly: řádek uzlu → cíl typu node podle map_id/node_id, ne podle id řádku');

  ok(toTarget({ kind: 'node', id: 'n1' }) === null, 'uzel bez mapy → null (osiřelý řádek, nesahat)');
  ok(toTarget(null) === null, 'prázdná položka → null');
}

console.log('== nabídka akcí ==');
{
  ok(JSON.stringify(availableActions({ kind: 'task', id: 'T1' })) === JSON.stringify(['done', 'plan']),
    'úkol: hotovo + naplánovat (žádné „odložit termín" — termín je dohoda)');
  ok(JSON.stringify(availableActions({ kind: 'node', id: 'n1', mapId: 'M1' })) === JSON.stringify(['done', 'plan']),
    'uzel mapy umí totéž co úkol');
  ok(JSON.stringify(availableActions({ kind: 'idea', id: 'B1' })) === JSON.stringify(['plan']),
    'nápad ze zásobníku: jen naplánovat (hotovo u nápadu nedává smysl)');
  ok(availableActions({ kind: 'delegated', id: 'T3' }).length === 0,
    'delegovanou práci NEjde odbavit za druhého (řádek je jen hlídání termínu)');
  ok(availableActions({ kind: 'node', id: 'n1' }).length === 0, 'nerozpoznaný cíl → žádné akce');
}

// One step saved by the targeted route, the old whole-project path only as the fallback
// (patchNodeData). The two network calls are replaced by stubs; the decision between them is the code under test.
(async () => {
  console.log('== one step: the route, and when the old path is taken ==');
  const calls = [];
  let routeAnswer = null; // a function: returns the answer or throws
  /* eslint-disable no-eval, no-unused-vars */
  const nodeUpdate = async (...args) => { calls.push(['route', ...args]); return routeAnswer(); };
  const patchNodeDataLegacy = async (...args) => { calls.push(['legacy', ...args]); return [{ id: 'n1', data: { status: 'legacy' } }]; };
  let freshNodes = null; // what a read of the project brings (the "step is gone" branch)
  const base44 = { entities: { GoalMap: { filter: async (q) => { calls.push(['read', q.id]); return freshNodes ? [{ id: q.id, nodes: freshNodes }] : []; } } } };
  const valueChangedMeanwhile = eval('(' + extractFn(src, 'valueChangedMeanwhile') + ')');
  const patchNodeData = eval('(async ' + extractFn(src, 'patchNodeData') + ')'); // the declaration is async; extractFn starts at "function"
  const mergeSavedNode = eval('(' + extractFn(src, 'mergeSavedNode') + ')');
  /* eslint-enable no-eval, no-unused-vars */
  const refusal = (status, body) => Object.assign(new Error('refused'), { status, response: body });
  const run = async (answer, ...args) => {
    calls.length = 0; routeAnswer = answer;
    try { return { res: await patchNodeData('M1', 'n1', ...args) }; } catch (e) { return { err: e }; }
  };
  const list = [{ id: 'n0', data: { status: 'todo' } }, { id: 'n1', data: { status: 'todo', title: 'A' } }];

  let r = await run(() => ({ success: true, node: { id: 'n1', data: { status: 'done', title: 'A' } } }), { status: 'done' });
  ok(calls.length === 1 && calls[0][0] === 'route' && JSON.stringify(calls[0].slice(1, 4)) === JSON.stringify(['M1', 'n1', { status: 'done' }]),
    'a change of one step is ONE request to the route (no download of the project)');
  ok(JSON.stringify(mergeSavedNode(list, r.res)) === JSON.stringify([list[0], { id: 'n1', data: { status: 'done', title: 'A' } }]),
    'the stored step replaces the one in the caller\'s list, the others stay');

  r = await run(() => ({ success: true, node: { id: 'n1', data: {} } }), { deadline: '2026-12-20' }, { type: 'apexNode' }, { ocekavane: { deadline: '2026-12-10' } });
  ok(calls[0][4] === 'apexNode' && JSON.stringify(calls[0][5]) === JSON.stringify({ deadline: '2026-12-10' }), 'the type of the step and the expected value travel with the request');

  r = await run(() => { throw refusal(409, { code: 'expected_mismatch', field: 'deadline', current: '2026-12-15' }); }, { deadline: '2026-12-20' }, null, { ocekavane: { deadline: '2026-12-10' } });
  ok(r.err && r.err.message === 'kalendarZmenaMezitim' && r.err.pole === 'deadline' && r.err.aktualni === '2026-12-15' && calls.length === 1,
    'the value changed meanwhile → the same error the calendar always got (field + current value), no second attempt');

  r = await run(() => { throw refusal(404, { status: 404, message: 'The requested resource wasn\'t found.', data: {} }); }, { status: 'done' });
  ok(!r.err && calls.length === 2 && calls[1][0] === 'legacy' && Array.isArray(r.res.nodes), 'a server without the route (bare 404) → the old path');
  ok(mergeSavedNode(list, r.res) === r.res.nodes, 'the old path brings the whole list of steps and the caller takes it');

  r = await run(() => { throw refusal(400, { code: 'legacy_save', error: 'two parents' }); }, { status: 'done' });
  ok(!r.err && calls.length === 2 && calls[1][0] === 'legacy', 'a project the route will not rewrite (legacy_save) → the old path');

  const gone = () => { throw refusal(404, { code: 'node_not_found', error: 'x' }); };
  freshNodes = [{ id: 'n0', data: { status: 'done' } }];
  r = await run(gone, { status: 'done' });
  ok(!r.err && calls.length === 2 && calls[1][0] === 'read' && r.res.nodes === freshNodes,
    'a step that is gone → the project is READ and its fresh steps returned; nothing is written (no save of the unchanged project)');
  ok(mergeSavedNode(list, r.res).length === 1, '…so the step leaves the caller\'s list');
  r = await run(gone, { deadline: '2026-12-20' }, null, { ocekavane: { deadline: '2026-12-10' } });
  ok(r.err && r.err.message === 'kalendarZmenaMezitim' && r.err.pole === 'deadline' && r.err.aktualni === '' && calls.length === 2,
    'a step that is gone, with an expected value → "changed meanwhile" (current value empty), as before');
  r = await run(gone, { deadline: '2026-12-20' }, null, { ocekavane: { deadline: '' } });
  ok(!r.err && r.res.nodes === freshNodes, 'a step that is gone, expected empty → the fresh list, as before');
  freshNodes = [{ id: 'n1', data: { status: 'todo' } }];
  r = await run(gone, { status: 'done' });
  ok(!r.err && calls.length === 3 && calls[2][0] === 'legacy', 'the step is back at the second look (put back in between) → the old path writes it');
  freshNodes = null;
  r = await run(gone, { status: 'done' });
  ok(r.err && r.err.message === 'mapNotFound', 'the project itself is gone → the error the old path gave');

  for (const [status, code] of [[403, 'status_only'], [403, 'own_work_only'], [404, 'map_not_found'], [400, 'refused'], [409, 'map_conflict'], [402, undefined], [500, undefined]]) {
    r = await run(() => { throw refusal(status, code ? { code, error: 'x' } : { error: 'x' }); }, { title: 'B' });
    ok(r.err && r.err.status === status && calls.length === 1, `a refusal ${status}${code ? ' ' + code : ''} is shown, never retried by the old path`);
  }
  r = await run(() => { throw Object.assign(new Error('offline'), { status: 0 }); }, { status: 'done' });
  ok(r.err && calls.length === 1, 'no connection → the error, not a second attempt by the old path');

  ok(JSON.stringify(mergeSavedNode(list, { node: null, nodeId: 'n1' })) === JSON.stringify([list[0]]),
    'saved, but the answer carries no step (a rule took it away at once) → the step leaves the list');

  console.log(`\n${fail === 0 ? '🟢' : '🔴'} TASK ACTIONS PASS ${pass} / FAIL ${fail}`);
  process.exit(fail === 0 ? 0 : 1);
})();
