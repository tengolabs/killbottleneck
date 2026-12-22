/// <reference path="../pb_data/types.d.ts" />
// EVERY ACCESS RULE ASKS FOR A SIGNED-IN CALLER FIRST.
//
// A record may stay after the account of its author is gone (invoices, the login history, clients, contacts and
// comments of a deleted member): its owner is then empty. A rule like `owner = @request.auth.id` must not be the only
// condition on such a record, because a caller without a session has an empty id as well. Migration 1794393800 put the
// guard `@request.auth.id != ""` on the six collections it was changing; the collections below still relied on the
// comparison alone.
//
// All of them get the guard, also those whose records always go with the account today: whether an owner can become
// empty is decided elsewhere (`cascadeDelete` of the relation) and has already changed once. The suite
// tests/rules-signed-in.js walks through every collection of a running instance and fails on a rule without the guard,
// so a new collection cannot be forgotten.
//
// For a signed-in person nothing changes: the original rule stays as it was, in brackets.
// Idempotent; timestamp = current time (automigrate=0).
const GUARD = '@request.auth.id != ""';
const RULES = ["listRule", "viewRule", "createRule", "updateRule", "deleteRule"];
const COLLECTIONS = [
  "users", "goalmaps", "map_shares", "comments", "loginlogs", "uploads", "buffer_nodes", "org_settings", "notifications",
  "api_keys", "daily_summaries", "clients", "external_contacts", "reports", "node_reminders", "invoices",
  "invoicing_profiles", "ai_chats", "ai_chat_prubeh", "ai_memory", "ai_documents", "brain_results", "brain_tests",
];
// Open to everybody on purpose: self sign-up, and the name, logo and look of the organization on the sign-in page.
// (Built-in templates are the third such thing; `templates` is not in the list above, its write rules have the guard.)
const PUBLIC_ON_PURPOSE = { "users.createRule": true, "org_settings.listRule": true, "org_settings.viewRule": true };

migrate((app) => {
  for (const name of COLLECTIONS) {
    let col = null;
    try { col = app.findCollectionByNameOrId(name); } catch (err) { col = null; }
    if (!col) continue;
    let changed = false;
    for (const r of RULES) {
      const rule = col[r];
      if (rule === null || rule === undefined || PUBLIC_ON_PURPOSE[name + "." + r]) continue; // null = server only
      const text = String(rule).trim();
      if (text === GUARD || text.indexOf(GUARD + " && ") === 0) continue;
      // an empty rule (= public, set by hand) has nothing to wrap: `GUARD && ()` is not a valid filter
      col[r] = text === "" ? GUARD : GUARD + " && (" + text + ")";
      changed = true;
    }
    if (changed) app.save(col);
  }
}, () => {
  // Down: the guard STAYS — taking it away would only open ownerless records to callers without a session.
});
