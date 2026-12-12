// /guard 12 Dec 2026 — without docker: cetlCiziObsah decides when remember / add_idea / update_document go through a card.
// A conversation that read content someone else can write (a colleague's map, a team overview) must say true;
// one that read only the user's own private map (or own data) must say false, so the usual flow keeps no card.
// MUTATION PROOF: with mapaPiseKdokoliJiny returning false, or with unknown read tools treated as own, the suite turns red.
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');

let ok = 0, fail = 0;
const expect = (c, m) => { console.log(`  ${c ? '✅' : '❌'} ${m}`); c ? ok++ : fail++; };

const rec = (o) => ({ id: o.id, getString: (k) => (o[k] === undefined ? '' : String(o[k])), get: (k) => o[k], getBool: (k) => !!o[k] });
const ME = 'u1';
const mapy = {
  own: { id: 'own', title: 'Soukromá', owner: ME, team_access: '', archived: false, kind: '' },
  ownShared: { id: 'ownShared', title: 'Sdílená moje', owner: ME, team_access: '', archived: false, kind: '' },
  ownTeam: { id: 'ownTeam', title: 'Týmová moje', owner: ME, team_access: 'read', archived: false, kind: '' },
  colleague: { id: 'colleague', title: 'Kolegova', owner: 'u2', team_access: 'read', archived: false, kind: '' },
};
const sdileni = [{ map: 'ownShared', email: 'kolega@example.com', permission: 'read' }];
const fakeApp = (viditelne) => ({
  findRecordById: (c, id) => { if (c === 'goalmaps' && viditelne.includes(id)) return rec(mapy[id]); throw new Error('not found'); },
  findFirstRecordByFilter: (c, f, p) => {
    if (c === 'map_shares') {
      const r = sdileni.find((s) => s.map === p.m && (!p.e || s.email === p.e));
      if (r) return rec(r);
    }
    if (c === 'goalmaps' && p && p.n !== undefined) throw new Error('not found');
    throw new Error('not found');
  },
  findRecordsByFilter: (c, f, s, l, o, p) => {
    if (c === 'map_shares' && p.u !== undefined) return sdileni.filter((x) => mapy[x.map] && mapy[x.map].owner === p.u).map(rec);
    if (c === 'map_shares') return sdileni.filter((x) => x.email === p.e).map(rec);
    if (c === 'goalmaps') return viditelne.map((id) => mapy[id]).filter((m) => m.archived === !!p.ar).map(rec);
    return [];
  },
});
const auth = { id: ME, email: () => 'me@example.com', getString: () => '' };
const volani = (...calls) => [{ role: 'user', content: 'x' }, { role: 'assistant', toolCalls: calls.map(([name, args]) => ({ name, args: args || {} })) }];

const { cetlCiziObsah } = require('../server/pb_hooks/chat.js');

console.log('== own data only: no card ==');
let app = fakeApp(['own']);
expect(cetlCiziObsah(app, auth, volani(['get_map', { map_id: 'Soukromá' }])) === false, 'get_map on the user\'s own private map → false');
expect(cetlCiziObsah(app, auth, volani(['get_my_day'], ['list_maps'])) === false, 'get_my_day / list_maps when every visible map is private → false');
expect(cetlCiziObsah(app, auth, volani(['list_ideas'], ['get_memory'], ['get_document', { id: 'x' }])) === false, 'own-data tools (ideas, memory, documents) → false');
expect(cetlCiziObsah(app, auth, [{ role: 'user', content: 'x' }]) === false, 'no read at all → false');

console.log('== content someone else can write: card ==');
app = fakeApp(['own', 'colleague']);
expect(cetlCiziObsah(app, auth, volani(['get_map', { map_id: 'Kolegova' }])) === true, 'get_map on a colleague\'s map → true');
expect(cetlCiziObsah(app, auth, volani(['get_map', { map_id: 'Soukromá' }])) === false, 'get_map on own private map stays false although colleagues exist elsewhere');
expect(cetlCiziObsah(app, auth, volani(['get_my_day'])) === true, 'get_my_day while a colleague\'s map is visible → true');
expect(cetlCiziObsah(app, auth, volani(['get_project_changes', { map_id: 'Kolegova' }])) === true, 'get_project_changes on a colleague\'s map → true');
app = fakeApp(['own', 'ownShared', 'ownTeam']);
expect(cetlCiziObsah(app, auth, volani(['get_map', { map_id: 'Sdílená moje' }])) === true, 'own map shared even read-only (a reader may comment) → true');
expect(cetlCiziObsah(app, auth, volani(['get_map', { map_id: 'Týmová moje' }])) === true, 'own map with team access → true');
app = fakeApp(['own']);
expect(cetlCiziObsah(app, auth, volani(['list_events'])) === true, 'a read tool not listed as own (events by colleagues) → true by default');
expect(cetlCiziObsah(app, auth, volani(['who_is_away'], ['get_portfolio'])) === true, 'team tools → true by default');

console.log('== whole conversation, executed calls only ==');
app = fakeApp(['own', 'colleague']);
const dlouhy = volani(['get_map', { map_id: 'Kolegova' }]).concat([{ role: 'user', content: 'ok, pokračuj' }, { role: 'assistant', toolCalls: [] }]);
expect(cetlCiziObsah(app, auth, dlouhy) === true, 'a colleague\'s map read two turns earlier still counts');
const nevykonano = [{ role: 'user', content: 'x' }, { role: 'assistant', nevykonano: true, toolCalls: [{ name: 'get_map', args: { map_id: 'Kolegova' } }] }];
expect(cetlCiziObsah(app, auth, nevykonano) === false, 'a call that was not executed does not count');

console.log(`\n${fail ? '🔴' : '🟢'} AI-CIZI-OBSAH-UNIT PASS ${ok} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
