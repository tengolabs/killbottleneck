/// <reference path="../pb_data/types.d.ts" />
// Refresh tokens for OAuth MCP clients (22 Dec 2026). Consumer agents (ChatGPT, Grok, Claude)
// keep a connection for months and renew it silently; without a refresh token the person had
// to sign in again every 90 days. All rules null — only the routes in oauth-lib.js touch it.
// A refresh token belongs to ONE access token (the api_keys record in `key`): deleting that
// key in the app ("API keys") revokes the refresh token too — it is checked on every use.
migrate((app) => {
  const usersId = app.findCollectionByNameOrId("users").id;
  const c = new Collection({
    type: "base",
    name: "oauth_refresh",
    fields: [
      { name: "token_hash", type: "text", required: true },      // sha256 — the token itself is never stored
      { name: "client_id", type: "text", required: true },
      { name: "user", type: "relation", collectionId: usersId, maxSelect: 1, required: true, cascadeDelete: true },
      { name: "scope", type: "select", values: ["read", "read_write"], maxSelect: 1, required: true },
      { name: "key", type: "text", required: true },             // id of the api_keys record issued with it
      { name: "expires_at", type: "date", required: true },
      { name: "created", type: "autodate", onCreate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_oauth_refresh_hash ON oauth_refresh (token_hash)",
      "CREATE INDEX idx_oauth_refresh_key ON oauth_refresh (key)",
    ],
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
  });
  app.save(c);
}, (app) => {
  try { const c = app.findCollectionByNameOrId("oauth_refresh"); if (c) app.delete(c); } catch (err) { /* gone */ }
});
