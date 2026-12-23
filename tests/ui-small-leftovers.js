// UI: three small leftovers of the whole-app analysis (round 5).
//   x8-2  Tasks with no project: the big button said "Create your first task" and its window answered "Create a project
//         first." — it now offers the project right away.
//   c9-4  Documents › All said "No documents yet" to a person with two invoices — All now has a row leading to them.
//   c6-1  The PDF report of Organisation stopped every list at ten rows like the screen — it now carries all of them.
//   c12-2 The members page offers the time entries left by a deleted member (nobody could see them).
//   c6-6  Organisation › Processes showed a dash under "Overdue" for a process without repeating steps although the
//         table below listed its steps past due — the column now carries the same count.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ui-small-leftovers.js
'use strict';
const H = require('./_harness');
const { sleep, expect } = H;

const queue = [];
const mockModel = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) return res.end(JSON.stringify({ models: [{ name: 'm-a' }] }));
  JSON.parse(body || '{}');
  const o = queue.shift() || { content: 'Hotovo.' };
  return res.end(JSON.stringify({ message: Object.assign({ role: 'assistant', content: '' }, o), prompt_eval_count: 10, eval_count: 5, done: true }));
};

H.beh(async () => {
  const mock = await H.httpMock(mockModel);
  const inst = await H.startInstance({ slug: 'ui-small-leftovers', addHostGateway: true, env: {
    TZ: 'Europe/Prague', KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0, KB_AI_MAX_PER_HOUR: 600, KB_CHAT_POTVRZENI: null,
  } });
  await inst.register('admin@example.com', { name: 'Petr Novák' });
  const A = await inst.login('admin@example.com');
  const myId = JSON.parse(Buffer.from(A.split('.')[1], 'base64url').toString()).id;

  const { page } = await H.browser();
  await page.evaluateOnNewDocument((tk) => {
    localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} }));
    try { localStorage.setItem('kb-relax-rano:' + JSON.parse(atob(tk.split('.')[1])).id, new Date().toLocaleDateString('en-CA')); } catch { /* test only */ }
  }, A);
  const waitFor = (sel, ms = 10000) => page.waitForSelector(sel, { timeout: ms }).then(() => true).catch(() => false);

  console.log('== x8-2: Tasks with no project offers the project ==');
  await page.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' });
  expect(await waitFor('[data-testid="tasks-empty-create"]'), 'empty Tasks page has its button');
  const label = await page.$eval('[data-testid="tasks-empty-create"]', (b) => b.innerText.trim()).catch(() => '');
  expect(label === 'Založit první projekt', `the button offers a project, not a task (${label})`);
  await page.click('[data-testid="tasks-empty-create"]');
  expect(await waitFor('[role="dialog"]', 8000), 'a window opens');
  const dlg = await page.$eval('[role="dialog"]', (d) => d.innerText.replace(/\s+/g, ' ')).catch(() => '');
  expect(!/Nejdřív si založte projekt/.test(dlg) && !!(await page.$('[role="dialog"] input, [role="dialog"] textarea')), `it is the new-project window with a field, not "create a project first" (${dlg.slice(0, 90)})`);
  await page.keyboard.press('Escape');
  await sleep(500);

  console.log('== data: a process with a step past due, an ordinary project, one invoice ==');
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const proc = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: {
    title: 'Reklamace', kind: 'process',
    nodes: [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Reklamace', title: 'Reklamace', status: 'todo' } },
      { id: 'k1', type: 'goalNode', position: { x: 0, y: 150 }, data: { title: 'Převzít zboží', status: 'todo', deadline: day(-3), owner: 'admin@example.com' } },
      { id: 'k2', type: 'goalNode', position: { x: 250, y: 150 }, data: { title: 'Posoudit vadu', status: 'todo', deadline: day(-1), owner: 'admin@example.com' } },
      { id: 'k3', type: 'goalNode', position: { x: 500, y: 150 }, data: { title: 'Odpovědět zákazníkovi', status: 'todo', deadline: day(5) } }],
    edges: [{ id: 'e1', source: 'root', target: 'k1' }, { id: 'e2', source: 'root', target: 'k2' }, { id: 'e3', source: 'root', target: 'k3' }] } })).json;
  expect(!!proc.id, `process created (${JSON.stringify(proc).slice(0, 120)})`);
  let r = await inst.api('POST', '/api/kb/share', { token: A, body: { mapId: proc.id, action: 'set_team_access', access: 'read' } });
  expect(r.status === 200, `process shared with the team (${r.status})`);
  const calm = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: {
    title: 'Úklid', kind: 'process',
    nodes: [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Úklid', title: 'Úklid', status: 'todo' } },
      { id: 'k1', type: 'goalNode', position: { x: 0, y: 150 }, data: { title: 'Vynést koš', status: 'todo', deadline: day(4) } }],
    edges: [{ id: 'e1', source: 'root', target: 'k1' }] } })).json;
  await inst.api('POST', '/api/kb/share', { token: A, body: { mapId: calm.id, action: 'set_team_access', access: 'read' } });

  console.log('== c6-6: Organisation › Processes ==');
  await page.goto(`${inst.base}/organizace`, { waitUntil: 'networkidle2' });
  expect(await waitFor('[data-testid="organizace-processes"]', 15000), 'Processes section');
  const rows = await page.$$eval('[data-testid="organizace-process"]', (trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.innerText.trim())));
  const rek = rows.find((x) => /Reklamace/.test(x[0])) || [];
  const ukl = rows.find((x) => /Úklid/.test(x[0])) || [];
  expect(rek[1] === '2', `a process without repeating steps shows its 2 steps past due (${JSON.stringify(rek)})`);
  expect(rek[2] === '—' && /jen popis procesu/.test(rek[3] || ''), 'the other columns stay as they were');
  expect(ukl[1] === '—', `a process with nothing past due keeps the dash (${JSON.stringify(ukl)})`);
  const below = await page.$eval('[data-testid="organizace-overdue"]', (e) => e.innerText).catch(() => '');
  expect(/Převzít zboží/.test(below) && /Posoudit vadu/.test(below), 'the same two steps are in the Overdue table below');

  console.log('== c6-1: the PDF of Organisation carries every row, the screen stays at ten ==');
  const many = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: {
    title: 'Stěhování',
    nodes: [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Stěhování', title: 'Stěhování', status: 'todo' } }]
      .concat(Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, type: 'goalNode', position: { x: i * 220, y: 150 }, data: { title: `Krabice ${i + 1}`, status: 'todo', deadline: day(-2 - i), owner: 'admin@example.com' } }))),
    edges: Array.from({ length: 12 }, (_, i) => ({ id: `e${i}`, source: 'root', target: `s${i}` })) } })).json;
  await inst.api('POST', '/api/kb/share', { token: A, body: { mapId: many.id, action: 'set_team_access', access: 'read' } });
  await page.goto(`${inst.base}/organizace`, { waitUntil: 'networkidle2' });
  await waitFor('[data-testid="organizace-overdue"]', 15000);
  const overdueRows = () => page.$$eval('[data-testid="organizace-overdue"] tbody tr', (x) => x.length).catch(() => -1);
  expect((await overdueRows()) === 10, `on the screen the Overdue list stops at ten of fourteen (${await overdueRows()})`);
  await page.evaluate(() => {
    window.__maxRows = 0; window.__pdf = [];
    window.__rowTimer = setInterval(() => { window.__maxRows = Math.max(window.__maxRows, document.querySelectorAll('[data-testid="organizace-overdue"] tbody tr').length); }, 20);
    const note = (el) => { if (el && el.tagName === 'A' && el.download) window.__pdf.push(el.download); };
    const c = HTMLElement.prototype.click; HTMLElement.prototype.click = function () { note(this); return c.call(this); };
    const d = EventTarget.prototype.dispatchEvent; EventTarget.prototype.dispatchEvent = function (ev) { if (ev && ev.type === 'click') note(this); return d.call(this, ev); };
  });
  await page.click('[data-testid="organizace-report"]');
  await waitFor('[data-testid="organizace-report-pdf"]', 5000);
  await page.click('[data-testid="organizace-report-pdf"]');
  await page.waitForFunction(() => (window.__pdf || []).some((f) => String(f).endsWith('.pdf')), { timeout: 30000 }).catch(() => {});
  await sleep(800);
  const pdf = await page.evaluate(() => { clearInterval(window.__rowTimer); return { max: window.__maxRows, files: window.__pdf }; });
  expect(pdf.files.some((f) => String(f).endsWith('.pdf')), `the PDF was saved (${JSON.stringify(pdf.files)})`);
  expect(pdf.max === 14, `while the PDF was made the list had all fourteen rows (${pdf.max})`);
  expect((await overdueRows()) === 10, `afterwards the screen is back at ten (${await overdueRows()})`);

  console.log('== c9-4: Documents › All with an invoice and no document ==');
  await inst.api('POST', '/api/collections/clients/records', { token: A, body: { name: 'Odběratel', address: 'Ulice 5, Brno', owner: myId } });
  r = await inst.api('POST', '/api/kb/invoicing-profile/me', { token: A, body: { name: 'Truhlárna s. r. o.', address: 'Dílenská 1, Praha', ico: '27082440', bank_account: '19-2000145399/0800', country: 'CZ' } });
  expect(r.status === 200, `supplier details saved (${r.status})`);
  queue.push({ tool_calls: [{ function: { name: 'create_invoice', arguments: { client: 'Odběratel', items: [{ description: 'Stůl', quantity: 1, unit: 'ks', unit_price: 12000 }] } } }] });
  r = await inst.api('POST', '/api/kb/chat', { token: A, body: { chat_id: '', message: 'Vystav fakturu za stůl' } });
  queue.length = 0;
  const card = ((r.json.chat || {}).messages || []).flatMap((m) => m.karty || []).filter((k) => k.type === 'akce').pop();
  expect(!!card, `invoice card (${JSON.stringify(r.json).slice(0, 200)})`);
  if (card) await inst.api('POST', '/api/kb/chat/potvrdit', { token: A, body: { chat_id: r.json.chat.id, action_id: card.id, ok: true } });
  const invoices = (await inst.api('GET', '/api/kb/chat/faktury', { token: A })).json.faktury || [];
  expect(invoices.length === 1, `one invoice issued (${invoices.length})`);

  await page.goto(`${inst.base}/map/${proc.id}`, { waitUntil: 'networkidle2' });
  await page.evaluate(() => { localStorage.setItem('kb-chat-open', '1'); });
  await page.reload({ waitUntil: 'networkidle2' });
  expect(await waitFor('[data-testid="chat-panel"]'), 'assistant panel open');
  if (!(await page.$('[data-testid="chat-dokumenty"]'))) await page.click('[data-testid="chat-dokumenty-btn"]');
  expect(await waitFor('[data-testid="chat-dok-seznam"]'), 'documents list');
  // the list starts filtered to the open project → All projects, so that it is the plain "All"
  if (await waitFor('[data-testid="chat-dok-projekt-filtr"]', 4000)) {
    if (await page.$eval('[data-testid="chat-dok-projekt-filtr"]', (el) => el.value)) await page.select('[data-testid="chat-dok-projekt-filtr"]', '');
  }
  expect(await waitFor('[data-testid="chat-dok-faktury-radek"]', 8000), 'All has a row for invoices');
  const row = await page.$eval('[data-testid="chat-dok-faktury-radek"]', (e) => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
  expect(/^Faktury 1$/.test(row), `the row says Invoices and how many (${row})`);
  expect(!(await page.$('[data-testid="chat-dok-prazdno"]')), 'and no "No documents yet"');
  await page.click('[data-testid="chat-dok-faktury-radek"]');
  expect(await waitFor('[data-testid="chat-faktury-seznam"]', 8000), 'a click leads to the invoices');
  const active = await page.$$eval('[data-testid="chat-dok-filtr"]', (bs) => (bs.find((b) => b.getAttribute('aria-selected') === 'true') || { dataset: {} }).dataset.skupina);
  expect(active === 'faktury', `the Invoices filter is the selected one (${active})`);

  console.log('== c12-2: the members page offers the time entries of a deleted member ==');
  await page.evaluate(() => { localStorage.setItem('kb-chat-open', '0'); }); // the assistant with its documents (opened above) would lie over the page
  await page.goto(`${inst.base}/admin/users`, { waitUntil: 'networkidle2' });
  await sleep(1200);
  expect(!(await page.$('[data-testid="chat-dok-seznam"]')), 'the assistant panel is closed for this part');
  expect(!(await page.$('[data-testid="former-time"]')), 'with nobody deleted the line is not there');
  await inst.register('ota@example.com', { full_name: 'Ota Malý' });
  const O = await inst.login('ota@example.com');
  const otaId = JSON.parse(Buffer.from(O.split('.')[1], 'base64url').toString()).id;
  r = await inst.api('POST', '/api/collections/time_entries/records', { token: O, body: { owner: otaId, owner_email: 'ota@example.com', label: 'Balení krabic',
    started: new Date(Date.now() - 3 * 3600000).toISOString(), ended: new Date(Date.now() - 2 * 3600000).toISOString(), duration_min: 60, map: many.id } });
  expect(r.status === 200, `a member has a time entry (${r.status})`);
  r = await inst.api('DELETE', `/api/collections/users/records/${otaId}`, { token: A });
  expect(r.status === 204 || r.status === 200, `the member is deleted (${r.status})`);
  await page.goto(`${inst.base}/admin/users`, { waitUntil: 'networkidle2' });
  expect(await waitFor('[data-testid="former-time"]', 10000), 'the line about former members\' time entries is on the page');
  const line = await page.$eval('[data-testid="former-time"]', (e) => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');
  expect(/Záznamy času po bývalých členech: 1/.test(line) && /Stáhnout \(CSV\)/.test(line), `it says how many and offers the download (${line})`);
  await page.evaluate(() => {
    window.__csv = [];
    const note = (el) => { if (el && el.tagName === 'A' && el.download) window.__csv.push(el.download); };
    const c = HTMLElement.prototype.click; HTMLElement.prototype.click = function () { note(this); return c.call(this); };
    const d = EventTarget.prototype.dispatchEvent; EventTarget.prototype.dispatchEvent = function (ev) { if (ev && ev.type === 'click') note(this); return d.call(this, ev); };
  });
  const hit = await page.evaluate(() => { const b = document.querySelector('[data-testid="former-time-download"]'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { same: !!e && (e === b || b.contains(e)), top: e ? (e.dataset.testid || e.tagName + '.' + String(e.className).slice(0, 60)) : null, disabled: b.disabled }; });
  expect(hit.same, `the download can be clicked, nothing lies over it (${JSON.stringify(hit)})`);
  await page.click('[data-testid="former-time-download"]');
  await page.waitForFunction(() => (window.__csv || []).length > 0, { timeout: 10000 }).catch(() => {});
  const csv = await page.evaluate(() => window.__csv || []);
  const said = await page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast], [role="status"], [role="alert"]')].map((x) => x.innerText).join(' | ').slice(0, 200));
  expect(csv.some((f) => /^time-former-members-.*\.csv$/.test(f)), `the CSV is saved (${JSON.stringify(csv)}; page says: ${said})`);
});
