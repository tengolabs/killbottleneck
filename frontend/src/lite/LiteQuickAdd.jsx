// Rychlé přidání práce — název, volitelně termín, a hotovo.
//
// ⚠️ PROJEKT JE NEPOVINNÝ (rozhodnutí Richarda 27. 7. 2026 po zkoušce naostro:
// „mohl bych to přece uložit rovnou, abych si rychle zapsal úkol?").
// Model drží, že ÚKOL vždy patří do projektu — a rychlá poznámka bez projektu
// má v aplikaci své místo: ZÁSOBNÍK NÁPADŮ. Takže: vybraný projekt → úkol,
// bez projektu → nápad do zásobníku, který si do projektu zařadíš později.
//
// ⚠️ NA ŘEŠITELE SE TU NEPTÁME — co tu založíš, je VŽDYCKY tvoje. Lite režim
// odpovídá na otázku „co mám dělat", takže úkol přiřazený někomu jinému by se
// v něm hned po uložení ani neukázal. Delegování je jiná úloha (chce výběr
// z lidí a tím i seznam členů) a patří do plné verze. Aby to nevypadalo, že
// se na něco zapomnělo, je to napsané pod formulářem.
// ⚠️ S PROJEKTEM VZNIKÁ POUZE UZEL, ŽÁDNÝ SAMOSTATNÝ ÚKOL. Richard
// 27. 7. 2026: „už děláme jen uzly a ten je vždy — a když to má termín,
// je to úkol." Uzel JE ta práce; termín z něj dělá úkol. Dřív se tu zakládal
// uzel A úkol se stejným názvem, což byla jedna věc vedená dvakrát: přehled
// úkol schoval do uzlu, ale po odbavení uzlu zůstal viset otevřený v Úkolech.
//
// Seznam projektů se stahuje AŽ TADY a jen `id,title` — lite režim si nesmí
// natáhnout celé mapy s JSON bloby uzlů.
import { serverReason } from '@/lib/serverReason';
import { useState, useEffect, useRef } from 'react';
import { useLayer } from '@/hooks/useLayer';
import { useBusy } from '@/hooks/useBusy';
import { useTranslation } from 'react-i18next';
import { X, Loader2 } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { listAllPages } from '@/lib/listAll';
import { useAuth } from '@/lib/AuthContext';
import { projectLevel, stepPermissions } from '@/lib/permissions';
import { todayKey } from '@/lib/day';
import { addNodeToMap } from '@/lib/mapNodes';
import { nactiKlic, ulozKlic } from '@/lib/storageKeys';

const LAST_MAP = 'kb-lite-last-map';   // čte se přes nactiKlic → přebere i starý flowmap-* klíč

export default function LiteQuickAdd({ onClose, onAdded }) {
  const { t } = useTranslation('lite');
  const { user } = useAuth();
  const [title, setTitle] = useState('');
  const [deadline, setDeadline] = useState('');
  const [maps, setMaps] = useState(null);
  const [mapId, setMapId] = useState('');
  const [error, setError] = useState('');
  // ulozDoMapy throws a code, not a sentence (finding F4-09) — the project was deleted or unshared meanwhile
  const [saving, run] = useBusy({ onError: (err) => setError(err?.message === 'mapNotFound' ? t('tasks:tasksPage.mapNotFound') : (serverReason(err) || t('add.failed'))) });

  const me = user?.email || '';
  useEffect(() => {
    if (!me) return undefined; // auth still loading — the filter below needs my e-mail
    listAllPages(base44.entities.GoalMap, '-updated_date,id', 200, { rawFilter: 'archived != true', fields: 'id,title,archived,owner_email,shared_with_edit,shared_with_work,team_access' })
      .then((list) => {
        // Only projects I can add to — the one rule of lib/permissions.js, a mirror of /api/kb/node-add (owner, named
        // "edit" share, team edit, and a collaborator: their own task, Richard 17 Dec 2026). A read-only project used
        // to be offered too and the write ended with "The requested resource wasn't found" (feature analysis 5 Nov 2026).
        const active = (list || []).filter((m) => !m.archived && stepPermissions({ level: projectLevel(m, { email: me }), apex: true }).addChild);
        setMaps(active);
        // výchozí je naposledy použitý projekt; když žádný není, zůstane
        // prázdno = zásobník, takže rychlý zápis nevyžaduje žádné rozhodnutí
        const last = nactiKlic(LAST_MAP);
        setMapId(active.some((m) => m.id === last) ? last : '');
      })
      .catch(() => setMaps([]));
  }, [me]);

  const save = (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    run(async () => {
      setError('');
      if (mapId) {
        // Jen uzel — a je vždycky MŮJ (bez vlastníka by se v „co mám dělat"
        // neobjevil). Termín se zapíše na uzel; tím se z něj stává úkol.
        // Bez termínu se plánuje na dnešek, ať zápis nikam nezapadne — stejně
        // jako u nápadu do zásobníku níž.
        await addNodeToMap(mapId, 'auto', title.trim(), {
          owner: user?.email || '',
          deadline: deadline || '',
          plannedOn: deadline ? '' : todayKey(),
        });
        ulozKlic(LAST_MAP, mapId);
      } else {
        // bez projektu → zásobník nápadů; bez termínu se rovnou naplánuje na
        // dnešek, ať se zápis hned objeví v „Dnes" a nikam nezapadne
        await base44.entities.BufferNode.create({
          title: title.trim(),
          deadline: deadline || '',
          planned_on: deadline ? '' : todayKey(),
        });
      }
      onAdded();
    });
  };

  // the phone's back, Esc (from the fields too) and a press on the veil close the form like ✕
  const veil = useRef(null);
  useLayer(true, onClose, { level: 5, veil, typing: veil });

  return (
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/40" ref={veil} data-testid="lite-rychle-pridani">
      <form
        onSubmit={save}
        className="w-full sm:max-w-md bg-card rounded-t-2xl sm:rounded-2xl p-4 space-y-3"
      >
        <div className="flex items-center gap-2">
          <h2 className="font-heading text-lg font-bold flex-1">{t('add.title')}</h2>
          <button type="button" onClick={onClose} aria-label={t('common:actions.close')} className="kb-tap-area p-1 text-muted-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('add.name')}
          className="w-full h-11 px-3 rounded-lg border bg-background text-base outline-none focus:ring-2 focus:ring-ring"
        />
        <input
          type="date"
          value={deadline}
          onChange={(e) => setDeadline(e.target.value)}
          aria-label={t('add.deadline')}
          className="w-full h-11 px-3 rounded-lg border bg-background text-base outline-none focus:ring-2 focus:ring-ring"
        />

        {maps === null && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
        {/* Projekt je NEPOVINNÝ — prázdná volba = zápis do zásobníku nápadů. */}
        {maps && (
          <select
            value={mapId}
            onChange={(e) => setMapId(e.target.value)}
            aria-label={t('add.project')}
            className="w-full h-11 px-3 rounded-lg border bg-background text-base outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="">{t('add.toBuffer')}</option>
            {maps.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
          </select>
        )}
        {maps && <p className="text-xs text-muted-foreground">{mapId ? t('add.asTask') : t('add.asIdea')}</p>}

        {error && <p className="text-sm text-destructive">{error}</p>}

        <button
          type="submit"
          disabled={!title.trim() || saving}
          className="w-full h-11 rounded-lg bg-primary text-primary-foreground font-medium disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : t('add.save')}
        </button>
      </form>
    </div>
  );
}
