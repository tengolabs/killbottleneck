// UI e2e: "tell me what happened" (analysis 5, x1-1 … x1-4, c2-7, c10-8, c14-5).
// When a write fails, the person reads in the language of the account WHAT happened and, where it
// makes sense, gets "Try again" — on every screen the same, whichever way the client talks to the
// server. Failures are forged in the browser (request interception), real clicks.
// The forged bodies carry either PocketBase's own English (which must NEVER reach the screen) or
// a sentence of ours with a number in it (which must reach the screen word for word) — the suite
// never judges a text it supplied itself as the app's own.
//   1) My day: server failure × no answer × refusal × our server's own sentence, "Try again"
//   2) "Undo" that fails            3) delete project that fails
//   4) new idea that fails          5) language switch that fails → put back
//   5b) two quick language switches that both fail → the account's language, not the refused one
//   5c) bell: a failed "mark all as read" does not wipe out what arrived meanwhile
//   6) forgot password on an outage 7) English account reads English
//   8) lite: the same conversion, different reasons for different failures
const H = require('./_harness');
const { expect, sleep, PW } = H;

const PB = {
  500: 'Something went wrong while processing your request.',
  403: 'You are not allowed to perform this request.',
  404: 'The requested resource wasn\'t found.',
  400: 'Failed to update record.',
};
const ENGLISH = /Something went wrong|You are not allowed|requested resource|Failed to (update|create|delete)|entity too large|Not Found|Conflict/i;
const today = () => new Date().toLocaleDateString('en-CA');

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-failure', env: { KB_UVODNI_MAPA: 0 } });
  const api = inst.api;
  const reg = async (email, language) => {
    await api('POST', '/api/collections/users/records', { body: { email, password: PW, passwordConfirm: PW, language } });
    const r = await api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: PW } });
    return { token: r.json.token, record: r.json.record, id: r.json.record.id, email };
  };
  const jana = await reg('jana@fail.cz', 'cs');
  const eng = await reg('eng@fail.cz', 'en');
  const node = (id, title, owner) => ({ id, type: 'goalNode', position: { x: 0, y: 200 }, data: { title, status: 'todo', nodeType: 'normal', description: '', color: '', deadline: today(), goalType: '', apexText: '', owner } });
  const mapa = async (who, title, nodes) => (await api('POST', '/api/collections/goalmaps/records', { token: who.token, body: {
    title, owner: who.id, owner_email: who.email,
    nodes: [{ id: 'R', type: 'apexNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', apexText: title, title: '', status: 'todo' } }].concat(nodes),
    edges: nodes.map((n) => ({ id: `e-${n.id}`, source: 'R', target: n.id })),
  } })).json;
  const m1 = await mapa(jana, 'Projekt Hlasky', [node('A', 'Krok Alfa', jana.email), node('B', 'Krok Beta', jana.email)]);
  const m2 = await mapa(jana, 'Projekt Na Smazani', []);
  const m3 = await mapa(eng, 'English Project', [node('E', 'Step Echo', eng.email)]);
  expect(!!m1.id && !!m2.id && !!m3.id, 'projects exist');
  const status = async (who, map, id) => (await api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: who.token })).json.nodes.find((n) => n.id === id).data;

  // ---------- forging ----------
  // rule = null | { match(rq) → bool, status (0 = cut the connection), body, delay (ms) }
  const forgeOn = async (page) => {
    const state = { rule: null, hits: 0 };
    await page.setRequestInterception(true);
    page.on('request', (rq) => {
      const r = state.rule;
      if (r && r.match(rq)) {
        state.hits++;
        const answer = () => {
          if (!r.status) { rq.abort('connectionfailed').catch(() => {}); return; }
          rq.respond({ status: r.status, contentType: 'application/json', body: JSON.stringify(r.body || { status: r.status, message: PB[r.status] || '', data: {} }) }).catch(() => {});
        };
        // `delay` (ms) keeps the request on its way — room for a second action before the failure lands
        if (r.delay) setTimeout(answer, r.delay); else answer();
        return;
      }
      rq.continue().catch(() => {});
    });
    return state;
  };
  // a step saved from a row: the targeted route — and the old whole-project PATCH, which the client
  // falls back to when the route answers a bare 404 (a server that does not have it)
  const mapSave = (rq) => (rq.method() === 'PATCH' && /\/api\/collections\/goalmaps\/records\//.test(rq.url()))
    || (rq.method() === 'POST' && /\/api\/kb\/node-update$/.test(rq.url()));
  const signIn = async (page, who, url, lang = 'cs') => {
    await page.evaluateOnNewDocument((t, rec, l) => {
      localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: rec }));
      localStorage.setItem('kb-lang', l);
    }, who.token, who.record, lang);
    await page.goto(url, { waitUntil: 'networkidle2' });
    await sleep(1500);
  };
  const toasts = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="toast-viewport"] > *')].map((el) => ({
    text: (el.innerText || '').replace(/\s+/g, ' ').trim(), retry: !!el.querySelector('[data-testid="failure-retry"]'),
  })));
  const waitToast = async (page, re, timeout = 8000) => { const t0 = Date.now(); for (;;) { const t = (await toasts(page)).find((x) => re.test(x.text)); if (t) return t; if (Date.now() - t0 > timeout) return null; await sleep(150); } };
  const clearToasts = async (page) => { const t0 = Date.now(); while ((await toasts(page)).length && Date.now() - t0 < 9000) await sleep(300); };
  const rowHandle = (page, title) => page.evaluateHandle((t) => {
    const leafs = [...document.querySelectorAll('span, p, div')].filter((el) => el.children.length === 0 && (el.textContent || '').trim() === t);
    for (const el of leafs) {
      let p = el.parentElement;
      for (let i = 0; i < 6 && p; i++, p = p.parentElement) if (p.querySelector('button[aria-label]') && p.querySelectorAll('button').length <= 8) return p;
    }
    return null;
  }, title);
  const rowClick = async (page, title, label) => {
    const row = await rowHandle(page, title);
    if (!row.asElement()) return false;
    const b = await row.asElement().$(`button[aria-label="${label}"]`);
    if (!b) return false;
    await b.click();
    return true;
  };
  const planTomorrow = async (page, title, plan = 'Naplánovat, kdy to řešit', tomorrow = 'Zítra') => {
    if (!(await rowClick(page, title, plan))) return false;
    await sleep(300);
    const row = await rowHandle(page, title);
    const item = await row.asElement().evaluateHandle((r, t) => [...r.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === t) || null, tomorrow);
    if (!item.asElement()) return false;
    await item.asElement().click();
    return true;
  };

  const { page, novaStranka } = await H.browser({ konzole: false });
  const F = await forgeOn(page);
  await signIn(page, jana, `${inst.base}/`);

  console.log('== 1) My day: four kinds of failure, four different sentences ==');
  {
    // a) the server fails
    F.rule = { match: mapSave, status: 500 }; F.hits = 0;
    expect(await rowClick(page, 'Krok Alfa', 'Hotovo'), 'click „Hotovo“ while the server answers 500');
    const t500 = await waitToast(page, /Akce se nepovedla/);
    expect(!!t500 && /Na serveru se něco pokazilo\. Zkuste to za chvíli znovu\./.test(t500.text), `500 → „${t500 && t500.text}“`);
    expect(!!t500 && !ENGLISH.test(t500.text), 'no PocketBase English in the message');
    expect(!!t500 && t500.retry, 'the message offers „Zkusit znovu“');
    expect((await status(jana, m1, 'A')).status === 'todo', 'the step is NOT done on the server');
    // "Try again" repeats the same action — now it goes through
    F.rule = null;
    await page.click('[data-testid="failure-retry"]');
    // the red message closes WITH the click — it used to hang 2–3 s under the green one (wave 1 review)
    await sleep(200);
    const stale = (list) => list.filter((x) => x.retry || /Akce se nepovedla/.test(x.text));
    expect(stale(await toasts(page)).length === 0, 'the failure message is gone right after the click on „Zkusit znovu“');
    const okToast = await waitToast(page, /Označeno jako hotové/);
    expect(!!okToast, '„Zkusit znovu“ repeats the action: „Označeno jako hotové“');
    expect(stale(await toasts(page)).length === 0, 'and no red message sits under the green one');
    expect((await status(jana, m1, 'A')).status === 'done', 'and now the step IS done on the server');
    await clearToasts(page);

    // b) no answer at all
    F.rule = { match: mapSave, status: 0 };
    expect(await planTomorrow(page, 'Krok Beta'), 'plan › „Zítra“ with the connection cut');
    const t0 = await waitToast(page, /Akce se nepovedla/);
    expect(!!t0 && /Server neodpověděl\. Zkontrolujte připojení a zkuste to znovu\./.test(t0.text), `no answer → „${t0 && t0.text}“`);
    expect(!!t0 && t0.retry && !ENGLISH.test(t0.text), 'with „Zkusit znovu“ and without English');
    await page.keyboard.press('Escape');
    await clearToasts(page);

    // c) refusals: permission × gone
    F.rule = { match: mapSave, status: 403 };
    expect(await planTomorrow(page, 'Krok Beta'), 'plan › „Zítra“ refused with 403');
    const t403 = await waitToast(page, /Akce se nepovedla/);
    expect(!!t403 && /K této akci nemáte oprávnění\./.test(t403.text) && !ENGLISH.test(t403.text), `403 → „${t403 && t403.text}“`);
    expect(!!t403 && !t403.retry, 'a refusal offers NO „Zkusit znovu“ (it would not help)');
    await page.keyboard.press('Escape');
    await clearToasts(page);
    F.rule = { match: mapSave, status: 404 };
    expect(await planTomorrow(page, 'Krok Beta'), 'plan › „Zítra“ refused with 404');
    const t404 = await waitToast(page, /Akce se nepovedla/);
    expect(!!t404 && /Tato položka už neexistuje, nebo k ní nemáte přístup\./.test(t404.text) && !ENGLISH.test(t404.text), `404 → „${t404 && t404.text}“`);
    await page.keyboard.press('Escape');
    await clearToasts(page);

    // c2) the REAL answers of this server, word for word (wave 1 review: "Request entity too
    // large." went to the screen in English — the Czech sentence showed only without a body)
    const real413 = await fetch(`${inst.base}/api/collections/buffer_nodes/records`, { method: 'POST', headers: { Authorization: jana.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'x'.repeat(40 * 1024 * 1024) }) })
      .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) })).catch((e) => ({ status: 0, body: {}, error: String(e) }));
    expect(real413.status === 413 && typeof real413.body.message === 'string' && real413.body.message.length > 0, `the real server refuses 40 MB with 413 and an English sentence („${real413.body.message}“ ${real413.error || ''})`);
    const real404 = await api('GET', '/api/collections/goalmaps/records/neexistuje00000', { token: jana.token });
    expect(real404.status === 404 && typeof real404.json.message === 'string' && real404.json.message.length > 0, `the real server answers a missing record with 404 and an English sentence („${real404.json.message}“)`);
    const realSeen = [];
    for (const [st, body, want] of [
      [413, real413.status === 413 ? real413.body : { status: 413, message: 'Request entity too large.', data: {} }, /Odesílaný obsah je příliš velký\./],
      [404, real404.status === 404 ? real404.json : { status: 404, message: 'The requested resource wasn\'t found.', data: {} }, /Tato položka už neexistuje, nebo k ní nemáte přístup\./],
      [409, { status: 409, message: 'Conflict.', data: {} }, /Mezitím to změnil někdo jiný\./],
    ]) {
      F.rule = { match: mapSave, status: st, body };
      expect(await planTomorrow(page, 'Krok Beta'), `plan › „Zítra“ answered with the server's own ${st} („${body.message}“)`);
      const t = await waitToast(page, /Akce se nepovedla/);
      realSeen.push(t ? t.text : '');
      expect(!!t && want.test(t.text), `${st} → the Czech sentence for the status: „${t && t.text}“`);
      expect(!!t && !t.text.includes(body.message) && !ENGLISH.test(t.text) && !/[A-Za-z]{4,} [a-z]{4,} [a-z]{3,} [a-z]{4,}/.test(t.text.replace(/Akce se nepovedla/, '').normalize('NFD').replace(/[^\x00-\x7f]/g, '#')), `${st}: the server's raw English sentence is NOT on the screen`);
      await page.keyboard.press('Escape');
      await clearToasts(page);
    }

    // d) a sentence written by OUR server passes word for word
    const OURS = 'Vlastní věta serveru číslo 7391.';
    F.rule = { match: mapSave, status: 400, body: { status: 400, message: OURS, data: {} } };
    expect(await planTomorrow(page, 'Krok Beta'), 'plan › „Zítra“ refused with our own sentence');
    const tOwn = await waitToast(page, /Akce se nepovedla/);
    expect(!!tOwn && tOwn.text.includes(OURS), `our server's sentence is shown unchanged → „${tOwn && tOwn.text}“`);
    await page.keyboard.press('Escape');
    F.rule = null;
    const texts = [t500, t0, t403, t404].map((t) => (t ? t.text : ''));
    expect(new Set(texts).size === 4, 'four different failures read as four different sentences');
    expect(!(await status(jana, m1, 'B')).plannedOn, 'none of the refused plans was saved');
    await clearToasts(page);
  }

  console.log('== 2) „Vrátit“ that fails ==');
  {
    expect(await rowClick(page, 'Krok Beta', 'Hotovo'), 'tick „Krok Beta“');
    const done = await waitToast(page, /Označeno jako hotové/);
    expect(!!done, 'ticked, the message offers „Vrátit“');
    F.rule = { match: mapSave, status: 500 };
    const undo = await page.evaluateHandle(() => [...document.querySelectorAll('[data-testid="toast-viewport"] button')].find((b) => (b.innerText || '').trim() === 'Vrátit') || null);
    await undo.asElement().click();
    const t = await waitToast(page, /Vrácení se nepovedlo/);
    expect(!!t && /Na serveru se něco pokazilo/.test(t.text) && !ENGLISH.test(t.text), `a failed undo is said: „${t && t.text}“`);
    F.rule = null;
    expect((await status(jana, m1, 'B')).status === 'done', 'the step stays done on the server — and the person knows');
    await clearToasts(page);
  }

  console.log('== 3) delete project that fails ==');
  {
    await H.appDialogy(page);
    F.rule = { match: (rq) => rq.method() === 'DELETE' && /goalmaps\/records\//.test(rq.url()), status: 500 }; F.hits = 0;
    const card = await page.evaluateHandle(() => {
      const h = [...document.querySelectorAll('h3, h2, a, span, div')].find((el) => el.children.length === 0 && (el.textContent || '').trim() === 'Projekt Na Smazani');
      let p = h && h.parentElement;
      for (let i = 0; i < 8 && p; i++, p = p.parentElement) { const b = p.querySelector('button[aria-label="Smazat"]'); if (b) return b; }
      return null;
    });
    expect(!!card.asElement(), 'the project card has the bin');
    await card.asElement().click();
    const t = await waitToast(page, /Smazání se nepovedlo/);
    expect(F.hits === 1 && !!t && /Na serveru se něco pokazilo/.test(t.text), `a failed delete is said: „${t && t.text}“`);
    const still = await page.evaluate(() => document.body.innerText.includes('Projekt Na Smazani'));
    expect(still, 'the card stays');
    F.rule = null;
    await clearToasts(page);
  }

  console.log('== 4) new idea that fails ==');
  {
    const toggle = await page.$('[data-testid="buffer-toggle"]');
    if (toggle) { await toggle.click(); await sleep(600); }
    const input = await page.$('[data-testid="buffer-panel"] input[placeholder="Nový nápad…"]');
    expect(!!input, 'the buffer panel is open with the field for a new idea');
    F.rule = { match: (rq) => rq.method() === 'POST' && /buffer_nodes\/records/.test(rq.url()), status: 0 };
    await input.type('Napad ktery neprojde');
    await page.keyboard.press('Enter');
    const t = await waitToast(page, /Uložení se nepovedlo/);
    expect(!!t && /Server neodpověděl/.test(t.text), `a failed idea is said, with the reason: „${t && t.text}“`);
    const kept = await page.$eval('[data-testid="buffer-panel"] input[placeholder="Nový nápad…"]', (i) => i.value);
    expect(kept === 'Napad ktery neprojde', 'the text stays in the field');
    F.rule = null;
    const n = (await api('GET', '/api/collections/buffer_nodes/records', { token: jana.token })).json.totalItems;
    expect(n === 0, 'no idea was created');
    await clearToasts(page);
  }

  console.log('== 5) language switch that fails is put back ==');
  {
    F.rule = { match: (rq) => rq.method() === 'PATCH' && /users\/records\//.test(rq.url()), status: 500 }; F.hits = 0;
    await page.click('[data-user-menu]');
    await page.waitForSelector('[role="menuitem"]', { timeout: 5000 });
    const item = await page.evaluateHandle(() => [...document.querySelectorAll('[role="menuitem"]')].find((el) => (el.innerText || '').trim() === 'English') || null);
    expect(!!item.asElement(), 'the menu offers „English“');
    await item.asElement().click();
    const t = await waitToast(page, /Nastavení se nepodařilo uložit|The setting could not be saved/, 10000);
    expect(F.hits >= 1 && !!t, `the failed save of the language is said: „${t && t.text}“`);
    await sleep(1500);
    const nav = await page.evaluate(() => document.body.innerText);
    expect(/Projekty/.test(nav) && !/\bProjects\b/.test(nav), 'the interface is back in Czech (it used to stay English until the reload)');
    expect(!!t && /Nastavení se nepodařilo uložit/.test(t.text) && /Na serveru se něco pokazilo/.test(t.text) && !/Something failed/.test(t.text), 'and the whole message is Czech — the title and the reason');
    const title = await page.evaluate(() => { const el = [...document.querySelectorAll('[data-testid="toast-viewport"] > * .font-semibold')].find((x) => /Nastavení se nepodařilo/.test(x.textContent || '')); return el ? el.textContent : ''; });
    expect(title === 'Nastavení se nepodařilo uložit', `a title carries no full stop (the catalogue key has one): „${title}“`);
    F.rule = null;
    const acc = (await api('GET', `/api/collections/users/records/${jana.id}`, { token: jana.token })).json;
    expect(acc.language === 'cs', 'the account keeps Czech');
    await clearToasts(page);
  }

  console.log('== 5b) two quick language switches that BOTH fail end at the account\'s language ==');
  {
    // The race of analysis 5, wave 1: cs → en → cs while both saves are still on their way, then
    // both fail. Each failure used to put back "the language before ITS click": the second one put
    // the screen back to English — the choice the server had refused a moment earlier.
    const pick = async (label) => {
      await page.click('[data-user-menu]');
      await page.waitForSelector('[role="menuitem"]', { timeout: 5000 });
      const item = await page.evaluateHandle((l) => [...document.querySelectorAll('[role="menuitem"]')].find((el) => (el.innerText || '').trim() === l) || null, label);
      if (!item.asElement()) return false;
      await item.asElement().click();
      return true;
    };
    F.rule = { match: (rq) => rq.method() === 'PATCH' && /users\/records\//.test(rq.url()), status: 500, delay: 4000 }; F.hits = 0;
    const t0 = Date.now();
    expect(await pick('English'), 'first click: „English“ (the save is on its way)');
    await page.waitForFunction(() => /\bProjects\b/.test(document.body.innerText), { timeout: 3000 }).catch(() => {});
    expect(/\bProjects\b/.test(await page.evaluate(() => document.body.innerText)), 'the interface switched to English at once');
    expect(await pick('Česky'), 'second click: „Česky“ — before the first save failed');
    while (F.hits < 2 && Date.now() - t0 < 3500) await sleep(50);
    const sentAt = Date.now() - t0;
    expect(F.hits === 2 && sentAt < 3500, `both saves were sent before the first failure landed (${F.hits} sent, ${sentAt} ms of 4000)`);
    await sleep(4000 - (Date.now() - t0) + 3000); // both failures land and their reverts finish
    const nav = await page.evaluate(() => document.body.innerText);
    expect(/Projekty/.test(nav) && !/\bProjects\b/.test(nav), 'after both failures the interface is Czech — what the account has — not the refused English');
    expect((await page.evaluate(() => localStorage.getItem('kb-lang'))) === 'cs', 'and the remembered language is Czech too');
    F.rule = null;
    const acc = (await api('GET', `/api/collections/users/records/${jana.id}`, { token: jana.token })).json;
    expect(acc.language === 'cs', 'the account keeps Czech');
    await clearToasts(page);
  }

  console.log('== 5c) bell: a failed „mark all as read“ does not wipe out what arrived meanwhile ==');
  {
    const su = await inst.superuser();
    const notify = (text) => api('POST', '/api/collections/notifications/records', { token: su, body: { user: jana.id, type: 'map_shared', text, map: m1.id, count: 1, read: false, dedup_key: '' } });
    expect((await notify('Zprava jedna')).status === 200 && (await notify('Zprava dva')).status === 200, 'two unread notifications exist');
    const bell = () => page.evaluate(() => {
      const b = document.querySelector('button[title="Notifikace"]');
      const items = [...document.querySelectorAll('[data-testid^="bell-item-"]')].map((el) => ({ text: (el.querySelector('span.block') || {}).textContent || '', read: el.className.includes('opacity-60') }));
      return { badge: b ? (b.innerText || '').trim() : null, open: !!document.querySelector('[role="menu"]'), items };
    });
    const waitBell = async (fn, timeout = 8000) => { const t0 = Date.now(); for (;;) { const b = await bell(); if (fn(b)) return b; if (Date.now() - t0 > timeout) return b; await sleep(150); } };
    // a fresh load of the page: the bell reads the list and the count from the server
    await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
    let b = await waitBell((x) => x.badge === '2');
    expect(b.badge === '2', `the bell counts them (badge „${b.badge}“)`);
    await page.click('button[title="Notifikace"]');
    b = await waitBell((x) => x.open && x.items.length === 2);
    expect(b.items.length === 2 && b.items.every((i) => !i.read), 'the open bell lists both as unread');
    F.rule = { match: (rq) => rq.method() === 'POST' && /\/api\/kb\/notifications\/read-all/.test(rq.url()), status: 500, delay: 3500 }; F.hits = 0;
    const all = await page.evaluateHandle(() => [...document.querySelectorAll('[role="menu"] button')].find((x) => /Označit vše přečtené/.test(x.innerText || '')) || null);
    expect(!!all.asElement(), 'the bell offers „Označit vše přečtené“');
    await all.asElement().click();
    b = await waitBell((x) => x.badge === '' && x.items.every((i) => i.read), 2000);
    expect(F.hits === 1 && b.badge === '' && b.items.length === 2 && b.items.every((i) => i.read), 'marked at once on the screen (the request is still on its way)');
    // a third notification arrives while the request is on its way
    expect((await notify('Zprava tri')).status === 200, 'meanwhile a third notification arrives');
    // (realtime may or may not show it before the failure lands — the check below must hold either way)
    const t = await waitToast(page, /Akce se nepovedla/, 8000);
    expect(!!t && /Na serveru se něco pokazilo/.test(t.text), `then the failure lands and is said: „${t && t.text}“`);
    await sleep(1500);
    b = await bell();
    if (!b.open) { await page.click('button[title="Notifikace"]'); b = await waitBell((x) => x.open && x.items.length > 0); }
    expect(b.items.length === 3 && b.items.some((i) => i.text === 'Zprava tri'), `the third notification is STILL listed — the list was loaded again, not put back from the old snapshot (${b.items.map((i) => i.text).join(' · ')})`);
    expect(b.items.every((i) => !i.read) && b.badge === '3', `and the bell shows what the server has: three unread (badge „${b.badge}“, read: ${b.items.filter((i) => i.read).length})`);
    F.rule = null;
    const srv = (await api('GET', `/api/collections/notifications/records?filter=${encodeURIComponent('read=false')}`, { token: jana.token })).json.totalItems;
    expect(srv === 3, `the server really has three unread (${srv})`);
    await page.keyboard.press('Escape');
    await clearToasts(page);
  }

  console.log('== 6) forgot password on an outage ==');
  {
    const su = await inst.superuser();
    const s = await api('PATCH', '/api/settings', { token: su, body: { smtp: { enabled: true, host: '127.0.0.1', port: 9, tls: false } } });
    expect(s.status === 200, 'the instance has e-mail switched on (so the page offers the form)');
    const anon = await novaStranka();
    const FA = await forgeOn(anon);
    await anon.evaluateOnNewDocument(() => { localStorage.setItem('kb-lang', 'cs'); });
    await anon.goto(`${inst.base}/forgot-password`, { waitUntil: 'networkidle2' });
    await anon.waitForSelector('#email', { timeout: 10000 });
    const reset = (rq) => rq.method() === 'POST' && /request-password-reset/.test(rq.url());
    FA.rule = { match: reset, status: 0 };
    await anon.type('#email', 'jana@fail.cz');
    await anon.click('button[type="submit"]');
    await anon.waitForSelector('[data-testid="forgot-error"]', { timeout: 8000 }).catch(() => {});
    let text = await anon.evaluate(() => document.body.innerText);
    expect(/Server neodpověděl\. Zkontrolujte připojení a zkuste to znovu\./.test(text), 'outage: the page says the request was NOT sent');
    expect(!/brzy obdržíte odkaz/.test(text), 'and does not promise a link');
    expect(!!(await anon.$('#email')), 'the form stays, so it can be sent again');
    // a refusal still shows the neutral success (the page must not tell whether the account exists)
    FA.rule = { match: reset, status: 400 };
    await anon.click('button[type="submit"]');
    await sleep(1500);
    text = await anon.evaluate(() => document.body.innerText);
    expect(/brzy obdržíte odkaz/.test(text) && !ENGLISH.test(text), 'a refusal (4xx) still shows the neutral „if the account exists…“');
    await anon.close();
  }

  console.log('== 7) an English account reads English ==');
  {
    const ep = await novaStranka();
    const FE = await forgeOn(ep);
    await signIn(ep, eng, `${inst.base}/`, 'en');
    FE.rule = { match: mapSave, status: 404 };
    expect(await planTomorrow(ep, 'Step Echo', 'Plan when to do it', 'Tomorrow'), 'plan › „Tomorrow“ refused with 404');
    const t = await waitToast(ep, /Action failed/);
    expect(!!t && /This item no longer exists, or you do not have access to it\./.test(t.text), `→ „${t && t.text}“`);
    expect(!!t && !ENGLISH.test(t.text) && !/[ěščřžýáíéů]/i.test(t.text), 'our English sentence — not PocketBase\'s, not Czech');
    await ep.close();
  }

  console.log('== 8) lite ==');
  {
    const phone = await H.browser({ mobil: true, konzole: false });
    const FL = await forgeOn(phone.page);
    const m4 = await mapa(jana, 'Projekt Lite', [node('L', 'Krok Lima', jana.email)]);
    await signIn(phone.page, jana, `${inst.base}/lite`);
    await sleep(1000);
    FL.rule = { match: mapSave, status: 500 };
    const tap = async (label) => { const row = await rowHandle(phone.page, 'Krok Lima'); const b = await row.asElement().$(`button[aria-label="${label}"]`); await b.tap(); };
    await tap('Hotovo');
    // one title on the computer and on the phone (it used to be „Akci se nepodařilo provést“ here)
    const t500 = await waitToast(phone.page, /Akce se nepovedla/);
    expect(!!t500 && /Na serveru se něco pokazilo/.test(t500.text) && t500.retry, `lite, 500 → „${t500 && t500.text}“ + „Zkusit znovu“`);
    await clearToasts(phone.page);
    FL.rule = { match: mapSave, status: 0 };
    await tap('Hotovo');
    const t0 = await waitToast(phone.page, /Akce se nepovedla/);
    expect(!!t0 && /Server neodpověděl/.test(t0.text), `lite, no answer → „${t0 && t0.text}“`);
    expect(!!t500 && !!t0 && t500.text !== t0.text, 'lite: two different failures, two different sentences (it used to be one for everything)');
    FL.rule = null;
    await phone.page.click('[data-testid="failure-retry"]');
    await sleep(200);
    expect(!(await toasts(phone.page)).some((x) => x.retry || /Akce se nepovedla/.test(x.text)), 'lite: the failure message closes with the tap on „Zkusit znovu“');
    const okT = await waitToast(phone.page, /Označeno jako hotové/);
    expect(!!okT && (await status(jana, m4, 'L')).status === 'done', 'lite: „Zkusit znovu“ finishes the action');
  }
}, { nazev: 'UI FAILURE MESSAGES' });
