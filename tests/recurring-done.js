// A recurring task ticked off (analysis 6: S3-02, S3-03, S2-07; decided by the product owner on 22 Dec 2026):
//   · the assigner hears "done" of every pass — the rule that puts the task back does not take it away again
//   · who ticked it off is not told that "the rule moved the due date"; somebody else's tick is still told
//   · "Done today" counts it, and the task stands under its next due date as well
//   · a due date put back by hand = the task is simply open again
//   · the statistics of the e-mails count it too, "on time" by the day it was done for
const H = require('./_harness');
const { expect } = H;

H.beh(async () => {
  console.log('== unit: the statistics of the e-mails ==');
  global.__hooks = require('path').join(__dirname, '..', 'server', 'pb_hooks');
  const S = require('../server/pb_hooks/mailStats.js');
  const row = (day, id, to, via, map) => ({ day, kind: 'node', item_id: id, to, title: id, via: via || '', map: map || 'm1' });
  const by = S.doneByDay([ // newest first
    row('2026-12-21', 'a', 'todo', 'rule:r1'), row('2026-12-21', 'a', 'done'),
    row('2026-12-21', 'b', 'todo'), row('2026-12-21', 'b', 'done'),
    row('2026-12-21', 'c', 'done', '', 'm1'), row('2026-12-21', 'c', 'done', '', 'm2'),
  ]);
  const ids = (by['2026-12-21'] || []).map((x) => `${x.map}/${x.id}`).sort().join(' ');
  expect(ids === 'm1/a m1/c m2/c', `put back by the rule = done, put back by the person = not, the same id in two projects = two (${ids})`);
  const rec = (o) => ({ getString: (k) => String(o[k] === undefined ? '' : o[k]) });
  const fake = {
    findRecordById: () => rec({ nodes: JSON.stringify([{ id: 'a', data: { deadline: '2026-12-28' } }, { id: 'c', data: { deadline: '2026-12-20' } }]) }),
    findRecordsByFilter: (col, f) => (col === 'map_changes' && /via ~ "rule:%"/.test(f) ? [rec({ map: 'm1', item_id: 'a', from: '2026-12-19', created: '2026-12-21 08:00:00.000Z' })] : []),
  };
  const due = S.withDeadlines(fake, [{ kind: 'node', id: 'a', map: 'm1', day: '2026-12-21' }, { kind: 'node', id: 'c', map: 'm1', day: '2026-12-21' }]);
  expect(due[0].deadline === '2026-12-19', `the due day of a recurring task = the day it was done for (${due[0].deadline})`);
  expect(due[1].deadline === '2026-12-20', `other tasks: the current due day (${due[1].deadline})`);

  const sink = await H.smtpSink();
  const inst = await H.startInstance({ slug: 'recurring-done', addHostGateway: true, env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0, KB_TEST_CLOCK: 1 } });
  const { api } = inst;
  const ST = await inst.superuser();
  await sink.zapoj(inst, ST, { appURL: 'https://kb.example.test' });
  const T = {}, ID = {};
  for (const [k, name] of [['petr', 'Petr Svoboda'], ['jana', 'Jana Dvořáková'], ['lucie', 'Lucie Marková']]) {
    ID[k] = (await inst.register(`${k}@e2e.cz`, { full_name: name })).json.id; T[k] = await inst.login(`${k}@e2e.cz`);
  }
  await api('PATCH', `/api/collections/users/records/${ID.petr}`, { token: T.petr, body: { notify_email_mode: 'instant', notify_prefs: { node_assigned: { in_app: true, email: true } } } });
  const today = inst.exec('date +%F').trim(); // the day of the instance
  const plus = (n) => { const [y, m, d] = today.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
  const midnight = inst.exec(`date -u -d "@$(date -d '${today} 00:00' +%s)" +%FT%TZ`).trim();
  const node = (id, data, type) => ({ id, type: type || 'goalNode', position: { x: 0, y: 100 }, data: { title: id, status: 'todo', ...data } });
  const makeMap = async (who, title, nodes, edges) => (await api('POST', '/api/collections/goalmaps/records', { token: T[who], body: {
    title, kind: 'process', nodes: [node('root', { apexText: title, title }, 'apexNode'), ...nodes], edges: edges.map(([a, b]) => ({ id: `e-${b}`, source: a, target: b })) } })).json;
  const repeat = (who, map, id, advance, extra = []) => api('POST', '/api/kb/rules/save', { token: T[who], body: { map, name: `Opakování ${id}`, node_id: id,
    trigger: { type: 'node_status_changed', status: 'done' }, conditions: [], actions: [{ type: 'set_status', status: 'todo' }, { type: 'set_deadline', advance }, ...extra] } });
  const tick = (who, mapId, nodeId, status = 'done') => api('POST', '/api/kb/node-update', { token: T[who], body: { mapId, nodeId, data: { status } } });
  const bell = async (who) => ((await api('GET', '/api/collections/notifications/records?perPage=200&sort=created', { token: T[who] })).json.items || []).filter((n) => !n.read);
  const texts = (l) => l.map((n) => n.text + (Number(n.count) > 1 ? ` (×${n.count})` : '')).join(' | ');
  const markRead = async (...who) => { for (const k of who) await api('POST', '/api/kb/notifications/read-all', { token: T[k] }); };
  const myDay = async (who) => (await api('GET', `/api/kb/my-day?today=${today}&since=${encodeURIComponent(midnight)}`, { token: T[who] })).json;
  const done = (d) => (d.sections.doneToday || []).map((i) => i.title).sort().join(', ');
  const where = (d, title) => Object.keys(d.sections).filter((k) => k !== 'doneToday' && Array.isArray(d.sections[k]) && d.sections[k].some((i) => i.title === title)).join(',');
  const mailsTo = (who) => sink.maily.filter((m) => new RegExp(`^To: .*${who}@e2e\\.cz`, 'm').test(m)).length;

  const M = await makeMap('petr', 'Provoz', [
    node('w1', { title: 'Uzávěrka', owner: 'jana@e2e.cz', deadline: today }), node('s1', { title: 'Podklady', owner: 'lucie@e2e.cz' }),
    node('d1', { title: 'Kontrola', owner: 'jana@e2e.cz', deadline: plus(-1) }), node('o1', { title: 'Jednorázový', owner: 'jana@e2e.cz', deadline: today }),
  ], [['root', 'w1'], ['w1', 's1'], ['root', 'd1'], ['root', 'o1']]);
  for (const k of ['jana', 'lucie']) await api('POST', '/api/kb/share', { token: T.petr, body: { action: 'share', mapId: M.id, email: `${k}@e2e.cz`, permission: 'work', quiet: true } });
  let r = await repeat('petr', M.id, 'w1', 'weekly', [{ type: 'reset_subtree' }]);
  const r2 = await repeat('petr', M.id, 'd1', 'daily');
  expect(r.status === 200 && r2.status === 200, `the recurrences are saved (${r.status}, ${r2.status})`);
  await markRead('petr', 'jana', 'lucie');

  console.log('== who hears of it ==');
  await tick('lucie', M.id, 's1');
  r = await tick('jana', M.id, 'w1');
  const d = (r.json.node || {}).data || {};
  expect(r.status === 200 && d.status === 'todo' && d.deadline === plus(7), `the answer to the tick is the task already put back: ${d.status}, due ${d.deadline}`);
  let p = await bell('petr');
  expect(p.length === 2 && (p.find((n) => n.node_id === 'w1') || {}).text === 'Jana Dvořáková: úkol „Uzávěrka“ v projektu „Provoz“ je hotový', `the assigner hears "done" of the recurring task (${texts(p)})`);
  expect(p.some((n) => n.node_id === 's1'), 'and "done" of its sub-step stays, though the pass has put it back as well');
  let j = await bell('jana');
  expect(j.length === 0, `who ticked it off hears nothing of the own click (${texts(j)})`);
  await markRead('petr', 'lucie');
  r = await tick('petr', M.id, 'w1');
  j = await bell('jana');
  expect(j.length === 1 && /^Pravidlo „Opakování w1“: termín úkolu „Uzávěrka“ posunut z /.test(j[0].text), `somebody else ticked it off for her → she is told that the due date moved (${texts(j)})`);
  p = await bell('petr');
  expect(p.length === 0, `Petr's own click is no news to Petr (${texts(p)})`);
  await markRead('petr', 'jana', 'lucie');

  console.log('== the e-mail of "done" leaves after the window as for any other task ==');
  await tick('jana', M.id, 'd1');
  await api('POST', '/api/kb/run-notify-mails', { token: ST, body: { at: Date.now() + 11 * 60 * 1000 } });
  await sink.cekejNaMail(() => mailsTo('petr') >= 3, 6000).catch(() => {});
  await H.sleep(500);
  expect(mailsTo('petr') === 3, `three tasks finished for Petr = three e-mails (${mailsTo('petr')})`);

  console.log('== "Done today" ==');
  let day = await myDay('jana');
  expect(day.counts.done === 2 && done(day) === 'Kontrola, Uzávěrka', `both recurring tasks count (${day.counts.done}: ${done(day)})`);
  expect(where(day, 'Kontrola') === 'tomorrow' && !!where(day, 'Uzávěrka') && where(day, 'Uzávěrka') !== 'today', `and they stand under the next due date (${where(day, 'Kontrola')}; ${where(day, 'Uzávěrka')})`);
  await tick('jana', M.id, 'o1');
  day = await myDay('jana');
  expect(day.counts.done === 3 && done(day) === 'Jednorázový, Kontrola, Uzávěrka', `a one-off task next to them (${done(day)})`);
  await tick('jana', M.id, 'o1', 'todo');
  day = await myDay('jana');
  expect(done(day) === 'Kontrola, Uzávěrka' && where(day, 'Jednorázový') === 'today', `put back by the person → out of the list (${done(day)})`);
  const petrs = await myDay('petr');
  expect(done(petrs) === 'Uzávěrka', `Petr's list holds what he ticked off for her (${done(petrs)})`);
  r = await api('POST', '/api/kb/node-update', { token: T.petr, body: { mapId: M.id, nodeId: 'w1', data: { deadline: today } } });
  day = await myDay('jana');
  expect(r.status === 200 && done(day) === 'Kontrola' && where(day, 'Uzávěrka') === 'today', `the due date put back by hand → open today, not done (${done(day)}; ${where(day, 'Uzávěrka')})`);

  console.log('== my own project with my own recurrence ==');
  await markRead('petr', 'jana', 'lucie');
  // the same ids as in the project above: the lists must not mix them up
  const N = await makeMap('jana', 'Doma', [node('w1', { title: 'Květiny', owner: 'jana@e2e.cz', deadline: today }), node('o1', { title: 'Nákup', owner: 'jana@e2e.cz', deadline: today })], [['root', 'w1'], ['root', 'o1']]);
  await repeat('jana', N.id, 'w1', 'weekly');
  await tick('jana', N.id, 'w1'); await tick('jana', N.id, 'o1');
  day = await myDay('jana');
  expect(done(day) === 'Kontrola, Květiny, Nákup', `the rule's author is the solver: counted as well, two projects with the same step ids are kept apart (${done(day)})`);
  j = await bell('jana');
  expect(j.length === 0, `and her bell stays silent (${texts(j)})`);
}, { nazev: 'RECURRING TASK TICKED OFF' });
