// UI e2e (headless Chrome): sharing a project must not overwrite what a colleague did meanwhile
// (code analysis 6, F1-01).
//
// Sharing moves the version of the project on the server. The editor used to take that new version
// as "the one I know", although it had not taken over the colleague's change — so the next save of
// ANY other card passed the version check and wrote the colleague's step back to how it was. Nobody
// was told: the project's history even said that the person who shared had done it.
//
// Two signed-in people in two browser contexts, real mouse and keyboard. The database is read
// through the API. Covered: the Share window (with the strip "changed elsewhere" already up, and
// with the live channel blocked, so nothing announces the colleague's change), the step window with
// an assignee who has no access yet, and that a person's OWN sharing stays silent and blocks nothing.
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');
const C = require('./_clovek');

const ANNA = 'anna@example.com';
const PETR = 'petr@example.com';
const JANA = 'jana@example.com';
const KAREL = 'karel@example.com';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-share-keeps-colleague', env: { KB_UVODNI_MAPA: 0, TZ: 'Europe/Prague' } });
  for (const [mail, name] of [[ANNA, 'Anna Nová'], [PETR, 'Petr Starý'], [JANA, 'Jana Malá'], [KAREL, 'Karel Velký']]) await inst.register(mail, { name });
  const { browser, chyby } = await H.browser();
  const A = await E.clovek(browser, inst, ANNA, chyby);
  const P = await E.clovek(browser, inst, PETR, chyby);

  const zaloz = async (title) => {
    const m = await E.zalozMapu(inst, A.token, title);
    const r = await inst.api('POST', '/api/kb/share', { token: A.token, body: { action: 'share', mapId: m.id, email: PETR, permission: 'edit' } });
    if (r.status !== 200) throw new Error(`share failed: ${r.status}`);
    return m;
  };
  const db = (id) => E.mapaZDb(inst, A.token, id);
  const ceka = (fn, what, ms = 12000) => E.cekej(fn, ms, what);
  const text = (Q) => Q.page.evaluate(() => document.body.innerText);
  const strip = async (Q) => /Mapu mezitím změnil někdo jiný/.test(await text(Q));
  const krok = (m, id) => `${E.nazev(m, id)} [${E.stav(m, id)}]`;
  const naPlatne = (Q, id) => Q.page.evaluate((i) => ((document.querySelector(`.react-flow__node[data-id="${i}"] h3`) || {}).innerText || '').trim(), id);
  // Petr works on his step k1 with the mouse: renames it in the step window (optional) and ticks it off
  const petrDokonci = async (id, name) => {
    if (name) {
      if (!(await P.otevriDialog('k1'))) return false;
      await P.page.click('[role="dialog"] #title', { clickCount: 3 });
      await P.page.keyboard.type(name);
      if (!(await P.klikText('Uložit', '[role="dialog"]'))) return false;
      await P.page.waitForSelector('[role="dialog"]', { hidden: true, timeout: 5000 }).catch(() => {});
    }
    for (const want of ['Probíhá', 'Hotovo']) { await P.klikStav('k1'); await ceka(async () => (await P.stavNaPlatne('k1')).includes(want), want, 4000); }
    return ceka(async () => { const m = await db(id); return E.stav(m, 'k1') === 'done' && (!name || E.nazev(m, 'k1') === name); }, 'Petr\'s step in DB');
  };
  // Anna's ordinary next edit: she drags ANOTHER card with the mouse
  const annaPosune = async (id) => {
    const before = E.uzel(await db(id), 'k2').position;
    const box = await (await A.page.$('.react-flow__node[data-id="k2"] h3')).boundingBox();
    const x = box.x + Math.min(20, box.width / 2), y = box.y + box.height / 2;
    await A.page.mouse.move(x, y); await A.page.mouse.down();
    for (let i = 1; i <= 10; i++) { await A.page.mouse.move(x + 9 * i, y + 5 * i); await sleep(25); }
    await A.page.mouse.up();
    return ceka(async () => { const p = E.uzel(await db(id), 'k2').position; return p.x !== before.x || p.y !== before.y; }, 'Anna\'s move in DB');
  };
  const otevriSdileni = async () => {
    if (!(await A.klikText('Sdílet', 'header'))) return false;
    return A.page.waitForSelector('[data-testid="share-member-select"]', { timeout: 10000 }).then(() => sleep(500)).then(() => true).catch(() => false);
  };
  const pozvi = async (id, mail) => {
    if (!(await C.vyber(A.page, '[data-testid="share-member-select"]', mail))) return false;
    if (!(await A.klikText('Pozvat', '[role="dialog"]'))) return false;
    return ceka(async () => ((await db(id)).shared_with || []).includes(mail), 'shared_with');
  };
  const zavriOkno = async () => { await A.page.keyboard.press('Escape'); await A.page.waitForSelector('[role="dialog"]', { hidden: true, timeout: 5000 }).catch(() => {}); await sleep(300); };

  console.log('== the strip "changed elsewhere" is up, I share anyway and then move another card ==');
  {
    const m = await zaloz('Zakázka A');
    await A.otevriMapu(m.id); await P.otevriMapu(m.id);
    expect(await petrDokonci(m.id, 'Smlouva podepsaná'), 'Petr renamed his step and ticked it off (in the database)');
    expect(await ceka(() => strip(A), 'strip', 10000), 'Anna\'s editor shows the strip "Mapu mezitím změnil někdo jiný"');
    expect(await otevriSdileni(), 'Anna opened the Share window');
    expect(await pozvi(m.id, JANA), 'Anna invited Jana (in the database)');
    await zavriOkno();
    expect(await annaPosune(m.id), 'Anna moved another card (in the database)');
    await sleep(1500);
    const po = await db(m.id);
    expect(krok(po, 'k1') === 'Smlouva podepsaná [done]', `Petr's work is still in the database (${krok(po, 'k1')})`);
    expect((await naPlatne(A, 'k1')) === 'Smlouva podepsaná', `and Anna sees it on her canvas ("${await naPlatne(A, 'k1')}")`);
    expect((po.shared_with || []).includes(JANA), 'Jana has access');
    expect(!(await strip(A)), 'the strip is gone — nothing is left to load');
    const h = ((await inst.api('GET', `/api/kb/node-history?map=${m.id}&node=k1`, { token: A.token })).json || {}).items || [];
    const by = (who) => h.filter((x) => x.kind === 'change' && x.actor === who).length;
    expect(by(PETR) > 0 && by(ANNA) === 0, `the step's history knows Petr's changes and none by Anna (${by(PETR)} / ${by(ANNA)})`);
  }

  console.log('== the live channel does not get through (a proxy cuts it): nothing announces the change, the tick alone must survive ==');
  {
    const m = await zaloz('Zakázka B');
    await A.page.setRequestInterception(true);
    const cut = (r) => { if (/\/api\/realtime/.test(r.url())) r.abort(); else r.continue(); };
    A.page.on('request', cut);
    await A.otevriMapu(m.id); await P.otevriMapu(m.id);
    expect(await otevriSdileni(), 'Anna opened the Share window');
    expect(await petrDokonci(m.id), 'Petr meanwhile ticked his step off (in the database)');
    expect(!(await strip(A)), 'premise: nothing told Anna about it');
    expect(await pozvi(m.id, JANA), 'Anna invited Jana (in the database)');
    // the other actions of the same window move the version as well
    expect(await A.klikText('Upravovat', '[role="dialog"]') && await A.page.evaluate(() => { const s = document.querySelector('[role="dialog"] [role="switch"]'); if (s) s.click(); return !!s; }), 'Anna switched the access of the whole organisation on');
    expect(await ceka(async () => (await db(m.id)).team_access === 'read', 'team_access'), 'the organisation has access (in the database)');
    await zavriOkno();
    expect(await annaPosune(m.id), 'Anna moved another card (in the database)');
    await sleep(1500);
    const po = await db(m.id);
    expect(krok(po, 'k1') === 'Krok jedna [done]', `Petr's step stays ticked off (${krok(po, 'k1')})`);
    expect((await A.stavNaPlatne('k1')).includes('Hotovo'), `and Anna sees it done (${await A.stavNaPlatne('k1')})`);
    A.page.off('request', cut);
    await A.page.setRequestInterception(false);
  }

  console.log('== an assignee without access: choosing them in the step window shares the project too ==');
  {
    const m = await zaloz('Zakázka C');
    await A.otevriMapu(m.id); await P.otevriMapu(m.id);
    expect(await A.otevriDialog('k2'), 'Anna opened the window of another step');
    await A.page.evaluate(() => document.querySelector('[role="dialog"] [data-cat="assignment"]')?.click());
    await A.page.waitForSelector('[role="dialog"] #owner', { timeout: 8000 });
    expect(await petrDokonci(m.id, 'Smlouva podepsaná'), 'Petr meanwhile renamed his step and ticked it off');
    expect(await C.vyber(A.page, '[role="dialog"] #owner', KAREL), 'Anna chose Karel, who has no access yet (and agreed to share)');
    expect(await ceka(async () => ((await db(m.id)).shared_with_work || []).includes(KAREL), 'shared'), 'Karel has access now (in the database)');
    await A.page.click('[role="dialog"] #deadline');
    await A.page.waitForSelector('[role="grid"] button', { timeout: 5000 });
    await A.page.evaluate(() => [...document.querySelectorAll('[role="grid"] button')].filter((b) => !b.disabled && !/outside/.test(b.className)).pop().click());
    // the notice "the project is shared" lies over the button for a few seconds — a real mouse waits for it to go
    await ceka(async () => (await A.toasty()).length === 0, 'the notice gone', 15000);
    expect(await A.klikText('Uložit', '[role="dialog"]'), 'Anna saved the step');
    expect(await ceka(async () => (E.uzel(await db(m.id), 'k2').data || {}).owner === KAREL, 'owner'), 'Karel is the assignee (in the database)');
    await sleep(1500);
    const po = await db(m.id);
    expect(/^\d{4}-\d{2}-\d{2}$/.test(E.uzel(po, 'k2').data.deadline || ''), `with the deadline Anna picked (${E.uzel(po, 'k2').data.deadline || 'none'})`);
    expect(krok(po, 'k1') === 'Smlouva podepsaná [done]', `Petr's work is still in the database (${krok(po, 'k1')})`);
    expect((await naPlatne(A, 'k1')) === 'Smlouva podepsaná', 'and Anna sees it on her canvas');
  }

  console.log('== my own sharing, nobody else around: no strip, no window, no message — and it blocks nothing ==');
  {
    const m = await zaloz('Zakázka D');
    await A.otevriMapu(m.id);
    expect(await otevriSdileni() && await pozvi(m.id, JANA), 'Anna invited Jana');
    await zavriOkno();
    expect(await annaPosune(m.id), 'her next edit is saved');
    await sleep(1500);
    const t = await text(A);
    expect(!/Mapu mezitím změnil/.test(t) && !/Mapa byla mezitím změněna/.test(t) && !(await A.pruhUlozeni()), 'no strip, no conflict window, no "not saved"');
    const toasty = (await A.toasty()).join(' | ');
    expect(!/mezitím/.test(toasty), `no message about somebody else's changes (${toasty.slice(0, 120) || 'no message'})`);
    // archiving sends the version as well — right after sharing it must not be refused
    expect(await otevriSdileni() && await pozvi(m.id, KAREL), 'Anna invited Karel');
    await zavriOkno();
    await A.klikText('Export', 'header');
    await A.page.waitForSelector('[role="menu"]', { visible: true, timeout: 5000 }).catch(() => {});
    expect(await A.klikText('Archivovat projekt', '[role="menu"]'), 'Anna archives the project from the menu right after sharing');
    expect(await ceka(async () => (await db(m.id)).archived === true, 'archived', 5000), 'the project is archived (no false conflict)');
  }

  const real = chyby.filter((c) => !/favicon|ResizeObserver|409|ERR_FAILED|realtime/.test(c));
  expect(real.length === 0, `the console is clean but for the expected 409 (${real.slice(0, 2).join(' | ').slice(0, 200) || 'no other errors'})`);
}, { nazev: 'UI-SHARE-KEEPS-COLLEAGUE' });
