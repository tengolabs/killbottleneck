// The assistant in the Everyday view (/base, Dec 2026) — click suite (Puppeteer, 1400×900) against a FAKE model
// (an ollama queue as in ui-lite-asistent.js).
//  · a question from a project's box reaches the model with the place: "in Everyday, in the project …" — the model
//    must not send the person to the map canvas, which they do not see there (chat.js kdeJe)
//  · "switch me to Expert": a card to confirm → Expert opens and STAYS. "/" picks the view from the account, so an
//    account still saying Everyday when the screen moves would send the person straight back (useAsistentChat.js
//    aplikujKlienta; the dialog of the purpose had such a bounce, PurposeDialog.jsx)
//  · and back from Expert's side panel: "back to Everyday" → /base, the account says base
//  · closing the panel loses nothing (F3-01, as Focus — ui-lite-assistant-draft.js): the text being written stays, a reply
//    that comes while it is closed gets its place, closed it leaves nothing on the page
// Run: KB_TEST_IMAGE=… node product/tests/ui-base-asistent.js
const H = require('./_harness');
const { expect, sleep } = H;
const BASE_CS = require('../frontend/src/i18n/cs/base.json');

const fronta = [];
const volani = [];
const nastroj = (name, args) => ({ tool_calls: [{ function: { name, arguments: args } }] });
const text = (s, delay = 0) => ({ content: s, delay });
const mockHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
  const b = JSON.parse(body);
  volani.push(b);
  const o = fronta.shift() || text('(fronta prázdná)');
  const message = { role: 'assistant', content: o.content || '' };
  if (o.tool_calls) message.tool_calls = o.tool_calls;
  const out = JSON.stringify({ message, prompt_eval_count: 100, eval_count: 20, done: true });
  if (o.delay) setTimeout(() => res.end(out), o.delay); else res.end(out);
};
const lastUserText = () => {
  for (let i = volani.length - 1; i >= 0; i--) {
    const u = (volani[i].messages || []).filter((m) => m.role === 'user').pop();
    if (u) return String(u.content || '');
  }
  return '';
};

H.beh(async () => {
  const mock = await H.httpMock(mockHandler);
  const inst = await H.startInstance({ slug: 'ui-base-asistent', addHostGateway: true, env: {
    KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0,
  } });
  await inst.register('jana@example.com', { name: 'Jana Dvořáková' });
  const A = await inst.login('jana@example.com');
  const meId = (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'jana@example.com', password: H.PW } })).json.record.id;
  // Everyday on the account — what the level switch writes
  expect((await inst.api('PATCH', `/api/collections/users/records/${meId}`, { token: A, body: { ui_level: 'base' } })).status === 200, '(seed) the account is in Everyday');
  const auth = (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'jana@example.com', password: H.PW } })).json;
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: {
    title: 'Stěhování skladu', nodes: [
      { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Sklad v nové hale', title: 'Sklad v nové hale', status: 'todo' } },
      { id: 'n1', type: 'goalNode', position: { x: 0, y: 700 }, data: { title: 'Objednat stěhováky', status: 'todo', owner: 'jana@example.com' } },
    ], edges: [{ id: 'e1', source: 'root', target: 'n1' }] } })).json;
  expect(!!map.id, '(seed) a project');
  const level = async () => (await inst.api('GET', `/api/collections/users/records/${meId}`, { token: A })).json.ui_level;

  const { page, chyby } = await H.browser({});
  await page.evaluateOnNewDocument((token, record) => {
    localStorage.setItem('pocketbase_auth', JSON.stringify({ token, record }));
    localStorage.setItem('kb-lang', 'cs');
  }, auth.token, auth.record);
  const shown = (sel, timeout = 15000) => page.waitForSelector(sel, { visible: true, timeout }).then(() => true, () => false);
  const atPath = (re, timeout = 15000) => page.waitForFunction((src) => new RegExp(src).test(location.pathname), { timeout }, re.source).then(() => true, () => false);
  const panelText = () => page.evaluate(() => document.querySelector('[data-testid="chat-panel"]')?.innerText || '');
  const waitText = async (s, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if ((await panelText()).includes(s)) return true; await sleep(300); } return false; };
  // the path has to hold: a bounce back to Everyday comes within a moment of the first render
  const staysAt = async (re, ms = 2500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (!re.test(new URL(page.url()).pathname)) return false; await sleep(150); } return true; };
  const say = async (s) => { await page.click('[data-testid="chat-input"]'); await page.keyboard.type(s); await page.keyboard.press('Enter'); };

  console.log('== a question from the project: the model knows it is Everyday and which project ==');
  await page.goto(`${inst.base}/base/p/${map.id}`, { waitUntil: 'networkidle2' });
  expect(await shown('[data-testid="zb-composer"]'), 'the project opens in Everyday');
  const entry = await page.evaluate(() => document.querySelector('[data-testid="zb-nav-ai"]')?.innerText || '');
  expect(entry.includes(BASE_CS.nav.assistantSub), `with a working AI the entry offers what it does (${entry.replace(/\s+/g, ' ')})`);
  fronta.push(text('ZAKLAD-ODPOVED.'));
  await page.click('[data-testid="zb-mode-ai"]');
  await page.type('[data-testid="zb-input"]', 'Co mám udělat jako první?');
  await page.keyboard.press('Enter');
  expect(await waitText('ZAKLAD-ODPOVED.'), 'the answer is in the panel');
  const q = lastUserText();
  expect(/^\[Uživatel je právě v Základu v projektu „Stěhování skladu“ \(úkoly vidí jako odsazený seznam, pod ním Dění; mapu tu nevidí/.test(q),
    `the model got the place: Everyday and the project (${q.slice(0, 110)})`);

  console.log('== closing the panel loses nothing (F3-01, as Focus) ==');
  {
    const DRAFT = 'Objednat stěhováky na pátek a zavolat panu Dvořákovi';
    const value = () => page.$eval('[data-testid="chat-input"]', (el) => el.value).catch(() => null);
    const closePanel = async () => {
      await page.click('[data-testid="chat-zavrit"]');
      return page.waitForSelector('[data-testid="chat-panel"]', { hidden: true, timeout: 5000 }).then(() => true, () => false);
    };
    const openPanel = async () => { await page.click('[data-testid="zb-nav-ai"]'); return shown('[data-testid="chat-panel"]', 8000); };
    await page.click('[data-testid="chat-input"]');
    await page.keyboard.type(DRAFT);
    const closed = await closePanel();
    const left = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="chat-"]')].map((e) => e.dataset.testid));
    expect(closed && left.length === 0, `closed: nothing of the panel is on the page (${left.join(', ') || 'nothing'})`);
    expect(await openPanel() && (await value()) === DRAFT, `opened again from the left list: the text being written is still there (${await value()})`);
    fronta.push(text('ODPOVED-PO-ZAVRENI.', 2500));
    await page.click('[data-testid="chat-send"]');
    await closePanel();
    await sleep(4000);
    expect(await openPanel() && await waitText('ODPOVED-PO-ZAVRENI.', 6000) && (await panelText()).includes(DRAFT),
      'a reply that came while it was closed is in the panel, under the question');
  }

  console.log('== "switch me to Expert": a card, then Expert opens and stays ==');
  fronta.length = 0; // an answer the part above left unused (when it fails) must not answer this one
  fronta.push(nastroj('set_preference', { co: 'level', hodnota: 'full' }));
  await say('Přepni mě do Expertu');
  expect(await shown('[data-testid="chat-akce"][data-stav="ceka"]'), 'a card to confirm');
  const popis = await page.$eval('[data-testid="chat-akce"][data-stav="ceka"]', (el) => el.innerText).catch(() => '');
  expect(/Přepnout do zobrazení Expert/.test(popis) && /ikona vrstev/.test(popis), `the card says what happens and the way back (${popis.replace(/\s+/g, ' ').slice(0, 120)})`);
  expect(/^\/base\//.test(new URL(page.url()).pathname) && (await level()) === 'base', 'nothing changed before the answer');
  fronta.push(text('Přepnuto.'));
  await page.click('[data-testid="chat-akce-ano"]');
  const inExpert = await atPath(/^\/$/);
  expect(inExpert && await staysAt(/^\/$/), `Expert opened and stays (${new URL(page.url()).pathname})`);
  expect(await shown('[data-testid="level-switch"]'), 'the Expert header with the view switch');
  expect((await level()) === 'full', 'the account says Expert');

  console.log('== and back from Expert\'s side panel ==');
  if (!(await shown('[data-testid="chat-panel"]', 3000))) await page.click('[data-testid="chat-toggle"]');
  expect(await shown('[data-testid="chat-panel"]'), 'the side panel');
  fronta.push(nastroj('set_preference', { co: 'level', hodnota: 'base' }));
  await say('Vrať mě do Základu');
  expect(await shown('[data-testid="chat-akce"][data-stav="ceka"]'), 'a card to confirm');
  fronta.push(text('Zpět v Základu.'));
  await page.click('[data-testid="chat-akce"][data-stav="ceka"] [data-testid="chat-akce-ano"]');
  expect(await atPath(/^\/base/) && await staysAt(/^\/base/), `Everyday opened and stays (${new URL(page.url()).pathname})`);
  expect(await shown('[data-testid="zb-side"]'), 'the Everyday list');
  expect((await level()) === 'base', 'the account says Everyday');

  console.log('== the side panel left open in Expert closes on the way to Everyday ==');
  // Richard 24 Dec 2026 ("7. ano"): on a wide window the panel opened in Expert stayed open over Everyday after the
  // switch — Everyday shares Expert's saved open state (kb-chat-open) and only a phone closed it on arrival. A switch
  // made by the assistant itself keeps it (the person is talking to it, the part above).
  const panelOpen = () => page.evaluate(() => { const el = document.querySelector('[data-testid="chat-panel"]'); return !!el && el.getBoundingClientRect().width > 0; });
  const savedOpen = () => page.evaluate(() => localStorage.getItem('kb-chat-open'));
  const panelGone = async (ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (!(await panelOpen())) return true; await sleep(200); } return false; };
  await page.click('[data-testid="zb-level"]');
  expect(await shown('[data-testid="zb-level-full"]'), 'the Everyday level menu');
  await page.click('[data-testid="zb-level-full"]');
  expect(await atPath(/^\/$/) && await shown('[data-testid="level-switch"]'), `Expert by the level menu (${new URL(page.url()).pathname})`);
  if (!(await panelOpen())) await page.click('[data-testid="chat-toggle"]');
  expect(await shown('[data-testid="chat-panel"]') && (await savedOpen()) === '1', 'the side panel is open in Expert');
  await page.click('[data-testid="level-switch"]');
  expect(await shown('[data-testid="zb-level-base"]'), 'the view switch of the Expert header');
  await page.click('[data-testid="zb-level-base"]');
  expect(await atPath(/^\/base/) && await shown('[data-testid="zb-side"]'), `Everyday by the view switch (${new URL(page.url()).pathname})`);
  expect(await panelGone() && (await savedOpen()) === '0', `the panel closed on the switch to Everyday (open: ${await panelOpen()}, saved: ${await savedOpen()})`);

  // a visit of the map from Everyday ("Open the map") and "Back to Everyday" from its bar
  await page.goto(`${inst.base}/base/p/${map.id}`, { waitUntil: 'networkidle2' });
  expect(await shown('[data-testid="zb-open-map"]'), 'the project in Everyday');
  await page.click('[data-testid="zb-open-map"]');
  if (await shown('[data-testid="zb-map-go"]', 4000)) await page.click('[data-testid="zb-map-go"]');
  expect(await shown('[data-testid="base-navsteva-zpet"]'), 'the visit of the map with the bar back');
  // the map editor has no app header: the panel opens from its tab on the edge of the screen
  if (!(await panelOpen()) && await shown('[data-testid="chat-tab"]', 5000)) await page.click('[data-testid="chat-tab"]');
  expect(await shown('[data-testid="chat-panel"]'), 'the side panel opened during the visit');
  await page.click('[data-testid="base-navsteva-zpet"]');
  expect(await atPath(/^\/base/) && await panelGone(), `"Back to Everyday" leaves the panel closed (${new URL(page.url()).pathname})`);

  expect(chyby.length === 0, `no console errors (${chyby.slice(0, 3).join(' | ')})`);
}, { nazev: 'UI-BASE-ASISTENT' });
