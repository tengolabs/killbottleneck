// "Overdue — one count" (whole-app analysis 5, package 6, variant B with rules R1 and R2; finding c6-2).
//
// The promise: the app says ONE thing about what is overdue, wherever you ask.
//   · My day (Home, the phone version, GET /api/kb/my-day, the assistant's get_my_day) keeps its
//     number by the PLAN (decision 4) and admits the rest next to it: "+ K naplánované" = tasks past
//     their deadline that sit under the day they are planned for;
//   · the deadline notice in the bell counts by the DEADLINE and says how many of them are planned;
//   · so for every person:  Home + planned = the notice = the assistant = their row in Organisation;
//   · R1 — the plan counts only in the view "my work": the link "+ N more →" under the overdue table
//     of Organisation opens as many overdue tasks as Organisation counts (before: the plans of three
//     people hid their late tasks from the list), "Anyone + Overdue" goes by the deadline, and
//     "Assigned by me + Overdue" still goes by the deadline alone (decision of 11 Nov 2026);
//   · the source: "is it overdue" is worked out in ONE function on each side.
//
// Data = the shape of "state B" of the proposal: a manager with five overdue tasks, two of them
// planned; an admin whose only overdue task is planned; a member with a planned overdue task in a
// PRIVATE project (never in Organisation — decision 9); two more people so that Organisation has
// more than ten overdue rows and both Czech plural forms and the English text are read.
// The assistant = its DATA functions only (a forged "model" that returns tool calls, no language model).
//
// Mutation proof (each made the suite red, then reverted by hand):
//   M1 hooks/useTaskFilters.js: the plan applied in every view again (`myWorkView ? plan : ''` → plan)
//   M2 helpers.js buildMyDay: counts.overduePlanned always 0
//   M3 helpers.js runDeadlineNotices: `planned1` always 0 (the notice without the tail)
//   M4 helpers.js buildPortfolio: Organisation placed by the plan (`section === "overdue"`)
//   M5 chat-tym.js tydenData: `planovane` empty
//   M6 MyDaySection.jsx: the sub-line of the tile removed
//   M7 a private comparison `tk.deadline < dnes` put back into lib/taskExport.js (the source guard)
// and the whole suite is red on the image of v1.8.0 (32 checks).
//
// Run: KB_TEST_IMAGE=<image> node tests/one-overdue-number.js
const fs = require('fs');
const path = require('path');
const H = require('./_harness');
const { expect, sleep } = H;
const E = require('./_chyby4-editor');

const TZ = 'Europe/Prague';
const instanceDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const shift = (day, n) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const csDay = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return `${d}. ${m}. ${y}`; };
const enDay = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`; };

const ADMIN = 'spravce@example.com', MANAGER = 'vedouci@example.com', MEMBER = 'clen@example.com', PETR = 'petr@example.com', EMILY = 'emily@example.com';

// ---------- the source guard (no instance needed) ----------
// a private "is it overdue": the deadline (or a day difference made from it) compared with today
const RAW = [
  /deadline[^\n;]{0,24}<\s*(today|dnes|todayKey|dm\.today|D0)\b/,
  /diffOf\([^)]*\)\s*<\s*0/,
  /\bdl\s*(!==\s*null\s*&&\s*dl\s*)?<\s*0/,
  /\bdiffDays\s*<\s*0/,
  /daysBetween\([^)]*\)\s*<\s*0/,
  /\bh\s*<\s*0\b/,
  /if \(d < 0\) return "overdue"/,
];
// the expressions of v1.8.0 this package replaced — the guard must recognise every one of them
const REPLACED = [
  'if (deadline < today) return "overdue";',
  'delegatedOverdue: delegated.filter((it) => it.deadline && diffOf(it.deadline) < 0).length,',
  'if (dl !== null && dl < 0) overdue.push(Object.assign({}, it, { daysOver: -dl }));',
  'late: !!deadline && deadline < dm.today && (d.status || "todo") !== "done",',
  'if (d < 0) return "overdue";',
  'poTerminu: jednou(otevrene.filter((it) => it.deadline && it.deadline < dnes)),',
  'const pozde = d.deadline && d.deadline < dnes;',
  'if (dl < 0) { druhy.push("po_terminu"); dnyPo = -dl; }',
  "if (diffDays < 0) return 'overdue';",
  "if (filtr === 'overdue') return h < 0;",
  'poTerminu: !hotovo && !!dnes && it.deadline < dnes,',
  "return periodItems.filter((item) => item.deadline < todayKey && item.status !== 'done' && !jeUdalost(item)).length;",
  "const poTerminu = kroky.filter((n) => n.data?.deadline && n.data.deadline < dnes && n.data?.status !== 'done').length;",
  'if (item.diffDays < 0) overdue.push(item);',
  "const overdue = all.filter((tk) => tk.deadline && tk.status !== 'done' && String(tk.deadline).slice(0, 10) < dnes);",
];
function sourceGuard() {
  console.log('== the source: "is it overdue" is worked out in one function on each side ==');
  const FE = path.join(__dirname, '../frontend/src');
  const HOOKS = path.join(__dirname, '../server/pb_hooks');
  const missed = REPLACED.filter((line) => !RAW.some((re) => re.test(line)));
  expect(missed.length === 0, `the guard recognises all ${REPLACED.length} kinds of the replaced expressions (${missed.length ? 'missed: ' + missed[0] : 'none missed'})`);
  const walk = (dir, out = []) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f, out); else if (/\.(js|jsx)$/.test(e.name)) out.push(f); } return out; };
  const scan = (file, text, base) => text.split('\n').map((line, i) => (RAW.some((re) => re.test(line)) && !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line) ? `${path.relative(base, file)}:${i + 1}` : null)).filter(Boolean);
  let hits = [];
  for (const f of walk(FE)) {
    if (f.endsWith(path.join('lib', 'placement.js'))) continue;
    hits = hits.concat(scan(f, fs.readFileSync(f, 'utf8'), FE));
  }
  expect(hits.length === 0, `client: no comparison of a deadline with today outside lib/placement.js (${hits.length}${hits.length ? ': ' + hits.slice(0, 5).join(', ') : ''})`);
  let serverHits = [];
  for (const name of fs.readdirSync(HOOKS).filter((n) => n.endsWith('.js'))) {
    const f = path.join(HOOKS, name);
    let text = fs.readFileSync(f, 'utf8');
    if (name === 'helpers.js') {
      // the body of dayMath is the one place that may compare — blank it, keeping the line numbers
      const start = text.indexOf('function dayMath(');
      let i = text.indexOf('{', start), depth = 0;
      for (; i < text.length; i++) { if (text[i] === '{') depth++; else if (text[i] === '}') { depth--; if (depth === 0) { i++; break; } } }
      expect(start > 0 && /const place = \(item\) =>/.test(text.slice(start, i)), 'server: dayMath holds the one placement (place)');
      text = text.slice(0, start) + text.slice(start, i).replace(/[^\n]/g, ' ') + text.slice(i);
    }
    serverHits = serverHits.concat(scan(f, text, HOOKS));
  }
  expect(serverHits.length === 0, `server: no comparison of a deadline with today outside dayMath (${serverHits.length}${serverHits.length ? ': ' + serverHits.slice(0, 5).join(', ') : ''})`);
  const placement = fs.readFileSync(path.join(FE, 'lib/placement.js'), 'utf8');
  expect(/export function taskPlacement/.test(placement) && !/from ['"]@\//.test(placement) && !/kalendar/.test(placement.replace(/^\s*\/\/.*$/gm, '')),
    'client: lib/placement.js exports taskPlacement, imports no alias and not lib/kalendar.js (the phone bundle carries it)');
  // every place that used to count on its own now asks the one function
  const CALLERS = {
    'lib/kalendar.js': /taskPlacement\(/, 'lib/nodeMeta.js': /taskPlacement\(/, 'lib/bottlenecks.js': /taskPlacement\(/, 'lib/taskExport.js': /isOverdue\(/,
    'components/tasks/TaskCalendar.jsx': /deadlinePassed\(/, 'components/goal-map/ProgressDashboard.jsx': /taskPlacement\(/,
    'components/goal-map/proces/ProcessCardBadge.jsx': /isOverdue\(/, 'components/goal-map/proces/processFormat.js': /taskPlacement\(/,
  };
  const notCalling = Object.entries(CALLERS).filter(([f, re]) => !re.test(fs.readFileSync(path.join(FE, f), 'utf8'))).map(([f]) => f);
  expect(notCalling.length === 0, `client: the ${Object.keys(CALLERS).length} modules that counted on their own call lib/placement.js (${notCalling.join(', ') || 'all'})`);
  const SERVER_CALLERS = { 'chat-tym.js': /dayMath\(dnes\)/, 'chat-rizika.js': /dm\.place\(/ };
  const serverNot = Object.entries(SERVER_CALLERS).filter(([f, re]) => !re.test(fs.readFileSync(path.join(HOOKS, f), 'utf8'))).map(([f]) => f);
  const helpers = fs.readFileSync(path.join(HOOKS, 'helpers.js'), 'utf8');
  expect(serverNot.length === 0 && (helpers.match(/dm\.place\(/g) || []).length >= 7, `server: My day, the notices, Organisation, the health of a process and the assistant's readers call dayMath.place (${(helpers.match(/dm\.place\(/g) || []).length} calls in helpers.js${serverNot.length ? '; missing: ' + serverNot.join(', ') : ''})`);
}

// ---------- the forged model ----------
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
  sourceGuard();

  const D0 = instanceDay();
  const minutesToMidnight = (() => { const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).split(':').map(Number); return 24 * 60 - (h * 60 + m); })();
  if (minutesToMidnight <= 15) { H.preskoceno('less than 15 minutes to midnight of the instance — the day would change under the suite'); return; }
  const day = (n) => shift(D0, n);

  const mock = await H.httpMock(mockHandler);
  const inst = await H.startInstance({ slug: 'one-overdue-number', addHostGateway: true,
    env: { TZ, KB_UVODNI_MAPA: 0, KB_CHAT_PROVIDER: 'ollama', KB_CHAT_URL: mock.base, KB_CHAT_MODEL: 'm-a', KB_AI_MAX_PER_HOUR: 600, KB_NOTIFY_COALESCE_MIN: 0 } });
  await inst.register(ADMIN, { name: 'Tomáš Správce' });
  await inst.register(MANAGER, { name: 'Jana Vedoucí' });
  await inst.register(MEMBER, { name: 'Lucie Členka' });
  await inst.register(PETR, { name: 'Petr Pátý' });
  await inst.register(EMILY, { name: 'Emily Carter', language: 'en' });
  const TOK = {};
  for (const e of [ADMIN, MANAGER, MEMBER, PETR, EMILY]) TOK[e] = await inst.login(e);
  const ST = await inst.superuser();
  const users = (await inst.api('GET', '/api/collections/users/records?perPage=50', { token: ST })).json.items;
  const idOf = (email) => users.find((u) => u.email === email).id;
  let r = await inst.api('PATCH', `/api/collections/users/records/${idOf(MANAGER)}`, { token: TOK[ADMIN], body: { role: 'manager' } });
  expect(r.status === 200 && r.json.role === 'manager', `the manager is a manager (${r.status})`);
  TOK[MANAGER] = await inst.login(MANAGER);

  const node = (id, title, owner, deadline, plannedOn) => ({ id, type: 'goalNode', position: { x: 0, y: 0 }, data: Object.assign({ title, status: 'todo', owner, deadline }, plannedOn ? { plannedOn } : {}) });
  const project = async (ownerEmail, title, nodes, team) => {
    const all = [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', apexText: title, title, status: 'todo' } }].concat(nodes.map((n, i) => Object.assign({}, n, { position: { x: (i % 6) * 240, y: 200 + Math.floor(i / 6) * 140 } })));
    const m = (await inst.api('POST', '/api/collections/goalmaps/records', { token: TOK[ownerEmail], body: { title, nodes: all, edges: nodes.map((n) => ({ id: 'e-' + n.id, source: 'root', target: n.id })) } })).json;
    if (team) { const s = await inst.api('POST', '/api/kb/share', { token: TOK[ownerEmail], body: { mapId: m.id, action: 'set_team_access', access: 'read' } }); if (s.status !== 200) throw new Error('team access ' + s.status); }
    return m;
  };
  // ----- project 1 (the manager's, a team project) -----
  const V = { late1: 'V-PROPADLE-NEJSTARSI', late2: 'V-PROPADLE-DVA', late3: 'V-PROPADLE-TRI', planToday: 'V-PROPADLE-PLAN-DNES', planTomorrow: 'V-PROPADLE-PLAN-ZITRA', dueToday: 'V-TERMIN-DNES-PLAN-ZA-TRI-DNY', future: 'V-BUDOUCI' };
  const S = { planned: 'S-PROPADLE-PLAN-STREDA', dueToday: 'S-TERMIN-DNES' };
  const C = { planned: 'C-PROPADLE-PLAN-ZITRA', late: 'C-PROPADLE-BEZ-PLANU', privatePlanned: 'C-SOUKROME-PROPADLE-PLAN-DNES' };
  const P1 = await project(MANAGER, 'Rekonstrukce', [
    node('v1', V.late1, MANAGER, day(-20)), node('v2', V.late2, MANAGER, day(-7)), node('v3', V.late3, MANAGER, day(-5)),
    node('v4', V.planToday, MANAGER, day(-3), day(0)), node('v5', V.planTomorrow, MANAGER, day(-8), day(1)),
    node('v6', V.dueToday, MANAGER, day(0), day(3)), node('v7', V.future, MANAGER, day(20)),
    node('s1', S.planned, ADMIN, day(-8), day(2)), node('s2', S.dueToday, ADMIN, day(0)),
    node('c1', C.planned, MEMBER, day(-4), day(1)), node('c2', C.late, MEMBER, day(-9)),
  ], true);
  // ----- project 2 (the admin's, a team project): five planned of seven / of six -----
  const petrPlans = [0, 1, 2, 3, 7, 8, null]; // +8 = further than a week: the plan does not decide, it stays "overdue"
  const emilyPlans = [0, 1, 1, 2, 5, null];
  const PETR_TITLES = petrPlans.map((_, i) => `P-PROPADLE-${i + 1}`), EMILY_TITLES = emilyPlans.map((_, i) => `E-OVERDUE-${i + 1}`);
  const P2 = await project(ADMIN, 'Veletrh', []
    .concat(petrPlans.map((p, i) => node('p' + i, PETR_TITLES[i], PETR, day(-10 - i), p === null ? '' : day(p))))
    .concat(emilyPlans.map((p, i) => node('e' + i, EMILY_TITLES[i], EMILY, day(-12 - i), p === null ? '' : day(p)))), true);
  // ----- project 3 (the member's PRIVATE one) -----
  const P3 = await project(MEMBER, 'Soukromé', [node('x1', C.privatePlanned, MEMBER, day(-2), day(0))], false);
  expect(!!P1.id && !!P2.id && !!P3.id, `three projects created (instance day ${D0}, ${TZ})`);

  // what the deadline alone says (N) and what My day shows under "Po termínu" (home); planned = N − home
  const EXPECTED = {
    [ADMIN]: { home: 0, planned: 1, oldest: day(-8), delegated: 13, lang: 'cs' },
    [MANAGER]: { home: 3, planned: 2, oldest: day(-20), delegated: 3, lang: 'cs' },
    [MEMBER]: { home: 1, planned: 2, oldest: day(-9), delegated: 0, lang: 'cs' },
    [PETR]: { home: 2, planned: 5, oldest: day(-16), delegated: 0, lang: 'cs' },
    [EMILY]: { home: 1, planned: 5, oldest: day(-17), delegated: 0, lang: 'en' },
  };
  const NOTICE = {
    [ADMIN]: `Máte 1 úkol po termínu a máte ho naplánovaný, nejstarší ${csDay(day(-8))}`,
    [MANAGER]: `Máte 5 úkolů po termínu, 2 z nich máte naplánované, nejstarší ${csDay(day(-20))}`,
    [MEMBER]: `Máte 3 úkoly po termínu, 2 z nich máte naplánované, nejstarší ${csDay(day(-9))}`,
    [PETR]: `Máte 7 úkolů po termínu, 5 z nich máte naplánovaných, nejstarší ${csDay(day(-16))}`,
    [EMILY]: `You have 6 tasks past due, 5 of them planned, the oldest ${enDay(day(-17))}`,
  };
  const ORG_OVERDUE = 5 + 1 + 2 + 7 + 6; // the team projects only: the member's private task is not there
  const OVERDUE_TEAM_TITLES = [V.late1, V.late2, V.late3, V.planToday, V.planTomorrow, S.planned, C.planned, C.late].concat(PETR_TITLES, EMILY_TITLES);
  const ALL_TITLES = Object.values(V).concat(Object.values(S), Object.values(C), PETR_TITLES, EMILY_TITLES);

  console.log('== the deadline notices: the count by the deadline + how many of them are planned ==');
  r = await inst.api('POST', '/api/kb/run-deadline-notices', { token: ST });
  expect(r.status === 200, `the notices ran (${r.status} ${JSON.stringify(r.json).slice(0, 80)})`);
  const notices = {};
  for (const e of Object.keys(EXPECTED)) {
    const rows = ((await inst.api('GET', `/api/collections/notifications/records?perPage=50&filter=${encodeURIComponent('type = "deadline"')}`, { token: TOK[e] })).json.items || []);
    notices[e] = rows;
    const overdue = rows.find((n) => /due:overdue/.test(n.dedup_key || '')) || rows.find((n) => /po termínu|past due/.test(n.text)) || {};
    const X = EXPECTED[e];
    expect(overdue.text === NOTICE[e], `${e}: "${overdue.text}" (expected "${NOTICE[e]}")`);
    expect((overdue.extra || {}).items === X.home + X.planned && (overdue.extra || {}).planned === X.planned, `${e}: the notice carries ${JSON.stringify(overdue.extra)} (expected items ${X.home + X.planned}, planned ${X.planned})`);
  }
  expect(notices[MANAGER].every((n) => !/s termínem dnes/.test(n.text)), 'the manager\'s task due today and planned in three days stays silent (rule of 8 Aug 2026)');
  expect(notices[ADMIN].some((n) => n.text === 'Máte 1 úkol s termínem dnes'), 'the admin\'s task due today (no plan) is announced without a tail');
  expect(Object.values(notices).every((rows) => rows.every((n) => !/\(a\)|\(y\)|\{/.test(n.text))), 'no "(a)" forms and no unfilled placeholder in any notice');

  console.log('== every person: Home + planned = the notice = the assistant = their row in Organisation ==');
  const tool = async (email, name, args) => {
    queue.length = 0; calls.length = 0;
    queue.push(toolCall(name, args), toolCall(name, args), { content: 'done' }, { content: 'done' });
    const res = await inst.api('POST', '/api/kb/chat', { token: TOK[email], body: { message: 'one-overdue-number: ' + name } });
    const withTool = calls.slice().reverse().find((b) => (b.messages || []).some((m) => m.role === 'tool')) || {};
    const results = (withTool.messages || []).filter((m) => m.role === 'tool').map((m) => String(m.content || ''));
    return { status: res.status, text: results.find((x) => !/^Already read/.test(x)) || results[0] || '' };
  };
  const num = (text, re) => { const m = String(text || '').match(re); return m ? Number(m[1]) : null; };
  const portfolio = {};
  for (const e of [ADMIN, MANAGER]) portfolio[e] = (await inst.api('GET', '/api/kb/portfolio', { token: TOK[e] })).json;
  const myDay = {};
  for (const e of [ADMIN, MANAGER, MEMBER]) {
    const X = EXPECTED[e], N = X.home + X.planned;
    const md = myDay[e] = (await inst.api('GET', '/api/kb/my-day', { token: TOK[e] })).json;
    expect(md.counts.overdue === X.home && md.counts.overduePlanned === X.planned, `${e}: My day counts.overdue ${md.counts.overdue} + counts.overduePlanned ${md.counts.overduePlanned} (expected ${X.home} + ${X.planned})`);
    expect(md.sections.overdue.length === X.home, `${e}: the section "Po termínu" has ${md.sections.overdue.length} rows (expected ${X.home} — the plan decides, decision 4)`);
    const noticeN = num(NOTICE[e], /(\d+)/);
    expect(md.counts.overdue + md.counts.overduePlanned === noticeN && noticeN === N, `${e}: Home ${md.counts.overdue} + planned ${md.counts.overduePlanned} = the notice ${noticeN}`);
    expect(md.counts.delegatedOverdue === X.delegated, `${e}: "U druhých po termínu" ${md.counts.delegatedOverdue} (expected ${X.delegated} — the deadline alone, whatever the assignees planned)`);
    const gone = ['overdue', 'today', 'tomorrow', 'week', 'later', 'noDate', 'open', 'done', 'delegated', 'delegatedOverdue', 'stuck', 'stuckProcess'].filter((k) => typeof md.counts[k] !== 'number');
    expect(gone.length === 0, `${e}: the older fields of counts are all still there (${gone.join(', ') || 'none gone'})`);

    const a1 = await tool(e, 'get_my_day', {});
    const section = num(a1.text, /(?:^|\n)PO TERMÍNU \((\d+)\):/) || 0;
    const total = num(a1.text, /Overdue by deadline: (\d+) in total/), plannedA = num(a1.text, /\+ (\d+) that the user has planned/);
    expect(a1.status === 200 && section === X.home && total === N && plannedA === X.planned, `${e}: assistant get_my_day — section ${section}, by deadline ${total}, planned ${plannedA} (expected ${X.home}, ${N}, ${X.planned})`);
    const a2 = await tool(e, 'get_week_review', {});
    const weekN = num(a2.text, /\nOverdue \((\d+)\)/), weekPlanned = num(a2.text, /the user has planned (\d+) for a day ahead/);
    expect(weekN === N && weekPlanned === X.planned && a2.text.includes(`Home shows "Overdue ${X.home}" and "+ ${X.planned} planned"`), `${e}: assistant get_week_review — Overdue ${weekN}, planned ${weekPlanned} (expected ${N}, ${X.planned})`);
    const a3 = await tool(e, 'get_person_work', { person: e });
    const personN = num(a3.text, /overdue (\d+)\)/), personPlanned = num(a3.text, /Of the \d+ overdue, (\d+) (?:is|are) planned/);
    expect(personN === N && personPlanned === X.planned, `${e}: assistant get_person_work — overdue ${personN}, planned ${personPlanned} (expected ${N}, ${X.planned})`);
  }
  // An idea from the stash with a deadline in the past is a row of My day, so the tile on Home counts it —
  // the assistant must quote Home's number, not the count of tasks (found by the review before v1.9.0).
  {
    const e = MEMBER, X = EXPECTED[e], N = X.home + X.planned;
    const idea = await inst.api('POST', '/api/collections/buffer_nodes/records', { token: TOK[e], body: { title: 'IDEA-PAST-DEADLINE', owner: idOf(e), deadline: '2020-01-01' } });
    expect(idea.status === 200, `an idea with a deadline in the past is in the stash (${idea.status})`);
    const md = (await inst.api('GET', '/api/kb/my-day', { token: TOK[e] })).json;
    const homeN = md.counts.overdue, homeP = md.counts.overduePlanned;
    expect(homeN + homeP === N + 1, `with the idea Home counts ${homeN} + ${homeP} (expected one more than the ${N} tasks)`);
    const a = await tool(e, 'get_my_day', {});
    expect(a.text.includes(`Home shows "Overdue ${homeN}" and "+ ${homeP} planned"`), `assistant quotes Home's own numbers (${homeN} + ${homeP})`);
    await inst.api('DELETE', `/api/collections/buffer_nodes/records/${idea.json.id}`, { token: TOK[e] });
    expect(num(a.text, /Overdue by deadline: (\d+) in total/) === N && /Home counts 1 more than the tasks/.test(a.text), 'assistant keeps the count of tasks and names the idea as the difference');
  }
  for (const e of [ADMIN, MANAGER]) {
    const pf = portfolio[e];
    expect(pf.counts.overdue === ORG_OVERDUE && pf.sections.overdue.length === ORG_OVERDUE, `${e}: Organisation counts ${pf.counts.overdue} overdue (expected ${ORG_OVERDUE}: the deadline alone, team projects only)`);
    for (const who of [ADMIN, MANAGER, PETR, EMILY]) {
      const row = pf.sections.people.find((p) => p.email === who) || {};
      expect(row.overdue === EXPECTED[who].home + EXPECTED[who].planned, `${e}: Organisation › People — ${who} overdue ${row.overdue} = their notice ${EXPECTED[who].home + EXPECTED[who].planned}`);
    }
    const member = pf.sections.people.find((p) => p.email === MEMBER) || {};
    expect(member.overdue === 2, `${e}: the member's row says ${member.overdue} (2 — the task in the private project is not counted, decision 9)`);
  }
  r = await inst.api('GET', '/api/kb/portfolio', { token: TOK[MEMBER] });
  expect(r.status === 403, `the member has no Organisation (${r.status})`);
  const key = (await inst.api('POST', '/api/kb/api-keys', { token: TOK[MANAGER], body: { label: 'agent', scope: 'read' } })).json.token;
  r = await inst.api('GET', '/api/kb/v1/portfolio', { bearer: key });
  expect(r.status === 200 && r.json.counts.overdue === ORG_OVERDUE && Array.isArray(r.json.sections.overdue) && r.json.sections.overdue[0].daysOver > 0, `an agent with a key reads the same Organisation (${r.json && r.json.counts && r.json.counts.overdue}), the fields are where they were`);

  console.log('== the screens ==');
  const { browser, chyby } = await H.browser();
  const rows = (page, titles) => page.evaluate((ns) => [...document.querySelectorAll('tbody tr')].map((tr) => ns.find((n) => (tr.innerText || '').includes(n))).filter(Boolean), titles);
  const openPage = async (P, route, waitFor) => {
    await P.page.goto(`${inst.base}${route}`, { waitUntil: 'networkidle2' });
    if (waitFor) await P.page.waitForFunction((t) => document.body.innerText.includes(t), { timeout: 30000 }, waitFor).catch(() => {});
    await sleep(900);
  };
  const tile = (page) => page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /^Po termínu/.test((x.innerText || '').trim()));
    if (!b) return null;
    const sub = b.querySelector('[data-testid="myday-overdue-planned"]');
    const big = (b.innerText || '').replace(sub ? sub.innerText : '', '');
    return { n: Number((big.match(/(\d+)/) || [])[1]), sub: sub ? (sub.innerText || '').trim() : '' };
  });
  const SUB = { 1: '+ 1 naplánovaný', 2: '+ 2 naplánované', 5: '+ 5 naplánovaných' };
  for (const e of [ADMIN, MANAGER, MEMBER]) {
    const X = EXPECTED[e];
    const P = await E.clovek(browser, inst, e, chyby, { viewport: { width: 1500, height: 1000 } });
    await P.page.evaluateOnNewDocument(() => { localStorage.setItem('kb-tasks-view', 'table'); });
    await openPage(P, '/', 'Po termínu');
    await E.cekej(async () => { const t = await tile(P.page); return !!t && t.n === X.home && t.sub !== ''; }, 12000, 'tile');
    const t = await tile(P.page);
    expect(!!t && t.n === X.home && t.sub === SUB[X.planned], `${e}: Home tile "Po termínu ${t && t.n}" with the sub-line "${t && t.sub}" (expected ${X.home} and "${SUB[X.planned]}")`);
    const sectionHead = await P.page.evaluate(() => ((document.body.innerText || '').match(/PO TERMÍNU\s*\((\d+)\)/i) || [0, 0])[1]);
    expect(Number(sectionHead) === X.home, `${e}: Home section "Po termínu (${sectionHead})" (expected ${X.home}${X.home ? '' : ' — no section at all'})`);

    await openPage(P, '/tasks?assignee=me&deadline=overdue', X.home ? 'PROPADLE' : null);
    const mine = await rows(P.page, ALL_TITLES);
    expect(mine.length === X.home, `${e}: Tasks "My tasks + Overdue" lists ${mine.length} (= the tile ${X.home}; the plan decides in the view of my own work)`);

    await openPage(P, '/tasks?owner=delegated&deadline=overdue', X.delegated ? 'PROPADLE' : null);
    const delegated = await rows(P.page, ALL_TITLES);
    expect(delegated.length === X.delegated, `${e}: Tasks "Assigned by me + Overdue" lists ${delegated.length} (= "U druhých po termínu" ${X.delegated}; the deadline alone)`);

    if (e !== MEMBER) {
      await openPage(P, '/organizace', 'dalších');
      const org = await P.page.evaluate(() => {
        const n = document.querySelector('[data-testid="organizace-kpi-overdue-n"]');
        const box = document.querySelector('[data-testid="organizace-overdue"]');
        const link = box && [...box.querySelectorAll('a')].find((a) => /tasks\?deadline=overdue/.test(a.getAttribute('href') || ''));
        return { n: n ? Number((n.innerText || '').trim()) : null, rows: box ? box.querySelectorAll('tbody tr').length : 0, more: link ? Number(((link.innerText || '').match(/(\d+)/) || [])[1]) : null };
      });
      expect(org.n === ORG_OVERDUE && org.rows + org.more === ORG_OVERDUE, `${e}: Organisation says ${org.n} overdue = ${org.rows} rows + "dalších ${org.more}" (expected ${ORG_OVERDUE})`);
      // the person's path: a real click on the link under the table
      const link = await P.page.evaluateHandle(() => [...document.querySelectorAll('[data-testid="organizace-overdue"] a')].find((a) => /tasks\?deadline=overdue/.test(a.getAttribute('href') || '')) || null);
      await link.asElement().click();
      await P.page.waitForFunction(() => location.pathname === '/tasks', { timeout: 15000 }).catch(() => {});
      await E.cekej(async () => (await rows(P.page, OVERDUE_TEAM_TITLES)).length > 0, 15000, 'tasks rows');
      await sleep(900);
      const behind = await rows(P.page, ALL_TITLES);
      const missing = OVERDUE_TEAM_TITLES.filter((x) => !behind.includes(x));
      expect(behind.length === org.n && missing.length === 0, `${e}: the link "+ dalších ${org.more} →" opens ${behind.length} overdue tasks = Organisation ${org.n} (missing: ${missing.slice(0, 4).join(', ') || 'none'})`);
      expect(!behind.includes(V.dueToday) && !behind.includes(V.future) && !behind.includes(S.dueToday), 'and nothing that is not past its deadline');
    } else {
      await openPage(P, '/tasks?deadline=overdue', 'PROPADLE');
      const anyone = await rows(P.page, ALL_TITLES);
      expect(anyone.length === ORG_OVERDUE + 1 && anyone.includes(C.privatePlanned) && anyone.includes(S.planned), `${e}: Tasks "Anyone + Overdue" goes by the deadline: ${anyone.length} (the ${ORG_OVERDUE} of the team projects + the member's private one)`);
    }
    await P.page.close(); await P.ctx.close();
  }

  // the phone version: the number does not move, the note stands next to it
  for (const e of [MANAGER, ADMIN]) {
    const X = EXPECTED[e];
    const P = await E.clovek(browser, inst, e, chyby, { viewport: { width: 390, height: 844, isMobile: true, hasTouch: true } });
    await openPage(P, '/lite', X.home ? 'PO TERMÍNU' : null);
    const lite = await P.page.evaluate(() => {
      const text = document.body.innerText || '';
      const note = document.querySelector('[data-testid="lite-overdue-planned"]');
      return { path: location.pathname, n: Number((text.match(/PO TERMÍNU\s*\((\d+)\)/i) || [0, 0])[1]), note: note ? (note.innerText || '').trim() : '' };
    });
    if (X.home) expect(lite.path.startsWith('/lite') && lite.n === X.home && lite.note.toLowerCase() === SUB[X.planned].toLowerCase(), `${e}: phone "Po termínu (${lite.n})" with the note "${lite.note}" (expected ${X.home}, "${SUB[X.planned]}")`);
    else expect(lite.path.startsWith('/lite') && lite.n === 0 && lite.note === '', `${e}: phone — no overdue section (the only late task sits under the day of its plan), as before`);
    await P.page.close(); await P.ctx.close();
  }
  const relevant = chyby.filter((x) => !/favicon|ERR_NETWORK_CHANGED/.test(x));
  expect(relevant.length === 0, `console without errors (${relevant.length}${relevant.length ? ': ' + relevant[0].slice(0, 140) : ''})`);
  await mock.close();
}, { nazev: 'ONE-OVERDUE-NUMBER' });
