// Writes tools.json: the list of tools this package shows when it cannot ask an instance (see index.js). The one place
// where the tools are described is server/pb_hooks/mcp-tools.js; run this after every change there.
//
//   node mcp/gen-tools.mjs           from product/, writes mcp/tools.json
//   node mcp/gen-tools.mjs --check   writes nothing, ends with 1 when the file is not up to date
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
globalThis.__hooks = here('../server/pb_hooks'); // the hooks find each other through this PocketBase global
const { TOOLS, INSTRUCTIONS, toolWithMeta } = createRequire(import.meta.url)('../server/pb_hooks/mcp-tools.js');

const file = here('./tools.json');
const wanted = `${JSON.stringify({ instructions: INSTRUCTIONS, tools: TOOLS.map((t) => toolWithMeta(t, 'en')) }, null, 1)}\n`;

if (process.argv.includes('--check')) {
  let current = '';
  try { current = readFileSync(file, 'utf8'); } catch { /* not generated yet */ }
  if (current !== wanted) {
    console.error('mcp/tools.json is not up to date — run: node mcp/gen-tools.mjs (from product/)');
    process.exit(1);
  }
  console.log(`mcp/tools.json is up to date (${TOOLS.length} tools)`);
} else {
  writeFileSync(file, wanted);
  console.log(`mcp/tools.json: ${TOOLS.length} tools`);
}
