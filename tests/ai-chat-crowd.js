// Many people write to the assistant in the same second, at a server like the hosted ones: half a gigabyte of memory, one
// processor (24 Dec 2026). A message in progress keeps a JS runtime with the whole assistant in it, and each of them read the
// project — 25 messages at once in a project of a thousand steps brought the whole instance down, for everybody.
// Now start.sh tells the server how much memory the container has, and messages wait for their turn (pb_hooks/chat-queue.js):
//   A  everybody gets an answer, the instance lives and somebody else can work meanwhile,
//   A2 the same with voice messages and dictation (the field of Everyday): a recording takes the room of several messages,
//   B  when more people come than fit, the rest reads why at once — and nothing of theirs is stored or counted.
// The logic of the line itself is in chat-queue-unit.js.
// Spuštění: KB_TEST_IMAGE=<image> node product/tests/ai-chat-crowd.js
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const H = require('./_harness');
const { expect } = H;

let think = 0, asked = [], tools = [], transcribed = 0;
const mockHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url === '/v1/audio/transcriptions') { transcribed++; setTimeout(() => res.end(JSON.stringify({ text: 'zavolat panu Novákovi' })), think); return; }
  if (!req.url.startsWith('/v1/chat/completions')) { res.statusCode = 404; res.end('{}'); return; }
  const said = JSON.parse(body).messages.filter((m) => m.role === 'user').pop().content;
  asked.push((/zpráva (\d+)/.exec(said) || [])[1]);
  const call = tools.shift();
  const message = call ? { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: call[0], arguments: JSON.stringify(call[1]) } }] } : { role: 'assistant', content: 'OK.' };
  setTimeout(() => res.end(JSON.stringify({ choices: [{ index: 0, message, finish_reason: call ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 900, completion_tokens: 6 } })), think);
};
const voice = (kB) => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(kB * 1024, 7)]).toString('base64');
const step = (id, title, x, description) => ({ id, type: id === 'root' ? 'apexNode' : 'goalNode', position: { x, y: 0 }, data: { title, status: 'todo', ...(id === 'root' ? { apexText: title } : {}), ...(description ? { description } : {}) } });
const project = (title, steps) => ({ title, nodes: [step('root', title, 0)].concat(steps.map((s) => s[0])), edges: steps.map((s, i) => ({ id: `e${i}`, source: s[1], target: s[0].id })) });
// 85 customers with ten jobs each: a big project, not an extreme one
const customers = Array.from({ length: 85 }, (_, c) => [[step(`z${c}`, `Zákazník číslo ${c}`, c), 'root']].concat(
  Array.from({ length: 10 }, (_, s) => [step(`z${c}s${s}`, `Práce ${s} u zákazníka`, s, 'Popis úkolu, dvě až tři věty o tom, co se má udělat a na co si dát pozor.'), `z${c}`]))).flat();

const server = (inst) => ({
  environment: () => (/(?:^|\n)GOMEMLIMIT=(.*)/.exec(execSync(`docker exec ${inst.name} cat /proc/1/environ`).toString().replace(/\0/g, '\n')) || [])[1] || '',
  state: () => execSync(`docker inspect -f '{{.State.Status}} {{.State.ExitCode}}' ${inst.name}`).toString().trim(),
});
const start = async (slug, mock, env) => {
  const inst = await H.startInstance({ slug, addHostGateway: true, extraArgs: '--memory=512m --memory-swap=512m --cpus=1',
    env: { KB_UVODNI_MAPA: 0, KB_AI_MAX_PER_HOUR: 600, KB_CHAT_PROVIDER: 'openai', KB_CHAT_URL: mock.base + '/v1', KB_CHAT_MODEL: 'mock',
      KB_TRANSCRIBE_PROVIDER: 'openai', KB_TRANSCRIBE_URL: mock.base + '/v1/audio/transcriptions', KB_TRANSCRIBE_MODEL: 'mock', ...env } });
  await inst.register('boss@example.com', { name: 'Boss' });
  const token = await inst.login('boss@example.com');
  await inst.register('petr@example.com', { name: 'Petr' });
  const petr = await inst.login('petr@example.com');
  const as = (t) => (method, path, body) => inst.api(method, path, { token: t, body }).catch((e) => ({ status: 0, json: { error: String(e.message) } }));
  return { inst, boss: as(token), petr: as(petr), su: await inst.superuser() };
};
const rows = async (S, collection) => (await S.inst.api('GET', `/api/collections/${collection}/records?perPage=1`, { token: S.su })).json.totalItems;

H.beh(async () => {
  const mock = await H.httpMock(mockHandler);

  console.log('== A: 25 messages in one second in a big project ==');
  const A = await start('chat-crowd-a', mock, {});
  expect(A.inst && Number(server(A.inst).environment()) === Math.floor(512 * 1048576 / 100) * 70, `the server knows how much memory it has (${server(A.inst).environment()} B of ${512 * 1048576})`);
  const big = (await A.boss('POST', '/api/collections/goalmaps/records', project('Zakázky', customers))).json;
  const small = (await A.petr('POST', '/api/collections/goalmaps/records', project('Malý', [[step('p', 'Úkol', 1), 'root']]))).json;
  expect(!!big.id && !!small.id, `a project of ${customers.length + 1} steps and somebody else's small one`);
  // helpers.js mapRows: the steps lie in the same rows, so a list of projects may not touch the table at all
  const columns = JSON.parse(/const MAP_ROW = (\[[^\]]*\])/.exec(fs.readFileSync(path.join(__dirname, '../server/pb_hooks/helpers.js'), 'utf8'))[1]).join(',');
  const plan = (where) => execSync(`docker exec ${A.inst.name} sqlite3 -readonly /app/pb_data/data.db "EXPLAIN QUERY PLAN SELECT ${columns} FROM goalmaps WHERE ${where} ORDER BY updated DESC LIMIT 200"`).toString();
  const plans = ["(owner = 'x' OR team_access != '' OR id IN (SELECT map FROM map_shares WHERE email = 'e')) AND archived = FALSE AND kind != 'org'", "title = 'x' AND id != 'y' AND kind != 'org'"].map(plan);
  expect(plans.every((p) => /goalmaps USING COVERING INDEX idx_goalmaps_light_rows/.test(p)), `the list of projects is read from the index (${plans[0].split('\n')[1]})`);
  think = 2500;
  let over = false; const waits = [];
  const petrWorks = (async () => { while (!over) { const t = Date.now(); const r = await A.petr('GET', `/api/collections/goalmaps/records/${small.id}`); waits.push(r.status === 200 ? Date.now() - t : Infinity); await H.sleep(50); } })();
  const t0 = Date.now();
  const answers = await Promise.all(Array.from({ length: 25 }, (_, i) => A.boss('POST', '/api/kb/chat', { message: `zpráva ${i}`, context: { map_id: big.id, node_id: 'z50s0' } })));
  const took = Date.now() - t0; over = true; await petrWorks;
  const good = answers.filter((r) => r.status === 200 && r.json.chat.messages.some((m) => m.role === 'assistant' && /OK/.test(m.content))).length;
  expect(good === 25 && took < 20000, `everybody has an answer (${good} of 25 in ${took} ms, the model itself takes ${think} — and nobody waits for a model that thinks about somebody else's message)`);
  expect(server(A.inst).state() === 'running 0', `the instance lives (${server(A.inst).state()})`);
  expect(waits.length > 5 && Math.max(...waits) < 2500, `somebody else opened their project all the time, waiting ${Math.max(...waits)} ms at most (${waits.length} times)`);

  console.log('== A2: 25 recordings in one second, each as long as it may be ==');
  think = 1000;
  const recording = voice(2900);
  const counted = await rows(A, 'ai_chat_log');
  const t3 = Date.now();
  const heard = await Promise.all(Array.from({ length: 25 }, (_, i) => (i % 2 ? A.boss('POST', '/api/kb/dictate', { audio_base64: recording }) : A.petr('POST', '/api/kb/chat', { message: '', audio_base64: recording }))));
  const how = (list) => list.map((r) => r.status).join();
  expect(server(A.inst).state() === 'running 0' && heard.every((r) => r.status === 200 || r.status === 429), `the instance lives, everybody has an answer (${how(heard)} in ${Date.now() - t3} ms)`);
  const turnedAway = heard.filter((r) => r.status === 429);
  expect(heard.length - turnedAway.length >= 16 && turnedAway.every((r) => r.json.code === 'chat_full'), `sixteen got in, the rest reads why (${heard.length - turnedAway.length} and ${turnedAway.length})`);
  expect(transcribed === heard.length - turnedAway.length && await rows(A, 'ai_chat_log') - counted === transcribed, `what was turned away was neither transcribed nor counted (${transcribed})`);
  const dictated = heard.filter((r, i) => i % 2 && r.status === 200);
  expect(dictated.length > 3 && dictated.every((r) => r.json.text === 'zavolat panu Novákovi'), `dictation brings its text (${dictated.length} times)`);

  console.log('== B: a server where only four answers fit ==');
  const B = await start('chat-crowd-b', mock, { GOMEMLIMIT: '158MiB' });
  expect(server(B.inst).environment() === '158MiB', 'a limit set by hand is kept');
  const mine = (await B.boss('POST', '/api/collections/goalmaps/records', project('Zakázky', [[step('z1', 'Novák', 1), 'root'], [step('z2', 'Dvořák', 2), 'root']]))).json;
  think = 0; tools = [['update_node', { map_id: mine.id, node_id: 'z1', status: 'done' }]];
  const card = (await B.boss('POST', '/api/kb/chat', { message: 'označ Nováka jako hotové', context: { map_id: mine.id } })).json.chat;
  expect(card.pending.length === 1, 'a card waits for a yes');
  think = 2500; asked = [];
  const before = { chats: await rows(B, 'ai_chats'), log: await rows(B, 'ai_chat_log') };
  const t1 = Date.now(); const sent = [];
  for (let i = 0; i < 12; i++) { sent.push(B.boss('POST', '/api/kb/chat', { message: `zpráva ${i}`, context: { map_id: mine.id } }).then((r) => Object.assign(r, { ms: Date.now() - t1 }))); await H.sleep(60); }
  await H.sleep(150);
  const yes = await B.boss('POST', '/api/kb/chat/potvrdit', { chat_id: card.id, action_id: card.pending[0].id, ok: true });
  const had = transcribed; const spoken = await B.boss('POST', '/api/kb/dictate', { audio_base64: voice(60) });
  const t2 = Date.now(); const warm = await B.boss('POST', '/api/kb/chat/predehrat', { chat_id: card.id }); const warmMs = Date.now() - t2;
  const all = await Promise.all(sent);
  const status = all.map((r) => r.status).join();
  expect(status === '200,200,200,200,200,200,200,200,429,429,429,429', `four answered, four waited for them, the rest was told (${status})`);
  const told = all.filter((r) => r.status === 429);
  expect(told.length === 4 && told.every((r) => r.json.code === 'chat_full' && /hodně lidem/.test(r.json.error)) && Math.max(...told.map((r) => r.ms)) < 2000, `with a sentence, and at once (${Math.max(...told.map((r) => r.ms))} ms): ${told[0] && told[0].json.error}`);
  const later = all.slice(4, 8).map((r) => r.ms);
  expect(Math.min(...later) > 2 * think - 300 && Math.max(...all.slice(0, 4).map((r) => r.ms)) < 2 * think - 300, `those who waited were answered after the first four (${later.join(', ')} ms)`);
  // two of a group are being prepared at the same time and may overtake each other; the exact order is in chat-queue-unit.js
  const groups = [asked.slice(0, 4), asked.slice(4)].map((g) => g.slice().sort().join()).join(' | ');
  expect(groups === '0,1,2,3 | 4,5,6,7', `who wrote first was answered first (${asked.join()})`);
  const after = { chats: await rows(B, 'ai_chats'), log: await rows(B, 'ai_chat_log') };
  expect(after.chats - before.chats === 8 && after.log - before.log === 8, `a message turned away leaves no conversation and is not counted (${after.chats - before.chats} conversations, ${after.log - before.log} in the log)`);
  expect(yes.status === 429 && yes.json.code === 'chat_full', `a yes to a card is turned away the same way (${yes.status})`);
  expect(spoken.status === 429 && spoken.json.code === 'chat_full' && transcribed === had, `dictation waits at the same door (${spoken.status})`);
  expect(warm.status === 200 && warm.json.stav === 'plno' && warmMs < 1000, `warming the model up does not wait (${warm.json && warm.json.stav}, ${warmMs} ms)`);
  think = 0;
  const node = async () => (await B.boss('GET', `/api/collections/goalmaps/records/${mine.id}`)).json.nodes.find((n) => n.id === 'z1').data.status;
  expect(await node() === 'todo', 'nothing was carried out');
  const again = await B.boss('POST', '/api/kb/chat/potvrdit', { chat_id: card.id, action_id: card.pending[0].id, ok: true });
  expect(again.status === 200 && await node() === 'done', `the card stayed and a yes a moment later goes through (${again.status})`);
}, { nazev: 'AI-CHAT-CROWD' });
