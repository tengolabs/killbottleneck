// A small database in memory, for running server modules in node without docker (the *-unit.js suites).
// Only what they need: records by id and by the simple filters the assistant uses, project rows by SQL, the store.
// `count` = how often projects are read: byId = a whole project was loaded, nodes = its steps were taken out as text,
// rows = questions for project rows without the steps (helpers.js mapRows).
const path = require('path');

class Rec {
  constructor(collection, data) { this.collection = collection && collection.name; this.values = Object.assign({}, data); this.id = this.values.id || ''; }
  get(k) { return this.values[k]; }
  set(k, v) { this.values[k] = v; if (k === 'id') this.id = v; }
  getString(k) { const v = this.values[k]; if (k === 'nodes' && this.count) this.count.nodes++; return v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); }
  getBool(k) { return !!this.values[k]; }
  getInt(k) { return Math.trunc(Number(this.values[k])) || 0; }
  getFloat(k) { return Number(this.values[k]) || 0; }
  email() { return this.getString('email'); }
  isSuperuser() { return false; }
}

// tables = { collection: [plain rows] }
function fakeApp(tables) {
  const count = { byId: 0, nodes: 0, rows: 0 };
  const store = new Map();
  let made = 0;
  const rowsOf = (c) => (tables[c] = tables[c] || []);
  // Conditions joined by && only: a column, or a column of the project a row belongs to (map.owner), equal or not to something.
  // A filter it does not understand is an error and goes to `unknown`, which the suite checks: the modules catch errors of the
  // database, and a fake that lets everything through would make a test green for nothing.
  const fits = (row, filter, params) => String(filter || '').split('&&').filter((x) => x.trim()).every((part) => {
    const m = /^\s*(?:(map)\.)?(\w+)\s*(=|!=)\s*(?:\{:(\w+)\}|'([^']*)'|"([^"]*)")\s*$/.exec(part);
    if (!m) { app.unknown.push(filter); throw new Error(`_fake-app: filter "${filter}" is not supported`); }
    const from = m[1] ? rowsOf('goalmaps').find((x) => x.id === row.map) || {} : row;
    const want = m[4] ? (params || {})[m[4]] : (m[5] !== undefined ? m[5] : m[6]);
    return (String(from[m[2]] === undefined ? '' : from[m[2]]) === String(want)) === (m[3] === '=');
  });
  const rec = (c, row) => { const r = new Rec({ name: c }, row); r.count = c === 'goalmaps' ? count : null; return r; };
  const app = {
    count,
    unknown: [],
    findRecordById: (c, id) => {
      const row = rowsOf(c).find((x) => x.id === id);
      if (!row) throw new Error('sql: no rows in result set');
      if (c === 'goalmaps') count.byId++;
      return rec(c, row);
    },
    findRecordsByFilter: (c, filter, sort, limit, offset, params) => rowsOf(c).filter((x) => fits(x, filter, params)).slice(0, limit || undefined).map((x) => { if (c === 'goalmaps') count.byId++; return rec(c, x); }),
    findFirstRecordByFilter: (c, filter, params) => { const [r] = app.findRecordsByFilter(c, filter, '', 1, 0, params); if (!r) throw new Error('sql: no rows in result set'); return r; },
    findCollectionByNameOrId: (name) => ({ name }),
    save: (r) => {
      if (!r.id) r.set('id', 'new' + String(++made).padStart(12, '0'));
      const rows = rowsOf(r.collection); const i = rows.findIndex((x) => x.id === r.id);
      if (i < 0) rows.push(r.values); else rows[i] = r.values;
    },
    delete: (r) => { const rows = rowsOf(r.collection); const i = rows.findIndex((x) => x.id === r.id); if (i >= 0) rows.splice(i, 1); },
    store: () => ({ get: (k) => store.get(k), set: (k, v) => { store.set(k, v); }, remove: (k) => { store.delete(k); }, setFunc: (k, fn) => { store.set(k, fn(store.get(k))); } }),
    logger: () => ({ warn: () => {}, error: () => {}, info: () => {} }),
    settings: () => ({ meta: {} }),
    runInTransaction: (fn) => fn(app),
    // the one statement written by hand that the assistant needs: a card is taken by the first one who answers it
    db: () => ({ newQuery: (sql) => ({ bind: (p) => ({ execute: () => {
      if (!/^UPDATE ai_chats SET pending = \{:nove\} WHERE id = \{:id\} AND pending = \{:stare\}$/.test(sql)) { app.unknown.push(sql); throw new Error(`_fake-app: "${sql}" is not supported`); }
      const row = rowsOf('ai_chats').find((x) => x.id === p.id && rec('ai_chats', x).getString('pending') === p.stare);
      if (row) row.pending = JSON.parse(p.nove);
      return { rowsAffected: () => (row ? 1 : 0) };
    } }) }) }),
    // helpers.js mapRows: rows of projects the columns of which were asked for, picked by the parameters of the condition
    recordQuery: (c) => {
      let columns = []; let where = null; let limit = 0;
      const q = {
        select: (...cols) => { columns = cols; return q; },
        andWhere: (x) => { where = x; return q; },
        orderBy: () => q,
        limit: (n) => { limit = n; return q; },
        all: (out) => {
          count.rows++;
          const p = where.params;
          const mine = (x) => !/owner = /.test(where.sql) || x.owner === p.o || !!x.team_access || rowsOf('map_shares').some((s) => s.map === x.id && s.email === p.e);
          const picked = rowsOf(c).filter((x) => mine(x) && (p.ar === undefined || !!x.archived === p.ar) && (p.n === undefined || x.project_number === p.n) && (p.t === undefined || x.title === p.t)
            && (p.id === undefined || (/id != /.test(where.sql) ? x.id !== p.id : x.id === p.id)) && (!/kind != 'org'/.test(where.sql) || x.kind !== 'org'));
          for (const x of picked.slice(0, limit)) out.push(rec(c, Object.fromEntries(columns.map((k) => [k, x[k]]))));
        },
      };
      return q;
    },
  };
  return app;
}

// what PocketBase gives every hook file; call before the modules are loaded
function globals(app) {
  global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
  global.$app = app;
  global.$os = { getenv: () => '' };
  global.$dbx = { exp: (sql, params) => ({ sql, params: params || {} }) };
  global.$security = { randomString: (n) => 'x'.repeat(n), sha256: (s) => require('crypto').createHash('sha256').update(String(s)).digest('hex') };
  global.arrayOf = () => [];
  global.Record = Rec;
  global.DynamicModel = function DynamicModel(o) { Object.assign(this, o); };
}

module.exports = { Rec, fakeApp, globals };
