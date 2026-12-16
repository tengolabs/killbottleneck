// Události (kalendář s časem, účastníky a připomínkou) a připomínky k uzlům —
// volání /api/kb/events*, /api/kb/node-reminders*. Samostatný malý modul (ne v
// api/kb.js) ze stejného důvodu jako asistentApi.js: kb.js se veze do lite a
// rezerva do stropu lite-bundle.js je pár kB. Zápis jde JEN routami (kolekce
// mají create/update/delete rule = null); čtení má klient i přes RLS, aby
// fungoval realtime v kalendáři.
import { kbSend } from '@/api/kbSend';
import { pb } from '@/api/pb';

export const listUdalosti = (from, to) => {
  const q = new URLSearchParams();
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const s = q.toString();
  return kbSend(`/api/kb/events${s ? `?${s}` : ''}`, { method: 'GET' });
};
export const ulozUdalost = (body) => kbSend('/api/kb/events/save', { body });
// sdílené kalendáře (týmový kalendář, 14. 10. 2026): firemní / zasedačka / nepřítomnosti;
// zakládá a mění jen správce/manažer (routa to hlídá), seznam vidí každý člen
export const listKalendare = () => kbSend('/api/kb/calendars', { method: 'GET' });
export const ulozKalendar = (body) => kbSend('/api/kb/calendars/save', { body });
// smazání i s událostmi (správce/manažer); archivace = ulozKalendar({ id, archived: true })
export const smazKalendar = (id) => kbSend('/api/kb/calendars/delete', { body: { id } });
// rozhodnutí o nepřítomnosti (schvalování zapnuté na kalendáři) — správce/manažer
export const rozhodniNepritomnost = (id, decision, note) => kbSend('/api/kb/events/decide', { body: { id, decision, note: note || '' } });
export const listKdoJePryc = (from, to) => {
  const q = new URLSearchParams();
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const s = q.toString();
  return kbSend(`/api/kb/away${s ? `?${s}` : ''}`, { method: 'GET' });
};
export const smazUdalost = (id) => kbSend('/api/kb/events/delete', { body: { id } });
// celá série (události založené najednou z jedné pozvánky) — jen ty, které smím měnit
export const smazSerii = (series) => kbSend('/api/kb/events/delete-series', { body: { series } });
// pozvaný se odebere sám (vlastník maže)
export const opustUdalost = (id) => kbSend('/api/kb/events/leave', { body: { id } });

// připomínky k uzlům přihlášeného (RLS = jen moje) — pro ikonu zvonečku v kalendáři
// a sekci v detailu uzlu; zápis přes routu (upsert: jedna na uzel)
export const listPripominkyUzlu = (mapId, nodeId) => {
  const q = new URLSearchParams();
  if (mapId) q.set('map', mapId);
  if (nodeId) q.set('node_id', nodeId);
  const s = q.toString();
  return kbSend(`/api/kb/node-reminders${s ? `?${s}` : ''}`, { method: 'GET' });
};
export const ulozPripominkuUzlu = (body) => kbSend('/api/kb/node-reminders/save', { body });
export const smazPripominkuUzlu = (id) => kbSend('/api/kb/node-reminders/delete', { body: { id } });

// realtime: kolekce jsou čitelné přes RLS → PocketBase pošle změny mých
// (a sdílených) záznamů; vrací funkci pro odhlášení
// `topic` = '*' (the whole collection) or the id of one record; `options` = options of the
// subscription (e.g. { fields: 'id' }). The ONE place that subscribes to the live channel.
// After the subscriptions settle, the client's whole list is sent once more: with a subscribe and an unsubscribe close
// together (a screen remounting while the page loads) the server could end up with an older list — My day then never
// heard about ideas again until F5 (functional check 16. 12. 2026, ui-myday failed 1 run in 3–5). The last word on the
// server is then always what this client really listens to. Cheap: one request a second at most, only after a change.
let potvrditTimer = 0;
function potvrditOdbery() {
  clearTimeout(potvrditTimer);
  potvrditTimer = setTimeout(() => {
    try { if (pb.realtime.isConnected) pb.realtime.submitSubscriptions().catch(() => {}); } catch { /* the next change tries again */ }
  }, 1000);
}

export function sledujKolekci(nazev, cb, topic = '*', options) {
  let unsub = null;
  let zivy = true;
  pb.collection(nazev).subscribe(topic, cb, options).then((u) => { if (zivy) { unsub = u; potvrditOdbery(); } else u().then(potvrditOdbery, () => {}); }).catch(() => {});
  return () => { zivy = false; if (unsub) Promise.resolve(unsub()).then(potvrditOdbery, () => {}); };
}
