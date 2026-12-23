// UI: a recurring task ticked off in My day and on the phone (analysis 6, F2-03; decided by the product owner on
// 22 Dec 2026). The notice says when the task is due next and offers no "Undo" — putting back the status alone left the
// due date moved on. An ordinary task keeps its "Undo". "Done today" counts both.
const H = require('./_harness');
const { sleep, expect } = H;
const SHOTS = process.env.KB_SHOTS || ''; // a folder: pictures of the notices
H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-recurring-done', env: { TZ: 'Europe/Prague', KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0 } });
  await inst.register('jana@e2e.cz', { full_name: 'Jana Dvořáková' });
  const T = await inst.login('jana@e2e.cz');
  const today = inst.exec('date +%F').trim();
  const node = (id, title, x) => ({ id, type: 'goalNode', position: { x, y: 200 }, data: { title, status: 'in_progress', owner: 'jana@e2e.cz', deadline: today } });
  const m = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T, body: { title: 'Provoz', nodes: [
    { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Provoz', title: 'Provoz', status: 'todo' } },
    node('w1', 'Úterní uzávěrka', 0), node('w2', 'Páteční kontrola skladu a zásob', 200), node('o1', 'Jednorázový úkol', 400)],
  edges: ['w1', 'w2', 'o1'].map((id) => ({ id: `e-${id}`, source: 'root', target: id })) } })).json;
  for (const id of ['w1', 'w2']) {
    const r = await inst.api('POST', '/api/kb/rules/save', { token: T, body: { map: m.id, name: `Opakování ${id}`, node_id: id, trigger: { type: 'node_status_changed', status: 'done' }, conditions: [],
      actions: [{ type: 'set_status', status: 'todo' }, { type: 'set_deadline', advance: 'weekly' }] } });
    expect(r.status === 200, `the recurrence of ${id} is saved (${r.status})`);
  }
  const [y, mo, d] = today.split('-').map(Number);
  const next = new Date(Date.UTC(y, mo - 1, d + 7));
  const nextCs = next.toLocaleDateString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  const stepOf = async (id) => (await inst.api('GET', `/api/collections/goalmaps/records/${m.id}`, { token: T })).json.nodes.find((n) => n.id === id).data;

  const { page } = await H.browser();
  const login = async () => {
    await page.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('#email'); await page.type('#email', 'jana@e2e.cz'); await page.type('#password', H.PW);
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
  };
  // ticks off the row holding `title`; the text of the notice and whether it offers "Undo"
  const tick = async (title) => {
    await page.waitForFunction((t) => [...document.querySelectorAll('[data-row-done]')].some((b) => { let e = b; for (let i = 0; i < 6 && e; i++, e = e.parentElement) if (e.textContent.includes(t)) return true; return false; }), { timeout: 20000 }, title).catch(() => {});
    await page.evaluate((t) => {
      const near = (b) => { let e = b, n = 0; while (e && !e.textContent.includes(t)) { e = e.parentElement; n++; } return e ? n : 99; };
      [...document.querySelectorAll('[data-row-done]')].sort((a, b) => near(a) - near(b))[0].click();
    }, title);
    const notice = (t) => { const v = document.querySelector('[data-testid="action-notice"]'); return !!v && v.textContent.includes(t); };
    await page.waitForFunction(notice, { timeout: 5000 }, title).catch(() => {});
    await sleep(400);
    return page.evaluate(() => {
      const v = document.querySelector('[data-testid="action-notice"]');
      const r = v ? v.getBoundingClientRect() : { height: 0, left: 0, right: 0 };
      return { text: v ? (v.innerText || '').replace(/\s+/g, ' ').trim() : '', undo: !!(v && v.querySelector('[data-testid="undo-action"]')),
        inside: r.left >= 0 && r.right <= document.documentElement.clientWidth, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth, height: Math.round(r.height) };
    });
  };
  // is the date in the notice really on the screen? (the text is in the page even where it is cut off)
  const dateSeen = (date) => page.evaluate((d) => {
    const v = document.querySelector('[data-testid="action-notice"]');
    const w = v && document.createTreeWalker(v, NodeFilter.SHOW_TEXT); let t = null;
    while (w && (t = w.nextNode()) && !t.data.includes(d));
    if (!t) return { seen: false, lines: 0, height: 0 };
    const r = document.createRange(); r.setStart(t, t.data.indexOf(d)); r.setEnd(t, t.data.indexOf(d) + d.length);
    return { lines: new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size, seen: [...r.getClientRects()].every((q) => [q.left + 1, q.right - 1].every((x) => t.parentElement.contains(document.elementFromPoint(x, q.top + q.height / 2)))), height: Math.round(v.getBoundingClientRect().height) };
  }, date);
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

  console.log('== My day on a computer ==');
  await login(); await sleep(1200);
  let n = await tick('Úterní uzávěrka');
  await shot('pocitac-opakovany');
  let s = await stepOf('w1');
  expect(s.status === 'todo' && s.deadline === next.toISOString().slice(0, 10), `the server put the task back for the next week (${s.status}, ${s.deadline})`);
  expect(n.text.includes(`Hotovo. Další termín ${nextCs}`) && n.text.includes('Úterní uzávěrka'), `the notice says the next due date and the name (${n.text})`);
  expect(!n.undo, 'and offers no "Undo"');
  await sleep(1500); // a click right after the previous tick is taken for a double click and ignored
  n = await tick('Jednorázový úkol');
  expect(n.text.includes('Označeno jako hotové') && n.undo, `an ordinary task keeps the notice with "Undo" (${n.text})`);
  await page.click('[data-testid="undo-action"]'); await sleep(1500);
  s = await stepOf('o1');
  expect(s.status === 'in_progress' && s.deadline === today, `and "Undo" puts it back as it was (${s.status}, ${s.deadline})`);

  console.log('== the simplified view on a small phone ==');
  await page.setViewport({ width: 320, height: 640, isMobile: true, hasTouch: true });
  await page.goto(`${inst.base}/lite`, { waitUntil: 'networkidle2' }); await sleep(1500);
  n = await tick('Páteční kontrola skladu a zásob');
  await shot('telefon-opakovany');
  expect(n.text.includes(`Hotovo. Další termín ${nextCs}`) && !n.undo, `the same notice on the phone (${n.text}; Undo ${n.undo})`);
  expect(n.wide <= 0 && n.inside && n.height > 0 && n.height <= 90, `it fits 320 px and stays low (${n.wide} px over, ${n.height} px high)`);
  for (const width of [320, 360, 390, 430]) {
    await page.setViewport({ width, height: 640, isMobile: true, hasTouch: true }); await sleep(250);
    const d = await dateSeen(nextCs.replace(/\s/g, '\u00a0')); // the date keeps together
    await shot(`telefon-opakovany-${width}`);
    expect(d.seen && d.lines === 1 && d.height <= 66, `${width} px: the whole date can be read on one line and the notice has two (${d.seen ? 'visible' : 'cut off'}, ${d.lines} line, ${d.height} px high)`);
  }
  await page.setViewport({ width: 320, height: 640, isMobile: true, hasTouch: true });
  await sleep(1200);
  const head = await page.evaluate(() => (document.querySelector('header p') || document.querySelector('h1 + p') || document.body).textContent);
  const body = await page.evaluate(() => document.body.innerText);
  expect(/hotovo[^0-9]*2/i.test(body.replace(/\s+/g, ' ')), `"Done today" counts the two recurring tasks (${head.trim().slice(0, 90)})`);
}, { nazev: 'UI: RECURRING TASK TICKED OFF' });
