// UI e2e (headless Chrome): a deadline and a recurrence set in ONE opening of the step window
// (code analysis 6, F1-06).
//
// The recurrence switch stands right under the deadline, so people set both at once — and the switch did
// not know the date just picked in the window: it took the deadline stored in the map (none → today).
// A step due on Friday the 15th then came back every Tuesday (or on the 22nd), today's date was written
// to the map as its deadline and the window claimed "Tenhle úkol se mezitím změnil jinde", although
// nobody else had touched it. (ui-opakovani.js always stores the deadline beforehand.)
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');

const ANNA = 'anna@example.com';
const DAYS = ['', 'každé pondělí', 'každé úterý', 'každou středu', 'každý čtvrtek', 'každý pátek', 'každou sobotu', 'každou neděli'];

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-recurrence-drafted', env: { KB_UVODNI_MAPA: 0, TZ: 'Europe/Prague' } });
  await inst.register(ANNA, { name: 'Anna Nová' });
  const { browser, chyby } = await H.browser();
  const A = await E.clovek(browser, inst, ANNA, chyby);
  const page = A.page;

  // a day of the NEXT month whose weekday and number both differ from today's
  const now = new Date();
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const wd = (s) => new Date(`${s}T12:00:00`).getDay() || 7;
  const today = iso(now);
  const pick = (from) => { for (let n = from; n <= 28; n++) { const s = iso(new Date(now.getFullYear(), now.getMonth() + 1, n)); if (wd(s) !== wd(today) && n !== now.getDate()) return s; } return ''; };
  const first = pick(14), second = pick(Number(first.slice(8)) + 1);

  const db = (id) => E.mapaZDb(inst, A.token, id);
  const deadline = async (id) => (E.uzel(await db(id), 'k1').data || {}).deadline || '';
  const rule = async (id) => ((((await inst.api('GET', `/api/kb/rules?map=${id}`, { token: A.token })).json || {}).rules || []).flatMap((r) => r.actions || []).find((a) => a.type === 'set_deadline')) || null;
  const wait = (fn, what, ms = 8000) => E.cekej(fn, ms, what);
  const openStep = async (id) => {
    await A.otevriMapu(id);
    if (!(await A.otevriDialog('k1'))) return false;
    await page.click('[role="dialog"] [data-cat="assignment"]');
    return page.waitForSelector('[role="dialog"] [data-testid="recurrence-switch"]', { timeout: 8000 }).then(() => true).catch(() => false);
  };
  // pick a day in the calendar with the mouse (the calendar opens on the month of the current value)
  const pickDay = async (s) => {
    await page.click('[role="dialog"] #deadline');
    await page.waitForSelector('[role="grid"]', { timeout: 5000 }); await sleep(300);
    const label = () => page.evaluate(() => document.querySelector('[role="grid"]').closest('div').innerText.split('\n')[0].toLowerCase());
    const want = new Date(`${s}T12:00:00`).toLocaleDateString('cs-CZ', { month: 'long' });
    for (let i = 0; i < 3 && !(await label()).includes(want); i++) { await page.click('button[name="next-month"]'); await sleep(250); }
    const h = await page.evaluateHandle((n) => [...document.querySelectorAll('[role="grid"] button')].find((b) => b.innerText.trim() === n && !b.disabled && !/day-outside/.test(b.className)) || null, String(Number(s.slice(8))));
    await h.asElement().click(); await sleep(400);
  };
  const field = () => page.$eval('[role="dialog"] #deadline', (e) => e.innerText.replace(/\s+/g, ' ').trim());
  const shown = (s) => { const [y, m, d] = s.split('-').map(Number); return `${d}. ${m}. ${y}`; };
  const freq = (k) => page.click(`[role="dialog"] [data-testid="recurrence-freq-${k}"]`);
  const note = () => page.evaluate(() => (document.querySelector('[role="dialog"] [data-testid="recurrence-note"]') || {}).innerText || '');
  const warning = () => page.evaluate(() => (document.querySelector('[role="dialog"] [data-testid="node-bg-changes"]') || {}).innerText || '');
  const save = async () => { await wait(async () => (await A.toasty()).length === 0, 'no notice', 12000); return A.klikText('Uložit', '[role="dialog"]'); };
  const closed = () => page.waitForSelector('[role="dialog"]', { hidden: true, timeout: 5000 }).then(() => true).catch(() => false);
  console.log(`(today ${today} = ${DAYS[wd(today)]}, picked ${first} = ${DAYS[wd(first)]}, then ${second})`);

  console.log('== a step without a deadline: pick the day, click "Týdně", save ==');
  {
    const m = await E.zalozMapu(inst, A.token, 'Provoz A');
    expect(await openStep(m.id), 'the step window is open on the assignment');
    await pickDay(first);
    expect((await field()) === shown(first), `the picked day is in the field (${await field()})`);
    await freq('weekly');
    expect(await wait(async () => !!(await rule(m.id)), 'rule'), 'the recurrence is stored');
    await sleep(600);
    const r = await rule(m.id);
    expect(JSON.stringify(r.days) === `[${wd(first)}]`, `the step comes back on the picked weekday (${(r.days || []).map((d) => DAYS[d]).join(', ')})`);
    expect((await note()).startsWith(`Opakuje se ${DAYS[wd(first)]}.`), `and the window says so (${(await note()).slice(0, 60)})`);
    expect((await field()) === shown(first), `the picked day stays in the field (${await field()})`);
    expect((await warning()) === '', `no claim that somebody else changed the task (${(await warning()).replace(/\s+/g, ' ').slice(0, 110) || 'none'})`);
    expect(await save() && await closed(), 'Anna saved the window');
    expect(await wait(async () => (await deadline(m.id)) === first, 'deadline'), `the deadline in the database is the picked day (${await deadline(m.id)})`);
  }

  console.log('== the same, but the window is closed without saving: the recurrence holds, so does the day it starts from ==');
  {
    const m = await E.zalozMapu(inst, A.token, 'Provoz B');
    await openStep(m.id); await pickDay(first); await freq('weekly');
    await wait(async () => !!(await rule(m.id)), 'rule'); await sleep(600);
    expect(await A.klikText('Zrušit', '[role="dialog"]') && await closed(), 'Anna closed the window with "Zrušit"');
    const ok = await wait(async () => (await deadline(m.id)) === first, 'deadline', 5000);
    expect(ok && (await rule(m.id)).days[0] === wd(first), `a repeating step has a deadline, the picked one (${(await deadline(m.id)) || 'none'})`);
  }

  console.log('== a step with a stored deadline: another day is picked and "Měsíčně" clicked ==');
  {
    const m = await E.zalozMapu(inst, A.token, 'Provoz C', { nodes: E.NODES().map((n) => (n.id === 'k1' ? { ...n, data: { ...n.data, deadline: today } } : n)) });
    await openStep(m.id); await pickDay(second); await freq('monthly');
    expect(await wait(async () => !!(await rule(m.id)), 'rule'), 'the recurrence is stored');
    await sleep(600);
    const r = await rule(m.id);
    expect(r.month_day === Number(second.slice(8)), `it comes back on the picked day of the month (${r.month_day})`);
    expect((await note()).startsWith(`Opakuje se každý měsíc ${Number(second.slice(8))}. `), `the sentence ends with one full stop (${(await note()).slice(0, 40)})`);
    expect((await warning()) === '', 'no claim that somebody else changed the task');
    // another day of the month chosen in the switch itself: the deadline follows it, in the field as well
    await page.select('[role="dialog"] [data-testid="recurrence-month-day"]', '28');
    const target = `${second.slice(0, 8)}28`;
    expect(await wait(async () => (await rule(m.id)).month_day === 28, 'month_day'), 'then the 28th is chosen in the switch');
    await sleep(600);
    expect((await field()) === shown(target), `the deadline in the field moved to the 28th of the same month (${await field()})`);
    expect((await warning()) === '', `again without the claim about somebody else (${(await warning()).replace(/\s+/g, ' ').slice(0, 110) || 'none'})`);
    expect(await save() && await closed(), 'Anna saved the window');
    expect(await wait(async () => (await deadline(m.id)) === target, 'deadline'), `the deadline in the database = what the window showed (${await deadline(m.id)})`);
  }

  console.log('== nothing picked: the recurrence starts today, as before ==');
  {
    const m = await E.zalozMapu(inst, A.token, 'Provoz D');
    await openStep(m.id); await freq('weekly');
    expect(await wait(async () => !!(await rule(m.id)), 'rule') && JSON.stringify((await rule(m.id)).days) === `[${wd(today)}]`, 'the weekday of today');
    await sleep(600);
    expect((await field()) === shown(today) && (await warning()) === '', `today is in the field, without a claim (${await field()})`);
    await A.klikText('Zrušit', '[role="dialog"]'); await closed();
    expect(await wait(async () => (await deadline(m.id)) === today, 'deadline', 5000), 'and in the database');
  }

  const real = chyby.filter((c) => !/favicon|ResizeObserver/.test(c));
  expect(real.length === 0, `the console is clean (${real.slice(0, 2).join(' | ').slice(0, 200) || 'no errors'})`);
}, { nazev: 'UI-RECURRENCE-DRAFTED-DEADLINE' });
