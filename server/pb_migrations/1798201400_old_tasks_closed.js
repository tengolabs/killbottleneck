/// <reference path="../pb_data/types.d.ts" />
// The old task records (`tasks`) and their comments (`task_comments`) are closed for writing: a task is a step of
// a project since August 2026, the records were deleted on every instance by 1787240000 and nothing in the product reads
// them any more. Creating a task has been refused by the rule since 1787250000; now nobody but the superuser changes or
// deletes one or comments on it either, so the request hooks that used to guard those writes are gone.
// The collections stay ("Download my data" lists them), and so do the rules for READING: a browser tab left open on
// an older version still asks for the tasks of a project and must get an empty list, not an error.
migrate((app) => {
  const tasks = app.findCollectionByNameOrId("tasks");
  tasks.updateRule = null;
  tasks.deleteRule = null;
  app.save(tasks);

  const comments = app.findCollectionByNameOrId("task_comments");
  comments.createRule = null;
  comments.updateRule = null;
  comments.deleteRule = null;
  app.save(comments);
}, (app) => {
  // down: nothing — closing the old records is a decision, and the hooks that guarded the writes are not there any more
});
