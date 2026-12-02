// One key of the day (whole-app analysis 5, package 7 "Den", variant D-B; findings x10-1, x10-2).
//
// The promise: "today is the same day everywhere — after midnight, on the phone and in another
// time zone". What this suite holds:
//  1) a device one day AHEAD of / BEHIND the instance: My day, Organisation, the health of a process,
//     the stagnation of a map and the DATA functions of the assistant (a forged "model" that only
//     returns tool calls — no language model) all answer in the day of the device, with the same
//     numbers. The day travels in ONE header (X-KB-Day) instead of four hand-written `?today=`;
//  2) the header is user input: a value that is not a real day, or is more than one day away from
//     the day of the instance, is ignored and the day of the instance applies. API keys are not
//     touched by the header at all; an explicit `?today=` keeps working (older app shells, agents);
//  3) what runs without a person stays on the day of the instance: the deadline notices say the
//     same after any number of requests with a shifted header (and the header never leaks into
//     the next request);
//  4) an open page crosses midnight: the phone version (Today) and Organisation switch to the new
//     day by themselves — the clock of the page is forged, never "now − 86 400 s" (wrong on the
//     day the clocks change);
//  5) the source: the key of a day is put together in ONE module on each side.
//
// Mutation proof (each made the suite red, then reverted by hand): helpers.js dayFromRequest → "" (1);
// acceptedUserDay without the ±1 day check (2); withUserDay without clearing (3); useTodayKey taken
// out of lite/LiteApp.jsx and pages/Organizace.jsx (4); pb.beforeSend removed from api/pb.js (4).
//
// Run: KB_TEST_IMAGE=<image> node tests/one-day-key.js
const fs = require('fs');
const path = require('path');
const H = require('./_harness');
const { expect, sleep } = H;

const TZ = 'Europe/Prague';
// the day of the instance, computed in ITS zone (the machine running the suite may live elsewhere)
const instanceDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
// calendar arithmetic on a plain day — UTC, so a daylight-saving change cannot swallow a day
const shift = (day, n) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const weekdayCs = (day) => ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'][new Date(day + 'T00:00:00Z').getUTCDay()];

const ADMIN = 'vedouci@example.com';
const T_YESTERDAY = 'TERMIN-VCERA-XYZ', T_TODAY = 'TERMIN-DNES-XYZ', T_TOMORROW = 'TERMIN-ZITRA-XYZ';

// the forged model: answers from a queue, remembers what it was sent
const queue = [];
const calls = [];
const toolCall = (name, args) => ({ tool_calls: [{ function: { name, arguments: args || {} } }] });
const mockHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end('{"models":[{"name":"m-a"}]}'); return; }
  if (!req.url.startsWith('/api/chat')) { res.statusCode = 404; res.end('{}'); return; }
  calls.push(JSON.parse(body));
  const o = queue.shift() || { content: '(queue empty)' };
  const message = { role: 'assistant', content: o.content || '' };
  if (o.tool_calls) message.tool_calls = o.tool_calls;
  res.end(JSON.stringify({ message, prompt_eval_count: 100, eval_count: 20, done: true }));
};

H.beh(async () => {
  const D0 = instanceDay();
  const hoursToMidnight = 24 - Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(new Date()));
  if (hoursToMidnight <= 0) { H.preskoceno('less than an hour to midnight of the instance — the day would change under the suite'); return; }
  const DAYS = { behind: shift(D0, -1), same: D0, ahead: shift(D0, 1) };
  // what each device day must see: three steps of mine with deadlines yesterday / today / tomorrow of the instance
  const EXPECTED = {
    behind: { overdue: 0, today: 1, tomorrow: 1, todayTitle: T_YESTERDAY },
    same: { overdue: 1, today: 1, tomorrow: 1, todayTitle: T_TODAY },
    ahead: { overdue: 2, today: 1, tomorrow: 0, todayTitle: T_TOMORROW },
  };

  const mock = await H.httpMock(mockHandler);
  const inst = await H.startInstance({ slug: 'one-day-key', addHostGateway: true,
    env: { TZ, KB_UVODNI_MAPA: 0, KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_AI_MAX_PER_HOUR: 600, KB_NOTIFY_COALESCE_MIN: 0 } });
  await inst.register(ADMIN, { name: 'Vedoucí' });
  const A = await inst.login(ADMIN);
  const node = (id, title, deadline, y) => ({ id, type: 'goalNode', position: { x: 0, y }, data: { title, status: 'todo', owner: ADMIN, deadline } });
  const map = (await inst.api('POST', '/api/collections/goalmaps/records', { token: A, body: {
    title: 'Projekt Den', nodes: [
      { id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', apexText: 'Projekt Den', title: 'Projekt Den', status: 'todo' } },
      node('n1', T_YESTERDAY, DAYS.behind, 200), node('n2', T_TODAY, DAYS.same, 320), node('n3', T_TOMORROW, DAYS.ahead, 440),
    ], edges: ['n1', 'n2', 'n3'].map((id) => ({ id: 'e-' + id, source: 'root', target: id })) } })).json;
  expect(!!map.id, `project with deadlines ${DAYS.behind} / ${DAYS.same} / ${DAYS.ahead} created (instance day ${D0}, ${TZ})`);
  const share = await inst.api('POST', '/api/kb/share', { token: A, body: { mapId: map.id, action: 'set_team_access', access: 'read' } });
  expect(share.status === 200, `the project is a team project, so Organisation counts it (${share.status})`);
  const key = (await inst.api('POST', '/api/kb/api-keys', { token: A, body: { label: 'agent', scope: 'read' } })).json.token;

  const withDay = (day) => (day === null ? {} : { 'X-KB-Day': day });
  const get = (p, day, extra) => inst.api('GET', p, Object.assign({ token: A, headers: withDay(day) }, extra || {}));
  const titles = (json, section) => ((json && json.sections && json.sections[section]) || []).map((it) => it.title);
  // one data function of the assistant: the forged model calls the tool, the text the tool returned is read back
  const tool = async (name, args, day) => {
    queue.length = 0; calls.length = 0;
    queue.push(toolCall(name, args), toolCall(name, args), { content: 'done' }, { content: 'done' });
    const r = await inst.api('POST', '/api/kb/chat', { token: A, headers: withDay(day), body: { message: 'one-day-key: ' + name } });
    const withTool = calls.slice().reverse().find((b) => (b.messages || []).some((m) => m.role === 'tool')) || {};
    const results = (withTool.messages || []).filter((m) => m.role === 'tool').map((m) => String(m.content || ''));
    const system = String((((calls[0] || {}).messages || [])[0] || {}).content || '');
    return { status: r.status, text: results.find((x) => !/^Already read/.test(x)) || results[0] || '', system };
  };
  const sectionCount = (text, label) => { const m = text.match(new RegExp('(?:^|\\n)' + label + ' \\((\\d+)\\):')); return m ? Number(m[1]) : 0; };

  for (const [name, day] of Object.entries(DAYS)) {
    const E = EXPECTED[name];
    console.log(`== device ${name === 'same' ? 'on the same day as' : 'one day ' + name} the instance: X-KB-Day ${day} ==`);
    // the old way (an explicit ?today=) is the reference for the numbers
    const ref = (await get(`/api/kb/my-day?today=${day}`, null)).json;
    expect(ref.counts.overdue === E.overdue && ref.counts.today === E.today && ref.counts.tomorrow === E.tomorrow,
      `reference ?today=${day}: overdue ${ref.counts.overdue} / today ${ref.counts.today} / tomorrow ${ref.counts.tomorrow} (expected ${E.overdue} / ${E.today} / ${E.tomorrow})`);

    const md = (await get('/api/kb/my-day', day)).json;
    expect(md.today === day, `My day with the header answers in the day of the device (${md.today})`);
    expect(JSON.stringify(md.counts) === JSON.stringify(ref.counts) && titles(md, 'today').join() === E.todayTitle,
      `My day: the same numbers as the reference, "today" = ${titles(md, 'today').join()} (expected ${E.todayTitle})`);

    const pfRef = (await get(`/api/kb/portfolio?today=${day}`, null)).json;
    const pf = (await get('/api/kb/portfolio', day)).json;
    expect(pf.today === day && pf.counts.overdue === E.overdue && pf.counts.overdue === pfRef.counts.overdue,
      `Organisation: day ${pf.today}, overdue ${pf.counts.overdue} (expected ${day}, ${E.overdue})`);

    const ph = (await get(`/api/kb/process-health?map=${map.id}`, day)).json;
    const ma = (await get(`/api/kb/map-activity?map=${map.id}`, day)).json;
    expect(ph.today === day && ma.today === day, `health of the process and stagnation of the map: day ${ph.today} / ${ma.today}`);

    const myDay = await tool('get_my_day', {}, day);
    expect(myDay.status === 200 && sectionCount(myDay.text, 'PO TERMÍNU') === E.overdue && sectionCount(myDay.text, 'DNES') === E.today,
      `assistant get_my_day: PO TERMÍNU ${sectionCount(myDay.text, 'PO TERMÍNU')}, DNES ${sectionCount(myDay.text, 'DNES')} (expected ${E.overdue}, ${E.today})`);
    expect(new RegExp(`DNES \\(1\\):\\n- ${E.todayTitle}`).test(myDay.text), `assistant get_my_day: "today" is ${E.todayTitle}`);
    expect(myDay.system.includes(`Dnes je ${day} (${weekdayCs(day)})`) && myDay.system.includes(`${weekdayCs(shift(day, 1))} ${shift(day, 1)}`),
      `the model is told "Dnes je ${day} (${weekdayCs(day)})" and the following days from it (${(myDay.system.match(/Dnes je[^\n]{0,60}/) || ['—'])[0]})`);

    const week = await tool('get_week_review', {}, day);
    const weekOverdue = Number((week.text.match(/Overdue \((\d+)\)/) || [0, 0])[1]);
    expect(weekOverdue === E.overdue, `assistant get_week_review: Overdue ${weekOverdue} (expected ${E.overdue})`);

    const person = await tool('get_person_work', { person: ADMIN }, day);
    expect(Number((person.text.match(/overdue (\d+)\)/) || [0, -1])[1]) === E.overdue, `assistant get_person_work: overdue ${(person.text.match(/overdue (\d+)\)/) || [0, '—'])[1]} (expected ${E.overdue})`);

    const portfolio = await tool('get_portfolio', {}, day);
    expect(portfolio.text.includes(`Portfolio as of ${day}`) && new RegExp(`\\b${E.overdue} overdue`).test(portfolio.text),
      `assistant get_portfolio: "${(portfolio.text.match(/Portfolio as of[^,]*,[^.]*/) || ['—'])[0].slice(0, 120)}" (expected day ${day}, ${E.overdue} overdue)`);

    const risks = await tool('map_risks', { map_id: 'Projekt Den' }, day);
    expect(risks.text.includes(`risks as of ${day}`), `assistant map_risks: "${(risks.text.match(/risks as of \S+/) || ['—'])[0]}" (expected ${day})`);
  }

  console.log('== the header is user input: nonsense is ignored, the day of the instance applies ==');
  const base = (await get('/api/kb/my-day', null)).json;
  expect(base.today === D0, `without the header: the day of the instance (${base.today})`);
  for (const bad of ['nonsense', '2026-13-45', '2026-02-30', shift(D0, 2), shift(D0, -2), shift(D0, 400), `${DAYS.ahead}T00:00:00`, `${DAYS.ahead} `.repeat(40), '0000-00-00', '1']) {
    const r = await get('/api/kb/my-day', bad);
    const p = await get('/api/kb/portfolio', bad);
    expect(r.status === 200 && r.json.today === D0 && JSON.stringify(r.json.counts) === JSON.stringify(base.counts) && p.json.today === D0,
      `X-KB-Day "${bad.slice(0, 24)}" → ignored, My day and Organisation stay on ${D0} (${r.status}, ${r.json && r.json.today}, ${p.json && p.json.today})`);
  }
  const badTool = await tool('get_my_day', {}, shift(D0, 5));
  expect(sectionCount(badTool.text, 'PO TERMÍNU') === EXPECTED.same.overdue && badTool.system.includes(`Dnes je ${D0} `), 'the assistant with a header five days ahead answers in the day of the instance');

  console.log('== API keys and agents: the header changes nothing, ?today= keeps working ==');
  let r = await inst.api('GET', '/api/kb/v1/portfolio', { bearer: key, headers: withDay(DAYS.ahead) });
  expect(r.status === 200 && r.json.today === D0 && r.json.counts.overdue === EXPECTED.same.overdue, `v1 portfolio with the header of a device a day ahead: still ${r.json && r.json.today}, overdue ${r.json && r.json.counts && r.json.counts.overdue}`);
  r = await inst.api('GET', `/api/kb/v1/portfolio?today=${shift(D0, 3)}`, { bearer: key });
  expect(r.status === 200 && r.json.today === shift(D0, 3) && r.json.counts.overdue === 3, `v1 portfolio?today=+3 days: explicit day taken as before (${r.json && r.json.today}, overdue ${r.json && r.json.counts && r.json.counts.overdue})`);
  r = await get(`/api/kb/my-day?today=${shift(D0, 3)}`, DAYS.behind);
  expect(r.json.today === shift(D0, 3), `an explicit ?today= wins over the header (older app shells keep working) (${r.json.today})`);
  r = await fetch(`${inst.base}/api/kb/my-day`, { method: 'OPTIONS', headers: { Origin: 'https://localhost', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization,x-kb-day' } });
  expect(/x-kb-day/i.test(r.headers.get('access-control-allow-headers') || ''), `the cross-origin preflight of the app shell allows the header (${r.headers.get('access-control-allow-headers')})`);

  console.log('== without a person the day of the instance stays: nothing leaks from a request, notices count by the instance ==');
  let leaked = 0;
  for (let i = 0; i < 12; i++) {
    await tool('get_my_day', {}, DAYS.ahead);
    const [a, b, c] = await Promise.all([get('/api/kb/my-day', null), get('/api/kb/portfolio', null), tool('get_my_day', {}, null)]);
    if (a.json.today !== D0 || b.json.today !== D0 || sectionCount(c.text, 'PO TERMÍNU') !== EXPECTED.same.overdue) leaked++;
  }
  expect(leaked === 0, `12× a chat turn a day ahead followed by requests without the header: the day of the instance every time (${leaked} leaks)`);
  const ST = await inst.superuser();
  await tool('get_my_day', {}, DAYS.ahead);
  r = await inst.api('POST', '/api/kb/run-deadline-notices', { token: ST, headers: withDay(DAYS.ahead) });
  const notes = (await inst.api('GET', `/api/collections/notifications/records?perPage=50&sort=-created`, { token: A })).json.items || [];
  const texts = notes.map((n) => n.text);
  expect(r.status === 200 && texts.some((t) => /Máte 1 úkol po termínu/.test(t)) && texts.some((t) => /Máte 1 úkol s termínem dnes/.test(t)) && !texts.some((t) => /2 úkoly po termínu/.test(t)),
    `deadline notices count by the day of the instance: ${JSON.stringify(texts).slice(0, 220)}`);

  console.log('== the screens: a device a day ahead says the same as the assistant; an open page crosses midnight ==');
  const { browser, chyby } = await H.browser();
  const DAY_MS = 24 * 3600 * 1000;
  const openPage = async (viewport, shiftMs) => {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    // the clock of the page can be moved (the pattern of ui-chyby4-ukoly.js)
    await page.evaluateOnNewDocument((ms) => {
      const Real = Date;
      window.__clockShift = ms;
      class Shifted extends Real {
        constructor(...a) { if (a.length === 0) super(Real.now() + window.__clockShift); else super(...a); }
        static now() { return Real.now() + window.__clockShift; }
      }
      window.Date = Shifted;
    }, shiftMs);
    return page;
  };
  const login = async (page) => {
    await page.goto(`${inst.base}/login`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('#email');
    await page.type('#email', ADMIN); await page.type('#password', H.PW);
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), page.click('button[type="submit"]')]);
    await sleep(1200);
  };
  const bodyText = (page) => page.evaluate(() => document.body.innerText || '');
  const waitText = async (page, re, what) => { try { await H.waitFor(async () => re.test(await bodyText(page)), { timeout: 12000, popis: what }); return true; } catch { return false; } };
  const homeOverdue = (page) => page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /^Po termínu/.test((x.innerText || '').trim()));
    return b ? Number(((b.innerText || '').match(/(\d+)/) || [])[1]) : null;
  });
  const orgOverdue = (page) => page.evaluate(() => { const el = document.querySelector('[data-testid="organizace-kpi-overdue-n"]'); return el ? Number((el.innerText || '').trim()) : null; });
  const liteOverdue = async (page) => { const m = (await bodyText(page)).match(/PO TERMÍNU\s*\(?(\d+)\)?/i); return m ? Number(m[1]) : 0; };
  const moveToNextDay = (page) => page.evaluate((ms) => { window.__clockShift += ms; window.dispatchEvent(new Event('focus')); }, DAY_MS);

  // desktop, the clock of the device a day ahead from the start
  const sent = [];
  const desk = await openPage({ width: 1400, height: 900 }, DAY_MS);
  desk.on('request', (rq) => { const u = rq.url(); if (/\/api\/kb\/(my-day|portfolio)/.test(u)) sent.push({ url: u, day: rq.headers()['x-kb-day'] || '' }); });
  await login(desk);
  await desk.goto(`${inst.base}/`, { waitUntil: 'networkidle2' });
  await sleep(1500);
  const E1 = EXPECTED.ahead;
  expect(await homeOverdue(desk) === E1.overdue, `Home, device a day ahead: "Po termínu ${await homeOverdue(desk)}" (expected ${E1.overdue} — the assistant said ${E1.overdue} above)`);
  expect(await waitText(desk, new RegExp(weekdayCs(DAYS.ahead), 'i'), 'weekday'), `Home says the day of the device (${weekdayCs(DAYS.ahead)})`);
  await desk.goto(`${inst.base}/organizace`, { waitUntil: 'networkidle2' });
  await sleep(1500);
  expect(await orgOverdue(desk) === E1.overdue, `Organisation, device a day ahead: overdue ${await orgOverdue(desk)} (expected ${E1.overdue})`);
  const myDayCalls = sent.filter((s) => /my-day/.test(s.url)), orgCalls = sent.filter((s) => /portfolio/.test(s.url));
  expect(myDayCalls.length > 0 && orgCalls.length > 0 && sent.every((s) => s.day === DAYS.ahead && !/[?&]today=/.test(s.url)),
    `the client sends its day in the header (${DAYS.ahead}) and no ?today= (${myDayCalls.length} + ${orgCalls.length} requests; ${JSON.stringify(sent.find((s) => s.day !== DAYS.ahead || /today=/.test(s.url)) || 'all fine').slice(0, 140)})`);
  await desk.close();

  // Organisation open over midnight: starts on the day of the instance, the clock then moves a day on
  const org = await openPage({ width: 1400, height: 900 }, 0);
  await org.goto(`${inst.base}/organizace`, { waitUntil: 'networkidle2' });
  await sleep(1500);
  expect(await orgOverdue(org) === EXPECTED.same.overdue && new RegExp(weekdayCs(D0), 'i').test(await bodyText(org)), `Organisation before midnight: overdue ${await orgOverdue(org)}, ${weekdayCs(D0)}`);
  await moveToNextDay(org);
  let moved = true;
  try { await H.waitFor(async () => (await orgOverdue(org)) === EXPECTED.ahead.overdue, { timeout: 12000, popis: 'Organisation after midnight' }); } catch { moved = false; }
  expect(moved, `Organisation left open over midnight re-reads by itself: overdue ${EXPECTED.same.overdue} → ${await orgOverdue(org)} (expected ${EXPECTED.ahead.overdue})`);
  expect(await waitText(org, new RegExp(weekdayCs(DAYS.ahead), 'i'), 'weekday'), `and its heading says the new day (${weekdayCs(DAYS.ahead)})`);
  await org.close();

  // the phone version: starts a day behind → (midnight) → the day of the instance → (midnight) → a day ahead
  const phone = await openPage({ width: 390, height: 844, isMobile: true, hasTouch: true }, -DAY_MS);
  await phone.goto(`${inst.base}/lite`, { waitUntil: 'networkidle2' });
  await sleep(1500);
  expect(phone.url().includes('/lite'), `the phone version is open (${phone.url().replace(inst.base, '')})`);
  expect(await liteOverdue(phone) === EXPECTED.behind.overdue && (await bodyText(phone)).includes(T_YESTERDAY) && new RegExp(weekdayCs(DAYS.behind), 'i').test(await bodyText(phone)),
    `phone, device a day behind: overdue ${await liteOverdue(phone)} (expected ${EXPECTED.behind.overdue}), ${weekdayCs(DAYS.behind)}`);
  await moveToNextDay(phone);
  moved = true;
  try { await H.waitFor(async () => (await liteOverdue(phone)) === EXPECTED.same.overdue, { timeout: 12000, popis: 'lite after midnight' }); } catch { moved = false; }
  expect(moved, `phone left open over midnight re-reads by itself: overdue ${EXPECTED.behind.overdue} → ${await liteOverdue(phone)} (expected ${EXPECTED.same.overdue})`);
  expect(await waitText(phone, new RegExp(weekdayCs(D0), 'i'), 'weekday'), `and its heading says the new day (${weekdayCs(D0)})`);
  await moveToNextDay(phone);
  moved = true;
  try { await H.waitFor(async () => (await liteOverdue(phone)) === EXPECTED.ahead.overdue, { timeout: 12000, popis: 'lite after the second midnight' }); } catch { moved = false; }
  expect(moved, `and once more the next midnight: overdue ${await liteOverdue(phone)} (expected ${EXPECTED.ahead.overdue} — the same as Home, Organisation and the assistant a day ahead)`);
  await phone.close();
  const relevant = chyby.filter((e) => !/favicon|ERR_NETWORK_CHANGED/.test(e));
  expect(relevant.length === 0, `console without errors (${relevant.length}${relevant.length ? ': ' + relevant[0].slice(0, 140) : ''})`);

  console.log('== the source: one module of the day on each side ==');
  const FE = path.join(__dirname, '../frontend/src');
  const walk = (dir, out = []) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f, out); else if (/\.(js|jsx)$/.test(e.name)) out.push(f); } return out; };
  // a key of a day made by hand: the 'en-CA' trick, y-m-d from getFullYear/getMonth/getDate, the UTC day of "now"
  const HAND_MADE = [/toLocaleDateString\(\s*['"]en-CA['"]/, /getFullYear\(\)[^\n]{0,60}getMonth\(\)\s*\+\s*1[^\n]{0,60}getDate\(\)/, /new Date\(\)\.toISOString\(\)\.slice\(0,\s*10\)/];
  const hits = [];
  for (const f of walk(FE)) {
    if (f.endsWith(path.join('lib', 'day.js'))) continue;
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => { if (HAND_MADE.some((re) => re.test(line)) && !/^\s*\/\//.test(line)) hits.push(`${path.relative(FE, f)}:${i + 1}`); });
  }
  expect(hits.length === 0, `client: no key of a day made outside lib/day.js (${hits.length}${hits.length ? ': ' + hits.slice(0, 5).join(', ') : ''})`);
  const dayJs = fs.readFileSync(path.join(FE, 'lib/day.js'), 'utf8');
  expect(/export function dayKey/.test(dayJs) && /export function todayKey/.test(dayJs) && !/from ['"]@\//.test(dayJs) && !/toISOString/.test(dayJs.replace(/^\s*\/\/.*$/gm, '')), 'lib/day.js: dayKey + todayKey, no alias import, no toISOString');
  for (const f of ['lite/LiteApp.jsx', 'lite/LiteKalendar.jsx', 'pages/Organizace.jsx', 'pages/Tasks.jsx', 'components/shared/MyDaySection.jsx', 'components/tasks/TaskTimeline.jsx', 'components/time/TimeSummary.jsx']) {
    expect(/useTodayKey\(\)/.test(fs.readFileSync(path.join(FE, f), 'utf8')), `${f} watches for a new day (useTodayKey)`);
  }
  const callers = walk(FE).filter((f) => /[?&]today=/.test(fs.readFileSync(f, 'utf8').replace(/^\s*\/\/.*$/gm, '')));
  expect(callers.length === 0, `client: no hand-written ?today= left (${callers.map((f) => path.relative(FE, f)).join(', ') || 'none'})`);
  const HOOKS = path.join(__dirname, '../server/pb_hooks');
  const serverHits = [];
  for (const f of fs.readdirSync(HOOKS).filter((n) => n.endsWith('.js'))) {
    fs.readFileSync(path.join(HOOKS, f), 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*\/\//.test(line)) return;
      const own = /new Date\(\)\.toISOString\(\)\.slice\(0,\s*10\)/.test(line) || /fmtDateLocal\(new Date\(\)\)/.test(line)
        || (/getFullYear\(\)\s*\+\s*["']-["']/.test(line) && !/return d\.getFullYear\(\)/.test(line)); // the one formatter is fmtDateLocal
      if (own) serverHits.push(`${f}:${i + 1}`);
    });
  }
  expect(serverHits.length === 0, `server: "today" comes from instanceDay() / userDay() only (${serverHits.length}${serverHits.length ? ': ' + serverHits.slice(0, 6).join(', ') : ''})`);
}, { nazev: 'ONE DAY KEY' });
