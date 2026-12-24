// A notification e-mail the mail server did not take is not lost, and nobody waits for the mail server (23 Dec 2026).
//
// For three hours the mail provider accepted connections and said nothing. A notice e-mailed "at once" was tried a single
// time, inside the request that caused it: the person who wrote a comment waited as long as the server stayed silent
// (measured: 25 s of silence = 25 s), then the e-mail was thrown away and nothing in the log said so.
//
//   R1  saving does not wait for the mail server; the e-mail leaves with the minute tick
//   R2  not taken → the row keeps waiting, later and later, and the log says so; every minute somebody only looks whether the
//       server greets: when it does, exactly one e-mail leaves at once
//   R3  one failure ends the run (the server is down for the others too), theirs is not counted as tried; nobody overtakes: after
//       the outage they leave in the order they were written, so the last one says what holds
//   R4  one address the server never takes does not hold up the others, whatever number it refuses it with; after two days
//       it is given up; one message the server does not take (its content) does not hold up the person's others for a minute;
//       "closing down" (421) from a server that greets is believed when three people in a row hear it, in the greeting at once
//   R5  "due today" and "the holiday is tomorrow" are e-mailed today or not at all; a timed reminder as late as the reminder itself
//   R6  who switched the bell off for a kind gets the e-mail too, with the same minute tick; the row it waits with is not to
//       be seen by anybody, not in the exported data either, and does not count into the daily limit of the bell
//   R7  "your password was changed" leaves with the tick and is tried again like the others
//   R8  a slow run overwrites nothing (the person read the row meanwhile); while it waits for the server no other run starts
//   R9  a restart loses nothing that waits
//   R10 a row rewritten after a failed attempt keeps its turn and its age
//   R11 what waited over midnight counts into the day it was due: it does not eat up today's e-mails
//   R12 one connection the server never says anything on: the others go on after two minutes, its own e-mail is tried again
//       and arrives once; into a server silent to everybody nothing more is sent, and a minute after it speaks again everything
//       leaves, even when the old connection stays silent for good; one that greets and then hangs gathers a dozen stuck runs,
//       a quarter of an hour apart at most, then one every two hours
//   R13 the server takes the text and hangs up before it says so: the copies come less and less often — only these attempts
//       count into that, not the hours when nobody listened
//   R14 without the system tool that looks whether the server greets, each e-mail waits for its own turn
//
// The clock of the runs is moved through the superuser route /run-notify-mails (KB_TEST_CLOCK=1), no waiting.
// Run: KB_TEST_IMAGE=<image> node product/tests/notify-mail-retry.js
const net = require('net');
const { execFileSync } = require('child_process');
const H = require('./_harness');
const { expect, sleep, waitFor } = H;

const qp = (raw) => Buffer.from(String(raw).replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (_, x) => String.fromCharCode(parseInt(x, 16))), 'latin1').toString('utf8');

// a mail server that can fall silent (`hang` = the next n connections, `mute` = all of them, `hangAt` = from this command on),
// hang up (`cutAt` = once, at this command), turn everybody away in its `greeting`, refuse some addresses (`refuse`, with `code`)
// or a message with some text in it. `asked` = connections that wanted to hand something over; the rest only came to see
// whether it greets.
function mailServer() {
  const S = { mails: [], connections: 0, asked: 0, refused: 0, down: false, silentFor: 0, greeting: '', refuse: '', code: '550 5.1.1', refuseText: '', port: 0, hang: 0, mute: false, hangAt: '', cutAt: '', hung: [], hangUpAfterText: false };
  const server = net.createServer((sock) => {
    S.connections++;
    sock.on('error', () => { /* the client hung up */ });
    if (S.down) { sock.destroy(); return; }
    if (S.greeting) { sock.resume(); sock.end(`${S.greeting}\r\n`); return; }
    let buf = '', inData = false, message = '', to = '';
    let quiet = false;
    if (S.mute || S.hang > 0) { if (S.hang > 0) S.hang--; S.hung.push(sock); } else setTimeout(() => sock.write('220 test ESMTP\r\n'), S.silentFor);
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      for (let i; (i = buf.indexOf('\r\n')) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (inData) {
          if (line === '.') {
            const text = qp(message), spam = S.refuseText && text.includes(S.refuseText); message = ''; inData = false;
            if (spam) S.refused++; else S.mails.push({ to, text });
            if (S.hangUpAfterText) { sock.destroy(); return; }
            setTimeout(() => sock.write(spam ? '554 5.7.1 message rejected as spam\r\n' : '250 OK\r\n'), sock.woken ? 500 : 0);
          } else message += line + '\n';
          continue;
        }
        const cmd = line.toUpperCase();
        if (S.cutAt && cmd.startsWith(S.cutAt)) { S.cutAt = ''; sock.destroy(); return; }
        if (S.hangAt && cmd.startsWith(S.hangAt)) { quiet = true; S.hung.push(sock); }
        if (quiet) continue;
        if (cmd.startsWith('EHLO')) { S.asked++; sock.write('250-test\r\n250 8BITMIME\r\n'); }
        else if (cmd.startsWith('RCPT') && [].concat(S.refuse).some((x) => x && line.includes(x))) { S.refused++; sock.write(`${S.code} <${S.refuse}>: recipient refused\r\n`); }
        else if (cmd.startsWith('RCPT')) { to = line; sock.write('250 OK\r\n'); }
        else if (cmd.startsWith('DATA')) { inData = true; sock.write('354 go\r\n'); }
        else if (cmd.startsWith('QUIT')) { sock.write('221 bye\r\n'); sock.end(); }
        else sock.write('250 OK\r\n');
      }
    });
  });
  S.to = (who, from = 0) => S.mails.slice(from).filter((m) => m.to.includes(`${who}@example.com`)).map((m) => m.text);
  S.open = () => S.hung.filter((x) => !x.destroyed); // the connections somebody still waits on
  S.wake = () => { for (const x of S.open()) { x.woken = true; x.write('220 test ESMTP\r\n'); } };
  S.close = () => new Promise((r) => { for (const x of S.hung) x.destroy(); server.close(() => r()); });
  return new Promise((r) => server.listen(0, '0.0.0.0', () => { S.port = server.address().port; r(S); }));
}

H.beh(async () => {
  const mail = await mailServer();
  const inst = await H.startInstance({ slug: 'notify-mail-retry', addHostGateway: true, env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0, KB_TEST_CLOCK: 1, KB_NOTIFY_EMAIL_DEFAULT: 1, KB_REMINDER_CATCHUP_H: 5, KB_NOTIFY_EMAIL_DAILY_CAP: 200 } });
  const su = await inst.superuser();
  const settings = await inst.api('PATCH', '/api/settings', { token: su, body: { meta: { appName: 'killBottleneck', appURL: 'https://kb.example.test', senderName: 'killBottleneck', senderAddress: 'noreply@example.com' },
    smtp: { enabled: true, host: 'host.docker.internal', port: mail.port, tls: false }, logs: { minLevel: 0, maxDays: 5 } } });
  if (settings.status !== 200) throw new Error(`settings: ${settings.status}`);
  const T = {}, ID = {};
  for (const [k, name] of [['petr', 'Petr'], ['jana', 'Jana'], ['eva', 'Eva'], ['ota', 'Ota'], ['ida', 'Ida']]) { ID[k] = (await inst.register(`${k}@example.com`, { name })).json.id; T[k] = await inst.login(`${k}@example.com`); }
  const prefs = (who, notify_prefs) => inst.api('PATCH', `/api/collections/users/records/${ID[who]}`, { token: T[who], body: { notify_email_mode: 'instant', notify_prefs } });
  const BOTH = { in_app: true, email: true }, MAIL_ONLY = { in_app: false, email: true }, BELL = { in_app: true, email: false };
  for (const who of ['jana', 'eva', 'ota']) await prefs(who, { node_comment: BOTH, deadline: BOTH, node_assigned: BELL });
  await prefs('ida', { node_comment: MAIL_ONLY, deadline: MAIL_ONLY, node_assigned: BELL });

  const step = (id, owner, data) => ({ id, type: 'goalNode', position: { x: 0, y: 1 }, data: Object.assign({ title: `Úkol ${id}`, status: 'todo', owner: `${owner}@example.com` }, data) });
  const project = async (title, steps) => {
    const m = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T.petr, body: { title, team_access: 'edit',
      nodes: [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { title, apexText: title, status: 'todo' } }].concat(steps), edges: steps.map((s) => ({ id: `e-${s.id}`, source: 'root', target: s.id })) } })).json;
    if (!m.id) throw new Error(`project: ${JSON.stringify(m)}`);
    return m.id;
  };
  const P = await project('Dům', [step('j', 'jana'), step('j2', 'jana'), step('j3', 'jana'), step('j4', 'jana'), step('j5', 'jana'), step('e', 'eva'), step('o', 'ota'), step('i', 'ida')]);
  // the server's own minute tick would take a new e-mail before the suite does → nothing is written just before the full minute
  const clearOfTheMinute = async () => { const s = (Date.now() / 1000) % 60; if (s > 54 || s < 1) await sleep(((61 - s) % 60) * 1000); };
  const comment = async (node, text) => { await clearOfTheMinute(); const t0 = Date.now(); const r = await inst.api('POST', '/api/collections/comments/records', { token: T.petr, body: { goalmap: P, node_id: node, text } }); return { status: r.status, ms: Date.now() - t0 }; };
  const rows = async (who, type = 'node_comment') => ((await inst.api('GET', `/api/collections/notifications/records?perPage=100&sort=-created&filter=${encodeURIComponent(`type="${type}"`)}`, { token: T[who] })).json.items || []);
  // the minute tick, `minutes` from now
  const tick = (minutes = 0) => Promise.race([inst.api('POST', '/api/kb/run-notify-mails', { token: su, body: minutes ? { at: Date.now() + minutes * 60000 } : {} }).then((r) => r.json.sent), sleep(15000).then(() => 'hangs')]);
  const sql = (name, text) => execFileSync('docker', ['exec', name, 'sqlite3', '/app/pb_data/data.db', '.timeout 5000', text]); // what the API lets nobody change
  const arrives = (who, from, n = 1) => waitFor(() => mail.to(who, from).length >= n, { timeout: 5000, popis: 'the e-mail' }).then(() => true, () => false);
  const logs = async (text) => { await sleep(3300); return ((await inst.api('GET', `/api/logs?perPage=200&filter=${encodeURIComponent(`message ~ "${text}"`)}`, { token: su })).json.items || []); }; // written in batches every 3 s
  const mark = async (who, type) => (((await rows(who, type))[0] || {}).extra || {}).mail || {};
  const order = (from) => mail.mails.slice(from).map((m) => `${(/([a-z]+)@/.exec(m.to) || [])[1]} ${(/komentuje úkol „Úkol ([^“]+)“/.exec(m.text) || [])[1]}`).join(', ');
  const clean = async (...who) => { for (const w of who) for (const t of ['node_comment', 'deadline', 'password_reset', 'reminder', 'node_assigned']) for (const n of await rows(w, t)) await inst.api('DELETE', `/api/collections/notifications/records/${n.id}`, { token: T[w] }); };

  // the rows that only carry an e-mail, as the server has them — the person does not get them
  const carriers = async (who) => ((await inst.api('GET', `/api/collections/notifications/records?perPage=200&filter=${encodeURIComponent(`user="${ID[who]}" && extra.mail.only = true`)}`, { token: su })).json.items || []);

  console.log('== R1: saving does not wait for the mail server ==');
  {
    mail.silentFor = 6000;
    const from = mail.mails.length;
    const r = await comment('j', 'Kdy to bude?');
    expect(r.status === 200 && r.ms < 2500, `a comment is saved in ${(r.ms / 1000).toFixed(1)} s while the mail server is silent for 6 s`);
    const n = (await rows('jana'))[0] || {};
    expect(n.emailed === false && !!(n.extra || {}).mail, `the e-mail waits with the row in the bell (${JSON.stringify(n.extra)})`);
    mail.silentFor = 0;
    await tick();
    expect(await arrives('jana', from) && mail.to('jana', from).length === 1 && /Petr komentuje úkol „Úkol j“/.test(mail.to('jana', from)[0]), `it leaves with the tick, once (${mail.to('jana', from).length})`);
    const after = (await rows('jana'))[0] || {};
    expect(after.emailed === true && !(after.extra || {}).mail, 'and the row knows it');
    await clean('jana');
  }

  console.log('== R2: not taken → tried again, later and later, and at once when the server greets; the log says so ==');
  {
    mail.down = true;
    const from = mail.mails.length, tried = mail.connections;
    await comment('j', 'Druhý pokus');
    expect((await tick()) === 0 && mail.connections > tried, 'the server hangs up: nothing sent');
    const w = await mark('jana');
    expect(w.tries === 1 && w.hold === 'down' && w.at > Date.now() + 60000 && w.at < Date.now() + 180000, `the e-mail stays with the row, next time in two minutes (${JSON.stringify(w)})`);
    const now = mail.connections;
    expect((await tick()) === 0 && mail.connections === now + 1 && (await mark('jana')).tries === 1, 'before that the server is only asked whether it greets');
    const pauses = [];
    let at = 0;
    const next = async () => {
      const m = await mark('jana');
      at = (m.at - Date.now()) / 60000 + 0.01;
      await tick(at);
      pauses.push(Math.round(((await mark('jana')).at - m.at) / 60000));
    };
    for (let i = 0; i < 6; i++) await next();
    const smtp = (over) => inst.api('PATCH', '/api/settings', { token: su, body: { smtp: Object.assign({ enabled: true, host: 'host.docker.internal', port: mail.port, tls: false, username: '', password: '' }, over) } });
    await smtp({ port: 1 }); // nobody listens there
    await next();
    await smtp();
    expect(pauses.join() === '5,15,30,60,60,60,60', `the pauses grow, up to an hour (${pauses.join(', ')} minutes)`);
    const l = await logs('e-mail was not taken');
    expect(l.length >= 2 && l.every((x) => x.level >= 4) && !JSON.stringify(l).includes('Druhý pokus'), `the log knows (${l.length} lines, ${l[0] && l[0].message}), without the text of the notice`);
    mail.down = false;
    expect((await tick(at + 1)) === 1 && await arrives('jana', from) && mail.to('jana', from).length === 1, `the server is back → exactly one e-mail, the very next minute (${mail.to('jana', from).length})`);
    const n = (await rows('jana'))[0] || {};
    expect(n.emailed === true && !(n.extra || {}).mail, 'nothing waits any more');
    await clean('jana');

    await smtp({ username: 'kb', password: 'x' }); // a login the connection is not safe enough for: the mail client itself says no
    await comment('j', 'Bez přihlášení');
    await tick();
    const login = await mark('jana');
    await smtp();
    expect(login.tries === 1 && login.hold === 'busy', `wrong settings are no "it may have it": the e-mail holds its place (${JSON.stringify(login)})`);
    await clean('jana');

    // it works again, only it greets later than anybody looks (one second here)
    mail.down = true;
    await comment('j', 'Pomalý pozdrav'); await comment('e', 'Pomalý pozdrav');
    await tick();
    mail.down = false; mail.silentFor = 1500;
    const f1 = mail.mails.length, soon = await tick(1), turn = await tick(2.1);
    mail.silentFor = 0;
    expect(soon === 0 && turn === 2 && order(f1) === 'jana j, eva e', `a server slow to greet: a real attempt when the turn comes, and the rest with it (${soon}, ${turn}: ${order(f1)})`);
    await clean('jana', 'eva');

    // e-mails that wait for their own turn do not take the place of those that may leave now
    await comment('o', 'Vzor');
    await tick();
    sql(inst.name, `CREATE TEMP TABLE t AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 250) SELECT notifications.* FROM notifications, n WHERE user = '${ID.ota}' AND type = 'node_comment';
      UPDATE t SET id = printf('waits%010d', rowid), dedup_key = 'waits:' || rowid, emailed = 0, created = strftime('%Y-%m-%d %H:%M:%fZ', 'now', '-1 hours'), extra = json_object('mail', json_object('at', ${Date.now() + 3600000}, 'since', ${Date.now() - 3600000}, 'tries', 3));
      INSERT INTO notifications SELECT * FROM t;`);
    await comment('j', 'Hned');
    const f2 = mail.mails.length, atOnce = await tick();
    expect(atOnce === 1 && await arrives('jana', f2), `250 older ones wait for their turn: a new one leaves right away (${atOnce})`);
    sql(inst.name, "DELETE FROM notifications WHERE id LIKE 'waits%'");
    await clean('jana', 'ota');
  }

  console.log('== R3: one failure ends the run, and nobody overtakes ==');
  {
    mail.down = true;
    const from = mail.mails.length;
    await comment('j', 'A'); await comment('e', 'B'); await comment('o', 'C');
    const before = mail.connections;
    await tick();
    const tries = [];
    for (const w of ['jana', 'eva', 'ota']) tries.push((await mark(w)).tries || 0);
    expect(mail.connections - before === 2 && tries.join() === '1,0,0', `three wait, one is tried, then one look whether the server greets (${mail.connections - before} connections, tried ${tries.join(', ')})`);
    await tick(1);
    await comment('j2', 'D'); // the outage goes on, something new happens
    mail.down = false;
    const sent = await tick(1.5);
    await arrives('jana', from, 2);
    expect(sent === 4 && order(from) === 'jana j, eva e, ota o, jana j2', `the server is back: all of them leave with the next tick in the order they were written — the last one says what holds (${sent}: ${order(from)})`);
    await clean('jana', 'eva', 'ota');

    // the server greets and takes nothing from anybody: the pause of the first one holds for all
    mail.refuse = '@example.com'; mail.code = '535 5.7.8';
    await comment('j', 'A'); await comment('e', 'B');
    const pauses = [], start = Date.now();
    let at = 0;
    for (let i = 0; i < 5; i++) { await tick(at); const m = await mark('jana'); pauses.push(Math.round((m.at - start) / 60000 - at)); at = (m.at - start) / 60000 + 0.05; }
    mail.refuse = ''; mail.code = '550 5.1.1';
    const asked = mail.asked, f2 = mail.mails.length;
    const early = await tick(at - 1), quiet = mail.asked - asked, held = await mark('jana'), other = await mark('eva');
    const then = await tick(at);
    await arrives('eva', f2);
    expect(pauses.join() === '2,5,15,15,15' && held.hold === 'busy' && !other.tries, `a refused login: tried again after ${pauses.join(', ')} minutes, with one e-mail for all (${JSON.stringify(held)})`);
    expect(early === 0 && !quiet && then === 2 && order(f2) === 'jana j, eva e', `it leaves at its turn, the others behind it (${early}, ${then}: ${order(f2)})`);
    await clean('jana', 'eva');
  }

  console.log('== R4: an address the server never takes ==');
  {
    mail.refuse = 'jana@example.com'; mail.refused = 0;
    const from = mail.mails.length;
    await comment('j', 'A'); await comment('j2', 'A2'); await comment('j3', 'A3'); await comment('e', 'B'); await comment('o', 'C');
    const waiting = async () => (await rows('jana')).map((n) => (n.extra || {}).mail).filter(Boolean);
    const sent = await tick();
    expect(sent === 2 && await arrives('eva', from) && await arrives('ota', from), `the others have theirs with the very same tick (${sent})`);
    const three = await waiting();
    expect(mail.refused === 3 && three.length === 3 && new Set(three.map((m) => m.at)).size === 1, `three e-mails wait for her — each could have been the one the server does not like (asked ${mail.refused}×) — and from now on they have one turn together`);
    await tick(2.1);
    const next = await waiting();
    expect(mail.refused === 4 && new Set(next.map((m) => m.at)).size === 1, `the next turn: the server is asked about her once (${mail.refused - 3}×)`);
    let hours = 0;
    for (; hours < 60; hours++) { await tick(hours * 60 + 5); if (!(await waiting()).length) break; }
    expect(hours >= 47 && hours <= 49 && mail.refused > 40 && mail.refused < 60, `given up after two days (${hours} hours), the address was asked about once an hour, not three times (${mail.refused})`);
    const n = (await rows('jana'))[0] || {}, before = mail.connections;
    await tick(hours * 60 + 90);
    expect(n.id && n.emailed === false && mail.connections === before, 'the notices stay in the bell, the server has peace');
    expect((await logs('e-mail was given up')).length === 3, 'and the log says they were given up');
    await clean('ida');
    await clean('jana');
    await comment('j', 'A'); await comment('j2', 'A2');
    await tick();
    mail.refuse = '';
    const back = mail.mails.length;
    expect((await tick(3)) === 2 && await arrives('jana', back, 2), 'the mailbox works again → both leave with the next turn');
    expect(!(await logs('e-mail was not taken')).some((x) => JSON.stringify(x).includes('jana@')), 'the log does not say whose address it was');
    await clean('jana', 'eva', 'ota');

    const wrong = [];
    for (const [code, down] of [['450 4.2.0', false], ['501 5.1.3', false], ['504 5.5.2', false], ['511 5.1.1', false], ['552 5.2.2', false], ['556 5.1.10', false], ['571 5.7.1', false], ['421 4.7.28', false], ['454 4.7.0', true], ['535 5.7.8', true]]) {
      mail.refuse = 'jana@example.com'; mail.code = code;
      const f = mail.mails.length, c = mail.asked;
      await comment('j', 'A'); await comment('e', 'B');
      const n1 = await tick(), asked = mail.asked - c;
      mail.refuse = '';
      if (n1 !== (down ? 0 : 1) || asked !== (down ? 1 : 2) || (!down && !(await arrives('eva', f)))) wrong.push(`${code}: sent ${n1}, asked ${asked}×`);
      await tick(3);
      await clean('jana', 'eva');
    }
    mail.code = '550 5.1.1';
    expect(!wrong.length, `an answer about one address holds up nobody else; "log in first" ends the run (${wrong.join(' · ') || '10 answers'})`);
    // "closing down" for real: the third person in a row hears it too → that is enough
    mail.refuse = '@example.com'; mail.code = '421 4.3.2';
    const f = mail.mails.length, asked = mail.asked;
    await comment('j', 'A'); await comment('j2', 'A2'); await comment('e', 'B'); await comment('o', 'C'); await comment('i', 'D');
    const went = await tick();
    const tried = [];
    for (const list of [await rows('jana'), await rows('eva'), await rows('ota'), await carriers('ida')]) tried.push(list.map((x) => ((x.extra || {}).mail || {}).tries || 0).sort().join('+'));
    expect(went === 0 && mail.asked - asked === 3 && tried.join() === '0+1,1,1,0', `"closing down" said to everybody: three are asked, one e-mail each, the rest keeps its turn (${mail.asked - asked}×, tried ${tried.join(', ')})`);
    mail.refuse = ''; mail.code = '550 5.1.1';
    const early = await tick(1), then = await tick(2.2);
    await arrives('ida', f);
    expect(early === 0 && then === 5 && mail.mails.length === f + 5 && order(f) === 'jana j, jana j2, eva e, ota o, ida i', `and then each of them gets theirs once, in order (${early}, ${then}: ${order(f)})`);
    await clean('jana', 'eva', 'ota');

    // two mailboxes the server answers so for good
    mail.refuse = ['jana@example.com', 'eva@example.com']; mail.code = '421 4.7.0';
    const f2 = mail.mails.length;
    await comment('j', 'A'); await comment('e', 'B'); await comment('o', 'C');
    const others = await tick(), pauses = [];
    for (let at = 0, i = 0; i < 5; i++) { const w = await mark('jana'); pauses.push(Math.round((w.at - Date.now()) / 60000 - at)); at = (w.at - Date.now()) / 60000 + 0.05; await tick(at); }
    expect(others === 1 && await arrives('ota', f2) && !(await mark('jana')).hold, `two of them hold up nobody else (${others}: ${order(f2)})`);
    expect(pauses.join() === '2,5,15,15,15', `and are tried again after ${pauses.join(', ')} minutes`);
    await clean('jana', 'eva', 'ota');
    mail.refuse = ['jana@example.com', 'eva@example.com', 'ida@example.com'];
    await comment('j', 'A'); await comment('e', 'B'); await comment('o', 'C'); await comment('i', 'D');
    const through = await tick(), third = ((await carriers('ida'))[0] || { extra: {} }).extra.mail || {};
    expect(through === 1 && third.tries === 1 && !third.hold, `nor do three, when somebody's got through in between (${through}, ${JSON.stringify(third)})`);
    mail.refuse = ''; mail.code = '550 5.1.1';
    await tick(3);
    await clean('jana', 'eva', 'ota');

    // in the greeting it is said to everybody, however few wait
    mail.greeting = '421 4.3.2 closing down';
    const f3 = mail.mails.length;
    await comment('j', 'A');
    for (const at of [0, 2.1, 7.2]) await tick(at);
    const w = await mark('jana');
    await comment('e', 'B');
    const during = await tick(8);
    mail.greeting = '';
    const after = await tick(9);
    expect(w.tries === 3 && w.hold === 'down' && during === 0 && after === 2 && await arrives('eva', f3) && order(f3) === 'jana j, eva e', `a server that turns everybody away: when it stops, both leave at once, in order (${JSON.stringify(w)}; ${during}, ${after}: ${order(f3)})`);
    await clean('jana', 'eva');
  }

  console.log('== R4: one message the server does not take ==');
  {
    mail.refuseText = 'Úkol j“'; // what the first one is about
    const from = mail.mails.length, asked = mail.refused;
    await comment('j', 'A'); await comment('j2', 'A2'); await comment('j3', 'A3');
    const first = await tick();
    const second = await tick(3);
    expect(first === 2 && second === 0 && await arrives('jana', from, 2) && mail.refused - asked === 2, `her other two leave with the very same tick (${first}, ${second}; the refused one tried ${mail.refused - asked}×)`);
    const waits = async () => (await rows('jana')).map((n) => (n.extra || {}).mail).filter(Boolean);
    const bad = await waits();
    expect(bad.length === 1 && bad[0].tries === 2, `the refused one keeps its own pace (${JSON.stringify(bad)})`);
    await comment('j4', 'A4'); // another step: a second comment on the same one joins the row it already has
    const f2 = mail.mails.length;
    expect((await tick()) === 1 && await arrives('jana', f2), 'a later one does not wait for it at all');
    await comment('j5', 'A5');
    const f3 = mail.mails.length;
    expect((await tick(60)) === 1 && await arrives('jana', f3) && ((await waits())[0] || {}).tries === 3, 'nor when both are due at the same moment: the one tried less goes first');
    let hours = 1;
    for (; hours < 60; hours++) { await tick(hours * 60 + 5); if (!(await waits()).length) break; }
    expect(hours >= 47 && hours <= 49, `and it is given up after two days (${hours} hours)`);
    await clean('jana');
    // her mailbox was full when both came; it works again, but the older one the server would not take anyway
    mail.refuse = 'jana@example.com';
    await comment('j', 'A'); await comment('j2', 'A2');
    await tick();
    mail.refuse = '';
    const f4 = mail.mails.length, one = await tick(2.1), two = await tick(7.2);
    expect(one === 0 && two === 1 && await arrives('jana', f4) && order(f4) === 'jana j2', `they take turns: the bad one does not keep the good one waiting (${one}, ${two}: ${order(f4)})`);
    mail.refuseText = '';
    await clean('jana');
  }

  console.log('== R5: "due today" is true today only ==');
  {
    const today = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));
    const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const leftToday = 24 * 60 - (today.getHours() * 60 + today.getMinutes());
    await project('Termíny', [step('d1', 'jana', { deadline: day }), step('d2', 'ida', { deadline: day })]);
    mail.down = true;
    const from = mail.mails.length;
    await inst.api('POST', '/api/kb/run-deadline-notices', { token: su, body: { force: true } });
    await tick();
    const waits = (await rows('jana', 'deadline'))[0] || {};
    expect(/s termínem dnes/.test(waits.text) && !!((waits.extra || {}).mail || {}).tries, `the notice waits (${waits.text})`);
    mail.down = false;
    await tick(leftToday + 30);
    await sleep(400);
    expect(!mail.to('jana', from).length && !(((await rows('jana', 'deadline'))[0] || {}).extra || {}).mail, 'after midnight "due today" is not e-mailed any more');

    // its time comes in ten minutes (one whose time has come by the moment it is saved counts as done)
    const at = new Date(Date.now() + 40 * 60000), local = new Date(at.toLocaleString('en-US', { timeZone: 'Europe/Prague' })), two = (n) => String(n).padStart(2, '0');
    const when = { day: `${local.getFullYear()}-${two(local.getMonth() + 1)}-${two(local.getDate())}`, time: `${two(local.getHours())}:${two(local.getMinutes())}` };
    await inst.api('POST', '/api/kb/events/save', { token: T.jana, body: Object.assign({ title: 'Zubař', remind: true, remind_before_min: 30 }, when) });
    mail.down = true;
    const f1 = mail.mails.length;
    await inst.api('POST', '/api/kb/run-reminders', { token: su, body: { at: `${when.day} ${when.time}` } });
    const reminder = async () => (((await rows('jana', 'reminder'))[0] || {}).extra || {}).mail;
    const once = await reminder();
    await tick(4 * 60);
    const fourHours = await reminder();
    await tick(6 * 60);
    expect(!!once && once.tries === 1 && !!fourHours && fourHours.tries === 2 && !(await reminder()), `a timed reminder waits for five hours here (KB_REMINDER_CATCHUP_H), then it is given up (attempts ${JSON.stringify([once, fourHours].map((m) => m && m.tries))})`);
    mail.down = false;
    await tick(7 * 60);
    expect(!mail.to('jana', f1).length, 'and does not come after that');

    // an all-day event says "tomorrow": not a day later
    const dayIn = (n) => { const d = new Date(today.getTime() + n * 864e5); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
    await clean('jana');
    await inst.api('POST', '/api/kb/events/save', { token: T.jana, body: { title: 'Dovolená', day: dayIn(2), time: '', all_day: true, remind: true, remind_before_min: 1440 } });
    mail.down = true;
    const f0 = mail.mails.length;
    await inst.api('POST', '/api/kb/run-reminders', { token: su, body: { at: `${dayIn(1)} 07:05` } });
    const holiday = (await rows('jana', 'reminder'))[0] || {};
    // as if written an hour before midnight, so that the five hours a reminder may be late are not over
    sql(inst.name, `UPDATE notifications SET extra = json_set(extra, '$.mail.since', ${Date.now() + (leftToday - 60) * 60000}) WHERE type = 'reminder' AND json_extract(extra, '$.mail.at') > 0`);
    mail.down = false;
    await tick(leftToday + 30);
    await sleep(400);
    expect(/„Dovolená“ zítra/.test(holiday.text) && ((holiday.extra || {}).mail || {}).tries === 1 && !mail.to('jana', f0).length && !(await mark('jana', 'reminder')).at, `"${holiday.text}" is not e-mailed on the day itself`);

    console.log('== R6: the bell is switched off for this kind ==');
    const hers = async () => [...await rows('ida'), ...await rows('ida', 'deadline')].length;
    const goAway = async () => { for (const n of await carriers('ida')) await inst.api('DELETE', `/api/collections/notifications/records/${n.id}`, { token: su }); };
    expect(!mail.to('ida', from).length && !(await hers()), `Ida does not want these in the bell: nothing is there (${await hers()})`);
    await clean('jana', 'ida'); await goAway();
    const f2 = mail.mails.length;
    const c = await comment('i', 'Jen mailem');
    const [one] = await carriers('ida');
    expect(c.status === 200 && !!one && one.read === true && !(await hers()) && (await inst.api('GET', `/api/collections/notifications/records/${one.id}`, { token: T.ida })).status === 404, `a comment: its e-mail waits for the tick on a row she does not see (${!!one}, ${await hers()})`);
    await tick();
    expect(await arrives('ida', f2) && mail.to('ida', f2).length === 1 && /Petr komentuje úkol „Úkol i“/.test(mail.to('ida', f2)[0]) && !(await carriers('ida')).length, `the e-mail leaves and the row goes away with it (${mail.to('ida', f2).length})`);
    mail.down = true;
    const f3 = mail.mails.length;
    await comment('i', 'Při výpadku'); await tick();
    const [kept] = await carriers('ida');
    expect(!!kept && kept.extra.mail.tries === 1 && !(await hers()), `the server is down: it waits, still out of sight (${JSON.stringify(kept && kept.extra)})`);
    const hersToTake = async () => ((await inst.api('GET', '/api/kb/export', { token: T.ida })).json.notifications || []).filter((n) => n.type === 'node_comment').length;
    expect((await hersToTake()) === 0, `nor is it in the file with her data (${await hersToTake()})`);
    const mode = (notify_email_mode) => inst.api('PATCH', `/api/collections/users/records/${ID.ida}`, { token: T.ida, body: { notify_email_mode } });
    await mode('digest');
    mail.down = false;
    const digests = (await inst.api('POST', '/api/kb/run-email-digests', { token: su, body: {} })).json.sent;
    expect(digests === 0, `nor in a daily digest, when she has chosen that meanwhile (${digests})`);
    mail.down = true;
    await mode('instant');
    mail.down = false;
    await tick(3);
    expect(await arrives('ida', f3) && mail.to('ida', f3).length === 1 && !(await carriers('ida')).length, `and is not lost for her either (${mail.to('ida', f3).length})`);
    const f4 = mail.mails.length;
    mail.silentFor = 3000;
    const first = await comment('i', 'První do ticha');
    const run = tick();
    await sleep(700);
    const second = await comment('i', 'Druhý do ticha'), seen = await hers();
    await run;
    mail.silentFor = 0;
    await tick(3);
    expect(first.ms < 1200 && second.ms < 1200 && !seen && await arrives('ida', f4, 2) && mail.to('ida', f4).length === 2, `a silent server: both comments are saved at once (${first.ms} and ${second.ms} ms), both e-mails arrive (${mail.to('ida', f4).length}), nothing flashes in the bell (${seen})`);
    mail.down = true;
    for (let i = 0; i < 52; i += 13) await Promise.all(Array.from({ length: 13 }, (_, k) => comment('i', `Výpadek ${i + k}`)));
    await inst.api('POST', '/api/collections/goalmaps/records', { token: T.petr, body: { title: 'Pro Idu', team_access: 'edit', nodes: [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { title: 'Pro Idu', status: 'todo' } }, step('new', 'ida')], edges: [{ id: 'e-new', source: 'root', target: 'new' }] } });
    const many = (await carriers('ida')).length, news = [...await rows('ida', 'node_assigned'), ...await rows('ida', 'overflow')].map((n) => n.type);
    expect(many >= 50 && news.join() === 'node_assigned', `${many} e-mails wait for the server, the bell of the day is still hers (${news.join()})`);
    mail.down = false;
    await goAway(); await clean('ida');
  }

  console.log('== R7: the alarm about the password (KB_NOTIFY_EMAIL_DEFAULT=1 e-mails it) ==');
  {
    // a reset signs her out everywhere → a new session for her each time
    const reset = async () => {
      await clearOfTheMinute();
      const r = await inst.api('POST', '/api/kb/reset-user-password', { token: T.petr, body: { email: 'eva@example.com' } });
      T.eva = (await inst.api('POST', `/api/collections/users/impersonate/${ID.eva}`, { token: su, body: { duration: 3600 } })).json.token;
      return r;
    };
    const from = mail.mails.length, r = await reset(), sent = await tick(), at = (await rows('eva', 'password_reset'))[0] || {};
    expect(r.status === 200 && sent === 1 && at.emailed === true && !(at.extra || {}).mail, `it leaves with the tick (${r.status}, ${sent}, e-mailed ${at.emailed})`);
    mail.down = true;
    const f2 = mail.mails.length;
    await reset(); await tick();
    const waiting = (await rows('eva', 'password_reset')).filter((n) => ((n.extra || {}).mail || {}).tries === 1).length;
    mail.down = false;
    await tick(3);
    expect(waiting === 1 && await arrives('eva', f2), `refused → it waits and is tried again (${waiting} waiting, e-mails ${mail.to('eva', f2).length}; before ${mail.to('eva', from).length})`);
  }

  console.log('== R8: a slow run overwrites nothing, and it is the only one ==');
  {
    await clean('jana', 'eva');
    const from = mail.mails.length;
    await comment('j', 'Pomalu'); await comment('e', 'Taky');
    mail.silentFor = 2000;
    const asked = mail.connections, a = tick(), n = (await rows('jana'))[0];
    await sleep(500);
    const b = await tick(), meanwhile = mail.connections - asked, put = (await Promise.all([rows('jana'), rows('eva')])).flat().filter((x) => ((x.extra || {}).mail || {}).tries);
    await inst.api('PATCH', `/api/collections/notifications/records/${n.id}`, { token: T.jana, body: { read: true } });
    expect(b === 0 && meanwhile === 1 && !put.length, `while one run waits for the server, the next minute starts no other and takes nothing out of its hands (${meanwhile} connection, ${put.length} put back)`);
    expect((await a) === 2 && mail.to('jana', from).length === 1 && mail.to('eva', from).length === 1, 'both e-mails go out, once each');
    const after = (await rows('jana'))[0] || {};
    expect(after.read === true && after.emailed === true, `she read it while the server was thinking — it stays read (read ${after.read}, e-mailed ${after.emailed})`);
    mail.silentFor = 0;
    await clean('jana', 'eva');
  }

  console.log('== R10: rewritten after a failed attempt ==');
  {
    const Q = await project('Přesuny', [step('q', 'jana', { deadline: '2031-01-10' })]);
    await prefs('jana', { node_comment: BOTH, deadline: BOTH, node_assigned: BOTH });
    await clean('jana');
    const move = (deadline) => inst.api('POST', '/api/kb/node-update', { token: T.petr, body: { mapId: Q, nodeId: 'q', data: { deadline } } });
    const waiting = async () => (((await rows('jana', 'node_assigned'))[0] || {}).extra || {}).mail || {};
    await move('2031-01-20');
    mail.down = true;
    await tick(11);
    const before = await waiting();
    const r = await move('2031-01-30');
    const after = await waiting(), text = ((await rows('jana', 'node_assigned'))[0] || {}).text;
    expect(r.status === 200 && before.tries === 1 && after.tries === 1 && after.at === before.at && after.since === before.since && /30\. 1\. 2031/.test(text), `the due date moved again: the same row, the same turn (${JSON.stringify(after)}; ${text})`);
    mail.down = false;
    await clean('jana');
  }

  console.log('== R9: a restart loses nothing ==');
  {
    mail.down = true;
    const from = mail.mails.length;
    await comment('j', 'Přes restart');
    await tick();
    await inst.restart();
    mail.down = false;
    expect((await tick(3)) === 1 && await arrives('jana', from) && mail.to('jana', from).length === 1, `the waiting e-mail arrives after a restart (${mail.to('jana', from).length})`);
  }

  console.log('== R11: yesterday\'s e-mails count into yesterday ==');
  {
    const two = await H.startInstance({ slug: 'notify-mail-cap', addHostGateway: true, env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0, KB_TEST_CLOCK: 1, KB_NOTIFY_EMAIL_DAILY_CAP: 2 } });
    const root = await two.superuser();
    await two.api('PATCH', '/api/settings', { token: root, body: { meta: { appName: 'killBottleneck', appURL: 'https://kb.example.test', senderName: 'killBottleneck', senderAddress: 'noreply@example.com' }, smtp: { enabled: true, host: 'host.docker.internal', port: mail.port, tls: false } } });
    await two.register('petr@example.com', { name: 'Petr' });
    const lea = (await two.register('lea@example.com', { name: 'Lea' })).json.id;
    const TP = await two.login('petr@example.com'), TL = await two.login('lea@example.com');
    await two.api('PATCH', `/api/collections/users/records/${lea}`, { token: TL, body: { notify_email_mode: 'instant', notify_prefs: { node_comment: BOTH, node_assigned: BELL } } });
    const ids = Array.from({ length: 6 }, (_, i) => `s${i}`);
    const m = (await two.api('POST', '/api/collections/goalmaps/records', { token: TP, body: { title: 'Byt', team_access: 'edit', nodes: [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { title: 'Byt', apexText: 'Byt', status: 'todo' } }].concat(ids.map((id) => step(id, 'lea'))), edges: ids.map((id) => ({ id: `e-${id}`, source: 'root', target: id })) } })).json;
    const say = async (node_id) => { await clearOfTheMinute(); const r = await two.api('POST', '/api/collections/comments/records', { token: TP, body: { goalmap: m.id, node_id, text: 'x' } }); if (r.status !== 200) throw new Error(`comment ${r.status}`); };
    const go = async () => (await two.api('POST', '/api/kb/run-notify-mails', { token: root })).json.sent;
    const waiting = async () => ((await two.api('GET', '/api/collections/notifications/records?perPage=100', { token: root })).json.items || []).filter((n) => n.user === lea && (n.extra || {}).mail);
    // they have been waiting since then and their turn is now — over the API nobody may move it
    const since = (hours) => sql(two.name, `UPDATE notifications SET extra = json_set(extra, '$.mail.at', ${Date.now()}, '$.mail.since', ${Date.now() - hours * 3600000}) WHERE json_extract(extra, '$.mail.at') > 0`);
    mail.down = true;
    await say('s0'); await say('s1'); await go(); since(24);
    mail.down = false;
    const old = await go();
    await say('s2'); await say('s3'); await say('s4');
    const today = await go();
    expect(old === 2 && today === 2, `two a day at most: the two that waited since yesterday leave, and today's two as well — the third one of today does not (${old}, ${today})`);
    mail.down = true;
    await say('s5'); since(24);
    mail.down = false;
    expect((await go()) === 0 && !(await waiting()).length, 'another one from yesterday would have been the third yesterday, too → it stays in the bell');
  }

  console.log('== R12: a connection the server never says anything on ==');
  {
    await clean('jana', 'eva', 'ota');
    // a run that gets stuck: nobody waits for it here
    const hang = async (minutes) => { const n = mail.open().length; tick(minutes).catch(() => {}); await waitFor(() => mail.open().length > n, { timeout: 5000, popis: 'the hanging connection' }); };
    const from = mail.mails.length;
    await comment('j', 'Uvízlý'); await comment('e', 'Další');
    mail.hang = 1; // one connection only, the server works for everybody else
    await hang(0);
    const busy = await tick(1.5);
    expect(busy === 0 && mail.mails.length === from, `the first two minutes the run may only be slow (${busy})`);
    const over = await tick(2.1);
    expect(over === 1 && await arrives('eva', from) && !mail.to('jana', from).length && (await mark('jana')).tries === 1, `then the others go on without it and its e-mail waits for its next turn (${over}, ${JSON.stringify(await mark('jana'))})`);
    await tick(5);
    expect(await arrives('jana', from) && mail.to('jana', from).length === 1, `it arrives with that turn (${mail.to('jana', from).length})`);
    mail.hung[0].destroy();
    await sleep(700);
    const n = (await rows('jana'))[0] || {};
    expect(n.emailed === true && !(n.extra || {}).mail && (await tick(30)) === 0, `the stuck run ends at last and puts nothing back (e-mailed ${n.emailed}, ${JSON.stringify(n.extra)})`);

    await clean('jana', 'eva');
    for (const [who, node, waits, left] of [['jana', 'j', mark, rows], ['ida', 'i', async () => (((await carriers('ida'))[0] || {}).extra || {}).mail || {}, async () => [...await carriers('ida'), ...await rows('ida')]]]) {
      const f2 = mail.mails.length;
      await comment(node, 'Přece jen');
      mail.hang = 1;
      await hang(0); await tick(2.1);
      const back = (await waits(who)).tries;
      mail.wake();
      const late = await arrives(who, f2);
      await sleep(500);
      const n = await left(who);
      expect(back === 1 && late && (await tick(10)) === 0 && mail.to(who, f2).length === 1 && n.length === (who === 'jana' ? 1 : 0) && !n.some((x) => (x.extra || {}).mail), `${who}: handed over in the end by the stuck run → not sent again (waiting ${back}, e-mails ${mail.to(who, f2).length}, rows ${n.length} ${JSON.stringify(n.map((x) => (x.extra || {}).mail))})`);
    }

    // a server silent to everybody, for two hours
    await clean('jana');
    for (const wakes of [false, true]) {
      const f3 = mail.mails.length;
      mail.mute = true;
      await comment('j', 'Ticho'); await comment('e', 'Ticho');
      await hang(0);
      const quiet = [];
      for (const m of [2.1, 3.2, 20, 60, 119]) quiet.push(await tick(m));
      const w = await mark('jana'), other = await mark('eva'), stuck = mail.open().length;
      await comment('o', 'Nové'); // written during the outage
      mail.mute = false;
      if (wakes) mail.wake(); // it serves the old connection as well
      const next = await tick(120.5);
      await arrives('ota', f3);
      await sleep(500);
      expect(quiet.join() === '0,0,0,0,0' && stuck === 1 && w.tries === 1 && w.hold === 'down' && !other.tries, `two hours of silence: one run hangs, nothing more is sent into it (${quiet}; ${stuck} hanging, ${JSON.stringify(w)})`);
      expect(next === (wakes ? 2 : 3) && order(f3) === 'jana j, eva e, ota o', `the server speaks again${wakes ? ' — to the old connection, too' : ', the old connection stays silent'}: the next minute everything leaves, in order and once (${next}: ${order(f3)})`);
      for (const x of mail.hung) x.destroy();
      await sleep(500);
      expect((await tick(125)) === 0 && mail.mails.length === f3 + 3, `and nothing comes twice (${mail.mails.length - f3})`);
      await clean('jana', 'eva', 'ota');
    }

    // it greets everybody and falls silent only later: whether it has the e-mail nobody knows
    mail.hangAt = 'DATA';
    await comment('j', 'Půlka'); await comment('e', 'Půlka'); await comment('o', 'Půlka');
    const woken = mail.hung.length, turns = [0, 2.1, 7.2, 22.3, 37.4], early = [];
    for (const at of turns) { if (at) early.push(await tick(at - 0.6)); await hang(at); }
    expect(early.join() === '0,0,0,0' && mail.hung.length - woken === 5, `it greets and then hangs on everybody: the next run waits two minutes, the one after it five, the others a quarter of an hour (${early}; ${mail.hung.length - woken} hanging)`);
    mail.hangAt = ''; // it works again, the old connections stay as they are
    const f4 = mail.mails.length;
    await comment('i', 'Nové');
    const back = await tick(52.5);
    expect(back > 0 && await arrives('ida', f4), `once it works again, a new one waits a quarter of an hour at most (${back}: ${order(f4)})`);
    for (const x of mail.hung) x.destroy();
    await sleep(700);
    await tick(110);
    expect(await arrives('jana', f4) && await arrives('eva', f4) && await arrives('ota', f4) && mail.mails.length === f4 + 4, `and all of them arrive, once each (${order(f4)})`);
    await clean('jana', 'eva', 'ota');

    // a dozen of them hang: from now on another one every two hours only, and the greeting is not enough to start it
    mail.hangAt = 'EHLO';
    for (const n of ['j', 'j2', 'j3', 'e', 'o']) await comment(n, 'Tucet');
    let at = 0;
    for (let i = 0; i < 13; i++) { await hang(at); at += [2.1, 5.1][i] || 15.1; }
    const slower = await tick(at + 100);
    await hang(at + 106);
    at += 230;
    mail.hangAt = ''; mail.down = true;
    await clean('jana', 'eva', 'ota');
    await comment('j', 'Po tuctu');
    await tick(at); // the last one's e-mail is taken back
    await tick(at); // and this one is tried: the server hangs up
    const w = await mark('jana'), turn = (w.at - Date.now()) / 60000 + 0.1;
    mail.down = false;
    const f5 = mail.mails.length, soon = await tick(turn - 1), hanging = mail.open().length, then = await tick(turn);
    expect(slower === 0 && hanging === 14, `with a dozen of them hanging the next one comes after two hours, not sooner (${slower}; ${hanging} hanging)`);
    expect(w.hold === 'down' && soon === 0 && then === 1, `and although the server greets, a waiting e-mail leaves at its own turn (${soon}, ${then})`);
    for (const x of mail.hung) x.destroy();
    await sleep(1500);
    mail.down = true;
    await comment('e', 'Zase volno'); await tick();
    mail.down = false;
    const free = await tick(1);
    expect(free === 1 && await arrives('eva', f5), `when they end, the greeting is enough again (${free})`);
    await clean('jana', 'eva', 'ota');
  }

  console.log('== R13: taken, but not said so ==');
  {
    mail.hangUpAfterText = true;
    const from = mail.mails.length, start = Date.now();
    await comment('j', 'Jediný');
    const pauses = [];
    for (let at = 0; at < 23 * 60;) {
      await tick(at);
      const next = Math.round(((((await rows('jana'))[0] || {}).extra || {}).mail.at - start) / 60000);
      pauses.push(next - Math.round(at)); at = next + 0.1;
    }
    mail.hangUpAfterText = false;
    expect(pauses.join() === '2,5,15,30,60,120,240,240,240,240,240' && mail.to('jana', from).length === 11, `a day of it: again after ${pauses.join(', ')} minutes (${mail.to('jana', from).length} copies, once an hour it would be 28)`);
    await clean('jana');

    // nobody listens for three hours, and the first conversation after that is broken off
    mail.down = true;
    await comment('j', 'Po výpadku');
    for (const at of [0, 2.1, 7.2, 22.3, 52.4, 112.5, 172.6]) await tick(at);
    const outage = await mark('jana');
    mail.down = false; mail.cutAt = 'DATA';
    const f2 = mail.mails.length, cut = await tick(180), waits = await mark('jana'), wait = Math.round((waits.at - Date.now()) / 60000 - 180);
    const then = await tick(182.1);
    expect(outage.tries === 7 && !outage.unsure && cut === 0 && waits.unsure === 1 && !waits.hold && wait === 2 && then === 1 && await arrives('jana', f2), `it may have it from one attempt only, not from the seven before: again after ${wait} minutes, not after four hours (${JSON.stringify(waits)}; ${then})`);
    await clean('jana');
  }

  console.log('== R14: a system without the tool that looks whether the server greets ==');
  {
    execFileSync('docker', ['exec', inst.name, 'mv', '/usr/bin/nc', '/usr/bin/nc-away']);
    mail.down = true;
    const from = mail.mails.length;
    await comment('j', 'A'); await comment('e', 'B');
    await tick();
    const w = await mark('jana');
    mail.down = false;
    const next = await tick(1), turn = await tick(2.1);
    expect(w.tries === 1 && !w.hold && next === 1 && turn === 1 && order(from) === 'eva e, jana j', `each e-mail waits for its own turn (${JSON.stringify(w)}; ${next}, ${turn}: ${order(from)})`);
    await clean('jana', 'eva');
  }
  await mail.close();
}, { nazev: 'NOTIFY-MAIL-RETRY' });
