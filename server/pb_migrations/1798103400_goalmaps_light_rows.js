/// <reference path="../pb_data/types.d.ts" />
// The list of somebody's projects without their steps (helpers.js mapRows) still read the whole table: the steps lie in the
// same rows. With sixty big projects every message to the assistant went through all of them on the disk, and each database
// connection kept up to 32 MB of what it had read (24 Dec 2026). This index holds everything such a light row needs, so the
// table itself is not touched. ⚠️ A column added to MAP_ROW belongs here too.
const NAME = "idx_goalmaps_light_rows";
const INDEX = "CREATE INDEX " + NAME + " ON goalmaps (archived, updated, id, title, project_number, owner, owner_email, team_access, archived_at, kind)";
migrate((app) => {
  const c = app.findCollectionByNameOrId("goalmaps");
  if (c.indexes.some((i) => String(i).includes(NAME))) return;
  c.indexes = c.indexes.concat([INDEX]);
  app.save(c);
}, (app) => {
  const c = app.findCollectionByNameOrId("goalmaps");
  c.indexes = c.indexes.filter((i) => !String(i).includes(NAME));
  app.save(c);
});
