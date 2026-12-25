// Unit (no docker, no browser): small findings of code analysis 6 in the code of the app's screens.
//
//   F2-12  lib/portfolioExport.js: the day of a change in the Organization export was cut from the stored (UTC) time, so
//          a change made at 0:30 in Prague stood under yesterday and one made at 8 pm in New York under tomorrow
//   F1-11  components/goal-map/DynamicIcon.jsx: 26 icons that system templates name were missing from its list and drew
//          the target — 28 of the 41 templates in the gallery looked the same, and so did every saved one
//   F4-09  components: an address for people to copy must come from serverOrigin(); in the Android app the page itself is
//          served from the phone and window.location.origin is http://localhost
//   S1-07  lib/exportAll.js: "Upload data from an export" sent the whole file although the server founds only projects, ideas,
//          calendars and events; a request over 32 MB is refused, so the promised 50 MB did not go through
//
// Run: node product/tests/small-findings-6.js
const fs = require('fs');
const path = require('path');
const { register } = require('module');
const { pathToFileURL } = require('url');

let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));
const SRC = path.join(__dirname, '../frontend/src');
register(pathToFileURL(path.join(__dirname, '_alias-loader.mjs')));
// i18next gives back the key; the saved file is kept instead of being downloaded
const STUBS = {
  i18next: 'export default { t: (k) => k, language: "cs" };',
  '@/lib/saveFile': 'export const csvEscape = (v) => String(v ?? ""); export const downloadText = (name, text) => { globalThis.saved = text; }; export const saveBlob = () => {}; export const dateStamp = () => "";',
  '@/api/pb': 'export const pb = { send: async (path, o) => { globalThis.sent = { path, body: o.body }; return {}; } };',
  '@/components/ui/use-toast': 'export const toast = () => {};',
  '@/i18n/lazyNs': 'export const ensureNs = async () => {};',
};
register('data:text/javascript,' + encodeURIComponent(`const STUBS = ${JSON.stringify(STUBS)};
  export async function resolve(s, c, n) { return STUBS[s] ? { url: 'stub6:' + s, shortCircuit: true } : n(s, c); }
  export async function load(u, c, n) { return u.startsWith('stub6:') ? { format: 'module', source: STUBS[u.slice(6)], shortCircuit: true } : n(u, c); }`));

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(path.join(dir, f.name)) : [path.join(dir, f.name)]));

(async () => {
  console.log('== F2-12: the day of a change in the Organization export is the day of the person ==');
  const X = await import(pathToFileURL(path.join(SRC, 'lib/portfolioExport.js')).href);
  const exportsAt = (at) => {
    const process1 = { kind: 'process', title: 'Uzávěrka', access: 'shared', overdue: 0, stuck: 0, open: 1, health: { recurring: 1, late: 0, ok: 3, last: { at, late: false } } };
    const data = { today: '2026-12-24', counts: { projects: 0, processes: 1, overdue: 0, stuck: 0, bottlenecks: 0, people: 0, changes: 1 }, scope: { team: 1, shared: 0, excluded: [] },
      sections: { projects: [process1], overdue: [], stuck: [], bottlenecks: [], people: [], changes: [{ when: at, title: 'Krok', mapTitle: 'Uzávěrka', field: 'status', from: 'todo', to: 'done', actor: '' }] } };
    X.exportPortfolioCsv({ data, nameOf: (e) => e });
    const csv = globalThis.saved.split('\r\n').find((l) => l.includes('sections.changes')).split(';')[1];
    X.exportPortfolioMarkdown({ data, nameOf: (e) => e });
    const md = (globalThis.saved.split('\n').find((l) => l.includes('Uzávěrka') && l.includes('processLast')) || '').match(/processLast: (\S+)/);
    return [csv, md && md[1]];
  };
  for (const [zone, at, day] of [['Europe/Prague', '2026-12-21 23:30:00.000Z', '2026-12-22'], ['America/New_York', '2026-12-23 01:00:00.000Z', '2026-12-22'], ['Europe/Prague', '2026-12-22 12:00:00.000Z', '2026-12-22']]) {
    process.env.TZ = zone;
    const [csv, md] = exportsAt(at);
    expect(csv === day && md === day, `${at} in ${zone} → ${day} (CSV ${csv}, last run of a process in the report ${md})`);
  }

  console.log('== F1-11: every icon a template names has its picture ==');
  const list = fs.readFileSync(path.join(SRC, 'components/goal-map/DynamicIcon.jsx'), 'utf8').split('const iconMap = {')[1].split('};')[0].split(/[\s,]+/).filter(Boolean);
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../server/pb_migrations/data/system_templates.json'), 'utf8'));
  const templates = Array.isArray(data) ? data : data.templates || Object.values(data).flat();
  const saved = (fs.readFileSync(path.join(SRC, 'components/shared/SaveTemplateDialog.jsx'), 'utf8').match(/icon: '(\w+)'/) || [])[1];
  const missing = [...new Set(templates.map((x) => x.icon).concat(saved))].filter((n) => !list.includes(n));
  expect(templates.length > 30 && !!saved && !missing.length, `${templates.length} system templates and a saved one ("${saved}"): none falls back to the target (${missing.join(', ') || 'none'})`);
  expect(new Set(list).size === list.length, 'no icon is listed twice');

  console.log('== F4-09: an address to copy is the address of the server, not of the page ==');
  const wrong = walk(path.join(SRC, 'components')).concat(walk(path.join(SRC, 'pages'))).filter((f) => /\.jsx?$/.test(f)).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n')
    .map((l, i) => [l, `${path.relative(SRC, f)}:${i + 1}`])
    // allowed: messages between a window and its frame, and the address the person has chosen (getServerUrl) with a fallback
    .filter(([l]) => l.includes('window.location.origin') && !/postMessage|e\.origin|getServerUrl\(\)|serverOrigin\(\)/.test(l)).map(([, where]) => where));
  expect(!wrong.length, `no screen builds an address from the page itself (${wrong.join(', ') || 'none'})`);

  console.log('== S1-07: of an export only what the server founds is sent ==');
  const { uploadAllMyData } = await import(pathToFileURL(path.join(SRC, 'lib/exportAll.js')).href);
  const long = 'x'.repeat(1000), many = (n, row) => Array.from({ length: n }, () => row);
  const map = { id: 'm1', title: 'Stavba', kind: 'process', archived: true, nodes: [{ id: 'n1', data: { title: 'Krok' } }], edges: [{ id: 'e1' }] };
  const file = {
    format: 'killbottleneck.export/1', exported_by: 'a@x.cz', maps: [{ format: 'killbottleneck.map/1', map, access: { shares: [{ email: 'b@x.cz' }] }, tasks: [{ title: 'old' }], rules: [{ name: 'R' }], comments: many(400, { text: long }), changes: many(400, { to: long }), files: [{}] }, null],
    buffer_nodes: [{ title: 'Nápad' }], calendars: [{ name: 'Firma' }], events: [{ title: 'Porada', day: '2027-01-05' }], conversations: many(400, { text: long }), documents: many(400, { text: long }), pages: many(400, { html: long }), notifications: many(400, { text: long }),
  };
  await uploadAllMyData(file);
  const wanted = { format: file.format, maps: [{ format: 'killbottleneck.map/1', map, tasks: [{ title: 'old' }], rules: [{ name: 'R' }] }, null], buffer_nodes: file.buffer_nodes, calendars: file.calendars, events: file.events };
  const kb = (x) => Math.round(JSON.stringify(x).length / 1000);
  expect(globalThis.sent.path === '/api/kb/import-all' && JSON.stringify(globalThis.sent.body) === JSON.stringify(wanted), `projects whole with their rules, ideas, calendars and events; a file of ${kb(file)} kB → ${kb(globalThis.sent.body)} kB sent`);
  await uploadAllMyData({ format: file.format });
  expect(JSON.stringify(globalThis.sent.body) === JSON.stringify({ format: file.format, maps: [] }), 'a file without lists goes through as well');

  console.log(`\n${fail ? '🔴' : '🟢'} SMALL-FINDINGS-6 PASS ${pass} / FAIL ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ❌ exception: ' + (e && e.stack || e)); process.exit(1); });
