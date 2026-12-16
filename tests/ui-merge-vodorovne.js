// UI e2e (headless Chrome): a colleague's move survives a merge in the horizontal view (KB-11, external review
// 14. 12. 2026).
//
// The horizontal view (a narrow screen) shows its own layout; what is saved are the CANONICAL vertical positions
// kept in canonicalPosRef. A merge of a colleague's change (my save → 409 → merged) put the merged canonical map on
// the canvas but left canonicalPosRef as it was, so my next save sent the OLD position of the step the colleague
// had just moved — their move was undone without anyone seeing it.
//
// Scenario: the map is open on a 700 px screen (horizontal); a colleague moves "Krok jedna" vertically from x=60
// to x=1060 (API, as from another device); I rename "Krok dva" → 409 → merged → saved. The database must hold
// both: x=1060 and my title. Then switching the direction (wide screen) and Undo of my rename must not bring the
// old position back either.
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-merge-vodorovne', env: { KB_UVODNI_MAPA: 0, KB_RATE_LIMITS: 0 } });
  await inst.register('sef@example.com', { name: 'Šéf' });
  const { browser, chyby } = await H.browser();
  const S = await E.clovek(browser, inst, 'sef@example.com', chyby, { viewport: { width: 700, height: 900 } });
  const db = (id) => E.mapaZDb(inst, S.token, id);
  const xUzlu = (m, id) => { const n = E.uzel(m, id); return n && n.position ? n.position.x : null; };

  const M = await E.zalozMapu(inst, S.token, 'Mapa na šířku');
  await S.otevriMapu(M.id);
  await sleep(1500);
  const smer = await S.page.evaluate(() => {
    const a = document.querySelector('.react-flow__node[data-id="root"]'); const b = document.querySelector('.react-flow__node[data-id="k1"]');
    if (!a || !b) return '?'; const ra = a.getBoundingClientRect(); const rb = b.getBoundingClientRect();
    return rb.left > ra.right - 5 ? 'horizontal' : 'vertical';
  });
  expect(smer === 'horizontal', `úzká obrazovka = vodorovné zobrazení (${smer})`);
  const pred = await db(M.id);
  expect(xUzlu(pred, 'k1') === 60, `výchozí svislá poloha Krok jedna x=60 (${xUzlu(pred, 'k1')})`);

  console.log('== kolega posune Krok jedna (svisle x 60 → 1060), já přejmenuji Krok dva → 409 → sloučení ==');
  const fresh = await db(M.id);
  const r = await inst.api('PATCH', `/api/collections/goalmaps/records/${M.id}`, { token: S.token, body: {
    nodes: fresh.nodes.map((n) => (n.id === 'k1' ? { ...n, position: { ...n.position, x: 1060 } } : n)), edges: fresh.edges, base_updated: fresh.updated_date,
  } });
  expect(r.status === 200 && xUzlu(r.json, 'k1') === 1060, `kolegův přesun uložen (${r.status})`);
  await sleep(300);
  expect(await S.otevriDialog('k2'), 'dialog Krok dva otevřen');
  await S.page.evaluate(() => { const i = document.querySelector('[role="dialog"] #title'); if (i) { i.focus(); i.select(); } });
  await S.page.type('[role="dialog"] #title', 'Krok dva PŘEJMENOVANÝ');
  await S.page.evaluate(() => { const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => /^(Uložit|Save)/.test((x.innerText || '').trim())); if (b) b.click(); });
  await E.cekej(async () => E.nazev(await db(M.id), 'k2') === 'Krok dva PŘEJMENOVANÝ', 15000);
  await sleep(2500); // a possible second autosave round after the merge
  let po = await db(M.id);
  expect(E.nazev(po, 'k2') === 'Krok dva PŘEJMENOVANÝ', `můj název uložen (${E.nazev(po, 'k2')})`);
  expect(xUzlu(po, 'k1') === 1060, `kolegův přesun zůstal (x=${xUzlu(po, 'k1')}, čeká se 1060)`);

  console.log('== přepnutí na svislé zobrazení a Zpět kolegův přesun nevrátí ==');
  await S.page.setViewport({ width: 1600, height: 900 });
  await sleep(1500);
  await S.page.keyboard.down('Control'); await S.page.keyboard.press('z'); await S.page.keyboard.up('Control');
  await E.cekej(async () => E.nazev(await db(M.id), 'k2') === 'Krok dva', 10000);
  await sleep(2500);
  po = await db(M.id);
  expect(xUzlu(po, 'k1') === 1060, `po přepnutí směru a Zpět je Krok jedna dál na x=1060 (x=${xUzlu(po, 'k1')}; název Krok dva: ${E.nazev(po, 'k2')})`);
  const konzole = chyby.filter((c) => !/status of 409/.test(c));
  expect(konzole.length === 0, `konzole bez chyb (${konzole.length}${konzole.length ? ': ' + konzole[0].slice(0, 160) : ''})`);
}, { nazev: 'UI-MERGE-VODOROVNE' });
