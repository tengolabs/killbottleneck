// The assistant's reply hits the length limit (code analysis 6, S4-01; 23 Dec 2026).
//
// The service stops a long reply at the limit and says so (finish_reason / done_reason "length"). The app used to ignore
// it: a document arrived as half a JSON, the model was told `Unknown argument "_parse_error"` — not a word about the
// length — and repeated the same long text; a plain answer ended in the middle of a sentence and looked finished.
//
// Covered, against FAKE services (no real model), in both shapes (OpenAI-compatible and Ollama):
//   · plain answer: a sentence that it is not complete + the chip "Continue"; the next turn gives the model the END of the text
//   · document: the model hears about the limit, nothing of the half is saved; it may shorten it or write it in parts
//     (update_document append) — the parts end up in ONE document and one box; two cuts in a row = the user decides
//   · a card and a cut call in one reply; a call that is broken but was not cut; a reply of which nothing arrived
//   · the stable tool list (the tools for the next part come with the message), the limit from the environment
//   · the operating log never holds the text of the model's reasoning (S4-11)
//
// Run: KB_TEST_IMAGE=<image> node product/tests/ai-chat-cut-off.js
const H = require('./_harness');
const { expect } = H;

const queue = []; // the model's replies in order: { content, calls: [{ name, args } | { name, raw }], cut, thinking }
const calls = []; // request bodies
let callNo = 0;
const mockHandler = (req, res, body) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url.startsWith('/api/tags')) { res.end(JSON.stringify({ models: [{ name: 'm-a' }] })); return; }
  const openai = req.url.startsWith('/v1/chat/completions');
  if (!openai && !req.url.startsWith('/api/chat')) { res.statusCode = 404; res.end('{}'); return; }
  const b = JSON.parse(body);
  // the preheating of the second model / connection tests ask for one token — not a turn
  calls.push(b);
  const o = queue.shift() || { content: '(empty queue)' };
  const message = { role: 'assistant', content: o.content || '' };
  if (openai) {
    if (o.calls) message.tool_calls = o.calls.map((c) => ({ id: `call_${++callNo}`, type: 'function', function: { name: c.name, arguments: c.raw !== undefined ? c.raw : JSON.stringify(c.args) } }));
    if (o.thinking) message.reasoning_content = o.thinking;
    res.end(JSON.stringify({ choices: [{ index: 0, message, finish_reason: o.cut ? 'length' : (o.calls ? 'tool_calls' : 'stop') }], usage: { prompt_tokens: 900, completion_tokens: 60 } }));
    return;
  }
  // Ollama hands the arguments over parsed; a call that did not fit is thrown away
  if (o.calls) message.tool_calls = o.calls.filter((c) => c.raw === undefined).map((c) => ({ function: { name: c.name, arguments: c.args } }));
  if (o.thinking) message.thinking = o.thinking;
  res.end(JSON.stringify({ message, prompt_eval_count: 900, eval_count: 60, done: true, done_reason: o.cut ? 'length' : 'stop' }));
};
const call = (name, args) => ({ calls: [{ name, args }] });
// a call the service stopped in the middle of the text
const half = (name, args) => ({ cut: true, calls: [{ name, raw: JSON.stringify(args).slice(0, -25) }] });
const lastTold = (v) => String(((v.messages || []).filter((m) => m.role === 'tool').pop() || {}).content || '');
const offered = (v) => (v.tools || []).map((x) => x.function.name);
const long = (tag, n) => Array.from({ length: n }, (_, i) => `${tag} ${i + 1}: střecha čeká na tesaře, okna přijdou v únoru.`).join('\n');

H.beh(async () => {
  const mock = await H.httpMock(mockHandler);
  const start = async (slug, env) => {
    const inst = await H.startInstance({ slug, addHostGateway: true, env: Object.assign({ KB_UVODNI_MAPA: 0, KB_AI_MAX_PER_HOUR: 600 }, env) });
    const SU = await inst.superuser();
    await inst.register('admin@example.com', { name: 'Petr' });
    const A = await inst.login('admin@example.com');
    const api = (method, path, body, token) => inst.api(method, path, { token: token || A, body });
    const provider = async (p) => {
      const r = await api('POST', '/api/kb/ai-settings', { provider: p, url: p === 'openai' ? mock.base + '/v1' : mock.base, model: 'm-a', token: p === 'openai' ? 'sk-test-mock' : '' });
      if (r.status !== 200) throw new Error(`ai-settings ${p}: ${r.status} ${JSON.stringify(r.json)}`);
    };
    // one turn: the model's replies → what the panel shows and what the model was asked
    const turn = async (replies, message, chat, more) => {
      queue.length = 0; queue.push(...replies);
      const from = calls.length;
      const r = await api('POST', '/api/kb/chat', Object.assign({ chat_id: chat ? chat.id : undefined, message: message || 'Napiš to prosím' }, more));
      const ch = (r.json || {}).chat || { messages: [] };
      const lastUser = ch.messages.map((m) => m.role).lastIndexOf('user');
      const said = ch.messages.slice(lastUser + 1).filter((m) => m.role === 'assistant');
      const cards = said.flatMap((m) => m.karty || []);
      return { status: r.status, json: r.json, chat: ch, said, cards, asked: calls.slice(from), left: queue.length,
        text: said.map((m) => m.content || '').filter(Boolean).join('\n---\n'),
        chips: (cards.filter((k) => k.type === 'navrhy').pop() || {}).items || [] };
    };
    const docs = async () => {
      const list = ((await api('GET', '/api/kb/chat/dokumenty')).json || {}).dokumenty || [];
      const out = [];
      for (const d of list) out.push(((await api('GET', `/api/kb/chat/dokument/${d.id}`)).json || {}).dokument);
      return out;
    };
    return { inst, SU, api, provider, turn, docs };
  };
  const A = await start('ai-cut-off', {});
  const B = await start('ai-cut-off-stable', { KB_CHAT_MAX_TOKENS: 2000, KB_CHAT_STALE_NASTROJE: 1, KB_CHAT_STALY_ZACATEK: 1 });
  await A.provider('openai');
  await B.provider('ollama');

  console.log('== a plain answer that did not fit ==');
  {
    const text = long('Bod', 90) + '\nZávěr: krov, protože minulý týden'; // over 5,000 characters, the end is what counts
    let r = await A.turn([{ content: text, cut: true }], 'Popiš mi podrobně, jak jsme na tom se stavbou');
    expect(r.status === 200 && r.text.includes('protože minulý týden'), `the text that arrived is shown (${r.status})`);
    expect(/nevešla/.test(r.text) && /„Pokračuj“/.test(r.text), `the user is told that it is not complete ("${r.text.slice(-120)}")`);
    expect(r.chips[0] === 'Pokračuj', `chip to continue (${JSON.stringify(r.chips)})`);
    expect(r.asked.length === 1, `one call of the model, no retries (${r.asked.length})`);
    r = await A.turn([{ content: 'nepřišel materiál. To je všechno.' }], 'Pokračuj', r.chat);
    const sent = r.asked[0].messages.filter((m) => m.role === 'assistant').pop();
    expect(/Bod 1:/.test(sent.content) && /Bod 90:/.test(sent.content) && /protože minulý týden/.test(sent.content), `"Continue" → the model gets the whole text including its end (${sent.content.length} characters)`);
    expect(/navaž přesně odtud/.test(sent.content), 'and is told to go on from there, not to start again');
    expect(!/nevešla/.test(r.text) && r.chips[0] !== 'Pokračuj', `a complete answer has neither the sentence nor the chip (${JSON.stringify(r.chips)})`);
    for (const q of ['A co okna?', 'A dveře?', 'A plot?']) r = await A.turn([{ content: 'V únoru.' }], q, r.chat);
    const old = r.asked[0].messages.find((m) => m.role === 'assistant' && /Bod 1:/.test(m.content));
    expect(!!old && old.content.length <= 3100 && !/navaž přesně odtud/.test(old.content), `a few turns later it is shortened like any other answer (${old && old.content.length} characters)`);
  }

  console.log('== a document that did not fit: the model shortens it ==');
  {
    const before = (await A.docs()).length;
    const r = await A.turn([half('draft_text', { kind: 'note', title: 'Zpráva o stavbě', text: long('Dlouhý odstavec', 80) }),
      call('draft_text', { kind: 'note', title: 'Zpráva o stavbě', text: 'Krátká zpráva: střecha čeká na tesaře.' }), { content: 'Zpráva je připravená.' }], 'Napiš zprávu o stavbě na pět stran');
    const told = lastTold(r.asked[1] || {});
    expect(/length limit/.test(told) && /nothing (of it )?was saved/i.test(told), `the model is told why ("${told.slice(0, 150)}")`);
    expect(!/_parse_error|Unknown argument/.test(JSON.stringify(r.asked.map((v) => v.messages))), 'no message about an unknown argument');
    expect(!/Dlouhý odstavec 1:/.test(JSON.stringify((r.asked[1] || {}).messages || [])), 'the half of the text does not travel back to the model');
    const now = await A.docs();
    expect(now.length === before + 1 && now[0].text === 'Krátká zpráva: střecha čeká na tesaře.', `only the finished document is saved (${now.length - before})`);
    expect(/Zpráva je připravená/.test(r.text) && !/nevešl|neuloži/.test(r.text), `the user sees just the result ("${r.text.slice(0, 120)}")`);
  }

  console.log('== a document that did not fit: the model writes it in parts ==');
  {
    const before = (await A.docs()).length;
    const r = await A.turn([half('draft_text', { kind: 'note', title: 'Nabídka střechy', text: long('Celá nabídka', 90) }),
      call('draft_text', { kind: 'note', title: 'Nabídka střechy', text: long('První část', 20) }),
      call('update_document', { document: 'Nabídka střechy', text: long('Druhá část', 20), append: true }),
      call('update_document', { document: 'Nabídka střechy', text: long('Třetí část', 5), append: true }),
      { content: 'Nabídka je hotová.' }], 'Napiš podrobnou nabídku na střechu');
    expect(/update_document/.test(lastTold(r.asked[1] || {})) && /append/.test(lastTold(r.asked[1] || {})), 'the model is told how to write in parts');
    expect(offered(r.asked[1] || {}).includes('update_document'), 'the tool for the next part is offered right away');
    expect(/add the next part first/.test(lastTold(r.asked[2] || {})), 'and after the first part it is reminded to add the next one');
    expect(r.asked.length === 5 && r.left === 0, `no wasted call of the model (${r.asked.length})`);
    const now = await A.docs();
    const d = now.find((x) => x.title === 'Nabídka střechy') || {};
    expect(now.length === before + 1, `one document, not three (${now.length - before})`);
    expect(d.text === [long('První část', 20), long('Druhá část', 20), long('Třetí část', 5)].join('\n\n'), `all parts in order (${String(d.text || '').length} characters)`);
    expect(d.ma_predchozi === false, 'a document written in this turn has no "previous version" (the first part alone)');
    const boxes = r.cards.filter((k) => k.type === 'koncept' || k.type === 'dokument');
    expect(boxes.length === 1 && boxes[0].type === 'koncept' && boxes[0].text === d.text, `one box in the chat with the whole text (${boxes.map((k) => k.type).join(',')})`);

    // extending an older document: the previous version stays, a full document says so
    let r2 = await A.turn([call('update_document', { document: 'Nabídka střechy', text: 'Záruka 5 let.', append: true }), { content: 'Doplněno.' }], 'Doplň do nabídky záruku', r.chat);
    let e = (await A.docs()).find((x) => x.title === 'Nabídka střechy');
    expect(e.text === d.text + '\n\nZáruka 5 let.' && e.ma_predchozi === true, 'a later addition: the end of the document, previous version kept');
    r2 = await A.turn([call('update_document', { document: 'Nabídka střechy', text: 'Příloha s výkresy. '.repeat(1000), append: true }), { content: 'Nevejde se.' }], 'Doplň ještě přílohu', r.chat);
    expect(/holds at most 20000 characters/.test(lastTold(r2.asked[1] || {})), `over the size of a document → the model is told ("${lastTold(r2.asked[1] || {}).slice(0, 130)}")`);
    e = (await A.docs()).find((x) => x.title === 'Nabídka střechy');
    expect(e.text === d.text + '\n\nZáruka 5 let.', 'and the document is as it was');
  }

  console.log('== parts: what must not get lost or need a click ==');
  {
    // the model sends the second part with draft_text again — it would replace the first one
    let r = await A.turn([half('draft_text', { kind: 'note', title: 'Smlouva', text: long('Celá smlouva', 90) }), call('draft_text', { kind: 'note', title: 'Smlouva', text: 'Článek 1.' }),
      call('draft_text', { kind: 'note', title: 'Smlouva', text: 'Článek 2.' }), call('update_document', { document: 'Smlouva', text: 'Článek 2.', append: true }), { content: 'Hotovo.' }], 'Napiš dlouhou smlouvu');
    expect(/already saved in this turn/.test(lastTold(r.asked[3] || {})), `the second part sent as a new document is refused ("${lastTold(r.asked[3] || {}).slice(0, 90)}")`);
    let same = (await A.docs()).filter((d) => d.title === 'Smlouva');
    expect(same.length === 1 && same[0].text === 'Článek 1.\n\nČlánek 2.', `nothing of the first part is lost (${JSON.stringify(same.map((d) => d.text))})`);
    // without the advice a second draft_text of the same title is a redone draft, as before
    r = await A.turn([call('draft_text', { kind: 'note', title: 'Vzkaz', text: 'První znění.' }), call('draft_text', { kind: 'note', title: 'Vzkaz', text: 'Lepší znění.' }), { content: 'Hotovo.' }], 'Napiš vzkaz');
    same = (await A.docs()).filter((d) => d.title === 'Vzkaz');
    expect(same.length === 1 && same[0].text === 'Lepší znění.', 'a draft redone in the same turn still replaces the first version');
    // a conversation with a foreign text (a PDF): rewriting documents needs a card there, the next part of the new one does not
    r = await A.turn([half('draft_text', { kind: 'summary', title: 'Rozbor nabídky', text: long('Celý rozbor', 90) }), call('draft_text', { kind: 'summary', title: 'Rozbor nabídky', text: 'Cena.' }),
      call('update_document', { document: 'Rozbor nabídky', text: 'Termín.', append: true }), { content: 'Hotovo.' }], 'Podrobně rozeber nabídku', undefined, { pdf_text: [{ page: 1, text: 'Cena střechy 480 000 Kč.' }], pdf_name: 'nabidka.pdf', pdf_pages: 1 });
    expect(/480 000 Kč/.test(JSON.stringify(r.asked[0].messages)), 'the text of the PDF is in the conversation');
    same = (await A.docs()).filter((d) => d.title === 'Rozbor nabídky');
    expect(same.length === 1 && same[0].text === 'Cena.\n\nTermín.' && !r.cards.some((k) => k.type === 'akce'), `a new document from a PDF is written in parts without clicking (${JSON.stringify(r.cards.map((k) => k.type))}, ${JSON.stringify(same.map((d) => d.text))})`);
    r = await A.turn([call('update_document', { document: 'Vzkaz', text: 'Dodatek.', append: true }), { content: 'x' }], 'Doplň vzkaz', r.chat);
    expect(r.cards.some((k) => k.type === 'akce' && k.stav === 'ceka') && (await A.docs()).find((d) => d.title === 'Vzkaz').text === 'Lepší znění.', 'an older document there still waits for the user\'s Yes');
  }

  console.log('== advice for what cannot be written in parts ==');
  {
    let r = await A.turn([half('remember', { text: long('Poznatek', 90) }), { content: 'Dobře.' }], 'Zapamatuj si všechno');
    expect(/length limit/.test(lastTold(r.asked[1] || {})) && /never split it/.test(lastTold(r.asked[1] || {})), `the memory is replaced as a whole → shorten it, do not split it ("${lastTold(r.asked[1] || {}).slice(-110)}")`);
    r = await A.turn([half('create_project', { title: 'Dům', outline: Array.from({ length: 30 }, (_, i) => ({ title: `Krok ${i}`, description: 'dlouhý popis '.repeat(20) })) }), { content: 'Dobře.' }], 'Založ projekt domu');
    expect(/one short sentence/.test(lastTold(r.asked[1] || {})) && !/update_document/.test(lastTold(r.asked[1] || {})), `a project → shorter descriptions, the rest later ("${lastTold(r.asked[1] || {}).slice(-150)}")`);
  }

  console.log('== a tool from a group the model does not have yet ==');
  {
    // the reply is not thrown away and asked again blindly: the model hears about the limit and gets the tool
    let r = await A.turn([half('create_page', { title: 'Přehled', brief: 'přehled stavby', content: long('Obsah', 90) }), { content: 'Kratší.' }], 'Ahoj');
    expect(!offered(r.asked[0]).includes('create_page') && offered(r.asked[1] || {}).includes('create_page') && /length limit/.test(lastTold(r.asked[1] || {})), `the group is opened and the reason said at once (${r.asked.length} calls)`);
    r = await A.turn([{ cut: true, calls: [{ name: 'open_tools', args: { group: 'dokumenty' } }, { name: 'draft_text', raw: '{"kind":"note","text":"Popis stře' }] }, { content: 'Kratší.' }], 'Ahoj');
    expect(offered(r.asked[1] || {}).includes('update_document') && /length limit/.test(lastTold(r.asked[1] || {})), `the same next to open_tools (${r.asked.length} calls)`);
    r = await A.turn([{ cut: true, calls: [{ name: 'get_memory', args: {} }, { name: 'draft_text', raw: '{"kind":"note","text":"Popis stře' }] }, { content: 'Kratší.' }], 'Ahoj');
    expect(/length limit/.test(lastTold(r.asked[1] || {})), `and next to a call the model was not offered (${r.asked.length} calls)`);
  }

  console.log('== twice in a row: the user decides ==');
  {
    const before = (await A.docs()).length;
    const again = half('draft_text', { kind: 'note', title: 'Kniha', text: long('Kapitola', 90) });
    let r = await A.turn([again, again, again, again], 'Napiš knihu');
    expect(r.asked.length === 2, `the model is not asked a third time (${r.asked.length})`);
    expect(r.status === 200 && /se to neuložilo/.test(r.text), `a plain sentence for the user ("${r.text.slice(0, 140)}")`);
    expect(r.chips.length === 2 && /kratší/.test(r.chips[0]) && /po částech/.test(r.chips[1]), `two ways on (${JSON.stringify(r.chips)})`);
    expect((await A.docs()).length === before, 'nothing was saved');
    // the conversation goes on normally and the model has the reason in its history
    r = await A.turn([call('draft_text', { kind: 'note', title: 'Kniha', text: 'Krátká kniha.' }), { content: 'Hotovo.' }], r.chips[0], r.chat);
    expect(r.status === 200 && (await A.docs()).length === before + 1 && /length limit/.test(JSON.stringify(r.asked[0].messages)), 'the next message works and the model still knows why it failed');

    r = await A.turn([call('draft_text', { kind: 'note', title: 'Seriál', text: 'První díl.' }),
      half('update_document', { document: 'Seriál', text: long('Druhý díl', 90), append: true }), half('update_document', { document: 'Seriál', text: long('Druhý díl', 90), append: true })], 'Napiš seriál');
    expect(/Začátek je uložený/.test(r.text) && !/se to neuložilo/.test(r.text), `a part is saved → the sentence says so ("${r.text.slice(-140)}")`);
  }

  console.log('== a card and a cut call in one reply ==');
  {
    const maps = '/api/collections/goalmaps/records';
    const m = (await A.api('POST', maps, { title: 'Dům', nodes: [{ id: 'root', type: 'apexNode', position: { x: 0, y: 0 }, data: { apexText: 'Dům', title: 'Dům', status: 'todo' } }], edges: [] })).json;
    const r = await A.turn([{ cut: true, calls: [{ name: 'add_nodes', args: { map_id: 'Dům', parent_id: 'apex', items: [{ title: 'Střecha' }] } }, { name: 'draft_text', raw: '{"kind":"note","text":"Popis stře' }] }], 'Přidej střechu a napiš k ní popis');
    const card = r.cards.find((k) => k.type === 'akce') || {};
    expect(!!m.id && card.stav === 'ceka', 'the card waits for the user');
    expect(/nevešla/.test(r.text) && /kartu níže/.test(r.text), `the answer says that something is missing ("${r.text.slice(0, 160)}")`);
    expect(!r.chips.includes('Pokračuj'), `no chip that would throw the waiting card away (${JSON.stringify(r.chips)})`);
  }

  console.log('== only the chips under a complete answer were cut ==');
  {
    const r = await A.turn([{ content: 'Stavba je v pořádku.', cut: true, calls: [{ name: 'suggest_next', raw: '{"suggestions":["Ukaž mi' }] }], 'Je všechno v pořádku?');
    expect(r.asked.length === 1 && r.text === 'Stavba je v pořádku.', `the answer stays as it is ("${r.text}")`);
    expect(r.chips.length > 0 && !r.chips.includes('Pokračuj'), `the usual chips instead of the cut ones (${JSON.stringify(r.chips)})`);
  }

  console.log('== a presentation in parts ==');
  {
    const slides = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `## Snímek ${from + i}\n- první bod\n- druhý bod\n> poznámka řečníka`).join('\n');
    const r = await A.turn([half('draft_presentation', { title: 'Stav stavby', text: '# Stav stavby\n' + slides(1, 15) }), call('draft_presentation', { title: 'Stav stavby', text: '# Stav stavby\n' + slides(1, 8) }),
      call('update_document', { document: 'Stav stavby', text: slides(9, 15), append: true }), call('update_document', { document: 'Stav stavby', text: slides(16, 30), append: true }), { content: 'Prezentace je hotová.' }], 'Udělej prezentaci o stavu stavby');
    const deck = (await A.docs()).find((d) => d.title === 'Stav stavby') || {};
    expect(deck.kind === 'presentation' && (String(deck.text).match(/^## /gm) || []).length === 15, `15 slides in one presentation (${(String(deck.text).match(/^## /gm) || []).length})`);
    const boxes = r.cards.filter((k) => k.type === 'soubor' || k.type === 'dokument');
    expect(boxes.length === 1 && boxes[0].type === 'soubor' && boxes[0].pocet === 15, `one card with the right number of slides (${boxes.map((k) => `${k.type} ${k.pocet}`).join(', ')})`);
    expect(/slides is too many/.test(lastTold(r.asked[4] || {})), `more slides than allowed → refused, nothing added ("${lastTold(r.asked[4] || {}).slice(0, 80)}")`);
  }

  console.log('== broken arguments that were not cut ==');
  {
    const r = await A.turn([{ calls: [{ name: 'draft_text', raw: '{"kind":"note","text":"uvozovka " uvnitř"}' }] }, call('draft_text', { kind: 'note', title: 'Oprava', text: 'Text s uvozovkou.' }), { content: 'Hotovo.' }], 'Napiš poznámku');
    const told = lastTold(r.asked[1] || {});
    expect(/not valid JSON/.test(told) && !/length limit/.test(told), `the model is told what is wrong ("${told.slice(0, 130)}")`);
    expect((await A.docs()).some((d) => d.title === 'Oprava'), 'and the corrected call works');
  }

  console.log('== nothing readable arrived ==');
  {
    let r = await A.turn([{ cut: true }, { content: 'Kratší odpověď.' }], 'Napiš zprávu');
    expect(r.status === 200 && r.asked.length === 2 && /Kratší odpověď/.test(r.text) && /strop délky/.test(JSON.stringify(r.asked[1].messages)), `an empty cut reply → the model is told why and gets another go (${r.status}, ${r.asked.length} calls)`);
    r = await A.turn([{ cut: true, content: '<tool_call>\n{"name": "draft_text", "arguments": {"text": "Zpráva o st' }, { content: 'Kratší odpověď.' }], 'Napiš zprávu');
    expect(r.asked.length === 2 && !/draft_text|Zpráva o st/.test(r.text), `half a call written as text is not shown ("${r.text.slice(0, 60)}")`);
  }

  console.log('== the limit ==');
  {
    expect(calls.length > 5 && calls.every((v) => v.max_tokens === 3000), `default 3000 tokens (${[...new Set(calls.map((v) => v.max_tokens))].join(', ')})`);
    const r = await B.turn([{ content: 'Ahoj.' }], 'Ahoj');
    expect(r.asked[0].options.num_predict === 2000, `KB_CHAT_MAX_TOKENS sets it (${r.asked[0].options.num_predict})`);
  }

  console.log('== Ollama ==');
  {
    let r = await B.turn([{ content: 'Stavba běží, ale střecha', cut: true }], 'Jak jsme na tom?');
    expect(/nevešla/.test(r.text) && r.chips[0] === 'Pokračuj', `a cut answer: the sentence and the chip (${JSON.stringify(r.chips)})`);
    // the call did not fit and nothing of it arrived — not "the model returned an empty reply", which would just be repeated
    r = await B.turn([{ cut: true, calls: [{ name: 'draft_text', raw: '{' }] }, { content: 'Kratší odpověď.' }], 'Napiš zprávu');
    expect(r.status === 200 && r.asked.length === 2 && /Kratší odpověď/.test(r.text), `nothing arrived → the model gets another go (${r.status}, ${r.asked.length} calls)`);
    expect(/strop délky/.test(JSON.stringify((r.asked[1] || {}).messages || [])), 'and is told why');
    expect(!r.said.some((m) => !m.content && !(m.karty || []).length && !(m.toolCalls || []).length), 'no empty bubble in the conversation');
    // the service could not parse the cut call and hands it over as text — not an answer for the user
    for (const leak of ['<tool_call>\n{"name": "draft_text", "arguments": {"text": "Zpráva o st', '{"name":"draft_text","parameters":{"text":"Zpráva o st', '[Tool: draft_text]\n{"text":"Zpráva o st']) {
      r = await B.turn([{ cut: true, content: leak }, { content: 'Kratší odpověď.' }], 'Napiš zprávu');
      expect(r.asked.length === 2 && /Kratší odpověď/.test(r.text) && !/draft_text|Zpráva o st/.test(r.text), `half a call written as text is not shown ("${leak.slice(0, 14).replace(/\n/g, ' ')}…" → "${r.text.slice(0, 60)}")`);
    }
    r = await B.turn([{ cut: true }, { cut: true }, { cut: true }, { cut: true }], 'Napiš zprávu');
    expect(r.status === 200 && r.asked.length === 2 && /se to neuložilo/.test(r.text), `twice nothing → a sentence, not an error (${r.status}, ${r.asked.length} calls)`);

    // S4-11: a thinking model that returned nothing — the log holds the length of its reasoning, never the text
    await B.turn([{ thinking: 'Uživatel píše, že paní Dvořáková dluží 84 000 Kč.' }, { content: 'Dobře.' }], 'Kdo dluží?');
    let logs = [];
    await H.waitFor(async () => { const l = await B.api('GET', '/api/logs?perPage=200&sort=-created', undefined, B.SU); logs = (l.json || {}).items || []; return logs.some((x) => /prázdná odpověď modelu/.test(x.message)); }, { timeout: 15000, popis: 'the record in the log' });
    const rec = logs.find((x) => /prázdná odpověď modelu/.test(x.message));
    expect(!!rec && Number(rec.data.thinkingLen) === 49, `the log holds the length of the reasoning (${rec && JSON.stringify(rec.data).slice(0, 200)})`);
    expect(!/Dvořákov/.test(JSON.stringify(logs)), 'and nowhere its text');
  }

  console.log('== stable tool list: the tools for the next part come with the message ==');
  {
    await B.provider('openai');
    const r = await B.turn([half('draft_text', { kind: 'note', title: 'Zápis', text: long('Bod', 60) }), call('draft_text', { kind: 'note', title: 'Zápis', text: 'První část.' }),
      call('update_document', { document: 'Zápis', text: 'Druhá část.', append: true }), { content: 'Zápis je hotový.' }], 'Sepiš dlouhý přehled');
    const told = lastTold(r.asked[1] || {});
    expect(/length limit/.test(told) && /"name":"update_document"/.test(told), 'the description of the tool is a part of the message');
    expect(JSON.stringify(offered(r.asked[0])) === JSON.stringify(offered(r.asked[1])), 'the list of tools itself did not change');
    expect(r.asked.length === 4 && ((await B.docs()).find((d) => d.title === 'Zápis') || {}).text === 'První část.\n\nDruhá část.', `both parts are in the document (${r.asked.length} calls)`);
    const p = await B.turn([half('create_page', { title: 'Přehled', brief: 'přehled stavby', content: long('Obsah', 90) }), { content: 'Kratší.' }], 'Ahoj');
    const toldP = lastTold(p.asked[1] || {});
    expect(/length limit/.test(toldP) && /"name":"create_page"/.test(toldP) && p.asked.length === 2, `a tool the model does not have: the reason and its description together (${p.asked.length} calls)`);
    const cutTwice = { cut: true, calls: [{ name: 'open_tools', args: { group: 'nastaveni' } }, { name: 'draft_text', raw: '{"kind":"note","text":"Popis stře' }] };
    const q = await B.turn([cutTwice, cutTwice, cutTwice], 'Ahoj');
    expect(q.asked.length === 2 && /se to neuložilo/.test(q.text), `two cut replies end the turn here too (${q.asked.length} calls, "${q.text.slice(0, 60)}")`);
  }
});
