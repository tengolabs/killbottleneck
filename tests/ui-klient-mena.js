// UI e2e (headless Chrome): editing a client keeps its invoice currency (KB-05, external review 14. 12. 2026).
//
// The client entity of the web client had no `currency`: the Clients dialog read an empty field and
// saving only a new name (HTTP 200) wiped the EUR stored on the server — the next invoice then fell
// back to the supplier's currency. Now an unchanged field is not sent at all and a deliberate change
// (EUR → CZK, or clearing it back to the default) still goes through.
// The currency of a new invoice draft follows the stored client (server, see ai-faktury).
const H = require('./_harness');
const { expect, sleep } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-klient-mena', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register('admin@example.com', { name: 'Admin', role: 'admin' });
  const A = await inst.login('admin@example.com');
  const uid = JSON.parse(Buffer.from(A.split('.')[1], 'base64').toString()).id;
  const r0 = await inst.api('POST', '/api/collections/clients/records', { token: A, body: { name: 'Müller GmbH', color: '#3b82f6', currency: 'EUR', address: 'Hauptstraße 1, Berlin', ico: 'DE123', owner: uid } });
  expect(r0.status === 200 && r0.json.currency === 'EUR', `klient v EUR založen (${r0.status} ${r0.json.currency})`);
  const id = r0.json.id;
  const klient = async () => (await inst.api('GET', `/api/collections/clients/records/${id}`, { token: A })).json;

  const { browser, chyby } = await H.browser();
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.evaluateOnNewDocument((tk) => { try { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); } catch { /* blank */ } }, A);
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await sleep(1200);
  // the dialog opened on this client, in edit mode with the billing block shown (as from an assistant card)
  const otevri = async () => {
    await page.keyboard.press('Escape').catch(() => {});
    await sleep(300);
    await page.evaluate((cid) => window.dispatchEvent(new CustomEvent('kb-otevri-klienty', { detail: { id: cid } })), id);
    await page.waitForSelector('[data-testid="client-currency"]', { visible: true, timeout: 10000 });
    await sleep(300);
  };
  const pole = (k) => page.$eval(`[data-testid="client-${k}"]`, (el) => el.value);
  const ulozit = async () => {
    const h = await page.evaluateHandle(() => [...document.querySelectorAll('[role="dialog"] button')].find((b) => (b.getAttribute('title') || '') === 'Uložit' && b.offsetParent !== null) || null);
    const el = h.asElement(); if (!el) return false;
    await el.click(); await sleep(1200); return true;
  };
  // the edit row of the client (the dialog also has the "new client" field at the top)
  const radek = () => page.evaluateHandle(() => document.querySelector('[data-testid="client-billing-toggle"]').closest('.space-y-2'));
  const prepis = async (selektor, hodnota) => {
    const el = selektor === 'jmeno'
      ? (await page.evaluateHandle((r) => r.querySelector('input'), await radek())).asElement()
      : await page.$(selektor);
    await el.click({ clickCount: 3 });
    await page.keyboard.press('Backspace');
    if (hodnota) await page.keyboard.type(hodnota);
  };

  console.log('== dialog ukáže uloženou měnu ==');
  await otevri();
  expect((await pole('currency')) === 'EUR', `pole měny ukazuje EUR („${await pole('currency')}")`);

  console.log('== změna jen jména: měna zůstane EUR ==');
  await prepis('jmeno', 'Müller & Söhne GmbH');
  expect(await ulozit(), 'uloženo');
  let k = await klient();
  expect(k.name === 'Müller & Söhne GmbH' && k.currency === 'EUR', `API: nové jméno, měna EUR („${k.name}", ${k.currency || 'prázdná'})`);
  await otevri();
  expect((await pole('currency')) === 'EUR', 'znovu otevřený dialog: EUR');

  console.log('== změna jen barvy: měna zůstane EUR ==');
  const barva = await page.evaluateHandle((row) => [...row.querySelectorAll('button')].find((b) => b.style && b.style.backgroundColor && !/59, 130, 246/.test(b.style.backgroundColor)) || null, await radek());
  const be = barva.asElement();
  expect(!!be, 'jiná barva v nabídce');
  if (be) await be.click();
  expect(await ulozit(), 'uloženo');
  k = await klient();
  expect(k.color && k.color !== '#3b82f6' && k.currency === 'EUR', `API: jiná barva (${k.color}), měna EUR (${k.currency || 'prázdná'})`);
  await otevri();
  expect((await pole('currency')) === 'EUR', 'znovu otevřený dialog: EUR');

  console.log('== výslovná změna EUR → CZK ==');
  await prepis('[data-testid="client-currency"]', 'CZK');
  expect(await ulozit(), 'uloženo');
  k = await klient();
  expect(k.currency === 'CZK', `API: CZK (${k.currency || 'prázdná'})`);
  await otevri();
  expect((await pole('currency')) === 'CZK', 'znovu otevřený dialog: CZK');

  console.log('== vědomé vymazání = výchozí měna dodavatele ==');
  await prepis('[data-testid="client-currency"]', '');
  expect(await ulozit(), 'uloženo');
  k = await klient();
  expect(!k.currency, `API: měna prázdná (${k.currency || 'prázdná'})`);
  await otevri();
  expect((await pole('currency')) === '', 'znovu otevřený dialog: prázdné pole');
  expect(k.address === 'Hauptstraße 1, Berlin' && k.ico === 'DE123', 'adresa a IČO po všech úpravách beze změny');

  expect(chyby.length === 0, `konzole bez chyb (${chyby.slice(0, 2).join(' | ') || 'čistá'})`);
}, { nazev: 'UI-KLIENT-MENA' });
