// UI: a reply that comes back after the person has gone to another conversation leaves them there
// (code analysis 6, F3-03).
//
// A reply takes tens of seconds. Whoever meanwhile opened another conversation, or started a new one,
// used to be pulled back to the old one when the reply came — with the text they were writing still in
// the field, so Enter sent it to the wrong conversation. Now the panel stays where the person is; the
// reply waits in its conversation and what it did (idea stash, an ordered page) still takes effect.
//
// The model is a mock that answers by the text of the message.
const H = require('./_harness');
const { expect, sleep } = H;

const JANA = 'jana@e2e.cz';
const SLOW = 4000;
const mock = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
  const b = JSON.parse(body || '{}');
  const messages = b.messages || [];
  const last = messages.map((m) => m.role).lastIndexOf('user');
  const user = last >= 0 ? String(messages[last].content || '') : '';
  const tools = messages.slice(last + 1).filter((m) => m.role === 'tool').length;
  const message = { role: 'assistant', content: 'RYCHLA-ODPOVED.' };
  const tool = (name, args) => { message.content = ''; message.tool_calls = [{ function: { name, arguments: args } }]; };
  let delay = 0;
  if (!b.tools && /html/i.test(JSON.stringify(messages))) message.content = '```html\n<!doctype html><html lang="cs"><head><title>S</title></head><body><h1>Nabídka</h1></body></html>\n```'; // the page writer
  else if (/SPADNI/.test(user)) { setTimeout(() => { res.statusCode = 500; res.end('{"error":"model down"}'); }, SLOW); return; }
  else if (/DOKUMENT/.test(user)) { if (tools) message.content = 'DOKUMENT-HOTOV.'; else tool('draft_text', { kind: 'note', title: 'Starý dokument', text: 'Text starého dokumentu.' }); }
  else if (/KARTA/.test(user)) { if (tools) { message.content = 'PO-KARTE.'; delay = tools > 1 || /confirmed|created|done|hotovo/i.test(JSON.stringify(messages.slice(last))) ? SLOW : 0; } else tool('create_project', { title: 'Projekt z karty', goal: 'Cíl', outline: [{ title: 'První úkol' }] }); }
  else if (/ZASOBNIK/.test(user)) { delay = tools ? 0 : SLOW; if (tools) message.content = 'NAPAD-ZAPSAN.'; else tool('add_idea', { title: 'Koupit lepidlo' }); }
  else if (/TMAVY/.test(user)) { delay = tools ? 0 : SLOW; if (tools) message.content = 'PREPNUTO.'; else tool('set_theme', { theme: 'dark' }); }
  else if (/STRANKA/.test(user)) { delay = tools ? 0 : SLOW; if (tools) message.content = 'STRANKU-PISU.'; else tool('create_page', { title: 'Nabídka', brief: 'Jedna strana.', content: 'Kuchyň 120 000 Kč.' }); }
  else if (/POMALU/.test(user)) { delay = SLOW; message.content = 'POMALA-ODPOVED.'; }
  setTimeout(() => res.end(JSON.stringify({ message, prompt_eval_count: 10, eval_count: 5, done: true, done_reason: 'stop' })), delay);
};

H.beh(async () => {
  const llm = await H.httpMock(mock);
  const inst = await H.startInstance({ slug: 'ui-chat-switch', addHostGateway: true, env: {
    KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: llm.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0, KB_AI_MAX_PER_HOUR: 600,
  } });
  await inst.register(JANA, { full_name: 'Jana Dvořáková', name: 'Jana Dvořáková' });
  const auth = (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: JANA, password: H.PW } })).json;
  const J = auth.token;
  const say = async (message, chat_id) => (await inst.api('POST', '/api/kb/chat', { token: J, body: { message, chat_id } })).json.chat;
  const ALFA = await say('Alfa: první dotaz');
  const BETA = await say('Beta: připrav DOKUMENT');
  const GAMA = await say('Gama: třetí rozhovor');
  expect(!!ALFA.id && BETA.messages.some((m) => (m.karty || []).some((k) => k.doc_id)), 'three conversations; Beta holds an older document');
  const stored = async (id) => ((await inst.api('GET', `/api/kb/chat/detail/${id}`, { token: J })).json.chat || { messages: [] }).messages.map((m) => String(m.content || ''));
  const conversations = async () => (await inst.api('GET', '/api/kb/chat/seznam', { token: J })).json.chats || [];

  const { page, chyby: errors } = await H.browser();
  await page.goto(`${inst.base}/api/health`, { waitUntil: 'domcontentloaded' }); // the same origin without the app
  await page.evaluate((a, open) => {
    localStorage.setItem('pocketbase_auth', JSON.stringify({ token: a.token, record: a.record }));
    localStorage.setItem('kb-mode', 'full'); localStorage.setItem('kb-chat-open', '1'); localStorage.setItem('kb-chat-id', open);
    localStorage.setItem(`kb-relax-rano:${a.record.id}`, new Date().toLocaleDateString('en-CA'));
  }, auth, ALFA.id);
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });

  const id = (t) => `[data-testid="${t}"]`;
  const there = async (t) => !!(await page.$(id(t)));
  const wait = (t, ms = 10000) => page.waitForSelector(id(t), { visible: true, timeout: ms }).then(() => true).catch(() => false);
  const until = (fn, ms = 10000) => H.waitFor(fn, { timeout: ms }).then(() => true).catch(() => false);
  const panel = () => page.$eval(id('chat-zpravy'), (el) => el.innerText).catch(() => '');
  const current = () => page.evaluate(() => localStorage.getItem('kb-chat-id') || '');
  const field = () => page.$eval(id('chat-input'), (el) => el.value).catch(() => null);
  const idle = () => until(async () => !(await there('chat-thinking')), 15000).then(() => sleep(700));
  const type = async (s) => { await page.click(id('chat-input')); await page.keyboard.type(s); };
  const send = async (s) => { await type(s); await page.keyboard.press('Enter'); await wait('chat-thinking', 5000); };
  const clear = async () => { await page.click(id('chat-input'), { clickCount: 3 }); await page.keyboard.press('Backspace'); };
  const pick = async (c) => { // from the list of conversations
    if (!(await there('chat-rozhovory'))) await page.click(id('chat-historie'));
    await page.waitForSelector(`${id('chat-rozhovory-polozka')}[data-id="${c}"]`, { visible: true, timeout: 5000 });
    await page.click(`${id('chat-rozhovory-polozka')}[data-id="${c}"]`);
    await until(async () => (await current()) === c && (await there('chat-zpravy')), 5000);
    await sleep(300);
  };
  const fresh = async () => { await page.click(id('chat-novy')); await sleep(400); };

  await wait('chat-input');
  expect(await until(async () => (await panel()).includes('Alfa: první dotaz')), 'the panel is open with Alfa');

  console.log('== another conversation opened from the list while waiting ==');
  await send('Alfa: POMALU');
  await pick(BETA.id);
  await type('Zpráva pro Betu');
  await idle();
  expect(await current() === BETA.id && (await panel()).includes('Beta: připrav DOKUMENT') && !(await panel()).includes('POMALA-ODPOVED'), 'the reply came and Beta is still on screen');
  expect(await field() === 'Zpráva pro Betu', `with the text being written (${await field()})`);
  expect(!(await there('chat-dokumenty')), 'Beta\'s old document does not open by itself');
  await page.keyboard.press('Enter');
  await sleep(500);
  await idle();
  expect((await stored(BETA.id)).includes('Zpráva pro Betu') && !(await stored(ALFA.id)).includes('Zpráva pro Betu'), 'Enter sends it to Beta, not to Alfa');
  await pick(ALFA.id);
  expect((await panel()).includes('POMALA-ODPOVED'), 'the reply waits in Alfa');

  console.log('== "New conversation" while waiting ==');
  await clear();
  await send('Alfa: POMALU podruhé');
  await fresh();
  await type('Zpráva do nového');
  await idle();
  expect(await current() === '' && !(await panel()).includes('Alfa'), `the new conversation stays on screen (${(await panel()).slice(0, 60).replace(/\s+/g, ' ')})`);
  await page.keyboard.press('Enter');
  await sleep(500);
  await idle();
  const own = await current();
  expect(!!own && own !== ALFA.id && !(await stored(ALFA.id)).includes('Zpráva do nového') && (await stored(own))[0] === 'Zpráva do nového', 'the message starts its own conversation');

  console.log('== from a new conversation to another new one (neither has an id yet) ==');
  await fresh();
  await send('Zpráva první POMALU');
  await fresh();
  await idle();
  expect(await current() === '' && !(await panel()).includes('Zpráva první'), 'the empty conversation stays on screen');
  await page.click(id('chat-historie'));
  expect(await until(() => page.evaluate(() => [...document.querySelectorAll('[data-testid="chat-rozhovory-polozka"]')].some((e) => e.innerText.includes('Zpráva první'))), 4000), 'the answered one is in the list of conversations');
  await page.click(id('chat-rozhovory-zpet'));

  console.log('== away and back again before the reply ==');
  await pick(ALFA.id);
  await send('Alfa: POMALU potřetí');
  await pick(BETA.id);
  await pick(ALFA.id);
  await idle();
  expect(await current() === ALFA.id && (await panel()).split('POMALA-ODPOVED').length === 4, `the reply shows up in Alfa at once (${(await panel()).split('POMALA-ODPOVED').length - 1} of 3)`);

  console.log('== the reply fails ==');
  await send('Alfa: SPADNI');
  await pick(BETA.id);
  await idle();
  expect(await current() === BETA.id && (await panel()).includes('Beta: připrav DOKUMENT'), 'Beta stays on screen');
  expect(!(await there('chat-chyba')), 'and carries no error of another conversation');

  console.log('== the server refuses the message: the text is not lost ==');
  await pick(ALFA.id);
  await page.setRequestInterception(true);
  let next = 'refuse'; // what happens to the next request of the given kind
  let slowId = '';
  page.on('request', (r) => {
    if (r.isInterceptResolutionHandled()) return;
    const post = r.method() === 'POST' && r.url().endsWith('/api/kb/chat');
    if (post && next === 'refuse') {
      next = '';
      setTimeout(() => r.respond({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Vyčerpali jste hodinový strop AI.', code: 'ai_rate' }) }).catch(() => {}), 2500);
    } else if ((post && next === 'hold') || (slowId && r.url().endsWith(`/chat/detail/${slowId}`))) {
      next = ''; slowId = '';
      setTimeout(() => r.continue().catch(() => {}), 2500);
    } else r.continue().catch(() => {});
  });
  await send('Alfa: odmítnutá zpráva');
  await fresh();
  await idle();
  expect(await current() === '' && await field() === 'Alfa: odmítnutá zpráva', `the text is back in the field and the person stays in the new conversation (${await field()})`);
  expect(/strop/.test(await page.$eval(id('chat-chyba'), (el) => el.innerText).catch(() => '')), 'and the panel says why');
  await clear();

  console.log('== what the reply did takes effect all the same ==');
  await page.evaluate(() => { window.__stash = 0; window.addEventListener('kb-buffer-changed', () => { window.__stash += 1; }); });
  await fresh();
  await send('Zpráva ZASOBNIK');
  await pick(BETA.id);
  await idle();
  expect(await page.evaluate(() => window.__stash) > 0, 'an idea saved to the stash is announced to the open page');
  const dark = () => page.evaluate(() => document.documentElement.classList.contains('dark'));
  const wasDark = await dark();
  await fresh();
  await send('Zpráva: přepni na TMAVY režim');
  await pick(BETA.id);
  await idle();
  expect(!wasDark && await dark() && await current() === BETA.id, `the dark mode the assistant reports as switched is really on (${wasDark ? 'dark' : 'light'} → ${(await dark()) ? 'dark' : 'light'})`);
  await fresh();
  await send('Zpráva: udělej prezentaci STRANKA');
  await pick(BETA.id);
  const pages = async () => (await inst.api('GET', '/api/kb/chat/stranky', { token: J })).json.stranky || [];
  expect(await until(async () => (await pages()).some((p) => p.stav === 'hotovo'), 15000), `an ordered page is written (${((await pages())[0] || {}).stav || 'no page'})`);
  expect(await current() === BETA.id && !(await there('chat-dokumenty')), 'and nothing opens over Beta');

  console.log('== a guide, then another conversation ==');
  await idle();
  await fresh();
  next = 'hold'; // the first message of this guide is put together by the server at once
  await page.click(id('chat-chip-porada'));
  await wait('chat-thinking', 5000);
  await pick(BETA.id);
  await idle();
  expect(await current() === BETA.id && (await panel()).includes('Beta: připrav DOKUMENT'), 'the guide\'s first message does not replace Beta');
  expect((await conversations()).some((c) => c.mode === 'porada'), 'it waits in its own conversation');

  console.log('== a card confirmed, then another conversation ==');
  await fresh();
  await type('Zpráva KARTA');
  await page.keyboard.press('Enter');
  expect(await wait('chat-akce-ano', 10000), 'a card to confirm');
  await idle();
  await page.click(id('chat-akce-ano'));
  await wait('chat-thinking', 5000);
  await pick(BETA.id);
  await idle();
  expect(await current() === BETA.id, 'Beta stays on screen');
  expect(!(await there('chat-dokumenty')), 'and its old document does not open by itself');

  console.log('== two conversations picked quickly: the last one wins ==');
  slowId = ALFA.id;
  await page.click(id('chat-historie'));
  await page.waitForSelector(`${id('chat-rozhovory-polozka')}[data-id="${ALFA.id}"]`, { visible: true, timeout: 5000 });
  await page.click(`${id('chat-rozhovory-polozka')}[data-id="${ALFA.id}"]`);
  await sleep(150);
  await pick(GAMA.id);
  await sleep(3000);
  expect(await current() === GAMA.id && (await panel()).includes('Gama: třetí rozhovor'), 'the slower first one does not cover it');

  const unexpected = errors.filter((e) => !/status of (429|500|502|503)/.test(e));
  expect(unexpected.length === 0, `no console errors (${unexpected.slice(0, 3).join(' | ')})`);
}, { nazev: 'UI-CHAT-SWITCH-CONVERSATION' });
