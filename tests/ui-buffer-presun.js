// UI e2e (headless Chrome): moving an idea from the buffer into a map never loses it (KB-02, external
// review 14. 12. 2026).
//
// Before the fix the idea was deleted from the buffer at once (HTTP 204) and the map was saved a moment
// later by the autosave. A map at the server's limit (1 000 tasks) refused the save (HTTP 400): after a
// reload the map had its 1 000 tasks, the buffer was empty and the text of the idea was gone.
// Now the idea leaves the buffer only after the server confirmed a save of the map that holds it.
//
// Scenarios: a full map (1 000) · 999 + the idea = 1 000 · a colleague's change in between (409, merged)
// · the connection drops and comes back · Undo before the save · the map is saved but deleting the
// idea fails (finished on the next opening of the editor, no second task). The database is read through
// the API after every scenario; "after a reload" means a fresh page.
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');

// a map with `pocet` tasks in total (the apex counts) — what the server accepts at most is 1 000
const velkaMapa = (pocet) => {
  const nodes = [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { title: 'Vrchol', status: 'todo' } }];
  const edges = [];
  for (let i = 1; i < pocet; i++) {
    const id = i === 1 ? 'k1' : `u${i}`;
    nodes.push({ id, type: 'goalNode', position: { x: (i % 40) * 260, y: 260 + Math.floor(i / 40) * 160 }, data: { title: `Úkol ${i}`, status: 'todo' } });
    edges.push({ id: `e${i}`, source: 'root', target: id });
  }
  return { nodes, edges };
};

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-buffer-presun', env: { KB_UVODNI_MAPA: 0, KB_RATE_LIMITS: 0 } });
  await inst.register('sef@example.com', { name: 'Šéf' });
  const { browser, chyby } = await H.browser();
  const S = await E.clovek(browser, inst, 'sef@example.com', chyby);
  const uid = JSON.parse(Buffer.from(S.token.split('.')[1], 'base64').toString()).id;
  const db = (id) => E.mapaZDb(inst, S.token, id);
  const napady = async () => ((await inst.api('GET', '/api/collections/buffer_nodes/records?perPage=200', { token: S.token })).json.items || []).map((x) => x.title);
  const zalozNapad = async (title) => (await inst.api('POST', '/api/collections/buffer_nodes/records', { token: S.token, body: { title, description: 'Text nápadu', owner: uid } })).status === 200;
  const vMape = (m, title) => ((m && m.nodes) || []).filter((n) => (n.data || {}).title === title).length;
  const vPanelu = (title) => S.page.evaluate((tt) => [...document.querySelectorAll('[data-testid="buffer-item"]')].some((x) => (x.innerText || '').includes(tt)), title);
  // the arrow button of the idea in the buffer panel (shown on hover)
  const vlozit = async (title) => {
    if (!(await S.page.$('[data-testid="buffer-panel"]'))) await (await S.page.$('[data-testid="buffer-toggle"]')).click();
    await S.page.waitForSelector('[data-testid="buffer-item"]', { visible: true, timeout: 10000 });
    const h = await S.page.evaluateHandle((tt) => [...document.querySelectorAll('[data-testid="buffer-item"]')].find((x) => (x.innerText || '').includes(tt)) || null, title);
    const item = h.asElement(); if (!item) return false;
    await item.hover(); await sleep(300);
    const b = await S.page.evaluateHandle((el) => [...el.querySelectorAll('button')].find((x) => (x.getAttribute('title') || '').startsWith('Vložit do mapy')) || null, item);
    const btn = b.asElement(); if (!btn) return false;
    await btn.click(); return true;
  };

  console.log('== plná mapa (1 000 úkolů): nápad zůstane v zásobníku, mapa beze změny ==');
  const plna = velkaMapa(1000);
  const A = await E.zalozMapu(inst, S.token, 'Plná mapa', plna);
  expect(!!A.id && (A.nodes || []).length === 1000, `mapa s 1 000 úkoly založena (${(A.nodes || []).length})`);
  expect(await zalozNapad('Nápad do plné'), 'nápad založen');
  await S.otevriMapu(A.id);
  const odpovedi = [];
  const sledujOdpovedi = (r) => { const m = r.request().method(); if ((m === 'DELETE' && /buffer_nodes/.test(r.url())) || (m === 'PATCH' && /goalmaps/.test(r.url()))) odpovedi.push(`${m} ${r.status()}`); };
  S.page.on('response', sledujOdpovedi);
  expect(await vlozit('Nápad do plné'), 'klik „Vložit do mapy“');
  await sleep(4000);
  S.page.off('response', sledujOdpovedi);
  await S.page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  const aPo = await db(A.id);
  expect((aPo.nodes || []).length === 1000 && vMape(aPo, 'Nápad do plné') === 0, `mapa má dál 1 000 úkolů (${(aPo.nodes || []).length})`);
  expect((await napady()).includes('Nápad do plné'), `nápad je dál v zásobníku (odpovědi: ${odpovedi.join(', ') || 'žádné'})`);
  const chybPlna = chyby.splice(0); // the refused save may log a 400 — taken out on purpose
  expect(chybPlna.every((c) => /status of 400|too many|příliš mnoho|uložit/i.test(c)), `konzole u plné mapy jen očekávané chyby (${chybPlna.slice(0, 2).join(' | ') || 'žádné'})`);

  console.log('== 999 úkolů + nápad = 1 000: přesun proběhne, v mapě právě jednou, zásobník bez něj ==');
  const B = await E.zalozMapu(inst, S.token, 'Skoro plná', velkaMapa(999));
  expect(await zalozNapad('Nápad do skoro plné'), 'nápad založen');
  await S.otevriMapu(B.id);
  expect(await vlozit('Nápad do skoro plné'), 'klik „Vložit do mapy“');
  expect(await E.cekej(async () => vMape(await db(B.id), 'Nápad do skoro plné') === 1 && !(await napady()).includes('Nápad do skoro plné'), 15000, 'přesun'), 'po uložení: v mapě jednou, v zásobníku ne');
  await S.page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  const bPo = await db(B.id);
  expect((bPo.nodes || []).length === 1000 && vMape(bPo, 'Nápad do skoro plné') === 1, `po novém načtení 1 000 úkolů, nápad právě jednou (${(bPo.nodes || []).length})`);

  console.log('== kolega mezitím změnil mapu (409 → sloučení): nápad v mapě jednou, ze zásobníku pryč ==');
  const C = await E.zalozMapu(inst, S.token, 'Souběh');
  expect(await zalozNapad('Nápad při souběhu'), 'nápad založen');
  await S.otevriMapu(C.id);
  // the colleague's change goes straight to the server, the editor still has the older version
  const c0 = await db(C.id);
  const c1 = { ...c0, nodes: c0.nodes.map((n) => (n.id === 'k2' ? { ...n, data: { ...n.data, status: 'done' } } : n)) };
  expect((await inst.api('PATCH', `/api/collections/goalmaps/records/${C.id}`, { token: S.token, body: { nodes: c1.nodes } })).status === 200, 'cizí změna stavu k2 uložena přímo');
  expect(await vlozit('Nápad při souběhu'), 'klik „Vložit do mapy“');
  expect(await E.cekej(async () => { const m = await db(C.id); return vMape(m, 'Nápad při souběhu') === 1 && E.stav(m, 'k2') === 'done'; }, 20000, 'sloučeno'), 'nápad je v mapě a cizí změna zůstala');
  expect(await E.cekej(async () => !(await napady()).includes('Nápad při souběhu'), 10000, 'zásobník'), 'nápad ze zásobníku zmizel až po uložení');
  expect(vMape(await db(C.id), 'Nápad při souběhu') === 1, 'v mapě právě jednou');

  console.log('== výpadek spojení: nápad zůstane v zásobníku, po návratu spojení se přesun dokončí ==');
  const D = await E.zalozMapu(inst, S.token, 'Výpadek');
  expect(await zalozNapad('Nápad při výpadku'), 'nápad založen');
  await S.otevriMapu(D.id);
  await S.page.setOfflineMode(true);
  expect(await vlozit('Nápad při výpadku'), 'klik „Vložit do mapy“ bez spojení');
  await sleep(4000);
  expect((await napady()).includes('Nápad při výpadku') && vMape(await db(D.id), 'Nápad při výpadku') === 0, 'bez spojení: nápad pořád v zásobníku, v mapě ještě není');
  expect(!(await vPanelu('Nápad při výpadku')), 'v panelu se nápad neukazuje (je na cestě do mapy)');
  await S.page.setOfflineMode(false);
  await S.page.evaluate(() => window.dispatchEvent(new Event('online')));
  expect(await E.cekej(async () => vMape(await db(D.id), 'Nápad při výpadku') === 1 && !(await napady()).includes('Nápad při výpadku'), 30000, 'dokončeno'), 'po návratu spojení: v mapě jednou, ze zásobníku pryč');
  chyby.splice(0); // offline requests log network errors on purpose

  console.log('== Zpět před uložením: nápad zůstane v zásobníku právě jednou ==');
  const F = await E.zalozMapu(inst, S.token, 'Zpět hned');
  expect(await zalozNapad('Nápad na Zpět'), 'nápad založen');
  await S.otevriMapu(F.id);
  expect(await vlozit('Nápad na Zpět'), 'klik „Vložit do mapy“');
  await sleep(200);
  expect(await S.klikTitulek('Vrátit zpět'), 'hned „Vrátit zpět“ (autosave ještě neodešel)');
  await sleep(4000);
  const napadyF = await napady();
  expect(napadyF.filter((x) => x === 'Nápad na Zpět').length === 1, `nápad v zásobníku právě jednou (${JSON.stringify(napadyF)})`);
  expect(vMape(await db(F.id), 'Nápad na Zpět') === 0, 'v mapě není');
  expect(await vPanelu('Nápad na Zpět'), 'v panelu je vidět');

  console.log('== mapa se uloží, smazání nápadu selže: při dalším otevření se přesun dokončí bez druhého úkolu ==');
  const G = await E.zalozMapu(inst, S.token, 'Mazání selže');
  expect(await zalozNapad('Nápad, který nejde smazat'), 'nápad založen');
  await S.otevriMapu(G.id);
  await S.page.setRequestInterception(true);
  const zachyt = (req) => {
    if (req.method() === 'DELETE' && /buffer_nodes/.test(req.url())) req.respond({ status: 500, contentType: 'application/json', body: '{"message":"simulated failure"}' });
    else req.continue();
  };
  S.page.on('request', zachyt);
  expect(await vlozit('Nápad, který nejde smazat'), 'klik „Vložit do mapy“');
  expect(await E.cekej(async () => vMape(await db(G.id), 'Nápad, který nejde smazat') === 1, 15000, 'uloženo'), 'mapa s nápadem uložena');
  await sleep(2000);
  expect((await napady()).includes('Nápad, který nejde smazat'), 'smazání selhalo: nápad je v databázi zásobníku dál (nic se neztratilo)');
  S.page.off('request', zachyt);
  await S.page.setRequestInterception(false);
  chyby.splice(0); // the simulated 500 is logged on purpose
  await S.otevriMapu(G.id);
  expect(await E.cekej(async () => !(await napady()).includes('Nápad, který nejde smazat'), 15000, 'dokončeno'), 'po dalším otevření editoru se nápad ze zásobníku smazal');
  await sleep(2500);
  expect(vMape(await db(G.id), 'Nápad, který nejde smazat') === 1, 'v mapě je pořád právě jednou');

  expect(chyby.length === 0, `konzole bez dalších chyb (${chyby.slice(0, 2).join(' | ') || 'čistá'})`);
}, { nazev: 'UI-BUFFER-PRESUN' });
