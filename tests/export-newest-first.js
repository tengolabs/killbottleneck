// "Download all my data" of a large account (code analysis 6, S3-07). The lists went from the oldest row and were cut
// at their limit, so the file lacked the LAST months of tracked time and the coming events, and the app said nothing.
// The person's own project templates and the conversations with the assistant were not in the file at all.
//  1) every list on a fake database (no docker): the newest rows are in, the oldest fall out, the order in the file stays
//  2) a real instance: over 2,000 time entries and events → the newest are there; templates, conversations, the
//     assistant's notes and client names are there; nothing of a colleague and no secret is
//  3) the app says it after the download: My account on a computer and on a phone, the strip of a locked instance;
//     a small account gets no such message
// Run: KB_TEST_IMAGE=<image> node product/tests/export-newest-first.js
const fs = require('fs');
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
global.$os = { getenv: () => '' };
const H = require('./_harness');
const { sleep, expect } = H;

const day = (i, from = Date.UTC(2020, 0, 1)) => new Date(from + i * 86400000).toISOString().slice(0, 10);
const label = (i) => 'row-' + String(i).padStart(5, '0');

// ---------- 1) every list on a fake database ----------
// [collection, where its rows are in the file, the field with the label, limit, the newest row stands first in the file]
const LISTS = [
  ['goalmaps', (x) => x.maps.map((m) => m.map.title), 500, true],
  ['comments', (x) => x.maps[0].comments.map((r) => r.text), 2000, false],
  ['node_files', (x) => x.maps[0].files.map((r) => r.name), 2000, false],
  ['map_shares', (x) => x.maps[0].access.shares.map((r) => r.permission), 2000, false],
  ['map_changes', (x) => x.maps[0].changes.map((r) => r.title), 1000, true],
  ['buffer_nodes', (x) => x.buffer_nodes.map((r) => r.title), 2000, false],
  ['events', (x) => x.events.map((r) => r.title), 2000, false],
  ['node_reminders', (x) => x.node_reminders.map((r) => r.node_id), 2000, false],
  ['ai_documents', (x) => x.documents.map((r) => r.title), 2000, false],
  ['ai_pages', (x) => x.pages.map((r) => r.title), 2000, false],
  ['time_entries', (x) => x.time_entries.map((r) => r.label), 2000, false],
  ['external_contacts', (x) => x.external_contacts.map((r) => r.name), 2000, false],
  ['notifications', (x) => x.notifications.map((r) => r.text), 2000, true],
  ['rule_templates', (x) => x.rule_templates.map((r) => r.name), 2000, false],
  ['templates', (x) => x.templates.map((r) => r.title), 2000, false],
  ['ai_chats', (x) => x.conversations.map((r) => r.title), 500, true],
  ['brain_results', (x) => x.brain_results.map((r) => r.game), 2000, true],
  ['brain_tests', (x) => x.brain_tests.map((r) => r.test), 2000, true],
];
function fakeDatabase(own) {
  const db = {};
  for (const [coll, , limit] of LISTS) {
    db[coll] = Array.from({ length: limit + 3 }, (_, i) => {
      const at = day(i) + ' 08:00:00.000Z';
      const t = label(i);
      return { id: coll + i, title: t, text: t, name: t, label: t, node_id: t, permission: t, game: t, test: t, created: at, updated: at, started: at, day: day(i), time: '09:00',
        owner: 'u1', owner_email: 'jana@e2e.cz', user: 'u1', email: 'jana@e2e.cz', map: 'goalmaps502', goalmap: 'goalmaps502', nodes: [], edges: [], messages: [{ role: 'user', content: 'Dotaz' }] };
    });
  }
  Object.assign(db, own || {});
  const rec = (o) => ({ id: o.id, get: (k) => (k === 'participants' ? [] : o[k]), getBool: (k) => !!o[k] && k !== 'archived', getInt: (k) => Number(o[k]) || 0,
    getString: (k) => (o[k] == null || k === 'calendar' || k === 'status' ? '' : typeof o[k] === 'object' ? JSON.stringify(o[k]) : String(o[k])) });
  return {
    logger: () => ({ warn: () => {}, info: () => {} }),
    findRecordsByFilter: (coll, filter, sort, limit, offset, params) => {
      const keys = String(sort || '').split(',').filter(Boolean).map((k) => [k.replace(/^-/, ''), k[0] === '-' ? -1 : 1]);
      const rows = (db[coll] || []).filter((r) => !(params && params.m) || (r.map || r.goalmap) === params.m)
        .sort((a, b) => { for (const [k, dir] of keys) if (a[k] !== b[k]) return (a[k] < b[k] ? -1 : 1) * dir; return 0; });
      return rows.slice(offset || 0, limit > 0 ? (offset || 0) + limit : undefined).map(rec);
    },
    findRecordsByIds: () => [],
    findFirstRecordByFilter: () => { throw new Error('not found'); },
    findRecordById: () => { throw new Error('not found'); },
  };
}

H.beh(async () => {
  console.log('== 1) every list at its limit keeps the newest rows ==');
  const { buildExport } = require(path.join(global.__hooks, 'helpers.js'));
  const big = buildExport(fakeDatabase(), 'u1', 'jana@e2e.cz', {});
  for (const [coll, read, limit, newestFirst] of LISTS) {
    let rows = null; try { rows = read(big); } catch { rows = null; }
    const wanted = Array.from({ length: limit }, (_, i) => label(i + 3));
    if (newestFirst) wanted.reverse();
    const cut = !!(big.truncated || {})[coll === 'goalmaps' ? 'maps' : coll];
    expect(!!rows && rows.join() === wanted.join() && cut,
      `${coll}: the last ${limit} rows, ${newestFirst ? 'newest' : 'oldest'} first, marked as cut (${rows ? `${rows.length} rows ${[rows[0], rows[rows.length - 1]].sort().join('–')}, marked ${cut}` : 'not in the file'}; there are ${label(0)}–${label(limit + 2)})`);
  }
  // the whole file is put together in memory: long conversations stop at a limit of their text (500 full ones took 650 MB)
  const long = buildExport(fakeDatabase({ ai_chats: Array.from({ length: 8 }, (_, i) => ({ id: 'c' + i, title: label(i), updated: day(i), messages: [{ role: 'user', content: 'x'.repeat(1000000) }, { role: 'tool', content: 'y'.repeat(100000) }] })) }), 'u1', 'jana@e2e.cz', {});
  const kept = (long.conversations || []).map((c) => c.title);
  expect(kept.join() === [7, 6, 5, 4, 3].map(label).join() && long.truncated.ai_chats === true, `conversations of a million characters: the newest five, marked as cut (${kept.join(', ') || 'none'})`);
  // the app names every list the server can cut, in both languages
  for (const lang of ['cs', 'en']) {
    const texts = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'frontend', 'src', 'i18n', lang, 'billing.json'), 'utf8')).account.data.cut || {};
    const missing = Object.keys(big.truncated || {}).filter((k) => !texts[k]);
    expect(!missing.length && !!texts.other, `${lang}: a name for every list that can be cut (${missing.length ? 'missing ' + missing.join(', ') : 'all'})`);
  }

  console.log('== 2) a real instance ==');
  let inst = await H.startInstance({ slug: 'export-newest-first', env: { KB_UVODNI_MAPA: 0 }, volume: true });
  const person = async (email, name) => { const r = await inst.register(email, { name, full_name: name }); return { id: r.json.id, email, token: await inst.login(email) }; };
  const jana = await person('jana@e2e.cz', 'Jana');
  const petr = await person('petr@e2e.cz', 'Petr');
  const ST = await inst.superuser();
  const made = async (coll, token, body) => {
    const r = await inst.api('POST', `/api/collections/${coll}/records`, { token, body });
    if (r.status !== 200) throw new Error(`${coll}: ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
    return r.json;
  };
  const node = (title) => [{ id: 'apex', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', apexText: title, title, status: 'todo' } }];
  const client = await made('clients', jana.token, { name: 'Novák stavby', note: 'POZNAMKA-O-KLIENTOVI', address: 'ADRESA-KLIENTA' });
  await made('clients', jana.token, { name: 'KLIENT-BEZ-PROJEKTU' });
  const map = await made('goalmaps', jana.token, { title: 'Zakázka Novák', nodes: node('Zakázka Novák'), edges: [], client: client.id });
  const secret = await made('goalmaps', petr.token, { title: 'PETRUV-PROJEKT', nodes: node('PETRUV-PROJEKT'), edges: [] });
  // two years of work: more rows than one list takes, the last ones are from this year and the coming one
  const N = 2005;
  const T0 = Date.now() - (N - 1) * 43200000;
  const at = (i) => new Date(T0 + i * 43200000);
  const E0 = Date.now() - 2000 * 86400000;
  const jobs = [];
  for (let i = 0; i < N; i++) {
    jobs.push(() => made('time_entries', jana.token, { map: map.id, client: client.id, label: 'prace ' + label(i), started: at(i).toISOString().replace('T', ' '), ended: new Date(at(i).getTime() + 1800000).toISOString().replace('T', ' ') }));
    jobs.push(() => made('events', ST, { owner: jana.id, title: 'schuzka ' + label(i), day: day(i, E0), time: '09:00' }));
  }
  const t0 = Date.now();
  await Promise.all(Array.from({ length: 8 }, async () => { while (jobs.length) await jobs.shift()(); }));
  console.log(`   ${N} time entries + ${N} events in ${Math.round((Date.now() - t0) / 1000)} s`);

  await made('templates', jana.token, { title: 'Moje nabídka', category: 'work', goal: 'Nabídka', visibility: 'personal', ai_nodes: [{ id: 'n1', title: 'Změřit na místě', parentId: null }] });
  await made('templates', jana.token, { title: 'Firemní zakázka', category: 'work', goal: 'Zakázka', visibility: 'org', number_format: '{nazev} {rok}-{n}', ai_nodes: [{ id: 'n1', title: 'Objednat materiál', parentId: null }] });
  await made('templates', petr.token, { title: 'PETROVA-SOUKROMA-SABLONA', category: 'work', goal: 'x', visibility: 'personal', ai_nodes: [{ id: 'n1', title: 'x' }] });
  await made('templates', petr.token, { title: 'PETROVA-TYMOVA-SABLONA', category: 'work', goal: 'x', visibility: 'org', ai_nodes: [{ id: 'n1', title: 'x' }] });
  await made('ai_chats', ST, { user: jana.id, title: 'Co mám dnes', model: 'm', pending: [{ id: 'c1', name: 'delete_project', args: { map: 'CEKAJICI-AKCE' } }], messages: [
    { role: 'user', content: 'Co mám dnes v zakázce?', ts: '2026-12-01T08:00:00.000Z', kontext: '[KONTEXT-TAHU]', obrazek: { mime: 'image/webp', nahled: 'TkFITEVELU9CUkFaS1U=' } },
    { role: 'assistant', content: '', toolCalls: [{ id: 't1', name: 'get_project', args: { map: 'ARGUMENT-NASTROJE' } }], karty: [] },
    { role: 'tool', name: 'get_project', toolCallId: 't1', content: 'VYSLEDEK-NASTROJE' },
    { role: 'assistant', content: 'Dnes objednejte materiál.', ts: '2026-12-01T08:00:05.000Z', karty: [{ type: 'akce', popis: 'TEXT-KARTY', stav: 'ceka' }] },
  ] });
  await made('ai_chats', ST, { user: petr.id, title: 'PETRUV-ROZHOVOR', messages: [{ role: 'user', content: 'PETROVA-ZPRAVA' }], pending: [] });
  await made('ai_memory', ST, { user: jana.id, map: '', text: 'Jana začíná v sedm.' });
  await made('ai_memory', ST, { user: jana.id, map: map.id, text: 'Zakázka Novák jede bez lešení.' });
  await made('ai_memory', ST, { user: jana.id, map: secret.id, text: 'POZNAMKA-K-CIZIMU-PROJEKTU' });
  await made('ai_memory', ST, { user: petr.id, map: '', text: 'PETROVA-PAMET' });
  await made('ai_pages', ST, { user: jana.id, title: 'Ceník', html: '<p>Ceník</p>', stav: 'hotovo', share_token: 'tajnyodkaznastrankuabcdefghijklm' });
  const key = (await inst.api('POST', '/api/kb/api-keys', { token: jana.token, body: { label: 'muj klic', scope: 'read_write' } })).json.token;
  const ag = await inst.api('POST', '/api/kb/ai-agents/save', { token: jana.token, body: { name: 'Robot', webhook_url: 'https://hook.example.com/WEBHOOK-ROBOTA', secret: 'PODPIS-ROBOTA' } });
  expect(!!key && ag.status === 200, `an API key and an automation with a secret exist (${ag.status})`);

  const download = async (who) => { const r = await inst.api('GET', '/api/kb/export', { token: who.token }); return { status: r.status, x: r.json || {}, cut: r.headers.get('x-kb-export-truncated') }; };
  const J = await download(jana);
  const times = (J.x.time_entries || []).map((t) => t.label), events = (J.x.events || []).map((e) => e.title);
  expect(J.status === 200 && times.length === 2000 && times[1999] === 'prace ' + label(N - 1) && !times.includes('prace ' + label(0)), `tracked time: the last 2,000 entries, this week included (${times[0]} – ${times[times.length - 1]})`);
  expect(events.length === 2000 && events[1999] === 'schuzka ' + label(N - 1) && !events.includes('schuzka ' + label(0)), `events: the coming ones are in the file (${events[0]} – ${events[events.length - 1]})`);
  expect(!!J.x.truncated && J.x.truncated.time_entries === true && J.x.truncated.events === true && String(J.cut).split(',').sort().join() === 'events,time_entries', `the answer names the cut lists for the app (${J.cut})`);
  const tpl = J.x.templates || [];
  expect(tpl.map((s) => `${s.title}/${s.visibility}`).join() === 'Moje nabídka/personal,Firemní zakázka/org' && tpl[1].steps[0].title === 'Objednat materiál' && tpl[1].number_format === '{nazev} {rok}-{n}', `own templates with their steps (${tpl.map((s) => s.title).join(', ') || 'none'})`);
  const chat = (J.x.conversations || [])[0] || { messages: [] };
  expect((J.x.conversations || []).length === 1 && chat.title === 'Co mám dnes' && chat.messages.map((m) => `${m.role}: ${m.text}`).join(' | ') === 'user: Co mám dnes v zakázce? | assistant: Dnes objednejte materiál.' && chat.messages[0].created === '2026-12-01T08:00:00.000Z', `own conversation, the words of both sides (${chat.messages.length} messages)`);
  expect((J.x.assistant_memory || []).map((r) => r.text).sort().join(' | ') === 'Jana začíná v sedm. | Zakázka Novák jede bez lešení.', `what the assistant remembers for this person (${(J.x.assistant_memory || []).length})`);
  expect(JSON.stringify((J.x.clients || []).map((c) => [c.id, c.name])) === JSON.stringify([[client.id, 'Novák stavby']]), `the name behind the client id of the project and of the time (${JSON.stringify(J.x.clients || null)})`);
  expect(J.x.counts.templates === 2 && J.x.counts.conversations === 1 && J.x.errors === null, `counted, no query failed (${JSON.stringify(J.x.errors)})`);
  const file = JSON.stringify(J.x);
  const leaks = ['PETRUV-PROJEKT', 'PETROVA-SOUKROMA-SABLONA', 'PETROVA-TYMOVA-SABLONA', 'PETRUV-ROZHOVOR', 'PETROVA-ZPRAVA', 'PETROVA-PAMET', 'POZNAMKA-K-CIZIMU-PROJEKTU',
    'KLIENT-BEZ-PROJEKTU', 'POZNAMKA-O-KLIENTOVI', 'ADRESA-KLIENTA', 'KONTEXT-TAHU', 'TkFITEVELU9CUkFaS1U', 'ARGUMENT-NASTROJE', 'VYSLEDEK-NASTROJE', 'TEXT-KARTY', 'CEKAJICI-AKCE',
    'tajnyodkaznastranku', 'WEBHOOK-ROBOTA', 'PODPIS-ROBOTA', String(key)].filter((s) => file.includes(s));
  expect(!leaks.length, `nothing of a colleague, no inner records of the assistant, no secret (${leaks.join(', ') || 'none'})`);

  const P = await download(petr);
  expect(P.status === 200 && P.cut === null && P.x.truncated === null, `a small account: nothing is cut and the answer says nothing (${P.cut})`);
  expect((P.x.templates || []).map((s) => s.title).join() === 'PETROVA-SOUKROMA-SABLONA,PETROVA-TYMOVA-SABLONA' && (P.x.conversations || []).map((c) => c.title).join() === 'PETRUV-ROZHOVOR' && !JSON.stringify(P.x).includes('Co mám dnes'), 'the colleague gets their own templates and conversation, nothing of Jana');

  // an upload of the file must still work: it takes projects, ideas, calendars and events and leaves the rest
  const imp = await inst.api('POST', '/api/kb/import-all', { token: petr.token, body: { ...J.x, events: [], time_entries: [] } });
  expect(imp.status === 200 && imp.json.maps_imported === 1, `the file can be uploaded back (${imp.status}, ${imp.json && imp.json.maps_imported} project)`);

  console.log('== 3) the app says it after the download ==');
  const { browser } = await H.browser({ konzole: false });
  const page = async (who, viewport) => {
    const ctx = await browser.createBrowserContext();
    const p = await ctx.newPage();
    await p.setViewport(viewport);
    await p.evaluateOnNewDocument((tk, id, d) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); localStorage.setItem('kb-relax-rano:' + id, d); }, who.token, who.id, new Date().toLocaleDateString('en-CA'));
    await p.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' });
    return p;
  };
  // everything a toast says + whether it fits the screen and can be closed
  const said = (p) => p.evaluate(() => {
    const box = [...document.querySelectorAll('[data-testid="toast-viewport"] > div')].find((d) => d.innerText.trim());
    if (!box) return { text: '', fits: false };
    const r = box.getBoundingClientRect(), x = box.querySelector('button');
    const xr = x ? x.getBoundingClientRect() : { width: 0, right: 0 };
    return { text: box.innerText.replace(/\s+/g, ' ').trim(), fits: r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight && box.scrollWidth <= box.clientWidth && xr.width > 0 && xr.right <= window.innerWidth && document.documentElement.scrollWidth <= window.innerWidth };
  });
  const clickDownload = async (p, selector) => {
    const answer = p.waitForResponse((r) => r.url().includes('/api/kb/export'), { timeout: 60000 });
    await p.click(selector);
    const status = (await answer).status();
    await H.waitFor(async () => (await said(p)).text, { timeout: 6000, popis: 'message' }).catch(() => {});
    return { status, ...(await said(p)) };
  };
  const openAccount = async (p) => {
    await p.waitForSelector('[data-user-menu]', { timeout: 30000 });
    await p.click('[data-user-menu]');
    await p.waitForSelector('[role="menuitem"]', { timeout: 8000 });
    await p.evaluate(() => { const it = [...document.querySelectorAll('[role="menuitem"]')].find((e) => /Můj účet|My account/.test(e.textContent)); if (it) it.click(); });
    await p.waitForSelector('[data-testid="account-export-all"]', { timeout: 8000 });
    await sleep(500);
  };
  const SHOTS = process.env.SHOTS || '';
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const CS = /Soubor není úplný.*nejstarší.*: (?=.*odpracovaný čas)(?=.*události v kalendáři)/i;
  for (const [name, viewport] of [['computer', { width: 1280, height: 800 }], ['phone 390', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['phone 320', { width: 320, height: 640, isMobile: true, hasTouch: true }]]) {
    const p = await page(jana, viewport);
    await openAccount(p);
    await p.$eval('[data-testid="account-export-all"]', (e) => e.scrollIntoView({ block: 'center' }));
    await shot(p, `s3-07-${name.replace(' ', '-')}-okno`);
    const r = await clickDownload(p, '[data-testid="account-export-all"]');
    await shot(p, `s3-07-${name.replace(' ', '-')}`);
    expect(r.status === 200 && CS.test(r.text) && !/time_entries|account\.data/.test(r.text), `${name}: the message names what lacks its oldest records („${r.text}“)`);
    expect(r.fits, `${name}: the message fits the screen and has its cross`);
    await sleep(6000);
    expect(CS.test((await said(p)).text), `${name}: it stays long enough to be read (still there after 6 s)`);
    await p.browserContext().close();
  }
  const small = await page(petr, { width: 1280, height: 800 });
  await openAccount(small);
  const s = await clickDownload(small, '[data-testid="account-export-all"]');
  expect(s.status === 200 && !s.text, `a small account: downloaded without a message („${s.text}“)`);
  const hint = await small.$eval('[data-testid="account-export-all"]', (e) => e.closest('.border-t').innerText);
  expect(/šablony/.test(hint) && /rozhovory s asistentem/.test(hint), 'My account says that the file has the templates and the conversations');
  await small.browserContext().close();

  console.log('== the strip of a locked instance ==');
  inst = await H.startInstance({ slug: 'export-newest-first', env: { KB_UVODNI_MAPA: 0, KB_TRIAL_UNTIL: '2020-01-01' }, volume: true });
  await inst.api('PATCH', `/api/collections/users/records/${jana.id}`, { token: await inst.superuser(), body: { language: 'en' } });
  jana.token = await inst.login(jana.email);
  for (const [name, viewport] of [['computer', { width: 1280, height: 800 }], ['phone 320', { width: 320, height: 640, isMobile: true, hasTouch: true }]]) {
    const p = await page(jana, viewport);
    await p.waitForSelector('[data-testid="trial-export"]', { timeout: 30000 });
    const r = await clickDownload(p, '[data-testid="trial-export"]');
    await shot(p, `s3-07-zamceno-${name.replace(' ', '-')}`);
    expect(r.status === 200 && /not complete.*oldest.*: (?=.*tracked time)(?=.*calendar events)/i.test(r.text) && !/[ěščřžýáíéůúťďň]/i.test(r.text), `locked, ${name}, in English: the same message („${r.text}“)`);
    expect(r.fits, `locked, ${name}: the message fits the screen`);
    await p.browserContext().close();
  }
}, { nazev: 'EXPORT-NEWEST-FIRST' });
