// Initials of a person or a team (frontend/src/lib/nodeMeta.js getInitials) — the avatar circles on steps,
// tasks and the members list. A label is cut by characters, not by UTF-16 code units: "😀 Team" used to give
// a lone surrogate + "T", drawn as "�T". Before the fix (12 Dec 2026) the emoji checks were red.
// The module's own imports (i18next through @/lib/locale) are stubbed — only getInitials is measured.
// Run: node tests/initials-unit.js (no docker, no node_modules)
const path = require('path');
const { register } = require('module');
const { pathToFileURL } = require('url');
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));
register(pathToFileURL(path.join(__dirname, '_alias-loader.mjs')));
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(s, c, n) { return s === 'i18next' ? { url: 'stub:i18next', shortCircuit: true } : n(s, c); }
  export async function load(u, c, n) { return u === 'stub:i18next' ? { format: 'module', source: 'export default { t: (k) => k, language: "cs" };', shortCircuit: true } : n(u, c); }`));

const lone = (s) => /[\uD800-\uDFFF]/.test(s.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, ''));
(async () => {
  const { getInitials } = await import(pathToFileURL(path.join(__dirname, '..', 'frontend/src/lib/nodeMeta.js')).href);
  console.log('== the old behaviour holds ==');
  expect(getInitials('Richard Pobříslo') === 'RP', `two words → first letters (${getInitials('Richard Pobříslo')})`);
  expect(getInitials('bagr') === 'BA', `one word → two letters (${getInitials('bagr')})`);
  expect(getInitials('jan.novak@example.com') === 'JN', `e-mail → the parts before @ (${getInitials('jan.novak@example.com')})`);
  expect(getInitials('') === '' && getInitials(null) === '', 'empty → empty');
  expect(getInitials('šárka_ťuková') === 'ŠŤ', `Czech letters upper-cased (${getInitials('šárka_ťuková')})`);
  console.log('== characters outside the basic plane ==');
  for (const label of ['😀 Team', 'Team 🚀', 'a😀', '𝓐𝓑 tým']) {
    const r = getInitials(label);
    expect(!lone(r), `"${label}" → "${r}" has no broken half of a character`);
  }
  expect(getInitials('😀 Team') === '😀T', `"😀 Team" → "😀T" (${getInitials('😀 Team')})`);
  console.log(`\n${fail ? '🔴' : '🟢'} INITIALS-UNIT PASS ${pass} / FAIL ${fail}`);
  process.exit(fail ? 1 : 0);
})();
