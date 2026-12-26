// Hlasovky v asistentovi — klik v prohlížeči s FALEŠNÝM mikrofonem (1. 10. 2026, fáze B).
// Chrome: --use-fake-ui-for-media-stream (povolení bez dotazu) · --use-fake-device-for-media-stream ·
// --use-file-for-fake-audio-capture=<wav> (mikrofon „mluví“ souborem). 127.0.0.1 je zabezpečený původ,
// takže getUserMedia jde i přes http. Podvržený přepis (OpenAI tvar) a chat model.
//
// Spuštění: KB_TEST_IMAGE=<image> node product/tests/ui-ai-hlasovka.js
const H = require('./_harness');
const { odpovezOkno } = require('./_app-dialogy');
const { expect, sleep } = H;
const fs = require('fs');
const os = require('os');
const path = require('path');

// 4 s tónu 440 Hz, 16 kHz mono 16bit PCM
function wav(sekund = 4) {
  const rate = 16000, n = rate * sekund, data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 8000), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

let rezim = 'ok';
const prepisy = [];
const whisperHandler = (req, res, telo) => {
  res.setHeader('Content-Type', 'application/json');
  if (!req.url.startsWith('/v1/audio/transcriptions')) { res.statusCode = 404; res.end('{}'); return; }
  const soubor = (telo.match(/name="file"; filename="([^"]+)"/) || [])[1] || '';
  prepisy.push(soubor);
  if (rezim === 'down') { res.statusCode = 503; res.end('{"error":{"message":"nejede"}}'); return; }
  res.end(JSON.stringify({ text: 'zítra objednat dřevo a zavolat klientovi' }));
};
const volaniChatu = [];
let chatSpadne = 0; // kolikrát má model vrátit 500 (selhání až po přepisu)
let chatZdrzeni = 0; // ms, než model odpoví (přepis musí být v bublině dřív než odpověď)
const chatHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end('{"models":[{"name":"m-a"}]}'); return; }
  volaniChatu.push(JSON.parse(body || '{}'));
  if (chatSpadne > 0) { chatSpadne -= 1; res.statusCode = 500; res.end('{"error":"model spadl"}'); return; }
  const odpoved = JSON.stringify({ message: { role: 'assistant', content: 'Obojí je v pořádku.' }, prompt_eval_count: 10, eval_count: 5, done: true });
  if (chatZdrzeni > 0) setTimeout(() => res.end(odpoved), chatZdrzeni); else res.end(odpoved);
};

H.beh(async () => {
  const wavSoubor = path.join(os.tmpdir(), `kb-hlas-${process.pid}.wav`);
  fs.writeFileSync(wavSoubor, wav(4));
  const opusSoubor = path.join(os.tmpdir(), `PTT-${process.pid}-WA0001.opus`);
  fs.writeFileSync(opusSoubor, Buffer.concat([Buffer.from('OggS\0\x02'), Buffer.alloc(400, 3)]));
  const whisper = await H.httpMock(whisperHandler);
  const chat = await H.httpMock(chatHandler);
  const env = { KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: chat.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0, KB_AI_MAX_PER_HOUR: 600,
    KB_TRANSCRIBE_PROVIDER: 'openai', KB_TRANSCRIBE_URL: whisper.base + '/v1/audio/transcriptions', KB_TRANSCRIBE_MODEL: 'whisper-1' };
  const inst = await H.startInstance({ slug: 'ui-hlas', addHostGateway: true, env });
  await inst.register('a@example.com', { name: 'Anna' });
  const A = await inst.login('a@example.com');
  // druhá instance HNED (ne uprostřed): start kontejneru přidá síťové rozhraní a Chrome by v otevřených
  // stránkách hlásil net::ERR_NETWORK_CHANGED (známý šum souběhu docker sítí)
  const inst2 = await H.startInstance({ slug: 'ui-hlas-limit', addHostGateway: true, env: Object.assign({}, env, { KB_CHAT_HLAS_MAX_S: 2 }) });
  await inst2.register('b@example.com', { name: 'Bára' });
  const B = await inst2.login('b@example.com');
  await sleep(3000); // síť po startu kontejnerů ať se ustálí dřív, než Chrome začne sledovat změny sítě
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wavSoubor}`];
  const { page, chyby, novaStranka } = await H.browser({ args });
  const priprav = async (p, tk) => p.evaluateOnNewDocument((t) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: {} })); /* relax (15. 10. 2026): ranní akvárium by překrylo mapu → vypnout */ try { localStorage.setItem('kb-relax-rano:' + JSON.parse(atob(t.split('.')[1])).id, new Date().toLocaleDateString('en-CA')); } catch {} localStorage.setItem('kb-chat-porada-ne', new Date().toLocaleDateString('en-CA')); localStorage.setItem('kb-mode', 'full'); }, tk);
  await priprav(page, A);
  const cekej = async (sel, ms = 10000, p = page) => p.waitForSelector(sel, { timeout: ms }).then(() => true).catch(() => false);
  const otevriPanel = async (p = page) => { await p.goto(`${inst.base}/`, { waitUntil: 'networkidle2' }); if (!(await cekej('[data-testid="chat-input"]', 3000, p))) { await cekej('[data-testid="chat-tab"]', 10000, p); await p.click('[data-testid="chat-tab"]'); } await cekej('[data-testid="chat-input"]', 10000, p); };
  const zpravUzivatele = async () => { const r = await inst.api('GET', '/api/kb/chat/seznam', { token: A }); let n = 0; for (const c of (r.json.chats || [])) { const d = await inst.api('GET', `/api/kb/chat/detail/${c.id}`, { token: A }); n += d.json.chat.messages.filter((m) => m.role === 'user').length; } return n; };

  console.log('== mikrofon → pruh → Odeslat → přepis → bublina ==');
  await otevriPanel();
  expect(await cekej('[data-testid="chat-hlas"]'), 'v políčku je tlačítko mikrofonu (server hlásí chat_voice)');
  await page.click('[data-testid="chat-hlas"]');
  expect(await cekej('[data-testid="chat-hlas-pruh"]') && !(await page.$('[data-testid="chat-input"]')), 'nahrávání: pruh místo políčka');
  await sleep(2300);
  const cas = await page.$eval('[data-testid="chat-hlas-cas"]', (el) => el.innerText);
  expect(/^0:0[2-3] \/ 5:00$/.test(cas.trim()), `pruh ukazuje čas a strop (${cas})`);
  const pred = prepisy.length;
  await page.click('[data-testid="chat-hlas-odeslat"]');
  expect(await cekej('[data-testid="chat-zprava-hlas"]', 20000), 'po odeslání bublina s hlasovkou (hned, s „přepisuji…“)');
  expect(await cekej('[data-testid="chat-zprava-hlas-prepis"]', 20000), 'po přepisu je v bublině text');
  expect(prepisy.length === pred + 1 && /\.webm$/.test(prepisy.at(-1)), `přepisovač dostal nahrávku z prohlížeče jako webm (${prepisy.at(-1)})`);
  const bublina = await page.$eval('[data-testid="chat-zprava-hlas"]', (el) => el.innerText);
  expect(/Hlasovka 0:0[2-3]/.test(bublina) && /objednat dřevo/.test(bublina), `bublina: délka + přepis (${bublina.replace(/\s+/g, ' ').slice(0, 90)})`);
  expect(await cekej('[data-testid="chat-input"]'), 'po odeslání je políčko zpátky');

  console.log('== tužka v bublině: oprava přepisu klávesnicí → asistent odpoví znovu (Richard 1. 10. 2026) ==');
  expect(await cekej('[data-testid="chat-prepis-upravit"]', 5000), 'u poslední hlasovky je po odpovědi tužka');
  const predOprava = volaniChatu.length;
  await page.click('[data-testid="chat-prepis-upravit"]');
  expect(await cekej('[data-testid="chat-prepis-pole"]', 3000), 'tužka otevře pole s přepisem');
  const vPoli = await page.$eval('[data-testid="chat-prepis-pole"]', (el) => el.value);
  expect(vPoli === 'zítra objednat dřevo a zavolat klientovi' && await page.$eval('[data-testid="chat-prepis-odeslat"]', (el) => el.disabled), `v poli je celý přepis a beze změny nejde odeslat (${vPoli})`);
  // psát klávesnicí (ne nastavením hodnoty): označit vše a přepsat
  await page.click('[data-testid="chat-prepis-pole"]');
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await page.keyboard.type('zítra objednat dveře a zavolat klientce');
  await page.click('[data-testid="chat-prepis-odeslat"]');
  expect(await cekej('[data-testid="chat-prepis-upraveno"]', 20000), 'po odeslání má bublina značku „upraveno“');
  await page.waitForFunction(() => !document.querySelector('[data-testid="chat-thinking"]'), { timeout: 20000 }).catch(() => {});
  const bublina2 = await page.$eval('[data-testid="chat-zprava-hlas"]', (el) => el.innerText);
  expect(/objednat dveře a zavolat klientce/.test(bublina2) && !/dřevo/.test(bublina2) && /upraveno/.test(bublina2), `bublina ukazuje opravený přepis (${bublina2.replace(/\s+/g, ' ').slice(0, 110)})`);
  const kModelu = JSON.stringify((volaniChatu.at(-1) || {}).messages || []);
  expect(volaniChatu.length === predOprava + 1 && /objednat dveře/.test(kModelu) && !/dřevo/.test(kModelu), `asistent odpověděl znovu jen nad opraveným textem (volání ${volaniChatu.length - predOprava})`);
  const odpovedi = await page.$$eval('[data-testid="chat-msg"][data-role="assistant"]', (els) => els.length);
  expect(odpovedi === 1, `stará odpověď je pryč, zůstala jedna nová (${odpovedi})`);
  await page.click('[data-testid="chat-prepis-upravit"]');
  await cekej('[data-testid="chat-prepis-pole"]', 3000);
  await page.keyboard.type(' navíc');
  await page.click('[data-testid="chat-prepis-zrusit"]');
  await sleep(500);
  expect(volaniChatu.length === predOprava + 1 && !(await page.$('[data-testid="chat-prepis-pole"]')) && !/navíc/.test(await page.$eval('[data-testid="chat-zprava-hlas"]', (el) => el.innerText)), 'Zrušit: pole zmizí, nic neodejde, text beze změny');

  console.log('== přepis je v bublině HNED, ne až s odpovědí (web 18. 12. 2026) ==');
  // the model answers 6 s after the transcript: the bubble must hold the text while the reply is still awaited,
  // and the field says "Thinking…" (v1.18.1: the bubble said "transcribing…" until the reply came)
  chatZdrzeni = 6000;
  await page.click('[data-testid="chat-hlas"]');
  await cekej('[data-testid="chat-hlas-pruh"]');
  await sleep(1800);
  const odpovediPred = await page.$$eval('[data-testid="chat-msg"][data-role="assistant"]', (els) => els.length);
  await page.click('[data-testid="chat-hlas-odeslat"]');
  const drivNez = await page.waitForFunction((n) => {
    const b = [...document.querySelectorAll('[data-testid="chat-zprava-hlas"]')].at(-1);
    const prepis = b && b.querySelector('[data-testid="chat-zprava-hlas-prepis"]');
    const odpovedi = document.querySelectorAll('[data-testid="chat-msg"][data-role="assistant"]').length;
    return prepis && /objednat dřevo/.test(prepis.innerText) && odpovedi === n ? true : null;
  }, { timeout: 20000 }, odpovediPred).then(() => true).catch(() => false);
  expect(drivNez, 'přepis hlasovky je v čekající bublině dřív, než přijde odpověď');
  const pole = drivNez ? await page.$eval('[data-testid="chat-hlas-odesila"]', (el) => el.innerText).catch(() => '') : '';
  expect(/Přemýšlím/.test(pole), `pole pod tím už nepíše „Přepisuji“, ale „Přemýšlím…“ (${pole.trim()})`);
  await page.waitForFunction(() => !document.querySelector('[data-testid="chat-thinking"]'), { timeout: 20000 }).catch(() => {});
  chatZdrzeni = 0;
  await sleep(500);

  console.log('== Zrušit = nic neodejde ==');
  const pred2 = prepisy.length;
  await page.click('[data-testid="chat-hlas"]');
  await cekej('[data-testid="chat-hlas-pruh"]');
  await sleep(1300);
  await page.click('[data-testid="chat-hlas-zrusit"]');
  await sleep(1500);
  expect(prepisy.length === pred2 && !(await page.$('[data-testid="chat-hlas-pruh"]')), 'zrušená nahrávka nikam nešla, pruh zmizel');

  console.log('== moc krátká nahrávka ==');
  await page.click('[data-testid="chat-hlas"]');
  await cekej('[data-testid="chat-hlas-pruh"]');
  await sleep(300);
  await page.click('[data-testid="chat-hlas-odeslat"]').catch(() => {});
  expect(await cekej('[data-testid="chat-hlas-chyba"]', 5000) && /krátká/.test(await page.$eval('[data-testid="chat-hlas-chyba"]', (el) => el.innerText)) && prepisy.length === pred2, 'pod 1 s: hláška „moc krátká“, nic neodešlo');
  await page.click('[data-testid="chat-hlas-chyba-zavrit"]');

  console.log('== přepis neběží → Neodesláno → Zkusit znovu ==');
  const predZpr = await zpravUzivatele();
  rezim = 'down';
  await page.click('[data-testid="chat-hlas"]');
  await cekej('[data-testid="chat-hlas-pruh"]');
  await sleep(1800);
  await page.click('[data-testid="chat-hlas-odeslat"]');
  expect(await cekej('[data-testid="chat-hlas-neodeslano"]', 20000), 'přepis selhal → pruh Neodesláno (nahrávka zůstala)');
  expect(!!(await page.$('[data-testid="chat-hlas-stahnout"][download]')), 'nahrávku jde stáhnout');
  rezim = 'ok';
  await page.click('[data-testid="chat-hlas-znovu"]');
  expect(await cekej('[data-testid="chat-input"]', 20000) && !(await page.$('[data-testid="chat-hlas-neodeslano"]')), 'Zkusit znovu → odešla, políčko zpátky');
  await sleep(500);
  expect(await zpravUzivatele() === predZpr + 1, 'po chybě a opakování je v rozhovoru právě jedna nová zpráva');

  console.log('== výpadek sítě při odeslání → nahrávka zůstane (dřív zmizela), po obnovení odejde ==');
  const nahraj = async (ms = 1800) => { await page.click('[data-testid="chat-hlas"]'); await cekej('[data-testid="chat-hlas-pruh"]'); await sleep(ms); await page.click('[data-testid="chat-hlas-odeslat"]'); };
  let zasah = 'sit'; // sit = požadavek se ztratí · kvota = brána odmítne 429 · '' = nic
  await page.setRequestInterception(true);
  const naPozadavek = (rq) => {
    if (zasah && rq.method() === 'POST' && /\/api\/kb\/chat$/.test(rq.url())) {
      const z = zasah; zasah = '';
      if (z === 'sit') return rq.abort('failed');
      return rq.respond({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Vyčerpán měsíční limit AI operací. Kontaktujte poskytovatele.', code: 'ai_hlas' }) });
    }
    return rq.continue();
  };
  page.on('request', naPozadavek);
  const predSit = await zpravUzivatele();
  const prepisuPredSit = prepisy.length;
  await nahraj();
  expect(await cekej('[data-testid="chat-hlas-neodeslano"]', 20000) && prepisy.length === prepisuPredSit && await zpravUzivatele() === predSit, 'požadavek se ztratil → pruh Neodesláno, nahrávka zůstala, na server nic nedošlo');
  await page.click('[data-testid="chat-hlas-znovu"]');
  expect(await cekej('[data-testid="chat-input"]', 20000) && !(await page.$('[data-testid="chat-hlas-neodeslano"]')), 'po obnovení sítě Zkusit znovu → odešla');
  await sleep(500);
  expect(await zpravUzivatele() === predSit + 1, 'v rozhovoru je právě jedna nová zpráva');

  console.log('== brána odmítne 429 (měsíční limit) → její text, ne „hodinový strop“; nahrávka zůstane ==');
  zasah = 'kvota';
  await nahraj();
  expect(await cekej('[data-testid="chat-hlas-neodeslano"]', 20000), '429 z brány → nahrávka zůstala v pruhu');
  const textChyby = await page.$eval('[data-testid="chat-chyba"]', (el) => el.innerText).catch(() => '');
  expect(/měsíční limit AI operací/.test(textChyby) && !/hodinový strop/.test(textChyby), `hláška říká, co se stalo (${textChyby})`);
  await page.click('[data-testid="chat-hlas-zahodit"]');
  const otazkaZahodit = await odpovezOkno(page, true); // an unsent recording cannot be brought back → asked first
  expect(/^Zahodit neodeslanou hlasovku/.test(otazkaZahodit) && !(await page.$('[data-testid="chat-hlas-neodeslano"]')), `zahození se ptá a po potvrzení je nahrávka pryč („${otazkaZahodit}“)`);
  page.off('request', naPozadavek);
  await page.setRequestInterception(false);

  console.log('== přepis proběhl, selhal až model → přepis je v rozhovoru, nahrávka se NEnabízí znovu ==');
  const predPad = await zpravUzivatele();
  chatSpadne = 1;
  await nahraj();
  await page.waitForFunction(() => !!document.querySelector('[data-testid="chat-chyba"]'), { timeout: 20000 }).catch(() => {});
  await sleep(800);
  expect(!(await page.$('[data-testid="chat-hlas-neodeslano"]')) && await zpravUzivatele() === predPad + 1 && !!(await page.$('[data-testid="chat-chyba"]')), 'model spadl po přepisu → zpráva s přepisem je v rozhovoru, pruh Neodesláno se neukáže (neposlala by se podruhé)');

  console.log('== zavření panelu během nahrávání: mikrofon neběží naslepo, nahrávka počká a sama neodejde ==');
  const predZavreni = prepisy.length;
  await page.click('[data-testid="chat-hlas"]');
  await cekej('[data-testid="chat-hlas-pruh"]');
  await sleep(1600);
  await page.click('[data-testid="chat-zavrit"]');
  await sleep(2500);
  expect(prepisy.length === predZavreni && !(await page.$('[data-testid="chat-hlas-pruh"]')), 'po zavření panelu nic neodešlo');
  await cekej('[data-testid="chat-tab"]', 5000);
  await page.click('[data-testid="chat-tab"]');
  expect(await cekej('[data-testid="chat-hlas-neodeslano"]', 5000) && !(await page.$('[data-testid="chat-hlas-pruh"]')), 'po otevření panelu čeká nahrávka v pruhu Neodesláno (nahrávání skončilo)');
  await page.click('[data-testid="chat-hlas-znovu"]');
  expect(await cekej('[data-testid="chat-input"]', 20000) && prepisy.length === predZavreni + 1, 'podrženou nahrávku jde odeslat');
  await page.waitForFunction(() => !document.querySelector('[data-testid="chat-thinking"]'), { timeout: 20000 }).catch(() => {});
  // zavření panelu během čekání na povolení mikrofonu → pozdější povolení už nahrávání nespustí
  await page.evaluate(() => { const puvodni = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.__povol = null; navigator.mediaDevices.getUserMedia = (c) => new Promise((ok, ne) => { window.__povol = () => puvodni(c).then(ok, ne); }); });
  await page.click('[data-testid="chat-hlas"]');
  await cekej('[data-testid="chat-hlas-pruh"]');
  await page.click('[data-testid="chat-hlas-zrusit"]');
  await page.evaluate(() => window.__povol && window.__povol());
  await sleep(1500);
  expect(!(await page.$('[data-testid="chat-hlas-pruh"]')) && !!(await page.$('[data-testid="chat-input"]')), 'Zrušit během čekání na povolení → pozdější povolení nahrávání nespustí');

  console.log('== moc velký zvukový soubor → srozumitelná hláška hned, nic neodejde ==');
  const velkySoubor = path.join(os.tmpdir(), `kb-velka-${process.pid}.ogg`);
  fs.writeFileSync(velkySoubor, Buffer.concat([Buffer.from('OggS\0\x02'), Buffer.alloc(3.5 * 1024 * 1024, 3)]));
  const predVelkym = prepisy.length;
  await (await page.$('[data-testid="chat-obrazek-input"]')).uploadFile(velkySoubor);
  expect(await cekej('[data-testid="chat-obrazek-chyba"]', 5000) && /větší než 3 MB/.test(await page.$eval('[data-testid="chat-obrazek-chyba"]', (el) => el.innerText)) && prepisy.length === predVelkym, 'soubor 3,5 MB → „Nahrávka je větší než 3 MB“, nikam neodešel');
  fs.unlinkSync(velkySoubor);

  console.log('== hlasovka z WhatsAppu (.opus) přes sponku ==');
  await (await page.$('[data-testid="chat-obrazek-input"]')).uploadFile(opusSoubor);
  await sleep(2500);
  expect(/\.ogg$/.test(prepisy.at(-1) || ''), `soubor .opus odešel jako hlasovka (.ogg) (${prepisy.at(-1)})`);
  await page.waitForFunction(() => !document.querySelector('[data-testid="chat-thinking"]'), { timeout: 20000 }).catch(() => {});
  const tuzek = await page.$$eval('[data-testid="chat-prepis-upravit"]', (els) => els.length);
  const hlasovek = await page.$$eval('[data-testid="chat-zprava-hlas"]', (els) => els.length);
  expect(hlasovek >= 2 && tuzek === 1, `tužku má jen POSLEDNÍ hlasovka, starší ne (${hlasovek} hlasovek, ${tuzek} tužka)`);

  console.log('== zakázaný mikrofon ==');
  const p2 = await novaStranka();
  await priprav(p2, A);
  await p2.evaluateOnNewDocument(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('odmítnuto'), { name: 'NotAllowedError' })); });
  await otevriPanel(p2);
  await cekej('[data-testid="chat-hlas"]', 10000, p2);
  await p2.click('[data-testid="chat-hlas"]');
  expect(await cekej('[data-testid="chat-hlas-chyba"]', 5000, p2) && /nepovolil mikrofon/.test(await p2.$eval('[data-testid="chat-hlas-chyba"]', (el) => el.innerText)), 'zakázaný mikrofon → srozumitelná hláška');
  await p2.close();

  console.log('== telefon: spodní lišta, mikrofon vlevo od políčka, Odeslat vpravo (Richard 15. 10. 2026) ==');
  const p3 = await novaStranka();
  await p3.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await priprav(p3, A);
  await p3.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  if (await cekej('[data-testid="chat-zavrit"]', 3000, p3)) await p3.click('[data-testid="chat-zavrit"]');
  expect(await cekej('[data-testid="chat-bar"]', 10000, p3) && await cekej('[data-testid="chat-bar"] [data-testid="chat-hlas"]', 5000, p3) && !!(await p3.$('[data-testid="chat-bar-send"][disabled]')), 'lišta: prázdné políčko → mikrofon vlevo, Odeslat vpravo (zašedlé)');
  const poradi = await p3.evaluate(() => { const m = document.querySelector('[data-testid="chat-bar"] [data-testid="chat-hlas"]').getBoundingClientRect(); const i = document.querySelector('[data-testid="chat-bar-input"]').getBoundingClientRect(); return m.x < i.x; });
  expect(poradi, 'mikrofon je úplně vlevo od políčka');
  await p3.click('[data-testid="chat-bar-input"]');
  await p3.keyboard.type('Ahoj');
  expect(await cekej('[data-testid="chat-bar-send"]:not([disabled])', 3000, p3) && !!(await p3.$('[data-testid="chat-bar"] [data-testid="chat-hlas"]')), 'po napsání textu je Odeslat aktivní, mikrofon zůstává');
  await p3.close();

  console.log('== limit délky: nahrávka se zastaví a odejde sama ==');
  const p4 = await novaStranka();
  await priprav(p4, B);
  await p4.goto(`${inst2.base}/`, { waitUntil: 'networkidle2' });
  if (!(await cekej('[data-testid="chat-input"]', 3000, p4))) { await cekej('[data-testid="chat-tab"]', 10000, p4); await p4.click('[data-testid="chat-tab"]'); }
  await cekej('[data-testid="chat-hlas"]', 10000, p4);
  const pred4 = prepisy.length;
  await p4.click('[data-testid="chat-hlas"]');
  expect(await cekej('[data-testid="chat-zprava-hlas-prepis"]', 25000, p4) && prepisy.length === pred4 + 1, `na limitu 2 s se nahrávka zastavila a odešla bez kliknutí (${prepisy.length - pred4})`);
  await p4.close();

  console.log('== Everyday (Základ): the field\'s microphone — dictate, the text lands in the field, the person sends it (Dec 2026) ==');
  const annaId = JSON.parse(Buffer.from(A.split('.')[1], 'base64url').toString()).id;
  const dilna = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: { title: 'Dílna', owner: annaId, owner_email: 'a@example.com',
    nodes: [{ id: 'g0', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', title: 'Dílna', apexText: 'Nová dílna do jara', status: 'todo' } }], edges: [] } })).json;
  const SAID = 'zítra objednat dřevo a zavolat klientovi';
  const fieldValue = (p) => p.waitForFunction(() => { const i = document.querySelector('[data-testid="zb-input"]'); return i && i.value ? { value: i.value, focus: document.activeElement === i } : null; }, { timeout: 20000 })
    .then((h) => h.jsonValue(), () => null);
  const p5 = await novaStranka();
  await priprav(p5, A);
  await p5.goto(`${inst.base}/base/p/${dilna.id}`, { waitUntil: 'networkidle2' });
  expect(await cekej('[data-testid="zb-dict"]', 15000, p5), 'the field has a microphone (the server can transcribe)');
  await p5.click('[data-testid="zb-dict"]');
  expect(await cekej('[data-testid="zb-dict-done"]:not([disabled])', 8000, p5) && !(await p5.$('[data-testid="zb-input"]')), 'recording: a bar in the field\'s place, "Done" ready');
  await sleep(1800);
  const cas5 = await p5.$eval('[data-testid="zb-dict-time"]', (el) => el.innerText).catch(() => '');
  expect(/^0:0[1-2] \/ 1:00$/.test(cas5.trim()), `the bar shows the time and the one-minute cap (${cas5})`);
  const pred5 = prepisy.length;
  const chatPred5 = volaniChatu.length;
  await p5.click('[data-testid="zb-dict-done"]');
  const v5 = await fieldValue(p5);
  expect(!!v5 && v5.value === SAID && v5.focus, `the transcript is in the field, the caret in it (${JSON.stringify(v5)})`);
  expect(prepisy.length === pred5 + 1 && /\.webm$/.test(prepisy.at(-1)) && volaniChatu.length === chatPred5, `one transcript of a webm, no assistant asked (${prepisy.length - pred5}, ${prepisy.at(-1)}, ${volaniChatu.length - chatPred5} chat calls)`);
  const nodesOf = async () => ((await inst.api('GET', `/api/collections/goalmaps/records/${dilna.id}`, { token: A })).json.nodes || []);
  expect((await nodesOf()).length === 1, 'nothing is added before the person sends it');
  await p5.focus('[data-testid="zb-input"]');
  await p5.keyboard.press('Enter');
  const added = await H.waitFor(async () => (await nodesOf()).find((n) => n.data && n.data.title === SAID) || null, { timeout: 10000, krok: 300 }).catch(() => null);
  expect(!!added, 'Enter adds the dictated text as a task of the project');
  // the transcriber down: the recording stays and "Try again" brings the text
  rezim = 'down';
  await p5.click('[data-testid="zb-dict"]');
  await cekej('[data-testid="zb-dict-done"]:not([disabled])', 8000, p5);
  await sleep(1500);
  await p5.click('[data-testid="zb-dict-done"]');
  const failedBar = await cekej('[data-testid="zb-dict-retry"]', 20000, p5);
  const failedText = failedBar ? await p5.$eval('[data-testid="zb-dict-bar"]', (el) => el.innerText).catch(() => '') : '';
  expect(failedBar && /Přepis se nepovedl/.test(failedText) && !/192\.168|host\.docker|nejede/.test(failedText), `a failed transcript keeps the recording: "Try again", no service address (${failedText.replace(/\s+/g, ' ')})`);
  rezim = 'ok';
  await p5.click('[data-testid="zb-dict-retry"]');
  const v6 = await fieldValue(p5);
  expect(!!v6 && v6.value === SAID, `after "Try again" the text is in the field (${JSON.stringify(v6)})`);
  // "Cancel": nothing transcribed, the field keeps what it had
  const pred7 = prepisy.length;
  await p5.click('[data-testid="zb-dict"]');
  await cekej('[data-testid="zb-dict-cancel"]', 8000, p5);
  await sleep(700);
  await p5.click('[data-testid="zb-dict-cancel"]');
  const kept = await cekej('[data-testid="zb-input"]', 5000, p5) ? await p5.$eval('[data-testid="zb-input"]', (i) => i.value) : '';
  await sleep(1500);
  expect(kept === SAID && prepisy.length === pred7, `"Cancel" throws the recording away, the field keeps its text (${kept}; ${prepisy.length - pred7} transcripts)`);
  // the bar's words are never cut on a phone: whole at 390 px, left out at 320 px (the dot, the time and "Done" say it)
  const barWords = () => p5.evaluate(() => [...document.querySelectorAll('[data-testid="zb-dict-bar"] .zb-dict-msg')]
    .filter((m) => m.offsetParent !== null).map((m) => ({ text: m.innerText, cut: m.scrollWidth > m.clientWidth + 1 })));
  await p5.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await p5.reload({ waitUntil: 'networkidle2' });
  await cekej('[data-testid="zb-dict"]', 15000, p5);
  await p5.click('[data-testid="zb-dict"]');
  await cekej('[data-testid="zb-dict-done"]:not([disabled])', 8000, p5);
  const words390 = await barWords();
  expect(words390.length === 1 && !words390[0].cut, `390 px: the recording bar says its word whole (${JSON.stringify(words390)})`);
  await p5.click('[data-testid="zb-dict-cancel"]');
  await cekej('[data-testid="zb-input"]', 8000, p5);
  // a phone 320 px wide: the field, the microphone and the send button side by side, the recording bar inside the screen
  await p5.setViewport({ width: 320, height: 640, isMobile: true, hasTouch: true });
  await p5.reload({ waitUntil: 'networkidle2' });
  await cekej('[data-testid="zb-dict"]', 15000, p5);
  const row320 = await p5.evaluate(() => {
    const g = (sel) => document.querySelector(sel).getBoundingClientRect();
    const i = g('[data-testid="zb-input"]'), m = g('[data-testid="zb-dict"]'), s = g('[data-testid="zb-send"]');
    return { input: Math.round(i.width), order: i.right <= m.left + 1 && m.right <= s.left + 1, inside: s.right <= innerWidth, mic: Math.round(m.width) };
  });
  expect(row320.order && row320.inside && row320.input >= 120 && row320.mic >= 40, `320 px: field, microphone, send in a row inside the screen (${JSON.stringify(row320)})`);
  await p5.click('[data-testid="zb-dict"]');
  await cekej('[data-testid="zb-dict-done"]:not([disabled])', 8000, p5);
  const bar320 = await p5.evaluate(() => [...document.querySelectorAll('[data-testid="zb-dict-bar"] button')].map((b) => b.getBoundingClientRect()).every((r) => r.right <= innerWidth && r.left >= 0));
  expect(bar320, '320 px: the recording bar\'s buttons are inside the screen');
  const words320 = await barWords();
  expect(words320.every((w) => !w.cut), `320 px: no word of the bar is cut (${JSON.stringify(words320)})`);
  await p5.click('[data-testid="zb-dict-cancel"]');
  await p5.close();

  // 502 = řízený scénář „přepis neběží“ (prohlížeč neúspěšný požadavek vždy zapíše do konzole)
  // 502 = řízené scénáře „přepis neběží“ / „model spadl“, ERR_FAILED a 429 = řízený výpadek sítě a odmítnutí bránou
  expect(chyby.filter((c) => !/NotAllowedError|odmítnuto|status of 502|ERR_FAILED|status of 429/.test(c)).length === 0, `konzole bez chyb (${chyby.slice(0, 3).join(' | ')})`);
  fs.unlinkSync(wavSoubor); fs.unlinkSync(opusSoubor);
}, { nazev: 'UI-AI-HLASOVKA' });
