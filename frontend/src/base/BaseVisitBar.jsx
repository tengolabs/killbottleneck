// The bar back to the Everyday view while someone from there visits the full app ("Open the map",
// "Show in the map"). The account stays in Everyday — this is a visit, not a switch. "Stay here" only
// hides the bar; the level switch in the full app's header changes the level for good.
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, X } from 'lucide-react';
import { useLazyNs } from '@/i18n/lazyNs';
import { Button } from '@/components/ui/button';
import { baseVisitBack, baseVisitTitle, clearBaseVisit } from '@/lib/uiLevel';
import { useAsistent } from '@/lib/AsistentContext';
import { useState } from 'react';

export default function BaseVisitBar() {
  const ready = useLazyNs('base');
  const { t } = useTranslation(['base', 'lite']);
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(false);
  const A = useAsistent();
  if (!ready || hidden) return null;
  const back = baseVisitBack() || '/base';
  const title = baseVisitTitle();
  // at the top, under the header (the approved mock-up: "back with the button at the top"); the side panel opened during
  // the visit stays in the full app (Richard 24 Dec 2026)
  return (
    <div className="fixed left-1/2 -translate-x-1/2 top-14 z-50 kb-pop flex items-center gap-2 pl-3 pr-1.5 py-1.5 max-w-[calc(100vw-1.5rem)]" role="status" data-testid="base-navsteva">
      <span className="text-xs text-muted-foreground hidden sm:inline truncate">{title ? t('base:visit.textProject', { title }) : t('base:visit.text')}</span>
      <Button size="sm" onClick={() => { clearBaseVisit(); A.setOpen(false); navigate(back); }} data-testid="base-navsteva-zpet">
        <ArrowLeft className="w-4 h-4" /> {t('lite:levels.backToBase')}
      </Button>
      <Button size="icon" variant="ghost" className="h-8 w-8" title={t('base:visit.stay')} onClick={() => { clearBaseVisit(); setHidden(true); }} data-testid="base-navsteva-zustat">
        <X className="w-4 h-4" />
      </Button>
    </div>
  );
}
