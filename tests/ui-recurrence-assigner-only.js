// UI e2e (headless Chrome): the recurrence of a step with somebody else's due date (code analysis 6, S3-01).
//
// Recurrence moves the due date and only its assigner (or the owner of the project) may do that. The server refuses
// it since then — the window must not offer a switch that ends with an error: it says who can, the way the due date
// right above it does. Turning the recurrence OFF is allowed to every editor, but whoever is not the assigner could
// not turn it back on, so the window asks first.
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');

const PETR = 'petr@example.com', JANA = 'jana@example.com';
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const LOCKED = 'Opakování posouvá termín, proto ho zapne nebo změní jen zadavatel (Petr Svoboda).';

H.beh(async () => {
  const inst = await H.startInstance({ slug: 'ui-recurrence-assigner', env: { KB_UVODNI_MAPA: 0, TZ: 'Europe/Prague' } });
  await inst.register(PETR, { full_name: 'Petr Svoboda', name: 'Petr Svoboda' });
  await inst.register(JANA, { full_name: 'Jana Dvořáková', name: 'Jana Dvořáková' });
  const { browser, chyby } = await H.browser();
  const P = await E.clovek(browser, inst, PETR, chyby);
  const J = await E.clovek(browser, inst, JANA, chyby, { appDialogy: false });
  const step = (id, x, data) => ({ id, type: 'goalNode', position: { x, y: 260 }, data: { title: id, status: 'todo', ...data } });
  const map = await E.zalozMapu(inst, P.token, 'Provoz', { edges: [], nodes: [
    { id: 'root', type: 'apexNode', position: { x: 300, y: 0 }, data: { title: 'Provoz', status: 'todo' } },
    step('k1', 0, { title: 'Týdenní report', owner: JANA, deadline: day(2) }), step('k2', 420, { title: 'Bez termínu', owner: JANA }), step('k3', 840, { title: 'Zálohy', deadline: day(3) })] });
  const ok = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`); return r.json; };
  ok(await inst.api('POST', '/api/kb/share', { token: P.token, body: { action: 'share', mapId: map.id, email: JANA, permission: 'edit' } }), 'share');
  ok(await inst.api('POST', '/api/kb/rules/save', { token: P.token, body: { map: map.id, name: 'Opakování Zálohy', node_id: 'k3', trigger: { type: 'node_status_changed', status: 'done' }, conditions: [],
    actions: [{ type: 'set_status', status: 'todo' }, { type: 'set_deadline', advance: 'weekly', days: [1] }] } }), 'rule');
  const rules = async (id) => ((ok(await inst.api('GET', `/api/kb/rules?map=${map.id}`, { token: P.token }), 'rules')).rules || []).filter((r) => r.node_id === id);

  const openStep = async (who, id) => {
    await who.otevriMapu(map.id);
    if (!(await who.otevriDialog(id))) return false;
    await who.page.click('[role="dialog"] [data-cat="assignment"]');
    return who.page.waitForSelector('[role="dialog"] [data-testid="recurrence-switch"]', { timeout: 8000 }).then(() => true).catch(() => false);
  };
  const state = (who) => who.page.evaluate(() => {
    const d = document.querySelector('[role="dialog"]');
    const all = [...d.querySelectorAll('[data-testid^="recurrence-freq-"], [data-testid^="recurrence-day-"], [data-testid="recurrence-every"], [data-testid="recurrence-month-day"]')];
    const name = (e) => e.dataset.testid.replace('recurrence-', '');
    return { live: all.filter((e) => !e.disabled).map(name), dead: all.filter((e) => e.disabled).map(name), said: (d.querySelector('[data-testid="recurrence-locked"]') || {}).innerText || '',
      deadline: (d.querySelector('#deadline') || {}).disabled };
  });
  const dialog = (who) => who.page.evaluate(() => (document.querySelector('[data-testid="potvrzeni-text"]') || {}).innerText || '');
  const answer = async (who, yes) => { await who.page.click(`[data-testid="${yes ? 'potvrzeni-ano' : 'potvrzeni-ne'}"]`); await who.page.waitForSelector('[data-testid="potvrzeni-dialog"]', { hidden: true, timeout: 5000 }).catch(() => {}); };

  console.log('== an editor and a due date set by somebody else ==');
  {
    const sent = [];
    J.page.on('request', (r) => { if (r.method() !== 'GET' && /\/api\/kb\/rules/.test(r.url())) sent.push(`${r.method()} ${r.url().replace(inst.base, '')}`); });
    expect(await openStep(J, 'k1'), 'Jana opens a step whose due date was set by Petr');
    let s = await state(J);
    expect(s.deadline === true && s.live.length === 0 && s.dead.join() === 'freq-none,freq-daily,freq-weekly,freq-monthly', `the due date and the whole switch are locked (live: ${s.live.join(', ') || 'none'})`);
    expect(s.said === LOCKED, `and the window says who can: „${s.said || 'nothing'}“`);
    await J.page.click('[role="dialog"] [data-testid="recurrence-freq-weekly"]').catch(() => {}); await sleep(500);
    expect(sent.length === 0 && (await rules('k1')).length === 0, `a click on „Týdně“ sends nothing (${sent.join(', ') || 'nothing'})`);

    expect(await openStep(J, 'k2'), 'a step without a due date');
    s = await state(J);
    expect(s.dead.length === 0 && s.said === '', `is hers to set (locked: ${s.dead.join(', ') || 'nothing'})`);
    await J.page.click('[role="dialog"] [data-testid="recurrence-freq-daily"]');
    expect(await E.cekej(async () => (await rules('k2')).length === 1, 8000), 'and she turns the recurrence on');

    console.log('== turning off a recurrence she could not turn back on ==');
    expect(await openStep(J, 'k3'), 'a step that repeats by Petr\'s due date');
    s = await state(J);
    expect(s.live.join() === 'freq-none' && s.dead.includes('day-1') && s.dead.includes('every') && s.said === LOCKED, `only „Neopakuje se“ stays live (live: ${s.live.join(', ')})`);
    sent.length = 0;
    await J.page.click('[role="dialog"] [data-testid="recurrence-freq-none"]');
    await J.page.waitForSelector('[data-testid="potvrzeni-dialog"]', { visible: true, timeout: 5000 }).catch(() => {});
    const asked = await dialog(J);
    expect(asked === 'Vypnout opakování úkolu „Zálohy“? Zpátky ho zapne jen zadavatel (Petr Svoboda) nebo vlastník projektu.', `the app asks first: „${asked || 'nothing'}“`);
    if (process.env.SNIMKY) await J.page.screenshot({ path: `${process.env.SNIMKY}/opakovani-vypnout.png` });
    if (asked) await answer(J, false);
    await sleep(500);
    expect(sent.length === 0 && (await rules('k3')).length === 1, '„Zrušit“ keeps the recurrence');
    if (process.env.SNIMKY) await J.page.screenshot({ path: `${process.env.SNIMKY}/opakovani-zamceno.png` });
    await J.page.click('[role="dialog"] [data-testid="recurrence-freq-none"]');
    await J.page.waitForSelector('[data-testid="potvrzeni-dialog"]', { visible: true, timeout: 5000 }).then(() => answer(J, true)).catch(() => {});
    expect(await E.cekej(async () => (await rules('k3')).length === 0, 8000), '„Vypnout“ turns it off');
    s = await state(J);
    expect(s.live.length === 0 && s.said === LOCKED, `and now the switch is locked whole (live: ${s.live.join(', ') || 'none'})`);
  }

  console.log('== the assigner is not asked and nothing is locked ==');
  {
    const questions = [];
    await H.appDialogy(P.page, (d) => { questions.push(d.text); return true; });
    expect(await openStep(P, 'k1'), 'Petr opens the step he assigned');
    let s = await state(P);
    expect(s.dead.length === 0 && s.said === '' && s.deadline === false, `nothing is locked (${s.dead.join(', ') || 'nothing'})`);
    await P.page.click('[role="dialog"] [data-testid="recurrence-freq-weekly"]');
    expect(await E.cekej(async () => (await rules('k1')).length === 1, 8000), 'he turns the recurrence on');
    await sleep(500);
    await P.page.click('[role="dialog"] [data-testid="recurrence-freq-none"]');
    expect(await E.cekej(async () => (await rules('k1')).length === 0, 8000) && questions.length === 0, `and off, without a question (${questions.join(' | ') || 'none'})`);
  }

  const real = chyby.filter((c) => !/favicon|ResizeObserver/.test(c));
  expect(real.length === 0, `the console is clean (${real.slice(0, 2).join(' | ').slice(0, 200) || 'no errors'})`);
}, { nazev: 'UI-RECURRENCE-ASSIGNER-ONLY' });
