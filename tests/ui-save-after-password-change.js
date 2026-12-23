// UI: the password was changed elsewhere while a map is open here → the next save is refused (PocketBase
// answers the write with 404, not 401). The app must ask to sign in again instead of advising to undo the
// edit and retrying for ever (analysis 5, c1-11). A refused save of a person who IS signed in changes nothing.
const H = require('./_harness');
const E = require('./_chyby4-editor');
const { expect, sleep } = H;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-save-after-password-change', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register('jana@e2e.cz', { full_name: 'Jana Dvořáková' });
  const J = await inst.login('jana@e2e.cz');
  const map = await E.zalozMapu(inst, J, 'Rekonstrukce bytu');
  const { browser } = await H.browser();
  const P = await E.clovek(browser, inst, 'jana@e2e.cz');
  await P.otevriMapu(map.id);

  console.log('== control: a save that works ==');
  expect(await P.klikStav('k1'), 'status of the first step clicked');
  expect(await E.cekej(async () => E.stav(await E.mapaZDb(inst, J, map.id), 'k1') !== 'todo', 15000), 'the change reached the server');
  expect(!/\/login/.test(P.page.url()), 'still in the map');

  console.log('== the password changes elsewhere ==');
  const me = (await inst.api('POST', '/api/collections/users/auth-refresh', { token: J })).json.record;
  const NEW = 'jineheslo456';
  const r = await inst.api('PATCH', `/api/collections/users/records/${me.id}`, { token: J, body: { oldPassword: H.PW, password: NEW, passwordConfirm: NEW } });
  expect(r.status === 200, `password changed through the API (${r.status})`);
  const stale = await inst.api('PATCH', `/api/collections/goalmaps/records/${map.id}`, { token: P.token, body: { title: 'x' } });
  expect(stale.status >= 400, `the tab's sign-in no longer holds (a write answers ${stale.status})`);

  console.log('== the next edit in the open map ==');
  expect(await P.klikStav('k2'), 'status of the second step clicked');
  const onLogin = await E.cekej(async () => /\/login/.test(P.page.url()) || !!(await P.page.$('#password')), 25000);
  const strip = await P.pruhUlozeni();
  expect(onLogin, `the app asks to sign in again (address ${P.page.url().replace(inst.base, '')}, banner: ${strip ? strip.text.slice(0, 120) : 'none'})`);
  await sleep(500);
}, { nazev: 'UI-SAVE-AFTER-PASSWORD-CHANGE' });
