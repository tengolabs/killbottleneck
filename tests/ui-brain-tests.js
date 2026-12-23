// Brain zone TESTS (18 Nov 2026) — click suite (Puppeteer) against a MOCKED ollama: "test osobnosti" typed to the assistant
// opens the zone on the Tests tab without the model; four cards; a test page
// loads in the iframe, its result (debug API of the page) is saved on the server and the result screen shows the SERVER's
// big5 scores; reasoning shows parts and the band; the work style can be shown to the team and the other member's shared
// roles appear; a failed save offers "Try again"; the tab survives F5; browser back leaves the result; games still work;
// the page served by the instance passes its self-test in both languages; phone width without horizontal scrolling;
// console clean.
const H = require('./_harness');
const { expect, sleep } = H;
const T = require('../server/pb_hooks/brain-tests.js');

const fronta = [];
const mockHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
  JSON.parse(body);
  const o = fronta.shift() || { content: '(empty queue)' };
  res.end(JSON.stringify({ message: { role: 'assistant', content: o.content || '' }, prompt_eval_count: 100, eval_count: 20, done: true }));
};

H.beh(async () => {
  const mock = await H.httpMock(mockHandler);
  const inst = await H.startInstance({ slug: 'ui-brain-tests', addHostGateway: true, env: { KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0 } });
  await inst.register('admin@example.com', { name: 'Petr Novák' });
  await inst.register('jana@example.com', { name: 'Jana Malá' });
  const A = await inst.login('admin@example.com');
  const J = await inst.login('jana@example.com');

  const { page, chyby } = await H.browser();
  await page.evaluateOnNewDocument((tk) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); }, A);
  const cekej = async (sel, ms = 10000) => page.waitForSelector(sel, { timeout: ms }).then(() => true).catch(() => false);
  const atr = (sel, a) => page.evaluate((s, x) => document.querySelector(s)?.getAttribute(x), sel, a);
  const testFrame = () => page.frames().find((f) => /\/brain\/tests\.html/.test(f.url()));
  const klik = async (sel) => { await page.waitForSelector(sel, { timeout: 10000 }); await page.$eval(sel, (e) => e.scrollIntoView({ block: 'center' })); await sleep(200); await page.click(sel); };
  // open a test from its card, reload the page inside the frame with the debug API and finish it
  const projdi = async (id, opts) => {
    await klik(`[data-testid="brain-test-zacit-${id}"]`);
    expect(await cekej(`[data-testid="brain-vrstva"][data-hra="test"][data-test="${id}"][data-nacteno="1"]`, 15000), `${id}: the test page loaded in the zone`);
    let fr = testFrame();
    await fr.evaluate(() => { location.replace(location.href + '&debug'); });  // replace: no history entry (back must reach our guards)
    await sleep(1500);
    fr = testFrame();
    const ok = !!fr && (await fr.evaluate(() => typeof window.brainTest === 'object'));
    if (ok) await fr.evaluate((o) => window.brainTest.finish(o), opts || {});
    return ok;
  };

  console.log('== "test osobnosti" opens the Tests tab next to the chat, no model ==');
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await (await page.$('[data-testid="chat-tab"]')).click();
  expect(await cekej('[data-testid="chat-input"]'), 'panel open');
  if (await page.$('[data-testid="chat-porada-ne"]')) await page.click('[data-testid="chat-porada-ne"]');
  const pred = fronta.length;
  await page.click('[data-testid="chat-input"]'); await page.keyboard.type('test osobnosti'); await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="brain-vrstva"][data-rozlozeni="vedle"][data-zalozka="tests"]', 10000), 'the zone opened on the Tests tab');
  expect(fronta.length === pred, 'the words did not reach the model');
  expect(await cekej('[data-testid="brain-testy"]', 10000), 'the list of tests is shown');
  const karty = await page.$$eval('[data-testid^="brain-test-karta-"]', (els) => els.map((e) => e.getAttribute('data-testid').replace('brain-test-karta-', '')));
  expect(karty.join() === 'big5,reason,eq,work', `four test cards (${karty.join()})`);
  expect((await page.$$('[data-testid^="brain-test-zacit-"]')).length === 4 && !(await page.$('[data-testid^="brain-test-pripravujeme-"]')), 'every test can be started (no "coming soon")');
  expect(await atr('[data-testid="brain-zalozka-testy"]', 'aria-selected') === 'true', 'the Tests tab is selected');

  console.log('== personality: the page result is saved, the screen shows the server\'s scores ==');
  expect(await projdi('big5', { likert: 5 }), 'big5: debug API of the page available');
  expect(await cekej('[data-testid="brain-test-vysledek"][data-test="big5"]', 15000), 'big5: the result screen opened after the save');
  const cekane = T.scoreBig5(Array(50).fill(5));
  const hodnoty = {};
  for (const d of T.BIG5_DIMS) hodnoty[d] = Number(await atr(`[data-testid="brain-big5-${d}"]`, 'data-hodnota'));
  expect(T.BIG5_DIMS.every((d) => hodnoty[d] === cekane[d]), `big5: the meters show the server's scores, reverse items included (${JSON.stringify(hodnoty)} = ${JSON.stringify(cekane)})`);
  {
    const rows = (await inst.api('GET', '/api/kb/brain/test/history', { token: A })).json.tests.big5;
    expect(rows.length === 1 && rows[0].scores.O === cekane.O, 'big5: one finished attempt on the server');
  }
  expect(await atr('[data-testid="brain-vrstva"]', 'data-vysledek-testu') === 'big5', 'the zone says which result is open');
  // browser back: leaves the result (back to the list), the zone stays
  await page.goBack();
  expect(await cekej('[data-testid="brain-testy"]', 5000) && !!(await page.$('[data-testid="brain-vrstva"]')), 'browser back: from the result to the list, the zone stays open');
  expect(await cekej('[data-testid="brain-test-posledni-big5"]', 5000), 'the card shows the last result');

  console.log('== ✕ in a result or a running test goes back to the list of tests, the zone stays (Richard 10 Dec 2026) ==');
  await klik('[data-testid="brain-test-vysledek-big5"]');
  expect(await cekej('[data-testid="brain-test-vysledek"][data-test="big5"]', 5000), 'the result opened from the card');
  await klik('[data-testid="brain-konec"]');
  expect(await cekej('[data-testid="brain-vrstva"][data-hra="hub"][data-zalozka="tests"]', 5000) && await cekej('[data-testid="brain-testy"]', 5000), '✕ in the result: back on the Tests tab, the zone stays open');
  await klik('[data-testid="brain-test-zacit-reason"]');
  expect(await cekej('[data-testid="brain-vrstva"][data-test="reason"][data-nacteno="1"]', 15000), 'a test running');
  await klik('[data-testid="brain-konec"]');
  expect(await cekej('[data-testid="brain-vrstva"][data-hra="hub"][data-zalozka="tests"]', 5000) && await cekej('[data-testid="brain-testy"]', 5000), '✕ in a running test: back on the Tests tab, the zone stays open');

  console.log('== a failed save offers "Try again"; the second attempt shows the change since last time ==');
  await klik('[data-testid="brain-test-zacit-big5"]');
  expect(await cekej('[data-testid="brain-vrstva"][data-test="big5"][data-nacteno="1"]', 15000), 'big5 again: the page loaded');
  {
    let fr = testFrame();
    await fr.evaluate(() => { location.replace(location.href + '&debug'); });  // replace: no history entry (back must reach our guards)
    await sleep(1500);
    fr = testFrame();
    await page.setOfflineMode(true);
    await fr.evaluate(() => window.brainTest.finish({ likert: 3 }));
    expect(await cekej('[data-testid="brain-test-ukladam"][data-chyba="1"]', 10000), 'offline: "could not be saved" with a retry button');
    // the answers stay in the browser until the server has them — under THIS account (checkup 10 Dec 2026)
    const meId = (await inst.api('POST', '/api/collections/users/auth-refresh', { token: A })).json.record.id;
    const progressKey = `brain-test-big5:${meId}`;
    const kept = await page.evaluate((k) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v && Array.isArray(v.values) ? v.values.filter((x) => x != null).length : 0; } catch { return 0; } }, progressKey);
    expect(kept === 50, `a failed save keeps the 50 answers in the browser, under the account (${progressKey}: ${kept})`);
    expect(await page.evaluate(() => !Object.keys(localStorage).some((k) => k === 'brain-test-big5')), 'no progress key without an account id');
    await page.setOfflineMode(false);
    await sleep(500);
    await page.click('[data-testid="brain-test-znovu-ulozit"]');
    expect(await cekej('[data-testid="brain-test-vysledek"][data-test="big5"]', 15000), 'online again: "Try again" saves it and shows the result');
    expect(await page.evaluate((k) => localStorage.getItem(k) === null, progressKey), 'saved: the progress in the browser is gone');
    expect(Number(await atr('[data-testid="brain-big5-O"]', 'data-hodnota')) === 50, 'the new result (all "half and half" → 50)');
    expect(await cekej('[data-testid="brain-test-zmena"]', 3000) && await cekej('[data-testid="brain-test-historie"][data-pocet="1"]', 3000), 'change since last time and one earlier attempt are shown');
  }
  await klik('[data-testid="brain-test-zpet"]');

  console.log('== reasoning: parts and the band ==');
  expect(await projdi('reason', { right: true }), 'reason: debug API available');
  expect(await cekej('[data-testid="brain-test-vysledek"][data-test="reason"]', 15000), 'reason: result screen');
  expect(Number(await atr('[data-testid="brain-reason-celkem"]', 'data-hodnota')) === 24 && Number(await atr('[data-testid="brain-reason-matrix"]', 'data-hodnota')) === 8,
    'reason: all right → 24 of 24, 8 in the picture part');
  await klik('[data-testid="brain-test-zpet"]');

  console.log('== emotional intelligence: faces, situations, self-view ==');
  expect(await projdi('eq', { likert: 4, right: true }), 'eq: debug API available');
  expect(await cekej('[data-testid="brain-test-vysledek"][data-test="eq"]', 15000), 'eq: result screen');
  expect(Number(await atr('[data-testid="brain-eq-faces"]', 'data-hodnota')) === 18 && Number(await atr('[data-testid="brain-eq-situations"]', 'data-hodnota')) === 10,
    'eq: all right → 18 faces, 10 situations');
  {
    const self = Number(await atr('[data-testid="brain-eq-self"]', 'data-hodnota'));
    expect(self === 50, `eq: "rather yes" to everything (8 reverse keyed of 16) → 50 % (${self})`);
    const r = (await inst.api('GET', '/api/kb/brain/test/history', { token: A })).json.tests.eq[0];
    expect(r && r.scores.faces === 18 && r.scores.self === 50, 'eq: stored on the server');
  }
  // every face photo the page can show is served by the instance
  for (const f of ['f01', 'f11', 'f21']) {
    const res = await fetch(`${inst.base}/brain/faces/${f}.webp`);
    expect(res.status === 200 && /image\/webp/.test(res.headers.get('content-type') || ''), `faces/${f}.webp is served as image/webp (${res.status} ${res.headers.get('content-type')})`);
  }
  await klik('[data-testid="brain-test-zpet"]');

  console.log('== work style: roles, sharing with the team ==');
  expect(await projdi('work', { likert: 4, pair: 1 }), 'work: debug API available');
  expect(await cekej('[data-testid="brain-test-vysledek"][data-test="work"]', 15000), 'work: result screen');
  expect((await page.$$('[data-testid^="brain-work-hlavni-"]')).length === 2 && (await page.$$('[data-testid^="brain-work-osa-"]')).length === 4, 'work: two main roles and four axes');
  expect(Number(await atr('[data-testid="brain-work-osa-pace"]', 'data-hodnota')) === 100, 'work: every second option → the axis at the right end');
  expect(await atr('[data-testid="brain-work-sdileni"]', 'data-sdili') === '0' && await cekej('[data-testid="brain-work-tym"][data-pocet="0"]', 5000), 'not shared yet; nobody in the team shares');
  // Jana shares her work style through the API (she is the other member of the instance)
  {
    const s = await inst.api('POST', '/api/kb/brain/test/start', { token: J, body: { test: 'work', tzOffset: 60 } });
    await inst.api('POST', '/api/kb/brain/test/finish', { token: J, body: { id: s.json.id, answers: { likert: Array.from({ length: 30 }, (_, i) => (i % 6 === 3 ? 5 : 2)), choice: Array(8).fill(0) }, tzOffset: 60 } });
    await inst.api('POST', '/api/kb/brain/test/share', { token: J, body: { shared: true } });
  }
  await page.click('[data-testid="brain-work-sdilet"]');
  expect(await cekej('[data-testid="brain-work-sdileni"][data-sdili="1"]', 10000), 'the switch: the team sees my roles');
  expect(await cekej('[data-testid="brain-work-tym"][data-pocet="2"]', 10000), 'the team list shows Jana and me');
  {
    const lide = await page.$$eval('[data-testid="brain-work-tym-clovek"]', (els) => els.map((e) => e.textContent));
    expect(lide.some((x) => /Jana Malá/.test(x) && /Tmelič/.test(x)) && lide.some((x) => /\(vy\)/.test(x)), `names and main roles (${lide.join(' | ')})`);
  }
  const jTeam = (await inst.api('GET', '/api/kb/brain/test/team', { token: J })).json;
  expect(jTeam.people.length === 2, 'Jana sees my shared roles too');
  await page.click('[data-testid="brain-work-sdilet"]');
  expect(await cekej('[data-testid="brain-work-sdileni"][data-sdili="0"]', 10000), 'stop showing');
  await sleep(500);
  expect((await inst.api('GET', '/api/kb/brain/test/team', { token: J })).json.people.length === 1, 'Jana no longer sees me');

  console.log('== the tab survives F5; games still work ==');
  await page.reload({ waitUntil: 'networkidle2' });
  if (!(await page.$('[data-testid="chat-brain-toggle"]'))) { await (await page.$('[data-testid="chat-tab"]')).click(); await cekej('[data-testid="chat-brain-toggle"]'); }
  await page.click('[data-testid="chat-brain-toggle"]');
  expect(await cekej('[data-testid="brain-vrstva"][data-zalozka="tests"]', 10000) && await cekej('[data-testid="brain-testy"]', 10000), 'after F5 the zone opens on the Tests tab again');
  await page.click('[data-testid="brain-zalozka-hry"]');
  expect(await cekej('[data-testid="brain-hub"]', 10000) && await cekej('[data-testid="brain-zalozky"]', 3000), 'the Games tab shows the games with the same switch on top');

  console.log('== "Otevři mi test pracovního stylu" (a chip the assistant itself suggests) opens the Tests tab too ==');
  await page.click('[data-testid="brain-konec"]');
  await page.waitForSelector('[data-testid="brain-vrstva"]', { hidden: true, timeout: 5000 }).catch(() => {});
  await page.evaluate((k) => { const p = JSON.parse(localStorage.getItem(k) || '{}'); p.tab = 'games'; localStorage.setItem(k, JSON.stringify(p)); }, `kb-brain:${(await inst.api('POST', '/api/collections/users/auth-refresh', { token: A })).json.record.id}`);
  const pred2 = fronta.length;
  await page.click('[data-testid="chat-input"]'); await page.keyboard.type('Otevři mi test pracovního stylu'); await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="brain-vrstva"][data-zalozka="tests"]', 10000) && fronta.length === pred2, 'the imperative opens the Tests tab without the model');

  console.log('== a test in progress survives a look at it (code analysis 6, F3-05) ==');
  // Opening the test and leaving from its first screen used to save an empty record over the answers: the third time there
  // was only "Start". Closing the zone's test, F5 and closing the tab all go through the same `pagehide`.
  const meId = (await inst.api('POST', '/api/collections/users/auth-refresh', { token: A })).json.record.id;
  const saved = (id) => page.evaluate((k) => { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ? `${v.values.filter((x) => x != null).length} of ${v.n}` : 'nothing'; }, `brain-test-${id}:${meId}`);
  const openTest = async (id) => {
    await klik(`[data-testid="brain-test-zacit-${id}"]`);
    await cekej(`[data-testid="brain-vrstva"][data-test="${id}"][data-nacteno="1"]`, 15000);
    const f = testFrame();
    await f.waitForFunction(() => !document.getElementById('introOv').hidden, { timeout: 5000 });
    return f;
  };
  const leaveTest = async () => { await klik('[data-testid="brain-konec"]'); await cekej('[data-testid="brain-testy"]', 5000); await sleep(300); };
  const startButton = (f) => f.$eval('#startBtn', (e) => e.textContent.trim());
  const answer = async (f, count) => {
    for (let i = 0; i < count; i++) {
      await f.evaluate(() => { const card = document.getElementById('sectionOv'); if (card && !card.hidden) document.getElementById('sectionBtn').click(); });
      const at = await f.$eval('#qnum', (e) => e.textContent);
      await f.evaluate(() => document.querySelector('#body [data-v]').click());
      await f.waitForFunction((x) => document.getElementById('qnum').textContent !== x, { timeout: 5000 }, at);
    }
  };
  await page.click('[data-testid="brain-zalozka-testy"]').catch(() => {});
  for (const [id, n] of [['big5', 50], ['eq', 44], ['work', 38]]) {
    let f = await openTest(id);
    await f.click('#startBtn');
    await answer(f, 6);
    await leaveTest();
    expect(await saved(id) === `6 of ${n}`, `${id}: closed after six answers (${await saved(id)})`);
    f = await openTest(id);
    const second = await startButton(f);
    await leaveTest(); // only looked
    f = await openTest(id);
    expect(second === `Pokračovat (7/${n})` && await startButton(f) === second && await saved(id) === `6 of ${n}`, `${id}: looked at it and left → it still offers to continue (${second} → ${await startButton(f)}, ${await saved(id)})`);
    await f.click('#startBtn');
    expect(await f.$eval('#qnum', (e) => e.textContent) === `7/${n}`, `${id}: and continues with the seventh question`);
    await leaveTest();
  }
  {
    // the same in the other language: started and left without an answer
    const other = await page.browser().newPage();
    const url = (lang) => `${inst.base}/brain/tests.html?test=big5&lang=${lang}&u=${meId}`;
    await other.goto(url('en'), { waitUntil: 'load' });
    await other.click('#startBtn');
    await sleep(300);
    await other.goto(url('cs'), { waitUntil: 'load' });
    expect(await startButton(other) === 'Pokračovat (7/50)', `started in English and left without an answer: the Czech answers are still there (${await startButton(other)})`);
    await other.reload({ waitUntil: 'load' });
    expect(await startButton(other) === 'Pokračovat (7/50)', 'and after F5 on the first screen too');
    await other.$eval('#restartBtn', (b) => b.click());
    await other.goto(url('cs'), { waitUntil: 'load' });
    expect(await startButton(other) === 'Začít', `"Start again" still means starting again (${await startButton(other)})`);
    await other.close();
  }
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('brain-test-')).forEach((k) => localStorage.removeItem(k)));

  console.log('== phone width: no horizontal scrolling on the list and the result ==');
  await page.setViewport({ width: 360, height: 760 });
  await page.click('[data-testid="brain-zalozka-testy"]');
  expect(await cekej('[data-testid="brain-testy"]', 5000), 'phone: the list');
  const preteka = () => page.evaluate(() => { const el = document.querySelector('[data-testid="brain-vrstva"]'); return !el ? -1 : Math.max(el.scrollWidth - el.clientWidth, ...[...el.querySelectorAll('div')].map((d) => (getComputedStyle(d).overflowX === 'visible' ? 0 : d.scrollWidth - d.clientWidth))); });
  expect(await preteka() <= 1, `phone: the list does not scroll sideways (${await preteka()})`);
  await klik('[data-testid="brain-test-vysledek-work"]');
  expect(await cekej('[data-testid="brain-test-vysledek"][data-test="work"]', 5000) && await preteka() <= 1, `phone: the work result does not scroll sideways (${await preteka()})`);
  await page.setViewport({ width: 1280, height: 900 });

  console.log('== the page served by the instance passes its self-test ==');
  for (const lang of ['cs', 'en']) for (const id of T.TEST_IDS) {
    const p2 = await page.browser().newPage();
    await p2.goto(`${inst.base}/brain/tests.html?selftest&test=${id}&lang=${lang}`, { waitUntil: 'load' });
    const st = await p2.waitForFunction(() => /SELFTEST/.test(document.getElementById('selftest')?.textContent || ''), { timeout: 15000 }).then(() => p2.$eval('#selftest', (e) => e.textContent)).catch(() => 'no selftest');
    expect(st === 'SELFTEST PASS', `tests.html?test=${id}&lang=${lang}: ${st.slice(0, 160)}`);
    await p2.close();
  }

  const chybyVazne = chyby.filter((c) => !/favicon|404|ERR_INTERNET_DISCONNECTED|Failed to fetch|net::ERR/.test(c));
  expect(chybyVazne.length === 0, `console clean (${chybyVazne.slice(0, 3).join(' | ')})`);
}, { nazev: 'ui-brain-tests' });
