// Colourful mail blocks (pb_hooks/mailTemplate.js) — pure functions, no docker.
// The morning summary, the daily digest and the weekly overview are built from blocks whose look
// Richard approved on mock-ups on 9 Dec 2026 (pixel-checked 1:1 against them outside this suite).
// What this suite holds:
//  · without `blocks` every other mail stays byte-identical to the classic template (snapshot taken
//    before the blocks were added: fixtures/mail-template-before-blocks.json)
//  · no coloured background on a <div> — the Gmail app on Android drops it (tiles, bars and badges
//    were invisible on a real phone); colour lives on table cells with `bgcolor`
//  · user text is escaped in every block, the plain-text twin carries the same content
// Run: node product/tests/mail-bloky.js
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
const M = require(path.join(global.__hooks, 'mailTemplate.js'));
const snapshot = require('./fixtures/mail-template-before-blocks.json');
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));

console.log('== classic mails unchanged ==');
for (const s of snapshot) {
  const name = s.input.nadpis || '(empty)';
  expect(M.mailHtml(s.input) === s.html, `HTML byte-identical: ${name}`);
  expect(M.mailText(s.input) === s.text, `text byte-identical: ${name}`);
}
expect(!/color-scheme/.test(M.mailHtml(snapshot[0].input)), 'a classic mail does not ask for light mode');

console.log('== blocks ==');
const blocks = [
  { type: 'hero', mood: 'celebrate', emoji: '🎉', title: 'Hi <b>Jane</b>', sub: 'Yesterday 7 done' },
  { type: 'quote', title: '✨ Today', paragraphs: ['First <script>x</script>', 'See https://x.cz/a.'] },
  { type: 'stats', items: [{ emoji: '⏰', value: 0, label: 'overdue', tone: 'done' }, { emoji: '📌', value: 3, label: 'today', tone: 'today' }] },
  { type: 'progress', label: '🔥 Streak', note: '3 more', value: 4, max: 7, on: '🔥', off: '⚪', tone: 'streak' },
  { type: 'chart', title: '📊 Week', note: 'n', bars: [{ value: 3, label: 'Mo' }, { value: 7, label: 'Tu', highlight: true }, { value: 0, label: 'We' }] },
  { type: 'badges', title: '🏅 Badges', items: [{ emoji: '🏆', label: 'Record', isNew: true }, { emoji: '🧠', label: 'Brain 5/11' }] },
  { type: 'heading', text: '🗺️ Maps' },
  { type: 'sections', items: [{ title: '📌 Today', tone: 'today', items: [{ text: 'Task <i>a</i>', meta: 'Map', url: 'https://x.cz/m?a=1&b=2', urlText: 'Open →' }, { text: 'Map b', meta: '7/20', bar: '🟩⬜' }] }] },
  { type: 'button', text: 'Open My day 🚀', url: 'https://x.cz/my-day' },
];
const html = M.mailHtml({ blocks, obrazek: { url: 'https://x.cz/art.jpg', alt: '' }, org: 'tengo', paticka: ['foot'] });
expect(/<meta name="color-scheme" content="light only">/.test(html) && /<html style="color-scheme:light only;">/.test(html), 'asks mail clients for light mode only');
expect(!/<h1/.test(html), 'no classic heading — the hero replaces it');
expect(html.indexOf('art.jpg') < html.indexOf('Hi &lt;b&gt;Jane') && html.indexOf('Hi &lt;b&gt;Jane') < html.indexOf('First'), 'order: illustration → hero → quote');
expect(!/<div[^>]*background(-color)?:/.test(html) && !/<span[^>]*background:/.test(html), 'no <div> carries a background (Gmail Android drops it)');
const tds = [...html.matchAll(/<td[^>]*background-color:(#[0-9a-f]{6})[^>]*>/g)];
expect(tds.length > 8 && tds.every((m) => m[0].includes(`bgcolor="${m[1]}"`)), `every coloured cell also has bgcolor (${tds.length} cells)`);
expect(!/<b>Jane|<script>|<i>a<\/i>/.test(html), 'user text is escaped in hero, quote and sections');
expect(/<a href="https:\/\/x\.cz\/a"/.test(html), 'an address in the summary text becomes a link');
expect(html.includes('href="https://x.cz/m?a=1&amp;b=2"'), 'item link kept with an escaped query');
expect((html.match(/🔥/g) || []).length === 5 && (html.match(/⚪/g) || []).length === 3 && html.includes('57 %'), 'streak bar: 4 of 7 = 4 flames, 3 empty, 57 %');
expect(/🏆 7<\/div>/.test(html) && html.includes('bgcolor="#ca8a04"'), 'chart: the best day has the trophy and the gold bar');
expect(/height="84"/.test(html) && /height="3" bgcolor="#e5e7eb"/.test(html), 'chart: tallest bar 84 px, an empty day is a grey 3 px line');
expect(html.includes('Record ✨') && !html.includes('Brain 5/11 ✨'), 'badges: only new ones sparkle');
expect(/<td bgcolor="#4f46e5"[^>]*><a href="https:\/\/x\.cz\/my-day"/.test(html.replace(/\n\s*/g, '')), 'button links to My day');
expect(html.includes('#be185d') && html.includes('linear-gradient(135deg,#be185d 0%,#7c3aed 100%)'), 'hero: mood colour + gradient as an extra');

console.log('== text twin ==');
const text = M.mailText({ blocks, org: 'tengo', paticka: ['<a href="#">foot</a>'] });
for (const s of ['tengo · killBottleneck', '🎉 Hi <b>Jane</b>', 'First <script>x</script>', '⏰ overdue: 0 · 📌 today: 3', '🔥🔥🔥🔥⚪⚪⚪ 57 %', 'Mo 3 · Tu 7 · We 0', '🏆 Record · 🧠 Brain 5/11', '📌 Today (2)', '• Task <i>a</i> · Map — https://x.cz/m?a=1&b=2', 'Open My day 🚀: https://x.cz/my-day', 'foot']) {
  expect(text.includes(s), `text has „${s}“`);
}
expect(M.mailHtml({ blocks: [{ type: 'nonsense' }, null], paticka: [] }).includes('<td style="padding:24px 28px 8px;">'), 'unknown or empty blocks are skipped');

console.log(`\n${fail ? '🔴' : '🟢'} MAIL-BLOKY PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
