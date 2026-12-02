import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cisloProjektu } from '@/lib/projectColors';

// Pruh s názvem projektu nad levou lištou ikon (text; klikem přejmenování).
// Čistě prezentační: JSX přesunuto 1:1 z GoalMapEditor (F1-07).
// ⚠️ Číslo projektu (#12) se tu NEPÍŠE — Richard 3. 10. 2026: je to sériové označení pro
// asistenta, API a Archiv, poroste do velkých čísel a u názvu by rušilo („není dominanta“).
// Člověk ho najde jen v nápovědě po najetí na název a v dashboardu projektu.
export default function TitleStrip({ dashboardOpen, railLeft, searchOpen, nazevEditace, canEdit, title, projectNumber, setTitle, setNazevEditace, mapKind = null }) {
  const { t } = useTranslation('editor');
  const cislo = cisloProjektu({ project_number: projectNumber });
  const pred = useRef(title); // the title before the rename started (Esc returns it)
  return (
    <>
        {/* NÁZEV PROJEKTU — volný pruh nad levou lištou ikon (ta začíná na top-16).
            Vlastní řádek unese i dlouhý název, na který se v liště nedostávalo.
            Odsazení zleva kopíruje lištu ikon, ať název neschová vysunutý
            zásobník ani časovač. Od 15. 9. 2026 sedí na stejné výšce LUPA
            (top-4) — pruh jí uhýbá o šířku tlačítka, a když je rozbalené
            hledání, o šířku celého pole. Nad dashboardem ne — ten si název píše sám. */}
        {!dashboardOpen && (
          <div
            style={{ left: railLeft + (searchOpen ? 264 : 48) }}
            className="absolute top-2 z-30 max-w-[min(80vw,60rem)]"
          >
            {/* ⚠️ V KLIDU JE TO TEXT, NE POLE. Široké průhledné `input` přes plátno
                vypadalo stejně, ale polykalo myš: v pruhu 960 × 38 px nešlo chytit
                uzel ani táhnout plátnem, a nic to neprozrazovalo (nález panelu
                /checkup 18. 8. 2026, změřeno — tažení nepohnulo plátnem vůbec).
                Tlačítko se smrskne na šířku textu, takže mrtvá zóna je přesně
                velikost názvu — a tam klik stejně patří, otevírá přejmenování. */}
            {nazevEditace && canEdit ? (
              <input
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => setNazevEditace(false)}
                onFocus={() => { pred.current = title; }}
                onKeyDown={(e) => {
                  // Esc cancels the rename like every other inline field (it used to save it, analysis 5, x4-3)
                  if (e.key === 'Escape') setTitle(pred.current);
                  if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
                }}
                aria-label={t('toolbar.titlePlaceholder')}
                placeholder={t('toolbar.titlePlaceholder')}
                className="w-[min(80vw,60rem)] max-w-full bg-card rounded-lg px-2 py-1 outline-none
                  font-heading text-lg sm:text-xl font-bold tracking-tight border border-input"
              />
            ) : (
              <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => canEdit && setNazevEditace(true)}
                title={cislo ? `${title} (${cislo})` : title}
                className={`block max-w-full truncate rounded-lg px-2 py-1 text-left
                  font-heading text-lg sm:text-xl font-bold tracking-tight
                  border border-transparent transition-colors
                  ${canEdit ? 'hover:bg-card/80 hover:border-border' : 'cursor-default'}`}
              >
                {title || t('toolbar.titlePlaceholder')}
              </button>
              {/* styl mapy (Projekt × Proces, 21. 10. 2026) — org mapa a Moje mapa štítek nemají */}
              {mapKind !== null && (
                <span data-testid="map-style-chip" data-kind={mapKind || 'project'}
                  className={`shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full border ${mapKind === 'process' ? 'bg-primary/10 text-primary border-primary/30' : 'bg-card text-muted-foreground'}`}>
                  {mapKind === 'process' ? `🔁 ${t('process.styleProcessCap')}` : `🎯 ${t('process.styleProjectCap')}`}
                </span>
              )}
              </div>
            )}
          </div>
        )}
    </>
  );
}
