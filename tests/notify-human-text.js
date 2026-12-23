// Notifications speak like people (analysis 5, x5-3 / x11-3 / x11-2):
//   B1  a person is a NAME (the address only when the account has no name) and a day is in the
//       reader's own shape — cs "4. 12. 2031", en "4 Dec 2031" — in the bell, the e-mail and the digest
//   B2  an assignment says WHAT (the step's title; more: the first two and "and N more") and is
//       bound to the step; "N items past due" carries the number that sends the click to My day
//   B3  the e-mail's button opens the thing the e-mail talks about (the same place as the click
//       in the bell) and is NAMED after it, the heading carries the thing's name; the daily digest
//       links every line and its button opens the notifications
//   B0  (no Docker) the whole set of templates: no verb that depends on the person's gender
//       ("(a)"), typographic quotes from the assistant cards' helper, Czech plural 1 / 2–4 / 5+
const H = require('./_harness');
const { expect } = H;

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

// ---------- B0: the templates themselves (pure functions of pb_hooks/i18n.js) ----------
function templates() {
  const path = require('path');
  const HOOKS = path.join(__dirname, '../server/pb_hooks');
  const I = require(path.join(HOOKS, 'i18n.js'));
  const { uvoz } = require(path.join(HOOKS, 'chat-spolecne.js'));
  console.log('== B0: every notification template ==');
  const keys = Object.keys(I.STRINGS).filter((k) => k.startsWith('notify.'));
  expect(keys.length >= 75, `the set is complete (${keys.length} templates)`);
  const gendered = keys.filter((k) => /\(a\)|\(á\)|l\/a\b/.test(I.STRINGS[k].cs));
  expect(gendered.length === 0, `no Czech template carries "(a)" (${gendered.join(', ') || 'none'})`);
  // past-tense verbs agree with the person's gender in Czech — none may follow a person placeholder
  const pastAfterPerson = keys.filter((k) => /\{(actor|who|by|admin|user|actors)\}( vám| vás| s vámi)? [a-záčďéěíňóřšťúůýž]+(l|la|li)(?![a-záčďéěíňóřšťúůýž])/.test(I.STRINGS[k].cs));
  expect(pastAfterPerson.length === 0, `no past-tense verb right after a person's name (${pastAfterPerson.join(', ') || 'none'})`);
  const straight = keys.filter((k) => /"/.test(I.STRINGS[k].cs));
  expect(straight.length === 0, `no Czech template has a straight quote (${straight.join(', ') || 'none'})`);
  // a quoted placeholder looks exactly as the assistant cards' helper writes it, in both languages
  const badQuote = [];
  for (const k of keys) for (const lang of ['cs', 'en']) {
    const s = I.STRINGS[k][lang];
    const quoted = (s.match(/[„“"”][^„“"”]*[„“"”]/g) || []);
    for (const q of quoted) { const inner = q.slice(1, -1); if (q !== uvoz(inner, lang)) badQuote.push(`${k}.${lang}: ${q}`); }
    if ((s.match(/[„“"”]/g) || []).length % 2) badQuote.push(`${k}.${lang}: unpaired`);
  }
  expect(badQuote.length === 0, `quotes are the helper's (cs ${uvoz('…', 'cs')}, en ${uvoz('…', 'en')}) everywhere (${badQuote.slice(0, 4).join(' | ') || 'all'})`);
  const named = ['notify.eventInvited', 'notify.eventsInvited', 'notify.eventMoved', 'notify.eventRemoved', 'notify.eventCancelled', 'notify.eventsCancelled'];
  // the word "meeting" stands right before the name as {meeting}: the server fills it in the case
  // the sentence needs, or leaves it out when the name itself starts with that word
  expect(named.every((k) => /\{meeting\}„\{title\}“/.test(I.STRINGS[k].cs) && /\{meeting\}"\{title\}"/.test(I.STRINGS[k].en)), 'a meeting is called a meeting before its name (cs and en)');
  expect(['Nom', 'Acc', 'Loc'].map((f) => I.STRINGS['notify.eventWord' + f].cs).join('|') === 'schůzka |schůzku |schůzce ' && ['Nom', 'Acc', 'Loc'].every((f) => I.STRINGS['notify.eventWord' + f].en === 'the meeting '), 'the word in the three Czech cases, with its space');
  expect(!/^Zrušeno/.test(I.STRINGS['notify.eventCancelled'].cs) && (I.STRINGS['notify.eventCancelled'].cs.match(/zruš/gi) || []).length === 1 && (I.STRINGS['notify.eventCancelled'].en.match(/cancel/gi) || []).length === 1, 'a cancelled meeting says "cancelled" once');
  // Czech plural 1 / 2–4 / 5+ of the phrases that carry a number
  const phrase = (lang, n, key) => I.plural(lang, n, key).split('{n}').join(String(n));
  const archived = (lang, n) => I.t(lang, 'notify.mapArchived', { actor: 'Jana Dvořáková', project: 'P', tasks: phrase(lang, n, 'openTasksGone') });
  expect(archived('cs', 1) === 'Jana Dvořáková: projekt „P“ archivován. Váš otevřený úkol v něm zmizel z přehledu práce.', `1 → ${archived('cs', 1)}`);
  expect(archived('cs', 3) === 'Jana Dvořáková: projekt „P“ archivován. Vaše 3 otevřené úkoly v něm zmizely z přehledu práce.', `3 → ${archived('cs', 3)}`);
  expect(archived('cs', 5) === 'Jana Dvořáková: projekt „P“ archivován. Vašich 5 otevřených úkolů v něm zmizelo z přehledu práce.', `5 → ${archived('cs', 5)}`);
  expect(archived('en', 1) === 'Jana Dvořáková archived the project "P". Your open task in it has left your work overview.' && archived('en', 3) === 'Jana Dvořáková archived the project "P". Your 3 open tasks in it have left your work overview.', `en 1 / 3 → ${archived('en', 3)}`);
  const passed = (n) => I.t('cs', 'notify.stepsReassigned', { member: 'x@y.cz', project: 'P', tasks: phrase('cs', n, 'openTasksPassed') });
  expect(/na vás přešel jeho otevřený úkol\.$/.test(passed(1)) && /na vás přešly jeho 3 otevřené úkoly\.$/.test(passed(3)) && /na vás přešlo jeho 5 otevřených úkolů\.$/.test(passed(5)), `handed-over tasks 1 / 3 / 5 → ${passed(5)}`);
  expect(I.plural('cs', 1, 'deletedWord') === 'smazán' && I.plural('cs', 3, 'deletedWord') === 'smazány' && I.plural('cs', 5, 'deletedWord') === 'smazány', 'the participle of a deletion follows the number of tasks (smazán / smazány)');
  expect(keys.every((k) => !/počet:|number:/.test(I.STRINGS[k].cs + I.STRINGS[k].en)), 'no "(počet: N)" / "(number: N)" anywhere');
  // the labels of the kinds (page Notifications + the switches in the settings) cover what now
  // arrives under them and call the unit of work a task — texts only, keys and types unchanged
  const fs = require('fs');
  const label = (lang) => JSON.parse(fs.readFileSync(path.join(__dirname, `../frontend/src/i18n/${lang}/notify.json`), 'utf8')).type;
  const cs = label('cs'); const en = label('en');
  expect(cs.node_assigned === 'Moje úkoly — přiřazení a změny' && cs.event_invited === 'Schůzky — pozvání a změny' && cs.map_shared === 'Sdílení projektu' && cs.node_comment === 'Komentáře u úkolů',
    `cs labels: ${cs.node_assigned} · ${cs.event_invited} · ${cs.map_shared} · ${cs.node_comment}`);
  expect(en.node_assigned === 'My tasks — assigned and changed' && en.event_invited === 'Meetings — invitations and changes' && en.map_shared === 'Project sharing' && en.node_comment === 'Comments on tasks',
    `en labels: ${en.node_assigned} · ${en.event_invited} · ${en.map_shared} · ${en.node_comment}`);
  expect(Object.keys(cs).filter((k) => /^node_/.test(k)).every((k) => !/cíl/i.test(cs[k]) && !/goal/i.test(en[k])), 'no label of a task kind says „cíl“ / "goal"');
  const serverTypes = (fs.readFileSync(path.join(HOOKS, 'helpers.js'), 'utf8').match(/const NOTIFY_TYPES = \[([^\]]*)\]/) || ['', ''])[1].match(/"[a-z_]+"/g) || [];
  expect(serverTypes.length >= 20 && serverTypes.every((x) => typeof cs[x.slice(1, -1)] === 'string'), `every server type still has its label — no key was renamed (${serverTypes.length})`);
}

H.beh(async () => {
  templates();
  const sink = await H.smtpSink();
  const inst = await H.startInstance({ slug: 'notify-human-text', addHostGateway: true, env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0 } });
  const ST = await inst.superuser();
  const APP = 'https://kb.example.test';
  await sink.zapoj(inst, ST, { appURL: APP });
  const T = {}; const ID = {};
  const account = async (k, extra) => { const r = await inst.register(`${k}@e2e.cz`, extra); ID[k] = r.json.id; T[k] = await inst.login(`${k}@e2e.cz`); };
  await account('jana', { full_name: 'Jana Dvořáková' });
  await account('lucie', { full_name: 'Lucie Marková' });
  await account('emily', { full_name: 'Emily Carter', language: 'en' });
  await account('bezjmena', {});
  const bell = async (who) => (await inst.api('GET', '/api/collections/notifications/records?perPage=200&sort=created', { token: T[who] })).json.items || [];
  const node = (id, data) => ({ id, type: 'goalNode', position: { x: 0, y: 100 }, data: Object.assign({ title: id, status: 'todo' }, data) });
  const APEX = { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Cíl', title: 'Cíl', status: 'todo' } };
  const makeMap = async (who, title, nodes) => (await inst.api('POST', '/api/collections/goalmaps/records', { token: T[who], body: {
    title, nodes: [APEX].concat(nodes), edges: nodes.map((n) => ({ id: 'e-' + n.id, source: 'root', target: n.id })) } })).json;
  const raw = (text) => /@|\d{4}-\d{2}-\d{2}/.test(text);

  console.log('== B1 + B2: an assignment names the person, the step and the day ==');
  const P = await makeMap('jana', 'Rekonstrukce bytu', [
    node('k1', { title: 'Zaměření pro kuchyň', owner: 'lucie@e2e.cz', deadline: '2031-12-04' }),
    node('e1', { title: 'Order the tiles', owner: 'emily@e2e.cz', deadline: '2031-12-04' })]);
  let l = await bell('lucie');
  expect(l.length === 1 && l[0].text === 'Jana Dvořáková vám přiřazuje úkol „Zaměření pro kuchyň“ v projektu „Rekonstrukce bytu“, termín 4. 12. 2031',
    `cs: name, step and date (${l[0] && l[0].text})`);
  expect(l[0] && !raw(l[0].text) && l[0].map === P.id && l[0].node_id === 'k1', 'no address, no ISO date; the row is bound to the step');
  let e = await bell('emily');
  expect(e.length === 1 && e[0].text === 'Jana Dvořáková assigned you the task "Order the tiles" in project "Rekonstrukce bytu", due 4 Dec 2031', `en: the reader's language and date shape (${e[0] && e[0].text})`);

  const V = await makeMap('bezjmena', 'Tři kroky', [
    node('a', { title: 'Alfa', owner: 'lucie@e2e.cz' }), node('b', { title: 'Beta', owner: 'lucie@e2e.cz', deadline: '2031-11-20' }), node('c', { title: 'Gama', owner: 'lucie@e2e.cz', deadline: '2031-12-24' }),
    node('d', { title: 'Delta', owner: 'emily@e2e.cz' }), node('f', { title: 'Epsilon', owner: 'emily@e2e.cz' })]);
  l = (await bell('lucie')).filter((n) => n.map === V.id);
  expect(l.length === 1 && l[0].text === 'bezjmena@e2e.cz vám přiřazuje úkoly „Alfa“, „Beta“ a 1 další v projektu „Tři kroky“, nejbližší termín 20. 11. 2031',
    `three steps: the first two by name and "and 1 more"; an account without a name stays an address (${l[0] && l[0].text})`);
  expect(l[0] && l[0].node_id === 'b', 'the click goes to the step with the nearest due date');
  e = (await bell('emily')).filter((n) => n.map === V.id);
  expect(e.length === 1 && e[0].text === 'bezjmena@e2e.cz assigned you the tasks "Delta" and "Epsilon" in project "Tři kroky"', `two steps, no due date, English (${e[0] && e[0].text})`);

  console.log('== B1: the other texts — events, due-date requests ==');
  let r = await inst.api('POST', '/api/kb/events/save', { token: T.jana, body: { title: 'Prezentace návrhu', day: '2031-12-04', time: '14:30', participants: ['lucie@e2e.cz', 'emily@e2e.cz'] } });
  const ev = r.json.event;
  l = (await bell('lucie')).filter((n) => n.type === 'event_invited');
  e = (await bell('emily')).filter((n) => n.type === 'event_invited');
  expect(l.length === 1 && l[0].text === 'Jana Dvořáková vás zve na schůzku „Prezentace návrhu“ 4. 12. 2031 14:30', `cs invitation (${l[0] && l[0].text})`);
  expect(e.length === 1 && e[0].text === 'Jana Dvořáková invited you to the meeting "Prezentace návrhu" on 4 Dec 2031 14:30', `en invitation (${e[0] && e[0].text})`);
  // a name that starts with "Schůzka" / "Meeting" (any letter case) is not called a meeting twice
  for (const [title, cz, en] of [
    ['Schůzka s klientem – Havlíkovi', 'Jana Dvořáková vás zve na „Schůzka s klientem – Havlíkovi“ 5. 12. 2031 09:00', 'Jana Dvořáková invited you to "Schůzka s klientem – Havlíkovi" on 5 Dec 2031 09:00'],
    ['MEETING with Acme', 'Jana Dvořáková vás zve na „MEETING with Acme“ 5. 12. 2031 09:00', 'Jana Dvořáková invited you to "MEETING with Acme" on 5 Dec 2031 09:00'],
    ['Meetingová místnost', 'Jana Dvořáková vás zve na schůzku „Meetingová místnost“ 5. 12. 2031 09:00', 'Jana Dvořáková invited you to the meeting "Meetingová místnost" on 5 Dec 2031 09:00'],
  ]) {
    const made = await inst.api('POST', '/api/kb/events/save', { token: T.jana, body: { title: title, day: '2031-12-05', time: '09:00', participants: ['lucie@e2e.cz', 'emily@e2e.cz'] } });
    const id = made.json.event && made.json.event.id;
    l = (await bell('lucie')).filter((n) => n.event_id === id);
    e = (await bell('emily')).filter((n) => n.event_id === id);
    expect(l.length === 1 && l[0].text === cz, `cs „${title}“ (${l[0] && l[0].text})`);
    expect(e.length === 1 && e[0].text === en, `en "${title}" (${e[0] && e[0].text})`);
  }
  await inst.api('POST', '/api/kb/share', { token: T.jana, body: { action: 'share', mapId: P.id, email: 'lucie@e2e.cz', permission: 'work', quiet: true } });
  r = await inst.api('POST', '/api/kb/deadline-requests', { token: T.lucie, body: { action: 'request', mapId: P.id, nodeId: 'k1', date: '2031-12-15', note: 'dodavatel' } });
  const j = (await bell('jana')).filter((n) => n.type === 'deadline_request');
  expect(r.status === 200 && j.length === 1 && j[0].text === 'Lucie Marková žádá o změnu termínu úkolu „Zaměření pro kuchyň“ na 15. 12. 2031', `a due-date request (${j[0] && j[0].text})`);

  console.log('== B2: "N items past due" leads to where the items are ==');
  const O = await makeMap('jana', 'Po termínu', [node('o1', { title: 'Stará A', owner: 'lucie@e2e.cz', deadline: '2026-11-10' }), node('o2', { title: 'Stará B', owner: 'lucie@e2e.cz', deadline: '2026-11-15' }),
    node('o3', { title: 'Emily one', owner: 'emily@e2e.cz', deadline: '2026-11-12' })]);
  for (const email of ['lucie@e2e.cz', 'emily@e2e.cz']) await inst.api('POST', '/api/kb/share', { token: T.jana, body: { action: 'share', mapId: O.id, email, permission: 'work', quiet: true } }); // the notices count only projects the person sees (S3-08)
  r = await inst.api('POST', '/api/kb/run-deadline-notices', { token: ST });
  l = (await bell('lucie')).filter((n) => n.type === 'deadline');
  e = (await bell('emily')).filter((n) => n.type === 'deadline');
  expect(r.status === 200 && l.length === 1 && l[0].text === 'Máte 2 úkoly po termínu, nejstarší 10. 11. 2026' && (l[0].extra || {}).items === 2, `two items: a readable date and the number for the link (${l[0] && l[0].text}, ${JSON.stringify(l[0] && l[0].extra)})`);
  expect(e.length === 1 && e[0].text === 'You have 1 task past due, the oldest 12 Nov 2026' && (e[0].extra || {}).items === 1 && e[0].map === O.id && e[0].node_id === 'o3', `one item stays bound to that item (${e[0] && e[0].text})`);

  console.log('== B3: the e-mail opens the thing it talks about ==');
  await inst.api('PATCH', `/api/collections/users/records/${ID.lucie}`, { token: T.lucie, body: { notify_email_mode: 'instant', notify_prefs: { node_assigned: { in_app: true, email: true }, event_invited: { in_app: true, email: true } } } });
  const before = sink.maily.length;
  const M = await makeMap('jana', 'S e-mailem', [node('m1', { title: 'Výběr obkladů', owner: 'lucie@e2e.cz', deadline: '2031-12-09' })]);
  await sink.cekejNaMail((m) => sink.maily.indexOf(m) >= before && /lucie@e2e\.cz/.test(m)).catch(() => {});
  let mail = qp(sink.maily.slice(before).find((m) => /lucie@e2e\.cz/.test(m)) || '');
  const target = `${APP}/map/${M.id}?node=m1&amp;open=1`;
  expect(mail.includes(`href="${target}"`), `the button of the assignment e-mail opens the step (${(mail.match(/href="https:\/\/kb\.example\.test[^"]*"/g) || []).join(' ')})`);
  expect(mail.includes('Jana Dvořáková vám přiřazuje úkol „Výběr obkladů“ v projektu „S e-mailem“, termín 9. 12. 2031') && !/2031-12-09/.test(mail), 'the e-mail carries the same human text (name, step, date)');
  // the button says what it opens and the heading carries the task's name (wave 1 review)
  expect(new RegExp(`href="${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>\\s*Otevřít úkol\\s*<`).test(mail) && mail.includes(`Otevřít úkol: ${APP}/map/${M.id}?node=m1&open=1`), `the button is called „Otevřít úkol“ (html and plain text)`);
  expect(/<h1[^>]*>Úkol „Výběr obkladů“<\/h1>/.test(mail), `the heading names the task (${(mail.match(/<h1[^>]*>[^<]*<\/h1>/) || [''])[0].replace(/<[^>]+>/g, '')})`);
  expect(!/Otevřít killBottleneck/.test(mail), 'no „Otevřít killBottleneck“ in an e-mail about one task');
  expect(mail.includes(`${APP}/map/${M.id}?node=m1&open=1`), 'the plain-text part carries the same address');

  const before2 = sink.maily.length;
  r = await inst.api('POST', '/api/kb/events/save', { token: T.jana, body: { title: 'Kontrolní den', day: '2031-12-10', time: '09:00', participants: ['lucie@e2e.cz'] } });
  await sink.cekejNaMail((m) => sink.maily.indexOf(m) >= before2 && /lucie@e2e\.cz/.test(m)).catch(() => {});
  mail = qp(sink.maily.slice(before2).find((m) => /lucie@e2e\.cz/.test(m)) || '');
  expect(mail.includes(`href="${APP}/kalendar?udalost=${r.json.event.id}"`), `the invitation e-mail opens the event (${(mail.match(/href="https:\/\/kb\.example\.test[^"]*"/g) || []).join(' ')})`);
  expect(mail.includes(`Otevřít schůzku: ${APP}/kalendar?udalost=${r.json.event.id}`) && /<h1[^>]*>Schůzka „Kontrolní den“<\/h1>/.test(mail), `the invitation: button „Otevřít schůzku“, heading with the meeting's name (${(mail.match(/<h1[^>]*>[^<]*<\/h1>/) || [''])[0].replace(/<[^>]+>/g, '')})`);

  // the heading does not say "Schůzka „Schůzka …“" either
  const beforeNamed = sink.maily.length;
  r = await inst.api('POST', '/api/kb/events/save', { token: T.jana, body: { title: 'Schůzka s klientem', day: '2031-12-11', time: '09:00', participants: ['lucie@e2e.cz'] } });
  await sink.cekejNaMail((m) => sink.maily.indexOf(m) >= beforeNamed && /lucie@e2e\.cz/.test(m)).catch(() => {});
  mail = qp(sink.maily.slice(beforeNamed).find((m) => /lucie@e2e\.cz/.test(m)) || '');
  expect(/<h1[^>]*>„Schůzka s klientem“<\/h1>/.test(mail) && mail.includes(`Otevřít schůzku: ${APP}/kalendar?udalost=${r.json.event.id}`), `a meeting named „Schůzka …“: the heading is the name alone (${(mail.match(/<h1[^>]*>[^<]*<\/h1>/) || [''])[0].replace(/<[^>]+>/g, '')})`);

  // a comment: the same address shape as the others (&open=1 → the task's window with its thread)
  await inst.api('PATCH', `/api/collections/users/records/${ID.lucie}`, { token: T.lucie, body: { notify_prefs: { node_assigned: { in_app: true, email: true }, event_invited: { in_app: true, email: true }, node_comment: { in_app: true, email: true } } } });
  // the solver sees the project (the editor shares it on assignment) — who does not see it is not told about comments
  await inst.api('POST', '/api/kb/share', { token: T.jana, body: { action: 'share', mapId: M.id, email: 'lucie@e2e.cz', permission: 'work', quiet: true } });
  const before2b = sink.maily.length;
  r = await inst.api('POST', '/api/collections/comments/records', { token: T.jana, body: { goalmap: M.id, node_id: 'm1', text: 'Vezměte i vzorky.' } });
  await sink.cekejNaMail((m) => sink.maily.indexOf(m) >= before2b && /lucie@e2e\.cz/.test(m)).catch(() => {});
  mail = qp(sink.maily.slice(before2b).find((m) => /lucie@e2e\.cz/.test(m)) || '');
  expect(r.status === 200 && mail.includes(`Otevřít úkol: ${APP}/map/${M.id}?node=m1&open=1`) && mail.includes(`href="${target}"`), `the comment e-mail opens the task itself, like the others (${r.status} ${(mail.match(/href="https:\/\/kb\.example\.test[^"]*"/g) || []).join(' ')})`);
  expect(mail.includes('Jana Dvořáková komentuje úkol „Výběr obkladů“ v projektu „S e-mailem“') && /<h1[^>]*>Úkol „Výběr obkladů“<\/h1>/.test(mail), 'the comment e-mail: human text and the task in the heading');
  l = (await bell('lucie')).filter((n) => n.type === 'node_comment');
  expect(l.length === 1 && l[0].map === M.id && l[0].node_id === 'm1', 'the row in the bell is bound to the same task');

  console.log('== B3: the daily digest ==');
  await inst.api('PATCH', `/api/collections/users/records/${ID.emily}`, { token: T.emily, body: { notify_email_mode: 'digest' } });
  const before3 = sink.maily.length;
  r = await inst.api('POST', '/api/kb/run-email-digests', { token: ST });
  await sink.cekejNaMail((m) => sink.maily.indexOf(m) >= before3 && /emily@e2e\.cz/.test(m)).catch(() => {});
  mail = qp(sink.maily.slice(before3).find((m) => /emily@e2e\.cz/.test(m)) || '');
  expect(r.status === 200 && mail.includes('Jana Dvořáková assigned you the task "Order the tiles" in project "Rekonstrukce bytu", due 4 Dec 2031') && !/\d{4}-\d{2}-\d{2}/.test(mail.split('\n\n').slice(1).join('\n\n').replace(/boundary[^\n]*/g, '')),
    'the digest lists the human texts (names, dates in the reader\'s shape)');
  expect(mail.includes(`href="${APP}/map/${P.id}?node=e1&amp;open=1"`) && mail.includes(`href="${APP}/kalendar?udalost=${ev.id}"`), 'every line of the digest links to its own thing');
  expect(mail.includes(`href="${APP}/notifications"`), `the digest's button opens the notifications, not the home page (${(mail.match(/href="https:\/\/kb\.example\.test[^"]*"/g) || []).slice(0, 8).join(' ')})`);
  expect(!mail.includes(`href="${APP}"`) && !mail.includes(`href="${APP}/"`), 'no link in the digest leads just to the home page');
}, { nazev: 'NOTIFY-HUMAN-TEXT' });
