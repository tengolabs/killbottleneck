// The administrator's switch "members may connect AI agents and use API keys" (23 Dec 2026).
// instance_settings.agents = { members: false } turns API access off for everybody who is not an
// administrator. What the suite holds:
//  1) default = on, and only an administrator can change it (a member, a manager, nobody signed in
//     and a value that is not a boolean are refused);
//  2) off: a member's hand-made key AND a connection made by sign-in answer 403 with a sentence that
//     says whom to ask — over REST and as a tool error over /mcp (not a 401, which would send the
//     agent into a sign-in loop); a manager is a member here; the administrator's own key and
//     connection keep working;
//  3) off: a member makes no new key, no fresh token and approves no new connection; the lists stay
//     and a member can still disconnect;
//  4) nothing is deleted: after turning it on the same key and the same connection answer again,
//     and a connection renewed while it was off works too;
//  5) the app: the administrator's card in Organization settings → AI flips the value; a member sees
//     the sentence in Connected apps, API keys, "Connect your AI agent" and on the consent page,
//     where "Allow" is locked.
// Run: KB_TEST_IMAGE=<image> node product/tests/agents-access.js
const crypto = require('crypto');
const H = require('./_harness');
const { sleep, expect } = H;

const S256 = (v) => crypto.createHash('sha256').update(v).digest('base64url');
const WEB_CB = 'https://chatgpt.com/connector/oauth/agents-access';
const OFF_CS = /Správce této organizace vypnul AI agenty a API klíče pro členy/;
// two endings of the sentence: an existing connection "stays", something new "cannot be connected now"
const STAYS = /Připojení zůstává, jen teď neodpovídá/, NOTHING_NEW = /teď nejde nic nového připojit/;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'agents-access', env: { KB_UVODNI_MAPA: 0 } });
  const person = async (email, name) => {
    const r = await inst.register(email, { name, full_name: name });
    const a = await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: H.PW } });
    return { id: r.json.id, email, token: a.json.token, record: a.json.record };
  };
  // the first account of an instance is its administrator
  const admin = await person('admin@e2e.cz', 'Alena');
  const member = await person('clen@e2e.cz', 'Cyril');
  const manager = await person('manazer@e2e.cz', 'Marta');
  const SU = await inst.superuser();
  const promoted = await inst.api('PATCH', `/api/collections/users/records/${manager.id}`, { token: SU, body: { role: 'manager' } });
  expect(admin.record.role === 'admin' && member.record.role !== 'admin' && promoted.status === 200 && promoted.json.role === 'manager',
    `the three accounts: administrator, member, manager (${admin.record.role} / ${member.record.role || 'user'} / ${promoted.json && promoted.json.role})`);
  // the administrator owns a project, so "the key works" is a list with something in it
  await inst.api('POST', '/api/collections/goalmaps/records', { token: admin.token, body: { title: 'Project of the administrator', nodes: [], edges: [] } });

  const access = (who) => inst.api('GET', '/api/kb/agents-access', who ? { token: who.token } : {});
  const flip = (who, value) => inst.api('POST', '/api/kb/agents-access', { ...(who ? { token: who.token } : {}), body: { members: value } });
  const newKey = (who, label) => inst.api('POST', '/api/kb/api-keys', { token: who.token, body: { label, scope: 'read_write' } });
  const maps = (bearer) => inst.api('GET', '/api/kb/v1/maps', { bearer });
  const tool = async (bearer, name, args) => {
    const r = await inst.api('POST', '/mcp', { bearer, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args || {} } } });
    const res = (r.json || {}).result || {};
    return { status: r.status, isError: res.isError === true, text: ((res.content || [])[0] || {}).text || '' };
  };
  const reg = await inst.api('POST', '/oauth/register', { body: { redirect_uris: [WEB_CB], client_name: 'ChatGPT' } });
  const CID = reg.json.client_id;
  // a second app: a new sign-in of the SAME app replaces its earlier connection (oauth-lib.js
  // endEarlierConnections), so a second connection of one person needs another app
  const CID2 = (await inst.api('POST', '/oauth/register', { body: { redirect_uris: [WEB_CB], client_name: 'Claude' } })).json.client_id;
  const approve = (who, verifier, client = CID) => inst.api('POST', '/api/kb/oauth/approve', { token: who.token, body: {
    client_id: client, redirect_uri: WEB_CB, state: 's', code_challenge: S256(verifier), code_challenge_method: 'S256', scope: 'read',
  } });
  // a whole sign-in the way an agent on the web does it: approve in the app, then swap the code for tokens
  const connect = async (who, client = CID) => {
    const verifier = crypto.randomBytes(32).toString('base64url');
    const ap = await approve(who, verifier, client);
    if (ap.status !== 200) return { status: ap.status };
    const code = new URL(ap.json.redirect).searchParams.get('code');
    const tk = await inst.api('POST', '/oauth/token', { form: true, body: { grant_type: 'authorization_code', code, redirect_uri: WEB_CB, client_id: client, code_verifier: verifier } });
    return { status: tk.status, access: (tk.json || {}).access_token, refresh: (tk.json || {}).refresh_token };
  };

  console.log('== 1) default: on, and only an administrator changes it ==');
  let r = await access(member);
  expect(r.status === 200 && r.json.members === true && r.json.allowed === true && r.json.notice === '', `a fresh instance: members may connect agents (${r.status} ${JSON.stringify(r.json)})`);
  r = await access(null);
  expect(r.status === 401, `the setting is not public: nobody signed in → 401 (${r.status})`);

  const keyMember = (await newKey(member, 'script of the member')).json.token;
  const keyManager = (await newKey(manager, 'script of the manager')).json.token;
  const keyAdmin = (await newKey(admin, 'script of the administrator')).json.token;
  const connMember = await connect(member);
  const connAdmin = await connect(admin);
  expect(/^kb_user_/.test(keyMember || '') && /^kb_user_/.test(keyManager || '') && /^kb_user_/.test(keyAdmin || '') && connMember.status === 200 && connAdmin.status === 200,
    'while it is on, a member, a manager and the administrator make keys and connect an agent by sign-in');
  r = await maps(keyMember);
  const r2 = await maps(connMember.access);
  expect(r.status === 200 && r2.status === 200, `the member's key and connection answer (${r.status} / ${r2.status})`);

  r = await flip(member, false);
  expect(r.status === 403, `a member cannot turn it off (${r.status})`);
  r = await flip(manager, false);
  expect(r.status === 403, `neither can a manager (${r.status})`);
  r = await flip(null, false);
  expect(r.status === 401, `nor somebody not signed in (${r.status})`);
  r = await flip(admin, 'false');
  expect(r.status === 400, `the administrator with "false" as text → 400, not a silent "on" or "off" (${r.status})`);
  r = await inst.api('POST', '/api/kb/agents-access', { token: admin.token, body: {} });
  expect(r.status === 400, `the administrator without a value → 400 (${r.status})`);
  r = await access(admin);
  expect(r.json.members === true, 'after the five refused attempts the switch is still on');

  console.log('== 2) off: the keys and connections of members stop answering ==');
  r = await flip(admin, false);
  expect(r.status === 200 && r.json.members === false, `the administrator turns it off (${r.status} ${JSON.stringify(r.json)})`);
  r = await access(member);
  expect(r.json.members === false && r.json.allowed === false && OFF_CS.test(r.json.notice || '') && NOTHING_NEW.test(r.json.notice), `a member learns it does apply to them, with the sentence for connecting something new (${JSON.stringify(r.json).slice(0, 110)})`);
  r = await access(admin);
  expect(r.json.members === false && r.json.allowed === true && r.json.notice === '', 'the administrator learns it does not apply to them');

  r = await maps(keyMember);
  expect(r.status === 403 && OFF_CS.test((r.json || {}).error || '') && /požádejte správce/.test(r.json.error) && STAYS.test(r.json.error),
    `the member's hand-made key → 403 that says the connection stays and whom to ask (${r.status} ${String((r.json || {}).error).slice(0, 70)})`);
  r = await maps(connMember.access);
  expect(r.status === 403 && OFF_CS.test((r.json || {}).error || ''), `the member's connection made by sign-in → 403 with the same sentence (${r.status})`);
  r = await inst.api('POST', '/api/kb/v1/maps', { bearer: keyMember, body: { title: 'written while off' } });
  expect(r.status === 403 && OFF_CS.test((r.json || {}).error || ''), `writing with the member's key → 403 too (${r.status})`);
  r = await maps(keyManager);
  expect(r.status === 403, `a manager is a member here: their key → 403 (${r.status})`);
  r = await maps(keyAdmin);
  const r3 = await maps(connAdmin.access);
  expect(r.status === 200 && r3.status === 200 && (r.json.maps || r.json.items || r.json || []).length !== 0, `the administrator's key and connection keep answering (${r.status} / ${r3.status})`);

  // over /mcp the agent stays connected (no 401 → no sign-in loop) and gets the sentence as the tool's error
  const init = await inst.api('POST', '/mcp', { bearer: connMember.access, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
  expect(init.status === 200 && Array.isArray(((init.json || {}).result || {}).tools), `/mcp still lists the tools for the member's agent — 200, not a 401 (${init.status})`);
  let tl = await tool(connMember.access, 'list_maps');
  expect(tl.status === 200 && tl.isError && OFF_CS.test(tl.text), `a tool call of the member's agent → the tool's error with the sentence (${tl.status} ${tl.text.slice(0, 60)})`);
  tl = await tool(connMember.access, 'my_day');
  expect(tl.isError && OFF_CS.test(tl.text), 'my_day of the member\'s agent → the same sentence');
  tl = await tool(connAdmin.access, 'list_maps');
  expect(!tl.isError && /Project of the administrator/.test(tl.text), 'the administrator\'s agent reads on');

  console.log('== 3) off: nothing new for a member, the lists stay ==');
  r = await newKey(member, 'a new one');
  expect(r.status === 403 && OFF_CS.test((r.json || {}).error || '') && NOTHING_NEW.test(r.json.error), `a member makes no new key, and is told nothing new can be connected (${r.status})`);
  let list = await inst.api('GET', '/api/kb/api-keys', { token: member.token });
  expect(list.status === 200 && list.json.blocked === true && OFF_CS.test(list.json.notice || '') && STAYS.test(list.json.notice) && list.json.keys.length === 2,
    `the member's list stays (key + connection) and carries the sentence (${list.status}, ${list.json.keys && list.json.keys.length} rows, blocked ${list.json.blocked})`);
  const keyRow = list.json.keys.find((k) => !k.client), connRow = list.json.keys.find((k) => k.client);
  r = await inst.api('POST', '/api/kb/api-keys/rotate', { token: member.token, body: { id: keyRow.id } });
  expect(r.status === 403 && !/kb_user_/.test(JSON.stringify(r.json)), `a member gets no fresh token for an existing key (${r.status})`);
  r = await approve(member, crypto.randomBytes(32).toString('base64url'));
  expect(r.status === 403 && r.json.error === 'access_denied' && OFF_CS.test(r.json.error_description || '') && NOTHING_NEW.test(r.json.error_description) && !r.json.redirect,
    `a member approves no new connection: 403 and no code (${r.status} ${r.json.error})`);
  r = await inst.api('GET', `/oauth/client-info?client_id=${CID}&redirect_uri=${encodeURIComponent(WEB_CB)}`, { token: member.token });
  const ciAdmin = await inst.api('GET', `/oauth/client-info?client_id=${CID}&redirect_uri=${encodeURIComponent(WEB_CB)}`, { token: admin.token });
  const ciNobody = await inst.api('GET', `/oauth/client-info?client_id=${CID}&redirect_uri=${encodeURIComponent(WEB_CB)}`);
  expect(OFF_CS.test(r.json.blocked_notice || '') && ciAdmin.json.blocked_notice === '' && ciNobody.json.blocked_notice === '',
    'the consent page is told up front: the sentence for a member, nothing for the administrator or for nobody signed in');
  list = await inst.api('GET', '/api/kb/api-keys', { token: admin.token });
  expect(list.json.blocked === false && list.json.notice === '', 'the administrator\'s list carries no sentence');
  r = await newKey(admin, 'another of the administrator');
  expect(r.status === 200, `the administrator makes a new key while it is off (${r.status})`);
  // a member can still tidy up: disconnecting is not "new access"
  // (a second connection of the member — another app — made in a moment when it is on)
  await flip(admin, true);
  const spare = await connect(member, CID2);
  await flip(admin, false);
  list = await inst.api('GET', '/api/kb/api-keys', { token: member.token });
  const spareRow = list.json.keys.find((k) => k.client === 'Claude');
  r = await inst.api('POST', '/api/kb/api-keys/delete', { token: member.token, body: { id: spareRow.id } });
  const afterDelete = await maps(spare.access);
  expect(spare.status === 200 && !!spareRow && connRow.client === 'ChatGPT' && r.status === 200 && afterDelete.status === 401,
    `a member can still disconnect an app while it is off, and that one is gone for good (${r.status} / ${afterDelete.status})`);

  // the agent renews its token on its own while the switch is off: the connection must survive
  const renewed = await inst.api('POST', '/oauth/token', { form: true, body: { grant_type: 'refresh_token', refresh_token: connMember.refresh, client_id: CID } });
  expect(renewed.status === 200 && /^kb_user_/.test((renewed.json || {}).access_token || ''), `the member's connection can renew itself while it is off (${renewed.status})`);
  r = await maps(renewed.json.access_token);
  expect(r.status === 403 && OFF_CS.test((r.json || {}).error || ''), `…and the renewed token is refused the same way (${r.status})`);

  console.log('== 4) on again: nothing was deleted ==');
  r = await flip(admin, true);
  expect(r.status === 200 && r.json.members === true, `the administrator turns it on (${r.status})`);
  r = await maps(keyMember);
  expect(r.status === 200, `the SAME member's key answers again, no new key needed (${r.status})`);
  r = await maps(renewed.json.access_token);
  tl = await tool(renewed.json.access_token, 'list_maps');
  expect(r.status === 200 && !tl.isError, `the member's connection answers again without a new sign-in (${r.status}, tool error ${tl.isError})`);
  r = await maps(keyManager);
  expect(r.status === 200, `the manager's key answers again (${r.status})`);
  r = await newKey(member, 'after it is on');
  expect(r.status === 200, `a member makes a key again (${r.status})`);
  list = await inst.api('GET', '/api/kb/api-keys', { token: member.token });
  expect(list.json.blocked === false && list.json.notice === '', 'the member\'s list carries no sentence any more');

  console.log('== 5) the app ==');
  const { browser } = await H.browser({ konzole: false });
  const page = async (who, url) => {
    const ctx = await browser.createBrowserContext();
    const p = await ctx.newPage();
    await p.setViewport({ width: 1400, height: 900 });
    await p.evaluateOnNewDocument((tk, rec) => localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: rec })), who.token, who.record);
    await p.goto(`${inst.base}${url}`, { waitUntil: 'networkidle2' });
    return p;
  };
  const text = (p, sel) => p.$eval(sel, (e) => e.innerText.replace(/\s+/g, ' ').trim()).catch(() => '');

  // the administrator's card
  const adm = await page(admin, '/admin/users?oddil=ai');
  await adm.waitForSelector('[data-testid="agents-access-switch"]:not([disabled])', { timeout: 15000 });
  expect(await adm.$eval('[data-testid="agents-access-switch"]', (e) => e.getAttribute('aria-checked')) === 'true'
    && /smí připojovat/.test(await text(adm, '[data-testid="agents-access-state"]')), `Organization settings → AI: the card shows "on" (${await text(adm, '[data-testid="agents-access-state"]')})`);
  await adm.click('[data-testid="agents-access-switch"]');
  await adm.waitForFunction(() => document.querySelector('[data-testid="agents-access-switch"]')?.getAttribute('aria-checked') === 'false', { timeout: 8000 }).catch(() => {});
  const hint = await text(adm, '[data-testid="agents-access-hint"]');
  r = await access(admin);
  expect(r.json.members === false && /nesmí/.test(await text(adm, '[data-testid="agents-access-state"]')) && /Nic se nemaže/.test(hint) && /Správců se vypnutí netýká/.test(hint),
    `one click turns it off on the server and the card says what that means (server ${r.json.members}; "${hint.slice(0, 60)}…")`);
  await adm.reload({ waitUntil: 'networkidle2' });
  await adm.waitForSelector('[data-testid="agents-access-switch"]:not([disabled])', { timeout: 15000 });
  expect(await adm.$eval('[data-testid="agents-access-switch"]', (e) => e.getAttribute('aria-checked')) === 'false', 'after a reload the card still shows "off"');

  // the member while it is off
  const mem = await page(member, '/');
  const openMenuItem = async (p, pick) => {
    await p.waitForSelector('[data-user-menu]', { timeout: 15000 });
    await p.click('[data-user-menu]');
    await p.waitForSelector('[role="menuitem"]');
    return p.evaluate((src) => {
      const it = src.startsWith('[') ? document.querySelector(src) : [...document.querySelectorAll('[role="menuitem"]')].find((e) => new RegExp(src).test(e.textContent));
      if (it) it.click();
      return !!it;
    }, pick);
  };
  const closeDialog = async (p) => { await p.keyboard.press('Escape'); await sleep(500); };

  await openMenuItem(mem, 'Můj účet');
  await mem.waitForSelector('[data-testid="account-apps-toggle"]', { timeout: 8000 });
  await mem.click('[data-testid="account-apps-toggle"]');
  await mem.waitForSelector('[data-testid="account-apps"] [data-testid="agents-off-notice"]', { timeout: 8000 }).catch(() => {});
  expect(OFF_CS.test(await text(mem, '[data-testid="account-apps"] [data-testid="agents-off-notice"]'))
    && (await mem.$$('[data-testid="connected-app"]')).length === 1 && !!(await mem.$('[data-testid="connected-app-disconnect"]')),
    'the member\'s My account → Connected apps: the sentence, and the connection still listed with Disconnect');
  await closeDialog(mem);

  await openMenuItem(mem, 'API klíče');
  await mem.waitForSelector('[data-testid="api-keys-connect"]', { timeout: 8000 });
  await mem.waitForSelector('[data-testid="agents-off-notice"]', { timeout: 8000 }).catch(() => {});
  expect(OFF_CS.test(await text(mem, '[data-testid="agents-off-notice"]')) && await mem.$eval('[data-testid="api-key-create"]', (e) => e.disabled),
    'the member\'s API keys: the sentence, and "Create" is locked');
  await closeDialog(mem);

  await openMenuItem(mem, '[data-testid="menu-connect-agent"]');
  await mem.waitForSelector('[data-testid="agent-setup-dialog"] [data-testid="agents-off-notice"]', { timeout: 10000 }).catch(() => {});
  expect(OFF_CS.test(await text(mem, '[data-testid="agent-setup-dialog"] [data-testid="agents-off-notice"]')), 'the member\'s "Connect your AI agent": the sentence before they copy anything');
  await closeDialog(mem);

  const consentUrl = `/oauth/authorize?client_id=${CID}&redirect_uri=${encodeURIComponent(WEB_CB)}&state=ui&code_challenge=${S256('x'.repeat(43))}&code_challenge_method=S256`;
  const con = await page(member, consentUrl);
  await con.waitForSelector('[data-testid="oauth-approve"]', { timeout: 10000 });
  const noticeAboveChoice = await con.evaluate(() => {
    const n = document.querySelector('[data-testid="agents-off-notice"]'), radio = document.querySelector('input[type="radio"]');
    return !!n && !!radio && n.getBoundingClientRect().bottom <= radio.getBoundingClientRect().top;
  });
  expect(NOTHING_NEW.test(await text(con, '[data-testid="agents-off-notice"]')) && noticeAboveChoice && await con.$eval('[data-testid="oauth-approve"]', (e) => e.disabled),
    'the member\'s consent page: the sentence stands above the choice of access, and "Allow" is locked');
  const conAdmin = await page(admin, consentUrl);
  await conAdmin.waitForSelector('[data-testid="oauth-approve"]', { timeout: 10000 });
  expect(!(await conAdmin.$('[data-testid="agents-off-notice"]')) && !(await conAdmin.$eval('[data-testid="oauth-approve"]', (e) => e.disabled)),
    'the administrator\'s consent page: no sentence, "Allow" works');

  // on again from the card: the member's screens are clean
  await adm.click('[data-testid="agents-access-switch"]');
  await adm.waitForFunction(() => document.querySelector('[data-testid="agents-access-switch"]')?.getAttribute('aria-checked') === 'true', { timeout: 8000 }).catch(() => {});
  r = await access(member);
  expect(r.json.members === true && r.json.allowed === true, `the card turns it on again on the server (${JSON.stringify(r.json).slice(0, 60)})`);
  await con.reload({ waitUntil: 'networkidle2' });
  await con.waitForSelector('[data-testid="oauth-approve"]', { timeout: 10000 });
  expect(!(await con.$('[data-testid="agents-off-notice"]')) && !(await con.$eval('[data-testid="oauth-approve"]', (e) => e.disabled)),
    'the member\'s consent page after turning it on: no sentence, "Allow" works');
  await mem.reload({ waitUntil: 'networkidle2' });
  await openMenuItem(mem, 'API klíče');
  await mem.waitForSelector('[data-testid="api-keys-connect"]', { timeout: 8000 });
  await sleep(600);
  expect(!(await mem.$('[data-testid="agents-off-notice"]')) && !(await mem.$eval('[data-testid="api-key-create"]', (e) => e.disabled)),
    'the member\'s API keys after turning it on: no sentence, "Create" works');

  // an English account gets the sentence in English
  await inst.api('PATCH', `/api/collections/users/records/${member.id}`, { token: SU, body: { language: 'en' } });
  await flip(admin, false);
  r = await maps(keyMember);
  expect(r.status === 403 && /The administrator of this organization has turned off AI agents and API keys for members/.test((r.json || {}).error || '') && /Organization settings → AI/.test(r.json.error),
    `an English account reads it in English, with the real name of the screen (${String((r.json || {}).error).slice(0, 70)})`);
}, { nazev: 'AGENTS-ACCESS' });
