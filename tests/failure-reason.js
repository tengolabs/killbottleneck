// One place turns a failed request into a sentence for the screen (analysis 5, x1-1 / x1-3):
// frontend/src/lib/serverReason.js `failureReason`, wired into EVERY request in api/pb.js.
// Unit, no Docker. Guards:
//   1) a sentence written by OUR server passes unchanged (route `error`, hook `message`)
//   2) PocketBase's own English never reaches the screen — the status decides the sentence
//   3) no answer (status 0) is told apart from a refusal and from a server failure
//   4) both catalogues carry every sentence (cs is Czech, en is English)
//   5) the wiring: `pb.send` is wrapped, `kbSend` keeps no second copy
//   6) step → buffer: the idea is taken back only when the map certainly kept the step
//   7) account preference: only the LAST save sent may put the screen back
//   8) notification → address: the step id is encoded
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
const ok = (c, m) => (c ? (pass++, console.log('  ✅ ' + m)) : (fail++, console.log('  ❌ ' + m)));

const SRC = path.join(__dirname, '../frontend/src');
const src = fs.readFileSync(path.join(SRC, 'lib/serverReason.js'), 'utf8');
// the file has no imports — strip `export` and take the three functions out
const lib = new Function(src.replace(/^export /gm, '') + '\nreturn { serverReason, failureKind, failureReason };')();

const catalogue = (lang, ns = 'common') => JSON.parse(fs.readFileSync(path.join(SRC, `i18n/${lang}/${ns}.json`), 'utf8'));
const translator = (lang) => (key) => {
  const [ns, rest] = key.includes(':') ? key.split(':') : ['common', key];
  const v = rest.split('.').reduce((o, k) => (o == null ? o : o[k]), catalogue(lang, ns));
  return typeof v === 'string' ? v : rest; // like i18next: a missing key comes back as the key
};
const cs = translator('cs');
const en = translator('en');
const pbErr = (status, message, extra) => ({ status, response: Object.assign(message ? { message, status, data: {} } : {}, extra || {}) });

console.log('== 1) our server\'s own sentence passes unchanged ==');
{
  const veta = 'Stav uzlu smí měnit jen ten, kdo na něm má svou práci.';
  ok(lib.failureReason({ status: 403, response: { error: veta } }, cs) === veta, 'route answer `error` (403) is kept word for word');
  ok(lib.failureReason({ status: 400, response: { message: 'Úkol musí patřit ke kroku projektu.', data: {} } }, cs) === 'Úkol musí patřit ke kroku projektu.', 'hook answer `message` (400) is kept');
  ok(lib.failureReason({ status: 402, response: { error: 'Předplatné skončilo.', code: 'subscription_ended' } }, cs) === 'Předplatné skončilo.', 'the subscription lock (402) keeps the server\'s reason');
  ok(lib.failureReason({ status: 500, response: { error: 'Vlastní věta serveru' } }, en) === 'Vlastní věta serveru', 'even a 500 with our sentence keeps it (not translated over)');
}

console.log('== 2) PocketBase English never reaches the screen ==');
const PB = [
  [400, 'Failed to create record.', '400'],
  [400, 'Something went wrong while processing your request.', '400'],
  [403, 'You are not allowed to perform this request.', '403'],
  [403, 'Only superusers can perform this action.', '403'],
  [404, 'The requested resource wasn\'t found.', '404'],
  [409, '', '409'],
  [409, 'Conflict.', '409'],
  [413, '', '413'],
  // the REAL answers of PocketBase 0.39 (wave 1 check: these two went to the screen in English)
  [413, 'Request entity too large.', '413'],
  [404, 'Not Found.', '404'],
  [400, 'Failed to load the submitted data due to invalid formatting.', '400'],
  [400, 'An error occurred while validating the submitted data.', '400'],
  [400, 'Invalid or expired token.', '400'],
  [400, 'Missing or invalid collection context.', '400'],
  [403, 'The authorized record is not allowed to perform this action.', '403'],
  [403, 'Forbidden', '403'],
  [429, 'Too Many Requests.', '429'],
  [502, 'Bad Gateway', '500'],
  [503, 'Service Unavailable.', '500'],
  [500, 'Something went wrong while processing your request.', '500'],
  [502, '', '500'],
  [503, '', '500'],
];
const csCat = catalogue('cs').failure;
const enCat = catalogue('en').failure;
for (const [status, message, key] of PB) {
  const c = lib.failureReason(pbErr(status, message), cs);
  const e = lib.failureReason(pbErr(status, message), en);
  ok(c === csCat[key] && !!c, `${status} „${message || '(empty body)'}“ → cs: ${c}`);
  ok(e === enCat[key] && !!e && e !== message, `${status} → en: ${e}`);
  ok(c !== e, `${status}: the Czech and the English sentence differ`);
}
ok(lib.failureReason(pbErr(418, ''), cs) === catalogue('cs').misc.requestFailed, 'an unlisted 4xx falls back to the general „request failed“');
{
  const c = lib.failureReason(pbErr(401, 'The request requires valid record authorization token.'), cs);
  const e = lib.failureReason(pbErr(401, 'The request requires valid record authorization token.'), en);
  ok(c === catalogue('cs', 'errors').auth.sessionEnded && e === catalogue('en', 'errors').auth.sessionEnded && c !== e, `401 → the sentence the sign-in page already uses: ${c}`);
  ok(lib.failureReason(pbErr(404, ''), (k) => k.split(':')[1]) === 'The request failed. Please try again.', 'a catalogue that is not loaded yet (the key comes back) → the general sentence, never a raw key');
}

console.log('== 2b) an answer that is not ours in SHAPE or PLACE says nothing either ==');
{
  const at = (url, status, response) => ({ status, url, response });
  const hook = 'Úkol musí patřit ke kroku projektu.';
  ok(lib.failureReason(at('http://x/api/collections/tasks/records', 400, { message: hook, data: {} }), cs) === hook, 'a hook sentence on a collection route passes');
  ok(lib.failureReason(at('http://x/api/kb/node-status', 403, { message: hook }), cs) === hook, 'a `message` on one of our routes passes');
  ok(lib.failureReason(at('http://x/api/files/abc/def/big.pdf', 404, { message: 'Soubor nenalezen jinde.' }), cs) === csCat['404'], 'a `message` from a route that is neither a collection nor ours → the sentence for the status');
  ok(lib.failureReason(at('http://x/api/batch', 400, { message: 'Whatever the batch said in plain words.' }), cs) === csCat['400'], 'the same for /api/batch');
  ok(lib.failureReason(at('http://x/api/files/a/b/c', 403, { error: 'Vlastní věta naší routy.' }), cs) === 'Vlastní věta naší routy.', '`error` is only ever written by our routes → passes wherever it came from');
  ok(lib.failureReason(at('http://x/api/kb/x', 502, '<html><body>502 Bad Gateway</body></html>'), cs) === csCat['500'], 'a proxy\'s HTML page (not an object) → the sentence for the status');
  ok(lib.failureReason(at('http://x/api/kb/x', 500, { error: 'Something went wrong while processing your request.' }), cs) === csCat['500'], 'PocketBase\'s sentence forwarded in `error` is still not shown');
  ok(lib.failureReason(at('http://x/api/kb/x', 400, { error: { code: 1 } }), cs) === csCat['400'], '`error` that is not a string → the sentence for the status');
  // our own English sentences that START like PocketBase's must not be swallowed
  for (const ours of ['Invalid API key.', 'Too many requests, try again in a moment.', 'Missing address (URL).', 'Invalid map data: nodes must be a list', 'You are not allowed to use the automation "X" — only selected people may run it.', 'The last administrator cannot be demoted.']) {
    ok(lib.failureReason(at('http://x/api/kb/x', 400, { error: ours }), en) === ours, `our own English sentence passes: ${ours}`);
  }
}

console.log('== 3) no answer × refusal × server failure ==');
{
  const offline = { status: 0, response: {}, message: 'Something went wrong.' };
  ok(lib.failureKind(offline) === 'offline', 'status 0 = no answer');
  ok(lib.failureReason(offline, cs) === catalogue('cs').misc.serverUnreachable, `no answer → „${lib.failureReason(offline, cs)}“`);
  ok(lib.failureReason(offline, cs) !== lib.failureReason(pbErr(403, ''), cs), 'no answer reads differently from „no permission“');
  ok(lib.failureReason(pbErr(403, ''), cs) !== lib.failureReason(pbErr(404, ''), cs), '„no permission“ reads differently from „gone or out of reach“');
  ok(lib.failureReason(pbErr(500, ''), cs) !== lib.failureReason(offline, cs), 'a server failure reads differently from no answer');
  ok(lib.failureKind(pbErr(404, '')) === 'refused' && lib.failureKind(pbErr(403, '')) === 'refused' && lib.failureKind(pbErr(400, '')) === 'refused', '4xx = refused (trying again does not help)');
  ok(lib.failureKind(pbErr(500, '')) === 'server' && lib.failureKind(pbErr(429, '')) === 'server' && lib.failureKind(pbErr(408, '')) === 'server', '5xx / 429 / 408 = server (trying later helps)');
  ok(lib.failureKind({}) === 'offline' && lib.failureKind(null) === 'offline', 'an error without a status counts as no answer');
  ok(typeof lib.failureReason(null) === 'string' && lib.failureReason(null).length > 10, 'without a translator there is still an (English) sentence — never empty');
}

console.log('== 4) catalogues ==');
{
  const CZ = /[ěščřžýáíéůúňťď]/i;
  const keys = ['400', '403', '404', '409', '413', '429', '500'];
  ok(keys.every((k) => typeof csCat[k] === 'string' && CZ.test(csCat[k])), 'cs: all seven sentences exist and are Czech');
  ok(keys.every((k) => typeof enCat[k] === 'string' && !CZ.test(enCat[k])), 'en: all seven sentences exist and are English');
  const generic = /Something went wrong|Failed to|requested resource|not allowed to perform|entity too large|Too many requests/i;
  ok(keys.every((k) => !generic.test(enCat[k])), 'en sentences are ours, not copies of PocketBase\'s');
  // wave 1 wording (owner's review): polite "vy", no machine words, no colloquial "tahle / tohle"
  const all = keys.map((k) => csCat[k]).concat([catalogue('cs').misc.requestFailed, catalogue('cs').misc.serverUnreachable]);
  ok(all.every((x) => !/požadav|[Tt]ahle|[Tt]ohle|Server změnu/.test(x)), 'cs: no „požadavek“, „tahle“, „tohle“ in any failure sentence');
  ok(all.every((x) => /[.!?]$/.test(x) && x.length <= 70), `cs: every sentence ends with a full stop and stays short (longest ${Math.max(...all.map((x) => x.length))})`);
  ok(csCat['400'] !== csCat['403'] && !/oprávnění/.test(csCat['400']) && /oprávnění/.test(csCat['403']), '400 and 403 are two clear sentences (data × permission), not one that guesses');
}

console.log('== 5) wiring ==');
{
  const pbJs = fs.readFileSync(path.join(SRC, 'api/pb.js'), 'utf8');
  ok(/pb\.send = async/.test(pbJs) && /err\.message = failureReason\(err/.test(pbJs), 'api/pb.js wraps pb.send and puts the sentence into err.message');
  const kb = fs.readFileSync(path.join(SRC, 'api/kbSend.js'), 'utf8');
  ok(!/serverReason\(|i18next|requestFailed|serverUnreachable/.test(kb), 'api/kbSend.js keeps no second copy of the conversion');
  ok(/pb\.send\(/.test(kb), 'kbSend still goes through pb.send');
  // nobody reads PocketBase's raw `response.message` for the screen any more
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.jsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
  const raw = walk(SRC).filter((f) => !f.endsWith('lib/serverReason.js') && /response\??\.message/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(SRC, f));
  ok(raw.length === 0, `no file reads response.message directly (${raw.join(', ') || 'none'})`);
}

console.log('== 6) step → buffer: when may the idea just created be taken back ==');
{
  // lib/stashOutcome.js — its only import is failureKind, handed in here
  const soSrc = fs.readFileSync(path.join(SRC, 'lib/stashOutcome.js'), 'utf8');
  ok((soSrc.match(/^import /gm) || []).length === 1 && /^import \{ failureKind \} from '@\/lib\/serverReason';$/m.test(soSrc), 'stashOutcome.js imports failureKind and nothing else');
  const keeps = new Function('failureKind', soSrc.replace(/^import .*$/gm, '').replace(/^export /gm, '') + '\nreturn stashFailureKeepsStep;')(lib.failureKind);
  // the step certainly stayed in the map → the idea is a duplicate → take it back
  for (const st of [400, 403, 404, 409, 413]) ok(keeps(pbErr(st, '')) === true, `${st} (the server said no) → the idea is taken back`);
  ok(keeps(new Error('Úkol s termínem smí odstranit jen zadavatel.')) === true, 'a local error without `status` (thrown before anything is sent) → taken back');
  ok(keeps(new Error('mapNotFound')) === true, 'the project is gone (local marker) → taken back');
  // nobody knows whether the write arrived → the idea is the only sure copy of the text → keep it
  ok(keeps({ status: 0, response: {}, isAbort: false }) === false, 'no answer (status 0) → the idea STAYS');
  ok(keeps({ status: 0, response: {}, isAbort: true }) === false, 'a cut / timed-out request (status 0, isAbort) → the idea STAYS');
  for (const st of [500, 502, 503, 504, 408, 429]) ok(keeps(pbErr(st, '')) === false, `${st} (server failure / overload) → the idea STAYS`);
  // the hook really asks it, and says where the text is with sentences that already exist
  const hook = fs.readFileSync(path.join(SRC, 'hooks/useMapNodeActions.js'), 'utf8');
  const body = hook.slice(hook.indexOf('const stashNode = useCallback'), hook.indexOf('// přisdílení mapy'));
  ok(/if \(stashFailureKeepsStep\(e\)\) \{ await buffer\.remove\(created\.id\); throw e; \}/.test(body), 'stashNode deletes the idea only behind stashFailureKeepsStep');
  ok((body.match(/buffer\.remove\(/g) || []).length === 1, 'and nowhere else');
  ok(/t\('tasksPage\.stashedToBuffer'\)/.test(body) && /kept\.ideaKept = true/.test(body), 'a kept idea is told: the reason + „Stashed for later“');
  const tasksCs = catalogue('cs', 'tasks').tasksPage, tasksEn = catalogue('en', 'tasks').tasksPage;
  ok(['stashedToBuffer', 'saveToMapFailed', 'stashFailed'].every((k) => typeof tasksCs[k] === 'string' && typeof tasksEn[k] === 'string'), 'the three sentences exist in both catalogues');
}

console.log('== 7) account preference: which failed save may put the screen back ==');
{
  // lib/accountPref.js `trackSave` — taken out of the source (the file imports the data layer)
  const apSrc = fs.readFileSync(path.join(SRC, 'lib/accountPref.js'), 'utf8');
  const start = apSrc.indexOf('export function trackSave');
  let i = apSrc.indexOf('{', apSrc.indexOf(')', start)), depth = 0;
  for (; i < apSrc.length; i++) { if (apSrc[i] === '{') depth++; else if (apSrc[i] === '}') { depth--; if (depth === 0) { i++; break; } } }
  const trackSave = new Function(apSrc.slice(start, i).replace(/^export /, '') + '\nreturn trackSave;')();
  // a tiny model of the screen: every change remembers the value before it as its way back
  const model = (initial) => {
    const st = { screen: initial, queues: {} };
    st.change = (key, value) => {
      const prev = st.screen;
      st.screen = value;
      const settle = trackSave(st.queues, key, () => { st.screen = prev; });
      return (ok2) => { const back = settle(ok2); if (back) back(); return !!back; };
    };
    return st;
  };
  let m = model('A'); let r1 = m.change('k', 'B');
  ok(r1(false) === true && m.screen === 'A', 'one save, failed → put back (A)');
  m = model('A'); r1 = m.change('k', 'B');
  ok(r1(true) === false && m.screen === 'B', 'one save, accepted → stays (B)');
  // the race of the finding: the older save fails AFTER a newer one was sent
  m = model('A'); r1 = m.change('k', 'B'); let r2 = m.change('k', 'C');
  ok(r1(false) === false && m.screen === 'C', 'older fails while a newer one is on its way → NOTHING is put back (screen keeps C)');
  ok(r2(true) === false && m.screen === 'C', '…and the newer one is accepted → C stays');
  m = model('A'); r1 = m.change('k', 'B'); r2 = m.change('k', 'C');
  r1(false);
  ok(r2(false) === true && m.screen === 'A', 'both fail → back to the last value the server confirmed (A), not to the refused B');
  m = model('A'); r1 = m.change('k', 'B'); r2 = m.change('k', 'C');
  ok(r1(true) === false && r2(false) === true && m.screen === 'B', 'older accepted, newer fails → back to B (what the server has)');
  // answers out of order
  m = model('A'); r1 = m.change('k', 'B'); r2 = m.change('k', 'C');
  ok(r2(true) === false && r1(false) === false && m.screen === 'C', 'newer accepted first, the older fails later → nothing is put back (C)');
  m = model('A'); r1 = m.change('k', 'B'); r2 = m.change('k', 'C');
  ok(r2(false) === true && m.screen === 'B' && r1(false) === true && m.screen === 'A', 'newer fails first (back to B), then the older fails too → A');
  // three in a row, the middle one fails
  m = model('A'); r1 = m.change('k', 'B'); r2 = m.change('k', 'C'); const r3 = m.change('k', 'D');
  ok(r1(true) === false && r2(false) === false && m.screen === 'D' && r3(false) === true && m.screen === 'B', 'B accepted, C fails (nothing back), D fails → B');
  // two preferences do not share a queue
  m = model('A'); r1 = m.change('language', 'B'); r2 = m.change('skin', 'C');
  ok(r1(false) === true && m.screen === 'A', 'a later save of ANOTHER preference does not stop the revert');
  ok(Object.values(m.queues).every((q) => q.length <= 1) && (r2(true), m.queues.skin.length === 0 && m.queues.language.length === 0), 'settled saves leave the queues empty');
  // wiring: every save goes through the tracker, keyed by the preference
  ok(/const settle = trackSave\(queues, Object\.keys\(fields\)\[0\]\.split\('_'\)\[0\], revert\);/.test(apSrc), 'saveAccountPref tracks every save, keyed by the first word of the field');
  ok(/const back = settle\(false\);\s+try \{ if \(back\) await back\(\); \}/.test(apSrc) && !/await revert\b/.test(apSrc), 'and runs only the revert the tracker hands back (never its own blindly)');
  const users = ['components/LanguageToggle.jsx', 'components/shared/SkinDialog.jsx', 'lite/LiteApp.jsx', 'hooks/useMapLayout.js', 'components/asistent/AsistentPanel.jsx'];
  const direct = users.filter((f) => /User\.update\(/.test(fs.readFileSync(path.join(SRC, f), 'utf8')));
  const viaPref = users.filter((f) => /saveAccountPref\(/.test(fs.readFileSync(path.join(SRC, f), 'utf8')));
  ok(viaPref.length === users.length, `language, look and the alignment lock all save through saveAccountPref (${viaPref.length}/${users.length})`);
  ok(direct.length === 0, `no second, untracked save of the account next to it (${direct.join(', ') || 'none'})`);
  const keysOf = (fields) => Object.keys(fields)[0].split('_')[0];
  ok(keysOf({ language: 'en' }) === 'language' && keysOf({ skin_id: 'x', skin_rotace: false }) === 'skin' && keysOf({ skin_rotace: true }) === 'skin' && keysOf({ skin_custom: {} }) === 'skin' && keysOf({ align_lock: 'x' }) === 'align', 'language · skin_* · align_* → three separate queues');
}

console.log('== 8) notification → address: the step id is encoded ==');
{
  const nmSrc = fs.readFileSync(path.join(SRC, 'lib/notifyMeta.js'), 'utf8');
  const from = nmSrc.indexOf('const nodeQuery');
  const to = nmSrc.indexOf('\n};\n', nmSrc.indexOf('export const notifyTarget')) + 4;
  const notifyTarget = new Function(nmSrc.slice(from, to).replace(/^export /gm, '') + '\nreturn notifyTarget;')();
  const n = (o) => Object.assign({ map_id: 'm1', node_id: 'node-1719000000000', extra: {} }, o);
  ok(notifyTarget(n({ type: 'node_assigned' })) === '/map/m1?node=node-1719000000000&open=1', 'assigned work, ordinary id → the same address as before');
  ok(notifyTarget(n({ type: 'node_comment' })) === '/map/m1?node=node-1719000000000&open=1', 'comment → the same address as before');
  ok(notifyTarget(n({ type: 'node_done' })) === '/map/m1?node=node-1719000000000', 'step-bound notification → the same address as before');
  ok(notifyTarget(n({ type: 'deadline' })) === '/map/m1?node=node-1719000000000' && notifyTarget(n({ type: 'reminder' })) === '/map/m1?node=node-1719000000000', 'deadline and reminder → the same address as before');
  ok(notifyTarget(n({ type: 'rule_fired', extra: { asistent: 'porada' } })) === '/map/m1?asistent=porada&node=node-1719000000000', 'assistant offer → the same address as before');
  ok(notifyTarget(n({ type: 'node_assigned', extra: { kind: 'deleted' } })) === '/map/m1' && notifyTarget(n({ type: 'node_assigned', node_id: '' })) === '/map/m1', 'a deleted step / no step → the project alone');
  const odd = 'a&open=1#x y?z=1';
  for (const [type, extra] of [['node_assigned', {}], ['node_comment', {}], ['node_done', {}], ['deadline', {}], ['reminder', {}], ['rule_fired', { asistent: 'porada' }]]) {
    const url = notifyTarget(n({ type, extra, node_id: odd }));
    const q = new URLSearchParams(url.split('?')[1]);
    ok(!url.includes('#') && q.get('node') === odd && (type === 'node_assigned' || type === 'node_comment' ? q.get('open') === '1' : q.get('open') === null), `${type}: an id with & # ? and a space survives the address and comes back whole`);
  }
  ok(!/node=\$\{n\.node_id\}/.test(nmSrc), 'no raw `node=${n.node_id}` left in notifyMeta.js');
}

console.log(`\n${fail === 0 ? '🟢' : '🔴'} FAILURE REASON PASS ${pass} / FAIL ${fail}`);
process.exit(fail === 0 ? 0 : 1);
