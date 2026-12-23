// UI: the Tasks page says the truth about an empty list and exports what is on the screen
// (code analysis 6: F2-01, F2-02, F2-06).
//
//   F2-01  three different states that used to share one sentence ("You have no tasks yet"):
//          the projects are still on their way · the filters leave nothing (with a way out) ·
//          there is really nothing. In the table, the timeline and the board, on 320 and 390 px too.
//   F2-02  the CSV holds the tasks on the screen (it used to be the header line alone) and the
//          Markdown report has the "Overdue" part. The files are downloaded and read: diacritics,
//          a semicolon and quotes in a title, a person by name, never the internal address of an
//          external contact.
//   F2-06  the search looks into the descriptions too — in every view of the page.
//
// The person's path: real clicks and typing; only the slow network is staged (the answer with the
// full projects is held back).
const fs = require('fs');
const os = require('os');
const path = require('path');
const H = require('./_harness');
const { expect, sleep } = H;

const JANA = 'jana@e2e.cz', LUCIE = 'lucie@e2e.cz', NOVY = 'novy@e2e.cz';
const day = (shift) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + shift); return d.toLocaleDateString('en-CA'); };
const WINDOWS = 'Objednat okna; 2 kusy', STRIPE = 'Žlutý "pás" – příště';
const EMPTY = /Zatím nemáte žádné úkoly/, FILTERED = /Žádné úkoly neodpovídají filtru/;

// an independent reader of CSV (separator ;, quotes doubled inside quotes)
const readCsv = (text) => {
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ';') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows;
};

H.beh(async () => {
  // the browser and the server share the day (see ui-chyby4-ukoly.js)
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const inst = await H.startInstance({ slug: 'ui-tasks-filter-export', env: { TZ: tz, KB_UVODNI_MAPA: 0 } });
  await inst.register(JANA, { full_name: 'Jana Dvořáková', name: 'Jana Dvořáková' });
  await inst.register(LUCIE, { full_name: 'Lucie Marková', name: 'Lucie Marková', language: 'en' });
  await inst.register(NOVY, { full_name: 'Nový Člověk', name: 'Nový Člověk' });
  const J = await inst.login(JANA);
  const contact = (await inst.api('POST', '/api/collections/external_contacts/records', { token: J, body: { name: 'Účetní Šárka', private: true } })).json;
  const EXTERNAL = `ext-${contact.id}@kontakt.invalid`;

  const apex = (title) => ({ id: 'root', type: 'apexNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', title, apexText: title, status: 'todo' } });
  const step = (id, title, data = {}) => ({ id, type: 'goalNode', position: { x: 0, y: 260 }, data: { title, status: 'todo', ...data } });
  const project = async (title, nodes, parents = {}) => (await inst.api('POST', '/api/collections/goalmaps/records', { token: J, body: { title,
    nodes: [apex(`Cíl: ${title}`), ...nodes], edges: nodes.filter((n) => n.type !== 'note').map((n) => ({ id: `e-${n.id}`, source: parents[n.id] || 'root', target: n.id })) } })).json;
  const P1 = await project('Hala; etapa 1', [
    step('a1', WINDOWS, { owner: JANA, deadline: day(-3), description: 'Dodavatel **Oknoplast**, smlouva 2026-114' }),
    step('a2', STRIPE, { status: 'in_progress', owner: LUCIE, deadline: day(5) }),
    step('a3', 'Faktura dodavateli', { owner: EXTERNAL, deadline: day(-1) }),
    step('a4', 'Elektřina', { status: 'done', owner: JANA, deadline: day(-10) }),
    step('a5', 'Dřez pod kuchyní', { owner: JANA }),
    { id: 'n1', type: 'note', position: { x: 900, y: 0 }, data: { text: 'poznámka na plátně' } },
  ], { a5: 'a1' });
  const P2 = await project('Archivní věc', [step('b1', 'Starý úkol')]);
  const archived = await inst.api('PATCH', `/api/collections/goalmaps/records/${P2.id}`, { token: J, body: { archived: true } }); // creating it archived is not possible
  await inst.api('POST', '/api/kb/share', { token: J, body: { action: 'share', mapId: P1.id, email: LUCIE, permission: 'work', quiet: true } });
  expect(!!P1.id && archived.json.archived === true && !!contact.id, 'two projects (one archived) and an external contact created');

  const dl = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-tasks-export-'));
  const { page, chyby: errors } = await H.browser();
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, eventsEnabled: true });
  const signIn = async (email) => {
    const auth = (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: H.PW } })).json;
    // a page of the same origin WITHOUT the app: a running app would write the previous account back
    await page.goto(`${inst.base}/api/health`, { waitUntil: 'domcontentloaded' });
    await page.evaluate((a) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('pocketbase_auth', JSON.stringify({ token: a.token, record: a.record })); localStorage.setItem('kb-mode', 'full'); }, auth);
  };
  // what the content of the page shows
  const look = () => page.evaluate(() => {
    const root = document.querySelector('[data-testid="obsah"]');
    const text = root ? root.innerText : '';
    return { text, spinner: !!(root && root.querySelector('.animate-spin')), rows: document.querySelectorAll('tbody tr.group.cursor-pointer').length, cards: document.querySelectorAll('[data-testid="board-card"]').length };
  });
  const settled = (pred, ms = 8000) => H.waitFor(async () => { const v = await look(); return pred(v) ? v : null; }, { timeout: ms, krok: 150 }).catch(() => look());
  const open = async (url, pred = (v) => !v.spinner && v.text) => { await page.goto(`${inst.base}${url}`, { waitUntil: 'networkidle2' }); await sleep(300); return settled(pred); };
  const type = async (q) => { await page.click('input[placeholder="Hledat úkol…"]'); await page.type('input[placeholder="Hledat úkol…"]', q); await sleep(400); };
  const clearButton = async () => (await page.evaluateHandle(() => document.querySelector('[data-testid="tasks-clear-filters"]'))).asElement();
  const clear = async (label) => { const b = await clearButton(); if (!b) { expect(false, `${label}: the page offers to clear the filter`); return false; } await b.click(); await sleep(600); return true; };

  console.log('== F2-01: really nothing ==');
  await signIn(NOVY);
  for (const url of ['/tasks', '/tasks?assignee=me']) {
    const v = await open(url);
    expect(EMPTY.test(v.text) && /Založit první projekt/.test(v.text) && !FILTERED.test(v.text) && !(await clearButton()), `${url}: a new person reads "Zatím nemáte žádné úkoly" and is offered the first project (there is none to put a task in), no filter is blamed`);
  }

  console.log('== F2-01: still loading ==');
  await signIn(JANA);
  await page.setRequestInterception(true);
  let hold = 0, held = 0;
  page.on('request', (rq) => {
    const full = rq.method() === 'GET' && /\/api\/collections\/goalmaps\/records\?/.test(rq.url()) && !/fields=/.test(rq.url());
    if (full && hold) { held++; setTimeout(() => rq.continue().catch(() => {}), hold); return; }
    rq.continue().catch(() => {});
  });
  hold = 3000;
  await page.goto(`${inst.base}/tasks?view=table`, { waitUntil: 'domcontentloaded' });
  const seen = [];
  for (const until = Date.now() + 9000; Date.now() < until;) { const v = await look(); if (v.text) seen.push(v); if (v.rows) break; await sleep(60); }
  hold = 0;
  const before = seen.filter((v) => !v.rows);
  expect(held > 0 && before.length > 10, `the answer with the projects was held back 3 s and the page was read ${before.length}× meanwhile`);
  expect(before.filter((v) => EMPTY.test(v.text)).length === 0, `while the projects load the page never says "Zatím nemáte žádné úkoly" (said ${before.filter((v) => EMPTY.test(v.text)).length}×)`);
  expect(before.slice(-10).every((v) => v.spinner), 'it shows that it is loading');
  expect(seen[seen.length - 1].rows === 6, `then the tasks appear (${seen[seen.length - 1].rows} rows, expected 6: the goal and five tasks)`);

  console.log('== F2-01: the filter leaves nothing ==');
  for (const view of ['table', 'timeline', 'board']) {
    await open(`/tasks?view=${view}`);
    await type('xyz-nic');
    const v = await look();
    if (process.env.KB_SNIMKY) await page.screenshot({ path: path.join(process.env.KB_SNIMKY, `F2-01-filtr-${view}.png`) });
    expect(!EMPTY.test(v.text) && !/Vytvořit první úkol/.test(v.text) && FILTERED.test(v.text), `${view}: a search without a hit says that no task matches, not "you have none"`);
    if (await clear(view)) {
      const after = await look();
      const q = await page.$eval('input[placeholder="Hledat úkol…"]', (e) => e.value);
      expect(q === '' && after.text.includes(WINDOWS), `${view}: one click clears the filter and the tasks are back`);
    }
  }
  let v = await open('/tasks?view=table&status=in_progress&assignee=me');
  expect(FILTERED.test(v.text), 'filters coming in the address (My tasks + In progress) without a hit: the same sentence');
  if (await clear('status + my tasks')) expect((await look()).rows === 6, 'all of them are cleared at once');
  v = await open(`/tasks?view=table&map=${P2.id}`);
  expect(FILTERED.test(v.text) && !EMPTY.test(v.text), 'the list narrowed to an archived project does not say "you have none"');
  if (await clear('archived project')) expect((await look()).rows === 6 && !/map=/.test(page.url()), `clearing returns all projects, also in the address (${page.url().replace(inst.base, '')})`);
  await open(`/tasks?view=table&map=${P1.id}`);
  await type('xyz-nic');
  if (await clear('list of one project')) {
    v = await look();
    const strip = await page.$('[data-testid="tasks-projekt-pruh"]');
    expect(v.rows === 6 && !!strip && new RegExp(`map=${P1.id}`).test(page.url()), 'the list opened from a project stays with the project when the search is cleared');
  }
  for (const width of [320, 390]) {
    await page.setViewport({ width, height: 800, isMobile: true, hasTouch: true });
    await open('/tasks?view=table');
    await type('xyz-nic');
    const m = await page.evaluate(() => { const b = document.querySelector('[data-testid="tasks-clear-filters"]'); const r = b && b.getBoundingClientRect(); return { r: r && { l: r.left, r: r.right, h: r.height }, over: document.documentElement.scrollWidth - window.innerWidth }; });
    expect(!!m.r && m.r.l >= 0 && m.r.r <= width && m.r.h >= 44 && m.over <= 0, `${width} px: the button fits and is at least 44 px high, the page does not scroll sideways (${JSON.stringify(m)})`);
    if (process.env.KB_SNIMKY) await page.screenshot({ path: path.join(process.env.KB_SNIMKY, `F2-01-filtr-${width}.png`) });
  }
  await page.setViewport({ width: 1400, height: 900 });

  console.log('== F2-06: the search looks into descriptions ==');
  for (const [view, there] of [['table', (x) => x.rows > 0], ['board', (x) => x.cards === 1], ['timeline', () => true]]) {
    await open(`/tasks?view=${view}`);
    await type('oknoplast');
    v = await look();
    expect(v.text.includes(WINDOWS) && there(v) && !v.text.includes('Elektřina'), `${view}: "oknoplast" (only in a description) finds the task`);
  }
  await open('/kalendar');
  await type('oknoplast');
  expect((await look()).text.includes(WINDOWS), 'calendar: the same');
  await open('/tasks?view=table');
  await type('**');
  expect(FILTERED.test((await look()).text), 'marks of the text format are not part of the searched text');

  console.log('== F2-02: CSV ==');
  const download = async (item) => {
    const had = new Set(fs.readdirSync(dl));
    const opener = await page.evaluateHandle((titles) => [...document.querySelectorAll('button')].find((b) => titles.includes(b.title)), ['Export úkolů', 'Export tasks']);
    await opener.asElement().click();
    await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 5000 });
    const it = await page.evaluateHandle((t) => [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.innerText.trim().startsWith(t)), item);
    await it.asElement().click();
    const name = await H.waitFor(() => fs.readdirSync(dl).find((f) => !had.has(f) && !f.endsWith('.crdownload')), { timeout: 10000, popis: `file ${item}` });
    await sleep(200);
    const text = fs.readFileSync(path.join(dl, name), 'utf8');
    fs.unlinkSync(path.join(dl, name)); // the next download of the same day has the same name
    return { name, text };
  };
  await open('/tasks?view=table');
  let f = await download('CSV');
  let rows = readCsv(f.text.replace(/^\uFEFF/, ''));
  if (process.env.KB_SNIMKY) fs.writeFileSync(path.join(process.env.KB_SNIMKY, f.name), f.text);
  expect(/^killbottleneck-ukoly-\d{4}-\d{2}-\d{2}\.csv$/.test(f.name) && f.text.charCodeAt(0) === 0xFEFF, `the file is ${f.name} and starts with the mark Excel needs for diacritics`);
  expect(rows[0].join('|') === 'Projekt|Úkol|Nadřazený úkol|Stav|Přiřazeno|Termín|Zadal', `the header (${rows[0].join('|')})`);
  expect(rows.length === 7, `one line for each of the 6 rows on the screen (${rows.length - 1})`);
  const line = (title) => rows.find((r) => r[1] === title) || [];
  expect(line(WINDOWS).join('|') === ['Hala; etapa 1', WINDOWS, 'Cíl: Hala; etapa 1', 'Založeno', 'Jana Dvořáková', day(-3), 'Jana Dvořáková'].join('|'), `a semicolon in the names stays inside its cell (${line(WINDOWS).join('|')})`);
  expect(line(STRIPE).slice(3, 6).join('|') === `Probíhá|Lucie Marková|${day(5)}`, `quotes and diacritics in a title survive (${line(STRIPE).join('|')})`);
  expect(line('Dřez pod kuchyní')[2] === WINDOWS && line('Dřez pod kuchyní')[5] === '', `a subtask names its parent; no deadline = an empty cell (${line('Dřez pod kuchyní').join('|')})`);
  expect(line('Faktura dodavateli')[4] === 'Účetní Šárka' && !/kontakt\.invalid/.test(f.text), `an external contact by name (${line('Faktura dodavateli')[4]}), never the internal address`);
  expect(!/poznámka na plátně|Starý úkol/.test(f.text), 'a note on the canvas and an archived project are not on the screen, so not in the file');
  await open('/tasks?view=table&assignee=me');
  f = await download('CSV');
  rows = readCsv(f.text.replace(/^\uFEFF/, ''));
  expect(rows.slice(1).map((r) => r[1]).sort().join('|') === ['Dřez pod kuchyní', 'Elektřina', WINDOWS].sort().join('|'), `under My tasks only my tasks are exported (${rows.slice(1).map((r) => r[1]).join('|')})`);

  console.log('== F2-02: the report has the overdue part ==');
  await open('/tasks?view=table');
  f = await download('Markdown');
  if (process.env.KB_SNIMKY) fs.writeFileSync(path.join(process.env.KB_SNIMKY, f.name), f.text);
  const overdue = (f.text.split(/^## /m).find((s) => s.startsWith('⚠️ Po termínu')) || '').trim().split('\n');
  expect(overdue[0] === '⚠️ Po termínu (2)', `the heading counts the overdue tasks (${overdue[0] || 'missing'})`);
  expect(overdue.length === 3 && overdue.some((x) => x.includes(WINDOWS) && x.includes(day(-3))) && overdue.some((x) => x.includes('Faktura dodavateli') && x.includes('Účetní Šárka')), `both overdue tasks are listed, the finished one is not (${overdue.slice(1).join(' / ')})`);
  expect(!/kontakt\.invalid/.test(f.text), 'the report does not show the internal address of the external contact either');

  console.log('== English ==');
  await signIn(LUCIE);
  await page.goto(`${inst.base}/tasks?view=table`, { waitUntil: 'networkidle2' });
  await settled((x) => x.rows > 0);
  f = await download('CSV');
  rows = readCsv(f.text.replace(/^\uFEFF/, ''));
  expect(/^killbottleneck-tasks-/.test(f.name) && rows[0].join('|') === 'Project|Task|Parent task|Status|Assignee|Deadline|Created by' && rows.length === 7, `English header and all rows (${rows[0].join('|')}, ${rows.length - 1})`);
  await page.type('input[placeholder="Search tasks…"]', 'xyz-none');
  await sleep(500);
  v = await look();
  expect(/No tasks match the filter/.test(v.text) && !/You have no tasks yet/.test(v.text) && /Clear the filter/.test(v.text), 'the filtered state in English');

  fs.rmSync(dl, { recursive: true, force: true });
  const real = errors.filter((e) => !/ERR_NETWORK_CHANGED/.test(e));
  expect(real.length === 0, `no console errors (${real.slice(0, 3).join(' | ')})`);
}, { nazev: 'UI-TASKS-FILTER-EXPORT' });
