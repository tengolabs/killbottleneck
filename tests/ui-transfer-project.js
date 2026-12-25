// UI e2e (headless Chrome): handing a project over to a colleague (code analysis 6, S1-02). The guide advised it and the
// server could do it, only there was no button. In the sharing window, for the owner:
//   · nobody else in the organization → nothing is offered
//   · "Hand over…" → pick a person → a question that names them; Cancel changes nothing
//   · after "Hand over": the project belongs to them, I stay a co-manager, the window stops offering what only an owner
//     may (organization, public link, handing over), and my next edit is saved without a false conflict
//   · the new owner finds it in the bell; a co-manager is not offered it at all
//   · on a narrow phone the picker with its button fits the window; it works from the card on the home page too
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');
const C = require('./_clovek');

const ANNA = 'anna@example.com', PETR = 'petr@example.com', JANA = 'jana@example.com';
const OPEN = '[data-testid="share-transfer-open"]', PICK = '[data-testid="share-transfer-select"]', GO = '[data-testid="share-transfer-go"]';
const YES = '[data-testid="potvrzeni-ano"]', NO = '[data-testid="potvrzeni-ne"]';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-transfer-project', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register(ANNA, { name: 'Anna Nová' });
  const { browser, chyby } = await H.browser();
  const A = await E.clovek(browser, inst, ANNA, chyby, { appDialogy: false });
  const m = await E.zalozMapu(inst, A.token, 'Zakázka A');
  const db = () => E.mapaZDb(inst, A.token, m.id);
  const wait = (fn, what, ms = 10000) => E.cekej(fn, ms, what);
  const has = (Q, sel) => Q.page.$(sel).then(Boolean);
  const share = async (Q) => {
    if (!(await Q.klikText('Sdílet', 'header'))) return false;
    // the list of people has arrived: the window knows whom it may offer
    return Q.page.waitForFunction(() => /Sdíleno s|Zatím/.test((document.querySelector('[role="dialog"]') || {}).innerText || ''), { timeout: 10000 }).then(() => sleep(500)).then(() => true).catch(() => false);
  };
  const switches = (Q) => Q.page.$$eval('[role="dialog"] [role="switch"]', (x) => x.length);

  console.log('== nobody else in the organization ==');
  await A.otevriMapu(m.id);
  expect(await share(A) && (await switches(A)) === 2 && !(await has(A, '[data-testid="share-transfer"]')), 'the owner alone: the window offers no handing over');

  for (const [mail, name] of [[PETR, 'Petr Starý'], [JANA, 'Jana Malá']]) await inst.register(mail, { name });
  await inst.api('POST', '/api/kb/share', { token: A.token, body: { action: 'share', mapId: m.id, email: PETR, permission: 'edit' } });

  console.log('== a co-manager is not offered it ==');
  const P = await E.clovek(browser, inst, PETR, chyby);
  await P.otevriMapu(m.id);
  expect(await share(P) && (await switches(P)) === 0 && !(await has(P, '[data-testid="share-transfer"]')), 'Petr (Edit) sees the list of people only');

  console.log('== the question first, Cancel changes nothing ==');
  await A.otevriMapu(m.id);
  expect(await share(A) && await has(A, OPEN) && !(await has(A, PICK)), 'the owner sees "Předat projekt", the picker is closed');
  await A.page.click(OPEN);
  await A.page.waitForSelector(PICK, { timeout: 5000 });
  expect(await A.page.$eval(GO, (b) => b.disabled), 'nobody picked yet: the button is locked');
  await C.otevri(A.page, PICK);
  const offered = ((await C.nabidka(A.page)) || []).map((r) => r.email).sort();
  expect(JSON.stringify(offered) === JSON.stringify([JANA, PETR]), `the picker offers the colleagues, not me (${offered.join(', ')})`);
  expect(await C.klikni(A.page, JANA), 'Anna picked Jana');
  await A.page.click(GO);
  await A.page.waitForSelector(NO, { visible: true, timeout: 5000 });
  const question = await A.page.$eval('[data-testid="potvrzeni-text"]', (x) => x.innerText);
  expect(/Jana Malá/.test(question) && /spolusprávcem/.test(question) && /\?/.test(question), `it asks and names the new owner („${question.slice(0, 130)}“)`);
  await A.page.click(NO); await sleep(800);
  expect((await db()).owner_email === ANNA, 'after Cancel the project is still Anna\'s');

  console.log('== handed over ==');
  await A.page.click(GO);
  await A.page.waitForSelector(YES, { visible: true, timeout: 5000 });
  await A.page.click(YES);
  expect(await wait(async () => (await db()).owner_email === JANA, 'owner'), 'the project belongs to Jana (in the database)');
  const after = await db();
  expect((after.shared_with_edit || []).includes(ANNA) && (after.shared_with_edit || []).includes(PETR) && !(after.shared_with || []).includes(JANA), `Anna stays a co-manager, Petr too, the owner is not on the list (${(after.shared_with_edit || []).join(', ')})`);
  expect(await wait(async () => (await switches(A)) === 0 && !(await has(A, '[data-testid="share-transfer"]')), 'owner part gone'), 'the window no longer offers what only an owner may');
  expect((await A.toasty()).some((x) => /Projekt teď vlastní Jana Malá/.test(x)), `and it is said (${(await A.toasty()).join(' | ').slice(0, 120)})`);
  expect(await wait(async () => /Anna Nová/.test(await A.page.$eval('[role="dialog"]', (d) => d.innerText)), 'me on the list'), 'Anna is on the list of people now, by her name');

  console.log('== the work goes on ==');
  await A.page.keyboard.press('Escape');
  await A.page.waitForSelector('[role="dialog"]', { hidden: true, timeout: 5000 }).catch(() => {});
  await A.klikStav('k2');
  expect(await wait(async () => E.stav(await db(), 'k2') !== 'todo', 'status'), 'Anna\'s next edit is saved');
  await sleep(1200);
  const text = await A.page.evaluate(() => document.body.innerText);
  expect(!/mezitím změn/.test(text) && !(await A.pruhUlozeni()), 'no strip, no conflict, no "not saved"');
  const bell = ((await inst.api('GET', '/api/collections/notifications/records?perPage=50', { token: await inst.login(JANA) })).json.items || []).filter((n) => n.map === m.id);
  expect(bell.length === 1 && /^Anna Nová: projekt „Zakázka A“ přešel na vás/.test(bell[0].text), `Jana has it in the bell (${bell.length}: ${bell[0] && bell[0].text})`);

  console.log('== a narrow phone ==');
  const J = await E.clovek(browser, inst, JANA, chyby, { viewport: { width: 360, height: 740, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } });
  await J.page.evaluateOnNewDocument(() => localStorage.setItem('kb-mode', 'full'));
  await J.page.goto(`${inst.base}/map/${m.id}`, { waitUntil: 'networkidle2' });
  await sleep(1500);
  await J.page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Sdílet/.test((x.textContent || '') + (x.title || '') + (x.getAttribute('aria-label') || ''))); if (b) b.click(); });
  const offer = await J.page.waitForSelector(OPEN, { timeout: 10000 }).catch(() => null);
  expect(!!offer, 'the new owner is offered it on a phone as well');
  if (offer) {
    await J.page.$eval(OPEN, (b) => b.scrollIntoView({ block: 'end' }));
    const tap = await J.page.$eval(OPEN, (b) => Math.round(b.getBoundingClientRect().height));
    await J.page.click(OPEN); await J.page.waitForSelector(PICK, { timeout: 5000 });
    const fit = await J.page.evaluate((go) => { const b = document.querySelector(go).getBoundingClientRect(), d = document.querySelector('[role="dialog"]').getBoundingClientRect(); return { button: Math.round(b.height), right: Math.round(b.right), dialog: Math.round(d.right), screen: window.innerWidth }; }, GO);
    expect(fit.right <= fit.dialog && fit.dialog <= fit.screen, `the picker and its button fit the window (button to ${fit.right}, window to ${fit.dialog}, screen ${fit.screen})`);
    await sleep(400);
    const seen = await J.page.evaluate((go) => { const b = document.querySelector(go); let area = b.parentElement; while (area && !/auto|scroll/.test(getComputedStyle(area).overflowY)) area = area.parentElement; const y = b.getBoundingClientRect(), a = area.getBoundingClientRect(); return y.top >= a.top && y.bottom <= a.bottom; }, GO);
    expect(seen, 'and nobody has to scroll to them: the window moved by itself');
    expect(tap >= 44 && fit.button >= 44, `both can be hit with a finger (${tap} and ${fit.button} px high)`);
  }

  console.log('== from the card on the home page: Jana gives it back ==');
  const H1 = await E.clovek(browser, inst, JANA, chyby, { appDialogy: false });
  await H1.page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  const icon = '[data-testid="home-share"]';
  await H1.page.waitForSelector(icon, { timeout: 15000 });
  await H1.page.click(icon);
  expect(!!(await H1.page.waitForSelector(OPEN, { timeout: 10000 }).catch(() => null)), 'the window opened from the card offers it as well');
  await H1.page.click(OPEN);
  expect(await C.vyber(H1.page, PICK, ANNA), 'Jana picked Anna');
  await H1.page.click(GO);
  await H1.page.waitForSelector(YES, { visible: true, timeout: 5000 });
  await H1.page.click(YES);
  expect(await wait(async () => (await db()).owner_email === ANNA, 'owner'), 'the project belongs to Anna again');
  await wait(async () => !(await has(H1, '[data-testid="share-transfer"]')) && !(await has(H1, YES)), 'done'); // while the window works, or the question fades out, Escape does not close it
  await H1.page.keyboard.press('Escape');
  expect(await wait(async () => !(await has(H1, icon)) && /Zakázka A/.test(await H1.page.evaluate(() => document.body.innerText)), 'moved'), 'its card moved out of "Moje projekty" without a reload of the page');

  const real = chyby.filter((c) => !/favicon|ResizeObserver|ERR_FAILED|realtime/.test(c));
  expect(real.length === 0, `the console is clean (${real.slice(0, 2).join(' | ').slice(0, 200) || 'no errors'})`);
}, { nazev: 'UI-TRANSFER-PROJECT' });
