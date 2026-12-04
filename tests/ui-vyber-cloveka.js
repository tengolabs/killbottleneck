// UI e2e: ONE picker of a person, ONE name (analysis 5, x5-4 = c3-7, c3-2, c5-2, c3-3, c8-11).
// A person used to be chosen by eight different controls — once by name, once by address, with
// or without search, and only some of them asked before work went to somebody without access.
// Now every place opens the same list (components/shared/PersonPicker.jsx, data lib/people.js):
//   · the NAME is the main text (the address only where two people share a name)
//   · me first and marked, then by name; the same people in the same order for the same situation
//   · typing a name (accents or not) or an address finds the person
//   · the choice reaches the server
//   · somebody without access to the project → the SAME question from every place that assigns work
//   · who is away is marked where work is assigned and where people are invited to a day
// Places: 1) map › task window  2) Tasks › row  3) Tasks › task window  4) Tasks › filter
//         5) map › Share  6) calendar › event invitees  7) Administration › deputy  8) › delete a member
// Real clicks. On an image without the unified picker the suite fails (no such list).
const H = require('./_harness');
const C = require('./_clovek');
const { expect, sleep, PW } = H;

const day = (n) => { const d = new Date(Date.now() + n * 86400000); return d.toLocaleDateString('en-CA'); };

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-vyber-cloveka', env: { KB_UVODNI_MAPA: 0 } });
  const api = inst.api;
  const reg = async (email, full_name) => {
    await api('POST', '/api/collections/users/records', { body: Object.assign({ email, password: PW, passwordConfirm: PW, language: 'cs' }, full_name ? { full_name } : {}) });
    const r = await api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: PW } });
    return { token: r.json.token, record: r.json.record, id: r.json.record.id, email, name: full_name || email };
  };
  const sef = await reg('sef@vyber.cz', 'Šimon Šéf'); // the first account = administrator
  const lucie = await reg('lucie@vyber.cz', 'Lucie Marková'); // no access to the project; away today
  const petr = await reg('petr@vyber.cz', 'Petr Svoboda'); // collaborates
  const jana = await reg('jana@vyber.cz', 'Jana Dvořáková'); // reads
  const jan1 = await reg('jan.novak@vyber.cz', 'Jan Novák'); // two people with the same name
  const jan2 = await reg('novak.jan@vyber.cz', 'Jan Novák');
  const adam = await reg('adam@vyber.cz'); // an account without a name stays an address
  const team = [sef, lucie, petr, jana, jan1, jan2, adam];
  const nameOf = Object.fromEntries(team.map((u) => [u.email, u.name]));

  const contact = (await api('POST', '/api/collections/external_contacts/records', { token: sef.token, body: { name: 'Elektro Vaněk', owner: sef.id, private: false } })).json;
  const EXT = `ext-${String(contact.id).toLowerCase()}@kontakt.invalid`;
  expect(!!contact.id, 'premise: an external contact exists');

  const node = (id, title, x, data) => ({ id, type: 'goalNode', position: { x, y: 260 }, data: Object.assign({ title, status: 'todo', nodeType: 'normal', description: '', color: '', deadline: '', goalType: '', apexText: '' }, data || {}) });
  const nodes = [node('K1', 'Objednat kovani', 0, { owner: jana.email }), node('K2', 'Zamerit kuchyn', 320), node('K3', 'Vybrat obklady', 640), node('K4', 'Sepsat rozpocet', 960)];
  const map = (await api('POST', '/api/collections/goalmaps/records', { token: sef.token, body: {
    title: 'Rekonstrukce bytu', owner: sef.id, owner_email: sef.email,
    nodes: [{ id: 'R', type: 'apexNode', position: { x: 480, y: 0 }, data: { nodeType: 'apex', apexText: 'Rekonstrukce bytu', title: '', status: 'todo' } }].concat(nodes),
    edges: nodes.map((n) => ({ id: `e-${n.id}`, source: 'R', target: n.id })),
  } })).json;
  expect(!!map.id, 'premise: the project exists');
  for (const [who, permission] of [[petr, 'work'], [jana, 'read']]) {
    const r = await api('POST', '/api/kb/share', { token: sef.token, body: { action: 'share', mapId: map.id, email: who.email, permission, quiet: true } });
    expect(r.status === 200, `premise: ${who.name} has the project shared as „${permission}“ (${r.status})`);
  }
  // Lucie is away today and two more days (an absence calendar without approval)
  {
    let r = await api('POST', '/api/kb/calendars/save', { token: sef.token, body: { name: 'Nepritomnosti', kind: 'absence' } });
    expect(r.status === 200, `premise: an absence calendar (${r.status})`);
    r = await api('POST', '/api/kb/events/save', { token: sef.token, body: { title: 'Dovolena', day: day(0), end_day: day(2), calendar: 'Nepritomnosti', participants: [lucie.email] } });
    expect(r.status === 200, `premise: Lucie's time off is in it (${r.status} ${(r.json && r.json.error) || ''})`);
    r = await api('GET', `/api/kb/away?from=${day(0)}&to=${day(0)}`, { token: sef.token });
    expect((r.json.away || []).some((a) => a.email === lucie.email), 'premise: the server says Lucie is away today');
  }
  const mapNow = async () => (await api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: sef.token })).json;
  const ownerOf = async (id) => (((await mapNow()).nodes.find((n) => n.id === id) || {}).data || {}).owner || '';

  const { page } = await H.browser({ viewport: { width: 1900, height: 1000 }, konzole: false });
  const questions = [];
  let answer = true;
  await H.appDialogy(page, (d) => { questions.push(d.text); return answer; });
  await page.evaluateOnNewDocument((t, rec) => {
    localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: rec }));
    localStorage.setItem('kb-lang', 'cs');
  }, sef.token, sef.record);

  // the order every list must have: me first, then by name (the same comparison the browser uses), then by address
  const sorted = (emails, me) => page.evaluate((list, names, mine) => [...list].sort((a, b) => ((b === mine) - (a === mine))
    || names[a].localeCompare(names[b], undefined, { sensitivity: 'base' }) || a.localeCompare(b)), emails, nameOf, me);

  // ---- one check of an open list, the same for every place ----
  // people = the addresses the place must offer (team members); ext = offers the external contact;
  // away = Lucie must be marked as away; root = the list (popover, or the checklist in place)
  const lists = {};
  const checkList = async (place, { people, ext = false, away = null, root = C.LIST, grouped = false }) => {
    const rows = await C.nabidka(page, root);
    if (!expect(Array.isArray(rows) && rows.length > 0, `${place}: the list of people opened (${rows ? rows.length : 'no list'})`)) return null;
    const members = rows.filter((r) => r.kind === 'member');
    lists[place] = rows.map((r) => r.email);
    // names, not addresses
    const raw = members.filter((r) => nameOf[r.email] !== r.email && (/@/.test(r.name) || r.name !== nameOf[r.email]));
    expect(raw.length === 0, `${place}: every person is shown by name (${members.map((r) => r.name).join(', ')})`);
    // the address only where it tells two equal names apart
    const hinted = members.filter((r) => r.hint).map((r) => r.email).sort().join(',');
    const twins = [jan1.email, jan2.email].filter((e) => people.includes(e)).sort();
    expect(hinted === (twins.length === 2 ? twins.join(',') : ''), `${place}: the address is shown small only for the two „Jan Novák“ (${hinted || 'nobody'})`);
    // the same people
    const got = members.map((r) => r.email);
    expect(JSON.stringify([...got].sort()) === JSON.stringify([...people].sort()), `${place}: offers exactly the expected people (${got.length} of ${people.length})`);
    // the same order: me first, then by name — inside every group
    const groups = grouped ? [...new Set(members.map((r) => r.group))] : [''];
    let ordered = true;
    for (const g of groups) {
      const part = members.filter((r) => !grouped || r.group === g).map((r) => r.email);
      if (JSON.stringify(part) !== JSON.stringify(await sorted(part, sef.email))) ordered = false;
    }
    expect(ordered, `${place}: me first, then by name (${got.map((e) => nameOf[e].split(' ')[0]).join(' · ')})`);
    const me = members.filter((r) => r.me).map((r) => r.email).join(',');
    expect(me === (people.includes(sef.email) ? sef.email : ''), `${place}: „já“ marks me and nobody else (${me || 'nobody'})`);
    expect(rows.some((r) => r.kind === 'external' && r.name === 'Elektro Vaněk') === ext, `${place}: the external contact is ${ext ? 'offered by its name' : 'not offered'}`);
    if (away !== null) {
      const marked = rows.filter((r) => r.away).map((r) => r.email).join(',');
      expect(marked === (away && people.includes(lucie.email) ? lucie.email : ''), `${place}: who is away is marked — ${away ? 'Lucie' : 'nobody'} (${marked || 'nobody'}${away ? ` „${(rows.find((r) => r.away) || {}).away || ''}“` : ''})`);
    }
    // search: by name, without accents, by address; nothing found says so
    if (people.includes(lucie.email)) {
      const found = async (q) => { await C.hledej(page, q, root); return ((await C.nabidka(page, root)) || []).map((r) => r.email).join(','); };
      const byName = await found('Marková'); const plain = await found('markova'); const byMail = await found('lucie@vyb');
      expect(byName === lucie.email && plain === lucie.email && byMail === lucie.email, `${place}: typing „Marková“, „markova“ or „lucie@vyb“ finds Lucie (${byName} | ${plain} | ${byMail})`);
      const none = await found('zzzqqq');
      const said = await page.evaluate((sel) => ((document.querySelector(`${sel} [data-person-empty]`) || {}).textContent || ''), root === C.LIST ? C.LIST : '[data-person-checklist]');
      expect(none === '' && /Nikdo takový/.test(said), `${place}: a search that finds nobody says so („${said}“)`);
      await C.hledej(page, '', root);
    }
    return rows;
  };
  const everybody = team.map((u) => u.email);
  const without = (...out) => everybody.filter((e) => !out.includes(e));

  const openStep = async (title) => {
    // the task window of the map editor: double click on the card, the assignee is under "Zadání"
    const opened = await page.evaluate((t) => {
      const h = [...document.querySelectorAll('.react-flow__node h3')].find((x) => (x.innerText || '').includes(t));
      if (!h) return false;
      h.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      return true;
    }, title);
    if (!opened) return false;
    await page.waitForSelector('[data-cat="assignment"], [id$="owner"][role="combobox"]', { timeout: 10000 }).catch(() => {});
    if (!(await page.$('[id$="owner"][role="combobox"]')) && (await page.$('[data-cat="assignment"]'))) await page.click('[data-cat="assignment"]');
    await page.waitForSelector('[id$="owner"][role="combobox"]', { timeout: 10000 }).catch(() => {});
    await sleep(400);
    return !!(await page.$('[id$="owner"][role="combobox"]'));
  };
  const closeDialogs = async () => { for (let i = 0; i < 3 && (await page.$('[role="dialog"]')); i++) { await page.keyboard.press('Escape'); await sleep(500); } };
  const rowOf = (title) => page.evaluateHandle((t) => {
    const leaf = [...document.querySelectorAll('tr span, tr p, tr div, tr button')].find((el) => el.children.length === 0 && (el.textContent || '').trim() === t);
    return leaf ? leaf.closest('tr') : null;
  }, title);
  const OWNER = '[id$="owner"][role="combobox"]';

  console.log('== 1) map › task window › Řešitel ==');
  await page.goto(`${inst.base}/map/${map.id}`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.querySelectorAll('.react-flow__node').length >= 5, { timeout: 45000 }).catch(() => {});
  await sleep(1500);
  let qMap = '';
  if (expect(await openStep('Zamerit kuchyn'), 'the task window opens with the assignee field')) {
    expect(await C.otevri(page, OWNER), 'the assignee field opens the list');
    const rows = await checkList('map window', { people: everybody, ext: true, away: true, grouped: true });
    const groupOf = Object.fromEntries((rows || []).map((r) => [r.email, r.group]));
    expect(groupOf[sef.email] === 'access' && groupOf[petr.email] === 'access' && groupOf[jana.email] === 'access' && groupOf[lucie.email] === 'others',
      `people are grouped by access to the project: owner, collaborator and reader inside, Lucie outside (${groupOf[lucie.email]})`);
    // a long list scrolls with the wheel although it lives in a window (a popover over a dialog)
    {
      const box = await page.$(`${C.LIST} [role="listbox"]`);
      const size = box ? await box.evaluate((el) => ({ h: el.clientHeight, all: el.scrollHeight })) : { h: 0, all: 0 };
      const r = box ? await box.boundingBox() : null;
      if (r) { await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.wheel({ deltaY: 400 }); await sleep(400); }
      const top = box ? await box.evaluate((el) => el.scrollTop) : 0;
      expect(size.all > size.h && top > 0, `the list is longer than its box and the wheel scrolls it (${size.h} of ${size.all} px, scrolled ${top})`);
    }
    // somebody without access: the question — answered "no" → nothing changes
    answer = false; questions.length = 0;
    expect(await C.klikni(page, lucie.email), 'Lucie (no access) is chosen');
    await sleep(900);
    qMap = questions[0] || '';
    expect(/^Lucie Marková nemá přístup k mapě „Rekonstrukce bytu"/.test(qMap) && !/@/.test(qMap), `the app asks before sharing and names her by NAME („${qMap.split('\n')[0]}“)`);
    const shown = await C.hodnota(page, OWNER);
    expect(shown && shown.value === '', `„no“ leaves the field as it was (${shown && shown.text})`);
    expect(!((await mapNow()).shared_with || []).includes(lucie.email), 'and the project was not shared');
    // a collaborator: no question, the field shows the name
    questions.length = 0;
    expect(await C.vyber(page, OWNER, petr.email), 'Petr (collaborator) is chosen');
    await sleep(500);
    const now = await C.hodnota(page, OWNER);
    expect(questions.length === 0 && now && now.text === 'Petr Svoboda', `no question, the field shows his name (${now && now.text}; questions ${questions.length})`);
    await page.evaluate(() => { const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => /^Uložit$/.test((x.innerText || '').trim())); if (b) b.click(); });
    await H.waitFor(async () => (await ownerOf('K2')) === petr.email, { timeout: 10000, popis: 'K2 owner on the server' }).catch(() => {});
    expect((await ownerOf('K2')) === petr.email, 'the choice is saved on the server (K2 → Petr)');
  }
  await closeDialogs();

  console.log('== 5) map › Share: the member list, and the picker knows the change at once (c5-2) ==');
  {
    const clicked = await page.evaluate(() => { const b = [...document.querySelectorAll('header button')].find((x) => (x.textContent || '').trim() === 'Sdílet'); if (!b) return false; b.click(); return true; });
    expect(clicked, 'the Share window opens');
    const SHARE = '[data-testid="share-member-select"]';
    await page.waitForSelector(SHARE, { timeout: 10000 }).catch(() => {});
    await sleep(600);
    if (expect(await C.otevri(page, SHARE), 'the member field opens the same list')) {
      await checkList('share', { people: without(sef.email, petr.email, jana.email), ext: false });
      expect(await C.klikni(page, jan1.email), 'Jan Novák (the first one) is chosen');
      const typed = await page.$eval('[role="dialog"] input[type="email"]', (i) => i.value);
      expect(typed === jan1.email, `the choice fills the e-mail field — the address IS the datum here (${typed})`);
      await page.evaluate(() => { const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => /Spolupracovat/.test(x.textContent || '')); if (b) b.click(); });
      await sleep(200);
      await page.evaluate(() => { const b = [...document.querySelectorAll('[role="dialog"] button')].find((x) => (x.textContent || '').trim() === 'Pozvat'); if (b) b.click(); });
      await H.waitFor(async () => ((await mapNow()).shared_with_work || []).includes(jan1.email), { timeout: 10000, popis: 'share on the server' }).catch(() => {});
      expect(((await mapNow()).shared_with_work || []).includes(jan1.email), 'the share is saved on the server (Jan Novák collaborates)');
    }
    await closeDialogs();
    // the same session, no reload: the assignee list must already know he has access
    if (await openStep('Vybrat obklady')) {
      await C.otevri(page, OWNER);
      const rows = (await C.nabidka(page)) || [];
      expect((rows.find((r) => r.email === jan1.email) || {}).group === 'access', 'right after sharing, the assignee list shows him among the people with access');
      questions.length = 0;
      await C.klikni(page, jan1.email);
      await sleep(700);
      expect(questions.length === 0, `choosing him asks nothing (${questions.length} questions)`);
    }
    await closeDialogs();
  }

  console.log('== 2) Tasks › row ==');
  await page.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.body.innerText.includes('Sepsat rozpocet'), { timeout: 20000 }).catch(() => {});
  await sleep(1500);
  let qRow = '';
  {
    const row = await rowOf('Sepsat rozpocet');
    const trigger = row.asElement() ? await row.asElement().$('[data-person-picker]') : null;
    if (expect(!!trigger, 'the row has the assignee circle') && expect(await C.otevri(page, trigger), 'the circle opens the list')) {
      await checkList('tasks row', { people: everybody, ext: true, away: true, grouped: true });
      answer = false; questions.length = 0;
      await C.klikni(page, lucie.email);
      await sleep(900);
      qRow = questions[0] || '';
      expect((await ownerOf('K4')) === '', '„no“ assigns nobody');
      // the external contact: no account, nothing to share — assigned straight away (c3-3)
      questions.length = 0;
      await C.vyber(page, await (await rowOf('Sepsat rozpocet')).asElement().$('[data-person-picker]'), EXT);
      await H.waitFor(async () => (await ownerOf('K4')) === EXT, { timeout: 8000, popis: 'K4 external' }).catch(() => {});
      const m = await mapNow();
      expect((await ownerOf('K4')) === EXT && questions.length === 0 && !(m.shared_with || []).some((e) => /kontakt\.invalid/.test(e)),
        `the external contact is assigned without a question and the project is not „shared“ with it (questions ${questions.length})`);
      // "yes": the project is shared as "collaborate" and the work is hers
      answer = true; questions.length = 0;
      await C.vyber(page, await (await rowOf('Sepsat rozpocet')).asElement().$('[data-person-picker]'), lucie.email);
      await H.waitFor(async () => (await ownerOf('K4')) === lucie.email, { timeout: 10000, popis: 'K4 Lucie' }).catch(() => {});
      const after = await mapNow();
      expect((await ownerOf('K4')) === lucie.email && (after.shared_with_work || []).includes(lucie.email), '„yes“ shares the project with her as a collaborator and assigns the task');
      const toast = await page.evaluate(() => [...document.querySelectorAll('[data-testid="toast-viewport"] > *')].map((el) => (el.innerText || '').replace(/\s+/g, ' ')).join(' | '));
      expect(/Lucie Marková teď mapu vidí/.test(toast) && !/lucie@vyber/.test(toast), `the message names her by name („${toast.slice(0, 90)}“)`);
      // asked once: now she has access
      questions.length = 0;
      await C.otevri(page, await (await rowOf('Zamerit kuchyn')).asElement().$('[data-person-picker]'));
      const rows = (await C.nabidka(page)) || [];
      expect((rows.find((r) => r.email === lucie.email) || {}).group === 'access', 'the next list shows her among the people with access');
      await C.zavri(page);
    }
  }

  console.log('== 3) Tasks › task window ==');
  let qWin = '';
  {
    const row = await rowOf('Vybrat obklady');
    await row.asElement().hover();
    const pencil = await row.asElement().$('button[title^="Upravit úkol"]');
    if (expect(!!pencil, 'the row has the pencil')) {
      await pencil.click();
      await page.waitForSelector('[role="dialog"]', { timeout: 8000 }).catch(() => {});
      await sleep(600);
      if (!(await page.$(OWNER)) && (await page.$('[data-cat="assignment"]'))) await page.click('[data-cat="assignment"]');
      await page.waitForSelector(OWNER, { timeout: 8000 }).catch(() => {});
      if (expect(await C.otevri(page, OWNER), 'the assignee field of the window opens the list')) {
        await checkList('tasks window', { people: everybody, ext: true, away: true, grouped: true });
        // somebody who already works in the project: no question (c3-2 — the window used to ask about everybody but the owner)
        questions.length = 0;
        await C.klikni(page, petr.email);
        await sleep(800);
        expect(questions.length === 0, `Petr collaborates → no question from the Tasks window (${questions.length})`);
        // somebody without access: the same question as from the map and from the row
        answer = false; questions.length = 0;
        await C.vyber(page, OWNER, adam.email);
        await sleep(900);
        qWin = questions[0] || '';
        answer = true;
      }
    }
    await closeDialogs();
  }
  {
    const strip = (q) => q.replace(/^.*? nemá přístup/, 'X nemá přístup');
    expect(!!qMap && !!qRow && !!qWin && strip(qMap) === strip(qRow) && strip(qRow) === strip(qWin),
      `the SAME question from the map window, the Tasks row and the Tasks window („${strip(qRow).split('\n')[0]}“)`);
    expect(/^adam@vyber\.cz nemá přístup/.test(qWin), 'an account without a name is asked about by its address');
    // the same situation (nothing changed in between) → the same people in the same order from the row and from the window
    await C.otevri(page, await (await rowOf('Vybrat obklady')).asElement().$('[data-person-picker]'));
    const again = ((await C.nabidka(page)) || []).map((r) => r.email);
    await C.zavri(page);
    expect(again.length > 0 && JSON.stringify(again) === JSON.stringify(lists['tasks window']), `the Tasks row and the Tasks window offer the same people in the same order (${again.length})`);
  }

  console.log('== 3b) Tasks › row of a leftover item (a `tasks` record of older data): the same list, the same question ==');
  {
    // the app no longer creates such records — older data has them, so the superuser puts one in
    const su = await inst.superuser();
    const tk = await api('POST', '/api/collections/tasks/records', { token: su, body: { title: 'Zbytkova polozka', status: 'todo', map: map.id, node_id: 'K1', owner: sef.id, owner_email: sef.email } });
    expect(tk.status === 200, `premise: a leftover item exists in the project (${tk.status})`);
    await page.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => document.body.innerText.includes('Zbytkova polozka'), { timeout: 20000 }).catch(() => {});
    await sleep(1500);
    const row = await rowOf('Zbytkova polozka');
    const trigger = row.asElement() ? await row.asElement().$('[data-person-picker]') : null;
    if (expect(!!trigger, 'the leftover item has the assignee circle') && expect(await C.otevri(page, trigger), 'which opens the same list')) {
      const rows = (await C.nabidka(page)) || [];
      expect((rows.find((r) => r.email === adam.email) || {}).group === 'others' && (rows.find((r) => r.email === petr.email) || {}).group === 'access', 'grouped by access to the project, as a task is');
      answer = true; questions.length = 0;
      await C.klikni(page, adam.email);
      const task = async () => (await api('GET', `/api/collections/tasks/records/${tk.json.id}`, { token: su })).json;
      await H.waitFor(async () => (await task()).assignee_email === adam.email, { timeout: 10000, popis: 'leftover item assigned' }).catch(() => {});
      expect(questions.length === 1 && questions[0] === qWin, `the same question as from the task window (${questions.length} asked)`);
      expect((await task()).assignee_email === adam.email && ((await mapNow()).shared_with_work || []).includes(adam.email), '„yes“ shares the project as „collaborate“ and the item is his');
    }
  }

  console.log('== 4) Tasks › filter by person ==');
  {
    const F = '[data-testid="tasks-filter-assignee"]';
    const start = await C.hodnota(page, F);
    expect(start && start.text === 'Kdokoli', `the closed filter says „Kdokoli“ (${start && start.text})`);
    if (expect(await C.otevri(page, F), 'the filter opens the same list')) {
      await checkList('tasks filter', { people: everybody, ext: true });
      const specials = await C.specialy(page);
      expect(specials.join('|') === 'Kdokoli|Nepřiřazené', `„Kdokoli“ and „Nepřiřazené“ stay on top (${specials.join('|')})`);
      await C.klikni(page, lucie.email);
      await sleep(900);
      const shown = await C.hodnota(page, F);
      const visible = await page.evaluate(() => ['Sepsat rozpocet', 'Zamerit kuchyn', 'Objednat kovani'].filter((t) => document.body.innerText.includes(t)).join(','));
      expect(shown && shown.text === 'Lucie Marková' && visible === 'Sepsat rozpocet', `the filter shows her name and only her task (${shown && shown.text}; ${visible})`);
      await C.vyber(page, F, { special: '__all__' });
      await sleep(400);
    }
  }

  console.log('== 6) calendar › event › invitees ==');
  {
    await page.goto(`${inst.base}/kalendar`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.gcal-create-primary-btn', { timeout: 15000 }).catch(() => {});
    await sleep(800);
    await page.click('.gcal-create-primary-btn');
    await page.waitForSelector('[data-testid="kal-nova-udalost"]', { timeout: 8000 }).catch(() => {});
    await page.click('[data-testid="kal-nova-udalost"]');
    await page.waitForSelector('[data-testid="kal-dialog-udalost"]', { timeout: 8000 }).catch(() => {});
    await sleep(500);
    const LISTBOX = '[data-testid="kal-dialog-udalost"] [data-person-checklist]';
    if (expect(!!(await page.$(LISTBOX)), 'the event window has the list of invitees')) {
      await checkList('event invitees', { people: without(sef.email), away: true, root: LISTBOX });
      await page.type('[data-testid="udalost-nazev"]', 'Porada o kuchyni');
      await page.click(`[data-testid="udalost-ucastnik-${lucie.email}"]`);
      await page.click('[data-testid="udalost-ulozit"]');
      const events = async () => ((await api('GET', '/api/kb/events', { token: sef.token })).json.events || []);
      await H.waitFor(async () => (await events()).some((e) => e.title === 'Porada o kuchyni'), { timeout: 8000, popis: 'event' }).catch(() => {});
      const ev = (await events()).find((e) => e.title === 'Porada o kuchyni');
      expect(!!ev && JSON.stringify(ev.participants) === JSON.stringify([lucie.email]), `the invitation is saved on the server (${ev && JSON.stringify(ev.participants)})`);
    }
    await closeDialogs();
  }

  console.log('== 7) Administration › deputy  8) › delete a member ==');
  {
    await page.goto(`${inst.base}/admin/users`, { waitUntil: 'networkidle2' });
    const D = `[data-testid="deputy-${lucie.email}"]`;
    await page.waitForSelector(D, { timeout: 15000 }).catch(() => {});
    await sleep(800);
    if (expect(await C.otevri(page, D), 'the deputy cell opens the same list')) {
      await checkList('deputy', { people: without(lucie.email), ext: false });
      await C.klikni(page, petr.email);
      const members = async () => ((await api('GET', '/api/kb/members', { token: sef.token })).json.members || []);
      await H.waitFor(async () => ((await members()).find((m) => m.email === lucie.email) || {}).deputy === petr.email, { timeout: 8000, popis: 'deputy' }).catch(() => {});
      expect(((await members()).find((m) => m.email === lucie.email) || {}).deputy === petr.email, 'the deputy is saved on the server');
      const cell = await page.$eval(D, (el) => (el.textContent || '').trim());
      expect(cell === 'Petr Svoboda', `the cell shows the deputy's name (${cell})`);
    }
    // delete a member with open tasks → "pass the tasks to" is the same list
    await (await page.$(`[data-testid="akce-${lucie.email}"]`)).click();
    await page.waitForSelector(`[data-testid="smazat-${lucie.email}"]`, { timeout: 5000 }).catch(() => {});
    const del = await page.$(`[data-testid="smazat-${lucie.email}"]`);
    if (expect(!!del, 'the delete action of a member is reachable')) {
      await del.click();
      await page.waitForSelector('[data-testid="smazat-dialog"]', { timeout: 10000 }).catch(() => {});
      await sleep(400);
      const R = '[data-testid="smazat-preradit"]';
      if (expect(await C.otevri(page, R), 'the „pass the tasks to“ field opens the same list')) {
        await checkList('delete member', { people: without(lucie.email), ext: false });
        await C.klikni(page, petr.email);
        await page.waitForFunction(() => /Přeřadí se úkolů/.test((document.querySelector('[data-testid="smazat-kroky-vysledek"]') || {}).innerText || ''), { timeout: 10000 }).catch(() => {});
        const shown = await C.hodnota(page, R);
        const result = await page.$eval('[data-testid="smazat-kroky-vysledek"]', (el) => el.innerText).catch(() => '');
        expect(shown && shown.text === 'Petr Svoboda' && /Přeřadí se úkolů: 1\./.test(result), `the choice shows the name and the server counts what passes („${result.trim()}“)`);
      }
      await page.click('[data-testid="smazat-zrusit"]').catch(() => {});
    }
    expect(JSON.stringify(lists.deputy) === JSON.stringify(lists['delete member']), 'both administration lists offer the same people in the same order');
  }
}, { nazev: 'UI-VYBER-CLOVEKA' });
