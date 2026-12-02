import { parsePbDate } from '@/lib/locale';
import { addDays, formatDay } from '@/lib/rhythm';
import { dayKey, todayKey } from '@/lib/day';
import { taskPlacement } from '@/lib/placement';
import i18next from 'i18next';

// Kdy krok naposledy prošel — razítko ze záznamníku (UTC) v MÍSTNÍM čase:
// „dnes 9:12", „včera 15:40", „po 19. 10. 8:12". Texty přes globální
// i18next (common:rhythm.*) — volající může mít překladač s keyPrefix.
export function fmtRun(stamp, _t) {
  const t = i18next.t.bind(i18next);
  if (!stamp) return '—';
  const d = parsePbDate(stamp);
  if (!d || Number.isNaN(d.getTime())) return '—';
  const den = dayKey(d);
  const cas = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  const dnes = todayKey();
  if (den === dnes) return `${t('common:rhythm.today')} ${cas}`;
  if (den === addDays(dnes, -1)) return `${t('common:rhythm.yesterday')} ${cas}`;
  return `${formatDay(den, i18next.language)} ${cas}`;
}

// počet dní po termínu (kladné číslo) nebo 0
export function daysLate(deadline, today = todayKey()) {
  return taskPlacement({ deadline }, today).daysOver;
}
