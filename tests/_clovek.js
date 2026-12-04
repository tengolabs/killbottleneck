// Helpers for THE person picker (frontend/src/components/shared/PersonPicker.jsx) — one way for
// every UI suite to open the list, read it, search in it and choose somebody.
//   await C.otevri(page, '[data-testid="smazat-preradit"]');   // or an ElementHandle of the trigger
//   const lide = await C.nabidka(page);          // [{ email, name, me, hint, away, kind, group, selected }]
//   await C.hledej(page, 'lucie');               // types into the search of the open list
//   await C.vyber(page, trigger, 'a@b.cz');      // open + click the person ('' = the "nobody" row)
// The list is a popover: real clicks only (Radix opens on pointer events).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LIST = '[data-person-list]';

async function handle(page, trigger) {
  if (typeof trigger !== 'string') return trigger;
  await page.waitForSelector(trigger, { visible: true, timeout: 10000 });
  return page.$(trigger);
}

async function otevri(page, trigger) {
  const el = await handle(page, trigger);
  if (!el) return false;
  await el.click();
  try { await page.waitForSelector(LIST, { visible: true, timeout: 5000 }); } catch { return false; }
  await sleep(250);
  return true;
}

const zavri = async (page) => {
  if (await page.$(LIST)) { await page.keyboard.press('Escape'); await page.waitForSelector(LIST, { hidden: true, timeout: 3000 }).catch(() => {}); }
};

// the people of the open list, top to bottom (the special rows — "Nobody", "Anyone" — are in `specials`)
const nabidka = (page, root = LIST) => page.evaluate((sel) => {
  const box = document.querySelector(sel);
  if (!box) return null;
  return [...box.querySelectorAll('[data-person-option]')].map((o) => ({
    email: o.getAttribute('data-email') || '',
    name: (o.querySelector('[data-person-name]') || {}).textContent || '',
    me: !!o.querySelector('[data-person-me]'),
    hint: (o.querySelector('[data-person-hint]') || {}).textContent || '',
    away: ((o.querySelector('[data-person-away]') || {}).textContent || '').trim(),
    kind: o.getAttribute('data-person-option'),
    group: (o.closest('[data-person-group]') || { getAttribute: () => '' }).getAttribute('data-person-group') || '',
    selected: o.getAttribute('aria-selected') === 'true' || !!(o.querySelector('input[type="checkbox"]') || {}).checked,
  }));
}, root);

const specialy = (page) => page.evaluate((sel) => [...document.querySelectorAll(`${sel} [data-special]`)].map((o) => (o.textContent || '').trim()), LIST);

async function hledej(page, text, root = LIST) {
  const input = await page.$(`${root} [data-person-search]`);
  if (!input) return false;
  await input.click({ clickCount: 3 });
  await page.keyboard.press('Backspace');
  if (text) await input.type(text);
  await sleep(200);
  return true;
}

// choose in the OPEN list; email '' = the "nobody" row, or pass { special: '<value>' }
async function klikni(page, email) {
  const sel = email && typeof email === 'object' ? `${LIST} [data-special="${email.special}"]`
    : email ? `${LIST} [data-person-option][data-email="${email}"]` : `${LIST} [data-special="none"]`;
  const o = await page.$(sel);
  if (!o) return false;
  await o.click();
  await page.waitForSelector(LIST, { hidden: true, timeout: 3000 }).catch(() => {});
  await sleep(200);
  return true;
}

async function vyber(page, trigger, email) {
  if (!(await otevri(page, trigger))) return false;
  return klikni(page, email);
}

// what the closed picker shows
const hodnota = (page, trigger) => page.$eval(trigger, (el) => ({
  text: ((el.querySelector('[data-person-value]') || el).textContent || '').trim(),
  value: el.getAttribute('data-value') || '',
})).catch(() => null);

module.exports = { LIST, otevri, zavri, nabidka, specialy, hledej, klikni, vyber, hodnota };
