// UI: closing the assistant in the simplified view loses nothing (code analysis 6, F3-01).
//
// On a phone the assistant covers the whole screen, so people close it to look something up and come
// back. In the simplified view closing used to unmount the panel: the text being written, the attached
// file and the voice memo were gone, the first reply of a new conversation never got its place in the
// panel and an ordered page was never written. Now the first tap mounts the panel and it stays —
// closed it draws nothing: no focus, nothing for a screen reader, no requests, no microphone.
//
// The model and the speech recognition are mocks.
const H = require('./_harness');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { expect, sleep } = H;

const JANA = 'jana@e2e.cz';
const DRAFT = 'Objednat kování na kuchyň a zavolat Dvořákovým';

// ---- mock of the model: a queue of answers, each with its own delay ----
const queue = [];
const calls = [];
const answers = (...a) => { queue.length = 0; queue.push(...a); };
const text = (s, delay = 0) => ({ content: s, delay });
const tool = (name, args, delay = 0) => ({ tool_calls: [{ function: { name, arguments: args } }], delay });
const model = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
  calls.push(JSON.parse(body || '{}'));
  const a = queue.shift() || text('(empty queue)');
  const message = { role: 'assistant', content: a.content || '' };
  if (a.tool_calls) message.tool_calls = a.tool_calls;
  setTimeout(() => res.end(JSON.stringify({ message, prompt_eval_count: 10, eval_count: 5, done: true, done_reason: 'stop' })), a.delay || 0);
};
const transcripts = [];
const whisper = (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  transcripts.push(req.url);
  res.end(JSON.stringify({ text: 'zítra objednat dřevo' }));
};
// one page with one line of text — enough for the app's PDF reader
const pdf = (line) => {
  const stream = `BT /F1 14 Tf 20 100 Td (${line}) Tj ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  return `${out}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
};

H.beh(async () => {
  const mock = await H.httpMock(model);
  const speech = await H.httpMock(whisper);
  const inst = await H.startInstance({ slug: 'ui-lite-draft', addHostGateway: true, env: {
    KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0, KB_AI_MAX_PER_HOUR: 600,
    KB_TRANSCRIBE_PROVIDER: 'openai', KB_TRANSCRIBE_URL: `${speech.base}/v1/audio/transcriptions`, KB_TRANSCRIBE_MODEL: 'whisper-1',
  } });
  await inst.register(JANA, { full_name: 'Jana Dvořáková', name: 'Jana Dvořáková' });
  const auth = (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: JANA, password: H.PW } })).json;
  await inst.api('POST', '/api/collections/goalmaps/records', { token: auth.token, body: { title: 'Kuchyň', edges: [{ id: 'e1', source: 'root', target: 'n1' }], nodes: [
    { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', title: 'Kuchyň', apexText: 'Kuchyň', status: 'todo' } },
    { id: 'n1', type: 'goalNode', position: { x: 0, y: 300 }, data: { nodeType: 'text', title: 'Zaměřit linku', status: 'todo', owner: JANA } }] } });

  const { page, chyby: errors } = await H.browser({ mobil: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  await page.evaluateOnNewDocument(() => {
    // the page's clock can be moved to the next day; microphones and sounds are watched
    const Real = Date;
    window.__shift = 0;
    // eslint-disable-next-line no-global-assign
    Date = class extends Real {
      constructor(...a) { if (a.length === 0) super(Real.now() + window.__shift); else super(...a); }
      static now() { return Real.now() + window.__shift; }
    };
    window.__sounds = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...a) { window.__sounds += 1; return play.apply(this, a); };
    window.__tracks = [];
    if (navigator.mediaDevices) {
      const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (...a) => { const s = await ask(...a); window.__tracks.push(...s.getTracks()); return s; };
    }
  });
  await page.goto(`${inst.base}/api/health`, { waitUntil: 'domcontentloaded' }); // the same origin without the app
  await page.evaluate((a) => {
    localStorage.setItem('pocketbase_auth', JSON.stringify({ token: a.token, record: a.record }));
    localStorage.setItem('kb-mode', 'lite');
    localStorage.setItem(`kb-relax-rano:${a.record.id}`, new Date().toLocaleDateString('en-CA'));
  }, auth);
  const requests = [];
  page.on('request', (r) => { if (/\/api\/(kb\/chat|collections\/ai_)/.test(r.url())) requests.push(`${r.method()} ${r.url().replace(inst.base, '')}`); });

  const id = (t) => `[data-testid="${t}"]`;
  const there = async (t) => !!(await page.$(id(t)));
  const wait = (t, ms = 10000) => page.waitForSelector(id(t), { visible: true, timeout: ms }).then(() => true).catch(() => false);
  const gone = (t, ms = 5000) => page.waitForSelector(id(t), { hidden: true, timeout: ms }).then(() => true).catch(() => false);
  const open = async () => { await page.click(id('lite-asistent')); const ok = await wait('chat-panel'); await sleep(400); return ok; };
  const close = async () => { await page.click(id('chat-zavrit')); await gone('chat-panel'); await sleep(300); };
  const value = () => page.$eval(id('chat-input'), (el) => el.value).catch(() => null);
  const panelText = () => page.$eval(id('chat-panel'), (el) => el.innerText).catch(() => '');
  const says = (s, ms = 15000) => H.waitFor(async () => (await panelText()).includes(s), { timeout: ms }).then(() => true).catch(() => false);
  const ask = async (s) => { await page.click(id('chat-input')); await page.keyboard.type(s); await page.keyboard.press('Enter'); };
  const pages = async () => (await inst.api('GET', '/api/kb/chat/stranky', { token: auth.token })).json.stranky || [];
  const panelChunk = () => page.evaluate(() => performance.getEntriesByType('resource').some((r) => /AsistentPanel-[^/]*\.js/.test(r.name)));

  console.log('== before the first tap nothing of the assistant is loaded ==');
  await page.goto(`${inst.base}/lite`, { waitUntil: 'networkidle2' });
  expect(await wait('lite-asistent'), 'the header has the Assistant button');
  await sleep(1000);
  expect(!(await panelChunk()) && requests.length === 0 && !(await there('chat-panel')), `no panel, no code of it, no request (${requests.join(', ') || 'none'})`);

  console.log('== a message being written and an attached file ==');
  await open();
  if (await there('chat-porada-ne')) await page.click(id('chat-porada-ne')); // declined for today — see the last part
  const file = path.join(os.tmpdir(), `kb-lite-${process.pid}.pdf`);
  fs.writeFileSync(file, pdf('Cenik kovani 2026'));
  await (await page.$(id('chat-obrazek-input'))).uploadFile(file);
  expect(await wait('chat-pdf-priloha', 20000), 'a PDF is attached');
  await page.click(id('chat-input'));
  await page.keyboard.type(DRAFT);
  requests.length = 0;
  await close();
  // what a closed panel leaves behind on the page: nothing at all
  const leftovers = await page.evaluate(() => ({ elements: [...document.querySelectorAll('[data-testid^="chat-"]')].map((e) => e.dataset.testid), focus: document.activeElement === document.body ? 'body' : document.activeElement?.dataset.testid }));
  expect(leftovers.elements.length === 0, `closed: nothing of the panel is on the page (${leftovers.elements.join(', ') || 'nothing'})`);
  expect(['body', 'lite-asistent'].includes(leftovers.focus), `the focus is back on the page (${leftovers.focus})`);
  const read = JSON.stringify(await page.accessibility.snapshot({ interestingOnly: false }));
  expect(!read.includes(DRAFT) && !read.includes('Cenik') && !read.includes('kb-lite-') && read.includes('Zaměřit linku'), 'a screen reader reads the list, not the closed panel');
  const stops = [];
  for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); stops.push(await page.evaluate(() => document.activeElement?.closest('[data-testid^="chat-"]') ? 'panel' : 'list')); }
  expect(!stops.includes('panel'), 'the Tab key does not get into it either');
  await sleep(3000);
  expect(requests.length === 0, `closed it asks the server for nothing (${requests.join(', ') || 'none'})`);
  await open();
  expect(await value() === DRAFT, `opened again: the message is still there (${await value()})`);
  expect(await there('chat-pdf-priloha'), 'and so is the file');
  await page.goBack(); // the phone's Back closes the panel, not the page
  expect(await gone('chat-panel') && /\/lite/.test(page.url()), 'the phone\'s Back closes the assistant');
  await sleep(300);
  await open();
  expect(await value() === DRAFT && await there('chat-pdf-priloha'), 'after Back everything is still there too');
  answers(text('MAM-CENIK.'));
  await page.click(id('chat-send'));
  await says('MAM-CENIK');
  const sent = JSON.stringify((calls[calls.length - 1] || {}).messages || []);
  expect(sent.includes(DRAFT) && sent.includes('Cenik kovani 2026'), 'and it can be sent: the assistant got the message and the text of the file');

  console.log('== closed while waiting for the first reply of a new conversation ==');
  await page.click(id('chat-novy'));
  await sleep(300);
  const before = await page.evaluate(() => localStorage.getItem('kb-chat-id'));
  answers(text('PRVNI-ODPOVED: začněte zaměřením.', 3500));
  await ask('Čím mám dnes začít?');
  expect(!before && await wait('chat-thinking', 5000), 'a new conversation, the assistant is thinking');
  await close();
  const known = await H.waitFor(() => page.evaluate(() => localStorage.getItem('kb-chat-id')), { timeout: 9000 }).catch(() => '');
  expect(!!known, `the reply came and the app knows its conversation (${known || 'nothing'})`);
  await open();
  expect(await says('PRVNI-ODPOVED', 4000) && (await panelText()).includes('Čím mám dnes začít?'), 'opened again: the question and the reply are in the panel');

  console.log('== closed and opened again before the reply comes ==');
  answers(text('DRUHA-ODPOVED.', 4500));
  await ask('A co potom?');
  await wait('chat-thinking', 5000);
  await close();
  await open();
  expect(await there('chat-thinking'), 'the panel says that the assistant is still thinking');
  expect(await says('DRUHA-ODPOVED', 9000), 'and the reply shows up without closing it once more');

  console.log('== a page ordered from the assistant is written even with the panel closed ==');
  await page.click(id('chat-novy'));
  await sleep(300);
  answers(tool('create_page', { title: 'Nabídka kuchyně', brief: 'Jedna strana pro zákazníka.', content: 'Kuchyň na míru, 120 000 Kč.' }, 2500), text('Stránku píšu.'),
    text('```html\n<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>Nabídka</title></head><body><h1>Nabídka kuchyně</h1></body></html>\n```'));
  await ask('Udělej mi prezentaci pro zákazníka');
  await wait('chat-thinking', 5000);
  await close();
  const written = await H.waitFor(async () => (await pages()).find((p) => p.stav === 'hotovo'), { timeout: 15000 }).catch(() => null);
  expect(!!written, `the page is written (${written ? 'hotovo' : ((await pages())[0] || {}).stav || 'no page'})`);

  console.log('== a voice memo ==');
  await open();
  await page.click(id('chat-novy'));
  await wait('chat-hlas');
  await page.click(id('chat-hlas'));
  expect(await wait('chat-hlas-pruh'), 'recording');
  await sleep(2200);
  await close();
  const mic = await page.evaluate(() => window.__tracks.map((t) => t.readyState));
  expect(mic.length === 1 && mic[0] === 'ended', `closing the panel turns the microphone off (${mic.join(', ')})`);
  await sleep(1500);
  expect(transcripts.length === 0, `the memo does not leave on its own (${transcripts.length})`);
  await open();
  const strip = await page.$eval(id('chat-hlas-neodeslano'), (el) => el.innerText.replace(/\s+/g, ' ')).catch(() => '');
  expect(/Hlasovka neodešla \(0:0[12]\)/.test(strip), `opened again: the memo waits in the strip (${strip || 'nothing'})`);
  answers(text('HLASOVKA-PRIJATA.'));
  if (strip) await page.click(id('chat-hlas-znovu'));
  expect(await says('zítra objednat dřevo', 10000) && await says('HLASOVKA-PRIJATA'), 'Try again sends it and the assistant answers');
  expect(await page.evaluate(() => window.__sounds) === 0, 'and all that time no sound was played');

  console.log('== things worked out at opening are still worked out at every opening ==');
  await close();
  await page.evaluate(() => { window.__shift = 24 * 3600 * 1000; }); // the app stayed open on the phone until the next day
  await open();
  await page.click(id('chat-novy'));
  expect(await wait('chat-porada-nabidka', 4000), 'the next day the morning briefing is offered again');
  await page.evaluate(() => { window.__shift = 0; });

  console.log('== the full app and back: closed again, nothing loads until the next tap ==');
  await close();
  await page.click(id('lite-to-full-top'));
  await page.waitForFunction(() => !/\/lite/.test(location.pathname), { timeout: 10000 });
  await sleep(1500);
  requests.length = 0;
  await page.goBack();
  await page.waitForFunction(() => /\/lite/.test(location.pathname), { timeout: 10000 });
  await wait('lite-asistent');
  await sleep(2000);
  expect(!(await there('chat-panel')) && requests.length === 0, `back in the simplified view: no panel and no request of it (${requests.join(', ') || 'none'})`);

  fs.unlinkSync(file);
  expect(errors.length === 0, `no console errors (${errors.slice(0, 3).join(' | ')})`);
}, { nazev: 'UI-LITE-ASSISTANT-DRAFT' });
