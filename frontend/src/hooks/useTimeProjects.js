import { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@/api/base44Client';
import { listAllPages } from '@/lib/listAll';
import { offeredProjects } from '@/lib/offeredProjects';

// Projects of worked time — the timer in the header, the panel and the overview. Time stays on a project after it is
// archived, so the names of all of them are known (code analysis 6, F2-09: such hours stood under "deleted project"); a
// picker offers only the projects one still works in. Read when `active` starts, and again whenever `again` changes.
export function useTimeProjects(active, again) {
  const { t } = useTranslation('tasks');
  const [all, setAll] = useState(null); // null = not known yet
  useEffect(() => {
    if (!active) return;
    listAllPages(base44.entities.GoalMap, '-updated_date,id', 200, { fields: 'id,title,archived,kind,client' })
      .then(setAll).catch(() => {});
  }, [active, again]);

  return useMemo(() => {
    const titles = Object.fromEntries((all || []).map((m) => [m.id, m.title || t('common:misc.untitled')]));
    const offered = offeredProjects(all);
    // An entry may hang on a project that is not offered any more. Its picker names it all the same — a blank one looked
    // as if nothing was assigned.
    const offeredFor = (id) => (!all || !id || offered.some((m) => m.id === id)
      ? offered
      : [{ id, title: titles[id] || t('timeSummary.hiddenProject') }, ...offered]);
    return { loaded: !!all, titles, offered, offeredFor };
  }, [all, t]);
}
