// An automation that reports its result but keeps the webhook open (22 Dec 2026).
//
// The webhook of an automation has 5 seconds to answer. An n8n workflow set to "respond when finished" reports the result
// itself and answers later: the step was already done, then the time ran out, the finished run was rewritten to "failed"
// and people got "the automation failed". A run may be closed as failed only by the attempt that sent it and only while
// nobody has reported on it.
//
// Run: KB_TEST_IMAGE=<image> node product/tests/agent-holds-webhook.js
'use strict';
const H = require('./_harness');
const { expect, sleep } = H;

let inst, onCall = null; // what the automation does with the call it got (set by each case)
const calls = [];
const automation = async (req, res, body) => {
  const call = JSON.parse(body || '{}');
  calls.push(call);
  const answer = (code) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end('{}'); };
  try { await onCall(call, answer); } catch (err) { console.log('automation: ' + err.message); answer(500); }
};
const HOLD = 6500; // longer than the 5 seconds the server waits

H.beh(async () => {
  const mock = await H.httpMock(automation);
  inst = await H.startInstance({ slug: 'agent-holds', addHostGateway: true, env: { FLOWMAP_PUBLIC_URL: 'https://kb.example.com', KB_UVODNI_MAPA: 0 } });
  await inst.register('admin@example.com', { name: 'Admin' });
  await inst.register('eva@example.com', { name: 'Eva' });
  const A = await inst.login('admin@example.com');
  const su = await inst.superuser();
  const who = Object.fromEntries((await inst.api('GET', '/api/collections/users/records?perPage=50', { token: su })).json.items.map((u) => [u.id, u.name]));
  const saved = await inst.api('POST', '/api/kb/ai-agents/save', { token: A, body: { name: 'n8n import', enabled: true, secret: 'tajny-klic-agenta', webhook_url: `${mock.base}/webhook` } });
  if (saved.status !== 200) throw new Error('agent: ' + JSON.stringify(saved.json));
  const report = (call, body) => inst.api('POST', '/api/kb/agent-callback', { body: { run_token: call.run_token, run_id: call.run_id, ...body } });
  const theRun = async (id) => (await inst.api('GET', `/api/collections/agent_runs/records/${id}`, { token: su })).json;
  const setRun = (id, body) => inst.api('PATCH', `/api/collections/agent_runs/records/${id}`, { token: su, body });
  const notices = async (mapId, type) => (await inst.api('GET', `/api/collections/notifications/records?perPage=100&filter=${encodeURIComponent(`map="${mapId}" && type="${type}"`)}`, { token: su })).json.items;

  // a project whose only step is an automation; starting the step sends the webhook and the save waits for its answer
  const start = async (title, behaviour) => {
    const m = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: { title, nodes: [
      { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: title, title, status: 'todo' } },
      { id: 'imp', type: 'goalNode', position: { x: 0, y: 200 }, data: { title: 'Načíst data', status: 'todo', owner: 'eva@example.com', executorKind: 'automation', executorName: 'n8n import' } },
    ], edges: [{ id: 'e1', source: 'root', target: 'imp' }] } })).json;
    await inst.api('POST', '/api/kb/share', { token: A, body: { action: 'share', mapId: m.id, email: 'eva@example.com', permission: 'edit' } });
    onCall = behaviour;
    const before = calls.length, t0 = Date.now();
    const cur = (await inst.api('GET', `/api/collections/goalmaps/records/${m.id}`, { token: A })).json;
    const r = await inst.api('PATCH', `/api/collections/goalmaps/records/${m.id}`, { token: A, body: { base_updated: cur.updated, nodes: cur.nodes.map((n) => (n.id === 'imp' ? { ...n, data: { ...n.data, status: 'in_progress' } } : n)) } });
    if (r.status !== 200 || calls.length !== before + 1) throw new Error(`${title}: save ${r.status}, webhook ${calls.length - before}×`);
    await sleep(600);
    const now = (await inst.api('GET', `/api/collections/goalmaps/records/${m.id}`, { token: A })).json;
    return { waited: Date.now() - t0, step: now.nodes.find((n) => n.id === 'imp').data.status, run: await theRun(calls[before].run_id), failed: await notices(m.id, 'agent_failed'), done: await notices(m.id, 'agent_done') };
  };

  console.log('== reported "done", then held the webhook past the timeout ==');
  let x = await start('Zdržený webhook', async (call, answer) => { const r = await report(call, { status: 'done', result: '12 řádků' }); if (r.status !== 200) throw new Error('report ' + r.status); await sleep(HOLD); answer(200); });
  expect(x.waited > 5000, `the server really ran out of patience (${x.waited} ms)`);
  expect(x.step === 'done', `the step is done (${x.step})`);
  expect(x.run.status === 'done' && x.run.result === '12 řádků', `the run stays done with its result (${x.run.status}, "${x.run.result}")`);
  expect(x.failed.length === 0, `nobody was told that it failed (${x.failed.map((n) => `${who[n.user]}: ${n.text}`).join(' | ') || 'no notice'})`);
  expect(x.done.length === 1 && who[x.done[0].user] === 'Eva', `the person in charge got "done" (${x.done.length}×)`);

  console.log('== reported "done", then answered with an error ==');
  x = await start('Chyba na konci', async (call, answer) => { await report(call, { status: 'done', result: 'ok' }); answer(500); });
  expect(x.run.status === 'done' && x.failed.length === 0, `still done, no "failed" notice (${x.run.status}, ${x.failed.length}×)`);

  console.log('== reported "failed" with its own reason, then held the webhook ==');
  x = await start('Vlastní důvod', async (call, answer) => { await report(call, { status: 'failed', result: 'Chybí sloupec Cena' }); await sleep(HOLD); answer(200); });
  expect(x.run.status === 'failed' && x.run.result === 'Chybí sloupec Cena', `the reason of the automation stays (${x.run.result})`);
  expect(x.failed.length === 2 && x.failed.every((n) => /Chybí sloupec Cena$/.test(n.text) && n.count < 2), `one notice for each person, with that reason (${x.failed.map((n) => `${who[n.user]}: ${n.text}`).join(' | ')})`);

  console.log('== the result is just being written when the time runs out ==');
  // what the callback does first: it takes the token over, the run is still "pending" until the project is saved
  x = await start('Právě se zapisuje', async (call, answer) => { await setRun(call.run_id, { token_hash: 'claimed:test' }); await sleep(HOLD); answer(200); });
  expect(x.run.status === 'pending' && x.failed.length === 0, `left to the one who reports (${x.run.status}, ${x.failed.length} notices)`);
  await setRun(x.run.id, { status: 'done' }); // or the minute cron would send it again in the middle of the next case

  console.log('== sent again in the meantime: the first attempt must not close the second one ==');
  x = await start('Druhý pokus', async (call, answer) => { await setRun(call.run_id, { token_hash: 'f'.repeat(64), attempt: 2, status: 'pending' }); await sleep(HOLD); answer(200); });
  expect(x.run.status === 'pending' && x.run.attempt === 2 && x.failed.length === 0, `the newer attempt goes on (${x.run.status}, attempt ${x.run.attempt}, ${x.failed.length} notices)`);
  await setRun(x.run.id, { status: 'done' });
  x = await start('Druhý pokus běží', async (call, answer) => { await setRun(call.run_id, { token_hash: 'e'.repeat(64), attempt: 2, status: 'running' }); await sleep(HOLD); answer(200); });
  expect(x.run.status === 'running' && x.failed.length === 0, `also when it is running already (${x.run.status}, ${x.failed.length} notices)`);

  console.log('== nobody reported anything: that is still a failure and people hear about it ==');
  x = await start('Mlčí', async (call, answer) => { await sleep(HOLD); answer(200); });
  expect(x.run.status === 'failed' && x.run.finished && !x.run.token_hash, `the run is closed as failed (${x.run.status})`);
  expect(x.step === 'in_progress' && x.failed.length === 2, `the step stays open, both people know (${x.step}, ${x.failed.length}×)`);
  x = await start('Odmítl', async (call, answer) => answer(404));
  expect(x.run.status === 'failed' && /404/.test(x.run.result) && x.failed.length === 2, `an error answer without a report too (${x.run.result})`);
}, { nazev: 'AGENT HOLDS WEBHOOK' });
