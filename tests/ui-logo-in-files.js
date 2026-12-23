// The organization logo in the files the app makes (code analysis 6, F3-06). The admin page accepts a WebP logo, the
// libraries for PDF, Word and PowerPoint do not: the logo was in the header of the app and missing from the invoice and
// from every document, without a word. The same downloads made by clicking with the logo in WebP, PNG, JPEG and SVG (an old
// one, uploaded before 18 Aug 2026): it is there once per page, in its own shape and colour and still transparent.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ui-logo-in-files.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const H = require('./_harness');
const { expect, sleep } = H;

const queue = [];
const tool = (name, args) => ({ tool_calls: [{ function: { name, arguments: args } }] });
const mockHandler = (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
  const o = queue.shift() || { content: 'ok' };
  res.end(JSON.stringify({ message: { role: 'assistant', content: o.content || '', ...(o.tool_calls ? { tool_calls: o.tool_calls } : {}) }, prompt_eval_count: 100, eval_count: 20, done: true }));
};
const lib = (p) => import(pathToFileURL(path.join(__dirname, '../frontend/node_modules', p)).href);

H.beh(async () => {
  const PDFLib = await lib('pdf-lib/dist/pdf-lib.esm.js');
  const JSZip = (await lib('jszip/dist/jszip.min.js')).default;
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-logo-'));
  const mock = await H.httpMock(mockHandler);
  const inst = await H.startInstance({ slug: 'ui-logo-files', addHostGateway: true, env: { KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_UVODNI_MAPA: 0, KB_AI_MAX_PER_HOUR: 600 } });
  await inst.register('admin@example.com', { name: 'Petr Novák' });
  const A = await inst.login('admin@example.com');
  const me = (await inst.api('POST', '/api/collections/users/auth-refresh', { token: A })).json.record.id;

  // one document of every kind and an invoice, written by the mocked model
  const say = async (message, call) => { queue.length = 0; queue.push(call, { content: 'Hotovo.' }); return (await inst.api('POST', '/api/kb/chat', { token: A, body: { message, context: { route: '/' } } })).json.chat; };
  await say('Udělej prezentaci', tool('draft_presentation', { title: 'Kuchyň', text: '# Kuchyň\nStav\n## Cíl\n- Linka\n## Kroky\n- Montáž' }));
  await say('Napiš přání', tool('draft_card', { kind: 'greeting', title: 'PF 2027', text: 'Děkujeme.' }));
  await say('Napiš e-mail', tool('draft_text', { kind: 'email', title: 'Poptávka', subject: 'Poptávka', to: 'drevo@example.com', text: 'Dobrý den.' }));
  await inst.api('POST', '/api/kb/invoicing-profile', { token: A, body: { name: 'Petr Novák', address: 'Dlouhá 12\n110 00 Praha 1', ico: '12345678', bank_account: '19-2000145399/0800', vat_payer: false } });
  await inst.api('POST', '/api/collections/clients/records', { token: A, body: { name: 'Karel Dvořák', address: 'Krátká 3\n602 00 Brno', owner: me } });
  const chat = await say('Vystav fakturu Karlu Dvořákovi', tool('create_invoice', { client: 'Karel Dvořák', items: [{ description: 'Konzultace', quantity: 2, unit: 'h', unit_price: 800 }] }));
  const card = chat.messages.flatMap((m) => m.karty || []).filter((k) => k.type === 'akce').pop();
  await inst.api('POST', '/api/kb/chat/potvrdit', { token: A, body: { chat_id: chat.id, action_id: card && card.id, ok: true, context: { route: '/' } } });
  const invoices = (await inst.api('GET', '/api/kb/chat/faktury', { token: A })).json.faktury || [];
  expect(invoices.length === 1, `an invoice and three documents are ready (${invoices.length})`);

  const { page, chyby } = await H.browser();
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true });
  await page.goto(`${inst.base}/api/health`);
  const auth = (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'admin@example.com', password: H.PW } })).json;
  await page.evaluate((a) => {
    const today = new Date().toLocaleDateString('en-CA');
    localStorage.setItem('pocketbase_auth', JSON.stringify({ token: a.token, record: a.record }));
    localStorage.setItem('kb-mode', 'full');
    localStorage.setItem('kb-chat-open', '1');
    localStorage.setItem('kb-chat-porada-ne', today);
    localStorage.setItem(`kb-relax-rano:${a.record.id}`, today);
  }, auth);

  // a red disc on a transparent ground, 300 × 200
  const draw = (type) => page.evaluate((t) => new Promise((done) => {
    const c = document.createElement('canvas'); c.width = 300; c.height = 200; const x = c.getContext('2d');
    if (t === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, 300, 200); }
    x.fillStyle = '#c81e1e'; x.beginPath(); x.arc(150, 100, 90, 0, 7); x.fill();
    c.toBlob(async (b) => done([b.type, btoa(String.fromCharCode(...new Uint8Array(await b.arrayBuffer())))]), t, 0.95);
  }), type);
  // what a picture taken out of a document looks like: size, colour in the middle, how opaque the corner is
  const look = (bytes, type) => page.evaluate(async (b64, t) => {
    const img = new Image(); img.src = `data:${t};base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    return { ratio: img.width / img.height, width: img.width, middle: [...x.getImageData(img.width / 2, img.height / 2, 1, 1).data], corner: x.getImageData(1, 1, 1, 1).data[3] };
  }, Buffer.from(bytes).toString('base64'), type);
  const pdfPictures = async (bytes) => (await PDFLib.PDFDocument.load(bytes)).getPages().map((p) => { const x = p.node.Resources() && p.node.Resources().lookup(PDFLib.PDFName.of('XObject')); return x ? x.keys().length : 0; });

  const wait = async (sel, ms = 15000) => page.waitForSelector(sel, { timeout: ms }).then(() => true).catch(() => false);
  const click = async (sel) => { await wait(sel); await page.$eval(sel, (e) => e.scrollIntoView({ block: 'center' })); await sleep(150); await page.click(sel); };
  const download = async (sel, ext) => {
    for (const f of fs.readdirSync(downloads)) fs.unlinkSync(path.join(downloads, f));
    await click(sel);
    const file = await H.waitFor(() => fs.readdirSync(downloads).find((f) => f.endsWith(ext)), { timeout: 30000, popis: `download ${ext}` }).catch(() => '');
    await sleep(400);
    return file ? fs.readFileSync(path.join(downloads, file)) : null;
  };
  const back = async () => { await click('[data-testid="chat-dok-zpet"]'); await wait('[data-testid="chat-dok-seznam"]'); };

  // every file the app can make, downloaded by clicking → the number of logos in each and the picture itself
  const allFiles = async () => {
    const out = {}; const media = {};
    await page.goto(`${inst.base}/tasks`, { waitUntil: 'networkidle2' });
    if (!(await page.$('[data-testid="chat-dokumenty"]'))) await click('[data-testid="chat-dokumenty-btn"]');
    await wait('[data-testid="chat-dok-polozka"]');
    const take = async (name, bytes) => {
      if (!bytes) { out[name] = 'not downloaded'; return; }
      if (name.endsWith('pdf')) { out[name] = (await pdfPictures(bytes)).join('+'); return; }
      const zip = await JSZip.loadAsync(bytes);
      const files = Object.keys(zip.files).filter((f) => /media\/.+\.(png|jpe?g|webp|svg)$/i.test(f));
      const parts = await Promise.all(Object.keys(zip.files).filter((f) => /^(ppt\/slides\/slide|word\/header)\d+\.xml$/.test(f)).map((f) => zip.file(f).async('string')));
      out[name] = parts.reduce((a, x) => a + (x.match(/<pic:pic|<p:pic>/g) || []).length, 0);
      if (files.length) media[name] = { bytes: await zip.file(files[0]).async('uint8array'), type: /png$/i.test(files[0]) ? 'image/png' : 'image/jpeg' };
    };
    for (const [kind, formats] of [['presentation', ['pptx', 'pdf']], ['email', ['docx', 'pdf']], ['card', ['pdf']]]) {
      await click(`[data-testid="chat-dok-polozka"][data-kind="${kind}"]`);
      for (const f of formats) await take(`${kind} ${f}`, await download(`[data-testid="chat-dok-soubor-${f}"]`, `.${f}`));
      await back();
    }
    await click('[data-testid="chat-dok-filtr"][data-skupina="faktury"]');
    await click('[data-testid="chat-faktura-polozka"]');
    await take('invoice pdf', await download('[data-testid="chat-faktura-stahnout"]', '.pdf'));
    await back();
    return { out, media };
  };
  // one logo on each page: three slides, one letter, one card, one invoice
  const EXPECTED = { 'presentation pptx': 3, 'presentation pdf': '1+1+1', 'email docx': 1, 'email pdf': '1', 'card pdf': '1', 'invoice pdf': '1' };
  let org = '';
  const upload = async (type, name) => {
    const [made, b64] = await draw(type);
    const form = new FormData();
    form.append('name', 'Truhlářství Novák');
    form.append('logo', new Blob([Buffer.from(b64, 'base64')], { type }), name);
    const r = await fetch(`${inst.base}/api/collections/org_settings/records${org ? `/${org}` : ''}`, { method: org ? 'PATCH' : 'POST', headers: { Authorization: A }, body: form });
    org = (await r.json()).id;
    return r.ok && made === type;
  };

  for (const [name, type, file] of [['WebP', 'image/webp', 'logo.webp'], ['PNG', 'image/png', 'logo.png'], ['JPEG', 'image/jpeg', 'logo.jpg']]) {
    console.log(`== the logo in ${name} ==`);
    expect(await upload(type, file), `${name}: the app accepts the logo`);
    const { out, media } = await allFiles();
    for (const [what, count] of Object.entries(EXPECTED)) expect(out[what] === count, `${name}: ${what} has the logo (${out[what]} of ${count})`);
    for (const what of ['presentation pptx', 'email docx']) {
      const m = media[what] ? await look(media[what].bytes, media[what].type) : null;
      expect(!!m && Math.abs(m.ratio - 1.5) < 0.01 && m.width === 300 && m.middle[0] > 180 && m.middle[1] < 60 && (type === 'image/jpeg' ? m.corner === 255 : m.corner === 0),
        `${name}: ${what}: the same picture, ${type === 'image/jpeg' ? 'on white' : 'transparent outside the disc'} (${JSON.stringify(m)})`);
    }
  }

  console.log('== an SVG logo from before 18 August 2026 ==');
  // the server no longer accepts one, a stored one stays: the browser gets it in place of the file
  await page.setBypassServiceWorker(true); // what the service worker fetches cannot be intercepted
  await page.setRequestInterception(true);
  let served = 0; let answer = null;
  const intercept = (req) => {
    if (!/\/api\/files\/[^/]+\/[^/]+\/logo[^/]*$/.test(req.url())) return req.continue();
    served += 1; return req.respond(answer);
  };
  page.on('request', intercept);
  answer = { status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20" viewBox="0 0 30 20"><circle cx="15" cy="10" r="9" fill="#c81e1e"/></svg>' };
  {
    const { out, media } = await allFiles();
    expect(served > 0 && Object.entries(EXPECTED).every(([k, v]) => out[k] === v), `SVG: the logo is in every file (${JSON.stringify(out)})`);
    const m = media['email docx'] ? await look(media['email docx'].bytes, media['email docx'].type) : null;
    expect(!!m && Math.abs(m.ratio - 1.5) < 0.01 && m.width === 1000 && m.middle[0] > 180 && m.corner === 0, `SVG: drawn large enough for print, 30×20 → ${m && m.width} px (${JSON.stringify(m)})`);
  }
  console.log('== a logo that cannot be read: the files are made without it ==');
  answer = { status: 200, contentType: 'image/webp', body: 'not a picture' };
  {
    const { out } = await allFiles();
    expect(Object.values(out).every((v) => v === 0 || /^0(\+0)*$/.test(String(v))), `every file is downloaded, only without the logo (${JSON.stringify(out)})`);
  }
  page.off('request', intercept);
  await page.setRequestInterception(false);

  const serious = chyby.filter((c) => !/favicon|ERR_|404/.test(c));
  expect(serious.length === 0, `console clean (${serious.slice(0, 3).join(' | ')})`);
  fs.rmSync(downloads, { recursive: true, force: true });
}, { nazev: 'ui-logo-in-files' });
