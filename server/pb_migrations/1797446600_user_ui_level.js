/// <reference path="../pb_data/types.d.ts" />
// The view a person works in (Dec 2026, "three levels"): '' = as before (a wide window the full app,
// a phone the simplified view), 'base' = the Everyday view, 'full' = the full app. An account field
// (like skin_id / align_lock): the choice travels with the person between devices and the users
// RLS (self / admin) already covers it. The Focus mode (the simplified view) stays a choice of the
// device (frontend lib/liteMode.js) — it is not a level of the account.
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new SelectField({
    name: "ui_level",
    values: ["base", "full"],
    maxSelect: 1,
  }));
  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("ui_level");
  app.save(users);
});
