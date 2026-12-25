// The local MCP package (product/mcp) without a container: a stand-in for the instance answers on /mcp and the suite
// watches what the package sends and what it hands back. The package that runs here is the one npm would publish
// (npm pack → unpacked into a temporary folder), so a file missing from the package is red too.
// The real instance behind the package: mcp-e2e.js, mcp-http.js, api-neznama-pole.js, executor.js.
// Needs `npm install` in product/mcp (run-all.sh does it).
const { execFileSync, spawn, spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const MCP = path.join(__dirname, '../mcp');
const KEY = 'kb_user_ForTheStandInOnly123';
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));

// ---------- the stand-in for the instance ----------
const seen = []; // every request: { url, method, auth, body }
let reply = null; // (message, res) → JSON-RPC result, or it answers by itself and returns undefined
const instance = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    let body = null; try { body = JSON.parse(raw); } catch { /* not JSON */ }
    seen.push({ url: req.url, method: req.method, auth: req.headers.authorization || '', body });
    const result = reply(body, res);
    if (result !== undefined) send(res, 200, { jsonrpc: '2.0', id: body.id, ...result });
  });
});
const send = (res, status, json) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(json)); };
const TOOLS = [{
  name: 'water_flowers', title: 'Zalít květiny', description: 'A tool this package has never heard of.',
  inputSchema: { type: 'object', properties: { pots: { type: 'integer' } }, required: ['pots'], additionalProperties: false },
  annotations: { title: 'Zalít květiny', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
}];
const usual = (m) => {
  if (m.method === 'initialize') return { result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'killbottleneck', version: 'v9.9.9' }, instructions: 'Instructions of the instance.' } };
  if (m.method === 'tools/list') return { result: { tools: TOOLS } };
  return { result: { content: [{ type: 'text', text: `called ${m.params.name} ${JSON.stringify(m.params.arguments)}` }], structuredContent: { pots: 3 } } };
};

// ---------- a client talking to the package over stdin/stdout ----------
const running = [];
function startPackage(dir, env) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(KB|FLOWMAP)_/.test(k)));
  const proc = spawn('node', [path.join(dir, 'index.js')], { env: { ...clean, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  running.push(proc);
  let out = '', err = '';
  const waiting = new Map();
  proc.stderr.on('data', (d) => { err += d; });
  proc.stdout.on('data', (d) => {
    out += d;
    for (const line of out.split('\n').slice(0, -1)) {
      let m = null; try { m = JSON.parse(line); } catch { /* not a message */ }
      if (m && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
    }
    out = out.slice(out.lastIndexOf('\n') + 1);
  });
  let id = 0;
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const mine = ++id;
    const timer = setTimeout(() => { waiting.delete(mine); reject(new Error(`no answer to ${method} (${err.trim().slice(-200)})`)); }, 15000);
    waiting.set(mine, (m) => { clearTimeout(timer); resolve(m); });
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: mine, method, params }) + '\n');
  });
  const hello = async () => {
    const r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'suite', version: '0' } });
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    return r.result;
  };
  const call = async (name, args) => {
    const r = await rpc('tools/call', { name, arguments: args });
    return { ...(r.result || {}), text: (((r.result || {}).content || [])[0] || {}).text || '', protocolError: r.error || null };
  };
  return { rpc, hello, call, log: () => err, stop: () => proc.kill() };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-mcp-package-'));
  try {
    console.log('== what gets published ==');
    const check = spawnSync('node', [path.join(MCP, 'gen-tools.mjs'), '--check'], { encoding: 'utf8' });
    expect(check.status === 0, `tools.json matches the server's own list (${(check.stdout || check.stderr).trim()})`);
    execFileSync('npm', ['pack', '--silent', '--pack-destination', tmp], { cwd: MCP, stdio: 'ignore' });
    execFileSync('tar', ['-xzf', path.join(tmp, fs.readdirSync(tmp).find((f) => f.endsWith('.tgz'))), '-C', tmp]);
    const dir = path.join(tmp, 'package');
    const files = fs.readdirSync(dir).sort().join(', ');
    expect(['index.js', 'tools.json', 'LICENSE', 'README.md'].every((f) => fs.existsSync(path.join(dir, f))), `the package carries everything it needs (${files})`);
    const copied = fs.readFileSync(path.join(MCP, 'Dockerfile'), 'utf8').split('\n').find((l) => /^COPY .*index\.js/.test(l)) || '';
    expect(/\btools\.json\b/.test(copied), `so does its container image (${copied})`);
    fs.symlinkSync(fs.realpathSync(path.join(MCP, 'node_modules')), path.join(dir, 'node_modules'));
    const builtIn = JSON.parse(fs.readFileSync(path.join(dir, 'tools.json'), 'utf8'));

    console.log('== without settings (a catalogue looks at the tools) ==');
    let p = startPackage(dir, {});
    let init = await p.hello();
    expect(init.serverInfo.name === 'killbottleneck' && init.serverInfo.version === JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version,
      `it starts and introduces itself (${init.serverInfo.name} ${init.serverInfo.version})`);
    let list = (await p.rpc('tools/list', {})).result.tools;
    expect(list.length >= 39 && JSON.stringify(list) === JSON.stringify(builtIn.tools), `it offers the built-in list, word for word (${list.length} tools)`);
    let r = await p.call('list_maps', {});
    expect(r.isError && /KB_URL is missing/.test(r.text) && /KB_API_KEY is missing/.test(r.text), `a call says what to fill in (${r.text.slice(0, 90)}…)`);
    p.stop();

    console.log('== an instance answers ==');
    await new Promise((ok) => instance.listen(0, '127.0.0.1', ok));
    const URL_ = `http://127.0.0.1:${instance.address().port}`;
    reply = usual;
    p = startPackage(dir, { KB_URL: `${URL_}/`, KB_API_KEY: KEY });
    init = await p.hello();
    expect(init.instructions === 'Instructions of the instance.', 'the instructions for the model are the instance\'s own');
    list = (await p.rpc('tools/list', {})).result.tools;
    expect(JSON.stringify(list) === JSON.stringify(TOOLS), 'so is the list of tools — a tool newer than the package is there, a tool the instance lacks is not');
    const args = { pots: 3, nested: { a: [1, { b: null }], text: 'ěščřž „uvozovky“' } };
    r = await p.call('water_flowers', args);
    const sent = seen[seen.length - 1];
    expect(sent.url === '/mcp' && sent.method === 'POST' && sent.auth === `Bearer ${KEY}`, `the call goes to /mcp with the key in the header (${sent.method} ${sent.url})`);
    expect(sent.body.method === 'tools/call' && sent.body.params.name === 'water_flowers' && JSON.stringify(sent.body.params.arguments) === JSON.stringify(args), 'the name and the arguments arrive untouched');
    expect(!r.isError && r.text === `called water_flowers ${JSON.stringify(args)}` && (r.structuredContent || {}).pots === 3, 'the answer comes back untouched, with everything in it');
    expect(seen.every((x) => !JSON.stringify([x.url, x.body]).includes(KEY)) && !p.log().includes(KEY), 'the key is neither in an address, nor in a message, nor in the log');

    console.log('== the instance refuses ==');
    reply = (m) => (m.method === 'tools/call' ? { error: { code: -32602, message: 'Unknown argument "priority" for update_node.' } } : usual(m));
    r = await p.call('update_node', { priority: 'high' });
    expect(r.isError && !r.protocolError && r.text === 'MCP error -32602: Unknown argument "priority" for update_node.', `a wrong argument is a result the model can read (${r.text})`);
    reply = (m, res) => { send(res, 401, { error: 'Platnost klíče skončila.' }); };
    r = await p.call('list_maps', {});
    expect(r.isError && r.text === 'Platnost klíče skončila.', `an expired key: the instance's own words (${r.text})`);
    list = (await p.rpc('tools/list', {})).result.tools;
    expect(list.length === builtIn.tools.length && /WARNING — Platnost klíče skončila/.test(p.log()), 'with a refused key the tools stay on offer and the log says why');
    reply = (m, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><title>Something else</title>'); };
    r = await p.call('list_maps', {});
    expect(r.isError && /HTTP 200 and not as a killBottleneck instance — check KB_URL/.test(r.text), `another server at that address (${r.text})`);
    reply = (m, res) => { res.writeHead(502); res.end('Bad Gateway'); };
    r = await p.call('list_maps', {});
    expect(r.isError && /HTTP 502/.test(r.text), `the proxy in front of the instance is up, the instance is not (${r.text})`);
    p.stop();

    console.log('== the names from before the rename, a silent instance, no instance ==');
    reply = usual;
    p = startPackage(dir, { FLOWMAP_URL: URL_, FLOWMAP_API_KEY: KEY.replace('kb_', 'fm_') });
    await p.hello();
    r = await p.call('water_flowers', { pots: 1 });
    expect(!r.isError && seen[seen.length - 1].auth === `Bearer ${KEY.replace('kb_', 'fm_')}`, 'FLOWMAP_URL, FLOWMAP_API_KEY and an fm_user_ key still work');
    p.stop();

    reply = () => undefined; // takes the request and never answers
    let from = Date.now();
    p = startPackage(dir, { KB_URL: URL_, KB_API_KEY: KEY });
    init = await p.hello();
    const waited = Date.now() - from;
    expect(waited < 9000 && init.instructions === builtIn.instructions && /no answer in time/.test(p.log()), `an instance that does not answer holds the start up for a few seconds only (${waited} ms)`);
    p.stop();

    instance.closeAllConnections();
    await new Promise((ok) => instance.close(ok));
    from = Date.now();
    p = startPackage(dir, { KB_URL: URL_, KB_API_KEY: KEY });
    await p.hello();
    list = (await p.rpc('tools/list', {})).result.tools;
    r = await p.call('list_maps', {});
    expect(list.length === builtIn.tools.length && r.isError && r.text.startsWith(`killBottleneck instance unreachable at ${URL_} (`), `nothing at that address (${r.text})`);
    p.stop();
  } catch (e) {
    fail++; console.log('  ❌ exception:', e.message.slice(0, 300));
  } finally {
    for (const proc of running) proc.kill();
    instance.closeAllConnections(); instance.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\nVÝSLEDEK: ${pass} OK, ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
  }
})();
