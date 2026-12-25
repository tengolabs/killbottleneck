// Weekly overview e-mail (weeklyMail.js, new 9 Dec 2026) — against a mock AI gateway (mode=mail_art) and an SMTP
// sink. Mails go ONLY to the sink (tests never write to real people).
//
// What it holds (Richard 9 Dec 2026): on for everybody; the owner turns it off (an administrator cannot, a new
// account cannot start with it off); notify_email_mode "none" silences it; an empty week sends nothing; never twice
// in one week; KB_WEEKLY_EMAIL_MAX per instance and week; the content = the approved mock-up "tyden" with real data
// (done count, chart by day with the record day, badges, the map where it went best with its progress, what is
// coming up) and the shared picture of the week from the gateway.
// "Last week" with today's work in it: the superuser-only run takes `now` a week ahead (the reported week moves,
// the picture stays today's).
//
// Run: KB_TEST_IMAGE=<image> node product/tests/weekly-email.js
const H = require('./_harness');
const { expect } = H;
const M = require('./_mail');

const komu = (raw) => ((raw.match(/^To:.*$/mi) || [''])[0].match(/[\w.+-]+@[\w.-]+/) || [''])[0].toLowerCase();
const art = [];
const gateway = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  const b = JSON.parse(body || '{}');
  if (b.mode === 'mail_art') {
    art.push(b);
    res.end(JSON.stringify({ url: `https://gw.example.test/v1/mail-art/${b.day}/${b.mood}.jpg`, day: b.day, mood: b.mood }));
    return;
  }
  res.end('{}');
};

H.beh(async () => {
  const gw = await H.httpMock(gateway);
  const sink = await H.smtpSink();
  const pragueDay = (offset) => new Date(Date.now() + offset * 86400000).toLocaleDateString('en-CA', { timeZone: 'Europe/Prague' });
  const today = pragueDay(0);
  const weekAhead = new Date(Date.now() + 7 * 86400000).toISOString();
  const ENV = { KB_UVODNI_MAPA: 0, TZ: 'Europe/Prague', KB_AI_PROVIDER: 'api', KB_AI_URL: gw.base + '/v1/advisor', KB_AI_TOKEN: 'gw_tok' };

  const prepare = async (slug, env, people, volume) => {
    const inst = await H.startInstance({ slug, volume, addHostGateway: true, env: Object.assign({}, ENV, env) });
    const su = await inst.superuser();
    await sink.zapoj(inst, su);
    const tok = {}, id = {};
    for (const [e, name] of people) {
      await inst.register(e, { name });
      tok[e] = await inst.login(e);
      id[e] = (await inst.api('GET', `/api/collections/users/records?filter=${encodeURIComponent(`email="${e}"`)}`, { token: su })).json.items[0].id;
    }
    return { inst, su, tok, id };
  };
  const run = (inst, su, now) => inst.api('POST', '/api/kb/run-weekly-emails', { token: su, body: now ? { now } : {} });
  const mailsTo = (e) => sink.maily.filter((m) => komu(m) === e);
  // a map of one person; `done` steps get ticked afterwards (the change log records today's "→ done")
  const map = async (inst, token, owner, title, done, open) => {
    const steps = [];
    for (let i = 0; i < done + open.length; i++) {
      steps.push({ id: 's' + i, type: 'goalNode', position: { x: 0, y: 100 * (i + 1) },
        data: Object.assign({ title: `Step ${i}`, status: 'todo', owner }, i >= done ? open[i - done] : {}) });
    }
    const nodes = [{ id: 'apex', type: 'apexNode', position: { x: 0, y: 0 }, data: { nodeType: 'apex', apexText: title, title, status: 'todo' } }].concat(steps);
    const edges = steps.map((s) => ({ id: 'e-' + s.id, source: 'apex', target: s.id }));
    const m = (await inst.api('POST', '/api/collections/goalmaps/records', { token, body: { title, nodes, edges } })).json;
    if (done) {
      const ticked = nodes.map((n, i) => (i >= 1 && i <= done ? Object.assign({}, n, { data: Object.assign({}, n.data, { status: 'done' }) }) : n));
      const r = await inst.api('PATCH', `/api/collections/goalmaps/records/${m.id}`, { token, body: { nodes: ticked, edges } });
      if (r.status !== 200) throw new Error('ticking steps failed: ' + r.status + ' ' + JSON.stringify(r.json).slice(0, 200));
    }
    return m;
  };

  console.log('== on for everybody, only the owner turns it off ==');
  const A = await prepare('weekly-email', {}, [['ana@example.com', 'Ana'], ['bob@example.com', 'Bob'], ['cyril@example.com', 'Cyril'], ['dita@example.com', 'Dita'], ['eva@example.com', 'Eva']]);
  let r = await A.inst.api('POST', '/api/collections/users/records', { body: { email: 'new@example.com', password: 'Heslo12345!', passwordConfirm: 'Heslo12345!', language: 'cs', weekly_email_off: true } });
  expect(r.status === 200 && r.json.weekly_email_off === false, `a new account starts with the overview ON even when it asks otherwise (${r.status}, ${r.json.weekly_email_off})`);
  // ana is the first account = the administrator; she must not switch it off for a member
  r = await A.inst.api('PATCH', `/api/collections/users/records/${A.id['eva@example.com']}`, { token: A.tok['ana@example.com'], body: { weekly_email_off: true } });
  const eva = (await A.inst.api('GET', `/api/collections/users/records/${A.id['eva@example.com']}`, { token: A.su })).json;
  expect(eva.weekly_email_off === false, `an administrator cannot switch it off for a member (${r.status}, ${eva.weekly_email_off})`);
  r = await A.inst.api('PATCH', `/api/collections/users/records/${A.id['bob@example.com']}`, { token: A.tok['bob@example.com'], body: { weekly_email_off: true } });
  expect(r.status === 200 && r.json.weekly_email_off === true, 'bob turns it off himself');
  await A.inst.api('PATCH', `/api/collections/users/records/${A.id['cyril@example.com']}`, { token: A.tok['cyril@example.com'], body: { notify_email_mode: 'none' } });
  await A.inst.api('PATCH', `/api/collections/users/records/${A.id['eva@example.com']}`, { token: A.tok['eva@example.com'], body: { language: 'en' } });

  // ana: 3 steps done today (with the week moved, that is "last week"), one step due in 5 days (My day takes it as
  // this week — the reported week moves, the open work is read as of today)
  await map(A.inst, A.tok['ana@example.com'], 'ana@example.com', 'Christmas orders', 3, [{ deadline: pragueDay(5) }]);
  // bob, cyril, eva: work too (to prove the switch, the "none" mode — and eva gets it)
  await map(A.inst, A.tok['bob@example.com'], 'bob@example.com', 'Bob map', 2, []);
  await map(A.inst, A.tok['cyril@example.com'], 'cyril@example.com', 'Cyril map', 2, []);
  await map(A.inst, A.tok['eva@example.com'], 'eva@example.com', 'Eva map', 1, []);
  // dita: nothing at all → an empty week, no mail

  // everybody signed up this week: the run of this week reports a week when nobody was here yet (S5-04)
  r = await run(A.inst, A.su);
  await H.sleep(800);
  expect(r.status === 200 && r.json.sent === 0 && mailsTo('ana@example.com').length === 0, `an account younger than the reported week gets no overview yet (${JSON.stringify(r.json)})`);
  r = await run(A.inst, A.su, weekAhead);
  await H.sleep(800);
  expect(r.status === 200 && r.json.sent === 2, `the run sent 2 mails — ana and eva (${JSON.stringify(r.json)})`);
  expect(mailsTo('bob@example.com').length === 0, 'turned off by the owner = no mail');
  expect(mailsTo('cyril@example.com').length === 0, 'e-mail mode "Nothing" = no mail');
  expect(mailsTo('dita@example.com').length === 0, 'an empty week = no mail');

  console.log('== content (approved mock-up "tyden") ==');
  const raw = mailsTo('ana@example.com')[0] || '';
  M.nahled('tydenni-prehled.html', raw);
  const t = M.dekoduj(raw);
  const subject = (t.split('\n').find((l) => /^Subject:/i.test(l)) || '');
  expect(/🏆 Tvůj týden \d+\.(\s\d+\.)?\s?–\s?\d+\.\s\d+\.: 3 hotovo/.test(subject), `subject: „🏆 Tvůj týden <range>: 3 hotovo“ (${subject.slice(0, 90)})`);
  expect(/Tvůj týden: 3 hotovo!/.test(t) && /skvělý rozjezd/.test(t), 'hero: 3 done, first active week = "a great start"');
  expect(/✅ hotovo: 3/.test(t) && /📈 vs\. minulý týden: \+3/.test(t), 'tiles: 3 done, +3 against an empty week');
  const dayShort = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'][new Date(today + 'T12:00:00Z').getUTCDay()];
  expect(new RegExp(`${dayShort} 3`).test(t) && /🏆 3<\/div>/.test(t), `chart: today's weekday (${dayShort}) has 3 and the trophy`);
  expect(/🏆 Rekordní den: 3/.test(t), 'badge: record day 3');
  expect(/🥇 Christmas orders/.test(t) && /3\/4/.test(t) && /🟩{8}⬜{2}/u.test(t), 'where it went best: 🥇 the map, 3/4 steps and its bar');
  expect(/🗓️ Tento týden tě čeká/.test(t) && /Step 3/.test(t), 'coming up: the open step due this week');
  expect(/💬 Na tento týden/.test(t) && /Otevřít killBottleneck/.test(t), 'a sentence for the week and the button');
  expect(/Týdenní přehled si vypnete v Nastavení/.test(t), 'the mail says where to turn it off');
  expect(/<meta name="color-scheme" content="light only">/.test(t) && !/<div[^>]*background-color/.test(t), 'light only; no colour on <div> (Gmail Android)');
  expect(art.length >= 1 && art.every((a) => a.mood === 'weekly' && a.day === today && a.draw === true), `the picture of the week asked once per run, today's (${JSON.stringify(art)})`);
  expect(t.includes(`<img src="https://gw.example.test/v1/mail-art/${today}/weekly.jpg"`), 'the shared picture is in the mail');

  const te = M.dekoduj(mailsTo('eva@example.com')[0] || '');
  expect(/Subject:.*🏆 Your week \d+–\d+ \w{3}: 1 done/.test(te) && /Your week: 1 done!/.test(te) && /Turn off the weekly overview/.test(te) && !/[ěščřžůú]/.test(te.slice(te.indexOf('<body'))),
    'an English account gets the overview in English (subject, hero, footer, no Czech letters)');

  console.log('== never twice, the cap ==');
  const before = sink.maily.length;
  r = await run(A.inst, A.su, weekAhead);
  await H.sleep(800);
  expect(r.json.sent === 0 && sink.maily.length === before, `a second run in the same week sends nothing (${r.json.sent})`);
  A.inst.stop();

  const B = await prepare('weekly-email-cap', { KB_WEEKLY_EMAIL_MAX: 1 }, [['a@example.com', 'A'], ['b@example.com', 'B']]);
  await map(B.inst, B.tok['a@example.com'], 'a@example.com', 'A map', 1, []);
  await map(B.inst, B.tok['b@example.com'], 'b@example.com', 'B map', 1, []);
  r = await run(B.inst, B.su, weekAhead);
  const r2 = await run(B.inst, B.su, weekAhead);
  await H.sleep(800);
  const ab = sink.maily.filter((m) => ['a@example.com', 'b@example.com'].includes(komu(m)));
  expect(r.json.sent === 1 && r2.json.sent === 0 && ab.length === 1, `KB_WEEKLY_EMAIL_MAX=1 → one mail this week, also after another run (${r.json.sent}, ${r2.json.sent}, ${ab.length})`);
  B.inst.stop();

  // Trial or subscription over = the instance is read-only: the work in the overview cannot be ticked off and even the
  // switch that turns the overview off is refused. Every other e-mail stops there, this one went on (22 Dec 2026, S5-02).
  console.log('== a locked instance sends no overview ==');
  const jan = 'jan@example.com';
  const C = await prepare('weekly-email-lock', {}, [[jan, 'Jan']], true);
  await map(C.inst, C.tok[jan], jan, 'Open work', 0, [{ deadline: pragueDay(-2) }]);
  const startAgain = (env) => H.startInstance({ slug: 'weekly-email-lock', volume: true, addHostGateway: true, env: Object.assign({}, ENV, env) }); // the same data
  for (const [env, what] of [[{ KB_TRIAL_UNTIL: '2020-01-01' }, 'the trial is over'], [{ KB_PREDPLATNE_SKONCILO: 1 }, 'the subscription ended']]) {
    const locked = await startAgain(env);
    const off = await locked.api('PATCH', `/api/collections/users/records/${C.id[jan]}`, { token: C.tok[jan], body: { weekly_email_off: true } });
    r = await run(locked, C.su, weekAhead); // a week ahead: a new account gets no overview anyway
    await H.sleep(800);
    expect(off.status === 402 && r.status === 200 && r.json.sent === 0 && mailsTo(jan).length === 0,
      `${what}: the switch is refused (${off.status}) and no overview goes out (${JSON.stringify(r.json)}, ${mailsTo(jan).length} mails)`);
  }
  const paid = await startAgain({});
  r = await run(paid, C.su, weekAhead);
  await H.sleep(800);
  expect(r.json.sent === 1 && mailsTo(jan).length === 1, `unlocked again: the overview of the same work comes (${JSON.stringify(r.json)}, ${mailsTo(jan).length} mails)`);
  paid.stop();
}, { nazev: 'WEEKLY-EMAIL' });
