// UI e2e: KALENDÁŘ v2 na stránce Úkoly (v0.60-beta) — dodávka z externího nástroje (Měsíc/Týden/
// Den/Agenda, postranní panel) + přetažení termínu s potvrzením (z feat/kalendar).
//
// Hlídá: /kalendar (vlastní stránka + položka „Kalendář“ v nabídce, 14. 10. 2026; starý /tasks?view=calendar
// přesměruje) otevře kalendář; chipy uzlů; hotový chip se netáhne;
// přetažení vlastníkem → dialog „Změnit termín z X na Y?“ → Zrušit nic nezmění,
// Potvrdit zapíše termín (API) a chip je v cílovém dni, Vrátit v hlášce vrátí zpět;
// Týden: tažení karty do jiného sloupce otevře dialog; klávesa w při otevřeném
// dialogu nepřepne pohled; SBALENÝ PANEL NESCHOVÁ MŘÍŽKU (chyba z dodávky);
// šířka 800 px = mřížka vidět; MOBIL 390 px: Měsíc = tečky bez vodorovného přetoku, klepnutí na den = detail,
// Týden = svislý seznam dnů s hlavičkou; řešitel bez práva → dialog žádosti → API nese
// žádost, termín beze změny → Vrátit žádost zruší.
//
// Fixtura přes API: projekt se 4 cíli (včera, +2, +10, hotový +5), sdílený řešiteli (work).
// MUTAČNÍ DŮKAZ: na image z main sada ČERVENÁ — .gcal-wrapper ani kal-dialog-termin neexistují.
const H = require('./_harness');
const { expect, sleep } = H;

const VLASTNIK = 'kal@e2e.cz';
const RESITEL = 'resitel-kal@e2e.cz';
const den = (posun) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + posun);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'kalendar', env: { KB_UVODNI_MAPA: 0 } });
  for (const u of [VLASTNIK, RESITEL]) {
    const reg = await inst.register(u);
    expect(reg.status === 200, `účet ${u} založen (${reg.status})`);
  }
  const V = await inst.login(VLASTNIK);
  const W = await inst.login(RESITEL);

  const mapa = (await inst.api('POST', '/api/collections/goalmaps/records', { token: V, body: {
    title: 'Rozjezd kavárny',
    nodes: [
      { id: 'apex', type: 'apexNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', apexText: 'ROZJEZD KAVÁRNY', title: 'ROZJEZD KAVÁRNY', status: 'todo' } },
      { id: 'n1', type: 'goalNode', position: { x: 0, y: 380 }, data: { title: 'Zpožděná kolaudace', status: 'todo', deadline: den(-1), owner: VLASTNIK } },
      { id: 'n2', type: 'goalNode', position: { x: 250, y: 380 }, data: { title: 'Ochutnávka pro sousedy', status: 'in_progress', deadline: den(2), owner: RESITEL } },
      { id: 'n3', type: 'goalNode', position: { x: 500, y: 380 }, data: { title: 'Budoucí otevření', status: 'todo', deadline: den(10), owner: VLASTNIK } },
      { id: 'n4', type: 'goalNode', position: { x: 750, y: 380 }, data: { title: 'Hotové vybavení', status: 'done', deadline: den(5), owner: VLASTNIK } },
    ],
    edges: [
      { id: 'e1', source: 'apex', target: 'n1' }, { id: 'e2', source: 'apex', target: 'n2' },
      { id: 'e3', source: 'apex', target: 'n3' }, { id: 'e4', source: 'apex', target: 'n4' },
    ],
  } })).json;
  expect(!!mapa.id, 'projekt s termíny založen');
  const sdileni = await inst.api('POST', '/api/kb/share', { token: V, body: { action: 'share', mapId: mapa.id, email: RESITEL, permission: 'work' } });
  expect(sdileni.status === 200, `projekt sdílen řešiteli (${sdileni.status})`);
  const uzel = async (id, token = V) => ((await inst.api('GET', `/api/collections/goalmaps/records/${mapa.id}`, { token })).json?.nodes || []).find((n) => n.id === id);

  const { page, chyby, novaStranka } = await H.browser();
  const prihlas = async (pg, email) => {
    // a dialog closed just before steps its history entry away (lib/backLayers.js); a goto racing that step is aborted
    await sleep(400);
    await pg.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
    await pg.waitForSelector('#email');
    await pg.type('#email', email);
    await pg.type('#password', H.PW);
    await Promise.all([pg.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), pg.click('button[type="submit"]')]);
    await sleep(1000);
  };
  const otevriKalendar = async (pg) => {
    await pg.goto(`${inst.base}/kalendar`, { waitUntil: 'networkidle2' });
    await pg.waitForSelector('.gcal-wrapper', { timeout: 15000 });
    // fáze 2 načtení map (uzly) — teprve pak jsou chipy tažitelné
    await pg.waitForFunction(() => !!document.querySelector('[data-testid^="gcal-chip-"][data-tazitelny="true"]'), { timeout: 15000 }).catch(() => {});
    await sleep(600);
  };
  const stred = async (pg, sel) => pg.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width };
  }, sel);
  const chipSel = (text) => `[data-testid^="gcal-chip-"][title^="${text}"]`;
  // spike DnD (7. 9. 2026): pohyb ≥ 6 px aktivuje MouseSensor, pak plynule na cíl
  const tahni = async (pg, zSel, doSel) => {
    // cíl doprostřed okna: u spodního okraje stránka při tahu sama roluje (auto-scroll)
    // a myš držená na místě pak pustí o řádek níž — 17. 9. 2026 „dnes+4“ = 4. řádek
    // září, drop přistál na 28. 9. místo 21. 9. (změřeno: posun 128 px během tahu)
    await pg.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: 'center' }), doSel);
    await sleep(300);
    const z = await stred(pg, zSel);
    const c = await stred(pg, doSel);
    if (!z || !c) return false;
    await pg.mouse.move(z.x, z.y);
    await pg.mouse.down();
    await pg.mouse.move(z.x + 10, z.y + 4, { steps: 3 });
    await sleep(80);
    await pg.mouse.move(c.x, c.y, { steps: 12 });
    await sleep(200);
    await pg.mouse.up();
    await sleep(700);
    return true;
  };
  const klikText = async (pg, text, sel = 'button') => {
    for (const h of await pg.$$(sel)) {
      if ((await pg.evaluate((el) => (el.textContent || '').trim(), h)) === text) {
        // doprostřed okna: po tažení v Týdnu je stránka odrolovaná a přepínač pohledů
        // vykoukne jen z půlky pod ukotvenou lištou → puppeteer neroluje a klik trefí
        // „Nový projekt“ v liště (2. 11. 2026, záleželo na dni v týdnu)
        await pg.evaluate((el) => el.scrollIntoView({ block: 'center' }), h);
        await h.click(); await sleep(600); return true;
      }
    }
    return false;
  };
  const dialogJe = (pg, rezim) => pg.$(`[data-testid="kal-dialog-${rezim}"]`).then((h) => !!h);

  console.log('== vlastník: /kalendar = vlastní stránka s položkou v nabídce; starý odkaz přesměruje ==');
  await prihlas(page, VLASTNIK);
  await otevriKalendar(page);
  expect(!!(await page.$('.gcal-wrapper')), 'kalendář v2 (.gcal-wrapper) je na stránce');
  expect((await page.$eval('[data-nav="kalendar"]', (el) => el.textContent.trim()).catch(() => '')) === 'Kalendář', 'hlavní nabídka má položku „Kalendář“');
  expect(await page.$eval('[data-nav="kalendar"]', (el) => el.className.includes('border-primary')).catch(() => false), 'položka je zvýrazněná jako aktivní');
  expect(!(await page.$('[role="tablist"]')), 'na stránce kalendáře není lišta pohledů Úkolů');
  await page.goto(`${inst.base}/tasks?view=calendar&udalost=neexistuje`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => location.pathname === '/kalendar', { timeout: 10000 }).catch(() => {});
  expect(await page.evaluate(() => location.pathname === '/kalendar'), `starý /tasks?view=calendar přesměruje na /kalendar (${await page.evaluate(() => location.pathname + location.search)})`);
  await page.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' });
  await sleep(800);
  expect(await page.evaluate(() => location.pathname === '/tasks' && ![...document.querySelectorAll('[role="tab"]')].some((t) => /Kalendář/.test(t.textContent))), 'Úkoly už záložku Kalendář nemají (uložený pohled calendar nespadne do kalendáře)');
  await otevriKalendar(page);
  expect((await page.$$('.gcal-month-cell')).length === 42, `mřížka měsíce má 42 buněk (${(await page.$$('.gcal-month-cell')).length})`);
  const telo = await page.evaluate(() => document.body.innerText);
  for (const cil of ['Ochutnávka pro sousedy', 'Hotové vybavení']) expect(telo.includes(cil), `cíl „${cil}“ je v kalendáři`);
  const hotovy = await page.$(chipSel('Hotové vybavení'));
  expect(!!hotovy && (await page.evaluate((el) => el.dataset.tazitelny, hotovy)) === 'false', 'hotový chip se netáhne (data-tazitelny=false)');
  const n2chip = await page.$(chipSel('Ochutnávka pro sousedy'));
  expect(!!n2chip && (await page.evaluate((el) => el.dataset.tazitelny, n2chip)) === 'true', 'nehotový chip vlastníka je tažitelný');
  // týdenní karta nemá title, ale sdílí data-testid (gcal-chip-<klíč položky>) s měsíčním chipem
  const n2Testid = n2chip ? await page.evaluate((el) => el.dataset.testid, n2chip) : '';

  console.log('== přetažení → dialog „Změnit termín“ → Zrušit = beze změny ==');
  const CIL = den(4);
  expect(await tahni(page, chipSel('Ochutnávka pro sousedy'), `[data-testid="gcal-den-${CIL}"]`), 'tažení chipu na jiný den proběhlo');
  expect(await dialogJe(page, 'termin'), 'otevřel se dialog změny termínu (kal-dialog-termin)');
  // screen reader (DeepSeek docs tester 16. 12. 2026): after a drop dnd-kit's live region spoke English
  const ctecka = await page.evaluate(() => ({
    zive: [...document.querySelectorAll('[id^="DndLiveRegion"]')].map((e) => e.textContent).join(' | '),
    navod: [...document.querySelectorAll('[id^="DndDescribedBy"]')].map((e) => e.textContent).join(' | '),
  }));
  expect(/Ochutnávka pro sousedy puštěno: den /.test(ctecka.zive) && !/Draggable|droppable/i.test(ctecka.zive), `čtečka po puštění mluví česky a jmenuje úkol i den (${ctecka.zive})`);
  expect(/přetáhnete myší/.test(ctecka.navod) && !/space bar|pick up/i.test(ctecka.navod), `návod čtečky k tažení je česky (${ctecka.navod})`);
  const textDialogu = await page.evaluate(() => document.querySelector('[data-testid="kal-dialog-termin"]')?.innerText || '');
  expect(/Změnit termín/.test(textDialogu) && textDialogu.includes(String(Number(CIL.slice(8)))), `dialog se ptá „Změnit termín z X na Y?“ (${textDialogu.split('\n')[0]})`);
  expect(await klikText(page, 'Zrušit'), 'Zrušit v dialogu');
  expect(!(await dialogJe(page, 'termin')), 'dialog po Zrušit zmizel');
  expect((await uzel('n2'))?.data?.deadline === den(2), 'API: termín po Zrušit beze změny');

  console.log('== přetažení → Potvrdit = termín zapsán, chip v cílovém dni; Vrátit ==');
  await tahni(page, chipSel('Ochutnávka pro sousedy'), `[data-testid="gcal-den-${CIL}"]`);
  expect(await dialogJe(page, 'termin'), 'dialog znovu otevřen');
  await page.click('[data-testid="kal-dialog-potvrdit"]');
  await H.waitFor(async () => (await uzel('n2'))?.data?.deadline === CIL, { timeout: 8000, popis: 'zápis termínu' }).catch(() => {});
  expect((await uzel('n2'))?.data?.deadline === CIL, `API: termín změněn na ${CIL}`);
  await sleep(800);
  expect(!!(await page.$(`[data-testid="gcal-den-${CIL}"] ${chipSel('Ochutnávka pro sousedy')}`)), 'chip je v cílovém dni');
  const vratit = await page.waitForSelector('[data-testid="undo-action"]', { timeout: 8000 }).catch(() => null);
  expect(!!vratit, 'hláška nabízí Vrátit');
  if (vratit) await vratit.click();
  await H.waitFor(async () => (await uzel('n2'))?.data?.deadline === den(2), { timeout: 8000, popis: 'vrácení termínu' }).catch(() => {});
  expect((await uzel('n2'))?.data?.deadline === den(2), 'API: Vrátit vrátilo původní termín');
  await sleep(800);
  expect(!!(await page.$(`[data-testid="gcal-den-${den(2)}"] ${chipSel('Ochutnávka pro sousedy')}`)), 'chip je zpět v původním dni');

  console.log('== hotový chip: tažení nic neotevře ==');
  await tahni(page, chipSel('Hotové vybavení'), `[data-testid="gcal-den-${CIL}"]`);
  expect(!(await dialogJe(page, 'termin')), 'hotový chip neotevřel dialog');
  expect((await uzel('n4'))?.data?.deadline === den(5), 'API: hotový uzel beze změny');

  console.log('== klávesa w při otevřeném dialogu nepřepne pohled ==');
  await tahni(page, chipSel('Ochutnávka pro sousedy'), `[data-testid="gcal-den-${CIL}"]`);
  expect(await dialogJe(page, 'termin'), 'dialog otevřen');
  await page.keyboard.press('w');
  await sleep(400);
  expect(!!(await page.$('.gcal-month-view')), 'pohled zůstal Měsíc (w se v dialogu ignoruje)');
  await page.keyboard.press('Escape');
  await sleep(500);
  expect(!(await dialogJe(page, 'termin')), 'Esc dialog zavřel');

  console.log('== Týden: tažení karty do jiného sloupce → dialog ==');
  expect(await klikText(page, 'Týden', '.gcal-view-btn'), 'přepnuto na Týden');
  let sloupce = await page.$$('.gcal-week-column');
  expect(sloupce.length === 7, `týden má 7 sloupců (${sloupce.length})`);
  // n2 (dnes+2) může být v příštím týdnu → posunout
  const kartaSel = `.gcal-week-column [data-testid="${n2Testid}"]`;
  let karta = await page.$(kartaSel);
  if (!karta) { await page.click('[aria-label="Další týden"]'); await sleep(700); karta = await page.$(kartaSel); }
  expect(!!karta, 'karta n2 je v týdenním pohledu');
  const jinySloupec = await page.evaluate((sel) => {
    const cols = [...document.querySelectorAll('.gcal-week-column')];
    const vlastni = cols.find((c) => c.querySelector(sel));
    const jiny = cols.find((c) => c !== vlastni);
    return jiny ? jiny.dataset.testid : null;
  }, `[data-testid="${n2Testid}"]`);
  expect(!!jinySloupec, 'našel se jiný sloupec jako cíl');
  if (jinySloupec) await tahni(page, kartaSel, `[data-testid="${jinySloupec}"]`);
  expect(await dialogJe(page, 'termin'), 'tažení v Týdnu otevřelo dialog změny termínu');
  await klikText(page, 'Zrušit');
  expect((await uzel('n2'))?.data?.deadline === den(2), 'API: po Zrušit v Týdnu beze změny');
  await klikText(page, 'Měsíc', '.gcal-view-btn');

  console.log('== sbalený postranní panel NESCHOVÁ mřížku (chyba z dodávky) ==');
  const sirkaMrizky = () => page.evaluate(() => (document.querySelector('.gcal-month-grid')?.getBoundingClientRect().width) || 0);
  const pred = await sirkaMrizky();
  await page.click('.gcal-sidebar-toggle');
  await sleep(500);
  expect(!(await page.$('.gcal-sidebar')), 'panel je sbalený');
  const po = await sirkaMrizky();
  expect(po > 600 && po >= pred, `mřížka měsíce je po sbalení vidět a širší (${Math.round(pred)} → ${Math.round(po)} px)`);
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForSelector('.gcal-wrapper', { timeout: 15000 });
  await sleep(600);
  expect(!(await page.$('.gcal-sidebar')) && (await sirkaMrizky()) > 600, 'po reloadu (uložený stav) je panel sbalený a mřížka vidět');
  await page.click('.gcal-sidebar-toggle');
  await sleep(500);
  expect(!!(await page.$('.gcal-sidebar')), 'panel se dá znovu rozbalit');

  console.log('== šířka 800 px: panel skrytý, mřížka vidět ==');
  await page.setViewport({ width: 800, height: 900 });
  await sleep(600);
  const uzke = await page.evaluate(() => ({
    panel: (() => { const el = document.querySelector('.gcal-sidebar'); return el ? el.offsetParent !== null : false; })(),
    mrizka: document.querySelector('.gcal-month-grid')?.getBoundingClientRect().width || 0,
  }));
  expect(!uzke.panel && uzke.mrizka > 600, `při 800 px panel skrytý, mřížka ${Math.round(uzke.mrizka)} px`);

  // the calendar's OWN width decides, not the window's: beside the open assistant (window 1152) the calendar had
  // 670 px, the side panel stayed and the month showed four days (web 18. 12. 2026). A 950 px window is above the
  // 900 px media query and the calendar in it is under 960 px.
  console.log('== úzký kalendář v širším okně (vedle asistenta): panel stranou, celý měsíc vidět ==');
  await page.setViewport({ width: 950, height: 900 });
  await sleep(800);
  const uzkyKal = await page.evaluate(() => {
    const w = document.querySelector('.gcal-wrapper');
    const panel = document.querySelector('.gcal-sidebar');
    const g = document.querySelector('.gcal-month-grid');
    const wr = w ? w.getBoundingClientRect() : null;
    const gr = g ? g.getBoundingClientRect() : null;
    return { sirka: wr ? Math.round(wr.width) : 0, panel: panel ? panel.offsetParent !== null : false, mrizkaVpravo: gr ? Math.round(gr.right) : 0, kalVpravo: wr ? Math.round(wr.right) : 0 };
  });
  expect(uzkyKal.sirka < 960 && !uzkyKal.panel && uzkyKal.mrizkaVpravo > 0 && uzkyKal.mrizkaVpravo <= uzkyKal.kalVpravo + 1,
    `kalendář ${uzkyKal.sirka} px: panel stranou, mřížka končí v kalendáři (${uzkyKal.mrizkaVpravo} ≤ ${uzkyKal.kalVpravo})`);
  await page.setViewport({ width: 1400, height: 900 });
  await sleep(400);

  console.log('== MOBIL 390 px: Měsíc na šířku displeje (tečky), klepnutí na den = detail; Týden = svislý seznam ==');
  const mob = await H.browser({ mobil: true });
  await prihlas(mob.page, VLASTNIK);
  await otevriKalendar(mob.page);
  const mereni = () => mob.page.evaluate(() => {
    const pane = document.querySelector('.gcal-content-pane');
    const chips = [...document.querySelectorAll('.gcal-month-cell [data-testid^="gcal-chip-"]')];
    return {
      pretece: pane ? pane.scrollWidth - pane.clientWidth : -1,
      bunek: document.querySelectorAll('.gcal-month-cell').length,
      sirkaMrizky: document.querySelector('.gcal-month-grid')?.getBoundingClientRect().width || 0,
      maxChip: Math.max(0, ...chips.map((c) => c.getBoundingClientRect().width)),
      okno: window.innerWidth,
    };
  });
  const m1 = await mereni();
  expect(m1.bunek === 42 && m1.pretece <= 1, `Měsíc na mobilu nepřetéká vodorovně (přetok ${m1.pretece} px, okno ${m1.okno})`);
  expect(m1.sirkaMrizky > 300 && m1.sirkaMrizky <= m1.okno, `mřížka měsíce zabírá šířku displeje (${Math.round(m1.sirkaMrizky)} px)`);
  expect(m1.maxChip > 0 && m1.maxChip <= 12, `štítky jsou na mobilu tečky (nejširší ${Math.round(m1.maxChip)} px)`);
  await mob.page.click(`[data-testid="gcal-den-${den(2)}"]`);
  await sleep(500);
  const modalText = await mob.page.evaluate(() => document.querySelector('.gcal-day-modal')?.innerText || '');
  expect(modalText.includes('Ochutnávka pro sousedy'), 'klepnutí na den s termínem otevřelo detail dne s položkou');
  const modalRect = await mob.page.evaluate(() => { const r = document.querySelector('.gcal-day-modal').getBoundingClientRect(); return { l: r.left, r: r.right, w: window.innerWidth }; });
  expect(modalRect.l >= 0 && modalRect.r <= modalRect.w, `detail dne se vejde na displej (${Math.round(modalRect.l)}–${Math.round(modalRect.r)} z ${modalRect.w} px)`);
  await mob.page.click('.gcal-modal-close-btn');
  await sleep(400);
  expect(!(await mob.page.$('.gcal-day-modal')), 'tlačítko Zavřít detail dne zavřelo');
  // regrese: obal tažení nesmí přepsat inline barvy štítku (--event-color)
  const barvaTecky = await mob.page.evaluate(() => getComputedStyle(document.querySelector(`[data-testid="gcal-den-${document.querySelector('.gcal-month-cell [data-testid^="gcal-chip-"]').closest('[data-testid^="gcal-den-"]').dataset.testid.slice(9)}"] [data-testid^="gcal-chip-"]`)).backgroundColor);
  expect(barvaTecky && barvaTecky !== 'rgba(0, 0, 0, 0)', `tečka má barvu stavu (${barvaTecky})`);
  expect(await klikText(mob.page, 'Týden', '.gcal-view-btn'), 'mobil: přepnuto na Týden');
  const w = await mob.page.evaluate(() => {
    const pane = document.querySelector('.gcal-content-pane');
    const cols = [...document.querySelectorAll('.gcal-week-column')];
    return {
      pretece: pane ? pane.scrollWidth - pane.clientWidth : -1,
      sloupcu: cols.length,
      minSirka: Math.min(...cols.map((c) => c.getBoundingClientRect().width)),
      hlavicek: [...document.querySelectorAll('.gcal-week-col-day')].filter((e) => e.offsetParent !== null).length,
      okno: window.innerWidth,
    };
  });
  expect(w.sloupcu === 7 && w.pretece <= 1, `Týden na mobilu nepřetéká (přetok ${w.pretece} px)`);
  expect(w.minSirka > 300, `dny v týdnu jsou pod sebou na celou šířku (nejužší ${Math.round(w.minSirka)} px z ${w.okno})`);
  expect(w.hlavicek === 7, `každý den v týdnu má na mobilu vlastní hlavičku (${w.hlavicek}/7)`);
  expect(mob.chyby.length === 0, `mobil: konzole bez chyb (${mob.chyby.length}${mob.chyby.length ? ': ' + mob.chyby[0].slice(0, 120) : ''})`);

  console.log('== řešitel bez práva: tažení → dialog žádosti → API nese žádost, termín beze změny → Vrátit ==');
  const page2 = await novaStranka();
  await prihlas(page2, RESITEL);
  await otevriKalendar(page2);
  const NAVRH = den(3);
  expect(await tahni(page2, chipSel('Ochutnávka pro sousedy'), `[data-testid="gcal-den-${NAVRH}"]`), 'řešitel táhl chip cizího uzlu');
  expect(await dialogJe(page2, 'zadost'), 'otevřel se dialog žádosti o termín (kal-dialog-zadost)');
  await page2.type('[data-testid="kal-dialog-duvod"]', 'Čekám na podklady');
  await page2.click('[data-testid="kal-dialog-odeslat"]');
  await H.waitFor(async () => (await uzel('n2'))?.data?.deadlineChangeWanted === NAVRH, { timeout: 8000, popis: 'žádost' }).catch(() => {});
  let n2 = await uzel('n2');
  expect(n2?.data?.deadlineChangeWanted === NAVRH && n2?.data?.deadlineChangeRequestedBy === RESITEL, `API: uzel nese žádost o ${NAVRH} od řešitele`);
  expect(n2?.data?.deadline === den(2), 'API: samotný termín se žádostí NEZMĚNIL');
  // API nese žádost dřív, než prohlížeč dostane odpověď a ukáže hlášku → čekat na tlačítko
  const vratit2 = await page2.waitForSelector('[data-testid="undo-action"]', { timeout: 8000 }).catch(() => null);
  expect(!!vratit2, 'hláška o odeslané žádosti nabízí Vrátit');
  if (vratit2) await vratit2.click();
  await H.waitFor(async () => !(await uzel('n2'))?.data?.deadlineChangeWanted, { timeout: 8000, popis: 'zrušení žádosti' }).catch(() => {});
  n2 = await uzel('n2');
  expect(!n2?.data?.deadlineChangeWanted, 'API: Vrátit žádost zrušilo');

  console.log('== události (19. 9. 2026): „+“ → volič → dialog → chip s časem → detail → tažení → filtr Osobní → pozvaný ==');
  const udalosti = async (token = V) => ((await inst.api('GET', '/api/kb/events', { token })).json?.events || []);
  // page2 (řešitel) je teď tab v popředí — tab na pozadí Chrome škrtí (žádný rAF → page.click visí
  // na protocolTimeout); a přihlášení řešitele přepsalo sdílené localStorage → přihlásit vlastníka znovu
  await page.bringToFront();
  await prihlas(page, VLASTNIK);
  await otevriKalendar(page);
  await page.click('.gcal-create-primary-btn');
  await page.waitForSelector('[data-testid="kal-dialog-nova"]', { timeout: 8000 }).catch(() => {});
  expect(!!(await page.$('[data-testid="kal-novy-ukol"]')) && !!(await page.$('[data-testid="kal-nova-udalost"]')), '„+“ nabízí Úkol do projektu / Událost');
  await page.click('[data-testid="kal-nova-udalost"]');
  await page.waitForSelector('[data-testid="kal-dialog-udalost"]', { timeout: 8000 }).catch(() => {});
  expect(!!(await page.$('[data-testid="kal-dialog-udalost"]')), 'otevřel se dialog nové události');
  // the event window never gets taller than the screen and the end time stays inside on a phone (web 18. 12. 2026:
  // at 1152×720 it ran from −94 to 814 px, at 390 px the end time stuck out on the right)
  const okno = async () => page.$eval('[data-testid="kal-dialog-udalost"]', (el) => {
    const r = el.getBoundingClientRect();
    const k = document.querySelector('[data-testid="udalost-konec-cas"]')?.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), right: Math.round(r.right), vh: innerHeight, konecVpravo: k ? Math.round(k.right) : 0 };
  });
  await page.setViewport({ width: 1152, height: 720 });
  await sleep(500);
  const o1 = await okno();
  expect(o1.top >= 0 && o1.bottom <= o1.vh, `okno události se vejde na výšku 720 (${o1.top}–${o1.bottom})`);
  await page.setViewport({ width: 390, height: 700 });
  await sleep(500);
  const o2 = await okno();
  expect(o2.top >= 0 && o2.bottom <= o2.vh && o2.konecVpravo > 0 && o2.konecVpravo <= o2.right, `na telefonu se okno vejde a konec události nepřečnívá (${o2.top}–${o2.bottom}, konec ${o2.konecVpravo} ≤ ${o2.right})`);
  await page.setViewport({ width: 1400, height: 900 });
  await sleep(500);
  // no time = an all-day event: the window says on which morning its reminder comes (S3-04)
  const kdyPrijde = () => page.$eval('[data-testid="udalost-pripominka-cely-den"]', (el) => el.innerText).catch(() => '');
  const zvolPripominku = async (text) => {
    await page.click('[data-testid="udalost-pripominka"]');
    await page.waitForSelector('[role="option"]', { visible: true, timeout: 5000 }).catch(() => {});
    const volba = await page.evaluateHandle((x) => [...document.querySelectorAll('[role="option"]')].find((o) => o.innerText.trim() === x) || null, text);
    if (volba.asElement()) await volba.asElement().click(); else await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('[role="option"]'), { timeout: 5000 }).catch(() => {});
  };
  const vychozi = await kdyPrijde();
  await zvolPripominku('Den předem');
  const denPredem = await kdyPrijde();
  await zvolPripominku('30 min předem');
  expect(/ráno v den události/.test(vychozi) && /ráno den předem/.test(denPredem) && (await kdyPrijde()) === vychozi, `celodenní událost: okno řekne, které ráno připomínka přijde („${vychozi}“ / „${denPredem}“)`);
  await page.type('[data-testid="udalost-nazev"]', 'Zubař');
  // <input type="time"> psaný klávesnicí závisí na locale prohlížeče (AM/PM) → hodnota přes nativní setter
  await page.$eval('[data-testid="udalost-cas"]', (el) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '14:00');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(!!(await page.$(`[data-testid="udalost-ucastnik-${RESITEL}"]`)), 'seznam účastníků nabízí kolegu');
  await page.click(`[data-testid="udalost-ucastnik-${RESITEL}"]`);
  await page.click('[data-testid="udalost-ulozit"]');
  await H.waitFor(async () => (await udalosti()).length === 1, { timeout: 8000, popis: 'událost v API' }).catch(() => {});
  const ev = (await udalosti())[0];
  expect(!!ev && ev.title === 'Zubař' && ev.time === '14:00' && ev.day === den(0) && ev.participants[0] === RESITEL && ev.remind && ev.remind_before_min === 30,
    `API: událost Zubař dnes 14:00, pozván řešitel, připomínka 30 min (${JSON.stringify(ev)})`);
  const chipZubar = await page.waitForSelector(chipSel('14:00 Zubař'), { timeout: 8000 }).catch(() => null);
  expect(!!chipZubar, 'chip události je v mřížce s časem před názvem');
  expect(await page.evaluate((s) => { const el = document.querySelector(s); return el?.dataset.kind === 'event' && /14:00/.test(el?.textContent || ''); }, chipSel('14:00 Zubař')), 'chip nese data-kind=event a čas 14:00');
  expect(!!(await page.$('[data-testid="gcal-filtr-osobni"]')), 'postranní filtr má řádek „Osobní“');
  // detail klepnutím
  await page.click(chipSel('14:00 Zubař'));
  await page.waitForSelector('[data-testid="kal-dialog-udalost"]', { timeout: 8000 }).catch(() => {});
  expect((await page.$eval('[data-testid="udalost-nazev"]', (el) => el.value).catch(() => '')) === 'Zubař', 'klik na chip otevře detail události s názvem');
  await page.keyboard.press('Escape');
  await sleep(500);
  // tažení na jiný den → dialog přesunu → API → Vrátit
  const CIL_U = den(3);
  expect(await tahni(page, chipSel('14:00 Zubař'), `[data-testid="gcal-den-${CIL_U}"]`), 'vlastník táhl událost');
  expect(await dialogJe(page, 'presun'), 'otevřel se dialog „Přesunout událost“ (kal-dialog-presun)');
  await page.click('[data-testid="kal-dialog-potvrdit"]');
  await H.waitFor(async () => (await udalosti())[0]?.day === CIL_U, { timeout: 8000, popis: 'přesun události' }).catch(() => {});
  expect((await udalosti())[0]?.day === CIL_U, `API: událost přesunuta na ${CIL_U}`);
  const vratitU = await page.waitForSelector('[data-testid="undo-action"]', { timeout: 8000 }).catch(() => null);
  expect(!!vratitU, 'hláška nabízí Vrátit');
  if (vratitU) await vratitU.click();
  await H.waitFor(async () => (await udalosti())[0]?.day === den(0), { timeout: 8000, popis: 'vrácení události' }).catch(() => {});
  expect((await udalosti())[0]?.day === den(0), 'API: Vrátit posunulo událost zpět');
  // filtr Osobní schová události, uzly zůstanou
  await page.click('[data-testid="gcal-filtr-osobni"] .gcal-custom-checkbox');
  await sleep(500);
  expect(!(await page.$(chipSel('14:00 Zubař'))) && !!(await page.$(chipSel('Ochutnávka pro sousedy'))), 'filtr „Osobní“ schová událost, uzly zůstávají');
  await page.click('[data-testid="gcal-filtr-osobni"] .gcal-custom-checkbox');
  await sleep(500);
  expect(!!(await page.$(chipSel('14:00 Zubař'))), 'a zase ji ukáže');
  // připomínka k uzlu z detailu (den před termínem v 16:00) → API → zvoneček na chipu
  await page.click(chipSel('Ochutnávka pro sousedy'));
  const tlNastavit = await page.waitForSelector('[data-testid="uzel-pripominka-nastavit"]', { timeout: 8000 }).catch(() => null);
  expect(!!tlNastavit, 'detail uzlu s termínem nabízí „Připomenout mi termín“');
  if (tlNastavit) await tlNastavit.click();
  await page.waitForSelector('[data-testid="uzel-pripominka-ulozit"]', { timeout: 8000 }).catch(() => {});
  expect((await page.$eval('[data-testid="uzel-pripominka-cas"]', (el) => el.value).catch(() => '')) === '16:00', 'výchozí „den před termínem“ nabízí 16:00');
  await page.click('[data-testid="uzel-pripominka-ulozit"]');
  const pripominky = async () => ((await inst.api('GET', `/api/kb/node-reminders?map=${mapa.id}`, { token: V })).json?.reminders || []);
  await H.waitFor(async () => (await pripominky()).length === 1, { timeout: 8000, popis: 'připomínka v API' }).catch(() => {});
  const rem = (await pripominky())[0];
  expect(!!rem && rem.node_id === 'n2' && rem.offset_days === 1 && rem.time === '16:00' && rem.day === den(1), `API: připomínka den před termínem 16:00 (${JSON.stringify(rem)})`);
  expect(!!(await page.waitForSelector('[data-testid="uzel-pripominka-stav"]', { timeout: 8000 }).catch(() => null)), 'dialog ukazuje nastavenou připomínku');
  expect((await uzel('n2'))?.data?.deadline === den(2), 'API: termín uzlu se připomínkou NEZMĚNIL');
  await page.keyboard.press('Escape');
  await sleep(600);
  expect(!!(await page.waitForSelector(`${chipSel('Ochutnávka pro sousedy')} [data-testid="gcal-chip-zvonek"]`, { timeout: 8000 }).catch(() => null)), 'chip uzlu s připomínkou má zvoneček');
  // DeepSeek docs tester 16. 12. 2026: a reminder changed but confirmed only by the dialog's main Save was silently lost
  await page.click(chipSel('Ochutnávka pro sousedy'));
  await page.waitForSelector('[data-testid="uzel-pripominka-stav"]', { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="uzel-pripominka"] button')].find((x) => x.textContent.trim() === 'změnit'); if (b) b.click(); });
  const casPole = await page.waitForSelector('[data-testid="uzel-pripominka-cas"]', { timeout: 8000 }).catch(() => null);
  const hlavniUlozit = () => page.evaluate(() => {
    const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent.trim() === 'Uložit');
    if (b) b.click();
    return !!b;
  });
  // a Save the dialog refuses (empty title) must not save the reminder either. A guard, not a proof: the dialog disables
  // its Save for an empty title, so the event sent before the checks (code review 16. 12. 2026) was not reachable from here
  if (casPole) { await casPole.click({ clickCount: 3 }); await page.keyboard.type('1745'); }
  const nazev = await page.$('[role="dialog"] #title');
  if (nazev) { await nazev.click({ clickCount: 3 }); await page.keyboard.press('Backspace'); }
  await hlavniUlozit();
  await sleep(1500);
  expect(!!nazev && ((await pripominky())[0] || {}).time === '16:00' && !!(await page.$('[role="dialog"] #title')),
    `odmítnuté Uložit (prázdný název) připomínku neuloží a dialog zůstane otevřený (${JSON.stringify(((await pripominky())[0] || {}).time)})`);
  if (nazev) { await nazev.click(); await page.keyboard.type('Ochutnávka pro sousedy'); }
  if (casPole) { await casPole.click({ clickCount: 3 }); await page.keyboard.type('1730'); }
  const ulozenoHlavnim = await page.evaluate(() => {
    const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent.trim() === 'Uložit');
    if (b) b.click();
    return !!b;
  });
  expect(ulozenoHlavnim, 'hlavní Uložit dialogu uzlu nalezeno a stisknuto');
  await H.waitFor(async () => ((await pripominky())[0] || {}).time === '17:30', { timeout: 8000, popis: 'připomínka uložená hlavním Uložit' }).catch(() => {});
  expect(((await pripominky())[0] || {}).time === '17:30', `rozepsaná připomínka se uloží i hlavním „Uložit“ (${JSON.stringify((await pripominky())[0])})`);
  await page.keyboard.press('Escape');
  await sleep(600);
  // Můj den: dnešní událost jako řádek s časem nad seznamem (server sections.events)
  // `today` is passed as the app passes it (api/myDay.js): without it the server takes ITS day (UTC in the
  // container), which between 00:00 and 01:00 (02:00 in summer) local time is still yesterday — the event
  // created "today" in the browser was then missing here and the suite ended 150/1 (a test trap, not an app bug)
  const mujDen = (await inst.api('GET', `/api/kb/my-day?today=${den(0)}`, { token: V })).json;
  expect((mujDen?.sections?.events || []).some((e) => e.title === 'Zubař' && e.time === '14:00' && e.mine && e.participants === 1), `Můj den API nese dnešní událost s časem (${JSON.stringify((mujDen?.sections || {}).events)})`);
  // na Úkolech je panel výchozí sbalený (Richard 11. 8.) → Projekty (rozbalený)
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  const radekUdalosti = await page.waitForSelector('[data-testid="myday-udalosti"]', { timeout: 15000 }).catch(() => null);
  expect(!!radekUdalosti && /14:00/.test(await page.evaluate((el) => el.innerText, radekUdalosti)) && /Zubař/.test(await page.evaluate((el) => el.innerText, radekUdalosti)), 'panel Můj den ukazuje „14:00 Zubař“');
  // pozvaný kolega: vidí, ale nemění; tažení = vysvětlení; má pozvánku ve zvonečku
  await page2.bringToFront();
  await prihlas(page2, RESITEL);
  await otevriKalendar(page2);
  const chipHost = await page2.waitForSelector(chipSel('14:00 Zubař'), { timeout: 8000 }).catch(() => null);
  expect(!!chipHost, 'pozvaný vidí událost ve svém kalendáři');
  await page2.click(chipSel('14:00 Zubař'));
  await page2.waitForSelector('[data-testid="kal-dialog-udalost"]', { timeout: 8000 }).catch(() => {});
  expect(!(await page2.$('[data-testid="udalost-ulozit"]')) && !(await page2.$('[data-testid="udalost-smazat"]')), 'pozvaný má detail jen ke čtení (bez Uložit/Smazat)');
  expect(!!(await page2.$('[data-testid="udalost-opustit"]')), 'pozvaný má tlačítko „Odebrat se z události“');
  await page2.keyboard.press('Escape');
  await sleep(500);
  expect(await tahni(page2, chipSel('14:00 Zubař'), `[data-testid="gcal-den-${CIL_U}"]`), 'pozvaný zkusil událost táhnout');
  expect(await dialogJe(page2, 'odmitnuto'), 'dostal vysvětlení, že událost přesouvá jen zakladatel');
  expect((await udalosti())[0]?.day === den(0), 'API: událost se pozvanému nepřesunula');
  const pozvanky = (await inst.api('GET', '/api/collections/notifications/records?filter=' + encodeURIComponent('type="event_invited"'), { token: W })).json?.items || [];
  expect(pozvanky.length === 1 && pozvanky[0].event_id === ev.id, 'pozvaný má ve zvonečku event_invited s event_id');
  // zvoneček → pozvánka → otevře detail události, i když pozvaný stojí na /tasks v TABULCE
  // (pohled se přepne za běhu; panel /checkup 19. 9.: DTO nemělo event_id, Tasks četl ?view= jen při mountu)
  await page2.keyboard.press('Escape'); // zavřít dialog „odmítnuto“ z tažení
  await sleep(500);
  await page2.goto(`${inst.base}/tasks?view=table`, { waitUntil: 'networkidle2' });
  await sleep(800);
  // Radix DropdownMenu se otvírá na pointerdown → skutečný klik myší, ne el.click()
  for (const h of await page2.$$('button')) {
    if (await page2.evaluate((el) => !!el.querySelector('svg.lucide-bell'), h)) { await h.click(); break; }
  }
  await sleep(600);
  const polozka = await page2.waitForSelector(`[data-testid="bell-item-${pozvanky[0].id}"]`, { timeout: 8000 }).catch(() => null);
  expect(!!polozka, 'zvoneček ukazuje pozvánku');
  if (polozka) await polozka.click();
  const dialogZeZvonku = await page2.waitForSelector('[data-testid="kal-dialog-udalost"]', { timeout: 15000 }).catch(() => null);
  expect(!!dialogZeZvonku && (await page2.$eval('[data-testid="udalost-nazev"]', (el) => el.value).catch(() => '')) === 'Zubař', 'klik na pozvánku ve zvonečku přepnul na kalendář a otevřel detail události');
  expect(!!(await page2.$('.gcal-wrapper')) && (await page2.evaluate(() => location.pathname)) === '/kalendar', 'zvoneček vedl na stránku /kalendar');
  await page2.keyboard.press('Escape');
  await sleep(500);
  await otevriKalendar(page2);
  // odebrat se: okno aplikace jmenuje událost (dřív druhý klik na totéž tlačítko) → chip zmizí, API bez účastníka
  await page2.click(chipSel('14:00 Zubař'));
  await page2.waitForSelector('[data-testid="udalost-opustit"]', { timeout: 8000 }).catch(() => {});
  await page2.click('[data-testid="udalost-opustit"]');
  await page2.waitForSelector('[data-testid="potvrzeni-dialog"][data-state="open"]', { timeout: 8000 }).catch(() => {});
  const otazkaOpustit = await page2.$eval('[data-testid="potvrzeni-text"]', (el) => el.innerText).catch(() => '');
  expect(/Opustit událost „Zubař“\?/.test(otazkaOpustit) && ((await udalosti())[0]?.participants || []).length === 1, `okno se ptá jménem události a zatím se nic nestalo („${otazkaOpustit.slice(0, 80)}“)`);
  await page2.click('[data-testid="potvrzeni-ano"]');
  await H.waitFor(async () => ((await udalosti())[0]?.participants || []).length === 0, { timeout: 8000, popis: 'odebrání' }).catch(() => {});
  expect(((await udalosti())[0]?.participants || []).length === 0, 'API: pozvaný se z události odebral');
  await H.waitFor(async () => !(await page2.$(chipSel('14:00 Zubař'))), { timeout: 8000, popis: 'chip zmizel' }).catch(() => {});
  expect(!(await page2.$(chipSel('14:00 Zubař'))), 'a chip mu z kalendáře zmizel (realtime)');

  console.log('== týmový kalendář (14. 10. 2026): sdílené kalendáře v panelu, vícedenní nepřítomnost, kdo je pryč, rezervace s kolizí ==');
  await page.bringToFront();
  await prihlas(page, VLASTNIK); // page2 (řešitel) přepsal sdílené localStorage → správce znovu
  let rk = await inst.api('POST', '/api/kb/calendars/save', { token: V, body: { name: 'Firemní', kind: 'shared', color: '#6366f1' } });
  expect(rk.status === 200, `vlastník (první = admin) založil Firemní (${rk.status})`);
  const FIREMNI = rk.json.calendar.id;
  const ZASEDACKA = (await inst.api('POST', '/api/kb/calendars/save', { token: V, body: { name: 'Zasedačka', kind: 'resource' } })).json.calendar.id;
  const NEPR = (await inst.api('POST', '/api/kb/calendars/save', { token: V, body: { name: 'Nepřítomnosti', kind: 'absence' } })).json.calendar.id;
  rk = await inst.api('POST', '/api/kb/events/save', { token: W, body: { title: 'Večírek', day: den(0), time: '18:00', calendar: FIREMNI } });
  expect(rk.status === 200, 'řešitel zapsal firemní akci');
  rk = await inst.api('POST', '/api/kb/events/save', { token: W, body: { title: 'Dovolená', day: den(0), end_day: den(2), calendar: NEPR } });
  const DOVOLENA = rk.json.event.id;
  await otevriKalendar(page);
  expect(!!(await page.$('[data-testid="kal-sekce-kalendare"]')) && !!(await page.$(`[data-testid="kal-filtr-kalendar-${FIREMNI}"]`)), 'panel má sekci Sdílené kalendáře s řádkem Firemní');
  expect(!!(await page.$(chipSel('18:00 Večírek'))), 'firemní akce kolegy je v mřížce (vlastník ji vidí, ač nepozván)');
  expect(await page.evaluate((s) => document.querySelector(s)?.dataset.druh === 'shared', chipSel('18:00 Večírek')), 'chip nese data-druh=shared');
  const segmenty = await page.$$(`[data-testid^="gcal-chip-ev-${DOVOLENA}:"]`);
  expect(segmenty.length === 3, `vícedenní nepřítomnost = 3 chipy, jeden na den (${segmenty.length})`);
  expect(await page.evaluate((id) => { const el = document.querySelector(`[data-testid="gcal-chip-ev-${id}:${new Date().toLocaleDateString('en-CA')}"]`); return !!el && /resitel-kal/.test(el.textContent) && el.dataset.prvni === 'true'; }, DOVOLENA), 'první chip nese jméno nepřítomného a data-prvni');
  await page.click(`[data-testid="kal-filtr-kalendar-${FIREMNI}"] .gcal-custom-checkbox`);
  await sleep(500);
  expect(!(await page.$(chipSel('18:00 Večírek'))) && (await page.$$(`[data-testid^="gcal-chip-ev-${DOVOLENA}:"]`)).length === 3, 'odškrtnutí Firemní schová jen jeho události');
  expect(await page.evaluate(() => (localStorage.getItem('kb-calendar-hidden-cals') || '').length > 2), 'skryté kalendáře se pamatují v prohlížeči');
  await page.click(`[data-testid="kal-filtr-kalendar-${FIREMNI}"] .gcal-custom-checkbox`);
  await sleep(500);
  // Týden: pruh „Kdo je pryč“ nad dnešním sloupcem
  await klikText(page, 'Týden', '.gcal-view-btn');
  await sleep(700);
  const pryc = await page.$eval(`[data-testid="kal-pryc-${den(0)}"]`, (el) => el.textContent).catch(() => '');
  expect(/resitel/i.test(pryc), `Týden ukazuje „Kdo je pryč“ s řešitelem (${pryc})`);
  await klikText(page, 'Měsíc', '.gcal-view-btn');
  await sleep(500);
  // detail nepřítomnosti: kalendář a osoba
  await page.click(`[data-testid="gcal-chip-ev-${DOVOLENA}:${den(0)}"]`);
  await page.waitForSelector('[data-testid="kal-dialog-udalost"]', { timeout: 8000 }).catch(() => {});
  expect(/Nepřítomnosti/.test(await page.$eval('[data-testid="udalost-kalendar"]', (el) => el.textContent).catch(() => '')), 'detail nepřítomnosti ukazuje kalendář Nepřítomnosti');
  const osobaText = await page.$eval('[data-testid="udalost-osoba"]', (el) => el.textContent).catch(() => '(chybí)');
  expect(/resitel/i.test(osobaText), `a koho se týká — správce ji smí měnit (${osobaText})`);
  await page.keyboard.press('Escape');
  await sleep(400);
  // KB-06 (external review 14. 12. 2026): an APPROVED time off of two people, only the note edited in the
  // dialog → both people stay, the approval stays (with who decided and their note). The dialog used to send
  // just the first person, which dropped the other one and turned the approval back into a request.
  expect((await inst.api('POST', '/api/kb/calendars/save', { token: V, body: { id: NEPR, needs_approval: true } })).json.calendar.needs_approval === true, 'Nepřítomnosti: schvalování zapnuto');
  // a free day of the current month (a month cell shows at most 3 chips; today is full)
  const DEN_DVA = new Date().getDate() <= 20 ? den(7) : den(-7);
  rk = await inst.api('POST', '/api/kb/events/save', { token: V, body: { title: 'Veletrh – oba pryč', day: DEN_DVA, calendar: NEPR, participants: [RESITEL, VLASTNIK] } });
  const DVA = rk.json.event && rk.json.event.id;
  expect(rk.status === 200 && rk.json.event.away.length === 2, `nepřítomnost dvou lidí (${rk.status} ${JSON.stringify(rk.json.event && rk.json.event.away)})`);
  rk = await inst.api('POST', '/api/kb/events/decide', { token: V, body: { id: DVA, decision: 'approved', note: 'Schváleno na veletrh' } });
  expect(rk.status === 200 && rk.json.event.status === 'approved', `schváleno (${rk.status} ${rk.json && rk.json.error})`);
  await otevriKalendar(page);
  await page.click(`[data-testid="gcal-chip-ev-${DVA}"]`);
  await page.waitForSelector('[data-testid="udalost-poznamka"]', { timeout: 8000 }).catch(() => {});
  const osobyDva = await page.$eval('[data-testid="udalost-osoba"]', (el) => el.textContent).catch(() => '');
  await page.type('[data-testid="udalost-poznamka"]', 'Stánek č. 12');
  await page.click('[data-testid="udalost-ulozit"]');
  await H.waitFor(async () => ((await inst.api('GET', `/api/kb/events?from=${DEN_DVA}&to=${DEN_DVA}`, { token: V })).json.events || []).some((e) => e.id === DVA && /Stánek/.test(e.note)), 8000).catch(() => {});
  const poDva = ((await inst.api('GET', `/api/kb/events?from=${DEN_DVA}&to=${DEN_DVA}`, { token: V })).json.events || []).find((e) => e.id === DVA) || {};
  expect(/Stánek č\. 12/.test(poDva.note || ''), `poznámka uložena (${poDva.note})`);
  expect((poDva.away || []).slice().sort().join() === [RESITEL, VLASTNIK].sort().join(), `úprava poznámky nechala obě osoby (${JSON.stringify(poDva.away)}; dialog ukazoval „${osobyDva}“)`);
  expect(poDva.status === 'approved' && poDva.decision_note === 'Schváleno na veletrh', `schválení i poznámka rozhodnutí zůstaly (${poDva.status}, ${poDva.decision_note})`);
  await inst.api('POST', '/api/kb/calendars/save', { token: V, body: { id: NEPR, needs_approval: false } });
  await sleep(400);
  // rezervace zasedačky dialogem: kalendář → čas → uložit = konec +60 min
  await page.click('.gcal-create-primary-btn');
  await page.waitForSelector('[data-testid="kal-nova-udalost"]', { timeout: 8000 }).catch(() => {});
  await page.click('[data-testid="kal-nova-udalost"]');
  await page.waitForSelector('[data-testid="udalost-kalendar"]', { timeout: 8000 }).catch(() => {});
  await page.click('[data-testid="udalost-kalendar"]');
  await page.waitForSelector(`[data-testid="udalost-kalendar-${ZASEDACKA}"]`, { timeout: 5000 }).catch(() => {});
  await page.click(`[data-testid="udalost-kalendar-${ZASEDACKA}"]`);
  await sleep(300);
  await page.type('[data-testid="udalost-nazev"]', 'Schůzka s klientem');
  const nastavCas = (sel, v) => page.$eval(sel, (el, val) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, val);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, v);
  expect(await page.$eval('[data-testid="udalost-ulozit"]', (el) => el.disabled), 'rezervace bez času nejde uložit');
  await nastavCas('[data-testid="udalost-cas"]', '10:00');
  await page.click('[data-testid="udalost-ulozit"]');
  await H.waitFor(async () => (await udalosti()).some((e) => e.title === 'Schůzka s klientem'), { timeout: 8000, popis: 'rezervace v API' }).catch(() => {});
  const rez = (await udalosti()).find((e) => e.title === 'Schůzka s klientem');
  expect(!!rez && rez.kind === 'resource' && rez.end_time === '11:00' && rez.calendar === ZASEDACKA, `API: rezervace Zasedačky 10:00 s dopočteným koncem 11:00 (${JSON.stringify(rez)})`);
  expect(!!(await page.waitForSelector(chipSel('10:00–11:00 Schůzka s klientem'), { timeout: 8000 }).catch(() => null)), 'chip rezervace nese rozsah 10:00–11:00');
  // kolize: 10:30 → dialog nabídne 11:00–12:00 → Použít → uložit
  await page.click('.gcal-create-primary-btn');
  await page.waitForSelector('[data-testid="kal-nova-udalost"]', { timeout: 8000 }).catch(() => {});
  await page.click('[data-testid="kal-nova-udalost"]');
  await page.waitForSelector('[data-testid="udalost-kalendar"]', { timeout: 8000 }).catch(() => {});
  await page.click('[data-testid="udalost-kalendar"]');
  await page.waitForSelector(`[data-testid="udalost-kalendar-${ZASEDACKA}"]`, { timeout: 5000 }).catch(() => {});
  await page.click(`[data-testid="udalost-kalendar-${ZASEDACKA}"]`);
  await sleep(300);
  await page.type('[data-testid="udalost-nazev"]', 'Pohovor');
  await nastavCas('[data-testid="udalost-cas"]', '10:30');
  await nastavCas('[data-testid="udalost-konec-cas"]', '11:30');
  await page.click('[data-testid="udalost-ulozit"]');
  const kolize = await page.waitForSelector('[data-testid="udalost-kolize"]', { timeout: 8000 }).catch(() => null);
  expect(!!kolize && /obsazen/.test(await page.$eval('[data-testid="udalost-kolize"]', (el) => el.textContent)), 'překryv → dialog ukáže kolizi (ne holou chybu)');
  expect(/11:00–12:00/.test(await page.$eval('[data-testid="udalost-kolize-pouzit"]', (el) => el.textContent).catch(() => '')), 'a nabídne nejbližší volný čas 11:00–12:00');
  await page.click('[data-testid="udalost-kolize-pouzit"]');
  await sleep(300);
  expect((await page.$eval('[data-testid="udalost-cas"]', (el) => el.value)) === '11:00' && (await page.$eval('[data-testid="udalost-konec-cas"]', (el) => el.value)) === '12:00', 'Použít dosadí 11:00–12:00');
  await page.click('[data-testid="udalost-ulozit"]');
  await H.waitFor(async () => (await udalosti()).some((e) => e.title === 'Pohovor'), { timeout: 8000, popis: 'pohovor v API' }).catch(() => {});
  const pohovor = (await udalosti()).find((e) => e.title === 'Pohovor');
  expect(!!pohovor && pohovor.time === '11:00' && pohovor.end_time === '12:00', `API: Pohovor 11:00–12:00 bez kolize (${JSON.stringify(pohovor)})`);
  // správce upraví cizí firemní akci v detailu (can_edit)
  // the dialog of the saved "Pohovor" must be gone first: a click that came before it closed
  // found no new dialog and the check below read a missing field as "read-only" (flaky, 14 Nov 2026)
  await page.waitForSelector('[data-testid="kal-dialog-udalost"]', { hidden: true, timeout: 8000 }).catch(() => {});
  // v neděli je dnešek vpravo dole a čip zakryjí oznámení „Událost … založena“ z kroků výše → klik myší trefil oznámení
  // a dialog se neotevřel (regrese v0.89 v neděli 25. 10. 2026; čekat na zmizení nejde — buňka se mezitím přeskládá)
  // → klik přímo na prvek
  // Today holds four events by now and a month cell shows three, in time order: when the calendar reloads after
  // the save, "Pohovor 11:00" takes the second place and "Večírek 18:00" moves under "+2 další". Its chip was in
  // the grid only for the ~200 ms before that reload (traced on v1.9.0 and on the new look, 2 Dec 2026: 213 and
  // 258 ms), and the suite went red whenever it came later. A person opens a hidden event from the day's window
  // ("+N další") — so does the suite; that button is in the cell before the reload as well as after it.
  await page.$eval(`[data-testid="gcal-den-${den(0)}"] .gcal-more-btn`, (el) => el.click());
  const partyCard = await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="gcal-card-"]')].find((k) => /Večírek/.test(k.textContent)), { timeout: 8000 });
  await partyCard.evaluate((el) => el.click());
  await page.waitForSelector('[data-testid="kal-dialog-udalost"]', { timeout: 8000 }).catch(() => {});
  const nazevPole = await page.$eval('[data-testid="udalost-nazev"]', (el) => ({ ro: el.readOnly, v: el.value })).catch(() => null);
  expect(!!nazevPole && nazevPole.v === 'Večírek', `detail cizí firemní akce se otevřel (${JSON.stringify(nazevPole)})`);
  expect(!!nazevPole && !nazevPole.ro, 'správce může cizí firemní akci upravit (pole nejsou jen ke čtení)');
  await page.keyboard.press('Escape');
  await sleep(400);

  console.log('== správce založí sdílený kalendář rovnou z panelu kalendáře ==');
  await otevriKalendar(page);
  expect(!!(await page.$('[data-testid="kal-novy-sdileny"]')), 'panel má tlačítko + Nový u Sdílených kalendářů');
  await page.click('[data-testid="kal-novy-sdileny"]');
  await page.waitForSelector('[data-testid="kal-dialog-novy-kalendar"]', { timeout: 5000 }).catch(() => {});
  expect(!!(await page.$('[data-testid="kal-dialog-novy-kalendar"]')), 'otevřel se dialog nového sdíleného kalendáře');
  await page.type('[data-testid="kal-novy-sdileny-nazev"]', 'Dodávka');
  await page.click('[data-testid="kal-novy-sdileny-druh-resource"]');
  await page.click('[data-testid="kal-novy-sdileny-ulozit"]');
  await H.waitFor(async () => ((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).some((c) => c.name === 'Dodávka' && c.kind === 'resource'), { timeout: 8000, popis: 'Dodávka v API' }).catch(() => {});
  const dodavka = ((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).find((c) => c.name === 'Dodávka');
  expect(!!dodavka && dodavka.kind === 'resource', 'kalendář založen z panelu (resource)');
  if (dodavka) expect(!!(await page.waitForSelector(`[data-testid="kal-filtr-kalendar-${dodavka.id}"]`, { timeout: 8000 }).catch(() => null)), 'a hned má řádek v panelu (realtime)');
  // „+ Vytvořit“ → třetí volba Sdílený kalendář → jen pro vybrané (řešitel)
  await page.waitForSelector('[data-testid="kal-dialog-novy-kalendar"]', { hidden: true, timeout: 5000 }).catch(() => {});
  await page.click('.gcal-create-primary-btn');
  await page.waitForSelector('[data-testid="kal-novy-kalendar"]', { timeout: 8000 }).catch(() => {});
  expect(!!(await page.$('[data-testid="kal-novy-kalendar"]')), 'volič „+“ nabízí správci Sdílený kalendář');
  await page.click('[data-testid="kal-novy-kalendar"]');
  await page.waitForSelector('[data-testid="kal-novy-sdileny-nazev"]', { timeout: 5000 }).catch(() => {});
  await page.type('[data-testid="kal-novy-sdileny-nazev"]', 'Vedení');
  await page.click('[data-testid="kal-novy-vid-members"]');
  expect(await page.$eval('[data-testid="kal-novy-sdileny-ulozit"]', (el) => el.disabled), 'jen vybraní bez výběru = nejde uložit');
  await page.click(`[data-testid="kal-novy-clen-${RESITEL}"]`);
  await page.click('[data-testid="kal-novy-sdileny-ulozit"]');
  await H.waitFor(async () => ((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).some((c) => c.name === 'Vedení'), { timeout: 8000, popis: 'Vedení v API' }).catch(() => {});
  const vedeni = ((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).find((c) => c.name === 'Vedení');
  expect(!!vedeni && vedeni.visibility === 'members' && JSON.stringify(vedeni.members) === JSON.stringify([RESITEL]), `kalendář jen pro vybrané s řešitelem (${JSON.stringify(vedeni && vedeni.members)})`);
  // tužka u kalendáře → úprava: přepnout na celý tým, pak smazat i s událostmi
  await otevriKalendar(page);
  if (vedeni) {
    await page.click(`[data-testid="kal-upravit-${vedeni.id}"]`);
    await page.waitForSelector('[data-testid="kal-dialog-novy-kalendar"]', { timeout: 5000 }).catch(() => {});
    expect((await page.$eval('[data-testid="kal-novy-sdileny-nazev"]', (el) => el.value).catch(() => '')) === 'Vedení', 'tužka otevře úpravu s názvem kalendáře');
    expect(await page.$eval('[data-testid="kal-novy-sdileny-druh-shared"]', (el) => el.disabled).catch(() => false), 'druh se při úpravě nemění');
    await page.click('[data-testid="kal-novy-vid-all"]');
    await page.click('[data-testid="kal-novy-sdileny-ulozit"]');
    await H.waitFor(async () => ((((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).find((c) => c.id === vedeni.id) || {}).visibility === 'all'), { timeout: 8000, popis: 'viditelnost' }).catch(() => {});
    expect(((((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).find((c) => c.id === vedeni.id) || {}).visibility === 'all'), 'z dialogu jde přepnout na celý tým');
    await inst.api('POST', '/api/kb/events/save', { token: V, body: { title: 'Porada vedení', day: den(5), time: '08:00', calendar: vedeni.id } });
    await page.waitForSelector('[data-testid="kal-dialog-novy-kalendar"]', { hidden: true, timeout: 5000 }).catch(() => {});
    await page.click(`[data-testid="kal-upravit-${vedeni.id}"]`);
    await page.waitForSelector('[data-testid="kal-novy-smazat"]', { timeout: 5000 }).catch(() => {});
    await page.click('[data-testid="kal-novy-smazat"]');
    await page.waitForSelector('[data-testid="potvrzeni-dialog"][data-state="open"]', { timeout: 8000 }).catch(() => {});
    const otazkaKal = await page.$eval('[data-testid="potvrzeni-text"]', (el) => el.innerText).catch(() => '');
    expect(/Smazat kalendář „Vedení“\? Zmizí s ním 1 událost\./.test(otazkaKal), `okno aplikace jmenuje kalendář a počet událostí („${otazkaKal.slice(0, 90)}“)`);
    expect(((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).some((c) => c.id === vedeni.id), 'před potvrzením kalendář pořád je');
    await page.click('[data-testid="potvrzeni-ano"]');
    await H.waitFor(async () => !((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).some((c) => c.id === vedeni.id), { timeout: 8000, popis: 'smazání' }).catch(() => {});
    expect(!((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).some((c) => c.id === vedeni.id), 'kalendář smazán z dialogu');
    expect(!((await inst.api('GET', `/api/kb/events?from=${den(5)}&to=${den(5)}`, { token: V })).json.events || []).some((e) => e.title === 'Porada vedení'), 'i s jeho událostí');
  }
  await page.bringToFront();
  await prihlas(page, RESITEL);
  await otevriKalendar(page);
  expect(!(await page.$('[data-testid="kal-novy-sdileny"]')), 'člen tlačítko + Nový nemá');
  await page.click('.gcal-create-primary-btn');
  await page.waitForSelector('[data-testid="kal-nova-udalost"]', { timeout: 8000 }).catch(() => {});
  expect(!(await page.$('[data-testid="kal-novy-kalendar"]')), 'členovi volič „+“ sdílený kalendář nenabízí');
  await page.keyboard.press('Escape');
  await sleep(300);
  await prihlas(page, VLASTNIK);

  console.log('== Správa organizace: sekce Sdílené kalendáře; Můj den: „Dnes chybí“ ==');
  await page.goto(`${inst.base}/admin/users?oddil=kalendare`, { waitUntil: 'networkidle2' }); // oddíl Sdílené kalendáře
  const sprava = await page.waitForSelector('[data-testid="kal-sprava"]', { visible: true, timeout: 15000 }).catch(() => null);
  expect(!!sprava, 'Správa organizace má sekci Sdílené kalendáře');
  expect(!!(await page.$(`[data-testid="kal-radek-${FIREMNI}"]`)) && !!(await page.$(`[data-testid="kal-radek-${NEPR}"]`)), 'tabulka ukazuje založené kalendáře');
  expect(!(await page.$('[data-testid="kal-predvolby"]')), 'všechny tři předvolby už existují → nabídka předvoleb zmizela');
  expect(!!(await page.$(`[data-testid="kal-schvalovani-${NEPR}"]`)) && !(await page.$(`[data-testid="kal-schvalovani-${FIREMNI}"]`)), 'přepínač schvalování jen u nepřítomností');
  await page.click('[data-testid="kal-novy-btn"]');
  await page.waitForSelector('[data-testid="kal-novy-nazev"]', { timeout: 5000 }).catch(() => {});
  await page.type('[data-testid="kal-novy-nazev"]', 'Auto');
  await page.click('[data-testid="kal-novy-druh"]');
  await page.waitForSelector('[data-testid="kal-novy-druh-resource"]', { timeout: 5000 }).catch(() => {});
  await page.click('[data-testid="kal-novy-druh-resource"]');
  await sleep(200);
  await page.click('[data-testid="kal-novy-ulozit"]');
  await H.waitFor(async () => ((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).some((c) => c.name === 'Auto'), { timeout: 8000, popis: 'Auto v API' }).catch(() => {});
  const auto = ((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).find((c) => c.name === 'Auto');
  expect(!!auto && auto.kind === 'resource', `formulář založil kalendář Auto (resource) (${JSON.stringify(auto)})`);
  if (auto) {
    await page.waitForSelector(`[data-testid="kal-archivovat-${auto.id}"]`, { timeout: 8000 }).catch(() => {});
    await page.click(`[data-testid="kal-archivovat-${auto.id}"]`);
    await H.waitFor(async () => (((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).find((c) => c.id === auto.id) || {}).archived === true, { timeout: 8000, popis: 'archivace' }).catch(() => {});
    expect((((await inst.api('GET', '/api/kb/calendars', { token: V })).json.calendars || []).find((c) => c.id === auto.id) || {}).archived === true, 'archivace z tabulky');
    expect(!!(await page.waitForSelector('[data-testid="kal-archiv-toggle"]', { timeout: 5000 }).catch(() => null)), 'archivované jdou rozbalit');
  }
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  const prycDoma = await page.waitForSelector('[data-testid="myday-pryc"]', { timeout: 15000 }).catch(() => null);
  const prycDomaText = prycDoma ? await page.evaluate((el) => el.textContent, prycDoma) : '';
  expect(/resitel/i.test(prycDomaText), `Můj den na titulce říká „Dnes chybí: řešitel“ (${prycDomaText})`);

  console.log('== schvalování nepřítomnosti v dialogu (správce) ==');
  await inst.api('POST', '/api/kb/calendars/save', { token: V, body: { id: NEPR, needs_approval: true } });
  const zad = await inst.api('POST', '/api/kb/events/save', { token: W, body: { title: 'Hory', day: den(1), end_day: den(2), calendar: NEPR } });
  expect(zad.status === 200 && zad.json.event.status === 'requested', 'řešitel požádal o nepřítomnost');
  await otevriKalendar(page);
  const chipZad = await page.waitForSelector(`[data-testid="gcal-chip-ev-${zad.json.event.id}:${den(1)}"]`, { timeout: 8000 }).catch(() => null);
  expect(!!chipZad, 'žádost je v kalendáři správce');
  if (chipZad) await chipZad.click();
  await page.waitForSelector('[data-testid="udalost-stav"]', { timeout: 8000 }).catch(() => {});
  expect((await page.$eval('[data-testid="udalost-stav"]', (el) => el.dataset.stav).catch(() => '')) === 'requested', 'detail ukazuje stav „čeká na schválení“');
  expect(!!(await page.$('[data-testid="udalost-schvalit"]')) && !!(await page.$('[data-testid="udalost-zamitnout"]')), 'správce má Schválit / Zamítnout');
  expect(!(await page.$('[data-testid="udalost-posoudit"]')), '„Posoudit s asistentem“ se bez AI na instanci nenabízí (tlačítko vede do panelu asistenta)');
  await page.type('[data-testid="udalost-rozhodnuti-pozn"]', 'Dobře, užij si to');
  await page.click('[data-testid="udalost-schvalit"]');
  await H.waitFor(async () => ((await udalosti()).find((e) => e.id === zad.json.event.id) || {}).status === 'approved', { timeout: 8000, popis: 'schválení' }).catch(() => {});
  const zadPo = (await udalosti()).find((e) => e.id === zad.json.event.id);
  expect(!!zadPo && zadPo.status === 'approved' && zadPo.decision_note === 'Dobře, užij si to', `API: schváleno s poznámkou (${JSON.stringify(zadPo && zadPo.status)})`);

  console.log('== lite: kalendář na týden (jen čtení) — firemní akce, rezervace, kdo je pryč ==');
  {
    const { page: mob, novaStranka: _ns } = await H.browser({ mobil: true });
    void _ns;
    await prihlas(mob, VLASTNIK);
    await mob.goto(`${inst.base}/lite/kalendar`, { waitUntil: 'networkidle2' });
    const liteKal = await mob.waitForSelector('[data-testid="lite-kalendar"]', { timeout: 15000 }).catch(() => null);
    expect(!!liteKal, 'lite má stránku /lite/kalendar');
    expect(!!(await mob.$('a[href="/lite/kalendar"]')), 'spodní navigace lite má položku Kalendář');
    await mob.waitForSelector(`[data-testid="lite-kal-den-${den(0)}"]`, { timeout: 10000 }).catch(() => {});
    const dnesText = await mob.$eval(`[data-testid="lite-kal-den-${den(0)}"]`, (el) => el.textContent).catch(() => '');
    expect(/Večírek/.test(dnesText) && /Firemní/.test(dnesText), `dnešek v lite ukazuje firemní akci se jménem kalendáře (${dnesText.slice(0, 80)})`);
    expect(/resitel/i.test(await mob.$eval(`[data-testid="lite-kal-pryc-${den(0)}"]`, (el) => el.textContent).catch(() => '')), 'a kdo dnes chybí');
    {
      // the line of another day does not say "today" (it said "Dnes chybí" at every day)
      const zitra = await mob.$eval(`[data-testid="lite-kal-pryc-${den(1)}"]`, (el) => el.textContent).catch(() => '');
      expect(/resitel/i.test(zitra) && /Chybí|Away/.test(zitra) && !/Dnes chybí|Away today/.test(zitra), `tomorrow's line says who is away without "today" (${zitra.trim().slice(0, 60)})`);
    }
    expect(!/Dovolená/.test(dnesText) && !/Hory/.test(dnesText), 'nepřítomnosti nejsou mezi událostmi (jen v řádku „Dnes chybí“)');
    await mob.close().catch(() => {});
  }

  // 409 u rezervace zasedačky je ZÁMĚR (kolize → dialog nabídne volný čas); prohlížeč ho přesto loguje jako chybu zdroje
  const chybyMimoKolizi = chyby.filter((c) => !/status of 409/.test(c));
  expect(chybyMimoKolizi.length === 0, `konzole bez chyb (${chybyMimoKolizi.length}${chybyMimoKolizi.length ? ': ' + chybyMimoKolizi[0].slice(0, 160) : ''})`);
}, { nazev: 'UI-KALENDAR' });
