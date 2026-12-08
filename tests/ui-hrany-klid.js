// UI e2e: an open map AT REST moves no edge (whole-app analysis 5, wave 5 "speed", 4 Dec 2026).
//
// Until now the edges to overdue tasks ran all the time. One running edge is enough to keep the browser
// repainting the canvas 60 times a second (measured on 61 tasks: 8 overdue edges cost ~20 % of the main thread,
// with them at rest 1 %), so the calm canvas of v1.10 saved almost nothing on a map with a single overdue task.
// Now an overdue edge runs for a few seconds after it appears and then rests (LATE_EDGES in GoalMapEditor.jsx,
// the rules in index.css). What this suite holds:
//   1) right after the map opens the overdue edge RUNS — the signal is still there — and its run is finite;
//   2) a few seconds later NO edge animation is running: nothing endless is left on the canvas;
//   3) the pointer on an edge (overdue or not) sets it running, and it stops when the pointer leaves;
//   4) a selected edge runs with the pointer elsewhere;
//   5) a task that became overdue meanwhile gets its few seconds in a map opened afterwards (the live case,
//      the same open canvas, is not covered here);
//   6) with the system's "reduce motion" no edge ever moves, not even under the pointer.
// The suite reads the animations themselves (document.getAnimations()), not only the computed style: a finite
// animation that has ended still has `animation-play-state: running` in the style.
const H = require('./_harness');
const { expect, sleep } = H;

const day = (shift) => new Date(Date.now() + shift * 86400000).toISOString().slice(0, 10);
const node = (id, title, x, extra) => ({ id, type: 'goalNode', position: { x: x * 2.2, y: 520 },
  data: Object.assign({ title, status: 'todo', description: '', collapsed: false, color: '', nodeType: 'normal', goalType: '', apexText: '', deadline: '', owner: '' }, extra) });
const MAP = {
  title: 'Edges at rest',
  nodes: [
    { id: 'R', type: 'apexNode', position: { x: 990, y: 0 }, data: { nodeType: 'apex', apexText: 'Top', title: '', status: 'todo' } },
    node('plain', 'Plain task', 0),
    node('done', 'Done task', 300, { status: 'done' }),
    node('late', 'Overdue task', 600, { deadline: day(-3) }),
    node('late2', 'Second overdue task', 900, { deadline: day(-9) }),
  ],
  edges: [
    { id: 'e-plain', source: 'R', target: 'plain' }, { id: 'e-done', source: 'R', target: 'done' },
    { id: 'e-late', source: 'R', target: 'late' }, { id: 'e-late2', source: 'R', target: 'late2' },
  ],
};

// the edge animations as the browser runs them: per edge id → { state, iterations }
const edgeAnimations = (page) => page.evaluate(() => {
  const out = {};
  for (const a of document.getAnimations()) {
    const el = a.effect && a.effect.target; const g = el && el.closest && el.closest('.react-flow__edge');
    if (!g || !el.classList.contains('react-flow__edge-path')) continue;
    out[g.getAttribute('data-id')] = { state: a.playState, iterations: a.effect.getComputedTiming().iterations };
  }
  return out;
});
const running = (anims) => Object.keys(anims).filter((id) => anims[id].state === 'running');
// a point on the edge's last stretch, just before its target: the centre of the bounding box is not on a bent
// line, and the middle of the length lies on the stretch the edges of one parent share (another edge is on top)
const pointOn = (page, id) => page.evaluate((eid) => {
  const p = document.querySelector(`.react-flow__edge[data-id="${eid}"] .react-flow__edge-path`);
  if (!p) return null;
  const b = p.getPointAtLength(p.getTotalLength() - 25); const m = p.getScreenCTM();
  return { x: b.x * m.a + b.y * m.c + m.e, y: b.x * m.b + b.y * m.d + m.f };
}, id);
const dashOffset = (page, id) => page.evaluate((eid) => getComputedStyle(document.querySelector(`.react-flow__edge[data-id="${eid}"] .react-flow__edge-path`)).strokeDashoffset, id);
// does the edge really move? two readings of the dash offset 130 ms apart (not a multiple of the 200/500 ms round)
const moves = async (page, id) => { const a = await dashOffset(page, id); await sleep(130); const b = await dashOffset(page, id); return a !== b; };

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-hrany-klid', env: { TZ: 'Europe/Prague' } });
  await inst.register('edges@example.com', { name: 'Edges' });
  const T = await inst.login('edges@example.com');
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: T, body: MAP })).json;
  expect(!!map.id, `the map is created (${map.id})`);

  const { page, chyby: errors, novaStranka: newPage } = await H.browser({ viewport: { width: 1920, height: 1000 } });
  const open = async (p) => {
    await p.evaluateOnNewDocument((tk) => { localStorage.setItem('pocketbase_auth', JSON.stringify({ token: tk, record: {} })); localStorage.setItem('kb-lang', 'en'); }, T);
    await p.goto(`${inst.base}/map/${map.id}`, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => document.querySelectorAll('.react-flow__edge').length >= 4, { timeout: 45000 });
    await p.mouse.move(5, 5);
  };

  console.log('== right after the map opens ==');
  await open(page);
  await sleep(600);
  let anims = await edgeAnimations(page);
  expect(Object.keys(anims).length === 3 && !anims['e-done'], `three unfinished edges carry the dashes, the finished one is a plain line (${Object.keys(anims).join(', ')})`);
  expect(anims['e-late'] && anims['e-late'].state === 'running' && anims['e-late2'] && anims['e-late2'].state === 'running',
    `the overdue edges run when the map opens (${JSON.stringify(anims['e-late'])})`);
  expect(await moves(page, 'e-late'), 'and the dashes really travel');
  expect(anims['e-plain'] && anims['e-plain'].state === 'paused', `the edge to a plain unfinished task rests (${anims['e-plain'] && anims['e-plain'].state})`);
  expect(anims['e-late'] && Number.isFinite(anims['e-late'].iterations), `the run of an overdue edge is finite (${anims['e-late'] && anims['e-late'].iterations} rounds)`);

  console.log('== a few seconds later: the canvas is at rest ==');
  await sleep(7500);
  anims = await edgeAnimations(page);
  expect(running(anims).length === 0, `no edge animation is running (running: ${running(anims).join(', ') || 'none'})`);
  const endless = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getComputedTiming().iterations === Infinity
    && a.effect.target && a.effect.target.closest && a.effect.target.closest('.react-flow__edges')).length);
  expect(endless === 0, `nothing endless runs among the edges (${endless})`);
  expect(!(await moves(page, 'e-late')), 'the overdue edge stands still');
  const look = await page.evaluate(() => { const p = document.querySelector('.react-flow__edge[data-id="e-late"] .react-flow__edge-path'); const cs = getComputedStyle(p); return { dash: cs.strokeDasharray, offset: cs.strokeDashoffset }; });
  expect(look.dash !== 'none' && parseFloat(look.offset) === 0, `it keeps its dashes and stopped at the end of a round (dashes ${look.dash}, offset ${look.offset})`);

  console.log('== under the pointer and selected ==');
  const late = await pointOn(page, 'e-late');
  const plain = await pointOn(page, 'e-plain');
  expect(!!late && !!plain, 'both edges are on the canvas');
  await page.mouse.move(late.x, late.y);
  await sleep(300);
  expect(await moves(page, 'e-late'), 'the pointer on a rested overdue edge sets it running again');
  await sleep(6500);
  expect(await moves(page, 'e-late'), 'and it keeps running as long as the pointer stays (longer than the first run)');
  await page.mouse.move(5, 5);
  await sleep(400);
  expect(!(await moves(page, 'e-late')), 'it stops when the pointer leaves');
  await page.mouse.move(plain.x, plain.y);
  await sleep(300);
  expect(await moves(page, 'e-plain'), 'the pointer sets a plain unfinished edge running too');
  await page.mouse.move(5, 5);
  await sleep(400);
  expect(!(await moves(page, 'e-plain')), 'and it rests again');
  await page.mouse.click(late.x, late.y);
  await page.mouse.move(5, 5);
  await sleep(500);
  expect(await page.evaluate(() => document.querySelector('.react-flow__edge[data-id="e-late"]').classList.contains('selected')), 'a click selects the overdue edge');
  expect(await moves(page, 'e-late'), 'a selected edge runs with the pointer elsewhere');
  await page.keyboard.press('Escape');
  await page.mouse.click(40, 500);
  await sleep(500);
  expect(running(await edgeAnimations(page)).length === 0, 'with the selection gone the canvas is at rest again');

  console.log('== a task became overdue; the map is opened afterwards ==');
  // the deadline is moved into the past by a direct write; a map opened afterwards must give the edge its run
  const became = await page.evaluate(async (mapId, tk, d) => {
    const r = await fetch(`/api/collections/goalmaps/records/${mapId}`, { headers: { Authorization: tk } }); const m = await r.json();
    const nodes = m.nodes.map((n) => (n.id === 'plain' ? { ...n, data: { ...n.data, deadline: d } } : n));
    const w = await fetch(`/api/collections/goalmaps/records/${mapId}`, { method: 'PATCH', headers: { Authorization: tk, 'Content-Type': 'application/json' }, body: JSON.stringify({ nodes, base_updated: m.updated }) });
    return w.status;
  }, map.id, T, day(-1));
  expect(became === 200, `the deadline of the plain task moved into the past on the server (${became})`);
  const page2 = await newPage();
  await open(page2);
  await sleep(600);
  anims = await edgeAnimations(page2);
  expect(anims['e-plain'] && anims['e-plain'].state === 'running', `the edge that became overdue runs in a map opened afterwards (${anims['e-plain'] && anims['e-plain'].state})`);
  await page2.close();

  console.log('== the system asks for less motion ==');
  const calm = await newPage();
  await calm.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await open(calm);
  await sleep(600);
  anims = await edgeAnimations(calm);
  expect(Object.keys(anims).length === 0, `no edge has an animation at all (${Object.keys(anims).join(', ') || 'none'})`);
  const lateCalm = await pointOn(calm, 'e-late');
  await calm.mouse.move(lateCalm.x, lateCalm.y);
  await sleep(300);
  expect(!(await moves(calm, 'e-late')) && Object.keys(await edgeAnimations(calm)).length === 0, 'not even under the pointer');
  const colour = await calm.evaluate(() => { const probe = document.createElement('span'); document.body.appendChild(probe); probe.style.color = 'hsl(var(--canvas-edge-late))'; const want = getComputedStyle(probe).color; probe.remove();
    const cs = getComputedStyle(document.querySelector('.react-flow__edge[data-id="e-late"] .react-flow__edge-path')); return { want, stroke: cs.stroke, dash: cs.strokeDasharray }; });
  expect(colour.stroke === colour.want && colour.dash !== 'none', `the overdue edge still says so by its colour and dashes (${colour.stroke}, ${colour.dash})`);
  await calm.close();

  expect(errors.length === 0, `the console is clean (${errors.length}${errors.length ? ': ' + errors[0].slice(0, 140) : ''})`);
}, { nazev: 'UI-HRANY-KLID' });
