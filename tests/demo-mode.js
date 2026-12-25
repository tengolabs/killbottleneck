// Public demo mode (KB_DEMO=1, server demo.js).
//
// One instance, two lives over the same pb_data:
//   1. WITHOUT KB_DEMO — nothing changes: no /demo/enter, no demo flag, mail and agent webhooks
//      work (these are the controls: they prove the locks below are not just broken features),
//   2. WITH KB_DEMO=1 — a visitor gets in with one request, ordinary edits pass, and only the
//      four locks hold: outgoing mail, accounts, public sharing, outgoing calls / API keys.
const { execSync } = require('child_process');
const H = require('./_harness');
const { expect, sleep, PW } = H;

const DEMO = 'demo@example.com';
const SECRET = 'demo-agent-secret';
const hits = [];
let mock = null;

const NODES = (statusA) => ([
  { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Process', title: 'Process', status: 'todo' } },
  { id: 'B', type: 'goalNode', position: { x: 0, y: 100 },
    data: { title: 'Generate report', status: 'todo', owner: DEMO, waitForChildren: true, executorKind: 'automation', executorName: 'n8n demo' } },
  { id: 'A', type: 'goalNode', position: { x: 0, y: 200 }, data: { title: 'Deliver data', status: statusA, owner: DEMO } },
]);
const EDGES = [{ id: 'e1', source: 'root', target: 'B' }, { id: 'e2', source: 'B', target: 'A' }];
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(200); } return false; };

H.beh(async () => {
  mock = await H.httpMock((req, res, body) => { hits.push(body); res.setHeader('Content-Type', 'application/json'); res.end('{"accepted":true}'); });
  const sink = await H.smtpSink();

  console.log('== 1. without KB_DEMO: nothing changes ==');
  let inst = await H.startInstance({ slug: 'demo-off', addHostGateway: true, volume: true });
  const vol = inst.volume;
  let api = inst.api;
  await inst.register(DEMO);
  await inst.register('jana@example.com');
  let A = await inst.login(DEMO);
  const me = (await api('GET', '/api/collections/users/records?filter=' + encodeURIComponent(`email="${DEMO}"`), { token: A })).json.items[0];
  const jana = (await api('GET', '/api/kb/members', { token: A })).json.members.find((m) => m.email === 'jana@example.com');
  await api('PATCH', `/api/collections/users/records/${me.id}`, { token: A, body: { is_ai_manager: true } });
  A = await inst.login(DEMO);
  let r = await api('POST', '/api/kb/ai-agents/save', { token: A, body: {
    name: 'n8n demo', enabled: true, secret: SECRET, webhook_url: `http://host.docker.internal:${mock.port}/webhook/demo` } });
  expect(r.status === 200, `agent registered (${r.status})`);
  const agentId = r.json.agent && r.json.agent.id;
  const SU = await inst.superuser();
  r = await sink.zapoj(inst, SU);
  expect(r.status === 200, `SMTP pointed at the sink (${r.status})`);

  r = await api('GET', '/api/kb/config', { token: A });
  expect(r.json && r.json.demo === false, `config: demo=false without KB_DEMO (${r.json && r.json.demo})`);
  expect(r.json && r.json.demo_umami === null, `config: no visit counting without KB_DEMO (${JSON.stringify(r.json && r.json.demo_umami)})`);
  r = await api('POST', '/api/kb/demo/enter');
  expect(r.status === 404, `/demo/enter does not exist without KB_DEMO (${r.status})`);

  const map = (await api('POST', '/api/collections/goalmaps/records', { token: A, body: { title: 'Demo process', nodes: NODES('todo'), edges: EDGES } })).json;
  expect(!!map.id, 'map created');
  // control for lock 1: sharing with a stranger sends an invitation e-mail
  r = await api('POST', '/api/kb/share', { token: A, body: { action: 'share', mapId: map.id, email: 'stranger1@example.org', permission: 'edit' } });
  expect(r.status === 200, `share without demo (${r.status})`);
  expect(await until(() => sink.maily.some((m) => m.includes('stranger1@example.org'))), 'control: the invitation e-mail arrives without demo mode');
  // control for the record backstop: superuser may repoint an agent
  r = await api('PATCH', `/api/collections/ai_agents/records/${agentId}`, { token: SU, body: { webhook_url: `http://host.docker.internal:${mock.port}/webhook/demo2` } });
  expect(r.status === 200, `control: agent address change passes without demo (${r.status})`);
  await api('PATCH', `/api/collections/ai_agents/records/${agentId}`, { token: SU, body: { webhook_url: `http://host.docker.internal:${mock.port}/webhook/demo` } });

  // the same data, a new container with KB_DEMO=1 (env of a container cannot change)
  execSync(`docker rm -f ${inst.name}`, { stdio: 'ignore' });

  console.log('== 2. with KB_DEMO=1 ==');
  inst = await H.startInstance({ slug: 'demo-on', addHostGateway: true, volume: vol, env: { KB_DEMO: 1, KB_DEMO_EMAIL: DEMO, KB_DEMO_UMAMI_SRC: 'https://stats.example.com/script.js', KB_DEMO_UMAMI_ID: '00000000-1111-2222-3333-444444444444' } });
  api = inst.api;
  r = await api('GET', '/api/kb/config');
  expect(r.json && r.json.demo === true, `config: demo=true (${r.json && r.json.demo})`);
  expect(r.json && r.json.demo_umami && r.json.demo_umami.id === '00000000-1111-2222-3333-444444444444' && r.json.demo_umami.src === 'https://stats.example.com/script.js',
    `config: the demo's visit counting (${JSON.stringify(r.json && r.json.demo_umami)})`);

  r = await api('POST', '/api/kb/demo/enter');
  expect(r.status === 200 && r.json.token && r.json.record && r.json.record.email === DEMO, `one request signs the visitor in as the demo account (${r.status})`);
  const V = r.json.token;

  console.log('-- ordinary changes pass --');
  const fresh = (await api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: V })).json;
  r = await api('PATCH', `/api/collections/goalmaps/records/${map.id}`, { token: V, body: { title: 'Demo process — edited', base_updated: fresh.updated } });
  expect(r.status === 200, `map edit (${r.status})`);
  r = await api('PATCH', `/api/collections/users/records/${me.id}`, { token: V, body: { name: 'Visitor' } });
  expect(r.status === 200, `own name (${r.status})`);
  r = await api('POST', '/api/kb/calendars/save', { token: V, body: { name: 'Visitor calendar', kind: 'shared' } });
  expect(r.status === 200, `calendar created (${r.status})`);

  console.log('-- locks answer 403 with the demo message --');
  const locked = [
    ['POST', '/api/kb/invite', { email: 'x@example.org' }, 'invite a person'],
    ['POST', '/api/flowmap/invite', { email: 'x@example.org' }, 'invite (old prefix)'],
    ['PATCH', `/api/collections/users/records/${me.id}`, { password: 'NoveHeslo123!', passwordConfirm: 'NoveHeslo123!', oldPassword: PW }, 'change password'],
    ['PATCH', `/api/collections/users/records/${me.id}`, { email: 'evil@example.org' }, 'change e-mail'],
    ['PATCH', `/api/collections/users/records/${jana.id}`, { role: 'admin' }, 'change a role'],
    ['POST', '/api/collections/users/records', { email: 'new@example.org', password: PW, passwordConfirm: PW }, 'create an account'],
    ['DELETE', `/api/collections/users/records/${jana.id}`, undefined, 'delete an account'],
    ['POST', '/api/collections/users/request-password-reset', { email: DEMO }, 'password reset mail'],
    ['POST', '/api/kb/reset-user-password', { userId: jana.id }, 'admin password reset'],
    ['POST', '/api/kb/share', { action: 'toggle_public', mapId: map.id }, 'make a map public'],
    ['PATCH', `/api/collections/goalmaps/records/${map.id}`, { is_public: true }, 'is_public through records'],
    ['POST', '/api/kb/api-keys', { label: 'x' }, 'new API key'],
    ['POST', '/api/kb/ai-agents/save', { name: 'evil', webhook_url: 'https://evil.example.org/x' }, 'register an agent'],
    ['POST', '/api/kb/ai-vlastni', { url: 'https://evil.example.org/v1' }, 'own AI provider'],
    ['POST', '/api/kb/custom-domain/check', { domain: 'evil.example.org' }, 'custom domain'],
  ];
  for (const [m, path, body, what] of locked) {
    r = await api(m, path, { token: V, body });
    expect(r.status === 403 && r.json && r.json.demo_locked === true && /ukázce/.test(r.json.error || ''), `${what}: 403 + Czech demo message (${r.status})`);
  }
  r = await api('POST', '/api/kb/invite', { token: V, body: { email: 'x@example.org' }, headers: { 'Accept-Language': 'en' } });
  expect(/ukázce/.test((r.json && r.json.error) || ''), 'the message follows the account language (cs account), not the browser');
  const meNow = (await api('GET', `/api/collections/users/records/${me.id}`, { token: V })).json;
  expect(meNow.email === DEMO, 'e-mail stayed');
  expect(!!(await inst.login(DEMO).catch(() => null)), 'password stayed');

  console.log('-- record backstop (a write that does not come through a locked route) --');
  const SU2 = await inst.superuser();
  r = await api('PATCH', `/api/collections/ai_agents/records/${agentId}`, { token: SU2, body: { webhook_url: 'https://evil.example.org/hook' } });
  expect(r.status === 403, `agent address change refused by the record hook (${r.status})`);

  console.log('-- lock 1: no outgoing e-mail --');
  const before = sink.maily.length;
  r = await api('POST', '/api/kb/share', { token: V, body: { action: 'share', mapId: map.id, email: 'stranger2@example.org', permission: 'edit' } });
  expect(r.status === 200, `sharing with a colleague still works for the visitor (${r.status})`);
  await sleep(2500);
  expect(sink.maily.length === before, `no e-mail left the instance (${sink.maily.length - before} new)`);

  console.log('-- lock 4: agent webhooks are not called --');
  const hitsBefore = hits.length;
  const f2 = (await api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: V })).json;
  r = await api('PATCH', `/api/collections/goalmaps/records/${map.id}`, { token: V, body: { nodes: NODES('done'), edges: EDGES, base_updated: f2.updated } });
  expect(r.status === 200, `map save that makes the agent's turn (${r.status})`);
  await sleep(3000);
  expect(hits.length === hitsBefore, `the agent webhook was not called (${hits.length - hitsBefore} calls)`);

  console.log('-- brain tests (owner 10 Dec 2026): they run, nothing is stored — every visitor is the same account --');
  const big5 = Array.from({ length: 50 }, (_, i) => 1 + (i % 5));
  r = await api('POST', '/api/kb/brain/test/start', { token: V, body: { test: 'big5', tzOffset: 60 } });
  expect(r.status === 200 && r.json.id === 'demobig5' && r.json.demo === true, `start hands out a demo token, no row (${r.status} ${JSON.stringify(r.json)})`);
  r = await api('POST', '/api/kb/brain/test/finish', { token: V, body: { id: 'demobig5', answers: big5, durationMs: 300000, tzOffset: 60 } });
  expect(r.status === 200 && r.json.demo === true && r.json.result && r.json.result.test === 'big5' && typeof r.json.result.scores.E === 'number', `finish scores the answers and returns the result (${r.status})`);
  r = await api('POST', '/api/kb/brain/test/finish', { token: V, body: { id: 'demonope', answers: big5 } });
  expect(r.status === 404, `an unknown demo token → 404 (${r.status})`);
  r = await api('GET', '/api/kb/brain/test/history', { token: V });
  expect(r.status === 200 && r.json.demo === true && Object.values(r.json.tests).every((x) => x.length === 0), 'history is empty: the next visitor sees nothing of the previous one');
  r = await api('POST', '/api/kb/brain/test/share', { token: V, body: { shared: true } });
  expect(r.status === 403, `sharing a work style is refused in the demo (${r.status})`);
  r = await api('GET', '/api/kb/brain/test/team', { token: V });
  expect(r.status === 200 && r.json.people.length === 0, 'the team view is empty');
  r = await api('GET', '/api/collections/brain_tests/records?perPage=50', { token: await inst.superuser() });
  expect(r.status === 200 && r.json.totalItems === 0, `no brain_tests row exists after the visit (${r.json && r.json.totalItems})`);

  console.log('-- a link from the website straight to a place (18 Dec 2026): one sign-in, project by number --');
  const num = (await api('GET', `/api/collections/goalmaps/records/${map.id}`, { token: V })).json.project_number;
  expect(Number(num) > 0, `the demo map has a project number (${num})`);
  const { page } = await H.browser();
  let enters = 0;
  page.on('request', (q) => { if (q.method() === 'POST' && q.url().includes('/api/kb/demo/enter')) enters += 1; });
  const landsOn = async (from, want) => {
    await page.goto(`${inst.base}${from}`, { waitUntil: 'domcontentloaded' });
    return until(() => want.test(page.url().replace(inst.base, '')), 15000);
  };
  expect(await landsOn(`/vstup?projekt=${num}&hrdla=1&utm_source=yt`, new RegExp(`^/map/${map.id}\\?(?=.*hrdla=1)(?=.*utm_source=yt)`)),
    `/vstup?projekt=${num}&hrdla=1 opens that map with the badges on, utm_* kept (${page.url().replace(inst.base, '')})`);
  expect(enters === 1, `one sign-in per page load (${enters} POST /demo/enter)`);
  expect(await landsOn('/enter?to=calendar', /^\/kalendar$/), `/enter?to=calendar opens the calendar (${page.url().replace(inst.base, '')})`);
  expect(await landsOn('/vstup?projekt=9999', /^\/(\?|$)/), `an unknown project number lands on the home page (${page.url().replace(inst.base, '')})`);
  expect(await landsOn('/enter?to=https://evil.example.org', /^\/(\?|$)/), `an unknown target is the home page, never a foreign address (${page.url().replace(inst.base, '')})`);

  // the window said only "The key could not be created": a visitor could not tell the lock of the demo from a fault (found 25 Dec 2026)
  console.log('-- API keys: the refused key says why --');
  await page.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await page.click('[data-user-menu]');
  await page.waitForSelector('[role="menuitem"]', { timeout: 10000 });
  await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].find((e) => /API klíče|API keys/.test(e.textContent)).click());
  await page.waitForSelector('#key-label', { timeout: 10000 });
  const refusal = page.waitForResponse((x) => x.url().endsWith('/api/kb/api-keys') && x.request().method() === 'POST', { timeout: 10000 });
  await page.focus('#key-label');
  await page.keyboard.press('Enter');
  const sentence = (await (await refusal).json()).error || '';
  const said = async () => page.evaluate(() => [...document.querySelectorAll('[data-testid="toast-viewport"]')].map((e) => e.innerText).join(' '));
  expect(/ukáz|demo/i.test(sentence) && await until(async () => (await said()).includes(sentence)), `the message carries the server's sentence („${sentence}“ in „${(await said()).replace(/\s+/g, ' ')}“)`);

  console.log('-- entry is rate limited per IP --');
  let last = 200;
  for (let i = 0; i < 25 && last !== 429; i++) last = (await api('POST', '/api/kb/demo/enter')).status;
  expect(last === 429, `/demo/enter answers 429 after many calls from one address (${last})`);
});
