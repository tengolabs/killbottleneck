// Upgrade: data from the last release (KB_STARY_IMAGE, v1.18.6 or v1.18.5) → the new image over the SAME volume. Covers
// the migration 1798032136_notification_extra_size and the notification e-mails that wait at the moment of the upgrade.
// What is measured: a step was deleted under the OLD version and its e-mail still waits for the end of the coalescing
// window → after the upgrade it leaves, once, and what was e-mailed before does not leave again; the notices are all
// there; a change of 60 tasks at once, which the old version told nobody about, reaches everybody; a second start
// changes nothing. Without KB_STARY_IMAGE it is skipped:
//   KB_STARY_IMAGE=<image of the last release> KB_TEST_IMAGE=<new> node product/tests/upgrade-notify-mail.js
const H = require('./_harness');
const { expect, sleep, waitFor } = H;
const { execSync } = require('child_process');
const { dekoduj } = require('./_mail');
const STARY = process.env.KB_STARY_IMAGE || '';

H.beh(async () => {
  if (!STARY) {
    H.preskoceno('KB_STARY_IMAGE is not set; run it on purpose: KB_STARY_IMAGE=<image of the last release>');
    return;
  }
  const env = { KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0, KB_TEST_CLOCK: 1, KB_NOTIFY_EMAIL_DEFAULT: 1, TZ: 'Europe/Prague' };
  const VOL = `kb-upg-notify-mail-data${process.env.KB_TEST_PRIPONA || ''}`;
  execSync(`docker volume rm -f ${VOL} 2>/dev/null; true`);
  const sink = await H.smtpSink();
  const to = (who) => sink.maily.filter((m) => new RegExp(`^To:.*${who}@example\\.com`, 'mi').test(m)).map(dekoduj);
  const step = (id, title, owner) => ({ id, type: id === 'root' ? 'apexNode' : 'goalNode', position: { x: 0, y: 0 }, data: Object.assign({ title, status: 'todo' }, id === 'root' ? { apexText: title } : {}, owner ? { owner: `${owner}@example.com` } : {}) });
  const many = (owner) => Array.from({ length: 60 }, (_, i) => step(`m${i}`, `Bulk ${i}`, owner));
  const MAPS = '/api/collections/goalmaps/records';
  const project = async (inst, token, title, steps) => {
    const r = await inst.api('POST', MAPS, { token, body: { title, nodes: [step('root', title)].concat(steps), edges: steps.map((n, i) => ({ id: `e${i}`, source: 'root', target: n.id })) } });
    if (r.status !== 200) throw new Error(`${title}: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
    for (const who of ['eva', 'ota']) await inst.api('POST', '/api/kb/share', { token, body: { action: 'share', mapId: r.json.id, email: `${who}@example.com`, permission: 'work' } });
    return r.json.id;
  };
  const keep = async (inst, token, id, ids) => {
    const m = (await inst.api('GET', `${MAPS}/${id}`, { token })).json;
    const r = await inst.api('PATCH', `${MAPS}/${id}`, { token, body: { base_updated: m.updated, nodes: m.nodes.filter((n) => ids.includes(n.id)), edges: m.edges.filter((e) => ids.includes(e.target)) } });
    if (r.status !== 200) throw new Error(`save: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
  };
  const bell = async (inst, su) => ((await inst.api('GET', '/api/collections/notifications/records?perPage=500&sort=created', { token: su })).json.items || []);
  const deleted = (rows, map, user) => rows.filter((n) => n.map === map && n.user === user && (n.extra || {}).kind === 'deleted');
  const limit = async (inst, su) => (await inst.api('GET', '/api/collections/notifications', { token: su })).json.fields.find((f) => f.name === 'extra').maxSize;

  console.log(`== old version (${STARY}) ==`);
  const old = await H.startInstance({ slug: 'upg-mail-old', image: STARY, volume: VOL, env, addHostGateway: true });
  const oldSu = await old.superuser();
  await sink.zapoj(old, oldSu);
  const id = {};
  for (const who of ['jana', 'eva', 'ota']) id[who] = (await old.register(`${who}@example.com`, { name: who[0].toUpperCase() + who.slice(1) })).json.id;
  for (const who of ['eva', 'ota']) await old.api('PATCH', `/api/collections/users/records/${id[who]}`, { token: await old.login(`${who}@example.com`), body: { notify_email_mode: 'instant' } });
  let J = await old.login('jana@example.com');
  const kitchen = await project(old, J, 'KITCHEN', [step('a', 'Order the oven', 'eva'), step('b', 'Paint the wall', 'eva')]);
  await old.api('POST', '/api/collections/comments/records', { token: J, body: { goalmap: kitchen, node_id: 'b', text: 'White, please.' } });
  await waitFor(() => to('eva').some((m) => /komentuje úkol „Paint the wall“/.test(m)), { timeout: 15000, popis: 'the e-mail about the comment' });
  await keep(old, J, kitchen, ['root', 'b']);
  let rows = await bell(old, oldSu);
  const waiting = deleted(rows, kitchen, id.eva)[0];
  const about = () => to('eva').filter((m) => m.includes(waiting.text)).length; // the e-mail about the deleted task
  expect(!!waiting && !waiting.emailed && !!(waiting.extra.mail || {}).at && !about(), `old version: the e-mail about the deleted task waits for the end of its window (${waiting && waiting.text}, ${JSON.stringify((waiting || {}).extra)})`);
  const oldBulk = await project(old, J, 'OLD-BULK', many('eva').concat(step('o1', 'Last one', 'ota')));
  await keep(old, J, oldBulk, ['root']);
  await sleep(500);
  rows = await bell(old, oldSu);
  expect(!deleted(rows, oldBulk, id.eva).length && !deleted(rows, oldBulk, id.ota).length && (await limit(old, oldSu)) === 2000, 'old version: 60 tasks deleted at once and nobody is told — otherwise the suite measures nothing');
  const before = rows.map((n) => [n.id, n.text, n.read, n.emailed, JSON.stringify(n.extra)].join('|'));
  const mailsBefore = sink.maily.length;
  execSync(`docker rm -f ${old.name}`, { stdio: 'ignore' });

  const noErrors = (inst, what) => {
    const logs = inst.logs(200);
    expect(!/(migrat\w*[^\n]*(error|fail)|panic|TypeError|ReferenceError|no such (column|table))/i.test(logs), `${what}: start without migration errors (${(logs.match(/[^\n]*(error|panic|no such)[^\n]*/i) || [''])[0].slice(0, 160)})`);
  };

  console.log('== new version over the same volume ==');
  let inst = await H.startInstance({ slug: 'upg-mail-new', volume: VOL, env, addHostGateway: true });
  noErrors(inst, 'first start');
  let su = await inst.superuser();
  const tick = (minutes) => inst.api('POST', '/api/kb/run-notify-mails', { token: su, body: { at: Date.now() + minutes * 60000 } });
  expect((await limit(inst, su)) === 200000, 'a notice may carry as many tasks as a project has');
  const after = (await bell(inst, su)).map((n) => [n.id, n.text, n.read, n.emailed, JSON.stringify(n.extra)].join('|'));
  expect(before.length > 4 && before.every((x) => after.includes(x)), `every notice is there as it was (${before.length})`);
  await tick(0);
  expect(!about(), 'the window has not ended yet → the e-mail still waits');
  await tick(20); await tick(21);
  expect(about() === 1 && sink.maily.length === mailsBefore + 1, `after it one e-mail leaves, nothing that was e-mailed before leaves again (${about()}, ${sink.maily.length - mailsBefore})`);
  J = await inst.login('jana@example.com');
  const bulk = await project(inst, J, 'NEW-BULK', many('eva').concat(step('o1', 'Last one', 'ota')));
  await keep(inst, J, bulk, ['root']);
  await sleep(500);
  rows = await bell(inst, su);
  expect(deleted(rows, bulk, id.eva).length === 1 && deleted(rows, bulk, id.ota).length === 1, 'the same change of 60 tasks: both people are told');
  execSync(`docker rm -f ${inst.name}`, { stdio: 'ignore' });

  console.log('== second start (migration already applied) ==');
  inst = await H.startInstance({ slug: 'upg-mail-new2', volume: VOL, env, addHostGateway: true });
  noErrors(inst, 'second start');
  su = await inst.superuser();
  expect((await limit(inst, su)) === 200000 && (await bell(inst, su)).length === rows.length, 'the notices are the same as before');
  await tick(20);
  expect(to('eva').some((m) => /Bulk 0/.test(m)) && to('ota').some((m) => /Last one/.test(m)), 'and the e-mails that waited over the restart leave');
  execSync(`docker rm -f ${inst.name}`, { stdio: 'ignore' });
  execSync(`docker volume rm -f ${VOL} 2>/dev/null; true`);
}, { nazev: 'UPGRADE-NOTIFY-MAIL' });
