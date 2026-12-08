// UI e2e: a window opened from the account menu can be used from the keyboard (found by the review of wave 5,
// 8 Dec 2026; the same in v1.12.0).
//
// Windows under the top bar are non-modal (the bar stays clickable), so the library does not trap focus in them.
// A window opened from the account menu starts with the focus on the avatar in the bar; the first Tab went on
// into the page under the window, the library read it as "focus left the window" and closed it. What this suite
// holds, for several windows of the menu:
//   1) Tab after opening lands INSIDE the window and the window stays open;
//   2) many Tabs later it is still open (focus may visit the bar, never the page under the window);
//   3) Shift+Tab from the bar's side lands inside the window too;
//   4) typing reaches a field of the window; Esc closes it;
//   5) the mouse keeps its behaviour: a press on the cover beside the window closes it, a press in the bar does not.
const H = require('./_harness');
const { expect, sleep } = H;

const WINDOWS = [/^(My account|Můj účet)/, /^(Appearance|Vzhled)/, /^(About|O aplikaci)/]; // the suites run the Czech client

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-account-window-keyboard' });
  await inst.register('keys@example.com', { name: 'Keys' });
  const T = await inst.login('keys@example.com');
  const { page, chyby: errors } = await H.browser({ viewport: { width: 1280, height: 900 } });
  await page.evaluateOnNewDocument((tk) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); localStorage.setItem('kb-lang', 'en'); }, T);
  await page.goto(`${inst.base}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-user-menu]', { timeout: 45000 });
  await sleep(1500);

  const state = () => page.evaluate(() => {
    const d = document.querySelector('[role="dialog"]'); const a = document.activeElement;
    return { open: !!d, inside: !!(d && a && d.contains(a)), inBar: !!(a && a.closest && a.closest('[data-app-header-obal], [data-app-header]')), tag: a ? a.tagName : '' };
  });
  const openFromMenu = async (re) => {
    await page.focus('[data-user-menu]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[role="menuitem"]');
    const names = await page.$$eval('[role="menuitem"]', (els) => els.map((e) => e.textContent.trim()));
    const idx = names.findIndex((n) => re.test(n));
    if (idx < 0) return names;
    // by the keyboard alone: arrow down to the item, Enter
    let onItem = false;
    for (let i = 0; i < 40 && !onItem; i++) {
      await sleep(60);
      const cur = await page.evaluate(() => (document.activeElement && document.activeElement.getAttribute('role') === 'menuitem' ? document.activeElement.textContent.trim() : ''));
      if (re.test(cur)) onItem = true; else await page.keyboard.press('ArrowDown');
    }
    if (!onItem) { await page.keyboard.press('Escape'); return ['the arrows never reached the item']; }
    await page.keyboard.press('Enter');
    await page.waitForSelector('[role="dialog"]', { timeout: 8000 });
    await sleep(600);
    return null;
  };

  for (const re of WINDOWS) {
    console.log(`== window ${re} ==`);
    const missing = await openFromMenu(re);
    expect(!missing, `the menu has the item (${missing ? missing.join(' | ') : 'found'})`);
    if (missing) { await page.keyboard.press('Escape'); continue; }

    await page.keyboard.press('Tab'); await sleep(150);
    let s = await state();
    expect(s.open, 'the first Tab leaves the window open');
    expect(s.inside, `the first Tab lands inside the window (${s.tag}${s.inBar ? ', in the bar' : ''})`);

    let everInPage = false;
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab'); await sleep(40);
      s = await state();
      if (!s.open) break;
      if (!s.inside && !s.inBar && s.tag !== 'BODY') everInPage = true;
    }
    expect(s.open, '25 more Tabs later the window is still open');
    expect(!everInPage, 'the focus never went into the page under the window');

    // from the bar backwards: Shift+Tab off the first control of the bar's side must not close it either
    await page.focus('[data-user-menu]');
    for (let i = 0; i < 25; i++) { await page.keyboard.down('Shift'); await page.keyboard.press('Tab'); await page.keyboard.up('Shift'); await sleep(40); if ((await state()).inside || !(await state()).open) break; }
    s = await state();
    expect(s.open && s.inside, `Shift+Tab out of the bar lands inside the window (open ${s.open}, inside ${s.inside})`);

    const field = await page.$('[role="dialog"] input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not([readonly])');
    if (field) {
      await field.focus();
      const before = await page.evaluate((el) => el.value, field);
      await page.keyboard.type('x');
      const after = await page.evaluate((el) => el.value, field);
      expect(after.length === before.length + 1 && (await state()).open, 'typing reaches a field of the window');
    }
    await page.keyboard.press('Escape'); await sleep(400);
    expect(!(await state()).open, 'Esc closes the window');
  }

  console.log('== the mouse keeps its behaviour ==');
  await openFromMenu(WINDOWS[0]);
  await page.mouse.click(640, 20); await sleep(300);
  expect((await state()).open, 'a press in the top bar does not close the window');
  await page.keyboard.press('Escape'); await sleep(200); // a menu the press may have opened
  if (!(await state()).open) await openFromMenu(WINDOWS[0]);
  const cover = await page.evaluate(() => { const c = document.querySelector('[data-dialog-zavoj]'); const d = document.querySelector('[role="dialog"]').getBoundingClientRect(); const r = c.getBoundingClientRect(); return { x: Math.max(8, d.left / 2), y: r.top + (r.height / 2) }; });
  await page.mouse.click(cover.x, cover.y); await sleep(400);
  expect(!(await state()).open, 'a press on the cover beside the window closes it');

  expect(errors.length === 0, `the console is clean (${errors.length}${errors.length ? ': ' + errors[0].slice(0, 140) : ''})`);
}, { nazev: 'UI-ACCOUNT-WINDOW-KEYBOARD' });
