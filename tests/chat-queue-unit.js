// The queue of messages to the assistant (pb_hooks/chat-queue.js) — without docker, over a clock that only sleep() moves.
// Twenty-five messages in the same second used to bring a hosted instance down: each of them read the whole project at once
// (24 Dec 2026). The real thing — many messages at a server with half a gigabyte — is in ai-chat-crowd.js; here are the
// cases a real server gets into rarely: a place nobody gave back, an error in the middle, somebody who gave up waiting.
const { fakeApp, globals } = require('./_fake-app');

let ok = 0, fail = 0;
const expect = (c, m) => { console.log(`  ${c ? '✅' : '❌'} ${m}`); c ? ok++ : fail++; };

const app = fakeApp({});
globals(app);
let limit = '';
global.$os = { getenv: (k) => (k === 'GOMEMLIMIT' ? limit : '') };
let n = 0;
global.$security = { randomString: () => 'ticket' + String(++n).padStart(6, '0') };
let clock = 1000000, slept = 0;
let planned = []; // what other people do meanwhile: [when, fn]
Date.now = () => clock;
global.sleep = (ms) => { clock += ms; slept += ms; const due = planned.filter((p) => p[0] <= clock); planned = planned.filter((p) => p[0] > clock); due.forEach((p) => p[1]()); };
const after = (ms, fn) => planned.push([clock + ms, fn]);
const FILE = require.resolve('../server/pb_hooks/chat-queue.js');
// every request has a JS runtime of its own, and the module in it
const request = () => { delete require.cache[FILE]; return require(FILE); };
const line = (name) => String(app.store().get('chat:line:' + name) || '').split(',').filter(Boolean).length;
const reset = () => { app.store().set('chat:line:turns', ''); app.store().set('chat:line:work', ''); planned = []; slept = 0; };

console.log('== how many answers fit into the memory ==');
const { turnPlaces, turnSize } = request();
expect(turnPlaces('') === 0 && turnPlaces(undefined) === 0 && turnPlaces('off') === 0, 'a server without a limit has no line at the door');
expect(turnPlaces('375809630') === 32, `half a gigabyte (start.sh gives seven tenths of it) → ${turnPlaces('375809630')} answers at once`);
expect(turnPlaces('300MiB') === 24 && turnPlaces('1GiB') === 127 && turnPlaces('314572800B') === 24, 'the units Go understands');
expect(turnPlaces('64MiB') === 4, 'a tiny server still answers');
const MB = 1048576;
expect(turnSize(0, 32) === 1 && turnSize(30000, 32) === 1 && turnSize(0.33 * MB, 32) === 1, 'a message, a long one, a minute of dictation: one place');
expect(turnSize(1.37 * MB, 32) === 2 && turnSize(3.97 * MB, 32) === 4, `a recording of 1 MB takes ${turnSize(1.37 * MB, 32)} places, the longest one ${turnSize(3.97 * MB, 32)}`);
expect(turnSize(-1, 32) === 4, 'a body whose length nobody told counts as the longest one');
expect(turnSize(3.97 * MB, 2) === 2, 'never more places than there are — such a message would wait for ever');

console.log('== a place in the line ==');
reset();
const a = request().enter('turns', 2, 1000, 60000), b = request().enter('turns', 2, 1000, 60000);
expect(a && b && slept === 0 && line('turns') === 2, 'free places are taken at once');
after(500, () => a.leave());
const c = request().enter('turns', 2, 1000, 60000);
expect(c && slept >= 500 && slept <= 700, `the third one waits for the first to finish (${slept} ms)`);
slept = 0;
const d = request().enter('turns', 2, 1000, 60000);
expect(d === null && slept >= 1000 && slept <= 1200, `nobody finished → it gives up after the time it was given (${slept} ms)`);
expect(line('turns') === 2, 'and is not left in the line');
slept = 0;
expect(request().enter('turns', 2, 1000, 60000, 2) === null && slept === 0, 'the line is as long as it may be → no waiting at all');
b.leave(); b.leave(); c.leave();
expect(line('turns') === 0, 'giving a place back twice does no harm');

reset();
request().enter('work', 1, 1000, 3000); // never given back
const late = request().enter('work', 1, 10000, 3000);
expect(late && slept >= 3000 && slept <= 3300, `a place nobody gave back is free after its time (${slept} ms)`);
late.leave();
reset();
app.store().set('chat:line:work', `dead:${clock - 1},holder:${clock + 100000},gone:${clock + 300}`);
after(400, () => app.store().setFunc('chat:line:work', (t) => t.split(',').filter((x) => !x.startsWith('holder')).join(',')));
expect(request().enter('work', 1, 5000, 3000) && slept < 800, `somebody who stopped waiting does not hold up those behind (${slept} ms)`);

console.log('== a message that takes several places ==');
reset();
const s1 = request().enter('turns', 4, 1000, 60000);
const s2 = request().enter('turns', 4, 1000, 60000);
expect(request().enter('turns', 4, 1000, 60000, 0, 3) === null && slept >= 1000 && line('turns') === 2, `three places are not free → it waits, and leaves none of its places behind (${line('turns')})`);
slept = 0;
after(300, () => s1.leave());
const wide = request().enter('turns', 4, 5000, 60000, 0, 3);
expect(wide && slept >= 300 && slept < 600 && line('turns') === 4, `as soon as they are free it goes on and holds all three (${slept} ms, ${line('turns')} places taken)`);
slept = 0;
expect(request().enter('turns', 4, 1000, 60000) === null, 'nobody else fits next to it');
wide.leave();
expect(line('turns') === 1, 'all its places are given back at once');
s2.leave(); slept = 0;
expect(request().enter('turns', 4, 1000, 60000, 5, 3) && request().enter('turns', 4, 1000, 60000, 5, 3) === null && slept === 0, 'the length of the line counts places, not people');
reset();
const holds = request().enter('turns', 4, 1000, 60000);
app.store().setFunc('chat:line:turns', (t) => t + `,wide:${clock + 9000},wide:${clock + 9000},wide:${clock + 9000},wide:${clock + 9000}`); // waits for all four
after(300, () => holds.leave());
after(1500, () => app.store().setFunc('chat:line:turns', (t) => t.split(',').filter((x) => !x.startsWith('wide')).join(',')));
slept = 0;
expect(request().enter('turns', 4, 9000, 60000) && slept >= 1500, `a small one behind it does not overtake it — or a big one would never get in (${slept} ms)`);

console.log('== the order people came in ==');
reset();
const first = request().enter('turns', 1, 9000, 60000);
app.store().setFunc('chat:line:turns', (t) => t + `,earlier:${clock + 9000}`); // waits already
after(300, () => first.leave());
after(1500, () => app.store().setFunc('chat:line:turns', (t) => t.split(',').filter((x) => !x.startsWith('earlier')).join(',')));
const mine = request().enter('turns', 1, 9000, 60000);
expect(mine && slept >= 1500, `the place that became free belongs to the one who came before me (${slept} ms)`);

console.log('== work with projects ==');
reset();
const q = request();
let seen = [];
const out = q.working(() => {
  seen.push(line('work'));
  q.working(() => seen.push(line('work')));                      // one request, one place
  q.outside(() => seen.push(line('work')));                      // the model is thinking: the place is for somebody else
  seen.push(line('work'));
  return 'answer';
});
expect(out === 'answer' && seen.join() === '1,1,0,1' && line('work') === 0, `a place is held while working, given up while the model thinks (${seen.join()})`);
expect(q.outside(() => 7) === 7 && line('work') === 0, 'asking a model outside of any work needs no place');
let caught = 0;
try { q.working(() => { throw new Error('x'); }); } catch (e) { caught++; }
try { q.working(() => q.outside(() => { throw new Error('model down'); })); } catch (e) { caught++; }
expect(caught === 2 && line('work') === 0, 'an error gives the place back, also an error of the model');
let inside = '';
q.working(() => { try { q.outside(() => { throw new Error('x'); }); } catch (e) { inside = String(line('work')); } });
expect(inside === '1' && line('work') === 0, 'after an error of the model the work goes on with a place again');
reset();
const w1 = request(), w2 = request(), w3 = request();
let order = [];
w1.working(() => w2.working(() => { after(200, () => {}); order.push(line('work')); }));
app.store().set('chat:line:work', `x:${clock + 999999},y:${clock + 999999}`);
const t0 = clock;
w3.working(() => order.push(clock - t0));
expect(order[0] === 2 && order[1] >= 30000 && order[1] < 31000 && line('work') === 2, `two at a time; after half a minute of waiting it goes on without a place (${order[1]} ms)`);

console.log('== the door ==');
reset();
const answers = [];
const e = { auth: { id: 'u1', getString: (k) => (k === 'language' ? 'cs' : '') }, request: { contentLength: 200 }, json: (status, body) => { answers.push([status, body]); return status; } };
limit = '';
expect(request().inTurn(e, () => line('turns')) === 0, 'without a limit the handler just runs');
limit = '64MiB'; // four places
const seenInside = request().inTurn(e, () => line('turns'));
expect(seenInside === 1 && line('turns') === 0, 'with a limit it holds a place while it runs');
const recording = Object.assign({}, e, { request: { contentLength: 3 * MB } });
expect(request().inTurn(recording, () => line('turns')) === 3 && line('turns') === 0, 'a recording holds as many as it needs');
try { request().inTurn(e, () => { throw new Error('x'); }); } catch (err) { caught++; }
expect(caught === 3 && line('turns') === 0, 'an error of the handler gives the place back');
app.store().set('chat:line:turns', [1, 2, 3, 4].map((i) => `h${i}:${clock + 999999}`).join());
slept = 0; let ran = false;
request().inTurn(e, () => { ran = true; });
expect(!ran && slept >= 25000 && slept < 26000 && answers.length === 1 && answers[0][0] === 429 && answers[0][1].code === 'chat_full' && /hodně lidem/.test(answers[0][1].error), `nobody finished in ${Math.round(slept / 1000)} s → the person reads why`);
slept = 0;
expect(request().inTurn(e, () => { ran = true; }, () => 'later') === 'later' && !ran && slept === 0, 'a request not worth waiting for is told at once');
app.store().set('chat:line:turns', [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `h${i}:${clock + 999999}`).join());
request().inTurn(e, () => { ran = true; });
expect(!ran && slept === 0 && answers.length === 2 && answers[1][0] === 429, 'too many waiting already → no waiting either');
expect(!Object.keys(require.cache).some((k) => /pb_hooks\/chat\.js$/.test(k)), 'nothing of the assistant is loaded at the door');

console.log(`\n${fail ? '🔴' : '🟢'} SADA PASS ${ok} / FAIL ${fail}`);
process.exitCode = fail ? 1 : 0;
