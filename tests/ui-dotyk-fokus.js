// UI e2e: touch and keyboard (whole-app analysis 5, wave 5 — x9-1, x9-2, x9-3, c10-2).
//
// Guards four rules:
//   1) a finger gets 44 × 44 px on the main path of a phone — the phone (lite) version: Today, Assigned by me,
//      Calendar, Messages, quick add; the full version on a phone: Home (below the top bar), the filters and views
//      of Tasks, the task window. Measured by hit-testing: what counts is the area that takes the press, not the
//      picture (styles/components.css: kb-tap, kb-tap-area), and a neighbour lying in that area does not count.
//      NOT covered (and therefore not measured here): the top bar of the full version and of the map (nine
//      controls do not fit 44 px each into 320–390 px — a layout decision), the rows of the Tasks table, the
//      buttons inside a map node (they shrink with the zoom).
//   2) nothing is reachable by hover only — on a touch screen the action is visible; with a mouse it still hides
//      until hover or keyboard focus.
//   3) the focus returns: after a window closes (Esc, the cross, Save) it is back on what opened it; after a row in
//      My day is ticked it is on the neighbouring row, never "nowhere" (hooks/useLayer.js, TaskRowActions).
//   4) an icon says what it does without a mouse: icon-only buttons carry an aria-label (frontend/babel-icon-label.js
//      copies it from `title` at build time), and the library's own buttons speak Czech in the Czech app.
// Run: KB_TEST_IMAGE=<image> node product/tests/ui-dotyk-fokus.js
const H = require('./_harness');
const { expect } = H;

const JA = 'jana@example.com', ON = 'tomas@example.com';
const den = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA');

async function seed(inst) {
  await inst.register(JA, { name: 'Jana Dvořáková' });
  await inst.register(ON, { name: 'Tomáš Kolář' });
  const A = await inst.login(JA);
  const uzel = (id, i, data) => ({ id, type: 'goalNode', position: { x: (i % 3) * 260 - 260, y: 160 + Math.floor(i / 3) * 160 }, data: { status: 'todo', ...data } });
  const apex = { id: 'apex', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', apexText: 'Rekonstrukce bytu', title: 'Rekonstrukce bytu', status: 'todo' } };
  const nodes = [apex,
    uzel('n1', 0, { title: 'Objednat obklady', owner: JA, deadline: den(0) }),
    uzel('n2', 1, { title: 'Zaměřit kuchyň', owner: JA, deadline: den(0) }),
    uzel('n3', 2, { title: 'Vybrat podlahu do obýváku', owner: JA, deadline: den(1) }),
    uzel('n4', 3, { title: 'Zavolat elektrikáři', owner: JA, deadline: den(-3) }),
    uzel('n5', 4, { title: 'Rozpočet koupelny', owner: ON, deadline: den(0) }),
    uzel('n6', 5, { title: 'Úklid po malířích', owner: JA })];
  // n4 (overdue) holds n3 and n6 → its row in My day carries the bottleneck badge
  const edges = nodes.slice(1).map((n) => ({ id: 'e-' + n.id, source: n.id === 'n3' || n.id === 'n6' ? 'n4' : 'apex', target: n.id }));
  const mapa = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: { title: 'Rekonstrukce bytu', nodes, edges, shared_with_edit: [ON] } })).json;
  const arch = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: { title: 'Stěhování skladu', nodes: [apex], edges: [] } })).json;
  await inst.api('PATCH', `/api/collections/goalmaps/records/${arch.id}`, { token: A, body: { archived: true } }); // create resets the flag
  const me = (await inst.api('GET', '/api/collections/users/records?perPage=5', { token: A })).json.items.find((u) => u.email === JA);
  for (const t of ['Světla do chodby', 'Věšák']) await inst.api('POST', '/api/collections/buffer_nodes/records', { token: A, body: { title: t, owner: me.id } });
  const ev = await inst.api('POST', '/api/kb/events/save', { token: A, body: { title: 'Schůzka s malířem', day: den(0), time: '14:00' } });
  const SU = await inst.superuser();
  for (let i = 0; i < 3; i++) await inst.api('POST', '/api/collections/notifications/records', { token: SU, body: { user: me.id, type: 'task_assigned', text: `tomas@example.com vám přiřadil práci: Úkol ${i + 1}`, map: mapa.id, count: 1, read: i > 1, dedup_key: '' } });
  expect(!!mapa.id && !!arch.id && ev.status === 200, `seed: projekt se 6 úkoly, archivovaný projekt, 2 nápady, událost, 3 zprávy (${mapa.id ? 'ok' : 'chybí mapa'}, ${ev.status})`);
  return { mapa, arch, A };
}

// In the page: every visible control under `root` (outside `mimo`) whose press area is under 44 px in either
// direction. The box counts first; a smaller box is hit-tested 21 px from its centre — an enlarged press area
// (a pseudo-element, a wrapping label) counts, a neighbour lying there does not.
const MALE = (root, mimo) => {
  const SEL = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"], [role="combobox"], input:not([type="hidden"]), select, textarea, summary';
  const koren = root ? document.querySelector(root) : document;
  if (!koren) return { celkem: 0, male: ['(kořen nenalezen)'] };
  let celkem = 0; const male = [];
  for (const e of koren.querySelectorAll(SEL)) {
    if (e.disabled || e.closest('[aria-hidden="true"]') || e.classList.contains('sr-only') || (mimo && e.closest(mimo))) continue;
    const cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || cs.pointerEvents === 'none' || e.getBoundingClientRect().width < 1) continue;
    e.scrollIntoView({ block: 'center', inline: 'center' });
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.right <= 0 || r.left >= innerWidth || r.bottom <= 0 || r.top >= innerHeight) continue;
    const text = (e.innerText || '').trim();
    if (e.tagName === 'A' && cs.display === 'inline' && (e.parentElement.innerText || '').trim().length > text.length + 8) continue; // a link inside a sentence
    celkem++;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const moje = (x, y) => { const h = document.elementFromPoint(x, y); return !!h && (h === e || e.contains(h) || (!!h.closest('label') && h.closest('label').contains(e))); };
    let w = r.width, h = r.height;
    if (w < 44 && moje(cx - 21, cy) && moje(cx + 21, cy)) w = 44;
    if (h < 44 && moje(cx, cy - 21) && moje(cx, cy + 21)) h = 44;
    if (w < 44 || h < 44) male.push(`${e.getAttribute('aria-label') || e.getAttribute('title') || text.slice(0, 30) || e.getAttribute('placeholder') || e.tagName} ${Math.round(w)}×${Math.round(h)}`);
  }
  window.scrollTo(0, 0);
  return { celkem, male };
};
// opacity of an element with its ancestors (an action hidden until hover has 0)
const VIDET = (sel) => [...document.querySelectorAll(sel)].map((e) => { let op = 1; for (let x = e; x && x !== document.body; x = x.parentElement) op *= parseFloat(getComputedStyle(x).opacity); const r = e.getBoundingClientRect(); return { op: Math.round(op * 100) / 100, w: Math.round(r.width), display: getComputedStyle(e).display, jmeno: e.getAttribute('aria-label') || '' }; });
// what has the focus: '' = nowhere
const FOKUS = () => { const a = document.activeElement; return !a || a === document.body ? '' : (a.getAttribute('aria-label') || a.getAttribute('title') || (a.innerText || '').trim().slice(0, 30) || a.tagName); };
// icon-only buttons (no letters, no digits) with a title but without an aria-label
const BEZ_JMENA = () => { const v = [...document.querySelectorAll('button, a[href], [role="button"]')].filter((b) => b.getBoundingClientRect().width > 0 && !/[\p{L}\p{N}]/u.test(b.innerText || '')); return { ikon: v.length, bez: v.filter((b) => !b.getAttribute('aria-label')).map((b) => b.getAttribute('title') || b.getAttribute('data-testid') || b.className.toString().slice(0, 40)) }; };

async function prihlas(page, base, mode) {
  await page.goto(`${base}/login`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#email');
  await page.type('#email', JA); await page.type('#password', H.PW);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
  if (mode) await page.evaluate((m) => localStorage.setItem('kb-mode', m), mode);
}

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-dotyk', env: { KB_UVODNI_MAPA: 0 } });
  const S = await seed(inst);
  const B = await H.browser({ mobil: true });
  const page = B.page;
  const jdi = async (p, u, cekat) => { await p.goto(inst.base + u, { waitUntil: 'networkidle2' }); if (cekat) await p.waitForSelector(cekat, { timeout: 20000 }); await H.sleep(700); };
  const cile = async (popis, root, mimo, p = page) => { const m = await p.evaluate(MALE, root || null, mimo || null); expect(m.celkem > 0 && m.male.length === 0, `${popis}: ${m.celkem} cílů, pod 44 px ${m.male.length}${m.male.length ? ' — ' + [...new Set(m.male)].slice(0, 6).join(' · ') : ''}`); };

  await prihlas(page, inst.base);
  const prst = await page.evaluate(() => matchMedia('(pointer: coarse)').matches && !matchMedia('(hover: hover)').matches);
  expect(prst, 'napodobený telefon: hlavní ukazatel je prst, najetí myší neexistuje');

  for (const sirka of [390, 320]) {
    console.log(`== 1) cíle pro prst — telefonní verze, ${sirka} px ==`);
    await page.setViewport({ width: sirka, height: 844, isMobile: true, hasTouch: true });
    await jdi(page, '/lite', 'button[aria-label="Hotovo"]'); await cile(`Dnes (${sirka})`);
    await jdi(page, '/lite/delegated'); await cile(`Zadal jsem (${sirka})`);
    await jdi(page, '/lite/kalendar', '[data-testid="lite-kalendar"] button'); await cile(`Kalendář (${sirka})`);
    await jdi(page, '/lite/inbox'); await cile(`Zprávy (${sirka})`);
    await jdi(page, '/lite', '[data-testid="lite-pridat"]'); await page.tap('[data-testid="lite-pridat"]'); await page.waitForSelector('[data-testid="lite-rychle-pridani"]'); await H.sleep(300);
    await cile(`rychlý zápis (${sirka})`, '[data-testid="lite-rychle-pridani"]');
    await page.keyboard.press('Escape');
  }
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  // the little menu of a row opens right under its (now taller) button and its items are finger-sized too
  await jdi(page, '/lite', 'button[aria-label="Naplánovat, kdy to řešit"]');
  await page.tap('button[aria-label="Naplánovat, kdy to řešit"]'); await H.sleep(300);
  const nabidka = await page.evaluate(() => { const b = document.querySelector('button[aria-expanded="true"]'); const m = b && b.parentElement.querySelector('span.absolute'); if (!m) return null; const rb = b.getBoundingClientRect(), rm = m.getBoundingClientRect(); return { pod: Math.round(rm.top - rb.bottom), polozky: [...m.querySelectorAll('button')].map((x) => Math.round(x.getBoundingClientRect().height)) }; });
  expect(nabidka && nabidka.pod >= 0 && nabidka.pod <= 8 && nabidka.polozky.length >= 3 && nabidka.polozky.every((v) => v >= 44), `nabídka „Naplánovat“ začíná pod tlačítkem a její položky mají ≥ 44 px (${JSON.stringify(nabidka)})`);
  await page.keyboard.press('Escape');

  console.log('== 1) cíle pro prst — celá aplikace na telefonu ==');
  await page.evaluate(() => localStorage.setItem('kb-mode', 'full'));
  await jdi(page, '/', 'button[aria-label="Hotovo"]'); await cile('Domů pod horní lištou', null, '[data-app-header]');
  // 320 px: three 44 px actions must not push the title out of the row (they go under it)
  await page.setViewport({ width: 320, height: 844, isMobile: true, hasTouch: true });
  await jdi(page, '/', 'button[aria-label="Hotovo"]'); await cile('Domů pod horní lištou (320)', null, '[data-app-header]');
  const nazvy = await page.evaluate(() => [...document.querySelectorAll('.kb-row-stack')].filter((r) => r.querySelector('[data-row-done]')).map((r) => Math.round(r.querySelector('span.truncate').getBoundingClientRect().width)));
  expect(nazvy.length >= 3 && nazvy.every((v) => v >= 90), `Můj den na 320 px: název úkolu má v řádku s akcemi místo (šířky ${nazvy.join(', ')} px)`);
  // a row with the bottleneck badge AND the star: nothing past the row's edge, the page no wider than the phone (v1.18.2–v1.18.4: up to +83 px)
  const meId = (await inst.api('GET', '/api/collections/users/records?perPage=5', { token: S.A })).json.items.find((u) => u.email === JA).id;
  await inst.api('PATCH', `/api/collections/users/records/${meId}`, { token: S.A, body: { focus: { [den(0)]: { kind: 'node', id: 'n4', map: S.mapa.id } } } });
  for (const sirka of [320, 360, 390, 430]) {
    await page.setViewport({ width: sirka, height: 844, isMobile: true, hasTouch: true });
    await jdi(page, '/', '[data-testid="myday-hrdlo"]');
    const m = await page.evaluate(() => ({ stranka: document.documentElement.scrollWidth - innerWidth, okno: document.documentElement.clientWidth, hvezda: !!document.querySelector('[data-focus-badge]'),
      ven: [...document.querySelectorAll('.kb-row-stack')].flatMap((r) => { const pravy = r.getBoundingClientRect().right; return [...r.querySelectorAll('*')].filter((e) => !e.closest('.truncate') && e.getBoundingClientRect().right > pravy + 0.5).map((e) => (e.textContent || e.tagName).slice(0, 20)); }) }));
    expect(m.hvezda && m.okno === sirka && m.stranka <= 0 && m.ven.length === 0, `Můj den na ${sirka} px: štítky hrdla a hvězdičky zůstanou v řádku (${JSON.stringify(m)})`);
  }
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await jdi(page, '/tasks?view=table', '[data-testid="tasks-filter-assignee"]');
  const filtry = await page.evaluate(() => [...document.querySelectorAll('[role="tab"], [data-testid="tasks-filter-assignee"], input[placeholder^="Hledat úkol"], [role="combobox"]')].filter((e) => e.getBoundingClientRect().width > 0 && !e.closest('table') && !e.closest('[data-app-header]')).map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(filtry.length >= 7 && filtry.every((v) => v >= 44), `Úkoly: přepínač pohledů a filtry mají výšku ≥ 44 px (${filtry.join(', ')})`);
  await page.tap('button[title^="Upravit úkol"]'); await page.waitForSelector('[role="dialog"]'); await H.sleep(500);
  await cile('okno úkolu', '[role="dialog"]');
  const krizek = await page.evaluate(() => { const x = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.querySelector('.sr-only')); return x ? (x.querySelector('.sr-only').textContent || '') : null; });
  expect(krizek === 'Zavřít', `křížek okna se jmenuje česky („${krizek}“)`);
  await page.keyboard.press('Escape'); await H.sleep(400);
  // the window of an ORDINARY task has more sections than that of the project goal (status, executor, attachments)
  const pens = await page.$$('button[title^="Upravit úkol"]');
  expect(pens.length >= 2, `the table has the pencil of an ordinary task too (${pens.length})`);
  await pens[1].tap(); await page.waitForSelector('[role="dialog"]'); await H.sleep(500);
  await cile('okno běžného úkolu', '[role="dialog"]');
  await page.keyboard.press('Escape');

  console.log('== 2) nic jen na najetí myší ==');
  await jdi(page, '/archive', '[data-testid="archive-search"]');
  let o = (await page.evaluate(VIDET, 'button[title="Obnovit z archivu"]'))[0];
  expect(o && o.op === 1 && o.jmeno === 'Obnovit z archivu', `Archiv na dotyku: „Obnovit z archivu“ je vidět a má jméno (${JSON.stringify(o)})`);
  await cile('Archiv: obnovení', '.group:has(button[title="Obnovit z archivu"])');
  await jdi(page, '/', '[data-testid="buffer-toggle"]');
  await page.tap('[data-testid="buffer-toggle"]'); await page.waitForSelector('[data-testid="buffer-panel"]'); await H.sleep(400);
  const napady = await page.evaluate(VIDET, '[data-testid="buffer-panel"] button[title="Smazat ze zásobníku"], [data-testid="buffer-panel"] button[title="Upravit"]');
  expect(napady.length >= 4 && napady.every((x) => x.op === 1 && x.jmeno), `Zásobník na dotyku: akce nápadu jsou vidět a mají jméno (${napady.length}× průhlednost ${[...new Set(napady.map((x) => x.op))].join('/')})`);
  await page.evaluate(() => { const x = document.querySelector('[data-testid="buffer-panel"] button[aria-label="Zavřít"]'); if (x) x.click(); });
  await jdi(page, '/', 'button[aria-label="Hotovo"]');
  await page.tap('button[aria-label="Hotovo"]');
  await page.waitForSelector('[data-testid="action-notice"]', { timeout: 8000 }).catch(() => {});
  o = (await page.evaluate(VIDET, '[data-testid="action-notice"] [toast-close]'))[0];
  expect(o && o.op === 1 && o.jmeno === 'Zavřít', `hláška po akci na dotyku: křížek je vidět a jmenuje se (${JSON.stringify(o)})`);
  const zpet = await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="action-notice"] button')].find((x) => (x.innerText || '').trim() === 'Vrátit'); if (b) b.click(); return !!b; });
  await H.sleep(1500);
  expect(zpet, 'odškrtnutí vráceno (ať další části mají stejná data)');

  console.log('== 2) … a s myší se nic nemění: schované do najetí nebo do fokusu ==');
  const D = await B.novaStranka();
  await D.setViewport({ width: 1400, height: 900 });
  // Headless Chrome has no mouse ((hover: hover) is false and cannot be emulated), so the mouse side is read from
  // the stylesheet: under @media (hover: hover) the button is hidden, and shown again on hover and on keyboard focus.
  await jdi(D, '/archive', '[data-testid="archive-search"]');
  const pravidla = await D.evaluate(async () => {
    const el = document.querySelector('button[title="Obnovit z archivu"]');
    let css = '';
    for (const l of document.querySelectorAll('link[rel="stylesheet"]')) { try { css += await (await fetch(l.href)).text(); } catch { /* foreign sheet */ } }
    const bloky = css.split(/@media\s*\(hover:\s*hover\)\s*\{/).slice(1).join(' '); // everything that follows a hover-only block
    const ma = (trida, hodnota, stav = '') => el.classList.contains(trida) && bloky.includes(CSS.escape(trida) + stav + '{opacity:' + hodnota + '}');
    return { skryte: ma('[@media(hover:hover)]:opacity-0', 0), najeti: ma('[@media(hover:hover)]:group-hover:opacity-100', 1), fokus: ma('[@media(hover:hover)]:focus-visible:opacity-100', 1, ':focus-visible') };
  });
  expect(pravidla.skryte && pravidla.najeti && pravidla.fokus, `Archiv s myší (ze stylů): schované ${pravidla.skryte}, po najetí vidět ${pravidla.najeti}, s fokusem z klávesnice vidět ${pravidla.fokus}`);

  console.log('== 3) fokus se vrací (počítač, klávesnice) ==');
  await jdi(D, '/tasks?view=table', 'button[title^="Upravit úkol"]');
  const tuzka = 'Upravit úkol (termín, osoba…)';
  const otevri = async () => { await D.evaluate(() => document.querySelector('button[title^="Upravit úkol"]').focus()); await D.keyboard.press('Enter'); await D.waitForSelector('[role="dialog"]', { timeout: 8000 }); await H.sleep(400); };
  const zavreno = async () => { await D.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 8000 }).catch(() => {}); await H.sleep(700); return D.evaluate(FOKUS); };
  await otevri();
  expect(await D.evaluate(() => !!document.activeElement.closest('[role="dialog"]')), 'okno úkolu si po otevření vezme fokus');
  await D.keyboard.press('Escape');
  let f = await zavreno(); expect(f === tuzka, `po Esc je fokus zpátky na tužce („${f || 'nikde'}“)`);
  await otevri();
  await D.evaluate(() => [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.querySelector('.sr-only')).click());
  f = await zavreno(); expect(f === tuzka, `po křížku je fokus zpátky na tužce („${f || 'nikde'}“)`);
  await otevri();
  await D.evaluate(() => [...document.querySelectorAll('[role="dialog"] button')].find((b) => (b.innerText || '').trim() === 'Uložit').click());
  f = await zavreno(); expect(f === tuzka, `po Uložit je fokus zpátky na tužce („${f || 'nikde'}“)`);
  // a window opened from the top bar (non-modal, under the bar)
  await jdi(D, '/', 'button[aria-label="Hotovo"]');
  await D.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === 'Nový projekt' || x.title === 'Nový projekt').focus());
  await D.keyboard.press('Enter'); await D.waitForSelector('[role="dialog"]', { timeout: 8000 }); await H.sleep(400);
  await D.keyboard.press('Escape');
  f = await zavreno(); expect(f === 'Nový projekt', `„Nový projekt“: po Esc je fokus zpátky na tlačítku („${f || 'nikde'}“)`);
  // My day: tick the first row by keyboard
  const radku = await D.evaluate(() => document.querySelectorAll('button[aria-label="Hotovo"]').length);
  await D.evaluate(() => document.querySelector('button[aria-label="Hotovo"]').focus());
  await D.keyboard.press('Enter');
  await D.waitForFunction((n) => document.querySelectorAll('[data-row-done], button[aria-label="Hotovo"]').length < n, { timeout: 10000 }, radku).catch(() => {});
  await H.sleep(900);
  const poHotovo = await D.evaluate(() => { const a = document.activeElement; return { jmeno: (a && a.getAttribute('aria-label')) || '', vRadku: !!(a && a !== document.body && !a.closest('[data-testid="toast-viewport"]')), zbylo: document.querySelectorAll('button[aria-label="Hotovo"]').length }; });
  expect(poHotovo.zbylo === radku - 1 && poHotovo.jmeno === 'Hotovo' && poHotovo.vRadku, `Můj den: po odškrtnutí (${radku} → ${poHotovo.zbylo} řádků) je fokus na „Hotovo“ sousedního řádku („${poHotovo.jmeno || 'nikde'}“)`);

  console.log('== 4) ikona řekne, co dělá ==');
  await jdi(D, '/tasks?view=table', 'button[title^="Upravit úkol"]');
  let n = await D.evaluate(BEZ_JMENA);
  expect(n.ikon > 40 && n.bez.length === 0, `Úkoly (tabulka): ${n.ikon} ikonových tlačítek, bez aria-label ${n.bez.length}${n.bez.length ? ' — ' + [...new Set(n.bez)].slice(0, 5).join(' · ') : ''}`);
  await jdi(D, `/map/${S.mapa.id}`, '.react-flow__node');
  n = await D.evaluate(BEZ_JMENA);
  expect(n.ikon > 30 && n.bez.length === 0, `mapa: ${n.ikon} ikonových tlačítek, bez aria-label ${n.bez.length}${n.bez.length ? ' — ' + [...new Set(n.bez)].slice(0, 5).join(' · ') : ''}`);
  const lupa = await D.evaluate(() => [...document.querySelectorAll('.react-flow__controls button')].slice(0, 3).map((b) => b.getAttribute('aria-label') || b.title));
  expect(lupa[0] === 'Přiblížit' && lupa[1] === 'Oddálit' && !lupa.some((x) => /zoom|fit view/i.test(x)), `mapa: tlačítka přiblížení mluví česky (${lupa.join(' · ')})`);
  for (const [u, sel] of [['/', 'button[aria-label="Hotovo"]'], ['/tasks?view=table', '[data-testid="tasks-filter-assignee"]'], ['/notifications', 'main, body'], ['/archive', '[data-testid="archive-search"]']]) {
    await jdi(page, u, sel);
    n = await page.evaluate(BEZ_JMENA);
    expect(n.ikon > 5 && n.bez.length === 0, `telefon ${u}: ${n.ikon} ikonových tlačítek, bez aria-label ${n.bez.length}${n.bez.length ? ' — ' + [...new Set(n.bez)].slice(0, 5).join(' · ') : ''}`);
  }
  // the date picker of the task window
  await jdi(D, '/tasks?view=table', 'button[title^="Upravit úkol"]');
  await otevri();
  await D.evaluate(() => [...document.querySelectorAll('[role="dialog"] button')].find((b) => /Vybrat termín/.test(b.innerText || '')).click());
  await D.waitForSelector('.rdp, [role="grid"]', { timeout: 8000 }).catch(() => {});
  const sipky = await D.evaluate(() => [...document.querySelectorAll('button[name="previous-month"], button[name="next-month"]')].map((b) => b.getAttribute('aria-label')));
  expect(sipky.length === 2 && sipky[0] === 'Předchozí měsíc' && sipky[1] === 'Další měsíc', `výběr termínu: šipky měsíců mluví česky (${sipky.join(' · ') || 'nenalezeny'})`);
  const anglicky = await D.evaluate(() => [...document.querySelectorAll('[aria-label], [title]')].map((e) => e.getAttribute('aria-label') || e.title).filter((s) => /^(Go to|Close|Zoom|Fit view|Toggle|Next|Previous)\b/.test(s)));
  expect(anglicky.length === 0, `v českém okně není anglický popisek (${anglicky.join(' · ') || 'žádný'})`);

  // ERR_NETWORK_CHANGED = the host's network changed under the browser (another container started) — not the app
  const chyby = B.chyby.filter((c) => !/ERR_NETWORK_CHANGED/.test(c));
  expect(chyby.length === 0, `konzole bez chyb (${chyby.length}${chyby.length ? ': ' + chyby[0].slice(0, 120) : ''})`);
}, { nazev: 'UI-DOTYK-FOKUS' });
