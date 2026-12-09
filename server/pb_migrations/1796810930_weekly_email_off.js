/// <reference path="../pb_data/types.d.ts" />
// Weekly overview e-mail (9 Dec 2026): on for everybody, so the field stores the opposite — "turned it off".
// A new bool is false for every existing and future account (registration, /invite, Google login) without
// a data migration; the owner turns it off in Settings → Notifications (users update hook, like sumar_email).
migrate((app) => {
  const u = app.findCollectionByNameOrId("users");
  u.fields.add(new Field({ name: "weekly_email_off", type: "bool" }));
  app.save(u);
}, (app) => {
  const u = app.findCollectionByNameOrId("users");
  u.fields.removeByName("weekly_email_off");
  app.save(u);
});
