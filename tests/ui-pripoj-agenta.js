// UI e2e: dialog „Připoj svého AI agenta" po prvním přihlášení (vzor onboardingu Runpod,
// Richard 10. 10. 2026). Každý uživatel ho vidí JEDNOU v plné aplikaci (ne v lite),
// první admin až PO dotazníku účelu; řádek ke zkopírování nese adresu instance +
// /agent-setup.md; kopírování jde i na http (záložní cesta); Přeskočit/Hotovo zapíše
// users.agent_setup_seen → po reloadu nic; v menu u jména zůstává; pozvaný člen ho
// vidí hned. Mutačně: instance s KB_PURPOSE_ASK=0 (všechny ostatní sady) dialog nemá.
// 23 Dec 2026: the second tab, for assistants on the web (ChatGPT and the like): the address of this instance's
// MCP server to copy, three steps, a link to the guide; an instance without HTTPS says the assistant cannot reach
// it; the desktop tab stays the default; both tabs fit a 320 px phone; an English account reads English.
const H = require('./_harness');
const { expect, sleep } = H;

const stubKopirovani = async (page) => {
  // 127.0.0.1 je secure context → navigator.clipboard; podvrhneme jako na LAN http
  // a zachytíme, co by execCommand skutečně kopíroval (vzor ui-api-klice.js)
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(window, 'isSecureContext', { get: () => false });
    window.__copy = [];
    const orig = document.execCommand.bind(document);
    document.execCommand = (cmd) => {
      if (cmd === 'copy') { const ae = document.activeElement; window.__copy.push(ae && ae.value ? ae.value : (window.getSelection() || '').toString()); return true; }
      return orig(cmd);
    };
  });
};
const prihlasTokenem = async (page, inst, email) => {
  const r = await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: H.PW } });
  await page.evaluateOnNewDocument((tok, rec) => localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tok, record: rec })), r.json.token, r.json.record);
};
const dialog = (page) => page.$('[data-testid="agent-setup-dialog"]');
// inst.login vrací jen token — tady potřebujeme i id záznamu
const auth = async (inst, email) => (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: H.PW } })).json;

H.beh(async () => {
  // KB_START_RELAX=0: dotazník účelu tu musí běžet (KB_PURPOSE_ASK zapnuté), a s ním i start s akváriem (v0.88) —
  // po reloadu by akvárium překrylo menu u jména (regrese v0.89: menu-connect-agent nenalezen)
  const inst = await H.startInstance({ slug: 'pripoj-agenta', env: { KB_PURPOSE_ASK: null, KB_START_RELAX: 0 } });
  const B = inst.base;
  const { page, chyby, novaStranka } = await H.browser();
  await stubKopirovani(page);

  console.log('== první admin: registrace → dotazník účelu → teprve pak agent ==');
  await page.goto(`${B}/register`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('#email');
  await page.type('#email', 'zakladatel@e2e.cz');
  await page.type('#password', H.PW);
  await page.type('#confirm', H.PW);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
  await page.waitForSelector('[data-testid="purpose-dialog"]', { timeout: 15000 });
  expect(!(await dialog(page)), 'dokud je otevřený dotazník účelu, dialog agenta NENÍ (nikdy dva přes sebe)');
  await page.click('[data-testid="purpose-continue"]');
  await page.waitForSelector('[data-testid="agent-setup-dialog"]', { timeout: 15000 });
  expect(!!(await dialog(page)), 'po uložení účelu naskočil dialog „Připoj svého AI agenta"');
  const text = await page.evaluate(() => document.querySelector('[data-testid="agent-setup-dialog"]').innerText);
  expect(/Připoj svého AI agenta/.test(text), 'titulek česky');
  // Richard 16. 11. 2026: for most people the dialog was scary → say up front that closing is fine, big coloured Close
  expect(/Nemáš AI agenta nebo nevíš, co to je\? Nevadí/.test(text), 'uklidnění: bez agenta okno klidně zavřete');
  {
    const m = await page.evaluate(() => {
      const d = document.querySelector('[data-testid="agent-setup-dialog"]').getBoundingClientRect();
      const z = document.querySelector('[data-testid="agent-setup-skip"]'), k = document.querySelector('[data-testid="agent-setup-copy"]');
      const r = z.getBoundingClientRect(), bg = (el) => getComputedStyle(el).backgroundColor;
      return { text: z.textContent.trim(), h: r.height, w: r.width, dw: d.width, bgZ: bg(z), bgK: bg(k) };
    });
    expect(m.text === 'Zavřít' && m.h >= 44 && m.w >= m.dw * 0.45 && m.bgZ !== m.bgK && !/rgba\(0, 0, 0, 0\)/.test(m.bgZ),
      `velké barevné tlačítko Zavřít (${m.text}, ${Math.round(m.w)}×${Math.round(m.h)} px z ${Math.round(m.dw)}, ${m.bgZ} vs Zkopírovat ${m.bgK})`);
  }
  expect(!/\b(title|description|copyLabel|agent\.)\b/.test(text), 'žádné syrové i18n klíče');
  {
    const tabs = await page.evaluate(() => ['desktop', 'personal'].map((k) => {
      const el = document.querySelector(`[data-testid="agent-setup-tab-${k}"]`);
      return el ? `${el.textContent.trim()}:${el.getAttribute('data-state')}` : 'missing';
    }).join(' | '));
    expect(tabs === 'Agent v počítači:active | ChatGPT a další:inactive', `two tabs, the desktop one is the default (${tabs})`);
    expect(!(await page.$('[data-testid="agent-setup-address"]')), 'the address for assistants is not shown until its tab is opened');
  }
  const radek = await page.$eval('[data-testid="agent-setup-line"]', (el) => el.textContent);
  // Richard 13. 10.: řádek v jazyce uživatele — anglický řádek v české appce = agent odpovídá anglicky
  expect(radek === `Nastav mi killBottleneck: stáhni si a postupuj podle tohoto návodu ${B}/agent-setup.md`, `řádek pro agenta 1:1, ČESKY (${radek})`);
  const guide = await fetch(`${B}/agent-setup.md`);
  const guideText = await guide.text();
  expect(guide.status === 200 && guideText.includes(`${B}/mcp`), 'adresa z řádku opravdu vrací návod s touto instancí');
  expect(/language of their request/.test(guideText), 'návod (EN) agentovi říká: mluv s uživatelem jazykem jeho zadání');

  console.log('== kopírování (ne-secure context jako LAN http) ==');
  await page.click('[data-testid="agent-setup-copy"]');
  await sleep(500);
  const zkopirovano = await page.evaluate(() => window.__copy);
  expect(zkopirovano.length === 1 && zkopirovano[0] === radek, 'execCommand kopíroval přesně ten řádek');
  expect(await page.$('[data-testid="agent-setup-done"]') !== null, 'po zkopírování tlačítko Hotovo');
  await page.click('[data-testid="agent-setup-done"]');
  await sleep(600);
  expect(!(await dialog(page)), 'Hotovo dialog zavřelo');
  const admin = await auth(inst, 'zakladatel@e2e.cz');
  const me = await inst.api('GET', `/api/collections/users/records/${admin.record.id}`, { token: admin.token });
  expect(me.json.agent_setup_seen === true, 'users.agent_setup_seen = true (uloženo na účtu, ne v prohlížeči)');
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(1500);
  expect(!(await dialog(page)), 'po reloadu se dialog neukáže');

  console.log('== trvale v menu u jména ==');
  await page.click('[data-user-menu]');
  await page.waitForSelector('[data-testid="menu-connect-agent"]', { timeout: 5000 });
  await page.click('[data-testid="menu-connect-agent"]');
  await page.waitForSelector('[data-testid="agent-setup-dialog"]', { timeout: 10000 });
  expect(!(await page.$('[data-testid="agent-setup-skip"]')), 'z menu bez velkého Zavřít (přišel si pro to, hlavní je Zkopírovat)');

  console.log('== the second tab: an assistant on the web (ChatGPT and others) ==');
  await page.click('[data-testid="agent-setup-tab-personal"]');
  await page.waitForSelector('[data-testid="agent-setup-address"]', { timeout: 5000 });
  const adresa = await page.$eval('[data-testid="agent-setup-address"]', (el) => el.textContent);
  expect(adresa === `${B}/mcp`, `the address to paste is this instance's MCP server (${adresa})`);
  {
    const mcp = await fetch(`${B}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
    expect(mcp.status === 401 && /resource_metadata/.test(mcp.headers.get('www-authenticate') || ''), `that address really is the MCP server: unsigned it answers 401 with where to sign in (${mcp.status})`);
    const o = await page.evaluate(() => {
      const d = document.querySelector('[data-testid="agent-setup-dialog"]');
      return {
        text: d.innerText,
        line: !!d.querySelector('[data-testid="agent-setup-line"]'),
        steps: [...d.querySelectorAll('[data-testid="agent-setup-steps"] li')].map((li) => li.textContent),
        guide: d.querySelector('[data-testid="agent-setup-guide"]')?.getAttribute('href'),
        https: d.querySelector('[data-testid="agent-setup-needs-https"]')?.innerText || '',
        httpsHref: d.querySelector('[data-testid="agent-setup-needs-https"] a')?.getAttribute('href'),
      };
    });
    expect(!o.line, 'the line for a desktop agent is hidden on this tab');
    expect(/Připoj killBottleneck k asistentovi, kterého už používáš/.test(o.text) && !/Claude Code, Cursoru nebo Codexu/.test(o.text), 'the description under the title speaks about an assistant, not about Claude Code');
    expect(o.steps.length === 3 && /Přidat vlastní server MCP/.test(o.steps[0]) && /jen číst, nebo i zapisovat/.test(o.steps[1]) && /Co mám dnes v killBottlenecku\?/.test(o.steps[2]),
      `three steps: where to paste, sign in and choose, what to ask (${o.steps.length})`);
    expect(/Žádné heslo ani klíč se do asistenta nevkládá/.test(o.text) && /Můj účet → Připojené aplikace/.test(o.text), 'says no password goes in and where to end the access');
    expect(o.guide === 'https://killbottleneck.cz/jak-na-to/chatgpt-dot', `Czech account → the Czech guide (${o.guide})`);
    // the test instance runs on http: an assistant on the web cannot reach it, and the dialog says so
    expect(/jen k adrese s HTTPS/.test(o.https) && o.httpsHref === 'https://killbottleneck.cz/navod/https', `without HTTPS the tab says the assistant will not connect and links the HTTPS guide (${o.httpsHref})`);
    expect(!/\b(tabs|personal|step[123]|needsHttps|httpsDocs)\b/.test(o.text), 'no raw i18n keys on the tab');
  }
  {
    const pred = (await page.evaluate(() => window.__copy)).length;
    await page.click('[data-testid="agent-setup-copy"]');
    await sleep(500);
    const kopie = await page.evaluate(() => window.__copy);
    expect(kopie.length === pred + 1 && kopie[kopie.length - 1] === adresa, `Copy on this tab copies the address, not the line (${kopie[kopie.length - 1]})`);
    expect(await page.$('[data-testid="agent-setup-done"]') !== null, 'after copying the address the button is Done');
    await page.click('[data-testid="agent-setup-tab-desktop"]');
    await page.waitForSelector('[data-testid="agent-setup-line"]', { timeout: 5000 });
    expect(await page.$('[data-testid="agent-setup-copy"]') !== null && !(await page.$('[data-testid="agent-setup-done"]')), 'back on the desktop tab the button is Copy again (nothing was copied there)');
    await page.click('[data-testid="agent-setup-copy"]');
    await sleep(500);
    const kopie2 = await page.evaluate(() => window.__copy);
    expect(kopie2[kopie2.length - 1] === radek, 'and it copies the line for the desktop agent');
  }
  {
    // a 320 px phone: both tab labels whole, nothing pushes the dialog sideways
    const vp = page.viewport();
    await page.setViewport({ width: 320, height: 700 });
    await sleep(500);
    for (const k of ['desktop', 'personal']) {
      await page.click(`[data-testid="agent-setup-tab-${k}"]`);
      await sleep(300);
      const m = await page.evaluate(() => {
        const d = document.querySelector('[data-testid="agent-setup-dialog"]');
        const r = d.getBoundingClientRect();
        const tabs = [...d.querySelectorAll('[role="tab"]')].map((el) => { const b = el.getBoundingClientRect(); return { cut: el.scrollWidth > el.clientWidth + 1, l: b.left, r: b.right }; });
        const inside = [...d.querySelectorAll('[role="tab"], code, ol, [data-testid="agent-setup-needs-https"]')].every((el) => { const b = el.getBoundingClientRect(); return b.left >= r.left - 1 && b.right <= r.right + 1; });
        return { w: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right), side: d.scrollWidth - d.clientWidth, doc: document.documentElement.scrollWidth - window.innerWidth, tabs, inside };
      });
      expect(m.left >= 0 && m.right <= 320 && m.side <= 1 && m.doc <= 0 && m.inside && m.tabs.length === 2 && m.tabs.every((x) => !x.cut),
        `320 px, tab "${k}": the dialog fits (${m.left}–${m.right}), nothing scrolls sideways (${m.side}/${m.doc}), both labels whole`);
    }
    {
      // the taller tab on a short phone: the main button can be scrolled to, the title too
      await page.setViewport({ width: 320, height: 568 });
      await sleep(400);
      const r = await page.evaluate(() => {
        const d = document.querySelector('[data-testid="agent-setup-dialog"]');
        const b = d.querySelector('[data-testid="agent-setup-copy"], [data-testid="agent-setup-done"]');
        b.scrollIntoView({ block: 'nearest' });
        const rb = b.getBoundingClientRect();
        const btn = rb.top >= 0 && rb.bottom <= window.innerHeight;
        d.scrollTop = 0;
        const rt = d.querySelector('h2').getBoundingClientRect();
        return { btn, title: rt.top >= 0 && rt.bottom <= window.innerHeight, dh: Math.round(d.getBoundingClientRect().height), sh: d.scrollHeight };
      });
      expect(r.btn && r.title, `320×568, the taller tab: Copy and the title are both reachable (window ${r.dh} px, content ${r.sh} px)`);
    }
    await page.setViewport(vp);
    await sleep(300);
  }
  await page.keyboard.press('Escape');
  await sleep(400);
  expect(!(await dialog(page)), 'Escape zavře dialog z menu');

  console.log('== pozvaný člen (ne admin): dialog hned, Přeskočit ho uloží ==');
  await inst.register('clen@e2e.cz');
  const p2 = await novaStranka();
  await prihlasTokenem(p2, inst, 'clen@e2e.cz');
  await p2.goto(`${B}/`, { waitUntil: 'networkidle2' });
  await p2.waitForSelector('[data-testid="agent-setup-dialog"]', { timeout: 15000 });
  expect(!(await p2.$('[data-testid="purpose-dialog"]')), 'člen dotazník účelu nevidí, dialog agenta ano');
  await p2.click('[data-testid="agent-setup-skip"]');
  await sleep(600);
  expect(!(await dialog(p2)), 'Zavřít zavřelo');
  await p2.reload({ waitUntil: 'networkidle2' });
  await sleep(1500);
  expect(!(await dialog(p2)), 'po přeskočení už se neukáže');
  const clen = await auth(inst, 'clen@e2e.cz');
  const me2 = await inst.api('GET', `/api/collections/users/records/${clen.record.id}`, { token: clen.token });
  expect(me2.json.agent_setup_seen === true, 'přeskočení zapsalo příznak na účet');
  // Every open page holds a stream to the server and Chrome lets six connections through to one address: with six
  // pages left open the seventh waited half a minute for its turn (25 Dec 2026). So a finished page is closed.
  await p2.close();

  console.log('== Escape = taky přeskočení (dialog zůstává v menu) ==');
  await inst.register('esc@e2e.cz');
  const p3 = await novaStranka();
  await prihlasTokenem(p3, inst, 'esc@e2e.cz');
  await p3.goto(`${B}/`, { waitUntil: 'networkidle2' });
  await p3.waitForSelector('[data-testid="agent-setup-dialog"]', { timeout: 15000 });
  await p3.keyboard.press('Escape');
  await sleep(600);
  const esc = await auth(inst, 'esc@e2e.cz');
  const me3 = await inst.api('GET', `/api/collections/users/records/${esc.record.id}`, { token: esc.token });
  expect(!(await dialog(p3)) && me3.json.agent_setup_seen === true, 'Escape zavřel a zapsal příznak');
  await p3.close();

  console.log('== Základ dialog nemá, ani na stránce plné aplikace; po přepnutí do Expertu ho dostane (plán 16. 12. 2026) ==');
  {
    await inst.register('zaklad@e2e.cz');
    const zk = await auth(inst, 'zaklad@e2e.cz');
    const uroven = (v) => inst.api('PATCH', `/api/collections/users/records/${zk.record.id}`, { token: zk.token, body: { ui_level: v } });
    const nastav = await uroven('base');
    expect(nastav.status === 200 && nastav.json.ui_level === 'base', `účet je v Základu (${nastav.status})`);
    const p5 = await novaStranka();
    await p5.evaluateOnNewDocument(() => localStorage.removeItem('kb-mode')); // Soustředění z části výš nesmí nic rozhodnout
    await prihlasTokenem(p5, inst, 'zaklad@e2e.cz');
    await p5.goto(`${B}/base`, { waitUntil: 'networkidle2' });
    await sleep(2500);
    expect(/\/base/.test(p5.url()) && !(await dialog(p5)), 'v Základu se dialog neukáže');
    await p5.goto(`${B}/tasks`, { waitUntil: 'networkidle2' });
    await sleep(2500);
    expect(!(await dialog(p5)), 'ani na stránce plné aplikace, dokud je účet v Základu (třeba návštěva mapy ze Základu)');
    await uroven('full');
    const p6 = await novaStranka();
    await p6.evaluateOnNewDocument(() => localStorage.removeItem('kb-mode'));
    await prihlasTokenem(p6, inst, 'zaklad@e2e.cz');
    await p6.goto(`${B}/tasks`, { waitUntil: 'networkidle2' });
    const prisel = await p6.waitForSelector('[data-testid="agent-setup-dialog"]', { timeout: 15000 }).then(() => true, () => false);
    expect(prisel, 'po přepnutí do Expertu ho tentýž člověk dostane');
    await p5.close(); await p6.close();
  }

  console.log('== lite (telefon) dialog nemá ==');
  await inst.register('lite@e2e.cz');
  const p4 = await novaStranka();
  await prihlasTokenem(p4, inst, 'lite@e2e.cz');
  await p4.goto(`${B}/lite`, { waitUntil: 'networkidle2' });
  await sleep(2500);
  expect(!(await dialog(p4)), 'v /lite se dialog neukáže');
  expect(/\/lite/.test(p4.url()), 'stránka zůstala v lite');
  await p4.goto(`${B}/tasks`, { waitUntil: 'networkidle2' });
  await p4.waitForSelector('[data-testid="agent-setup-dialog"]', { timeout: 15000 });
  expect(!!(await dialog(p4)), 'tentýž uživatel v plné aplikaci dialog dostane');
  await p4.close();

  console.log('== an English account reads the second tab in English ==');
  {
    await inst.register('english@e2e.cz', { language: 'en' });
    const p6 = await novaStranka();
    await prihlasTokenem(p6, inst, 'english@e2e.cz');
    await p6.goto(`${B}/`, { waitUntil: 'networkidle2' });
    await p6.waitForSelector('[data-testid="agent-setup-tab-personal"]', { timeout: 15000 });
    await p6.click('[data-testid="agent-setup-tab-personal"]');
    await p6.waitForSelector('[data-testid="agent-setup-address"]', { timeout: 5000 });
    const e = await p6.evaluate(() => {
      const d = document.querySelector('[data-testid="agent-setup-dialog"]');
      return { text: d.innerText, tabs: [...d.querySelectorAll('[role="tab"]')].map((el) => el.textContent.trim()).join(' | '),
        guide: d.querySelector('[data-testid="agent-setup-guide"]')?.getAttribute('href'), https: d.querySelector('[data-testid="agent-setup-needs-https"] a')?.getAttribute('href') };
    });
    expect(e.tabs === 'Desktop agent | ChatGPT and others', `English tab labels (${e.tabs})`);
    expect(/Add custom MCP server/.test(e.text) && /What do I have today in killBottleneck\?/.test(e.text) && /My account → Connected apps/.test(e.text) && !/[ěščřžýáíéůúťďň]/i.test(e.text),
      'English steps and note, no Czech left on the tab');
    expect(e.guide === 'https://killbottleneck.com/tutorials/chatgpt-dot' && e.https === 'https://killbottleneck.com/guide/https', `English account → the English guides (${e.guide}, ${e.https})`);
    // first login: the big Close stays the main button on this tab too
    const z = await p6.$eval('[data-testid="agent-setup-skip"]', (el) => el.textContent.trim());
    expect(z === 'Close', `after the first login the main button is still Close on the second tab (${z})`);
    // the first-login window is the tallest one (it also carries the "no agent? just close" box): on a short
    // phone it must not lose its Close button off the screen
    await p6.setViewport({ width: 320, height: 568 });
    await sleep(500);
    const r = await p6.evaluate(() => {
      const d = document.querySelector('[data-testid="agent-setup-dialog"]');
      const b = d.querySelector('[data-testid="agent-setup-skip"]');
      b.scrollIntoView({ block: 'nearest' });
      const rb = b.getBoundingClientRect();
      const btn = rb.top >= 0 && rb.bottom <= window.innerHeight;
      d.scrollTop = 0;
      const rt = d.querySelector('h2').getBoundingClientRect();
      const box = d.getBoundingClientRect();
      return { btn, title: rt.top >= 0 && rt.bottom <= window.innerHeight, top: Math.round(box.top), bottom: Math.round(box.bottom), vh: window.innerHeight, sh: d.scrollHeight };
    });
    expect(r.btn && r.title && r.top >= 0 && r.bottom <= r.vh, `320×568 after the first login: the window stays on the screen (${r.top}–${r.bottom} of ${r.vh}, content ${r.sh} px), Close and the title reachable`);
  }

  console.log('== mutace: instance s KB_PURPOSE_ASK=0 (jako všechny ostatní sady) ==');
  const tich = await H.startInstance({ slug: 'pripoj-agenta-tich' });
  await tich.register('kdokoli@e2e.cz');
  const p5 = await novaStranka();
  await prihlasTokenem(p5, tich, 'kdokoli@e2e.cz');
  await p5.goto(`${tich.base}/`, { waitUntil: 'networkidle2' });
  await sleep(2500);
  expect(!(await dialog(p5)), 'agent_setup_ask=false → žádný dialog (ostatní sady nic neblokuje)');

  const vazne = chyby.filter((c) => !/favicon|404/.test(c));
  expect(vazne.length === 0, `bez chyb v konzoli (${vazne.length}): ${vazne.slice(0, 2).join(' | ').slice(0, 200)}`);
}, { nazev: 'UI-PRIPOJ-AGENTA' });
