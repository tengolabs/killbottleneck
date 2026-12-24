/// <reference path="../pb_data/types.d.ts" />
// One notice about many tasks changed at once carries their ids in `extra`. With 2000 bytes the row of a person whose
// 40 tasks were deleted (or 80 moved) by one write was refused — and the notices of everybody after them with it: the
// bigger the change, the surer nobody heard about it (23 Dec 2026). A project has at most 1000 tasks.
migrate((app) => {
  const c = app.findCollectionByNameOrId("notifications");
  c.fields.getByName("extra").maxSize = 200000;
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("notifications");
  c.fields.getByName("extra").maxSize = 2000;
  app.save(c);
});
