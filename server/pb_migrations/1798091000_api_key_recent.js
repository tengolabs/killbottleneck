/// <reference path="../pb_data/types.d.ts" />
// What a connected agent did (23 Dec 2026): api_keys.recent holds the last tool calls made through
// the remote MCP server with this key or connection — when, which tool, whether it failed. Only the
// tool's name, never its arguments or anything from the data. Written by mcp-tools.js
// (noteToolCall) with a targeted UPDATE of this column, read by GET /api/kb/api-keys for the owner.
migrate((app) => {
  const c = app.findCollectionByNameOrId("api_keys");
  if (!c.fields.getByName("recent")) {
    c.fields.add(new JSONField({ name: "recent", maxSize: 4096 }));
    app.save(c);
  }
}, (app) => {
  const c = app.findCollectionByNameOrId("api_keys");
  if (c.fields.getByName("recent")) {
    c.fields.removeByName("recent");
    app.save(c);
  }
});
