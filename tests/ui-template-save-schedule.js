// UI e2e (headless Chrome): "Save as template" — what the window shows is what is saved
// (code analysis 6, F4-04).
//
//   - "Every month, on the 15th" switched to "Every week" showed Monday but saved day 15; the card of the
//     template said "every Monday" and the server skipped it for ever, so the project never appeared.
//     The window saves the day it shows now, and the server takes an impossible weekday as Monday,
//     so the templates saved that way start working too.
//   - "Overwrite: …" took over the visibility and the schedule of the old template, not its description and
//     category — those were wiped. And its repeating rule stayed when the new content had none, so in the
//     next project it sat on a different step.
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');

const ANNA = 'anna@example.com';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-template-schedule', env: { KB_UVODNI_MAPA: 0, TZ: 'Europe/Prague' } });
  await inst.register(ANNA, { full_name: 'Anna Nová' });
  const { browser, chyby } = await H.browser();
  const A = await E.clovek(browser, inst, ANNA, chyby);
  const page = A.page;

  const plain = await E.zalozMapu(inst, A.token, 'Porada');
  const running = await E.zalozMapu(inst, A.token, 'Provoz');
  const RULE = { name: 'Opakování', enabled: true, trigger: { type: 'node_status_changed', status: 'done' }, conditions: [],
    actions: [{ type: 'set_status', status: 'todo' }, { type: 'set_deadline', advance: 'weekly', days: [1] }] };
  expect((await inst.api('POST', '/api/kb/rules/save', { token: A.token, body: { map: running.id, node_id: 'k1', ...RULE } })).status === 200, 'premise: a step of "Provoz" repeats');

  const templates = async () => (await inst.api('GET', '/api/collections/templates/records?perPage=200&filter=' + encodeURIComponent('owner != ""'), { token: A.token })).json.items;
  const template = async (title) => (await templates()).find((x) => x.title === title) || {};
  const openWindow = async (mapId) => {
    await A.otevriMapu(mapId);
    await A.klikText('Export', 'header');
    await page.waitForSelector('[role="menuitem"]', { visible: true, timeout: 8000 });
    await A.klikText('Uložit jako šablonu');
    await page.waitForSelector('[role="dialog"] #tpl-name', { visible: true, timeout: 8000 });
    await sleep(800); // my templates are read
  };
  // the selects of the window from the top: 0 category, 1 save as, 2 the day (once a schedule is on)
  const selectText = (i) => page.evaluate((n) => ([...document.querySelectorAll('[role="dialog"] button[role="combobox"]')][n] || {}).innerText || '', i);
  // the long list scrolls under the mouse, so: bring the option to the middle, let it settle, click, and check what is in the field
  const choose = async (i, text) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      await (await page.$$('[role="dialog"] button[role="combobox"]'))[i].click();
      await page.waitForSelector('[role="option"]', { visible: true, timeout: 5000 }); await sleep(250);
      const h = await page.evaluateHandle((x) => [...document.querySelectorAll('[role="option"]')].find((o) => o.innerText.trim() === x) || null, text);
      const el = h.asElement();
      if (!el) { await page.keyboard.press('Escape'); return false; }
      await el.evaluate((o) => o.scrollIntoView({ block: 'center' })); await sleep(300);
      await el.click(); await sleep(350);
      if ((await selectText(i)).trim() === text) return true;
    }
    return false;
  };
  const fill = async (sel, text) => { await page.click(sel, { clickCount: 3 }); await page.keyboard.press('Backspace'); if (text) await page.type(sel, text); };
  const description = () => page.$eval('[role="dialog"] #tpl-desc', (e) => e.value);
  const save = async () => {
    if (!(await A.klikText('Uložit šablonu', '[role="dialog"]'))) return false;
    return page.waitForSelector('[role="dialog"] #tpl-name', { hidden: true, timeout: 8000 }).then(() => true).catch(() => false);
  };

  console.log('== "Every month, on the 15th" → "Every week": the day shown is the day saved ==');
  {
    await openWindow(plain.id);
    await fill('#tpl-name', 'Porada týmu');
    expect(await A.klikText('Každý měsíc', '[role="dialog"]') && await choose(2, '15. den'), 'every month, on the 15th');
    expect(await A.klikText('Každý týden', '[role="dialog"]'), 'then every week');
    await sleep(300);
    expect((await selectText(2)) === 'pondělí', `the window shows Monday (${await selectText(2)})`);
    expect(await save(), 'saved');
    const x = await template('Porada týmu');
    expect(x.auto_create === 'weekly' && x.auto_day === 1, `Monday is saved (${x.auto_create}, day ${x.auto_day})`);
  }
  {
    await openWindow(plain.id);
    await fill('#tpl-name', 'Měsíční porada');
    await A.klikText('Každý měsíc', '[role="dialog"]'); await choose(2, '15. den');
    await A.klikText('Každý týden', '[role="dialog"]'); await A.klikText('Každý měsíc', '[role="dialog"]'); await sleep(300);
    const shown = await selectText(2);
    await save();
    const x = await template('Měsíční porada');
    expect(shown === '15. den' && x.auto_create === 'monthly' && x.auto_day === 15, `back to every month: the 15th is shown and saved (${shown}; ${x.auto_create}, day ${x.auto_day})`);
  }

  console.log('== "Overwrite: …" keeps the description and the category of the template ==');
  const old = (await inst.api('POST', '/api/collections/templates/records', { token: A.token, body: {
    title: 'Nástup kolegy', description: 'Co udělat první den', category: 'kvalita', visibility: 'personal', goal: 'Nástup kolegy', node_type: 'mise',
    ai_nodes: [{ id: 'n1', title: 'Nástup kolegy', parentId: null }, { id: 'n2', title: 'Obejít kancelář', parentId: 'n1' }],
    rules: [{ id: 'r1', node_id: 'n2', ...RULE }] } })).json;
  expect(!!old.id && (old.rules || []).length === 1, 'premise: a template with a description, a category and a repeating step');
  const stored = async () => (await inst.api('GET', `/api/collections/templates/records/${old.id}`, { token: A.token })).json;
  {
    await openWindow(plain.id);
    expect(await choose(1, 'Přepsat: Nástup kolegy'), 'Anna chose to overwrite it');
    expect((await description()) === 'Co udělat první den' && (await selectText(0)) === 'Kvalita a procesy', `the window shows its description and category (${JSON.stringify(await description())}, ${await selectText(0)})`);
    expect(await save(), 'saved');
    const x = await stored();
    expect(x.description === 'Co udělat první den' && x.category === 'kvalita', `both stayed (${JSON.stringify(x.description)}, ${x.category})`);
    expect(x.ai_nodes.some((n) => n.title === 'Krok jedna'), 'the content is the one of the open project');
    expect((x.rules || []).length === 0, `the repeating of the old content is gone with it (${(x.rules || []).map((r) => `${r.name} on ${(x.ai_nodes.find((n) => n.id === r.node_id) || {}).title}`).join(', ') || 'no rule'})`);
  }
  {
    await openWindow(running.id);
    await fill('#tpl-desc', 'Moje nové znění');
    await choose(0, 'Finance');
    expect(await choose(1, `Přepsat: ${(await stored()).title}`), 'the description and the category first, then "Overwrite"'); // the name field renamed it
    expect((await description()) === 'Moje nové znění' && (await selectText(0)) === 'Finance', `what Anna typed and chose herself stays (${JSON.stringify(await description())}, ${await selectText(0)})`);
    expect(await save(), 'saved');
    const x = await stored();
    expect(x.description === 'Moje nové znění' && x.category === 'finance', `and is saved (${JSON.stringify(x.description)}, ${x.category})`);
    const r = (x.rules || [])[0] || {};
    expect((x.rules || []).length === 1 && (x.ai_nodes.find((n) => n.id === r.node_id) || {}).title === 'Krok jedna', 'a repeating step of the project goes into the template as before');
  }
  {
    await openWindow(plain.id);
    await choose(1, `Přepsat: ${(await stored()).title}`); await choose(1, 'Novou šablonu');
    expect((await description()) === '' && (await selectText(0)) === 'Firemní procesy', `back to a new template: the texts of the old one are gone (${JSON.stringify(await description())}, ${await selectText(0)})`);
    await page.keyboard.press('Escape'); await sleep(300);
  }

  console.log('== a template saved earlier with an impossible weekday starts working ==');
  {
    const su = await inst.superuser();
    const add = async (title) => (await inst.api('POST', '/api/collections/templates/records', { token: A.token, body: {
      title, node_type: 'mise', visibility: 'personal', ai_nodes: [{ id: 'n1', title, parentId: null }], auto_create: 'weekly', auto_day: 15, auto_last: '' } })).json;
    const ran = await add('Úklid skladu'), fresh = await add('Nová řada');
    // its last project is ten days old and nobody has edited it since → the last Monday was missed
    inst.exec(`sqlite3 /app/pb_data/data.db "UPDATE templates SET auto_last = date('now','-10 days'), updated = strftime('%Y-%m-%d %H:%M:%fZ','now','-10 days') WHERE id = '${ran.id}'"`);
    const monday = new Date().toLocaleDateString('en-US', { timeZone: 'Europe/Prague', weekday: 'short' }) === 'Mon';
    const r = (await inst.api('POST', '/api/kb/run-auto-templates', { token: su, body: {} })).json;
    await sleep(500);
    const titles = (await inst.api('GET', '/api/collections/goalmaps/records?perPage=200&fields=title', { token: A.token })).json.items.map((x) => x.title);
    expect(titles.filter((x) => /^Úklid skladu/.test(x)).length === 1, `the project of the last Monday was created, once (created ${r && r.created}; ${titles.join(', ')})`);
    expect(titles.some((x) => /^Nová řada/.test(x)) === monday, `one that has never run waits for Monday (today ${monday ? 'is' : 'is not'} Monday)`);
    expect(!!fresh.id, 'premise: the second template exists');
  }

  const real = chyby.filter((c) => !/favicon|ResizeObserver/.test(c));
  expect(real.length === 0, `the console is clean (${real.slice(0, 2).join(' | ').slice(0, 200) || 'no errors'})`);
}, { nazev: 'UI-TEMPLATE-SAVE-SCHEDULE' });
