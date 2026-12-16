import { sayDone } from '@/lib/confirmUndo';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { base44 } from '@/api/base44Client';
import { listAllPages } from '@/lib/listAll';
import { useLiveReload } from '@/hooks/useLiveReload';
import { heldOf, loadChangedOnly } from '@/lib/reloadChanged';
import { Button } from '@/components/ui/button';
import { Archive as ArchiveIcon, ArchiveRestore, Target, Hash, FolderOpen, Search } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import AppHeader from '@/components/shared/AppHeader';
import MapCard from '@/components/home/MapCard';
import { compareLocale, fmtDateShort } from '@/lib/locale';
import { PAGE_CONTAINER } from '@/lib/layout';
import BusyIcon from '@/components/shared/BusyIcon';
import ListState from '@/components/shared/ListState';
import { useBusy } from '@/hooks/useBusy';
import { countTasks } from '@/lib/mapNodes';

// Archiv dokončených projektů. Mapy z číslované šablony se seskupují do sérií
// (Nabídka 1, 2, 3…) podle pole `series`; nadpis skupiny drží snapshot
// `series_title`, takže série drží pohromadě i po smazání šablony.
// Hledání (Richard 2. 10. 2026): políčko filtruje podle názvu (bez diakritiky
// a velikosti písmen) nebo čísla projektu („#12“ / „12“); skupina řady zůstane,
// když vyhoví aspoň jedna její položka. Čistě v klientu — seznam je už načtený.
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
function vyhovuje(m, q) {
  const qn = norm(q);
  if (!qn) return true;
  const cislo = /^#?(\d{1,9})$/.exec(qn);
  if (cislo) return (m.project_number || 0) === Number(cislo[1]);
  return norm(m.title).includes(qn) || norm(m.series_title).includes(qn);
}
const MAP_SORT = '-updated_date,id';
const ARCHIVED = 'archived = true';

export default function Archive() {
  const navigate = useNavigate();
  const { t } = useTranslation('home');
  const { user } = useAuth();
  const [maps, setMaps] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [dotaz, setDotaz] = useState('');

  const loadGen = useRef(0); // only the load started last may write
  const held = useRef(new Map()); // id → version and object of the full record a load put on the screen
  const shown = useRef(maps);
  shown.current = maps;
  const load = async () => {
    const gen = ++loadGen.current;
    try {
      // a repeated load downloads in full only the projects that changed (lib/reloadChanged.js)
      const again = await loadChangedOnly(base44.entities.GoalMap, held.current, shown.current || [], { sort: MAP_SORT, rawFilter: ARCHIVED });
      if (gen !== loadGen.current) return;
      if (again) {
        held.current = again.held;
        setMaps((prev) => again.over(prev || []));
      } else {
        // the whole archive, page by page (a fixed limit of 200 hid older projects from the search too)
        const list = await listAllPages(base44.entities.GoalMap, MAP_SORT, 200, { rawFilter: ARCHIVED });
        if (gen !== loadGen.current) return;
        held.current = heldOf(list);
        setMaps(list);
      }
      setLoadError(null);
    } catch (e) {
      // a failed reload in the background keeps the list that is on the screen; a failed first
      // load is not "the archive is empty" (x2-3)
      if (gen === loadGen.current) setLoadError(e || true);
    }
  };
  useEffect(() => { load(); }, []);
  useLiveReload(load);

  const { series, other } = useMemo(() => {
    // skupina = šablona + rok (nový rok začíná novou řadu — Richard 2026-07-20)
    const bySeries = {};
    const loose = [];
    for (const m of maps || []) {
      if (!vyhovuje(m, dotaz)) continue;
      if (m.series) {
        const key = `${m.series}|${m.series_year || 0}`;
        (bySeries[key] = bySeries[key] || []).push(m);
      } else {
        loose.push(m);
      }
    }
    const grouped = Object.entries(bySeries).map(([id, items]) => {
      const year = items[0]?.series_year || 0;
      const name = items.find((m) => m.series_title)?.series_title || t('archive.seriesFallback');
      return {
        id, // klíč skupiny = id šablony + rok (stejnojmenné řady se nesmí slít)
        title: year ? `${name} · ${year}` : name,
        items: [...items].sort((a, b) => (a.series_number || 0) - (b.series_number || 0)),
      };
    }).sort((a, b) => compareLocale(b.title, a.title)); // novější rok nahoře
    return { series: grouped, other: loose };
  }, [maps, t, dotaz]);

  const [restoring, run] = useBusy();
  const handleRestore = (m) => run(async () => {
    await base44.entities.GoalMap.update(m.id, { archived: false });
    setMaps((prev) => prev.filter((x) => x.id !== m.id));
    // the same notice as archiving: by name, with "Undo" (back into the archive)
    sayDone('done.projectRestored', { name: m.title }, async () => {
      await base44.entities.GoalMap.update(m.id, { archived: true });
      setMaps((prev) => (prev.some((x) => x.id === m.id) ? prev : [m, ...prev]));
    });
  }, { failed: t('toasts.restoreFailed'), key: m.id });

  const cardBadges = (m) => (
    <div className="flex items-center gap-0.5">
      {/* odznak = ČÍSLO PROJEKTU (od 2. 10. 2026; dřív pořadí v řadě — to zůstává v názvu přes formatSeriesTitle) */}
      {m.project_number > 0 && (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-primary/10 text-primary text-xs font-medium" title={t('archive.projectNumberTitle')} data-testid="archive-project-number">
          <Hash className="w-3 h-3" />{m.project_number}
        </span>
      )}
      {m.created_by_id === user?.id && (
        <button
          onClick={(e) => { e.stopPropagation(); handleRestore(m); }}
          className="kb-tap-area text-muted-foreground hover:text-primary p-1 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-visible:opacity-100 [@media(hover:hover)]:group-hover:opacity-100"
          title={t('editor:toolbar.restoreFromArchive')}
          aria-busy={restoring === m.id}
        >
          {/* no `disabled` here: a click on a disabled button would fall through to the card and open the project */}
          <BusyIcon busy={restoring === m.id} icon={ArchiveRestore} />
        </button>
      )}
    </div>
  );

  const cardMeta = (m) =>
    t('misc.goalsMeta', { count: countTasks(m.nodes) })
    // proces se nedokončuje — v archivu je „ukončený", ne hotový (21. 10. 2026)
    + (m.kind === 'process'
      ? ` · ${m.archived_at ? t('archive.processEndedOn', { date: fmtDateShort(m.archived_at) }) : t('archive.processEnded')}`
      : (m.archived_at ? ` · ${t('archive.archivedOn', { date: fmtDateShort(m.archived_at) })}` : ''));

  const grid = (items) => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {items.map((m) => (
        <MapCard
          key={m.id}
          map={m}
          icon={Target}
          meta={cardMeta(m)}
          badges={cardBadges(m)}
          onClick={() => navigate(`/map/${m.id}`)}
        />
      ))}
    </div>
  );

  return (
    <div className="min-h-screen kb-page">
      <AppHeader backTo="/" />
      <div className={`${PAGE_CONTAINER} py-6 sm:py-8`}>
        <div className="flex items-center gap-2.5 mb-8">
          <div className="w-10 h-10 rounded-xl bg-secondary flex items-center justify-center">
            <ArchiveIcon className="w-5 h-5 text-muted-foreground" />
          </div>
          <div>
            <h1 className="font-heading text-2xl font-bold tracking-tight">{t('archive.title')}</h1>
            <p className="text-muted-foreground text-sm">{t('archive.subtitle')}</p>
          </div>
        </div>

        {maps !== null && maps.length > 0 && (
          <div className="relative mb-6 max-w-md">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={dotaz}
              onChange={(e) => setDotaz(e.target.value)}
              placeholder={t('archive.searchPlaceholder')}
              aria-label={t('archive.searchPlaceholder')}
              data-testid="archive-search"
              className="w-full h-10 rounded-md border border-input bg-card pl-9 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        )}
        <ListState testid="archive" loading={maps === null && !loadError} error={loadError} onRetry={load} empty={!maps?.length} emptyState={(
          <div className="text-center py-20">
            <div className="w-16 h-16 rounded-2xl bg-secondary flex items-center justify-center mx-auto mb-4">
              <ArchiveIcon className="w-8 h-8 text-muted-foreground" />
            </div>
            <h3 className="font-heading text-lg font-semibold mb-1">{t('archive.emptyTitle')}</h3>
            <p className="text-muted-foreground text-sm mb-4">
              {t('archive.emptyDesc')}
            </p>
            <Button variant="outline" onClick={() => navigate('/')}>{t('archive.backToProjects')}</Button>
          </div>
        )}>
        {series.length === 0 && other.length === 0 ? (
          <p className="text-muted-foreground text-sm py-10 text-center" data-testid="archive-search-empty">{t('archive.searchEmpty', { q: dotaz })}</p>
        ) : (
          <div className="space-y-10">
            {series.map((g) => (
              <div key={g.id}>
                <h2 className="font-heading text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-4 flex items-center gap-2">
                  <FolderOpen className="w-4 h-4" /> {g.title}
                </h2>
                {grid(g.items)}
              </div>
            ))}
            {other.length > 0 && (
              <div>
                <h2 className="font-heading text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-4 flex items-center gap-2">
                  <ArchiveIcon className="w-4 h-4" /> {t('archive.otherHeading')}
                </h2>
                {grid(other)}
              </div>
            )}
          </div>
        )}
        </ListState>
      </div>
    </div>
  );
}
