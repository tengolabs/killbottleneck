// PICTURE OF THE DAY ALWAYS GOES (Richard 14 Dec 2026: "a picture should always go, even during an image outage —
// something drawn before"). Docker-free check of the instance's own pictures (self-host with its own image service):
//   - mailContent.artFallback: another mood of the same day → the newest earlier picture of the same mood → the
//     newest earlier picture of any mood; never a later day; only server banners named sumar:<day>:<mood>
//   - obrazky.uklid: banners older than 30 days go, except the newest finished picture of each mood
// The gateway (cloud) does the same in mail_art_fallback / mail_art_prune — cloud/tests/brana-mail-art.sh.
//
// Spuštění: node product/tests/obrazek-dne-nahrada-unit.js
const path = require('path');
global.__hooks = path.join(__dirname, '..', 'server', 'pb_hooks');
global.$os = { getenv: () => '' };
const C = require(path.join(global.__hooks, 'mailContent.js'));
const O = require(path.join(global.__hooks, 'obrazky.js'));

let pass = 0, fail = 0;
const expect = (ok, msg) => { if (ok) { pass++; console.log('  ✅ ' + msg); } else { fail++; console.log('  ❌ ' + msg); } };

const dniZpet = (n) => new Date(Date.now() - n * 86400000).toISOString().replace('T', ' ');
let seq = 0;
// a fake ai_images record: title, created n days ago, stav
const obr = (title, dni, stav) => ({ id: 'r' + (++seq), title, created: dniZpet(dni), stav: stav || 'hotovo', banner: true,
  getString(k) { return k === 'title' ? this.title : k === 'stav' ? this.stav : ''; } });
// the two filters the code uses, nothing else
const fakeApp = (rows) => {
  const smazane = [];
  return {
    smazane,
    findRecordsByFilter(coll, filter, sort, limit, off, params) {
      let r = rows.filter((x) => !smazane.includes(x) && x.banner && /banner = true/.test(filter));
      if (/stav = 'hotovo'/.test(filter)) r = r.filter((x) => x.stav === 'hotovo');
      if (/created < \{:h\}/.test(filter)) r = r.filter((x) => x.created < params.h);
      r.sort((a, b) => (sort === '-created' ? (a.created < b.created ? 1 : -1) : (a.created < b.created ? -1 : 1)));
      return r.slice(off || 0, (off || 0) + limit);
    },
    delete(rec) { smazane.push(rec); },
  };
};

console.log('== artFallback: order of the substitutes ==');
const D = '2026-12-14';
let a = fakeApp([obr('sumar:2026-12-14:monday', 0), obr('sumar:2026-12-11:calm', 3), obr('sumar:2026-12-09:calm', 5), obr('sumar:2026-12-10:busy', 4)]);
let r = C.artFallback(a, D, 'calm');
expect(r && r.title === 'sumar:2026-12-14:monday', `calm missing today → today's picture of another mood (${r && r.title})`);
a = fakeApp([obr('sumar:2026-12-11:calm', 3), obr('sumar:2026-12-09:calm', 5), obr('sumar:2026-12-12:busy', 2)]);
r = C.artFallback(a, D, 'calm');
expect(r && r.title === 'sumar:2026-12-11:calm', `nothing today → the newest earlier calm, not an older one, not a newer busy (${r && r.title})`);
a = fakeApp([obr('sumar:2026-12-09:calm', 5), obr('sumar:2026-12-12:busy', 2)]);
r = C.artFallback(a, D, 'weekly');
expect(r && r.title === 'sumar:2026-12-12:busy', `no weekly anywhere → the newest earlier picture of any mood (${r && r.title})`);
a = fakeApp([obr('sumar:2026-12-15:calm', 0), obr('sumar:2026-12-15:busy', 0)]);
expect(C.artFallback(a, D, 'calm') === null, 'a later day is never used (an instance a time zone ahead)');
a = fakeApp([obr('sumar:2026-12-13:calm', 1, 'chyba'), obr('moje fotka', 1), obr('sumar:2026-12-13:calm:x', 1)]);
expect(C.artFallback(a, D, 'calm') === null, 'unfinished drawings and other names are not pictures of the day');
expect(C.artFallback(fakeApp([]), D, 'calm') === null, 'nothing drawn ever → no picture (the mail goes without one)');
a = fakeApp([obr('sumar:2026-12-14:calm', 0), obr('sumar:2026-12-13:calm', 1)]);
r = C.artFallback(a, D, 'calm');
expect(r && r.title === 'sumar:2026-12-13:calm', `same mood today is not a substitute for itself — the caller asks for it first (${r && r.title})`);

console.log('== uklid: older than 30 days goes, the newest of each mood stays ==');
const stare = {
  calm40: obr('sumar:2026-11-04:calm', 40), calm29: obr('sumar:2026-11-15:calm', 29),
  weekly45: obr('sumar:2026-10-30:weekly', 45),
  catchup50: obr('sumar:2026-10-25:catchup', 50), catchup45: obr('sumar:2026-10-30:catchup', 45),
  chyba60: obr('sumar:2026-10-15:monday', 60, 'chyba'),
};
a = fakeApp(Object.values(stare));
O.uklid(a);
const pryc = (k) => a.smazane.includes(stare[k]);
expect(pryc('calm40') && !pryc('calm29'), 'a 40-day-old calm goes when a newer calm exists; the 29-day-old one stays');
expect(!pryc('weekly45'), 'a 45-day-old weekly stays — it is the newest weekly');
expect(pryc('catchup50') && !pryc('catchup45'), 'of two old catchups the older goes, the newest stays');
expect(pryc('chyba60'), 'an old unfinished drawing is not kept (nothing to fall back on)');

console.log(`\n${fail ? '🔴' : '🟢'} OBRAZEK-DNE-NAHRADA-UNIT PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
