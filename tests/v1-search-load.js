// The reads of connected agents that walk every project (GET /v1/search, /v1/my-day, /v1/portfolio — the tools `search`,
// `my_day`, `get_portfolio`) on an instance with the memory of a hosted one (512 MB).
// Each of them holds the steps of every project the person sees. Measured on 25 Dec 2026: an account with 4 MB of text
// (60 projects × 150 steps with descriptions) and THREE searches, or FIVE reads of My day, at the same moment — what an
// assistant does when it is asked several things at once — and the server was killed, for everybody working in it.
// The built-in assistant has its line (chat-queue.js) for this; the v1 routes had none. Now these reads go one at
// a time: the others wait for their turn, and who waits too long is told to try again.
// What the suite holds: several of them at once on a big account do not bring the server down, every one of them gets
// an answer (the result, or "try again in a moment"), and at least the first one is the result.
// Run: KB_TEST_IMAGE=<image> node product/tests/v1-search-load.js
const { execSync } = require('child_process');
const H = require('./_harness');
const { expect } = H;

const WORDS = ['faktura', 'dodavatel', 'pletivo', 'montáž', 'smlouva', 'termín', 'kontrola', 'objednávka', 'záloha', 'reklamace', 'stavba', 'projekt', 'rozpočet', 'výkres', 'schůzka', 'kolaudace'];
const text = (n, seed) => { let s = ''; let i = seed; while (s.length < n) { s += WORDS[i % WORDS.length] + ' '; i = (i * 7 + 3) % 9973; } return s.slice(0, n); };
const PROJECTS = 45, STEPS = 150, DESC = 400;

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'v1-search-load', env: { KB_UVODNI_MAPA: 0 }, extraArgs: '--memory 512m --memory-swap 512m' });
  await inst.register('velky@e2e.cz', { full_name: 'Velký účet' });
  const T = (await inst.api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'velky@e2e.cz', password: H.PW } })).json.token;
  const key = (await inst.api('POST', '/api/kb/api-keys', { token: T, body: { label: 'search-load', scope: 'read' } })).json.token;
  const state = () => execSync(`docker inspect -f '{{.State.Running}} {{.State.OOMKilled}}' ${inst.name}`).toString().trim();

  let seeded = 0;
  for (let p = 0; p < PROJECTS; p++) {
    const nodes = [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: `Projekt ${p}`, title: `Projekt ${p}`, status: 'todo' } }];
    const edges = [];
    for (let s = 0; s < STEPS; s++) {
      nodes.push({ id: `n${s}`, type: 'goalNode', position: { x: s * 10, y: 200 }, data: { title: `Krok ${s} ${text(30, p * 31 + s)}`, status: 'todo', owner: 'velky@e2e.cz', description: text(DESC, p * 17 + s) } });
      edges.push({ id: `e${s}`, source: 'root', target: `n${s}` });
    }
    const r = await inst.api('POST', '/api/collections/goalmaps/records', { token: T, body: { title: `Projekt ${p} ${text(20, p)}`, nodes, edges } });
    if (r.status === 200) seeded++;
  }
  expect(seeded === PROJECTS, `the account: ${seeded} projects × ${STEPS} steps × ${DESC} characters ≈ ${(PROJECTS * STEPS * (DESC + 40) / 1e6).toFixed(1)} MB of text`);

  const search = async () => {
    const t = Date.now();
    try {
      const r = await inst.api('GET', '/api/kb/v1/search?q=faktura%20dodavatel', { bearer: key });
      return { status: r.status, ms: Date.now() - t, found: ((r.json || {}).projects || []).length };
    } catch (err) { return { status: 0, ms: Date.now() - t, found: 0, err: String(err.message) }; }
  };
  const one = await search();
  expect(one.status === 200 && one.found > 0, `one search answers (${one.status}, ${one.found} projects, ${one.ms} ms)`);

  console.log('== four searches at the same moment ==');
  const many = await Promise.all([search(), search(), search(), search()]);
  const said = many.map((x) => x.status).join(' ');
  expect(state() === 'true false', `the server is still running and was not killed for memory (${state()})`);
  expect(many.every((x) => x.status === 200 || x.status === 429) && many.some((x) => x.status === 200 && x.found > 0),
    `every one of them got an answer — the result, or "try again in a moment" (${said}; the slowest ${Math.max(...many.map((x) => x.ms))} ms)`);
  const after = await search();
  expect(after.status === 200 && (await inst.api('GET', '/api/health')).status === 200, `and the next search answers as usual (${after.status})`);

  console.log('== six reads of My day, then a mix of all three, at the same moment ==');
  const read = async (path) => {
    const t = Date.now();
    try { const r = await inst.api('GET', path, { bearer: key }); return { status: r.status, ms: Date.now() - t, ok: r.status === 200 && !!r.json && (!!r.json.sections || !!r.json.projects || Object.keys(r.json).length > 0) }; }
    catch (err) { return { status: 0, ms: Date.now() - t, ok: false }; }
  };
  const answered = (list) => list.every((x) => x.status === 200 || x.status === 429) && list.some((x) => x.ok);
  const days = await Promise.all(Array.from({ length: 6 }, () => read('/api/kb/v1/my-day')));
  expect(state() === 'true false' && answered(days), `My day ×6: the server runs and every one got an answer (${days.map((x) => x.status).join(' ')}; the slowest ${Math.max(...days.map((x) => x.ms))} ms; container ${state()})`);
  const mix = await Promise.all([read('/api/kb/v1/my-day'), read('/api/kb/v1/portfolio'), read('/api/kb/v1/search?q=faktura%20dodavatel'), read('/api/kb/v1/my-day'), read('/api/kb/v1/portfolio')]);
  expect(state() === 'true false' && answered(mix), `My day, the overview and a search together: the same (${mix.map((x) => x.status).join(' ')}; container ${state()})`);
  expect((await read('/api/kb/v1/my-day')).status === 200 && (await inst.api('GET', '/api/health')).status === 200, 'and the instance answers as usual afterwards');
}, { nazev: 'V1-SEARCH-LOAD' });
