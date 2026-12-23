import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import ErrorBoundary from '@/components/ErrorBoundary'
import '@/index.css'
import { i18nReady } from '@/i18n'
import { initTheme } from '@/lib/theme'
import { installBackLayers } from '@/lib/backLayers'
import { isNativeShell } from '@/lib/nativeShell'
import { isDesktopShell } from '@/lib/shell'

initTheme()
// before the router mounts: our popstate listener must run first (lib/backLayers.js — back closes what is open)
installBackLayers()

// Service worker = podmínka pro „přidat na plochu" a offline čtení posledního
// přehledu. Registruje se AŽ po načtení, aby nesoupeřil o linku s prvním
// vykreslením. Na LAN přes http (mimo secure context) se prostě nespustí —
// klik-test mobilu proto dělat přes HTTPS doménu, ne přes IP.
// Viz [[reference-flowmap-secure-context-apis]].
// Nativní chování obalu (back button, resume refetch, zrcadlení session,
// lokální notifikace) — vše v lib/nativeApp.js. Dynamický import → samostatný
// chunk, web si ho nikdy nestáhne.
if (isNativeShell()) {
  import('@/lib/nativeApp')
    .then((m) => m.initNativeApp())
    .catch(() => { /* bez nativních vychytávek appka funguje dál */ });
}

// Aplikace pro Windows (product/desktop): uložení rozdělané mapy před zavřením a klik
// na upozornění Windows — lib/desktopApp.js, taky samostatný chunk.
if (isDesktopShell()) {
  import('@/lib/desktopApp')
    .then((m) => m.initDesktopApp())
    .catch(() => { /* okno funguje i bez napojení (jako se starším serverem) */ });
}

// Po nasazení nové verze serveru zmizí staré soubory stránky a líně načítaný kus
// (dialog, editor mapy) skončí chybou. Obnovit stránku, ať se načte nová verze —
// jednou za 30 s, aby skutečně rozbitý soubor nevyrobil smyčku obnovování.
window.addEventListener('vite:preloadError', (e) => {
  try {
    const posledne = Number(sessionStorage.getItem('kb-preload-reload') || 0);
    if (Date.now() - posledne < 30000) return;
    sessionStorage.setItem('kb-preload-reload', String(Date.now()));
  } catch { /* bez sessionStorage radši neobnovovat */ return; }
  e.preventDefault();
  window.location.reload();
});

// V nativním obalu (Capacitor) se SW neregistruje: assets jsou v APK a jeho
// cache-first by po aktualizaci appky servírovala starý frontend. V aplikaci pro
// Windows taky ne: při výpadku serveru by servíroval starou stránku z mezipaměti
// místo hlášky aplikace „server neodpovídá“ (rám ho navíc blokuje i u starších verzí).
if (!isNativeShell() && !isDesktopShell() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* bez SW appka funguje dál */ });
  });
}

// Boot-gate: první render až s načteným jazykovým balíkem (katalogy nejsou
// ve vstupním bundlu — lite dieta). Žádný Suspense/flash, jen krátké čekání
// na jeden malý chunk; motiv (initTheme výš) je aplikovaný okamžitě.
const vykresli = () => {
  ReactDOM.createRoot(document.getElementById('root')).render(
    <ErrorBoundary><App /></ErrorBoundary>
  )
}
// .catch je tu POVINNÝ: první render nově čeká na stažení jazykového balíku,
// a když se nestáhne (stará PWA cache po nasazení, výpadek sítě), bez tohohle
// se nevykreslí VŮBEC NIC — bílá stránka místo aplikace. Raději appka
// s klíči místo překladů než prázdno. (nález revize 4. 8. 2026)
i18nReady.catch((e) => { console.error('jazykový balík se nenačetl', e); }).then(vykresli)
