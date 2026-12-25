// public/sw.js without a browser: the real file with a pretended storage, network and clock. No container, under a second.
//
//  - every release brings files with new names: the old ones must not pile up in the browser (analysis 6, F4-08)
//  - a file the server no longer has comes back as the home page with 200: it must not be kept under the file's name
//  - a network that hangs: the saved page and the last "My day" go out after a few seconds (F4-06)
//  - what comes too late is not kept (a page of a newer release without its files, somebody else's My day)
//  - without a network the saved copy goes out at once, without a saved copy the network's own answer or error
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let good = 0; let bad = 0;
const expect = (ok, text) => { if (ok) good += 1; else bad += 1; console.log(`  ${ok ? '✅' : '❌'} ${text}`); };
const SRC = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'public', 'sw.js'), 'utf8');
const ORIGIN = 'https://firma.example';
const abs = (x) => (typeof x === 'string' ? new URL(x, ORIGIN).href : x.url);
class Answer {
  constructor(body, type = 'text/javascript', status = 200) { this.body = body; this.type = type; this.status = status; this.ok = status < 400; this.headers = { get: (k) => (k.toLowerCase() === 'content-type' ? type : null) }; }
  clone() { return new Answer(this.body, this.type, this.status); }
}
class Ask { constructor(url, o = {}) { this.url = abs(url); this.method = o.method || 'GET'; this.mode = o.mode || 'cors'; this.destination = o.destination || ''; } }
const tick = async (n = 30) => { for (let i = 0; i < n; i += 1) await Promise.resolve(); };

// a browser with its storage; `start()` = the worker is started (again), the storage stays
const browser = () => {
  const store = new Map();
  const cacheOf = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name);
    return {
      put: async (r, a) => { const k = abs(r); const known = m.has(k); m.set(k, a); return known; },
      addAll: async (list) => { for (const x of list) m.set(abs(x), new Answer('<page>', 'text/html')); },
      // the list of hundreds of files takes a real browser longer than the first requests of the page
      keys: async () => { await tick(200); return [...m.keys()].map((url) => ({ url })); }, delete: async (r) => m.delete(abs(r)),
    };
  };
  const caches = {
    open: async (name) => cacheOf(name), keys: async () => [...store.keys()], delete: async (name) => store.delete(name),
    match: async (r) => { for (const m of store.values()) if (m.has(abs(r))) return m.get(abs(r)); return undefined; },
  };
  const b = { store, network: async () => new Answer('', 'text/html'), asked: [], timers: [], routes: [] };
  b.start = () => {
    const on = {};
    vm.runInNewContext(SRC, {
      self: { addEventListener: (t, f) => { on[t] = f; }, skipWaiting() {}, clients: { claim: async () => {} }, location: { origin: ORIGIN } },
      caches, URL, console, Request: Ask,
      setTimeout: (f, ms) => { b.timers.push({ f, ms }); return b.timers.length; }, clearTimeout: () => {},
      fetch: (r) => { b.asked.push(abs(r)); return b.network(r); },
    });
    b.send = (type, ev = {}) => { let p; on[type]({ ...ev, addRoutes: (r) => { b.routes = r; return Promise.resolve(); }, waitUntil: (x) => { p = x; }, respondWith: (x) => { p = x; } }); return p; };
  };
  b.get = (url, o) => { const p = b.send('fetch', { request: new Ask(url, o) }); if (!p) return null; const r = { p, done: false }; p.then((a) => { r.done = true; r.answer = a; }, (e) => { r.done = true; r.error = e; }); return r; };
  // the clock: every timer up to `ms` fires
  b.wait = async (ms) => { await tick(); for (const t of b.timers.splice(0).filter((x) => { if (x.ms <= ms) return true; b.timers.push(x); return false; })) t.f(); await tick(); };
  b.files = () => [...store.entries()].flatMap(([, m]) => [...m.keys()]).filter((u) => u.includes('/assets/'));
  b.saved = (url) => { for (const m of store.values()) if (m.has(abs(url))) return m.get(abs(url)).body; return null; };
  b.start();
  return b;
};
const page = (body) => new Answer(body, 'text/html; charset=utf-8');
const NAV = { mode: 'navigate' };

(async () => {
  console.log('== files of old releases do not pile up ==');
  const PER_VISIT = 94; // what Projects, Tasks, the map and the assistant download
  const names = (v) => Array.from({ length: PER_VISIT }, (_, i) => `assets/c${i}-v${v}.js`).concat('assets/vendor.js'); // vendor never changes
  const server = (v, list = true) => async (r) => {
    if (r === '/files.json') return list ? { json: async () => names(v) } : { json: async () => { throw new SyntaxError('Unexpected token <'); } };
    return r.url.includes('/assets/') ? new Answer(r.url) : page(`release ${v}`);
  };
  const visit = async (b, v) => {
    b.start(); // the browser stops the worker between two visits, only the storage stays
    b.network = server(v);
    await b.get('/', NAV).p; await tick(3000);
    await Promise.all(names(v).filter((n) => v === 1 || n !== 'assets/vendor.js').map((n) => b.get(`/${n}`).p)); await tick(); // Chrome has it in its memory
  };
  {
    const b = browser(); await b.send('install'); await b.send('activate');
    let most = 0; let missing = 0;
    for (let v = 1; v <= 12; v += 1) {
      await visit(b, v);
      const all = b.files(); most = Math.max(most, all.length);
      if (!names(v).every((n) => all.includes(`${ORIGIN}/${n}`))) missing += 1;
      if (v > 1 && !names(v - 1).every((n) => all.includes(`${ORIGIN}/${n}`))) missing += 1;
    }
    expect(most <= 500 + PER_VISIT, `in 12 releases the browser never holds more than ${most} files, without the clean-up it would be ${12 * PER_VISIT + 1}`);
    expect(!missing, 'after every one of them all files of the current release and of the one before are there (also the one that never changes)');
    expect(b.saved('/') === 'release 12' && !!b.saved('/manifest.webmanifest'), 'the page and the manifest stay');
  }
  {
    const b = browser(); await b.send('install');
    b.network = async (r) => new Answer(r.url);
    await Promise.all(Array.from({ length: 600 }, (_, i) => b.get(`/assets/old-${i}.js`).p)); await tick();
    b.network = async () => { throw new TypeError('Failed to fetch'); };
    await b.get('/', NAV).p; await tick(3000);
    expect(b.files().length === 600, 'opened offline: nothing is deleted');
    b.network = server(1, false);
    await b.get('/', NAV).p; await tick(3000);
    expect(b.files().length === 600, 'a server without the list (it answers with the home page): nothing is deleted');
    b.network = server(1);
    await b.get('/', NAV).p; await tick(3000);
    expect(b.files().length === 150, `with the list: ${b.files().length} newest of the old ones stay for a tab left open`);
  }

  console.log('== a missing file answered by the home page ==');
  {
    const b = browser(); await b.send('install');
    b.network = async () => page('<home page>');
    await b.get('/assets/Tasks-old.js').p; await tick();
    expect(b.saved('/assets/Tasks-old.js') === null, 'the page is not kept under the name of a piece of code');
    b.network = async () => new Answer('export default 1');
    const again = await b.get('/assets/Tasks-old.js').p; await tick();
    expect(again.body === 'export default 1' && b.saved('/assets/Tasks-old.js') === 'export default 1', 'once the server has the file again, it is downloaded and kept');
    b.asked.length = 0; await b.get('/assets/Tasks-old.js').p;
    expect(b.asked.length === 0, 'and next time it comes from the browser');
  }
  {
    const b = browser(); await b.send('install');
    b.network = async () => page('release 1'); await b.get('/', NAV).p; await tick();
    b.network = async () => page('release 2'); await b.get('/assets/Tasks-1.js').p; // the server has moved on, the app reloads itself
    let let_go; b.network = () => new Promise((res) => { let_go = () => res(page('release 2')); });
    const nav = b.get('/', NAV); await b.wait(8000);
    expect(!nav.done, 'the saved page is older than the server: a slow network is waited for');
    let_go(); await tick();
    expect(nav.done && nav.answer.body === 'release 2' && b.saved('/') === 'release 2', 'and the new release opens, not the old one again');
    const next = b.get('/', NAV); await b.wait(5000);
    expect(next.done && next.answer.body === 'release 2', 'after that the short limit is back');
  }

  console.log('== a network that hangs ==');
  {
    const b = browser(); await b.send('install');
    const answers = (n) => async (r) => (r.url.includes('/my-day') ? new Answer(`my day ${n}`, 'application/json') : page(`release ${n}`));
    b.network = answers(1);
    await b.get('/', NAV).p; await b.get('/api/kb/my-day?since=1').p; await tick();
    let let_go = [];
    const hang = (n) => { let_go = []; b.network = (r) => new Promise((res) => { let_go.push(() => answers(n)(r).then(res)); }); };
    hang(2);
    const nav = b.get('/tasks', NAV); await b.wait(3000);
    expect(!nav.done, 'for the first seconds the start waits for the network');
    await b.wait(4000);
    expect(nav.done && nav.answer.body === 'release 1', 'then the saved page goes out');
    const day = b.get('/api/kb/my-day?since=2'); await b.wait(4000);
    expect(day.done && day.answer.body === 'my day 1', 'and the last "My day"');
    let_go.forEach((f) => f()); await tick();
    expect(b.saved('/') === 'release 1', 'the page that came too late is not kept (its files are not here)');
    expect(b.saved('/api/kb/my-day') === 'my day 1', 'neither is a late "My day" (the person may have signed out)');
    hang(3);
    const tick1 = b.get('/api/kb/my-day?since=3'); await b.wait(60000);
    expect(!tick1.done, 'the next "My day" (after a tick) waits as long as it takes: the saved one would show the task as not done');
    let_go.forEach((f) => f()); await tick();
    expect(tick1.done && tick1.answer.body === 'my day 3' && b.saved('/api/kb/my-day') === 'my day 3', 'and shows and keeps the fresh one');
    hang(4);
    const slow = b.get('/tasks', NAV); await b.wait(3000); let_go.forEach((f) => f()); await tick();
    expect(slow.done && slow.answer.body === 'release 4' && b.saved('/') === 'release 4', 'a page in time is shown and kept');
    hang(5);
    const after = b.get('/api/kb/my-day?since=5'); await b.wait(60000);
    expect(!after.done, 'and "My day" after it has no limit: the network works, it is only slow');
  }
  {
    const b = browser(); // nothing saved yet
    let let_go; b.network = () => new Promise((res) => { let_go = () => res(page('release 1')); });
    const nav = b.get('/', NAV); await b.wait(60000);
    expect(!nav.done, 'with nothing saved it keeps waiting for the network');
    let_go(); await tick();
    expect(nav.done && nav.answer.body === 'release 1' && b.saved('/') === 'release 1', 'and shows and keeps what came');
  }

  console.log('== no network at all, and what the worker leaves alone ==');
  {
    const b = browser(); await b.send('install');
    b.network = async () => page('release 1'); await b.get('/', NAV).p; await tick();
    b.network = async () => { throw new TypeError('Failed to fetch'); };
    const nav = b.get('/', NAV); await tick();
    expect(nav.done && nav.answer.body === 'release 1', 'the saved page goes out at once, without waiting for the limit');
    const day = b.get('/api/kb/my-day'); await tick();
    expect(day.done && /Failed to fetch/.test(String(day.error)), 'nothing saved → the network\'s own error');
    b.network = async () => new Answer('{"code":200}', 'application/json');
    await b.get('/tasks', NAV).p; await tick();
    expect(b.saved('/') === 'release 1', 'an answer that is not a page does not replace the app');
    expect(b.get('/api/collections/tasks/records', { method: 'POST' }) === null && b.get('/p/abc', NAV) === null && b.get('/api/files/x', NAV) === null, 'writes, shared pages and the server\'s own answers are not its business');
    expect(['POST', 'PUT', 'PATCH', 'DELETE'].every((m) => b.routes.some((r) => r.source === 'network' && r.condition.requestMethod === m)), 'writes go past it to the network');
  }

  console.log(`\n${bad ? '🔴' : '🟢'} SERVICE-WORKER PASS ${good} / FAIL ${bad}`);
  process.exit(bad ? 1 : 0);
})();
