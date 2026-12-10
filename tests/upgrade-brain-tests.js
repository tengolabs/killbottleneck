// Upgrade: data from the previous release (KB_STARY_IMAGE, v1.16.0) → the new image over the SAME volume. Covers the
// migration 1796889777_brain_tests (the brain zone tests, 10 Dec 2026).
// What is measured: the start has no migration errors; `brain_tests` appears with the owner-only rules; the games'
// `brain_results` of the old version are untouched; a user from the OLD version can take a test, sees it in the history
// and the export; a second start (migration already applied) changes nothing. Without KB_STARY_IMAGE it is skipped:
//   KB_STARY_IMAGE=<image of the last release> KB_TEST_IMAGE=<new> node product/tests/upgrade-brain-tests.js
const H = require('./_harness');
const { expect } = H;
const { execSync } = require('child_process');
const STARY = process.env.KB_STARY_IMAGE || '';

H.beh(async () => {
  if (!STARY) {
    H.preskoceno('KB_STARY_IMAGE is not set; run it on purpose: KB_STARY_IMAGE=<image of the last release>');
    return;
  }
  const env = { KB_UVODNI_MAPA: 0, KB_PURPOSE_ASK: 0, TZ: 'Europe/Prague' };
  const VOL = 'kb-upg-brain-tests-data';
  execSync(`docker volume rm -f ${VOL} 2>/dev/null; true`);

  console.log(`== old version (${STARY}) ==`);
  const stara = await H.startInstance({ slug: 'upg-brtests-stara', image: STARY, volume: VOL, env });
  await stara.register('hrac@up.cz', { name: 'Hráč' });
  const stTok = await stara.login('hrac@up.cz');
  const hra = (await stara.api('GET', '/api/kb/brain/summary?tzOffset=60', { token: stTok })).json.today.game;
  let r = await stara.api('POST', '/api/kb/brain/start', { token: stTok, body: { game: hra, level: 1, tzOffset: 60 } });
  r = await stara.api('POST', '/api/kb/brain/finish', { token: stTok, body: { id: r.json.id, won: true, score: 42, durationMs: 42000 } });
  expect(r.status === 200, `old version: a round of a game is stored (${r.status})`);
  const stST = await stara.superuser();
  const staraCols = (await stara.api('GET', '/api/collections?perPage=200', { token: stST })).json.items;
  expect(!staraCols.some((c) => c.name === 'brain_tests'), 'old version: no brain_tests collection (otherwise the suite measures nothing)');
  execSync(`docker rm -f ${stara.name}`, { stdio: 'ignore' });

  console.log('== new version over the same volume ==');
  let nova = await H.startInstance({ slug: 'upg-brtests-nova', volume: VOL, env });
  const kontrolaLogu = (inst, co) => {
    const logy = inst.logs(200);
    expect(!/(migrat\w*[^\n]*(error|fail)|panic|TypeError|ReferenceError|no such (column|table))/i.test(logy), `${co}: start without migration errors (${(logy.match(/[^\n]*(error|panic|no such)[^\n]*/i) || [''])[0].slice(0, 160)})`);
  };
  kontrolaLogu(nova, 'first start');
  let ST = await nova.superuser();
  let cols = (await nova.api('GET', '/api/collections?perPage=200', { token: ST })).json.items;
  const bt = cols.find((c) => c.name === 'brain_tests');
  expect(!!bt && /@request\.auth\.id/.test(bt.listRule || '') && bt.createRule === null && bt.updateRule === null && bt.deleteRule === null, 'new version: brain_tests exists, readable by the owner only, written only through the routes');
  const games = (await nova.api('GET', '/api/collections/brain_results/records?perPage=5', { token: ST })).json;
  expect(games.totalItems === 1, `the game round of the old version is still there (${games.totalItems})`);
  const tok = await nova.login('hrac@up.cz');
  r = await nova.api('POST', '/api/kb/brain/test/start', { token: tok, body: { test: 'big5', tzOffset: 60 } });
  expect(r.status === 200 && !!r.json.id, `user from the old version starts a test (${r.status})`);
  r = await nova.api('POST', '/api/kb/brain/test/finish', { token: tok, body: { id: r.json.id, answers: Array(50).fill(3), durationMs: 300000, tzOffset: 60 } });
  expect(r.status === 200 && r.json.result.scores.E === 50, `…finishes it (${r.status})`);
  r = await nova.api('GET', '/api/kb/brain/test/history', { token: tok });
  expect(r.status === 200 && r.json.tests.big5.length === 1, '…and sees it in the history');
  r = await nova.api('GET', '/api/kb/export', { token: tok });
  expect(r.status === 200 && Array.isArray(r.json.brain_tests) && r.json.brain_tests.length === 1, '…and in "Download all my data"');
  execSync(`docker rm -f ${nova.name}`, { stdio: 'ignore' });

  console.log('== second start (migration already applied) ==');
  nova = await H.startInstance({ slug: 'upg-brtests-nova2', volume: VOL, env });
  kontrolaLogu(nova, 'second start');
  ST = await nova.superuser();
  cols = (await nova.api('GET', '/api/collections?perPage=200', { token: ST })).json.items;
  const radky = (await nova.api('GET', '/api/collections/brain_tests/records?perPage=5', { token: ST })).json;
  expect(cols.filter((c) => c.name === 'brain_tests').length === 1 && radky.totalItems === 1, `second start: one collection, the test still there (${radky.totalItems})`);
  execSync(`docker rm -f ${nova.name}`, { stdio: 'ignore' });
  execSync(`docker volume rm -f ${VOL} 2>/dev/null; true`);
}, { nazev: 'UPGRADE-BRAIN-TESTS' });
