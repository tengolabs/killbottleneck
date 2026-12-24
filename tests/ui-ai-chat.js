// AI chat na boku — klikací sada (Puppeteer) proti PODVRŽENÉ ollamě (fronta
// odpovědí jako v ai-chat.js). Měří UI: ouško → panel, stav přežije reload,
// psaní KLÁVESNICÍ, čipy otázek, karta akce Ano → uzel v mapě, karta skinu
// (+ Vrátit), tažení šířky, paměť, kontext mapy z editoru, konzole bez chyb.
const H = require('./_harness');
const { expect, sleep } = H;

const fronta = [];
const volani = [];
const nastroj = (name, args) => ({ tool_calls: [{ function: { name, arguments: args } }] });
const text = (s) => ({ content: s });
// zpoždění odpovědi modelu v ms — krok F3-01 (Enter během „přemýšlím") potřebuje
// okno, kdy panel čeká na odpověď; jinak 0 = odpověď hned
let zpozdeni = 0;
const mockHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }, { name: 'm-b' }] })); return; }
  const b = JSON.parse(body);
  volani.push(b);
  const o = fronta.shift() || text('(fronta prázdná)');
  const message = { role: 'assistant', content: o.content || '' };
  if (o.tool_calls) message.tool_calls = o.tool_calls;
  const odpoved = JSON.stringify({ message, prompt_eval_count: 100, eval_count: 20, done: true });
  if (zpozdeni > 0) setTimeout(() => res.end(odpoved), zpozdeni); else res.end(odpoved);
};
const systemZ = (v) => (v.messages.find((m) => m.role === 'system') || {}).content || '';

H.beh(async () => {
  const mock = await H.httpMock(mockHandler);
  // vision model pro přepis obrázku — vlastní mock a fronta (16. 9. 2026)
  const frontaVize = [];
  const volaniVize = [];
  let vizeSelhani = 0;
  const vize = await H.httpMock((req, res, body) => {
    res.setHeader('Content-Type', 'application/json');
    volaniVize.push(JSON.parse(body || '{}'));
    if (vizeSelhani > 0) { vizeSelhani--; res.statusCode = 503; res.end('{"error":"karta nestíhá"}'); return; }
    res.end(JSON.stringify({ message: { role: 'assistant', content: frontaVize.shift() || '(žádný text)' }, prompt_eval_count: 452, eval_count: 30, done: true }));
  });
  const inst = await H.startInstance({ slug: 'ui-chat', addHostGateway: true, env: {
    KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0,
    KB_VISION_PROVIDER: 'ollama', KB_VISION_URL: vize.base, KB_VISION_MODEL: 'vize-a', KB_VISION_POKUSY: 0,
  } });
  await inst.register('admin@example.com', { name: 'Petr Novák' });
  const A = await inst.login('admin@example.com');
  const me = (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'admin@example.com', password: H.PW } })).json.record;
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: {
    title: 'Truhlářství', nodes: [
      { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Kuchyň Dvořákovi', title: 'Kuchyň Dvořákovi', status: 'todo' } },
      { id: 'n1', type: 'goalNode', position: { x: 0, y: 700 }, data: { title: 'Poslat poptávku', status: 'todo', owner: 'admin@example.com' } },
    ], edges: [{ id: 'e1', source: 'root', target: 'n1' }] } })).json;
  const napad = (await inst.api('POST', '/api/collections/buffer_nodes/records', { token: A, body: { title: 'Koupit novou pilu', owner: me.id } })).json;
  expect(!!map.id && !!napad.id, 'mapa a nápad založeny');

  const { page, chyby } = await H.browser();
  await page.evaluateOnNewDocument((tk) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); /* relax (15. 10. 2026): ranní akvárium se při prvním otevření dne spouští samo a od oprav přežije reload → tady vypnout, jinak překryje mapu */ try { localStorage.setItem('kb-relax-rano:' + JSON.parse(atob(tk.split('.')[1])).id, new Date().toLocaleDateString('en-CA')); } catch {} }, A);
  const cekej = async (sel, ms = 10000) => page.waitForSelector(sel, { timeout: ms }).then(() => true).catch(() => false);
  const textPanelu = () => page.evaluate(() => document.querySelector('[data-testid="chat-panel"]')?.innerText || '');
  const cekejText = async (s, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if ((await textPanelu()).includes(s)) return true; await sleep(300); } return false; };
  const cekejTextDokumentu = async (s, ms = 10000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if ((await page.evaluate(() => document.body.innerText)).includes(s)) return true; await sleep(300); } return false; };

  console.log('== ouško → panel, stav přežije reload ==');
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  expect(await cekej('[data-testid="chat-tab"]'), 'zavřený panel = ouško na pravém okraji');
  {
    // ouško POD spodní hranou lišty (dřív pevných 96 px od okraje — s proužkem „Zkušební verze“ leželo přes panáčka; 27. 10. 2026);
    // od 11. 11. 2026 8 px pod lištou = horní místo levé lišty, na obou stranách stejně (Richard: „asistent první a ve stejné výšce“)
    const spodekListy = await page.evaluate(() => Math.round(document.querySelector('[data-app-header]').getBoundingClientRect().bottom));
    const ousko = await (await page.$('[data-testid="chat-tab"]')).boundingBox();
    expect(Math.round(ousko.y) === spodekListy + 8, `ouško 8 px pod lištou (lišta do ${spodekListy}, ouško od ${Math.round(ousko.y)})`);
  }
  await (await page.$('[data-testid="chat-tab"]')).click();
  expect(await cekej('[data-testid="chat-panel"]'), 'kliknutí na ouško otevře panel');
  expect(await cekejText('S čím pomoct?'), 'prázdný panel nabízí úvod a čipy');
  await page.reload({ waitUntil: 'networkidle2' });
  expect(await cekej('[data-testid="chat-panel"]'), 'po reloadu zůstal panel otevřený');
  const box0 = await (await page.$('[data-testid="chat-panel"]')).boundingBox();
  expect(box0.width >= 320 && box0.x + box0.width >= 1390, `panel je vpravo, šířka ${Math.round(box0.width)} px`);

  console.log('== nabídka ranní porady při prvním otevření, „Dnes ne" drží ==');
  expect(await cekej('[data-testid="chat-porada-nabidka"]'), 'první otevření dne → nabídka ranní porady');
  expect(!(await page.$('[data-testid="chat-nocni-nabidka"]')), 'rámeček Noční plánování je schovaný (Richard 11. 11. 2026: „schovej“)');
  await page.click('[data-testid="chat-porada-ne"]');
  await sleep(300);
  expect((await page.$('[data-testid="chat-porada-nabidka"]')) === null, 'Dnes ne → nabídka zmizela');
  await page.reload({ waitUntil: 'networkidle2' });
  await cekej('[data-testid="chat-panel"]');
  expect((await page.$('[data-testid="chat-porada-nabidka"]')) === null, 'odmítnutí přežije reload');
  expect(await cekej('[data-testid="chat-chip-porada"]') && !!(await page.$('[data-testid="chat-chip-rozbor"]')), 'čipy Ranní porada a Rozebrat projekt v prázdném stavu');

  console.log('== psaní klávesnicí → odpověď ==');
  fronta.push(text('ODPOVED-MOCK: dobrý den.'));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Ahoj, co umíš?');
  await page.keyboard.press('Enter');
  expect(await cekejText('ODPOVED-MOCK'), 'odpověď modelu se ukázala v panelu');
  expect((await textPanelu()).includes('Ahoj, co umíš?'), 'zpráva uživatele zůstala v rozhovoru');
  expect(await page.evaluate(() => document.querySelectorAll('[data-testid="chat-msg"][data-role="user"]').length) === 1, 'jedna bublina uživatele (žádná duplicita po odpovědi)');
  expect(await page.evaluate(() => document.querySelector('[data-testid="chat-panel"]').innerText.includes('Ahoj, co umíš?')) && (await page.$('[data-testid="chat-chip"]')) === null, 'čipy zmizely po první zprávě');
  expect(/Truhlářství/.test(systemZ(volani[0])) && /^\[Uživatel je právě na přehledu projektů\]/.test(volani[0].messages.filter((m) => m.role === 'user').pop().content), 'server dostal kontext: seznam map + „na přehledu projektů"');

  console.log('== deep-link ?asistent=rozbor (pobídka z pravidla) otevře asistenta rovnou v balíčku a parametr z adresy zmizí ==');
  fronta.push(text('ROZBOR-Z-ODKAZU: projekt Truhlářství má jeden otevřený krok.'));
  await page.goto(`${inst.base}/map/${map.id}?asistent=rozbor&node=n1`, { waitUntil: 'networkidle2' });
  expect(await cekejText('ROZBOR-Z-ODKAZU', 20000), 'balíček Rozbor se spustil z adresy (odpověď modelu v panelu)');
  const adresaPo = await page.evaluate(() => location.search);
  expect(!/asistent=/.test(adresaPo), `parametr asistent z adresy zmizel („${adresaPo}")`);
  const posledniTelo = volani[volani.length - 1] && JSON.stringify(volani[volani.length - 1].messages || []);
  expect(/rozbor|Rozeb|review/i.test(posledniTelo || ''), 'tah šel modelu jako režim rozbor (kickoff v promptu)');
  const volaniPredReloadem = volani.length;
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(1500);
  expect(volani.length === volaniPredReloadem && !(await page.evaluate(() => location.search)).includes('asistent='), 'reload balíček nespustí znovu (parametr pryč, žádné další volání modelu)');
  // zpět na úvodní stránku s otevřeným panelem — další kroky počítají s přepínačem v hlavičce (chat-toggle), který editor nemá
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  if (!(await page.$('[data-testid="chat-input"]'))) await page.click('[data-testid="chat-toggle"]');
  expect(await cekej('[data-testid="chat-input"]'), 'po deep-linku zpět na úvod s otevřeným panelem');

  console.log('== karta rizik (map_risks) → „Zvýraznit v mapě“ obarví uzly v editoru, „Zrušit“ zvýraznění sundá ==');
  await inst.api('PATCH', `/api/collections/goalmaps/records/${map.id}`, { token: A, body: { nodes: map.nodes.map((n) => (n.id === 'n1' ? { ...n, data: { ...n.data, deadline: '2026-01-01' } } : n)) } });
  await page.click('[data-testid="chat-novy"]'); // nový rozhovor: další krok (Enter) počítá bubliny od téhle zprávy
  await sleep(300);
  // 13 Nov 2026: every press turns the page (data-list counts presses, the class runs the animation) — visible even in an empty chat
  expect(!!(await page.$('[data-testid="chat-zpravy"][data-list="1"].kb-chat-list')), 'New conversation: the message area turned the page (data-list=1 + animation class)');
  fronta.push(nastroj('map_risks', { map_id: map.id }), text('RIZIKA-MOCK: Poslat poptávku je po termínu.'));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Kde mám úzké hrdlo?');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-rizika-karta"]', 20000), 'karta rizik v panelu');
  expect(await cekej('[data-testid="chat-rizika-po_terminu"]', 3000), 'karta ukazuje počet po termínu');
  expect(await cekejText('RIZIKA-MOCK'), 'odpověď modelu k rizikům dorazila (až pak navigace — jinak přerušený fetch v konzoli)');
  await sleep(600);
  await page.click('[data-testid="chat-rizika-zvyraznit"]');
  expect(await cekej('[data-testid="mapa-rizika"]', 15000), 'editor mapy ukazuje lištu rizik');
  const css = await page.evaluate(() => document.querySelector('[data-testid="mapa-rizika-css"]')?.textContent || '');
  expect(css.includes('[data-id="n1"]') && /outline:3px solid/.test(css), `zvýraznění cílí na uzel n1 přes data-id („${css.slice(0, 80)}")`);
  const barva = await page.evaluate(() => getComputedStyle(document.querySelector('.react-flow__node[data-id="n1"]')).outlineStyle);
  expect(barva === 'solid', `uzel n1 má outline (${barva})`);
  await page.click('[data-testid="mapa-rizika-zrusit"]');
  await sleep(300);
  expect((await page.$('[data-testid="mapa-rizika"]')) === null && (await page.$('[data-testid="mapa-rizika-css"]')) === null, 'Zrušit zvýraznění sundá lištu i styl');
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  if (!(await page.$('[data-testid="chat-input"]'))) await page.click('[data-testid="chat-toggle"]');
  expect(await cekej('[data-testid="chat-input"]'), 'zpět na úvod s otevřeným panelem');

  console.log('== Enter během čekání na odpověď nesmí vyprázdnit políčko (F3-01) ==');
  // model odpoví až za 4 s; mezitím rozepsaná věta + Enter → text musí zůstat
  // (před opravou `odesli` políčko smazal DŘÍV, než A.send zprávu při loading odmítl)
  zpozdeni = 4000;
  fronta.push(nastroj('get_map', { map_id: map.id }), text('POMALA-MOCK.'));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('První věta');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-send"] .animate-spin', 3000), 'panel čeká na odpověď (spinner na Odeslat)');
  await page.keyboard.type('Rozepsaná druhá věta');
  await page.keyboard.press('Enter');
  const behemCekani = await page.$eval('[data-testid="chat-input"]', (el) => el.value);
  expect(await page.$('[data-testid="chat-send"] .animate-spin') !== null, 'Enter přišel ještě během čekání (spinner stále běží)');
  expect(behemCekani === 'Rozepsaná druhá věta', `Enter během čekání nechal text v políčku („${behemCekani}")`);
  // průběh tahu (5. 10. 2026): první (zpožděné) volání vrátí get_map, mapa se přečte a při druhém čekání musí
  // bublina „Přemýšlím…“ přes realtime ukázat, co asistent přečetl — s názvem mapy, od aplikace, ne od modelu
  const prubehText = async (ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const t = await page.evaluate(() => document.querySelector('[data-testid="chat-prubeh"]')?.innerText || ''); if (t.includes('Přečteno: mapa projektu „Truhlářství“')) return t; await sleep(150); } return await page.evaluate(() => document.querySelector('[data-testid="chat-prubeh"]')?.innerText || ''); };
  const pt = await prubehText(9000);
  expect(pt.includes('Přečteno: mapa projektu „Truhlářství“') && pt.includes('Přemýšlím'), `bublina čekání ukazuje průběh tahu („${pt}")`);
  zpozdeni = 0;
  expect(await cekejText('POMALA-MOCK'), 'zpožděná odpověď dorazila');
  expect(await page.evaluate(() => document.querySelectorAll('[data-testid="chat-msg"][data-role="user"]').length) === 2, 'druhá věta se neodeslala (2 bubliny uživatele)');
  // políčko vyprázdnit klávesnicí, ať další kroky začínají naprázdno
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  expect(await page.$eval('[data-testid="chat-input"]', (el) => el.value) === '', 'políčko po úklidu prázdné');

  console.log('== čipy „co dál" → klik pošle zprávu ==');
  fronta.push(nastroj('suggest_next', { suggestions: ['Ukaž mi zásobník', 'Napiš poptávku'] }), text('Sekce jedna:\n- bod\n\nNAVRHY-MOCK.'));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Co dál?');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-navrh"]'), 'čipy návrhů se ukázaly');
  expect(await page.evaluate(() => !!document.querySelector('[data-testid="chat-msg"][data-role="assistant"] .font-semibold')), 'název sekce je polotučně');
  fronta.push(text('PO-NAVRHU.'));
  await (await page.$('[data-testid="chat-navrh"]')).click();
  expect(await cekejText('PO-NAVRHU'), 'klik na čip poslal zprávu a přišla odpověď');
  expect(volani[volani.length - 1].messages.some((m) => m.role === 'user' && /\nUkaž mi zásobník$/.test(m.content)), 'text čipu šel modelu jako zpráva uživatele (za závorkou kontextu)');
  // starší čipy už nejsou klikací; pod odpovědí bez čipů je pojistka „Co dál?“ (vždy je na co kliknout, 1. 10. 2026)
  const zbyle = await page.$$eval('[data-testid="chat-navrh"]', (els) => els.map((x) => x.innerText.trim()));
  expect(!zbyle.includes('Ukaž mi zásobník') && !zbyle.includes('Napiš poptávku') && zbyle.join('|') === 'Co dál?', `starší čipy už nejsou klikací, nový čip „Co dál?“ (${JSON.stringify(zbyle)})`);

  console.log('== zápis, který server odmítne, nenechá prázdnou bublinu (web 18. 12. 2026) ==');
  // the step holds only the refused call (no text, no card): v1.18.1 drew it as an empty grey bubble
  fronta.push(nastroj('add_idea_to_map', { idea_id: 'neexistuje00001', map_id: map.id, parent_id: 'apex' }), text('NAPAD-NENI.'));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Vlož ten nápad');
  await page.keyboard.press('Enter');
  expect(await cekejText('NAPAD-NENI'), 'po odmítnutém zápisu přišla odpověď');
  const prazdne = await page.$$eval('[data-testid="chat-msg"][data-role="assistant"]', (els) => els.filter((el) => !(el.innerText || '').trim() && !el.querySelector('img, svg, button, input, textarea')).length);
  expect(prazdne === 0, `žádná prázdná bublina asistenta (${prazdne})`);

  console.log('== koncept e-mailu: pole s kopírováním ==');
  fronta.push(nastroj('draft_text', { kind: 'email', title: 'Poptávka', text: 'Předmět: Poptávka\n\nDobrý den, KONCEPT-MOCK.' }), text('Tady je koncept.'));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Napiš poptávku');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-koncept"][data-kind="email"]'), 'karta konceptu e-mailu');
  expect(await page.$eval('[data-testid="chat-koncept-text"]', (el) => el.textContent.includes('KONCEPT-MOCK')), 'text konceptu v poli');
  await page.click('[data-testid="chat-koncept-kopirovat"]');
  expect(await cekejText('Zkopírováno', 3000), 'tlačítko potvrdí zkopírování');
  // „Uložit do projektu“ zrušeno 1. 10. 2026 (Richard) — koncept je v Dokumentech, poznámky projektu jen na poznatky
  expect(!(await page.$('[data-testid="chat-koncept-do-projektu"]')) && !!(await page.$('[data-testid="chat-koncept-otevrit"]')), 'karta konceptu: místo „Uložit do projektu“ odkaz „Otevřít vedle“');
  const pamPo = (await inst.api('GET', '/api/kb/chat/pamet', { token: A })).json;
  expect(!(pamPo.projekty || []).some((p) => /KONCEPT-MOCK/.test(p.text)), 'koncept se do poznámek projektu NEpřipsal');
  expect(await cekej('[data-testid="chat-dok-detail"][data-kind="email"]'), 'koncept se sám otevřel v Dokumentech vedle chatu');
  await page.click('[data-testid="chat-dok-zavrit"]');
  await cekej('[data-testid="chat-input"]');

  console.log('== otázky s volbami ==');
  fronta.push(nastroj('ask_user', { questions: [{ text: 'Kam s pilou?', options: ['Truhlářství', 'Nový projekt'] }] }));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Zařaď mi pilu');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-otazky"]'), 'karta otázek se ukázala');
  const volby = await page.$$('[data-testid="chat-otazka-volba"]');
  expect(volby.length === 2, 'dvě volby');
  await volby[0].click();
  fronta.push(text('PO-OTAZKACH: dám to do Truhlářství.'));
  await page.click('[data-testid="chat-otazky-odeslat"]');
  expect(await cekejText('PO-OTAZKACH'), 'po odeslání odpovědí model dopověděl');
  const vAsk = volani[volani.length - 1];
  expect(vAsk.messages.some((m) => m.role === 'tool' && /Odpovědi uživatele: 1\) Truhlářství/.test(m.content)), 'odpověď z čipu šla modelu jako výsledek ask_user');
  expect((await page.$$('[data-testid="chat-otazka-volba"]')).length === 0, 'starší otázky už nejsou aktivní (bez čipů)');

  console.log('== Enter v poli vlastní odpovědi odešle (Richard 1. 10. 2026); u víc otázek nejdřív skočí na další ==');
  fronta.push(nastroj('ask_user', { questions: [{ text: 'Co se zásobníkem?', options: ['Nechat', 'Probrat'] }] }));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Projdi zásobník');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-otazka-text"]'), 'karta s polem pro vlastní odpověď');
  fronta.push(text('PO-ENTERU: rozumím.'));
  await page.click('[data-testid="chat-otazka-text"]');
  await page.keyboard.type('vymazat vše');
  await page.keyboard.press('Enter');
  expect(await cekejText('PO-ENTERU'), 'Enter v poli odeslal odpověď');
  expect(volani[volani.length - 1].messages.some((m) => m.role === 'tool' && /Odpovědi uživatele: 1\) vymazat vše/.test(m.content)), 'vlastní odpověď z pole šla modelu');
  // dvě otázky: Enter v první skočí do pole druhé (nic neodejde), Enter v poslední odešle obě
  fronta.push(nastroj('ask_user', { questions: [{ text: 'Kdy?', options: ['Dnes', 'Zítra'] }, { text: 'Kdo?', options: ['Já', 'Tým'] }] }));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Naplánuj to');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="chat-otazka-text"]').length === 2, { timeout: 15000 }).catch(() => {});
  const predDve = volani.length;
  await (await page.$$('[data-testid="chat-otazka-text"]'))[0].click();
  await page.keyboard.type('v pátek');
  await page.keyboard.press('Enter');
  await sleep(600);
  const fokusDruhe = await page.evaluate(() => { const pole = [...document.querySelectorAll('[data-testid="chat-otazka-text"]')]; return pole.length === 2 && document.activeElement === pole[1]; });
  expect(volani.length === predDve && fokusDruhe, 'dvě otázky: Enter v první nic neodešle a kurzor skočí do druhé');
  fronta.push(text('PO-DVOU: jasné.'));
  await page.keyboard.type('Jana');
  await page.keyboard.press('Enter');
  expect(await cekejText('PO-DVOU') && volani[volani.length - 1].messages.some((m) => m.role === 'tool' && /1\) v pátek\n2\) Jana/.test(m.content)), 'Enter v poslední otázce odešle obě odpovědi');

  console.log('== sekce v textu asistenta: „Název: text“ → blok s ikonou (15. 10. 2026) ==');
  fronta.push(text('Stav mapy „Truhlářství“:\nHotové: zatím nic — všechny kroky jsou otevřené.\nStojí: nic neblokuje, jen se nezačalo.\nHoří: dnes je naplánovaný jediný krok.\nZavolat Novákovi: hotovo\n\nAno, udělám to: zítra.\nZapíšu „Poslat poptávku“ na dnešek: stačí říct.'));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Jak na tom je mapa?');
  await page.keyboard.press('Enter');
  expect(await cekejText('Hoří'), 'odpověď se stavem mapy dorazila');
  // jen POSLEDNÍ odpověď (starší podvržené texty „PO-ENTERU: …“ jsou taky sekce — to je správně)
  const sekce = await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="chat-text-sekce"]')].pop(); return b ? [...b.querySelectorAll('[data-testid="chat-sekce"]')].map((e) => e.getAttribute('data-nazev')) : null; });
  expect(JSON.stringify(sekce) === JSON.stringify(['Hotové', 'Stojí', 'Hoří']), `Hotové/Stojí/Hoří jsou bloky; řádek s uvozovkami (Stav mapy „…“:), položka „krok: stav“, věta s čárkou ani věta s dvojtečkou uprostřed NEJSOU (${JSON.stringify(sekce)})`);
  expect(await page.evaluate(() => { const b = [...document.querySelectorAll('[data-testid="chat-text-sekce"]')].pop(); const h = b && [...b.querySelectorAll('[data-testid="chat-sekce"]')].find((e) => e.getAttribute('data-nazev') === 'Hoří'); return !!h && /Zavolat Novákovi: hotovo/.test(h.innerText); }), 'řádek „Zavolat Novákovi: hotovo“ zůstal uvnitř bloku Hoří');
  expect(/✅/.test(await textPanelu()) && /🔥/.test(await textPanelu()) && /stačí říct/.test(await textPanelu()), 'ikony známých sekcí + zbytek textu zůstal');

  console.log('== akce → karta → Ano → uzel v mapě ==');
  fronta.push(nastroj('add_idea_to_map', { idea_id: napad.id, map_id: map.id, parent_id: 'apex' }));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Vlož ji tam');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-akce"][data-stav="ceka"]'), 'karta akce čeká na potvrzení');
  expect((await textPanelu()).includes('Koupit novou pilu') && (await textPanelu()).includes('Truhlářství'), 'karta popisuje akci lidsky');
  // cesta odkud → kam (15. 10. 2026): zásobník s nápadem nahoře, projekt a zvýrazněný nový řádek dole
  const cesta = await page.evaluate(() => { const c = document.querySelector('[data-testid="chat-akce-cesta"]'); return c ? { odkud: c.querySelector('[data-testid="chat-akce-cesta-odkud"]')?.innerText || '', mapa: c.querySelector('[data-testid="chat-akce-cesta-mapa"]')?.innerText || '', novy: c.querySelector('[data-testid="chat-akce-cesta-novy"]')?.innerText || '', rodicu: c.querySelectorAll('[data-testid="chat-akce-cesta-rodic"]').length } : null; });
  expect(!!cesta && /Zásobník/.test(cesta.odkud) && /Truhlářství/.test(cesta.mapa) && /Koupit novou pilu/.test(cesta.novy) && /nový podúkol/.test(cesta.novy) && cesta.rodicu === 0, `karta kreslí cestu zásobník → projekt → nový řádek (${JSON.stringify(cesta)})`);
  fronta.push(text('VLOZENO.'));
  await page.click('[data-testid="chat-akce-ano"]');
  expect(await cekej('[data-testid="chat-akce"][data-stav="hotovo"]', 15000), 'po Ano je karta hotovo');
  expect(await cekej('[data-testid="chat-akce-odkaz"]'), 'karta nabízí odkaz do projektu');
  // odkaz i úplně dole jako poslední věc tahu (Richard 15. 10. 2026) — pod dopovědí „VLOZENO.“, ne jen v kartě
  expect(await cekej('[data-testid="chat-odkaz-dole"]') && await page.evaluate(() => { const m = [...document.querySelectorAll('[data-testid="chat-msg"][data-role="assistant"]')].pop(); return !!(m && m.querySelector('[data-testid="chat-odkaz-dole"]') && /VLOZENO/.test(m.innerText)); }), 'poslední zpráva tahu končí odkazem „Ukázat v mapě“');
  const mapPo = (await inst.api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: A })).json;
  expect(mapPo.nodes.length === 3 && mapPo.nodes.some((n) => n.data.title === 'Koupit novou pilu'), 'uzel je v mapě');

  console.log('== víc akcí naráz → tlačítko „Provést vše" nad kartami, jedno klepnutí provede obě ==');
  // Richard 29. 9. 2026: u termínu + řešitele na víc uzlech je správné odklikat každou kartu, ale má jít i všechny najednou
  const napadV1 = (await inst.api('POST', '/api/collections/buffer_nodes/records', { token: A, body: { title: 'Dávka jedna', owner: me.id } })).json;
  const napadV2 = (await inst.api('POST', '/api/collections/buffer_nodes/records', { token: A, body: { title: 'Dávka dvě', owner: me.id } })).json;
  fronta.push({ tool_calls: [
    { function: { name: 'add_idea_to_map', arguments: { idea_id: napadV1.id, map_id: map.id, parent_id: 'apex' } } },
    { function: { name: 'add_idea_to_map', arguments: { idea_id: napadV2.id, map_id: map.id, parent_id: 'apex' } } },
  ] });
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Vlož obě dávky');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-akce-vse"][data-pocet="2"]'), 'nad dvěma čekajícími kartami je „Provést vše (2)"');
  // i pod poslední čekající kartou — tam čtení končí (Richard 16. 11. 2026)
  expect(await page.evaluate(() => { const d = document.querySelector('[data-testid="chat-akce-vse-dole"][data-pocet="2"]'); const k = [...document.querySelectorAll('[data-testid="chat-akce"][data-stav="ceka"]')].pop(); return !!d && !!k && (k.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING) > 0; }), '„Provést vše (2)" je i pod poslední kartou');
  expect((await page.$$('[data-testid="chat-akce"][data-stav="ceka"] [data-testid="chat-akce-ano"]')).length === 2, 'jednotlivé Ano u každé karty zůstává');
  fronta.push(text('OBE-VLOZENY.'));
  await page.click('[data-testid="chat-akce-vse"]');
  expect(await cekejText('OBE-VLOZENY'), 'po Provést vše model dopověděl');
  expect((await page.$$('[data-testid="chat-akce"][data-stav="hotovo"]')).length === 3 && !(await page.$('[data-testid="chat-akce-vse"]')) && !(await page.$('[data-testid="chat-akce-vse-dole"]')), 'obě karty hotovo, obě tlačítka zmizela');
  const mapDavka = (await inst.api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: A })).json;
  expect(['Dávka jedna', 'Dávka dvě'].every((tt) => mapDavka.nodes.some((n) => n.data.title === tt)), 'oba nápady jsou v mapě');

  console.log('== zásobník nápadů se po zásahu asistenta obnoví sám (bez reloadu) ==');
  // 13. 9. 2026 na tengo: asistent řekl „nápad je v zásobníku“, v DB byl, ale panel
  // zásobníku držel seznam z načtení stránky → vypadalo to jako lež modelu.
  await page.click('[data-testid="buffer-toggle"]');
  expect(await cekej('[data-testid="buffer-panel"]'), 'panel zásobníku otevřen');
  const polozky = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="buffer-item"]')].map((e) => e.innerText));
  const cekejPolozku = async (re, ma, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if ((await polozky()).some((x) => re.test(x)) === ma) return true; await sleep(200); } return false; };
  expect(await cekejPolozku(/Koupit novou pilu/, false), 'nápad přesunutý do mapy už v zásobníku není (panel se obnovil sám)');
  fronta.push(nastroj('add_idea', { title: 'Promazat všechny projekty' }), text('NAPAD-MOCK.'));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Ulož do zásobníku. Promazat všechny projekty');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-napad-karta"]'), 'karta „Do zásobníku nápadů: …“');
  expect(await cekejPolozku(/Promazat všechny projekty/, true), 'nový nápad se v panelu zásobníku objevil BEZ reloadu stránky');
  const vDb = (await inst.api('GET', '/api/collections/buffer_nodes/records?filter=' + encodeURIComponent('title="Promazat všechny projekty"'), { token: A })).json;
  expect((vDb.items || []).length === 1, 'a je i v databázi (server uložil)');
  await page.click('[data-testid="buffer-panel"] .h-12 > button');
  expect(await cekej('[data-testid="buffer-toggle"]'), 'panel zásobníku zavřen');

  console.log('== skin: karta + Vrátit ==');
  fronta.push(nastroj('set_skin', { skin_id: 'sepia' }), text('SKIN-MOCK.'));
  await page.click('[data-testid="chat-input"]');
  // „vzhled“ = klíčové slovo skupiny nástrojů (chat.js SKUPINY_KLICE.vzhled); bez něj server
  // set_skin nenabídne, pojistka volání zopakuje a podvržená fronta vydá text místo karty
  await page.keyboard.type('Přepni vzhled na sépii');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-skin"]'), 'karta skinu');
  await sleep(300);
  const cacheSkin = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('kb-skin-cache') || '{}').id || ''; } catch { return ''; } });
  expect(cacheSkin === 'sepia' && !!(await page.$('#kb-skin')), `skin sépie aplikován v prohlížeči (${cacheSkin})`);
  expect((await inst.api('GET', `/api/collections/users/records/${me.id}`, { token: A })).json.skin_id === 'sepia', 'skin uložen na účtu');
  await page.click('[data-testid="chat-skin-vratit"]');
  await sleep(500);
  const cacheZpet = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('kb-skin-cache') || '{}').id || ''; } catch { return ''; } });
  expect(cacheZpet !== 'sepia', `Vrátit přepnul skin zpět (${cacheZpet})`);
  const uPo = (await inst.api('GET', `/api/collections/users/records/${me.id}`, { token: A })).json;
  expect(uPo.skin_id !== 'sepia', `Vrátit uložil původní skin na účet (${uPo.skin_id})`);

  console.log('== tažení šířky ==');
  const rez = await page.$('[data-testid="chat-resize"]');
  const rb = await rez.boundingBox();
  await page.mouse.move(rb.x + 1, rb.y + 200);
  await page.mouse.down();
  await page.mouse.move(rb.x - 120, rb.y + 200, { steps: 6 });
  await page.mouse.up();
  await sleep(300);
  const box1 = await (await page.$('[data-testid="chat-panel"]')).boundingBox();
  expect(Math.round(box1.width) >= Math.round(box0.width) + 100, `panel širší o tažení (${Math.round(box0.width)} → ${Math.round(box1.width)})`);
  await page.reload({ waitUntil: 'networkidle2' });
  await cekej('[data-testid="chat-panel"]');
  const box2 = await (await page.$('[data-testid="chat-panel"]')).boundingBox();
  expect(Math.abs(box2.width - box1.width) < 4, 'šířka přežila reload');
  expect(await cekejText('VLOZENO'), 'po reloadu se rozhovor načetl ze serveru');

  console.log('== paměť (od 1. 10. 2026 připnutá v Dokumentech, tlačítko v hlavičce zrušeno) ==');
  expect(!(await page.$('[data-testid="chat-pamet-btn"]')), 'v hlavičce asistenta už tlačítko Paměť není');
  await page.click('[data-testid="chat-dokumenty-btn"]');
  await cekej('[data-testid="chat-dokumenty"]');
  if (await page.$('[data-testid="chat-dok-zpet"]')) await page.click('[data-testid="chat-dok-zpet"]'); // panel si pamatuje naposledy otevřený dokument
  expect(await cekej('[data-testid="chat-dok-pamet"]'), 'v Dokumentech je (pod seznamem) odkaz na paměť');
  await page.click('[data-testid="chat-dok-pamet"]');
  expect(await cekej('[data-testid="chat-pamet-text"]'), 'pohled paměti');
  await page.click('[data-testid="chat-pamet-text"]');
  await page.keyboard.type('- Píšu stručně');
  await page.click('[data-testid="chat-pamet-uloz"]');
  await sleep(600);
  const pamet = (await inst.api('GET', '/api/kb/chat/pamet', { token: A })).json;
  expect(/Píšu stručně/.test(pamet.text), 'paměť uložena přes UI');
  await page.click('[data-testid="chat-dok-zavrit"]');
  expect(await cekej('[data-testid="chat-input"]') && !(await page.$('[data-testid="chat-dokumenty"]')), 'zpět do rozhovoru');

  console.log('== přepínač v hlavičce, editor mapy s kontextem ==');
  await page.click('[data-testid="chat-toggle"]');
  expect(await cekej('[data-testid="chat-tab"]'), 'tlačítko v hlavičce panel zavře (ouško zpět)');
  await page.goto(`${inst.base}/map/${map.id}`, { waitUntil: 'networkidle2' });
  expect(await cekej('[data-testid="chat-tab"]'), 'ouško i v editoru mapy');
  // LIŠTA MAPY × PANEL ASISTENTA (Richard 27. 10. 2026: „ať pořád máš notifikace a víš, kde jsi, i v asistentovi“):
  // lišta je ukotvená přes CELÉ okno a panel začíná POD její spodní hranou — v obou šířkách (ikonová < 1850 px
  // i textová ≥ 1850 px). Nahrazuje pravidlo z 2. 10. („asistent neposouvá lištu, ale je přes ní“), které na
  // široké liště panelem zakrývalo právě zvonek a panáčka. Šipka Zpět, směr i Zarovnat se nehnou, mapa se zúží.
  const polohaListy = () => page.evaluate(() => {
    const h = document.querySelector('[data-app-header]');
    const zpet = [...h.querySelectorAll('button')].find((b) => b.querySelector('svg.lucide-arrow-left'));
    const r = (el) => { const x = el?.getBoundingClientRect(); return x ? `${Math.round(x.left)}+${Math.round(x.width)}` : null; };
    // vypnuté tlačítko (Vrátit zpět bez historie) má pointer-events none → elementFromPoint ho nevidí, zakryté není
    const vidne = [...h.querySelectorAll('button')].filter((b) => b.offsetParent && !b.disabled);
    const nahore = (b) => { const x = b.getBoundingClientRect(); const el = document.elementFromPoint(x.x + x.width / 2, x.y + x.height / 2); return !!el && b.contains(el); };
    const zvonek = vidne.find((b) => b.querySelector('svg.lucide-bell'));
    const panacek = h.querySelector('button[data-user-menu]');
    return {
      zpet: r(zpet), smer: r(h.querySelector('button[data-dir="vertical"]')),
      zarovnat: r(vidne.find((b) => (b.getAttribute('data-testid') || '').startsWith('toolbar-zarovnat'))),
      lista: r(h), okno: window.innerWidth, spodek: Math.round(h.getBoundingClientRect().bottom),
      nejpravejsi: Math.round(Math.max(...vidne.map((b) => b.getBoundingClientRect().right))),
      zakryto: vidne.filter((b) => !nahore(b)).length,
      zvonek: !!zvonek && nahore(zvonek), panacek: !!panacek && nahore(panacek),
      platno: Math.round(document.querySelector('.react-flow').getBoundingClientRect().right),
    };
  });
  const panelOd = () => page.$eval('[data-testid="chat-panel"]', (p) => ({ l: Math.round(p.getBoundingClientRect().left), t: Math.round(p.getBoundingClientRect().top) }));
  await sleep(600);
  const uzkaPred = await polohaListy();
  await (await page.$('[data-testid="chat-tab"]')).click();
  await cekej('[data-testid="chat-panel"]');
  await sleep(600); // doběhne přechod odsunu
  const uzkaPo = await polohaListy();
  let panelP = await panelOd();
  expect(!!uzkaPred.zpet && uzkaPo.zpet === uzkaPred.zpet, `ikonová lišta (1400 px): šipka Zpět zůstala na místě (${uzkaPred.zpet} → ${uzkaPo.zpet})`);
  expect(uzkaPo.lista === '0+1400' && panelP.t === uzkaPo.spodek, `lišta přes celé okno, panel začíná pod ní (lišta ${uzkaPo.lista}, spodek ${uzkaPo.spodek}, panel od y=${panelP.t})`);
  expect(uzkaPo.zakryto === 0 && uzkaPo.zvonek && uzkaPo.panacek, `žádné tlačítko lišty není pod panelem, zvonek i panáček klikací (zakryto ${uzkaPo.zakryto})`);
  expect(uzkaPo.platno <= panelP.l + 1, `mapa pod lištou se zúžila vedle panelu (plátno ${uzkaPo.platno}, panel od ${panelP.l})`);
  await page.setViewport({ width: 1920, height: 900 });
  await sleep(800);
  await page.click('[data-testid="chat-zavrit"]');
  await cekej('[data-testid="chat-tab"]');
  await sleep(600);
  const sirokaPred = await polohaListy();
  await (await page.$('[data-testid="chat-tab"]')).click();
  await cekej('[data-testid="chat-panel"]');
  await sleep(600);
  const sirokaPo = await polohaListy();
  panelP = await panelOd();
  expect(!!sirokaPred.zarovnat && ['zpet', 'smer', 'zarovnat'].every((k) => sirokaPo[k] === sirokaPred[k]), `široká lišta (1920 px): otevřený asistent s ní nepohnul — Zpět, směr i Zarovnat na místě (${JSON.stringify(sirokaPred)} → ${JSON.stringify(sirokaPo)})`);
  expect(sirokaPo.lista === '0+1920' && panelP.t === sirokaPo.spodek && sirokaPo.zakryto === 0 && sirokaPo.zvonek && sirokaPo.panacek, `lišta přes celé okno, panel POD ní, zvonek i panáček klikací (lišta ${sirokaPo.lista}, panel od y=${panelP.t}, zakryto ${sirokaPo.zakryto})`);
  expect(sirokaPo.platno <= panelP.l + 1 && sirokaPo.platno < sirokaPred.platno, `mapa pod lištou se zúžila vedle panelu (plátno ${sirokaPred.platno} → ${sirokaPo.platno})`);
  await page.setViewport({ width: 1400, height: 900 });
  await sleep(800);
  fronta.push(text('Z-MAPY.'));
  await page.click('[data-testid="chat-novy"]');
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Kde jsem?');
  await page.keyboard.press('Enter');
  expect(await cekejText('Z-MAPY'), 'odpověď v editoru');
  const vMapa = volani[volani.length - 1];
  const uzivMapa = vMapa.messages.filter((m) => m.role === 'user').pop().content;
  expect(/^\[Uživatel je právě v mapě „Truhlářství“\]\nKde jsem\?$/.test(uzivMapa), `server ví, že uživatel je v mapě Truhlářství (závorka u zprávy: ${uzivMapa.slice(0, 80)})`);

  console.log('== vybraný uzel v editoru → asistent ho zná; odznačení ho zapomene ==');
  const boxUzlu = await page.evaluate(() => {
    const n = [...document.querySelectorAll('.react-flow__node')].find((x) => (x.textContent || '').includes('Poslat poptávku'));
    if (!n) return null; const b = n.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + 24 };
  });
  expect(!!boxUzlu, 'uzel „Poslat poptávku“ je na plátně');
  await page.mouse.click(boxUzlu.x, boxUzlu.y);
  await sleep(300);
  expect(await page.evaluate(() => !!document.querySelector('.react-flow__node.selected')), 'klepnutí uzel vybralo');
  fronta.push(text('KROK-MOCK.'));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Rozepiš tenhle krok');
  await page.keyboard.press('Enter');
  expect(await cekejText('KROK-MOCK'), 'odpověď s vybraným uzlem');
  const uzivUzel = volani[volani.length - 1].messages.filter((m) => m.role === 'user').pop().content;
  expect(/^\[Uživatel je právě v mapě „Truhlářství“, vybraný uzel „Poslat poptávku“\]\nRozepiš tenhle krok$/.test(uzivUzel), `server dostal vybraný uzel podle názvu v závorce u zprávy (${uzivUzel.slice(0, 100)})`);
  expect(systemZ(volani[volani.length - 1]) === systemZ(vMapa), 'systémová zpráva se výběrem uzlu nezměnila (cache prefixu)');
  const boxPlatna = await page.evaluate(() => { const p = document.querySelector('.react-flow__pane'); if (!p) return null; const b = p.getBoundingClientRect(); return { x: b.x + 30, y: b.y + b.height - 40 }; });
  await page.mouse.click(boxPlatna.x, boxPlatna.y);
  await sleep(300);
  expect(await page.evaluate(() => !document.querySelector('.react-flow__node.selected')), 'klepnutí na plátno uzel odznačilo');
  fronta.push(text('BEZ-KROKU.'));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('A teď?');
  await page.keyboard.press('Enter');
  expect(await cekejText('BEZ-KROKU'), 'odpověď bez uzlu');
  expect(!/vybraný uzel/.test(volani[volani.length - 1].messages.filter((m) => m.role === 'user').pop().content), 'po odznačení uzel v závorce není');

  console.log('== „kdy to budu řešit“ přes asistenta → karta s odkazem na uzel, v mapě štítek Plán ==');
  // Richard 14. 9. 2026: plán z Mého dne v mapě nebyl vidět; karta po naplánování „nenabídla ukázat uzel“
  const zitra = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  fronta.push(nastroj('update_node', { map_id: 'Truhlářství', node_id: 'Poslat poptávku', planned_on: zitra }));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Poptávku budu řešit zítra');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-akce"][data-stav="ceka"]'), 'karta plánu čeká na potvrzení');
  const popisPlanu = await page.evaluate(() => document.querySelector('[data-testid="chat-akce"][data-stav="ceka"]')?.innerText || '');
  expect(/Naplánovat „Poslat poptávku“/.test(popisPlanu) && /termín se nemění/.test(popisPlanu), `karta říká, že jde o plán, ne termín (${popisPlanu.slice(0, 80)})`);
  fronta.push(text('NAPLANOVANO.'));
  await page.click('[data-testid="chat-akce"][data-stav="ceka"] [data-testid="chat-akce-ano"]');
  expect(await cekejText('NAPLANOVANO'), 'model dopověděl');
  // toast „mapa sloučena“ po akci asistenta nesmí zakrýt políčko chatu (dřív psaní šlo do toastu)
  const toastVsInput = await page.evaluate(() => { const v = document.querySelector('[data-testid="toast-viewport"]'); const i = document.querySelector('[data-testid="chat-input"]').getBoundingClientRect(); const p = document.querySelector('[data-testid="chat-panel"]').getBoundingClientRect(); const vb = v ? v.getBoundingClientRect() : null; return { right: v ? getComputedStyle(v).right : null, prekryv: vb ? vb.right > i.left + 1 && vb.bottom > i.top : null, panelLeft: Math.round(p.left), viewportRight: vb ? Math.round(vb.right) : null }; });
  expect(toastVsInput.prekryv === false && toastVsInput.viewportRight <= toastVsInput.panelLeft + 1, `výřez toastů je vlevo od otevřeného panelu, nekryje políčko chatu (${JSON.stringify(toastVsInput)})`);
  const posledniKarta = await page.evaluate(() => { const k = [...document.querySelectorAll('[data-testid="chat-akce"]')].pop(); return k ? { stav: k.getAttribute('data-stav'), odkaz: k.querySelector('[data-testid="chat-akce-odkaz"]')?.innerText || '', href: k.querySelector('[data-testid="chat-akce-odkaz"]')?.getAttribute('href') || '' } : null; });
  expect(!!posledniKarta && posledniKarta.stav === 'hotovo' && /Ukázat/.test(posledniKarta.odkaz) && /\?node=n1$/.test(posledniKarta.href), `hotová karta plánu nabízí odkaz na UZEL (${JSON.stringify(posledniKarta)})`);
  const stitek = async () => page.evaluate(() => { const n = [...document.querySelectorAll('.react-flow__node')].find((x) => (x.textContent || '').includes('Poslat poptávku')); return n?.querySelector('[data-testid="node-planned"]')?.innerText || ''; });
  let planStitek = ''; for (let i = 0; i < 40 && !planStitek; i++) { planStitek = await stitek(); if (!planStitek) await sleep(250); }
  expect(/Plán/.test(planStitek), `uzel v mapě ukazuje štítek Plán s datem (${planStitek})`);
  const mapPlan = (await inst.api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: A })).json;
  expect(mapPlan.nodes.some((n) => n.id === 'n1' && n.data.plannedOn === zitra), 'plán je uložený v uzlu mapy (plannedOn)');
  expect(await page.evaluate(() => !document.querySelector('[data-testid="chat-model"]')), 'přepínač modelu v panelu není (model se řídí v pozadí)');

  console.log('== akce z chatu se v OTEVŘENÉM editoru projeví bez reloadu ==');
  const napad2 = (await inst.api('POST', '/api/collections/buffer_nodes/records', { token: A, body: { title: 'Objednat dýhu', owner: me.id } })).json;
  const uzluPred = await page.evaluate(() => document.querySelectorAll('.react-flow__node').length);
  fronta.push(nastroj('add_idea_to_map', { idea_id: 'Objednat dýhu', map_id: 'Truhlářství', parent_id: 'Poslat poptávku' }));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Vlož dýhu k poptávce');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-akce"][data-stav="ceka"]'), 'karta akce v editoru');
  fronta.push(text('VLOZENO-EDITOR.'));
  await page.click('[data-testid="chat-akce-ano"]');
  expect(await cekej('[data-testid="chat-akce"][data-stav="hotovo"]', 15000), 'akce provedena');
  let uzluPo = uzluPred;
  for (let i = 0; i < 40 && uzluPo <= uzluPred; i++) { await sleep(250); uzluPo = await page.evaluate(() => document.querySelectorAll('.react-flow__node').length); }
  expect(uzluPo === uzluPred + 1, `nový uzel se na plátně objevil sám (${uzluPred} → ${uzluPo}, bez reloadu)`);
  expect(await page.evaluate(() => document.body.innerText.includes('Objednat dýhu')), 'uzel má název nápadu');
  // v rozhovoru už je i hotová karta plánu s odkazem → klikat na POSLEDNÍ odkaz (na nový uzel)
  // trénink mozku přes mapu: odkaz z karty ho musí zavřít, jinak mapa zůstane schovaná (Richard 16. 11. 2026)
  await page.click('[data-testid="chat-brain-toggle"]');
  expect(await cekej('[data-testid="brain-vrstva"]', 10000), 'trénink mozku otevřený přes mapu');
  const odkazy = await page.$$('[data-testid="chat-akce-odkaz"]');
  await odkazy[odkazy.length - 1].click();
  await sleep(1200);
  expect(!(await page.$('[data-testid="brain-vrstva"]')), 'odkaz z karty trénink mozku zavřel — mapa je vidět');
  expect(/\?node=/.test(page.url()), `odkaz z karty vede na ?node= (${page.url().slice(-40)})`);
  expect(await page.evaluate(() => [...document.querySelectorAll('.react-flow__node.selected')].some((n) => n.innerText.includes('Objednat dýhu'))), 'editor najel na nový uzel a označil ho (mapa byla otevřená)');
  expect(!!napad2.id, 'nápad pro editor založen');

  console.log('== čip Ranní porada → nový rozhovor v režimu; úvod složí aplikace hned (Richard 1. 10. 2026) ==');
  await page.click('[data-testid="chat-novy"]');
  const predPorada = volani.length;
  await page.click('[data-testid="chat-chip-porada"]');
  expect(await cekej('[data-testid="chat-otazky"]', 5000), 'porada: úvodní otázka je tu hned');
  expect(await cekejText('co máte v hlavě', 3000) && await cekejText('Máte něco na papíře nebo v hlavě?', 1000), 'porada: výzva vypsat, co je v hlavě, s otázkou');
  expect(await cekejText('Ranní porada'), 'titulek rozhovoru = Ranní porada');
  expect(volani.length === predPorada, `úvod porady bez volání modelu (${volani.length - predPorada})`);
  fronta.push(text('PORADA-UI-MOCK.'));
  await page.evaluate(() => [...document.querySelectorAll('[data-testid="chat-otazka-volba"]')].find((b) => /Nic nemám/.test(b.innerText)).click());
  await page.click('[data-testid="chat-otazky-odeslat"]');
  expect(await cekejText('PORADA-UI-MOCK'), 'porada odpověděla');
  const vP = volani[volani.length - 1];
  expect(/RANNÍ PORADA/.test(systemZ(vP)) && vP.messages.some((m) => m.role === 'user' && /ranní poradu/.test(m.content)), 'server dostal režim porada a složil úvodní zprávu');

  console.log('== Noční plánování: rámeček schovaný (Richard 11. 11. 2026), režim zůstává (pravidla, historie s ☾) ==');
  await page.click('[data-testid="chat-novy"]');
  expect(await cekej('[data-testid="chat-ai-blok"]'), 'prázdný rozhovor je vykreslený (AI blok)');
  expect((await page.$('[data-testid="chat-nocni-nabidka"]')) === null && (await page.$('[data-testid="chat-chip-nocni"]')) === null, 'v prázdném rozhovoru není rámeček ani čip Nočního plánování');
  const rN = await inst.api('POST', '/api/kb/chat', { token: A, body: { mode: 'nocni', message: '', context: { route: '/' } } });
  expect(rN.status === 200 && rN.json.chat.mode === 'nocni', `režim nocni dál funguje (server, ${rN.status})`);
  await page.reload({ waitUntil: 'networkidle2' }); // the list is loaded on start — a chat made over the API shows after a reload
  await cekej('[data-testid="chat-historie"]');
  await page.click('[data-testid="chat-historie"]');
  expect(await cekejTextDokumentu('☾ Noční plánování'), 'v historii má noční plánování ikonu měsíce');
  await page.keyboard.press('Escape');
  expect(await cekej('[data-testid="chat-panel"][data-pohled="chat"] [data-testid="chat-input"]'), 'Esc vrátí seznam rozhovorů zpět do rozhovoru');

  console.log('== přepnutí rozhovoru z historie: stav karty otázek nepřeteče do jiného rozhovoru ==');
  // nejdřív rozhovor se DVĚMA otázkami, potom nový s JEDNOU (čerstvě vykreslený) a z něj historií zpět do prvního —
  // dřív karta držela stav podle pořadí zprávy: druhá otázka nešla zvolit a Odeslat spadlo na TypeError
  await page.click('[data-testid="chat-novy"]');
  fronta.push(nastroj('ask_user', { questions: [{ text: 'DVE-A: Do kdy?', options: ['Do pátku', 'Do měsíce'] }, { text: 'DVE-B: Pro koho?', options: ['Pro tým', 'Pro mě'] }] }));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Dvojotazka pro test prepnuti');
  await page.keyboard.press('Enter');
  expect(await cekejText('DVE-B: Pro koho?'), 'rozhovor se dvěma otázkami je připravený');
  await page.click('[data-testid="chat-novy"]');
  fronta.push(nastroj('ask_user', { questions: [{ text: 'JEDNA: Kam s tím?', options: ['Do zásobníku', 'Do projektu'] }] }));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Jednootazka pro test prepnuti');
  await page.keyboard.press('Enter');
  expect(await cekejText('JEDNA: Kam s tím?'), 'rozhovor s jednou otázkou je připravený');
  // rozepsaná vlastní odpověď v kartě s jednou otázkou
  await page.click('[data-testid="chat-otazky"] input');
  await page.keyboard.type('rozepsano-v-jednom');
  await page.click('[data-testid="chat-historie"]');
  await cekejTextDokumentu('Dvojotazka pro test prepnuti');
  const polozkyHistoriePrep = await page.$$('[data-testid="chat-rozhovory-polozka"]');
  let kliknutoPrep = false;
  for (const el of polozkyHistoriePrep) { if (/Dvojotazka pro test prepnuti/.test(await el.evaluate((n) => n.innerText))) { await el.click(); kliknutoPrep = true; break; } }
  expect(kliknutoPrep && await cekejText('DVE-B: Pro koho?') && !(await textPanelu()).includes('JEDNA: Kam s tím?'), 'historie přepnula do rozhovoru se dvěma otázkami');
  const rozepsanePrep = await page.$$eval('[data-testid="chat-otazky"] input', (els) => els.map((e) => e.value).join('|'));
  expect(rozepsanePrep === '|', `rozepsaná odpověď z jiného rozhovoru se nepřenesla (${JSON.stringify(rozepsanePrep)})`);
  // zvolit odpověď u OBOU otázek a odeslat
  await page.evaluate(() => { const v = [...document.querySelectorAll('[data-testid="chat-otazka-volba"]')]; v.find((b) => b.innerText.trim() === 'Do pátku').click(); v.find((b) => b.innerText.trim() === 'Pro mě').click(); });
  const predDvePrep = volani.length;
  fronta.push(text('DVE-ODPOVED-MOCK'));
  await page.click('[data-testid="chat-otazky-odeslat"]');
  expect(await cekejText('DVE-ODPOVED-MOCK'), 'odpověď na obě otázky odešla a model odpověděl');
  const odeslanoPrep = JSON.stringify(((volani[predDvePrep] || {}).messages || []).slice(-1));
  expect(/1\) Do pátku/.test(odeslanoPrep) && /2\) Pro mě/.test(odeslanoPrep), `modelu došly obě odpovědi (${odeslanoPrep.slice(0, 200)})`);

  console.log('== obrázek: Ctrl+V, sponka, přetažení → přepis → karta se všemi položkami → zásobník ==');
  await page.click('[data-testid="chat-novy"]');
  // skutečný obrázek s textem (canvas v prohlížeči musí jít zmenšit — 1×1 px by nic nedokázal)
  const pngB64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 1600;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 1600); x.fillStyle = '#000'; x.font = '60px sans-serif';
    x.fillText('- koupit pilu', 60, 200); x.fillText('- web pro dílnu', 60, 300);
    return c.toDataURL('image/png').split(',')[1];
  });
  const vlozDo = (sel, druh) => page.evaluate((b64, sel2, druh2) => {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'poznamky.png', { type: 'image/png' }));
    const el = document.querySelector(sel2);
    if (!el) return false;
    if (druh2 === 'paste') el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    else { el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }
    return true;
  }, pngB64, sel, druh);
  const nahledVPolicku = () => page.evaluate(() => !!document.querySelector('[data-testid="chat-obrazek-nahled"] img'));

  expect(!!(await page.$('[data-testid="chat-obrazek"]')), 'u políčka je tlačítko Vložit obrázek');
  expect(await vlozDo('[data-testid="chat-input"]', 'paste'), 'Ctrl+V (událost vložení) do políčka odeslána');
  expect(await cekej('[data-testid="chat-obrazek-nahled"] img'), 'vložení ze schránky ukáže náhled nad políčkem');
  await page.click('[data-testid="chat-obrazek-zrus"]');
  await sleep(300);
  expect(!(await nahledVPolicku()), 'Odebrat obrázek náhled zruší');

  expect(await vlozDo('[data-testid="chat-form"]', 'drop'), 'přetažení souboru na políčko odesláno');
  expect(await cekej('[data-testid="chat-obrazek-nahled"] img'), 'přetažený obrázek ukáže náhled');
  // přetažení PDF: prohlížeč ho NEotevře (stránka zůstane). Od 18. 9. 2026 se PDF přijímá jako
  // příloha (text stran) — tenhle „soubor“ jsou jen 4 bajty hlavičky, takže se nepřečte a panel to řekne
  const urlPred = page.url();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([37, 80, 68, 70])], 'smlouva.pdf', { type: 'application/pdf' }));
    const el = document.querySelector('[data-testid="chat-form"]');
    el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    const ev = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    window.__pdfDropZachycen = ev.defaultPrevented;
  });
  await sleep(400);
  expect(await page.evaluate(() => window.__pdfDropZachycen === true) && page.url() === urlPred, 'přetažené PDF aplikace zachytí (prohlížeč ho neotevře)');
  expect(await cekej('[data-testid="chat-obrazek-chyba"]', 15000) && /Tohle není PDF/.test(await page.$eval('[data-testid="chat-obrazek-chyba"]', (el) => el.innerText)), 'u souboru, který není PDF, hláška „Tohle není PDF“ (skutečné PDF testuje ui-ai-chat-pdf.js)');
  await page.click('[data-testid="chat-obrazek-zrus"]');
  await sleep(300);

  const pngSoubor = `/tmp/kb-ui-chat-obrazek-${process.pid}.png`;
  require('fs').writeFileSync(pngSoubor, Buffer.from(pngB64, 'base64'));
  await (await page.$('[data-testid="chat-obrazek-input"]')).uploadFile(pngSoubor);
  expect(await cekej('[data-testid="chat-obrazek-nahled"] img'), 'výběr souboru sponkou ukáže náhled');
  require('fs').unlinkSync(pngSoubor);
  expect(await page.evaluate(() => !document.querySelector('[data-testid="chat-send"]').disabled), 'Odeslat jde i bez textu, jen s obrázkem');

  // přepis selže (karta nestíhá, záloha není) → chyba a obrázek i text zůstanou v políčku
  vizeSelhani = 1;
  const chybPred = chyby.length;
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('z tabule');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-chyba"]'), 'selhání přepisu = chyba v panelu');
  await sleep(500);
  expect(await nahledVPolicku() && await page.$eval('[data-testid="chat-input"]', (el) => el.value) === 'z tabule', 'po selhání se obrázek i text vrátily do políčka');
  // záměrná 502 z tohohle kroku se do „konzole bez chyb“ nepočítá — jiné chyby ano
  const zKroku = chyby.splice(chybPred);
  chyby.push(...zKroku.filter((c) => !/status of 502/.test(c)));

  const predVizeUI = volaniVize.length;
  const predUI = volani.length;
  frontaVize.push('- koupit pilu\n- web pro dílnu');
  fronta.push(nastroj('add_ideas', { items: [{ title: 'koupit pilu' }, { title: 'web pro dílnu' }] }));
  await page.click('[data-testid="chat-send"]');
  expect(await cekej('[data-testid="chat-akce"]', 20000), 'po přepisu karta k potvrzení');
  expect(await cekej('[data-testid="chat-zprava-obrazek"]'), 'u zprávy uživatele je náhled obrázku');
  const prepisUI = await page.$eval('[data-testid="chat-zprava-prepis"]', (el) => el.innerText).catch(() => '');
  expect(/Přečteno z obrázku/.test(prepisUI) && /koupit pilu/.test(prepisUI), `přepis je vidět v bublině (${prepisUI.replace(/\n/g, ' | ').slice(0, 80)})`);
  expect(!(await textPanelu()).includes('[Přepis obrázku]'), 'technická značka přepisu se uživateli neukazuje');
  expect(/z tabule/.test(await page.$eval('[data-testid="chat-msg"][data-role="user"]', (el) => el.innerText)), 'doprovodný text je v bublině');
  expect(!(await nahledVPolicku()) && await page.$eval('[data-testid="chat-input"]', (el) => el.value) === '', 'po odeslání je políčko prázdné');
  const radkyUI = await page.$$eval('[data-testid="chat-akce-strom-uzel"]', (els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim())).catch(() => []);
  expect(radkyUI.join('|') === '• koupit pilu|• web pro dílnu', `karta vypíše všechny položky (${radkyUI.join('|')})`);
  const vImg = volaniVize.slice(predVizeUI).pop();
  const vImgUser = vImg && vImg.messages.filter((m) => m.role === 'user').pop();
  expect(!!vImgUser && Array.isArray(vImgUser.images) && /^\/9j\//.test(vImgUser.images[0]), 'vision model dostal obrázek zmenšený prohlížečem na JPEG');
  expect(volani.slice(predUI).every((v) => v.messages.every((m) => !m.images)), 'chat model obrázek nedostal');
  fronta.push(text('ULOZENO-OBRAZEK-MOCK'));
  await page.click('[data-testid="chat-akce-ano"]');
  expect(await cekejText('ULOZENO-OBRAZEK-MOCK'), 'potvrzení → model dopověděl');
  const zasobnikUI = ((await inst.api('GET', '/api/collections/buffer_nodes/records?perPage=200', { token: A })).json.items || []).map((x) => x.title);
  expect(zasobnikUI.includes('koupit pilu') && zasobnikUI.includes('web pro dílnu'), 'položky z obrázku jsou v zásobníku nápadů');
  await page.reload({ waitUntil: 'networkidle2' });
  expect(await cekej('[data-testid="chat-zprava-obrazek"]'), 'náhled obrázku přežije reload (je uložený u zprávy)');

  // založený projekt: pod závěrečnou odpovědí tlačítko Otevřít projekt (Richard 16. 9. 2026)
  fronta.push(nastroj('create_project', { title: 'Projekt z obrázku', goal: 'Zkouška', outline: [{ title: 'koupit pilu' }] }));
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Založ z toho nový projekt');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-akce"][data-stav="ceka"]', 15000), 'karta Založit projekt');
  fronta.push({ content: 'PROJEKT-HOTOV-MOCK', tool_calls: [{ function: { name: 'suggest_next', arguments: { suggestions: ['Rozplánuj kroky'] } } }] });
  await page.click('[data-testid="chat-akce"][data-stav="ceka"] [data-testid="chat-akce-ano"]');
  expect(await cekej('[data-testid="chat-otevrit-projekt"]', 15000), 'pod odpovědí je tlačítko Otevřít projekt');
  expect(/Projekt z obrázku/.test(await page.$eval('[data-testid="chat-otevrit-projekt"]', (el) => el.innerText)), 'tlačítko nese název projektu');
  expect(await page.evaluate(() => (document.querySelector('[data-testid="chat-panel"]').innerText.match(/PROJEKT-HOTOV-MOCK/g) || []).length === 1), 'závěrečná odpověď jen jednou');
  // čipy pod odpovědí, která skončila textem + suggest_next, musí jít kliknout (Richard 16. 9.: „nelze klikat")
  // neaktivní čip je jen text (span), aktivní je tlačítko chat-navrh
  const klikaci = await page.$$eval('[data-testid="chat-navrh"]', (els) => els.map((x) => x.innerText));
  expect(klikaci.includes('Rozplánuj kroky'), `čip „co dál" pod takovou odpovědí je klikací tlačítko (${JSON.stringify(klikaci)})`);
  const predCip = volani.length;
  fronta.push(text('CIP-KLIK-MOCK'));
  const rozplanuj = (await page.$$('[data-testid="chat-navrh"]')).pop();
  if (rozplanuj) await rozplanuj.click();
  expect(await cekejText('CIP-KLIK-MOCK') && volani.length > predCip, 'klik na čip pošle zprávu');
  // relax „vedle“ by cílovou mapu zakryl (klik-test 19. 10.) → odkaz z karty ho ukončí
  await page.click('[data-testid="chat-relax-toggle"]');
  expect(await cekej('[data-testid="relax-vrstva"]'), 'relax vedle chatu běží');
  await page.click('[data-testid="chat-otevrit-projekt"]');
  await sleep(1500);
  expect((await page.$('[data-testid="relax-vrstva"]')) === null, 'odkaz z karty relax ukončil (mapa není zakrytá)');
  expect(/\/map\/[a-z0-9]+/.test(page.url()), `tlačítko otevře mapu projektu (${page.url().slice(-30)})`);
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  // další sekce hledá první odkaz v rozhovoru → začít čistý rozhovor
  if (await cekej('[data-testid="chat-novy"]')) await page.click('[data-testid="chat-novy"]');

  console.log('== telefon: minimalizovaný chat = lišta dole, psaní panel otevře, odkaz z karty panel schová ==');
  await page.setViewport({ width: 400, height: 800 });
  await page.evaluate(() => localStorage.setItem('kb-chat-open', '0'));
  await page.goto(`${inst.base}/map/${map.id}`, { waitUntil: 'networkidle2' });
  expect(await cekej('[data-testid="chat-bar"]'), 'na úzkém displeji je dole lišta chatu');
  // robot v horní liště editoru (jako na titulce) panel otevře, šipka dolů v hlavičce ho vrátí do lišty
  await page.click('[data-testid="toolbar-asistent-mobil"]');
  expect(await cekej('[data-testid="chat-panel"]'), 'tlačítko Asistent v horní liště mapy panel otevře');
  await page.click('[data-testid="chat-zavrit"]');
  expect(await cekej('[data-testid="chat-bar"]'), 'šipka dolů v hlavičce panel zmenší do lišty');
  fronta.push(text('MOBIL-MOCK.'));
  await page.click('[data-testid="chat-bar-rozbalit"]');
  expect(await cekej('[data-testid="chat-panel"]'), 'šipka nahoru v liště otevře panel');
  await sleep(300);
  expect(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-testid') === 'chat-input'), 'fokus přešel do políčka panelu (klávesnice zůstane)');
  await page.keyboard.type('Ahoj z mobilu');
  await page.keyboard.press('Enter');
  expect(await cekejText('MOBIL-MOCK'), 'odpověď v panelu na mobilu');
  // jiný název než „Koupit novou pilu“ — ten už v mapě JE (krok výš) a od v0.73 server duplicitu ve větvi odmítne před kartou
  fronta.push(nastroj('add_idea_to_map', { idea_id: 'Koupit hoblík', map_id: 'Truhlářství', parent_id: 'apex' }));
  await inst.api('POST', '/api/collections/buffer_nodes/records', { token: A, body: { title: 'Koupit hoblík', owner: me.id } });
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Vlož hoblík');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-akce"][data-stav="ceka"]'), 'karta akce na mobilu');
  fronta.push(text('VLOZENO-MOBIL.'));
  await page.click('[data-testid="chat-akce-ano"]');
  expect(await cekej('[data-testid="chat-akce-odkaz"]', 15000), 'odkaz Ukázat v mapě');
  await page.click('[data-testid="chat-akce-odkaz"]');
  expect(await cekej('[data-testid="chat-bar"]'), 'na mobilu odkaz z karty panel schová (lišta dole, mapa vidět)');
  expect(/\?node=/.test(page.url()), 'a adresa vede na uzel');
  await page.click('[data-testid="chat-bar-rozbalit"]');
  expect(await cekej('[data-testid="chat-panel"]'), 'šipka nahoru v liště panel rozbalí');
  // robot vlevo nahoře minimalizuje stejně jako šipka vpravo (Richard 29. 9. 2026)
  // hned po provedené akci svítí nahoře toast — dřív ležel přes hlavičku panelu a klepnutí bral on;
  // otevřený panel ho na telefonu posune pod svou hlavičku (CSS proměnná čtená ve výřezu toastů)
  // hlavička panelu je pod ukotvenou horní lištou (27. 10. 2026) → toasty o její výšku níž
  const toastTop = await page.evaluate(() => ({ ocek: `${Math.round(document.querySelector('[data-app-header]').getBoundingClientRect().bottom) + 48}px`, prom: document.documentElement.style.getPropertyValue('--kb-toast-top'), css: getComputedStyle(document.querySelector('[data-testid="toast-viewport"]')).top }));
  expect(toastTop.prom === toastTop.ocek && toastTop.css === toastTop.ocek, `toasty na telefonu leží pod hlavičkou otevřeného panelu (lišta + 48 px = ${toastTop.ocek}, je ${toastTop.prom}/${toastTop.css}), ne přes její tlačítka`);
  // (robot vlevo nahoře nahradil 10. 11. 2026 ☰ Rozhovory podle schváleného náhledu — minimalizuje šipka vpravo)
  await page.click('[data-testid="chat-zavrit"]');
  expect(await cekej('[data-testid="chat-bar"]'), 'klepnutí na šipku v hlavičce chat zmenší do lišty (i s toastem na obrazovce)');
  await page.click('[data-testid="chat-bar-rozbalit"]');
  expect(await cekej('[data-testid="chat-panel"]'), 'a lišta ho zase rozbalí');
  await page.click('[data-testid="chat-input"]');
  await page.keyboard.type('Rozepsan');
  await page.click('[data-testid="chat-zmensit"]');
  expect(await cekej('[data-testid="chat-bar"]'), 'šipka dolů u políčka chat zmenší do lišty');
  await sleep(300);
  expect(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-testid') === 'chat-bar-input'), 'fokus přešel do políčka lišty (klávesnice zůstane)');
  expect(await page.$eval('[data-testid="chat-bar-input"]', (el) => el.value) === 'Rozepsan', 'rozepsaný text přežil zmenšení');
  await page.keyboard.type('á zpráva z lišty');
  fronta.push(text('Z-LISTY-MOCK odpověď.'));
  await page.keyboard.press('Enter');
  let barText = '';
  for (let i = 0; i < 40; i++) { barText = await page.$eval('[data-testid="chat-bar-text"]', (el) => el.textContent).catch(() => ''); if (barText.includes('Z-LISTY-MOCK')) break; await sleep(250); }
  expect(barText.includes('Z-LISTY-MOCK') && !(await page.$('[data-testid="chat-panel"]')), 'odeslání z lišty: odpověď v liště, panel zůstal zmenšený (mapa vidět)');
  fronta.push(nastroj('ask_user', { questions: [{ text: 'Z lišty?', options: ['Ano', 'Ne'] }] }));
  await page.click('[data-testid="chat-bar-input"]');
  await page.keyboard.type('Zeptej se');
  await page.keyboard.press('Enter');
  expect(await cekej('[data-testid="chat-bar-karta"]'), 'čekající otázky hlásí lišta tečkou');
  await page.click('[data-testid="chat-bar-otevrit"]');
  expect(await cekej('[data-testid="chat-otazky"]'), 'klepnutí na řádek lišty otevře panel s otázkami');

  expect(chyby.length === 0, `konzole bez chyb (${chyby.slice(0, 2).join(' | ').slice(0, 160)})`);
}, { nazev: 'UI-AI-CHAT' });
