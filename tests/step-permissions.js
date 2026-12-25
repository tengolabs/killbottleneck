// "What may I do with this step?" — frontend/src/lib/permissions.js (analysis 5, x7-1 / x7-3).
// Unit, no Docker: the table level × action, the level read from a project's sharing, and what
// the row actions (lib/taskActions.js `rowActionAccess`) grey out, and which steps are "my work"
// (lib/nodePermissions.js — the map editor; pages/Tasks.jsx permsOf — the table, the board, the step window).
// The same table is checked against the SERVER in tests/step-permissions-server.js.
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const ok = (c, m) => (c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)));

const SRC = path.join(__dirname, '../frontend/src');
const permSrc = fs.readFileSync(path.join(SRC, 'lib/permissions.js'), 'utf8');
const P = new Function(permSrc.replace(/^export /gm, '') + '\nreturn { LEVELS, STEP_ACTIONS, projectLevel, stepPermissions, deniedReasonKey, deniedTitle, DENIED_CLASS };')();

// The table — written here by hand from the server's rules (NOT generated from the function).
// Columns: status plan edit assign addChild defer icon attach delete deadlineRequest comment share rename
// Rows: <level>/<whose>, whose = mine | other, "+added" = I added the step (its server stamp addedBy is me)
const A = ['status', 'plan', 'edit', 'assign', 'addChild', 'defer', 'icon', 'attach', 'delete', 'deadlineRequest', 'comment', 'share', 'rename'];
const TABLE = {
  'owner/mine':       '1 1 1 1 1 1 1 1 1 1 1 1 1',
  'owner/other':      '1 1 1 1 1 1 1 1 1 1 1 1 1',
  'comanager/mine':   '1 1 1 1 1 1 1 1 1 1 1 1 1',
  'comanager/other':  '1 1 1 1 1 1 1 1 1 1 1 1 1',
  'edit/mine':        '1 1 1 1 1 1 1 1 1 1 1 0 1',
  'edit/other':       '1 1 1 1 1 1 1 1 1 1 1 0 1',
  'work/mine':        '1 1 0 0 1 0 0 0 0 1 1 0 0', // + plan and add (Richard 17 Dec 2026)
  'work/mine+added':  '1 1 0 0 1 1 0 0 1 1 1 0 1', // + rename, delete, stash of a step I added (Richard 23 Dec 2026)
  'work/other':       '0 0 0 0 0 0 0 0 0 1 1 0 0', // no step under somebody else's (Richard 24 Dec 2026)
  'work/other+added': '0 0 0 0 0 0 0 0 0 1 1 0 0', // added by me, handed to somebody else: no longer mine
  'read/mine':        '1 0 0 0 0 0 0 0 0 1 1 0 0',
  'read/mine+added':  '1 0 0 0 0 0 0 0 0 1 1 0 0', // a reader (e.g. a former collaborator) renames nothing
  'read/other':       '0 0 0 0 0 0 0 0 0 0 1 0 0',
  'none/mine':        '0 0 0 0 0 0 0 0 0 0 0 0 0',
  'none/other':       '0 0 0 0 0 0 0 0 0 0 0 0 0',
};
const rowInput = (row) => { const [level, whose] = row.split('/'); return { level, mine: whose.startsWith('mine'), added: whose.endsWith('+added') }; };
module.exports = { A, TABLE, rowInput };
if (require.main !== module) return;

console.log('== level × action ==');
ok(JSON.stringify(P.STEP_ACTIONS) === JSON.stringify(A), 'the function knows exactly the thirteen actions of the table');
for (const [row, bits] of Object.entries(TABLE)) {
  const perms = P.stepPermissions(rowInput(row));
  const got = A.map((a) => (perms[a] ? '1' : '0')).join(' ');
  ok(got === bits, `${row.padEnd(16)} ${got}${got === bits ? '' : `  (expected ${bits})`}`);
}

console.log('== a new step into the project = under its goal (Richard 24 Dec 2026) ==');
{
  // "add into the project" asks with apex: a collaborator adds under the goal, a reader and a stranger do not,
  // and a locked instance refuses it to everybody
  const goal = (level, locked = '') => P.stepPermissions({ level, apex: true, locked }).addChild;
  ok(['owner', 'comanager', 'edit', 'work'].every((l) => goal(l)), 'owner, co-manager, team edit and a collaborator add under the goal');
  ok(!goal('read') && !goal('none'), 'a reader and somebody who does not see the project add nothing, not even under the goal');
  ok(P.LEVELS.every((l) => !goal(l, 'subscription.ended')), 'a locked instance: nobody adds under the goal');
  ok(!P.stepPermissions({ level: 'work' }).addChild && P.stepPermissions({ level: 'work', mine: true }).addChild,
    'a collaborator under a step: only their own work (without apex the step is a step, not the goal)');
}

console.log('== reasons and the lock ==');
{
  ok(P.stepPermissions({ level: 'owner' }).reason === '', 'owner: nothing denied, no reason');
  ok(P.stepPermissions({ level: 'work', mine: true }).reason === 'ownWork', 'collaborate, my work: reason „my own work“');
  ok(P.stepPermissions({ level: 'work', mine: true, added: true }).reason === 'ownAdded', 'collaborate, my work that I added: its own reason (rename and delete too)');
  ok(P.stepPermissions({ level: 'work', mine: false, added: true }).reason === 'othersWork', 'collaborate, added by me but handed over: „not yours“');
  ok(P.stepPermissions({ level: 'read', mine: true }).reason === 'ownWorkRead', 'read, my work: its own reason (a reader does not plan — Richard 17 Dec 2026)');
  ok(P.stepPermissions({ level: 'work', mine: false }).reason === 'othersWork', 'collaborate, not my work: „not yours — comment and propose a date“');
  ok(P.stepPermissions({ level: 'read', mine: false }).reason === 'othersRead', 'read, not my work: „not yours — read and comment“');
  ok(P.stepPermissions({ level: 'none' }).reason === 'readOnly', 'no membership (public board): „read only“');
  ok(P.stepPermissions().reason === 'readOnly' && !P.stepPermissions().status, 'no input at all = nothing allowed (safe default)');
  for (const level of P.LEVELS) {
    const perms = P.stepPermissions({ level, mine: true, locked: 'subscription.ended' });
    ok(A.every((a) => perms[a] === false) && perms.reason === 'locked', `locked instance, ${level}: every action denied`);
  }
  ok(P.deniedReasonKey(P.stepPermissions({ level: 'owner', locked: 'subscription.ended' }), 'subscription.ended') === 'subscription.ended', 'lock reason = the sentence of the strip (subscription)');
  ok(P.deniedReasonKey(P.stepPermissions({ level: 'owner', locked: 'trial.expired' }), 'trial.expired') === 'trial.expired', 'lock reason = the sentence of the strip (trial)');
  ok(P.deniedReasonKey(P.stepPermissions({ level: 'work', mine: true }), '') === 'permissions.ownWork', 'collaborate, mine → permissions.ownWork');
  ok(P.deniedReasonKey(P.stepPermissions({ level: 'none' }), '') === 'permissions.readOnly', 'none → permissions.readOnly');
  const cat = (l) => JSON.parse(fs.readFileSync(path.join(SRC, `i18n/${l}/common.json`), 'utf8'));
  // The sentence of a reason names EXACTLY what the table allows on that row (wave 1 review: "you
  // can only change the status" was not true — commenting and proposing a date go too).
  const SAYS = {
    cs: { status: /měnit stav/, plan: /plán/, deadlineRequest: /navrhnout (jiný )?termín/, comment: /komentovat/, rename: /přejmenovat/, delete: /smazat/ },
    en: { status: /change (the|its) status/, plan: /plan/, deadlineRequest: /propose a (different )?due date/, comment: /comment/, rename: /rename/, delete: /delete/ },
  };
  for (const [row, reason] of [['work/mine', 'ownWork'], ['work/mine+added', 'ownAdded'], ['read/mine', 'ownWorkRead'], ['work/other', 'othersWork'], ['read/other', 'othersRead']]) {
    const bits = TABLE[row].split(' ');
    const allowed = (a) => bits[A.indexOf(a)] === '1';
    for (const l of ['cs', 'en']) {
      const s = cat(l).permissions[reason];
      ok(typeof s === 'string' && Object.keys(SAYS[l]).every((a) => SAYS[l][a].test(s) === allowed(a)), `${l} ${row}: the sentence names exactly what is allowed — ${s}`);
      ok(/\.$/.test(s || ''), `${l} ${row}: the sentence ends with a full stop`);
    }
  }
  // one short sentence (it wrapped to three lines in the toast and left a lone "O" on the phone)
  ok(cat('cs').permissions.ownWork === 'U své práce můžete měnit stav a plán, komentovat a navrhnout termín.'
    && cat('en').permissions.ownWork === 'You can change the status and the plan of your own work, comment and propose a due date.', 'own work: one short sentence, no second one about the owner');
  ok(cat('cs').permissions.ownWorkRead === 'U své práce můžete měnit stav, komentovat a navrhnout termín.'
    && cat('en').permissions.ownWorkRead === 'You can change the status of your own work, comment and propose a due date.', 'own work of a reader: the same sentence without the plan');
  ok(/není váš/.test(cat('cs').permissions.othersRead) && /není váš/.test(cat('cs').permissions.othersWork), 'somebody else\'s task says so (true for an unassigned one too)');
  ok(/\.$/.test(cat('cs').permissions.readOnly) && /\.$/.test(cat('en').permissions.readOnly), 'read only: with a full stop');
  ok(!('ownWorkOnly' in cat('cs').permissions) && !('ownWorkOnly' in cat('en').permissions), 'the old one-size sentence is gone');
  // the tooltip of a denied control says both: what it does and why not
  ok(P.deniedTitle('Odložit do zásobníku', 'Proč ne.') === 'Odložit do zásobníku\nProč ne.' && P.deniedTitle('', 'Proč ne.') === 'Proč ne.', 'deniedTitle = what + why (why alone when there is no label)');
  // one look for every denied control; every component takes it from here
  ok(/opacity-40/.test(P.DENIED_CLASS) && /grayscale/.test(P.DENIED_CLASS) && /cursor-not-allowed/.test(P.DENIED_CLASS), `one look of a denied control: ${P.DENIED_CLASS}`);
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.jsx$/.test(e.name) ? [path.join(d, e.name)] : []));
  const own = walk(SRC).filter((f) => /data-denied/.test(fs.readFileSync(f, 'utf8')) && !/DENIED_CLASS|DENIED\b/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(SRC, f));
  ok(own.length === 0, `every file that marks a control as denied uses the shared look (${own.join(', ') || 'all'})`);
}

console.log('== the level from a project\'s sharing ==');
{
  const me = { id: 'u1', email: 'me@x.cz' };
  const map = (o) => Object.assign({ id: 'm', created_by_id: 'boss', created_by: 'boss@x.cz', shared_with: [], shared_with_edit: [], shared_with_work: [], team_access: '' }, o);
  ok(P.projectLevel(map({ created_by_id: 'u1', created_by: 'me@x.cz' }), me) === 'owner', 'my own project → owner');
  ok(P.projectLevel(map({ created_by_id: 'u1', created_by: 'me@x.cz' }), { email: 'me@x.cz' }) === 'owner', 'owner recognised by e-mail alone (the Tasks table knows only the e-mail)');
  ok(P.projectLevel(map({ shared_with: ['me@x.cz'], shared_with_edit: ['me@x.cz'] }), me) === 'comanager', 'named „Edit“ → comanager');
  ok(P.projectLevel(map({ team_access: 'edit' }), me) === 'edit', 'team edit → edit');
  ok(P.projectLevel(map({ shared_with: ['me@x.cz'], shared_with_work: ['me@x.cz'] }), me) === 'work', 'named „Collaborate“ → work');
  ok(P.projectLevel(map({ shared_with: ['me@x.cz'] }), me) === 'read', 'named read → read');
  ok(P.projectLevel(map({ team_access: 'read' }), me) === 'read', 'team read → read');
  ok(P.projectLevel(map({ team_access: 'read', shared_with: ['me@x.cz'], shared_with_work: ['me@x.cz'] }), me) === 'work', 'team read + named collaborate → the higher one (work)');
  ok(P.projectLevel(map({ team_access: 'edit', shared_with_work: ['me@x.cz'] }), me) === 'edit', 'team edit + named collaborate → edit');
  ok(P.projectLevel(map({ is_public: true }), me) === 'none', 'somebody else\'s public board → none (public gives no write)');
  ok(P.projectLevel(map({ shared_with_edit: ['other@x.cz'] }), me) === 'none', 'shared with somebody else → none');
  ok(P.projectLevel(null, me) === 'none' && P.projectLevel(map({}), null) === 'none', 'no project / no user → none');
}

console.log('== row actions (My day, Tasks, lite) ==');
{
  const taSrc = fs.readFileSync(path.join(SRC, 'lib/taskActions.js'), 'utf8');
  const fn = (name) => {
    const start = taSrc.search(new RegExp('(export )?function ' + name + '\\b'));
    let i = taSrc.indexOf('{', taSrc.indexOf(')', start)), depth = 0;
    for (; i < taSrc.length; i++) { if (taSrc[i] === '{') depth++; else if (taSrc[i] === '}') { depth--; if (depth === 0) { i++; break; } } }
    return taSrc.slice(start, i).replace(/^export /, '');
  };
  const T = new Function('stepPermissions', 'deniedReasonKey', `${fn('toTarget')}\n${fn('availableActions')}\n${fn('rowActionAccess')}\nreturn { availableActions, rowActionAccess };`)(P.stepPermissions, P.deniedReasonKey);
  const step = { kind: 'node', id: 'n1', mapId: 'm1', status: 'todo' };
  const d = (item, access) => Object.keys(T.rowActionAccess(item, access).denied).sort().join(',');
  ok(JSON.stringify(T.availableActions(step)) === '["done","plan"]', 'the OFFER of a row stays the same for everybody (done, plan) — nothing disappears');
  ok(d(step, null) === '', 'no access information → nothing denied (as before)');
  ok(d(step, { level: 'owner', mine: true, locked: '' }) === '', 'owner: nothing denied');
  ok(d(step, { level: 'edit', mine: false, locked: '' }) === '', 'team edit: nothing denied');
  ok(d(step, { level: 'work', mine: true, locked: '' }) === '', 'collaborate, my step: done and the plan go (Richard 17 Dec 2026)');
  ok(d(step, { level: 'read', mine: true, locked: '' }) === 'plan', 'read, my step: only the plan is denied');
  ok(d(step, { level: 'work', mine: false, locked: '' }) === 'done,plan', 'collaborate, somebody else\'s step: done and plan denied');
  ok(T.rowActionAccess(step, { level: 'read', mine: true, locked: '' }).reasonKey === 'permissions.ownWorkRead', 'the reason of the denied plan on a reader\'s own step = „my own work“ without the plan');
  ok(T.rowActionAccess(step, { level: 'work', mine: false, locked: '' }).reasonKey === 'permissions.othersWork', 'the reason on somebody else\'s step = „not yours“');
  ok(d(step, { level: 'owner', mine: true, locked: 'subscription.ended' }) === 'done,focus,plan', 'locked instance: done, plan and the focus star denied');
  ok(T.rowActionAccess(step, { level: 'owner', mine: true, locked: 'subscription.ended' }).reasonKey === 'subscription.ended', 'the reason on a locked instance = the strip\'s sentence');
  const idea = { kind: 'idea', id: 'b1' };
  ok(d(idea, { level: 'none', mine: true, locked: '' }) === '', 'an idea is my own record — the project level does not apply');
  ok(d(idea, { level: 'owner', mine: true, locked: 'trial.expired' }).includes('plan'), 'an idea on a locked instance: plan denied');
  ok(d({ kind: 'task', id: 't1', mapId: 'm1' }, { level: 'work', mine: true, locked: '' }) === '', 'a leftover task record is not a step — not denied by the project level');
}

console.log('== "my work" = I am the assignee: the map editor and the Tasks page ==');
{
  // lib/nodePermissions.js has no imports — the same rule as the server's `nodeIsMine`
  const npSrc = fs.readFileSync(path.join(SRC, 'lib/nodePermissions.js'), 'utf8');
  const N = new Function(npSrc.replace(/^export /gm, '') + '\nreturn { mojePracovniUzlyZ };')();
  const node = (id, owner) => ({ id, data: { owner } });
  const nodes = [node('a', 'me@x.cz'), node('b', 'boss@x.cz'), node('c', 'me@x.cz'), node('d', ''), { id: 'e' }];
  const set = (x) => [...x].sort().join(',');
  ok(set(N.mojePracovniUzlyZ(nodes, 'me@x.cz')) === 'a,c', 'my steps → a,c');
  ok(set(N.mojePracovniUzlyZ(nodes, 'boss@x.cz')) === 'b', 'the same steps seen by the boss → b');
  ok(N.mojePracovniUzlyZ(nodes, '').size === 0 && N.mojePracovniUzlyZ(nodes, undefined).size === 0, 'nobody signed in → nothing is mine (an unassigned step does not match an empty e-mail)');
  ok(P.stepPermissions({ level: 'read', mine: true }).status === true && P.stepPermissions({ level: 'read', mine: false }).status === false, 'a reader: the status of my own step yes, of somebody else\'s no');

  // wiring: the page answers once — for the table, the board and the step window; nobody has a rule of their own
  const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
  const page = read('pages/Tasks.jsx');
  ok(/mine: !!assignee && assignee === user\?\.email/.test(page), 'Tasks page: my work = the assignee is me, an empty one never');
  ok(/permsOf=\{permsOf\}/.test(page) && /whyNot=\{whyNotStatus\}/.test(page) && /permsOf\(map\.id, rawNode\.data\?\.owner\)/.test(page), 'the table, the board and the step window get that one answer');
  ok(/permsOf\(item\.map_id, item\.assignee_email\)/.test(read('components/tasks/table/NodeItemRow.jsx')), 'the table row asks it');
  const own = ['components/tasks/TaskTable.jsx', 'components/tasks/TaskBoard.jsx', 'components/tasks/table/NodeItemRow.jsx'].filter((f) => /stepPermissions|projectLevel/.test(read(f)));
  ok(own.length === 0, `no second set of rules in the table or on the board (${own.join(', ') || 'none'})`);
  ok(/mojePracovniUzlyZ\(nodes, user\?\.email\)/.test(read('pages/GoalMapEditor.jsx')), 'the map editor uses the shared function');
}

console.log('== which projects a picker offers: one rule for all of them (code analysis 6, F2-10) ==');
{
  const opSrc = fs.readFileSync(path.join(SRC, 'lib/offeredProjects.js'), 'utf8');
  const { offeredProjects } = new Function('projectLevel', 'stepPermissions', opSrc.replace(/^import .*$/gm, '').replace(/^export /gm, '') + '\nreturn { offeredProjects };')(P.projectLevel, P.stepPermissions);
  const me = { id: 'u1', email: 'me@x.cz' };
  const maps = [
    { id: 'mine', created_by_id: 'u1' }, { id: 'archived', created_by_id: 'u1', archived: true }, { id: 'org', created_by_id: 'u1', kind: 'org' },
    { id: 'process', created_by_id: 'u1', kind: 'process' }, { id: 'edit', shared_with: ['me@x.cz'], shared_with_edit: ['me@x.cz'] }, { id: 'team-edit', team_access: 'edit' },
    { id: 'work', shared_with: ['me@x.cz'], shared_with_work: ['me@x.cz'] }, { id: 'read', shared_with: ['me@x.cz'] }, { id: 'team-read', team_access: 'read' }, { id: 'foreign' },
  ];
  const ids = (list) => list.map((m) => m.id).join(' ');
  ok(ids(offeredProjects(maps)) === 'mine process edit team-edit work read team-read foreign', `to choose from: no archived one, no structure of the organisation (${ids(offeredProjects(maps))})`);
  ok(ids(offeredProjects(maps, { addBy: me })) === 'mine process edit team-edit work', `to add a task: only where I may (${ids(offeredProjects(maps, { addBy: me }))})`);
  ok(offeredProjects(null).length === 0 && offeredProjects(undefined, { addBy: me }).length === 0, 'nothing loaded yet → nothing offered');
  const pickers = ['pages/Tasks.jsx', 'lite/LiteQuickAdd.jsx', 'hooks/useTimeProjects.js', 'components/asistent/NovyDokument.jsx', 'components/asistent/StrankyPohled.jsx'];
  const without = pickers.filter((f) => !/offeredProjects\(/.test(fs.readFileSync(path.join(SRC, f), 'utf8')));
  ok(without.length === 0, `every picker asks the rule (without it: ${without.join(', ') || 'none'})`);
  // the rule reads what the listing brings — a field left out of `fields` would switch a condition off silently
  const lite = fs.readFileSync(path.join(SRC, 'lite/LiteQuickAdd.jsx'), 'utf8');
  const missing = ['archived', 'kind', 'owner_email', 'shared_with_edit', 'shared_with_work', 'team_access'].filter((f) => !new RegExp(`fields: '[^']*\\b${f}\\b`).test(lite));
  const time = ['archived', 'kind', 'title'].filter((f) => !new RegExp(`fields: '[^']*\\b${f}\\b`).test(fs.readFileSync(path.join(SRC, 'hooks/useTimeProjects.js'), 'utf8')));
  ok(missing.length === 0 && time.length === 0, `their listings bring the fields the rule reads (missing: ${[...missing, ...time].join(', ') || 'none'})`);
}

console.log(`\n${fail === 0 ? '🟢' : '🔴'} STEP PERMISSIONS PASS ${pass} / FAIL ${fail}`);
process.exit(fail === 0 ? 0 : 1);
