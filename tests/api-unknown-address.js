// API e2e: an unknown address under the API answers 404 in JSON, not "200 OK" with the app's home page.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/api-unknown-address.js
const H = require('./_harness');
const { expect } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'api-unknown', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register('me@unknown.cz', { name: 'Me' });
  const A = await inst.login('me@unknown.cz');
  const key = (await inst.api('POST', '/api/kb/api-keys', { token: A, body: { label: 'agent', scope: 'read_write' } })).json.token;
  const raw = async (method, p, headers = {}) => { const r = await fetch(inst.base + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, ...(method === 'GET' ? {} : { body: '{}' }) }); return { status: r.status, type: r.headers.get('content-type') || '', text: await r.text() }; };

  for (const [method, p] of [['GET', '/api/kb/v1/mapz'], ['POST', '/api/kb/v1/maps/x/nodez'], ['GET', '/api/kb/nonsense'], ['DELETE', '/api/kb/v1/nothing/here'], ['GET', '/api/flowmap/v1/mapz']]) {
    const r = await raw(method, p, { Authorization: `Bearer ${key}` });
    expect(r.status === 404 && /json/.test(r.type) && !/<html/i.test(r.text), `${method} ${p} → 404 JSON (${r.status} ${r.type})`);
  }
  console.log('== the known addresses and the app itself are untouched ==');
  let r = await raw('GET', '/api/kb/v1/maps', { Authorization: `Bearer ${key}` });
  expect(r.status === 200 && /json/.test(r.type), `GET /api/kb/v1/maps → 200 (${r.status})`);
  r = await raw('GET', '/api/kb/config');
  expect(r.status === 200 && /json/.test(r.type), `GET /api/kb/config → 200 (${r.status})`);
  r = await raw('GET', '/api/kb/v1/maps');
  expect(r.status === 401 || r.status === 403, `a known address without a key still refuses (${r.status})`);
  r = await raw('GET', '/tasks');
  expect(r.status === 200 && /<html/i.test(r.text), `a page of the app still loads (${r.status})`);
  r = await raw('GET', '/api/health');
  expect(r.status === 200, `the server's own health address answers (${r.status})`);
}, { nazev: 'API-UNKNOWN-ADDRESS' });
