// Řádková lišta akcí — hotovo a „kdy to chci řešit" přímo z řádku, bez dialogu.
//
// ⚠️ PLÁNOVÁNÍ NENÍ ZMĚNA TERMÍNU. Dřív tu byla dvě tlačítka: „odložit"
// (přepisovalo termín) a „připnout na dnešek". Richard to 27. 7. 2026 vyzkoušel
// naostro a měl pravdu, že je to špatně: „termín je termín a měl by se měnit
// vědomě dotykem na datum a kalendářem". Posun na zítra tichým kliknutím
// v seznamu přepisoval dohodu s někým jiným.
// Zůstala tedy JEDNA nabídka (dnes / zítra / příští týden / zrušit plán), která
// termínu nesahá. Termín se mění výhradně v detailu úkolu.
//
// Záměrně BEZ shadcn/Radix (žádný DropdownMenu): tuhle lištu používá i
// zjednodušený (lite) režim, který nesmí stáhnout Radix balíčky.
import { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, CalendarClock, CalendarCheck, Star } from 'lucide-react';
import { availableActions, rowActionAccess, markDone, setStatus, plan, unplan, planState, toTarget } from '@/lib/taskActions';
import { toast } from '@/components/ui/use-toast';
import { DENIED_CLASS as DENIED, deniedTitle } from '@/lib/permissions';
import { focusStateOf, setFocus, clearFocusOf, restoreFocus } from '@/lib/focus';
import { useAuth } from '@/lib/AuthContext';

const BTN = 'inline-flex items-center justify-center w-7 h-7 rounded-md text-muted-foreground ' +
  'hover:bg-secondary hover:text-foreground disabled:opacity-40 disabled:pointer-events-none transition-colors';

const WHEN = ['today', 'tomorrow', 'nextWeek'];

// "Done" is guarded ACROSS rows, not only inside one row: a ticked row leaves the list and the next one slides
// under the finger, so an impatient second tap (200–400 ms later) used to tick a different task — silently.
// While one "done" is on its way no other row takes a "done", and for a short while after the ticked row has
// left the list the taps on "done" are ignored. 700 ms is longer than a repeated tap and shorter than reading the
// next title; the layout stays as it is (keeping the ticked row in place would be the other fix).
export const DONE_SETTLE_MS = 700;
const doneGuard = { inFlight: false, until: 0 };
const doneGuarded = () => doneGuard.inFlight || Date.now() < doneGuard.until;

// only: zúžení nabídky pro pohledy, kde už některou akci obsluhuje něco jiného
// (v tabulce úkolů cykluje stav klik na štítek stavu — druhé „hotovo" vedle něj
// by bylo zdvojení bez užitku, což zakazuje anti-bloat pravidlo).
// access: { level, mine, locked } of the row (lib/permissions.js) — an action I may not do stays
// in its place, greyed, and explains itself (title = what it does + why not; a tap shows the
// sentence — touch has no hover).

export default function TaskRowActions({ item, onDone, onError, className = '', only = null, access = null }) {
  const { t } = useTranslation('common');
  const { user, patchUser } = useAuth();
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const wrapRef = useRef(null);

  // klik mimo / Esc zavře rozbalovátka (bez knihovny)
  useEffect(() => {
    if (!open && !focusOpen) return;
    const closeAll = () => { setOpen(false); setFocusOpen(false); };
    const close = (e) => { if (!wrapRef.current?.contains(e.target)) closeAll(); };
    const esc = (e) => { if (e.key === 'Escape') closeAll(); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open, focusOpen]);

  // the settle time counts from the moment the ticked row really leaves the list (the reload may be slow)
  const doneSent = useRef(false);
  useEffect(() => () => { if (doneSent.current) doneGuard.until = Date.now() + DONE_SETTLE_MS; }, []);

  // stopPropagation: řádek pod lištou otevírá detail — akce ho otevřít nesmí
  const stop = (e) => { e.stopPropagation(); e.preventDefault(); };

  const actions = only ? availableActions(item).filter((a) => only.includes(a)) : availableActions(item);
  if (actions.length === 0) return null;

  const target = toTarget(item);
  const { denied, reasonKey } = rowActionAccess(item, access);
  const why = reasonKey ? t(reasonKey) : '';
  // title + aria-label of a button; a denied one adds why it cannot be used (and is marked for tests)
  const label = (key, text) => (denied[key]
    ? { title: deniedTitle(text, why), 'aria-label': deniedTitle(text, why), 'aria-disabled': 'true', 'data-denied': key }
    : { title: text, 'aria-label': text });
  const sayWhy = (e) => { stop(e); setOpen(false); setFocusOpen(false); toast({ title: why }); };
  // `planned` = datum plánu; volající ho bere z planned_on / node.data.plannedOn
  const state = planState(item.planned);

  // `undo` = jak akci vrátit. Předává se ven do hlášky, aby šlo omyl opravit
  // JEDNÍM klikem. Richard 27. 7. 2026: „klikl jsem omylem na hotovo a zmizel
  // mi úkol a nevím kam." Potvrzení předem by omylu předešlo taky, ale zdražilo
  // by KAŽDÉ odbavení — a ubírat kliknutí je celý smysl řádkových akcí.
  const run = async (key, fn, note, undo) => {
    if (busy) return;
    const isDone = key === 'done';
    if (isDone && doneGuarded()) return;
    if (isDone) doneGuard.inFlight = true;
    setBusy(key);
    try {
      const res = await fn();
      if (isDone) { doneSent.current = true; doneGuard.until = Date.now() + DONE_SETTLE_MS; }
      setOpen(false);
      onDone?.(res, note, undo);
    } catch (e) {
      // the second argument repeats the very same action ("Try again" in the message)
      onError?.(e, () => run(key, fn, note, undo));
    } finally {
      if (isDone) doneGuard.inFlight = false;
      setBusy('');
    }
  };

  return (
    <span
      ref={wrapRef}
      onClick={stop}
      className={`relative inline-flex items-center gap-0.5 shrink-0 ${className}`}
    >
      {actions.includes('done') && (
        <button
          type="button"
          className={`${BTN} ${denied.done ? DENIED : ''}`}
          disabled={!!busy}
          {...label('done', t('rowActions.done'))}
          onClick={(e) => {
            if (denied.done) { sayWhy(e); return; }
            stop(e);
            const back = item.status || 'todo'; // stav PŘED odbavením, ať se vrátí přesně
            run('done', () => markDone(target), t('rowActions.doneNote'), () => setStatus(target, back));
          }}
        >
          <Check className="w-4 h-4" />
        </button>
      )}

      {/* NEJDŮLEŽITĚJŠÍ úkol dne — jeden na dnes, jeden na zítra (Richard
          31. 7. 2026). Není to priorita (ta je zamítnutá) — je to denní volba,
          vyprší sama. Označení jiného řádku to předchozí tiše nahradí. */}
      {actions.includes('done') && user && (
        <>
          <button
            type="button"
            data-focus-btn
            className={`${BTN} ${focusStateOf(user, item) ? 'text-amber-500' : ''} ${denied.focus ? DENIED : ''}`}
            disabled={!!busy}
            {...label('focus', t('rowActions.focus'))}
            aria-expanded={focusOpen}
            onClick={(e) => { if (denied.focus) { sayWhy(e); return; } stop(e); setFocusOpen((o) => !o); setOpen(false); }}
          >
            <Star className="w-4 h-4" fill={focusStateOf(user, item) ? 'currentColor' : 'none'} />
          </button>
          {focusOpen && (
            <span className="absolute right-0 top-8 z-30 flex flex-col min-w-[200px] rounded-lg border bg-popover shadow-md py-1">
              <span className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {t('rowActions.focusHeading')}
              </span>
              {['today', 'tomorrow'].map((w) => (
                <button
                  key={w}
                  type="button"
                  data-focus-when={w}
                  className={`px-3 py-1.5 text-left text-sm hover:bg-secondary ${focusStateOf(user, item) === w ? 'text-amber-600 font-medium' : ''}`}
                  onClick={(e) => {
                    stop(e);
                    setFocusOpen(false);
                    // prev PŘED akcí — vrácení jedním klikem obnoví celý stav fokusu
                    const prevFocus = user?.focus && typeof user.focus === 'object' ? { ...user.focus } : {};
                    run('focus', () => setFocus(user, patchUser, w, item),
                      t(`rowActions.focusNote.${w}`), () => restoreFocus(user, patchUser, prevFocus));
                  }}
                >
                  {t(`rowActions.when.${w}`)}
                </button>
              ))}
              {focusStateOf(user, item) && (
                <button
                  type="button"
                  data-focus-clear
                  className="px-3 py-1.5 text-left text-sm text-muted-foreground hover:bg-secondary border-t mt-1 pt-2"
                  onClick={(e) => {
                    stop(e);
                    setFocusOpen(false);
                    // i zrušení má vrácení jedním klikem — stejný vzor jako označení dne
                    const prevFocus = user?.focus && typeof user.focus === 'object' ? { ...user.focus } : {};
                    run('focus', () => clearFocusOf(user, patchUser, item),
                      t('rowActions.focusCleared'), () => restoreFocus(user, patchUser, prevFocus));
                  }}
                >
                  {t('rowActions.focusClear')}
                </button>
              )}
            </span>
          )}
        </>
      )}

      {actions.includes('plan') && (
        <>
          <button
            type="button"
            className={`${BTN} ${state ? 'text-primary' : ''} ${denied.plan ? DENIED : ''}`}
            disabled={!!busy}
            {...label('plan', state ? t(`rowActions.planned.${state}`) : t('rowActions.plan'))}
            aria-expanded={open}
            onClick={(e) => { if (denied.plan) { sayWhy(e); return; } stop(e); setOpen((o) => !o); setFocusOpen(false); }}
          >
            {state ? <CalendarCheck className="w-4 h-4" /> : <CalendarClock className="w-4 h-4" />}
          </button>
          {open && (
            <span className="absolute right-0 top-8 z-30 flex flex-col min-w-[200px] rounded-lg border bg-popover shadow-md py-1">
              {/* Nadpis a patička jsou tu schválně: bez nich si člověk myslí,
                  že mění termín — přesně to nedorozumění tuhle změnu vyvolalo. */}
              <span className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {t('rowActions.planHeading')}
              </span>
              {WHEN.map((w) => (
                <button
                  key={w}
                  type="button"
                  className="px-3 py-1.5 text-left text-sm hover:bg-secondary"
                  onClick={(e) => { stop(e); run('plan', () => plan(target, w), t(`rowActions.plannedNote.${w}`)); }}
                >
                  {t(`rowActions.when.${w}`)}
                </button>
              ))}
              {state && (
                <button
                  type="button"
                  className="px-3 py-1.5 text-left text-sm text-muted-foreground hover:bg-secondary border-t mt-1 pt-2"
                  onClick={(e) => { stop(e); run('plan', () => unplan(target), t('rowActions.unplannedNote')); }}
                >
                  {t('rowActions.unplan')}
                </button>
              )}
              <span className="px-3 pt-1.5 pb-0.5 text-[11px] leading-snug text-muted-foreground border-t mt-1">
                {t('rowActions.planKeepsDeadline')}
              </span>
            </span>
          )}
        </>
      )}
    </span>
  );
}
