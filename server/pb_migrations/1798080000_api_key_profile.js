/// <reference path="../pb_data/types.d.ts" />
// Which set of tools a connection gets. Empty = everything (a hand-made API key, a tool on the person's
// computer). "personal" = an agent that signed in from the web (ChatGPT, Grok, Muse…): tasks, projects, the
// calendar and people, without pages, rules, managing calendars and images. Set by the OAuth token endpoint
// (oauth-lib.js), enforced in apiKeyAuth (helpers.js) and in /mcp (mcp-tools.js). Keys issued before this
// field stay empty and keep what they had.
migrate((app) => {
  const keys = app.findCollectionByNameOrId("api_keys");
  if (!keys.fields.getByName("profile")) {
    keys.fields.add(new TextField({ name: "profile", max: 20 }));
    app.save(keys);
  }
}, (app) => {
  const keys = app.findCollectionByNameOrId("api_keys");
  if (keys.fields.getByName("profile")) {
    keys.fields.removeByName("profile");
    app.save(keys);
  }
});
