import { useCallback, useEffect, useRef, useState } from 'react';
import { chat as chatApi, chatPotvrdit, chatPredehrat, chatOprav, chatDetail, chatSeznam, chatSmazat, chatVratit } from '@/api/asistentApi';
import { base44 } from '@/api/base44Client';
import { pb } from '@/api/pb';
import { sledujKolekci } from '@/api/udalosti';
import { refreshAiModes } from '@/hooks/useAiEnabled';
import { nahradPrepis } from '@/lib/prepisZpravy';
import { nactiKlic, ulozKlic, smazKlic } from '@/lib/storageKeys';
import { setSkin, setTheme, hlidejRotaci } from '@/lib/theme';
import { getBuiltinSkin, skinDne, ROTACE_ID } from '@/lib/skins';
import { setLang } from '@/lib/lang';
import { saveMode, MODE_AUTO, MODE_LITE, MODE_FULL } from '@/lib/liteMode';
import { clearBaseVisit, LEVEL_PATH } from '@/lib/uiLevel';
import { KLIC_CITELNOST, platnyStupen } from '@/lib/citelnost';
import { KLIC_ZAMEK } from '@/lib/alignStyles';
import { serverReason } from '@/lib/serverReason';
import { notifyFailure } from '@/lib/notifyFailure';
import i18next from 'i18next';

// Logika rozhovoru chatu na boku — v líném chunku panelu (ne v hlavním balíku).
// Aktivní rozhovor (kb-chat-id) a model (kb-chat-model) přežívají v localStorage,
// zprávy jsou na serveru (ai_chats), takže přemontování panelu (přepnutí
// jazyka) nic neztratí kromě rozepsaného textu.
const KEY_CHAT = 'kb-chat-id';
const KEY_MODEL = 'kb-chat-model';

// Karty z odpovědi, které se projeví v prohlížeči: skin a světlý/tmavý režim.
// Server už skin_id uložil; tady se jen aplikuje (SkinDialog dělá totéž).
// Karta skinu visí na TÉ zprávě asistenta, která nástroj zavolala — v jednom
// kole jich může být víc (nástroj → dopověď), proto se projde celý poslední tah.
// Každá karta se projeví JEDNOU (aplikovane = klíče už projevených karet) a vrácená (Vrátit) už nikdy:
// dřív se při každém potvrzení další karty v témže tahu znovu aplikovaly všechny karty nastavení od poslední
// zprávy uživatele, takže Vrátit u jazyka a potvrzení pozvánky vrátilo UI do angličtiny, zatímco účet byl česky
// (panel 4. 10. 2026).
// scéna z nástroje start_relax (chat.js enum) → id scény v aplikaci
const SCENA_Z_KARTY = { aquarium: 'akvarium', beehive: 'ul', ants: 'mraveniste' };
const klicKarty = (dto, mi, ki, k) => `${(dto && dto.id) || ''}:${k.id || `${mi}:${ki}:${k.type}:${k.co || ''}`}`;
function projevKarty(dto, patchUser, klient, aplikovane) {
  const msgs = (dto && dto.messages) || [];
  const odUser = msgs.map((m) => m.role).lastIndexOf('user');
  const karty = [];
  msgs.forEach((m, mi) => { if (mi > odUser && m.role === 'assistant') (m.karty || []).forEach((k, ki) => karty.push([k, klicKarty(dto, mi, ki, k)])); });
  for (const [k, klic] of karty) {
    if (k.vraceno) continue;
    let projev = null;
    if (k.type === 'skin') {
      // ROTACE_ID ('daily') = rotace (každý den jiný vestavěný skin); konkrétní skin rotaci vypíná (server to už uložil)
      if (k.skin_id === ROTACE_ID) projev = () => { setSkin(skinDne()); hlidejRotaci({ skin_rotace: true }); if (patchUser) patchUser({ skin_rotace: true }); };
      else {
        const s = getBuiltinSkin(k.skin_id);
        if (s) projev = () => { setSkin(s); hlidejRotaci(null); if (patchUser) patchUser({ skin_id: k.skin_id, skin_rotace: false }); };
      }
    } else if (k.type === 'theme') {
      projev = () => setTheme(k.theme === 'dark' ? 'dark' : 'light');
    } else if (k.type === 'relax') {
      // nástroj start_relax (14. 10. 2026): pauzu spustí prohlížeč (AsistentContext.spustRelax přes klient z panelu)
      projev = () => { if (klient && klient.spustRelax) klient.spustRelax({ minut: k.minutes, scena: SCENA_Z_KARTY[k.scene] }); };
    } else if (k.type === 'nastaveni') {
      projev = () => aplikujKlienta(k, patchUser, klient);
    } else if (k.type === 'akce' && k.stav === 'hotovo' && k.odkaz && k.odkaz.type === 'nastaveni' && !k.odkaz.vraceno) {
      // nastavení, které šlo přes kartu (jazyk, režim e-mailů, vypnutí upozornění, přepnutí do lite): výsledek visí na kartě akce
      projev = () => aplikujKlienta(k.odkaz, patchUser, klient);
    }
    if (!projev) continue; // karta „ceka“ se nezapisuje — projeví se až po Ano
    if (aplikovane) { if (aplikovane.has(klic)) continue; aplikovane.add(klic); }
    projev();
  }
}
// Nastavení z karty `nastaveni` (3. 10. 2026): serverová pole už server uložil (jen se propíší do uživatele
// v paměti), klientské předvolby (motiv, zjednodušené zobrazení, čitelnost) se ukládají TADY do prohlížeče.
// `hodnota` přebíjí k.hodnota (Vrátit = tatáž cesta s předchozí hodnotou). klient = { navigate } z panelu.
export function aplikujKlienta(k, patchUser, klient, hodnota) {
  const v = hodnota !== undefined ? hodnota : k.hodnota;
  const pu = (f) => { if (patchUser) patchUser(f); };
  switch (k.co) {
    case 'language': setLang(v === 'en' ? 'en' : 'cs'); pu({ language: v === 'en' ? 'en' : 'cs' }); break;
    case 'theme': setTheme(v === 'dark' ? 'dark' : 'light'); break;
    case 'mode':
      saveMode(v === 'lite' ? MODE_LITE : v === 'full' ? MODE_FULL : MODE_AUTO);
      // přepnutí zobrazení se má projevit hned (karta mění obrazovku a uživatel ji potvrdil);
      // asistent je od 4. 10. 2026 v obou zobrazeních
      if (klient && klient.navigate) {
        if (v === 'lite') klient.navigate('/lite');
        else if (v === 'full' && /^\/(lite|light)(\/|$)/.test(window.location.pathname)) klient.navigate('/');
      }
      break;
    case 'level': {
      // The account's view (Dec 2026): the server wrote it (Undo writes it from here). The browser opens it the way
      // the level switch does (lib/uiLevel.js switchLevel): the device follows the account, Focus included.
      const lv = v === 'base' || v === 'full' ? v : '';
      if (lv) saveMode(MODE_AUTO);
      clearBaseVisit();
      // The account, then the screen: "/" picks the view from the account (App.jsx HomeOrLite). React renders both
      // updates together (tests/ui-base-asistent.js: Expert opens and stays — also checked without forcing the order).
      if (patchUser) patchUser({ ui_level: lv });
      if (klient && klient.navigate) klient.navigate(lv ? LEVEL_PATH[lv] : '/');
      break;
    }
    case 'readability':
      ulozKlic(KLIC_CITELNOST, platnyStupen(v));
      try { window.dispatchEvent(new Event('kb-citelnost-changed')); } catch { /* SSR/test */ }
      break;
    case 'align_lock': { const z = !v || v === 'none' ? '' : v; ulozKlic(KLIC_ZAMEK, z); pu({ align_lock: z }); break; }
    case 'full_name': pu({ full_name: v || '' }); break;
    case 'display_name': pu({ name: v || '' }); break;
    case 'notify_email_mode': pu({ notify_email_mode: v || '' }); break;
    case 'notify': pu({ notify_prefs: hodnota !== undefined ? hodnota : (k.prefs || {}) }); break;
    default: break;
  }
}
// Pole účtu, která musí při Vrátit zapsat prohlížeč (server už původní hodnotu přepsal); null = jen prohlížeč
export function poleProVraceni(k) {
  const p = k.predchozi;
  switch (k.co) {
    case 'language': return { language: p === 'en' ? 'en' : 'cs' };
    case 'align_lock': return { align_lock: !p || p === 'none' ? '' : p };
    case 'full_name': return { full_name: p || '' };
    case 'display_name': return { name: p || '' };
    case 'notify_email_mode': return { notify_email_mode: p || '' };
    case 'level': return { ui_level: p === 'base' || p === 'full' ? p : '' };
    case 'notify': return { notify_prefs: k.predchozi_prefs || {} };
    default: return null;
  }
}
// Potvrzená akce změnila mapu → otevřený editor si ji slije hned
// (useMapAutosave poslouchá kb-map-changed), ne až za 45 s hlídání na pozadí.
function ohlasZmenuMapy(dto) {
  const msgs = (dto && dto.messages) || [];
  const odUser = msgs.map((m) => m.role).lastIndexOf('user');
  const karty = msgs.slice(odUser + 1).flatMap((m) => m.karty || []);
  const zmenene = karty.filter((k) => (k.type === 'akce' && k.stav === 'hotovo') || k.type === 'vysledek');
  // Zásobník nápadů: add_idea (karta napad) přidá položku, potvrzené add_idea_to_map /
  // create_project_from_ideas (karta vysledek) ji z něj odeberou → panel zásobníku
  // (useBufferNodes) se má načíst znovu. Dřív ukazoval starý seznam až do reloadu,
  // takže „Uloženo do zásobníku“ vypadalo jako lež (13. 9. 2026).
  const zasobnik = karty.some((k) => k.type === 'napad') || zmenene.length > 0;
  if (zasobnik) { try { window.dispatchEvent(new CustomEvent('kb-buffer-changed')); } catch { /* SSR/test */ } }
  if (!zmenene.length) return;
  try { window.dispatchEvent(new CustomEvent('kb-map-changed', { detail: { mapIds: zmenene.map((k) => (k.odkaz && k.odkaz.map_id) || k.map_id).filter(Boolean) } })); } catch { /* SSR/test */ }
}
const prevedChybu = (e) => {
  // výpadek (síť, 5xx, vypršení) → hned se zeptat serveru na zdraví AI: když je dole, panel ukáže pruh výpadku
  // teď, ne až po pravidelném doptání (19. 10. 2026). Zdravá AI = nic se nezmění, jen jeden levný dotaz.
  if (e && (e.isTimeout || !e.status || e.status >= 500)) refreshAiModes();
  if (e && e.isTimeout) return 'timeout';
  // no answer at all (connection down, server unreachable) — not "the assistant did not respond"
  if (e && !e.status) return 'offline';
  // vyčerpaná týdenní kvóta kreditů organizace: server říká komu a kolik → ukázat jeho text
  if (e && e.status === 429 && e.response && e.response.code === 'ai_kvota' && e.response.error) return e.response.error;
  // 'rate' = hodinový strop (ai_rate). Jiné 429 mají vlastní text ze serveru — měsíční limit přepisu u brány,
  // strop zkušebky — a „hodinový strop“ by u nich lhal (panel 1. 10. 2026); 429 bez textu (proxy) = rate
  if (e && e.status === 429 && !(e.response && e.response.error && e.response.code !== 'ai_rate')) return 'rate';
  return serverReason(e) || 'generic'; // never PocketBase's own English sentence
};

export function useAsistentChat({ open, klient }) {
  const klientRef = useRef(klient); // { navigate } — projevení karet nastavení (přechod do /lite)
  klientRef.current = klient;
  const aplikovane = useRef(new Set()); // klíče karet, které se v prohlížeči už projevily (viz projevKarty)
  const [chatId, setChatIdState] = useState(() => nactiKlic(KEY_CHAT) || '');
  const [chat, setChat] = useState(null);      // DTO ze serveru {id,title,messages,pending,model}
  const chatNow = useRef(null);
  chatNow.current = chat;
  const [seznam, setSeznam] = useState([]);
  const [seznamError, setSeznamError] = useState(null);
  const [loading, setLoading] = useState(false);
  // Průběh tahu (5. 10. 2026): server během tahu píše do ai_chat_prubeh (jeden záznam na uživatele), co právě dělá;
  // odběr přes PocketBase realtime jen po dobu tahu. null = nic neběží. Text skládá panel (textPrubehu).
  const [prubeh, setPrubeh] = useState(null);
  useEffect(() => {
    if (!loading) { setPrubeh(null); return undefined; }
    let zivyOdber = true;
    // the transcript of a voice memo comes in the progress as soon as it is ready (server/chat.js, faze "prepsano"):
    // it stays in the waiting bubble — the later progress no longer carries it — until the reply brings the whole one
    const prepsano = (stav) => {
      if (!stav || typeof stav.prepis !== 'string' || !stav.prepis || !stav.tah) return;
      setChat((c) => {
        const ms = (c && c.messages) || [];
        const i = ms.length - 1;
        // only the transcript of THIS memo: the demo shares one account (and its progress record) among visitors
        if (i < 0 || !ms[i].docasna || !ms[i].hlas || ms[i].hlas.tah !== stav.tah || ms[i].hlasPrepis) return c;
        return { ...c, messages: [...ms.slice(0, i), { ...ms[i], hlasPrepis: stav.prepis }] };
      });
    };
    const prijmi = (e) => { if (zivyOdber && e && e.record) { setPrubeh(e.record.stav || null); prepsano(e.record.stav); } };
    const unsub = sledujKolekci('ai_chat_prubeh', prijmi);
    // stav zapsaný ještě před navázáním odběru (rychlý první nástroj) → jednorázově dočíst
    pb.collection('ai_chat_prubeh').getList(1, 1).then((r) => { const z = r && r.items && r.items[0]; if (zivyOdber && z && z.stav) { setPrubeh((p) => p || z.stav); prepsano(z.stav); } }).catch(() => {});
    return () => { zivyOdber = false; unsub(); };
  }, [loading]);
  const [error, setError] = useState(null);
  const [model, setModelState] = useState(() => nactiKlic(KEY_MODEL) || '');
  const zivy = useRef(true);
  useEffect(() => () => { zivy.current = false; }, []);
  // právě otevřený rozhovor — odpověď na potvrzení / opravu, která dorazí po přepnutí jinam, se nesmí vykreslit
  // do cizího rozhovoru (panel by ukazoval rozhovor A s id rozhovoru B a další zpráva by šla do B)
  const aktualni = useRef(chatId);
  aktualni.current = chatId;
  // The same for a reply: it takes tens of seconds, and whoever opened another conversation or started a new one meanwhile
  // must not be pulled back — their next message would go to the old one (code analysis 6, F3-03). Compared by the number
  // of openings: a new conversation has no id before its first reply, and none after "New" either. The id decides for a
  // person who went away and came back.
  const openings = useRef(0);
  const onScreen = (opening, id) => openings.current === opening || (!!id && aktualni.current === id);
  // messages of a turn that ended in a conversation no longer on screen ([] after an error) — the panel takes them from here
  const elsewhere = useRef(null);

  const setModel = useCallback((m) => {
    setModelState(m || '');
    if (m) ulozKlic(KEY_MODEL, m); else smazKlic(KEY_MODEL);
  }, []);
  const setChatId = useCallback((id) => {
    setChatIdState(id || '');
    if (id) ulozKlic(KEY_CHAT, id); else smazKlic(KEY_CHAT);
  }, []);
  const nactiSeznam = useCallback(async () => {
    // a list that did not load is not "no conversations yet" — the panel says so (x2-3)
    try { const r = await chatSeznam(); if (zivy.current) { setSeznam(r.chats || []); setSeznamError(null); } } catch (e) { if (zivy.current) setSeznamError(e || true); }
  }, []);
  // ponechChybu: znovunačtení rozhovoru PO chybě (zpráva neodešla, karta se nepotvrdila) nesmí smazat hlášku, která
  // právě říká proč — dřív ji smazalo hned, takže v rozběhnutém rozhovoru zpráva jen beze slova zmizela
  // Returns the loaded conversation, or null when it could not be loaded.
  const otevriChat = useCallback(async (id, ponechChybu) => {
    const opening = ponechChybu ? -1 : (openings.current += 1); // a re-read after an error is not an opening
    if (!ponechChybu) setError(null);
    if (!id) { setChat(null); setChatId(''); return null; }
    try {
      const r = await chatDetail(id);
      if (!zivy.current) return null;
      if (onScreen(opening, id)) { setChat(r.chat); setChatId(r.chat.id); }
      return r.chat;
    } catch (e) {
      // Only a conversation the server says is deleted / not mine starts clean. A request that
      // failed (connection down, 5xx) says nothing about the conversation: it stays in the panel
      // with its id — the panel used to "forget" it (and `kb-chat-id`) after a short outage and
      // the next message went to a new conversation without history (code analysis 4, F2-01).
      if (!onScreen(opening, id)) return null;
      if (e && (e.status === 404 || e.status === 403)) { setChat(null); setChatId(''); }
      else if (!ponechChybu && zivy.current) setError(prevedChybu(e));
      return null;
    }
  }, [setChatId]);

  // po otevření obnovit poslední rozhovor (jen jednou; zavřený panel nic nestahuje)
  const nacteno = useRef(false);
  useEffect(() => {
    if (!open || nacteno.current) return;
    nacteno.current = true;
    if (chatId) otevriChat(chatId);
  }, [open, chatId, otevriChat]);
  // seznam rozhovorů hned (i zavřený panel: ouško podle něj ví, jestli dnes
  // ranní porada už byla) — jeden levný dotaz
  useEffect(() => { nactiSeznam(); }, [nactiSeznam]);

  // Průvodce (ranní porada / rozbor projektu) = vždy NOVÝ rozhovor s režimem;
  // zprávu za uživatele složí server (kickoff), target = mapa/uzel z kontextu.
  const zacniRezim = useCallback(async (mode, target, context, patchUser) => {
    if (loading) return;
    const opening = (openings.current += 1);
    setError(null);
    setLoading(true);
    setChat(null); setChatId('');
    try {
      const r = await chatApi({ mode, target: target || {}, message: '', context: context || {}, model: model || undefined });
      if (!zivy.current) return;
      // what the reply did (a theme, the relax break…) takes effect also for somebody who has moved to another conversation
      projevKarty(r.chat, patchUser, klientRef.current, aplikovane.current);
      if (!onScreen(opening, r.chat.id)) { elsewhere.current = r.chat.messages || []; nactiSeznam(); return; }
      setChat(r.chat); setChatId(r.chat.id);
      nactiSeznam();
    } catch (e) {
      if (!zivy.current) return;
      const chyba = prevedChybu(e);
      if (onScreen(opening)) setError(chyba); else elsewhere.current = [];
    } finally {
      if (zivy.current) setLoading(false);
    }
  }, [loading, model, nactiSeznam, setChatId]);

  // obrazek = { base64, nahled, nahledMime } z lib/obrazek.pripravObrazek (volitelné).
  // Vrací { ok, vratit }: vratit = server zprávu NEZPRACOVAL (vadný obrázek, vypnuté čtení, přepis
  // selhal, brzda) → panel vrátí obrázek i text do políčka. Po jiné chybě (timeout, pád smyčky až
  // po přepisu) je zpráva na serveru už uložená — vrácení by vedlo ke zdvojenému tahu (checkup 16. 9.).
  // pdf = { name, pages, strany:[{page,text}] } z lib/pdf.nactiPdf (volitelné) — serveru jde JEN text,
  // soubor zůstává v prohlížeči (panel ho drží pro kartu opravy).
  // hlas = { base64, s } z Hlasovka.jsx (1. 10. 2026) — nahrávka jde serveru jen k přepisu, neukládá se
  const send = useCallback(async (text, context, patchUser, obrazek, pdf, hlas) => {
    const t = String(text || '').trim();
    if ((!t && !obrazek && !pdf && !hlas) || loading) return { ok: false, vratit: false };
    // how many of the person's messages the conversation holds now — after a failed request
    // this tells whether the server has stored the new one after all
    const userCount = (c) => ((c && c.messages) || []).filter((m) => m.role === 'user' && !m.docasna).length;
    const predOdeslanim = userCount(chatNow.current);
    const baselineKnown = !!chatNow.current || !chatId; // the conversation was loaded (or is a new one)
    const opening = openings.current;
    setError(null);
    setLoading(true);
    // optimisticky ukázat zprávu hned; server ji uloží i při chybě modelu
    const docasna = { role: 'user', content: t, ts: new Date().toISOString(), docasna: true };
    if (obrazek && obrazek.nahled) docasna.obrazek = { nahled: obrazek.nahled, mime: obrazek.nahledMime };
    if (pdf) docasna.pdf = { name: pdf.name, pages: pdf.pages };
    // a random turn id pairs the early transcript in the progress record with this memo (see prepsano above)
    const tah = hlas ? Math.random().toString(36).slice(2, 14).padEnd(6, '0') : '';
    if (hlas) docasna.hlas = { s: hlas.s || 0, tah };
    setChat((c) => ({ ...(c || { id: chatId, title: '', pending: [] }), messages: [...((c && c.messages) || []), docasna] }));
    const obr = obrazek ? { image_base64: obrazek.base64, nahled_base64: obrazek.nahled || undefined } : {};
    if (pdf) { obr.pdf_text = pdf.strany; obr.pdf_name = pdf.name; obr.pdf_pages = pdf.pages; }
    if (hlas) { obr.audio_base64 = hlas.base64; obr.audio_s = hlas.s || 0; obr.audio_tah = tah; }
    try {
      let r;
      try {
        r = await chatApi({ chat_id: chatId || undefined, message: t, context: context || {}, model: model || undefined, ...obr });
      } catch (e) {
        // rozhovor už na serveru není (smazaný jinde) → NEZTRATIT zprávu: poslat ji
        // do nového rozhovoru a říct to (dřív server tiše založil nový a historie
        // „zmizela“ bez vysvětlení, 13. 9. 2026)
        if (!(e && e.status === 404 && chatId)) throw e;
        if (onScreen(opening, chatId)) setChatId('');
        r = await chatApi({ message: t, context: context || {}, model: model || undefined, ...obr });
        if (zivy.current && onScreen(opening)) setError('lost');
      }
      if (!zivy.current) return { ok: true, vratit: false };
      projevKarty(r.chat, patchUser, klientRef.current, aplikovane.current);
      ohlasZmenuMapy(r.chat);
      if (!onScreen(opening, r.chat.id)) { elsewhere.current = r.chat.messages || []; nactiSeznam(); return { ok: true, vratit: false }; }
      setChat(r.chat); setChatId(r.chat.id);
      nactiSeznam();
      chatPredehrat({ chat_id: r.chat.id, context: context || {} }).catch(() => {}); // rozjezd: druhý model si načte historii, než uživatel dopíše
      return { ok: true, vratit: false };
    } catch (e) {
      const kod = e && e.response && e.response.code;
      // Hlasovka: nahrávka zůstane k opakování VŽDY, když ji server neuložil do rozhovoru — přepis selhal, nebyla
      // v ní řeč, brána odmítla, ale i výpadek sítě, chyba proxy (413/502/504) nebo vypršení času. Jen když server
      // řekne `ulozeno` (přepis je v rozhovoru, selhal až model), nahrávka potřeba není — poslala by se podruhé.
      // Obrázek / PDF: jako dosud jen při odmítnutí vstupu (jinak mohly být zpracované).
      // chat_busy (409): the conversation is still answering another request (second tab, retry) — the server took
      // nothing, so the text and the attachment go back to the input and the server's sentence is shown.
      const ulozeno = !!(e && e.response && e.response.ulozeno);
      // A refusal (any 4xx: 400, 402 subscription, 403, 409 busy, 413, 422, 429 cap / quota) comes BEFORE the message
      // is stored — unless the server says `ulozeno` — so the text goes back to the input (F2-02; until then only
      // attachments were returned and a plain text message vanished from the field and the screen).
      const odmitnuto = !!(e && !e.isTimeout && !ulozeno && ((e.status >= 400 && e.status < 500 && e.status !== 408) || kod === 'chat_busy' || kod === 'ai_vision' || String(kod || '').startsWith('ai_hlas')));
      // No answer at all (connection down — F2-01): whether the server got the message is unknown until the
      // conversation can be read again; see below.
      const bezOdpovedi = !!(e && !e.status && !e.isTimeout);
      let nezpracovano = hlas ? !ulozeno : odmitnuto;
      if (!zivy.current) return { ok: false, vratit: nezpracovano || bezOdpovedi };
      const chyba = prevedChybu(e);
      const here = onScreen(opening, chatId);
      if (!here) elsewhere.current = [];
      if (here || nezpracovano) setError(chyba); // elsewhere only together with the text that goes back to the input
      if (chatId) {
        const nacteny = await otevriChat(chatId, true);
        if (!zivy.current) return { ok: false, vratit: nezpracovano || bezOdpovedi };
        // connection lost: still down → the request most likely never left, the text goes back; back up again →
        // the server's copy decides (the message is there = it was stored, do not offer it a second time)
        // Without a loaded copy to count against (the panel opened during the outage) the count says
        // nothing: the message is stored only if the last one of the person's messages is this text.
        if (bezOdpovedi) {
          if (!nacteny) nezpracovano = true;
          else if (baselineKnown) nezpracovano = userCount(nacteny) <= predOdeslanim;
          else {
            const mine = (nacteny.messages || []).filter((m) => m.role === 'user');
            const last = mine[mine.length - 1];
            nezpracovano = !(t && last && String(last.content || '').trim() === t);
          }
        }
        // the conversation could not be re-read: keep it as it was, only without the bubble of a message that is
        // back in the input
        if (!nacteny && nezpracovano) setChat((c) => (c ? { ...c, messages: (c.messages || []).filter((m) => !m.docasna) } : c));
      } else {
        if (bezOdpovedi) nezpracovano = true;
        if (nezpracovano) setChat((c) => (c && !c.id ? null : c)); // nový rozhovor se nezaložil → pryč s dočasnou bublinou
        else if (obrazek || pdf || hlas || !here) nactiSeznam(); // mohl vzniknout na serveru — ať je v historii
      }
      if (bezOdpovedi && nezpracovano && zivy.current) setError('offlineSend');
      return { ok: false, vratit: nezpracovano, zaneprazdneno: kod === 'chat_busy' };
    } finally {
      if (zivy.current) setLoading(false);
    }
  }, [chatId, loading, model, otevriChat, nactiSeznam, setChatId]);

  // vysledek = výsledek akce vykonané prohlížečem (oprava PDF: {provedeno, nenalezeno, chyba}) — jen u karet s `klient`
  // actionId = jedno id, nebo pole id („Provést vše" — jedna žádost, model dopoví jednou)
  const potvrd = useCallback(async (actionId, ok, context, patchUser, vysledek) => {
    if (!chatId || loading) return;
    setError(null);
    setLoading(true);
    try {
      const ktere = Array.isArray(actionId) ? { action_ids: actionId } : { action_id: actionId };
      const r = await chatPotvrdit({ chat_id: chatId, ...ktere, ok: !!ok, context: context || {}, model: model || undefined, ...(vysledek ? { vysledek } : {}) });
      if (!zivy.current) return;
      ohlasZmenuMapy(r.chat); // změna v mapě platí, i když uživatel mezitím otevřel jiný rozhovor
      projevKarty(r.chat, patchUser, klientRef.current, aplikovane.current);
      if (aktualni.current !== chatId) { elsewhere.current = r.chat.messages || []; nactiSeznam(); return; }
      setChat(r.chat);
      chatPredehrat({ chat_id: chatId, context: context || {} }).catch(() => {}); // rozjezd (po potvrzení se historie změnila)
    } catch (e) {
      if (!zivy.current) return;
      if (aktualni.current !== chatId) { elsewhere.current = []; return; }
      setError(prevedChybu(e));
      otevriChat(chatId, true);
    } finally {
      if (zivy.current) setLoading(false);
    }
  }, [chatId, loading, model, otevriChat, nactiSeznam]);

  // Vrátit u karty nastavení: tatáž cesta s předchozí hodnotou; serverová pole zapíše prohlížeč (vzor persistSkin).
  // Karta se označí `vraceno` (už se znovu neprojeví, tlačítko zmizí); když zápis na server selže, vrátí false
  // a panel to řekne — dřív se chyba spolkla a prohlížeč byl vrácený, účet ne.
  const vratNastaveni = useCallback(async (karta, patchUser, userId) => {
    const predchozi = karta.co === 'notify' ? (karta.predchozi_prefs || {}) : (karta.predchozi || '');
    const stejna = (k) => k === karta || (karta.id && k.id === karta.id);
    setChat((c) => (!c ? c : { ...c, messages: (c.messages || []).map((m) => (!m.karty ? m : { ...m, karty: m.karty.map((k) => (stejna(k) ? { ...k, vraceno: true } : (k.odkaz && stejna(k.odkaz) ? { ...k, odkaz: { ...k.odkaz, vraceno: true } } : k))) })) }));
    // server: karta je vrácená (přežije přemontování aplikace při změně jazyka — Router key = jazyk)
    let ok = true;
    if (karta.id && chatId) { try { await chatVratit({ chat_id: chatId, karta_id: karta.id }); } catch { ok = false; } }
    const pole = poleProVraceni(karta);
    if (pole && userId) { try { await base44.entities.User.update(userId, pole); } catch { ok = false; } }
    // až nakonec: změna jazyka přemontuje aplikaci a rozhovor se načte znovu ze serveru — ten už kartu zná jako vrácenou
    aplikujKlienta(karta, patchUser, klientRef.current, predchozi);
    return ok;
  }, [chatId]);

  // Oprava přepisu POSLEDNÍ hlasovky / fotky (tužka v bublině, 1. 10. 2026): server nahradí text pod značkou, zahodí
  // odpověď a nepotvrzené návrhy z toho tahu a asistent odpoví znovu. Opravený text i zmizelá odpověď jsou vidět hned.
  const oprav = useCallback(async (text, context, patchUser) => {
    const t = String(text || '').trim();
    if (!t || !chatId || loading) return false;
    setError(null);
    setLoading(true);
    setChat((c) => {
      const msgs = (c && c.messages) || [];
      const i = msgs.map((m) => m.role).lastIndexOf('user');
      if (i < 0) return c;
      return { ...c, pending: [], lze_opravit: false, messages: [...msgs.slice(0, i), { ...msgs[i], content: nahradPrepis(msgs[i].content, t), opraveno: true }] };
    });
    try {
      const r = await chatOprav({ chat_id: chatId, text: t, context: context || {}, model: model || undefined });
      if (!zivy.current) return true;
      nactiSeznam();
      projevKarty(r.chat, patchUser, klientRef.current, aplikovane.current);
      ohlasZmenuMapy(r.chat);
      if (aktualni.current !== chatId) { elsewhere.current = r.chat.messages || []; return true; } // mezitím otevřen jiný rozhovor — odpověď patří tomu původnímu
      setChat(r.chat);
      return true;
    } catch (e) {
      if (!zivy.current) return false;
      if (aktualni.current !== chatId) { elsewhere.current = []; return false; }
      setError(prevedChybu(e));
      otevriChat(chatId, true); // server je směrodatný: buď původní stav (odmítnuto), nebo opravená zpráva bez odpovědi (pád modelu)
      return false;
    } finally {
      if (zivy.current) setLoading(false);
    }
  }, [chatId, loading, model, otevriChat, nactiSeznam]);

  const novy = useCallback(() => { openings.current += 1; setChat(null); setChatId(''); setError(null); }, [setChatId]);
  const smaz = useCallback(async (id) => {
    try {
      await chatSmazat(id);
    } catch (e) {
      // 404 = it is gone already (deleted elsewhere) — the same result; anything else is said (x1-2)
      if (e?.status !== 404) { notifyFailure(i18next.t('common:failure.deleteFailed'), e); nactiSeznam(); return false; }
    }
    if (id === chatId) novy();
    nactiSeznam();
    return true;
  }, [chatId, novy, nactiSeznam]);

  return { chat, chatId, seznam, seznamError, nactiSeznam, loading, prubeh, error, model, setModel, send, potvrd, oprav, novy, smaz, otevriChat, zacniRezim, vratNastaveni, elsewhere };
}
