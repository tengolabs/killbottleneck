/// <reference path="../pb_data/types.d.ts" />
// The e-mail about a kind of notice the person has switched off in the bell waits for the mail server on a row of its own
// (extra.mail.only, helpers.js notify). That row is no notice: nobody gets to see it in the bell, not even for the minute it
// is there (review of 23 Dec 2026).
const NO_WAITING_MAIL = " && extra.mail.only != true";
const RULES = ["listRule", "viewRule"];
migrate((app) => {
  const c = app.findCollectionByNameOrId("notifications");
  for (const r of RULES) if (c[r] && !String(c[r]).includes(NO_WAITING_MAIL)) c[r] = String(c[r]) + NO_WAITING_MAIL;
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("notifications");
  for (const r of RULES) if (c[r]) c[r] = String(c[r]).split(NO_WAITING_MAIL).join("");
  app.save(c);
});
