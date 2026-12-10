/// <reference path="../pb_data/types.d.ts" />
// Brain zone tests (owner's plan 18 Nov 2026): one row per test attempt — personality (big5), reasoning, emotional
// intelligence (eq), work style. Personal data: the owner reads her own rows (RLS); writes go exclusively through the
// routes in brain-tests.pb.js. The work style is shown to the team only through /api/kb/brain/test/team while the
// owner shares it (`shared`). An instance superuser can read the table like any other. Deleting the account deletes
// the rows (cascade) and "Download all my data" exports them.
//
//   test        text    a test id of TESTS in pb_hooks/brain-tests.js
//   version     number  version of the test's items/key the attempt was taken with
//   started     date    set by /test/start; `finished` empty = attempt not finished (dropped after 7 days)
//   finished    date    set by /test/finish
//   duration_ms number  active time measured by the page (also across visits), capped at a week
//   day         text    YYYY-MM-DD, the user's local day of the finish
//   answers     json    raw answers (big5: 50 × 1–5; work: { likert, choice }; reason/eq: compact per-item entries)
//   scores      json    big5/work computed by the server; reason/eq sent by the page and clamped
//   shared      bool    work style only: visible to the team (owner's switch)
migrate((app) => {
  const usersId = app.findCollectionByNameOrId("users").id;
  let col;
  try { col = app.findCollectionByNameOrId("brain_tests"); } catch (err) { col = null; }
  if (col) return;
  col = new Collection({
    type: "base",
    name: "brain_tests",
    fields: [
      { name: "user", type: "relation", collectionId: usersId, maxSelect: 1, required: true, cascadeDelete: true },
      { name: "test", type: "text", required: true, max: 20 },
      { name: "version", type: "number", onlyInt: true, min: 0, max: 999 },
      { name: "started", type: "date", required: true },
      { name: "finished", type: "date" },
      { name: "duration_ms", type: "number", onlyInt: true, min: 0 },
      { name: "day", type: "text", max: 10 },
      { name: "answers", type: "json", maxSize: 16384 },
      { name: "scores", type: "json", maxSize: 4096 },
      { name: "shared", type: "bool" },
      { name: "created", type: "autodate", onCreate: true },
      { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE INDEX idx_brain_tests_user_test ON brain_tests (user, test, finished)",
      "CREATE INDEX idx_brain_tests_shared ON brain_tests (test, shared)",
    ],
    listRule: "user = @request.auth.id",
    viewRule: "user = @request.auth.id",
    createRule: null,
    updateRule: null,
    deleteRule: null,
  });
  app.save(col);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("brain_tests")); } catch (err) { /* already gone */ }
});
