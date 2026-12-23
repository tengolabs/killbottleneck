// UI e2e (headless Chrome): the project overview (Dashboard pokroku) counts tasks, not the goal of the
// project and not the notes (code analysis 6, F1-05).
//
// "Pillar = a first-level task under the goal of the project" (docs, dashboard-a-zmeny). The overview
// looked for the pillars only when the map had a single card without a parent; one yellow note — or one
// loose card — was enough and the block showed "the whole project 50 %" and "Bez názvu 0 %" instead of
// the steps. The breakdown by owner counted the goal and every note as an unassigned task, so its sum
// never matched "z N úkolů" above it.
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');

const ANNA = 'anna@example.com';
const PETR = 'petr@example.com';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-overview-counts', env: { KB_UVODNI_MAPA: 0, TZ: 'Europe/Prague' } });
  await inst.register(ANNA, { name: 'Anna Nová' });
  await inst.register(PETR, { name: 'Petr Starý' });
  const { browser, chyby } = await H.browser();
  const A = await E.clovek(browser, inst, ANNA, chyby, { viewport: { width: 1280, height: 1400 } });

  const goal = { id: 'apex', type: 'apexNode', position: { x: 300, y: 0 }, data: { nodeType: 'apex', apexText: 'Otevření kavárny', title: 'Otevření kavárny', status: 'todo' } };
  const step = (id, title, data = {}) => ({ id, type: 'goalNode', position: { x: 0, y: 260 }, data: { title, status: 'todo', ...data } });
  const note = { id: 'note1', type: 'note', position: { x: 800, y: 0 }, data: { text: 'Zavolat hygieně', nodeType: 'note' } };
  const steps = [step('a', 'Prostory', { status: 'done', owner: PETR }), step('b', 'Vybavení', { owner: PETR }), step('c', 'Povolení')];
  const under = (...ids) => ids.map((i) => ({ id: `e-${i}`, source: 'apex', target: i }));
  const newMap = async (title, nodes, edges) => (await inst.api('POST', '/api/collections/goalmaps/records', { token: A.token, body: { title, nodes, edges } })).json.id;

  // what the overview says: the pillars, the breakdown by owner, the counts at the top
  const read = async (id) => {
    await A.page.goto(`${inst.base}/map/${id}?view=dashboard`, { waitUntil: 'networkidle2' });
    await A.page.waitForFunction(() => /Rozpad podle vlastníka/.test(document.body.innerText), { timeout: 15000 }).catch(() => {});
    await sleep(500);
    return A.page.evaluate(() => {
      const block = (title) => { const h = [...document.querySelectorAll('h3')].find((x) => x.innerText.trim() === title); return h ? h.parentElement : null; };
      const pillars = block('Pokrok podle pilířů'); const owners = block('Rozpad podle vlastníka');
      return {
        pillars: pillars ? [...pillars.querySelectorAll('.space-y-1')].map((x) => x.innerText.replace(/\s+/g, ' ').trim()) : [],
        owners: owners ? [...owners.querySelectorAll('.space-y-2 > div')].map((x) => { const p = x.querySelectorAll('p'); return `${p[0].innerText.trim()}: ${(p[1].innerText.match(/\d+/) || ['?'])[0]}`; }) : [],
        total: Number((document.body.innerText.match(/z (\d+) úkol/) || [])[1] || 0),
        overall: (document.body.innerText.match(/Celkové splnění\s+(\d+)\s*%/) || [])[1] || '',
      };
    });
  };
  const sum = (o) => o.owners.reduce((n, x) => n + Number(x.split(': ').pop()), 0);
  const wanted = ['Prostory 100%', 'Vybavení 0%', 'Povolení 0%'];
  const check = (o, name) => {
    expect(o.pillars.join(' | ') === wanted.join(' | '), `${name}: the pillars are the steps under the goal (${o.pillars.join(' | ') || 'none'})`);
    expect(!o.owners.some((x) => /^Otevření/.test(x)) && sum(o) === o.total, `${name}: the breakdown by owner adds up to the count above it (${o.owners.join(', ')} × „z ${o.total} úkolů“)`);
  };

  console.log('== only the goal and its steps ==');
  const plain = await read(await newMap('Otevření kavárny', [goal, ...steps], under('a', 'b', 'c')));
  check(plain, 'without a note');
  expect(plain.owners.includes('Nepřiřazeno: 1') && plain.owners.includes('Petr Starý: 2'), `the goal of the project is nobody's unassigned task (${plain.owners.join(', ')})`);

  console.log('== with a yellow note ==');
  const withNote = await newMap('Otevření kavárny', [goal, ...steps, note], under('a', 'b', 'c'));
  const n = await read(withNote);
  check(n, 'with a note');
  expect(JSON.stringify(n) === JSON.stringify(plain), 'the note changes nothing in the overview');
  if (process.env.SNIMKY) {
    await A.page.screenshot({ path: `${process.env.SNIMKY}-pc.png`, fullPage: false });
    await A.page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 }); await read(withNote);
    await A.page.evaluate(() => { const h = [...document.querySelectorAll('h3')].find((x) => x.innerText.trim() === 'Pokrok podle pilířů'); if (h) h.scrollIntoView({ block: 'start' }); }); await sleep(400);
    await A.page.screenshot({ path: `${process.env.SNIMKY}-telefon.png` });
    await A.page.setViewport({ width: 1280, height: 1400 });
  }

  console.log('== the note stored FIRST in the map (added by the API) ==');
  const first = await read(await newMap('Otevření kavárny', [note, goal, ...steps], under('a', 'b', 'c')));
  check(first, 'note first');
  expect(first.overall === plain.overall && plain.overall === '33', `the overall percentage is that of the project, not of the note (${first.overall || '?'} % × ${plain.overall} %)`);

  console.log('== with a loose card (nobody has connected it yet) ==');
  const loose = await read(await newMap('Otevření kavárny', [goal, ...steps, step('x', 'Volná karta')], under('a', 'b', 'c')));
  check(loose, 'with a loose card');
  expect(loose.total === 4 && loose.owners.includes('Nepřiřazeno: 2'), `the loose card is a task like any other (${loose.owners.join(', ')} × z ${loose.total})`);

  console.log('== an older map without a goal keeps its overview ==');
  const old = await read(await newMap('Bez cíle', [step('r1', 'První větev', { status: 'done' }), step('r2', 'Druhá větev'), note], []));
  expect(old.pillars.join(' | ') === 'První větev 100% | Druhá větev 0%', `its top cards are the pillars, the note is not (${old.pillars.join(' | ') || 'none'})`);

  const real = chyby.filter((c) => !/favicon|ResizeObserver/.test(c));
  expect(real.length === 0, `the console is clean (${real.slice(0, 2).join(' | ').slice(0, 200) || 'no errors'})`);
}, { nazev: 'UI-OVERVIEW-COUNTS' });
