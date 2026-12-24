// Notifications say what is true at the end, to the people it still concerns (analysis 5, wave 1
// review of the server side):
//   F1  only who still SEES the project is told about its steps (changed, deleted, done,
//       archived, a comment); "your access was removed" itself still arrives
//   F2  a link carries the step's id encoded; a comment on a step that is not in the project is refused
//   F3  the e-mail of a row that may still be rewritten or taken back (a sub-kind: changed, done,
//       moved, cancelled, access level…) leaves after the coalescing window, with the row's FINAL
//       text; a row taken back sends none; a read row is still e-mailed; the daily e-mail cap
//       holds; the other kinds (assignment, comment) are e-mailed at once as before
//   F4  a write made by a rule names the RULE, not its author — and the author is told as well
//   F5  three or more steps of one person changed by one write = ONE row leading to the project —
//       also when there are 150 of them (the row used to be too big to be stored and nobody was told)
//   F6  who is removed from a meeting hears the name and the time they knew
//   F9  a step deleted and brought back under the same id, but different → "changed"
// Exact counts and texts. Runs with the production window (10 min); the clock of the deferred
// e-mails is moved through the superuser route /run-notify-mails (KB_TEST_CLOCK=1), no waiting.
const H = require('./_harness');
const { expect } = H;

const D1 = '2031-11-24', D2 = '2031-12-01', D3 = '2031-12-05';
// quoted-printable soft breaks and =XX bytes → text
const qp = (raw) => {
  const s = String(raw).replace(/=\n/g, '');
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9A-F]{2}$/.test(s.slice(i + 1, i + 3))) { bytes.push(parseInt(s.slice(i + 1, i + 3), 16)); i += 2; }
    else for (const b of Buffer.from(s[i], 'utf8')) bytes.push(b);
  }
  return Buffer.from(bytes).toString('utf8');
};
const day = (shift) => {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Prague' }));
  d.setDate(d.getDate() + shift);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const cs = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return `${d}. ${m}. ${y}`; };

H.beh(async () => {
  const sink = await H.smtpSink();
  const inst = await H.startInstance({ slug: 'notify-final-state', addHostGateway: true, env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0, KB_TEST_CLOCK: 1 } });
  const ST = await inst.superuser();
  const APP = 'https://kb.example.test';
  await sink.zapoj(inst, ST, { appURL: APP });
  const people = { jana: { full_name: 'Jana Dvořáková' }, lucie: { full_name: 'Lucie Marková' }, petr: { full_name: 'Petr Svoboda' },
    tomas: { full_name: 'Tomáš Kolář' }, hana: { full_name: 'Hana Veselá' }, emily: { full_name: 'Emily Carter', language: 'en' } };
  const T = {}; const ID = {};
  for (const k of Object.keys(people)) { const r = await inst.register(`${k}@e2e.cz`, people[k]); ID[k] = r.json.id; T[k] = await inst.login(`${k}@e2e.cz`); }
  const EVERY = ['node_assigned', 'event_invited', 'map_shared', 'node_comment'];
  const mailOn = (who) => inst.api('PATCH', `/api/collections/users/records/${ID[who]}`, { token: T[who], body: { notify_email_mode: 'instant',
    notify_prefs: Object.fromEntries(EVERY.map((t) => [t, { in_app: true, email: true }])) } });

  const bell = async (who, filter) => ((await inst.api('GET', '/api/collections/notifications/records?perPage=200&sort=created', { token: T[who] })).json.items || []).filter(filter || (() => true));
  const unread = (n) => !n.read;
  const ofKind = (kind) => (n) => !n.read && n.type === 'node_assigned' && ((n.extra || {}).kind || '') === kind;
  const markRead = async (...who) => { for (const k of who) await inst.api('POST', '/api/kb/notifications/read-all', { token: T[k] }); };
  const node = (id, data) => ({ id, type: 'goalNode', position: { x: 0, y: 100 }, data: Object.assign({ title: id, status: 'todo' }, data) });
  const APEX = { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Cíl', title: 'Cíl', status: 'todo' } };
  const share = (who, body) => inst.api('POST', '/api/kb/share', { token: T[who], body });
  const makeMap = async (who, title, nodes) => {
    const m = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T[who], body: {
      title, nodes: [APEX].concat(nodes), edges: nodes.map((n) => ({ id: 'e-' + n.id, source: 'root', target: n.id })) } })).json;
    for (const email of new Set(nodes.map((n) => n.data.owner).filter((x) => x && x !== `${who}@e2e.cz`))) {
      await share(who, { action: 'share', mapId: m.id, email, permission: 'work', quiet: true });
    }
    return m;
  };
  const load = async (id) => (await inst.api('GET', `/api/collections/goalmaps/records/${id}`, { token: ST })).json;
  const save = async (who, id, change) => {
    const m = await load(id);
    const nodes = change(m.nodes);
    const ids = new Set(nodes.map((n) => n.id));
    return inst.api('PATCH', `/api/collections/goalmaps/records/${id}`, { token: T[who], body: { nodes, edges: m.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) } });
  };
  const patchNodes = (changes) => (nodes) => nodes.map((n) => (changes[n.id] ? { ...n, data: { ...n.data, ...changes[n.id] } } : n));
  const patchNode = (nodeId, data) => patchNodes({ [nodeId]: data });
  const removeNodes = (...ids) => (nodes) => nodes.filter((n) => !ids.includes(n.id));
  const setStatus = (who, mapId, nodeId, status) => inst.api('POST', '/api/kb/node-status', { token: T[who], body: { mapId, nodeId, status } });
  const comment = (who, mapId, nodeId, text, headers) => inst.api('POST', '/api/collections/comments/records', { token: T[who], headers, body: { goalmap: mapId, node_id: nodeId, text } });
  // the deferred e-mails: `ahead` minutes after now (0 = the real clock)
  const flush = async (ahead = 0) => (await inst.api('POST', '/api/kb/run-notify-mails', { token: ST, body: ahead ? { at: Date.now() + ahead * 60 * 1000 } : {} })).json.sent;
  const mailsTo = (who, from = 0) => sink.maily.slice(from).filter((m) => new RegExp(`^To: .*${who}@e2e\\.cz`, 'm').test(m)).map(qp);
  const settle = () => H.sleep(700); // an e-mail that must NOT come gets the time to arrive

  console.log('== F1: only who still sees the project is told ==');
  const X = await makeMap('jana', 'Bez přístupu', [node('x1', { title: 'Obklady', owner: 'lucie@e2e.cz', deadline: D1 }), node('x2', { title: 'Dlažba', owner: 'lucie@e2e.cz' })]);
  await share('jana', { action: 'share', mapId: X.id, email: 'petr@e2e.cz', permission: 'edit' });
  await save('petr', X.id, patchNode('x2', { deadline: D1 })); // Petr is the assigner of x2
  await markRead('lucie', 'petr', 'jana');
  let r = await share('jana', { action: 'unshare', mapId: X.id, memberEmail: 'lucie@e2e.cz' });
  let l = await bell('lucie', unread);
  expect(r.status === 200 && l.length === 1 && l[0].text === 'Jana Dvořáková: váš přístup k projektu „Bez přístupu“ odebrán', `"access removed" still arrives, once (${l.length}: ${l.map((n) => n.text).join(' | ')})`);
  const stillHers = (await load(X.id)).nodes.filter((n) => (n.data || {}).owner === 'lucie@e2e.cz').length;
  expect(stillHers === 2, `the steps stay hers in the data (${stillHers}) — the case this guards`);
  await markRead('lucie');
  await save('jana', X.id, patchNode('x1', { deadline: D2 }));
  expect((await bell('lucie', unread)).length === 0, 'due date of her step moved after she lost the access → nothing');
  r = await comment('jana', X.id, 'x1', 'Kdy to bude?');
  expect(r.status === 200 && (await bell('lucie', unread)).length === 0, `a comment on her step → nothing (${r.status})`);
  await save('jana', X.id, removeNodes('x1'));
  expect((await bell('lucie', unread)).length === 0, 'her step deleted → nothing');
  await inst.api('PATCH', `/api/collections/goalmaps/records/${X.id}`, { token: T.jana, body: { archived: true } });
  expect((await bell('lucie', unread)).length === 0, 'the project archived → nothing');
  await inst.api('PATCH', `/api/collections/goalmaps/records/${X.id}`, { token: T.jana, body: { archived: false } });
  // the assigner who lost the access does not hear "done" either
  await share('jana', { action: 'unshare', mapId: X.id, memberEmail: 'petr@e2e.cz' });
  await markRead('petr', 'jana');
  await share('jana', { action: 'share', mapId: X.id, email: 'tomas@e2e.cz', permission: 'edit', quiet: true });
  await save('jana', X.id, patchNode('x2', { owner: 'tomas@e2e.cz' }));
  r = await setStatus('tomas', X.id, 'x2', 'done');
  expect(r.status === 200 && (await bell('petr', unread)).length === 0, `"done" does not go to an assigner without access (${r.status}, Petr ${(await bell('petr', unread)).length})`);
  // control: with the access everything arrives as before
  const X2 = await makeMap('jana', 'S přístupem', [node('y1', { title: 'Spáry', owner: 'lucie@e2e.cz', deadline: D1 })]);
  await markRead('lucie');
  await save('jana', X2.id, patchNode('y1', { deadline: D2 }));
  await comment('jana', X2.id, 'y1', 'Stíháte?');
  l = await bell('lucie', unread);
  expect(l.length === 2 && l.some(ofKind('changed')) && l.some((n) => n.type === 'node_comment'), `control — with the access both rows arrive (${l.map((n) => n.type + '/' + ((n.extra || {}).kind || '')).join(', ')})`);
  await markRead('lucie', 'jana', 'tomas', 'petr');

  console.log('== F2: the link encodes the step id; a comment needs an existing step ==');
  await mailOn('lucie');
  const ODD = 'k 1&x#y';
  let from = sink.maily.length;
  const E = await makeMap('jana', 'Odkazy', [node(ODD, { title: 'Zvláštní id', owner: 'lucie@e2e.cz' })]);
  expect(!!E.id, `a project with the step id „${ODD}“ is accepted (${JSON.stringify(E).slice(0, 120)})`);
  await sink.cekejNaMail(() => mailsTo('lucie', from).length > 0).catch(() => {});
  let mail = mailsTo('lucie', from)[0] || '';
  expect(mail.includes(`${APP}/map/${E.id}?node=${encodeURIComponent(ODD)}&open=1`) && !mail.includes(`?node=${ODD}`),
    `the e-mail's address carries the id encoded (${(mail.match(/Otevřít[^\n]*/) || [''])[0]})`);
  // a comment on a step the project does not hold yet (unsaved in the editor) is accepted; its link is encoded
  r = await comment('jana', E.id, 'ghost&asistent=porada', 'Do prázdna');
  expect(r.status === 200, `a comment on a step that is not saved yet is accepted (${r.status})`);
  const EN = await makeMap('emily', 'Links', [node('s1', { title: 'Step' })]);
  r = await comment('emily', EN.id, 's1', 'A real one');
  const rApex = await comment('emily', EN.id, 'root', 'On the goal itself');
  expect(r.status === 200 && rApex.status === 200, `a comment on an existing step and on the project's top passes (${r.status}, ${rApex.status})`);
  r = await comment('emily', EN.id, '', 'No step');
  expect(r.status === 400, `an empty node_id is refused by the schema as before — the field is required (${r.status})`);
  await markRead('lucie', 'jana');

  console.log('== F3: the e-mail waits for the final state of the row ==');
  await mailOn('jana'); await mailOn('petr');
  from = sink.maily.length;
  const P = await makeMap('jana', 'Rekonstrukce', [node('n1', { title: 'Zaměření', owner: 'lucie@e2e.cz', deadline: D1 }), node('n2', { title: 'Rozpočet', owner: 'lucie@e2e.cz', deadline: D1 }),
    node('n3', { title: 'Výkresy', owner: 'lucie@e2e.cz', deadline: D1 })]);
  await sink.cekejNaMail(() => mailsTo('lucie', from).length > 0).catch(() => {});
  await settle();
  expect(mailsTo('lucie', from).length === 1 && /vám přiřazuje úkoly „Zaměření“, „Rozpočet“ a 1 další/.test(mailsTo('lucie', from)[0]), `an assignment is e-mailed at once, as before (${mailsTo('lucie', from).length})`);
  await markRead('lucie');

  from = sink.maily.length;
  await save('jana', P.id, patchNode('n1', { deadline: D2 }));
  let sent = await flush();
  await settle();
  l = await bell('lucie', ofKind('changed'));
  expect(sent === 0 && mailsTo('lucie', from).length === 0 && l.length === 1 && l[0].emailed === false, `due date moved: the row is there, no e-mail inside the window (sent ${sent}, e-mails ${mailsTo('lucie', from).length}, rows ${l.length})`);
  await save('jana', P.id, patchNode('n1', { deadline: D3 }));
  sent = await flush(9);
  expect(sent === 0, `9 minutes later still nothing (${sent})`);
  sent = await flush(11);
  await sink.cekejNaMail(() => mailsTo('lucie', from).length > 0).catch(() => {});
  await settle();
  const got = mailsTo('lucie', from);
  expect(sent === 1 && got.length === 1, `after the window exactly ONE e-mail for the two moves (sent ${sent}, e-mails ${got.length})`);
  expect(got[0] && got[0].includes('Jana Dvořáková: termín úkolu „Zaměření“ posunut z 24. 11. 2031 na 5. 12. 2031') && !got[0].includes('1. 12. 2031'), 'it says the FINAL state: from the date she knew to the last one, the date in between is not there');
  expect(got[0] && /<h1[^>]*>Úkol „Zaměření“<\/h1>/.test(got[0]) && got[0].includes(`Otevřít úkol: ${APP}/map/${P.id}?node=n1&open=1`), 'the deferred e-mail has the same heading and button as an immediate one');
  l = await bell('lucie', ofKind('changed'));
  expect(l.length === 1 && l[0].emailed === true && !('mail' in (l[0].extra || {})) && l[0].extra.kind === 'changed', `the row is marked as e-mailed and no longer waits (${JSON.stringify(l[0] && l[0].extra)})`);
  expect((await flush(30)) === 0 && mailsTo('lucie', from).length === 1, 'a further run sends nothing again');
  await markRead('lucie');

  // taken back inside the window → no e-mail at all
  from = sink.maily.length;
  await save('jana', P.id, patchNode('n2', { deadline: D2 }));
  await save('jana', P.id, patchNode('n2', { deadline: D1 }));
  sent = await flush(11);
  await settle();
  expect(sent === 0 && mailsTo('lucie', from).length === 0 && (await bell('lucie', ofKind('changed'))).length === 0, `moved and moved back: no row, no e-mail (sent ${sent}, e-mails ${mailsTo('lucie', from).length})`);
  await setStatus('lucie', P.id, 'n2', 'done');
  await setStatus('lucie', P.id, 'n2', 'todo');
  sent = await flush(11);
  await settle();
  expect(sent === 0 && mailsTo('jana', from).length === 0, `ticked and reopened: the assigner gets no e-mail about "done" (sent ${sent}, e-mails ${mailsTo('jana', from).length})`);
  await setStatus('lucie', P.id, 'n2', 'done');
  expect((await flush()) === 0, '"done" that stays: nothing inside the window');
  sent = await flush(11);
  await sink.cekejNaMail(() => mailsTo('jana', from).length > 0).catch(() => {});
  expect(sent === 1 && mailsTo('jana', from).length === 1 && mailsTo('jana', from)[0].includes('Lucie Marková: úkol „Rozpočet“ v projektu „Rekonstrukce“ je hotový'), `…and one e-mail after it (sent ${sent}, e-mails ${mailsTo('jana', from).length})`);
  await markRead('jana');

  // a row she already read is still e-mailed (the e-mail used to leave before anybody could read)
  from = sink.maily.length;
  await save('jana', P.id, patchNode('n3', { title: 'Výkresy kuchyně' }));
  await markRead('lucie');
  sent = await flush(11);
  await sink.cekejNaMail(() => mailsTo('lucie', from).length > 0).catch(() => {});
  expect(sent === 1 && mailsTo('lucie', from).length === 1 && mailsTo('lucie', from)[0].includes('Jana Dvořáková: zadání úkolu „Výkresy kuchyně“ v projektu „Rekonstrukce“ upraveno'), `a read row is e-mailed after the window too (sent ${sent}, e-mails ${mailsTo('lucie', from).length})`);

  // a meeting moved twice, an access level changed twice → one e-mail each, the final state
  const M1 = day(2), M2 = day(4);
  r = await inst.api('POST', '/api/kb/events/save', { token: T.jana, body: { title: 'Kontrolní den', day: M1, time: '10:00', participants: ['lucie@e2e.cz', 'petr@e2e.cz'] } });
  const ev = r.json.event;
  await sink.cekejNaMail(() => mailsTo('lucie', from).some((m) => /vás zve na schůzku „Kontrolní den“/.test(m))).catch(() => {});
  expect(mailsTo('lucie', from).filter((m) => /vás zve na schůzku „Kontrolní den“/.test(m)).length === 1, 'an invitation is e-mailed at once, as before');
  await markRead('lucie', 'petr');
  from = sink.maily.length;
  await inst.api('POST', '/api/kb/events/save', { token: T.jana, body: { id: ev.id, day: M2, time: '14:00' } });
  await inst.api('POST', '/api/kb/events/save', { token: T.jana, body: { id: ev.id, day: M2, time: '16:00' } });
  expect((await flush()) === 0 && mailsTo('lucie', from).length === 0, 'a meeting moved: no e-mail inside the window');
  sent = await flush(11);
  await sink.cekejNaMail(() => mailsTo('lucie', from).length > 0 && mailsTo('petr', from).length > 0).catch(() => {});
  expect(sent === 2 && mailsTo('lucie', from).length === 1 && mailsTo('lucie', from)[0].includes(`Jana Dvořáková: schůzka „Kontrolní den“ přesunuta z ${cs(M1)} 10:00 na ${cs(M2)} 16:00`),
    `moved twice → one e-mail per invited person with the final time (sent ${sent}, Lucie ${mailsTo('lucie', from).length})`);
  expect(mailsTo('lucie', from)[0] && mailsTo('lucie', from)[0].includes(`Otevřít schůzku: ${APP}/kalendar?udalost=${ev.id}`), 'its button opens the meeting');
  await markRead('lucie', 'petr');
  from = sink.maily.length;
  const S = await makeMap('jana', 'Sdílený', [node('s1', { title: 'Krok' })]);
  await share('jana', { action: 'share', mapId: S.id, email: 'petr@e2e.cz', permission: 'edit', quiet: true });
  await share('jana', { action: 'update_permission', mapId: S.id, memberEmail: 'petr@e2e.cz', permission: 'read' });
  await share('jana', { action: 'update_permission', mapId: S.id, memberEmail: 'petr@e2e.cz', permission: 'work' });
  expect((await flush()) === 0, 'an access level changed: no e-mail inside the window');
  sent = await flush(11);
  await sink.cekejNaMail(() => mailsTo('petr', from).length > 0).catch(() => {});
  expect(sent === 1 && mailsTo('petr', from).length === 1 && mailsTo('petr', from)[0].includes('Jana Dvořáková: váš přístup k projektu „Sdílený“ změněn na „Spolupracovat“') && !mailsTo('petr', from)[0].includes('„Číst“'),
    `level changed twice → one e-mail with the final level (sent ${sent}, e-mails ${mailsTo('petr', from).length})`);

  // a comment is e-mailed at once (no sub-kind → nothing to wait for)
  from = sink.maily.length;
  await comment('jana', P.id, 'n1', 'Vezměte i vzorky.');
  await sink.cekejNaMail(() => mailsTo('lucie', from).length > 0).catch(() => {});
  expect(mailsTo('lucie', from).length === 1 && mailsTo('lucie', from)[0].includes('Jana Dvořáková komentuje úkol „Zaměření“ v projektu „Rekonstrukce“'), `a comment: e-mail at once (${mailsTo('lucie', from).length})`);
  expect((await flush(11)) === 0, '…and nothing waits for it');

  // the daily e-mail cap (10) holds for a deferred e-mail as well
  await mailOn('tomas');
  from = sink.maily.length;
  const steps = Array.from({ length: 10 }, (_, i) => node('c' + i, { title: 'Krok ' + i, owner: 'tomas@e2e.cz', deadline: D1 }));
  const C = await makeMap('jana', 'Strop', steps);
  for (let i = 0; i < 10; i++) await comment('jana', C.id, 'c' + i, 'Poznámka ' + i);
  await sink.cekejNaMail(() => mailsTo('tomas', from).length >= 10, 8000).catch(() => {});
  await settle();
  expect(mailsTo('tomas', from).length === 10, `1 assignment + 9 comments e-mailed, the tenth comment is over the cap (${mailsTo('tomas', from).length})`);
  await markRead('tomas');
  await save('jana', C.id, patchNode('c0', { deadline: D2 }));
  sent = await flush(11);
  await settle();
  let t = await bell('tomas', ofKind('changed'));
  expect(sent === 0 && mailsTo('tomas', from).length === 10 && t.length === 1 && t[0].emailed === false && !('mail' in (t[0].extra || {})),
    `over the cap the deferred e-mail is not sent and does not wait any more; the row stays (sent ${sent}, e-mails ${mailsTo('tomas', from).length}, rows ${t.length})`);
  await markRead('lucie', 'jana', 'petr', 'tomas');

  console.log('== F4: a write made by a rule names the rule ==');
  const RULE = 'Týdenní uzávěrka';
  const W = await makeMap('jana', 'Opakované', [node('w1', { title: 'Uzávěrka', owner: 'lucie@e2e.cz', deadline: D1 }), node('w2', { title: 'Report', owner: 'jana@e2e.cz', deadline: D1 }),
    node('w3', { title: 'Closing', owner: 'emily@e2e.cz', deadline: D1 })]);
  await share('jana', { action: 'share', mapId: W.id, email: 'petr@e2e.cz', permission: 'edit', quiet: true });
  r = await inst.api('POST', '/api/kb/rules/save', { token: T.jana, body: { map: W.id, name: RULE, trigger: { type: 'node_status_changed', status: 'done' },
    actions: [{ type: 'set_status', status: 'todo' }, { type: 'set_deadline', date: D2 }] } });
  expect(r.status === 200 && !!r.json.rule, `the rule "done → reopen with a new due date" is saved (${r.status})`);
  await markRead('lucie', 'jana', 'petr', 'emily');
  r = await setStatus('lucie', W.id, 'w1', 'done');
  l = await bell('lucie', unread);
  expect(r.status === 200 && l.length === 1 && l[0].text === `Pravidlo „${RULE}“: termín úkolu „Uzávěrka“ posunut z 24. 11. 2031 na 1. 12. 2031`, `the solver reads the rule's name, not its author's (${l.length}: ${l.map((n) => n.text).join(' | ')})`);
  expect(l[0] && ofKind('changed')(l[0]) && l[0].node_id === 'w1', 'the row is an ordinary "changed" row of that step');
  expect((await bell('jana', unread)).length === 0, 'the assigner: "done" was taken back by the rule\'s reopening → nothing left');
  await setStatus('petr', W.id, 'w2', 'done');
  let j = await bell('jana', unread);
  expect(j.length === 1 && j[0].text === `Pravidlo „${RULE}“: termín úkolu „Report“ posunut z 24. 11. 2031 na 1. 12. 2031`, `the rule's AUTHOR is the solver → she is told too, it is not her own act (${j.length}: ${j.map((n) => n.text).join(' | ')})`);
  await setStatus('emily', W.id, 'w3', 'done');
  let e = await bell('emily', unread);
  expect(e.length === 1 && e[0].text === `Rule "${RULE}" moved the due date of the task "Closing" from 24 Nov 2031 to 1 Dec 2031`, `English (${e.length}: ${e.map((n) => n.text).join(' | ')})`);
  // a person's own write through the same path keeps the person's name and stays silent for the actor
  await markRead('lucie', 'jana', 'emily');
  await save('jana', W.id, patchNodes({ w1: { deadline: D3 }, w2: { deadline: D3 } }));
  l = await bell('lucie', unread); j = await bell('jana', unread);
  expect(l.length === 1 && /^Jana Dvořáková: termín úkolu „Uzávěrka“ posunut z 1\. 12\. 2031 na 5\. 12\. 2031$/.test(l[0].text) && j.length === 0, `a person's change: her name, and nothing for herself (${l.map((n) => n.text).join(' | ')}; Jana ${j.length})`);
  await markRead('lucie', 'jana', 'petr', 'emily');

  console.log('== F5: many steps changed by one write = one row ==');
  const B = await makeMap('jana', 'Harmonogram', [
    node('a', { title: 'Alfa', owner: 'lucie@e2e.cz', deadline: D1 }), node('b', { title: 'Beta', owner: 'lucie@e2e.cz', deadline: D1 }), node('c', { title: 'Gama', owner: 'lucie@e2e.cz', deadline: D1 }),
    node('d', { title: 'Delta', owner: 'lucie@e2e.cz', deadline: D1 }), node('f', { title: 'Epsilon', owner: 'lucie@e2e.cz', deadline: D1 }),
    node('g', { title: 'One', owner: 'emily@e2e.cz', deadline: D1 }), node('h', { title: 'Two', owner: 'emily@e2e.cz', deadline: D1 }),
    node('i', { title: 'Uno', owner: 'tomas@e2e.cz', deadline: D1 }), node('k', { title: 'Due', owner: 'tomas@e2e.cz', deadline: D1 }), node('m', { title: 'Tre', owner: 'tomas@e2e.cz', deadline: D1 }),
    node('n', { title: 'Sádra', owner: 'hana@e2e.cz', deadline: D1 }), node('o', { title: 'Malba', owner: 'hana@e2e.cz', deadline: D1 }), node('s', { title: 'Lišty', owner: 'hana@e2e.cz', deadline: D1 })]);
  await mailOn('hana'); // a recipient of her own: Lucie's day is already close to the e-mail cap
  await markRead('lucie', 'emily', 'tomas', 'hana');
  await save('jana', B.id, patchNode('a', { deadline: D3 })); // a row about one step, still unread
  expect((await bell('lucie', ofKind('changed'))).length === 1, 'one step moved → its own row');
  await settle();
  from = sink.maily.length;
  const all = {}; for (const id of ['a', 'b', 'c', 'd', 'f', 'g', 'h', 'i', 'k', 'm', 'n', 'o', 's']) all[id] = { deadline: D2 };
  r = await save('jana', B.id, patchNodes(all));
  l = await bell('lucie', ofKind('changed'));
  expect(r.status === 200 && l.length === 1 && l[0].text === 'Jana Dvořáková: úkoly „Alfa“, „Beta“ a 3 další v projektu „Harmonogram“ mají změněný termín',
    `five of her steps moved at once → ONE row; the row about the single step is folded into it (${l.length}: ${l.map((n) => n.text).join(' | ')})`);
  expect(l[0] && l[0].map === B.id && !l[0].node_id && (l[0].extra.nodes || []).length === 5, `the row leads to the project, not to one step (${l[0] && JSON.stringify(l[0].extra.nodes)})`);
  e = await bell('emily', ofKind('changed'));
  expect(e.length === 2 && e.every((n) => /^Jana Dvořáková moved the due date of the task "(One|Two)" from 24 Nov 2031 to 1 Dec 2031$/.test(n.text)) && e.every((n) => n.node_id),
    `two steps of one person stay two rows, as before (${e.length}: ${e.map((n) => n.text).join(' | ')})`);
  await inst.api('PATCH', `/api/collections/users/records/${ID.tomas}`, { token: T.tomas, body: { language: 'en' } });
  t = await bell('tomas', ofKind('changed'));
  expect(t.length === 1 && t[0].text === 'Jana Dvořáková: úkoly „Uno“, „Due“ a 1 další v projektu „Harmonogram“ mají změněný termín', `exactly three → already one row (${t.length}: ${t.map((n) => n.text).join(' | ')})`);
  // a second bulk write inside the window: the same row, now about the briefs as well
  await save('jana', B.id, patchNodes({ b: { description: 'nově' }, c: { description: 'nově' }, d: { description: 'nově' }, i: { title: 'Uno!' }, k: { title: 'Due!' }, m: { title: 'Tre!' },
    n: { description: 'nově' }, o: { description: 'nově' }, s: { description: 'nově' } }));
  l = await bell('lucie', ofKind('changed'));
  expect(l.length === 1 && l[0].text === 'Jana Dvořáková: úkoly „Alfa“, „Beta“ a 3 další v projektu „Harmonogram“ mají změněný termín nebo zadání' && (l[0].extra.nodes || []).length === 5,
    `a second bulk change within the window: still one row, the steps of both together (${l.length}: ${l.map((n) => n.text).join(' | ')})`);
  t = await bell('tomas', ofKind('changed'));
  expect(t.length === 1 && t[0].text === 'Jana Dvořáková changed the due dates or the briefs of the tasks "Uno!", "Due!" and 1 more in project "Harmonogram"', `English, rewritten in the reader's current language (${t.map((n) => n.text).join(' | ')})`);
  const B2 = await makeMap('jana', 'Jen zadání', [node('p', { title: 'Pa', owner: 'lucie@e2e.cz' }), node('q', { title: 'Qa', owner: 'lucie@e2e.cz' }), node('r', { title: 'Ra', owner: 'lucie@e2e.cz' })]);
  await markRead('tomas');
  await save('jana', B2.id, patchNodes({ p: { description: 'x' }, q: { description: 'x' }, r: { description: 'x' } }));
  l = (await bell('lucie', ofKind('changed'))).filter((n) => n.map === B2.id);
  expect(l.length === 1 && l[0].text === 'Jana Dvořáková: úkoly „Pa“, „Qa“ a 1 další v projektu „Jen zadání“ mají upravené zadání', `briefs only (${l.map((n) => n.text).join(' | ')})`);
  // the e-mail of the bulk row: after the window, ONE, the final text, the project in the heading
  expect(mailsTo('hana', from).length === 0, 'the bulk row is not e-mailed inside the window');
  sent = await flush(11);
  await sink.cekejNaMail(() => mailsTo('hana', from).length > 0).catch(() => {});
  await settle();
  const bulk = mailsTo('hana', from)[0] || '';
  expect(sent >= 1 && mailsTo('hana', from).length === 1 && bulk.includes('Jana Dvořáková: úkoly „Sádra“, „Malba“ a 1 další v projektu „Harmonogram“ mají změněný termín nebo zadání'),
    `one e-mail for the two bulk writes, with the final text (sent ${sent}, Hana ${mailsTo('hana', from).length})`);
  expect(/<h1[^>]*>Projekt „Harmonogram“<\/h1>/.test(bulk) && bulk.includes(`Otevřít projekt: ${APP}/map/${B.id}`) && !bulk.includes(`${APP}/map/${B.id}?node=`), 'its heading and button are the project\'s');
  await markRead('lucie', 'jana', 'petr', 'emily', 'tomas');
  // the size: 150 steps of Hana, and Tomáš comes after her — the bigger the change, the surer nobody heard about it
  const MANY = Array.from({ length: 150 }, (_, i) => node(`node-17664960${10000 + i}-a1b2`, { title: `Krok ${i + 1}`, owner: 'hana@e2e.cz', deadline: D1 }));
  const TRE = ['t1', 't2', 't3'].map((id) => node(id, { title: `Tři ${id}`, owner: 'tomas@e2e.cz', deadline: D1 }));
  const B3 = await makeMap('jana', 'Velký', MANY.concat(TRE));
  await markRead('hana', 'tomas');
  await save('jana', B3.id, patchNodes(Object.fromEntries(MANY.concat(TRE).map((n) => [n.id, { deadline: D2 }]))));
  l = await bell('hana', ofKind('changed')); t = await bell('tomas', ofKind('changed'));
  expect(l.length === 1 && l[0].text === 'Jana Dvořáková: úkoly „Krok 1“, „Krok 2“ a 148 dalších v projektu „Velký“ mají změněný termín' && t.length === 1, `150 steps moved at once → she is told, and so is the next one (${l.length}: ${(l[0] || {}).text}; ${t.length})`);
  await markRead('hana', 'tomas');
  await save('jana', B3.id, removeNodes(...MANY.concat(TRE).map((n) => n.id)));
  l = await bell('hana', ofKind('deleted')); t = await bell('tomas', ofKind('deleted'));
  expect(l.length === 1 && l[0].text === 'Jana Dvořáková: úkoly „Krok 1“, „Krok 2“ a 148 dalších v projektu „Velký“ smazány' && t.length === 1, `150 steps deleted at once → the same (${l.length}: ${(l[0] || {}).text}; ${t.length})`);
  await markRead('hana', 'tomas', 'jana');

  console.log('== F6: removed from a meeting → the name and time the person knew ==');
  r = await inst.api('POST', '/api/kb/events/save', { token: T.jana, body: { title: 'Porada stavby', day: M1, time: '09:00', participants: ['lucie@e2e.cz', 'petr@e2e.cz'] } });
  const ev2 = r.json.event;
  await markRead('lucie', 'petr');
  r = await inst.api('POST', '/api/kb/events/save', { token: T.jana, body: { id: ev2.id, title: 'Kolaudace', day: M2, time: '13:00', participants: ['lucie@e2e.cz'] } });
  let p = await bell('petr', unread);
  expect(r.status === 200 && p.length === 1 && p[0].text === `Jana Dvořáková: už nejste na schůzce „Porada stavby“ ${cs(M1)} 09:00`, `renamed, moved and removed in one save → the ORIGINAL name and time (${p.length}: ${p.map((n) => n.text).join(' | ')})`);
  l = await bell('lucie', unread);
  expect(l.length === 1 && l[0].text === `Jana Dvořáková: schůzka „Kolaudace“ přesunuta z ${cs(M1)} 09:00 na ${cs(M2)} 13:00`, `who stays reads the new name and both times (${l.map((n) => n.text).join(' | ')})`);
  await markRead('lucie', 'petr');

  console.log('== F9: deleted and brought back under the same id, but different ==');
  const G = await makeMap('jana', 'Obnova', [node('g1', { title: 'Podlahy', owner: 'lucie@e2e.cz', deadline: D1, description: 'Vinyl' }), node('g2', { title: 'Stropy', owner: 'lucie@e2e.cz', deadline: D1 }),
    node('g3', { title: 'Dveře', owner: 'lucie@e2e.cz', deadline: D1 })]);
  await markRead('lucie');
  const before = await load(G.id);
  const assigned = async () => (await bell('lucie', (n) => n.type === 'node_assigned' && !(n.extra || {}).kind && n.map === G.id)).length;
  const assignedBefore = await assigned();
  const restore = (changes) => inst.api('PATCH', `/api/collections/goalmaps/records/${G.id}`, { token: T.jana, body: { nodes: patchNodes(changes)(before.nodes), edges: before.edges } });
  await save('jana', G.id, removeNodes('g1'));
  expect((await bell('lucie', ofKind('deleted'))).length === 1, 'the step deleted → 1 row');
  await restore({ g1: { deadline: D2 } });
  l = await bell('lucie', unread);
  expect(l.length === 1 && ofKind('changed')(l[0]) && l[0].node_id === 'g1' && l[0].text === 'Jana Dvořáková: termín úkolu „Podlahy“ posunut z 24. 11. 2031 na 1. 12. 2031',
    `back with another due date → "deleted" goes away and ONE "changed" row says what differs (${l.length}: ${l.map((n) => n.text).join(' | ')})`);
  expect((await assigned()) === assignedBefore, 'no new "assigned" row');
  await markRead('lucie');
  await save('jana', G.id, removeNodes('g2'));
  await restore({ g1: { deadline: D2 }, g2: { title: 'Stropy a podhledy' } });
  l = await bell('lucie', unread);
  expect(l.length === 1 && ofKind('changed')(l[0]) && l[0].text === 'Jana Dvořáková: zadání úkolu „Stropy a podhledy“ v projektu „Obnova“ upraveno', `back with another brief → "changed" (${l.length}: ${l.map((n) => n.text).join(' | ')})`);
  await markRead('lucie');
  await save('jana', G.id, removeNodes('g3'));
  await restore({ g1: { deadline: D2 }, g2: { title: 'Stropy a podhledy' } });
  expect((await bell('lucie', unread)).length === 0, 'back exactly as it was → no row at all, as before');

  console.log('== the last administrator: the refusal comes from the catalogue ==');
  r = await inst.api('PATCH', `/api/collections/users/records/${ID.jana}`, { token: ST, body: { role: 'user' } });
  const I = require('../server/pb_hooks/i18n.js');
  expect(r.status === 400 && [I.STRINGS['err.lastAdminDemote'].cs, I.STRINGS['err.lastAdminDemote'].en].includes(r.json.message), `demoting the only administrator → 400 with the catalogue's text (${r.status}: ${r.json && r.json.message})`);
  r = await inst.api('DELETE', `/api/collections/users/records/${ID.jana}`, { token: ST });
  expect(r.status === 400 && [I.STRINGS['err.lastAdminDelete'].cs, I.STRINGS['err.lastAdminDelete'].en].includes(r.json.message), `deleting them → 400 with the catalogue's text (${r.status}: ${r.json && r.json.message})`);
}, { nazev: 'NOTIFY-FINAL-STATE' });
