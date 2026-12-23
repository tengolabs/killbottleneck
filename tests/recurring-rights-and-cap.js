// A recurring task that would stop quietly (analysis 6: S3-01, S3-06):
//   · repetition of a task with somebody else's due date can be turned on or changed only by who set the date or by the
//     owner of the project — the rule runs with the rights of who saved it, so the first tick used to break it for good
//   · a rule that broke is told to its author too, not only to the owner of the project, and in words
//   · more than ten recurring tasks ticked off in one save: the rest comes back in the hourly pass, by the day of the tick
//   · the health of a process does not call a task "on time" when it stayed done and its due date has passed
const H = require('./_harness');
const { expect } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'recurring-rights', env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0 } });
  const { api } = inst;
  const ST = await inst.superuser();
  const T = {};
  for (const [k, name] of [['petr', 'Petr Svoboda'], ['jana', 'Jana Dvořáková']]) { await inst.register(`${k}@e2e.cz`, { full_name: name }); T[k] = await inst.login(`${k}@e2e.cz`); }
  const today = inst.exec('date +%F').trim(); // the day of the instance
  const plus = (n) => { const [y, m, d] = today.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
  const node = (id, data, type) => ({ id, type: type || 'goalNode', position: { x: 0, y: 100 }, data: { title: id, status: 'todo', ...data } });
  const makeMap = async (who, title, nodes, more = {}) => (await api('POST', '/api/collections/goalmaps/records', { token: T[who], body: {
    title, kind: 'process', ...more, nodes: [node('root', { apexText: title, title }, 'apexNode'), ...nodes], edges: nodes.map((n) => ({ id: `e-${n.id}`, source: 'root', target: n.id })) } })).json;
  const repeat = (who, map, id, advance, more = {}) => api('POST', '/api/kb/rules/save', { token: T[who], body: { map, name: `Opakování ${id}`, node_id: id,
    trigger: { type: 'node_status_changed', status: 'done' }, conditions: [], actions: [{ type: 'set_status', status: 'todo' }, { type: 'set_deadline', advance }], ...more } });
  const update = (who, mapId, nodeId, data) => api('POST', '/api/kb/node-update', { token: T[who], body: { mapId, nodeId, data } });
  const read = async (id) => (await api('GET', `/api/collections/goalmaps/records/${id}`, { token: ST })).json;
  const data = async (id, n) => (await read(id)).nodes.find((x) => x.id === n).data;
  const rules = async (who, id) => (await api('GET', `/api/kb/rules?map=${id}`, { token: T[who] })).json.rules || [];
  const runs = async (who, id) => (await api('GET', `/api/kb/rule-runs?map=${id}`, { token: T[who] })).json.runs || [];
  const broken = async (who) => ((await api('GET', '/api/collections/notifications/records?perPage=200&sort=created', { token: T[who] })).json.items || []).filter((n) => n.type === 'rule_broken');
  const hourly = async () => (await api('POST', '/api/kb/run-rule-schedule', { token: ST })).json.fired;

  console.log('== who may turn the repetition on ==');
  const M = await makeMap('petr', 'Provoz', [node('w1', { title: 'Týdenní report', owner: 'jana@e2e.cz', deadline: today }), node('w2', { title: 'Zálohy', owner: 'jana@e2e.cz' }), node('w3', { title: 'Úklid', owner: 'jana@e2e.cz' })], { team_access: 'edit' });
  let r = await repeat('jana', M.id, 'w1', 'weekly');
  expect(r.status === 403 && /Týdenní report/.test(r.json.error || '') && /zadal/.test(r.json.error || ''), `somebody else's due date: refused and told why (${r.status}: ${r.json.error})`);
  expect((await rules('petr', M.id)).length === 0, 'and no rule is left behind');
  r = await repeat('petr', M.id, 'w1', 'weekly');
  const rule = r.json.rule || {};
  expect(r.status === 200 && !!rule.id, `the owner of the project turns it on (${r.status})`);
  r = await repeat('jana', M.id, 'w1', 'daily', { id: rule.id });
  let kept = (await rules('petr', M.id)).find((x) => x.id === rule.id) || {};
  expect(r.status === 403 && kept.created_by === 'petr@e2e.cz' && kept.actions[1].advance === 'weekly', `Jana cannot change its rhythm, the rule stays the owner's (${r.status}; ${kept.created_by}, ${((kept.actions || [])[1] || {}).advance})`);
  r = await api('POST', '/api/kb/rules/save', { token: T.jana, body: { map: M.id, id: rule.id, enabled: false } });
  const r2 = await api('POST', '/api/kb/rules/save', { token: T.jana, body: { map: M.id, id: rule.id, enabled: true } });
  kept = (await rules('petr', M.id)).find((x) => x.id === rule.id) || {};
  expect(r.status === 200 && r2.status === 200 && kept.created_by === 'petr@e2e.cz', `switching the rule off and on is not a change of its author (${r.status}, ${r2.status}, ${kept.created_by})`);
  await update('jana', M.id, 'w1', { status: 'done' });
  let d = await data(M.id, 'w1');
  expect(d.status === 'todo' && d.deadline === plus(7), `Jana ticks it off → it comes back in a week (${d.status}, ${d.deadline})`);
  await update('jana', M.id, 'w2', { deadline: today });
  r = await repeat('jana', M.id, 'w2', 'daily');
  await update('jana', M.id, 'w2', { status: 'done' });
  d = await data(M.id, 'w2');
  expect(r.status === 200 && d.status === 'todo' && d.deadline === plus(1), `a due date she set herself: she turns it on and it works (${r.status}; ${d.status}, ${d.deadline})`);
  r = await repeat('jana', M.id, 'w3', 'daily');
  await update('jana', M.id, 'w3', { status: 'done' });
  d = await data(M.id, 'w3');
  expect(r.status === 200 && d.status === 'todo' && d.deadline === plus(1), `a task without a due date: the same (${r.status}; ${d.status}, ${d.deadline})`);

  console.log('== a rule that broke: its author hears of it too ==');
  r = await api('POST', '/api/kb/rules/save', { token: T.jana, body: { map: M.id, name: 'Posun o měsíc', node_id: 'w1', trigger: { type: 'node_status_changed', status: 'in_progress' }, conditions: [], actions: [{ type: 'set_deadline', relative_days: 30 }] } });
  expect(r.status === 200, `a general rule is saved as before (${r.status})`);
  await update('jana', M.id, 'w1', { status: 'in_progress' });
  await update('jana', M.id, 'w1', { status: 'todo' });
  await update('jana', M.id, 'w1', { status: 'in_progress' });
  const [bp, bj] = [await broken('petr'), await broken('jana')];
  expect(bp.length === 1 && bj.length === 1, `the owner and the author, each once (${bp.length}, ${bj.length})`);
  expect(/Termín úkolu „Týdenní report" smí změnit jen zadavatel nebo vlastník projektu\. Opravte ho/.test((bj[0] || {}).text || ''), `the reason is a sentence in the language of the project's owner (${(bj[0] || {}).text})`);
  expect((await data(M.id, 'w1')).deadline === plus(7), 'and the due date of somebody else did not move');

  console.log('== fourteen recurring tasks ticked off in one save ==');
  const ids = Array.from({ length: 14 }, (_, i) => `u${i}`);
  const P = await makeMap('jana', 'Úklid', ids.map((id) => node(id, { title: `Úklid ${id}`, owner: 'jana@e2e.cz', deadline: today })));
  for (const id of ids) await repeat('jana', P.id, id, 'daily');
  const bulk = async (map, list, status) => { const c = await read(map); return api('PATCH', `/api/collections/goalmaps/records/${map}`, { token: T.jana, body: { base_updated: c.updated, edges: c.edges,
    nodes: c.nodes.map((n) => (list.includes(n.id) ? { ...n, data: { ...n.data, status } } : n)) } }); };
  r = await bulk(P.id, ids, 'done');
  const state = async (map) => { const l = (await read(map)).nodes.filter((n) => n.type === 'goalNode').map((n) => n.data); return { done: l.filter((x) => x.status === 'done').length, tomorrow: l.filter((x) => x.status === 'todo' && x.deadline === plus(1)).length }; };
  let s = await state(P.id);
  expect(r.status === 200 && s.tomorrow === 10 && s.done === 4, `the cap of ten holds: ten are back, four wait (${r.status}; ${JSON.stringify(s)})`);
  let l = await runs('jana', P.id);
  const waiting = l.filter((x) => x.status === 'skipped');
  expect(waiting.length === 4 && waiting.every((x) => /do hodiny/.test(x.detail)), `the history says they come back within the hour (${waiting.length}: ${(waiting[0] || {}).detail})`);
  let h = (await api('GET', `/api/kb/process-health?map=${P.id}&today=${plus(1)}`, { token: T.jana })).json;
  expect(h.late === 4 && h.ok === 10, `a day later the health would not call the four "on time" (${h.late} late, ${h.ok} ok)`);
  const fired = await hourly();
  s = await state(P.id);
  expect(fired === 4 && s.done === 0 && s.tomorrow === 14, `the hourly pass brings them back (${fired}; ${JSON.stringify(s)})`);
  h = (await api('GET', `/api/kb/process-health?map=${P.id}&today=${plus(1)}`, { token: T.jana })).json;
  expect(h.late === 0 && h.ok === 14, `and the health is right (${h.late} late, ${h.ok} ok)`);
  l = await runs('jana', P.id);
  expect(l.filter((x) => x.status === 'ok').length === 14, `fourteen runs in the history (${l.filter((x) => x.status === 'ok').length})`);
  expect(await hourly() === 0, 'the next pass has nothing left to do');
  const day = (await api('GET', `/api/kb/my-day?today=${today}&since=${encodeURIComponent(inst.exec(`date -u -d "@$(date -d '${today} 00:00' +%s)" +%FT%TZ`).trim())}`, { token: T.jana })).json;
  expect((day.sections.doneToday || []).filter((i) => /^Úklid u/.test(i.title)).length === 14, `"Done today" counts all fourteen (${(day.sections.doneToday || []).filter((i) => /^Úklid u/.test(i.title)).length})`);

  console.log('== what waits is judged by the day of the tick and by what happened meanwhile ==');
  const ids2 = Array.from({ length: 13 }, (_, i) => `v${i}`);
  const Q = await makeMap('jana', 'Zavírání', ids2.map((id) => node(id, { title: `Zavřít ${id}`, owner: 'jana@e2e.cz', deadline: plus(-1) })));
  for (const id of ids2) await repeat('jana', Q.id, id, 'daily');
  await bulk(Q.id, ids2, 'done');
  const left = (await read(Q.id)).nodes.filter((n) => n.data.status === 'done').map((n) => n.id);
  expect(left.length === 3, `three wait (${left.join(', ')})`);
  // ticked off yesterday ten minutes before midnight, the pass comes after midnight
  const lastNight = inst.exec(`date -u -d "@$(( $(date -d '${today} 00:00' +%s) - 600 ))" "+%F %T.000Z"`).trim();
  inst.exec(`sqlite3 /app/pb_data/data.db "UPDATE rule_runs SET created = '${lastNight}' WHERE map = '${Q.id}' AND node_id = '${left[0]}'"`);
  await update('jana', Q.id, left[1], { status: 'in_progress' }); // opened again by hand
  const off = (await rules('jana', Q.id)).find((x) => x.node_id === left[2]);
  await api('POST', '/api/kb/rules/save', { token: T.jana, body: { map: Q.id, id: off.id, enabled: false } });
  const n = await hourly();
  const [a, b, c] = [await data(Q.id, left[0]), await data(Q.id, left[1]), await data(Q.id, left[2])];
  expect(n === 1 && a.status === 'todo' && a.deadline === today, `ticked off last night → due today, no day is skipped (${n}; ${a.status}, ${a.deadline})`);
  expect(b.status === 'in_progress' && b.deadline === plus(-1), `opened again by hand → left alone (${b.status}, ${b.deadline})`);
  expect(c.status === 'done', `the repetition was switched off meanwhile → stays done (${c.status})`);
  await update('jana', Q.id, left[1], { status: 'done' });
  d = await data(Q.id, left[1]);
  expect(d.status === 'todo' && d.deadline === plus(1) && await hourly() === 0, `ticked off later: comes back at once, only once (${d.status}, ${d.deadline})`);
}, { nazev: 'RECURRING TASK: RIGHTS AND CAP' });
