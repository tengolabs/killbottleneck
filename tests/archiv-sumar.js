// Archiving (or restoring) a project empties the latest morning sentence of My day of the people whose day it touches —
// the client then writes it again (MyDaySection) and so does the next run of the morning batch. DeepSeek docs tester
// 16. 12. 2026: after an archive the sentence still talked about the archived project's tasks.
//   • owner + a colleague who SEES the map and holds a step → emptied; an outsider → untouched
//   • a person named as a step owner WITHOUT access to the map → untouched (security review 16. 12. 2026: the owner
//     could empty anybody's sentence by typing their e-mail into a step and toggling the archive)
//   • an ordinary save of the map (no archive change) empties nothing
//   • the morning batch writes an emptied sentence again (before, `if (exists) continue` kept it empty and the
//     summary e-mail of that day was skipped)
//   • restoring from the archive empties again (written meanwhile)
// Run: KB_TEST_IMAGE=<image> node product/tests/archiv-sumar.js
const H = require('./_harness');
const { expect } = H;

H.beh(async () => {
  let modelVolani = 0;
  const model = await H.httpMock((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-sumar' }] })); return; }
    modelVolani++;
    res.end(JSON.stringify({ message: { role: 'assistant', content: 'SUMAR-AI znovu.' }, response: 'SUMAR-AI znovu.', done: true, prompt_eval_count: 10, eval_count: 5 }));
  });
  const inst = await H.startInstance({ slug: 'archiv-sumar', addHostGateway: true, env: {
    KB_UVODNI_MAPA: 0, TZ: 'Europe/Prague', KB_SUMMARY_PROVIDER: 'ollama', KB_SUMMARY_URL: model.base, KB_SUMMARY_MODEL: 'm-sumar', KB_SUMMARY_ACTIVE_DAYS: 0,
  } });
  for (const [em, name] of [['jana@e2e.cz', 'Jana'], ['petr@e2e.cz', 'Petr'], ['host@e2e.cz', 'Host'], ['cizi@e2e.cz', 'Cizí']]) await inst.register(em, { name });
  const J = await inst.login('jana@e2e.cz');
  const SU = await inst.superuser();
  const idOf = async (em) => (await inst.api('GET', `/api/collections/users/records?filter=${encodeURIComponent(`email="${em}"`)}`, { token: SU })).json.items[0].id;
  const ids = { jana: await idOf('jana@e2e.cz'), petr: await idOf('petr@e2e.cz'), host: await idOf('host@e2e.cz'), cizi: await idOf('cizi@e2e.cz') };
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Prague' });
  const napis = async () => {
    for (const [k, uid] of Object.entries(ids)) {
      const ex = (await inst.api('GET', `/api/collections/daily_summaries/records?filter=${encodeURIComponent(`user="${uid}"`)}`, { token: SU })).json.items;
      if (ex.length) await inst.api('PATCH', `/api/collections/daily_summaries/records/${ex[0].id}`, { token: SU, body: { text: `VETA-${k}` } });
      else await inst.api('POST', '/api/collections/daily_summaries/records', { token: SU, body: { user: uid, date: today, text: `VETA-${k}`, provider: 'test' } });
    }
  };
  const texty = async () => {
    const out = {};
    for (const [k, uid] of Object.entries(ids)) out[k] = ((await inst.api('GET', `/api/collections/daily_summaries/records?filter=${encodeURIComponent(`user="${uid}"`)}`, { token: SU })).json.items[0] || {}).text;
    return out;
  };
  const uzel = (id, title, owner) => ({ id, type: 'goalNode', position: { x: 0, y: 200 }, data: { title, status: 'todo', owner, deadline: today } });
  const koren = (t) => ({ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: t, title: t, status: 'todo' } });
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: J, body: { title: 'Projekt k archivaci', nodes: [
    koren('Cíl'), uzel('a', 'Krok Petra', 'petr@e2e.cz'), { ...uzel('b', 'Krok hosta', 'host@e2e.cz'), position: { x: 300, y: 200 } },
  ], edges: [{ id: 'e', source: 'root', target: 'a' }, { id: 'e2', source: 'root', target: 'b' }] } })).json;
  expect(!!map.id, 'mapa založena');
  const sd = await inst.api('POST', '/api/kb/share', { token: J, body: { mapId: map.id, action: 'share', email: 'petr@e2e.cz', permission: 'read' } });
  expect(sd.status === 200, `Petr má mapu nasdílenou, host ne (${sd.status})`);
  // Jana's second project stays open: after the archive she still has work, so the morning batch has something to say
  const druha = (await inst.api('POST', '/api/collections/goalmaps/records', { token: J, body: { title: 'Druhý projekt', nodes: [
    koren('Jiný cíl'), uzel('c', 'Krok Jany', 'jana@e2e.cz'),
  ], edges: [{ id: 'e3', source: 'root', target: 'c' }] } })).json;
  expect(!!druha.id, 'druhý (otevřený) projekt Jany založen');
  await napis();

  console.log('== obyčejné uložení mapy nic nemaže ==');
  await inst.api('PATCH', `/api/collections/goalmaps/records/${map.id}`, { token: J, body: { title: 'Projekt k archivaci (přejmenovaný)' } });
  let t = await texty();
  expect(Object.entries(t).every(([k, v]) => v === `VETA-${k}`), `bez archivace věty zůstávají (${JSON.stringify(t)})`);

  console.log('== archivace → věta vlastníka a řešitele, který mapu vidí, se vyprázdní ==');
  const ar = await inst.api('PATCH', `/api/collections/goalmaps/records/${map.id}`, { token: J, body: { archived: true } });
  expect(ar.status === 200, `archivace prošla (${ar.status})`);
  t = await texty();
  expect(t.jana === '' && t.petr === '', `vlastník i řešitel kroku se sdílením mají větu vyprázdněnou (${JSON.stringify(t)})`);
  expect(t.host === 'VETA-host', `řešitel kroku BEZ přístupu k mapě má větu beze změny — e-mail v kroku nedává právo měnit cizí data (${t.host})`);
  expect(t.cizi === 'VETA-cizi', `člověk bez vazby na projekt má větu beze změny (${t.cizi})`);

  console.log('== ranní dávka vyprázdněnou větu napíše znovu ==');
  const pred = modelVolani;
  const run = await inst.api('POST', '/api/kb/run-daily-summaries', { token: SU });
  t = await texty();
  expect(run.status === 200 && t.jana === 'SUMAR-AI znovu.', `Jana (má otevřenou práci jinde) má větu znovu napsanou dávkou (${run.status}, ${JSON.stringify(t)})`);
  expect(t.host === 'VETA-host' && t.cizi === 'VETA-cizi', `plné věty dávka nepřepisuje (${JSON.stringify(t)})`);
  expect(modelVolani - pred <= 2, `dávka volala model jen pro vyprázdněné řádky (${modelVolani - pred}×)`);

  console.log('== obnovení z archivu → znovu ==');
  await napis();
  await inst.api('PATCH', `/api/collections/goalmaps/records/${map.id}`, { token: J, body: { archived: false } });
  t = await texty();
  expect(t.jana === '' && t.petr === '' && t.host === 'VETA-host' && t.cizi === 'VETA-cizi', `obnovení z archivu vyprázdní věty dotčených, ne cizích (${JSON.stringify(t)})`);
}, { nazev: 'ARCHIV-SUMAR' });
