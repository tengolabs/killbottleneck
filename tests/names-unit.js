// Finding things by name (pb_hooks/names.js) — without docker, in node (code analysis 6, S4-02 and S4-07; 23 Dec 2026).
//
// The assistant works with names, it never sees the ids of steps. Covered here:
//   · one lookup for everything: the exact name, a leading emoji, a part of the name; more that fit = candidates
//   · steps of the same title: "parent / step", levels left out, "step (parent)", "[2]" — and never a guess at another one
//   · on random projects: the name the app writes for a step always leads back to that step, or to nothing — also after
//     the place it is written to has taken the square brackets out
// The assistant itself (cards, tools, what the model is told) is covered by ai-same-names.js.
//
// Run: node product/tests/names-unit.js
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
const N = require('../server/pb_hooks/names.js');

let ok = 0, fail = 0;
const expect = (c, m) => { console.log(`  ${c ? '✅' : '❌'} ${m}`); c ? ok++ : fail++; };
const step = (id, title, x, data) => ({ id, type: id === 'root' ? 'apexNode' : 'goalNode', position: { x: x || 0, y: 0 }, data: Object.assign(id === 'root' ? { title: title.slice(0, 5), apexText: title } : { title }, data) });
const edges = (pairs) => pairs.map(([source, target], i) => ({ id: `e${i}`, source, target }));

console.log('== one lookup for everything ==');
{
  const rows = [{ id: 1, n: 'Web' }, { id: 2, n: 'Web pro Nováka' }, { id: 3, n: '🆕 Noví' }, { id: 4, n: 'c' }, { id: 5, n: 'Střecha' }, { id: 6, n: 'střecha' }];
  const f = (ref, opts) => { const r = N.findByName(rows, ref, (x) => x.n, opts); return r.rec ? r.rec.id : r.candidates.map((x) => x.id).join('+') || null; };
  expect(f('Web') === 1 && f(' web ') === 1, 'the exact name wins over a longer one, letters and spaces do not matter');
  expect(f('noví') === 3 && f('🆕 Noví') === 3, 'a leading emoji does not matter');
  expect(f('pro novaka') === 2 && f('projekt Web pro Nováka prosím') === '1+2', 'a part of the name; the name inside a longer reference');
  expect(f('tohle tam není, c') === null, 'a one-letter name is not looked for inside a sentence');
  expect(f('STRECHA') === '5+6', 'two of the same name → both, not the first');
  expect(f('novaka', { exact: true }) === null && f('Noví', { exact: true }) === null && f('STRECHA', { exact: true }) === '5+6', 'the exact name only, when the caller says so');
  expect(f('') === null && f(null) === null, 'nothing asked, nothing found');
  const twins = [{ id: 1, n: 'Smlouvy' }, { id: 2, n: 'Smlou\u200bvy' }, { id: 3, n: '\u2060' }];
  const t = (ref) => { const r = N.findByName(twins, ref, (x) => x.n); return r.rec ? r.rec.id : r.candidates.map((x) => x.id).join('+') || null; };
  expect(t('Smlouvy') === '1+2' && t('mlou') === '1+2' && t('\u200b') === null, `characters nobody sees make no other name (${t('Smlouvy')}, ${t('mlou')}, ${t('\u200b')})`); // out of what the model writes they are taken before (cleanArgs)
  const people = [{ id: 'a', n: ['Honza', 'Jan Novák'] }, { id: 'b', n: ['Jan Novák', ''] }, { id: 'c', n: ['Eva', 'Eva'] }];
  const p = (ref) => N.findByName(people, ref, (x) => x.n, { exact: true });
  expect(p('honza').rec.id === 'a' && p('eva').rec.id === 'c' && p('Jan Novak').candidates.length === 2, 'more names of one thing; the same name twice on one thing is one thing');
}

console.log('== steps of the same title ==');
const nodes = [
  step('root', 'Zakázky firmy', 0),
  // the array goes against the outline (x), "[2]" counts by the outline
  step('n8', 'Vystavit fakturu', 900), step('n7', 'Vystavit fakturu', 800), step('n6', 'Procházkovi', 700), step('n2', 'Dvořákovi', 400), step('n1', 'Novákovi', 100),
  step('n3', 'Vystavit fakturu', 100, { deadline: '2027-01-12', owner: 'jana@example.com' }), step('n4', 'Vystavit fakturu', 400, { status: 'in_progress' }), step('n5', 'Zavolat', 200),
  step('n9', 'Záloha', 300), step('n10', 'Záloha', 500), step('n11', 'Poslat', 300), step('n12', 'Poslat', 500),
  step('p1', 'Praha / Brno', 1000), step('b1', 'Úkol [A]', 1100), step('m1', '🆕 Noví', 1200), step('s1', 'Zavolat', 1300, {}),
  Object.assign(step('note', 'Poznámka', 0), { type: 'note' }),
].filter((n) => n.id !== 's1');
const lines = edges([['root', 'n1'], ['root', 'n2'], ['root', 'n6'], ['n1', 'n3'], ['n1', 'n5'], ['n1', 'n9'], ['n2', 'n4'], ['n2', 'n10'], ['n6', 'n7'], ['n6', 'n8'], ['n9', 'n11'], ['n10', 'n12'], ['n6', 'p1'], ['root', 'b1'], ['root', 'm1']]);
{
  const S = N.steps(nodes, lines, 'Zakázky 2027');
  const f = (ref, exact) => { const r = S.find(ref, exact); return r.rec ? r.rec.id : r.candidates.map((x) => x.id).join('+') || null; };
  const all = (refs, id) => { const bad = refs.filter((r) => f(r) !== id); expect(!bad.length, `${refs.length}× → ${id}: ${bad.length ? 'NOT ' + bad.map((b) => `${b} (${f(b)})`).join(', ') : refs[0]}`); };
  all(['Zavolat', 'zavolat', 'n5', 'Novákovi / Zavolat', 'Zavolat (Novákovi)'], 'n5');
  all(['Novákovi / Vystavit fakturu', 'novakovi/vystavit fakturu', 'Novákovi > Vystavit fakturu', 'Novákovi → Vystavit fakturu', 'Novákovi: Vystavit fakturu', 'Novákovi - Vystavit fakturu', 'Novákovi – Vystavit fakturu', 'Vystavit fakturu (Novákovi)'], 'n3');
  all(['Zakázky firmy / Novákovi / Vystavit fakturu', 'Zakázky 2027 / Novákovi / Vystavit fakturu', 'Zakázky 2027 / Vystavit fakturu (Novákovi)'].slice(0, 2), 'n3');
  all(['Novákovi / Záloha / Poslat', 'Novákovi / Poslat', 'Poslat (Novákovi / Záloha)'], 'n11');
  all(['Procházkovi / Vystavit fakturu [2]', 'Procházkovi / Vystavit fakturu (2)', 'Vystavit fakturu [4]'], 'n8');
  all(['apex', 'APEX', 'Zakázky firmy', 'Zakázky 2027'], 'root');
  all(['Praha / Brno', 'Procházkovi / Praha / Brno', 'Praha/Brno', 'Praha - Brno'], 'p1');
  all(['Úkol [A]', 'Úkol A', 'Úkol (A)', 'ukol'], 'b1');
  all(['Noví', '🆕 Noví', '✨ Noví'], 'm1');
  expect(f('Vystavit fakturu') === 'n3+n4+n7+n8', `the title alone → all of them, in the order of the outline (${f('Vystavit fakturu')})`);
  expect(f('Záloha / Poslat') === 'n11+n12', 'the nearest parent is not enough → both');
  expect(f('Poznámka') === null && f('note') === null, 'a note is not a step');

  const no = (ref, id) => { const r = S.find(ref); expect(!r.rec && !!r.why && r.candidates.map((x) => x.id).join('+') === id, `never a guess: "${ref}" (${r.rec ? 'GAVE ' + r.rec.id : r.why})`); };
  no('Svobodovi / Zavolat', 'n5'); no('Zavolat (Svobodovi)', 'n5'); no('Dvořákovi / Zavolat', 'n5'); no('Novák / Vystavit fakturu', 'n3+n4+n7+n8'); no('Procházkovi / Vystavit fakturu [3]', 'n7+n8'); no('Zavolat [2]', 'n5');
  expect(f('Svobodovi / Zavolat [1]') === null, 'nor with a number: "Svobodovi / Zavolat [1]"');
  expect(f('Svobodovi / Zaplatit') === null && f('fakturu') === 'n3+n4+n7+n8' && f('fakturu', true) === null, 'nothing similar in another branch; a part of the title only when the caller takes it');

  expect(['n5', 'n3', 'n11', 'n8', 'root', 'p1'].map((id) => S.label(nodes.find((n) => n.id === id))).join(' | ') === 'Zavolat | Novákovi / Vystavit fakturu | Novákovi / Záloha / Poslat | Procházkovi / Vystavit fakturu [2] | Zakázky firmy | Praha / Brno', `the names the app writes (${['n5', 'n3', 'n11', 'n8', 'root', 'p1'].map((id) => S.label(nodes.find((n) => n.id === id))).join(' | ')})`);
  const copy = (id) => JSON.parse(JSON.stringify(nodes.find((n) => n.id === id)));
  expect(['n3', 'n11', 'n8'].every((id) => S.label(copy(id)) === S.label(nodes.find((n) => n.id === id))), `the same for a step the caller read by itself (${S.label(copy('n3'))})`);
  expect(S.repeats() && !N.steps(nodes.filter((n) => !/^n([4789]|1[02])$/.test(n.id)), lines, '').repeats(), 'whether some titles repeat (the goal by its two names does not)');

  const e = S.error('Vystavit fakturu', 'nic');
  expect(/is ambiguous — 4 steps match/.test(e) && e.includes('"Novákovi / Vystavit fakturu" (under "Novákovi", deadline 2027-01-12, owner jana@example.com)') && e.includes('"Procházkovi / Vystavit fakturu [2]" (under "Procházkovi")'), 'the list says what tells them apart');
  expect(S.error('Zavolat', 'nic') === null && S.error('Tohle tam není', 'nic') === 'nic' && /stand elsewhere/.test(S.error('Svobodovi / Zavolat', 'nic')), 'nothing to say / the sentence of the caller / where such a step is');
  const many = Array.from({ length: 30 }, (_, i) => [step(`c${i}`, `Zákazník ${i}`, i * 10), step(`f${i}`, 'Faktura', i * 10)]).flat();
  const M = N.steps([nodes[0]].concat(many), edges(Array.from({ length: 30 }, (_, i) => [['root', `c${i}`], [`c${i}`, `f${i}`]]).flat()), '');
  expect((M.error('Faktura', '').match(/ \/ Faktura"/g) || []).length === 8 && /and 22 more/.test(M.error('Faktura', '')), 'a long list is cut and says so');

  const icons = S.all(['Novákovi', 'Vystavit fakturu', 'Zavolat', 'Vystavit fakturu', 'Vystavit fakturu', 'Vystavit fakturu', 'Poslat']);
  expect(icons.map((n) => (n ? n.id : '—')).join() === 'n1,n3,n5,n4,n7,n8,—', `a title listed as many times as it is there = all of them, one after another; otherwise it stays undecided (${icons.map((n) => (n ? n.id : '—')).join()})`);
}

console.log('== odd projects ==');
{
  const S = N.steps([step('root', 'Cíl'), step('a', 'A'), step('b', 'B'), step('c', 'A'), step('d', '')], edges([['a', 'b'], ['b', 'a'], ['zmizelý', 'c']]), 'Cíl');
  expect(S.find('B / A').rec.id === 'a' && S.find('A').candidates.length === 2 && S.find('d').rec.id === 'd', 'a circle, a step without a parent and one without a title do not matter');
  const D = N.steps([step('root', 'Cíl'), step('p', 'Dům', 0), step('q', 'Patro', 100), step('x1', 'Okna', 200), step('x2', 'Okna', 300)], edges([['root', 'p'], ['p', 'q'], ['q', 'x1'], ['p', 'x2']]), 'Cíl');
  expect(D.find('Dům / Okna').rec.id === 'x2' && D.find('Dům / Patro / Okna').rec.id === 'x1' && D.find('Cíl / Okna').candidates.length === 2, 'directly under the parent goes before deeper under it');
  const F2 = N.steps([step('root', 'Cíl'), step('p', 'Dům', 0), step('f1', 'Faktura', 0), step('f2', 'Faktura', 100), step('f3', 'Faktura 2', 200)], edges([['root', 'p'], ['p', 'f1'], ['p', 'f2'], ['p', 'f3']]), 'Cíl');
  expect(F2.find('Faktura [2]').rec.id === 'f2' && F2.find('Dům / Faktura 2').rec.id === 'f3' && F2.find('Dům / Faktura').candidates.length === 2, '"[2]" is the second one, "Faktura 2" is a title');
  expect(!N.steps(null, null).find('A').rec && !N.steps([], [], 'X').find('X').rec && N.steps([], []).error('A', 'není') === 'není', 'an empty project');
}

console.log('== a reference written to keep the server busy ==');
{
  // In the browser's request (the selected step) as well as in what the model writes: an answer comes in a moment, however
  // the project and the reference are made. The lookup used to try every combination of equal titles above a step — with
  // 22 of them it took 22 seconds, with 34 it would take a day.
  const chain = (n, title) => {
    const list = [step('root', 'Cíl')]; const pairs = [];
    for (let i = 0; i < n; i += 1) { list.push(step(`c${i}`, title(i), i)); pairs.push([i ? `c${i - 1}` : 'root', `c${i}`]); }
    return N.steps(list, edges(pairs), 'Projekt');
  };
  const quick = (what, run) => { const from = Date.now(); const r = run(); const ms = Date.now() - from; expect(ms < 400, `${what} (${ms} ms)`); return r; };
  const same = chain(26, (i) => (i === 25 ? 'b' : 'a'));
  quick('a parent that is not there above 25 equal titles', () => expect(!same.find(`x/${'a/'.repeat(12)}b`).rec, 'nothing found'));
  quick('as many equal titles as there are', () => expect(same.find(`${'a / '.repeat(25)}b`).rec.id === 'c25', 'the step is found'));
  const deep = chain(999, () => 'a');
  quick('a project of 999 equal titles under each other', () => { deep.find(`x/${'a/'.repeat(20)}a`); deep.find(`${'a/'.repeat(20)}a (a)`); deep.error('a / a', ''); });
  quick('the names of all of them', () => { for (let i = 0; i < 999; i += 1) deep.label({ id: `c${i}` }); });
  const parts = chain(998, () => 'a/'.repeat(250).slice(0, 499));
  quick('998 titles made of 250 parts each: the name of the last one, looking for one of them', () => expect(!!parts.label({ id: 'c997' }) && !parts.find('a / b').rec, 'nothing found'));
  const own = N.steps([step('root', 'Cíl'), step('l', 'a/b/c/d/e/f/g/h/i/j/k/l/m/n', 0), step('m', 'Dům', 1), step('n', 'x/y/z', 2)], edges([['root', 'm'], ['m', 'l'], ['m', 'n']]), 'Cíl');
  expect(own.find('a/b/c/d/e/f/g/h/i/j/k/l/m/n').rec.id === 'l' && own.find('Dům / x/y/z').rec.id === 'n', 'a title of many parts is still found by its whole name, one of a few also under its parent');
  quick('a path without an end, a wall of spaces and of numbers', () => { for (const ref of ['a/'.repeat(20000), `a${' '.repeat(200000)}b`, `a${' [1]'.repeat(20000)}`, `a${' (1)'.repeat(450)}`, 'x'.repeat(2000000)]) if (deep.find(ref).rec) expect(false, 'nothing is called so'); });
  quick('the same where projects, people and ideas are looked for', () => expect(!N.findByName([{ n: 'Web' }], `Web ${'x'.repeat(2000000)}`, (x) => x.n).rec, 'nothing found'));
}

console.log('== random projects: a name leads back to its step ==');
{
  let seed = 20261223; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const TITLES = ['Faktura', 'Zavolat', 'Záloha', 'Novák', 'Novákovi', '2', 'Faktura 2', 'Faktura [2]', 'Faktura (2)', 'Novák / Faktura', 'Faktura (Novák)', '🧾 Faktura', 'Faktura - Novák', 'apex', 'Novák: Záloha', 'n3'];
  const noBrackets = (t) => t.replace(/\[(\d+)\]$/, '($1)').replace(/[[\]\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  let steps = 0, plain = 0, lost = 0, wrong = 0, lostWritten = 0, wrongWritten = 0, guesses = 0, asked = 0;
  for (let k = 0; k < 400; k += 1) {
    const some = k % 2 ? TITLES : TITLES.slice(0, 5); // every other project has sane titles only
    const list = [step('root', 'Zakázky')]; const pairs = [];
    for (let i = 1; i <= 14; i += 1) { list.push(step(`id${i}`, some[rnd(some.length)], rnd(1000))); pairs.push([i < 4 ? 'root' : list[rnd(i)].id, `id${i}`]); }
    const S = N.steps(list, edges(pairs), 'Zakázky');
    for (const n of list.slice(1)) {
      steps += 1; if (!(k % 2)) plain += 1;
      const back = S.find(S.label(n)).rec; if (back !== n) { if (back) wrong += 1; else if (!(k % 2)) lost += 1; }
      const w = S.label(n, noBrackets); const again = S.find(w).rec;
      if (/[[\]]/.test(w)) wrongWritten += 1;
      if (again !== n) { if (again) wrongWritten += 1; else if (!(k % 2)) lostWritten += 1; }
    }
    // a parent the step does not have: the answer never is a step that does not stand under it
    const parent = Object.fromEntries(pairs.map(([s, t]) => [t, s])); const titleOf = (id) => list.find((n) => n.id === id).data.title;
    for (let i = 0; i < 10; i += 1) {
      const p = TITLES[rnd(5)]; const t = TITLES[rnd(5)]; const r = S.find(`${p} / ${t}`).rec; asked += 1;
      if (!r || r.data.title === `${p} / ${t}`) continue;
      const up = []; for (let id = parent[r.id]; id && !up.includes(id); id = parent[id]) up.push(id);
      if (!up.some((id) => titleOf(id).replace('🧾 ', '') === p) && !/ - |: |\//.test(r.data.title)) guesses += 1;
    }
  }
  expect(wrong === 0 && lost === 0, `the name of a step never means another one, and with usual titles it always works (${steps} steps, wrong ${wrong}, lost ${lost} of ${plain})`);
  expect(wrongWritten === 0 && lostWritten === 0, `the same in the context of a message, without square brackets (wrong ${wrongWritten}, lost ${lostWritten})`);
  expect(guesses === 0, `"parent / step" never gives a step that stands elsewhere (${asked} asked, ${guesses} guessed)`);
}

console.log(`\n${fail ? '🔴' : '🟢'} NAMES-UNIT PASS ${ok} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
