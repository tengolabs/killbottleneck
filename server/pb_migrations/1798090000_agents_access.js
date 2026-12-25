/// <reference path="../pb_data/types.d.ts" />
// The administrator's switch "members may connect AI agents and use API keys" (23 Dec 2026).
// instance_settings.agents = { members: false } turns API access off for everybody who is not an
// administrator; a missing value means on, so nothing changes for existing instances. A JSON
// field, like ai_kredity: a plain bool could not tell "off" from "never set". Read and written
// through helpers.js (agentsForMembers / saveAgentsForMembers), enforced in apiKeyAuth.
migrate((app) => {
  const c = app.findCollectionByNameOrId("instance_settings");
  if (!c.fields.getByName("agents")) {
    c.fields.add(new JSONField({ name: "agents", maxSize: 256 }));
    app.save(c);
  }
}, (app) => {
  const c = app.findCollectionByNameOrId("instance_settings");
  if (c.fields.getByName("agents")) {
    c.fields.removeByName("agents");
    app.save(c);
  }
});
