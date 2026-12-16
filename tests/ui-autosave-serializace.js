// UI e2e: SERIALIZACE VLASTNÍCH PATCHŮ + KANONICKÝ OTISK PŘI NAČTENÍ
// (nálezy F1-01 a F1-03, analýza kódu 27. 8. 2026; oprava hooks/useMapAutosave.js).
//   • F1-01: vlastní PATCH letí déle než debounce 1,2 s (odpověď pozdržená přes
//     CDP Fetch, requestStage=Response) a uživatel mezitím píše dál → druhé kolo
//     NESMÍ odejít se starým base_updated. Dřív: 409 → dialog „Mapa byla mezitím
//     změněna" kvůli VLASTNÍMU uložení a „Načíst znovu" = ztráta poslední úpravy.
//     Po opravě autosave počká a odešle AKTUÁLNÍ stav — žádný 409, žádný dialog,
//     v DB jsou OBĚ úpravy.
//   • F1-03: STARÝ záznam v DB (data uzlů jen title/status, bez novějších
//     kanonických klíčů) → otisk z načtení byl dřív SYROVÝ, nerovnal se
//     kanonickému, a první `dimensions` změna (stisk Čitelnosti) poslala PATCH
//     shodný s DB. Po opravě NEODEJDE ŽÁDNÝ zápis. POCTIVĚ: dnešním API takový
//     záznam nevyrobíš (create/update hook data kanonizuje normalizeNodeShapes,
//     superuser nevyjímaje) — starý tvar se zapisuje PŘÍMO do SQLite přes named
//     volume, jako by ho uložila verze před přidáním klíčů canonicalNodeData.
// Mutační důkaz: na image z mainu (kb-autosave-0) MUSÍ obě sekce zčervenat.
const { execSync } = require('child_process');
const H = require('./_harness');
const { expect, sleep } = H;

const EMAIL = 'editor@example.com';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'autosave-serializace', env: { KB_UVODNI_MAPA: 0 }, volume: true });
  await inst.register(EMAIL, { name: 'Editor', role: 'admin' });
  const A = await inst.login(EMAIL);

  const uzly = (pref) => [
    { id: 'root', type: 'apexNode', position: { x: 250, y: 0 }, data: { title: `Cíl ${pref}`, status: 'todo' } },
    { id: 'n1', type: 'goalNode', position: { x: 40, y: 260 }, data: { title: `${pref} Alfa`, status: 'todo' } },
    { id: 'n2', type: 'goalNode', position: { x: 460, y: 260 }, data: { title: `${pref} Beta`, status: 'todo' } },
  ];
  const hrany = [{ id: 'e1', source: 'root', target: 'n1' }, { id: 'e2', source: 'root', target: 'n2' }];
  const zalozMapu = async (title) => {
    const r = await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: { title, nodes: uzly(title[0]), edges: hrany } });
    if (!r.json?.id) throw new Error(`založení mapy „${title}" selhalo: ${r.status}`);
    return r.json;
  };

  const { page, chyby } = await H.browser({ viewport: { width: 1920, height: 1000 } });
  await page.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#email');
  await page.type('#email', EMAIL);
  await page.type('#password', H.PW);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
  await sleep(1000);

  // ======================= F1-01: serializace vlastních PATCHů =======================
  console.log('== F1-01: PATCH pomalejší než debounce + další psaní → žádný 409, žádný dialog, obě úpravy v DB ==');
  const mapA = await zalozMapu('Serializace');
  await page.goto(`${inst.base}/map/${mapA.id}`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.react-flow__node[data-id="n1"]', { timeout: 45000 });
  await sleep(4000); // usadit — případný otiskový PATCH po načtení (vada F1-03 na mainu) musí doběhnout PŘED scénářem

  const patchOdpovedi = [];
  page.on('response', (r) => {
    if (r.request().method() === 'PATCH' && /\/api\/collections\/goalmaps\/records\//.test(r.url())) patchOdpovedi.push(r.status());
  });
  // Pozdržení ODPOVĚDI prvního PATCHe o 4 s (server ho už zpracoval — přesně
  // scénář nálezu: PATCH1 v letu, debounce druhé úpravy vyprší dřív).
  const cdp = await page.target().createCDPSession();
  let zdrzujeme = false; let zdrzenychPatchu = 0;
  cdp.on('Fetch.requestPaused', (ev) => {
    const pokracuj = () => cdp.send('Fetch.continueResponse', { requestId: ev.requestId })
      .catch(() => cdp.send('Fetch.continueRequest', { requestId: ev.requestId }).catch(() => { /* stránka už jinde */ }));
    if (zdrzujeme && ev.request.method === 'PATCH' && zdrzenychPatchu === 0) { zdrzenychPatchu++; setTimeout(pokracuj, 4000); } else pokracuj();
  });
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/collections/goalmaps/records/*', requestStage: 'Response' }] });
  zdrzujeme = true;

  // přejmenování mapy = úprava TÉHOŽ pole dvakrát po sobě („A", pak „AB") —
  // přesně příklad z nálezu; kolizi na hlavičce tichý merge nikdy nesmí slít
  const prejmenujMapu = async (stary, novy) => {
    const klik = await page.evaluate((s) => {
      const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '') === s);
      if (!b) return false; b.click(); return true;
    }, stary);
    if (!klik) return false;
    await sleep(400);
    const pole = await page.evaluate((s) => {
      const el = [...document.querySelectorAll('input')].find((i) => i.value === s);
      if (!el) return false; el.focus(); el.setSelectionRange(0, el.value.length); return true;
    }, stary);
    if (!pole) return false;
    await page.keyboard.type(novy);
    await page.keyboard.press('Enter');
    return true;
  };
  expect(await prejmenujMapu('Serializace', 'Serializace A'), 'přejmenování 1 („Serializace A")');
  await H.waitFor(() => zdrzenychPatchu === 1, { timeout: 8000, popis: 'PATCH 1 odeslán (odpověď držíme 4 s)' });
  expect(await prejmenujMapu('Serializace A', 'Serializace AB'), 'přejmenování 2 („Serializace AB") BĚHEM letícího PATCHe');
  await sleep(9000); // držená odpověď 4 s + debounce + druhé kolo + rezerva
  zdrzujeme = false;
  expect(!(await page.evaluate(() => document.body.innerText.includes('Mapa byla mezitím změněna'))),
    'dialog konfliktu se NEOBJEVIL (vlastní uložení není cizí změna)');
  expect(patchOdpovedi.length >= 1 && patchOdpovedi.length <= 4, `PATCHe odešly a netočí se dokola (${patchOdpovedi.length}×)`);
  expect(!patchOdpovedi.includes(409), `žádný PATCH neskončil 409 (statusy: ${patchOdpovedi.join(', ') || 'žádné'})`);
  const poA = (await inst.api('GET', `/api/collections/goalmaps/records/${mapA.id}`, { token: A })).json;
  expect(poA.title === 'Serializace AB', `v DB jsou OBĚ úpravy názvu („${poA.title}")`);
  expect((poA.nodes || []).length === 3, `uzly mapy zůstaly netknuté (${(poA.nodes || []).length})`);
  await cdp.send('Fetch.disable');

  // ======================= letící PATCH + odchod (panel 31. 8. 2026) =======================
  // PATCH 1 letí (odpověď držená 4 s), uživatel mezitím udělá druhou úpravu a
  // HNED odejde z mapy. Flush z cleanupu load-efektu dřív jen přeplánoval
  // saveTimer na 300 ms — a ten cleanup autosave efektu při unmountu VŽDY
  // smazal → druhá úprava se tiše ztratila. Po opravě flush na letící PATCH
  // počká (inFlightPromise) a pošle aktuální stav; v DB jsou OBĚ úpravy.
  console.log('== letící PATCH + odchod z mapy → obě úpravy v DB ==');
  const mapC = await zalozMapu('Odchod');
  await page.goto(`${inst.base}/map/${mapC.id}`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.react-flow__node[data-id="n1"]', { timeout: 45000 });
  await sleep(4000); // usadit (viz F1-01)
  zdrzenychPatchu = 0;
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/collections/goalmaps/records/*', requestStage: 'Response' }] });
  zdrzujeme = true;
  expect(await prejmenujMapu('Odchod', 'Odchod A'), 'přejmenování 1 („Odchod A")');
  await H.waitFor(() => zdrzenychPatchu === 1, { timeout: 8000, popis: 'PATCH 1 odeslán (odpověď držíme 4 s)' });
  expect(await prejmenujMapu('Odchod A', 'Odchod AB'), 'přejmenování 2 („Odchod AB") BĚHEM letícího PATCHe');
  // okamžitý odchod z mapy uvnitř aplikace (Home) — editor nemá horní lištu,
  // proto přechod routeru jako při kliku na logo (pushState + popstate)
  await page.evaluate(() => { window.history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await sleep(300);
  expect(await page.evaluate(() => location.pathname === '/' && !document.querySelector('.react-flow__node')), 'odchod z mapy hned po druhé úpravě');
  await sleep(5000); // držená odpověď 4 s + flush PATCH + rezerva
  zdrzujeme = false;
  await cdp.send('Fetch.disable');
  const poC = (await inst.api('GET', `/api/collections/goalmaps/records/${mapC.id}`, { token: A })).json;
  expect(poC.title === 'Odchod AB', `v DB jsou OBĚ úpravy — druhá se při odchodu neztratila („${poC.title}")`);
  expect((poC.nodes || []).length === 3, `uzly mapy zůstaly netknuté (${(poC.nodes || []).length})`);

  // ======================= KB-03 (external review 14. 12. 2026): three saves in a row =======================
  // A is held → AB + the tab is hidden (visibilitychange flush waits for A) → A released → the follow-up
  // AB is held → the tab is visible again, ABC + leaving the map → AB released. The leave flush used to
  // await the promise of A (already settled), see the follow-up AB still flying and give up: the server
  // kept AB. Every request is released by hand, so the order is the same on every run.
  // The requests are held by a small proxy in front of the instance, not through CDP: a `keepalive`
  // request (the flush when the tab is hidden) leaves through the browser process and CDP Fetch of the
  // page never sees it. A held PATCH is not forwarded until released (or answered 500 by `selz`).
  const http = require('http');
  const cil = new URL(inst.base);
  const drzene = [];
  let drzet = false;
  const patche = [];
  const proxy = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const posli = () => {
        const up = http.request({ host: cil.hostname, port: cil.port, method: req.method, path: req.url, headers: { ...req.headers, host: cil.host } }, (ur) => {
          if (req.method === 'PATCH' && /\/api\/collections\/goalmaps\/records\//.test(req.url)) patche.push(ur.statusCode);
          res.writeHead(ur.statusCode, ur.headers);
          ur.pipe(res);
        });
        up.on('error', () => { try { res.writeHead(502); res.end(); } catch { /* closed */ } });
        up.end(body);
      };
      if (drzet && req.method === 'PATCH' && /\/api\/collections\/goalmaps\/records\//.test(req.url)) {
        let title = '?'; try { title = JSON.parse(body.toString('utf8')).title; } catch { /* not json */ }
        drzene.push({ title, pust: posli, selz: () => { patche.push(500); res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"message":"simulated failure"}'); } });
      } else posli();
    });
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  const PB = `http://127.0.0.1:${proxy.address().port}`;
  // the session lives per origin — sign in once more through the proxy
  await page.goto(`${PB}/login`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#email');
  await page.type('#email', EMAIL);
  await page.type('#password', H.PW);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
  await sleep(1000);
  const skryj = (skryto) => page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, skryto);
  const triZapisy = async (nazev, odchod) => {
    const mapa = await zalozMapu(nazev);
    await page.goto(`${PB}/map/${mapa.id}`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.react-flow__node[data-id="n1"]', { timeout: 45000 });
    await sleep(4000);
    drzene.length = 0; patche.length = 0;
    drzet = true;
    expect(await prejmenujMapu(nazev, `${nazev} A`), `${nazev}: název A`);
    await H.waitFor(() => drzene.length === 1, { timeout: 8000, popis: 'zápis A odeslán a držen' });
    expect(await prejmenujMapu(`${nazev} A`, `${nazev} AB`), `${nazev}: název AB během zápisu A`);
    await skryj(true);
    await sleep(500);
    drzene[0].pust();
    await H.waitFor(() => drzene.length === 2, { timeout: 8000, popis: 'navazující zápis AB odeslán a držen' }).catch(async (e) => {
      const db = (await inst.api('GET', `/api/collections/goalmaps/records/${mapa.id}`, { token: A })).json;
      console.log(`  diagnostika: drženo ${drzene.length} (${drzene.map((d) => d.title).join(', ')}), odpovědi PATCH ${patche.join(', ')}, v DB „${db.title}"`);
      throw e;
    });
    expect(drzene[1].title === `${nazev} AB`, `${nazev}: navazující zápis nese AB („${drzene[1].title}")`);
    await skryj(false);
    expect(await prejmenujMapu(`${nazev} AB`, `${nazev} ABC`), `${nazev}: název ABC během zápisu AB`);
    await odchod();
    await sleep(500);
    return mapa;
  };
  const domu = () => page.evaluate(() => { window.history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); });

  console.log('== KB-03: A → AB (karta skrytá) → ABC + odchod domů → server má ABC ==');
  const mapK = await triZapisy('Fronta', domu);
  drzene[1].pust();
  await H.waitFor(() => drzene.length === 3, { timeout: 8000, popis: 'po doběhnutí AB odešel zápis ABC' }).catch(() => {});
  expect(drzene.length === 3 && drzene[2].title === 'Fronta ABC', `po AB odešel zápis ABC (${drzene.map((d) => d.title).join(' → ')})`);
  if (drzene[2]) drzene[2].pust();
  await sleep(1500);
  const poK = (await inst.api('GET', `/api/collections/goalmaps/records/${mapK.id}`, { token: A })).json;
  expect(poK.title === 'Fronta ABC', `server vrací ABC („${poK.title}")`);
  expect(!patche.includes(409), `žádný vlastní konflikt 409 (${patche.join(', ')})`);

  console.log('== KB-03: totéž s přechodem na jinou mapu — ta zůstane netknutá ==');
  drzet = false;
  const mapJina = await zalozMapu('Jiná');
  const jinaPred = (await inst.api('GET', `/api/collections/goalmaps/records/${mapJina.id}`, { token: A })).json;
  const mapP = await triZapisy('Přechod', () => page.evaluate((id) => { window.history.pushState({}, '', `/map/${id}`); window.dispatchEvent(new PopStateEvent('popstate')); }, mapJina.id));
  drzene[1].pust();
  await H.waitFor(() => drzene.length === 3, { timeout: 8000, popis: 'po doběhnutí AB odešel zápis ABC' }).catch(() => {});
  expect(drzene.length === 3 && drzene[2].title === 'Přechod ABC', `po AB odešel zápis ABC (${drzene.map((d) => d.title).join(' → ')})`);
  if (drzene[2]) drzene[2].pust();
  await sleep(2500);
  drzet = false;
  const poP = (await inst.api('GET', `/api/collections/goalmaps/records/${mapP.id}`, { token: A })).json;
  expect(poP.title === 'Přechod ABC', `první mapa má ABC („${poP.title}")`);
  const jinaPo = (await inst.api('GET', `/api/collections/goalmaps/records/${mapJina.id}`, { token: A })).json;
  expect(jinaPo.title === jinaPred.title && jinaPo.updated === jinaPred.updated && JSON.stringify(jinaPo.nodes) === JSON.stringify(jinaPred.nodes),
    `druhá mapa beze změny dat i verze („${jinaPo.title}", ${jinaPo.updated === jinaPred.updated ? 'stejná verze' : 'JINÁ verze'})`);

  console.log('== KB-03: poslední zápis (ABC) selže → hláška o neuložených změnách ==');
  const chybPred = chyby.length; // the simulated 500 below is logged on purpose — taken out and checked apart
  await page.goto(`${PB}/`, { waitUntil: 'networkidle2' });
  const mapF = await triZapisy('Chyba', domu);
  drzene[1].pust();
  await H.waitFor(() => drzene.length === 3, { timeout: 8000, popis: 'zápis ABC odeslán' }).catch(() => {});
  if (drzene[2]) drzene[2].selz();
  await H.waitFor(() => page.evaluate(() => document.body.innerText.includes('Chyba ABC')), { timeout: 8000, popis: 'hláška o neuložených změnách' }).catch(() => {});
  expect(drzene.length === 3 && await page.evaluate(() => /nepodařilo uložit|could not be saved/.test(document.body.innerText)), 'selhání posledního zápisu se ohlásí (ne tiše)');
  const poF = (await inst.api('GET', `/api/collections/goalmaps/records/${mapF.id}`, { token: A })).json;
  expect(poF.title === 'Chyba AB', `server má poslední úspěšný stav AB („${poF.title}")`);
  const zeSelhani = chyby.splice(chybPred);
  expect(zeSelhani.every((c) => /status of 500|simulated failure/.test(c)), `konzole při podvrženém selhání jen očekávané chyby (${zeSelhani.filter((c) => !/status of 500|simulated failure/.test(c)).slice(0, 2).join(' | ') || 'ok'})`);
  drzet = false;
  await page.goto('about:blank');
  proxy.close();

  // ======================= F1-03: kanonický otisk při načtení =======================
  console.log('== F1-03: starý záznam (syrové minimální data) + stisk Čitelnosti → žádný zápis ==');
  const mapB = await zalozMapu('Otisk');
  // starý tvar záznamu: uzly jen s title/status, zapsané rovnou do SQLite
  // (kontejner stojí, PocketBase DB zavřel) — API cesta by je kanonizovala
  await page.goto('about:blank'); // ať hlídač na pozadí nehází síťové chyby do konzole, když server stojí
  inst.pause();
  execSync(`docker run --rm -e RAW -e MID -v ${inst.volume}:/d python:3.12-slim python -c "import sqlite3,os; db=sqlite3.connect('/d/data.db'); db.execute('update goalmaps set nodes=? where id=?',(os.environ['RAW'],os.environ['MID'])); db.commit(); print('prepsanych radku:', db.total_changes)"`, {
    stdio: 'inherit', env: { ...process.env, RAW: JSON.stringify(uzly('O')), MID: mapB.id },
  });
  await inst.resume(); // ⚠️ nový port = nový origin — přihlášení v prohlížeči se musí zopakovat
  const B = await inst.login(EMAIL);
  const tvarDb = (await inst.api('GET', `/api/collections/goalmaps/records/${mapB.id}`, { token: B })).json;
  const klicuN1 = Object.keys(((tvarDb.nodes || []).find((n) => n.id === 'n1') || {}).data || {}).length;
  expect(klicuN1 === 2, `záznam v DB je OPRAVDU starý tvar — data[n1] má 2 klíče (${klicuN1})`);
  const predRazitko = tvarDb.updated;

  await page.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#email');
  await page.type('#email', EMAIL);
  await page.type('#password', H.PW);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
  await sleep(1000);

  const zapisy = [];
  const sleduj = (r) => { if (['PATCH', 'POST', 'PUT'].includes(r.method()) && r.url().includes('/goalmaps/records')) zapisy.push(r.method()); };
  page.on('request', sleduj); // počítá se UŽ OD NAČTENÍ — na mainu PATCH pošle i první dimensions po startu
  await page.goto(`${inst.base}/map/${mapB.id}`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.react-flow__node[data-id="n2"]', { timeout: 45000 });
  await sleep(2500);
  const stupen = () => page.evaluate(() => [...document.querySelectorAll('[data-citelnost]')].find((x) => x.offsetParent)?.getAttribute('data-citelnost') || '');
  const stupenPred = await stupen();
  // Čitelnost je nabídka (od 1. 10. 2026) — vybrat jiný stupeň, než platí
  const jinyStupen = stupenPred === 'normal' ? 'large' : 'normal';
  expect(await H.vyberZListy(page, 'citelnost', `[data-stupen="${jinyStupen}"]`), `volba Čitelnosti „${jinyStupen}" z nabídky`);
  await sleep(3500); // debounce autosave 1,2 s + rezerva
  page.off('request', sleduj);
  expect((await stupen()) !== stupenPred, `stupeň čitelnosti se OPRAVDU přepnul („${stupenPred}" → „${await stupen()}")`);
  expect(zapisy.length === 0, `od načtení po Čitelnost neodešel ŽÁDNÝ zápis do mapy (${zapisy.join(', ') || 'žádný'})`);
  const poRazitko = (await inst.api('GET', `/api/collections/goalmaps/records/${mapB.id}`, { token: B })).json.updated;
  expect(predRazitko === poRazitko, `razítko „naposledy upraveno" se nehnulo (${predRazitko === poRazitko ? 'beze změny' : predRazitko + ' → ' + poRazitko})`);

  expect(chyby.length === 0, `konzole bez chyb (${chyby.slice(0, 2).join(' | ') || 'čistá'})`);
}, { nazev: 'UI AUTOSAVE SERIALIZACE' });
