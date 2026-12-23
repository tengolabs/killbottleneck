// What the bell says about requests and decisions is what holds now, and it reaches somebody who can act (code
// analysis 6, S2-03 to S2-05):
//   S2-03  a request for another due date: a second proposal after a refusal arrives, a corrected date replaces the
//          first one, a withdrawn or settled request takes its unread row back — also an old one; the e-mail leaves
//          once, with the last date, and none leaves for a withdrawn request
//   S2-04  two different messages about one thing within ten minutes are two rows: "approved" does not hide in the
//          "(×2)" of "declined", two rules on one step are both read; the SAME message is still counted up
//   S2-05  whoever set the due date left the project or lost their account → requests and "done" go to its owner
// Exact texts and counts. The suites run with the production window (10 min); the clock of the waiting e-mails is
// moved through /run-notify-mails (KB_TEST_CLOCK=1).
const fs = require('fs');
const { execSync } = require('child_process');
const H = require('./_harness');
const { expect } = H;

const DUE = '2031-11-24', D1 = '2031-12-12', D2 = '2031-11-28', D3 = '2031-11-27', D4 = '2031-12-05';
const cs = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return `${d}. ${m}. ${y}`; };
// quoted-printable soft breaks and =XX bytes → text
const qp = (raw) => {
  const s = String(raw).replace(/=\n/g, ''), bytes = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9A-F]{2}$/.test(s.slice(i + 1, i + 3))) { bytes.push(parseInt(s.slice(i + 1, i + 3), 16)); i += 2; }
    else for (const b of Buffer.from(s[i], 'utf8')) bytes.push(b);
  }
  return Buffer.from(bytes).toString('utf8');
};

H.beh(async () => {
  const sink = await H.smtpSink();
  const inst = await H.startInstance({ slug: 'notify-requests', addHostGateway: true, env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0, KB_TEST_CLOCK: 1 } });
  let ST = await inst.superuser();
  await sink.zapoj(inst, ST, { appURL: 'https://kb.example.test' });
  const T = {}, ID = {};
  for (const [k, name] of [['jana', 'Jana Dvořáková'], ['lucie', 'Lucie Marková'], ['petr', 'Petr Svoboda'], ['tomas', 'Tomáš Kolář'], ['hana', 'Hana Veselá']]) {
    ID[k] = (await inst.register(`${k}@e2e.cz`, { full_name: name })).json.id;
    T[k] = await inst.login(`${k}@e2e.cz`);
  }
  const unread = async (who, type) => ((await inst.api('GET', '/api/collections/notifications/records?perPage=200&sort=created', { token: T[who] })).json.items || [])
    .filter((n) => !n.read && (!type || n.type === type));
  const texts = async (who, type) => (await unread(who, type)).map((n) => n.text);
  const markRead = async (...who) => { for (const k of who) await inst.api('POST', '/api/kb/notifications/read-all', { token: T[k] }); };
  const says = (rows, wanted, what) => expect(JSON.stringify(rows) === JSON.stringify(wanted), `${what}\n        bell: ${JSON.stringify(rows)}`);

  const share = (who, body) => inst.api('POST', '/api/kb/share', { token: T[who], body });
  const load = async (id) => (await inst.api('GET', `/api/collections/goalmaps/records/${id}`, { token: ST })).json;
  const stepData = async (id, step) => (await load(id)).nodes.find((n) => n.id === step).data;
  const patch = async (who, id, changes) => {
    const m = await load(id);
    return inst.api('PATCH', `/api/collections/goalmaps/records/${id}`, { token: T[who], body: {
      nodes: m.nodes.map((n) => (changes[n.id] ? { ...n, data: { ...n.data, ...changes[n.id] } } : n)), edges: m.edges } });
  };
  // a project of Jana; the due dates are set by `assigner`, the steps belong to Lucie
  const project = async (title, assigner, steps) => {
    const m = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T.jana, body: { title,
      nodes: [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: title, title, status: 'todo' } }]
        .concat(steps.map((s, i) => ({ id: s, type: 'goalNode', position: { x: i * 300, y: 200 }, data: { title: s, status: 'todo', owner: 'lucie@e2e.cz' } }))),
      edges: steps.map((s) => ({ id: 'e-' + s, source: 'root', target: s })) } })).json;
    await share('jana', { action: 'share', mapId: m.id, email: 'lucie@e2e.cz', permission: 'work', quiet: true });
    if (assigner !== 'jana') await share('jana', { action: 'share', mapId: m.id, email: `${assigner}@e2e.cz`, permission: 'edit', quiet: true });
    const r = await patch(assigner, m.id, Object.fromEntries(steps.map((s) => [s, { deadline: DUE }])));
    const stamp = (await stepData(m.id, steps[0])).assignedBy;
    if (r.status !== 200 || stamp !== `${assigner}@e2e.cz`) throw new Error(`the project „${title}“ is not ready: ${r.status}, assigned by ${stamp}`);
    await markRead('jana', 'lucie', 'petr', 'tomas', 'hana');
    return m.id;
  };
  const request = async (who, action, mapId, nodeId, date) => {
    const r = await inst.api('POST', '/api/kb/deadline-requests', { token: T[who], body: { action, mapId, nodeId, date } });
    if (r.status !== 200) expect(false, `${who}: ${action} ${date || ''} → ${r.status} ${JSON.stringify(r.json)}`);
  };
  const done = (who, mapId, nodeId, status = 'done') => inst.api('POST', '/api/kb/node-status', { token: T[who], body: { mapId, nodeId, status } });
  const asks = (step, date) => `Lucie Marková žádá o změnu termínu úkolu „${step}“ na ${cs(date)}`;
  // makes every request row `hours` older
  const age = async (hours) => {
    inst.pause();
    const base = `/tmp/kb-notify-requests-${process.pid}`;
    try {
      execSync(`docker cp ${inst.name}:/app/pb_data/data.db ${base}.db`, { stdio: 'ignore' });
      fs.writeFileSync(`${base}.py`, ['import sqlite3, sys', 'c = sqlite3.connect(sys.argv[1])',
        `n = c.execute("UPDATE notifications SET created = strftime('%Y-%m-%d %H:%M:%fZ', created, '-${hours} hours') WHERE type = 'deadline_request'").rowcount`,
        'c.commit(); c.close(); print(n)'].join('\n'));
      const n = Number(String(execSync(`python3 ${base}.py ${base}.db`)).trim());
      execSync(`docker cp ${base}.db ${inst.name}:/app/pb_data/data.db`, { stdio: 'ignore' });
      return n;
    } finally {
      fs.rmSync(`${base}.py`, { force: true }); fs.rmSync(`${base}.db`, { force: true });
      await inst.resume();
      ST = await inst.superuser();
    }
  };

  console.log('== S2-03: the row says what is asked for now ==');
  const A = await project('Stavba', 'petr', ['Obklady', 'Dlažba', 'Zaměření']);
  await request('lucie', 'request', A, 'Obklady', D1);
  says(await texts('petr', 'deadline_request'), [asks('Obklady', D1)], 'a request reaches whoever set the due date');
  await request('lucie', 'request', A, 'Obklady', D2);
  says(await texts('petr', 'deadline_request'), [asks('Obklady', D2)], 'a corrected date: one row, the last date');
  await request('petr', 'decline', A, 'Obklady');
  says(await texts('petr', 'deadline_request'), [], 'declined: nothing is left to decide, the unread row is gone');
  await request('lucie', 'request', A, 'Obklady', D3);
  says(await texts('petr', 'deadline_request'), [asks('Obklady', D3)], 'another proposal a moment after the refusal arrives');
  await markRead('petr');
  await request('lucie', 'cancel', A, 'Obklady');
  await request('lucie', 'request', A, 'Obklady', D4);
  says(await texts('petr', 'deadline_request'), [asks('Obklady', D4)], 'the first row was read, then a new proposal: a new unread row');
  await request('lucie', 'cancel', A, 'Obklady');
  says(await texts('petr', 'deadline_request'), [], 'withdrawn: the unread row is gone');
  await request('lucie', 'request', A, 'Dlažba', D1);
  await patch('jana', A, { Dlažba: { deadline: D1 } });
  says(await texts('petr', 'deadline_request'), [], 'the owner of the project granted it: the row of the assigner is gone as well');
  expect((await unread('jana', 'deadline_request')).length === 0, 'the owner was not told while the assigner is there');

  await request('lucie', 'request', A, 'Obklady', D1);
  await request('lucie', 'request', A, 'Zaměření', D1);
  const aged = await age(3);
  expect(aged >= 2, `the rows are three hours old (${aged})`);
  await request('lucie', 'request', A, 'Obklady', D2);
  await request('lucie', 'cancel', A, 'Zaměření');
  says(await texts('petr', 'deadline_request'), [asks('Obklady', D2)], 'three hours later: the changed request is one row, the withdrawn one is gone');

  console.log('== S2-03: the e-mail says the last date, once ==');
  await inst.api('PATCH', `/api/collections/users/records/${ID.petr}`, { token: T.petr, body: { notify_email_mode: 'instant', notify_prefs: { deadline_request: { in_app: true, email: true } } } });
  const flush = async (ahead) => (await inst.api('POST', '/api/kb/run-notify-mails', { token: ST, body: { at: Date.now() + ahead * 60 * 1000 } })).json.sent;
  await flush(60); // what still waits from above
  await H.sleep(500);
  const from = sink.maily.length;
  const mails = () => sink.maily.slice(from).filter((m) => /^To: .*petr@e2e\.cz/m.test(m)).map(qp);
  const B = await project('Kuchyň', 'petr', ['Linka', 'Osvětlení']);
  await request('lucie', 'request', B, 'Linka', D1);
  await request('lucie', 'request', B, 'Linka', D2);
  await request('lucie', 'request', B, 'Osvětlení', D1);
  await request('lucie', 'cancel', B, 'Osvětlení');
  expect((await flush(5)) === 0 && mails().length === 0, `inside the window no e-mail leaves (${mails().length})`);
  const sent = await flush(11);
  await sink.cekejNaMail(() => mails().length > 0).catch(() => {});
  await H.sleep(500);
  expect(sent === 1 && mails().length === 1 && mails()[0].includes(asks('Linka', D2)) && !mails()[0].includes(cs(D1)),
    `one e-mail with the last date, none for the withdrawn request (sent ${sent}, e-mails ${mails().length})`);

  console.log('== S2-04: a different message is a new row ==');
  const C = await project('Koupelna', 'petr', ['Obklady', 'Porada']);
  await request('lucie', 'request', C, 'Obklady', D1);
  await request('petr', 'decline', C, 'Obklady');
  await request('lucie', 'request', C, 'Obklady', D2);
  await patch('petr', C, { Obklady: { deadline: D2 } });
  says(await texts('lucie', 'deadline_request_resolved'), [
    `Petr Svoboda: žádost o změnu termínu úkolu „Obklady“ zamítnuta — platí ${cs(DUE)}`,
    `Termín úkolu „Obklady“ byl změněn na ${cs(D2)} — vaše žádost je vyřízená`], 'declined, then granted within minutes: both are read, the last one on top');

  const rule = async (name, message) => { const r = await inst.api('POST', '/api/collections/automation_rules/records', { token: ST, body: { map: C, name, enabled: true, created_by: 'jana@e2e.cz', node_id: 'Porada',
    trigger: { type: 'node_status_changed', status: 'done' }, actions: [{ type: 'notify', to: 'hana@e2e.cz', message }] } }); expect(r.status === 200, `the rule „${name}“ is there (${r.status})`); return r.json.id; };
  await share('jana', { action: 'share', mapId: C, email: 'hana@e2e.cz', permission: 'read', quiet: true });
  const first = await rule('Účetní', 'Vystavte fakturu');
  await rule('Sklad', 'Vraťte zapůjčené nářadí');
  await markRead('hana');
  await done('lucie', C, 'Porada');
  const both = await texts('hana', 'rule_notice');
  expect(both.length === 2 && both.some((t) => t.includes('Vystavte fakturu')) && both.some((t) => t.includes('Vraťte zapůjčené nářadí')) && !both.some((t) => t.includes('×')),
    `two rules on one step: both messages are in the bell (${both.join(' | ')})`);
  await inst.api('PATCH', `/api/collections/automation_rules/records/${first}`, { token: ST, body: { enabled: false } });
  await done('lucie', C, 'Porada', 'todo');
  await markRead('hana');
  for (const s of ['done', 'todo', 'done']) await done('lucie', C, 'Porada', s);
  const same = await texts('hana', 'rule_notice');
  expect(same.length === 1 && /Vraťte zapůjčené nářadí.*\(×2\)$/.test(same[0]), `the same message twice is still one row with a count (${same.join(' | ')})`);

  await inst.api('PATCH', `/api/collections/users/records/${ID.jana}`, { token: ST, body: { role: 'admin' } });
  const cal = await inst.api('POST', '/api/kb/calendars/save', { token: T.jana, body: { name: 'Nepřítomnosti', kind: 'absence', needs_approval: true } });
  const away = await inst.api('POST', '/api/kb/events/save', { token: T.lucie, body: { title: 'Dovolená', day: '2031-07-14', end_day: '2031-07-18', calendar: cal.json.calendar && cal.json.calendar.id } });
  expect(cal.status === 200 && away.status === 200 && away.json.event.status === 'requested', `Lucie asked for a holiday (${cal.status}, ${away.status}, ${away.json.event && away.json.event.status})`);
  for (const decision of ['approved', 'rejected']) await inst.api('POST', '/api/kb/events/decide', { token: T.jana, body: { id: away.json.event.id, decision } });
  const holiday = await texts('lucie', 'absence_decided');
  expect(holiday.length === 2 && /schválena/.test(holiday[0]) && /zamítnuta/.test(holiday[1]) && !/×/.test(holiday.join()), `a holiday approved and then refused: the last row says refused (${holiday.join(' | ')})`);

  console.log('== S2-05: the assigner is gone, the owner of the project hears it ==');
  const names = { petr: 'who set the due date is there', tomas: 'lost the access', hana: 'has no account any more' };
  for (const who of ['petr', 'tomas', 'hana']) {
    const id = await project(`Zakázka ${who}`, who, ['Montáž', 'Úklid', 'Omyl']);
    if (who === 'tomas') await share('jana', { action: 'unshare', mapId: id, memberEmail: 'tomas@e2e.cz' });
    if (who === 'hana') { const r = await inst.api('DELETE', `/api/collections/users/records/${ID.hana}`, { token: ST }); expect(r.status === 204, `the account of the assigner is deleted (${r.status})`); }
    expect((await stepData(id, 'Montáž')).assignedBy === `${who}@e2e.cz`, `${names[who]}: the step still says who set the due date`);
    await markRead('jana', 'petr', 'tomas');
    await request('lucie', 'request', id, 'Montáž', D1);
    await done('lucie', id, 'Úklid');
    await done('lucie', id, 'Omyl');
    await done('lucie', id, 'Omyl', 'todo');
    const rows = [asks('Montáž', D1), `Lucie Marková: úkol „Úklid“ v projektu „Zakázka ${who}“ je hotový`];
    const of = async (k) => (await unread(k)).filter((n) => n.type === 'deadline_request' || (n.extra || {}).kind === 'done').map((n) => n.text);
    says(await of('jana'), who === 'petr' ? [] : rows, `${names[who]}: the owner ${who === 'petr' ? 'hears nothing' : 'gets the request and "done"; a tick taken back leaves nothing'}`);
    if (who !== 'hana') says(await of(who), who === 'petr' ? rows : [], `${names[who]}: ${who === 'petr' ? 'the assigner gets both' : 'the former assigner gets nothing'}`);
    await request('jana', 'decline', id, 'Montáž');
    says(await of('jana'), who === 'petr' ? [] : rows.slice(1), `${names[who]}: the owner decided, no request waits in the bell`);
  }
});
