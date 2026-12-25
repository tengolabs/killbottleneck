// UI e2e: ČASOVÁ OSA (Gantt) na stránce Úkoly — vydání v0.57-beta.
//
// Nový čtvrtý pohled (od 17. 9. 2026 záložka na 3. pozici: Tabulka | Kalendář |
// Časová osa | Kanban): horizontální osa seskupená po projektech, škály Dny/Týdny/Měsíce
// (ISO týdny, kvartální hlavička), navigace −1/Dnes/+1, značka Dnes, položky
// po termínu s červeným prstencem. Volba pohledu se pamatuje (kb-tasks-view).
//
// Fixtura: projekt se 4 cíli — po termínu (včera), dnes, budoucí (+10 dní),
// hotový (+5 dní), a dva úkoly bez řešitele a bez termínu (n6 a pod ním n7).
// Vše přes API uživatele.
//
// MUTAČNÍ DŮKAZ: na image z main sada ČERVENÁ — záložka „Časová osa" neexistuje.
// F2-08 (analysis 6, 25 Dec 2026): on v1.19.1 the filter "Unassigned" leaves the axis empty
// ("Žádné položky k zobrazení") while the table lists the tasks — the axis filtered the already
// filtered steps a second time by its own rule, which did not know that value.
// F3-05 (analýza kódu 3, 4. 11. 2026): uzel n5 s PLÁNEM (+8) a termínem (+10) — pruh
// musí začínat plánem (`data-od`); před opravou osa četla `node.planned_on`, strom ale
// nese `plannedOn`, takže začátek byl vždy termín − 3 dny (image v0.98-beta: ČERVENÁ).
const H = require('./_harness');
const C = require('./_clovek');
const { expect, sleep } = H;

const UCET = 'osa@e2e.cz';
const den = (posun) => {
  const d = new Date();
  d.setDate(d.getDate() + posun);
  return d.toISOString().slice(0, 10);
};

H.beh(async () => {
  // bez úvodní mapy — sada kontroluje přesné názvy cílů, výchozí obsah by rušil
  const inst = await H.startInstance({ slug: 'casova-osa', env: { KB_UVODNI_MAPA: 0 } });

  const reg = await inst.register(UCET);
  expect(reg.status === 200, `účet založen (${reg.status})`);
  const T = await inst.login(UCET);

  const mapa = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T, body: {
    title: 'Rozjezd kavárny',
    nodes: [
      { id: 'apex', type: 'apexNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', apexText: 'ROZJEZD KAVÁRNY', title: 'ROZJEZD KAVÁRNY', status: 'todo' } },
      { id: 'n1', type: 'goalNode', position: { x: 0, y: 380 }, data: { title: 'Zpožděná kolaudace', status: 'todo', deadline: den(-1), owner: UCET } },
      { id: 'n2', type: 'goalNode', position: { x: 250, y: 380 }, data: { title: 'Dnešní ochutnávka', status: 'in_progress', deadline: den(0), owner: UCET } },
      { id: 'n3', type: 'goalNode', position: { x: 500, y: 380 }, data: { title: 'Budoucí otevření', status: 'todo', deadline: den(10), owner: UCET } },
      { id: 'n4', type: 'goalNode', position: { x: 750, y: 380 }, data: { title: 'Hotové vybavení', status: 'done', deadline: den(5), owner: UCET } },
      // F3-05: plán uzlu (+8) musí posunout začátek pruhu (termín +10)
      { id: 'n5', type: 'goalNode', position: { x: 1000, y: 380 }, data: { title: 'Plánovaný start', status: 'todo', deadline: den(10), plannedOn: den(8), owner: UCET } },
      { id: 'n6', type: 'goalNode', position: { x: 1250, y: 380 }, data: { title: 'Nápojový lístek', status: 'todo' } },
      { id: 'n7', type: 'goalNode', position: { x: 1250, y: 700 }, data: { title: 'Vybrat dodavatele kávy', status: 'todo' } },
    ],
    edges: [
      { id: 'e1', source: 'apex', target: 'n1' }, { id: 'e2', source: 'apex', target: 'n2' },
      { id: 'e3', source: 'apex', target: 'n3' }, { id: 'e4', source: 'apex', target: 'n4' },
      { id: 'e5', source: 'apex', target: 'n5' }, { id: 'e6', source: 'apex', target: 'n6' },
      { id: 'e7', source: 'n6', target: 'n7' },
    ],
  } })).json;
  expect(!!mapa.id, 'projekt s termíny založen');

  const { page, chyby } = await H.browser();
  await page.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#email');
  await page.type('#email', UCET);
  await page.type('#password', H.PW);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
  await sleep(1200);

  // od 14. 10. 2026 má Kalendář vlastní stránku /kalendar (Richard) — na /tasks zůstávají 3 pohledy
  console.log('== /tasks: pořadí záložek Tabulka | Časová osa | Kanban (Richard 17. 9.; Kalendář od 14. 10. na /kalendar) ==');
  await page.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' });
  await sleep(1200);
  const zalozky = await page.evaluate(() =>
    [...document.querySelectorAll('[role="tab"]')].map((el) => (el.textContent || '').trim()));
  expect(zalozky.length >= 3, `lišta pohledů má ${zalozky.length} záložky`);
  expect(zalozky.slice(0, 3).join(' | ') === 'Tabulka | Časová osa | Kanban',
    `pořadí pohledů: ${zalozky.slice(0, 3).join(' | ')} (čeká se Tabulka | Časová osa | Kanban)`);

  console.log('== přepnutí na Časovou osu: projekt, cíle, týdenní hlavička, Dnes ==');
  // skutečný klik myší (syntetické el.click() radixový TabsTrigger nepřepne)
  const klikTab = async (text) => {
    for (const h of await page.$$('[role="tab"]')) {
      if ((await page.evaluate((el) => (el.textContent || '').trim(), h)) === text) { await h.click(); break; }
    }
    await page.waitForFunction((tx) => {
      const el = [...document.querySelectorAll('[role="tab"]')].find((t2) => (t2.textContent || '').trim() === tx);
      return el && (el.getAttribute('aria-selected') === 'true' || el.dataset.state === 'active');
    }, { timeout: 10000 }, text).catch(() => {});
    await sleep(1200);
  };
  await klikTab('Časová osa');
  const telo = await page.evaluate(() => document.body.innerText);
  expect(/Rozjezd kavárny/.test(telo), 'levý strom ukazuje projekt');
  for (const cil of ['Zpožděná kolaudace', 'Dnešní ochutnávka', 'Budoucí otevření', 'Hotové vybavení']) {
    expect(telo.includes(cil), `cíl „${cil}" je na ose`);
  }
  expect(/\d+\. týden/.test(telo), 'týdenní hlavička ukazuje číslo ISO týdne (výchozí škála Týdny)');
  // F3-05: začátek pruhu uzlu = jeho plán (plannedOn), bez plánu dosavadní náhrada termín − 3 dny
  // klíč položky uzlu na ose = `node-<mapa>-<node.id>`, kde node.id ze stromu je `node-item-<mapa>-<uzel>`
  const odPruhu = (uzel) => page.$eval(`[data-testid="osa-pruh-node-${mapa.id}-node-item-${mapa.id}-${uzel}"]`, (el) => el.getAttribute('data-od')).catch(() => null);
  const odN5 = await odPruhu('n5');
  expect(odN5 === den(8), `pruh uzlu s plánem začíná plánem: ${odN5} (čeká se ${den(8)}, termín je ${den(10)}) (F3-05)`);
  const odN3 = await odPruhu('n3');
  expect(odN3 === den(7), `pruh uzlu bez plánu začíná termín − 3 dny: ${odN3} (čeká se ${den(7)})`);
  expect(/\bDnes\b/.test(telo), 'značka/tlačítko Dnes existuje');
  // po termínu = červený prstenec (ring-red na značce, ring-rose na pruhu)
  const poTerminu = await page.evaluate(() =>
    document.querySelectorAll('[class*="ring-red-500"], [class*="ring-rose-500"]').length);
  expect(poTerminu >= 1, `položka po termínu má červené zvýraznění (${poTerminu} prvků)`);

  console.log('== škály: Dny (dny v týdnu) a Měsíce (kvartál + měsíc) ==');
  const klikText = async (text) => {
    for (const h of await page.$$('button')) {
      if ((await page.evaluate((el) => (el.textContent || '').trim(), h)) === text) { await h.click(); break; }
    }
    await sleep(800);
  };
  await klikText('Dny');
  const teloDny = await page.evaluate(() => document.body.innerText);
  expect(/\b(Po|Út|St|Čt|Pá)\b/.test(teloDny), 'denní škála ukazuje zkratky dnů v týdnu');
  expect(/−?-?1\s?D/.test(teloDny.replace(/−/g, '-')) || /1D/.test(teloDny), 'krokovací tlačítka se přepnula na dny (±1D)');
  await klikText('Měsíce');
  const teloMesice = await page.evaluate(() => document.body.innerText);
  expect(/Q[1-4]\s+\d{4}/.test(teloMesice), 'měsíční škála ukazuje kvartální pruh (Q…)');
  await klikText('Týdny');

  console.log('== navigace: −1T a zpět Dnes (bez pádu, plátno žije) ==');
  await klikText('-1T');
  await klikText('Dnes');
  const teloPo = await page.evaluate(() => document.body.innerText);
  expect(/\d+\. týden/.test(teloPo), 'po návratu Dnes je týdenní hlavička dál vykreslená');

  console.log('== filtry: osa ukazuje tytéž úkoly jako tabulka (F2-08) ==');
  // the titles from the top to the bottom: rows of the axis × rows of the table
  const naOse = () => page.$$eval('[data-testid^="osa-radek-"] span[title]', (els) => els.map((e) => e.getAttribute('title')).filter((v) => !/@|Založeno|Probíhá|Hotovo/.test(v)));
  const vTabulce = () => page.$$eval('[data-testid="obsah"] table tbody tr td:nth-child(2) span.text-sm', (els) => els.map((e) => (e.textContent || '').trim()));
  const srovnej = async (popis, ceka) => {
    const osa = await naOse();
    await klikTab('Tabulka');
    const tab = await vTabulce();
    await klikTab('Časová osa');
    expect(osa.join(' | ') === ceka.join(' | '), `${popis}: osa ukazuje [${osa.join(', ')}] (čeká se [${ceka.join(', ')}])`);
    expect(osa.join(' | ') === tab.join(' | '), `${popis}: tabulka totéž [${tab.join(', ')}]`);
  };
  const vsechny = ['ROZJEZD KAVÁRNY', 'Zpožděná kolaudace', 'Dnešní ochutnávka', 'Budoucí otevření', 'Hotové vybavení', 'Plánovaný start', 'Nápojový lístek', 'Vybrat dodavatele kávy'];
  await srovnej('bez filtru', vsechny);
  const OSOBA = '[data-testid="tasks-filter-assignee"]';
  await C.vyber(page, OSOBA, { special: '__none__' });
  await sleep(500);
  await srovnej('Nepřiřazené', ['ROZJEZD KAVÁRNY', 'Nápojový lístek', 'Vybrat dodavatele kávy']);
  await C.vyber(page, OSOBA, { special: '__all__' });
  await sleep(300);
  await page.type('input[placeholder^="Hledat úkol"]', 'dodavatele');
  await sleep(500);
  await srovnej('hledání „dodavatele“ (nadřazené úkoly drží souvislost)', ['ROZJEZD KAVÁRNY', 'Nápojový lístek', 'Vybrat dodavatele kávy']);
  await page.click('input[placeholder^="Hledat úkol"]', { clickCount: 3 });
  await page.keyboard.press('Backspace');
  await sleep(400);

  console.log('== klik na řádek otevře okno úkolu ==');
  await page.click(`[data-testid="osa-radek-node-${mapa.id}-node-item-${mapa.id}-n6"]`);
  await page.waitForSelector('[role="dialog"]', { timeout: 8000 }).catch(() => {});
  await sleep(500);
  const okno = await page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); return d ? [...d.querySelectorAll('input, textarea')].map((e) => e.value).join('|') : ''; });
  expect(okno.includes('Nápojový lístek'), `okno úkolu z osy nese jeho název (${okno.slice(0, 60)})`);
  await page.keyboard.press('Escape');
  await sleep(500);

  console.log('== volba pohledu se pamatuje (kb-tasks-view) ==');
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(1500);
  const aktivni = await page.evaluate(() => {
    const el = [...document.querySelectorAll('[role="tab"]')].find((t) => t.getAttribute('aria-selected') === 'true' || t.dataset.state === 'active');
    return el ? (el.textContent || '').trim() : '';
  });
  expect(aktivni === 'Časová osa', `po reloadu je aktivní pohled „${aktivni}" (čeká se Časová osa)`);

  console.log('== English: no Czech word is left on the axis ==');
  // the language of the account wins over the one stored in the browser
  const ja = (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: UCET, password: H.PW } })).json;
  await inst.api('PATCH', `/api/collections/users/records/${ja.record.id}`, { token: ja.token, body: { language: 'en' } });
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(1500);
  const anglicky = await page.evaluate(() => (document.querySelector('[data-testid="osa-hlavicka-vlevo"]') || document.body).closest('.flex-1.overflow-hidden, .kb-card, .rounded-xl, body').parentElement.innerText);
  expect(/Drag with a finger or the mouse to move/.test(anglicky) && !/Posouvejte/.test(anglicky), `the hint under the axis is English (${(anglicky.match(/💡[^\n]*/) || ['no hint'])[0]})`);

  expect(chyby.length === 0, `konzole bez chyb (${chyby.length}${chyby.length ? ': ' + chyby[0].slice(0, 160) : ''})`);
}, { nazev: 'UI-CASOVA-OSA' });
