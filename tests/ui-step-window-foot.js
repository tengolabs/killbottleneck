// UI e2e: the foot of the step window opened from Tasks — nothing sticks out, nothing covers Save.
//
// The window "Edit step" opened from the Tasks table is narrow (448 px) and its foot carries five
// buttons: they stuck out of the window by 51 px to the left. And the toast "Request sent" after a
// proposal of another deadline lay over Save and Cancel for its whole life (54–92 % of the button,
// by the size of the browser window) — a click on Save landed on the toast.
//   1) at five browser sizes no button of the window sticks out of it;
//   2) after "Send request" the window shows the proposal itself and no button is covered.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ui-step-window-foot.js
const H = require('./_harness');
const { expect, sleep } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-step-foot', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register('boss@foot.cz', { name: 'Boss' });
  await inst.register('solver@foot.cz', { name: 'Solver' });
  const A = await inst.login('boss@foot.cz');
  const B = await inst.login('solver@foot.cz');
  const d = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  const base = { status: 'todo', description: '', collapsed: false, color: '', nodeType: 'normal', goalType: '', apexText: '', deadline: '', owner: '' };
  const nodes = [{ id: 'R', type: 'apexNode', position: { x: 0, y: 0 }, data: { ...base, nodeType: 'apex', apexText: 'Project', title: 'Project' } }];
  const edges = [];
  for (let i = 0; i < 5; i++) { nodes.push({ id: `s${i}`, type: 'goalNode', position: { x: i * 240, y: 200 }, data: { ...base, title: `Step number ${i}`, owner: 'solver@foot.cz', deadline: d, assignedBy: 'boss@foot.cz' } }); edges.push({ id: `e${i}`, source: 'R', target: `s${i}` }); }
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: { title: 'Project', nodes, edges } })).json;
  const sh = await inst.api('POST', '/api/kb/share', { token: A, body: { action: 'share', mapId: map.id, email: 'solver@foot.cz', permission: 'edit', quiet: true } });
  expect(sh.status === 200, `the project is shared with edit rights (${sh.status})`);

  const { page } = await H.browser({ viewport: { width: 1400, height: 900 } });
  await page.evaluateOnNewDocument((tk) => {
    localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} }));
    localStorage.setItem('kb-lang', 'en'); localStorage.setItem('kb-mode', 'full');
    localStorage.setItem('kb-tasks-view', 'table'); localStorage.setItem('kb-collapsed-projects', '[]');
  }, B);
  const TABLE = '[data-testid="obsah"] table tbody';
  let i = 0;
  for (const [w, h] of [[1400, 900], [1100, 700], [900, 640], [800, 600], [700, 560]]) {
    console.log(`== browser window ${w}×${h} ==`);
    await page.setViewport({ width: w, height: h });
    await page.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' });
    await page.waitForFunction((sel) => document.querySelectorAll(`${sel} > tr`).length >= 5, { timeout: 30000 }, TABLE);
    await page.evaluate((sel, tt) => { const tr = [...document.querySelectorAll(`${sel} > tr`)].find((r) => (r.textContent || '').includes(tt)); tr.querySelector('button svg.lucide-pencil').closest('button').click(); }, TABLE, `Step number ${i++}`);
    await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
    await sleep(600);
    const out = await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"]').getBoundingClientRect();
      // the foot only: the body of the window scrolls, its buttons are cut by the window, not sticking out
      return [...document.querySelectorAll('[role="dialog"] .kb-window-foot button')].map((x) => { const r = x.getBoundingClientRect(); return { t: (x.textContent || x.title || '').trim().slice(0, 24), out: Math.round(Math.max(r.right - dlg.right, dlg.left - r.left, r.bottom - dlg.bottom, dlg.top - r.top, 0)) }; });
    });
    expect(out.length >= 4, `the foot has its buttons (${out.length})`);
    const sticking = out.filter((x) => x.out > 0);
    expect(sticking.length === 0, `no button of the foot sticks out of the window (${sticking.map((x) => `${x.t} ${x.out}px`).join(', ') || 'none'})`);

    // by the icon, not by the text: the account's language decides the texts
    let b = (await page.evaluateHandle(() => { const i = document.querySelector('[role="dialog"] button svg.lucide-calendar-clock'); return i ? i.closest('button') : null; })).asElement();
    if (!b) throw new Error('no button to propose another deadline: ' + (await page.evaluate(() => document.querySelector('[role="dialog"]').innerText)).replace(/\s+/g, ' ').slice(0, 300));
    await b.evaluate((x) => { x.scrollIntoView({ block: 'center' }); x.click(); });
    await sleep(400);
    await page.evaluate(() => { const f = document.querySelector('#dl-request-date'); f.scrollIntoView({ block: 'center' }); f.click(); });
    await sleep(500);
    await page.evaluate(() => { const days = [...document.querySelectorAll('button[name="day"]')].filter((x) => !x.disabled && !x.classList.contains('day-outside')); days[Math.min(days.length - 1, 20)].click(); });
    await sleep(500);
    const sendBtn = await page.evaluateHandle(() => { const box = document.querySelector('#dl-request-date').closest('.space-y-2'); const bs = [...box.querySelectorAll('button')].filter((x) => !x.id); return bs[bs.length - 1]; });
    await sendBtn.asElement().evaluate((x) => x.click());
    // the window itself confirms: the form is gone and "take back" is offered
    const confirmed = await page.waitForFunction(() => !document.querySelector('#dl-request-date') && /proposed|Navrhli/i.test(document.querySelector('[role="dialog"]').innerText), { timeout: 10000 }).then(() => true, () => false);
    expect(confirmed, 'the window shows the proposal itself');
    await sleep(700);
    const covered = await page.evaluate(() => {
      const toasts = [...document.querySelectorAll('[data-testid="toast-viewport"] *')].filter((x) => getComputedStyle(x).pointerEvents === 'auto' && x.getClientRects().length).map((x) => x.getBoundingClientRect());
      return [...document.querySelectorAll('[role="dialog"] .kb-window-foot button')].map((x) => { const r = x.getBoundingClientRect(); const pct = Math.max(0, ...toasts.map((tr) => { const ox = Math.max(0, Math.min(r.right, tr.right) - Math.max(r.left, tr.left)); const oy = Math.max(0, Math.min(r.bottom, tr.bottom) - Math.max(r.top, tr.top)); return Math.round(100 * ox * oy / (r.width * r.height)); })); return { t: (x.textContent || x.title || '').trim().slice(0, 24), pct }; }).filter((x) => x.pct > 0);
    });
    expect(covered.length === 0, `no button of the foot is covered by a toast (${covered.map((x) => `${x.t} ${x.pct}%`).join(', ') || 'none'})`);
    if (process.env.KB_SHOT_DIR) await page.screenshot({ path: `${process.env.KB_SHOT_DIR}/foot-${w}x${h}.png` });
    // Save answers a real click right away
    const save = (await page.evaluateHandle(() => { const bs = document.querySelectorAll('[role="dialog"] .kb-window-foot button'); return bs[bs.length - 1]; })).asElement();
    const box = await save.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const closed = await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 8000 }).then(() => true, () => false);
    expect(closed, 'a real click on Save right after the request saves and closes the window');
  }
}, { nazev: 'UI-STEP-WINDOW-FOOT' });
