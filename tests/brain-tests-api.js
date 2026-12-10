// Brain zone TESTS (18 Nov 2026) — API suite for server/pb_hooks/brain-tests.pb.js + unit checks of brain-tests.js:
// an attempt is opened by /test/start and closed by /test/finish (owner only, once, within 7 days); big5 and work are
// scored by the SERVER from the raw answers (the key must match the item file the page shows); reason/eq scores are
// clamped; rows are private (RLS — not even the admin sees them); the work style is shown to the team only while its
// owner shares it, and a new result takes the switch over; "Download all my data" carries the attempts.
const H = require('./_harness');
const { expect } = H;
const T = require('../server/pb_hooks/brain-tests.js');
const fs = require('fs');
const path = require('path');

// the item file the page shows must carry the same key as the server (labels and scoring would drift apart)
const items = (() => { const w = {}; new Function('window', fs.readFileSync(path.join(__dirname, '../frontend/public/brain/tests-items.js'), 'utf8'))(w); return w.BRAIN_TEST_ITEMS; })();
{
  expect(items.big5.key.join('') === T.BIG5_KEY.join('') && items.big5.dims.join() === T.BIG5_DIMS.join(), 'big5: the key and dimensions in tests-items.js equal the server key');
  expect(items.work.roles.join() === T.WORK_ROLES.join() && items.work.axes.join() === T.WORK_AXES.join(), 'work: roles and axes in tests-items.js equal the server order');
  expect(items.big5.cs.length === T.TESTS.big5.items && items.big5.en.length === T.TESTS.big5.items && items.work.cs.length === T.TESTS.work.items
    && items.work.choicesCs.length === T.TESTS.work.choices && items.work.choicesEn.length === T.TESTS.work.choices,
    'item counts in both languages match the server (50 · 30 + 8)');
  expect(items.eq.situations.length === T.TESTS.eq.dims.situations && items.eq.faces.length >= T.TESTS.eq.dims.faces && new Set(items.eq.faces.map((f) => f.file)).size === items.eq.faces.length
    && items.eq.emotions.every((e) => items.eq.faces.filter((f) => f.emotion === e).length >= 2) && items.eq.faces.every((f) => fs.existsSync(path.join(__dirname, '../frontend/public/brain/faces', f.file + '.webp'))),
    `eq: ${items.eq.situations.length} situations, ${items.eq.faces.length} distinct faces (an attempt shows ${T.TESTS.eq.dims.faces}), every emotion at least twice, every file present`);
  // the page's rule list is the same as the server's (ids)
  const page = fs.readFileSync(path.join(__dirname, '../frontend/public/brain/tests.html'), 'utf8');
  const m = /const TESTS = \{([\s\S]*?)\n\};/.exec(page);
  const ids = m ? [...m[1].matchAll(/^\s+(\w+): \{/gm)].map((x) => x[1]) : [];
  expect(ids.join() === T.TEST_IDS.join(), `tests.html offers the server's tests (${ids.join()})`);
  // the Deluxe kit block is the same as in the games (one look, one sound)
  const kit = (html) => { const a = html.indexOf('const sfx = {'), b = html.indexOf('// Theme + level plumbing'); return a > 0 && b > a ? html.slice(a, b).replace(/\s+/g, ' ') : ''; };
  const mines = fs.readFileSync(path.join(__dirname, '../frontend/public/brain/mines.html'), 'utf8');
  expect(kit(page) && kit(page) === kit(mines), 'tests.html carries the shared kit block unchanged');
}

H.beh(async () => {
  console.log('== pure logic (brain-tests.js) ==');
  const t = Date.UTC(2026, 10, 18, 12, 0);
  const allMid = Array(50).fill(3);
  const maxKey = T.BIG5_KEY.map((k) => (k === '+' ? 5 : 1));
  const minKey = T.BIG5_KEY.map((k) => (k === '+' ? 1 : 5));
  const sc = T.scoreBig5(maxKey), sc0 = T.scoreBig5(minKey), scm = T.scoreBig5(allMid);
  expect(T.BIG5_DIMS.every((d) => sc[d] === 100 && sc0[d] === 0 && scm[d] === 50), 'big5: agreeing with the key → 100, against it → 0, all "half" → 50 (reverse keyed items turn)');
  // one extravert answer pattern: E items + (positive) at 5, E items − at 1, the rest 3
  const ext = allMid.map((v, i) => (T.BIG5_DIMS[i % 5] === 'E' ? (T.BIG5_KEY[i] === '+' ? 5 : 1) : v));
  const se = T.scoreBig5(ext);
  expect(se.E === 100 && se.A === 50 && se.S === 50, `big5: dimensions are scored apart (${JSON.stringify(se)})`);
  // emotional stability: 2 positive and 8 reverse keyed items (IPIP) — agreeing with "I get stressed out easily" lowers it
  const stress = allMid.slice(); stress[3] = 5;
  expect(T.scoreBig5(stress).S < 50 && T.BIG5_KEY.filter((k, i) => i % 5 === 3 && k === '+').length === 2, 'big5: "get stressed out easily" lowers stability; S has 2 positive items');
  const w = T.scoreWork({ likert: Array.from({ length: 30 }, (_, i) => (i % 6 === 4 ? 5 : i % 6 === 0 ? 4 : 2)), choice: [1, 0, 1, 1, 1, 0, 0, 1] });
  expect(w.roles.explorer === 100 && w.roles.planner === 75 && w.roles.driver === 25 && w.top.join() === 'explorer,planner', `work: roles 0–100, top two (${w.top})`);
  expect(w.axes.pace === 100 && w.axes.together === 0 && w.axes.pressure === 50 && w.axes.motive === 100, `work: axes = share of the second option (${JSON.stringify(w.axes)})`);
  expect(T.validateTestStart({ test: 'big5' }).test === 'big5' && T.validateTestStart({ test: 'iq' }).error && T.validateTestStart({ test: 'constructor' }).error && T.validateTestStart({ test: '__proto__' }).error,
    'start: known tests only (names of Object.prototype are not tests)');
  const ok5 = T.validateTestFinish({ answers: maxKey, durationMs: 1e12 }, t - 5000, t, 'big5');
  expect(!ok5.error && ok5.scores.O === 100 && ok5.durationMs === 7 * 86400000 && ok5.version === T.TESTS.big5.version, 'finish big5: scored by the server, active time capped at a week');
  expect(T.validateTestFinish({ answers: maxKey, durationMs: 3600000 }, t - 5000, t, 'big5').durationMs === 3600000 && T.validateTestFinish({ answers: maxKey, durationMs: -4 }, t - 5000, t, 'big5').durationMs === 0,
    'finish: the active time of a test continued across visits is kept (not cut to this attempt), negative → 0');
  expect(T.validateTestFinish({ answers: allMid.slice(1) }, t - 5000, t, 'big5').error && T.validateTestFinish({ answers: allMid.map((v, i) => (i ? v : 6)) }, t - 5000, t, 'big5').error
    && T.validateTestFinish({ answers: allMid.map((v, i) => (i ? v : 2.5)) }, t - 5000, t, 'big5').error && T.validateTestFinish({ answers: 'x' }, t - 5000, t, 'big5').error,
    'finish big5: exactly 50 whole numbers 1–5');
  const sent = T.validateTestFinish({ answers: maxKey, scores: { E: 0 } }, t - 5000, t, 'big5');
  expect(sent.scores.E === 100, 'finish big5: scores sent by the client are ignored');
  expect(T.validateTestFinish({ answers: { likert: Array(30).fill(3), choice: Array(8).fill(2) } }, t - 5000, t, 'work').error
    && !T.validateTestFinish({ answers: { likert: Array(30).fill(3), choice: Array(8).fill(1) } }, t - 5000, t, 'work').error, 'finish work: likert 30 × 1–5 and choice 8 × 0/1');
  const r = T.validateTestFinish({ answers: [1, 0, -1], scores: { matrix: 99, series: -3, analogy: 5 } }, t - 5000, t, 'reason');
  expect(!r.error && r.scores.matrix === 8 && r.scores.series === 0 && r.scores.analogy === 5 && r.scores.total === 13, `finish reason: parts clamped 0–8, total from the parts (${JSON.stringify(r.scores)})`);
  expect(T.validateTestFinish({ answers: [], scores: { matrix: 1, series: 1 } }, t - 5000, t, 'reason').error, 'finish reason: a missing part is refused');
  const e = T.validateTestFinish({ answers: [1, 2, 'x'.repeat(100)], scores: { faces: 30, situations: 4, self: 140 } }, t - 5000, t, 'eq');
  expect(!e.error && e.scores.faces === 18 && e.scores.self === 100 && e.answers[2].length === 40 && e.scores.total === undefined, 'finish eq: faces ≤ 18, self ≤ 100, long strings cut');
  expect(T.validateTestFinish({ answers: ['m3:1', 'f05:-1', '<b>'], scores: { faces: 1, situations: 1, self: 1 } }, t - 5000, t, 'eq').error
    && !T.validateTestFinish({ answers: ['m3:1', 'f05:-1', 'q4:2', 3], scores: { faces: 1, situations: 1, self: 1 } }, t - 5000, t, 'eq').error,
  'finish eq: item codes pass, characters that grow when escaped are refused (the stored JSON stays under its size)');
  expect(T.validateTestFinish({ answers: Array(121).fill(1), scores: { faces: 1, situations: 1, self: 1 } }, t - 5000, t, 'eq').error
    && T.validateTestFinish({ answers: [{}], scores: { faces: 1, situations: 1, self: 1 } }, t - 5000, t, 'eq').error, 'finish eq: at most 120 plain answers');
  expect(T.validateTestFinish({ answers: maxKey }, t - 8 * 86400000, t, 'big5').error === 'test expired' && T.validateTestFinish({ answers: maxKey }, t - 6 * 86400000, t, 'big5').scores,
    'finish: a test can be continued for a week, not longer');
  const team = T.buildTeam([
    { user: 'u1', shared: true, day: '2026-11-18', scores: { top: ['planner', 'critic'], roles: {}, axes: {} } },
    { user: 'u2', shared: true, day: '2026-11-18', scores: { top: ['planner', 'driver'] } },
    { user: 'g1', shared: true, day: '2026-11-18', scores: { top: ['explorer', 'connector'] } },
    { user: 'u3', shared: false, day: '2026-11-18', scores: { top: ['finisher', 'connector'] } },
  ], [{ id: 'u1', name: 'Zora' }, { id: 'u2', name: 'Adam' }, { id: 'g1', name: 'Host', guest: true }, { id: 'u3', name: 'Cyril' }]);
  expect(team.people.map((p) => p.name).join() === 'Adam,Zora' && team.cover.planner === 2 && team.missing.join() === 'finisher,connector,explorer',
    `team: only shared, no guests, sorted; roles nobody covers (${team.missing})`);

  console.log('== instance: start / finish / history ==');
  const inst = await H.startInstance({ slug: 'brain-tests-api', env: { KB_UVODNI_MAPA: 0 } });
  await inst.register('a@example.com', { name: 'Anna' });     // the first account = admin
  await inst.register('b@example.com', { name: 'Bob' });
  await inst.register('c@example.com', { name: 'Cyril' });
  const A = await inst.login('a@example.com');
  const Bt = await inst.login('b@example.com');
  const C = await inst.login('c@example.com');
  let res = await inst.api('GET', '/api/kb/brain/test/history');
  expect(res.status === 401 || res.status === 403 || res.status === 404, `history without a token is refused (${res.status})`);
  res = await inst.api('GET', '/api/kb/brain/test/history', { token: Bt });
  expect(res.status === 200 && T.TEST_IDS.every((x) => Array.isArray(res.json.tests[x]) && res.json.tests[x].length === 0) && res.json.sharing === false, 'empty history: four empty lists, not sharing');
  res = await inst.api('POST', '/api/kb/brain/test/start', { token: Bt, body: { test: 'iq', tzOffset: 60 } });
  expect(res.status === 400, `unknown test → 400 (${res.status})`);
  res = await inst.api('POST', '/api/kb/brain/test/start', { token: Bt, body: { test: 'big5', tzOffset: 60 } });
  expect(res.status === 200 && /^[a-z0-9]{15}$/.test(res.json.id), `start big5 → id (${res.status})`);
  const b1 = res.json.id;
  res = await inst.api('POST', '/api/kb/brain/test/finish', { token: C, body: { id: b1, answers: maxKey, tzOffset: 60 } });
  expect(res.status === 404, `someone else's attempt looks like a missing one (${res.status})`);
  res = await inst.api('POST', '/api/kb/brain/test/finish', { token: Bt, body: { id: b1, answers: allMid.slice(2), tzOffset: 60 } });
  expect(res.status === 400, `48 answers → 400 (${res.status})`);
  res = await inst.api('POST', '/api/kb/brain/test/finish', { token: Bt, body: { id: b1, answers: maxKey, scores: { E: 1 }, durationMs: 400000, tzOffset: 60 } });
  expect(res.status === 200 && res.json.result.scores.E === 100 && res.json.result.scores.S === 100 && res.json.result.test === 'big5', `finish big5 → the server's scores (${JSON.stringify(res.json && res.json.result && res.json.result.scores)})`);
  res = await inst.api('POST', '/api/kb/brain/test/finish', { token: Bt, body: { id: b1, answers: maxKey, tzOffset: 60 } });
  // the first answer lost on the way, the app asks again: the stored result, unchanged (not an error, not a re-score)
  expect(res.status === 200 && res.json.result.id === b1 && res.json.result.scores.E === 100, `finishing twice → the stored result (${res.status})`);
  res = await inst.api('POST', '/api/kb/brain/test/finish', { token: Bt, body: { id: b1, answers: allMid, tzOffset: 60 } });
  expect(res.status === 200 && res.json.result.scores.E === 100, 'a second finish with other answers does not overwrite the result');
  res = await inst.api('POST', '/api/kb/brain/test/start', { token: Bt, body: { test: 'reason', tzOffset: 60 } });
  const r1 = res.json.id;
  res = await inst.api('POST', '/api/kb/brain/test/finish', { token: Bt, body: { id: r1, answers: Array(24).fill(1), scores: { matrix: 6, series: 7, analogy: 50 }, durationMs: 600000, tzOffset: 60 } });
  expect(res.status === 200 && res.json.result.scores.analogy === 8 && res.json.result.scores.total === 21, `finish reason → clamped (${JSON.stringify(res.json && res.json.result && res.json.result.scores)})`);
  res = await inst.api('POST', '/api/kb/brain/test/start', { token: Bt, body: { test: 'eq', tzOffset: 60 } });
  expect(res.status === 200, 'an unfinished attempt is allowed');
  res = await inst.api('GET', '/api/kb/brain/test/history', { token: Bt });
  expect(res.status === 200 && res.json.tests.big5.length === 1 && res.json.tests.reason.length === 1 && res.json.tests.eq.length === 0, 'history: finished attempts only');
  const row = res.json.tests.big5[0];
  expect(row.duration_ms === 400000 && /^\d{4}-\d{2}-\d{2}$/.test(row.day) && row.version === T.TESTS.big5.version, `history row: the page's active time, day, version (${row.duration_ms} ms)`);

  console.log('== privacy: RLS, no direct writes, the admin sees nothing ==');
  res = await inst.api('GET', '/api/collections/brain_tests/records?perPage=50', { token: Bt });
  expect(res.status === 200 && res.json.items.length === 3, `the owner lists her rows (${res.json && res.json.items && res.json.items.length})`);
  res = await inst.api('GET', '/api/collections/brain_tests/records?perPage=50', { token: A });
  expect(res.status === 200 && res.json.items.length === 0, 'the instance admin sees none of them');
  res = await inst.api('GET', '/api/kb/brain/test/history', { token: A });
  expect(res.status === 200 && res.json.tests.big5.length === 0, "the admin's history holds only her own (none)");
  const bId = (await inst.api('POST', '/api/collections/users/auth-refresh', { token: Bt })).json.record.id;
  res = await inst.api('POST', '/api/collections/brain_tests/records', { token: Bt, body: { user: bId, test: 'big5', started: new Date().toISOString(), finished: new Date().toISOString(), scores: { E: 100 } } });
  expect(res.status === 400 || res.status === 403, `direct create is refused (${res.status})`);
  res = await inst.api('PATCH', `/api/collections/brain_tests/records/${b1}`, { token: Bt, body: { shared: true } });
  expect(res.status === 400 || res.status === 403 || res.status === 404, `direct update is refused (${res.status})`);

  console.log('== work style: sharing with the team ==');
  const workRun = async (tok, likert) => {
    const s = await inst.api('POST', '/api/kb/brain/test/start', { token: tok, body: { test: 'work', tzOffset: 60 } });
    return inst.api('POST', '/api/kb/brain/test/finish', { token: tok, body: { id: s.json.id, answers: { likert, choice: Array(8).fill(0) }, tzOffset: 60 } });
  };
  res = await inst.api('POST', '/api/kb/brain/test/share', { token: Bt, body: { shared: true } });
  expect(res.status === 404, `nothing to share before a work result (${res.status})`);
  res = await workRun(Bt, Array.from({ length: 30 }, (_, i) => (i % 6 === 1 ? 5 : i % 6 === 5 ? 4 : 2)));
  expect(res.status === 200 && res.json.result.scores.top.join() === 'driver,critic' && res.json.result.shared === false, `Bob's work style: driver + critic, not shared (${res.json && res.json.result && res.json.result.scores.top})`);
  res = await workRun(C, Array.from({ length: 30 }, (_, i) => (i % 6 === 3 ? 5 : i % 6 === 0 ? 4 : 1)));
  expect(res.status === 200 && res.json.result.scores.top.join() === 'connector,planner', 'Cyril: connector + planner');
  res = await inst.api('GET', '/api/kb/brain/test/team', { token: A });
  expect(res.status === 200 && res.json.people.length === 0 && res.json.missing.length === 6, 'nobody shares yet → the team view is empty (also for the admin)');
  res = await inst.api('POST', '/api/kb/brain/test/share', { token: Bt, body: { shared: 'yes' } });
  expect(res.status === 400, `shared must be true/false (${res.status})`);
  res = await inst.api('POST', '/api/kb/brain/test/share', { token: Bt, body: { shared: true } });
  expect(res.status === 200 && res.json.shared === true, 'Bob shares his work style');
  res = await inst.api('GET', '/api/kb/brain/test/team', { token: C });
  expect(res.status === 200 && res.json.people.length === 1 && res.json.people[0].name === 'Bob' && res.json.people[0].top.join() === 'driver,critic' && res.json.cover.driver === 1,
    `Cyril sees Bob's roles (${JSON.stringify(res.json && res.json.people)})`);
  expect(!JSON.stringify(res.json).includes('answers') && !JSON.stringify(res.json).includes('b@example.com'), 'the team view carries no answers and no e-mail when a name exists');
  // no name at all: the part before @, never the whole address (security checkup 10 Dec 2026)
  const SN = await inst.superuser();
  const bobId = (await inst.api('GET', '/api/collections/users/records?filter=' + encodeURIComponent('email="b@example.com"'), { token: SN })).json.items[0].id;
  await inst.api('PATCH', `/api/collections/users/records/${bobId}`, { token: SN, body: { name: '', full_name: '' } });
  res = await inst.api('GET', '/api/kb/brain/test/team', { token: C });
  expect(res.json.people.length === 1 && res.json.people[0].name === 'b' && !JSON.stringify(res.json).includes('@'), `without a name the team view shows "b", not the e-mail (${res.json.people[0] && res.json.people[0].name})`);
  await inst.api('PATCH', `/api/collections/users/records/${bobId}`, { token: SN, body: { name: 'Bob' } });
  res = await inst.api('GET', '/api/kb/brain/test/history', { token: Bt });
  expect(res.json.sharing === true && res.json.tests.work[0].shared === true, 'Bob\'s history says he shares');
  // a new result takes the switch over: the team sees the CURRENT work style, older rows are never shared
  res = await workRun(Bt, Array.from({ length: 30 }, (_, i) => (i % 6 === 2 ? 5 : i % 6 === 4 ? 4 : 1)));
  expect(res.status === 200 && res.json.result.shared === true && res.json.result.scores.top.join() === 'finisher,explorer', 'Bob\'s new result is shared in place of the old one');
  res = await inst.api('GET', '/api/kb/brain/test/team', { token: C });
  expect(res.json.people.length === 1 && res.json.people[0].top.join() === 'finisher,explorer', 'the team sees only the new result');
  res = await inst.api('GET', '/api/collections/brain_tests/records?perPage=50&filter=' + encodeURIComponent("test='work'"), { token: Bt });
  expect(res.json.items.filter((x) => x.shared).length === 1, `exactly one of Bob's work rows is shared (${res.json.items.filter((x) => x.shared).length})`);
  res = await inst.api('POST', '/api/kb/brain/test/share', { token: Bt, body: { shared: false } });
  res = await inst.api('GET', '/api/kb/brain/test/team', { token: C });
  expect(res.status === 200 && res.json.people.length === 0, 'Bob stops sharing → the team sees nothing');

  console.log('== the account export carries the attempts; others export none ==');
  const ex = (await inst.api('GET', '/api/kb/export', { token: Bt })).json;
  const exRows = (ex && ex.brain_tests) || [];
  expect(exRows.length === 5 && exRows.filter((x) => x.finished).length === 4 && exRows.some((x) => x.test === 'big5' && Array.isArray(x.answers) && x.answers.length === 50 && x.scores && x.scores.E === 100),
    `"Download all my data" includes brain_tests with answers and scores (${exRows.length} rows, one of them unfinished)`);
  const exA = (await inst.api('GET', '/api/kb/export', { token: A })).json;
  expect(Array.isArray(exA.brain_tests) && exA.brain_tests.length === 0, 'the admin exports none of Bob\'s attempts');

  console.log('== stale unfinished attempts go after a week ==');
  const ST = await inst.superuser();
  res = await inst.api('GET', '/api/collections/brain_tests/records?perPage=50&filter=' + encodeURIComponent("finished=''"), { token: Bt });
  const open = res.json.items[0];
  res = await inst.api('PATCH', `/api/collections/brain_tests/records/${open.id}`, { token: ST, body: { started: new Date(Date.now() - 8 * 86400000).toISOString().replace('T', ' ') } });
  expect(res.status === 200, 'superuser backdates the open attempt by 8 days');
  await inst.api('POST', '/api/kb/brain/test/start', { token: Bt, body: { test: 'big5', tzOffset: 60 } });
  res = await inst.api('GET', '/api/collections/brain_tests/records?perPage=50', { token: Bt });
  expect(!res.json.items.some((x) => x.id === open.id) && res.json.items.filter((x) => x.finished).length === 4 && res.json.items.some((x) => !x.finished && x.id !== open.id),
    `the stale attempt is gone, the 4 finished ones and the fresh start stay (${res.json.items.length} rows)`);

  console.log('== at most a few unfinished attempts per person ==');
  for (let i = 0; i < T.MAX_OPEN_ATTEMPTS + 4; i++) await inst.api('POST', '/api/kb/brain/test/start', { token: Bt, body: { test: 'eq', tzOffset: 60 } });
  res = await inst.api('GET', '/api/collections/brain_tests/records?perPage=100', { token: Bt });
  expect(res.json.items.filter((x) => !x.finished).length === T.MAX_OPEN_ATTEMPTS && res.json.items.filter((x) => x.finished).length === 4,
    `start in a loop leaves ${T.MAX_OPEN_ATTEMPTS} unfinished attempts, finished ones untouched (${res.json.items.length} rows)`);

  console.log('== deleting the account deletes the attempts ==');
  const cId = (await inst.api('POST', '/api/collections/users/auth-refresh', { token: C })).json.record.id;
  res = await inst.api('DELETE', `/api/collections/users/records/${cId}`, { token: ST });
  expect(res.status === 204, `superuser deletes Cyril (${res.status})`);
  res = await inst.api('GET', '/api/collections/brain_tests/records?perPage=50&filter=' + encodeURIComponent(`user='${cId}'`), { token: ST });
  expect(res.status === 200 && res.json.items.length === 0, 'his attempts went with him (cascade)');
}, { nazev: 'brain-tests-api' });
