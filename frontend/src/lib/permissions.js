// What may I do with this step? ONE answer for the whole client (analysis 5, x7-1 / x7-3).
// Until now only the map editor knew the access level in a project; Home, Tasks, the step dialog
// opened from Tasks and lite offered everything to everybody and the server refused (404/400).
//
// The rules are a copy of the SERVER's (it stays the authority; tests/step-permissions-server.js
// checks, level by level, that what this file allows the server accepts and what it denies the
// server refuses):
//   save the map (PATCH goalmaps — title, plan, assignee, add, remove, icon)   owner · co-manager · team edit
//   status of one step (POST /node-status)      whoever may save the map; the others who see it ONLY on their own work
//   request another deadline (/deadline-requests)   collaborate and up anywhere; a reader only on their own work
//   comment                                      everybody who sees the project
//   attachment / link (node_files)               whoever may save the map
//   share                                        owner · co-manager
// A locked instance (trial or subscription over) refuses every write.
//
// No imports on purpose: the unit suite tests/step-permissions.js takes the functions out of the source.

// owner · comanager (named "Edit" — may also share) · edit (the whole team edits) ·
// work (collaborate) · read · none (does not see the project, or only as a public board)
export const LEVELS = ['owner', 'comanager', 'edit', 'work', 'read', 'none'];
export const STEP_ACTIONS = ['status', 'plan', 'edit', 'assign', 'addChild', 'defer', 'icon', 'attach', 'delete', 'deadlineRequest', 'comment', 'share'];

// map = GoalMap DTO (created_by_id / created_by, shared_with, shared_with_edit, shared_with_work, team_access)
export function projectLevel(map, user) {
  if (!map || !user) return 'none';
  const email = user.email || '';
  if ((!!user.id && map.created_by_id === user.id) || (!!email && map.created_by === email)) return 'owner';
  if (!email) return 'none';
  if ((map.shared_with_edit || []).includes(email)) return 'comanager';
  if (map.team_access === 'edit') return 'edit';
  if ((map.shared_with_work || []).includes(email)) return 'work';
  if ((map.shared_with || []).includes(email) || map.team_access === 'read') return 'read';
  return 'none';
}

// level = projectLevel(…); mine = the step is MY work (I am its assignee or
// have a task hung on it — lib/nodePermissions.js, the server's `nodeIsMine`);
// locked = '' or the reason the instance is locked ('subscription.ended' | 'trial.expired').
// Returns { <action>: boolean …, reason } — reason says why something is denied:
//   ''            nothing is denied
//   'locked'      the instance is locked
//   'ownWork'     my own work in somebody else's project: status, comments, another due date
//   'othersWork'  not my work, I collaborate: comments and another due date
//   'othersRead'  not my work, I read: comments only
//   'readOnly'    I do not see this project as a member (a public board) — nothing can be written
// Each has its sentence in common:permissions.<reason> — the sentence must say exactly what the
// table above allows (tests/step-permissions.js compares them).
export function stepPermissions({ level = 'none', mine = false, locked = '' } = {}) {
  const save = !locked && (level === 'owner' || level === 'comanager' || level === 'edit');
  const sees = !locked && (save || level === 'work' || level === 'read');
  const out = { reason: locked ? 'locked' : save ? '' : !sees ? 'readOnly' : mine ? 'ownWork' : level === 'work' ? 'othersWork' : 'othersRead' };
  for (const a of STEP_ACTIONS) out[a] = save;
  out.share = save && level !== 'edit';
  out.status = save || (sees && !!mine);
  out.deadlineRequest = save || (sees && (level === 'work' || !!mine));
  out.comment = sees;
  return out;
}

// i18n key (namespace common) of the sentence that explains a denied action
export function deniedReasonKey(perms, locked) {
  // `locked` already IS the key of the strip's sentence (hooks/useWriteLock.js)
  if (perms.reason === 'locked') return locked || 'subscription.ended';
  return `permissions.${perms.reason}`;
}

// How a denied control looks everywhere (rows, badges, the step window): faded AND without its
// colour, so that it cannot be mistaken for a live one next to it. The layout does not change.
export const DENIED_CLASS = 'opacity-40 grayscale cursor-not-allowed';

// Tooltip of a denied control: what it does, and on the next line why it cannot be used now.
export const deniedTitle = (what, why) => (what ? `${what}\n${why}` : why);
