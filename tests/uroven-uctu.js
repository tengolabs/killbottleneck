// Where a new account starts (three levels, Dec 2026 — Richard: "only new registrations"; a team: administrators and
// managers in Expert, members in Everyday; a family or "just me": everyone in Everyday; an existing instance keeps the
// old start, also for people invited later). Server: helpers.js startLevel / markLevelRules, migration
// 1797447000_ui_level_defaults.js, the users create hook, /api/kb/invite, /api/kb/purpose; client: PurposeDialog.
// The rule is OFF until Everyday becomes the default (KB_UI_LEVEL_DEFAULTS=1 turns it on) — that is checked too.
const { execSync } = require('child_process');
const crypto = require('crypto');
const H = require('./_harness'); const { expect } = H;

H.beh(async () => {
  const ON = { KB_PURPOSE_ASK: null, KB_UI_LEVEL_DEFAULTS: 1 };
  const level = async (inst, su, email) => {
    const r = await inst.api('GET', `/api/collections/users/records?filter=${encodeURIComponent(`email="${email}"`)}`, { token: su });
    const it = r.json && r.json.items && r.json.items[0];
    return it ? it.ui_level : '?';
  };
  const invite = (inst, token, email, role) => inst.api('POST', '/api/kb/invite', { token, body: { email, role } });

  console.log('== a new team instance ==');
  const T = await H.startInstance({ slug: 'uroven-tym', env: ON });
  const suT = await T.superuser();
  expect((await T.register('admin@example.com')).status === 200, 'the first account signs up');
  expect(await level(T, suT, 'admin@example.com') === '', 'the first account waits for the questionnaire (no level yet)');
  const A = await T.login('admin@example.com');
  let r = await T.api('POST', '/api/kb/purpose', { token: A, body: { purpose: 'team', replace: true } });
  expect(r.status === 200 && r.json.ui_level === 'full', `the answer "team" → the administrator starts in Expert (${JSON.stringify(r.json)})`);
  expect(await level(T, suT, 'admin@example.com') === 'full', 'Expert is stored on the account');
  for (const [email, role, want] of [['clen@example.com', 'user', 'base'], ['vedouci@example.com', 'manager', 'full'], ['admin2@example.com', 'admin', 'full']]) {
    r = await invite(T, A, email, role);
    const got = await level(T, suT, email);
    expect(r.status === 200 && got === want, `an invited ${role} of a team starts in ${want} (${r.status}, ${got})`);
  }
  expect((await T.register('sam@example.com')).status === 200, 'a second person signs up on their own');
  expect(await level(T, suT, 'sam@example.com') === 'base', 'a member who signed up starts in Everyday');
  r = await T.api('POST', '/api/collections/users/records', { token: A, body: { email: 'rucne@example.com', password: H.PW, passwordConfirm: H.PW, role: 'manager', language: 'cs' } });
  expect(r.status === 200 && await level(T, suT, 'rucne@example.com') === 'full', `a manager created by the administrator starts in Expert (${r.status})`);
  r = await T.api('POST', '/api/collections/users/records', { token: A, body: { email: 'volba@example.com', password: H.PW, passwordConfirm: H.PW, role: 'manager', language: 'cs', ui_level: 'base' } });
  expect(r.status === 200 && await level(T, suT, 'volba@example.com') === 'base', "the administrator's own choice of the level wins");
  // a later change of the purpose (the select in Organization settings) moves nobody — only new people follow it
  r = await T.api('POST', '/api/kb/purpose', { token: A, body: { purpose: 'family' } });
  expect(r.status === 200 && !r.json.ui_level && await level(T, suT, 'admin@example.com') === 'full', 'a later change of the purpose keeps every level');
  r = await invite(T, A, 'teta@example.com', 'manager');
  expect(await level(T, suT, 'teta@example.com') === 'base', 'after the change to "family" a newly invited manager starts in Everyday');

  console.log('== an instance from before: its first account came while the rules were off ==');
  // the real path: the same data, first without the rules, then a version with the rules on (a named volume; its
  // name carries the image like the harness's container names, so two regressions never share it)
  const VOL = `kb-e2e-uroven-stara-${crypto.createHash('sha1').update(String(process.env.KB_TEST_IMAGE)).digest('hex').slice(0, 8)}-data`;
  execSync(`docker volume rm -f ${VOL} 2>/dev/null; true`);
  const S1 = await H.startInstance({ slug: 'uroven-stara', env: { KB_PURPOSE_ASK: null }, volume: VOL });
  expect((await S1.register('admin@example.com')).status === 200, 'the first account of an older instance signs up');
  const AS1 = await S1.login('admin@example.com');
  r = await S1.api('POST', '/api/kb/purpose', { token: AS1, body: { purpose: 'team', replace: true } });
  expect(r.status === 200 && (await invite(S1, AS1, 'clen@example.com', 'user')).status === 200, 'it answers the questionnaire and invites a member');
  execSync(`docker rm -f ${S1.name}`, { stdio: 'ignore' });
  const S2 = await H.startInstance({ slug: 'uroven-stara-pak', env: ON, volume: VOL });
  const suS2 = await S2.superuser();
  const AS2 = await S2.login('admin@example.com');
  r = await invite(S2, AS2, 'pozdeji@example.com', 'user');
  expect(r.status === 200 && await level(S2, suS2, 'pozdeji@example.com') === '', 'with the rules on, a person invited later keeps the old start');
  expect((await S2.register('sama@example.com')).status === 200 && await level(S2, suS2, 'sama@example.com') === '', 'with the rules on, a person signing up later keeps the old start');
  expect(await level(S2, suS2, 'admin@example.com') === '' && await level(S2, suS2, 'clen@example.com') === '', 'nobody who was there moves');

  // the first run on a phone: before the answer the old start applies (a narrow screen → Focus); the answer must move
  // the administrator out of it — "family" with a reload (new welcome projects), "team" without one
  const { chyby, novaStranka } = await H.browser({ mobil: true });
  const firstRunOnPhone = async (inst, token, purposeId) => {
    const page = await novaStranka();
    await page.evaluateOnNewDocument((tk) => {
      localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} }));
      // the morning relax screen would cover the questionnaire (as in ui-lite-asistent.js)
      try { localStorage.setItem('kb-relax-rano:' + JSON.parse(atob(tk.split('.')[1])).id, new Date().toLocaleDateString('en-CA')); } catch { /* not needed */ }
    }, token);
    await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
    const before = new URL(page.url()).pathname;
    const dlg = await page.waitForSelector('[data-testid="purpose-dialog"]', { timeout: 20000 }).catch(() => null);
    if (dlg) {
      await page.click(`[data-testid="purpose-${purposeId}"]`);
      await page.click('[data-testid="purpose-continue"]');
    }
    return { page, before, dlg: !!dlg };
  };
  const settledPath = async (page, want) => {
    await page.waitForFunction((w) => location.pathname === w, { timeout: 20000 }, want).catch(() => {});
    await H.sleep(1500); // no bounce back to Focus afterwards
    return new URL(page.url()).pathname;
  };

  console.log('== a family instance: the first run on a phone ==');
  const F = await H.startInstance({ slug: 'uroven-rodina', env: ON });
  expect((await F.register('mama@example.com')).status === 200, 'the first account of a family signs up');
  const M = await F.login('mama@example.com');
  const fam = await firstRunOnPhone(F, M, 'family');
  expect(fam.dlg && fam.before === '/lite', `the questionnaire opens on the first run, in Focus by the old start (${fam.before})`);
  const famPath = await settledPath(fam.page, '/base');
  expect(famPath === '/base', `after "family" the administrator lands in Everyday (${famPath})`);
  expect(await level(F, await F.superuser(), 'mama@example.com') === 'base', 'Everyday is stored on the account');
  await fam.page.goto(`${F.base}/`, { waitUntil: 'networkidle2' });
  expect(await settledPath(fam.page, '/base') === '/base', 'the home address keeps sending her to Everyday');
  r = await invite(F, M, 'deda@example.com', 'manager');
  expect(r.status === 200 && await level(F, await F.superuser(), 'deda@example.com') === 'base', 'in a family even an invited manager starts in Everyday');

  console.log('== the administrator invites somebody before answering (checkup 24 Dec 2026): the answer still decides their level ==');
  const D = await H.startInstance({ slug: 'uroven-pozvani-driv', env: ON });
  expect((await D.register('sefka@example.com')).status === 200, 'the first account signs up');
  const AD = await D.login('sefka@example.com');
  const pozvan = await invite(D, AD, 'kolega@example.com', 'member');
  r = await D.api('POST', '/api/kb/purpose', { token: AD, body: { purpose: 'family', replace: true } });
  expect(pozvan.status === 200 && r.status === 200 && r.json.ui_level === 'base' && await level(D, await D.superuser(), 'sefka@example.com') === 'base',
    `invited somebody first, then "family" → the administrator starts in Everyday all the same (${pozvan.status}; ${r.status} ${JSON.stringify(r.json)})`);

  console.log('== a team instance: the first run on a phone ==');
  const T2 = await H.startInstance({ slug: 'uroven-tym-telefon', env: ON });
  expect((await T2.register('sef@example.com')).status === 200, 'the first account of a team signs up');
  const team = await firstRunOnPhone(T2, await T2.login('sef@example.com'), 'team');
  const teamPath = await settledPath(team.page, '/');
  expect(team.dlg && teamPath === '/', `after "team" the administrator lands in Expert, also on a phone (${teamPath})`);
  expect(chyby.length === 0, `no errors on the pages${chyby.length ? ' — ' + chyby[0] : ''}`);

  console.log('== the switch off (until Everyday is the default) ==');
  const O = await H.startInstance({ slug: 'uroven-vypnuto', env: { KB_PURPOSE_ASK: null } });
  const suO = await O.superuser();
  await O.register('admin@example.com');
  const AO = await O.login('admin@example.com');
  r = await O.api('POST', '/api/kb/purpose', { token: AO, body: { purpose: 'family', replace: true } });
  expect(r.status === 200 && !r.json.ui_level && await level(O, suO, 'admin@example.com') === '', 'switch off: the answer moves nobody');
  await invite(O, AO, 'clen@example.com', 'user');
  expect(await level(O, suO, 'clen@example.com') === '', 'switch off: an invited member keeps the old start');

  console.log('== no questionnaire (KB_PURPOSE_ASK=0 or KB_UVODNI_MAPA=0): a team without asking ==');
  for (const [slug, env] of [['uroven-bez-dotazniku', { KB_UI_LEVEL_DEFAULTS: 1 }], ['uroven-bez-uvodu', { KB_PURPOSE_ASK: null, KB_UI_LEVEL_DEFAULTS: 1, KB_UVODNI_MAPA: 0 }]]) {
    const P = await H.startInstance({ slug, env });
    const suP = await P.superuser();
    await P.register('admin@example.com');
    expect(await level(P, suP, 'admin@example.com') === 'full', `${slug}: the first account starts in Expert right away`);
    const AP = await P.login('admin@example.com');
    await invite(P, AP, 'clen@example.com', 'user');
    expect(await level(P, suP, 'clen@example.com') === 'base', `${slug}: an invited member starts in Everyday`);
  }
}, { nazev: 'UROVEN-UCTU' });
