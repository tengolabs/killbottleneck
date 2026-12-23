// UI e2e (headless Chrome): a settings form whose stored values could not be read must not offer
// the empty ones to save (code analysis 6, F4-07).
//
// The read failed (a restart of the server, a dropped connection), the form stayed empty without
// a word and its Save was active: one click wiped the supplier details printed on invoices, the AI
// settings of the whole company, its look and its name. Now the form says it and Save is locked
// until the page is loaded again — for every form of that kind:
//   the organisation's supplier details · AI settings · the look of the instance · the name of the
//   organisation · one's own supplier details (My account) · billing details (hosted).
const H = require('./_harness');
const { expect, sleep } = H;

const ANNA = 'anna@example.com';
const SENTENCE = 'Uložené údaje se nepodařilo načíst. Obnovte stránku. Uložit je do té doby zamčené, aby se nepřepsaly prázdnými.';

H.beh(async () => {
  const { chyby, novaStranka } = await H.browser({ viewport: { width: 1280, height: 900 } });
  // the server answers these reads with 503 while `broken`; writes always go through and are counted
  const READS = /\/api\/(kb\/(invoicing-profile(\/me)?|ai-settings|instance-skin|billing)|collections\/org_settings\/records)$/;
  let broken = false, sent = [];
  const openPage = async (inst, token) => {
    const page = await novaStranka();
    await page.evaluateOnNewDocument((t) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: {} })); }, token);
    await page.setBypassServiceWorker(true);
    await page.setRequestInterception(true);
    page.on('request', (q) => {
      const path = q.url().split('?')[0].replace(/\/[a-z0-9]{15}$/, ''); // …/records/<id> of the organisation's name
      if (READS.test(path) && q.method() !== 'GET') sent.push(`${q.method()} ${path.replace(inst.base, '')}`);
      if (broken && q.method() === 'GET' && READS.test(path)) q.respond({ status: 503, contentType: 'application/json', body: '{"message":"the server is starting"}' }).catch(() => {});
      else q.continue().catch(() => {});
    });
    return page;
  };
  const section = (inst, id, sel) => async (page) => {
    await page.goto(`${inst.base}/admin/users?oddil=${id}`, { waitUntil: 'networkidle2' });
    await page.waitForSelector(sel, { visible: true, timeout: 15000 });
  };
  // Save of the form: the only button of the selector, or the first one with the given text
  const button = async (page, form) => (await page.evaluateHandle((sel, text) => [...document.querySelectorAll(sel)].find((b) => !text || b.innerText.trim() === text) || null, form.save, form.saveText || '')).asElement();

  const check = async (page, form) => {
    console.log(`== ${form.name} ==`);
    const before = JSON.stringify(await form.stored());
    broken = true; sent = [];
    await form.open(page); await sleep(600);
    const said = await page.$eval(`[data-testid="${form.message}"]`, (e) => e.innerText.trim()).catch(() => '');
    expect(said === SENTENCE, `the read failed and the form says it (${said || 'nothing'})`);
    if (form.label) expect(await page.$(form.label) === null, 'and does not claim that the details are not filled in');
    const b = await button(page, form);
    expect(!!b && await b.evaluate((x) => x.disabled), 'Save is locked');
    broken = false; // the outage was short: the server is back by the time of the click
    if (b) await b.click();
    await sleep(900);
    expect(sent.length === 0 && JSON.stringify(await form.stored()) === before, `a click on it sends nothing and the stored values stay (${sent.join(', ') || 'nothing sent'})`);

    sent = [];
    await form.open(page); await sleep(600);
    const value = await page.$eval(form.field, (e) => (e.value !== undefined && e.tagName !== 'BUTTON' ? e.value : e.innerText).trim()).catch(() => '');
    expect(value === form.value && !(await page.$(`[data-testid="${form.message}"]`)), `after a reload the stored value is back, without the sentence (${JSON.stringify(value)})`);
    const again = await button(page, form);
    if (again) await again.click();
    await sleep(900);
    expect(sent.length === 1 && JSON.stringify(await form.stored()) === before, `and Save works as before (${sent.join(', ') || 'nothing sent'})`);
  };

  {
    const inst = await H.startInstance({ slug: 'ui-load-failed', env: { KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0 } });
    await inst.register(ANNA, { full_name: 'Anna Nová' });
    const A = await inst.login(ANNA);
    const put = async (path, body) => { const r = await inst.api('POST', path, { token: A, body }); if (r.status !== 200) throw new Error(`${path}: ${r.status} ${JSON.stringify(r.json)}`); };
    const get = (path) => async () => (await inst.api('GET', path, { token: A })).json;
    const SUPPLIER = { name: 'Truhlárna Nová s. r. o.', address: 'Dlouhá 1, Brno', country: 'CZ', ico: '27082440', bank_account: '19-2000145399/0800', email: 'faktury@example.com' };
    await put('/api/kb/invoicing-profile', SUPPLIER);
    await put('/api/kb/invoicing-profile/me', { ...SUPPLIER, name: 'Anna Nová, truhlářka' });
    await put('/api/kb/ai-settings', { provider: 'ollama', url: 'http://ai.example.com:11434', model: 'model-a' });
    await put('/api/kb/instance-skin', { skin: { format: 'kb-skin', version: 1, name: 'Paper', light: { primary: '25 60% 35%' } }, builtin_id: 'sepia' });
    await put('/api/collections/org_settings/records', { name: 'Truhlárna Nová' });
    const page = await openPage(inst, A);

    const org = get('/api/collections/org_settings/records');
    const expandInvoices = async (p) => {
      await section(inst, 'platby', '[data-testid="invoicing-toggle"]')(p);
      if (await p.$eval('[data-testid="invoicing-toggle"]', (b) => b.getAttribute('aria-expanded')) !== 'true') await p.click('[data-testid="invoicing-toggle"]');
      await p.waitForSelector('[data-testid="invoicing-save"]', { visible: true, timeout: 8000 });
    };
    const myAccount = async (p) => {
      await p.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
      await p.waitForSelector('[data-user-menu]', { visible: true, timeout: 15000 });
      await p.click('[data-user-menu]');
      await p.waitForSelector('[role="menuitem"]', { visible: true, timeout: 8000 });
      const item = await p.evaluateHandle(() => [...document.querySelectorAll('[role="menuitem"]')].find((m) => m.innerText.trim() === 'Můj účet'));
      await item.asElement().click();
      await p.waitForSelector('[data-testid="invoicing-me-toggle"]', { visible: true, timeout: 8000 }); await sleep(400);
      await p.click('[data-testid="invoicing-me-toggle"]');
      await p.waitForSelector('[data-testid="invoicing-me-save"]', { visible: true, timeout: 8000 });
    };
    const FORMS = [
      { name: 'supplier details of the organisation', open: expandInvoices, message: 'invoicing-not-loaded', save: '[data-testid="invoicing-save"]', label: '[data-testid="invoicing-stav"]',
        field: '[data-testid="invoicing-name"]', value: SUPPLIER.name, stored: get('/api/kb/invoicing-profile') },
      { name: 'AI settings', open: section(inst, 'ai', '#ai'), message: 'ai-not-loaded', save: '#ai button', saveText: 'Uložit',
        field: '#ai-url', value: 'http://ai.example.com:11434', stored: get('/api/kb/ai-settings') },
      { name: 'the look of the instance', open: section(inst, 'org', '[data-instance-skin-save]'), message: 'instance-skin-not-loaded', save: '[data-instance-skin-save]',
        field: '[data-instance-skin] button[role="combobox"]', value: 'Papír', stored: async () => (await get('/api/kb/instance-skin')()).builtin_id },
      { name: 'the name of the organisation', open: section(inst, 'org', '#org-name'), message: 'org-not-loaded', save: '[data-oddil="org"] button', saveText: 'Uložit',
        field: '#org-name', value: 'Truhlárna Nová', stored: async () => (await org()).items.map((x) => [x.id, x.name]) },
      { name: 'my own supplier details (My account)', open: myAccount, message: 'invoicing-me-not-loaded', save: '[data-testid="invoicing-me-save"]', label: '[data-testid="invoicing-me-stav"]',
        field: '[data-testid="invoicing-me-section"] [data-testid="invoicing-name"]', value: 'Anna Nová, truhlářka', stored: get('/api/kb/invoicing-profile/me') },
    ];
    for (const form of FORMS) await check(page, form);
    await page.close();
    inst.stop(); // one container at a time
  }

  {
    const inst = await H.startInstance({ slug: 'ui-load-failed-h', env: { KB_HOSTED: 1, KB_SETUP_CODE: 'e2e-kod', KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0 } });
    await inst.register(ANNA, { full_name: 'Anna Nová', setup_code: 'e2e-kod' });
    const A = await inst.login(ANNA);
    await inst.api('POST', '/api/kb/billing', { token: A, body: { company: 'Truhlárna Nová', street: 'Dlouhá 1', city: 'Brno', zip: '60200' } });
    const page = await openPage(inst, A);
    await check(page, { name: 'billing details (hosted)', open: section(inst, 'platby', '#billing-company'), message: 'billing-not-loaded', save: '[data-testid="billing-section"] button',
      field: '#billing-company', value: 'Truhlárna Nová', stored: async () => (await inst.api('GET', '/api/kb/billing', { token: A })).json });
  }

  const real = chyby.filter((c) => !/favicon|ResizeObserver|status of 503/.test(c));
  expect(real.length === 0, `the console is clean (${real.slice(0, 2).join(' | ').slice(0, 200) || 'no errors'})`);
}, { nazev: 'UI-SETTINGS-LOAD-FAILED' });
