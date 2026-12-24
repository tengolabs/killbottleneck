// Volba mezi PLNÝM a ZJEDNODUŠENÝM (lite) režimem.
//
// Lite režim se od plného liší tím, co v něm CHYBÍ, ne tím, že je menší:
// jen „co mám dělat" a „co jsem zadal", žádné nastavování. Tvrdé jádro
// (mapa, sdílení, AI, správa) zůstává v plné verzi beze změny.
//
// Pravidlo, které se nesmí porušit: uživatele NIKDY neuvěznit. Na úzkém
// displeji lite naskočí sám, ale přepnutí je vždycky po ruce v obou směrech
// a volba se pamatuje. Právě uvěznění v ořezaném mobilu je to, za co lidi
// nadávají Asaně a Notionu.
//
// Three levels (Dec 2026): Focus (the simplified view, a choice of the DEVICE), Everyday ("Základ",
// /base) and the full app — the last two are a choice of the ACCOUNT (users.ui_level) and travel with
// the person between devices. resolveLevel() is the one place that decides; lib/uiLevel.js switches.
import { nactiKlic, ulozKlic, smazKlic } from '@/lib/storageKeys';

const KEY = 'kb-mode';   // PŘECHOD: starý flowmap-mode se přebere // '' = automaticky podle šířky | 'lite' | 'full'

export const MODE_AUTO = '';
export const MODE_LITE = 'lite';
export const MODE_FULL = 'full';

export const savedMode = () => {
  try {
    // 'light' = starší název téhož režimu (přejmenováno 27. 7. 2026: „light"
    // v rozhraních znamená SVĚTLÝ MOTIV, a ten killBottleneck má taky). Kdo měl volbu
    // uloženou, nesmí o ni přejmenováním přijít.
    const v = nactiKlic(KEY) || MODE_AUTO;
    return v === 'light' ? MODE_LITE : v;
  } catch { return MODE_AUTO; }
};

export const saveMode = (mode) => {
  try {
    if (mode === MODE_AUTO) smazKlic(KEY);
    else ulozKlic(KEY, mode);
  } catch { /* soukromé okno — volba prostě nepřežije */ }
};

// stejný práh jako lib/useMapDirection.js — jeden „tohle je mobil" v celé appce
export const isNarrowScreen = () =>
  typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches;

export const shouldUseLite = () => {
  const m = savedMode();
  if (m === MODE_LITE) return true;
  if (m === MODE_FULL) return false;
  return isNarrowScreen();
};

// The level the person lands in: 'focus' | 'base' | 'full'.
//   Focus switched on on this device → Focus (it is the device's "nothing disturbs me" mode).
//   The account chose Everyday or the full app → that, on every device.
//   No choice on the account (every account until it uses the new switch) → exactly as before.
export const resolveLevel = (user) => {
  const m = savedMode();
  if (m === MODE_LITE) return 'focus';
  const level = user && user.ui_level;
  if (level === 'base' || level === 'full') return level;
  return shouldUseLite() ? 'focus' : 'full';
};
