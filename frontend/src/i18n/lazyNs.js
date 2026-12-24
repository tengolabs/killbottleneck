import { useEffect, useState } from 'react';
import i18n from 'i18next';

// Líně načítané namespace MIMO jazykový balík (cs.js/en.js). Důvod: lite dieta
// — jazykový balík se celý veze i do /lite (jeden chunk po jazycích, viz
// index.js) a texty košíku/fakturace/účtu tam nemají co dělat; právě ony
// přelily lite přes rozpočet 480 kB (lite-bundle.js, 8. 8. 2026).
// Načítají se OBA jazyky najednou (pár kB) — přepnutí jazyka pak nemusí nic
// dotahovat a loadLanguage v index.js o těchhle ns nemusí vědět.
const LOADERS = {
  // dotazník účelu instance — jen první admin, jednou; dialog se načítá líně
  // (PurposeGate) a jeho texty do lite balíčku nepatří (strop 500 kB, 25. 8. 2026)
  ucel: {
    cs: () => import('./cs/ucel.json'),
    en: () => import('./en/ucel.json'),
  },
  // „Připoj svého AI agenta" — dialog po prvním přihlášení + položka v menu; líně
  // ze stejného důvodu (AgentSetupGate, strop lite 500 kB)
  agent: {
    cs: () => import('./cs/agent.json'),
    en: () => import('./en/agent.json'),
  },
  // Stránky asistenta (14. 10. 2026) — texty panelu Stránek a okna /stranka/:id; líně, aby asistent.json (jede i do lite) nerostl
  stranky: {
    cs: () => import('./cs/stranky.json'),
    en: () => import('./en/stranky.json'),
  },
  // Kancelář (1. 11. 2026) — formulář „Nový dokument“ v panelu; líně ze stejného důvodu jako stranky (lite 543/560 kB)
  kancelar: {
    cs: () => import('./cs/kancelar.json'),
    en: () => import('./en/kancelar.json'),
  },
  billing: {
    cs: () => import('./cs/billing.json'),
    en: () => import('./en/billing.json'),
  },
  // texty stránky Správa organizace — vidí je jen admin a správce struktury,
  // v lite nemají co dělat. ⚠️ Lite má rozpočet 490 kB a je PŘESNĚ na prahu:
  // pár delších vět v hlavním jazykovém balíku ho shodilo už dvakrát
  // (18. 8. 2026). Nové texty správcovské stránky patří sem, ne do auth.json.
  admin: {
    cs: () => import('./cs/admin.json'),
    en: () => import('./en/admin.json'),
  },
  // texty automatizačních pravidel — jen v plném editoru mapy (builder, přehled,
  // šablony), lite je nemá kde použít; mimo jazykový balík kvůli lite dietě
  // (přetáhly by lite přes rozpočet, lite-bundle.js 14. 8. 2026)
  rules: {
    cs: () => import('./cs/rules.json'),
    en: () => import('./en/rules.json'),
  },
  // texty lišty formátování popisu — jen v editaci uzlu a úkolu, lite je nemá
  // kde použít. ⚠️ Do editor.json patřit NEMOHOU: ten se veze do lite celý
  // a rezerva do stropu je ~1 kB (lite-bundle.js, 18. 8. 2026).
  popis: {
    cs: () => import('./cs/popis.json'),
    en: () => import('./en/popis.json'),
  },
  // hromadná úprava označených cílů — jen v plném editoru mapy (lite plátno
  // vůbec nemá, ReactFlow se do něj neveze), takže do editor.json nepatří:
  // ten jde do lite celý a rezerva do stropu je ~1 kB (lite-bundle.js).
  hromadne: {
    cs: () => import('./cs/hromadne.json'),
    en: () => import('./en/hromadne.json'),
  },
  // životopis cíle (kdo kdy co změnil) — otevírá se až v okně cíle, ze stejného
  // důvodu jako hromadné akce mimo jazykový balík
  historie: {
    cs: () => import('./cs/historie.json'),
    en: () => import('./en/historie.json'),
  },
  // texty detekce úzkých hrdel (Bottleneck Analytics, Antigravity 9/2026) —
  // jen plný editor mapy, /tasks a /organizace; do common.json NEPATŘÍ,
  // ten se veze do lite a rozpočet je přesně na prahu (lite-bundle 1. 9. 2026)
  bottleneck: {
    cs: () => import('./cs/bottleneck.json'),
    en: () => import('./en/bottleneck.json'),
  },
  // „Uspořádat podle…" (řazení podcílů v mapě, 5. 9. 2026) — jen plný editor
  // mapy (lite plátno nemá), takže do editor.json nepatří: ten se veze do lite
  // celý a rezerva do stropu je ~1 kB (lite-bundle.js)
  usporadat: {
    cs: () => import('./cs/usporadat.json'),
    en: () => import('./en/usporadat.json'),
  },
  // přehled Organizace (admin + manager) — plná stránka na počítači, v lite
  // není (rozhodnutí 25. 8. 2026), takže do jazykového balíku nepatří
  organizace: {
    cs: () => import('./cs/organizace.json'),
    en: () => import('./en/organizace.json'),
  },
  // kalendář na stránce Úkoly (Měsíc/Týden/Agenda, přetažení termínu s
  // potvrzením, 7. 9. 2026) — jen plná stránka /tasks, lite ho nemá; do
  // tasks.json nepatří, ten se veze do lite celý (strop hlídá lite-bundle.js)
  kalendar: {
    cs: () => import('./cs/kalendar.json'),
    en: () => import('./en/kalendar.json'),
  },
  // AI chat na boku (13. 9. 2026) — texty mimo jazykový balík kvůli rozpočtu lite
  // (lite-bundle.js); v lite se načtou až s panelem po klepnutí (4. 10. 2026)
  asistent: {
    cs: () => import('./cs/asistent.json'),
    en: () => import('./en/asistent.json'),
  },
  // Relax (14. 10. 2026): vrstva s akváriem / úlem a odpočtem — líný chunk components/relax, texty s ním
  relax: {
    cs: () => import('./cs/relax.json'),
    en: () => import('./en/relax.json'),
  },
  // Brain training zone (9 Nov 2026) — lazy chunk components/brain, texts travel with it
  brain: {
    cs: () => import('./cs/brain.json'),
    en: () => import('./en/brain.json'),
  },
  // Confirmations and "Undo" notices (lib/confirmUndo.js): the question before what cannot be taken back
  // and the sentence after an action. Outside the language pack — the lite bundle is at its limit and asks
  // only inside the assistant panel, which is a lazy chunk itself.
  confirm: {
    cs: () => import('./cs/confirm.json'),
    en: () => import('./en/confirm.json'),
  },
  // The Everyday view ("Základ", Dec 2026) — a lazy chunk of its own (/base); its texts travel with it.
  // The names of the three levels are in lite.json (the switch is in the full app and in Focus too).
  base: {
    cs: () => import('./cs/base.json'),
    en: () => import('./en/base.json'),
  },
};
const nactene = new Set();

export async function ensureNs(ns) {
  if (nactene.has(ns) || !LOADERS[ns]) return;
  const [cs, en] = await Promise.all([LOADERS[ns].cs(), LOADERS[ns].en()]);
  i18n.addResourceBundle('cs', ns, cs.default, true, true);
  i18n.addResourceBundle('en', ns, en.default, true, true);
  nactene.add(ns);
}

// Hook pro komponenty: vrátí true, až je namespace v paměti (do té doby
// komponenta nevykresluje — bliknutí klíčů místo textů je horší než frame
// čekání na pár kB).
export function useLazyNs(ns) {
  const [ready, setReady] = useState(nactene.has(ns));
  useEffect(() => {
    let zivy = true;
    // padlý chunk (starý index.html po nasazení) → komponenta se přesto ukáže
    // (klíče místo textů); trvale prázdná stránka je horší
    ensureNs(ns).then(() => { if (zivy) setReady(true); }, (e) => { console.warn('lazyNs', ns, e); if (zivy) setReady(true); });
    return () => { zivy = false; };
  }, [ns]);
  return ready;
}
