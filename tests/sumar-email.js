// Ranní sumář e-mailem s ilustrací dne (fáze 5 obrázků, 29. 10. 2026) — sada proti podvrženému modelu sumáře,
// podvržené bráně (mode=image) a SMTP jímce. Maily jdou JEN do jímky (testy nesmí psát skutečným lidem).
//
// Co hlídá: opt-in (bez users.sumar_email žádný mail; správce ho členovi nezapne); mail = AI text + počty + položky
// dne + tlačítko Můj den + banner 1200×400 s ABSOLUTNÍ adresou (Outlook/Gmail); jeden banner na den pro všechny
// (brána jednou); druhý běh = žádný druhý mail (daily_summaries.odeslano); režim e-mailů „Nic“ přebíjí; bez služby
// obrázků mail bez banneru; denní strop KB_SUMAR_EMAIL_MAX (Brevo 300/den na všechny instance).
// Since 9 Dec 2026 the colourful look (approved mock-ups): greeting by mood, tiles, light-only mail, a 3D picture
// of the day's MOOD — from our AI gateway (mode=mail_art, shared by all firms, the instance draws nothing), or on
// a self-host with its own image service drawn by the instance once per day and mood.
//
// Spuštění: KB_TEST_IMAGE=<image> node product/tests/sumar-email.js
const H = require('./_harness');
const { expect } = H;
const M = require('./_mail');

const JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDPooorhPqD/9k=';

// dekódování mailu z jímky — vzor navrat-maily.js
const qp = (s) => Buffer.from(s.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'binary').toString('utf8');
const dekoduj = (s) => {
  let out = s.replace(/=\?[Uu][Tt][Ff]-8\?[Bb]\?([^?]+)\?=/g, (_, b) => Buffer.from(b, 'base64').toString('utf8'));
  out = out.replace(/=\?[Uu][Tt][Ff]-8\?[Qq]\?([^?]+)\?=/g, (_, q) => qp(q.replace(/_/g, ' ')));
  out = qp(out);
  for (const kus of out.split(/\r?\n\r?\n/)) {
    if (/^[A-Za-z0-9+/=\s]{200,}$/.test(kus.trim())) { try { out += '\n' + Buffer.from(kus.trim(), 'base64').toString('utf8'); } catch { /* nevadí */ } }
  }
  return out;
};
const komu = (raw) => ((raw.match(/^To:.*$/mi) || [''])[0].match(/[\w.+-]+@[\w.-]+/) || [''])[0].toLowerCase();

const modelHandler = (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-sumar' }] })); return; }
  res.end(JSON.stringify({ message: { role: 'assistant', content: 'SUMAR-AI: Dobré ráno, dnes vás čeká hlavně schůzka.' }, response: 'SUMAR-AI: Dobré ráno, dnes vás čeká hlavně schůzka.', done: true, prompt_eval_count: 10, eval_count: 5 }));
};
const branaPozadavky = [];
const artPozadavky = [];
let vypadekObrazku = false; // the image service is down: drawing answers 503
const marneKresleni = [];
const branaHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  const b = JSON.parse(body || '{}');
  if (b.mode === 'mail_art') { // our gateway: the shared picture of the day's mood
    artPozadavky.push(Object.assign({ token: req.headers['x-kb-token'] }, b));
    res.end(JSON.stringify({ url: `https://gw.example.test/v1/mail-art/${b.day}/${b.mood}.jpg`, day: b.day, mood: b.mood }));
    return;
  }
  if (!b.mode && !b.prompt) { res.end('{}'); return; } // GET /v1/status and the like
  if (vypadekObrazku) { marneKresleni.push(b); res.statusCode = 503; res.end(JSON.stringify({ error: 'busy' })); return; }
  branaPozadavky.push(b);
  res.end(JSON.stringify({ image_base64: JPEG, mime: 'image/jpeg', model: b.model, seed: 5, size: '1200x400', gen_s: 0.9, schema_version: 1 }));
};

H.beh(async () => {
  const model = await H.httpMock(modelHandler);
  const brana = await H.httpMock(branaHandler);
  const sink = await H.smtpSink();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Prague' });
  const ENV = { KB_UVODNI_MAPA: 0, TZ: 'Europe/Prague', KB_SUMMARY_PROVIDER: 'ollama', KB_SUMMARY_URL: model.base, KB_SUMMARY_MODEL: 'm-sumar', KB_SUMMARY_ACTIVE_DAYS: 0,
    // no weekly overview: on a Monday its every-minute cron drew its own picture in the middle of the suite (14 Dec 2026)
    KB_WEEKLY_EMAIL_MAX: 0 };

  // instance + lidé s prací na dnešek (Můj den počítá jen přiřazené úkoly)
  const pripravInst = async (slug, env, emaily) => {
    const inst = await H.startInstance({ slug, addHostGateway: true, env: Object.assign({}, ENV, env) });
    const su = await inst.superuser();
    await sink.zapoj(inst, su);
    const tok = {};
    for (const e of emaily) { await inst.register(e, { name: e.split('@')[0] }); tok[e] = await inst.login(e); }
    for (const e of emaily) {
      const mapa = (await inst.api('POST', '/api/collections/goalmaps/records', { token: tok[e], body: { title: 'Dílna ' + e[0], nodes: [{ id: 'apex', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', apexText: 'Dílna', title: 'Dílna', status: 'todo' } }, { id: 'a1', type: 'goalNode', position: { x: 0, y: 120 }, data: { title: `Schůzka s dodavatelem ${e[0]}`, status: 'todo', owner: e, deadline: today } }], edges: [{ id: 'e-a1', source: 'apex', target: 'a1' }] } })).json;
      if (!mapa.id) throw new Error(`projekt pro ${e}: ${JSON.stringify(mapa).slice(0, 120)}`);
    }
    return { inst, su, tok };
  };
  const behni = (inst, su) => inst.api('POST', '/api/kb/run-daily-summaries', { token: su });
  const mailyPro = (e) => sink.maily.filter((m) => komu(m) === e);

  console.log('== opt-in: vypnuto = žádný mail; správce ho členovi nezapne ==');
  const { inst, su, tok } = await pripravInst('sumar-email', { KB_IMAGE_URL: brana.base + '/v1/advisor', KB_IMAGE_TOKEN: 'img_tok' }, ['admin@example.com', 'jana@example.com', 'petr@example.com']);
  const uid = async (e) => (await inst.api('GET', `/api/collections/users/records?filter=${encodeURIComponent(`email="${e}"`)}`, { token: su })).json.items[0];
  const jana = await uid('jana@example.com');
  let r = await inst.api('PATCH', `/api/collections/users/records/${jana.id}`, { token: tok['admin@example.com'], body: { sumar_email: true } });
  expect((await uid('jana@example.com')).sumar_email === false, `správce členovi sumář e-mailem NEzapne (${r.status}, ${(await uid('jana@example.com')).sumar_email})`);
  for (const e of ['admin@example.com', 'jana@example.com']) {
    const u = await uid(e);
    r = await inst.api('PATCH', `/api/collections/users/records/${u.id}`, { token: tok[e], body: { sumar_email: true } });
    expect(r.status === 200 && r.json.sumar_email === true, `${e} si sumář e-mailem zapne sám`);
  }
  // registrace se zapnutým sumářem rovnou v těle → server ho vypne (opt-in jen vlastník v Nastavení; checkup 5. 11.)
  r = await inst.api('POST', '/api/collections/users/records', { body: { email: 'novy@example.com', password: 'Heslo12345!', passwordConfirm: 'Heslo12345!', language: 'cs', name: 'Nový', sumar_email: true } });
  expect(r.status === 200 && r.json.sumar_email === false, `založení účtu se sumar_email=true → vypnuto (${r.status}, ${r.json.sumar_email})`);
  // podvrh: obyčejný obrázek uživatele s názvem banneru dne (dřív by ho ranní mail poslal všem jako banner instance)
  const den = today; // = fmtDateLocal serveru (Europe/Prague)
  // Monday has its own mood (mailStats.pickMood: monday before busy/calm) — the suite first ran on a Monday on 14 Dec 2026
  const pondeli = new Date(den + 'T12:00:00Z').getUTCDay() === 1;
  const nalada = pondeli ? 'monday' : 'calm';
  const podvrh = (await inst.api('POST', '/api/collections/ai_images/records', { token: su, body: { user: jana.id, title: 'sumar:' + den + ':' + nalada, prompt: 'PODVRH', model: 'klein', preset: 'banner', stav: 'hotovo' } })).json;
  r = await behni(inst, su);
  expect(r.status === 200 && r.json.generated >= 3, `ranní běh vygeneroval sumáře (${JSON.stringify(r.json)})`);
  await H.sleep(800);
  expect(mailyPro('petr@example.com').length === 0, 'bez zapnutí (petr) žádný mail, i když sumář má');
  const mA = mailyPro('admin@example.com'), mJ = mailyPro('jana@example.com');
  expect(mA.length === 1 && mJ.length === 1, `zapnutí dostali po jednom mailu (admin ${mA.length}, jana ${mJ.length})`);

  console.log('== obsah: AI text, počty, položka dne, tlačítko, banner s absolutní adresou ==');
  M.nahled('sumar-klidny-den.html', mA[0]);
  const tA = dekoduj(mA[0] || '');
  // T1-07: the heading in the body is the same string as the subject, so the body must not satisfy this check —
  // only the decoded Subject header counts (shared decoder: encoded-words glued by bytes)
  const predmet = M.dekoduj(mA[0] || '').split('\n').find((l) => /^Subject:/i.test(l)) || '';
  expect(/^Subject:.*Váš den – \S.*\d{4}/i.test(predmet), `předmět (hlavička Subject) je „Váš den – datum“ (${predmet.slice(0, 80)})`);
  expect(/SUMAR-AI: Dobré ráno/.test(tA), 'v mailu je text sumáře od AI');
  expect(/📌 na dnes: 1/.test(tA) && /⏰ po termínu: 0/.test(tA) && /Schůzka s dodavatelem a/.test(tA), 'dlaždice dne (na dnes 1, po termínu 0) a dnešní úkol uživatele');
  expect(/<meta name="color-scheme" content="light only">/.test(tA), 'barevný mail žádá jen světlý režim');
  expect(/Dobré ráno, Admine!/.test(tA) && /Dobré ráno, Jano!/.test(dekoduj(mJ[0] || '')), 'pozdrav jménem v 5. pádě (admin → Admine, jana → Jano)');
  expect((pondeli ? /🚀/ : /☀️/).test(tA) && /📌 Dnes/.test(tA) && /\/map\/[a-z0-9]+\?node=a1&amp;open=1/.test(tA), `${pondeli ? 'pondělí: 🚀' : 'klidný den: ☀️'}, sekce 📌 Dnes a odkaz přímo na úkol`);
  expect(!/<div[^>]*background-color/.test(tA), 'žádné barevné pozadí na <div> (Gmail v Androidu ho zahodí)');
  expect(!/📊/.test(tA), 'týden bez hotové práce = bez grafu (sedm nul jen odrazuje)');
  expect(!/Schůzka s dodavatelem j/.test(tA), 'cizí úkol (Jany) v adminově mailu není');
  // My day is on the home page; until 22 Dec 2026 the button led to /my-day, which does not exist (K-01, mail-links-open.js)
  const cil = ((M.htmlZ(mA[0] || '').match(/<a href="([^"]+)"[^>]*>\s*Otevřít Můj den/) || [])[1] || '');
  expect(cil === inst.base + '/' && !/\/my-day/.test(tA), `tlačítko Otevřít Můj den vede na úvodní stránku (${cil})`);
  const imgA = (tA.match(/<img src="(https?:\/\/[^"]+\/api\/files\/ai_images\/[^"]+)"/) || [])[1];
  expect(!!imgA, `banner nad nadpisem s absolutní adresou (${imgA || 'chybí'})`);
  const fA = imgA ? await fetch(imgA.replace(/^https?:\/\/[^/]+/, inst.base)) : { status: 0 };
  expect(fA.status === 200, `banner jde stáhnout bez přihlášení (poštovní klient) (${fA.status})`);
  const imgJ = (dekoduj(mJ[0] || '').match(/<img src="(https?:\/\/[^"]+\/api\/files\/ai_images\/[^"]+)"/) || [])[1];
  expect(imgJ === imgA && branaPozadavky.length === 1 && branaPozadavky[0].preset === 'banner' && branaPozadavky[0].model === 'klein' && /no text/.test(branaPozadavky[0].prompt)
    && /3D render, soft clay style/.test(branaPozadavky[0].prompt) && (pondeli ? /a hopeful fresh start of the week/ : /a peaceful light day ahead/).test(branaPozadavky[0].prompt),
    `stejná nálada = jeden obrázek pro všechny: kreslí se 1×, 1200×400, 3D, scéna ${pondeli ? 'pondělí' : 'klidného dne'}, bez textu (${branaPozadavky.length}×)`);
  expect(!!podvrh.id && !(imgA || '').includes(podvrh.id), `obrázek uživatele s názvem „sumar:${den}:${nalada}“ banner NENÍ — banner pozná server podle příznaku`);
  const bannery = ((await inst.api('GET', `/api/collections/ai_images/records?filter=${encodeURIComponent('banner=true')}`, { token: su })).json.items || []);
  const logBan = ((await inst.api('GET', `/api/collections/ai_chat_log/records?filter=${encodeURIComponent("tools='image_banner'")}`, { token: su })).json.items || []);
  expect(bannery.length === 1 && (imgA || '').includes(bannery[0].id) && logBan.length === 1 && logBan[0].kredity === 0,
    `banner dne má příznak banner, v logu značku image_banner (do týdenního stropu obrázků se nepočítá) a za kreslení neplatí příjemce (kredity ${logBan.map((l) => l.kredity).join(',')})`);
  expect(/Ranní sumář e-mailem si vypnete/.test(tA), 'mail říká, kde se vypíná');

  console.log('== druhý běh = žádný druhý mail; režim „Nic“ přebíjí ==');
  const predPocet = sink.maily.length;
  await behni(inst, su);
  await H.sleep(800);
  expect(sink.maily.length === predPocet, `druhý běh téhož dne nic neposlal (${sink.maily.length - predPocet})`);
  const petr = await uid('petr@example.com');
  await inst.api('PATCH', `/api/collections/users/records/${petr.id}`, { token: tok['petr@example.com'], body: { sumar_email: true, notify_email_mode: 'none' } });
  await behni(inst, su);
  await H.sleep(800);
  expect(mailyPro('petr@example.com').length === 0, 'zapnutý sumář + režim e-mailů „Nic“ = žádný mail');
  await inst.api('PATCH', `/api/collections/users/records/${petr.id}`, { token: tok['petr@example.com'], body: { notify_email_mode: '' } });
  await behni(inst, su);
  await H.sleep(800);
  expect(mailyPro('petr@example.com').length === 1 && branaPozadavky.length === 1, `po změně režimu mail přijde a banner se nekreslí znovu (${mailyPro('petr@example.com').length}, brána ${branaPozadavky.length}×)`);

  console.log('== denní souhrn upozornění převezme dnešní obrázek (sám nekreslí) ==');
  await inst.api('PATCH', `/api/collections/users/records/${jana.id}`, { token: tok['jana@example.com'], body: { notify_email_mode: 'digest' } });
  await inst.api('POST', '/api/collections/notifications/records', { token: su, body: { user: jana.id, type: 'node_comment', text: 'Petr: „Mouku máme až ve čtvrtek.“' } });
  r = await inst.api('POST', '/api/kb/run-email-digests', { token: su });
  await H.sleep(800);
  const souhrn = dekoduj(mailyPro('jana@example.com').find((m) => /Denní souhrn/.test(dekoduj(m))) || '');
  // the digest never draws: the calm picture of the day, or (Monday) today's picture of another mood — 14 Dec 2026
  expect(r.json.sent === 1 && souhrn.includes(`/api/files/ai_images/${bannery[0] && bannery[0].id}/`) && branaPozadavky.length === 1,
    `souhrn má dnešní obrázek (${pondeli ? 'pondělí — klidný den není, vezme jinou náladu dne' : 'klidného dne'}) a nic nového se nekreslilo (${JSON.stringify(r.json)}, brána ${branaPozadavky.length}×)`);

  // Richard 14 Dec 2026: "a picture should always go, even during an image outage — something drawn before"
  console.log('== výpadek kreslení: mail dostane obrázek z dřívějška ==');
  const vcera = new Date(Date.parse(den + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  r = await inst.api('PATCH', `/api/collections/ai_images/records/${bannery[0].id}`, { token: su, body: { title: `sumar:${vcera}:${nalada}` } });
  expect(r.status === 200 && r.json.title === `sumar:${vcera}:${nalada}`, `dnešní obrázek přejmenován na včerejší (${r.status}) — dnešní tedy chybí`);
  vypadekObrazku = true;
  // a person with a task today who has not had today's mail yet (same set-up as pripravInst)
  const OLGA = 'olga@example.com';
  await inst.register(OLGA, { name: 'olga' });
  const tOlga = await inst.login(OLGA);
  const idOlga = (await inst.api('GET', `/api/collections/users/records?filter=${encodeURIComponent(`email="${OLGA}"`)}`, { token: su })).json.items[0].id;
  const mapaOlgy = (await inst.api('POST', '/api/collections/goalmaps/records', { token: tOlga, body: { title: 'Dílna o', nodes: [{ id: 'apex', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', apexText: 'Dílna', title: 'Dílna', status: 'todo' } }, { id: 'a1', type: 'goalNode', position: { x: 0, y: 120 }, data: { title: 'Schůzka s dodavatelem o', status: 'todo', owner: OLGA, deadline: today } }], edges: [{ id: 'e-a1', source: 'apex', target: 'a1' }] } })).json;
  if (!mapaOlgy.id) throw new Error(`projekt pro ${OLGA}: ${JSON.stringify(mapaOlgy).slice(0, 120)}`);
  r = await inst.api('PATCH', `/api/collections/users/records/${idOlga}`, { token: tOlga, body: { sumar_email: true } });
  expect(r.status === 200, `další člověk si sumář zapne (${r.status})`);
  await behni(inst, su);
  await H.sleep(800);
  const mNovy = dekoduj(mailyPro(OLGA)[0] || '');
  expect(marneKresleni.length >= 1 && marneKresleni[0].preset === 'banner', `dnešní obrázek se zkusil nakreslit a služba odpověděla 503 (${marneKresleni.length}×)`);
  expect(!!mNovy && mNovy.includes(`/api/files/ai_images/${bannery[0].id}/`), `mail přišel s obrázkem z dřívějška (${(mNovy.match(/ai_images\/[a-z0-9]+/) || ['bez obrázku'])[0]})`);
  const zbytky = ((await inst.api('GET', `/api/collections/ai_images/records?filter=${encodeURIComponent('banner=true')}`, { token: su })).json.items || []);
  expect(zbytky.length === 1, `nepovedené kreslení nenechalo prázdný záznam (${zbytky.length} bannerů)`);
  vypadekObrazku = false;
  inst.stop();

  console.log('== bez služby obrázků: mail bez banneru; denní strop mailů ==');
  const b = await pripravInst('sumar-email-strop', { KB_SUMAR_EMAIL_MAX: 1 }, ['a@example.com', 'b@example.com']);
  for (const e of ['a@example.com', 'b@example.com']) {
    const u = (await b.inst.api('GET', `/api/collections/users/records?filter=${encodeURIComponent(`email="${e}"`)}`, { token: b.su })).json.items[0];
    await b.inst.api('PATCH', `/api/collections/users/records/${u.id}`, { token: b.tok[e], body: { sumar_email: true } });
  }
  await behni(b.inst, b.su);
  await H.sleep(800);
  const mAB = sink.maily.filter((m) => ['a@example.com', 'b@example.com'].includes(komu(m)));
  expect(mAB.length === 1, `KB_SUMAR_EMAIL_MAX=1 → odešel jen jeden mail (${mAB.length})`);
  expect(mAB[0] && !/ai_images/.test(dekoduj(mAB[0])) && /SUMAR-AI/.test(dekoduj(mAB[0])), 'bez služby obrázků mail jde bez banneru, s textem');
  b.inst.stop();

  // S5-06 (code analysis 6): on an instance without AI the switch said "Saved" and no mail ever came
  console.log('== an instance without AI: the same mail, only without the AI paragraph ==');
  const n = await pripravInst('sumar-email-bez-ai', { KB_SUMMARY_PROVIDER: 'none', KB_SUMMARY_URL: '' }, ['eva@example.com', 'ota@example.com']);
  const eva = (await n.inst.api('GET', `/api/collections/users/records?filter=${encodeURIComponent('email="eva@example.com"')}`, { token: n.su })).json.items[0];
  await n.inst.api('PATCH', `/api/collections/users/records/${eva.id}`, { token: n.tok['eva@example.com'], body: { sumar_email: true } });
  await behni(n.inst, n.su); await H.sleep(800);
  await behni(n.inst, n.su); await H.sleep(800);
  const mE = mailyPro('eva@example.com').map(dekoduj);
  expect(mE.length === 1 && mailyPro('ota@example.com').length === 0, `who turned it on gets one mail a day, the other one none (${mE.length}, ${mailyPro('ota@example.com').length})`);
  expect(/Dobré ráno, Evo!/.test(mE[0] || '') && /📌 na dnes: 1/.test(mE[0] || '') && /Schůzka s dodavatelem e/.test(mE[0] || '') && !/SUMAR-AI|Sumář dne/.test(mE[0] || ''), 'the greeting, the numbers and the tasks are there, the AI paragraph is not');
  n.inst.stop();

  console.log('== obrázek nálady z naší brány (mode=mail_art): sdílený, instance nic nekreslí ==');
  const g = await pripravInst('sumar-email-brana', { KB_AI_PROVIDER: 'api', KB_AI_URL: brana.base + '/v1/advisor', KB_AI_TOKEN: 'gw_tok' }, ['dana@example.com']);
  const dana = (await g.inst.api('GET', `/api/collections/users/records?filter=${encodeURIComponent('email="dana@example.com"')}`, { token: g.su })).json.items[0];
  await g.inst.api('PATCH', `/api/collections/users/records/${dana.id}`, { token: g.tok['dana@example.com'], body: { sumar_email: true, full_name: 'Dana Malá', name: '' } }); // the profile keeps the name in full_name
  // three tasks past due → a catch-up day (mood catchup), whatever the weekday
  const predTyden = new Date(Date.now() - 4 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Europe/Prague' });
  const mapaD = (await g.inst.api('GET', '/api/collections/goalmaps/records', { token: g.tok['dana@example.com'] })).json.items[0];
  for (const n of [1, 2, 3]) {
    await g.inst.api('POST', '/api/kb/node-add', { token: g.tok['dana@example.com'], body: { mapId: mapaD.id, title: `Resty ${n}`, parentId: 'auto', data: { owner: 'dana@example.com', deadline: predTyden } } });
  }
  const predBrana = branaPozadavky.length;
  await behni(g.inst, g.su);
  await H.sleep(800);
  M.nahled('sumar-dohanime.html', mailyPro('dana@example.com')[0]);
  const mD = mailyPro('dana@example.com').map(dekoduj);
  expect(mD.length === 1, `mail odešel (${mD.length})`);
  expect(artPozadavky.length === 1 && artPozadavky[0].mood === 'catchup' && artPozadavky[0].day === today && artPozadavky[0].draw === true && artPozadavky[0].token === 'gw_tok',
    `brána dostala žádost o obrázek nálady catchup na dnešek s tokenem instance (${JSON.stringify(artPozadavky)})`);
  expect((mD[0] || '').includes(`<img src="https://gw.example.test/v1/mail-art/${today}/catchup.jpg"`), 'v mailu je sdílený obrázek z brány');
  expect(branaPozadavky.length === predBrana, 'instance sama nic nekreslila (žádné mode=image)');
  expect(/💪/.test(mD[0] || '') && /Pár věcí čeká po termínu/.test(mD[0] || '') && /⏰ Po termínu/.test(mD[0] || '') && /⏰ po termínu: 3/.test(mD[0] || ''), 'den doháníme: 💪, věta o restech, sekce a dlaždice po termínu 3');
  expect(/Dobré ráno, Dano!/.test(mD[0] || ''), 'pozdrav bere jméno z profilu (full_name) — zkušebka 9. 12. ukázala „Dobré ráno!“ bez jména');
}, { nazev: 'SUMAR-EMAIL' });
