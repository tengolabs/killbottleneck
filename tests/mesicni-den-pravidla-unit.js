// validateRuleInput (helpers.js): a monthly rule without month_day used to anchor on the CURRENT
// deadline, which a short month had already clipped — the 31st → 28 Feb → 28 Mar for good.
// The day is now fixed when the rule is saved, from the deadline of the one step it moves
// (scope node, its parent, or an explicit target). When that step cannot be known (a whole-map
// rule, a template, a step without a deadline) the API (strict) asks for month_day; the app,
// a project template and an import (not strict) keep saving as before.
// External review 12 Dec 2026 (tip 2 after v1.17.1). Run: node tests/mesicni-den-pravidla-unit.js (no docker)
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
global.$os = { getenv: () => '' };
const H = require(path.join(global.__hooks, 'helpers.js'));
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));

const krok = (id, deadline) => ({ id, type: 'goalNode', data: { title: 'Krok ' + id, status: 'todo', deadline: deadline } });
const zaznam = (pole) => ({ getString: (k) => (pole[k] === undefined ? '' : (typeof pole[k] === 'string' ? pole[k] : JSON.stringify(pole[k]))) });
const mapa = zaznam({
  kind: '',
  nodes: [{ id: 'root', type: 'apexNode', data: { title: 'Projekt' } }, krok('P', '2099-03-31'), krok('A', '2099-01-31'), krok('B', ''), krok('C', '2027-02-30')],
  edges: [{ id: 'e1', source: 'root', target: 'P' }, { id: 'e2', source: 'P', target: 'A' }, { id: 'e3', source: 'root', target: 'B' }, { id: 'e4', source: 'root', target: 'C' }],
});
const opak = (dl, extra) => Object.assign({ name: 'Opakování', trigger: { type: 'node_status_changed', status: 'done' },
  actions: [{ type: 'set_status', status: 'todo' }, Object.assign({ type: 'set_deadline', advance: 'monthly' }, dl)] }, extra || {});
const den = (v) => (v.data ? v.data.actions[1].month_day : 'ERR ' + v.error);
const API = { strict: true }, APP = {};

console.log('== the day is taken from the deadline of the step the rule moves ==');
let v = H.validateRuleInput(null, mapa, opak({}, { node_id: 'A' }), API);
expect(den(v) === 31, `step rule, deadline 31 Jan → month_day 31 (${den(v)})`);
v = H.validateRuleInput(null, mapa, opak({}, { node_id: 'A' }), APP);
expect(den(v) === 31, `the same from the app (${den(v)})`);
v = H.validateRuleInput(null, mapa, opak({ target: 'parent' }, { node_id: 'A' }), API);
expect(den(v) === 31 && v.data.actions[1].target === 'parent', `target parent → the parent's deadline 31 Mar (${den(v)})`);
v = H.validateRuleInput(null, mapa, { name: 'Uzávěrka', trigger: { type: 'schedule', freq: 'daily' }, actions: [{ type: 'set_deadline', advance: 'monthly', target: 'A' }] }, API);
expect(!v.error && v.data.actions[0].month_day === 31, `whole-map schedule with an explicit target step → its day (${v.error || v.data.actions[0].month_day})`);
v = H.validateRuleInput(null, mapa, opak({ every: 2 }, { node_id: 'A' }), API);
expect(den(v) === 31 && v.data.actions[1].every === 2, `every 2nd month keeps every and gets the day (${den(v)})`);
v = H.validateRuleInput(null, mapa, opak({ month_day: 15 }, { node_id: 'A' }), API);
expect(den(v) === 15, `an explicit month_day wins (${den(v)})`);

console.log('== the step cannot be known: the API asks, the app saves as before ==');
const bezDne = (x) => x.error && /needs month_day/.test(x.error);
v = H.validateRuleInput(null, mapa, opak({}), API);
expect(bezDne(v), `whole-map rule on the trigger step via the API → refused (${v.error})`);
v = H.validateRuleInput(null, mapa, opak({}), APP);
expect(!v.error && v.data.actions[1].month_day === undefined, 'the same from the app → saved without month_day as before');
v = H.validateRuleInput(null, mapa, opak({}, { node_id: 'B' }), API);
expect(bezDne(v), `step without a deadline via the API → refused (${v.error})`);
v = H.validateRuleInput(null, mapa, opak({}, { node_id: 'C' }), API);
expect(bezDne(v), `step whose deadline is not a calendar day via the API → refused (${v.error})`);
v = H.validateRuleInput(null, mapa, opak({ target: 'parent' }, { node_id: 'B' }), API);
expect(bezDne(v), `parent without a deadline (root) via the API → refused (${v.error})`);
v = H.validateRuleInput(null, null, opak({}), API);
expect(bezDne(v), `template via the API → refused (${v.error})`);
v = H.validateRuleInput(null, null, opak({ month_day: 31 }), API);
expect(den(v) === 31, 'template with month_day → saved');
v = H.validateRuleInput(null, null, opak({}), APP);
expect(!v.error && v.data.actions[1].month_day === undefined, 'template from the app → saved without month_day as before');

console.log('== a stored rule from before saves again through the API ==');
const stara = [{ type: 'set_status', status: 'todo' }, { type: 'set_deadline', advance: 'monthly' }];
v = H.validateRuleInput(null, mapa, opak({}), Object.assign({ prevActions: stara }, API));
expect(!v.error && v.data.actions[1].month_day === undefined, `whole-map rule stored without month_day, renamed via the API → saved as it was (${v.error || 'ok'})`);
v = H.validateRuleInput(null, mapa, opak({}, { node_id: 'B' }), Object.assign({ prevActions: stara }, API));
expect(!v.error, `step without a deadline, stored before → saved (${v.error || 'ok'})`);
v = H.validateRuleInput(null, mapa, opak({ every: 2 }), Object.assign({ prevActions: stara }, API));
expect(bezDne(v), `the rhythm changed (every 2) → a new action, month_day asked for (${v.error})`);
v = H.validateRuleInput(null, mapa, opak({}), Object.assign({ prevActions: [{ type: 'set_deadline', advance: 'monthly', month_day: 5 }] }, API));
expect(bezDne(v), `the stored action had month_day and the new one drops it → asked for (${v.error})`);
v = H.validateRuleInput(null, mapa, opak({}, { node_id: 'A' }), Object.assign({ prevActions: stara }, API));
expect(den(v) === 31, `a step with a deadline still gets its day when saved again (${den(v)})`);

console.log('== other rhythms are untouched ==');
v = H.validateRuleInput(null, mapa, Object.assign(opak({}), { actions: [{ type: 'set_deadline', advance: 'weekly', target: 'A' }], trigger: { type: 'schedule', freq: 'daily' } }), API);
expect(!v.error && v.data.actions[0].month_day === undefined, 'weekly gets no month_day');
v = H.validateRuleInput(null, mapa, opak({ month_day: 31, advance: 'weekly' }, { node_id: 'A' }), API);
expect(v.error && /only allowed with advance monthly/.test(v.error), 'month_day with weekly is still refused');

console.log('== the stored day keeps the 31st (the drift the review found) ==');
const ulozene = H.validateRuleInput(null, mapa, opak({}, { node_id: 'A' }), API);
const akce = ulozene.data ? ulozene.data.actions[1] : {};
const retez = ['2099-01-31']; // far ahead: dalsiTermin only returns days after today
for (let i = 0; i < 4; i++) retez.push(H.dalsiTermin(retez[retez.length - 1], 'monthly', { monthDay: akce.month_day }));
expect(retez.join(' ') === '2099-01-31 2099-02-28 2099-03-31 2099-04-30 2099-05-31', `31 Jan → ${retez.slice(1).join(' → ')}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
