/// <reference path="../pb_data/types.d.ts" />
// Three levels (Dec 2026, Richard: "only new registrations"): the mark "this instance gives new accounts a starting
// level" (helpers.js startLevel — a team: administrators and managers in Expert, members in Everyday; a family or
// "just me": everyone in Everyday). It starts off everywhere; only the FIRST account of an instance, created with
// the rules on, sets it (helpers.js markLevelRules). An instance that already has accounts therefore keeps the old
// start for everybody, also for people invited later — even after the rules are turned on.
// The mark sits on the one instance_settings row (seeded by 1790930603).
migrate((app) => {
  const col = app.findCollectionByNameOrId("instance_settings");
  if (!col.fields.getByName("ui_level_defaults")) {
    col.fields.add(new BoolField({ name: "ui_level_defaults" }));
    app.save(col);
  }
  try { app.findFirstRecordByFilter("instance_settings", "id != ''"); } catch (err) { app.save(new Record(col)); }
}, (app) => {
  const col = app.findCollectionByNameOrId("instance_settings");
  col.fields.removeByName("ui_level_defaults");
  app.save(col);
});
