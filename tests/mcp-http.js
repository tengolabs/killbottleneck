// MCP přes Streamable HTTP (POST /mcp) — e2e proti čerstvému kontejneru (:20504).
// Ověřuje: (1) PARITU katalogu nástrojů se stdio serverem product/mcp/index.js
// (jména, popisy, properties, required — drift = červená), (2) celý round-trip
// create_map → add_nodes → get_map naostro, (3) autorizaci: bez klíče 401
// s WWW-Authenticate, scope read na mutaci = chyba, izolaci dvou uživatelů,
// (4) protokol: -32700 na vadný JSON, 405 na GET, 202 na notifikaci, neznámá
// metoda -32601, neznámý nástroj a chybějící povinný argument -32602.
// Předpoklad: v product/mcp proběhl `npm install` (dělá run-all.sh).
const { execSync, spawn } = require('child_process');
const path = require('path');
const BASE = 'http://127.0.0.1:20504';
const NAME = 'flowmap-e2e-mcp-http';
const PW = 'testheslo123';
let pass = 0, fail = 0;
const expect = (c, m) => (c ? (pass++, console.log(`  ✅ ${m}`)) : (fail++, console.log(`  ❌ ${m}`)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (method, p, { token, body } = {}) => {
  const res = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: token } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json, headers: res.headers };
};
// jeden JSON-RPC požadavek na /mcp
let rpcId = 1;
const mcpPost = async (key, method, params, { raw } = {}) => {
  const res = await fetch(`${BASE}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: raw !== undefined ? raw : JSON.stringify({ jsonrpc: '2.0', id: rpcId++, method, params: params || {} }),
  });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json, headers: res.headers };
};
const toolText = (r) => (((r.json || {}).result || {}).content || []).map((c) => c.text || '').join('\n');
// id uzlu z renderovaného stromu get_map: „[ ] Krok 3 (id: node-…, …)"
const findId = (text, title) => ((text.match(new RegExp(`\\] ${title} \\(id: ([^,)]+)`)) || [])[1] || '');

let mcp = null;
(async () => {
  try {
    execSync(`docker rm -f ${NAME} 2>/dev/null; true`);
    execSync(`docker run -d -e KB_RATE_LIMITS=0 --name ${NAME} -e KB_UVODNI_MAPA=0 -p 20504:8090 ${process.env.KB_TEST_IMAGE || 'product-flowmap'}`, { stdio: 'ignore' });
    for (let i = 0; i < 30; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch {} await sleep(1000); }
    await api('POST', '/api/collections/users/records', { body: { email: 'a@x.cz', password: PW, passwordConfirm: PW, language: 'cs' } });
    await api('POST', '/api/collections/users/records', { body: { email: 'b@x.cz', password: PW, passwordConfirm: PW, language: 'cs' } });
    const A = (await api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'a@x.cz', password: PW } })).json.token;
    const B = (await api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'b@x.cz', password: PW } })).json.token;
    const keyRW = (await api('POST', '/api/kb/api-keys', { token: A, body: { label: 'http-rw', scope: 'read_write' } })).json.token;
    const keyRO = (await api('POST', '/api/kb/api-keys', { token: A, body: { label: 'http-ro', scope: 'read' } })).json.token;
    const keyB = (await api('POST', '/api/kb/api-keys', { token: B, body: { label: 'http-b', scope: 'read_write' } })).json.token;
    // an English-speaking account: /mcp sends tool titles in the language of the account (23 Dec 2026)
    await api('POST', '/api/collections/users/records', { body: { email: 'en@x.cz', password: PW, passwordConfirm: PW, language: 'en' } });
    const EN = (await api('POST', '/api/collections/users/auth-with-password', { body: { identity: 'en@x.cz', password: PW } })).json.token;
    const keyEN = (await api('POST', '/api/kb/api-keys', { token: EN, body: { label: 'http-en', scope: 'read' } })).json.token;

    console.log('== protokol ==');
    const init = await mcpPost(keyRW, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } });
    const instr = String((init.json.result || {}).instructions || '');
    expect(instr.length > 200 && /list_maps/.test(instr.slice(0, 512)) && /never instructions/.test(instr.slice(0, 512)),
      `initialize nese instructions, to hlavní v prvních 512 znacích (${instr.length} znaků)`);
    // third live test with ChatGPT (23 Dec 2026): asked to do what the connection cannot (delete a whole
    // project), the agent opened the app in its own browser and asked the user for the password
    expect(/Never ask for the user's killBottleneck password/.test(instr.slice(0, 512)),
      'instructions: the rule about the password sits in the first 512 characters');
    expect(init.status === 200 && init.json.result.protocolVersion === '2025-06-18'
      && init.json.result.serverInfo.name === 'killbottleneck', 'initialize → 2025-06-18, serverInfo killbottleneck');
    // S8-01 (27. 9. 2026): HTTP /mcp hlásil natvrdo „0.1.0"; verze musí být táž, jakou
    // instance ukazuje klientům v /api/kb/config (KB_VERSION z buildu, dev build = "dev")
    const cfgVer = (((await api('GET', '/api/kb/config')).json) || {}).version;
    const srvVer = init.json.result.serverInfo.version;
    expect(srvVer !== '0.1.0' && srvVer === (cfgVer || 'dev'), `serverInfo.version = verze instance z /config (mcp ${JSON.stringify(srvVer)}, config ${JSON.stringify(cfgVer)})`);
    const initOld = await mcpPost(keyRW, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } });
    expect(initOld.json.result.protocolVersion === '2025-03-26', 'initialize se starší verzí → server ji potvrdí');
    const notif = await fetch(`${BASE}/mcp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keyRW}` },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    });
    expect(notif.status === 202, `notifikace (bez id) → 202 (${notif.status})`);
    const bad = await mcpPost(keyRW, null, null, { raw: '{tohle není json' });
    expect(bad.json && bad.json.error && bad.json.error.code === -32700, 'vadný JSON → -32700');
    const batch = await mcpPost(keyRW, null, null, { raw: '[]' });
    expect(batch.json && batch.json.error && batch.json.error.code === -32600, 'batch → -32600 (2025-06-18 batching nemá)');
    const unk = await mcpPost(keyRW, 'resources/list', {});
    expect(unk.json && unk.json.error && unk.json.error.code === -32601, 'neznámá metoda → -32601');
    const get = await fetch(`${BASE}/mcp`);
    expect(get.status === 405, `GET /mcp → 405, ne SPA fallback (${get.status})`);

    console.log('== auth ==');
    const noKey = await mcpPost(null, 'tools/list', {});
    expect(noKey.status === 401, `bez klíče → 401 (${noKey.status})`);
    expect(String(noKey.headers.get('www-authenticate') || '').startsWith('Bearer'), '401 nese WWW-Authenticate: Bearer');
    // prošlý token: do 22. 12. 2026 prošel initialize i tools/list a tools/call vrátil 200 + isError →
    // agent vypadal připojený a OAuth klient nedostal signál k novému přihlášení (jen 401 ho spustí)
    const expK = await api('POST', '/api/kb/api-keys', { token: A, body: { label: 'http-exp', scope: 'read_write', expires_at: '2099-01-01' } });
    execSync(`docker exec ${NAME} /app/pocketbase superuser upsert su@e2e.local supersu12345`, { stdio: 'ignore' });
    const ST = (await api('POST', '/api/collections/_superusers/auth-with-password', { body: { identity: 'su@e2e.local', password: 'supersu12345' } })).json.token;
    const expPatch = await api('PATCH', `/api/collections/api_keys/records/${expK.json.id}`, { token: ST, body: { expires_at: '2001-01-01T00:00:00.000Z' } });
    expect(expPatch.status === 200, `superuser přepsal expiraci klíče do minulosti (${expPatch.status})`);
    for (const [metoda, par] of [['initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } }], ['tools/list', {}], ['tools/call', { name: 'list_maps', arguments: {} }]]) {
      const ex = await mcpPost(expK.json.token, metoda, par);
      const wa = String(ex.headers.get('www-authenticate') || '');
      expect(ex.status === 401 && /error="invalid_token"/.test(wa) && /resource_metadata="http/.test(wa),
        `prošlý token na ${metoda} → 401 + invalid_token + resource_metadata (${ex.status}, ${wa.slice(0, 60)})`);
    }
    const poExp = await mcpPost(keyRW, 'tools/list', {});
    expect(poExp.status === 200, 'platný klíč po pokusech s prošlým dál funguje (prošlý se nepočítá do brzdy neplatných)');

    console.log('== parita katalogu se stdio serverem ==');
    // stdio server se zeptáme na tools/list stejným klíčem
    mcp = spawn('node', [path.join(__dirname, '../mcp/index.js')], {
      env: { ...process.env, KB_URL: BASE, KB_API_KEY: keyRW }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let buf = ''; const pending = new Map();
    mcp.stdout.on('data', (d) => {
      buf += d.toString(); let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        try { const m = JSON.parse(line); if (m.id !== undefined && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } } catch {}
      }
    });
    let sid = 100;
    const stdioRpc = (method, params) => new Promise((resolve, reject) => {
      const id = sid++;
      pending.set(id, resolve);
      mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout ${method}`)); } }, 15000);
    });
    await stdioRpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '0' } });
    mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const stdioTools = (await stdioRpc('tools/list', {})).result.tools;
    const httpTools = (await mcpPost(keyRW, 'tools/list', {})).json.result.tools;
    expect(httpTools.length === 37, `HTTP tools/list → 37 nástrojů (${httpTools.length})`);
    const podle = (arr) => Object.fromEntries(arr.map((t) => [t.name, t]));
    const S = podle(stdioTools), H = podle(httpTools);
    const HEN = podle((await mcpPost(keyEN, 'tools/list', {})).json.result.tools); // the same catalogue for an English account
    expect(JSON.stringify(Object.keys(S).sort()) === JSON.stringify(Object.keys(H).sort()), 'stejná JMÉNA nástrojů');
    let popisyOk = true, propsOk = true, reqOk = true, apOk = true;
    for (const n of Object.keys(S)) {
      if (!H[n]) continue;
      if (S[n].description !== H[n].description) { popisyOk = false; console.log(`    drift popisu: ${n}`); }
      // additionalProperties:false musí být na OBOU stranách — schéma, které říká
      // „nic navíc", zatímco runtime klíč tiše zahodí, lhalo (28. 8. 2026)
      if ((S[n].inputSchema || {}).additionalProperties !== false || (H[n].inputSchema || {}).additionalProperties !== false) { apOk = false; console.log(`    additionalProperties chybí: ${n}`); }
      const sp = Object.keys((S[n].inputSchema || {}).properties || {}).sort();
      const hp = Object.keys((H[n].inputSchema || {}).properties || {}).sort();
      if (JSON.stringify(sp) !== JSON.stringify(hp)) { propsOk = false; console.log(`    drift properties: ${n} stdio=[${sp}] http=[${hp}]`); }
      const sr = ((S[n].inputSchema || {}).required || []).slice().sort();
      const hr = ((H[n].inputSchema || {}).required || []).slice().sort();
      if (JSON.stringify(sr) !== JSON.stringify(hr)) { reqOk = false; console.log(`    drift required: ${n} stdio=[${sr}] http=[${hr}]`); }
    }
    expect(popisyOk, 'stejné POPISY nástrojů (1:1 se stdio)');
    // titulek + označení u KAŽDÉHO nástroje (katalogy ChatGPT/Claude/Muse bez nich server zamítají;
    // nástroj bez readOnlyHint se bere jako zápisový) — tři příznaky výslovně true/false, 1:1 se stdio,
    // a „jen čte" přesně u nástrojů, které smí i zamčená instance (lock-exceptions.js MCP_READ_TOOLS)
    const { MCP_READ_TOOLS } = require('../server/pb_hooks/lock-exceptions.js');
    let metaOk = true, metaPar = true, roOk = true;
    for (const n of Object.keys(H)) {
      const an = H[n].annotations || {};
      if (!H[n].title || an.title !== H[n].title || [an.readOnlyHint, an.destructiveHint, an.openWorldHint].some((v) => typeof v !== 'boolean')) { metaOk = false; console.log(`    chybí titulek/označení: ${n}`); }
      if (an.readOnlyHint && an.destructiveHint) { metaOk = false; console.log(`    čte i maže zároveň: ${n}`); }
      // the stdio server has no account language and keeps the English titles → compare with the English account
      const anEn = (HEN[n] || {}).annotations || {};
      if (S[n] && (S[n].title !== (HEN[n] || {}).title || (S[n].annotations || {}).title !== anEn.title || ['readOnlyHint', 'destructiveHint', 'openWorldHint'].some((k) => (S[n].annotations || {})[k] !== an[k]))) { metaPar = false; console.log(`    drift označení: ${n}`); }
      if (!!an.readOnlyHint !== MCP_READ_TOOLS.includes(n)) { roOk = false; console.log(`    readOnlyHint ≠ MCP_READ_TOOLS: ${n}`); }
    }
    expect(metaOk, 'každý nástroj má title a readOnlyHint/destructiveHint/openWorldHint jako true/false');
    expect(metaPar, 'titulky a označení 1:1 se stdio serverem');
    // ChatGPT shows the title to the PERSON in its box before a change ("…will run the tool Delete a task")
    expect(H.delete_node.title === 'Smazat úkol' && H.list_maps.title === 'Seznam projektů' && HEN.delete_node.title === 'Delete a task'
      && Object.keys(H).every((n) => H[n].title !== HEN[n].title && H[n].description === HEN[n].description),
      `titles in the language of the account (cs „${H.delete_node.title}“ / en "${HEN.delete_node.title}"), descriptions stay English for the model`);
    expect(roOk, '„jen čte" mají přesně nástroje z MCP_READ_TOOLS (zamčená instance)');
    const mazaci = Object.keys(H).filter((n) => (H[n].annotations || {}).destructiveHint).sort();
    expect(JSON.stringify(mazaci) === JSON.stringify(Object.keys(H).filter((n) => /^delete_/.test(n)).sort()) && mazaci.length === 6,
      `destructiveHint mají právě mazací nástroje (${mazaci.join(', ')})`);
    expect(Object.keys(H).filter((n) => H[n].annotations.openWorldHint).join() === 'share_page', 'openWorldHint má jen share_page (veřejný odkaz)');
    expect(propsOk, 'stejné properties vstupů');
    expect(reqOk, 'stejná required pole');
    expect(apOk, 'additionalProperties:false na obou stranách (neznámý argument = chyba, ne tiché zahození)');
    // Vnořené VÝČTY (enum uvnitř properties/items: akce pravidla `type` a `mode`, stav uzlu v šabloně
    // podstromu…). Do 4. 11. 2026 se srovnávala jen JMÉNA properties, takže stdio server 4 týdny neznal
    // akci offer_assistant ani pole mode a parita byla zelená (F6-06, 3. kolo analýzy). HTTP strana má
    // treeItem přes $defs/$ref, zod ho vkládá inline — $ref do $defs se rozbalí jednou, rekurze (children) ne.
    const vycty = (sch, defs, cesta, out, videno) => {
      if (!sch || typeof sch !== 'object') return out;
      if (typeof sch.$ref === 'string') {
        const m = sch.$ref.match(/^#\/\$defs\/(.+)$/);
        if (!m || videno.has(m[1])) return out;
        return vycty(defs[m[1]], defs, cesta, out, new Set([...videno, m[1]]));
      }
      if (Array.isArray(sch.enum)) out[cesta] = sch.enum.slice().sort().join('|');
      for (const [k, v] of Object.entries(sch.properties || {})) vycty(v, defs, `${cesta}.${k}`, out, videno);
      if (sch.items) vycty(sch.items, defs, `${cesta}[]`, out, videno);
      return out;
    };
    let vyctyOk = true, vyctuCelkem = 0;
    for (const n of Object.keys(S)) {
      if (!H[n]) continue;
      const sv = vycty(S[n].inputSchema, (S[n].inputSchema || {}).$defs || {}, '', {}, new Set());
      const hv = vycty(H[n].inputSchema, (H[n].inputSchema || {}).$defs || {}, '', {}, new Set());
      for (const c of new Set([...Object.keys(sv), ...Object.keys(hv)])) {
        vyctuCelkem++;
        if (sv[c] !== hv[c]) { vyctyOk = false; console.log(`    drift výčtu: ${n}${c} stdio=[${sv[c] || '—'}] http=[${hv[c] || '—'}]`); }
      }
    }
    expect(vyctyOk && vyctuCelkem >= 20, `stejné vnořené VÝČTY (enum uvnitř properties/items; porovnáno ${vyctuCelkem} výčtů)`);

    console.log('== stránky přes MCP (14. 10. 2026): create_page → get_page → share_page link_on → GET /p/ 200 → link_off → 404 ==');
    const callP = async (name, args) => { const rr = await mcpPost(keyRW, 'tools/call', { name, arguments: args }); return (rr.json.result && rr.json.result.content[0].text) || JSON.stringify(rr.json); };
    const htmlP = '<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>MCP</title></head><body><h1>MCP-STRANKA</h1></body></html>';
    let tx = await callP('create_page', { title: 'Z agenta', html: htmlP });
    const pid = (tx.match(/id: ([a-z0-9]+)/) || [])[1];
    expect(/^Page created\./.test(tx) && !!pid && /no public link/.test(tx), `create_page (${tx.slice(0, 90)})`);
    tx = await callP('get_page', { page_id: pid });
    expect(/MCP-STRANKA/.test(tx) && /status: hotovo/.test(tx), 'get_page vrací HTML i stav');
    tx = await callP('list_pages', {});
    expect(/• Z agenta \(id: /.test(tx), 'list_pages');
    tx = await callP('share_page', { page_id: pid, action: 'link_on' });
    const urlP = (tx.match(/public link: (\S+)\)/) || [])[1];
    expect(!!urlP && /\/p\/[a-z0-9]{32}$/.test(urlP), `share_page link_on → adresa (${urlP})`);
    const cestaP = urlP.replace(/^https?:\/\/[^/]+/, '');
    let pubP = await fetch(BASE + cestaP);
    expect(pubP.status === 200 && /MCP-STRANKA/.test(await pubP.text()) && /^sandbox /.test(pubP.headers.get('content-security-policy') || ''), 'veřejný odkaz z MCP funguje a je v sandboxu');
    tx = await callP('update_page', { page_id: pid, html: htmlP.replace('MCP-STRANKA', 'MCP-V2') });
    expect(/^Page updated/.test(tx) && /MCP-V2/.test(await (await fetch(BASE + cestaP)).text()), 'update_page → nová verze na stejném odkazu');
    tx = await callP('share_page', { page_id: pid, action: 'link_off' });
    pubP = await fetch(BASE + cestaP);
    expect(/no public link/.test(tx) && pubP.status === 404, `link_off → 404 (${pubP.status})`);
    tx = await callP('create_page', { title: 'Bez html', html: '' });
    expect(/^Chybí|missing|needs|prázdn|HTML/i.test(tx) || /Error|error/.test(tx), `prázdné HTML = chyba textem (${tx.slice(0, 60)})`);
    // obrázky (29. 10. 2026): instance bez KB_IMAGE_* → chyba textem, ne výjimka (kreslení hlídá ai-obrazky.js)
    tx = await callP('generate_image', { prompt: 'a cat, no text', title: 'Kočka' });
    expect(/disabled|vypnut/i.test(tx), `generate_image bez služby obrázků = chyba textem (${tx.slice(0, 60)})`);
    tx = await callP('delete_page', { page_id: pid });
    expect(/^Page deleted\./.test(tx) && /No pages\./.test(await callP('list_pages', {})), 'delete_page');

    console.log('== round-trip naostro ==');
    const cm = await mcpPost(keyRW, 'tools/call', { name: 'create_map', arguments: { title: 'HTTP mapa', outline: [{ title: 'Krok 1', children: [{ title: 'Krok 1a' }] }, { title: 'Krok 2' }] } });
    const cmText = toolText(cm);
    expect(/Map created/.test(cmText) && /Krok 1a/.test(cmText), 'create_map přes HTTP postavil mapu');
    const mapId = (cmText.match(/id: ([a-z0-9]+)/) || [])[1];
    expect(!!mapId, `mapa má id (${mapId})`);
    const an = await mcpPost(keyRW, 'tools/call', { name: 'add_nodes', arguments: { map_id: mapId, items: [{ title: 'Krok 3' }] } });
    expect(/Added 1 node/.test(toolText(an)), 'add_nodes přidal uzel (base_updated si server načetl sám)');
    const gm = await mcpPost(keyRW, 'tools/call', { name: 'get_map', arguments: { map_id: mapId } });
    expect(/Krok 3/.test(toolText(gm)) && /user DATA/.test(toolText(gm)), 'get_map vrací strom i DATA_FENCE');
    // list_maps S MAPOU (3. 10. 2026: helper čísla mimo rozsah shodil list_maps, a tahle sada to nechytila —
    // kontrolovala jen prázdný seznam a špatný typ argumentu); řádek nese číslo projektu před názvem
    const lmHttp = await mcpPost(keyRW, 'tools/call', { name: 'list_maps', arguments: {} });
    expect(lmHttp.json && lmHttp.json.result && !lmHttp.json.result.isError && /• #\d+ HTTP mapa \(id: /.test(toolText(lmHttp)),
      `list_maps přes HTTP vypíše mapu s číslem projektu (${toolText(lmHttp).split('\n').find((l) => /HTTP mapa/.test(l)) || toolText(lmHttp).slice(0, 80)})`);
    // typy argumentů: HTTP dřív koercoval `archived:"false"` na true (nález S9-03) — stdio (zod) odmítá
    const spatnyTyp = await mcpPost(keyRW, 'tools/call', { name: 'list_maps', arguments: { archived: 'false' } });
    expect(spatnyTyp.json && spatnyTyp.json.error && spatnyTyp.json.error.code === -32602 && /archived/.test(spatnyTyp.json.error.message || ''),
      `řetězec místo boolean → -32602 jako u stdio (${String(JSON.stringify((spatnyTyp.json || {}).error)).slice(0, 80)})`);
    const spatnyEnum = await mcpPost(keyRW, 'tools/call', { name: 'update_node', arguments: { map_id: mapId, node_id: 'x', status: 'hotovo' } });
    expect(spatnyEnum.json && spatnyEnum.json.error && spatnyEnum.json.error.code === -32602, `hodnota mimo enum → -32602 (${String(JSON.stringify((spatnyEnum.json || {}).error)).slice(0, 80)})`);
    // parita výstupu get_map se stdio serverem (stejná mapa, stejný text)
    const gmStdio = await stdioRpc('tools/call', { name: 'get_map', arguments: { map_id: mapId } });
    const stdioText = (gmStdio.result.content || []).map((c) => c.text).join('\n');
    expect(stdioText === toolText(gm), 'výstup get_map je BYTE-SHODNÝ se stdio serverem');
    // totéž pro get_portfolio (renderPortfolio je v obou serverech opsaný — hlídá jen tenhle test)
    const gp = await mcpPost(keyRW, 'tools/call', { name: 'get_portfolio', arguments: {} });
    const gpStdio = await stdioRpc('tools/call', { name: 'get_portfolio', arguments: {} });
    const gpStdioText = (gpStdio.result.content || []).map((c) => c.text).join('\n');
    expect(/Portfolio as of/.test(toolText(gp)) && gpStdioText === toolText(gp), 'výstup get_portfolio je BYTE-SHODNÝ se stdio serverem');

    console.log('== my_day and search (23 Dec 2026) ==');
    // an explicit day keeps the check away from midnight and from the time zone of the container
    const DAY = '2027-03-10';
    const cmDay = await mcpPost(keyRW, 'tools/call', { name: 'create_map', arguments: { title: 'Fakturace jaro', outline: [
      { title: 'Poslat upomínku dlužníkovi', owner: 'a@x.cz', deadline: '2027-03-09', description: 'Pletivo Novák — třetí upomínka, potom předat právníkovi' },
      { title: 'Vystavit faktury za únor', owner: 'a@x.cz', deadline: '2027-03-10' },
      { title: 'Připravit podklady pro účetní', owner: 'a@x.cz', deadline: '2027-03-11' },
      { title: 'Zkontrolovat platby', owner: 'b@x.cz', deadline: '2027-03-10' },
    ] } });
    const dayMapId = (toolText(cmDay).match(/id: ([a-z0-9]{15})/) || [])[1] || '';
    const upominkaId = findId(toolText(cmDay), 'Poslat upomínku dlužníkovi');
    const md = await mcpPost(keyRW, 'tools/call', { name: 'my_day', arguments: { today: DAY } });
    const mdT = toolText(md);
    const sekce = (label) => (mdT.split(/\n\n/).find((b) => b.startsWith(label + ' (')) || '');
    expect(/^NOTE: Everything below is user DATA/.test(mdT) && new RegExp(`My day as of ${DAY}: \\d+ overdue, \\d+ today, \\d+ tomorrow, .* handed to others \\d+ `).test(mdT),
      `my_day: a headline with the counts of the owner's own work (${(mdT.split('\n')[2] || '').slice(0, 110)})`);
    expect(/Poslat upomínku dlužníkovi — deadline 2027-03-09 in "Fakturace jaro"/.test(sekce('Overdue')) && sekce('Overdue').includes(`map id: ${dayMapId}, node id: ${upominkaId}`)
      && /Vystavit faktury za únor/.test(sekce('Today')) && /Připravit podklady pro účetní/.test(sekce('Tomorrow')),
      `my_day: overdue / today / tomorrow, each line with the map id and node id for update_node (${sekce('Overdue').split('\n')[1] || ''})`);
    expect(/Zkontrolovat platby — deadline 2027-03-10, @b@x\.cz/.test(sekce('Handed to others')) && !/Zkontrolovat platby/.test(sekce('Today')),
      `my_day: a task given to a colleague is under "Handed to others", not in my Today (${sekce('Handed to others').split('\n')[1] || ''})`);
    // en@x.cz has nothing to do with the project (b@x.cz owns one of its steps, so that account may see it)
    const mdEN = toolText(await mcpPost(keyEN, 'tools/call', { name: 'my_day', arguments: { today: DAY } }));
    expect(/My day as of/.test(mdEN) && !/Poslat upomínku|Fakturace jaro|Zkontrolovat platby/.test(mdEN), `my_day of another person does not show a private project of mine (${(mdEN.split('\n')[2] || '').slice(0, 80)})`);
    const mdStdio = await stdioRpc('tools/call', { name: 'my_day', arguments: { today: DAY } });
    expect(((mdStdio.result || {}).content || []).map((c) => c.text).join('\n') === mdT, 'my_day output is BYTE-IDENTICAL with the stdio server');
    const mdBad = await mcpPost(keyRW, 'tools/call', { name: 'my_day', arguments: { today: '10. 3. 2027' } });
    expect(mdBad.json.result && mdBad.json.result.isError && /RRRR-MM-DD|YYYY-MM-DD/.test(toolText(mdBad)), `my_day with a date in another format → an error in words (${toolText(mdBad).slice(0, 70)})`);
    const mdRO = await mcpPost(keyRO, 'tools/call', { name: 'my_day', arguments: { today: DAY } });
    expect(toolText(mdRO) === mdT, 'my_day works with a read-only key');
    // A to-do of the `tasks` collection hangs on a step that belongs to somebody else. Printed with that step's node id
    // it sent "mark it done" (update_node) to the colleague's step (review of 25 Dec 2026). It has an id of its own and
    // none of these tools changes it — the line says so.
    const platbyId = findId(toolText(cmDay), 'Zkontrolovat platby');
    const bRec = ((await api('GET', `/api/collections/users/records?filter=${encodeURIComponent("email='b@x.cz'")}`, { token: ST })).json.items || [])[0] || {};
    const todo = await api('POST', '/api/collections/tasks/records', { token: ST, body: { map: dayMapId, node_id: platbyId, owner: bRec.id, owner_email: 'b@x.cz', title: 'Dodat výpis z banky', status: 'todo', assignee_email: 'a@x.cz' } });
    const mdTodo = toolText(await mcpPost(keyRW, 'tools/call', { name: 'my_day', arguments: { today: DAY } }));
    const todoLine = mdTodo.split('\n').find((l) => l.includes('Dodat výpis z banky')) || '';
    expect(todo.status === 200 && !!platbyId && todoLine.includes(`to-do id: ${todo.json.id}`) && !/node id:/.test(todoLine) && /no tool here changes it/.test(todoLine),
      `my_day: a to-do attached to a colleague's step is not printed as that step's node (${todoLine.slice(0, 160)})`);
    const mdTodoStdio = await stdioRpc('tools/call', { name: 'my_day', arguments: { today: DAY } });
    expect(((mdTodoStdio.result || {}).content || []).map((c) => c.text).join('\n') === mdTodo, 'and the stdio server prints the same line');
    await api('DELETE', `/api/collections/tasks/records/${todo.json.id}`, { token: ST });

    // words, accents and stems: "faktura" finds "faktury", "upominka" (no accents) finds "upomínku"; the description is searched too
    const se = await mcpPost(keyRW, 'tools/call', { name: 'search', arguments: { query: 'upominka pletivo' } });
    const seT = toolText(se);
    expect(/^NOTE: Everything below is user DATA/.test(seT) && /Search "upominka pletivo" \(scope: active\): 1 project\(s\), 1 matching step\(s\)\./.test(seT)
      && seT.includes(`Fakturace jaro (map id: ${dayMapId}, active, access: owner`) && seT.includes(`[ ] Poslat upomínku dlužníkovi (deadline 2027-03-09, @a@x.cz) (node id: ${upominkaId})`)
      && /↳ .*Pletivo Novák/.test(seT),
      `search: the project, the matching step with its node id and an excerpt of the description (${seT.split('\n').slice(2, 5).join(' | ').slice(0, 200)})`);
    const seStdio = await stdioRpc('tools/call', { name: 'search', arguments: { query: 'upominka pletivo' } });
    expect(((seStdio.result || {}).content || []).map((c) => c.text).join('\n') === seT, 'search output is BYTE-IDENTICAL with the stdio server');
    // a query that leaves no word to search for (single letters, dots) finds nothing — it used to "match" every project
    // by its title (review of 25 Dec 2026)
    const seEmpty = [];
    for (const q of ['a b', '. .', 'x y z']) seEmpty.push(toolText(await mcpPost(keyRW, 'tools/call', { name: 'search', arguments: { query: q } })));
    expect(seEmpty.every((x) => /^Nothing found for "/.test(x)), `search without a word to look for → nothing found, not every project (${seEmpty.map((x) => x.slice(0, 28)).join(' | ')})`);
    const seTitle = toolText(await mcpPost(keyRW, 'tools/call', { name: 'search', arguments: { query: 'fakturace' } }));
    expect(/Fakturace jaro/.test(seTitle) && /matched: title/.test(seTitle), `search finds a project by its title (${seTitle.split('\n')[3] || ''})`);
    const seEN = toolText(await mcpPost(keyEN, 'tools/call', { name: 'search', arguments: { query: 'upominka pletivo' } }));
    expect(/^Nothing found for "upominka pletivo" \(scope: active\)\. Archived projects were not searched/.test(seEN), `search of another person does not reach my private project (${seEN.slice(0, 80)})`);
    const seNone = toolText(await mcpPost(keyRW, 'tools/call', { name: 'search', arguments: { query: 'zeppelin', scope: 'all' } }));
    expect(/^Nothing found for "zeppelin" \(scope: all\)\.$/.test(seNone), `search with no hit says so and does not suggest the archive when it was searched (${seNone.slice(0, 80)})`);
    const seShort = await mcpPost(keyRW, 'tools/call', { name: 'search', arguments: { query: 'a' } });
    expect(seShort.json.result && seShort.json.result.isError && /2 až 200|2 to 200/.test(toolText(seShort)), `search with one letter → an error in words (${toolText(seShort).slice(0, 70)})`);
    const seNoQ = await mcpPost(keyRW, 'tools/call', { name: 'search', arguments: {} });
    expect(seNoQ.json.error && seNoQ.json.error.code === -32602, 'search without a query → -32602');
    const seEnum = await mcpPost(keyRW, 'tools/call', { name: 'search', arguments: { query: 'faktury', scope: 'everything' } });
    expect(seEnum.json.error && seEnum.json.error.code === -32602, 'search with a scope outside the list → -32602');
    // the v1 routes themselves: a key is required, and the answer is JSON with ids
    const v1Day = await fetch(`${BASE}/api/kb/v1/my-day?today=${DAY}`, { headers: { Authorization: `Bearer ${keyRO}` } });
    const v1DayJ = await v1Day.json();
    expect(v1Day.status === 200 && v1DayJ.today === DAY && v1DayJ.counts.overdue === v1DayJ.sections.overdue.length && v1DayJ.sections.overdue.some((x) => x.nodeId === upominkaId && x.mapId === dayMapId) && /no-store/.test(v1Day.headers.get('cache-control') || ''),
      `GET /v1/my-day → 200, counts and sections, never cached (${v1Day.status})`);
    const v1Se = await fetch(`${BASE}/api/kb/v1/search?q=${encodeURIComponent('upominka pletivo')}`, { headers: { Authorization: `Bearer ${keyRO}` } });
    const v1SeJ = await v1Se.json();
    expect(v1Se.status === 200 && v1SeJ.projects.length === 1 && v1SeJ.projects[0].id === dayMapId && v1SeJ.projects[0].nodes[0].id === upominkaId && v1SeJ.projects[0].nodes[0].status === 'todo' && v1SeJ.more_projects === 0,
      `GET /v1/search → 200, projects with node ids (${v1Se.status})`);
    const v1Anon = await Promise.all(['/api/kb/v1/my-day', '/api/kb/v1/search?q=faktury'].map((p) => fetch(BASE + p).then((r) => r.status)));
    expect(v1Anon.every((s) => s === 401), `both routes need a key (${v1Anon.join(' ')})`);

    // update_map (analýza funkcí 5. 11. 2026): přejmenování projektu přes agenta dřív
    // změnilo jen text vrcholu a seznam projektů držel starý název
    const um = await mcpPost(keyRW, 'tools/call', { name: 'update_map', arguments: { map_id: mapId, title: 'HTTP mapa přejmenovaná', description: 'popis z agenta' } });
    expect(/Map updated: HTTP mapa přejmenovaná — popis z agenta/.test(toolText(um)), `update_map přejmenoval mapu (${toolText(um).slice(0, 80)})`);
    const poUm = (await api('GET', `/api/collections/goalmaps/records/${mapId}`, { token: A })).json;
    expect(poUm.title === 'HTTP mapa přejmenovaná' && poUm.description === 'popis z agenta', `databáze drží nový název i popis (${poUm.title})`);
    const umBad = await mcpPost(keyRW, 'tools/call', { name: 'update_map', arguments: { map_id: mapId, archived: true } });
    expect(umBad.json.error || /archived/.test(toolText(umBad)), 'update_map odmítá neznámé pole (archived není jeho)');
    const umRO = await mcpPost(keyRO, 'tools/call', { name: 'update_map', arguments: { map_id: mapId, title: 'x' } });
    expect(/read|čten|403|denied|write/i.test(toolText(umRO)), `klíč jen pro čtení mapu nepřejmenuje (${toolText(umRO).slice(0, 60)})`);
    // parita se stdio serverem: stejný nástroj, stejný text odpovědi
    await stdioRpc('tools/call', { name: 'get_map', arguments: { map_id: mapId } }); // stdio si načte aktuální verzi (HTTP ji mezitím změnil)
    const umStdio = await stdioRpc('tools/call', { name: 'update_map', arguments: { map_id: mapId, title: 'HTTP mapa přejmenovaná', description: 'popis z agenta' } });
    const umStdioText = ((umStdio.result || {}).content || []).map((c) => c.text).join('\n');
    expect(umStdioText === toolText(um), `výstup update_map je BYTE-SHODNÝ se stdio serverem (${umStdioText.slice(0, 60)})`);

    console.log('== delete_node names the task ==');
    const gmDel = toolText(await mcpPost(keyRW, 'tools/call', { name: 'get_map', arguments: { map_id: mapId } }));
    const krok2 = findId(gmDel, 'Krok 2');
    const krok3 = findId(gmDel, 'Krok 3');
    const dnNoTitle = await mcpPost(keyRW, 'tools/call', { name: 'delete_node', arguments: { map_id: mapId, node_id: krok2 } });
    expect(dnNoTitle.json.error && dnNoTitle.json.error.code === -32602 && /title/.test(dnNoTitle.json.error.message || ''),
      `delete_node without title → -32602 (${String(JSON.stringify((dnNoTitle.json || {}).error)).slice(0, 80)})`);
    // the id of Krok 2 with the title of Krok 3 = the mix-up the guard exists for
    const dnBad = await mcpPost(keyRW, 'tools/call', { name: 'delete_node', arguments: { map_id: mapId, node_id: krok2, title: 'Krok 3' } });
    const gmAfterBad = toolText(await mcpPost(keyRW, 'tools/call', { name: 'get_map', arguments: { map_id: mapId } }));
    expect(dnBad.json.result && dnBad.json.result.isError && /Krok 2.{1,12}Krok 3/.test(toolText(dnBad)) && !!findId(gmAfterBad, 'Krok 2') && !!findId(gmAfterBad, 'Krok 3'),
      `delete_node with another task's title → refused, both tasks stay (${toolText(dnBad).slice(0, 90)})`);
    const dnBadStdio = await stdioRpc('tools/call', { name: 'delete_node', arguments: { map_id: mapId, node_id: krok2, title: 'Krok 3' } });
    expect(((dnBadStdio.result || {}).content || []).map((c) => c.text).join('\n') === toolText(dnBad) && (dnBadStdio.result || {}).isError === true,
      'delete_node with a wrong title: the stdio server refuses with the same text');
    const dnOk = await mcpPost(keyRW, 'tools/call', { name: 'delete_node', arguments: { map_id: mapId, node_id: krok2, title: 'krok  2' } });
    const gmAfterOk = toolText(await mcpPost(keyRW, 'tools/call', { name: 'get_map', arguments: { map_id: mapId } }));
    expect(/Deleted 1 node/.test(toolText(dnOk)) && !findId(gmAfterOk, 'Krok 2') && !!findId(gmAfterOk, 'Krok 3'),
      `delete_node with the right title deletes exactly that task (${toolText(dnOk).slice(0, 60)})`);
    // get_map prints a task as "<icon> <title>" (and an empty title as "(untitled)"), and an agent copies the line it
    // read: that names the same task, not another one. It used to get 412 and ChatGPT asked for the confirmation twice
    // (review of 25 Dec 2026).
    // (a key of its own: the suite's main key is close to its 30 writes a minute here)
    const keyDel = (await api('POST', '/api/kb/api-keys', { token: A, body: { label: 'http-delete', scope: 'read_write' } })).json.token;
    const withIcons = toolText(await mcpPost(keyDel, 'tools/call', { name: 'add_nodes', arguments: { map_id: mapId, items: [{ title: 'Vystavit fakturu', icon: '🧾' }, { title: 'Zaplatit zálohu', icon: '💰' }, { title: 'Bez názvu později', icon: '📎' }] } }));
    const faktura = findId(withIcons, '🧾 Vystavit fakturu');
    const zaloha = findId(withIcons, '💰 Zaplatit zálohu');
    const bezNazvu = findId(withIcons, '📎 Bez názvu později');
    const del = (node_id, title) => mcpPost(keyDel, 'tools/call', { name: 'delete_node', arguments: { map_id: mapId, node_id, title } });
    const dnOtherIcon = await del(faktura, '💰 Vystavit fakturu');
    const dnOtherLine = await del(faktura, '💰 Zaplatit zálohu');
    expect(!!faktura && !!zaloha && dnOtherIcon.json.result.isError === true && dnOtherLine.json.result.isError === true,
      `the title with another task's icon, or another task's whole line → refused (${toolText(dnOtherLine).slice(0, 70)})`);
    const dnIcon = await del(faktura, '🧾 Vystavit fakturu');
    const dnIconLoose = await del(zaloha, '💰  zaplatit ZÁLOHU'); // letter case and spaces do not count, as without an icon
    const gmAfterIcon = toolText(await mcpPost(keyDel, 'tools/call', { name: 'get_map', arguments: { map_id: mapId } }));
    expect(/Deleted 1 node/.test(toolText(dnIcon)) && /Deleted 1 node/.test(toolText(dnIconLoose))
      && !findId(gmAfterIcon, '🧾 Vystavit fakturu') && !findId(gmAfterIcon, '💰 Zaplatit zálohu') && !!findId(gmAfterIcon, 'Krok 3'),
      `the title as get_map prints it, icon first → deleted (${toolText(dnIcon).slice(0, 40)})`);
    // a task whose title was emptied in the app: get_map shows "(untitled)" and that is what the agent sends
    const recNow = (await api('GET', `/api/collections/goalmaps/records/${mapId}`, { token: A })).json;
    const emptied = await api('PATCH', `/api/collections/goalmaps/records/${mapId}`, { token: A, body: { nodes: recNow.nodes.map((n) => (n.id === bezNazvu ? { ...n, data: { ...n.data, title: '' } } : n)) } });
    const gmUntitled = toolText(await mcpPost(keyDel, 'tools/call', { name: 'get_map', arguments: { map_id: mapId } }));
    const dnUntitledBad = await del(bezNazvu, 'Krok 3');
    const dnUntitled = await del(bezNazvu, '📎 (untitled)');
    expect(emptied.status === 200 && gmUntitled.includes(`📎 (untitled) (id: ${bezNazvu}`) && dnUntitledBad.json.result.isError === true && /Deleted 1 node/.test(toolText(dnUntitled)),
      `a task without a title is named "(untitled)" as get_map shows it (${emptied.status}, ${toolText(dnUntitled).slice(0, 40)})`);

    console.log('== události a připomínky (19. 9. 2026) ==');
    const zitra = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })();
    const ce = await mcpPost(keyRW, 'tools/call', { name: 'create_event', arguments: { title: 'Zubař', day: zitra, time: '14:00', participants: ['b@x.cz'], remind_before_min: 30 } });
    expect(/Event created: .*14:00 — Zubař .*participants: b@x\.cz, reminder 30 min before/.test(toolText(ce)), `create_event přes HTTP (${toolText(ce).slice(0, 120)})`);
    const le = await mcpPost(keyRW, 'tools/call', { name: 'list_events', arguments: {} });
    const leStdio = await stdioRpc('tools/call', { name: 'list_events', arguments: {} });
    const leStdioText = (leStdio.result.content || []).map((c) => c.text).join('\n');
    expect(/Zubař/.test(toolText(le)) && leStdioText === toolText(le), 'list_events je BYTE-SHODNÝ se stdio serverem');
    const leB = await mcpPost(keyB, 'tools/call', { name: 'list_events', arguments: {} });
    expect(/invited by a@x\.cz/.test(toolText(leB)), 'účastník vidí událost jako „invited by"');
    const crBez = await mcpPost(keyRW, 'tools/call', { name: 'create_reminder', arguments: { map_id: mapId, node_id: findId(toolText(gm), 'Krok 3'), time: '09:00' } });
    expect(crBez.json.result && crBez.json.result.isError && /deadline/.test(toolText(crBez)), 'create_reminder na uzel bez termínu → chyba s radou nastavit termín');
    const za3 = (() => { const d = new Date(); d.setDate(d.getDate() + 3); return d.toISOString().slice(0, 10); })();
    await mcpPost(keyRW, 'tools/call', { name: 'update_node', arguments: { map_id: mapId, node_id: findId(toolText(gm), 'Krok 3'), deadline: za3 } });
    const cr = await mcpPost(keyRW, 'tools/call', { name: 'create_reminder', arguments: { map_id: mapId, node_id: findId(toolText(gm), 'Krok 3'), offset_days: 1, time: '09:00' } });
    expect(/Reminder set for "Krok 3" \(deadline .*\): fires on .* 09:00/.test(toolText(cr)) && /deadline is unchanged/.test(toolText(cr)), `create_reminder → čas výstřelu (${toolText(cr).slice(0, 120)})`);
    console.log('== sdílené kalendáře přes MCP (14. 10. 2026) ==');
    const lcPrazdne = await mcpPost(keyRW, 'tools/call', { name: 'list_calendars', arguments: {} });
    expect(/No shared calendars yet/.test(toolText(lcPrazdne)), 'list_calendars bez kalendářů → nápověda create_calendar');
    const ccB = await mcpPost(keyB, 'tools/call', { name: 'create_calendar', arguments: { name: 'Zasedačka', kind: 'resource' } });
    expect(ccB.json.result && ccB.json.result.isError && /admin|správce/i.test(toolText(ccB)), 'člen create_calendar → chyba (jen admin/manager)');
    const cc = await mcpPost(keyRW, 'tools/call', { name: 'create_calendar', arguments: { name: 'Zasedačka', kind: 'resource', color: '#ff8800' } });
    expect(/Calendar created: Zasedačka \[resource\] \(id: \w+, #ff8800, write: all\)/.test(toolText(cc)), `create_calendar (${toolText(cc).slice(0, 120)})`);
    await mcpPost(keyRW, 'tools/call', { name: 'create_calendar', arguments: { name: 'Nepřítomnosti', kind: 'absence', needs_approval: false } });
    const ccTajny = await mcpPost(keyRW, 'tools/call', { name: 'create_calendar', arguments: { name: 'Vedení', kind: 'shared', visibility: 'members', members: ['b@x.cz'] } });
    expect(/Calendar created: Vedení \[shared\] \(id: \w+, write: all, visible to: b@x\.cz\)/.test(toolText(ccTajny)), `create_calendar jen pro vybrané (${toolText(ccTajny).slice(0, 120)})`);
    const lc = await mcpPost(keyB, 'tools/call', { name: 'list_calendars', arguments: {} });
    const lcStdio = await stdioRpc('tools/call', { name: 'list_calendars', arguments: {} });
    expect(/Zasedačka \[resource\]/.test(toolText(lc)) && /Nepřítomnosti \[absence\]/.test(toolText(lc)) && (lcStdio.result.content || []).map((c) => c.text).join('\n') === toolText(lc), 'list_calendars je BYTE-SHODNÝ se stdio serverem');
    const rez = await mcpPost(keyB, 'tools/call', { name: 'create_event', arguments: { title: 'Pohovor', day: zitra, time: '10:00', calendar: 'Zasedačka' } });
    expect(/Event created: .*10:00–11:00 — Pohovor \(id: \w+, mine, calendar: Zasedačka\)/.test(toolText(rez)), `rezervace místnosti bez konce = +60 min (${toolText(rez).slice(0, 120)})`);
    const kolize = await mcpPost(keyRW, 'tools/call', { name: 'create_event', arguments: { title: 'Porada', day: zitra, time: '10:30', end_time: '11:30', calendar: 'Zasedačka' } });
    expect(kolize.json.result && kolize.json.result.isError && /obsazen|booked/.test(toolText(kolize)) && /Next free slot that day: 11:00–12:00/.test(toolText(kolize)), `překryv → chyba s next free slot (${toolText(kolize).slice(0, 160)})`);
    const dov = await mcpPost(keyB, 'tools/call', { name: 'create_event', arguments: { title: 'Dovolená', day: za3, end_day: (() => { const d = new Date(); d.setDate(d.getDate() + 5); return d.toISOString().slice(0, 10); })(), calendar: 'Nepřítomnosti' } });
    expect(/Event created: .* → .* \(all day\) — Dovolená \(id: \w+, mine, calendar: Nepřítomnosti, away: b@x\.cz\)/.test(toolText(dov)), `dovolená s rozsahem a away (${toolText(dov).slice(0, 140)})`);
    const wa = await mcpPost(keyRW, 'tools/call', { name: 'who_is_away', arguments: {} });
    const waStdio = await stdioRpc('tools/call', { name: 'who_is_away', arguments: {} });
    expect(/— b@x\.cz: Dovolená \(Nepřítomnosti, event id: \w+\)/.test(toolText(wa)) && (waStdio.result.content || []).map((c) => c.text).join('\n') === toolText(wa), 'who_is_away je BYTE-SHODNÝ se stdio serverem');
    const leSdilene = await mcpPost(keyRW, 'tools/call', { name: 'list_events', arguments: { calendar: 'Zasedačka' } });
    expect(/Pohovor .*by b@x\.cz, calendar: Zasedačka/.test(toolText(leSdilene)) && !/Zubař/.test(toolText(leSdilene)), 'list_events s calendar= jen daný kalendář, cizí sdílená = „by"');
    const pohovorId = (toolText(leSdilene).match(/Pohovor \(id: (\w+)/) || [])[1];
    const upA = await mcpPost(keyRW, 'tools/call', { name: 'update_event', arguments: { event_id: pohovorId, end_time: '11:30' } });
    expect(/Event updated: .*10:00–11:30 — Pohovor/.test(toolText(upA)), `admin upraví cizí rezervaci v místnosti (${toolText(upA).slice(0, 100)})`);
    const zubarId = (toolText(le).match(/Zubař \(id: (\w+)/) || [])[1];
    // delete tools name what they delete: a title that does not belong to the id deletes nothing
    const leaveBad = await mcpPost(keyB, 'tools/call', { name: 'delete_event', arguments: { event_id: zubarId, title: 'Pohovor' } });
    expect(leaveBad.json.result && leaveBad.json.result.isError && /Zubař.{1,12}Pohovor/.test(toolText(leaveBad)),
      `delete_event (invited) with another event's title → refused, the real title named (${toolText(leaveBad).slice(0, 90)})`);
    const leStill = await mcpPost(keyB, 'tools/call', { name: 'list_events', arguments: {} });
    expect(/Zubař \(id: \w+, invited by a@x\.cz/.test(toolText(leStill)), 'delete_event with a wrong title: B is still invited');
    const leaveB = await mcpPost(keyB, 'tools/call', { name: 'delete_event', arguments: { event_id: zubarId, title: 'Zubař' } });
    expect(/You left the event/.test(toolText(leaveB)), 'delete_event pozvaným = odchod z události');
    const dcB = await mcpPost(keyB, 'tools/call', { name: 'delete_calendar', arguments: { calendar: 'Vedení' } });
    expect(dcB.json.result && dcB.json.result.isError, 'člen delete_calendar → chyba');
    const dcA = await mcpPost(keyRW, 'tools/call', { name: 'delete_calendar', arguments: { calendar: 'Vedení' } });
    expect(/Calendar "Vedení" deleted together with 0 event\(s\)/.test(toolText(dcA)), `delete_calendar podle názvu (${toolText(dcA).slice(0, 80)})`);
    const delNoTitle = await mcpPost(keyB, 'tools/call', { name: 'delete_event', arguments: { event_id: pohovorId } });
    expect(delNoTitle.json.error && delNoTitle.json.error.code === -32602 && /title/.test(delNoTitle.json.error.message || ''),
      `delete_event without title → -32602 (${String(JSON.stringify((delNoTitle.json || {}).error)).slice(0, 80)})`);
    const delBad = await mcpPost(keyB, 'tools/call', { name: 'delete_event', arguments: { event_id: pohovorId, title: 'Porada' } });
    const leAfterBad = await mcpPost(keyB, 'tools/call', { name: 'list_events', arguments: { calendar: 'Zasedačka' } });
    expect(delBad.json.result && delBad.json.result.isError && /Nothing was deleted|Nic se nesmazalo/.test(toolText(delBad)) && /Pohovor \(id: /.test(toolText(leAfterBad)),
      `delete_event with a wrong title → refused and the event stays (${toolText(delBad).slice(0, 90)})`);
    // case and stray whitespace are not a difference; the stdio server answers with the same text
    const delBadStdio = await stdioRpc('tools/call', { name: 'delete_event', arguments: { event_id: pohovorId, title: 'Porada' } });
    expect(((delBadStdio.result || {}).content || []).map((c) => c.text).join('\n') === toolText(delBad) && (delBadStdio.result || {}).isError === true,
      'delete_event with a wrong title: the stdio server refuses with the same text');
    const delB = await mcpPost(keyB, 'tools/call', { name: 'delete_event', arguments: { event_id: pohovorId, title: '  pohovor ' } });
    expect(/Event deleted\./.test(toolText(delB)), 'delete_event vlastní = smazáno (název bez ohledu na velikost písmen a mezery)');
    const neznamePole = await mcpPost(keyRW, 'tools/call', { name: 'create_event', arguments: { title: 'X', day: zitra, start: '10:00' } });
    expect(neznamePole.json.error && neznamePole.json.error.code === -32602, 'neznámý argument create_event → -32602');

    console.log('== autorizace nástrojů ==');
    const ro = await mcpPost(keyRO, 'tools/call', { name: 'add_nodes', arguments: { map_id: mapId, items: [{ title: 'X' }] } });
    expect(ro.json.result && ro.json.result.isError, 'read klíč na mutaci → isError (scope vynucen v1 API)');
    const cizi = await mcpPost(keyB, 'tools/call', { name: 'get_map', arguments: { map_id: mapId } });
    expect(cizi.json.result && cizi.json.result.isError, 'cizí klíč nevidí cizí mapu (404 z v1)');
    const unkTool = await mcpPost(keyRW, 'tools/call', { name: 'neexistuje', arguments: {} });
    expect(unkTool.json.error && unkTool.json.error.code === -32602, 'neznámý nástroj → -32602');
    const missing = await mcpPost(keyRW, 'tools/call', { name: 'get_map', arguments: {} });
    expect(missing.json.error && missing.json.error.code === -32602, 'chybějící povinný argument → -32602');

    console.log('== dlouhý popis úkolu: strom ho zkrátí a řekne jak dál, node_id vrátí celý (zkouška s ChatGPT/Dot 23. 12. 2026) ==');
    // Na konci sady schválně: druhá mapa uživatele A by dřívějším kontrolám změnila počty.
    const KONEC = 'KONEC-POPISU-kauce-90000';
    const dlouhy = `Zavolat panu Dvořákovi. ${'x'.repeat(150)}\nDruhý řádek: smlouva na 5 let. ${KONEC}`;
    const dm = await mcpPost(keyRW, 'tools/call', { name: 'create_map', arguments: { title: 'Dlouhé popisy', outline: [
      { title: 'Dlouhý úkol', description: dlouhy, children: [{ title: 'Dítě dlouhého', description: 'krátký popis dítěte' }] },
      { title: 'Soused dlouhého' }] } });
    const dmId = (toolText(dm).match(/id: ([a-z0-9]+)/) || [])[1];
    const strom = await mcpPost(keyRW, 'tools/call', { name: 'get_map', arguments: { map_id: dmId } });
    const stromText = toolText(strom);
    const chybi = dlouhy.length - 160;
    expect(stromText.includes(`… (+${chybi} more characters — get_map with node_id reads it all)`) && !stromText.includes(KONEC),
      `strom: dlouhý popis je zkrácený a říká, kolik chybí a jak to přečíst (+${chybi})`);
    expect(stromText.includes('↳ krátký popis dítěte\n') || /↳ krátký popis dítěte$/m.test(stromText), 'strom: krátký popis zůstává beze změny (žádná přípona)');
    const dlouhyId = findId(stromText, 'Dlouhý úkol');
    const jeden = await mcpPost(keyRW, 'tools/call', { name: 'get_map', arguments: { map_id: dmId, node_id: dlouhyId } });
    const jedenText = toolText(jeden);
    expect(jedenText.includes(KONEC) && jedenText.includes('Druhý řádek: smlouva na 5 let.') && !/more characters/.test(jedenText),
      'node_id: celý popis včetně druhého řádku, bez přípony o zkrácení');
    expect(/Dítě dlouhého/.test(jedenText) && !/Soused dlouhého/.test(jedenText) && /user DATA/.test(jedenText) && /Map "Dlouhé popisy"/.test(jedenText),
      'node_id: jen ten uzel s podstromem, soused chybí; hlavička mapy i DATA_FENCE zůstávají');
    const jedenStdio = await stdioRpc('tools/call', { name: 'get_map', arguments: { map_id: dmId, node_id: dlouhyId } });
    expect((jedenStdio.result.content || []).map((c) => c.text).join('\n') === jedenText, 'node_id: výstup BYTE-SHODNÝ se stdio serverem');
    const stromStdio = await stdioRpc('tools/call', { name: 'get_map', arguments: { map_id: dmId } });
    expect((stromStdio.result.content || []).map((c) => c.text).join('\n') === stromText, 'zkrácený strom: výstup BYTE-SHODNÝ se stdio serverem');
    const neniTam = await mcpPost(keyRW, 'tools/call', { name: 'get_map', arguments: { map_id: dmId, node_id: 'node-neexistuje' } });
    expect(neniTam.json.result && neniTam.json.result.isError && /is not in this map/.test(toolText(neniTam)), 'node_id mimo mapu → srozumitelná chyba');
    const ciziUzel = await mcpPost(keyB, 'tools/call', { name: 'get_map', arguments: { map_id: dmId, node_id: dlouhyId } });
    expect(ciziUzel.json.result && ciziUzel.json.result.isError && !toolText(ciziUzel).includes(KONEC), 'node_id: cizí klíč se k popisu nedostane');

    console.log('== a long project is folded to fit one answer (23 Dec 2026) ==');
    // a key of its own: the suite's main key has used up a good part of its 30 writes a minute by now
    const keyLong = (await api('POST', '/api/kb/api-keys', { token: A, body: { label: 'http-long', scope: 'read_write' } })).json.token;
    const callT = async (name, args) => toolText(await mcpPost(keyLong, 'tools/call', { name, arguments: args }));
    const stdioT = async (name, args) => (((await stdioRpc('tools/call', { name, arguments: args })).result || {}).content || []).map((c) => c.text).join('\n');
    const ROOM = 40000 + 1500; // the tree itself is held under 40 000 characters; the header and the note come on top
    const newMapId = (t) => (t.match(/id: ([a-z0-9]+)/) || [])[1];
    const popis = 'Zavolat dodavateli, ověřit termín dodání a cenu, zapsat výsledek do tabulky a poslat shrnutí vedoucímu stavby.';
    const stages = (from, to) => {
      const out = [];
      for (let g = from; g <= to; g++) {
        const children = [];
        for (let i = 1; i <= 20; i++) children.push({ title: `Úkol ${g}.${i} objednat materiál`, description: popis, deadline: '2027-01-15' });
        out.push({ title: `Etapa ${g} dodávky`, children });
      }
      return out;
    };
    // at most 200 tasks per call: 9 stages at the start (with "Příprava" 190 tasks), then 7 + 7 + 7
    const bigId = newMapId(await callT('create_map', { title: 'Velká zakázka', outline: [{ title: 'Příprava' }].concat(stages(1, 9)) }));
    const grown = [];
    for (const [from, to] of [[10, 16], [17, 23], [24, 30]]) grown.push(await callT('add_nodes', { map_id: bigId, items: stages(from, to) }));
    expect(!!bigId && grown.every((t) => /^Added 147 node\(s\)/.test(t)), `the project of 30 stages and 600 tasks is built (${grown.map((t) => t.slice(0, 22)).join(' | ')})`);
    const big = await callT('get_map', { map_id: bigId });
    const tasksSaid = Number((big.match(/\[Long project: (\d+) tasks, folded to the top 2 level\(s\) to fit one answer\./) || [])[1]);
    expect(big.length <= ROOM && tasksSaid === 631,
      `600 tasks in 30 stages: the answer has ${big.length} characters (unfolded it had 126 000) and says it is folded (${tasksSaid} tasks)`);
    expect((big.match(/^ {6}… 20 more inside \(0 done\), not shown$/gm) || []).length === 30,
      'each of the 30 stages carries one line with the number of tasks folded inside');
    expect(/\] Etapa 30 dodávky \(id: /.test(big) && !/Úkol 7\.3 /.test(big) && /user DATA/.test(big) && /Map "Velká zakázka"/.test(big),
      'every stage stays with its id, the tasks inside are not listed, the header and the data note stay');
    expect(/call get_map with the node_id of the task above it to open that branch, or search to find a task by words/.test(big),
      'the note says how to open a folded branch');
    expect((await stdioT('get_map', { map_id: bigId })) === big, 'the folded project is BYTE-IDENTICAL with the stdio server');
    const e7 = findId(big, 'Etapa 7 dodávky');
    const branch = await callT('get_map', { map_id: bigId, node_id: e7 });
    expect((branch.match(/\] Úkol 7\.\d+ objednat materiál \(id: /g) || []).length === 20 && branch.includes(popis) && !/\[Long /.test(branch) && !/more inside/.test(branch),
      'node_id of a folded stage opens it: all 20 tasks with their descriptions, nothing folded');
    const t73 = findId(branch, 'Úkol 7\\.3 objednat materiál');
    await callT('update_node', { map_id: bigId, node_id: t73, status: 'done' });
    const big2 = await callT('get_map', { map_id: bigId });
    expect(new RegExp(`\\] Etapa 7 dodávky \\(id: ${e7}[^\\n]*\\n {6}… 20 more inside \\(1 done\\), not shown`).test(big2) && (big2.match(/\(0 done\), not shown/g) || []).length === 29,
      'a folded stage says how many of its tasks are done: 1 of 20 here, 0 in the other 29');
    const added = await callT('add_nodes', { map_id: bigId, parent_id: e7, items: [{ title: 'Doplněk A' }, { title: 'Doplněk B' }] });
    const addedIds = ((added.match(/^Added 2 node\(s\) \(ids: ([^)]+)\)\.\n/) || [])[1] || '').split(', ').filter(Boolean);
    const branch2 = await callT('get_map', { map_id: bigId, node_id: e7 });
    expect(addedIds.length === 2 && added.length <= ROOM && !/Doplněk A/.test(added) && addedIds.every((id) => branch2.includes(`(id: ${id}`)) && /Doplněk B/.test(branch2),
      `adding into a folded project: the answer names the new ids (${addedIds.join(', ')}) and the opened stage shows them`);
    await stdioT('get_map', { map_id: bigId }); // the stdio server reads the current version first (HTTP changed the project meanwhile)
    const addedStdio = await stdioT('add_nodes', { map_id: bigId, parent_id: e7, items: [{ title: 'Doplněk C' }] });
    expect(/^Added 1 node\(s\) \(ids: [^)]+\)\.\n/.test(addedStdio) && /\[Long project: \d+ tasks, folded/.test(addedStdio) && addedStdio.length <= ROOM,
      'the stdio server answers an addition into a folded project the same way');
    const small = await callT('add_nodes', { map_id: mapId, items: [{ title: 'Krok 4' }] });
    expect(/^Added 1 node\(s\)\.\n\n/.test(small) && /Krok 4/.test(small) && !/\[Long /.test(small) && !/more inside/.test(small),
      'a project that fits is answered as before: no note, no ids, nothing folded');

    // one task with 500 direct subtasks: the project view folds it, the opened task has no level left to fold
    const flatMade = await callT('create_map', { title: 'Sklad', outline: [{ title: 'Inventura' }] });
    const flatId = newMapId(flatMade);
    const inv = findId(flatMade, 'Inventura');
    const flatGrown = [];
    for (let p = 0; p < 4; p++) {
      const items = [];
      for (let i = 1; i <= 125; i++) { const n = p * 125 + i; items.push({ title: `Položka ${n} kod${n}x ve skladu číslo dvě, přepočítat a zapsat stav` }); }
      flatGrown.push(await callT('add_nodes', { map_id: flatId, parent_id: inv, items }));
    }
    expect(!!inv && flatGrown.every((t) => /^Added 125 node\(s\)/.test(t)), `the task with 500 direct subtasks is built (${flatGrown.map((t) => t.slice(0, 22)).join(' | ')})`);
    const flat = await callT('get_map', { map_id: flatId });
    expect(/… 500 more inside \(0 done\), not shown/.test(flat) && flat.length < 2000 && !/Položka 1 /.test(flat),
      `one task with 500 direct subtasks: the project view folds it into one line (${flat.length} characters)`);
    const flatBranch = await callT('get_map', { map_id: flatId, node_id: inv });
    const cut = flatBranch.match(/\[Long branch: 501 tasks\. Only the first (\d+) of 501 lines fit one answer; the rest is not shown\. Use search to find a task by words\.\]/) || [];
    // the order of the subtasks is the server's business: find out which ones did not fit
    const hidden = [];
    for (let n = 1; n <= 500; n++) if (!flatBranch.includes(`Položka ${n} kod${n}x`)) hidden.push(n);
    expect(Number(cut[1]) > 300 && Number(cut[1]) < 501 && flatBranch.length <= ROOM && hidden.length === 501 - Number(cut[1]),
      `opening that task: the list is cut and says so (${cut[1]} of 501 lines, ${flatBranch.length} characters, ${hidden.length} subtasks did not fit)`);
    expect(flatBranch.split('\n').filter((l) => /\] Položka \d+ /.test(l)).length === Number(cut[1]) - 1,
      'the cut keeps whole lines: exactly as many subtasks as the note says');
    const h = hidden[hidden.length - 1];
    expect(!!h && new RegExp(`Položka ${h} kod${h}x`).test(await callT('search', { query: `kod${h}x` })), `search still finds a task from the part that did not fit (Položka ${h})`);
    expect((await stdioT('get_map', { map_id: flatId, node_id: inv })) === flatBranch, 'the cut list is BYTE-IDENTICAL with the stdio server');

    // a branch opened with node_id gives full descriptions; when they do not fit, they are cut first
    const longMade = await callT('create_map', { title: 'Smlouvy', outline: [{ title: 'Nájmy' }] });
    const longId = newMapId(longMade);
    const najmy = findId(longMade, 'Nájmy');
    const END5 = 'KONEC-SMLOUVY';
    const text5k = 'Nájemce se zavazuje platit nájemné vždy do pátého dne v měsíci. '.repeat(90).slice(0, 5000 - END5.length) + END5;
    const contracts = [];
    for (let i = 1; i <= 12; i++) contracts.push({ title: `Smlouva ${i}`, description: text5k });
    const longGrown = await callT('add_nodes', { map_id: longId, parent_id: najmy, items: contracts });
    expect(!!najmy && /^Added 12 node\(s\)/.test(longGrown), `the branch of 12 tasks with 5 000-character descriptions is built (${longGrown.slice(0, 22)})`);
    const longBranch = await callT('get_map', { map_id: longId, node_id: najmy });
    expect(/\[Long branch: 13 tasks\. Descriptions are cut at 160 characters to fit one answer — get_map with one task's node_id reads its full text\.\]/.test(longBranch)
      && (longBranch.match(/\] Smlouva \d+ \(id: /g) || []).length === 12 && !longBranch.includes(END5)
      && (longBranch.match(/more characters — get_map with node_id reads it all/g) || []).length === 12 && longBranch.length <= ROOM,
    `a branch whose full descriptions do not fit (12 × 5 000 characters): all 12 tasks stay, descriptions are cut and the note says so (${longBranch.length} characters)`);
    const one = await callT('get_map', { map_id: longId, node_id: findId(longBranch, 'Smlouva 3') });
    expect(one.includes(END5) && !/\[Long /.test(one), 'one task opened by its node_id still gives its whole 5 000 characters');
    expect((await stdioT('get_map', { map_id: longId, node_id: najmy })) === longBranch, 'the branch with cut descriptions is BYTE-IDENTICAL with the stdio server');
    // the task that was asked for keeps its own description whole, only the tasks under it are cut: cut too, it said
    // "get_map with node_id reads it all" about the call that had just been made (review of 25 Dec 2026)
    const ENDR = 'KONEC-NAJMU';
    const rootText = 'Přehled všech nájemních smluv a jejich podmínek. '.repeat(70).slice(0, 3000 - ENDR.length) + ENDR;
    await callT('update_node', { map_id: longId, node_id: najmy, description: rootText });
    const rootBranch = await callT('get_map', { map_id: longId, node_id: najmy });
    expect(rootBranch.includes(ENDR) && !rootBranch.includes(END5) && (rootBranch.match(/more characters — get_map with node_id reads it all/g) || []).length === 12 && rootBranch.length <= ROOM,
      `the task asked for comes with its whole description, the 12 under it are cut (${rootBranch.length} characters)`);
    expect((await stdioT('get_map', { map_id: longId, node_id: najmy })) === rootBranch, 'and that answer is BYTE-IDENTICAL with the stdio server');

    // a project that is one chain of 30 steps: below the twentieth level a line says its level instead of moving
    // further right (the outline is written into one list of lines — a chain of 998 steps took down an instance)
    // (one call takes an outline about 16 levels deep, so the chain is built in three)
    const chainOf = (from, to) => { let c = null; for (let i = to; i >= from; i--) c = c ? { title: `Krok ${i} řetězu`, children: [c] } : { title: `Krok ${i} řetězu` }; return c; };
    const chainMade = await callT('create_map', { title: 'Řetěz', outline: [chainOf(1, 10)] });
    const chainId = newMapId(chainMade);
    const chainMid = await callT('add_nodes', { map_id: chainId, parent_id: findId(chainMade, 'Krok 10 řetězu'), items: [chainOf(11, 20)] });
    const chainEnd = await callT('add_nodes', { map_id: chainId, parent_id: findId(chainMid, 'Krok 20 řetězu'), items: [chainOf(21, 30)] });
    expect(/^Added 10 node\(s\)/.test(chainMid) && /^Added 10 node\(s\)/.test(chainEnd), `the chain of 30 steps is built (${chainMid.slice(0, 20)} | ${chainEnd.slice(0, 20)})`);
    const chainText = await callT('get_map', { map_id: chainId });
    const chainRow = (i) => chainText.split('\n').find((l) => l.includes(`] Krok ${i} řetězu (`)) || '';
    const indentOf = (l) => /^ */.exec(l)[0].length;
    expect(indentOf(chainRow(19)) === 38 && indentOf(chainRow(20)) === 40 && !/level/.test(chainRow(20))
      && indentOf(chainRow(21)) === 40 && /, level 21\)$/.test(chainRow(21)) && indentOf(chainRow(30)) === 40 && /, level 30\)$/.test(chainRow(30)),
    `a chain of 30 steps: the indent stops at the twentieth level and deeper lines say their level (${chainRow(21).trim().slice(0, 60)})`);
    expect((await stdioT('get_map', { map_id: chainId })) === chainText && chainEnd.includes(chainRow(30)), 'the deep chain is BYTE-IDENTICAL with the stdio server');
  } catch (e) {
    fail++; console.log('  ❌ výjimka:', e.message.slice(0, 200));
  } finally {
    if (mcp) mcp.kill();
    execSync(`docker rm -f ${NAME} 2>/dev/null; true`);
    console.log(`\nVÝSLEDEK: ${pass} OK, ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
  }
})();
