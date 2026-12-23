// UI e2e (headless Chrome): "confirm, or take back" — the same way everywhere (analysis 5, x3-1).
//
// The promise: what cannot be taken back is asked about BY NAME in the app's own dialog; what can be
// taken back is done at once and the ONE shared notice offers "Undo". Before this the protection had
// nine shapes and depended on WHERE a thing was deleted, not on WHAT it was.
//
// The suite walks a table of actions × the expected shape:
//   N (irreversible): a double click on the trigger deletes nothing and opens exactly one dialog; the
//      dialog names the thing; after Cancel nothing happened (server state); after the confirmation
//      the thing is gone on the server and the notice says so, by name, WITHOUT "Undo".
//   V (reversible):   no dialog; the thing changes on the server at once; exactly one notice with the
//      name and "Undo"; "Undo" puts the server state back.
// plus the notice itself: it names the thing, does not lie over the row buttons of My day (1280 px and
// a 390 px phone), stays at least 6 s, and the next action replaces it (never two at once).
// Every check has ONE accepted outcome. Server state is read through the API, clicks are real.
const fs = require('fs');
const path = require('path');
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');

const SRC = path.join(__dirname, '..', 'frontend', 'src');

H.beh(async () => {
  console.log('== static: one notice, no two-step buttons, every text exists ==');
  {
    const files = [];
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'i18n') walk(p); } else if (/\.jsx?$/.test(e.name)) files.push(p); } };
    walk(SRC);
    const src = files.map((f) => ({ f: path.relative(SRC, f), s: fs.readFileSync(f, 'utf8') }));
    const twoStep = src.filter((x) => /\b(set)?(mazu|mazuSerii|mazuId|potvrdSmazat|smazatPotvrdit|pendingDelete)\b/i.test(x.s)).map((x) => x.f);
    expect(twoStep.length === 0, `no two-step delete state is left in the client (${twoStep.join(', ') || 'none'})`);
    const undoButtons = src.filter((x) => /rowActions\.undo'\)/.test(x.s)).map((x) => x.f);
    expect(undoButtons.length === 1 && undoButtons[0] === path.join('lib', 'undoNotice.jsx'), `the "Undo" button exists once, in lib/undoNotice.jsx (${undoButtons.join(', ')})`);
    const fallback = [path.join('lib', 'appDialogs.js'), path.join('components', 'shared', 'AppDialogsHost.jsx')]; // when the dialog chunk cannot load
    const nativeWindows = src.filter((x) => !fallback.includes(x.f) && /window\.(confirm|alert)\(/.test(x.s)).map((x) => x.f);
    expect(nativeWindows.length === 0, `no browser window outside the two fallbacks of the app dialog (${nativeWindows.join(', ') || 'none'})`);
    const cat = { cs: JSON.parse(fs.readFileSync(path.join(SRC, 'i18n/cs/confirm.json'), 'utf8')), en: JSON.parse(fs.readFileSync(path.join(SRC, 'i18n/en/confirm.json'), 'utf8')) };
    const has = (d, k) => { const o = k.split('.').reduce((a, p) => (a && typeof a === 'object' ? a[p] : undefined), d); if (o !== undefined) return true; const parts = k.split('.'); const last = parts.pop(); const par = parts.reduce((a, p) => (a && typeof a === 'object' ? a[p] : undefined), d); return !!par && [`${last}_one`, `${last}_other`].every((x) => par[x] !== undefined); };
    const used = new Set();
    for (const x of src) for (const m of x.s.matchAll(/'((?:ask|done|label)\.[A-Za-z]+)'/g)) used.add(m[1]);
    const missing = [...used].filter((k) => !has(cat.cs, k) || !has(cat.en, k));
    expect(used.size >= 60 && missing.length === 0, `all ${used.size} confirm texts used in the code exist in cs and en (${missing.join(', ') || 'none missing'})`);
    const flat = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? flat(v, `${pre}${k}.`) : [[`${pre}${k}`, v]]));
    const asks = flat(cat.cs.ask).filter(([k]) => !/^(projectLoses|projectRest|steps|sharedWith|calendarEvents|eventInvited)/.test(k));
    const really = flat(cat.cs).filter(([, v]) => /Opravdu/.test(v)).map(([k]) => k);
    expect(asks.every(([, v]) => /\?/.test(v)) && really.length === 0, `every question ends with "?" and none says "Opravdu…" (${really.join(', ') || 'ok'})`);
    const bracket = flat(cat.cs).filter(([, v]) => /\(a\)|\(á\)|\/a\b/.test(v)).map(([k]) => k);
    expect(bracket.length === 0, `no "(a)" forms in the Czech texts (${bracket.join(', ') || 'ok'})`);
  }

  const inst = await H.startInstance({ slug: 'ui-confirm-undo', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register('sef@example.com', { full_name: 'Šéf Novák' });
  await inst.register('jana@example.com', { full_name: 'Jana Malá' });
  const { browser, chyby } = await H.browser();
  const S = await E.clovek(browser, inst, 'sef@example.com', chyby, { appDialogy: false, viewport: { width: 1920, height: 1000 } });
  const { page } = S;
  const nativeWindows = [];
  page.on('dialog', (d) => { if (d.type() !== 'beforeunload') nativeWindows.push(`${d.type()}: ${d.message()}`); });
  const api = (m, p, body) => inst.api(m, p, { token: S.token, body });
  const dbMap = (id) => E.mapaZDb(inst, S.token, id);

  // ---------- what is on the screen ----------
  const dialog = () => page.evaluate(() => {
    const all = [...document.querySelectorAll('[data-testid="potvrzeni-dialog"][data-state="open"]')];
    const el = all[0];
    if (!el) return null;
    const ano = el.querySelector('[data-testid="potvrzeni-ano"]');
    const ne = el.querySelector('[data-testid="potvrzeni-ne"]');
    return { count: all.length, title: (el.querySelector('h2') || {}).innerText || '', text: (el.querySelector('[data-testid="potvrzeni-text"]') || {}).innerText || '', ano: ano ? (ano.innerText || '').trim() : '', ne: ne ? (ne.innerText || '').trim() : '', focus: (document.activeElement && document.activeElement.getAttribute('data-testid')) || '' };
  });
  const notices = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="action-notice"]')].map((x) => {
    const r = x.getBoundingClientRect();
    return { text: (x.innerText || '').replace(/\s+/g, ' ').trim(), undo: !!x.querySelector('[data-testid="undo-action"]'), x: r.left, y: r.top, w: r.width, h: r.height };
  }));
  const waitNotice = (re) => E.cekej(async () => (await notices()).some((h) => re.test(h.text)), 8000, `notice ${re}`);
  const noDialog = async (ms = 900) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await dialog()) return false; await sleep(150); } return true; };
  const closeNotices = () => page.evaluate(() => document.querySelectorAll('[data-testid="action-notice"] [toast-close]').forEach((b) => b.click()));

  // What the notice lies over: things a person can press (on the screen and on top at their centre — read with
  // the notice hidden for a moment) and open windows. { hit: [labels], overWindow: px², x, y, w, h }
  const coverage = () => page.evaluate(() => {
    const slot = document.querySelector('[data-slot="action"]');
    const box = slot && slot.firstElementChild;
    if (!box) return null;
    const n = box.getBoundingClientRect();
    const SEL = 'button, a[href], input, select, textarea, [role="button"], [role="switch"], [role="tab"], [role="menuitem"]';
    const before = slot.style.display;
    slot.style.display = 'none'; // not visibility: the notice has a transition and would still be hit
    const hit = [];
    for (const el of document.querySelectorAll(SEL)) {
      if (slot.contains(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || !(r.left < n.right && n.left < r.right && r.top < n.bottom && n.top < r.bottom)) continue;
      const top = document.elementFromPoint(Math.min(window.innerWidth - 1, Math.max(0, (r.left + r.right) / 2)), Math.min(window.innerHeight - 1, Math.max(0, (r.top + r.bottom) / 2)));
      if (top && (el.contains(top) || top.closest(SEL) === el)) hit.push((el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.tagName).trim().slice(0, 30));
    }
    slot.style.display = before;
    const overWindow = [...document.querySelectorAll('[role="dialog"][data-state="open"]')].map((d) => d.getBoundingClientRect())
      .reduce((sum, r) => sum + Math.max(0, Math.min(n.right, r.right) - Math.max(n.left, r.left)) * Math.max(0, Math.min(n.bottom, r.bottom) - Math.max(n.top, r.top)), 0);
    return { hit, overWindow: Math.round(overWindow), x: Math.round(n.left), y: Math.round(n.top), w: Math.round(n.width), h: Math.round(n.height) };
  });
  const place = (c) => (c ? `notice at x ${c.x}–${c.x + c.w}, y ${c.y}–${c.y + c.h}` : 'no notice');

  // N: the trigger is pressed twice in a row first (the old two-step buttons deleted on that)
  // one row = one verdict: a row that cannot go on (a missing button, …) is red and the table continues
  const guarded = async (name, fn) => {
    try { await fn(); } catch (e) {
      expect(false, `${name}: the row could not be finished (${String((e && e.message) || e).slice(0, 140)})`);
      await page.screenshot({ path: `${process.env.KB_SNIMKY || '/tmp'}/confirm-undo-row-failed-${Date.now()}.png` }).catch(() => {}); // what was on the screen
      const no = await page.$('[data-testid="potvrzeni-dialog"][data-state="open"] [data-testid="potvrzeni-ne"]');
      if (no) { await no.click().catch(() => {}); await sleep(500); }
    }
  };
  const rowN = (name, o) => guarded(`N · ${name}`, () => rowNBody(name, o));
  const rowV = (name, o) => guarded(`V · ${name}`, () => rowVBody(name, o));
  const rowNBody = async (name, { twice, named, exists, notice, button = 'Smazat', refuse = 'Zrušit', consequence }) => {
    console.log(`-- N · ${name}`);
    await closeNotices();
    expect(await twice(), `${name}: double click on the trigger`);
    expect(await E.cekej(async () => !!(await dialog()), 6000, 'dialog'), `${name}: the app's dialog opened`);
    let o = await dialog();
    expect(o && o.count === 1, `${name}: exactly one dialog (${o && o.count})`);
    expect(o && named.test(o.text), `${name}: the dialog names the thing („${o && o.text.slice(0, 110)}“)`);
    if (consequence) expect(o && consequence.test(o.text), `${name}: …and says what goes with it („${o && o.text.slice(0, 160)}“)`);
    expect(o && o.title === 'Tohle nejde vrátit' && o.ano === button && o.ne === refuse, `${name}: title "Tohle nejde vrátit", buttons "${refuse}" and "${button}" („${o && o.title}“ / „${o && o.ne}“ / „${o && o.ano}“)`);
    await sleep(700);
    o = await dialog();
    expect(o && o.focus === 'potvrzeni-ne', `${name}: the focus is on the refusing button — Enter would leave things as they are (${o && o.focus})`);
    expect(await exists(), `${name}: nothing was deleted by the double click`);
    await page.click('[data-testid="potvrzeni-ne"]');
    expect(await E.cekej(async () => !(await dialog()), 6000, 'closed'), `${name}: Cancel closes the dialog`);
    await sleep(1200);
    expect(await exists(), `${name}: after Cancel the thing is still on the server`);
    expect((await notices()).length === 0, `${name}: Cancel says nothing`);
    // confirmed after a double click as well: the action must run ONCE (two callers used to get "yes"
    // and the second delete ended in a red failure over the successful one)
    expect(await twice(), `${name}: double click again`);
    expect(await E.cekej(async () => !!(await dialog()), 6000, 'dialog'), `${name}: the dialog again`);
    await page.click('[data-testid="potvrzeni-ano"]');
    expect(await E.cekej(async () => !(await exists()), 10000, 'gone'), `${name}: after the confirmation the thing is gone on the server`);
    expect(await waitNotice(notice), `${name}: a notice says what happened`);
    const h = await notices();
    expect(h.length === 1 && notice.test(h[0].text) && !h[0].undo, `${name}: one notice, by name, without "Undo" (${JSON.stringify(h.map((x) => [x.text, x.undo]))})`);
    await sleep(600);
    const red = await page.evaluate(() => [...document.querySelectorAll('[data-testid="toast-viewport"] > .destructive')].map((x) => (x.innerText || '').replace(/\s+/g, ' ').trim()));
    expect(red.length === 0 && !(await dialog()), `${name}: the confirmed action ran once — no failure message, no second dialog (${red.join(' | ') || 'none'})`);
  };
  // V: no question; the notice carries the name and "Undo", which restores the server state
  const rowVBody = async (name, { click, changed, restored, notice, whileShown }) => {
    console.log(`-- V · ${name}`);
    await closeNotices();
    expect(await click(), `${name}: trigger`);
    expect(await noDialog(), `${name}: no dialog`);
    expect(await E.cekej(changed, 10000, 'changed'), `${name}: done at once (server state)`);
    expect(await waitNotice(notice), `${name}: the notice names the thing`);
    const h = await notices();
    expect(h.length === 1 && notice.test(h[0].text) && h[0].undo, `${name}: one notice with "Undo" (${JSON.stringify(h.map((x) => [x.text, x.undo]))})`);
    if (whileShown) await whileShown();
    await page.click('[data-testid="undo-action"]');
    expect(await E.cekej(restored, 10000, 'restored'), `${name}: "Undo" restored the server state`);
    expect(await E.cekej(async () => !(await notices()).some((x) => x.undo), 4000, 'undo gone'), `${name}: "Undo" is gone after it was used`);
  };
  // the first VISIBLE match (some lists render a table and a phone layout side by side)
  const visible = async (sel) => { for (const el of await page.$$(sel)) { const b = await el.boundingBox(); if (b && b.width > 0 && b.height > 0) return el; } return null; };
  const centre = async (el) => { await el.evaluate((x) => x.scrollIntoView({ block: 'center' })); const b = await el.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const clickTwice = async (sel) => { const el = await visible(sel); if (!el) return false; const [x, y] = await centre(el); await page.mouse.click(x, y); await page.mouse.click(x, y); return true; };
  const clickOnce = async (sel) => { const el = await visible(sel); if (!el) return false; const [x, y] = await centre(el); await page.mouse.click(x, y); return true; };
  // mark the button of a project card on the home page / in a list by a predicate
  const mark = (fn, arg, tag) => page.evaluate(`(() => { document.querySelectorAll('[data-t="${tag}"]').forEach((x) => x.removeAttribute('data-t')); const el = (${fn.toString()})(${JSON.stringify(arg)}); if (el) el.setAttribute('data-t', '${tag}'); return !!el; })()`);
  const cardButton = (a) => { const cards = [...document.querySelectorAll('div')].filter((e) => (e.innerText || '').includes(a.title) && String(e.className).includes('rounded-xl')); const card = cards[cards.length - 1]; return card ? [...card.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === a.label) : null; };

  // ================= the map editor: everything Undo takes back =================
  console.log('== map editor: bin, Delete key, "Delete selection", detach, stash — at once, with Undo ==');
  const M = await E.zalozMapu(inst, S.token, 'Mapa potvrzení');
  await S.otevriMapu(M.id);
  const hasNode = async (id) => !!E.uzel(await dbMap(M.id), id);
  const hasEdge = async (id) => ((await dbMap(M.id)).edges || []).some((e) => e.id === id);
  await rowV('bin on a step', {
    click: () => S.akceUzlu('k1', 'Smazat'),
    changed: async () => !(await hasNode('k1')),
    restored: () => hasNode('k1'),
    notice: /Úkol „Krok jedna“ smazán/,
  });
  const selectNode = async (id) => { const n = await page.$(`.react-flow__node[data-id="${id}"] [data-name-uzlu]`) || await page.$(`.react-flow__node[data-id="${id}"]`); await n.click(); await sleep(400); return page.evaluate((i) => document.querySelector(`.react-flow__node[data-id="${i}"]`).classList.contains('selected'), id); };
  await rowV('Delete key', {
    click: async () => { if (!(await selectNode('k2'))) return false; await page.keyboard.press('Delete'); return true; },
    changed: async () => !(await hasNode('k2')),
    restored: () => hasNode('k2'),
    notice: /Úkol „Krok dva“ smazán/,
  });
  await rowV('"Delete selection"', {
    click: async () => { if (!(await selectNode('k1'))) return false; return S.klikText('Smazat výběr'); },
    changed: async () => !(await hasNode('k1')),
    restored: () => hasNode('k1'),
    notice: /Úkol „Krok jedna“ smazán/,
  });
  await page.mouse.click(1500, 800); await sleep(300); // drop the selection
  await rowV('detach from the parent', {
    click: () => S.akceUzlu('k2', 'Odpojit'),
    changed: async () => !(await hasEdge('e2')),
    restored: () => hasEdge('e2'),
    notice: /Úkol „Krok dva“ odpojen/,
  });
  const ideas = async () => ((await api('GET', '/api/collections/buffer_nodes/records')).json.items || []).map((x) => x.title);
  await rowV('stash (icon on the step)', {
    click: () => S.akceUzlu('k2', 'Odložit'),
    changed: async () => !(await hasNode('k2')) && (await ideas()).includes('Krok dva'),
    restored: async () => (await hasNode('k2')) && !(await ideas()).includes('Krok dva'),
    notice: /Úkol „Krok dva“ odložen do zásobníku/,
  });

  console.log('== the notice: stays at least 6 s; the next action replaces it ==');
  await closeNotices();
  expect(await S.akceUzlu('k1', 'Smazat'), 'bin on k1');
  expect(await waitNotice(/Krok jedna/), 'notice about k1');
  const t0 = Date.now();
  expect(await S.akceUzlu('k2', 'Smazat'), 'bin on k2 right after');
  expect(await waitNotice(/Krok dva/), 'notice about k2');
  let h2 = await notices();
  expect(h2.length === 1 && /Krok dva/.test(h2[0].text), `the second action replaced the first notice — one "Undo" on the screen (${h2.map((x) => x.text).join(' | ')})`);
  const tK2 = Date.now();
  await sleep(Math.max(0, 6000 - (Date.now() - tK2)));
  h2 = await notices();
  expect(h2.length === 1 && h2[0].undo, `after 6 s the notice with "Undo" is still there (${h2.length})`);
  expect(await E.cekej(async () => (await notices()).length === 0, 4000, 'notice gone'), `…and it leaves on its own afterwards (${Math.round((Date.now() - t0) / 100) / 10} s since the first action)`);
  // the map is used again below: put both steps back through the editor's own Undo
  expect(await S.klikTitulek('Vrátit zpět') && await E.cekej(() => hasNode('k2'), 8000, 'k2'), 'Undo of the editor still works by itself (k2 back)');
  expect(await S.klikTitulek('Vrátit zpět') && await E.cekej(() => hasNode('k1'), 8000, 'k1'), 'and once more (k1 back)');

  console.log('== "Undo" of a notice never takes back a later step ==');
  await closeNotices();
  expect(await S.akceUzlu('k1', 'Odpojit'), 'detach k1');
  expect(await waitNotice(/Úkol „Krok jedna“ odpojen/), 'notice with Undo for the detach');
  expect(await S.klikTitulek('Vrátit zpět'), 'the toolbar Undo is used instead');
  expect(await E.cekej(async () => (await notices()).length === 0, 3000, 'notice gone'), 'the notice left with the step it spoke about');
  expect(await E.cekej(() => hasEdge('e1'), 8000, 'e1'), 'the connection is back');

  console.log('== archive from the map: at once, with Undo ==');
  const isArchived = async (id) => !!(await dbMap(id)).archived;
  await rowV('archive from the map menu', {
    click: async () => { if (!(await S.klikText('Export'))) return false; await sleep(400); return S.klikText('Archivovat projekt', '[role="menu"]'); },
    changed: () => isArchived(M.id),
    restored: async () => !(await isArchived(M.id)),
    notice: /Projekt „Mapa potvrzení“ archivován/,
  });

  console.log('== a comment: asked first (it is outside the editor Undo) ==');
  const kom = await api('POST', '/api/collections/comments/records', { goalmap: M.id, node_id: 'k1', text: 'Tohle je komentář k prvnímu kroku' });
  expect(kom.status === 200, `comment created through the API (${kom.status})`);
  const hasComment = async () => ((await api('GET', `/api/collections/comments/records?filter=${encodeURIComponent(`goalmap="${M.id}"`)}`)).json.items || []).length === 1;
  expect(await S.otevriDialog('k1'), 'step window of k1');
  const commentBin = async () => { for (let i = 0; i < 12; i++) { if (await page.$('[role="dialog"] button[title="Smazat komentář"]')) return true; const tab = await page.evaluateHandle((n) => [...document.querySelectorAll('[role="dialog"] nav button')][n] || null, i); const el = tab.asElement(); if (!el) break; await el.click(); await sleep(400); } return !!(await page.$('[role="dialog"] button[title="Smazat komentář"]')); };
  expect(await commentBin(), 'the bin next to my comment');
  console.log('-- a press beside the question in its first moment does not answer it (the late second click of a double click)');
  {
    const bin = await visible('[role="dialog"] button[title="Smazat komentář"]');
    const [bx, by] = await centre(bin);
    await page.mouse.click(bx, by);
    await page.waitForSelector('[data-testid="potvrzeni-dialog"][data-state="open"]', { timeout: 8000 });
    await page.mouse.click(bx, by); // the same spot: now beside the question
    await sleep(350);
    let q = await dialog();
    expect(!!q && q.count === 1 && /Smazat komentář/.test(q.text), `the question stays open after a press beside it right after it appeared (${q ? 'open' : 'closed'})`);
    await sleep(700);
    await page.mouse.click(bx, by);
    expect(await E.cekej(async () => !(await dialog()), 4000, 'closed'), 'a later press beside it still means "no"');
    await sleep(900);
    expect(await hasComment(), 'and nothing was deleted');
  }
  console.log('-- six double clicks on the bin: the step window that asks stays open every time');
  {
    const bin = await visible('[role="dialog"] button[title="Smazat komentář"]');
    const [bx, by] = await centre(bin);
    const stepWindow = () => page.evaluate(() => !!document.querySelector('[role="dialog"][data-state="open"] button[title="Smazat komentář"]'));
    let kept = 0; let asked = 0;
    for (let i = 0; i < 6; i++) {
      await page.mouse.click(bx, by); await page.mouse.click(bx, by); // the second click lands while the question is appearing
      if (await E.cekej(async () => !!(await dialog()), 4000, 'question')) asked++;
      await sleep(700);
      const no = await page.$('[data-testid="potvrzeni-dialog"][data-state="open"] [data-testid="potvrzeni-ne"]');
      if (no) await no.click();
      await E.cekej(() => page.evaluate(() => !document.querySelector('[data-testid="potvrzeni-dialog"]')), 4000, 'gone');
      await sleep(300);
      if (await stepWindow()) kept++;
    }
    expect(asked === 6 && kept === 6, `each double click asked once and left the step window open (asked ${asked}/6, window open ${kept}/6)`);
    expect(await hasComment(), 'and the comment is still there');
  }
  await rowN('delete a comment', {
    twice: () => clickTwice('[role="dialog"] button[title="Smazat komentář"]'),
    click: () => clickOnce('[role="dialog"] button[title="Smazat komentář"]'),
    named: /Smazat komentář „Tohle je komentář k prvnímu kroku“\?/,
    exists: hasComment,
    notice: /Komentář smazán/,
  });
  await page.keyboard.press('Escape'); await sleep(600);

  // ================= sharing =================
  console.log('== sharing: lower a level = Undo; raise = no Undo; remove = asked by name ==');
  const sd = await api('POST', '/api/kb/share', { action: 'share', mapId: M.id, email: 'jana@example.com', permission: 'edit' });
  expect(sd.status === 200, `shared with Jana for editing (${sd.status})`);
  // more rows, so that the share window reaches the bottom of a 1280×800 screen (that is where the notice was)
  for (const em of ['adam@example.org', 'bara@example.org', 'cyril@example.org', 'dana@example.org']) await api('POST', '/api/kb/share', { action: 'share', mapId: M.id, email: em, permission: 'read' });
  const level = async () => { const m = await dbMap(M.id); if (!(m.shared_with || []).includes('jana@example.com')) return ''; return (m.shared_with_edit || []).includes('jana@example.com') ? 'edit' : (m.shared_with_work || []).includes('jana@example.com') ? 'work' : 'read'; };
  await page.setViewport({ width: 1280, height: 800 });
  await page.reload({ waitUntil: 'networkidle2' }); await page.waitForSelector('.react-flow__node[data-id="k1"]'); await sleep(1500);
  const shareWindowOpen = () => page.evaluate(() => { const b = document.querySelector('[data-testid="share-remove"]'); return !!(b && b.closest('[role="dialog"][data-state="open"]')); });
  // under 1850 px "Sdílet" is folded into the ⋮ menu of the bar
  const openShare = async () => { if (await S.klikTitulek('Sdílet')) return true; if (!(await S.klikTitulek('Další akce'))) return false; await sleep(400); return S.klikText('Sdílet', '[role="menu"]'); };
  expect(await openShare(), 'the share window');
  await page.waitForSelector('[data-testid="share-remove"]', { timeout: 10000 });
  const markJana = () => mark(() => [...document.querySelectorAll('[data-testid="share-remove"]')].find((b) => /Jana Malá/.test(b.closest('div.rounded-lg').innerText || '')) || null, null, 'jrm');
  const levelButton = (n) => page.evaluateHandle((k) => { const row = [...document.querySelectorAll('[data-testid="share-remove"]')].find((b) => /Jana Malá/.test(b.closest('div.rounded-lg').innerText || '')).parentElement; return row.querySelectorAll('div.rounded-md.border button')[k] || null; }, n);
  await rowV('lower the access level (edit → read)', {
    click: async () => { const el = (await levelButton(0)).asElement(); if (!el) return false; await el.click(); return true; },
    changed: async () => (await level()) === 'read',
    restored: async () => (await level()) === 'edit',
    notice: /Jana Malá má teď přístup „Číst“/,
    whileShown: async () => {
      await sleep(400); // the notice finds its place a frame or two after it appears
      const c = await coverage();
      const win = await page.evaluate(() => { const r = document.querySelector('[data-testid="share-remove"]').closest('[role="dialog"]').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
      expect(win.bottom >= 700, `the share window reaches the lower part of the screen (y ${win.top}–${win.bottom})`);
      expect(!!c && c.hit.length === 0 && c.overWindow === 0, `1280×800, share window: the notice covers no control and no part of the window (${place(c)}; covers ${JSON.stringify(c && c.hit)}; over the window ${c && c.overWindow} px²)`);
      await page.mouse.click(c.x + 24, c.y + c.h / 2); // into the text of the notice
      await sleep(500);
      expect(await shareWindowOpen() && (await notices()).length === 1, 'a press into the notice is not "beside the window": the share window stays open');
    },
  });
  expect(await shareWindowOpen(), '"Undo" in the notice did not close the share window either');
  console.log('-- raise the level (read → edit): done at once, said, and NOT undoable');
  await api('POST', '/api/kb/share', { action: 'update_permission', mapId: M.id, memberEmail: 'jana@example.com', permission: 'read' });
  await page.keyboard.press('Escape'); await sleep(500);
  expect(await openShare(), 'the share window again');
  await page.waitForSelector('[data-testid="share-remove"]', { timeout: 10000 });
  await closeNotices();
  await (await levelButton(2)).asElement().click();
  expect(await noDialog(), 'raise: no dialog');
  expect(await E.cekej(async () => (await level()) === 'edit', 8000, 'edit'), 'raise: done at once');
  expect(await waitNotice(/Jana Malá má teď přístup „Upravovat“/), 'raise: the notice names the person and the level');
  let hr = await notices();
  expect(hr.length === 1 && !hr[0].undo, 'raise: no "Undo" (lowering it back would notify the person)');
  await rowN('remove a person from sharing', {
    twice: async () => (await markJana()) && clickTwice('[data-t="jrm"]'),
    named: /^Odebrat přístup k tomuto projektu\? Jana Malá o něj přijde a dostane o tom oznámení\.$/,
    button: 'Odebrat přístup',
    exists: async () => (await level()) !== '',
    notice: /Jana Malá už nemá přístup/,
  });
  await page.keyboard.press('Escape'); await sleep(500);
  await page.setViewport({ width: 1920, height: 1000 });

  // ================= the home page: project card =================
  console.log('== project card: archive = Undo, delete = asked by name with what goes with it ==');
  const P1 = await E.zalozMapu(inst, S.token, 'Web pro Havlíka');
  await api('POST', '/api/kb/share', { action: 'share', mapId: P1.id, email: 'jana@example.com', permission: 'read' });
  const P2 = await E.zalozMapu(inst, S.token, 'Stěhování skladu');
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => /Web pro Havlíka/.test(document.body.innerText), { timeout: 20000 });
  const mapExists = async (id) => (await api('GET', `/api/collections/goalmaps/records/${id}`)).status === 200;
  await rowV('archive from the card', {
    click: async () => (await mark(cardButton, { title: 'Stěhování skladu', label: 'Archivovat' }, 'arch')) && clickOnce('[data-t="arch"]'),
    changed: () => isArchived(P2.id),
    restored: async () => !(await isArchived(P2.id)),
    notice: /Projekt „Stěhování skladu“ archivován/,
  });
  expect(await E.cekej(() => page.evaluate(() => /Stěhování skladu/.test(document.body.innerText)), 8000, 'card back'), 'after "Undo" the card is back on the home page');
  expect(await page.evaluate(() => { const cards = [...document.querySelectorAll('div')].filter((e) => (e.innerText || '').includes('Web pro Havlíka') && String(e.className).includes('rounded-xl')); return /(^|\s)2 úkoly(\s|$)/.test((cards[cards.length - 1] || {}).innerText || ''); }), 'the card of the project says "2 úkoly" (the goal is not a task) — the question must use the same number and word');
  await rowN('delete a project from the card', {
    twice: async () => (await mark(cardButton, { title: 'Web pro Havlíka', label: 'Smazat' }, 'del')) && clickTwice('[data-t="del"]'),
    click: async () => (await mark(cardButton, { title: 'Web pro Havlíka', label: 'Smazat' }, 'del')) && clickOnce('[data-t="del"]'),
    named: /Smazat projekt „Web pro Havlíka“\?/,
    consequence: /Zmizí\s2\súkoly,\ssdílení\ss\s1\sčlověkem,\skomentáře\sa\spřílohy\.\sZapsaný čas zůstane, jen bez projektu\./,
    exists: () => mapExists(P1.id),
    notice: /Projekt „Web pro Havlíka“ smazán/,
  });

  // ================= My day: the notice names the row and does not cover the row buttons =================
  console.log('== My day: the notice names the row and lies over no row button (1280 px, phone 390 px) ==');
  const today = new Date().toLocaleDateString('en-CA');
  // four sections of My day (overdue, today, tomorrow, this week), so that on a computer the rows reach
  // the bottom edge of the window — where the notice is
  const dayOf = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
  const dayRows = Array.from({ length: 20 }, (_, i) => ({ id: `d${i}`, type: 'goalNode', position: { x: 60 + i * 30, y: 260 }, data: { title: `Denní práce ${i + 1}`, status: 'todo', owner: 'sef@example.com', deadline: dayOf([0, -1, 1, 3][i % 4]) } }));
  const D = (await api('POST', '/api/collections/goalmaps/records', { title: 'Denní projekt', nodes: [{ id: 'root', type: 'apexNode', position: { x: 300, y: 0 }, data: { title: 'Denní projekt', status: 'todo' } }, ...dayRows], edges: dayRows.map((r) => ({ id: `e-${r.id}`, source: 'root', target: r.id })) })).json;
  const dayStatus = async (id) => E.stav(await dbMap(D.id), id);
  const rowButtons = () => page.evaluate(() => [...document.querySelectorAll('button[aria-label="Hotovo"], button[aria-label="Nejdůležitější úkol dne"], button[aria-label^="Naplánovat"], button[aria-label^="Naplánováno"]')].filter((b) => b.offsetParent !== null).map((b) => { const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }).filter((r) => r.y >= 0 && r.y < window.innerHeight));
  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  // the row = the innermost block that holds the title and a "Hotovo" button (the full app and lite build their rows differently)
  const doneButtonOf = (title) => mark((t) => { const rows = [...document.querySelectorAll('div')].filter((r) => (r.innerText || '').includes(t) && r.querySelector('button[aria-label="Hotovo"]') && !r.closest('[data-testid="toast-viewport"]')); const row = rows[rows.length - 1]; return row ? row.querySelector('button[aria-label="Hotovo"]') : null; }, title, 'hot');
  const myDay = async (width, height, mobile, route, rowTitle, nodeId) => {
    await page.setViewport({ width: width, height: height, isMobile: mobile, hasTouch: mobile });
    await page.goto(`${inst.base}${route}`, { waitUntil: 'networkidle2' });
    await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 20000 }, rowTitle);
    await sleep(800);
    // the rows are put at the bottom edge of the window — next to where the notice appears; only then
    // does "it covers no row button" say anything
    const rowsToBottom = async () => { await page.evaluate(() => { const b = [...document.querySelectorAll('button[aria-label="Hotovo"]')].filter((x) => !x.closest('[data-testid="toast-viewport"]')); if (b.length) b[b.length - 1].scrollIntoView({ block: 'end' }); }); await sleep(400); };
    await rowsToBottom();
    expect(await doneButtonOf(rowTitle), `${width} px: the "Hotovo" button of „${rowTitle}“`);
    await closeNotices();
    await (await page.$('[data-t="hot"]')).click();
    expect(await E.cekej(async () => (await dayStatus(nodeId)) === 'done', 10000, 'done'), `${width} px: ticked on the server`);
    expect(await waitNotice(/Označeno jako hotové/), `${width} px: notice`);
    const h = await notices();
    expect(h.length === 1 && h[0].undo && h[0].text.includes(rowTitle), `${width} px: the notice says WHAT it takes back („${h[0] && h[0].text}“)`);
    // the ticked row left the list and the page moved (the list is read again) — the notice stays where
    // it is; the rows are brought next to it again until the page has settled
    let tl = []; let beside = [];
    for (let i = 0; i < 8 && beside.length < 3; i++) {
      await rowsToBottom();
      tl = await rowButtons();
      beside = tl.filter((b) => b.y < h[0].y + h[0].h && h[0].y < b.y + b.h);
    }
    const covered = tl.filter((b) => overlaps(h[0], b));
    expect(beside.length >= 3, `${width} px: row buttons are at the height of the notice (${beside.length}; lowest button ends at y ${Math.round(Math.max(0, ...tl.map((b) => b.y + b.h)))}) — the check below is not empty`);
    expect(tl.length >= 6 && covered.length === 0, `${width} px: the notice lies over none of the ${tl.length} visible row buttons (covered ${covered.length}; notice at x ${Math.round(h[0].x)}–${Math.round(h[0].x + h[0].w)}, y ${Math.round(h[0].y)}–${Math.round(h[0].y + h[0].h)})`);
    await page.screenshot({ path: `${process.env.KB_SNIMKY || '/tmp'}/confirm-undo-myday-${width}.png` }).catch(() => {});
    await page.click('[data-testid="undo-action"]');
    expect(await E.cekej(async () => (await dayStatus(nodeId)) === 'todo', 10000, 'todo'), `${width} px: "Undo" put the status back on the server`);
  };
  await myDay(1280, 800, false, '/', 'Denní práce 3', 'd2');
  await myDay(390, 844, true, '/lite', 'Denní práce 5', 'd4');
  console.log('== phone 390 px, FULL version, the map: the notice covers no control and uses the width it has ==');
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await S.otevriMapu(M.id);
  await rowV('bin on a step (phone, full version)', {
    click: () => S.akceUzlu('k2', 'Smazat'),
    changed: async () => !(await hasNode('k2')),
    restored: () => hasNode('k2'),
    notice: /Úkol „Krok dva“ smazán/,
    whileShown: async () => {
      await sleep(400);
      const c = await coverage();
      const controls = await page.evaluate(() => [...document.querySelectorAll('.react-flow__controls button')].filter((b) => b.getBoundingClientRect().height > 0).length);
      expect(controls >= 3 && !!c && c.hit.length === 0, `phone map: the notice covers none of the controls (${controls} map controls on the screen; ${place(c)}; covers ${JSON.stringify(c && c.hit)})`);
      expect(!!c && c.w >= 300, `phone map: the notice is wider than the 230 px it had (${c && c.w} px)`);
      await page.screenshot({ path: `${process.env.KB_SNIMKY || '/tmp'}/confirm-undo-phone-map.png` }).catch(() => {});
    },
  });
  await page.setViewport({ width: 1280, height: 800, isMobile: false, hasTouch: false });

  // ================= administration: roles, calendars, API keys =================
  console.log('== role of a member: at once, with Undo ==');
  const jana = (await api('GET', `/api/collections/users/records?filter=${encodeURIComponent('email="jana@example.com"')}`)).json.items[0];
  const role = async () => (await api('GET', `/api/collections/users/records/${jana.id}`)).json.role;
  await page.goto(`${inst.base}/admin/users`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('[data-testid="akce-jana@example.com"]', { timeout: 20000 });
  await rowV('change a role (member → manager)', {
    click: async () => {
      const ok = await mark((em) => { const tr = document.querySelector(`[data-testid="akce-${em}"]`).closest('tr'); return [...tr.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === 'Člen'); }, 'jana@example.com', 'role');
      if (!ok) return false;
      await page.click('[data-t="role"]');
      await page.waitForSelector('[role="menuitem"]', { timeout: 5000 });
      const h = await page.evaluateHandle(() => [...document.querySelectorAll('[role="menuitem"]')].find((x) => /^Manažer/.test((x.innerText || '').trim())) || null);
      const el = h.asElement(); if (!el) return false; await el.click(); return true;
    },
    changed: async () => (await role()) === 'manager',
    restored: async () => (await role()) === 'user',
    notice: /Jana Malá má teď roli „Manažer“/,
    whileShown: async () => {
      await sleep(400);
      const c = await coverage();
      expect(!!c && c.hit.length === 0, `1280×800, administration: the notice covers no control of the page (${place(c)}; covers ${JSON.stringify(c && c.hit)})`);
    },
  });
  await page.setViewport({ width: 1920, height: 1000 });

  console.log('== shared calendar in the administration: archive = Undo, delete = asked with the number of events ==');
  const kal = (await api('POST', '/api/kb/calendars/save', { name: 'Firemní akce', kind: 'shared', color: '#2563eb' })).json;
  const kalId = (kal.calendar || kal).id;
  expect(!!kalId, `calendar created through the API (${JSON.stringify(kal).slice(0, 80)})`);
  const ud = await api('POST', '/api/kb/events/save', { title: 'Porada vedení', day: today, calendar: kalId });
  expect(ud.status === 200, `event in the calendar (${ud.status})`);
  const calendar = async () => ((await api('GET', '/api/kb/calendars')).json.calendars || []).find((c) => c.id === kalId) || null;
  await page.goto(`${inst.base}/admin/users?oddil=kalendare`, { waitUntil: 'networkidle2' }); // the section is a tab chosen by the address
  await page.waitForSelector(`[data-testid="kal-smazat-${kalId}"]`, { visible: true, timeout: 20000 });
  await rowV('archive a calendar', {
    click: () => clickOnce(`[data-testid="kal-archivovat-${kalId}"]`),
    changed: async () => !!(await calendar())?.archived,
    restored: async () => (await calendar())?.archived === false,
    notice: /Kalendář „Firemní akce“ archivován/,
  });
  await page.waitForSelector(`[data-testid="kal-smazat-${kalId}"]`, { visible: true, timeout: 10000 });
  await rowN('delete a shared calendar', {
    twice: () => clickTwice(`[data-testid="kal-smazat-${kalId}"]`),
    click: () => clickOnce(`[data-testid="kal-smazat-${kalId}"]`),
    named: /Smazat kalendář „Firemní akce“\?/,
    consequence: /Zmizí s ním 1 událost\./,
    exists: async () => !!(await calendar()),
    notice: /Kalendář „Firemní akce“ smazán/,
  });

  console.log('== an event: the button no longer changes under the cursor ==');
  const ev = (await api('POST', '/api/kb/events/save', { title: 'Schůzka s klientem', day: today, participants: ['jana@example.com'] })).json;
  const evId = (ev.event || ev).id;
  const eventExists = async () => ((await api('GET', `/api/kb/events?from=${today}&to=${today}`)).json.events || []).some((e) => e.id === evId);
  expect(!!evId && await eventExists(), 'event created through the API');
  const openEvent = async () => { await page.goto(`${inst.base}/kalendar?udalost=${encodeURIComponent(evId)}`, { waitUntil: 'networkidle2' }); return page.waitForSelector('[data-testid="udalost-smazat"]', { timeout: 20000 }).then(() => true).catch(() => false); };
  expect(await openEvent(), 'the event window');
  await rowN('delete an event', {
    twice: () => clickTwice('[data-testid="udalost-smazat"]'),
    click: () => clickOnce('[data-testid="udalost-smazat"]'),
    named: /Smazat událost „Schůzka s klientem“\?/,
    consequence: /1 pozvaný člověk dostane oznámení o zrušení\./,
    exists: eventExists,
    notice: /Schůzka s klientem/,
  });

  console.log('== API key: revoke is asked by the key name ==');
  const key = await api('POST', '/api/kb/api-keys', { label: 'Fakturační robot', scope: 'read', expires_at: '' });
  expect(key.status === 200, `key created through the API (${key.status})`);
  const hasKey = async () => { const r = (await api('GET', '/api/kb/api-keys')).json; return (r.keys || r.items || r || []).some((k) => k.label === 'Fakturační robot' && !k.revoked); };
  expect(await hasKey(), 'the key is listed');
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await page.click('[data-user-menu]');
  await page.waitForSelector('[role="menuitem"]');
  expect(await S.klikText('API klíče', '[role="menu"]'), 'user menu → API keys');
  await page.waitForSelector('[data-testid="api-key-revoke"]', { timeout: 10000 });
  await rowN('revoke an API key', {
    twice: () => clickTwice('[data-testid="api-key-revoke"]'),
    click: () => clickOnce('[data-testid="api-key-revoke"]'),
    named: /Zrušit API klíč „Fakturační robot“\?/,
    consequence: /Integrace, které klíč používají, přestanou fungovat\./,
    button: 'Zrušit klíč',
    refuse: 'Ponechat',
    exists: hasKey,
    notice: /API klíč „Fakturační robot“ zrušen/,
  });
  console.log('-- the box "copy the new key now" goes away with the key it belongs to');
  {
    await page.type('#key-label', 'Čerstvý klíč');
    await page.keyboard.press('Enter');
    const tokenShown = () => page.evaluate(() => { const c = [...document.querySelectorAll('[role="dialog"] code')].find((x) => /^kb_user_[A-Za-z0-9]{20,}$/.test((x.innerText || '').trim())); return c ? c.innerText.trim() : ''; });
    expect(await E.cekej(async () => !!(await tokenShown()), 8000, 'token'), 'a new key shows its token once');
    const token = await tokenShown();
    await sleep(500);
    expect(await clickOnce('[data-testid="api-key-revoke"]'), 'revoke the key just created');
    await page.waitForSelector('[data-testid="potvrzeni-dialog"][data-state="open"]', { timeout: 8000 });
    await page.click('[data-testid="potvrzeni-ano"]');
    expect(await waitNotice(/API klíč „Čerstvý klíč“ zrušen/), 'revoked');
    await sleep(500);
    const still = await page.evaluate((tk) => document.body.innerText.includes(tk), token);
    expect(!!token && !still, 'the token of the revoked key is no longer on the screen');
  }

  // ================= the public view of a map: to look at only =================
  console.log('== public link, a visitor without an account: nothing that changes the map is offered or possible ==');
  {
    const PUB = await E.zalozMapu(inst, S.token, 'Veřejná nástěnka', {
      is_public: true,
      nodes: [...E.NODES(), { id: 'n1', type: 'note', position: { x: 700, y: 40 }, data: { text: 'Lísteček' } }],
    });
    expect(PUB.is_public === true, 'a public map exists');
    // what a page offers for changing the map
    const offers = (pg) => pg.evaluate(() => {
      const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const titled = (re) => [...document.querySelectorAll('.react-flow__node button')].filter((b) => shown(b) && re.test(b.getAttribute('title') || '')).length;
      const texted = (re) => [...document.querySelectorAll('button')].filter((b) => shown(b) && re.test((b.innerText || '').trim())).length;
      const pos = (id) => { const n = document.querySelector(`.react-flow__node[data-id="${id}"]`); return n ? n.style.transform : ''; };
      return {
        bins: titled(/^Smazat/), stash: titled(/^Odložit/), detach: titled(/^Odpojit/), pencils: titled(/Upravit|detail/i), timers: titled(/měření času/),
        add: texted(/^Přidat (úkol|podúkol|krok)/),
        edges: document.querySelectorAll('.react-flow__edge').length, edgeCross: [...document.querySelectorAll('.react-flow__edgelabel-renderer button, .react-flow__edge button')].filter(shown).length,
        nodes: document.querySelectorAll('.react-flow__node').length,
        writable: [...document.querySelectorAll('.react-flow__node textarea, .react-flow__node input')].filter((x) => shown(x) && !x.readOnly && !x.disabled).length,
        said: [...document.querySelectorAll('[data-testid="toast-viewport"] > div')].map((x) => (x.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean),
        banner: ([...document.querySelectorAll('span')].find((x) => /^Veřejně sdílená mapa/.test(x.innerText || '')) || {}).innerText || '',
        k1: pos('k1'),
      };
    });
    const ctx = await browser.createBrowserContext();
    const guest = await ctx.newPage();
    await guest.setViewport({ width: 1600, height: 900 });
    const guestErrors = [];
    guest.on('pageerror', (e) => guestErrors.push(String(e)));
    await guest.goto(`${inst.base}/map/${PUB.id}`, { waitUntil: 'networkidle2' });
    await guest.waitForSelector('.react-flow__node[data-id="k1"]', { timeout: 45000 });
    await sleep(1500);
    let g = await offers(guest);
    // the sticky note never leaves the server: it is a note of the authors (decision 7 of 22 Dec 2026)
    expect(g.nodes === 3 && g.banner === 'Veřejně sdílená mapa — jen k nahlédnutí', `the visitor sees the map without the sticky note and the bar says what holds („${g.banner}“; ${g.nodes} items)`);
    expect(g.bins === 0 && g.stash === 0 && g.detach === 0, `no bin, no stash, no detach on the steps (bins ${g.bins}, stash ${g.stash}, detach ${g.detach})`);
    expect(g.add === 0, `no "Přidat úkol / podcíl" (${g.add})`);
    expect(g.writable === 0, `nothing on the canvas can be written into (${g.writable} writable fields)`);
    expect(g.pencils === 0 && g.timers === 0, `no pencil that would open a step for editing and no stopwatch (${g.pencils}, ${g.timers})`);
    expect(g.edges === 2 && g.edgeCross === 0, `two connections, none with a cross to delete it (${g.edges}, crosses ${g.edgeCross})`);
    // Delete / Backspace on a clicked step removes nothing
    // the canvas fits the map a moment after the nodes appear: wait until the step really is on the screen
    const k1 = await guest.$('.react-flow__node[data-id="k1"]');
    expect(await E.cekej(async () => (await k1.isIntersectingViewport()) && !!(await k1.boundingBox()), 8000, 'k1 on the screen'), 'the step is on the visitor\'s screen');
    await sleep(600);
    // on a cold start the canvas re-measures its nodes once more and a node has no clickable point
    // for a moment — the click is retried on a freshly found element, it is not what is tested here
    const clickNode = async (id, opts) => {
      for (let i = 0; ; i++) {
        try { await (await guest.$(`.react-flow__node[data-id="${id}"]`)).click(opts); return; } catch (e) { if (i >= 5) throw e; await sleep(500); }
      }
    };
    await clickNode('k1'); await sleep(300);
    await guest.keyboard.press('Delete'); await sleep(300);
    await guest.keyboard.press('Backspace'); await sleep(600);
    // dragging a step does not move it
    const b = await k1.boundingBox();
    await guest.mouse.move(b.x + b.width / 2, b.y + 12); await guest.mouse.down();
    await guest.mouse.move(b.x + b.width / 2 + 160, b.y + 120, { steps: 8 }); await guest.mouse.up();
    await sleep(500);
    // drawing a connection from one step to another draws nothing
    {
      const from = await guest.$('.react-flow__node[data-id="k1"] .react-flow__handle.source');
      const to = await guest.$('.react-flow__node[data-id="k2"]');
      const fb = await from.boundingBox(); const tb = await to.boundingBox();
      await guest.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2); await guest.mouse.down();
      await guest.mouse.move(tb.x + tb.width / 2, tb.y + 20, { steps: 10 }); await guest.mouse.up();
      await sleep(500);
    }
    // a double click opens no window in which something could be changed and saved
    await clickNode('k2', { clickCount: 2 }); await sleep(800);
    const after = await offers(guest);
    const dialogOpen = await guest.evaluate(() => !!document.querySelector('[role="dialog"][data-state="open"]'));
    const noticeShown = await guest.evaluate(() => !!document.querySelector('[data-testid="action-notice"]'));
    expect(after.nodes === 3 && !noticeShown, `Delete and Backspace on a clicked step removed nothing and nothing claims they did (${after.nodes} items, notice ${noticeShown})`);
    expect(after.edges === 2 && after.said.length === 0, `no connection can be drawn between steps and the page says nothing about one (${after.edges} connections; messages ${JSON.stringify(after.said)})`);
    expect(after.k1 === g.k1, `dragging a step does not move it (${g.k1} → ${after.k1})`);
    expect(!dialogOpen, `a double click on a step opens no editing window (${dialogOpen ? 'a window opened' : 'none'})`);
    // the canvas itself can still be moved: drag on the empty pane changes the viewport
    const vp = () => guest.evaluate(() => (document.querySelector('.react-flow__viewport') || {}).style.transform || '');
    const vp0 = await vp();
    await guest.mouse.move(1300, 700); await guest.mouse.down(); await guest.mouse.move(1180, 620, { steps: 6 }); await guest.mouse.up(); await sleep(400);
    expect((await vp()) !== vp0, 'the canvas can still be moved');
    expect((await api('GET', `/api/collections/goalmaps/records/${PUB.id}`)).json.nodes.length === 4 && guestErrors.length === 0, `the stored map is untouched and the visitor's page has no errors (${guestErrors.slice(0, 1).join('')})`);
    await guest.screenshot({ path: `${process.env.KB_SNIMKY || '/tmp'}/confirm-undo-public-view.png` }).catch(() => {});
    await ctx.close();
    // the owner of the same map has everything
    await S.otevriMapu(PUB.id);
    const o = await offers(page);
    expect(o.bins >= 2 && o.add >= 1 && o.banner === '', `the signed-in owner of the same map has the bins and "Přidat" and no bar (bins ${o.bins}, add ${o.add})`);
  }

  expect(nativeWindows.length === 0, `no browser window during the whole suite (${JSON.stringify(nativeWindows).slice(0, 200)})`);
  expect(chyby.length === 0, `console without errors (${chyby.length}${chyby.length ? ': ' + chyby[0].slice(0, 160) : ''})`);
}, { nazev: 'UI-CONFIRM-UNDO' });
