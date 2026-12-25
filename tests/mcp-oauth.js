// OAuth pro MCP konektory — celý flow headlessly + consent obrazovka v prohlížeči.
// Ověřuje: discovery metadata → dynamic client registration (RFC 7591) →
// authorization code s PKCE S256 → token endpoint mintuje api_keys záznam →
// token FUNGUJE na /mcp. Mutačně: špatný verifier, druhé použití kódu,
// neregistrovaná redirect_uri, chybějící challenge, ne-https redirect při
// registraci, revokace klíče v UI = konec přístupu.
const { execSync } = require('child_process');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const puppeteer = require('puppeteer-core');
const BASE = 'http://127.0.0.1:20505';
const NAME = 'flowmap-e2e-mcp-oauth';
const CB_PORT = 33418;
const CB = `http://127.0.0.1:${CB_PORT}/callback`;
const PW = 'testheslo123';
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (method, p, { token, body, form } = {}) => {
  const res = await fetch(BASE + p, {
    method,
    headers: {
      'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      ...(token ? { Authorization: token } : {}),
    },
    ...(body !== undefined ? { body: form ? new URLSearchParams(body).toString() : JSON.stringify(body) } : {}),
  });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json, headers: res.headers };
};
const mcpCall = async (key, name, args) => {
  const r = await fetch(`${BASE}/mcp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args || {} } }),
  });
  const j = await r.json();
  return { status: r.status, result: (j || {}).result, error: (j || {}).error };
};
const S256 = (v) => crypto.createHash('sha256').update(v).digest('base64url');

// sběrač redirectů (jako by tu poslouchal mcp-remote/claude.ai)
let posledniCallback = null;
const catcher = http.createServer((req, res) => {
  // jen /callback — prohlížeč si po dopadnutí stáhne i /favicon.ico a ten by
  // zachycenou adresu s kódem přepsal (chytilo mě to: „callback OK" na obrazovce,
  // ale proměnná prázdná)
  if (req.url.startsWith('/callback')) {
    posledniCallback = new URL(req.url, `http://127.0.0.1:${CB_PORT}`);
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('callback OK');
});

(async () => {
  let browser;
  try {
    await new Promise((r) => catcher.listen(CB_PORT, '127.0.0.1', r));
    execSync(`docker rm -f ${NAME} 2>/dev/null; true`);
    execSync(`docker run -d -e KB_RATE_LIMITS=0 --name ${NAME} -e KB_PURPOSE_ASK=0 -p 20505:8090 -e KB_PUBLIC_URL=${BASE} ${process.env.KB_TEST_IMAGE || 'product-flowmap'}`, { stdio: 'ignore' });
    for (let i = 0; i < 30; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch {} await sleep(1000); }

    console.log('== discovery ==');
    const pr = await api('GET', '/.well-known/oauth-protected-resource');
    expect(pr.status === 200 && pr.json.resource === `${BASE}/mcp` && pr.json.authorization_servers[0] === BASE,
      'protected-resource metadata ukazuje na /mcp a náš AS');
    const as = await api('GET', '/.well-known/oauth-authorization-server');
    expect(as.status === 200 && as.json.registration_endpoint === `${BASE}/oauth/register`
      && as.json.code_challenge_methods_supported.includes('S256'), 'AS metadata: registrace + PKCE S256');
    const w401 = await fetch(`${BASE}/mcp`, { method: 'POST', body: '{}' });
    expect(String(w401.headers.get('www-authenticate') || '').includes('/.well-known/oauth-protected-resource'),
      '401 z /mcp ukazuje na resource metadata (vstup do OAuth flow)');

    console.log('== dynamic client registration ==');
    const reg = await api('POST', '/oauth/register', { body: { redirect_uris: [CB], client_name: 'Claude test' } });
    expect(reg.status === 201 && /^kbc_/.test(reg.json.client_id), `registrace klienta (${reg.json && reg.json.client_id})`);
    const CID = reg.json.client_id;
    const spatna = await api('POST', '/oauth/register', { body: { redirect_uris: ['http://evil.example.com/cb'] } });
    expect(spatna.status === 400, 'http redirect mimo localhost se odmítne');
    // editory s MCP klientem (Cursor, VS Code, Windsurf) registrují VLASTNÍ schéma
    // (RFC 8252 §7.1) — bez něj v nich OAuth nejde vůbec (nález 10. 10. 2026)
    const cursor = await api('POST', '/oauth/register', { body: { redirect_uris: ['cursor://anysphere.cursor-retrieval/oauth/user-kb/callback'], client_name: 'Cursor' } });
    expect(cursor.status === 201, 'cursor:// redirect (editor) se registruje');
    const js = await api('POST', '/oauth/register', { body: { redirect_uris: ['javascript://x/alert(1)'] } });
    const data = await api('POST', '/oauth/register', { body: { redirect_uris: ['data:text/html,hi'] } });
    expect(js.status === 400 && data.status === 400, 'javascript:/data: schéma se odmítne (allowlist, ne hvězdička)');
    // consent MUSÍ vědět, kam kód poletí → client-info vrací redirect_uris
    const ci = await api('GET', `/oauth/client-info?client_id=${CID}`);
    expect(ci.status === 200 && Array.isArray(ci.json.redirect_uris) && ci.json.redirect_uris.includes(CB),
      'client-info vrací registrované redirect_uris (consent ukáže doménu)');

    console.log('== authorization code + PKCE (headless) ==');
    await api('POST', '/api/collections/users/records', { body: { email: 'o@x.cz', password: PW, passwordConfirm: PW, language: 'cs' } });
    const U = (await api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'o@x.cz', password: PW } })).json.token;
    const verifier = crypto.randomBytes(32).toString('base64url');
    const ap = await api('POST', '/api/kb/oauth/approve', { token: U, body: {
      client_id: CID, redirect_uri: CB, state: 'st123', code_challenge: S256(verifier), code_challenge_method: 'S256', scope: 'read_write',
    } });
    expect(ap.status === 200 && String(ap.json.redirect).startsWith(CB), 'approve vydal redirect s kódem');
    const kod = new URL(ap.json.redirect).searchParams.get('code');
    expect(/^kbac_/.test(kod || ''), 'kód má prefix kbac_');
    expect(new URL(ap.json.redirect).searchParams.get('state') === 'st123', 'state se vrací beze změny');
    const ciziRedirect = await api('POST', '/api/kb/oauth/approve', { token: U, body: {
      client_id: CID, redirect_uri: 'http://127.0.0.1:9/jinam', code_challenge: S256(verifier), code_challenge_method: 'S256',
    } });
    expect(ciziRedirect.status === 400, 'neregistrovaná redirect_uri → 400 (žádný redirect s kódem)');
    // RFC 8252 §7.3: Claude Code si při KAŽDÉM přihlášení otevře náhodný loopback port a
    // znovu použije uložený client_id → port se u loopback adres netoleruje = re-auth padá
    const jinyPort = await api('POST', '/api/kb/oauth/approve', { token: U, body: {
      client_id: CID, redirect_uri: `http://127.0.0.1:${CB_PORT + 1000}/callback`, code_challenge: S256(verifier), code_challenge_method: 'S256', scope: 'read_write',
    } });
    expect(jinyPort.status === 200 && String(jinyPort.json.redirect).startsWith(`http://127.0.0.1:${CB_PORT + 1000}/callback?code=`), 'loopback redirect na JINÉM portu projde (Claude Code re-auth)');
    const jinaCesta = await api('POST', '/api/kb/oauth/approve', { token: U, body: {
      client_id: CID, redirect_uri: `http://127.0.0.1:${CB_PORT}/jinam`, code_challenge: S256(verifier), code_challenge_method: 'S256', scope: 'read_write',
    } });
    expect(jinaCesta.status === 400, 'loopback s jinou CESTOU se odmítne (tolerance je jen na port)');
    const ciOk = await api('GET', `/oauth/client-info?client_id=${CID}&redirect_uri=${encodeURIComponent(`http://127.0.0.1:${CB_PORT + 2000}/callback`)}`);
    const ciNe = await api('GET', `/oauth/client-info?client_id=${CID}&redirect_uri=${encodeURIComponent('https://evil.example.com/cb')}`);
    expect(ciOk.json.redirect_ok === true && ciNe.json.redirect_ok === false, 'client-info dává consentu verdikt redirect_ok (jedna logika se serverem)');
    const bezChallenge = await api('POST', '/api/kb/oauth/approve', { token: U, body: { client_id: CID, redirect_uri: CB } });
    expect(bezChallenge.status === 400, 'chybějící code_challenge → 400 (PKCE povinné)');
    // scope fail-CLOSED: neznámá hodnota se NEsmí tiše povýšit na read_write
    const spatnyScope = await api('POST', '/api/kb/oauth/approve', { token: U, body: {
      client_id: CID, redirect_uri: CB, code_challenge: S256(verifier), code_challenge_method: 'S256', scope: 'openid profile',
    } });
    expect(spatnyScope.status === 400 && spatnyScope.json.error === 'invalid_scope', 'neznámý scope → 400 (žádný tichý default na read_write)');

    console.log('== token endpoint ==');
    const spatnyVer = await api('POST', '/oauth/token', { form: true, body: {
      grant_type: 'authorization_code', code: kod, redirect_uri: CB, client_id: CID, code_verifier: 'jiny-verifier-uplne-spatny-ale-dost-dlouhy',
    } });
    expect(spatnyVer.status === 400 && spatnyVer.json.error === 'invalid_grant', 'špatný verifier → invalid_grant');
    // kód je jednorázový — po neúspěšném pokusu je SPÁLENÝ (obrana proti hádání) → nový approve
    const ap2 = await api('POST', '/api/kb/oauth/approve', { token: U, body: {
      client_id: CID, redirect_uri: CB, code_challenge: S256(verifier), code_challenge_method: 'S256', scope: 'read_write',
    } });
    const kod2 = new URL(ap2.json.redirect).searchParams.get('code');
    const tok = await api('POST', '/oauth/token', { form: true, body: {
      grant_type: 'authorization_code', code: kod2, redirect_uri: CB, client_id: CID, code_verifier: verifier,
    } });
    expect(tok.status === 200 && /^kb_user_/.test(tok.json.access_token), 'token endpoint vydal kb_user_ access token');
    expect(tok.json.token_type === 'Bearer' && tok.json.scope === 'read_write' && tok.json.expires_in > 0, 'odpověď nese type/scope/expiraci');
    expect(tok.headers.get('cache-control') === 'no-store', 'token endpoint: Cache-Control: no-store (RFC 6749 §5.1)');
    const znovu = await api('POST', '/oauth/token', { form: true, body: {
      grant_type: 'authorization_code', code: kod2, redirect_uri: CB, client_id: CID, code_verifier: verifier,
    } });
    expect(znovu.status === 400, 'druhé použití kódu → chyba (jednorázovost)');
    const TOKEN = tok.json.access_token;

    console.log('== token reálně funguje na /mcp ==');
    const lm = await mcpCall(TOKEN, 'list_maps');
    expect(lm.result && !lm.result.isError, 'tools/call list_maps s OAuth tokenem projde');
    const keys = (await api('GET', '/api/kb/api-keys', { token: U })).json.keys;
    const oauthKey = keys.find((k) => /^OAuth:/.test(k.label));
    expect(!!oauthKey && oauthKey.scope === 'read_write' && !!oauthKey.expires_at,
      'token je vidět v API klíčích jako „OAuth: …" s expirací (revokace v UI)');

    console.log('== obnovovací tokeny, odvolání, stopa agenta (22. 12. 2026) ==');
    // osobní agenti (ChatGPT, Grok, Claude) drží spojení měsíce a obnovují ho potichu — bez refresh
    // tokenu se člověk musel každých 90 dní přihlašovat znovu
    const meta2 = (await api('GET', '/.well-known/oauth-authorization-server')).json;
    expect(meta2.grant_types_supported.includes('refresh_token') && /\/oauth\/revoke$/.test(meta2.revocation_endpoint || '')
      && meta2.authorization_response_iss_parameter_supported === true && meta2.scopes_supported.includes('offline_access'),
      'metadata: refresh_token grant, revocation_endpoint, iss a offline_access');
    expect(new URL(ap.json.redirect).searchParams.get('iss') === meta2.issuer, `návrat ke klientovi nese iss = issuer (RFC 9207; ${new URL(ap.json.redirect).searchParams.get('iss')})`);
    expect(/^kbrt_/.test(tok.json.refresh_token || ''), 'token endpoint vydal i refresh token (kbrt_)');
    // one connection of client `cid` for the person behind `userToken`; the answer carries `cid` and `status`
    const connect = async (cid, userToken, scope, redirect = CB) => {
      const a2 = await api('POST', '/api/kb/oauth/approve', { token: userToken, body: { client_id: cid, redirect_uri: redirect, code_challenge: S256(verifier), code_challenge_method: 'S256', scope } });
      const r = await api('POST', '/oauth/token', { form: true, body: { grant_type: 'authorization_code', code: new URL(a2.json.redirect).searchParams.get('code'), redirect_uri: redirect, client_id: cid, code_verifier: verifier } });
      return { ...r.json, cid, status: r.status };
    };
    const newClient = async (name) => (await api('POST', '/oauth/register', { body: { redirect_uris: [CB], client_name: name } })).json.client_id;
    // every helper connection is ITS OWN client (another installation of the same app): a second
    // sign-in of one client ends its earlier connection — see "a reconnect replaces…" below
    const pripoj = async () => connect(await newClient('Claude test'), U, 'read_write');
    const obnov = (rt, extra, cid) => api('POST', '/oauth/token', { form: true, body: { grant_type: 'refresh_token', refresh_token: rt, client_id: cid || CID, ...(extra || {}) } });
    const oauthKlice = async () => (await api('GET', '/api/kb/api-keys', { token: U })).json.keys.filter((k) => /^OAuth:/.test(k.label));
    const s1 = await pripoj();
    const predObn = await oauthKlice();
    const o1 = await obnov(s1.refresh_token, null, s1.cid);
    expect(o1.status === 200 && /^kb_user_/.test(o1.json.access_token) && /^kbrt_/.test(o1.json.refresh_token)
      && o1.json.access_token !== s1.access_token && o1.json.refresh_token !== s1.refresh_token && o1.json.scope === 'read_write',
      `refresh → nový access i refresh token (${o1.status})`);
    expect(o1.headers.get('cache-control') === 'no-store', 'refresh: Cache-Control: no-store');
    expect((await mcpCall(s1.access_token, 'list_maps')).status === 401, 'starý access token po obnově neplatí (401)');
    const lm2 = await mcpCall(o1.json.access_token, 'list_maps');
    expect(lm2.result && !lm2.result.isError, 'nový access token na /mcp funguje');
    const poObn = await oauthKlice();
    expect(poObn.length === predObn.length && predObn.every((k) => poObn.some((x) => x.id === k.id)),
      `obnova NEPŘIDÁ řádek v API klíčích — spojení zůstává jeden záznam (${predObn.length} → ${poObn.length})`);
    const o1b = await obnov(s1.refresh_token, null, s1.cid);
    expect(o1b.status === 400 && o1b.json.error === 'invalid_grant', 'použitý refresh token podruhé → invalid_grant (jednorázový)');
    const uzsi = await obnov(o1.json.refresh_token, { scope: 'read' }, s1.cid);
    expect(uzsi.status === 200 && uzsi.json.scope === 'read', 'obnova smí rozsah ZÚŽIT na read');
    const zpet = await obnov(uzsi.json.refresh_token, { scope: 'read_write' }, s1.cid);
    expect(zpet.status === 400 && zpet.json.error === 'invalid_scope', 'obnova NESMÍ rozsah rozšířit (read → read_write = invalid_scope)');
    // zápis přes spojení „jen čtení": hlášku asistent předá člověku doslova (zkouška s ChatGPT/Dot
    // 23. 12. 2026 — „API klíč má oprávnění jen ke čtení" laikovi nic neřekne) → mluví o připojení a radí, co dál
    const zapisCteni = await mcpCall(uzsi.json.access_token, 'create_map', { title: 'Nesmí vzniknout', outline: [{ title: 'Krok' }] });
    const zapisCteniText = JSON.stringify((zapisCteni.result || {}).content || '');
    expect(zapisCteni.status === 200 && (zapisCteni.result || {}).isError === true
      && /Toto připojení smí jen číst|This connection is read-only/.test(zapisCteniText)
      && /Čtení i zápis|Read and write/.test(zapisCteniText) && !/API/.test(zapisCteniText),
      `zápis přes OAuth spojení jen pro čtení → srozumitelná rada bez „API klíče" (${zapisCteniText.slice(0, 140)})`);
    expect(!(await mcpCall(uzsi.json.access_token, 'list_maps')).result.content[0].text.includes('Nesmí vzniknout'), 'odmítnutý zápis nic nezaložil');
    // prošlý access token + živý refresh: úklid prošlých klíčů při dalším připojení ho nesmí smazat,
    // jinak by obnova (která přichází právě po vypršení) skončila „spojení odebráno"
    const s2 = await pripoj();
    execSync(`docker exec ${NAME} /app/pocketbase superuser upsert su@example.com superheslo123`, { stdio: 'ignore' });
    const STr = (await api('POST', '/api/collections/_superusers/auth-with-password', { body: { identity: 'su@example.com', password: 'superheslo123' } })).json.token;
    const vsechnyOauth = await oauthKlice();
    const novy = vsechnyOauth.filter((k) => !poObn.some((x) => x.id === k.id))[0];
    await api('PATCH', `/api/collections/api_keys/records/${novy.id}`, { token: STr, body: { expires_at: '2001-01-01T00:00:00.000Z' } });
    expect((await mcpCall(s2.access_token, 'list_maps')).status === 401, 'prošlý access token → 401 (signál k obnově)');
    const s3 = await pripoj(); // další připojení spustí úklid prošlých klíčů
    const o2 = await obnov(s2.refresh_token, null, s2.cid);
    expect(o2.status === 200, `prošlý access token s živým refresh tokenem jde obnovit i po úklidu prošlých klíčů (${o2.status} ${JSON.stringify(o2.json).slice(0, 80)})`);
    // stopa agenta: zápis přes OAuth spojení se v životopisu úkolu přizná jako agent, ne jako klik člověka
    const cm = await mcpCall(o2.json.access_token, 'create_map', { title: 'Mapa od agenta', outline: [{ title: 'Krok A' }] });
    const mapaAg = ((cm.result.content || []).map((c) => c.text).join('\n').match(/id: ([a-z0-9]{15})/) || [])[1];
    const an = await mcpCall(o2.json.access_token, 'add_nodes', { map_id: mapaAg, items: [{ title: 'Krok B' }] });
    expect(an.result && !an.result.isError, `add_nodes přes OAuth spojení (${mapaAg})`);
    const zmeny = (await api('GET', '/api/collections/map_changes/records?perPage=20&filter=' + encodeURIComponent(`map="${mapaAg}"`), { token: U })).json.items || [];
    expect(zmeny.length > 0 && zmeny.every((z) => z.via === 'agent:Claude test' && z.actor_email === 'o@x.cz'),
      `životopis: změny přes OAuth spojení mají via agent:<název klienta> (${zmeny.length}× ${zmeny[0] && zmeny[0].via})`);
    // ručně založený API klíč se NEoznačuje (skripty, integrace)
    const rucni = (await api('POST', '/api/kb/api-keys', { token: U, body: { label: 'skript', scope: 'read_write' } })).json;
    await mcpCall(rucni.token, 'add_nodes', { map_id: mapaAg, items: [{ title: 'Krok C' }] });
    const zmeny2 = (await api('GET', '/api/collections/map_changes/records?perPage=40&filter=' + encodeURIComponent(`map="${mapaAg}"`), { token: U })).json.items || [];
    expect(zmeny2.some((z) => !z.via), 'změna ručně založeným API klíčem zůstává bez označení');
    await api('POST', '/api/kb/api-keys/delete', { token: U, body: { id: rucni.id } });
    // odvolání člověkem: smazání řádku v API klíčích ukončí i refresh token
    await api('POST', '/api/kb/api-keys/delete', { token: U, body: { id: novy.id } });
    const poSmazani = await obnov(o2.json.refresh_token, null, s2.cid);
    expect(poSmazani.status === 400 && /removed in the app/.test(poSmazani.json.error_description || ''), `po smazání klíče v aplikaci refresh neprojde (${poSmazani.status})`);
    // cizí client_id refresh token spálí a nic nevydá
    const ciziKl = await api('POST', '/oauth/token', { form: true, body: { grant_type: 'refresh_token', refresh_token: s3.refresh_token, client_id: 'kbc_cizi' } });
    expect(ciziKl.status === 400 && ciziKl.json.error === 'invalid_grant', 'refresh s cizím client_id → invalid_grant');
    expect((await obnov(s3.refresh_token, null, s3.cid)).status === 400, '…a token je tím spálený');
    // odvolání klientem (RFC 7009): refresh i access token ukončí CELÉ spojení; neznámý token = 200
    const rv0 = await api('POST', '/oauth/revoke', { form: true, body: { token: 'kbrt_' + 'x'.repeat(48) } });
    expect(rv0.status === 200, 'revoke neznámého tokenu → 200 (RFC 7009)');
    const rv1 = await api('POST', '/oauth/revoke', { form: true, body: { token: s3.access_token } });
    expect(rv1.status === 200 && (await mcpCall(s3.access_token, 'list_maps')).status === 401, 'revoke access tokenem → spojení končí (401)');
    const rv2 = await api('POST', '/oauth/revoke', { form: true, body: { token: uzsi.json.refresh_token } });
    expect(rv2.status === 200 && (await mcpCall(uzsi.json.access_token, 'list_maps')).status === 401, 'revoke refresh tokenem → access token téhož spojení neplatí (401)');
    const rucni2 = (await api('POST', '/api/kb/api-keys', { token: U, body: { label: 'skript2', scope: 'read' } })).json;
    await api('POST', '/oauth/revoke', { form: true, body: { token: rucni2.token } });
    expect((await mcpCall(rucni2.token, 'list_maps')).status === 200, 'revoke NEMAŽE ručně založený API klíč (ten se spravuje v aplikaci)');
    const zapisKlic = JSON.stringify(((await mcpCall(rucni2.token, 'create_map', { title: 'Nesmí vzniknout 2', outline: [{ title: 'Krok' }] })).result || {}).content || '');
    expect(/API klíč má oprávnění jen ke čtení|API key is read-only/.test(zapisKlic), `ručně založený klíč jen pro čtení dál mluví o API klíči (${zapisKlic.slice(0, 100)})`);
    await api('POST', '/api/kb/api-keys/delete', { token: U, body: { id: rucni2.id } });
    const zbyle = await oauthKlice();
    expect(zbyle.length === 1 && zbyle[0].id === oauthKey.id, `po odvoláních zbylo jen původní spojení (${zbyle.length})`);

    console.log('== a reconnect replaces the earlier connection of the same client (23 Dec 2026) ==');
    // ChatGPT's "Reconnect" keeps its client_id: every reconnect used to leave one more live line
    // "OAuth: ChatGPT" behind — also a read_write one after the person reconnected as Read only
    const cidR = await newClient('Reconnect test');
    const r1 = await connect(cidR, U, 'read_write');
    const otherAgent = await pripoj(); // another agent of the same person
    await api('POST', '/api/collections/users/records', { body: { email: 'p@x.cz', password: PW, passwordConfirm: PW, language: 'cs' } });
    const U2 = (await api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'p@x.cz', password: PW } })).json.token;
    const r1other = await connect(cidR, U2, 'read_write'); // the same client, another person
    const handMade = (await api('POST', '/api/kb/api-keys', { token: U, body: { label: 'script R', scope: 'read' } })).json;
    const beforeR = await oauthKlice();
    const r2 = await connect(cidR, U, 'read');
    expect(r2.status === 200 && r2.scope === 'read' && (await mcpCall(r2.access_token, 'list_maps')).status === 200,
      `the second sign-in of the same client is issued and works (${r2.status} ${r2.scope})`);
    expect((await mcpCall(r1.access_token, 'list_maps')).status === 401, 'the earlier access token of that client stops working (401)');
    // (the write goes BEFORE the refresh attempt: a refresh that wrongly succeeded would end the old access token by itself)
    const writeOld = await mcpCall(r1.access_token, 'create_map', { title: 'Must not exist', outline: [{ title: 'Step' }] });
    expect(writeOld.status === 401, 'the read_write token from before a Read only reconnect cannot write any more');
    const r1refresh = await obnov(r1.refresh_token, null, cidR);
    expect(r1refresh.status === 400 && r1refresh.json.error === 'invalid_grant', `…and its refresh token is gone (${r1refresh.status})`);
    const afterR = await oauthKlice();
    const lines = afterR.filter((k) => k.label === 'OAuth: Reconnect test');
    expect(afterR.length === beforeR.length && lines.length === 1 && lines[0].scope === 'read',
      `the list keeps ONE line for that client, now Read only (${beforeR.length} → ${afterR.length}, ${lines.map((k) => k.scope).join('+')})`);
    expect((await mcpCall(otherAgent.access_token, 'list_maps')).status === 200, 'another agent of the same person is not touched');
    expect((await mcpCall(r1other.access_token, 'list_maps')).status === 200, 'the same client of another person is not touched');
    expect((await mcpCall(handMade.token, 'list_maps')).status === 200, 'a hand-made API key is not touched');
    for (const tk of [r2.access_token, otherAgent.access_token, r1other.access_token]) await api('POST', '/oauth/revoke', { form: true, body: { token: tk } });
    await api('POST', '/api/kb/api-keys/delete', { token: U, body: { id: handMade.id } });
    const zbyle2 = await oauthKlice();
    expect(zbyle2.length === 1 && zbyle2[0].id === oauthKey.id, `after the tidy-up the original connection is the only one again (${zbyle2.length})`);

    console.log('== an agent from the web is a personal assistant: the narrower set of tools (23 Dec 2026) ==');
    // owner's decisions: an agent that signs in from the web (an https callback — ChatGPT, Grok, Muse…) gets tasks,
    // projects, the calendar and people; no pages, rules, calendar management, images. A tool on the person's
    // computer (loopback callback) and a hand-made key keep everything. The address /mcp is the same.
    global.__hooks = path.resolve(__dirname, '../server/pb_hooks');
    const { PERSONAL_TOOLS } = require('../server/pb_hooks/mcp-tools.js');
    const WEB_CB = 'https://agent.example.com/connector/oauth/abc';
    const cidWeb = (await api('POST', '/oauth/register', { body: { redirect_uris: [WEB_CB], client_name: 'Web agent' } })).json.client_id;
    const ciWeb = await api('GET', `/oauth/client-info?client_id=${cidWeb}&redirect_uri=${encodeURIComponent(WEB_CB)}`);
    const ciLoop = await api('GET', `/oauth/client-info?client_id=${CID}&redirect_uri=${encodeURIComponent(CB)}`);
    expect(ciWeb.json.profile === 'personal' && ciLoop.json.profile === '', `client-info tells the consent page which kind it is (${ciWeb.json.profile} / "${ciLoop.json.profile}")`);
    const web = await connect(cidWeb, U, 'read_write', WEB_CB);
    const local = await pripoj(); // a tool on the person's computer
    const handKey = (await api('POST', '/api/kb/api-keys', { token: U, body: { label: 'script P', scope: 'read_write' } })).json;
    const rowsP = (await api('GET', '/api/kb/api-keys', { token: U })).json.keys;
    expect(web.status === 200 && rowsP.find((k) => k.label === 'OAuth: Web agent').profile === 'personal'
      && rowsP.filter((k) => k.label !== 'OAuth: Web agent').every((k) => !k.profile),
      'the list of connections marks the web agent as personal, the local tool and the hand-made key not');
    const rpc = async (key, method, params) => (await (await fetch(`${BASE}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params || {} }) })).json()).result;
    const listWeb = (await rpc(web.access_token, 'tools/list')).tools;
    const listLocal = (await rpc(local.access_token, 'tools/list')).tools;
    const listHand = (await rpc(handKey.token, 'tools/list')).tools;
    expect(listLocal.length === 39 && listHand.length === 39 && listWeb.length === PERSONAL_TOOLS.length && listWeb.every((t) => PERSONAL_TOOLS.includes(t.name)),
      `tools/list: the web agent sees the personal set, the others everything (${listWeb.length} / ${listLocal.length} / ${listHand.length})`);
    expect(!listWeb.some((t) => /page|rule|image|create_calendar|delete_calendar|org_structure/.test(t.name))
      && ['create_map', 'update_map', 'delete_node', 'delete_event', 'list_calendars'].every((n) => listWeb.some((t) => t.name === n)),
      'no pages, rules, images, calendar management or org structure; projects can be created and renamed, tasks and events deleted');
    expect(listWeb.find((t) => t.name === 'delete_node').title === 'Smazat úkol' && listWeb.every((t) => t.annotations.title === t.title),
      'titles come in the language of the account („Smazat úkol“)');
    const initP = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } };
    const instrWeb = (await rpc(web.access_token, 'initialize', initP)).instructions;
    const instrLocal = (await rpc(local.access_token, 'initialize', initP)).instructions;
    expect(/personal-assistant connection/.test(instrWeb) && !/personal-assistant/.test(instrLocal) && instrWeb.indexOf(instrLocal) === 0,
      'initialize tells the model what a personal connection is for (added after the common instructions)');
    // EVERY tool of the personal set gets through to the v1 API with this token — PERSONAL_TOOLS (mcp-tools.js)
    // and PERSONAL_ROUTES (helpers.js) are two lists and must stay in step
    const refusedP = (r) => /osobního asistenta|personal assistant/.test(JSON.stringify(r.result || r.error || ''));
    const txtP = (r) => (((r.result || {}).content) || []).map((c) => c.text || '').join('\n');
    const nodeIdP = (text, title) => ((text.match(new RegExp(`\\] ${title} \\(id: ([^,)]+)`)) || [])[1] || '');
    const day = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
    const done = {};
    const callP = async (name, args) => { const r = await mcpCall(web.access_token, name, args); done[name] = !refusedP(r) && !r.error && !(r.result || {}).isError; if (!done[name]) console.log(`    ${name}: ${JSON.stringify(r.result || r.error).slice(0, 200)}`); return r; };
    const cmP = await callP('create_map', { title: 'Dovolená', outline: [{ title: 'Koupit letenky' }, { title: 'Zabalit' }] });
    const mapP = (txtP(cmP).match(/id: ([a-z0-9]{15})/) || [])[1];
    await callP('update_map', { map_id: mapP, title: 'Dovolená v Itálii' });
    await callP('list_maps', {});
    await callP('add_nodes', { map_id: mapP, items: [{ title: 'Objednat hotel' }] });
    const gmP = await callP('get_map', { map_id: mapP });
    const letenky = nodeIdP(txtP(gmP), 'Koupit letenky'), zabalit = nodeIdP(txtP(gmP), 'Zabalit');
    await callP('update_node', { map_id: mapP, node_id: letenky, deadline: day(3) });
    await callP('create_reminder', { map_id: mapP, node_id: letenky, time: '09:00' });
    await callP('delete_node', { map_id: mapP, node_id: zabalit, title: 'Zabalit' });
    await callP('list_people', {});
    await callP('get_portfolio', {});
    await callP('my_day', {});
    await callP('search', { query: 'letenky' });
    await callP('who_is_away', {});
    await callP('list_calendars', {});
    await callP('create_event', { title: 'Zubař', day: day(1), time: '08:30' });
    await callP('create_events', { items: [{ title: 'Trénink', day: day(2), time: '18:00' }] });
    const leP = await callP('list_events', { from: day(0), to: day(5) });
    const zubar = (txtP(leP).match(/Zubař \(id: (\w+)/) || [])[1];
    await callP('update_event', { event_id: zubar, place: 'Poliklinika' });
    await callP('delete_event', { event_id: zubar, title: 'Zubař' });
    const missing = PERSONAL_TOOLS.filter((n) => !done[n]);
    expect(missing.length === 0 && !!mapP && !!letenky && !!zubar, `every tool of the personal set works with the web agent's token (${PERSONAL_TOOLS.length - missing.length}/${PERSONAL_TOOLS.length}${missing.length ? ', failed: ' + missing.join(', ') : ''})`);
    // …and nothing else does: the tool answers with a sentence the assistant can pass on, in the account's language
    const closed = {};
    for (const [name, args] of [['list_pages', {}], ['create_page', { title: 'Stránka', html: '<p>x</p>' }], ['list_rules', { map_id: mapP }],
      ['create_calendar', { name: 'Tajný' }], ['get_org_structure', {}], ['list_rule_templates', {}], ['generate_image', { prompt: 'kočka' }]]) {
      const r = await mcpCall(web.access_token, name, args);
      closed[name] = (r.result || {}).isError === true && /Toto připojení je pro osobního asistenta/.test(txtP(r));
      if (!closed[name]) console.log(`    ${name}: ${JSON.stringify(r.result || r.error).slice(0, 200)}`);
    }
    expect(Object.values(closed).every(Boolean), `a tool outside the set is refused with a sentence for the person (${Object.keys(closed).filter((n) => closed[n]).length}/7)`);

    // what the agent did, for the person who connected it: the connection keeps its last 20 tool calls
    // (when, which tool, whether it failed) and GET /api-keys hands them to the owner, newest first
    {
      const { TITLES_CS, TOOL_META } = require('../server/pb_hooks/mcp-tools.js');
      const allKeys = async () => (await api('GET', '/api/kb/api-keys', { token: U })).json.keys;
      const webKey = async () => (await allKeys()).find((k) => k.client === 'Web agent');
      const rec = (await webKey()).recent;
      expect(Array.isArray(rec) && rec.length === 20, `the web agent made ${Object.keys(done).length} calls and 7 refused ones: the record keeps the last 20 (${(rec || []).length})`);
      const first7 = rec.slice(0, 7);
      expect(first7.map((x) => x.tool).join(' ') === 'generate_image list_rule_templates get_org_structure create_calendar list_rules create_page list_pages' && first7.every((x) => x.failed === true),
        `newest first, and a refused tool is recorded as failed (${first7.map((x) => x.tool + (x.failed ? ' failed' : '')).join(', ')})`);
      const by = (n) => rec.find((x) => x.tool === n) || {};
      expect(by('delete_event').kind === 'delete' && by('update_event').kind === 'write' && by('list_events').kind === 'read' && by('generate_image').kind === 'write'
        && [by('delete_event'), by('update_event'), by('list_events')].every((x) => x.failed === false),
        `each line says what kind of action it was: read / write / delete (${['delete_event', 'update_event', 'list_events'].map((n) => by(n).kind).join(' ')})`);
      expect(rec.every((x) => x.title === TITLES_CS[x.tool]) && by('delete_event').title === 'Smazat událost', `a Czech account reads the tools' Czech titles (${by('delete_event').title})`);
      const times = rec.map((x) => Date.parse(x.at));
      expect(times.every((t, i) => t > Date.now() - 10 * 60000 && t <= Date.now() + 1000 && (i === 0 || t <= times[i - 1])), 'every line carries its time, the list runs from the newest to the oldest');
      const raw = JSON.stringify(rec);
      expect(!/Zubař|Poliklinika|letenky|Zabalit|kočka|Tajný|Trénink/.test(raw) && rec.every((x) => Object.keys(x).sort().join(',') === 'at,failed,kind,title,tool'),
        'nothing from the data is recorded: no task or event names, no arguments — only time, tool, kind and failed');
      // an English account reads English titles (the same lines)
      const me = (await api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'o@x.cz', password: PW } })).json.record.id;
      await api('PATCH', `/api/collections/users/records/${me}`, { token: U, body: { language: 'en' } });
      const recEn = (await webKey()).recent;
      await api('PATCH', `/api/collections/users/records/${me}`, { token: U, body: { language: 'cs' } });
      expect(recEn.length === 20 && recEn.every((x) => x.title === TOOL_META[x.tool][0]) && recEn[0].title === 'Generate an image', `an English account reads English titles (${recEn[0].title})`);
    }
    expect(!(await mcpCall(local.access_token, 'list_pages', {})).result.isError && !(await mcpCall(handKey.token, 'get_org_structure', {})).result.isError,
      'the local tool and the hand-made key still reach pages and the org structure');
    // the token opens the v1 API directly as well — the same line there (both address prefixes)
    const v1P = (method, p, body, key) => api(method, p, { token: `Bearer ${key || web.access_token}`, body });
    const shut = [await v1P('GET', '/api/kb/v1/pages'), await v1P('POST', '/api/kb/v1/calendars', { name: 'Tajný' }), await v1P('GET', '/api/kb/v1/org-structure'),
      await v1P('GET', `/api/kb/v1/maps/${mapP}/rules`), await v1P('POST', '/api/kb/v1/images', { prompt: 'kočka' }), await v1P('GET', '/api/flowmap/v1/pages'),
      await v1P('GET', '/api/kb/v1/rule-templates')];
    expect(shut.every((r) => r.status === 403 && /osobního asistenta/.test(r.json.error || '')), `v1 directly: pages, calendars, org structure, rules and images are closed (${shut.map((r) => r.status).join(' ')})`);
    const open = [await v1P('GET', '/api/kb/v1/maps'), await v1P('GET', '/api/kb/v1/members'), await v1P('GET', '/api/flowmap/v1/maps'), await v1P('GET', '/api/kb/v1/calendars'),
      await v1P('GET', '/api/kb/v1/my-day'), await v1P('GET', '/api/kb/v1/search?q=letenky')];
    expect(open.every((r) => r.status === 200), `v1 directly: maps, people, the list of calendars, my day and search stay open (${open.map((r) => r.status).join(' ')})`);
    // what no tool of the personal set calls is closed too: the list of reminders and deleting one, deleting a
    // whole series of events, deciding about somebody's time off (security review, 25 Dec 2026)
    const unused = [await v1P('GET', '/api/kb/v1/reminders'), await v1P('GET', `/api/kb/v1/maps/${mapP}/nodes/x/reminders`), await v1P('POST', `/api/kb/v1/maps/${mapP}/nodes/x/reminders/y/delete`, {}),
      await v1P('POST', '/api/kb/v1/events/series/x/delete', {}), await v1P('POST', '/api/kb/v1/events/x/decide', { decision: 'approved' })];
    expect(unused.every((r) => r.status === 403 && /osobního asistenta/.test(r.json.error || '')),
      `v1 directly: reminders (list, delete), a series of events and a decision about time off are closed (${unused.map((r) => r.status).join(' ')})`);
    expect((await v1P('GET', '/api/kb/v1/pages', undefined, local.access_token)).status === 200, 'v1 directly with the local tool\'s token: pages are open');
    // a refresh keeps the profile (the record is re-used)
    const webR = await obnov(web.refresh_token, null, cidWeb);
    const listWebR = (await rpc(webR.json.access_token, 'tools/list')).tools;
    expect(webR.status === 200 && listWebR.length === PERSONAL_TOOLS.length && (await v1P('GET', '/api/kb/v1/pages', undefined, webR.json.access_token)).status === 403,
      `a renewed token is still personal (${listWebR.length} tools)`);
    {
      const webNow = async () => (await api('GET', '/api/kb/api-keys', { token: U })).json.keys.find((k) => k.client === 'Web agent').recent;
      const before = await webNow();
      // the v1 calls above went past the MCP server and tools/list is not an action: the newest line is still the last refused tool
      expect(before.length === 20 && before[0].tool === 'generate_image', `calls straight to the v1 API and listing the tools add no line (${before[0].tool})`);
      await mcpCall(webR.json.access_token, 'my_day', {});
      const afterR = await webNow();
      expect(afterR.length === 20 && afterR[0].tool === 'my_day' && afterR[0].failed === false && afterR[1].tool === 'generate_image',
        `the record survives a renewed sign-in and the next call lands on top (${afterR[0].tool}, then ${afterR[1].tool})`);
      // every connection and key has its own record: the local tool read the pages, the hand-made key the org structure
      const others = (await api('GET', '/api/kb/api-keys', { token: U })).json.keys.filter((k) => k.client !== 'Web agent');
      const localRec = others.find((k) => k.client && (k.recent || []).some((x) => x.tool === 'list_pages'));
      const handRec = others.find((k) => k.id === handKey.id);
      expect(!!localRec && !localRec.recent.some((x) => x.tool === 'generate_image' || x.tool === 'my_day'), 'each connection has its own record (the local tool has its list_pages and none of the web agent\'s calls)');
      expect(!!handRec && handRec.recent.length === 1 && handRec.recent[0].tool === 'get_org_structure' && handRec.recent[0].title === 'Přečíst strukturu firmy',
        `a hand-made key used through the MCP server keeps its record too (${((handRec || {}).recent || []).map((x) => x.tool).join(', ')})`);
    }
    for (const tk of [webR.json.access_token, local.access_token]) await api('POST', '/oauth/revoke', { form: true, body: { token: tk } });
    await api('POST', '/api/kb/api-keys/delete', { token: U, body: { id: handKey.id } });
    const zbyle3 = await oauthKlice();
    expect(zbyle3.length === 1 && zbyle3[0].id === oauthKey.id, `after the tidy-up the original connection is the only one again (${zbyle3.length})`);

    console.log('== expirované klíče se při dalším připojení uklidí (nález S9-06, 27. 8.) ==');
    // dřív: po 20 (re)připojeních „too many API keys", expirované nikdo nemazal
    execSync(`docker exec ${NAME} /app/pocketbase superuser upsert su@example.com superheslo123`, { stdio: 'ignore' });
    const ST2 = (await api('POST', '/api/collections/_superusers/auth-with-password', { body: { identity: 'su@example.com', password: 'superheslo123' } })).json.token;
    for (let i = 0; i < 19; i++) {
      const k = await api('POST', '/api/kb/api-keys', { token: U, body: { label: 'stary' + i, expires_at: '2099-01-01' } });
      if (k.status === 200) await api('PATCH', `/api/collections/api_keys/records/${k.json.id}`, { token: ST2, body: { expires_at: '2001-01-01T00:00:00.000Z' } });
    }
    const pred = (await api('GET', '/api/kb/api-keys', { token: U })).json.keys.length;
    expect(pred === 20, `účet má 20 klíčů, 19 expirovaných (${pred})`);
    // (from another client: the same client would REPLACE the original connection — tested above)
    const CID3 = await newClient('Claude test');
    const ap3 = await api('POST', '/api/kb/oauth/approve', { token: U, body: {
      client_id: CID3, redirect_uri: CB, code_challenge: S256(verifier), code_challenge_method: 'S256', scope: 'read_write',
    } });
    const kod3 = new URL(ap3.json.redirect).searchParams.get('code');
    const tok3 = await api('POST', '/oauth/token', { form: true, body: {
      grant_type: 'authorization_code', code: kod3, redirect_uri: CB, client_id: CID3, code_verifier: verifier,
    } });
    expect(tok3.status === 200, `21. připojení projde — expirované klíče se uklidily (${tok3.status} ${JSON.stringify(tok3.json).slice(0, 60)})`);
    const po = (await api('GET', '/api/kb/api-keys', { token: U })).json.keys;
    expect(po.length === 2 && po.every((k) => !/^stary/.test(k.label)), `zbyly jen 2 živé klíče (${po.length})`);
    // revokace v UI = konec přístupu; smazaný klíč /mcp odchytí lokálně → 401
    await api('POST', '/api/kb/api-keys/delete', { token: U, body: { id: oauthKey.id } });
    const poRevokaci = await mcpCall(TOKEN, 'list_maps');
    expect(poRevokaci.status === 401 || (poRevokaci.result && poRevokaci.result.isError),
      'po smazání klíče v UI token přestal platit (401)');
    // vymyšlený klíč správného formátu → 401 BEZ interního roundtripu (DoS brzda)
    const vymysleny = await mcpCall('kb_user_' + 'A'.repeat(40), 'list_maps');
    expect(vymysleny.status === 401, 'neexistující klíč správného formátu → 401 (odchycen lokálně)');

    console.log('== consent obrazovka v prohlížeči ==');
    browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
    const page = await browser.newPage();
    // přihlášení vložením PB tokenu (stejný mechanismus jako SDK)
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
    const record = (await api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'o@x.cz', password: PW } })).json;
    await page.evaluate((tok, rec) => {
      localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tok, record: rec }));
    }, record.token, record.record);
    const verifier2 = crypto.randomBytes(32).toString('base64url');
    await page.goto(`${BASE}/oauth/authorize?client_id=${CID}&redirect_uri=${encodeURIComponent(CB)}&state=ui1&code_challenge=${S256(verifier2)}&code_challenge_method=S256`,
      { waitUntil: 'networkidle2' });
    await sleep(800);
    const consentText = await page.evaluate(() => document.body.innerText);
    expect(/Claude test/.test(consentText), 'consent ukazuje jméno aplikace');
    expect(new URL(CB).host && consentText.includes(new URL(CB).host), 'consent ukazuje cílovou doménu (kam kód poletí)');
    // the consent page says which kind connects (23 Dec 2026): nothing for a tool on the computer,
    // "personal assistant" for an agent that signs in from the web
    expect(!(await page.$('[data-testid="oauth-personal"]')), 'consent for a local tool: no personal-assistant note');
    const webPage = await browser.newPage();
    await webPage.evaluateOnNewDocument((tok, rec) => localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tok, record: rec })), record.token, record.record);
    await webPage.goto(`${BASE}/oauth/authorize?client_id=${cidWeb}&redirect_uri=${encodeURIComponent(WEB_CB)}&state=w1&code_challenge=${S256(verifier2)}&code_challenge_method=S256`,
      { waitUntil: 'networkidle2' });
    await webPage.waitForSelector('[data-testid="oauth-approve"]', { timeout: 10000 }).catch(() => {});
    const personalNote = await webPage.$eval('[data-testid="oauth-personal"]', (el) => el.textContent).catch(() => '');
    expect(/osobní asistent|personal assistant/.test(personalNote), `consent for an agent from the web says it connects as a personal assistant (${personalNote.slice(0, 50)})`);
    await webPage.close();

    // ÚTOK: přihlášený uživatel dostane odkaz s NEregistrovanou redirect_uri
    // (open redirect / javascript:). Stránka NESMÍ nabídnout tlačítka (ani Odmítnout,
    // které dřív navigovalo na redirect_uri z URL bez ověření).
    const utok = await browser.newPage();
    await utok.evaluateOnNewDocument((tok, rec) => localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tok, record: rec })), record.token, record.record);
    await utok.goto(`${BASE}/oauth/authorize?client_id=${CID}&redirect_uri=${encodeURIComponent('https://evil.example.com/cb')}&code_challenge=${S256(verifier2)}&code_challenge_method=S256`,
      { waitUntil: 'networkidle2' });
    await sleep(1200);
    const utokMaTlacitka = await utok.evaluate(() => !!document.querySelector('[data-testid="oauth-approve"]')
      || [...document.querySelectorAll('button')].some((b) => /Odmítnout|Deny/i.test(b.textContent || '')));
    expect(!utokMaTlacitka, 'neregistrovaná redirect_uri → žádná tlačítka (deny nenaviguje na cizí adresu)');
    await utok.close();
    posledniCallback = null;
    await page.waitForSelector('[data-testid="oauth-approve"]:not([disabled])', { timeout: 10000 });
    await page.click('[data-testid="oauth-approve"]');
    for (let i = 0; i < 30 && !posledniCallback; i++) await sleep(500);
    expect(!!posledniCallback && !!posledniCallback.searchParams.get('code') && posledniCallback.searchParams.get('state') === 'ui1',
      'klik na Povolit doručil kód na callback (jako u claude.ai)');
    if (posledniCallback) {
      const tok2 = await api('POST', '/oauth/token', { form: true, body: {
        grant_type: 'authorization_code', code: posledniCallback.searchParams.get('code'),
        redirect_uri: CB, client_id: CID, code_verifier: verifier2,
      } });
      expect(tok2.status === 200 && /^kb_user_/.test(tok2.json.access_token), 'kód z prohlížeče jde vyměnit za token');

      console.log('== connected apps: their own section in My account, apart from the API keys (23 Dec 2026) ==');
      // two actions of the newest connection for its "Recent actions": a read that works and a change that fails
      await mcpCall(tok2.json.access_token, 'my_day', {});
      await mcpCall(tok2.json.access_token, 'create_event', { title: 'Schůzka', day: 'někdy' });
      const hand = await api('POST', '/api/kb/api-keys', { token: U, body: { label: 'ruční klíč' } });
      const listed = (await api('GET', '/api/kb/api-keys', { token: U })).json.keys;
      const conns = listed.filter((k) => k.client);
      expect(conns.length >= 1 && conns.every((k) => k.label === 'OAuth: ' + k.client),
        `GET /api-keys names the app of every connection made by sign-in (${conns.map((k) => k.client).join(', ')})`);
      expect(hand.status === 200 && listed.find((k) => k.id === hand.json.id).client === '', 'a hand-made key carries no app name');
      const reserved = await api('POST', '/api/kb/api-keys', { token: U, body: { label: 'OAuth: Fake' } });
      expect(reserved.status === 400 && /OAuth/.test(reserved.json.error || ''), `a hand-made key cannot take the name of a connection (${reserved.status} ${String(reserved.json.error).slice(0, 60)})`);

      const acc = await browser.newPage();
      await acc.setViewport({ width: 1280, height: 900 });
      await acc.evaluateOnNewDocument((tok, rec) => localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tok, record: rec })), record.token, record.record);
      await acc.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
      const openMenuItem = async (re) => {
        await acc.waitForSelector('[data-user-menu]', { timeout: 10000 });
        await acc.click('[data-user-menu]');
        await acc.waitForSelector('[role="menuitem"]');
        return acc.evaluate((src) => {
          const it = [...document.querySelectorAll('[role="menuitem"]')].find((e) => new RegExp(src).test(e.textContent));
          if (it) it.click();
          return !!it;
        }, re.source);
      };
      expect(await openMenuItem(/Můj účet|My account/), 'the menu has My account');
      await acc.waitForSelector('[data-testid="account-apps-toggle"]', { timeout: 8000 });
      await acc.waitForSelector('[data-testid="account-apps-count"]', { timeout: 8000 }).catch(() => {});
      const count = await acc.$eval('[data-testid="account-apps-count"]', (e) => e.textContent).catch(() => '');
      expect(count === String(conns.length), `My account: the heading "Connected apps" shows how many there are (${count} / ${conns.length})`);
      expect(!(await acc.$('[data-testid="connected-app"]')), 'the section is folded until it is clicked');
      await acc.click('[data-testid="account-apps-toggle"]');
      await acc.waitForSelector('[data-testid="connected-app"]', { timeout: 8000 });
      const names = await acc.$$eval('[data-testid="connected-app-name"]', (els) => els.map((e) => e.textContent));
      const sectionText = await acc.$eval('[data-testid="account-apps"]', (e) => e.innerText);
      expect(names.join('|') === conns.map((k) => k.client).join('|'), `the rows are the apps, by their plain name (${names.join(', ')})`);
      expect(!/OAuth:/.test(sectionText) && !/ruční klíč/.test(sectionText), 'no "OAuth:" prefix and no hand-made key in the section');
      expect(/připojeno \d{4}-\d{2}-\d{2}|connected \d{4}-\d{2}-\d{2}/.test(sectionText), 'a row says when the app was connected');
      expect(!(await acc.$('[data-testid="account-apps"] [data-testid="api-key-rotate"]')), 'a connection has no "rotate" — only Disconnect');
      // both dates present (connected + last used) in the narrow dialog: the line may break between
      // them, never inside a date (seen live: "2026-12-" / "23")
      // measured in a row squeezed to 110 px, where a date without the guard does break
      const dates = await acc.$eval('[data-testid="connected-app-dates"]', (el) => {
        el.style.width = '110px';
        const out = [...el.querySelectorAll('span')].map((e) => Math.round(e.getBoundingClientRect().height));
        el.style.width = '';
        return out;
      });
      expect(dates.length === 2 && dates.every((h) => h > 0 && h < 24), `each date of a row stays on one line even in a squeezed row (heights ${dates.join(', ')} px)`);
      // "Recent actions" of the first row: folded until asked for, then the lines the server keeps
      expect(!(await acc.$('[data-testid="connected-app-recent"]')) && (await acc.$$('[data-testid="connected-app-recent-toggle"]')).length === conns.length, 'every row offers "Recent actions", folded at first');
      await acc.click('[data-testid="connected-app-recent-toggle"]');
      await acc.waitForSelector('[data-testid="connected-app-recent"]', { timeout: 5000 });
      const lines = await acc.$$eval('[data-testid="connected-app-recent-line"]', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
      expect(conns[0].recent.length >= 2 && lines.length === conns[0].recent.length, `the row lists what the server recorded (${lines.length} / ${conns[0].recent.length})`);
      expect(/^\d{1,2}\. ?\d{1,2}\.,? \d{1,2}:\d{2} Vytvořit událost změna nepovedlo se$/.test(lines[0] || ''), `the newest line: time, the tool's Czech title, "change" and "failed" (${lines[0]})`);
      expect(/^\d{1,2}\. ?\d{1,2}\.,? \d{1,2}:\d{2} Přečíst můj den$/.test(lines[1] || ''), `a read that worked carries no mark (${lines[1]})`);
      const recentText = await acc.$eval('[data-testid="connected-app-recent"]', (e) => e.innerText);
      expect(/Posledních 20 akcí: kdy a co\. Obsah úkolů se sem nezapisuje\./.test(recentText) && !/Schůzka|někdy/.test(recentText), 'the note says what is kept and that the content is not; the event\'s name is nowhere');
      await acc.click('[data-testid="connected-app-recent-toggle"]');
      await sleep(300);
      expect(!(await acc.$('[data-testid="connected-app-recent"]')), 'a second click folds it again');
      // the newest connection is the one the browser has just made (tok2): disconnect it
      await acc.click('[data-testid="connected-app-disconnect"]');
      await acc.waitForSelector('[data-testid="potvrzeni-dialog"][data-state="open"]', { timeout: 8000 });
      const ask = await acc.$eval('[data-testid="potvrzeni-dialog"]', (e) => e.innerText);
      expect(ask.includes(conns[0].client) && /hned skončí|ends at once/.test(ask), `the question names the app and says what ends (${ask.replace(/\s+/g, ' ').slice(0, 90)})`);
      await acc.click('[data-testid="potvrzeni-ano"]');
      await acc.waitForFunction((n) => document.querySelectorAll('[data-testid="connected-app"]').length === n
        || (n === 0 && !!document.querySelector('[data-testid="connected-apps-empty"]')), { timeout: 8000 }, conns.length - 1).catch(() => {});
      const after = (await api('GET', '/api/kb/api-keys', { token: U })).json.keys;
      expect(after.filter((k) => k.client).length === conns.length - 1 && !after.some((k) => k.id === conns[0].id) && after.some((k) => k.id === hand.json.id),
        'Disconnect removed that one connection and nothing else');
      const dead = await mcpCall(tok2.json.access_token, 'list_maps');
      expect(dead.status === 401 || !!(dead.result && dead.result.isError), `the disconnected app's access ended at once (${dead.status})`);
      await acc.keyboard.press('Escape'); await sleep(400);

      expect(await openMenuItem(/API klíče|API keys/), 'the menu has API keys');
      await acc.waitForSelector('[data-testid="api-keys-connect"]', { timeout: 8000 });
      await acc.waitForFunction(() => /ruční klíč/.test(document.body.innerText), { timeout: 8000 }).catch(() => {});
      const keysText = await acc.evaluate(() => document.querySelector('[role="dialog"]').innerText);
      expect(/ruční klíč/.test(keysText) && !/OAuth:/.test(keysText), 'the API keys window lists the hand-made keys only');
      const note = !!(await acc.$('[data-testid="api-keys-apps-elsewhere"]'));
      expect(note === after.some((k) => k.client), `…and points to My account when some app is connected (${note})`);
      await acc.close();
    }
  } catch (e) {
    fail++; console.log('  ❌ výjimka:', e.message.slice(0, 250));
  } finally {
    if (browser) await browser.close();
    catcher.close();
    execSync(`docker rm -f ${NAME} 2>/dev/null; true`);
    console.log(`\nVÝSLEDEK: ${pass} OK, ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
  }
})();
