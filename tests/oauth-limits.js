// Connecting an agent by sign-in: what the security review of 25 Dec 2026 found on the way in.
//  1) The public routes /oauth/register, /oauth/token and /oauth/revoke (and the approval in the app) read their
//     whole body into memory and had no limit of their own, so the server's default of 32 MB applied: ONE request
//     of 30 MB from anybody took down an instance with 512 MB of memory. They take a few hundred bytes — 64 kB now.
//  2) /mcp checked the size by the Content-Length header only; a body sent in chunks has none and went through.
//  3) Approving a connection tidies up expired codes. The date was compared in the wrong format, so the still valid
//     code of ANOTHER person was deleted: two people connecting their assistants at the same time, and the first one
//     got "Unknown or already used code".
// Run: KB_TEST_IMAGE=<image> node product/tests/oauth-limits.js
const crypto = require('crypto');
const http = require('http');
const H = require('./_harness');
const { expect } = H;

const S256 = (v) => crypto.createHash('sha256').update(v).digest('base64url');
const WEB_CB = 'https://chatgpt.com/connector/oauth/oauth-limits';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'oauth-limits', env: { KB_UVODNI_MAPA: 0 } });
  const person = async (email, name) => {
    await inst.register(email, { name, full_name: name });
    const a = await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: email, password: H.PW } });
    return { email, token: a.json.token };
  };
  const anna = await person('anna@e2e.cz', 'Anna');
  const boris = await person('boris@e2e.cz', 'Boris');
  const CID = (await inst.api('POST', '/oauth/register', { body: { redirect_uris: [WEB_CB], client_name: 'ChatGPT' } })).json.client_id;
  const approve = (who, verifier) => inst.api('POST', '/api/kb/oauth/approve', { token: who.token, body: {
    client_id: CID, redirect_uri: WEB_CB, state: 's', code_challenge: S256(verifier), code_challenge_method: 'S256', scope: 'read',
  } });
  const swap = (code, verifier) => inst.api('POST', '/oauth/token', { form: true, body: { grant_type: 'authorization_code', code, redirect_uri: WEB_CB, client_id: CID, code_verifier: verifier } });
  const codeOf = (ap) => new URL(ap.json.redirect).searchParams.get('code');
  const healthy = async () => (await inst.api('GET', '/api/health')).status === 200;

  console.log('== two people connect their assistants at the same time ==');
  const vA = crypto.randomBytes(32).toString('base64url'), vB = crypto.randomBytes(32).toString('base64url');
  const apA = await approve(anna, vA);
  const apB = await approve(boris, vB); // tidies up "expired" codes — Anna's is seconds old
  const tkA = await swap(codeOf(apA), vA);
  const tkB = await swap(codeOf(apB), vB);
  expect(apA.status === 200 && apB.status === 200 && tkA.status === 200 && /^kb_user_/.test((tkA.json || {}).access_token || ''),
    `Anna's code still works after Boris approved his connection (${tkA.status} ${String((tkA.json || {}).error_description || '').slice(0, 50)})`);
  expect(tkB.status === 200 && (await inst.api('GET', '/api/kb/v1/maps', { bearer: tkA.json && tkA.json.access_token })).status === 200,
    `and both connections read (${tkB.status})`);
  // an expired code is still refused: the tidy-up is not what refuses it
  const vC = crypto.randomBytes(32).toString('base64url');
  const apC = await approve(anna, vC);
  const SU = await inst.superuser();
  const codes = (await inst.api('GET', '/api/collections/oauth_codes/records?perPage=50', { token: SU })).json.items || [];
  const fresh = codes[codes.length - 1] || {};
  const past = await inst.api('PATCH', `/api/collections/oauth_codes/records/${(codes[0] || {}).id}`, { token: SU, body: { expires_at: '2020-01-01 00:00:00.000Z' } });
  const tkC = await swap(codeOf(apC), vC);
  expect(codes.length === 1 && past.status === 200 && tkC.status === 400, `a code past its five minutes is refused (${codes.length} code waiting, ${tkC.status})`);
  // …and the next approval really removes what has expired
  const apD = await approve(boris, crypto.randomBytes(32).toString('base64url'));
  const left = (await inst.api('GET', '/api/collections/oauth_codes/records?perPage=50', { token: SU })).json.items || [];
  expect(apD.status === 200 && left.length === 1 && left[0].id !== fresh.id, `the tidy-up removes expired codes and keeps the new one (${left.length} left)`);

  console.log('== a body far larger than these routes ever take ==');
  const PAD = 'a'.repeat(200 * 1024);
  const rev = await inst.api('POST', '/oauth/revoke', { body: { token: 'x', pad: PAD } });
  const tok = await inst.api('POST', '/oauth/token', { form: true, body: { grant_type: 'authorization_code', code: 'x', pad: PAD } });
  const reg = await inst.api('POST', '/oauth/register', { body: { redirect_uris: [WEB_CB], client_name: 'Big', pad: PAD } });
  const app = await inst.api('POST', '/api/kb/oauth/approve', { token: anna.token, body: { client_id: CID, redirect_uri: WEB_CB, pad: PAD } });
  expect(rev.status === 413 && tok.status === 413 && reg.status === 413 && app.status === 413,
    `200 kB to /oauth/revoke, /oauth/token, /oauth/register and the approval → 413, not read (${rev.status} ${tok.status} ${reg.status} ${app.status})`);
  // what they are for still goes through: a registration with as many redirect addresses as it takes, a revoke by form
  const uris = []; for (let i = 0; i < 10; i++) uris.push(`https://chatgpt.com/connector/oauth/${'x'.repeat(200)}${i}`);
  const regOk = await inst.api('POST', '/oauth/register', { body: { redirect_uris: uris, client_name: 'Many addresses' } });
  expect(regOk.status === 201 && !!(regOk.json || {}).client_id, `a registration with 10 long redirect addresses (the most it takes) still goes through (${regOk.status})`);
  const revOk = await inst.api('POST', '/oauth/revoke', { form: true, body: { token: tkB.json.access_token, client_id: CID } });
  expect(revOk.status === 200 && (await inst.api('GET', '/api/kb/v1/maps', { bearer: tkB.json.access_token })).status === 401, `and a revoke of the usual size ends the connection (${revOk.status})`);

  console.log('== /mcp: the limit counts what arrives, not what the header says ==');
  const vK = crypto.randomBytes(32).toString('base64url');
  const key = ((await swap(codeOf(await approve(anna, vK)), vK)).json || {}).access_token;
  const rpc = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { pad: 'a'.repeat(3 * 1024 * 1024) } });
  const chunked = () => new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: inst.port, path: '/mcp', method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'Transfer-Encoding': 'chunked' } }, (res) => {
      let body = ''; res.on('data', (d) => { body += d; }); res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', (err) => resolve({ status: 0, body: String(err.message) })); // the server may close the door before the end
    for (let i = 0; i < rpc.length; i += 64 * 1024) req.write(rpc.slice(i, i + 64 * 1024));
    req.end();
  });
  const withLength = await inst.api('POST', '/mcp', { bearer: key, body: JSON.parse(rpc) });
  const inChunks = await chunked();
  expect(withLength.status === 413, `3 MB with Content-Length → 413 (${withLength.status})`);
  // cut off at the limit, the body is no JSON any more: a JSON-RPC parse error (or a closed door), never the list of tools
  expect(!/"tools"/.test(inChunks.body) && (inChunks.status === 413 || inChunks.status === 0 || /-32700/.test(inChunks.body)),
    `the same 3 MB in chunks is not read to the end and not answered (${inChunks.status} ${inChunks.body.slice(0, 80)})`);
  const small = await inst.api('POST', '/mcp', { bearer: key, body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} } });
  expect(small.status === 200 && ((small.json.result || {}).tools || []).length > 10 && await healthy(), `an ordinary request still gets its answer and the instance is up (${small.status})`);
}, { nazev: 'OAUTH-LIMITS' });
