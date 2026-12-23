// UI e2e: an answer of the sign-in check that was cut short does not sign the person out.
//
// At start the app asks the server whether the sign-in still holds (auth-refresh). When the
// page reloads or leaves in the middle of that request, the answer arrives with its body cut
// off. The PocketBase SDK reads such an answer as an EMPTY success and its authRefresh() stored
// it at once — the token in the browser was overwritten with nothing and the next page found
// the person signed out ("map not found", the sign-in form). Found by the regression before
// v1.16.0 (ui-nazev-mapy fell about once in six runs).
//   1) the control: a normal start keeps the sign-in and renews the token;
//   2) an answer 200 with an empty body (what the SDK sees of a cut answer): the stored
//      sign-in is untouched, the person stays in the app, the next start is signed in;
//   3) an answer 200 with a body without a token: the same;
//   4) the real race: a reload right after a reload (the first check is cut) — still signed in;
//   5) a real refusal (401) still signs out.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ui-session-cut-answer.js
const H = require('./_harness');
const { expect, sleep } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-session-cut', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register('me@cut.cz', { name: 'Me Tester' });
  const T = await inst.login('me@cut.cz');
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T, body: { title: 'My project', nodes: [{ id: 'R', type: 'apexNode', position: { x: 0, y: 0 }, data: { title: 'My project', apexText: 'My project', status: 'todo', nodeType: 'apex' } }], edges: [] } })).json;
  expect(!!map.id, 'a project of the account');

  const { page } = await H.browser({ viewport: { width: 1400, height: 800 } });
  // the sign-in is put in ONCE (a later start must find what the app itself left there)
  await page.evaluateOnNewDocument((tk) => {
    if (localStorage.getItem('test-seeded')) return;
    localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} }));
    localStorage.setItem('kb-lang', 'en');
    localStorage.setItem('kb-mode', 'full');
    localStorage.setItem('test-seeded', '1');
  }, T);
  let forge = null; // null = real | { status, body }
  const seen = [];
  await page.setRequestInterception(true);
  page.on('request', (rq) => {
    if (rq.method() === 'POST' && rq.url().includes('/api/collections/users/auth-refresh')) {
      seen.push(forge ? `forged ${forge.status}` : 'real');
      if (forge) { rq.respond({ status: forge.status, contentType: 'application/json', body: forge.body }).catch(() => {}); return; }
    }
    rq.continue().catch(() => {});
  });
  const stored = () => page.evaluate(() => { try { const v = JSON.parse(localStorage.getItem('pocketbase_auth') || 'null'); return { token: (v && v.token) || '', id: (v && v.record && v.record.id) || '' }; } catch (e) { return { token: '', id: '' }; } });
  const open = async () => {
    seen.length = 0;
    await page.goto(`${inst.base}/map/${map.id}`, { waitUntil: 'domcontentloaded' });
    let node = false;
    try { await page.waitForSelector('.react-flow__node', { timeout: 20000 }); node = true; } catch (e) { /* reported by the caller */ }
    await sleep(800);
    return { node, path: await page.evaluate(() => location.pathname), text: (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 120) };
  };

  console.log('== the control: a normal start ==');
  let r = await open();
  let s = await stored();
  expect(r.node && seen.includes('real'), `the project opens and the sign-in was checked (${seen.join(', ')})`);
  expect(!!s.token && !!s.id, 'the browser holds the sign-in with the account record the server sent');
  let good = s.token;

  for (const [label, body] of [['an answer 200 with an empty body (a cut answer as the SDK sees it)', ''], ['an answer 200 with a body without a token', '{}']]) {
    console.log(`== ${label} ==`);
    forge = { status: 200, body };
    r = await open();
    s = await stored();
    expect(seen.includes('forged 200'), `the check got the forged answer (${seen.join(', ')})`);
    expect(s.token === good, `the stored sign-in is untouched (token ${s.token ? (s.token === good ? 'kept' : 'CHANGED') : 'GONE'})`);
    expect(r.node && r.path.startsWith('/map/'), `the person stays in the app, the project is shown (${r.path}: "${r.text}")`);
    forge = null;
    r = await open();
    good = (await stored()).token; // a real check renews the token
    expect(r.node && good.length > 0, 'and the next start is signed in');
  }

  console.log('== the real race: a reload right after a reload ==');
  let lost = 0;
  for (let i = 0; i < 12; i++) {
    // leave while the check of the first load is on its way: different moments of the cut
    page.goto(`${inst.base}/map/${map.id}`, { waitUntil: 'domcontentloaded' }).catch(() => {});
    await sleep(60 + i * 25);
    r = await open();
    if (!r.node || !(await stored()).token) lost++;
  }
  expect(lost === 0, `12 double loads with the first one cut at different moments: the sign-in survived all (${lost} lost)`);

  console.log('== a real refusal still signs out ==');
  forge = { status: 401, body: JSON.stringify({ status: 401, message: 'The request requires valid record authorization token.', data: {} }) };
  seen.length = 0;
  await page.goto(`${inst.base}/map/${map.id}`, { waitUntil: 'domcontentloaded' });
  await sleep(4000);
  s = await stored();
  expect(seen.includes('forged 401') && !s.token, `refused by the server → the sign-in is dropped (${seen.join(', ')}; token ${s.token ? 'STILL THERE' : 'gone'})`);
  expect(!(await page.$('.react-flow__node')), 'and the project is not shown as if signed in');
}, { nazev: 'UI-SESSION-CUT-ANSWER' });
