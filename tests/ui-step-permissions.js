// UI e2e: "do not offer what I may not do" (analysis 5, x7-1 = c2-1, c12-3, x7-2, x7-5).
// A member (Lucie) has her own work in a project where she only collaborates. Home, Tasks, the
// step window opened from Tasks and lite used to offer her everything and the server refused
// (404 „The requested resource wasn't found.“). Now what she may not do is GREYED IN ITS PLACE
// with the reason, nothing is sent to the server, and what she may do still works.
// Real clicks; the network is watched to prove that a greyed control sends no write.
//   1) Home › My day       2) Tasks › row       3) Tasks › step window
//   4) lite (phone)        5) the owner: nothing greyed (control)
//   6) x7-2: stash to the buffer whose map write fails never loses the text: a refusal takes the
//      new idea back (the step stayed), a server failure / no answer KEEPS it and says so
//   7) x7-5: map editor — a collaborator's badge on somebody else's step is greyed
//   7b) "my work" on Tasks = the map editor's rule: a task of mine hung on somebody else's step
//   8) a locked instance greys the row actions with the strip's sentence
// Since 17 Dec 2026 (Richard) a collaborator also plans her own work and adds tasks (her own): the plan
// of her step and the "add" controls are live for Lucie, and the plan really lands on the server.
const H = require('./_harness');
const { expect, sleep, PW } = H;

// the reason says exactly what the level allows (wave 1 review): one sentence for my own work in
// somebody else's project, another for a task that is not mine (word for word in tests/step-permissions.js)
const COMMON = require('../frontend/src/i18n/cs/common.json');
const WHY = COMMON.permissions.ownWork;
const WHY_OTHER = COMMON.permissions.othersWork;
// the tooltip of a greyed control = what it does + (next line) why not
const both = (t, why) => { const i = t.indexOf('\n'); return i > 0 && t.slice(i + 1) === why; };
const csDay = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return `${d}. ${m}. ${y}`; };
const inDays = (n) => { const d = new Date(Date.now() + n * 86400000); return d.toLocaleDateString('en-CA'); };

H.beh(async () => {
  let inst = await H.startInstance({ slug: 'ui-step-perms', volume: true, env: { KB_UVODNI_MAPA: 0 } });
  let api = inst.api;
  const reg = async (email, full_name) => {
    await api('POST', '/api/collections/users/records', { body: Object.assign({ email, password: PW, passwordConfirm: PW, language: 'cs' }, full_name ? { full_name } : {}) });
    const r = await api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: PW } });
    return { token: r.json.token, record: r.json.record, id: r.json.record.id, email };
  };
  const boss = await reg('boss@perm.cz');
  const lucie = await reg('lucie@perm.cz', 'Lucie Marková');
  const tomas = await reg('tomas@perm.cz');
  const node = (id, title, data) => ({ id, type: 'goalNode', position: { x: 0, y: 200 }, data: Object.assign({ title, status: 'todo', nodeType: 'normal', description: '', color: '', deadline: '', goalType: '', apexText: '' }, data) });
  const mapa = async (who, title, nodes) => (await api('POST', '/api/collections/goalmaps/records', { token: who.token, body: {
    title, owner: who.id, owner_email: who.email,
    nodes: [{ id: 'R', type: 'apexNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', apexText: title, title: '', status: 'todo' } }].concat(nodes),
    edges: nodes.map((n) => ({ id: `e-${n.id}`, source: 'R', target: n.id })),
  } })).json;
  const iso = await mapa(boss, 'Certifikace ISO', [
    node('L1', 'Vyber poradce', { owner: lucie.email, deadline: inDays(0), assignedBy: boss.email }),
    node('T1', 'Zapis rozhodnuti', { owner: tomas.email, deadline: inDays(3), assignedBy: boss.email }),
    node('F1', 'Odkladany krok', {}),
    node('K1', 'Krok s ukolem', { owner: tomas.email, deadline: inDays(5), assignedBy: boss.email }),
  ]);
  const moje = await mapa(lucie, 'Lucie vlastni', [node('M1', 'Muj vlastni krok', { owner: lucie.email, deadline: inDays(0) })]);
  expect(!!iso.id && !!moje.id, 'two projects exist (the boss\'s and Lucie\'s own)');
  for (const who of [lucie, tomas]) {
    const r = await api('POST', '/api/kb/share', { token: boss.token, body: { action: 'share', mapId: iso.id, email: who.email, permission: 'work', quiet: true } });
    expect(r.status === 200, `the boss shares the project with ${who.email} as „collaborate“ (${r.status})`);
  }
  // the premise: the server really refuses Lucie's save of the map (otherwise greying proves nothing)
  {
    const cur = (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: lucie.token })).json;
    const r = await api('PATCH', `/api/collections/goalmaps/records/${iso.id}`, { token: lucie.token, body: { nodes: cur.nodes, base_updated: cur.updated } });
    expect(r.status === 404, `premise: the server refuses Lucie's save of the boss's project (${r.status})`);
  }

  // ---------- browser helpers ----------
  const watch = (page) => {
    const writes = [];
    page.on('request', (rq) => { if (rq.method() !== 'GET' && /\/api\//.test(rq.url()) && !/loginlogs|auth-refresh|realtime/.test(rq.url())) writes.push(`${rq.method()} ${rq.url().replace(/^https?:\/\/[^/]+/, '').split('?')[0]}`); });
    return writes;
  };
  const signIn = async (page, who, url) => {
    await page.evaluateOnNewDocument((t, rec) => {
      localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: rec }));
      localStorage.setItem('kb-lang', 'cs');
    }, who.token, who.record);
    await page.goto(url, { waitUntil: 'networkidle2' });
    await sleep(1500);
  };
  const toasts = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="toast-viewport"] > *')].map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim()));
  const waitToast = async (page, re, timeout = 6000) => { const t0 = Date.now(); for (;;) { const t = await toasts(page); if (t.some((x) => re.test(x))) return true; if (Date.now() - t0 > timeout) return false; await sleep(150); } };
  // the row that carries a title: My day / lite = the nearest block with row buttons, Tasks = <tr>
  const rowHandle = (page, title) => page.evaluateHandle((t) => {
    const leafs = [...document.querySelectorAll('span, p, div')].filter((el) => el.children.length === 0 && (el.textContent || '').trim() === t);
    for (const el of leafs) {
      const tr = el.closest('tr');
      if (tr) return tr;
      let p = el.parentElement;
      for (let i = 0; i < 6 && p; i++, p = p.parentElement) if (p.querySelector('button[aria-label]') && p.querySelectorAll('button').length <= 8) return p;
    }
    return null;
  }, title);
  const rowState = async (page, title) => {
    const row = await rowHandle(page, title);
    if (!row.asElement()) return null;
    return row.evaluate((r) => ({
      denied: [...r.querySelectorAll('[data-denied]')].map((b) => b.getAttribute('data-denied')).sort(),
      titles: [...r.querySelectorAll('[data-denied]')].map((b) => b.getAttribute('title') || (b.closest('[title]') || {}).title || ''),
      hidden: [...r.querySelectorAll('[data-denied]')].filter((b) => b.disabled && !b.getAttribute('title')).length,
      buttons: r.querySelectorAll('button').length,
    }));
  };
  const clickIn = async (page, title, sel) => {
    const row = await rowHandle(page, title);
    if (!row.asElement()) return false;
    await row.asElement().hover();
    const b = await row.asElement().$(sel);
    if (!b) return false;
    await b.click();
    return true;
  };

  const { page, novaStranka } = await H.browser({ konzole: false });
  const writes = watch(page);

  console.log('== 1) Home › My day ==');
  await signIn(page, lucie, `${inst.base}/`);
  {
    const mine = await rowState(page, 'Vyber poradce');
    expect(!!mine, 'My day shows Lucie\'s step from the boss\'s project');
    expect(mine && mine.denied.length === 0, `nothing is greyed on it — the plan of her own work is hers since 17 Dec 2026 (${mine && mine.denied.join(',')})`);
    const own = await rowState(page, 'Muj vlastni krok');
    expect(own && own.denied.length === 0, 'the step in her OWN project has nothing greyed');
    expect(mine && own && mine.buttons === own.buttons, `the row keeps its layout: the same number of buttons (${mine && mine.buttons} = ${own && own.buttons})`);
    // the plan of her own step goes through the targeted route and lands on the server; the due date stays
    writes.length = 0;
    expect(await clickIn(page, 'Vyber poradce', 'button[aria-label="Naplánovat, kdy to řešit"]'), 'click on „plan“ of her own step');
    const menu = await page.waitForFunction(() => [...document.querySelectorAll('span')].some((s) => /Kdy to chci řešit/.test(s.textContent || '')), { timeout: 5000 }).then(() => true, () => false);
    expect(menu, 'the „when do I want to do it“ menu opens');
    const zitra = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find((b) => (b.innerText || '').trim() === 'Zítra') || null);
    if (zitra.asElement()) await zitra.asElement().click();
    expect(await waitToast(page, /Naplánováno na zítra/), 'planned: „Naplánováno na zítra“');
    expect(writes.some((w) => /node-update/.test(w)), `the plan went through the targeted route (${writes.join(' | ')})`);
    const planned = (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token })).json.nodes.find((n) => n.id === 'L1').data;
    expect(planned.plannedOn === inDays(1) && planned.deadline === inDays(0), `the plan is on the server, the due date stays (${planned.plannedOn}, ${planned.deadline})`);
    await api('POST', '/api/kb/node-update', { token: lucie.token, body: { mapId: iso.id, nodeId: 'L1', data: { plannedOn: '' } } });
    await page.reload({ waitUntil: 'networkidle2' });
    await sleep(1500);
    // what she MAY do still works: tick her own step (the server takes it through the targeted route /node-update)
    writes.length = 0;
    expect(await clickIn(page, 'Vyber poradce', 'button[aria-label="Hotovo"]'), 'click on „Hotovo“ of her own step');
    expect(await waitToast(page, /Označeno jako hotové/), 'ticked: „Označeno jako hotové“');
    expect(writes.some((w) => /node-update/.test(w)), `the tick went through the targeted route (${writes.join(' | ')})`);
    const after = (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token })).json;
    expect(after.nodes.find((n) => n.id === 'L1').data.status === 'done', 'the step is done on the server');
    // back to "todo" for the next parts
    await api('POST', '/api/kb/node-status', { token: lucie.token, body: { mapId: iso.id, nodeId: 'L1', status: 'todo' } });
  }

  console.log('== 2) Tasks › rows ==');
  await page.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' });
  await sleep(2500);
  {
    const foreign = await rowState(page, 'Zapis rozhodnuti');
    const mine = await rowState(page, 'Vyber poradce');
    const own = await rowState(page, 'Muj vlastni krok');
    expect(!!foreign && !!mine && !!own, 'the table shows all three steps');
    expect(foreign && foreign.denied.join(',') === 'addChild,assign,defer,icon,plan,status', `somebody else's step: status, assignee, plan, stash, sub-goal and icon are greyed (${foreign && foreign.denied.join(',')})`);
    // the row's "+" makes a placeholder she could not rename, so it stays greyed; the plan of her own step is live
    expect(mine && mine.denied.join(',') === 'addChild,assign,defer,icon', `her own step: the same but the STATUS and the PLAN stay active (${mine && mine.denied.join(',')})`);
    expect(own && own.denied.length === 0, 'her own project: nothing greyed');
    expect(foreign && foreign.titles.length === 6 && foreign.titles.every((t) => both(t, WHY_OTHER)), `every greyed control of somebody else's task says what it does and why not (${foreign && foreign.titles.map((t) => t.split('\n')[0]).join(' · ')})`);
    expect(mine && mine.titles.every((t) => both(t, WHY)), `…and on her own task the reason is the one about her own work (${mine && mine.titles.map((t) => t.split('\n')[0]).join(' · ')})`);
    // the pencil promises only what the window can do: "open", not "edit (deadline, assignee…)"
    const pencils = async (title) => { const row = await rowHandle(page, title); return row.evaluate((r) => [...r.querySelectorAll('button')].filter((b) => b.querySelector('svg.lucide-pencil')).map((b) => b.title)); };
    const pMine = await pencils('Vyber poradce'); const pOwn = await pencils('Muj vlastni krok');
    expect(pMine.length === 2 && pMine.every((t) => t === 'Otevřít úkol'), `collaborator: both pencils say „Otevřít úkol“ (${pMine.join(' | ')})`);
    expect(pOwn.length === 2 && /^Upravit úkol/.test(pOwn[0]) && pOwn[1] === 'Upravit', `her own project: the pencils keep „Upravit…“ (${pOwn.join(' | ')})`);
    // greyed = clearly different: faded and without colour, the same class on every denied control
    const looks = await (await rowHandle(page, 'Zapis rozhodnuti')).evaluate((r) => [...r.querySelectorAll('[data-denied]')].map((b) => { const el = b.matches('input') ? b : b; const cs = getComputedStyle(el); return `${b.getAttribute('data-denied')}:${cs.opacity}:${/grayscale\(1\)/.test(cs.filter) ? 'grey' : 'colour'}`; }));
    expect(looks.length === 6 && looks.every((x) => /:0\.4:grey$/.test(x)), `every denied control in the row has the same look, 40 % and grey (${looks.join(' ')})`);
    const liveBadge = await (await rowHandle(page, 'Vyber poradce')).evaluate((r) => { const cs = getComputedStyle(r.querySelector('td button')); return `${cs.opacity}:${cs.filter}`; });
    expect(liveBadge === '1:none', `a live status badge next to it is full and coloured (${liveBadge})`);
    expect(foreign && own && foreign.buttons >= own.buttons - 1, `the row keeps its buttons (${foreign && foreign.buttons} vs ${own && own.buttons} in her own project)`);
    // the „add a task“ line is live in the boss's project too: a collaborator adds her own task (17 Dec 2026)
    const quick = await page.evaluate(() => [...document.querySelectorAll('input[placeholder^="Nový úkol do mapy projektu"]')].map((i) => ({ off: i.disabled || i.hasAttribute('data-denied') })));
    expect(quick.length === 2 && quick.every((q) => !q.off), `the „add a task“ line is live under both projects (${JSON.stringify(quick)})`);
    const lineOf = await page.evaluateHandle(() => {
      const rows = [...document.querySelectorAll('tr')];
      const head = rows.findIndex((r) => (r.innerText || '').includes('Certifikace ISO'));
      return rows.slice(head + 1).map((r) => r.querySelector('input[placeholder^="Nový úkol do mapy projektu"]')).find(Boolean) || null;
    });
    writes.length = 0;
    if (lineOf.asElement()) { await lineOf.asElement().type('Objednat audit'); await page.keyboard.press('Enter'); }
    const added = await (async () => { for (let i = 0; i < 30; i++) { const m = (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token })).json; const n = m.nodes.find((x) => x.data && x.data.title === 'Objednat audit'); if (n) return n; await sleep(200); } return null; })();
    expect(!!added && added.data.owner === lucie.email && !added.data.deadline && writes.some((w) => /node-add/.test(w)),
      `typed into the line of the boss's project, the task is stored as hers, without a due date (${added && JSON.stringify({ owner: added.data.owner, deadline: added.data.deadline })}; ${writes.join(' | ')})`);
    if (added) { // the boss tidies up: the next parts count the steps of the project
      const cur = (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token })).json;
      await api('PATCH', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token, body: { nodes: cur.nodes.filter((n) => n.id !== added.id), edges: cur.edges.filter((e) => e.target !== added.id), base_updated: cur.updated } });
      await page.reload({ waitUntil: 'networkidle2' });
      await sleep(2500);
    }
    for (const [what, sel] of [['status badge', '[data-denied="status"]'], ['sub-goal', '[data-denied="addChild"]'], ['stash', '[data-denied="defer"]'], ['plan', '[data-denied="plan"]'], ['icon', '[data-denied="icon"]']]) {
      writes.length = 0;
      const clicked = await clickIn(page, 'Zapis rozhodnuti', sel);
      await sleep(700);
      expect(clicked && writes.length === 0, `click on the greyed ${what}: nothing sent (${writes.join(' | ') || 'no write'})`);
    }
    expect(await waitToast(page, new RegExp(WHY_OTHER.slice(0, 40))), 'the clicks said why');
    const dialogs = await page.evaluate(() => document.querySelectorAll('[role="dialog"]').length);
    expect(dialogs === 0, 'no window opened (no confirmation, no new sub-goal)');
    // her own status in the row works
    writes.length = 0;
    const row = await rowHandle(page, 'Vyber poradce');
    const badge = await row.asElement().$('td button');
    await badge.click();
    await sleep(1500);
    const after = (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token })).json;
    expect(after.nodes.find((n) => n.id === 'L1').data.status === 'in_progress', `her own status changes from the row (${writes.filter((w) => /node-update/.test(w)).length} × targeted route)`);
  }

  console.log('== 3) Tasks › step window ==');
  {
    const open = async (title) => {
      const row = await rowHandle(page, title);
      await row.asElement().hover();
      const pencil = (await row.asElement().$('button[title^="Upravit úkol"]')) || (await row.asElement().$('button[title="Otevřít úkol"]'));
      await pencil.click();
      await page.waitForSelector('[role="dialog"]', { timeout: 8000 });
      await sleep(700);
      return page.evaluate(() => {
        const d = document.querySelector('[role="dialog"]');
        return {
          note: (d.querySelector('[data-testid="node-limited-note"]') || {}).innerText || '',
          inputs: d.querySelectorAll('input[type="text"], input:not([type]), textarea').length,
          statusDenied: d.querySelectorAll('[data-denied="status"]').length,
          statusTitle: (d.querySelector('[data-denied="status"]') || {}).title || '',
          deadline: (d.querySelector('[data-testid="node-simple-deadline"]') || {}).innerText || '',
          owner: (d.querySelector('[data-testid="node-simple-owner"]') || {}).innerText || '',
          picker: ([...d.querySelectorAll('button')].find((b) => b.id && /deadline/.test(b.id)) || {}).innerText || '',
          save: [...d.querySelectorAll('button')].some((b) => /^Uložit$/.test((b.innerText || '').trim())),
          addLink: [...d.querySelectorAll('button')].some((b) => /Přidat odkaz|Nahrát/.test(b.innerText || '')),
          text: d.innerText,
        };
      });
    };
    const close = async () => { await page.keyboard.press('Escape'); await sleep(500); };
    const w = await open('Vyber poradce');
    expect(w.note === WHY, `the window says why it is the short one: „${w.note}“`);
    // REGRESSION of wave 1: the short window showed "2026-12-11" and the assignee's address
    expect(w.deadline === csDay(inDays(0)) && !/\d{4}-\d{2}-\d{2}/.test(w.text), `the due date is in the local shape, not ISO: „${w.deadline}“ (expected ${csDay(inDays(0))})`);
    expect(w.owner === 'Lucie Marková' && !/lucie@perm\.cz/.test(w.text), `the assignee is shown by name, not by address: „${w.owner}“`);
    expect(!w.save && !w.addLink, 'no „Save“ and no „Add link“ — nothing that the server would refuse (title, description, assignee, attachments)');
    expect(w.statusDenied === 0, 'the status of her own step is active');
    expect(/Vyber poradce/.test(w.text), 'the assignment is readable');
    writes.length = 0;
    const done = await page.evaluateHandle(() => [...document.querySelectorAll('[role="dialog"] button')].find((b) => (b.innerText || '').trim() === 'Hotovo') || null);
    await done.asElement().click();
    await sleep(1500);
    let after = (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token })).json;
    expect(after.nodes.find((n) => n.id === 'L1').data.status === 'done' && writes.every((x) => /node-status/.test(x)), `the status of her own step is saved from the window (${writes.join(' | ')})`);
    // a comment goes through
    const area = await page.$('[role="dialog"] input[placeholder*="oment"], [role="dialog"] textarea[placeholder*="oment"]');
    if (area) { await area.type('Komentar od Lucie'); await page.keyboard.press('Enter'); await sleep(1500); }
    const comments = (await api('GET', `/api/collections/comments/records?filter=${encodeURIComponent(`goalmap="${iso.id}"`)}`, { token: boss.token })).json;
    expect(!!area && comments.totalItems >= 1, `a comment written in the window is saved (${comments.totalItems})`);
    await close();
    const f = await open('Zapis rozhodnuti');
    expect(f.statusDenied === 3 && f.note === WHY_OTHER, `somebody else's step: the three status buttons are greyed and the note says it is not hers (${f.statusDenied}, „${f.note}“)`);
    expect(both(f.statusTitle, WHY_OTHER), `the greyed status says what it is and why not: „${f.statusTitle.replace('\n', ' ⏎ ')}“`);
    expect(f.deadline === csDay(inDays(3)) && f.owner === 'tomas@perm.cz', `date in the local shape; an account WITHOUT a name stays an address („${f.deadline}“, „${f.owner}“)`);
    writes.length = 0;
    const st = await page.$('[role="dialog"] [data-denied="status"]');
    await st.click();
    await sleep(700);
    expect(writes.length === 0, `click on a greyed status sends nothing (${writes.join(' | ') || 'no write'})`);
    after = (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token })).json;
    expect(after.nodes.find((n) => n.id === 'T1').data.status === 'todo', 'Tomáš\'s step did not change');
    await close();
    const o = await open('Muj vlastni krok');
    expect(o.note === '' && o.save && o.inputs >= 1, 'in her own project the full window with „Save“ opens, as before');
    expect(o.picker === w.deadline, `the short window writes the day exactly as the full window's date field does („${o.picker}“ = „${w.deadline}“)`);
    await close();
    await api('POST', '/api/kb/node-status', { token: lucie.token, body: { mapId: iso.id, nodeId: 'L1', status: 'todo' } });
  }

  console.log('== 4) lite (phone) ==');
  {
    const phone = await H.browser({ mobil: true, konzole: false });
    const pw = watch(phone.page);
    await signIn(phone.page, lucie, `${inst.base}/lite`);
    await sleep(1200);
    const mine = await rowState(phone.page, 'Vyber poradce');
    const own = await rowState(phone.page, 'Muj vlastni krok');
    expect(mine && mine.denied.length === 0, `lite: nothing is greyed on her step from the boss's project — the plan is hers (${mine && mine.denied.join(',')})`);
    expect(own && own.denied.length === 0, 'lite: her own project has nothing greyed');
    // the quick add offers the project she collaborates on (her new task is her own — Richard 17 Dec 2026)
    const plus = await phone.page.$('[data-testid="lite-pridat"]');
    let offered = null;
    if (plus) {
      await plus.tap();
      await phone.page.waitForFunction(() => document.querySelectorAll('[data-testid="lite-rychle-pridani"] select option').length > 1, { timeout: 8000 }).catch(() => {});
      offered = await phone.page.evaluate(() => [...document.querySelectorAll('[data-testid="lite-rychle-pridani"] select option')].map((o) => (o.textContent || '').trim()));
      // a due date there is not hers to set: the form stays open and says why (the server's reason, not "failed")
      await phone.page.select('[data-testid="lite-rychle-pridani"] select', iso.id);
      await phone.page.type('[data-testid="lite-rychle-pridani"] input:not([type="date"])', 'Lucie z telefonu');
      const setDate = (v) => phone.page.evaluate((v) => {
        const el = document.querySelector('[data-testid="lite-rychle-pridani"] input[type="date"]');
        if (!el) return false; // the form is gone (it closed after a save)
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      }, v);
      await setDate(inDays(3));
      await phone.page.click('[data-testid="lite-rychle-pridani"] button[type="submit"]');
      const why = await phone.page.waitForFunction(() => document.querySelector('[data-testid="lite-rychle-pridani"] .text-destructive')?.innerText || '', { timeout: 8000 })
        .then((h) => h.jsonValue(), () => '');
      expect(/bez termínu|without a due date/.test(why), `lite: a due date in the boss's project is refused with the reason, the form stays open (${why})`);
      // and she adds it without a due date: the form sends `deadline: ""` — an empty value sets nothing
      if (await setDate('')) {
        await phone.page.click('[data-testid="lite-rychle-pridani"] button[type="submit"]');
        await phone.page.waitForFunction(() => !document.querySelector('[data-testid="lite-rychle-pridani"]'), { timeout: 8000 }).catch(() => {});
      }
      await sleep(400);
    }
    expect(!!offered && offered.includes('Certifikace ISO') && offered.includes('Lucie vlastni'), `lite: the quick add offers the project she collaborates on next to her own (${JSON.stringify(offered)})`);
    const fromPhone = await (async () => {
      for (let i = 0; i < 30; i++) {
        const m = (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token })).json;
        const n = (m.nodes || []).find((x) => x.data && x.data.title === 'Lucie z telefonu');
        if (n) return n;
        await sleep(200);
      }
      return null;
    })();
    expect(!!fromPhone && fromPhone.data.owner === lucie.email && !fromPhone.data.deadline,
      `lite: her quick add lands in the boss's project, on her, without a due date (${fromPhone ? JSON.stringify({ owner: fromPhone.data.owner, deadline: fromPhone.data.deadline, plannedOn: fromPhone.data.plannedOn }) : 'not stored'})`);
    if (fromPhone) { // the boss tidies up: the next parts count the steps of the project
      const cur = (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token })).json;
      await api('PATCH', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token, body: { nodes: cur.nodes.filter((n) => n.id !== fromPhone.id), edges: cur.edges.filter((e) => e.target !== fromPhone.id), base_updated: cur.updated } });
    }
    pw.length = 0;
    const levelCalls = [];
    phone.page.on('request', (rq) => { if (/goalmaps\/records\?/.test(rq.url()) && /shared_with_work/.test(decodeURIComponent(rq.url()))) levelCalls.push(rq.url()); });
    await phone.page.reload({ waitUntil: 'networkidle2' });
    await sleep(1200);
    expect(levelCalls.length === 1, `lite reads the levels with ONE request for the screen, not one per row (${levelCalls.length})`);
    await phone.page.close();
  }

  console.log('== 5) the owner: nothing greyed ==');
  const bossPage = await novaStranka();
  const bw = watch(bossPage);
  await H.appDialogy(bossPage);
  await signIn(bossPage, boss, `${inst.base}/tasks`);
  await sleep(1500);
  {
    const any = await bossPage.evaluate(() => document.querySelectorAll('[data-denied]').length);
    expect(any === 0, `the owner sees no greyed control in the table (${any})`);
    expect(!!(await rowState(bossPage, 'Zapis rozhodnuti')), 'and the table really shows the steps');
  }

  console.log('== 6) x7-2: stash whose map write fails never loses the text ==');
  {
    // the forged answer carries MY text — the suite must not judge its own input as the app's
    let forge = null; const seen = []; // forge = null (real) | a status (0 = the connection is cut)
    let routeOnly = false; // forge the targeted route alone (the whole-project PATCH goes to the server)
    let coded = null; // the body of a refusal the route itself would send ({ error, code })
    const patches = []; // whole-project writes that were attempted
    await bossPage.setRequestInterception(true);
    bossPage.on('request', (rq) => {
      // the write of the map: the targeted route, and the whole-project PATCH the client falls
      // back to when the route answers a bare 404 (an older server)
      const isSave = (rq.method() === 'PATCH' && /\/api\/collections\/goalmaps\/records\//.test(rq.url()))
        || (rq.method() === 'POST' && /\/api\/kb\/node-update$/.test(rq.url()));
      const isRoute = rq.method() === 'POST';
      if (isSave && !isRoute) patches.push(rq.url());
      if (isSave && routeOnly && !isRoute) { seen.push('real'); rq.continue().catch(() => {}); return; }
      if (isSave) seen.push(forge === null ? 'real' : `forged ${forge}`);
      if (isSave && forge !== null && coded) { rq.respond({ status: forge, contentType: 'application/json', body: JSON.stringify(coded) }).catch(() => {}); return; }
      if (isSave && forge === 0) { rq.abort('connectionfailed').catch(() => {}); return; }
      if (isSave && forge !== null) { rq.respond({ status: forge, contentType: 'application/json', body: JSON.stringify({ status: forge, message: forge === 404 ? 'The requested resource wasn\'t found.' : 'Something went wrong while processing your request.', data: {} }) }).catch(() => {}); return; }
      rq.continue().catch(() => {});
    });
    const ideas = async () => (await api('GET', '/api/collections/buffer_nodes/records', { token: boss.token })).json;
    const stepInMap = async () => (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token })).json.nodes.some((n) => n.id === 'F1');
    const stashClick = () => clickIn(bossPage, 'Odkladany krok', 'button[title="Odložit do zásobníku"]');
    const ideasBefore = (await ideas()).totalItems;

    // a) the server says NO (4xx): the step certainly stayed → the idea just created is taken back
    forge = 404; bw.length = 0;
    expect(await stashClick(), 'the owner clicks „Odložit do zásobníku“ and confirms (the map write is refused, 404)');
    expect(await waitToast(bossPage, /Odložení se nepovedlo/, 10000), 'the failure is announced: „Odložení se nepovedlo“');
    let t = (await toasts(bossPage)).find((x) => /Odložení se nepovedlo/.test(x)) || '';
    expect(/Tato položka už neexistuje, nebo k ní nemáte přístup/.test(t) && !/requested resource/.test(t), `with a Czech reason, not PocketBase's English: „${t}“`);
    await sleep(1500);
    expect(seen.includes('forged 404'), 'the map write really was refused (forged 404)');
    expect((await ideas()).totalItems === ideasBefore, `refused → no idea is left in the buffer (${ideasBefore} → ${(await ideas()).totalItems})`);
    expect(bw.some((w) => /^DELETE \/api\/collections\/buffer_nodes\/records\//.test(w)), 'the idea was created first and then taken back (the text existed at every moment)');
    expect(await stepInMap(), 'the step stays in the map');
    await sleep(5500); // let the failure message leave

    // a2) the ROUTE itself refuses (its own answer with a code): the same — the idea is taken
    //     back, and the refusal is NOT tried again through the whole-project path
    for (const [status, code] of [[400, 'refused'], [409, 'map_conflict'], [403, 'no_write_access']]) {
      forge = status; coded = { error: 'Tohle teď nejde.', code }; bw.length = 0; patches.length = 0; seen.length = 0;
      expect(await stashClick(), `the same click, the route answers ${status} "${code}"`);
      expect(await waitToast(bossPage, /Odložení se nepovedlo/, 10000), '…the failure is announced as a failed stash');
      await sleep(1500);
      expect(seen.includes(`forged ${status}`) && patches.length === 0, `…the refusal is final: no whole-project write follows (${patches.length})`);
      expect((await ideas()).totalItems === ideasBefore && bw.some((w) => /^DELETE \/api\/collections\/buffer_nodes\/records\//.test(w)), '…and the idea just created is taken back');
      expect(await stepInMap(), '…the step stays in the map');
      await sleep(5500);
    }
    coded = null;

    // b) the server FAILED (5xx): nobody knows whether the write arrived → the idea is kept
    forge = 500; bw.length = 0;
    expect(await stashClick(), 'the same click, the map write fails on the server (500)');
    expect(await waitToast(bossPage, /Uložení do mapy se nepovedlo/, 10000), 'the failure is announced as a failed save of the map: „Uložení do mapy se nepovedlo“');
    t = (await toasts(bossPage)).find((x) => /Uložení do mapy se nepovedlo/.test(x)) || '';
    expect(/Na serveru se něco pokazilo/.test(t) && !/Something went wrong/.test(t), `with a Czech reason: „${t}“`);
    expect(/Odloženo do zásobníku: Odkladany krok/.test(t), 'and the message says where the text is now: „Odloženo do zásobníku: Odkladany krok“');
    expect(!(await toasts(bossPage)).some((x) => /Odložení se nepovedlo/.test(x)), 'it does not claim that the stash failed (the idea exists)');
    await sleep(1500);
    let now = await ideas();
    expect(seen.includes('forged 500') && now.totalItems === ideasBefore + 1 && now.items.filter((i) => i.title === 'Odkladany krok').length === 1, `server failure → the idea STAYS in the buffer (${ideasBefore} → ${now.totalItems})`);
    expect(!bw.some((w) => /^DELETE /.test(w)), `nothing was deleted (${bw.filter((w) => /^DELETE /.test(w)).join(' | ') || 'no delete'})`);
    await sleep(5500);

    // c) NO ANSWER (the connection is cut): the same — rather a duplicate than a lost text
    forge = 0; bw.length = 0;
    expect(await stashClick(), 'the same click, the connection is cut');
    expect(await waitToast(bossPage, /Uložení do mapy se nepovedlo/, 10000), 'announced the same way');
    t = (await toasts(bossPage)).find((x) => /Uložení do mapy se nepovedlo/.test(x)) || '';
    expect(/Server neodpověděl/.test(t) && /Odloženo do zásobníku: Odkladany krok/.test(t), `the reason is „no answer“ and the idea is named: „${t}“`);
    await sleep(1500);
    now = await ideas();
    expect(seen.includes('forged 0') && now.totalItems === ideasBefore + 2 && !bw.some((w) => /^DELETE /.test(w)), `no answer → the idea STAYS too (${ideasBefore} → ${now.totalItems})`);
    expect(await stepInMap(), 'the step is still in the map (the forged failures never reached the server)');
    await sleep(5500);

    // d) a server WITHOUT the route (a bare 404 on it alone): the old whole-project path does
    //    the stash — one more idea, the step is gone (the route's own success: ui-row-action-fresh)
    forge = 404; routeOnly = true; patches.length = 0; seen.length = 0;
    expect(await stashClick(), 'the same click against a server without the route');
    expect(await waitToast(bossPage, /^Úkol „Odkladany krok“ odložen do zásobníku/, 10000), 'the stash is confirmed, by the name of the task');
    await sleep(800);
    now = await ideas();
    expect(now.totalItems === ideasBefore + 3, `exactly one more idea exists (${ideasBefore + 2} → ${now.totalItems})`);
    expect(!(await stepInMap()), 'and the step left the map');
    expect(seen.includes('forged 404') && patches.length === 1, `through the old path: the route answered 404, one whole-project write followed (${patches.length})`);
    await bossPage.setRequestInterception(false);
  }
  await bossPage.close();

  console.log('== 7) x7-5: map editor, collaborator ==');
  {
    writes.length = 0;
    await page.goto(`${inst.base}/map/${iso.id}`, { waitUntil: 'networkidle2' });
    await sleep(2500);
    const badges = await page.evaluate(() => [...document.querySelectorAll('.react-flow__node')].map((n) => ({
      text: (n.innerText || '').replace(/\s+/g, ' ').slice(0, 60),
      denied: !!n.querySelector('[data-denied="status"]'),
      title: (n.querySelector('[data-denied="status"]') || {}).title || '',
    })));
    const foreign = badges.find((b) => /Zapis rozhodnuti/.test(b.text));
    const mine = badges.find((b) => /Vyber poradce/.test(b.text));
    expect(!!foreign && foreign.denied && both(foreign.title, WHY_OTHER), `the status badge of Tomáš's step is greyed, says what it is and why not (${JSON.stringify(foreign)})`);
    expect(!!mine && !mine.denied, 'the badge of her own step is active');
    const b = await page.$('.react-flow__node [data-denied="status"]');
    if (b) await b.click();
    await sleep(900);
    expect(!writes.some((w) => /node-(status|update)/.test(w)), `a click on the greyed badge asks the server nothing (${writes.join(' | ') || 'no write'})`);
  }

  console.log('== 7b) "my work" on Tasks = the rule of the map editor and the server ==');
  {
    // Tomáš's step; Lucie gets a TASK hung on it. The server (`nodeIsMine`) and the map editor count
    // that as her work — Tasks used to compare the step's assignee alone and greyed her status.
    await page.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' });
    await sleep(2500);
    const before = await rowState(page, 'Krok s ukolem');
    expect(before && before.denied.join(',') === 'addChild,assign,defer,icon,plan,status' && before.titles.every((t) => both(t, WHY_OTHER)), `control: without the task Tomáš's step is not hers — the status is greyed (${before && before.denied.join(',')})`);
    // task records are no longer created by the app (the steps carry the work) — older data has them,
    // so the record is put in by the superuser, like the other suites do
    const su = await inst.superuser();
    const tk = await api('POST', '/api/collections/tasks/records', { token: su, body: { title: 'Lucie pomaha Tomasovi', status: 'todo', map: iso.id, node_id: 'K1', owner: boss.id, owner_email: boss.email, assignee_email: lucie.email } });
    expect(tk.status === 200 && tk.json.node_id === 'K1', `a task for Lucie hangs on Tomáš's step (${tk.status})`);
    const mapNow = (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token })).json;
    expect(mapNow.nodes.find((n) => n.id === 'K1').data.owner === tomas.email, 'premise: the step itself still belongs to Tomáš');
    await page.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' });
    await sleep(2500);
    const after = await rowState(page, 'Krok s ukolem');
    expect(after && after.denied.join(',') === 'addChild,assign,defer,icon', `with her task on it the STATUS and the PLAN of the step are active, the rest stays greyed (${after && after.denied.join(',')})`);
    expect(after && after.titles.length === 4 && after.titles.every((t) => both(t, WHY)), 'and the reason of the greyed rest is the one about her own work');
    const foreign = await rowState(page, 'Zapis rozhodnuti');
    expect(foreign && foreign.denied.includes('status'), 'Tomáš\'s other step (no task of hers) keeps the status greyed');
    // the click goes through — the server agrees with the client
    writes.length = 0;
    const row = await rowHandle(page, 'Krok s ukolem');
    await (await row.asElement().$('td button')).click();
    await sleep(1500);
    const st = (await api('GET', `/api/collections/goalmaps/records/${iso.id}`, { token: boss.token })).json.nodes.find((n) => n.id === 'K1').data.status;
    expect(st === 'in_progress' && writes.some((w) => /node-update/.test(w)), `her click changes the status of the step on the server (${st}; ${writes.join(' | ') || 'no write'})`);
    expect(!(await toasts(page)).some((x) => /nepovedl|nepodařil/i.test(x)), 'no failure message');
    // the step window opened from the row says the same
    const row2 = await rowHandle(page, 'Krok s ukolem');
    await row2.asElement().hover();
    await (await row2.asElement().$('button[title="Otevřít úkol"]')).click();
    await page.waitForSelector('[role="dialog"]', { timeout: 8000 });
    await sleep(700);
    const win = await page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); return { statusDenied: d.querySelectorAll('[data-denied="status"]').length, note: (d.querySelector('[data-testid="node-limited-note"]') || {}).innerText || '' }; });
    expect(win.statusDenied === 0 && win.note === WHY, `the step window: status active, the note is the one about her own work (${JSON.stringify(win)})`);
    await page.keyboard.press('Escape');
    await sleep(400);
  }

  console.log('== 8) locked instance ==');
  {
    inst.pause();
    const locked = await H.startInstance({ slug: 'ui-step-perms-lock', volume: inst.volume, env: { KB_UVODNI_MAPA: 0, KB_PREDPLATNE_SKONCILO: 1 } });
    api = locked.api;
    const LOCK = 'Předplatné skončilo — data jsou v bezpečí, zápis je pozastavený';
    const lp = await novaStranka();
    const lw = watch(lp);
    await signIn(lp, lucie, `${locked.base}/`);
    await sleep(800);
    const strip = await lp.evaluate((s) => [...document.querySelectorAll('[role="status"]')].some((el) => (el.innerText || '').includes(s)), LOCK);
    expect(strip, 'Home shows the strip with the reason');
    const own = await rowState(lp, 'Muj vlastni krok');
    expect(own && own.denied.join(',') === 'done,focus,plan', `even in her own project the row actions are greyed (${own && own.denied.join(',')})`);
    expect(own && own.titles.every((t) => both(t, LOCK)), `and they say what they do + the same sentence as the strip („${own && own.titles[0].replace('\n', ' ⏎ ')}“)`);
    lw.length = 0;
    await clickIn(lp, 'Muj vlastni krok', '[data-denied="done"]');
    await sleep(700);
    expect(lw.length === 0, `a click on the greyed „done“ sends nothing (${lw.join(' | ') || 'no write'})`);
    await lp.goto(`${locked.base}/tasks`, { waitUntil: 'networkidle2' });
    await sleep(2500);
    const row = await rowState(lp, 'Muj vlastni krok');
    expect(row && row.denied.includes('status') && row.denied.includes('plan') && row.denied.includes('addChild'), `Tasks: the row of her own project is greyed too (${row && row.denied.join(',')})`);
    await lp.goto(`${locked.base}/map/${moje.id}`, { waitUntil: 'networkidle2' });
    await sleep(2500);
    const stripMap = await lp.evaluate((s) => [...document.querySelectorAll('[role="status"]')].some((el) => (el.innerText || '').includes(s)), LOCK);
    expect(stripMap, 'the map editor shows the strip with the reason too');
  }
}, { nazev: 'UI STEP PERMISSIONS' });
