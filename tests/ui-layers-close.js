// UI e2e: every window and layer closes the same way — the cross, Esc, a press beside it and the browser's back —
// and the page scrolls afterwards (whole-app analysis 5, package "Layers and windows": x4-2, x4-3, x4-4, c9-1).
//
// A table layer × way of closing, on a computer (1440 px), on a phone in the full version (390 px) and in lite.
// After EVERY closing the suite checks that
//   · the layer is gone and the address did not change (back closed the layer, not the page),
//   · the layer's extra history entry is gone (the next back is an ordinary one),
//   · the page really scrolls: the mouse WHEEL on a computer, a touch drag on a phone. Reading the style is not
//     enough and window.scrollTo passes through `body { overflow: hidden }`.
// A way a layer does not have by design is "—" in the table (a menu has no cross, a zone has nothing beside it);
// a layer that must NOT close (relax locked with a PIN) is checked the other way round.
// Clicks are real mouse presses / touch taps at the element's position, keys are real key presses.
//
// What failed before the shared layer (hooks/useLayer.js): Esc did nothing in Brain training, in relax and in the
// lite quick-add sheet; back with a menu, a popover, a select or a row menu open left the page; the cross of every
// dialog was called "Close" in Czech; Esc in the map title saved the rename instead of cancelling it.
// The mechanism: hooks/useLayer.js + lib/backLayers.js; the scroll lock counter is in components/ui/dialog.jsx.
const fs = require('fs');
const H = require('./_harness');
const { expect, sleep } = H;

const USER = 'vrstvy@e2e.cz';
const day = (shift) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + shift);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const mockHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
  JSON.parse(body);
  res.end(JSON.stringify({ message: { role: 'assistant', content: 'ok' }, prompt_eval_count: 10, eval_count: 2, done: true }));
};

const WAYS = ['cross', 'esc', 'beside', 'back'];
// KB_LAYERS_ONLY=lite runs one device only (while working on the suite; the full run is the default)
const ONLY = new RegExp(process.env.KB_LAYERS_ONLY || '.');
const table = []; // { device, layer, cross, esc, beside, back } with 'yes' | 'NO' | '—'

H.beh(async () => {
  const mock = await H.httpMock(mockHandler);
  const inst = await H.startInstance({ slug: 'layers-close', addHostGateway: true, env: { KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0 } });
  const B = inst.base;
  await inst.register(USER, { name: 'Petr Novák' });
  const token = await inst.login(USER);
  // seven steps due today: rows in My day (row menus), "+4 more" in the calendar (the day window)
  const nodes = [{ id: 'apex', type: 'apexNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', apexText: 'KAVÁRNA', title: 'KAVÁRNA', status: 'todo' } }];
  const edges = [];
  for (let i = 1; i <= 7; i += 1) {
    nodes.push({ id: `n${i}`, type: 'goalNode', position: { x: i * 250, y: 380 }, data: { title: `Krok ${i}`, status: 'todo', deadline: day(0), owner: USER } });
    edges.push({ id: `e${i}`, source: 'apex', target: `n${i}` });
  }
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token, body: { title: 'Kavárna', nodes, edges } })).json;
  expect(!!map.id, 'a project with seven steps due today');
  const mapTitle = async () => (await inst.api('GET', `/api/collections/goalmaps/records/${map.id}`, { token })).json.title;

  // ---------- one device = one browser (never two at once) ----------
  const device = async (name, phone, run) => {
    console.log(`\n######## ${name} ########`);
    const { browser, page, chyby } = await H.browser(phone ? { mobil: true } : { viewport: { width: 1440, height: 900 } });
    const path = () => page.evaluate(() => window.location.pathname);
    // how many extra history entries the open layers hold on this page (0 = the page itself)
    const guard = () => page.evaluate(() => Number((window.history.state && window.history.state.kbBackGuard) || 0));
    const visible = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length > 0), sel);
    const waitVisible = (sel, ms = 10000) => H.waitFor(() => visible(sel), { timeout: ms, krok: 100, popis: sel }).then(() => true).catch(() => false);
    const waitGone = (sel, ms = 6000) => H.waitFor(async () => !(await visible(sel)), { timeout: ms, krok: 100, popis: `${sel} gone` }).then(() => true).catch(() => false);
    // a real press in the middle of the element (mouse on a computer, a finger on a phone)
    const pressAt = async (x, y) => { if (phone) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); };
    const centre = (sel, text) => page.evaluate((s, src) => {
      const re = src ? new RegExp(src) : null;
      const el = [...document.querySelectorAll(s)].find((e) => e.getClientRects().length > 0 && (!re || re.test((e.innerText || '').trim()) || re.test(e.getAttribute('aria-label') || '') || re.test(e.getAttribute('title') || '')));
      if (!el) return null;
      // (centre: at the bottom edge of a phone the assistant's bar lies over the page)
      const r0 = el.getBoundingClientRect();
      if (r0.top < 0 || r0.bottom > window.innerHeight - 120) el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, sel, text ? text.source : '');
    const press = async (sel, text) => {
      for (let i = 0; i < 40; i += 1) {
        const c = await centre(sel, text);
        if (c) { await sleep(120); const c2 = (await centre(sel, text)) || c; await pressAt(c2.x, c2.y); return true; }
        await sleep(150);
      }
      console.log(`     (not found: ${sel}${text ? ` ${text}` : ''})`);
      return false;
    };
    const back = async () => { await page.goBack({ timeout: 5000 }).catch(() => {}); };
    // a point of `veilSel` that shows the veil itself (not the window on it, not something lying over it)
    const veilPoint = (veilSel, boxSel) => page.evaluate((v, b) => {
      const veil = [...document.querySelectorAll(v)].find((e) => e.getClientRects().length > 0);
      if (!veil) return null;
      const r = veil.getBoundingClientRect();
      const box = b ? document.querySelector(b) : null;
      for (const [fx, fy] of [[0.02, 0.98], [0.98, 0.98], [0.5, 0.99], [0.02, 0.5], [0.5, 0.02], [0.02, 0.03], [0.98, 0.03]]) {
        const x = r.left + r.width * fx; const y = r.top + r.height * fy;
        const hit = document.elementFromPoint(x, y);
        if (hit && (hit === veil || (veil.contains(hit) && !(box && box.contains(hit)))) && !(box && box.contains(hit))) return { x, y };
      }
      return null;
    }, veilSel, boxSel || '');
    // an empty place of the page (for menus: anywhere outside the menu) — nothing clickable under it, so the press
    // that closes the menu cannot start anything else
    const emptyPoint = () => page.evaluate(() => {
      const busy = 'a,button,input,textarea,select,label,iframe,[role="button"],[role="menu"],[role="dialog"],[role="listbox"],[data-radix-popper-content-wrapper],.bg-popover';
      for (let y = window.innerHeight - 12; y > 60; y -= 36) {
        for (let x = 12; x < window.innerWidth - 12; x += 48) {
          const el = document.elementFromPoint(x, y);
          if (!el || el.closest(busy)) continue;
          let pointer = false;
          for (let p = el; p && p !== document.documentElement; p = p.parentElement) if (getComputedStyle(p).cursor === 'pointer') pointer = true;
          if (!pointer) return { x, y };
        }
      }
      return { x: 12, y: window.innerHeight - 12 };
    });
    const pressEmpty = async () => { const p = await emptyPoint(); await pressAt(p.x, p.y); };

    const fill = () => page.evaluate(() => {
      if (document.querySelector('[data-testid="e2e-filler"]')) return;
      const d = document.createElement('div');
      d.style.height = '3000px';
      d.setAttribute('data-testid', 'e2e-filler');
      document.body.appendChild(d);
    });
    // REAL scrolling: the wheel / a touch drag; returns how far the page moved
    const scrolls = async () => {
      await fill();
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(100);
      if (phone) {
        // a finger dragged up the screen
        await page.touchscreen.touchStart(195, 640);
        for (let i = 1; i <= 10; i += 1) { await page.touchscreen.touchMove(195, 640 - i * 35); await sleep(16); }
        await page.touchscreen.touchEnd();
      } else {
        await page.mouse.move(380, 500);
        await page.mouse.wheel({ deltaY: 600 });
      }
      await sleep(450);
      const y = await page.evaluate(() => Math.round(window.scrollY));
      await page.evaluate(() => window.scrollTo(0, 0));
      return y;
    };

    // one cell of the table: open → close by `way` → closed, same address, no extra entry, the page scrolls
    // after a failure: a clean page, so one broken cell does not take the following ones with it
    const reset = async (p) => {
      await page.evaluate(() => { try { Object.keys(localStorage).filter((k) => /relax|brain|chat-open/i.test(k)).forEach((k) => localStorage.removeItem(k)); } catch { /* nothing */ } }).catch(() => {});
      await sleep(400);
      // through an empty page: loading the same address again is a reload, and a reload keeps the history entry of
      // the layer that was open (the next layer would then start from 1 instead of 0)
      await page.goto('about:blank').catch(() => {});
      await page.goto(`${B}${p}`, { waitUntil: 'networkidle2' }).catch(() => {});
      await sleep(800);
      await fill();
    };
    const part = async (title, fn) => {
      try { await fn(); } catch (e) { expect(false, `${title}: ${String((e && e.message) || e).slice(0, 160)}`); await reset(await path()); }
    };
    const tryWay = async (L, way) => {
      try { return await tryWayRaw(L, way); } catch (e) {
        expect(false, `${L.name} · ${way}: ${String((e && e.message) || e).slice(0, 160)}`);
        await reset(await path());
        return 'NO';
      }
    };
    const tryWayRaw = async (L, way) => {
      const close = L[way];
      if (!close) return '—';
      if (L.before) await L.before();
      const at = await path();
      const depth = await guard();
      await L.open();
      if (!(await waitVisible(L.is, 12000))) { expect(false, `${L.name}: opened (${L.is})`); await reset(at); return 'NO'; }
      await sleep(L.settle || 450);
      if (L.prepare) await L.prepare(way);
      await close();
      const gone = await waitGone(L.is);
      await sleep(700); // the layer's history entry is eaten by a history step
      const now = await path();
      const g = await guard();
      const y = L.noScroll ? 999 : await scrolls();
      const ok = gone && now === at && g === depth && y >= (phone ? 100 : 400);
      expect(ok, `${L.name} · ${way}: closed ${gone ? 'yes' : 'NO'} · address ${now === at ? 'same' : `${at} → ${now}`} · extra history entry ${g === depth ? 'none' : `LEFT (${depth} → ${g})`}${L.noScroll ? '' : ` · the page scrolls (${y} px)`}`);
      if (!ok) await reset(at);
      return ok ? 'yes' : 'NO';
    };
    const row = async (L) => {
      console.log(`== ${L.name} ==`);
      const r = { device: name, layer: L.name };
      for (const way of WAYS) r[way] = await tryWay(L, way);
      table.push(r);
      return r;
    };
    const esc = async () => { await page.keyboard.press('Escape'); };
    // (the filler right away: the last row of a page can then be scrolled out from under the assistant's bar on a phone)
    const goto = async (p) => { await sleep(400); await page.goto(`${B}${p}`, { waitUntil: 'networkidle2' }); await sleep(700); await fill(); };

    // sign in through the form (types for real)
    await page.goto(`${B}/login`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('#email');
    await page.type('#email', USER);
    await page.type('#password', H.PW);
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
    await sleep(1200);

    await run({ page, part, path, guard, visible, waitVisible, waitGone, press, pressAt, pressEmpty, centre, back, veilPoint, scrolls, row, esc, goto });
    expect(chyby.length === 0, `${name}: console without errors (${chyby.slice(0, 2).join(' | ').slice(0, 300)})`);
    await browser.close().catch(() => {});
  };

  const DIALOG = '[role="dialog"][data-state="open"]';
  const MENU = '[role="menu"][data-state="open"]';

  // =====================================================================================================
  if (ONLY.test('computer')) await device('computer', false, async (K) => {
    const { page, part, press, pressAt, pressEmpty, row, esc, back, veilPoint, waitVisible, waitGone, visible, goto, scrolls, path, guard } = K;
    const menuItem = async (text) => { await press('button[data-user-menu]'); await waitVisible(MENU, 5000); await sleep(200); return press('[role="menuitem"]', text); };
    const dialogCross = () => press(`${DIALOG} > button:has(.sr-only)`);
    const besideDialog = async () => { const p = (await veilPoint('[data-dialog-zavoj]')) || (await veilPoint('[data-state="open"].fixed.inset-0')); if (p) await pressAt(p.x, p.y); else console.log('     (no free veil found)'); };
    const openChat = async () => {
      if (await visible('[data-testid="chat-input"]')) return;
      await press('[data-testid="chat-toggle"]');
      await waitVisible('[data-testid="chat-input"]');
      if (await visible('[data-testid="chat-porada-ne"]')) await press('[data-testid="chat-porada-ne"]');
      await sleep(300);
    };

    await goto('/');
    expect((await scrolls()) >= 400, 'before anything opens the page scrolls with the wheel');

    await row({ name: 'Dialog under the top bar (My account)', is: DIALOG, open: () => menuItem(/^Můj účet$/), cross: dialogCross, esc, beside: besideDialog, back });
    await part('the name of the cross', async () => {
      await menuItem(/^Můj účet$/);
      await waitVisible(DIALOG);
      await sleep(500); // (the menu that opened the dialog holds the focus while it fades out — Esc would go to it)
      const label = await page.evaluate((s) => (document.querySelector(`${s} > button .sr-only`) || {}).textContent || '', DIALOG);
      expect(label === 'Zavřít', `the cross of a dialog is named from the dictionary (Czech account: "${label}")`);
      await esc();
      expect(await waitGone(DIALOG), 'and Esc closes that dialog');
      await sleep(600);
    });
    await row({ name: 'Modal dialog (New project)', is: DIALOG, open: () => press('[data-testid="novy-projekt"]'), cross: dialogCross, esc, beside: besideDialog, back });

    // two windows, closed in the other order than they opened: Clients opened FROM Time worked — closing Clients
    // closes both at once and the outer one lets go first (c9-1: the page stayed locked until a reload)
    const openClients = async () => {
      await menuItem(/^Odpracovaný čas$/);
      await waitVisible(DIALOG);
      await sleep(400);
      await press(`${DIALOG} button`, /^Klienti$/);
      await H.waitFor(() => page.evaluate((s) => document.querySelectorAll(s).length >= 1 && [...document.querySelectorAll(`${s} h2`)].some((h) => /^Klienti/.test(h.innerText.trim())), DIALOG), { timeout: 8000, popis: 'window Clients' }).catch(() => {});
    };
    const untilClosed = (fn) => async () => { for (let i = 0; i < 3 && (await visible(DIALOG)); i += 1) { await fn(); await sleep(700); } };
    await row({ name: 'Two windows closed in the other order (Time worked → Clients)', is: DIALOG, open: openClients, settle: 600,
      cross: untilClosed(() => page.evaluate((s) => { const d = [...document.querySelectorAll(s)].pop(); const r = d.querySelector(':scope > button:has(.sr-only)').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, DIALOG).then((p) => pressAt(p.x, p.y))),
      esc: untilClosed(esc), beside: untilClosed(besideDialog), back: untilClosed(async () => { await back(); }) });
    expect((await page.evaluate(() => document.body.style.overflow)) !== 'hidden', 'no scroll lock is left on the page after the two windows');

    const besideMenu = pressEmpty;
    await row({ name: 'Menu: user menu', is: MENU, open: () => press('button[data-user-menu]'), esc, beside: besideMenu, back });
    await row({ name: 'Menu: notifications (bell)', is: MENU, open: () => press('button[title="Notifikace"]'), esc, beside: besideMenu, back });

    await goto('/tasks');
    await row({ name: 'Select (Tasks: status filter)', is: '[role="listbox"]', open: () => press('[role="combobox"]', /^Všechny stavy$/), esc, beside: besideMenu, back });
    await row({ name: 'Popover (Tasks: icon of a step)', is: '[data-radix-popper-content-wrapper] [role="dialog"]', open: () => press('button[title="Ikona úkolu"]'), esc, beside: besideMenu, back });

    await goto('/kalendar');
    await waitVisible('.gcal-more-btn', 15000);
    await row({ name: 'Day window (Calendar)', is: '.gcal-day-modal', open: () => press('.gcal-more-btn'), cross: () => press('.gcal-modal-close-btn'), esc,
      beside: async () => { const p = await veilPoint('.gcal-modal-backdrop', '.gcal-day-modal'); if (p) await pressAt(p.x, p.y); }, back });

    await goto('/');
    const ROWMENU = 'span.absolute.bg-popover';
    await row({ name: 'Row menu (My day: plan)', is: ROWMENU, open: () => press('button[aria-label="Naplánovat, kdy to řešit"]'), esc, beside: besideMenu, back });

    // zones beside the assistant: nothing lies "beside" them — the cross, Esc and back
    await openChat();
    const ZONE = '[data-testid="brain-vrstva"]';
    await row({ name: 'Brain training (list of games)', is: `${ZONE}[data-hra="hub"]`, before: openChat, open: () => press('[data-testid="chat-brain-toggle"]'), cross: () => press('[data-testid="brain-konec"]'), esc, back });
    await part('Brain training (a game)', async () => {
      console.log('== Brain training (a game over the list) ==');
      const r = { device: 'computer', layer: 'Brain training (a game: one step back to the list)', beside: '—' };
      const ways = {
        cross: () => press('[data-testid="brain-konec"]'),   // ✕ in a game = one step back too (Richard 10 Dec 2026)
        // the key belongs to the game while the focus is in it; a press on the zone's bar takes the focus out
        esc: async () => { await press('[data-testid="brain-nazev"]'); await sleep(200); await esc(); },
        back,
      };
      for (const [way, fn] of Object.entries(ways)) {
        await openChat();
        await press('[data-testid="chat-brain-toggle"]');
        await waitVisible(`${ZONE}[data-hra="hub"]`);
        await page.$eval('[data-testid="brain-hrat-sudoku"]', (e) => e.scrollIntoView({ block: 'center' }));
        await sleep(250);
        await press('[data-testid="brain-hrat-sudoku"]');
        const loaded = await waitVisible(`${ZONE}[data-hra="sudoku"][data-nacteno="1"]`, 15000);
        await sleep(400);
        await fn();
        const hub = await waitVisible(`${ZONE}[data-hra="hub"]`, 5000);
        r[way] = expect(loaded && hub && (await path()) === '/', `a game · ${way}: one step back to the list of games, the zone stays`) ? 'yes' : 'NO';
        await press('[data-testid="brain-konec"]');
        await waitGone(ZONE);
        await sleep(700);
        expect((await guard()) === 0 && (await scrolls()) >= 400, `a game · ${way}: after the zone closes no extra history entry and the page scrolls`);
      }
      table.push(r);
    });

    const RELAX = '[data-testid="relax-vrstva"]';
    await row({ name: 'Relax', is: `${RELAX}[data-nacteno="1"]`, before: openChat, open: () => press('[data-testid="chat-relax-toggle"]'), cross: () => press('[data-testid="relax-konec"]'), esc, back });
    await part('Relax: Esc inside the scene', async () => {
      console.log('== Relax: Esc with the focus inside the scene; the PIN window; locked ==');
      await openChat();
      await press('[data-testid="chat-relax-toggle"]');
      await waitVisible(`${RELAX}[data-nacteno="1"]`, 15000);
      const box = await (await page.$('[data-testid="relax-iframe"]')).boundingBox();
      await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.75);
      await sleep(300);
      await esc();
      const closed = expect(await waitGone(RELAX), 'Esc pressed with the focus inside the scene closes relax too');
      if (!closed) await press('[data-testid="relax-konec"]');
      await sleep(700);
    });
    {
      const r = { device: 'computer', layer: 'Relax: choosing a PIN (window over the scene)', beside: '—' };
      const pinWays = { cross: () => press('[data-testid="relax-pin-zrusit"]'), esc, back };
      for (const [way, fn] of Object.entries(pinWays)) await part(`PIN window · ${way}`, async () => {
        r[way] = 'NO';
        await openChat();
        await press('[data-testid="chat-relax-toggle"]');
        await waitVisible(`${RELAX}[data-nacteno="1"]`, 15000);
        await press('[data-testid="relax-zamknout"]');
        await waitVisible('[data-testid="relax-zamek-dialog"]');
        await page.type('[data-testid="relax-pin"]', '12'); // Esc comes from the field
        await fn();
        const closed = await waitGone('[data-testid="relax-zamek-dialog"]');
        await sleep(500);
        r[way] = expect(closed && (await visible(RELAX)), `PIN window · ${way}: the window closes, relax goes on`) ? 'yes' : 'NO';
        if (!closed) await press('[data-testid="relax-pin-zrusit"]');
        await press('[data-testid="relax-konec"]');
        await waitGone(RELAX);
        await sleep(700);
        expect((await guard()) === 0 && (await scrolls()) >= 400, `PIN window · ${way}: after relax closes no extra history entry and the page scrolls`);
      });
      table.push(r);
    }
    await part('Relax locked with a PIN', async () => {
      await openChat();

      // locked with a PIN: NOTHING closes it (decision: the screen is locked on purpose)
      await press('[data-testid="chat-relax-toggle"]');
      await waitVisible(`${RELAX}[data-nacteno="1"]`, 15000);
      await press('[data-testid="relax-zamknout"]');
      await waitVisible('[data-testid="relax-pin-nastavit"]');
      await page.type('[data-testid="relax-pin"]', '1234');
      await sleep(300);
      await page.type('[data-testid="relax-pin"]', '1234');
      await waitVisible(`${RELAX}[data-zamek="1"]`);
      await page.mouse.click(700, 500);
      await esc();
      await sleep(500);
      const afterEsc = await visible(`${RELAX}[data-zamek="1"]`);
      await back();
      await sleep(800);
      const afterBack = await visible(`${RELAX}[data-zamek="1"]`);
      expect(afterEsc && afterBack && (await path()) === '/', `locked relax stays locked: after Esc ${afterEsc}, after back ${afterBack}`);
      table.push({ device: 'computer', layer: 'Relax locked with a PIN (must stay)', cross: '—', esc: afterEsc ? 'stays' : 'CLOSED', beside: '—', back: afterBack ? 'stays' : 'CLOSED' });
      await press('[data-testid="relax-odemknout"]');
      await waitVisible('[data-testid="relax-pin-odemknout"]');
      await page.type('[data-testid="relax-pin"]', '1234');
      await waitVisible(`${RELAX}[data-zamek="0"]`);
      await sleep(300);
      await press('[data-testid="relax-konec"]');
      await waitGone(RELAX);
      await sleep(700);
    });

    // panels beside the page (a computer): they stay open across pages, so back walks the pages — the cross and Esc
    await row({ name: 'Office panel (side panel on a computer)', is: '[data-testid="chat-dokumenty"]', before: openChat, open: () => press('[data-testid="chat-dokumenty-btn"]'), cross: () => press('[data-testid="chat-dok-zavrit"]'),
      esc: async () => { await pressEmpty(); await esc(); } });
    await row({ name: 'Conversation list (view in the assistant)', is: '[data-testid="chat-rozhovory"]', before: openChat, open: () => press('[data-testid="chat-historie"]'), esc });
    await part('three layers, three Esc', async () => {
      // the top layer takes Esc: with the Office open and the list of conversations over the chat, Esc leaves the
      // list first and the Office stays; a dialog over both takes the key for itself
      await openChat();
      await press('[data-testid="chat-dokumenty-btn"]');
      await waitVisible('[data-testid="chat-dokumenty"]');
      await press('[data-testid="chat-historie"]');
      await waitVisible('[data-testid="chat-rozhovory"]');
      await menuItem(/^Můj účet$/);
      await waitVisible(DIALOG);
      await sleep(400);
      await esc();
      const a = (await waitGone(DIALOG)) && (await visible('[data-testid="chat-rozhovory"]')) && (await visible('[data-testid="chat-dokumenty"]'));
      await sleep(500);
      await pressEmpty();
      await esc();
      const b = (await waitGone('[data-testid="chat-rozhovory"]')) && (await visible('[data-testid="chat-dokumenty"]'));
      await sleep(300);
      await pressEmpty(); // (the chat field took the focus back; Esc typed into a field belongs to the field)
      await esc();
      const c = await waitGone('[data-testid="chat-dokumenty"]');
      expect(a && b && c, `three layers, three Esc: the dialog first (${a}), then the conversation list (${b}), then the Office (${c})`);
      await sleep(500);
    });

    console.log('== the map title: Esc cancels the rename, Enter saves it ==');
    await goto(`/map/${map.id}`);
    await part('the map title', async () => {
    await waitVisible('button[title^="Kavárna"]', 20000);
    await press('button[title^="Kavárna"]');
    await waitVisible('input[aria-label]:focus', 5000);
    await page.keyboard.type(' X4');
    await sleep(300);
    await esc();
    await sleep(2500); // the silent save
    const shown = await page.evaluate(() => (document.querySelector('button[title^="Kavárna"]') || {}).innerText || '');
    const saved = await mapTitle();
    expect(shown.trim() === 'Kavárna' && saved === 'Kavárna', `Esc in the map title returns the old name (shown "${shown.trim()}", saved "${saved}")`);
    await press('button[title^="Kavárna"]');
    await waitVisible('input[aria-label]:focus', 5000);
    await page.keyboard.type(' 2');
    await page.keyboard.press('Enter');
    await H.waitFor(async () => (await mapTitle()) === 'Kavárna 2', { timeout: 10000, popis: 'renamed' }).catch(() => {});
    expect((await mapTitle()) === 'Kavárna 2', 'Enter in the map title saves the new name');
    table.push({ device: 'computer', layer: 'Map title (inline field): Esc cancels the rename', cross: '—', esc: shown.trim() === 'Kavárna' && saved === 'Kavárna' ? 'yes' : 'NO', beside: '—', back: '—' });
    });
    await row({ name: 'Menu in the map editor (⋮ More actions)', is: MENU, noScroll: true, open: () => press('button[aria-label="Další akce"], button[title="Další akce"]'), esc, beside: pressEmpty, back });
  });

  // =====================================================================================================
  if (ONLY.test('phone, full version')) await device('phone, full version', true, async (K) => {
    const { page, press, pressAt, pressEmpty, row, esc, back, veilPoint, waitVisible, visible, goto, scrolls } = K;
    await goto('/');
    if (/\/lite/.test(page.url())) { await press('[data-testid="lite-to-full-top"]'); await sleep(1500); }
    expect(!/\/lite/.test(page.url()), `the phone runs the full version (${page.url()})`);
    await goto('/');
    expect((await scrolls()) >= 100, 'before anything opens the page scrolls with a finger');
    const menuItem = async (text) => { await press('button[data-user-menu]'); await waitVisible(MENU, 5000); await sleep(250); return press('[role="menuitem"]', text); };
    const dialogCross = () => press(`${DIALOG} > button:has(.sr-only)`);
    const besideDialog = async () => { const p = (await veilPoint('[data-dialog-zavoj]')) || (await veilPoint('[data-state="open"].fixed.inset-0')); if (p) await pressAt(p.x, p.y); else console.log('     (no free veil found)'); };
    await row({ name: 'Dialog under the top bar (My account)', is: DIALOG, open: () => menuItem(/^Můj účet$/), cross: dialogCross, esc, beside: besideDialog, back });
    await row({ name: 'Menu: user menu', is: MENU, open: () => press('button[data-user-menu]'), esc, beside: pressEmpty, back });

    await goto('/kalendar');
    // the steps arrive in the second phase of loading — a day without them opens nothing
    await waitVisible(`[data-testid="gcal-den-${day(0)}"] [data-testid^="gcal-chip-"]`, 20000);
    await sleep(800);
    await row({ name: 'Day window (Calendar)', is: '.gcal-day-modal', open: () => press(`[data-testid="gcal-den-${day(0)}"] .gcal-cell-date-badge`), cross: () => press('.gcal-modal-close-btn'), esc,
      beside: async () => { const p = await veilPoint('.gcal-modal-backdrop', '.gcal-day-modal'); if (p) await pressAt(p.x, p.y); else console.log('     (no free veil found)'); }, back });

    await goto('/');
    const PANEL = '[data-testid="chat-input"]';
    const openChat = async () => {
      if (await visible(PANEL)) return;
      await press('[data-testid="chat-bar-otevrit"], [data-testid="chat-tab"], [data-testid="chat-toggle"]');
      await waitVisible(PANEL);
      if (await visible('[data-testid="chat-porada-ne"]')) await press('[data-testid="chat-porada-ne"]');
      await sleep(300);
    };
    const shrink = () => press('[data-testid="chat-zmensit"], [data-testid="chat-zavrit"]');
    // the assistant covers the screen on a phone: ⌄, Esc (not from the field) and back fold it away
    await row({ name: 'Assistant (covers the screen)', is: PANEL, open: openChat, cross: shrink,
      esc: async () => { await page.evaluate(() => document.activeElement && document.activeElement.blur()); await esc(); }, back });
    await row({ name: 'Office (sheet over the assistant)', is: '[data-testid="chat-dokumenty"]', before: openChat, open: () => press('[data-testid="chat-dokumenty-btn"]'), cross: () => press('[data-testid="chat-dok-zpet-chat"]'),
      esc: async () => { await page.evaluate(() => document.activeElement && document.activeElement.blur()); await esc(); }, back, noScroll: true });
    await shrink();
    await sleep(700);
    const ZONE = '[data-testid="brain-vrstva"]';
    await row({ name: 'Brain training (list of games)', is: `${ZONE}[data-hra="hub"]`, before: openChat, open: () => press('[data-testid="chat-brain-toggle"]'), cross: () => press('[data-testid="brain-konec"]'),
      esc: async () => { await page.evaluate(() => document.activeElement && document.activeElement.blur()); await esc(); }, back, noScroll: true });
    const RELAX = '[data-testid="relax-vrstva"]';
    await row({ name: 'Relax', is: `${RELAX}[data-nacteno="1"]`, before: openChat, open: () => press('[data-testid="chat-relax-toggle"]'), cross: () => press('[data-testid="relax-konec"]'),
      esc: async () => { await page.evaluate(() => document.activeElement && document.activeElement.blur()); await esc(); }, back, noScroll: true });
    await shrink();
    await sleep(700);
    expect((await scrolls()) >= 100, 'with everything closed the page scrolls with a finger');
    // back to the automatic mode for the next device
    await page.evaluate(() => { try { localStorage.removeItem('kb-mode'); } catch { /* nothing */ } });
  });

  // =====================================================================================================
  if (ONLY.test('phone, lite')) await device('phone, lite', true, async (K) => {
    const { page, press, pressAt, pressEmpty, row, esc, back, veilPoint, waitVisible, waitGone, goto, scrolls } = K;
    await goto('/lite');
    expect(/\/lite/.test(page.url()), `lite on a phone (${page.url()})`);
    expect((await scrolls()) >= 100, 'before anything opens the page scrolls with a finger');
    const SHEET = '[data-testid="lite-rychle-pridani"]';
    // every way with a title already typed (Esc comes from the field); the form asks nothing today — that belongs
    // to the package "Confirmations and Undo"
    await row({ name: 'Quick add (bottom sheet)', is: SHEET, open: () => press('[data-testid="lite-pridat"]'), prepare: async () => { await page.type(`${SHEET} input`, 'Koupit mléko'); },
      cross: () => press(`${SHEET} button[aria-label="Zavřít"]`), esc,
      beside: async () => { const p = await veilPoint(SHEET, `${SHEET} form`); if (p) await pressAt(p.x, p.y); else console.log('     (no free veil found)'); }, back });
    await K.part('a drag out of the field', async () => {
      await press('[data-testid="lite-pridat"]');
      await waitVisible(SHEET);
      // a press that starts inside the form and ends on the veil (selecting the text with a finger slipping out)
      // must not close the sheet with the typed title
      await page.type(`${SHEET} input`, 'Koupit mléko');
      const p = await veilPoint(SHEET, `${SHEET} form`);
      const f = await K.centre(`${SHEET} input`);
      await page.mouse.move(f.x, f.y);
      await page.mouse.down();
      await page.mouse.move(p.x, p.y, { steps: 5 });
      await page.mouse.up();
      await sleep(400);
      const kept = await page.evaluate((s) => (document.querySelector(`${s} input`) || {}).value || '', SHEET);
      expect(kept === 'Koupit mléko', `a drag from the field out onto the veil keeps the sheet and the typed title ("${kept}")`);
      await esc();
      await waitGone(SHEET);
      await sleep(600);
    });
    const ROWMENU = 'span.absolute.bg-popover';
    await row({ name: 'Row menu (lite: plan)', is: ROWMENU, open: () => press('button[aria-label="Naplánovat, kdy to řešit"]'), esc, beside: pressEmpty, back });
    const PANEL = '[data-testid="chat-input"]';
    await row({ name: 'Assistant (lite, covers the screen)', is: PANEL, open: async () => { await press('[data-testid="lite-asistent"]'); await waitVisible(PANEL); if (await K.visible('[data-testid="chat-porada-ne"]')) await press('[data-testid="chat-porada-ne"]'); },
      cross: () => press('[data-testid="chat-zmensit"], [data-testid="chat-zavrit"]'),
      esc: async () => { await page.evaluate(() => document.activeElement && document.activeElement.blur()); await esc(); }, back });
    expect(/\/lite/.test(page.url()), `still in lite (${page.url()})`);
  });

  // ---------- the table ----------
  console.log('\nlayer × way of closing (yes = closes, the address stays, the page scrolls; — = the layer has no such way by design)');
  const w = Math.max(...table.map((r) => r.layer.length));
  let dev = '';
  for (const r of table) {
    if (r.device !== dev) { dev = r.device; console.log(`  [${dev}]`); }
    console.log(`  ${r.layer.padEnd(w)}  cross ${String(r.cross || '—').padEnd(6)} Esc ${String(r.esc || '—').padEnd(6)} beside ${String(r.beside || '—').padEnd(6)} back ${r.back || '—'}`);
  }
  if (process.env.KB_LAYERS_TABLE) fs.writeFileSync(process.env.KB_LAYERS_TABLE, JSON.stringify(table, null, 1));
  const bad = table.filter((r) => WAYS.some((x) => r[x] === 'NO' || r[x] === 'CLOSED'));
  expect(bad.length === 0, `all ${table.length} layers close by every way they have (${bad.map((r) => r.layer).join('; ') || 'none failing'})`);
}, { nazev: 'UI-LAYERS-CLOSE' });
