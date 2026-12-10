// Brain zone tests — routes (18 Nov 2026). Logic in brain-tests.js (the PB JSVM does not see top-level functions of
// files with routerAdd → everything through require). Rows of `brain_tests` are written ONLY here (collection rules
// for create/update/delete = null): the server decides the day, caps the duration and computes the big5/work scores.
//
//   POST /api/kb/brain/test/start   { test, tzOffset }                         → { id, day }
//   POST /api/kb/brain/test/finish  { id, answers, scores?, durationMs, tzOffset } → { ok, result, history }
//   GET  /api/kb/brain/test/history                                            → { tests: { big5: [...], … }, sharing }
//   POST /api/kb/brain/test/share   { shared }   work style only               → { ok, shared }
//   GET  /api/kb/brain/test/team                                               → { people, cover, missing, me }
//
// Private by default (owner 18 Nov 2026): nobody else — not even an admin — sees a result; the latest work style is
// shown to the team while its owner shares it. A new work result inherits the switch (the team sees the current one).
//
// Public demo (KB_DEMO=1, owner 10 Dec 2026: "keep the tests, do not store the results"): every visitor is the same
// account, so nothing is written — start hands out a token, finish scores and answers without saving, history is
// empty with `demo: true` (the app keeps the visit's results itself), sharing is refused, the team is empty.
// A record hook in demo.js is the backstop. Finishing twice is answered with the stored result (a lost answer retried).

routerAdd("POST", "/api/kb/brain/test/start", (e) => {
  const T = require(`${__hooks}/brain-tests.js`);
  const B = require(`${__hooks}/brain.js`);
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  if (minuteLimitHit($app.store(), "brain:test:start:" + e.auth.id, T.TESTS_PER_MINUTE)) return e.json(429, { error: "Too many requests" });
  const body = e.requestInfo().body || {};
  const v = T.validateTestStart(body);
  if (v.error) return e.json(400, { error: v.error });
  const now = Date.now();
  if (require(`${__hooks}/demo.js`).isDemo()) return e.json(200, { id: "demo" + v.test, day: B.localDay(now, B.clampTz(body.tzOffset)), demo: true });
  // attempts never finished go away after the finish window (a test may be continued for a week)
  try {
    const stale = $app.findRecordsByFilter("brain_tests", "user = {:u} && finished = '' && started < {:t}", "", 200, 0,
      { u: e.auth.id, t: new Date(now - T.TEST_FINISH_WINDOW_MS).toISOString().replace("T", " ") });
    for (const s of stale) { try { $app.delete(s); } catch (err) { /* already gone */ } }
  } catch (err) { /* cleanup is a bonus */ }
  const rec = new Record($app.findCollectionByNameOrId("brain_tests"));
  rec.set("user", e.auth.id);
  rec.set("test", v.test);
  rec.set("version", T.TESTS[v.test].version);
  rec.set("started", new Date(now).toISOString());
  rec.set("day", B.localDay(now, B.clampTz(body.tzOffset)));
  $app.save(rec);
  // more unfinished attempts than anyone needs: the oldest go (a script calling start in a loop fills no table)
  try {
    const open = $app.findRecordsByFilter("brain_tests", "user = {:u} && finished = ''", "-started", 200, 0, { u: e.auth.id });
    for (const o of open.slice(T.MAX_OPEN_ATTEMPTS)) { try { $app.delete(o); } catch (err) { /* already gone */ } }
  } catch (err) { /* a bonus too */ }
  return e.json(200, { id: rec.id, day: rec.getString("day") });
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024));

routerAdd("POST", "/api/kb/brain/test/finish", (e) => {
  const T = require(`${__hooks}/brain-tests.js`);
  const B = require(`${__hooks}/brain.js`);
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  if (minuteLimitHit($app.store(), "brain:test:finish:" + e.auth.id, T.TESTS_PER_MINUTE)) return e.json(429, { error: "Too many requests" });
  const body = e.requestInfo().body || {};
  const id = String(body.id || "");
  if (!/^[a-z0-9]{1,32}$/i.test(id)) return e.json(400, { error: "bad id" });
  const now = Date.now();
  if (require(`${__hooks}/demo.js`).isDemo()) {
    // scored like everywhere else, stored nowhere
    const test = id.replace(/^demo/, "");
    if (!id.startsWith("demo") || !T.isTest(test)) return e.json(404, { error: "Not found" });
    const v = T.validateTestFinish(body, now, now, test);
    if (v.error) return e.json(400, { error: v.error });
    const fin = new Date(now).toISOString().replace("T", " ");
    return e.json(200, { ok: true, demo: true, result: T.rowOut({ id: "demo" + now, test, version: v.version, day: B.localDay(now, B.clampTz(body.tzOffset)), finished: fin, duration_ms: v.durationMs, scores: v.scores, shared: false }) });
  }
  let status = 200, out = null;
  try {
    $app.runInTransaction((tx) => {
      let rec = null;
      try { rec = tx.findRecordById("brain_tests", id); } catch (err) { rec = null; }
      if (!rec || rec.getString("user") !== e.auth.id) { status = 404; out = { error: "Not found" }; return; }
      // finished already: the first answer got lost on the way and the app asks again → the stored result, not an error
      if (rec.getString("finished")) { out = T.rowOut({ id: rec.id, test: rec.getString("test"), version: rec.get("version"), day: rec.getString("day"), finished: rec.getString("finished"), duration_ms: rec.get("duration_ms"), scores: T.jsonField(rec, "scores"), shared: rec.getBool("shared") }); return; }
      const test = rec.getString("test");
      const v = T.validateTestFinish(body, Date.parse(rec.getString("started")), now, test);
      if (v.error) { status = 400; out = { error: v.error }; return; }
      const hasTz = body.tzOffset !== undefined && body.tzOffset !== null && body.tzOffset !== "";
      rec.set("finished", new Date(now).toISOString());
      rec.set("duration_ms", v.durationMs);
      rec.set("version", v.version);
      rec.set("answers", v.answers);
      rec.set("scores", v.scores);
      if (hasTz) rec.set("day", B.localDay(now, B.clampTz(body.tzOffset)));
      if (test === "work") {
        // the sharing switch follows the person's CURRENT work style: a new result takes it over from the previous one
        const prev = tx.findRecordsByFilter("brain_tests", "user = {:u} && test = 'work' && finished != '' && shared = true", "", 50, 0, { u: e.auth.id });
        rec.set("shared", prev.length > 0);
        for (const p of prev) { p.set("shared", false); tx.save(p); }
      }
      tx.save(rec);
      out = T.rowOut({ id: rec.id, test, version: v.version, day: rec.getString("day"), finished: rec.getString("finished"), duration_ms: v.durationMs, scores: v.scores, shared: rec.getBool("shared") });
    });
  } catch (err) {
    // a real failure (database, a field over its size) — said as one, never dressed up as "already finished"
    $app.logger().error("brain_test_finish", "error", String(err));
    return e.json(500, { error: "The result could not be saved." });
  }
  if (status !== 200) return e.json(status, out);
  return e.json(200, { ok: true, result: out });
}, $apis.requireAuth(), $apis.bodyLimit(32 * 1024));

routerAdd("GET", "/api/kb/brain/test/history", (e) => {
  const T = require(`${__hooks}/brain-tests.js`);
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  if (minuteLimitHit($app.store(), "brain:test:history:" + e.auth.id, 120)) return e.json(429, { error: "Too many requests" });
  if (require(`${__hooks}/demo.js`).isDemo()) return e.json(200, Object.assign(T.buildHistory([]), { demo: true }));
  const rows = [];
  for (const t of T.TEST_IDS) {
    const recs = $app.findRecordsByFilter("brain_tests", "user = {:u} && test = {:t} && finished != ''", "-finished", T.HISTORY_PER_TEST, 0, { u: e.auth.id, t: t });
    for (const r of recs) rows.push({ id: r.id, test: t, version: r.get("version"), day: r.getString("day"), finished: r.getString("finished"), duration_ms: r.get("duration_ms"), scores: T.jsonField(r, "scores"), shared: r.getBool("shared") });
  }
  return e.json(200, T.buildHistory(rows));
}, $apis.requireAuth());

routerAdd("POST", "/api/kb/brain/test/share", (e) => {
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  if (minuteLimitHit($app.store(), "brain:test:share:" + e.auth.id, 30)) return e.json(429, { error: "Too many requests" });
  if (e.auth.getString("kind") === "guest") return e.json(403, { error: "Forbidden" });
  if (require(`${__hooks}/demo.js`).isDemo()) return e.json(403, { error: "Not in the demo" });
  const body = e.requestInfo().body || {};
  if (typeof body.shared !== "boolean") return e.json(400, { error: "shared: true or false" });
  let status = 200;
  $app.runInTransaction((tx) => {
    const rows = tx.findRecordsByFilter("brain_tests", "user = {:u} && test = 'work' && finished != ''", "-finished", 200, 0, { u: e.auth.id });
    if (!rows.length) { status = 404; return; }
    // only the latest result is ever shared; older ones never are
    rows.forEach((r, i) => {
      const want = i === 0 ? body.shared : false;
      if (r.getBool("shared") !== want) { r.set("shared", want); tx.save(r); }
    });
  });
  if (status !== 200) return e.json(404, { error: "no work style result yet" });
  return e.json(200, { ok: true, shared: body.shared });
}, $apis.requireAuth(), $apis.bodyLimit(4 * 1024));

routerAdd("GET", "/api/kb/brain/test/team", (e) => {
  const T = require(`${__hooks}/brain-tests.js`);
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  if (minuteLimitHit($app.store(), "brain:test:team:" + e.auth.id, 60)) return e.json(429, { error: "Too many requests" });
  // a guest from another organisation is not part of this team (the `kind` field arrives with the guest branch)
  if (e.auth.getString("kind") === "guest") return e.json(403, { error: "Forbidden" });
  if (require(`${__hooks}/demo.js`).isDemo()) return e.json(200, Object.assign(T.buildTeam([], []), { me: e.auth.id, demo: true }));
  const recs = $app.findRecordsByFilter("brain_tests", "test = 'work' && finished != '' && shared = true", "-finished", 1000, 0);
  const seen = {};
  const rows = [];
  for (const r of recs) {
    const u = r.getString("user");
    if (seen[u]) continue;
    seen[u] = true;
    rows.push({ user: u, day: r.getString("day"), shared: true, scores: T.jsonField(r, "scores") });
  }
  // only the people who share are read (not the whole user table)
  const users = rows.length ? $app.findRecordsByIds("users", rows.map((r) => r.user)) : [];
  const members = users.map((u) => ({ id: u.id, name: T.memberName(u), guest: u.getString("kind") === "guest" }));
  const team = T.buildTeam(rows, members);
  team.me = e.auth.id;
  return e.json(200, team);
}, $apis.requireAuth());
