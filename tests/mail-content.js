// Colourful mails: the pure parts of mailContent.js and weeklyMail.js — no docker.
//  · the greeting's Czech vocative (a wrong form is embarrassing — unknown names stay as written)
//  · day and week labels (cs / en, across months)
//  · the picture prompts are IDENTICAL to the gateway's (gateway/app.py mail_art_prompt) for every season
//    and mood — a self-host drawing its own picture gets the same approved scene
//  · which digest box a notification goes to
//  · the weekly overview goes out on Monday only, half an hour after the summaries (KB_WEEKLY_HOUR moves it)
// Run: node product/tests/mail-content.js
const path = require('path');
const { execFileSync } = require('child_process');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
const ENV = {};
global.$os = { getenv: (k) => ENV[k] || '' };
const C = require(path.join(global.__hooks, 'mailContent.js'));
const W = require(path.join(global.__hooks, 'weeklyMail.js'));
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));

console.log('== where the summary links lead ==');
// /my-day was never an address of the web app: the summary's button and its items without a project led to "page not
// found" from v1.15.0 until 16 Dec 2026 (main.pb.js now also redirects the old address of the mails already sent)
expect(C.itemUrl('https://x.cz', { kind: 'node', mapId: 'm1', nodeId: 'n1' }) === 'https://x.cz/map/m1?node=n1&open=1'
  && C.itemUrl('https://x.cz', { kind: 'node', id: 'x' }) === 'https://x.cz/', 'an item leads to its task, one without a project home');
expect(!/\/my-day["'`]/.test(require('fs').readFileSync(path.join(global.__hooks, 'mailContent.js'), 'utf8')), 'no mail links /my-day any more');

console.log('== vocative ==');
const VOC = { Jana: 'Jano', Lenka: 'Lenko', Nikola: 'Nikolo', Lucie: 'Lucie', Marie: 'Marie', Jiří: 'Jiří', Jan: 'Jane', Richard: 'Richarde',
  Martin: 'Martine', Michal: 'Michale', Petr: 'Petře', Alexandr: 'Alexandře', Viktor: 'Viktore', Tomáš: 'Tomáši', Lukáš: 'Lukáši',
  Ondřej: 'Ondřeji', Matěj: 'Matěji', Marek: 'Marku', Radek: 'Radku', Zdeněk: 'Zdeňku', Pavel: 'Pavle', Karel: 'Karle',
  Daniel: 'Danieli', Vojtěch: 'Vojtěchu', Patrik: 'Patriku', Dagmar: 'Dagmar', Ester: 'Ester', Hugo: 'Hugo', 'Jean-Luc': 'Jean-Luc', '': '' };
const bad = Object.entries(VOC).filter(([n, v]) => C.vocative(n) !== v).map(([n, v]) => `${n}→${C.vocative(n)} (expected ${v})`);
expect(!bad.length, `${Object.keys(VOC).length} names ${bad.length ? bad.join(', ') : 'all right'}`);
const user = (name, full) => ({ getString: (k) => (k === 'full_name' ? full || '' : k === 'name' ? name : '') });
expect(C.firstName(user('jana nováková')) === 'Jana' && C.firstName(user('petr@firma.cz')) === '' && C.firstName(user('')) === '', 'first name: capitalised, an e-mail or empty name greets without a name');
// the profile (and the app's menu) keeps the name in full_name — found on the staging 9 Dec 2026: "Dobré ráno!" without the name
expect(C.firstName(user('', 'Jana Nováková')) === 'Jana' && C.firstName(user('jn', 'Petr Svoboda')) === 'Petr', 'first name from full_name first (what the profile edits), then name');

// academic titles in front are not a first name; a lone initial greets nobody
const FIRST = { 'Ing. Jan Novák': 'Jan', 'MUDr. Eva Malá': 'Eva', 'Ing. arch. Bc. Petr Dvořák': 'Petr', 'Jan Novák, Ph.D.': 'Jan', 'J. Novák': '', 'Ing.': '', 'Ing.Jan Novák': '', 'jan.novak': '' };
const badFirst = Object.entries(FIRST).filter(([n, v]) => C.firstName(user('', n)) !== v).map(([n, v]) => `${n}→${C.firstName(user('', n))} (expected ${v || 'nothing'})`);
expect(!badFirst.length, `first name without titles and initials ${badFirst.length ? badFirst.join(', ') : `(${Object.keys(FIRST).length})`}`);
expect(C.vocative('JAN') === 'JAN' && C.vocative('JP') === 'JP', 'a name in capitals stays as written, no lower-case ending is glued on');

console.log('== day and week labels ==');
expect(C.shortDay('cs', '2026-12-05') === '5. 12.' && C.shortDay('en', '2026-12-05') === '5 Dec', 'short day: 5. 12. / 5 Dec');
expect(C.weekRange('cs', '2026-12-01', '2026-12-07', false) === '1.–7. 12.' && C.weekRange('cs', '2026-12-01', '2026-12-07', true) === '1.–7. prosince', 'cs week: 1.–7. 12. / 1.–7. prosince');
expect(C.weekRange('en', '2026-12-01', '2026-12-07', false) === '1–7 Dec' && C.weekRange('en', '2026-12-01', '2026-12-07', true) === '1–7 December', 'en week: 1–7 Dec / 1–7 December');
expect(C.weekRange('cs', '2026-12-28', '2027-01-03', true) === '28. prosince – 3. ledna' && C.weekRange('en', '2026-12-28', '2027-01-03', false) === '28 Dec – 3 Jan', 'across months both ends in full');

console.log('== picture prompts = the gateway ==');
const py = `
import re, sys, json
from datetime import date
src = open(sys.argv[1]).read()
block = re.search(r"MAIL_ART_STYLE = .*?(?=\\ndef mail_art_path)", src, re.S).group(0)
g = {}; exec("import re\\nfrom datetime import date\\n" + block, g)
out = {}
for d in ("2026-12-09", "2026-04-10", "2026-07-10", "2026-10-10"):
    for m in ("celebrate", "calm", "busy", "catchup", "monday", "weekly"):
        out[d + "|" + m] = g["mail_art_prompt"](date.fromisoformat(d), m)
print(json.dumps(out))`;
// the gateway lives next to product/ in the development tree only (the public export carries product/ alone)
const gwPath = path.join(__dirname, '..', '..', 'gateway', 'app.py');
if (require('fs').existsSync(gwPath)) {
  let gw = {};
  try { gw = JSON.parse(execFileSync('python3', ['-c', py, gwPath]).toString()); } catch (err) { console.log('  (python3 failed: ' + err.message + ')'); }
  const diff = Object.keys(gw).filter((k) => C.artPrompt(k.split('|')[0], k.split('|')[1]) !== gw[k]);
  expect(Object.keys(gw).length === 24 && !diff.length, `24 prompts (4 seasons × 6 moods) identical with the gateway ${diff.join(', ')}`);
} else console.log('  ⏭️  gateway/app.py is not in this tree — the parity check runs in the development tree');
expect(/3D render, soft clay style/.test(C.artPrompt('2026-12-09', 'calm')) && /no text, no letters, no numbers/.test(C.artPrompt('2026-12-09', 'calm')), '3D style, no text');
expect(C.artPrompt('2026-12-09', 'angry') === '', 'unknown mood = no prompt');

console.log('== digest boxes ==');
const G = [['node_comment', {}, 'comments'], ['node_assigned', {}, 'assigned'], ['node_assigned', { kind: 'delegated' }, 'assigned'],
  ['node_assigned', { kind: 'done' }, 'done'], ['node_assigned', { kind: 'deleted' }, 'other'], ['deadline', {}, 'due'],
  ['deadline_request', {}, 'due'], ['map_shared', {}, 'other'], ['rule_broken', {}, 'other']];
const gbad = G.filter(([t, e, g]) => C.digestGroup(t, e) !== g).map(([t, e]) => `${t}/${e.kind || ''}→${C.digestGroup(t, e)}`);
expect(!gbad.length, `notification types go to the right box ${gbad.join(', ')}`);

console.log('== weekly overview: Monday, half an hour after the summaries ==');
const app = { settings: () => ({ meta: { appURL: '' } }) };
ENV.KB_SUMMARY_HOUR = '6'; ENV.KB_SUMMARY_MINUTE = '10';
const at = (iso) => new Date(iso); // local time of this process — the cron compares local hours as well
expect(JSON.stringify(W.startTime(app)) === '[6,40]', `start 6:40 when the summaries start 6:10 (${JSON.stringify(W.startTime(app))})`);
expect(W.due(app, at('2026-12-07T06:40:00')) && W.due(app, at('2026-12-07T06:45:00')) && W.due(app, at('2026-12-07T07:40:00')), 'Monday 6:40, 6:45 and the hourly retry 7:40');
expect(!W.due(app, at('2026-12-07T06:39:00')) && !W.due(app, at('2026-12-07T06:41:00')) && !W.due(app, at('2026-12-07T05:40:00')), 'not before, not between the 5-minute ticks');
expect(!W.due(app, at('2026-12-08T06:40:00')) && !W.due(app, at('2026-12-13T06:40:00')), 'Tuesday and Sunday never');
ENV.KB_SUMMARY_MINUTE = '45';
expect(JSON.stringify(W.startTime(app)) === '[7,15]', `summaries 6:45 → weekly 7:15 (${JSON.stringify(W.startTime(app))})`);
ENV.KB_WEEKLY_HOUR = '9';
expect(JSON.stringify(W.startTime(app)) === '[9,45]', `KB_WEEKLY_HOUR=9 moves the hour (${JSON.stringify(W.startTime(app))})`);
ENV.KB_WEEKLY_EMAIL_MAX = '20';
expect(W.cap() === 20, 'KB_WEEKLY_EMAIL_MAX caps the week');
delete ENV.KB_WEEKLY_EMAIL_MAX;
expect(W.cap() === 100, 'default cap 100');

console.log(`\n${fail ? '🔴' : '🟢'} MAIL-CONTENT PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
