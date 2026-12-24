// The confirmation card in the browser shows the whole change (code analysis 6, S4-04; 23 Dec 2026).
//
// What the card has to carry is checked by ai-card-whole-change.js; here: that the panel draws all of it — the lines that come
// and those that disappear, a long text folded with a button (never just cut), statuses and descriptions of new tasks,
// places and notes of events, texts and subtasks of a rule — and that nothing runs out of the card on a phone.
// Run: KB_TEST_IMAGE=<image> node product/tests/ui-ai-card-changes.js
const H = require('./_harness');
const { expect, sleep, CONTRAST_FN } = H;

const queue = [];
const mockHandler = (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  if (!req.url.startsWith('/v1/chat/completions')) { res.statusCode = 404; res.end('{}'); return; }
  const o = queue.shift() || { content: 'OK.' };
  const message = { role: 'assistant', content: o.content || '' };
  if (o.calls) message.tool_calls = o.calls.map(([name, args], i) => ({ id: `call_${Date.now()}_${i}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }));
  res.end(JSON.stringify({ choices: [{ index: 0, message, finish_reason: o.calls ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 900, completion_tokens: 60 } }));
};
const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const step = (id, title, data) => ({ id, type: id === 'root' ? 'apexNode' : 'goalNode', position: { x: 0, y: 0 }, data: Object.assign({ title, status: 'todo' }, id === 'root' ? { apexText: title } : {}, data) });
const LONG = `${Array.from({ length: 40 }, (_, i) => `Věta číslo ${i + 1} o tom, co se dohodlo na stavbě.`).join(' ')} Konec komentáře.`;
const PLACE = 'Hala Slunečná, velký sál v prvním patře, vchod ze dvora kolem recepce, Dlouhá 1234/56, 110 00 Praha 1';

H.beh(async () => {
  const mock = await H.httpMock(mockHandler);
  const inst = await H.startInstance({ slug: 'ui-ai-card', addHostGateway: true, env: { KB_UVODNI_MAPA: 0, KB_CHAT_PROVIDER: 'openai', KB_CHAT_URL: mock.base + '/v1', KB_CHAT_MODEL: 'm-a', KB_CHAT_TOKEN: 'sk-test-mock' } });
  await inst.register('admin@example.com', { name: 'Petr' });
  const NAME = 'Marie Magdalena Nejedlá Vomáčková Dvořáková z Rokycan nad Klabavou';
  await inst.register('marie.magdalena.nejedla.vomackova.dvorakova@velmi-dlouha-domena.example.com', { name: NAME });
  const A = await inst.login('admin@example.com');
  await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: { title: 'Stavba domu', nodes: [step('root', 'Stavba domu'), step('n1', 'Základy', { description: 'Vykopat a vylít.\nObjednat beton.' }), step('n2', 'Okna')], edges: [{ id: 'e1', source: 'root', target: 'n1' }, { id: 'e2', source: 'root', target: 'n2' }] } });
  const old = Array.from({ length: 14 }, (_, i) => `- Poznámka ${i + 1}`);
  await inst.api('POST', '/api/kb/chat/pamet', { token: A, body: { text: old.join('\n') } });

  const { page, chyby } = await H.browser();
  await page.evaluateOnNewDocument((token) => {
    localStorage.setItem('pocketbase_auth', JSON.stringify({ token, record: {} }));
    localStorage.setItem('kb-chat-open', '1');
    localStorage.setItem('kb-relax-rano:' + JSON.parse(atob(token.split('.')[1])).id, new Date().toLocaleDateString('en-CA'));
  }, A);
  const wait = (sel, ms = 15000) => page.waitForSelector(sel, { timeout: ms }).then(() => true).catch(() => false);
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  if (!(await wait('[data-testid="chat-panel"]', 4000))) { await page.click('[data-testid="chat-tab"]'); await wait('[data-testid="chat-panel"]'); }

  // six cards at once: one reply of the model, one message of the user
  queue.push({ calls: [
    ['remember', { text: old.slice(0, 1).concat('- Beton objednává Jana', '- Účty posílat na ucetni@example.com').join('\n') }],
    ['update_node', { map_id: 'Stavba domu', node_id: 'Základy', description: 'Vykopat a vylít.\nObjednat beton C25.', status: 'in_progress' }],
    ['add_comment', { map_id: 'Stavba domu', node_id: 'Okna', text: LONG }],
    ['create_events', { items: [{ title: 'Kontrola stavby', day: day(9), time: '09:00', end_time: '10:00', place: PLACE, note: 'Vzít projekt i smlouvu.' }, { title: 'Předání', day: day(30), time: '10:00' }] }],
    ['create_rule', { map_id: 'Stavba domu', name: 'Po základech', trigger: { type: 'node_status_changed', status: 'done' }, node_id: 'Základy', actions: [{ type: 'notify', to: 'map_owner', message: 'Zavolat firmě na zdivo.' }, { type: 'create_subnodes', parent: 'Okna', items: [{ title: 'Zaměřit otvory' }] }] }],
    ['add_nodes', { map_id: 'Stavba domu', parent_id: 'Okna', items: [{ title: 'Vybrat dodavatele', status: 'done', description: LONG }, { title: 'Zaměřit', planned_on: day(2), deadline: day(12), owner: 'marie.magdalena.nejedla.vomackova.dvorakova@velmi-dlouha-domena.example.com' }] }],
  ] });
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('[Přepis obrázku] komentář, pravidlo, kalendář, ulož si poznámky');
  await page.keyboard.press('Enter');
  expect(await wait('[data-testid="chat-akce"][data-stav="ceka"]', 20000), 'the cards are here');
  await sleep(300);

  // what a person sees on each card, in the order of the calls
  const cards = () => page.$$eval('[data-testid="chat-akce"]', (els) => els.map((el) => {
    const all = (id) => [...el.querySelectorAll(`[data-testid="${id}"]`)];
    const text = (x) => x.innerText.replace(/\s+/g, ' ').trim();
    const cut = (x) => x.scrollHeight > x.clientHeight + 2; // folded by line-clamp
    return {
      text: text(el), wide: el.scrollWidth > el.clientWidth + 1,
      added: all('chat-akce-pribude').map(text), removed: all('chat-akce-zmizi').map(text),
      buttons: all('chat-akce-zmeny-vse').concat(all('chat-akce-text-vse'), all('chat-akce-strom-vse')).map(text),
      detailCut: all('chat-akce-detail').some(cut), rowCut: all('chat-akce-strom-popis').some(cut), states: all('chat-akce-strom-stav').map(text),
      place: all('chat-akce-udalost').map(text).join(' | '), placeCut: all('chat-akce-udalost').some((x) => [...x.querySelectorAll('span')].some((s) => s.scrollWidth > s.clientWidth + 1 && getComputedStyle(s).overflow === 'hidden')),
      who: all('chat-akce-strom-resitel').map(text), whoCut: all('chat-akce-strom-resitel').some((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).overflow === 'hidden'),
      struck: all('chat-akce-zmizi').every((x) => getComputedStyle(x.lastElementChild).textDecorationLine === 'line-through'),
    };
  }));
  const press = (i, id) => page.evaluate((n, testid) => document.querySelectorAll('[data-testid="chat-akce"]')[n].querySelector(`[data-testid="${testid}"]`).click(), i, id).then(() => sleep(150));
  let c = await cards();
  expect(c.length === 6, `six cards (${c.length})`);
  const [memory, task, comment, events, rule, nodes] = c;

  console.log('== lines that come and those that disappear ==');
  expect(memory.added.join('|') === '+ přibude: Beton objednává Jana|+ přibude: Účty posílat na ucetni@example.com', `both new lines first (${memory.added.join('|')})`);
  expect(memory.removed.length === 10 && memory.struck && memory.removed[0] === '− zmizí: Poznámka 2', `then those that disappear, struck through (${memory.removed.length}, "${memory.removed[0]}")`);
  expect(/Nové řádky: 2 · zmizí: 13 · beze změny: 1/.test(memory.text) && memory.buttons.join() === 'Ukázat všechny změny (15)', `the counts and a button for the rest (${memory.buttons.join()})`);
  expect(memory.text.split('Beton objednává Jana').length === 2, 'a line is there once — the text for older windows is not drawn beside the list');
  await press(0, 'chat-akce-zmeny-vse');
  const opened = (await cards())[0];
  expect(opened.removed.length === 13 && opened.buttons.join() === 'Méně', `the button shows all of them (${opened.removed.length})`);
  expect(task.added.join() === '+ přibude: Objednat beton C25.' && task.removed.join() === '− zmizí: Objednat beton.' && !task.buttons.length && /nový popis · stav rozpracované/.test(task.text), `a new description of a task (${task.text.slice(0, 160)})`);

  console.log('== a long text is folded, not cut ==');
  expect(comment.detailCut && comment.buttons.join() === 'Ukázat celé', `a long comment has a button (${comment.buttons.join()})`);
  await press(2, 'chat-akce-text-vse');
  const whole = (await cards())[2];
  expect(!whole.detailCut && /Konec komentáře\./.test(whole.text), 'and it shows the comment to its last word');
  expect(nodes.rowCut && nodes.states.join() === 'Hotovo' && nodes.buttons.join() === 'Ukázat celé', `a new task: its state, a long description folded (${nodes.states.join()} · ${nodes.buttons.join()})`);
  await press(5, 'chat-akce-strom-vse');
  expect(!(await cards())[5].rowCut, 'and unfolded by the button');
  const cz = (iso) => `${iso.slice(8)}. ${Number(iso.slice(5, 7))}.`;
  expect(nodes.text.includes(cz(day(12))) && nodes.text.includes(`plán ${cz(day(2))}`), `a task with both days: when it is due and when it is planned (${nodes.text.slice(-160)})`);
  expect(nodes.who.length === 1 && nodes.who[0].includes(NAME) && !nodes.whoCut && nodes.text.includes('dvorakova@velmi-dlouha-domena.example.com'), `a long name of the assignee wraps, nothing of it is cut off; the address is in the sentence above (${nodes.who.join()} | ${nodes.text.slice(0, 220)})`);

  console.log('== an event, a rule ==');
  expect(events.place.includes(PLACE) && !events.placeCut && /Vzít projekt i smlouvu\./.test(events.place), `the whole place and the note (${events.place.slice(0, 200)})`);
  expect(/Text upozornění: „Zavolat firmě na zdivo\.“/.test(rule.text) && /pod „Okna“ přibudou podúkoly \(1\)/.test(rule.text) && /Zaměřit otvory/.test(rule.text), `the text of the notification and the new subtasks (${rule.text.slice(0, 260)})`);
  expect(!c.some((x) => x.wide), 'nothing runs out of a card');

  // the two marks have colours of their own, not the skin's: the red one was 3 : 1 on the default dark skin
  console.log('== the marks "+" and "−" can be read: a dark and a light skin, the system light and dark ==');
  const me = JSON.parse(Buffer.from(A.split('.')[1], 'base64url').toString()).id;
  const weak = [];
  for (const skin of ['', 'broskev']) for (const system of ['light', 'dark']) {
    await inst.api('PATCH', `/api/collections/users/records/${me}`, { token: A, body: { skin_id: skin, skin_rotace: false } });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: system }]);
    await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
    await wait('[data-testid="chat-akce-zmizi"]'); await sleep(300);
    const marks = await page.evaluate((src) => { const f = new Function(`return (${src})`)(); return ['pribude', 'zmizi'].map((x) => f(document.querySelector(`[data-testid="chat-akce-${x}"] > span`))); }, CONTRAST_FN);
    if (!marks.every((m) => m >= 4.5)) weak.push(`${skin || 'pulnoc'}/${system}: ${marks.join(' and ')}`);
  }
  expect(!weak.length, `at least 4.5 : 1 everywhere (${weak.join(' · ')})`);

  console.log('== phone, 360 px ==');
  await page.setViewport({ width: 360, height: 740, hasTouch: true, isMobile: true });
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  if (!(await wait('[data-testid="chat-panel"]', 2000)) && await wait('[data-testid="lite-asistent"]')) await page.click('[data-testid="lite-asistent"]'); // the simplified view
  expect(await wait('[data-testid="chat-akce"]'), 'the cards after a reload on a phone');
  c = await cards();
  expect(c.length === 6 && !c.some((x) => x.wide), `nothing runs out of a card (${c.map((x, i) => (x.wide ? i : '')).join('')})`);
  const reach = await page.$$eval('[data-testid="chat-akce-zmeny-vse"], [data-testid="chat-akce-text-vse"], [data-testid="chat-akce-strom-vse"]', (els) => els.map((el) => { const b = parseFloat(getComputedStyle(el, '::before').height) || 0; return Math.round(Math.max(b, el.getBoundingClientRect().height)); }));
  expect(reach.length === 3 && reach.every((h) => h >= 44), `the buttons take a finger (${reach.join(', ')} px)`);
  expect(chyby.length === 0, `no errors in the console (${chyby.slice(0, 2).join(' | ').slice(0, 200)})`);
}, { nazev: 'UI-AI-CARD-CHANGES' });
