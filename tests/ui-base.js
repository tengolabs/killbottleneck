// UI e2e: the Everyday view ("Základ", /base) — the middle of the three levels: Focus (/lite, a choice of the
// device) · Everyday (/base) · Expert (the full app, "/"); the last two are a choice of the account (users.ui_level).
// Built after the mock-up Richard approved (8099/kb-tri-urovne). This suite checks what that mock-up and the
// approved texts promise — the texts are read from the catalogs (i18n/cs/base.json, lite.json levels.*), so a
// changed sentence in the app is a changed sentence here, never a silent drift:
//   - "/" lands where the account chose; an account that never chose behaves exactly as before;
//   - the left list (My day, Calendar, Assistant, the projects with their numbers) and a project as an indented tree;
//   - the row actions write to the server, Undo puts it back, planning never touches the deadline;
//   - the field at the bottom adds a task without AI where it says it will, and posts a message to the Activity;
//   - the level switch works both ways and survives F5; "Open the map" is a visit with a bar back;
//   - a person who only reads a project cannot add tasks there; a collaborator adds her own tasks and plans her own
//     work (Richard 17 Dec 2026, lib/permissions.js), renames and deletes a task she added herself — Undo after adding
//     included — but not one somebody else added, not even her own work (Richard 23 Dec 2026);
//   - the week calendar, its arrows to other weeks (their deadlines from the server) and a new event on any day;
//     a phone 320–412 px wide with nothing sticking out sideways;
//   - no console error and no page error along the way.
// The assistant is not driven (the instance has no AI provider) — only its entry in the left list is checked.
const { execSync } = require('child_process');
const H = require('./_harness');
const { expect, PW } = H;
const CS = require('../frontend/src/i18n/cs/base.json');
const LITE = require('../frontend/src/i18n/cs/lite.json');
const COMMON = require('../frontend/src/i18n/cs/common.json');

const DESKTOP = { width: 1400, height: 900 };
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true };

// local calendar days, as the app counts them (lib/day.js todayKey) — Chrome runs on this machine, in its time zone
const pad = (n) => String(n).padStart(2, '0');
const day = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const TODAY = day(0);
const TOMORROW = day(1);
const YESTERDAY = day(-1);
const DAY = { 'X-KB-Day': TODAY }; // the header the web client sends (api/pb.js) — My day and the list count by it

// i18next-style interpolation and the Czech plural forms the catalogs use (_one / _few / _other)
const tr = (s, p = {}) => String(s).replace(/{{(\w+)}}/g, (_, k) => String(p[k]));
const plural = (group, key, n) => tr(group[`${key}_${n === 1 ? 'one' : n >= 2 && n <= 4 ? 'few' : 'other'}`], { count: n });
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-base', env: { KB_UVODNI_MAPA: 0 } });
  const { api } = inst;
  const BASE = inst.base;

  // ---------- data, through the API ----------
  // The first account is the instance admin. Jana works in Everyday (ui_level = base); Petr has no level (ui_level '' —
  // set explicitly, so the suite does not depend on the level a new account starts in).
  const account = async (email, fullName, uiLevel) => {
    const reg = await inst.register(email);
    const login = await api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: PW } });
    const who = { email, name: fullName, token: login.json && login.json.token, id: login.json && login.json.record && login.json.record.id };
    const patch = await api('PATCH', `/api/collections/users/records/${who.id}`, { token: who.token, body: { full_name: fullName, ui_level: uiLevel } });
    who.record = patch.json;
    who.ok = reg.status === 200 && login.status === 200 && patch.status === 200;
    return who;
  };
  const jana = await account('jana@base.e2e', 'Jana Nováková', 'base');
  const petr = await account('petr@base.e2e', 'Petr Svoboda', '');
  expect(jana.ok && petr.ok && jana.record.ui_level === 'base' && petr.record.ui_level === '',
    `two accounts: Jana in Everyday (ui_level ${jana.record && jana.record.ui_level}), Petr without a level`);

  // A project is written whole (POST with its steps): no change log yet, so the left list shows the numbers.
  const goal = (id, title, text, icon) => ({ id, type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', title, apexText: text, status: 'todo', icon } });
  const step = (id, title, x, y, data = {}) => ({ id, type: 'goalNode', position: { x, y }, data: { title, status: 'todo', ...data } });
  const link = (source, target) => ({ id: `e-${source}-${target}`, source, target });
  const project = async (who, title, nodes, edges) => {
    const r = await api('POST', '/api/collections/goalmaps/records', { token: who.token, body: { title, owner: who.id, owner_email: who.email, nodes, edges } });
    return r.json && r.json.id ? r.json : null;
  };
  // P1: two groups (one with a sub-subtask) and two single tasks: 7 tasks, 1 done, 1 past its deadline, 4 open ones on Jana
  const P1 = await project(jana, 'Stěhování skladu', [
    goal('A1', 'Stěhování skladu', 'Sklad v nové hale do konce ledna', '📦'),
    step('G1', 'Příprava', -450, 200),
    step('T1', 'Vyklidit regály', -550, 400, { owner: jana.email, plannedOn: TODAY }),
    step('T2', 'Zabalit křehké zboží', -450, 400, { owner: jana.email, deadline: YESTERDAY }),
    step('T3', 'Nahlásit novou adresu', -350, 400),
    step('G2', 'Stěhování', -150, 200),
    step('T4', 'Převézt regály', -200, 400, { owner: jana.email, deadline: day(5) }),
    step('T5', 'Zapojit elektřinu a internet', -100, 400, { owner: jana.email }),
    step('T6', 'Objednat technika', -100, 600, { owner: jana.email }),
    step('S1', 'Rozlučka ve staré hale', 150, 200),
    step('S2', 'Pojištění přepravy', 450, 200, { owner: jana.email, status: 'done' }),
  ], [link('A1', 'G1'), link('G1', 'T1'), link('G1', 'T2'), link('G1', 'T3'), link('A1', 'G2'), link('G2', 'T4'), link('G2', 'T5'),
    link('T5', 'T6'), link('A1', 'S1'), link('A1', 'S2')]);
  const P2 = await project(jana, 'Kuchyň pro Novákovy', [
    goal('K0', 'Kuchyň pro Novákovy', 'Nová kuchyň do Vánoc', '🏠'),
    step('K1', 'Zaměřit kuchyň', -150, 200, { owner: jana.email, status: 'done' }),
    step('K2', 'Objednat pracovní desku', 150, 200, { owner: jana.email, deadline: day(3) }),
  ], [link('K0', 'K1'), link('K0', 'K2')]);
  // P3 is Petr's; Jana only reads it and one task in it is hers
  const P3 = await project(petr, 'Web 2027', [
    goal('W0', 'Web 2027', 'Nový web firmy na jaře', '📣'),
    step('W1', 'Texty na úvodní stránku', -150, 200, { owner: petr.email, deadline: day(6) }),
    step('W2', 'Fotky z nové haly', 150, 200, { owner: jana.email }),
  ], [link('W0', 'W1'), link('W0', 'W2')]);
  expect(!!(P1 && P2 && P3), 'three projects created');
  // shared without `quiet`: Jana gets the "shared with you" notification — the unread number next to the project
  const share = await api('POST', '/api/kb/share', { token: petr.token, body: { action: 'share', mapId: P3.id, email: jana.email, permission: 'read' } });
  const ev0 = await api('POST', '/api/kb/events/save', { token: jana.token, headers: DAY, body: { title: 'Zubař', day: TODAY, time: '16:30' } });
  // Petr writes on Jana's task in P3: a comment notifies the task's person (main.pb.js, comments) — the one message
  // among her unread notifications of P3, so the pill "N new messages" has exactly one to point at
  const cm0 = await api('POST', '/api/collections/comments/records', { token: petr.token, body: { goalmap: P3.id, node_id: 'W2', text: 'Fotky stačí do pátku.' } });
  expect(share.status === 200 && ev0.status === 200 && cm0.status === 200,
    `P3 shared with Jana to read (${share.status}), an event today (${ev0.status}), Petr's comment on her task (${cm0.status})`);

  // ---------- API helpers ----------
  const until = async (fn, timeout = 10000) => { try { return await H.waitFor(fn, { timeout, krok: 200 }); } catch { return null; } };
  const getMap = async (who, id) => (await api('GET', `/api/collections/goalmaps/records/${id}`, { token: who.token })).json || {};
  const nodeData = async (who, mapId, nodeId) => { const n = ((await getMap(who, mapId)).nodes || []).find((x) => x.id === nodeId); return n ? n.data || {} : null; };
  const added = async (who, mapId, title) => {
    const m = await getMap(who, mapId);
    const n = (m.nodes || []).find((x) => x.data && x.data.title === title);
    if (!n) return null;
    const e = (m.edges || []).find((x) => x.target === n.id);
    return { node: n, parent: e ? e.source : '' };
  };
  const uiLevel = async (who) => ((await api('GET', `/api/collections/users/records/${who.id}`, { token: who.token })).json || {}).ui_level;
  const listOf = async (who, collection, filter) => ((await api('GET', `/api/collections/${collection}/records?perPage=200&filter=${encodeURIComponent(filter)}`, { token: who.token })).json || {}).items || [];

  // ---------- browser helpers ----------
  // Every person and device gets its own browser context (own storage) — one tab writing another account's sign-in
  // would switch the other tab's account through the storage event.
  const { browser } = await H.browser({ konzole: false });
  const errors = [];
  const open = async (who, label, viewport) => {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport(viewport);
    page.on('console', (m) => { if (m.type() === 'error' && !H.cizihoPuvodu(m)) errors.push(`[${label}] ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`[${label}] ${String(e)}`));
    await page.evaluateOnNewDocument((token, record) => {
      localStorage.setItem('pocketbase_auth', JSON.stringify({ token, record }));
      localStorage.setItem('kb-lang', 'cs');
      localStorage.setItem('kb-lite-skin-hint', '1'); // Focus's first-visit pointer to the skins would cover the bottom bar
    }, who.token, who.record);
    return page;
  };
  const pathOf = (p) => new URL(p.url()).pathname;
  const atPath = (p, re, timeout = 15000) => p.waitForFunction((src) => new RegExp(src).test(location.pathname), { timeout }, re.source).then(() => true, () => false);
  const shown = (p, sel, timeout = 15000) => p.waitForSelector(sel, { visible: true, timeout }).then(() => true, () => false);
  const gone = (p, sel, timeout = 10000) => p.waitForSelector(sel, { hidden: true, timeout }).then(() => true, () => false);
  const textIn = (p, sel) => p.$eval(sel, (el) => el.innerText.trim()).catch(() => '');
  const attrOf = (p, sel, name) => p.$eval(sel, (el, n) => el.getAttribute(n), name).catch(() => null);
  const bodyHas = (p, s, timeout = 8000) => p.waitForFunction((x) => document.body.innerText.includes(x), { timeout }, s).then(() => true, () => false);
  const noticeText = (p) => p.waitForFunction(() => { const n = document.querySelector('[data-testid="action-notice"]'); return n ? n.innerText : ''; }, { timeout: 8000 })
    .then((h) => h.jsonValue(), () => '');
  // a real click on the first element of `sel` whose text is exactly `text`
  const clickText = async (p, sel, text) => {
    const el = (await p.evaluateHandle((s, t) => [...document.querySelectorAll(s)].find((x) => x.innerText.trim() === t) || null, sel, text)).asElement();
    if (!el) return false;
    await el.click();
    return true;
  };
  const row = (title) => `[data-testid="zb-row"][data-title="${title}"]`;
  const group = async (p, title) => (await p.evaluateHandle((t) => [...document.querySelectorAll('[data-testid="zb-group"]')]
    .find((g) => (g.querySelector('.zb-group-head h3') || {}).innerText === t) || null, title)).asElement();
  // Each part below starts from its own address when the part before it did not end there — a failed part is one ❌
  // (H.zkusit) and the next part still runs from a known place.
  const ensure = async (p, path, sel) => {
    const leftOpen = await p.$('[role="dialog"], [role="menu"]'); // a window or menu a failed part left behind
    if (pathOf(p) !== path || leftOpen) await p.goto(`${BASE}${path}`, { waitUntil: 'networkidle2' });
    await p.waitForSelector(sel, { visible: true, timeout: 15000 });
  };
  const part = (name, fn) => H.zkusit(fn, `${name} — the part stopped`);
  let p3Unread = 0; // Jana's unread notifications of P3, read from the server in the left-list part
  let p3Msgs = 0; // how many of them are messages and comments (the pill "N new messages" counts only those)

  // =====================================================================================================
  console.log('== "/" lands at the level the account chose ==');
  await part('landing (account without a level)', async () => {
    const p = await open(petr, 'petr', DESKTOP);
    await p.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
    const header = await shown(p, 'header [data-testid="level-switch"]');
    expect(header && pathOf(p) === '/' && !(await p.$('[data-testid="zb-root"]')),
      `an account without a level (ui_level '') on a wide window stays in the full app as before (${pathOf(p)})`);
    await p.setViewport(PHONE);
    await p.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
    expect(await atPath(p, /^\/lite/), `... and on a phone it lands in Focus as before (${pathOf(p)})`);
    await p.browserContext().close();
  });
  const desk = await open(jana, 'jana-desktop', DESKTOP);
  await part('landing (Everyday)', async () => {
    await desk.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
    expect(await atPath(desk, /^\/base(\/|$)/) && await shown(desk, '[data-testid="zb-side"]'), `ui_level 'base': "/" lands in Everyday (${pathOf(desk)})`);
    await desk.reload({ waitUntil: 'networkidle2' });
    expect(await shown(desk, '[data-testid="zb-side"]') && /^\/base(\/|$)/.test(pathOf(desk)), `F5 keeps Everyday (${pathOf(desk)})`);
  });

  // =====================================================================================================
  console.log('== the left list: My day, Calendar, Assistant and the projects with their numbers ==');
  await part('left list', async () => {
    await ensure(desk, '/base', '[data-testid="zb-side"]');
    const md = (await api('GET', '/api/kb/my-day', { token: jana.token, headers: DAY })).json || {};
    const c = md.counts || {};
    expect(c.today >= 1 && c.overdue >= 1, `(seed) My day on the server: ${c.today} for today, ${c.overdue} past the deadline`);
    const badge = await desk.waitForFunction(() => { const b = document.querySelector('[data-testid="zb-nav-day"] .zb-badge'); return b ? b.innerText.trim() : ''; }, { timeout: 10000 })
      .then((h) => h.jsonValue(), () => '');
    expect(badge === String(c.today + c.overdue), `My day carries today + past the deadline as its number (${badge}, server ${c.today} + ${c.overdue})`);
    const navDay = oneLine(await textIn(desk, '[data-testid="zb-nav-day"]'));
    expect(navDay.includes(CS.nav.myDay) && navDay.includes(plural(CS.nav, 'myDayToday', c.today)) && navDay.includes(plural(CS.nav, 'myDayLate', c.overdue)),
      `My day says how many for today and how many late (${navDay})`);
    const cal = await desk.waitForFunction((s) => { const b = document.querySelector('[data-testid="zb-nav-cal"]'); return b && b.innerText.includes(s) ? b.innerText : ''; }, { timeout: 10000 },
      tr(CS.nav.calendarToday, { title: 'Zubař 16:30' })).then((h) => h.jsonValue(), () => '');
    expect(!!cal, `Calendar names today's event (${oneLine(cal) || oneLine(await textIn(desk, '[data-testid="zb-nav-cal"]'))})`);
    const ai = oneLine(await textIn(desk, '[data-testid="zb-nav-ai"]'));
    expect(ai.includes(CS.nav.assistant), `the Assistant entry is there (${ai})`);
    // this instance has no AI for the assistant: "not connected yet", not an outage (the full app's panel says the same)
    expect(ai.includes(CS.nav.assistantNone) && !ai.includes(CS.nav.assistantDown), `without an AI the entry says it is not connected yet, not down (${ai})`);

    // the numbers come from the server in one request — tasks are counted, groups are not
    const bp = ((await api('GET', '/api/kb/base-projects', { token: jana.token, headers: DAY })).json || {}).projects || [];
    const s1 = bp.find((p) => p.id === P1.id) || {};
    expect(s1.steps === 7 && s1.open === 6 && s1.overdue === 1 && s1.mine === 4,
      `server summary of P1 counts tasks, not groups (steps ${s1.steps}, open ${s1.open}, overdue ${s1.overdue}, mine ${s1.mine})`);
    // the calendar asks for the deadlines of the week it shows (Richard 17 Dec 2026: arrows to other weeks):
    // open tasks of every project in the list — the one Jana only reads included
    const dl = ((await api('GET', `/api/kb/base-deadlines?from=${TODAY}&to=${day(6)}`, { token: jana.token, headers: DAY })).json || {}).deadlines || [];
    const dlIds = dl.map((d) => d.id).sort().join(',');
    expect(dlIds === 'K2,T4,W1' && dl.every((d) => d.map && d.project && d.deadline >= TODAY && d.deadline <= day(6)),
      `the week's deadlines: P1's T4, P2's K2 and the read-only P3's W1 (${dlIds})`);
    const bad = await Promise.all([`from=${day(6)}&to=${TODAY}`, `from=${TODAY}&to=${day(60)}`, `from=2026-02-30&to=${day(6)}`, 'from=&to=']
      .map((q) => api('GET', `/api/kb/base-deadlines?${q}`, { token: jana.token }).then((r) => r.status)));
    const anon = (await api('GET', `/api/kb/base-deadlines?from=${TODAY}&to=${day(6)}`, {})).status;
    expect(bad.every((st) => st === 400) && anon === 401, `a reversed, too long or unreal range is refused, and nobody signed out asks (${bad.join(', ')}; ${anon})`);
    await shown(desk, `[data-testid="zb-proj"][data-id="${P3.id}"] .zb-badge`, 10000); // the unread numbers come in their own request
    const list = await desk.evaluate(() => [...document.querySelectorAll('[data-testid="zb-proj"]')].map((b) => ({
      id: b.getAttribute('data-id'), title: (b.querySelector('.zb-nav-title') || {}).innerText || '', sub: (b.querySelector('.zb-nav-sub') || {}).innerText || '',
      badge: ((b.querySelector('.zb-badge') || {}).innerText || '').trim(), lock: !!b.querySelector('.zb-nav-title svg') })));
    const byId = Object.fromEntries(list.map((x) => [x.id, x]));
    const [l1, l2, l3] = [byId[P1.id] || {}, byId[P2.id] || {}, byId[P3.id] || {}];
    expect(list.length === 3 && l1.title.includes('Stěhování skladu') && l2.title.includes('Kuchyň pro Novákovy') && l3.title.includes('Web 2027'),
      `the three projects are listed (${list.map((x) => oneLine(x.title)).join(' | ')})`);
    expect(l1.sub === plural(CS.side, 'open', 6) && l2.sub === plural(CS.side, 'open', 1) && l3.sub === plural(CS.side, 'open', 2),
      `each project says how many tasks are open (${l1.sub} | ${l2.sub} | ${l3.sub})`);
    // Jana's unread notifications of P3 on the server: "shared with you" (the share above), "a task is yours"
    // (the goalmaps create hook notifies the people a new project assigns — W2 is hers) and Petr's comment on W2
    const p3n = await listOf(jana, 'notifications', `read = false && map = "${P3.id}"`);
    p3Unread = p3n.length;
    p3Msgs = p3n.filter((n) => n.type === 'node_comment').length;
    const kinds = p3n.map((n) => n.type).sort().join(', ');
    expect(kinds === 'map_shared, node_assigned, node_comment', `(seed) the server holds Jana's unread notifications of P3 (${kinds})`);
    expect(l3.badge === String(p3Unread) && !l1.badge && !l2.badge,
      `the shared project carries the number of its unread notifications (P3 "${l3.badge}" of ${p3Unread}, P1 "${l1.badge}", P2 "${l2.badge}")`);
    expect(l1.lock && l2.lock && !l3.lock, 'the lock marks the private projects, not the shared one');
  });

  // =====================================================================================================
  console.log('== a project: the goal on top, the tasks as an indented tree ==');
  await part('project tree', async () => {
    await ensure(desk, '/base', `[data-testid="zb-proj"][data-id="${P1.id}"]`);
    await desk.click(`[data-testid="zb-proj"][data-id="${P1.id}"]`);
    expect(await atPath(desk, new RegExp(`^/base/p/${P1.id}$`)) && await shown(desk, '[data-testid="zb-group"]'), `the project opens at /base/p/<id> (${pathOf(desk)})`);
    const head = await desk.evaluate(() => {
      const h = document.querySelector('[data-testid="zb-proj-title"]');
      const box = h && h.closest('.zb-head');
      return { title: h ? h.innerText : '', sub: box ? (box.querySelector('.zb-head-sub') || {}).innerText || '' : '' };
    });
    expect(head.title.includes('Stěhování skladu') && head.sub.includes('Sklad v nové hale do konce ledna'),
      `the name and the goal of the project on top (${oneLine(head.title)} · ${oneLine(head.sub)})`);
    expect(head.sub.includes('1/7'), `the progress counts tasks, not groups (${oneLine(head.sub)})`);
    const tree = await desk.evaluate(() => {
      const rows = (el) => [...el.querySelectorAll('[data-testid="zb-row"]')].map((r) => ({
        title: r.getAttribute('data-title'), depth: Number(r.getAttribute('data-depth') || 0),
        indent: Math.round(r.querySelector('[data-testid="zb-check"]').getBoundingClientRect().left - r.getBoundingClientRect().left) }));
      const s = document.querySelector('[data-testid="zb-singles"]');
      return {
        groups: [...document.querySelectorAll('[data-testid="zb-group"]')].map((g) => ({
          title: (g.querySelector('.zb-group-head h3') || {}).innerText || '', count: (g.querySelector('.zb-group-head .zb-cnt') || {}).innerText || '', rows: rows(g) })),
        singles: s ? { title: (s.querySelector('h3') || {}).innerText || '', rows: rows(s) } : null,
      };
    });
    const g1 = tree.groups.find((g) => g.title === 'Příprava') || { rows: [] };
    const g2 = tree.groups.find((g) => g.title === 'Stěhování') || { rows: [] };
    const fmt = (rows) => rows.map((r) => `${r.title}@${r.depth}`).join(', ');
    const same = (rows, want) => rows.length === want.length && want.every(([t, d]) => rows.some((r) => r.title === t && r.depth === d));
    expect(tree.groups.length === 2 && g1.count === '0/3' && same(g1.rows, [['Vyklidit regály', 1], ['Zabalit křehké zboží', 1], ['Nahlásit novou adresu', 1]]),
      `group "Příprava" with its three subtasks one level in (${g1.count}: ${fmt(g1.rows)})`);
    expect(g2.count === '0/2' && same(g2.rows, [['Převézt regály', 1], ['Zapojit elektřinu a internet', 1], ['Objednat technika', 2]]),
      `group "Stěhování" with a subtask of a subtask two levels in (${g2.count}: ${fmt(g2.rows)})`);
    const singles = tree.singles || { title: '', rows: [] };
    expect(singles.title === CS.proj.otherTasks && same(singles.rows, [['Rozlučka ve staré hale', 0], ['Pojištění přepravy', 0]]),
      `single tasks under "${CS.proj.otherTasks}" without indentation (${singles.title}: ${fmt(singles.rows)})`);
    const ind = (rows, d) => (rows.find((r) => r.depth === d) || {}).indent;
    const [i0, i1, i2] = [ind(singles.rows, 0), ind(g2.rows, 1), ind(g2.rows, 2)];
    expect(i1 - i0 >= 16 && i2 - i1 >= 16, `each level is indented further (${i0} → ${i1} → ${i2} px)`);

    const g = await group(desk, 'Příprava');
    const toggle = g && await g.$('.zb-group-head button[aria-expanded]');
    await toggle.click();
    const shut = await desk.waitForFunction(() => {
      const x = [...document.querySelectorAll('[data-testid="zb-group"]')].find((s) => (s.querySelector('.zb-group-head h3') || {}).innerText === 'Příprava');
      return !!x && x.getAttribute('data-shut') === '1' && !x.querySelector('[data-testid="zb-row"]');
    }, { timeout: 5000 }).then(() => true, () => false);
    const left = await desk.$$eval('[data-testid="zb-row"]', (rs) => rs.map((r) => r.getAttribute('data-title')));
    expect(shut && !left.includes('Vyklidit regály') && left.includes('Převézt regály') && (await toggle.evaluate((b) => b.getAttribute('aria-expanded'))) === 'false',
      `collapsing a group hides its subtasks, the other group stays open (${left.join(', ')})`);
    await toggle.click();
    expect(await shown(desk, row('Vyklidit regály'), 5000), 'expanding it shows them again');
  });

  // =====================================================================================================
  console.log('== row actions: done, Undo, reopen, plan (the deadline stays) ==');
  await part('row actions', async () => {
    await ensure(desk, `/base/p/${P1.id}`, row('Vyklidit regály'));
    const tick = async (title) => (await desk.$(`${row(title)} [data-testid="zb-check"]`)).click();
    const status = (nodeId, want) => until(async () => ((await nodeData(jana, P1.id, nodeId)) || {}).status === want);
    await tick('Vyklidit regály');
    expect(!!(await status('T1', 'done')), 'ticking a task off stores "done" on the server');
    expect(await shown(desk, `${row('Vyklidit regály')}[data-done="1"]`, 5000), 'the row shows it done');
    const n1 = await noticeText(desk);
    expect(n1.includes(tr(CS.toast.done, { title: 'Vyklidit regály' })) && !!(await desk.$('[data-testid="undo-action"]')), `the notice says what happened and offers Undo (${oneLine(n1)})`);
    await desk.click('[data-testid="undo-action"]');
    expect(!!(await status('T1', 'todo')), 'Undo puts "todo" back on the server');
    expect(await shown(desk, `${row('Vyklidit regály')}:not([data-done])`, 5000), 'the row is open again');
    await tick('Vyklidit regály');
    const done2 = await status('T1', 'done');
    await shown(desk, `${row('Vyklidit regály')}[data-done="1"]`, 5000);
    const label = await attrOf(desk, `${row('Vyklidit regály')} [data-testid="zb-check"]`, 'aria-label');
    expect(!!done2 && label === CS.row.reopen, `a done task's circle offers "${CS.row.reopen}" (${label})`);
    await tick('Vyklidit regály');
    expect(!!(await status('T1', 'todo')) && await shown(desk, `${row('Vyklidit regály')}:not([data-done])`, 5000), 'pressing it reopens the task (server "todo")');

    const before = (await nodeData(jana, P1.id, 'T4')) || {};
    const r4 = await desk.$(row('Převézt regály'));
    await r4.hover();
    await (await r4.$('[data-testid="zb-row-plan"]')).click();
    expect(await shown(desk, '[data-testid="zb-plan-menu"]', 5000), 'the row opens "when I want to do it"');
    const menuText = oneLine(await textIn(desk, '[data-testid="zb-plan-menu"]'));
    expect(menuText.includes(CS.menu.planNote), `the menu says the deadline does not change (${menuText.slice(-70)})`);
    await clickText(desk, '[data-testid="zb-plan-menu"] [role="menuitem"]', CS.qa.tomorrow);
    const after = await until(async () => { const d = await nodeData(jana, P1.id, 'T4'); return d && d.plannedOn === TOMORROW ? d : null; });
    expect(!!after, `"${CS.qa.tomorrow}" stores the plan (plannedOn ${after ? after.plannedOn : ((await nodeData(jana, P1.id, 'T4')) || {}).plannedOn})`);
    expect(!!after && before.deadline === day(5) && after.deadline === before.deadline, `planning leaves the deadline alone (${before.deadline} → ${after && after.deadline})`);
    const chips = await desk.waitForFunction((sel, want, dl) => {
      const r = document.querySelector(sel);
      const plan = r && r.querySelector('.zb-chip-plan');
      return plan && plan.innerText.trim() === want ? { plan: plan.innerText.trim(), deadline: !!r.querySelector(`.zb-chip[title="${dl}"]`) } : null;
    }, { timeout: 5000 }, row('Převézt regály'), CS.rel.tomorrow, CS.chip.deadline).then((h) => h.jsonValue(), () => null);
    expect(!!chips && chips.deadline, `the row shows the plan "${CS.rel.tomorrow}" next to its deadline (${JSON.stringify(chips)})`);
  });

  // =====================================================================================================
  console.log('== the field at the bottom: a task without AI, a task into a group, a message ==');
  await part('field at the bottom', async () => {
    await ensure(desk, `/base/p/${P1.id}`, '[data-testid="zb-input"]');
    const mode = await attrOf(desk, '[data-testid="zb-mode-task"]', 'aria-pressed');
    const hint = await textIn(desk, '[data-testid="zb-hint"]');
    expect(mode === 'true' && hint === CS.comp.hintTaskProj, `the field starts on Task and says it is added at once, on me (${hint})`);
    // the microphone only where the server can transcribe (this instance cannot — tests/ui-ai-hlasovka.js dictates)
    expect(!(await desk.$('[data-testid="zb-dict"]')), 'no microphone without speech-to-text');
    // "without the assistant": the page's POSTs while adding — one node-add, nothing to the assistant (/api/kb/chat, /advisor)
    const posts = [];
    const onRequest = (r) => { if (r.method() === 'POST') posts.push(new URL(r.url()).pathname); };
    desk.on('request', onRequest);
    await desk.type('[data-testid="zb-input"]', 'Koupit stretch fólii');
    await desk.keyboard.press('Enter');
    const a1 = await until(() => added(jana, P1.id, 'Koupit stretch fólii'));
    desk.off('request', onRequest);
    expect(posts.filter((u) => u === '/api/kb/node-add').length === 1 && !posts.some((u) => /^\/api\/kb\/(chat|advisor)/.test(u)),
      `added straight away, the assistant is not asked (${posts.join(', ')})`);
    expect(!!a1 && a1.parent === 'A1' && a1.node.data.owner === jana.email && a1.node.data.status === 'todo',
      `stored under the goal of the project, on me, open (parent ${a1 && a1.parent}, owner ${a1 && a1.node.data.owner})`);
    expect(await shown(desk, `[data-testid="zb-singles"] ${row('Koupit stretch fólii')}`, 8000), 'it appears in the list among the other tasks');
    const n2 = await noticeText(desk);
    expect(n2.includes(tr(CS.toast.added, { where: 'Stěhování skladu' })), `the notice says where it went (${oneLine(n2)})`);

    const g = await group(desk, 'Příprava');
    await (await g.$('[data-testid="zb-add-here"]')).click();
    const target = await desk.waitForFunction((s) => { const el = document.querySelector('[data-testid="zb-target"]'); return el && el.innerText.includes(s) ? el.innerText : ''; }, { timeout: 5000 },
      tr(CS.comp.into, { title: 'Příprava' })).then((h) => h.jsonValue(), () => '');
    expect(!!target, `"${CS.proj.addHere}" points the field into the group (${oneLine(target)})`);
    await desk.type('[data-testid="zb-input"]', 'Objednat krabice');
    await desk.keyboard.press('Enter');
    const a2 = await until(() => added(jana, P1.id, 'Objednat krabice'));
    expect(!!a2 && a2.parent === 'G1' && a2.node.data.owner === jana.email, `stored under the group, on me (parent ${a2 && a2.parent})`);
    const inGroup = await desk.waitForFunction((t) => {
      const x = [...document.querySelectorAll('[data-testid="zb-group"]')].find((s) => (s.querySelector('.zb-group-head h3') || {}).innerText === 'Příprava');
      const r = x && x.querySelector(`[data-testid="zb-row"][data-title="${t}"]`);
      return r ? r.getAttribute('data-depth') : null;
    }, { timeout: 8000 }, 'Objednat krabice').then((h) => h.jsonValue(), () => null);
    expect(inGroup === '1', `it appears inside the group, one level in (depth ${inGroup})`);
    // the notice of the add lies over nothing of the field at the bottom (lib/noticePlace.js finds it a free spot).
    // 17 Dec 2026: Everyday got the placing only along with the comments of a task; once they were lazy, the notice
    // kept its fixed place over "Message" and the start of the input. Read once the notice stops moving in.
    const covered = await desk.waitForFunction(() => {
      const n = document.querySelector('[data-testid="action-notice"]');
      if (!n) return null;
      const r = n.getBoundingClientRect();
      const key = [r.left, r.top, r.width, r.height].map(Math.round).join(',');
      if (window.__kbNoticeKey !== key) { window.__kbNoticeKey = key; return null; }
      const hit = (el) => { const q = el.getBoundingClientRect(); return q.right > r.left && q.left < r.right && q.bottom > r.top && q.top < r.bottom; };
      return [...document.querySelectorAll('[data-testid^="zb-mode-"], [data-testid="zb-input"], [data-testid="zb-send"]')]
        .filter(hit).map((el) => el.getAttribute('data-testid')).join(', ') || 'free';
    }, { timeout: 5000, polling: 150 }).then((h) => h.jsonValue(), () => 'no notice');
    expect(covered === 'free', `the notice of the add covers nothing of the field at the bottom (${covered})`);

    await desk.click('[data-testid="zb-mode-msg"]');
    const msgHint = await textIn(desk, '[data-testid="zb-hint"]');
    expect((await attrOf(desk, '[data-testid="zb-mode-msg"]', 'aria-pressed')) === 'true' && msgHint === CS.comp.hintMsgAlone,
      `Message mode says who will see it (${msgHint})`);
    await desk.type('[data-testid="zb-input"]', 'Zítra přivezu krabice.');
    await desk.keyboard.press('Enter');
    const inFeed = await desk.waitForFunction((s) => [...document.querySelectorAll('[data-testid="zb-feed-msg"]')].some((m) => m.innerText.includes(s)), { timeout: 8000 },
      'Zítra přivezu krabice.').then(() => true, () => false);
    expect(inFeed, 'the message appears in the Activity');
    const msgs = await until(async () => { const l = await listOf(jana, 'comments', `goalmap = "${P1.id}"`); return l.length ? l : null; });
    const m = (msgs || []).find((x) => x.text === 'Zítra přivezu krabice.');
    expect(!!m && m.node_id === 'A1', `stored as a comment at the goal of the project (node ${m && m.node_id})`);
  });

  // =====================================================================================================
  console.log('== My day\'s field: "no project (an idea)" can be picked (checkup 24 Dec 2026) ==');
  await part('my day: an idea', async () => {
    await ensure(desk, '/base', '[data-testid="zb-day-project"]');
    const ideasItem = (sel) => desk.evaluateHandle((m, s) => [...document.querySelectorAll(`${m} [role="menuitem"]`)].find((x) => x.innerText.includes(s)) || null, sel, CS.comp.ideas);
    await desk.click('[data-testid="zb-day-project"]');
    expect(await shown(desk, '[data-testid="zb-dayproj-menu"]', 5000), 'the chip of My day\'s field opens the projects');
    const item = (await ideasItem('[data-testid="zb-dayproj-menu"]')).asElement();
    if (item) await item.click();
    const chip = await desk.waitForFunction((s) => { const c = document.querySelector('[data-testid="zb-day-project"]'); return c && c.innerText.includes(s) ? c.innerText : ''; }, { timeout: 5000 }, CS.comp.dayIdeas)
      .then((h) => h.jsonValue(), () => '');
    const hint = await textIn(desk, '[data-testid="zb-hint"]');
    expect(!!item && !!chip && hint === CS.comp.hintTaskIdea,
      `"${CS.comp.ideas}" is picked: the chip and the hint say an idea (${oneLine(chip) || oneLine(await textIn(desk, '[data-testid="zb-day-project"]'))} · ${hint})`);
    await desk.type('[data-testid="zb-input"]', 'Nápad z Mého dne');
    await desk.keyboard.press('Enter');
    const idea = await until(async () => (await listOf(jana, 'buffer_nodes', 'title = "Nápad z Mého dne"'))[0] || null);
    const inProject = (await added(jana, P1.id, 'Nápad z Mého dne')) || (await added(jana, P2.id, 'Nápad z Mého dne'));
    expect(!!idea && !inProject, `Enter stores an idea, not a task of the first project (idea ${!!idea}, a task ${!!inProject})`);
    // the toast "Uloženo mezi nápady" lies over the chip on a computer for its 5 s (the toasts' corner). It follows the
    // client's answer, which the server check above may beat — so wait for it to come, then to go, as a person would
    // (the full regression 24 Dec 2026: the click landed on the toast that came right after an "uncovered" chip)
    await desk.evaluate((s) => { window.__kbIdeaToast = s; }, CS.toast.ideaAdded);
    await desk.waitForFunction(() => [...document.querySelectorAll('[data-testid="toast-viewport"]')].some((v) => v.innerText.includes(window.__kbIdeaToast)),
      { timeout: 5000, polling: 100 }).catch(() => null);
    await desk.waitForFunction(() => {
      if ([...document.querySelectorAll('[data-testid="toast-viewport"]')].some((v) => v.innerText.includes(window.__kbIdeaToast))) return false;
      const c = document.querySelector('[data-testid="zb-day-project"]');
      if (!c) return false;
      const r = c.getBoundingClientRect();
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!el && c.contains(el);
    }, { timeout: 15000, polling: 200 }).catch(() => null);
    await desk.click('[data-testid="zb-day-project"]');
    await shown(desk, '[data-testid="zb-dayproj-menu"]', 5000);
    const marked = await desk.evaluate((s) => { const x = [...document.querySelectorAll('[data-testid="zb-dayproj-menu"] [role="menuitem"]')].find((m) => m.innerText.includes(s)); return x ? !!x.querySelector('svg') : null; }, CS.comp.ideas);
    expect(marked === true, `the menu marks "${CS.comp.ideas}" as picked (${marked})`);
    // as before the part: the first project, and nothing remembered
    await desk.click('[data-testid="zb-dayproj-menu"] [role="menuitem"]');
    await desk.evaluate(() => localStorage.removeItem('kb-base-day-project'));
  });

  // =====================================================================================================
  console.log('== "Otevřít mapu": a visit to Expert with a bar back ==');
  await part('open the map', async () => {
    await ensure(desk, `/base/p/${P1.id}`, '[data-testid="zb-open-map"]');
    await desk.click('[data-testid="zb-open-map"]');
    expect(await shown(desk, '[data-testid="zb-map-dlg"]', 5000), 'the button asks first, in a window');
    const dlg = oneLine(await textIn(desk, '[data-testid="zb-map-dlg"]'));
    expect(dlg.includes(CS.map.title) && dlg.includes(tr(CS.map.text, { project: 'Stěhování skladu' })) && dlg.includes(CS.map.back),
      `the window says the map is in Expert and how to come back (${dlg.slice(0, 90)}…)`);
    await desk.click('[data-testid="zb-map-go"]');
    expect(await atPath(desk, new RegExp(`^/map/${P1.id}$`)), `it opens the map at /map/<id> (${pathOf(desk)})`);
    expect(await shown(desk, '[data-testid="base-navsteva"]'), 'the bar back to Everyday is shown over the map');
    const bar = oneLine(await textIn(desk, '[data-testid="base-navsteva"]'));
    const visit = await desk.evaluate(() => { try { return JSON.parse(sessionStorage.getItem('kb-base-visit') || 'null'); } catch { return null; } });
    expect(bar.includes(LITE.levels.backToBase) && !!visit && visit.back === `/base/p/${P1.id}`, `the bar leads back to the project (${bar} · ${visit && visit.back})`);
    expect((await uiLevel(jana)) === 'base', 'a visit does not change the level of the account');
    await desk.click('[data-testid="base-navsteva-zpet"]');
    expect(await atPath(desk, new RegExp(`^/base/p/${P1.id}$`)) && await shown(desk, '[data-testid="zb-proj-title"]'),
      `the bar returns to the project in Everyday (${pathOf(desk)})`);
    expect((await desk.evaluate(() => sessionStorage.getItem('kb-base-visit'))) === null, 'and the visit is over (the bar will not come back)');
    // Expert's level switch during a visit (checkup 24 Dec 2026): "Expert" there makes the visit a switch for good — it did
    // nothing (the level of the page), and the next "/" was Everyday again
    await desk.click('[data-testid="zb-open-map"]');
    await shown(desk, '[data-testid="zb-map-go"]', 5000);
    await desk.click('[data-testid="zb-map-go"]');
    expect(await atPath(desk, new RegExp(`^/map/${P1.id}$`)) && await shown(desk, '[data-testid="base-navsteva"]'), 'visiting the map again, with the bar back');
    try {
      // the map has its own toolbar; the switch is in the header of Expert's other pages, and the visit goes on there
      await desk.goto(`${BASE}/tasks`, { waitUntil: 'networkidle2' });
      expect(await shown(desk, '[data-testid="base-navsteva"]') && await shown(desk, 'header [data-testid="level-switch"]'),
        `on another page of Expert the visit goes on, with the switch in the header (${pathOf(desk)})`);
      await desk.click('header [data-testid="level-switch"]');
      await shown(desk, '[role="menu"] [data-testid="zb-level-full"]', 8000);
      await desk.click('[role="menu"] [data-testid="zb-level-full"]');
      const forGood = await until(async () => (await uiLevel(jana)) === 'full', 6000);
      const barGone = await gone(desk, '[data-testid="base-navsteva"]', 5000);
      expect(!!forGood && barGone && pathOf(desk) === '/tasks',
        `"Expert" in the header switches for good: the account says full, the bar goes, the page stays (${await uiLevel(jana)}, bar gone ${barGone}, ${pathOf(desk)})`);
    } finally {
      // back to Everyday for the parts below, whatever happened above: the account, the visit of the tab, the page
      await api('PATCH', `/api/collections/users/records/${jana.id}`, { token: jana.token, body: { ui_level: 'base' } });
      await desk.evaluate(() => sessionStorage.removeItem('kb-base-visit')).catch(() => {});
      await desk.goto(`${BASE}/base/p/${P1.id}`, { waitUntil: 'networkidle2' });
      await shown(desk, '[data-testid="zb-proj-title"]');
    }
  });

  // =====================================================================================================
  console.log('== a link from an e-mail or the bell: in Everyday the task opens there ==');
  await part('links', async () => {
    // the button of "a task is yours" (server: helpers.js notifyTargetPath) → base/MapLink.jsx → Everyday
    await desk.goto(`${BASE}/map/${P1.id}?node=T4&open=1`, { waitUntil: 'networkidle2' });
    expect(await atPath(desk, new RegExp(`^/base/p/${P1.id}$`)) && await shown(desk, '[data-testid="zb-proj-title"]'),
      `a person in Everyday gets the project in Everyday (${pathOf(desk)})`);
    expect(await shown(desk, '[data-testid="zb-detail"]', 8000)
      && (await desk.$eval('[data-testid="zb-detail-title"]', (el) => el.value || el.innerText).catch(() => '')) === 'Převézt regály',
      'the task of the link opens in its details');
    expect(await desk.waitForFunction(() => location.search === '', { timeout: 5000 }).then(() => true, () => false),
      'the parameters leave the address (a reload does not open it again)');
    // the same link for an account outside Everyday: the map, exactly as before
    const p = await open(petr, 'petr-link', DESKTOP);
    await p.goto(`${BASE}/map/${P3.id}?node=W1&open=1`, { waitUntil: 'networkidle2' });
    expect(await atPath(p, new RegExp(`^/map/${P3.id}$`)) && await shown(p, '.react-flow'), `an account without a level gets the map (${pathOf(p)})`);
    await p.browserContext().close();
    // a project Everyday does not list (archived): the full app, as a visit with the bar back
    const P4 = await project(jana, 'Starý sklad', [goal('Z0', 'Starý sklad', 'Vyklizeno', '🗄️'), step('Z1', 'Odevzdat klíče', 0, 200, { owner: jana.email })], [link('Z0', 'Z1')]);
    const arch = P4 ? await api('PATCH', `/api/collections/goalmaps/records/${P4.id}`, { token: jana.token, body: { archived: true } }) : { status: 0 };
    expect(arch.status === 200, `(seed) an archived project (${arch.status})`);
    await desk.goto(`${BASE}/map/${P4.id}?node=Z1`, { waitUntil: 'networkidle2' });
    expect(await atPath(desk, new RegExp(`^/map/${P4.id}$`)) && await shown(desk, '[data-testid="base-navsteva"]'),
      `an archived project opens in the full app with the bar back to Everyday (${pathOf(desk)})`);
    await desk.click('[data-testid="base-navsteva-zpet"]');
    expect(await atPath(desk, /^\/base(\/|$)/), `the bar returns to Everyday (${pathOf(desk)})`);
    // the morning summary e-mail linked /my-day until 16 Dec 2026 ("page not found"); the server sends it home now
    const rd = await fetch(`${BASE}/my-day`, { redirect: 'manual' }).catch(() => null);
    expect(!!rd && rd.status === 302 && rd.headers.get('location') === '/', `the server answers /my-day with a way home (${rd && rd.status} → ${rd && rd.headers.get('location')})`);
    await desk.goto(`${BASE}/my-day`, { waitUntil: 'networkidle2' });
    expect(await atPath(desk, /^\/base(\/|$)/) && await shown(desk, '[data-testid="zb-side"]'), `the old /my-day of the summary e-mail leads home (${pathOf(desk)})`);
  });

  // =====================================================================================================
  console.log('== the calendar: the week ahead and a new event ==');
  await part('calendar', async () => {
    await ensure(desk, `/base/p/${P1.id}`, '[data-testid="zb-nav-cal"]');
    await desk.click('[data-testid="zb-nav-cal"]');
    expect(await atPath(desk, /^\/base\/kalendar$/) && await shown(desk, '[data-testid="zb-cal"]'), `the calendar opens (${pathOf(desk)})`);
    const week = await desk.evaluate(() => [...document.querySelectorAll('.zb-week .zb-wday')].map((d) => ({ today: d.getAttribute('data-today') === '1', shown: !!d.offsetParent })));
    expect(week.length === 7 && week.every((d) => d.shown) && week[0].today && week.filter((d) => d.today).length === 1,
      `seven days side by side, starting today (${week.length} days, ${week.filter((d) => d.shown).length} shown)`);
    const sub = oneLine(await desk.evaluate(() => { const c = document.querySelector('[data-testid="zb-cal"]'); const h = c && c.parentElement.querySelector('.zb-head-sub'); return h ? h.innerText : ''; }));
    expect(sub.startsWith(CS.cal.sub.split('·')[0].trim()), `the header names the week (${sub})`);
    const todayCard = await desk.waitForFunction(() => { const d = document.querySelector('.zb-week .zb-wday[data-today="1"]'); return d && d.innerText.includes('Zubař') ? d.innerText : ''; }, { timeout: 8000 })
      .then((h) => h.jsonValue(), () => '');
    expect(todayCard.includes('16:30'), `today's event is in today's column (${oneLine(todayCard)})`);

    await desk.click('[data-testid="zb-new-event"]');
    expect(await shown(desk, '[data-testid="zb-ev"]', 5000), 'a new event opens a window');
    await desk.type('[data-testid="zb-ev-title"]', 'Porada s dodavatelem');
    const dayPicked = await clickText(desk, '[data-testid="zb-ev"] .zb-seg button', CS.rel.tomorrow);
    // a time field takes its value the way React reads it (typing into <input type=time> depends on the locale of Chrome)
    await desk.evaluate(() => {
      const el = document.querySelector('[data-testid="zb-ev"] input[type="time"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '10:00');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await desk.click('[data-testid="zb-ev-save"]');
    expect(dayPicked && await gone(desk, '[data-testid="zb-ev"]'), 'the window closes after saving');
    const evs = await until(async () => {
      const l = ((await api('GET', `/api/kb/events?from=${TODAY}&to=${day(6)}`, { token: jana.token, headers: DAY })).json || {}).events || [];
      return l.find((e) => e.title === 'Porada s dodavatelem') || null;
    });
    expect(!!evs && evs.day === TOMORROW && evs.time === '10:00', `the event is stored for tomorrow at 10:00 (${evs ? `${evs.day} ${evs.time}` : 'none'})`);
    const tomorrowCard = await desk.waitForFunction(() => { const d = document.querySelectorAll('.zb-week .zb-wday')[1]; return d && d.innerText.includes('Porada s dodavatelem') ? d.innerText : ''; }, { timeout: 8000 })
      .then((h) => h.jsonValue(), () => '');
    expect(tomorrowCard.includes('10:00'), `it shows up in tomorrow's column (${oneLine(tomorrowCard)})`);

    // arrows (Richard 17 Dec 2026): a week back, "Today" back to the week from today, a week forth
    const weekWord = CS.cal.sub.split('·')[0].trim();
    const rangeNow = oneLine(await textIn(desk, '[data-testid="zb-week-range"]'));
    const todayOn = await desk.$eval('[data-testid="zb-week-today"]', (b) => b.getAttribute('aria-pressed')).catch(() => '');
    expect(todayOn === 'true' && rangeNow.startsWith(weekWord), `arrows sit above the week, "${CS.cal.thisWeek}" pressed (${todayOn}; ${rangeNow})`);
    await desk.click('[data-testid="zb-week-prev"]');
    const back = await desk.waitForFunction((was, task) => {
      const r = ((document.querySelector('[data-testid="zb-week-range"]') || {}).innerText || '').trim();
      const cards = document.querySelectorAll('.zb-week .zb-wday');
      return r && r !== was && cards.length === 7 && cards[6].innerText.includes(task)
        ? { range: r, todays: document.querySelectorAll('.zb-week .zb-wday[data-today="1"]').length, pressed: document.querySelector('[data-testid="zb-week-today"]').getAttribute('aria-pressed') } : null;
    }, { timeout: 8000 }, rangeNow, 'Zabalit křehké zboží').then((h) => h.jsonValue(), () => null);
    expect(!!back && back.todays === 0 && back.pressed === 'false' && !back.range.startsWith(weekWord),
      `a week back: yesterday's overdue task sits on its deadline, the header shows the dates only (${JSON.stringify(back)})`);
    await desk.click('[data-testid="zb-week-today"]');
    const again = await desk.waitForFunction((was) => {
      const r = ((document.querySelector('[data-testid="zb-week-range"]') || {}).innerText || '').trim();
      const first = document.querySelector('.zb-week .zb-wday');
      return r === was && first && first.getAttribute('data-today') === '1';
    }, { timeout: 5000 }, rangeNow).then(() => true, () => false);
    expect(again, `"${CS.cal.thisWeek}" brings back the week from today`);
    await desk.click('[data-testid="zb-week-next"]');
    const fwd = await desk.waitForFunction((was) => {
      const r = ((document.querySelector('[data-testid="zb-week-range"]') || {}).innerText || '').trim();
      return r && r !== was ? r : '';
    }, { timeout: 5000 }, rangeNow).then((h) => h.jsonValue(), () => '');
    // a new event from that week starts on its first day; the date field takes any day
    await desk.click('[data-testid="zb-new-event"]');
    expect(await shown(desk, '[data-testid="zb-ev"]', 5000), 'a new event from the next week opens the window');
    const form = await desk.evaluate(() => ({ date: (document.querySelector('[data-testid="zb-ev-date"]') || {}).value || '',
      quick: [...document.querySelectorAll('[data-testid^="zb-ev-day-"]')].filter((b) => b.getAttribute('aria-pressed') === 'true').length,
      labels: [...document.querySelectorAll('[data-testid^="zb-ev-day-"]')].map((b) => b.innerText.trim()) }));
    expect(!!fwd && form.date === day(7) && form.quick === 0, `the form starts on the shown week's first day (${fwd}; ${JSON.stringify(form)}, wanted ${day(7)})`);
    // the quick days read "so 19." — Czech dates bring their own dot, a second one made "so 19.." (seen 17 Dec 2026)
    expect(form.labels.length === 7 && form.labels.slice(2).every((l) => /^\S+ \d{1,2}\.$/.test(l)), `the quick days read like "so 19." (${form.labels.join(' | ')})`);
    await desk.type('[data-testid="zb-ev-title"]', 'Montáž kuchyně');
    await desk.evaluate((v) => {
      const el = document.querySelector('[data-testid="zb-ev-date"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, day(10));
    await desk.click('[data-testid="zb-ev-save"]');
    expect(await gone(desk, '[data-testid="zb-ev"]'), 'the window closes after saving a day beyond the week');
    const ev10 = await until(async () => {
      const l = ((await api('GET', `/api/kb/events?from=${day(7)}&to=${day(13)}`, { token: jana.token, headers: DAY })).json || {}).events || [];
      return l.find((e) => e.title === 'Montáž kuchyně') || null;
    });
    expect(!!ev10 && ev10.day === day(10), `the date field stores any day (${ev10 ? ev10.day : 'none'}, wanted ${day(10)})`);
    const card10 = await desk.waitForFunction(() => { const d = document.querySelectorAll('.zb-week .zb-wday')[3]; return d && d.innerText.includes('Montáž kuchyně') ? d.innerText : ''; }, { timeout: 8000 })
      .then((h) => h.jsonValue(), () => '');
    expect(!!card10, `it shows up on its day of the next week (${oneLine(card10) || oneLine(await textIn(desk, '.zb-week'))})`);
    await desk.click('[data-testid="zb-week-today"]');
  });

  // =====================================================================================================
  console.log('== a project I only read: no adding tasks, messages and my own tasks yes ==');
  await part('read-only project', async () => {
    await ensure(desk, '/base/kalendar', `[data-testid="zb-proj"][data-id="${P3.id}"]`);
    await desk.click(`[data-testid="zb-proj"][data-id="${P3.id}"]`);
    expect(await atPath(desk, new RegExp(`^/base/p/${P3.id}$`)) && await shown(desk, '[data-testid="zb-ro-note"]'), 'the read-only project opens with a note');
    const ro = await desk.evaluate(() => {
      const q = (s) => document.querySelector(s);
      return {
        note: (q('[data-testid="zb-ro-note"]') || {}).innerText || '',
        task: { disabled: q('[data-testid="zb-mode-task"]') && q('[data-testid="zb-mode-task"]').getAttribute('aria-disabled'), title: q('[data-testid="zb-mode-task"]') && q('[data-testid="zb-mode-task"]').getAttribute('title') },
        msg: q('[data-testid="zb-mode-msg"]') && q('[data-testid="zb-mode-msg"]').getAttribute('aria-pressed'),
        addHere: !!q('[data-testid="zb-add-here"]'),
        rows: [...document.querySelectorAll('[data-testid="zb-row"]')].map((r) => ({ title: r.getAttribute('data-title'),
          denied: r.querySelector('[data-testid="zb-check"]').getAttribute('aria-disabled') === 'true', plan: !!r.querySelector('[data-testid="zb-row-plan"]') })),
        pill: (q('[data-testid="zb-unread-pill"]') || {}).innerText || '',
      };
    });
    expect(ro.note.includes(CS.proj.readOnly) && ro.note.includes(tr(CS.proj.changedBy, { names: 'Petr Svoboda' })), `the note says I read it and who changes it (${oneLine(ro.note)})`);
    expect(ro.task.disabled === 'true' && ro.task.title === CS.comp.taskDenied && ro.msg === 'true',
      `Task in the field is greyed with the reason, the field starts on Message (task ${ro.task.disabled}, message ${ro.msg})`);
    expect(!ro.addHere && ro.rows.every((r) => !r.plan), 'no "add a task here" and no planning in the rows');
    const w1 = ro.rows.find((r) => r.title === 'Texty na úvodní stránku') || {};
    const w2 = ro.rows.find((r) => r.title === 'Fotky z nové haly') || {};
    expect(w1.denied === true && w2.denied === false, `somebody else's task cannot be ticked off, my own can (Petr's ${w1.denied}, mine ${w2.denied})`);
    // the approved mock-up counts the unread entries of Activity (messages), not every notification: "shared with
    // you" is not a message and Activity has nothing of it to show
    expect(p3Msgs === 1 && ro.pill.includes(plural(CS.proj, 'unread', p3Msgs)) && !ro.pill.includes(plural(CS.proj, 'unread', p3Unread)),
      `the unread messages are pointed out on opening, the other news are not counted as messages (${oneLine(ro.pill)}, messages ${p3Msgs} of ${p3Unread})`);

    await desk.click('[data-testid="zb-mode-task"]');
    expect(await bodyHas(desk, CS.comp.taskDenied) && (await attrOf(desk, '[data-testid="zb-mode-msg"]', 'aria-pressed')) === 'true',
      'pressing Task says why, the field stays on Message');
    const refused = await api('POST', '/api/kb/node-add', { token: jana.token, body: { mapId: P3.id, parentId: 'auto', title: 'Nesmí vzniknout' } });
    expect(refused.status === 403, `the server refuses a task from a reader as well (${refused.status} ${refused.json && refused.json.code})`);
    const unchanged = ((await getMap(petr, P3.id)).nodes || []).length;
    expect(unchanged === 3, `the project still has its 3 steps (${unchanged})`);

    await desk.click(`${row('Texty na úvodní stránku')} [data-testid="zb-check"]`);
    expect(await bodyHas(desk, COMMON.permissions.othersRead), 'pressing somebody else\'s task says why it cannot');
    expect(((await nodeData(petr, P3.id, 'W1')) || {}).status === 'todo', 'and nothing is written');
    await desk.click(`${row('Fotky z nové haly')} [data-testid="zb-check"]`);
    expect(!!(await until(async () => ((await nodeData(petr, P3.id, 'W2')) || {}).status === 'done')), 'my own task in a project I read can be ticked off');

    await desk.type('[data-testid="zb-input"]', 'Fotky pošlu v pátek.');
    await desk.keyboard.press('Enter');
    const inFeed = await desk.waitForFunction((s) => [...document.querySelectorAll('[data-testid="zb-feed-msg"]')].some((m) => m.innerText.includes(s)), { timeout: 8000 },
      'Fotky pošlu v pátek.').then(() => true, () => false);
    const stored = await until(async () => (await listOf(petr, 'comments', `goalmap = "${P3.id}"`)).find((x) => x.text === 'Fotky pošlu v pátek.') || null);
    expect(inFeed && !!stored, 'a reader can write a message to the project (the owner sees it)');
    const read = await until(async () => (await listOf(jana, 'notifications', `read = false && map = "${P3.id}"`)).length === 0);
    expect(!!read && await gone(desk, `[data-testid="zb-proj"][data-id="${P3.id}"] .zb-badge`, 5000), 'opening the project read its notification (the number on the left is gone)');
  });

  // =====================================================================================================
  console.log('== a project opened cold from an e-mail: its new message pointed out and read (checkup 24 Dec 2026) ==');
  await part('cold link', async () => {
    const cm = await api('POST', '/api/collections/comments/records', { token: petr.token, body: { goalmap: P3.id, node_id: 'W2', text: 'A ještě fotku vrat.' } });
    const waiting = await until(async () => (await listOf(jana, 'notifications', `read = false && map = "${P3.id}"`)).length === 1);
    expect(cm.status === 200 && !!waiting, `(seed) Petr's new comment is Jana's one unread notification of P3 (${cm.status})`);
    // the link of the e-mail loads the app afresh: the project renders before its unread notifications are loaded
    await desk.goto(`${BASE}/map/${P3.id}?node=W2&open=1`, { waitUntil: 'networkidle2' });
    const atP3 = await atPath(desk, new RegExp(`^/base/p/${P3.id}$`));
    const pill = await desk.waitForFunction(() => { const x = document.querySelector('[data-testid="zb-unread-pill"]'); return x ? x.innerText : ''; }, { timeout: 8000 })
      .then((h) => h.jsonValue(), () => '');
    expect(atP3 && pill.includes(plural(CS.proj, 'unread', 1)), `opened from the link, the project points out its new message (${pathOf(desk)}; ${oneLine(pill) || 'no pill'})`);
    const read = await until(async () => (await listOf(jana, 'notifications', `read = false && map = "${P3.id}"`)).length === 0, 8000);
    expect(!!read && await gone(desk, `[data-testid="zb-proj"][data-id="${P3.id}"] .zb-badge`, 5000), 'and the opening reads it: the number on the left goes, the bell too');
  });

  // =====================================================================================================
  console.log('== a project I collaborate on: my own tasks added, my own work planned (Richard 17 Dec 2026) ==');
  await part('collaborator', async () => {
    const P5 = await project(petr, 'Sklad Brno', [
      goal('S0', 'Sklad Brno', 'Sklad v Brně do jara', '📦'),
      step('S1', 'Najít nájemce', -150, 200, { owner: petr.email, deadline: day(8) }),
      step('S2', 'Spočítat regály', 150, 200, { owner: jana.email }),
    ], [link('S0', 'S1'), link('S0', 'S2')]);
    const dlOf = async (who) => (((await api('GET', `/api/kb/base-deadlines?from=${day(7)}&to=${day(13)}`, { token: who.token, headers: DAY })).json || {}).deadlines || [])
      .map((d) => `${d.project}/${d.id}`);
    const notYet = P5 ? await dlOf(jana) : [];
    const sh = P5 && await api('POST', '/api/kb/share', { token: petr.token, body: { action: 'share', mapId: P5.id, email: jana.email, permission: 'work', quiet: true } });
    expect(!!P5 && sh.status === 200, `Petr shares a project with Jana as a collaborator (${sh && sh.status})`);
    const nowSeen = await dlOf(jana);
    expect(!notYet.includes('Sklad Brno/S1') && nowSeen.includes('Sklad Brno/S1'),
      `the calendar's deadlines follow sharing: Petr's task of the next week shows for Jana only once shared (${notYet.join(', ') || '–'} → ${nowSeen.join(', ') || '–'})`);
    await desk.goto(`${BASE}/base/p/${P5.id}`, { waitUntil: 'networkidle2' });
    expect(await shown(desk, '[data-testid="zb-ro-note"]', 15000), 'the project opens with the note');
    const st = await desk.evaluate(() => {
      const q = (s) => document.querySelector(s);
      return {
        note: (q('[data-testid="zb-ro-note"]') || {}).innerText || '',
        task: { disabled: q('[data-testid="zb-mode-task"]') && q('[data-testid="zb-mode-task"]').getAttribute('aria-disabled'), pressed: q('[data-testid="zb-mode-task"]') && q('[data-testid="zb-mode-task"]').getAttribute('aria-pressed') },
        hint: (q('[data-testid="zb-hint"]') || {}).innerText || '',
        plan: Object.fromEntries([...document.querySelectorAll('[data-testid="zb-row"]')].map((r) => [r.getAttribute('data-title'), !!r.querySelector('[data-testid="zb-row-plan"]')])),
        assign: [...document.querySelectorAll('[data-testid="zb-row-assign"]')].length,
      };
    });
    expect(st.note.includes(CS.proj.workNote) && st.note.includes(tr(CS.proj.changedBy, { names: 'Petr Svoboda' })), `the note says what a collaborator does and who edits (${oneLine(st.note)})`);
    expect(st.task.disabled !== 'true' && st.task.pressed === 'true', `Task in the field is live and chosen (${JSON.stringify(st.task)})`);
    expect(st.hint === CS.comp.hintTaskWork, `the hint says the task is mine and without a due date, not "until you assign it" (${st.hint})`);
    expect(st.plan['Spočítat regály'] === true && st.plan['Najít nájemce'] === false, `my own task can be planned, Petr's cannot (${JSON.stringify(st.plan)})`);
    expect(st.assign === 0, `no row offers to hand a task to somebody — a collaborator does not assign (${st.assign} buttons)`);

    // a typo: the notice offers Undo — she added the task and it is hers, so she may take it back (Richard 23 Dec 2026)
    await desk.type('[data-testid="zb-input"]', 'Objednat štítkyy');
    await desk.keyboard.press('Enter');
    const typo = await until(() => added(petr, P5.id, 'Objednat štítkyy'));
    const n4 = await noticeText(desk);
    expect(!!typo && n4.includes(tr(CS.toast.added, { where: 'Sklad Brno' })) && !!(await desk.$('[data-testid="undo-action"]')),
      `the notice says where it went and offers Undo — she may remove a task she added (${oneLine(n4)})`);
    await desk.click('[data-testid="undo-action"]');
    expect(!!(await until(async () => !(await added(petr, P5.id, 'Objednat štítkyy')))) && await gone(desk, row('Objednat štítkyy'), 8000), 'Undo takes it out again (server and list)');

    await desk.type('[data-testid="zb-input"]', 'Objednat štítky');
    await desk.keyboard.press('Enter');
    const a5 = await until(() => added(petr, P5.id, 'Objednat štítky'));
    expect(!!a5 && a5.parent === 'S0' && a5.node.data.owner === jana.email && !a5.node.data.deadline && a5.node.data.addedBy === jana.email,
      `stored under the goal, on me, without a due date, added by me (parent ${a5 && a5.parent}, owner ${a5 && a5.node.data.owner}, added by ${a5 && a5.node.data.addedBy})`);
    expect(await shown(desk, row('Objednat štítky'), 8000), 'it appears in the list');

    const r2 = await desk.$(row('Spočítat regály'));
    await r2.hover();
    await (await r2.$('[data-testid="zb-row-plan"]')).click();
    expect(await shown(desk, '[data-testid="zb-plan-menu"]', 5000), 'the row of my task opens "when I want to do it"');
    await clickText(desk, '[data-testid="zb-plan-menu"] [role="menuitem"]', CS.qa.tomorrow);
    const pl = await until(async () => { const d = await nodeData(petr, P5.id, 'S2'); return d && d.plannedOn === TOMORROW ? d : null; });
    expect(!!pl, `"${CS.qa.tomorrow}" stores the plan of my own task (${pl ? pl.plannedOn : ((await nodeData(petr, P5.id, 'S2')) || {}).plannedOn})`);

    // her own added task: the name is a field and Delete is offered; a task Petr added (though hers) has neither
    const detailOf = () => desk.evaluate(() => {
      const ti = document.querySelector('[data-testid="zb-detail-title"]');
      return { tag: ti ? ti.tagName : '', title: ti ? (ti.value || ti.innerText) : '', del: !!document.querySelector('[data-testid="zb-detail-delete"]'),
        why: (document.querySelector('[data-testid="zb-detail-deny"]') || {}).innerText || '' };
    });
    const openDetail = async (title) => {
      await desk.click(`${row(title)} [data-testid="zb-row-open"]`);
      return until(async () => { const d = await detailOf(); return d.title === title ? d : null; }, 8000);
    };
    const d1 = await openDetail('Objednat štítky');
    expect(!!d1 && d1.tag === 'INPUT' && d1.del && d1.why.includes(COMMON.permissions.ownAdded),
      `her own added task: the name is a field, Delete is offered and the line says what she can do (${JSON.stringify(d1)})`);
    await desk.focus('[data-testid="zb-detail-title"]');
    await desk.$eval('[data-testid="zb-detail-title"]', (el) => el.select());
    await desk.keyboard.type('Objednat štítky na regály');
    await desk.keyboard.press('Enter');
    const rn = a5 && await until(async () => { const d = await nodeData(petr, P5.id, a5.node.id); return d && d.title === 'Objednat štítky na regály' ? d : null; });
    expect(!!rn && await shown(desk, row('Objednat štítky na regály'), 8000), 'she renames it: stored and shown in the list');
    // Delete with "Undo" (Richard 24 Dec 2026): the task leaves the list at once and the server deletes it only when the
    // notice is gone — it runs out, the next notice replaces it, the page is left; "Undo" brings it back before anything
    // was sent (base/pendingRemoval.js)
    const kept = a5 && a5.node.id;
    await desk.click('[data-testid="zb-detail-delete"]');
    const n5 = await noticeText(desk);
    expect(await gone(desk, row('Objednat štítky na regály'), 3000) && await gone(desk, '[data-testid="zb-detail"]', 5000)
      && n5.includes(CS.det.deleted) && !!(await desk.$('[data-testid="undo-action"]')),
      `Delete: the task leaves the list at once, the details close and the notice offers Undo (${oneLine(n5)})`);
    expect(!!kept && !!(await nodeData(petr, P5.id, kept)), 'nothing is sent while the notice is on: the server still has the task');
    await desk.click('[data-testid="undo-action"]');
    expect(await shown(desk, row('Objednat štítky na regály'), 5000) && !!(await nodeData(petr, P5.id, kept)),
      'Undo: the task is back in the list and the server never touched it');
    await H.sleep(7600);
    expect(!!(await nodeData(petr, P5.id, kept)) && await shown(desk, row('Objednat štítky na regály'), 1000), '… and nothing is sent after the 7 s either');
    await openDetail('Objednat štítky na regály');
    const t0 = Date.now();
    await desk.click('[data-testid="zb-detail-delete"]');
    const del = kept && await until(async () => !(await nodeData(petr, P5.id, kept)), 15000);
    const took = Date.now() - t0;
    expect(!!del && took >= 6500 && await gone(desk, row('Objednat štítky na regály'), 1000),
      `deleted again and left alone: the server deletes it when the notice runs out (after ${(took / 1000).toFixed(1)} s), the list stays without it`);

    // the next notice replaces the Undo → the delete goes at once
    await desk.type('[data-testid="zb-input"]', 'Smazat hned');
    await desk.keyboard.press('Enter');
    const hned = await until(() => added(petr, P5.id, 'Smazat hned'));
    await shown(desk, row('Smazat hned'), 8000);
    await openDetail('Smazat hned');
    await desk.click('[data-testid="zb-detail-delete"]');
    const t1 = Date.now();
    await desk.type('[data-testid="zb-input"]', 'Další úkol');
    await desk.keyboard.press('Enter');
    const gone1 = hned && await until(async () => !(await nodeData(petr, P5.id, hned.node.id)), 6000);
    const took1 = Date.now() - t1;
    expect(!!gone1 && took1 < 6000, `the next notice (a new task) replaces the Undo: the delete goes at once (${took1} ms)`);

    // leaving the page sends it too (keepalive — the browser finishes it)
    const dalsi = await until(() => added(petr, P5.id, 'Další úkol'));
    await shown(desk, row('Další úkol'), 8000);
    await openDetail('Další úkol');
    await desk.click('[data-testid="zb-detail-delete"]');
    await gone(desk, row('Další úkol'), 3000);
    await desk.reload({ waitUntil: 'domcontentloaded' });
    const gone2 = dalsi && await until(async () => !(await nodeData(petr, P5.id, dalsi.node.id)), 6000);
    expect(!!gone2, 'leaving the page (reload) within the 7 s sends the delete');

    // a delete the server refuses brings the task back with the reason: Petr hands it over within those 7 s
    await shown(desk, '[data-testid="zb-input"]', 15000);
    await desk.type('[data-testid="zb-input"]', 'Předá to Petr');
    await desk.keyboard.press('Enter');
    const pp = await until(() => added(petr, P5.id, 'Předá to Petr'));
    await shown(desk, row('Předá to Petr'), 8000);
    await openDetail('Předá to Petr');
    const errBefore = errors.length;
    await desk.click('[data-testid="zb-detail-delete"]');
    const ho = pp && await api('POST', '/api/kb/node-update', { token: petr.token, body: { mapId: P5.id, nodeId: pp.node.id, data: { owner: petr.email } } });
    const back = await gone(desk, row('Předá to Petr'), 3000) && await shown(desk, row('Předá to Petr'), 12000);
    expect(!!ho && ho.status === 200 && back && await bodyHas(desk, CS.det.deleteFailed) && await bodyHas(desk, 'smíte smazat jen úkol')
      && !!(pp && await nodeData(petr, P5.id, pp.node.id)),
      'refused by the server (Petr handed it over meanwhile): the task comes back in the list, the notice says why');
    // that refusal is the point here: the browser logs its 403 as a console error, which the last check must not count
    for (let i = errors.length - 1; i >= errBefore; i--) if (/status of 403/.test(errors[i])) errors.splice(i, 1);

    // (checkup 25 Dec 2026) a task gone meanwhile — Petr deleted it within those 7 s: the late delete gets 404, which is
    // what it wanted, so neither a failure nor the task coming back
    await desk.waitForFunction((x) => !document.body.innerText.includes(x), { timeout: 20000 }, CS.det.deleteFailed).catch(() => null);
    await desk.type('[data-testid="zb-input"]', 'Smaže i Petr');
    await desk.keyboard.press('Enter');
    const sp = await until(() => added(petr, P5.id, 'Smaže i Petr'));
    await shown(desk, row('Smaže i Petr'), 8000);
    await openDetail('Smaže i Petr');
    const err404 = errors.length;
    await desk.click('[data-testid="zb-detail-delete"]');
    const pd = sp && await api('POST', '/api/kb/node-update', { token: petr.token, body: { mapId: P5.id, nodeId: sp.node.id, remove: true } });
    await H.sleep(8000);
    const fail404 = await desk.evaluate((x) => document.body.innerText.includes(x), CS.det.deleteFailed);
    expect(!!pd && pd.status === 200 && !fail404 && !(await desk.$(row('Smaže i Petr'))),
      `Petr deleted it within the 7 s: no "${CS.det.deleteFailed}" and the task does not come back (Petr ${pd && pd.status}, failure shown: ${fail404})`);
    for (let i = errors.length - 1; i >= err404; i--) if (/status of 404/.test(errors[i])) errors.splice(i, 1);

    // a late refresh must not put the project shown before on this one's screen: delete in P5, open P1 and add a task
    // there within the 7 s — the new notice sends the delete, and its refresh read P5 into P1's list
    await desk.type('[data-testid="zb-input"]', 'Smazat a jinam');
    await desk.keyboard.press('Enter');
    await until(() => added(petr, P5.id, 'Smazat a jinam'));
    await shown(desk, row('Smazat a jinam'), 8000);
    await openDetail('Smazat a jinam');
    await desk.click('[data-testid="zb-detail-delete"]');
    await gone(desk, row('Smazat a jinam'), 3000);
    await desk.click(`[data-testid="zb-proj"][data-id="${P1.id}"]`);
    await shown(desk, row('Vyklidit regály'), 10000);
    await desk.type('[data-testid="zb-input"]', 'Úkol v jiném projektu');
    await desk.keyboard.press('Enter');
    const foreign = await desk.waitForFunction(() => [...document.querySelectorAll('[data-testid="zb-row"]')]
      .some((r) => ['Spočítat regály', 'Najít nájemce'].includes(r.getAttribute('data-title'))), { timeout: 3500, polling: 50 }).then(() => true, () => false);
    const p1Added = await until(() => added(jana, P1.id, 'Úkol v jiném projektu'));
    expect(!foreign && !!p1Added && await shown(desk, row('Vyklidit regály'), 1000),
      `deleted in "Sklad Brno", then a task added in "Stěhování skladu": its list never shows the other project's tasks (foreign rows seen: ${foreign})`);
    if (p1Added) await api('POST', '/api/kb/node-update', { token: jana.token, body: { mapId: P1.id, nodeId: p1Added.node.id, remove: true } });

    // leaving Everyday sends a waiting delete at once and closes its notice — "Show in map": the map reads the server,
    // where the task stood for the rest of the 7 s, and an edit of it met the delete as a conflict
    await desk.goto(`${BASE}/base/p/${P5.id}`, { waitUntil: 'networkidle2' });
    await shown(desk, '[data-testid="zb-input"]', 15000);
    await desk.type('[data-testid="zb-input"]', 'Smazat a do mapy');
    await desk.keyboard.press('Enter');
    const sm = await until(() => added(petr, P5.id, 'Smazat a do mapy'));
    await shown(desk, row('Smazat a do mapy'), 8000);
    await openDetail('Smazat a do mapy');
    await desk.click('[data-testid="zb-detail-delete"]');
    await gone(desk, row('Smazat a do mapy'), 3000);
    await openDetail('Spočítat regály');
    await desk.click('[data-testid="zb-detail-map"]');
    await shown(desk, '[data-testid="zb-map-go"]', 5000);
    const tLeave = Date.now();
    await desk.click('[data-testid="zb-map-go"]');
    const inMap = await atPath(desk, /^\/map\//, 10000);
    const leftDel = sm && await until(async () => !(await nodeData(petr, P5.id, sm.node.id)), 8000);
    const tookLeave = Date.now() - tLeave;
    const undoLeft = !!(await desk.$('[data-testid="undo-action"]'));
    expect(inMap && !!leftDel && tookLeave < 3000 && !undoLeft,
      `leaving Everyday for the map sends the waiting delete at once (${tookLeave} ms) and its notice closes (Undo still there: ${undoLeft})`);
    await desk.goto(`${BASE}/base/p/${P5.id}`, { waitUntil: 'networkidle2' });
    await shown(desk, '[data-testid="zb-input"]', 15000);

    // signing out within the 7 s: the sign-in is cleared before the page goes, and the delete sent on the way out left
    // without it (401) — the task came back after the next sign-in. It goes as the account that deleted it now.
    const lo = await open(jana, 'jana-signout', DESKTOP);
    await lo.goto(`${BASE}/base/p/${P5.id}`, { waitUntil: 'networkidle2' });
    await shown(lo, '[data-testid="zb-input"]', 15000);
    await lo.type('[data-testid="zb-input"]', 'Smazat a odhlásit');
    await lo.keyboard.press('Enter');
    const so = await until(() => added(petr, P5.id, 'Smazat a odhlásit'));
    await shown(lo, row('Smazat a odhlásit'), 8000);
    await lo.click(`${row('Smazat a odhlásit')} [data-testid="zb-row-open"]`);
    await shown(lo, '[data-testid="zb-detail-delete"]', 8000);
    await lo.click('[data-testid="zb-detail-delete"]');
    await gone(lo, row('Smazat a odhlásit'), 3000);
    const errOut = errors.length;
    await lo.click('[data-testid="zb-me"]');
    await shown(lo, '[data-testid="zb-logout"]', 5000);
    await lo.click('[data-testid="zb-logout"]');
    // (the test's context writes the sign-in into every new page, so where the page lands after it is not the point)
    const outDel = so && await until(async () => !(await nodeData(petr, P5.id, so.node.id)), 6000);
    expect(!!outDel, `signing out within the 7 s still deletes the task (deleted: ${!!outDel})`);
    // requests of the page still running while it signs out may be refused as not signed in — not this check's subject
    for (let i = errors.length - 1; i >= errOut; i--) if (/^\[jana-signout\].*status of 401/.test(errors[i])) errors.splice(i, 1);
    await lo.browserContext().close();

    const d2 = await openDetail('Spočítat regály');
    expect(!!d2 && d2.tag === 'H2' && !d2.del && d2.why.includes(COMMON.permissions.ownWork),
      `a task Petr added, though hers: the name is plain text, no Delete, the line says what she can do (${JSON.stringify(d2)})`);
    await desk.keyboard.press('Escape');

    // what the screen does not offer, the server refuses too
    const bad1 = await api('POST', '/api/kb/node-add', { token: jana.token, body: { mapId: P5.id, parentId: 'auto', title: 'Na Petra', data: { owner: petr.email } } });
    const bad2 = await api('POST', '/api/kb/node-update', { token: jana.token, body: { mapId: P5.id, nodeId: 'S1', data: { plannedOn: TOMORROW } } });
    const bad3 = await api('POST', '/api/kb/node-update', { token: jana.token, body: { mapId: P5.id, nodeId: 'S2', remove: true } });
    const bad4 = await api('POST', '/api/kb/node-update', { token: jana.token, body: { mapId: P5.id, nodeId: 'S2', data: { title: 'Přejmenováno' } } });
    expect(bad1.status === 403 && bad2.status === 403 && bad3.status === 403 && bad4.status === 403,
      `the server refuses a task for Petr, planning Petr's task, and removing or renaming a task Petr added, though hers (${bad1.status} ${bad2.status} ${bad3.status} ${bad4.status})`);
    // and a task under Petr's own one (it would become a group and its due date leave his My day — Richard 24 Dec 2026)
    const bad5 = await api('POST', '/api/kb/node-add', { token: jana.token, body: { mapId: P5.id, parentId: 'S1', title: 'Pod Petrův úkol' } });
    expect(bad5.status === 403 && (bad5.json || {}).code === 'work_parent' && !(await added(petr, P5.id, 'Pod Petrův úkol')),
      `the server refuses a task under Petr's own task, and nothing is stored (${bad5.status} ${(bad5.json || {}).code})`);
  });

  // =====================================================================================================
  console.log('== projects off the beaten path: a new one, a colour, a note under a task, loops, a colleague\'s tick (checkup 24 Dec 2026) ==');
  await part('odd projects', async () => {
    const eva = await account('eva@base.e2e', 'Eva Malá', 'base');
    // a new project with its goal alone: "no tasks yet", not "0 open tasks" (the goal counted as a task)
    const Q1 = await project(eva, 'Prázdný projekt', [goal('Q10', 'Prázdný projekt', 'Zatím nic', '')], []);
    // a stored colour that is no colour: `background` took url(…), a request from everybody who sees the project
    const Q2 = await project(eva, 'Barevný projekt', [goal('Q20', 'Barevný projekt', 'Barva', ''), step('Q21', 'Úkol v barvě', 0, 200, { owner: eva.email })], [link('Q20', 'Q21')]);
    // the colour field holds 16 characters (goalmaps.color, max 16) and no pattern — a protocol-relative url(…) fits
    // (.invalid never resolves, RFC 2606)
    const col = Q2 ? await api('PATCH', `/api/collections/goalmaps/records/${Q2.id}`, { token: eva.token, body: { color: 'url(//a.invalid)' } }) : { status: 0 };
    // in progress → back to do: the left line said "started"
    const st = [];
    for (const status of ['in_progress', 'todo']) st.push((await api('POST', '/api/kb/node-status', { token: eva.token, body: { mapId: Q2 && Q2.id, nodeId: 'Q21', status } })).status);
    // a task with a note under it is a task — the note's line made it a group (out of the numbers and the calendar)
    const Q3 = await project(eva, 'Projekt s poznámkou', [goal('Q30', 'Projekt s poznámkou', 'Poznámky', '📝'),
      step('Q31', 'Úkol s poznámkou', 0, 200, { owner: eva.email, deadline: day(2) }),
      { id: 'Q3N', type: 'note', position: { x: 0, y: 400 }, data: { text: 'Pozor na termín' } }], [link('Q30', 'Q31'), link('Q31', 'Q3N')]);
    // a colleague's tick in a shared project
    const Q4 = await project(eva, 'Společný projekt', [goal('Q40', 'Společný projekt', 'Spolu', '🤝'), step('Q41', 'Petrův úkol', 0, 200, { owner: petr.email })], [link('Q40', 'Q41')]);
    const sh4 = Q4 ? await api('POST', '/api/kb/share', { token: eva.token, body: { action: 'share', mapId: Q4.id, email: petr.email, permission: 'work', quiet: true } }) : { status: 0 };
    // a map from an older import (v1.18.8 "Repair"): a loop through the goal, one away from it, a day that is no date —
    // written past the hooks, as such a map lies in the database
    const Q5 = await project(eva, 'Starý import', [goal('Q50', 'Starý import', 'Smyčky', '🔁'), step('LA', 'Smyčka A', -200, 200), step('LB', 'Smyčka B', -200, 400),
      step('LX', 'Kruh X', 0, 200), step('LY', 'Kruh Y', 0, 400), step('LD', 'Den bez data', 200, 200, { deadline: day(2) })],
      [link('Q50', 'LA'), link('LA', 'LB'), link('Q50', 'LX'), link('LX', 'LY'), link('Q50', 'LD')]);
    if (Q5) {
      const loops = JSON.stringify([link('Q50', 'LA'), link('LA', 'LB'), link('LB', 'Q50'), link('LX', 'LY'), link('LY', 'LX'), link('Q50', 'LD')]);
      execSync(`docker exec -i ${inst.name} sqlite3 /app/pb_data/data.db`, { input: `UPDATE goalmaps SET edges = '${loops}', nodes = (SELECT json_group_array(json(CASE WHEN json_extract(value, '$.id') = 'LD' THEN json_set(value, '$.data.deadline', 'nonsense') ELSE value END)) FROM json_each(nodes)) WHERE id = '${Q5.id}';\n` });
    }
    expect(eva.ok && !!(Q1 && Q2 && Q3 && Q4 && Q5) && col.status === 200 && st.join() === '200,200' && sh4.status === 200,
      `(seed) Eva in Everyday with five projects (colour ${col.status}, status ${st.join()}, shared ${sh4.status})`);

    const bp = (await api('GET', '/api/kb/base-projects', { token: eva.token, headers: DAY })).json || {};
    const q3 = (bp.projects || []).find((x) => x.id === Q3.id) || {};
    const dl = (await api('GET', `/api/kb/base-deadlines?from=${TODAY}&to=${day(6)}`, { token: eva.token, headers: DAY })).json || {};
    expect(q3.steps === 1 && q3.open === 1 && (dl.deadlines || []).some((x) => x.id === 'Q31'),
      `a task with a note under it is counted and its deadline is in the calendar (steps ${q3.steps}, open ${q3.open}; deadlines ${(dl.deadlines || []).map((x) => x.id).join(',') || 'none'})`);

    const ev = await open(eva, 'eva', DESKTOP);
    await ev.goto(`${BASE}/base`, { waitUntil: 'networkidle2' });
    await shown(ev, `[data-testid="zb-proj"][data-id="${Q3.id}"]`);
    const side = await ev.evaluate((ids) => Object.fromEntries(ids.map((id) => {
      const b = document.querySelector(`[data-testid="zb-proj"][data-id="${id}"]`);
      const ico = b && b.querySelector('.zb-ico');
      return [id, { line: b ? ((b.querySelector('.zb-nav-sub') || {}).innerText || '') : '', image: ico ? getComputedStyle(ico).backgroundImage : '' }];
    })), [Q1.id, Q2.id, Q3.id]);
    expect(side[Q1.id].line === CS.side.noTasks, `a new project with its goal alone says "${CS.side.noTasks}" (${side[Q1.id].line})`);
    expect(side[Q2.id].image === 'none', `a stored "colour" url(…) paints no picture (${side[Q2.id].image})`);
    expect(side[Q2.id].line === plural(CS.side, 'open', 1), `in progress → back to do is no "started" on the left (${side[Q2.id].line})`);
    expect(side[Q3.id].line === plural(CS.side, 'open', 1), `the task with a note is one open task on the left (${side[Q3.id].line})`);

    await ev.goto(`${BASE}/base/p/${Q5.id}`, { waitUntil: 'networkidle2' });
    const seen = await ev.waitForFunction(() => {
      const t = [...document.querySelectorAll('[data-testid="zb-row"]')].map((x) => x.getAttribute('data-title'))
        .concat([...document.querySelectorAll('[data-testid="zb-group"] .zb-group-head h3')].map((x) => x.innerText));
      return t.length ? t : null;
    }, { timeout: 10000 }).then((h) => h.jsonValue(), () => []);
    const want = ['Smyčka A', 'Smyčka B', 'Kruh X', 'Kruh Y', 'Den bez data'];
    expect(seen.length === want.length && want.every((x) => seen.filter((y) => y === x).length === 1),
      `a map with loops shows each task once and stands (${seen.join(', ') || 'nothing — the screen fell over'})`);

    await ev.goto(`${BASE}/base/p/${Q4.id}`, { waitUntil: 'networkidle2' });
    await shown(ev, '[data-testid="zb-feed-head"]');
    await new Promise((r) => setTimeout(r, 1500)); // the live channel connects after the page
    const tick = await api('POST', '/api/kb/node-status', { token: petr.token, body: { mapId: Q4.id, nodeId: 'Q41', status: 'done' } });
    const live = await ev.waitForFunction((x) => [...document.querySelectorAll('[data-testid="zb-feed-change"]')].some((c) => c.innerText.includes(x)), { timeout: 10000 }, 'Petrův úkol')
      .then(() => true, () => false);
    expect(tick.status === 200 && live, `a colleague's tick shows in Activity at once, like in the list (${tick.status}, ${live})`);
    await ev.browserContext().close();
  });

  // =====================================================================================================
  console.log('== levels: Everyday → Expert → Everyday → Focus → Everyday, each surviving F5 ==');
  await part('levels', async () => {
    await ensure(desk, `/base/p/${P3.id}`, '[data-testid="zb-level"]');
    await desk.click('[data-testid="zb-level"]');
    expect(await shown(desk, '[data-testid="zb-level-menu"]', 5000), 'the level button in the left list opens the menu');
    const items = await desk.evaluate(() => ['focus', 'base', 'full'].map((k) => {
      const b = document.querySelector(`[data-testid="zb-level-${k}"]`);
      return b ? { k, checked: b.getAttribute('aria-checked'), name: (b.querySelector('b') || {}).innerText || '' } : { k };
    }));
    expect(items.map((x) => x.name).join('|') === [LITE.levels.focus, LITE.levels.base, LITE.levels.full].join('|') && items[1].checked === 'true' && items[0].checked === 'false' && items[2].checked === 'false',
      `three levels, Everyday marked (${items.map((x) => `${x.name}:${x.checked}`).join(', ')})`);
    await desk.keyboard.press('Escape');
    expect(await gone(desk, '[data-testid="zb-level-menu"]', 5000), 'Esc closes the menu');

    await desk.click('[data-testid="zb-to-full"]');
    expect(await atPath(desk, /^\/$/) && await shown(desk, 'header [data-testid="level-switch"]'), `Everyday → Expert lands in the full app (${pathOf(desk)})`);
    expect(!!(await until(async () => (await uiLevel(jana)) === 'full')), 'the account now says ui_level = full');
    await desk.reload({ waitUntil: 'networkidle2' });
    expect(await shown(desk, 'header [data-testid="level-switch"]') && pathOf(desk) === '/' && !(await desk.$('[data-testid="zb-root"]')), `F5 stays in Expert (${pathOf(desk)})`);

    await desk.click('header [data-testid="level-switch"]');
    expect(await shown(desk, '[role="menu"] [data-testid="zb-level-base"]', 8000), 'the switch in the header of Expert opens the level menu');
    expect((await attrOf(desk, '[role="menu"] [data-testid="zb-level-full"]', 'aria-checked')) === 'true', 'Expert is marked there');
    await desk.click('[role="menu"] [data-testid="zb-level-base"]');
    expect(await atPath(desk, /^\/base(\/|$)/) && await shown(desk, '[data-testid="zb-side"]'), `Expert → Everyday lands in /base (${pathOf(desk)})`);
    expect(!!(await until(async () => (await uiLevel(jana)) === 'base')), 'the account says ui_level = base again');
    await desk.reload({ waitUntil: 'networkidle2' });
    expect(await shown(desk, '[data-testid="zb-side"]') && /^\/base(\/|$)/.test(pathOf(desk)), `F5 stays in Everyday (${pathOf(desk)})`);

    await desk.click('[data-testid="zb-to-focus"]');
    expect(await atPath(desk, /^\/lite/) && await shown(desk, '[data-testid="lite-hlavicka"]'), `Everyday → Focus lands in /lite (${pathOf(desk)})`);
    expect((await desk.evaluate(() => localStorage.getItem('kb-mode'))) === 'lite', 'Focus is remembered by the device (kb-mode = lite)');
    expect((await uiLevel(jana)) === 'base', 'the account keeps Everyday (ui_level = base)');
    await desk.reload({ waitUntil: 'networkidle2' });
    expect(await shown(desk, '[data-testid="lite-hlavicka"]') && /^\/lite/.test(pathOf(desk)), `F5 stays in Focus (${pathOf(desk)})`);
    await desk.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
    expect(await atPath(desk, /^\/lite/), `"/" opens Focus on this device (${pathOf(desk)})`);
    const top = await desk.waitForFunction(() => { const b = document.querySelector('header [data-testid="lite-to-full-top"]'); return b ? b.innerText.trim() : ''; }, { timeout: 10000 })
      .then((h) => h.jsonValue(), () => '');
    expect(top === LITE.levels.backToBase, `the top button of Focus leads back to Everyday ("${top}")`);
    await desk.click('header [data-testid="lite-to-full-top"]');
    expect(await atPath(desk, /^\/base(\/|$)/) && await shown(desk, '[data-testid="zb-side"]'), `Focus → Everyday (${pathOf(desk)})`);
    expect((await desk.evaluate(() => localStorage.getItem('kb-mode'))) === null && (await uiLevel(jana)) === 'base', 'the device forgets Focus, the account stays in Everyday');
    await desk.reload({ waitUntil: 'networkidle2' });
    expect(await shown(desk, '[data-testid="zb-side"]') && /^\/base(\/|$)/.test(pathOf(desk)), `F5 stays in Everyday (${pathOf(desk)})`);
  });
  await desk.browserContext().close();

  // =====================================================================================================
  console.log('== phone: the list is the home screen, a project a screen of its own, nothing sticks out sideways ==');
  await part('phone', async () => {
    const ph = await open(jana, 'jana-phone', PHONE);
    await ph.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
    expect(await atPath(ph, /^\/base(\/|$)/) && await shown(ph, `[data-testid="zb-proj"][data-id="${P1.id}"]`), `the account's level travels to the phone: "/" → Everyday (${pathOf(ph)})`);
    const home = await ph.evaluate(() => ({ screen: document.querySelector('.zb').getAttribute('data-screen'), main: getComputedStyle(document.querySelector('.zb-main')).display }));
    expect(home.screen === 'home' && home.main === 'none', `the list fills the screen (${JSON.stringify(home)})`);
    await (await ph.$(`[data-testid="zb-proj"][data-id="${P1.id}"]`)).tap();
    expect(await atPath(ph, new RegExp(`^/base/p/${P1.id}$`)) && await shown(ph, '[data-testid="zb-proj-title"]'), `a tap opens the project (${pathOf(ph)})`);
    const proj = await ph.evaluate(() => ({ side: getComputedStyle(document.querySelector('[data-testid="zb-side"]')).display, rows: document.querySelectorAll('[data-testid="zb-row"]').length }));
    expect(proj.side === 'none' && proj.rows > 0, `the project is a screen of its own (list ${proj.side}, ${proj.rows} rows)`);
    await (await ph.$('.zb-head .zb-back')).tap();
    expect(await atPath(ph, /^\/base$/) && await shown(ph, `[data-testid="zb-proj"][data-id="${P1.id}"]`), `the back arrow returns to the list (${pathOf(ph)})`);

    const screens = [['list', '/base', `[data-testid="zb-proj"][data-id="${P1.id}"]`], ['project', `/base/p/${P1.id}`, '[data-testid="zb-row"]'],
      ['my day', '/base/den', '[data-testid="zb-day"]'], ['calendar', '/base/kalendar', '[data-testid="zb-cal"]']];
    // Each screen is loaded ONCE (at the narrowest width) and then resized through the four widths. A load per width
    // and screen (16) plus the same in the bottom-edge loop below put ~30 page loads a minute on one person and now
    // and then the minute with the end of the desk part crossed the per-minute limit of /my-day or /base-projects
    // (60) — a 429 in the console, one run in six (Dec 2026). The layout follows a resize the same way.
    const settle = () => ph.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const WIDTHS = [320, 360, 390, 412];
    const wideAt = {};
    for (const [name, url, sel] of screens) {
      await ph.setViewport({ ...PHONE, width: WIDTHS[0] });
      await ph.goto(`${BASE}${url}`, { waitUntil: 'networkidle2' });
      const ok = await shown(ph, sel, 10000);
      for (const w of WIDTHS) {
        await ph.setViewport({ ...PHONE, width: w });
        await settle();
        const m = await ph.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
        if (!ok || m.sw > m.iw) (wideAt[w] = wideAt[w] || []).push(`${name}${ok ? '' : ' (did not render)'} ${m.sw}/${m.iw}`);
      }
    }
    for (const w of WIDTHS) {
      const wide = wideAt[w] || [];
      expect(!wide.length, `${w} px: list, project, My day and calendar fit the width${wide.length ? ` (${wide.join(', ')})` : ''}`);
    }

    // the bottom of the phone is used (Richard 17 Dec 2026, photos from a phone): (1) no wrapper of Everyday takes its
    // height from 100vh — on a phone that counts the address bar too, the page got taller than the window and a swipe
    // pushed the header off the top, leaving an empty strip under the field (headless has no address bar, so the rule
    // itself is read); (2) the round "+" floats above the level switch and the account instead of keeping 5.5rem
    // empty under them, and the end of the list scrolls clear of it
    await ph.setViewport(PHONE);
    await ph.goto(`${BASE}/base/p/${P1.id}`, { waitUntil: 'networkidle2' });
    await shown(ph, '[data-testid="zb-input"]', 10000);
    const vhRules = await ph.evaluate(() => {
      const chain = [];
      for (let el = document.querySelector('.zb'); el && el !== document.documentElement; el = el.parentElement) chain.push(el);
      const hits = new Set();
      const walk = (rules) => {
        for (const r of rules) {
          if (r.cssRules) walk(r.cssRules);
          if (!r.style || !r.selectorText) continue;
          for (const prop of ['min-height', 'height']) {
            const v = r.style.getPropertyValue(prop);
            if (/\d+vh/.test(v) && chain.some((el) => { try { return el.matches(r.selectorText); } catch { return false; } })) hits.add(`${r.selectorText} { ${prop}: ${v} }`);
          }
        }
      };
      for (const sh of document.styleSheets) { try { walk(sh.cssRules); } catch { /* another origin */ } }
      for (const el of chain) for (const prop of ['min-height', 'height']) if (/\d+vh/.test(el.style.getPropertyValue(prop))) hits.add(`inline ${prop}`);
      return [...hits];
    });
    expect(!vhRules.length, `no wrapper of Everyday is as tall as the screen with a hidden address bar (100vh)${vhRules.length ? `: ${vhRules.join('; ')}` : ''}`);
    // the project loaded above, then the list loaded once — both resized through the widths (no load per width, see above)
    const projAt = {};
    for (const w of WIDTHS) {
      await ph.setViewport({ ...PHONE, width: w });
      await settle();
      projAt[w] = await ph.evaluate(() => ({ gap: Math.round(innerHeight - document.querySelector('.zb-composer').getBoundingClientRect().bottom),
        taller: document.documentElement.scrollHeight - innerHeight }));
    }
    await ph.setViewport({ ...PHONE, width: WIDTHS[0] });
    await ph.goto(`${BASE}/base`, { waitUntil: 'networkidle2' });
    for (const w of WIDTHS) {
      await ph.setViewport({ ...PHONE, width: w });
      await settle();
      const fabShown = await shown(ph, '[data-testid="zb-fab"]', 10000);
      const list = await ph.evaluate(() => {
        const box = (s) => { const el = document.querySelector(s); return el ? el.getBoundingClientRect() : null; };
        const over = (a, b) => !!(a && b && a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom);
        const fab = box('[data-testid="zb-fab"]');
        const foot = box('.zb-side-foot');
        const gear = box('[data-testid="zb-me"]');
        const sc = document.querySelector('.zb-side-scroll');
        sc.scrollTop = sc.scrollHeight;
        const last = box('[data-testid="zb-new"]');
        return { gap: gear ? Math.round(innerHeight - gear.bottom) : -1, fabAbove: !!(fab && foot && fab.bottom <= foot.top + 1), lastFree: !over(fab, last) };
      });
      const proj = projAt[w];
      expect(fabShown && list.gap >= 0 && list.gap <= 24 && list.fabAbove && list.lastFree && proj.gap <= 1 && proj.taller <= 0,
        `${w} px: the list's account sits at the bottom edge (${list.gap} px left), the round + above it (${list.fabAbove}), the end of the list scrolls clear of it (${list.lastFree}); a project's field ends at the bottom edge (${proj.gap} px), the page no taller than the window (${proj.taller})`);
    }

    // My day's "no project" carries into the round + (checkup 24 Dec 2026): the quick add offered the first project
    await ph.evaluate(() => localStorage.setItem('kb-base-day-project', 'ideas'));
    await ph.goto(`${BASE}/base`, { waitUntil: 'networkidle2' });
    await shown(ph, '[data-testid="zb-fab"]', 10000);
    await (await ph.$('[data-testid="zb-fab"]')).tap();
    const qaIdeas = await ph.waitForFunction((x) => { const b = [...document.querySelectorAll('[data-testid="zb-qa"] button[aria-pressed]')].find((y) => y.innerText.includes(x)); return b ? b.getAttribute('aria-pressed') : ''; },
      { timeout: 8000 }, CS.comp.ideas).then((h) => h.jsonValue(), () => '');
    expect(qaIdeas === 'true', `the quick add starts on "${CS.comp.ideas}", where My day's field was left (${qaIdeas || 'no button'})`);
    await ph.keyboard.press('Escape');
    await ph.evaluate(() => localStorage.removeItem('kb-base-day-project'));

    // the on-screen keyboard (Android emulator, 23 Dec 2026): Chrome on a phone keeps the layout of the page and
    // shows only its lower part above the keyboard (the visual viewport, 360–786 of 786 px there). The notice of an
    // add went to a free spot near the top of the page — off the screen while the person typed, with its Undo.
    // Headless has no keyboard: the visual viewport is given the size and place a real one had (the lower 54 % of
    // the window), the layout stays as it is — exactly what the phone did.
    await ph.setViewport(PHONE);
    await ph.goto(`${BASE}/base/p/${P1.id}`, { waitUntil: 'networkidle2' });
    await shown(ph, '[data-testid="zb-input"]', 10000);
    const kb = await ph.evaluate(() => {
      const v = window.visualViewport;
      const h = Math.round(innerHeight * 0.54); const top = innerHeight - h;
      Object.defineProperty(v, 'height', { configurable: true, get: () => h });
      Object.defineProperty(v, 'offsetTop', { configurable: true, get: () => top });
      v.dispatchEvent(new Event('resize'));
      return { top, bottom: top + h };
    });
    await ph.focus('[data-testid="zb-input"]');
    await ph.type('[data-testid="zb-input"]', 'Psáno s klávesnicí');
    await ph.keyboard.press('Enter');
    const kbNotice = await ph.waitForFunction(() => {
      const n = document.querySelector('[data-testid="action-notice"]');
      if (!n) return null;
      const r = n.getBoundingClientRect();
      const key = [r.left, r.top, r.width, r.height].map(Math.round).join(',');
      if (window.__kbPhoneNoticeKey !== key) { window.__kbPhoneNoticeKey = key; return null; }
      const f = document.querySelector('[data-testid="zb-input"]').getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), overField: f.right > r.left && f.left < r.right && f.bottom > r.top && f.top < r.bottom,
        text: n.innerText.replace(/\s+/g, ' ').slice(0, 80) };
    }, { timeout: 8000, polling: 150 }).then((h) => h.jsonValue(), () => null);
    expect(!!kbNotice && kbNotice.top >= kb.top && kbNotice.bottom <= kb.bottom && !kbNotice.overField,
      `with the keyboard up the notice of an add is on the screen above it (${kb.top}–${kb.bottom} px) and not over the field (${JSON.stringify(kbNotice)})`);

    // the Appearance window on a narrower, shorter phone (Richard's phone, 23 Dec 2026: 384 × 688 px, Terminal skin):
    // the window grew wider than the screen (the right column of skins and the dark-mode button cut off; 9 px even
    // with the default skin) and, taller than the screen, its title with the cross and its last buttons were out of
    // reach. Measured at 360 × 640 with Terminal, the skin with the widest letters.
    await ph.setViewport({ ...PHONE, width: 360, height: 640 });
    await ph.goto(`${BASE}/base`, { waitUntil: 'networkidle2' });
    await shown(ph, '[data-testid="zb-me"]', 10000);
    await (await ph.$('[data-testid="zb-me"]')).tap();
    await shown(ph, '[role="menuitem"]', 5000);
    const NAV = require('../frontend/src/i18n/cs/nav.json');
    await clickText(ph, '[role="menuitem"]', NAV.menu.appearance);
    await shown(ph, '[data-skin-card="terminal"]', 8000);
    await (await ph.$('[data-skin-card="terminal"]')).tap();
    await ph.waitForFunction(() => /mono/i.test(getComputedStyle(document.body).fontFamily), { timeout: 5000 }).catch(() => null);
    await settle();
    const skinWin = await ph.evaluate(() => {
      const d = document.querySelector('[role="dialog"]');
      if (!d) return null;
      let right = 0;
      for (const e of d.querySelectorAll('*')) { const b = e.getBoundingClientRect(); if (b.width) right = Math.max(right, b.right); }
      const inside = (el) => { el.scrollIntoView({ block: 'nearest' }); const b = el.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth; };
      const cross = d.querySelector(':scope > button.absolute');
      const links = d.querySelectorAll('a[href]');
      const last = links[links.length - 1];
      const r = d.getBoundingClientRect();
      // areas that scroll on their own: the window itself, and (until 24 Dec 2026) the grid of skins inside it too
      const scrollers = [d, ...d.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).length;
      return { out: Math.round(right - innerWidth), top: Math.round(r.top), below: Math.round(r.bottom - innerHeight),
        cross: !!cross && inside(cross), last: !!last && inside(last), font: getComputedStyle(document.body).fontFamily.slice(0, 30), scrollers };
    });
    expect(!!skinWin && skinWin.out <= 0 && skinWin.top >= 0 && skinWin.below <= 0 && skinWin.cross && skinWin.last,
      `360 × 640 px, Terminal: the Appearance window stays on the screen (nothing out sideways, top and bottom inside) and both its cross and its last button can be reached (${JSON.stringify(skinWin)})`);
    // one scroll for the whole window (24 Dec 2026): the grid of skins scrolled inside the scrolling window, two
    // scrolls nested on a phone, where a finger on the skins moved only them
    expect(!!skinWin && skinWin.scrollers === 1, `360 × 640 px: the Appearance window scrolls as one, the skins have no scroll of their own (${skinWin && skinWin.scrollers} areas scroll)`);
    await ph.browserContext().close();
  });

  // =====================================================================================================
  console.log('== deleting a step keeps the task records hanging on it in My day (checkup 25 Dec 2026) ==');
  await part('task record on a deleted step', async () => {
    // a task record carries the step it hangs on in nodeId, and the server keeps it when that step goes (My day: an
    // orphaned node_id does not lose the item) — Everyday hid it together with the step, until the page was reloaded
    const P6 = await project(jana, 'Záznamy', [goal('Z0', 'Záznamy', 'Úkoly na kroku', '🗂️'), step('Z1', 'Krok se záznamem', 0, 200)], [link('Z0', 'Z1')]);
    const su = await inst.superuser();
    const rec = P6 && await api('POST', '/api/collections/tasks/records', { token: su,
      body: { title: 'Záznam na kroku', map: P6.id, node_id: 'Z1', assignee_email: jana.email, owner: jana.id, status: 'todo', planned_on: TODAY } });
    expect(!!P6 && !!rec && rec.status === 200, `a project with a step and a task record on it, for Jana today (${rec && rec.status} ${JSON.stringify((rec && rec.json) || {}).slice(0, 100)})`);
    const p = await open(jana, 'jana-records', DESKTOP);
    await p.goto(`${BASE}/base`, { waitUntil: 'networkidle2' });
    expect(await bodyHas(p, 'Záznam na kroku', 10000), 'My day lists the task record');
    await p.click(`[data-testid="zb-proj"][data-id="${P6.id}"]`);
    await shown(p, row('Krok se záznamem'), 10000);
    await p.click(`${row('Krok se záznamem')} [data-testid="zb-row-open"]`);
    await shown(p, '[data-testid="zb-detail-delete"]', 8000);
    await p.click('[data-testid="zb-detail-delete"]');
    await gone(p, row('Krok se záznamem'), 3000);
    await p.click('[data-testid="zb-nav-day"]'); // inside Everyday: no page load, the delete waits for its notice
    const whileWaiting = await bodyHas(p, 'Záznam na kroku', 4000);
    const stepGone = await until(async () => !(await nodeData(jana, P6.id, 'Z1')), 12000);
    await H.sleep(1500); // the refresh after the delete
    const afterSent = await p.evaluate(() => document.body.innerText.includes('Záznam na kroku'));
    expect(whileWaiting && !!stepGone && afterSent,
      `the step deleted, its task record stays in My day — while the delete waits (${whileWaiting}) and once the server deleted the step (${afterSent})`);
    await p.browserContext().close();
  });

  // =====================================================================================================
  console.log('== console ==');
  expect(errors.length === 0, `no console errors and no page errors (${errors.length}${errors.length ? `: ${errors.slice(0, 4).join(' | ').slice(0, 600)}` : ''})`);
}, { nazev: 'UI-BASE' });
