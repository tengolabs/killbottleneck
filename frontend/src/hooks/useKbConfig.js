import { useState, useEffect } from 'react';
import { pb } from '@/api/pb';

// /api/kb/config — JEDEN loader pro celou aplikaci (analýza kódu 27. 8. 2026, F2-03:
// 17 nezávislých míst, na jedno načtení Home až 6 GET na tentýž endpoint, tři
// hooky se třemi strategiemi cache). Vzor = `base44.org.get`: sdílí se ROZPRACOVANÝ
// slib, chyba se nedrží (příště se zkusí znovu), zápisy, které config mění,
// volají `invalidateKbConfig()` a všechny přihlášené komponenty se překreslí.
//
// ⚠️ Cache je jen v paměti (ne localStorage) a část odpovědi závisí na
// přihlášení (`purpose` jen s e.auth) — AuthContext ji zahazuje při přihlášení
// i odhlášení, stejně jako `org.forget()`.
let slib = null;
let cached = null;
const listeners = new Set();

function publish(cfg) {
  if (cached && JSON.stringify(cached) === JSON.stringify(cfg)) return; // asked again, nothing new → nothing is redrawn
  cached = cfg;
  for (const fn of listeners) fn(cfg);
}

// Slib s aktuálním configem; `fresh: true` obejde cache (ruční obnova).
export function loadKbConfig({ fresh = false } = {}) {
  if (fresh || !slib) {
    // `p` vs `slib`: starší odpověď (např. nepřihlášený dotaz z Login před forgetKbConfig,
    // nebo GET rozběhnutý před invalidateKbConfig) nesmí přepsat novější cache ani
    // probudit posluchače zastaralým stavem (nález panelu 28. 8. 2026).
    const p = pb.send('/api/kb/config', { method: 'GET' })
      .then((cfg) => { if (slib === p) publish(cfg || {}); return cfg || {}; })
      .catch((err) => { if (slib === p) slib = null; throw err; });
    slib = p;
  }
  return slib;
}

// Po zápisu, který config mění (účel, registrace, AI nastavení, odhlášení):
// zahodí cache a rovnou načte znovu — komponenty dostanou nový stav bez reloadu.
export function invalidateKbConfig() {
  slib = null;
  cached = null;
  return loadKbConfig().catch(() => null);
}

// The lock of a hosted instance changes under an open app: a trial runs out, the provider unlocks it after the
// payment (a person confirms it, so possibly hours later). The app read the config once, so until a reload it went
// on refusing what the server had long allowed and offered "Pay by card" again (code analysis 6, F4-01). A trial or
// a locked instance therefore asks again on every return to the app, any other hosted one only when the live channel
// reconnects (= the server has restarted; api/pb.js). An own server never asks twice — there is nothing to change.
const RECHECK_GAP_MS = 5000;
let askedAt = 0;
let planned = 0;
function recheck(ev) {
  const waits = cached?.trial_until || cached?.subscription_ended;
  if (planned || document.hidden || !(waits || (cached?.hosted && ev.type === 'kb-native-resume'))) return;
  // several signals at once are one question; one that comes too early is asked at the end of the gap, not dropped
  planned = setTimeout(() => {
    planned = 0;
    askedAt = Date.now();
    loadKbConfig({ fresh: true }).catch(() => { /* offline → what we know stays */ });
  }, Math.max(0, askedAt + RECHECK_GAP_MS - Date.now()));
}
// `visibilitychange` bubbles to the window; `focus` covers a payment made in another window next to this one
if (typeof window !== 'undefined') ['visibilitychange', 'focus', 'kb-native-resume'].forEach((n) => window.addEventListener(n, recheck));

// Jen zapomenout (odhlášení) — bez dalšího dotazu.
export function forgetKbConfig() {
  slib = null;
  cached = null;
}

// { config, error } — config je null, dokud nedorazí (nebo při chybě, pak error=true).
// `aktivni=false` = neptat se (lazy sekce).
export function useKbConfig(aktivni = true) {
  const [config, setConfig] = useState(cached);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!aktivni) return undefined;
    let zivy = true;
    listeners.add(setConfig);
    loadKbConfig()
      .then((c) => { if (zivy) { setConfig(c); setError(false); } })
      .catch(() => { if (zivy) setError(true); });
    return () => { zivy = false; listeners.delete(setConfig); };
  }, [aktivni]);
  return { config, error };
}
