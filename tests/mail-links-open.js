// Every address that e-mails and notifications are made of opens the thing it promises (22 Dec 2026, K-01).
//
// The main button of the morning e-mail ("Open My day") led to /my-day, a page the app never had: people ended on "404".
// The server answers 200 to any address (the app itself draws the not-found page), so nothing noticed. This suite sends
// every kind of e-mail for real, takes ALL addresses out of them, adds the address of every type of notification (the
// click in the bell and the row in the daily digest), and opens each of them in the app as the person who got it.
// An address the suite does not know fails it: whoever adds a link says here what it must show.
//
// The person need not be signed in: an e-mail is often opened weeks after the last visit. A project link used to end on
// "Map not found" and the others on a sign-in form that forgot where the person was going (23 Dec 2026). Now each asks for
// the sign-in and then shows the very thing.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/mail-links-open.js
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./_harness');
const M = require('./_mail');
const { expect, sleep } = H;

const HOOKS = path.join(__dirname, '..', 'server', 'pb_hooks');
global.__hooks = HOOKS;
global.$os = { getenv: () => '' };
const { notifyTargetPath, NOTIFY_TYPES } = require(path.join(HOOKS, 'helpers.js'));
// the client's twin of notifyTargetPath: the click in the bell
const meta = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'src', 'lib', 'notifyMeta.js'), 'utf8');
const notifyTarget = new Function(meta.slice(meta.indexOf('const nodeQuery'), meta.indexOf('\n};\n', meta.indexOf('export const notifyTarget')) + 4)
  .replace(/^export /gm, '') + '\nreturn notifyTarget;')();

const MAIL = { jana: 'jana@example.com', eva: 'eva@example.com', petr: 'petr@example.com' };
const OUTSIDER = 'grafik@example.org';
const LATE = 'Zaměření kuchyně', TASK = 'Zavolat instalatérovi', SOON = 'Objednat dlaždice', PROJECT = 'Rekonstrukce bytu';
const MEETING = 'Schůzka s klientem', FAR = 'Kolaudace', OWN = 'Zubař';
const today = (n = 0) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Europe/Prague' });

H.beh(async () => {
  const model = await H.httpMock((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.startsWith('/api/tags')) return res.end(JSON.stringify({ models: [{ name: 'm-a' }] }));
    return res.end(JSON.stringify({ message: { role: 'assistant', content: 'ODPOVED: dnes začněte zaměřením.' }, response: 'ok', done: true, prompt_eval_count: 9, eval_count: 9 }));
  });
  const sink = await H.smtpSink();
  const inst = await H.startInstance({ slug: 'mail-links', addHostGateway: true, env: {
    TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0, KB_NOTIFY_EMAIL_DEFAULT: 1, KB_NOTIFY_COALESCE_MIN: 0, KB_TEST_CLOCK: 1,
    KB_SUMMARY_PROVIDER: 'ollama', KB_SUMMARY_URL: model.base, KB_SUMMARY_MODEL: 'm-a', KB_SUMMARY_ACTIVE_DAYS: 0,
    KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: model.base, KB_CHAT_MODEL: 'm-a',
  } });
  const { api } = inst;
  const need = (what, r) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`); return r.json; };
  await inst.register(MAIL.jana, { full_name: 'Jana Dvořáková', name: 'Jana' }); // the first account is the administrator
  await inst.register(MAIL.eva, { full_name: 'Eva Marková', name: 'Eva' });
  const J = await inst.login(MAIL.jana), E = await inst.login(MAIL.eva);
  const su = await inst.superuser();
  await sink.zapoj(inst, su);
  const idOf = async (mail) => need('user', await api('GET', `/api/collections/users/records?filter=${encodeURIComponent(`email="${mail}"`)}`, { token: su })).items[0].id;
  const uid = { jana: await idOf(MAIL.jana), eva: await idOf(MAIL.eva) };

  // ---- addresses: who|path → where it was found
  const links = new Map();
  const brief = (address) => address.replace(/(token|invite|t)=[^&]{12,}/, '$1=…');
  const add = (who, address, from) => { const k = who + '|' + address; if (!links.has(k)) links.set(k, new Set()); links.get(k).add(from); };
  const addressesOf = (raw) => { // SMTP doubles a dot at the start of a line
    const text = M.dekoduj(raw.replace(/(\r?\n)\.\./g, '$1.')).replace(/&amp;/g, '&');
    return [...new Set((text.match(/https?:\/\/[^\s<>"']+/g) || []).filter((u) => u === inst.base || u.startsWith(inst.base + '/')))].map((u) => u.slice(inst.base.length) || '/');
  };
  const sentTo = (address, from) => sink.maily.slice(from).filter((m) => new RegExp('^To:.*' + address.replace(/\./g, '\\.'), 'mi').test(m));
  // does `act`, waits for the e-mail to `address` with a link like `must` and keeps every address in it; who = the one who opens it
  const mail = async (name, who, address, must, act) => {
    const from = sink.maily.length;
    await act();
    const raw = await H.waitFor(async () => { await sink.tick(); return sentTo(address, from).find((m) => addressesOf(m).some((a) => must.test(a))); }, { timeout: 12000, popis: name }).catch(() => null);
    if (raw) addressesOf(raw).forEach((a) => add(who, a, name));
    const all = raw ? addressesOf(raw) : [].concat(...sentTo(address, from).map(addressesOf));
    expect(!!raw, `${name}: ${all.map(brief).join('  ') || 'nothing came'}`);
    return raw;
  };
  console.log('== the e-mails of accounts ==');
  await mail('invitation', 'nobody', MAIL.petr, /^\/reset-password\?token=/, async () => need('invite', await api('POST', '/api/kb/invite', { token: J, body: { email: MAIL.petr, role: 'user' } })));
  await api('PATCH', `/api/collections/users/records/${await idOf(MAIL.petr)}`, { token: su, body: { password: H.PW, passwordConfirm: H.PW } });
  const signIn = (address, agent) => fetch(`${inst.base}/api/collections/users/auth-with-password`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': agent }, body: JSON.stringify({ identity: address, password: H.PW }) }).then((r) => r.json());
  const P = (await signIn(MAIL.petr, 'first browser')).token;
  await mail('a colleague joined', 'jana', MAIL.jana, /^\/admin\/users$/, async () => {
    await mail('welcome after the first entry', 'nobody', MAIL.petr, /^\/$/, () => api('POST', '/api/collections/loginlogs/records', { token: P, body: {} }));
  });
  await mail('sign-in from a new place', 'nobody', MAIL.petr, /^\/forgot-password$/, () => signIn(MAIL.petr, 'Mozilla/5.0 (another browser)'));
  await mail('forgotten password', 'nobody', MAIL.eva, /^\/reset-password\?token=/, () => api('POST', '/api/collections/users/request-password-reset', { body: { email: MAIL.eva } }));
  await mail('password reset by the administrator', 'nobody', MAIL.petr, /^\/reset-password\?token=/, async () => need('reset', await api('POST', '/api/kb/reset-user-password', { token: J, body: { email: MAIL.petr } })));

  console.log('== the e-mails of work ==');
  const step = (id, x, data) => ({ id, type: 'goalNode', position: { x, y: 220 }, data: Object.assign({ status: 'todo' }, data) });
  const map = need('project', await api('POST', '/api/collections/goalmaps/records', { token: J, body: { title: PROJECT, nodes: [
    { id: 'root', type: 'apexNode', position: { x: 300, y: 0 }, data: { apexText: 'Byt', title: 'Byt', status: 'todo' } },
    step('hang', 0, { title: 'Montáž linky', owner: MAIL.jana, waitForChildren: true }), step('soon', 600, { title: SOON }), step('call', 900, { title: TASK }),
    { ...step('late', 0, { title: LATE }), position: { x: 0, y: 440 } },
  ], edges: [{ id: 'e1', source: 'root', target: 'hang' }, { id: 'e2', source: 'root', target: 'soon' }, { id: 'e3', source: 'hang', target: 'late' }, { id: 'e4', source: 'root', target: 'call' }] } }));
  await mail('a project was shared', 'eva', MAIL.eva, /^\/map\/\w+$/, async () => need('share', await api('POST', '/api/kb/share', { token: J, body: { action: 'share', mapId: map.id, email: MAIL.eva, permission: 'work' } })));
  await mail('invitation to a project', 'nobody', OUTSIDER, /^\/register\?/, async () => need('share out', await api('POST', '/api/kb/share', { token: J, body: { action: 'share', mapId: map.id, email: OUTSIDER, permission: 'read' } })));
  await mail('two tasks were assigned at once', 'eva', MAIL.eva, /^\/map\/\w+\?node=\w+/, async () => {
    const cur = need('read', await api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: J }));
    const due = { late: today(-2), soon: today(1) };
    need('assign', await api('PATCH', `/api/collections/goalmaps/records/${map.id}`, { token: J, body: { base_updated: cur.updated,
      nodes: cur.nodes.map((n) => (due[n.id] ? { ...n, data: { ...n.data, owner: MAIL.eva, deadline: due[n.id] } } : n)) } }));
  });
  await mail('a comment', 'eva', MAIL.eva, /^\/map\/\w+\?node=late&open=1$/, async () => need('comment', await api('POST', '/api/collections/comments/records', { token: J, body: { goalmap: map.id, node_id: 'late', text: 'Vezměte laser.' } })));
  await mail('a task was assigned', 'eva', MAIL.eva, /^\/map\/\w+\?node=call&open=1$/, async () => need('hand over',
    await api('POST', '/api/kb/node-update', { token: J, body: { mapId: map.id, nodeId: 'call', data: { owner: MAIL.eva, deadline: today() } } })));
  let meeting, far;
  await mail('invited to a meeting', 'eva', MAIL.eva, /^\/kalendar\?udalost=/, async () => {
    meeting = need('event', await api('POST', '/api/kb/events/save', { token: J, body: { title: MEETING, day: today(3), time: '10:00', participants: [MAIL.eva] } })).event;
  });
  await mail('invited to a meeting next year', 'eva', MAIL.eva, /^\/kalendar\?udalost=/, async () => {
    far = need('event', await api('POST', '/api/kb/events/save', { token: J, body: { title: FAR, day: today(600), time: '09:00', participants: [MAIL.eva] } })).event;
  });
  await mail('a reminder', 'eva', MAIL.eva, /^\/kalendar\?udalost=/, async () => {
    need('event', await api('POST', '/api/kb/events/save', { token: E, body: { title: OWN, day: today(1), time: '14:00', remind: true, remind_before_min: 0 } }));
    need('reminders', await api('POST', '/api/kb/run-reminders', { token: su, body: { at: today(1) + ' 14:00' } }));
  });

  console.log('== the regular e-mails ==');
  await api('PATCH', `/api/collections/users/records/${uid.eva}`, { token: E, body: { sumar_email: true } });
  const morning = await mail('morning summary', 'eva', MAIL.eva, /^\/map\/\w+\?node=call&open=1$/, () => api('POST', '/api/kb/run-daily-summaries', { token: su }));
  const button = ((morning ? M.htmlZ(morning) : '').match(/<a href="([^"]+)"[^>]*>\s*Otevřít Můj den/) || [])[1] || '';
  expect(button.startsWith(inst.base), `its main button "Otevřít Můj den" leads to ${button.slice(inst.base.length) || button || 'nowhere'}`);
  expect(!!morning && ['call', 'late'].every((id) => addressesOf(morning).includes(`/map/${map.id}?node=${id}&open=1`)), 'and its rows lead to the tasks');
  await mail('weekly overview', 'eva', MAIL.eva, /^\/$/, () => api('POST', '/api/kb/run-weekly-emails', { token: su,
    body: { now: new Date(Date.now() + 7 * 86400000).toISOString() } })); // eva signed up today: the first overview comes a week later
  need('entry', await api('POST', '/api/collections/loginlogs/records', { token: E, body: {} }));
  await mail('we have not seen you', 'eva', MAIL.eva, /odhlasit/, async () => {
    await api('PATCH', `/api/collections/users/records/${uid.eva}`, { token: su, body: { last_login: new Date(Date.now() - 4 * 86400000).toISOString() } });
    await api('POST', '/api/kb/run-navrat-maily', { token: su });
  });

  console.log('== every type of notification: the bell and the daily digest open the same place ==');
  const onStep = { map: map.id, node_id: 'late' }, onMap = { map: map.id }, onEvent = { event_id: meeting.id };
  const kinds = [ // [recipient, type, what it is about, extra]
    ['eva', 'node_assigned', onStep], ['eva', 'node_assigned', onStep, { kind: 'changed' }], ['eva', 'node_assigned', onStep, { kind: 'done' }],
    ['eva', 'node_assigned', onStep, { kind: 'deleted' }], ['eva', 'node_assigned', onMap, { kind: 'archived' }],
    ['eva', 'node_unassigned', onStep], ['eva', 'node_unblocked', onStep], ['eva', 'node_comment', onStep],
    ['eva', 'map_created', onMap], ['eva', 'map_shared', onMap], ['eva', 'map_shared', onMap, { kind: 'unshared' }],
    ['eva', 'ai_request', onStep], ['eva', 'automation_ready', onStep], ['eva', 'agent_done', onStep], ['eva', 'agent_failed', onStep],
    ['eva', 'deadline', onStep], ['eva', 'deadline', onStep, { items: 3 }], ['eva', 'deadline', {}],
    ['eva', 'deadline_request', onStep], ['eva', 'deadline_request_resolved', onStep],
    ['eva', 'rule_notice', onStep], ['eva', 'rule_notice', onMap], ['eva', 'rule_notice', onStep, { asistent: 'rozbor' }], ['eva', 'rule_broken', onMap],
    ['eva', 'timer_autostop', {}],
    ['eva', 'reminder', onEvent], ['eva', 'reminder', onStep],
    ['eva', 'event_invited', onEvent], ['eva', 'event_invited', { event_id: far.id }], ['eva', 'event_invited', onEvent, { kind: 'moved' }], ['eva', 'event_invited', onEvent, { kind: 'cancelled' }],
    ['eva', 'absence_requested', onEvent], ['eva', 'absence_decided', onEvent],
    ['eva', 'password_reset', {}], ['eva', 'new_version', {}],
    ['jana', 'user_joined', {}], ['jana', 'org_notice', {}], ['jana', 'org_notice', onMap], ['jana', 'org_notice', onMap, { pozvat: OUTSIDER }],
  ];
  const left = NOTIFY_TYPES.filter((type) => !kinds.some((k) => k[1] === type));
  expect(left.length === 0, `the list has every type the server knows (${left.join(', ') || NOTIFY_TYPES.length + ' types'})`);
  for (const who of ['jana', 'eva']) await api('PATCH', `/api/collections/users/records/${uid[who]}`, { token: who === 'eva' ? E : J, body: { notify_email_mode: 'digest' } });
  await api('POST', '/api/kb/run-email-digests', { token: su }); // what came so far; the next digest starts here
  const differ = [], notInMail = [];
  for (const who of ['eva', 'jana']) {
    const mine = kinds.filter((k) => k[0] === who);
    for (let i = 0; i < mine.length; i += 10) { // a digest has ten rows at most
      const expected = [];
      await sleep(1100); // the digest takes what was created since the previous run
      for (const [, type, ref, extra] of mine.slice(i, i + 10)) {
        const bell = notifyTarget({ type, map_id: ref.map || '', node_id: ref.node_id || '', event_id: ref.event_id || '', extra: extra || null });
        const server = notifyTargetPath({ type, mapId: ref.map || '', nodeId: ref.node_id || '', eventId: ref.event_id || '', extra: extra || {} });
        const name = type + (extra ? ' ' + JSON.stringify(extra) : '');
        if (bell !== server) differ.push(`${name}: bell ${bell}, e-mail ${server}`);
        add(who, bell, 'notification ' + name);
        need(name, await api('POST', '/api/collections/notifications/records', { token: su, body: { user: uid[who], type, text: 'Zpráva ' + name, read: false, ...ref, ...(extra ? { extra } : {}) } }));
        if (type !== 'reminder') expected.push([name, server]); // a reminder is sent at once, never in the digest
      }
      const from = sink.maily.length;
      await api('POST', '/api/kb/run-email-digests', { token: su });
      const raw = await H.waitFor(() => sentTo(MAIL[who], from)[0], { timeout: 12000, popis: 'digest' }).catch(() => null);
      const inMail = raw ? addressesOf(raw) : [];
      inMail.forEach((a) => add(who, a, 'daily digest'));
      expected.filter(([, address]) => !inMail.includes(address)).forEach(([name, address]) => notInMail.push(`${name}: ${address}`));
    }
  }
  expect(differ.length === 0, `the click in the bell and the server agree on all ${kinds.length} kinds ${differ.join(' | ')}`);
  expect(notInMail.length === 0, `and the row in the digest leads there too ${notInMail.join(' | ')}`);

  // ---------- each address in the real app ----------
  // what must be on the screen: `page` / `dialog` = texts (also in fields), `step` = the selected step, `sel` = an element
  const SHOWS = [
    [/^\/$/, 'the home page with My day', (m, who) => ({ page: who === 'eva' ? ['Můj den', TASK] : who === 'nobody' ? ['killBottleneck'] : ['Můj den'] })],
    [/^\/tasks(\?task=\w+)?$/, 'the list of tasks', () => ({ page: ['Úkoly', TASK] })],
    [/^\/map\/\w+\?node=(\w+)&open=1$/, 'the window of the step', (m) => ({ dialog: [{ late: LATE, call: TASK }[m[1]] || SOON] })],
    [/^\/map\/\w+\?asistent=\w+&node=late$/, 'the assistant with its answer', () => ({ sel: '[data-testid="chat-panel"]', page: ['ODPOVED: dnes začněte'] })],
    [/^\/map\/\w+\?node=late$/, 'the project with the step selected', () => ({ step: LATE })],
    [/^\/map\/\w+$/, 'the project', () => ({ page: [PROJECT, LATE] })],
    [/^\/kalendar\?udalost=(\w+)$/, 'the detail of the event', (m) => ({ dialog: [m[1] === meeting.id ? MEETING : m[1] === far.id ? FAR : OWN] })],
    [/^\/kalendar$/, 'the calendar', () => ({ page: ['Kalendář'] })],
    [/^\/lite$/, 'what to do today, in the simplified view', () => ({ page: ['Co mám dnes dělat', TASK] })],
    [/^\/notifications$/, 'the notifications', () => ({ page: ['Notifikace', 'Zpráva '] })],
    [/^\/admin\/users$/, 'the people of the organization', () => ({ page: ['Správa organizace', MAIL.petr] })],
    [/^\/admin\/users\?pozvat=/, 'the invitation with the address filled in', () => ({ dialog: [OUTSIDER] })],
    [/^\/login$/, 'the sign-in form', () => ({ page: ['Vítejte zpět'], sel: '#password' })],
    [/^\/register\?email=[^&]+&invite=[^&]+$/, 'the sign-up form with the address filled in', () => ({ page: ['Vytvořte si účet', OUTSIDER] })],
    [/^\/forgot-password$/, 'the form for a new password', () => ({ page: ['Obnovení hesla'], sel: 'input[type="email"]' })],
    [/^\/reset-password\?token=.{20,}$/, 'the form where a password is set', () => ({ page: ['Nastavení hesla'], sel: 'input[type="password"]' })],
    [/^\/api\/kb\/navrat\/odhlasit\?u=\w+&t=\w+$/, 'the confirmation that these e-mails stop', () => ({ page: ['připomínky jsou vypnuté'] })],
  ];
  const look = (page, want) => page.evaluate((w) => {
    const low = (s) => String(s).toLowerCase();
    const has = (el, texts) => { const t = low(el.innerText + '\n' + [...el.querySelectorAll('input,textarea')].map((i) => i.value).join('\n')); return texts.every((x) => t.includes(low(x))); };
    if ([...document.querySelectorAll('h1')].some((h) => h.innerText.trim() === '404')) return '404 page';
    const missing = [];
    if (w.page && !has(document.body, w.page)) missing.push('text ' + w.page.join(' + '));
    if (w.dialog && ![...document.querySelectorAll('[role="dialog"]')].some((d) => has(d, w.dialog))) missing.push('window with ' + w.dialog.join(' + '));
    if (w.step && ![...document.querySelectorAll('.react-flow__node.selected')].some((n) => has(n, [w.step]))) missing.push('selected step ' + w.step);
    if (w.sel && !document.querySelector(w.sel)) missing.push(w.sel);
    return missing.length ? 'missing: ' + missing.join('; ') : '';
  }, want).catch((err) => 'page: ' + String(err.message).slice(0, 80)); // it is just being replaced by another one
  const opens = async (page, address, want) => {
    await page.goto(inst.base + address, { waitUntil: 'domcontentloaded' });
    let wrong = 'not looked at';
    for (const until = Date.now() + 15000; Date.now() < until; await sleep(250)) { wrong = await look(page, want); if (!wrong || wrong === '404 page') break; }
    return wrong;
  };

  const { browser } = await H.browser({ konzole: false });
  const DESKTOP = { width: 1400, height: 900 }, PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true };
  const session = async (token, viewport) => {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport(viewport || DESKTOP);
    if (token) {
      await page.evaluateOnNewDocument((tk, day) => { // signed in; the morning aquarium must not cover the page
        localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} }));
        localStorage.setItem('kb-relax-rano:' + JSON.parse(atob(tk.split('.')[1])).id, day);
      }, token, today());
    }
    return page;
  };
  const pages = { eva: await session(E), jana: await session(J), nobody: await session('') };

  console.log(`== ${links.size} addresses, each opened in the app by the person who got it ==`);
  expect((await opens(pages.eva, '/no-such-page', { page: ['x'] })) === '404 page', 'an address without a page is recognised as such');
  for (const [key, from] of links) {
    const who = key.slice(0, key.indexOf('|')), address = key.slice(key.indexOf('|') + 1);
    const origin = [...from].slice(0, 3).join(', ') + (from.size > 3 ? ` and ${from.size - 3} more` : '');
    if (/^\/api\/files\//.test(address)) { // a picture in the e-mail
      const r = await fetch(inst.base + address);
      expect(r.status === 200 && /^image\//.test(r.headers.get('content-type') || ''), `${address} is a picture (${r.status}) — ${origin}`);
      continue;
    }
    const rule = SHOWS.find((s) => s[0].test(address));
    if (!rule) { const wrong = await opens(pages[who], address, { page: ['killBottleneck'] }); expect(false, `${who}: ${brief(address)} — an address this suite does not know${wrong ? ` (${wrong})` : ''} — ${origin}`); continue; }
    const wrong = await opens(pages[who], address, rule[2](address.match(rule[0]), who));
    expect(!wrong, `${who}: ${brief(address)} → ${rule[1]}${wrong ? ` ❗ ${wrong}` : ''} — ${origin}`);
  }

  console.log('== the button of the morning e-mails that are already in the mailboxes ==');
  let wrong = await opens(pages.eva, '/my-day', { page: ['Můj den', TASK] });
  expect(!wrong && new URL(pages.eva.url()).pathname === '/', `/my-day → the home page with My day (${wrong || new URL(pages.eva.url()).pathname})`);

  console.log('== the same on a phone ==');
  const phone = await session(E, PHONE);
  for (const address of [button.slice(inst.base.length) || '/', '/my-day']) {
    wrong = await opens(phone, address, { page: ['Co mám dnes dělat', TASK] }); // My day of the simplified view
    expect(!wrong && new URL(phone.url()).pathname === '/lite', `${address} → what to do today, in the simplified view (${wrong || new URL(phone.url()).pathname})`);
  }
  wrong = await opens(phone, `/map/${map.id}?node=late&open=1`, { dialog: [LATE] });
  expect(!wrong, `a step from an e-mail opens its window ${wrong}`);

  console.log('== the address of an old task record, in e-mails from before August 2026 ==');
  // the records are gone (a task is a step of a project), the e-mails are still in the mailboxes
  wrong = await opens(pages.eva, '/tasks?task=71lgtds12cqzahe', { page: ['Úkoly', TASK] });
  expect(!wrong && !(await pages.eva.$('[role="dialog"]')), `it opens the list of tasks, no window and no error ${wrong}`);

  console.log('== not signed in: the sign-in first, then the very same thing ==');
  const jwt = (id, exp) => ['{"alg":"HS256","typ":"JWT"}', JSON.stringify({ id, exp, type: 'auth', collectionId: '_pb_users_auth_' }), 'x'].map((s) => Buffer.from(s).toString('base64url')).join('.');
  const seconds = Math.floor(Date.now() / 1000);
  const NOT_SIGNED = { 'never signed in here': () => '', 'the sign-in has expired': (id) => jwt(id, seconds - 3600), 'the server refuses the sign-in': (id) => jwt(id, seconds + 3600) };
  const press = (page, name) => page.evaluate((text) => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === text); if (b) b.click(); return !!b; }, name);
  const FORM = { page: ['Vítejte zpět'], sel: '#password' }, OFFER = { page: ['Pro otevření projektu se přihlaste.'] };
  const waitLook = async (page, want) => { let w = ''; for (const until = Date.now() + 15000; Date.now() < until; await sleep(200)) { w = await look(page, want); if (!w || w === '404 page') break; } return w; };
  const fillIn = async (page, who) => { await page.type('#email', MAIL[who]); await page.type('#password', H.PW); await page.keyboard.press('Enter'); };
  const cases = [
    ['eva', `/map/${map.id}?node=late&open=1`, 'never signed in here'], ['eva', `/map/${map.id}?node=late&open=1`, 'the sign-in has expired', PHONE], ['eva', `/map/${map.id}`, 'the server refuses the sign-in'],
    ['eva', '/tasks?task=71lgtds12cqzahe', 'the sign-in has expired'], ['eva', `/kalendar?udalost=${meeting.id}`, 'never signed in here'], ['eva', '/notifications', 'the server refuses the sign-in'],
    ['jana', `/admin/users?pozvat=${encodeURIComponent(OUTSIDER)}`, 'the sign-in has expired'], ['eva', '/lite', 'never signed in here', PHONE],
  ];
  let signedInByForm = null;
  for (const [who, address, how, viewport] of cases) {
    const page = await session('', viewport), id = uid[who];
    await page.evaluateOnNewDocument((token, person, day) => {
      localStorage.setItem('kb-relax-rano:' + person, day);
      if (token && !sessionStorage.getItem('seeded')) localStorage.setItem('pocketbase_auth', JSON.stringify({ token, record: { id: person } }));
      sessionStorage.setItem('seeded', '1');
    }, NOT_SIGNED[how](id), id, today());
    const isProject = address.startsWith('/map/');
    const asked = await opens(page, address, isProject ? OFFER : FORM);
    if (isProject && viewport && !asked) {
      const size = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === 'Přihlásit se'); const r = b ? b.getBoundingClientRect() : { width: 0, height: 0 }; return [Math.round(r.width), Math.round(r.height)]; });
      expect(size[0] >= 44 && size[1] >= 44, `the button is big enough for a finger (${size.join(' × ')})`);
    }
    const form = isProject && !asked ? ((await press(page, 'Přihlásit se')) ? await waitLook(page, FORM) : 'no sign-in button') : asked;
    if (!form) await fillIn(page, who);
    const shown = form ? 'not reached' : await waitLook(page, SHOWS.find((s) => s[0].test(address))[2](address.match(SHOWS.find((s) => s[0].test(address))[0]), who));
    expect(!asked && !form && !shown, `${how}${viewport ? ', on a phone' : ''}: ${brief(address)} asks for the sign-in, then shows it (${[asked && 'asked: ' + asked, form && 'form: ' + form, shown && 'then: ' + shown].filter(Boolean).join(' | ') || 'yes'})`);
    if (address.startsWith('/tasks')) signedInByForm = page; else await page.browserContext().close();
  }
  // a public map can be read without the sign-in; its own button comes back to it
  need('public link', await api('POST', '/api/kb/share', { token: J, body: { action: 'toggle_public', mapId: map.id, is_public: true } }));
  const visitor = await session('');
  await visitor.evaluateOnNewDocument((person, day) => localStorage.setItem('kb-relax-rano:' + person, day), uid.eva, today());
  wrong = await opens(visitor, `/map/${map.id}`, { page: ['Veřejně sdílená mapa', LATE] });
  if (!wrong) wrong = (await press(visitor, 'Přihlásit se')) ? await waitLook(visitor, FORM) : 'no sign-in button';
  if (!wrong) { await fillIn(visitor, 'eva'); await H.waitFor(() => visitor.evaluate(() => location.pathname !== '/login'), { timeout: 15000 }).catch(() => {}); wrong = await waitLook(visitor, { page: [LATE] }); }
  const back = new URL(visitor.url()).pathname;
  expect(!wrong && back === `/map/${map.id}` && !(await visitor.evaluate(() => document.body.innerText)).includes('Veřejně sdílená mapa'), `a public map: its sign-in button comes back to the same map, now as a member (${wrong || back})`);
  await visitor.browserContext().close();
  // who signs out on purpose goes nowhere: the next person at the same computer starts on the home page
  await signedInByForm.goto(inst.base + '/tasks', { waitUntil: 'networkidle2' });
  await signedInByForm.waitForSelector('[data-user-menu]', { visible: true, timeout: 15000 }).then((b) => b.click());
  await signedInByForm.waitForSelector('[role="menuitem"]', { visible: true, timeout: 8000 });
  await signedInByForm.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].find((m) => /^Odhlásit/.test(m.innerText.trim())).click());
  wrong = await waitLook(signedInByForm, FORM);
  await sleep(1500);
  const after = new URL(signedInByForm.url());
  expect(!wrong && after.pathname === '/login' && !after.search, `signed out on purpose from the list of tasks → the plain sign-in (${wrong || after.pathname + after.search})`);
}, { nazev: 'MAIL LINKS OPEN' });
