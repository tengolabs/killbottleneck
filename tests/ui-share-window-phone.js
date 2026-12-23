// UI e2e: the Share window on a small phone fits the screen.
//
// With four people in the list the window was 779 px tall whatever the screen (its cross 52 px above the
// top edge at 360×640, nothing scrolled) and the row of three permission buttons made its content 388 px
// wide (the switches "Whole organisation" and "Public link" lay behind the right edge).
//   · the window and its cross lie inside the screen, nothing in it reaches behind the right edge,
//   · the last switch can be reached by scrolling the window's body and tapped.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ui-share-window-phone.js
const H = require('./_harness');
const { expect, sleep } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-share-phone', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register('boss@share.cz', { name: 'Boss' });
  const people = ['jana.dvorakova@share.cz', 'tomas.kolar@share.cz', 'lucie.markova@share.cz', 'petr.novotny@share.cz'];
  for (const p of people) await inst.register(p, { name: p.split('@')[0] });
  const A = await inst.login('boss@share.cz');
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: { title: 'Project', nodes: [{ id: 'R', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Project', title: 'Project', status: 'todo', nodeType: 'apex' } }], edges: [] } })).json;
  for (const p of people) await inst.api('POST', '/api/kb/share', { token: A, body: { action: 'share', mapId: map.id, email: p, permission: 'edit', quiet: true } });

  const { page } = await H.browser({ viewport: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } });
  await page.evaluateOnNewDocument((tk) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); localStorage.setItem('kb-mode', 'full'); }, A);
  for (const [w, h] of [[390, 844], [360, 640], [320, 568]]) {
    console.log(`== phone ${w}×${h} ==`);
    await page.setViewport({ width: w, height: h, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await sleep(3000); // Puppeteer reloads the page itself on a change of the emulation: let it finish
    await page.goto(`${inst.base}/map/${map.id}`, { waitUntil: 'networkidle2' });
    await sleep(1500);
    const opened = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Sdílet|Share/.test((x.textContent || '') + (x.title || '') + (x.getAttribute('aria-label') || ''))); if (b) b.click(); return !!b; });
    expect(opened && !!(await page.waitForSelector('[role="dialog"]', { timeout: 10000 }).catch(() => null)), 'the Share window opens');
    await sleep(1200);
    const m = await page.evaluate(() => {
      const d = document.querySelector('[role="dialog"]'); const r = d.getBoundingClientRect();
      const cross = [...d.querySelectorAll('button')].find((x) => x.querySelector('svg.lucide-x')); const c = cross ? cross.getBoundingClientRect() : null;
      const wide = [...d.querySelectorAll('button, input, [role="switch"]')].filter((x) => x.getClientRects().length).map((x) => ({ t: (x.textContent || x.getAttribute('role') || '').trim().slice(0, 20), r: Math.round(x.getBoundingClientRect().right), l: Math.round(x.getBoundingClientRect().left) })).filter((q) => q.r > innerWidth || q.l < 0);
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), ih: innerHeight, cross: c ? [Math.round(c.top), Math.round(c.right)] : null, iw: innerWidth, wide };
    });
    expect(m.top >= 0 && m.bottom <= m.ih, `the window lies inside the screen (top ${m.top}, bottom ${m.bottom} of ${m.ih})`);
    expect(!!m.cross && m.cross[0] >= 0 && m.cross[1] <= m.iw, `its cross is on the screen (${JSON.stringify(m.cross)})`);
    expect(m.wide.length === 0, `nothing reaches behind the side edges (${m.wide.map((q) => `${q.t} ${q.l}–${q.r}`).join(', ') || 'none'})`);
    const sw = await page.evaluate(() => { const all = [...document.querySelectorAll('[role="dialog"] [role="switch"]')]; const s = all[all.length - 1]; if (!s) return null; s.scrollIntoView({ block: 'center' }); const q = s.getBoundingClientRect(); const at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return { top: Math.round(q.top), bottom: Math.round(q.bottom), hit: !!at && (at === s || s.contains(at)), n: all.length }; });
    expect(!!sw && sw.n >= 2 && sw.top >= 0 && sw.bottom <= h && sw.hit, `the last switch is reachable by scrolling and can be tapped (${JSON.stringify(sw)})`);
    await page.keyboard.press('Escape');
    await sleep(500);
  }
}, { nazev: 'UI-SHARE-WINDOW-PHONE' });
