// UI: the bell opens with ONE click after a notification opened the event window and the window was closed
// (analysis 5, c8-13: the menu stayed open under the window, so the next click only closed it).
const H = require('./_harness');
const { sleep, expect } = H;
H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-bell-one-click', env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0 } });
  await inst.register('jana@e2e.cz', { full_name: 'Jana Dvořáková' });
  await inst.register('lucie@e2e.cz', { full_name: 'Lucie Marková' });
  const J = await inst.login('jana@e2e.cz');
  const d = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  for (const t of ['Porada A', 'Porada B', 'Porada C']) {
    const r = await inst.api('POST', '/api/kb/events/save', { token: J, body: { title: t, day: d, time: '10:00', participants: ['lucie@e2e.cz'] } });
    expect(r.status === 200, `invitation „${t}“ saved`);
  }
  const { page } = await H.browser();
  await page.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#email'); await page.type('#email', 'lucie@e2e.cz'); await page.type('#password', H.PW);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
  await sleep(1500);
  const bell = async () => (await page.evaluateHandle(() => [...document.querySelectorAll('button')].find((x) => x.querySelector('svg.lucide-bell')))).asElement();
  const menuOpen = () => page.evaluate(() => !!document.querySelector('[data-testid^="bell-item-"]'));
  for (const [i, how] of [[0, 'Escape'], [1, 'x'], [2, 'Escape']]) {
    await (await bell()).click();
    await sleep(800);
    const first = await menuOpen();
    const item = await page.evaluateHandle((n) => [...document.querySelectorAll('[data-testid^="bell-item-"]')].filter((x) => /zve na/.test(x.innerText))[n], i);
    if (!item.asElement()) { expect(false, `round ${i + 1}: invitation row in the bell`); continue; }
    await item.asElement().click();
    await page.waitForSelector('[role="dialog"]', { timeout: 10000 }).catch(() => {});
    await sleep(1200);
    const dialog = await page.evaluate(() => { const x = document.querySelector('[role="dialog"]'); return x ? x.innerText.replace(/\s+/g, ' ').slice(0, 60) : null; });
    if (how === 'Escape') await page.keyboard.press('Escape');
    else await page.evaluate(() => { const x = document.querySelector('[role="dialog"]'); const b = x && [...x.querySelectorAll('button')].find((q) => q.querySelector('svg.lucide-x')); if (b) b.click(); });
    await sleep(1200);
    const closed = await page.evaluate(() => !document.querySelector('[role="dialog"]'));
    // the real mouse: one click on the bell
    const b = await bell(); const box = await b.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await sleep(900);
    const afterOne = await menuOpen();
    expect(first && !!dialog && closed, `round ${i + 1}: the notification opened the event window and it closed by ${how} (${dialog})`);
    expect(afterOne, `round ${i + 1}: the bell opens with one click after that`);
    await page.keyboard.press('Escape'); await sleep(500);
  }
}, { nazev: 'UI-BELL-ONE-CLICK' });
