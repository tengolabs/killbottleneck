import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useKbConfig } from '@/hooks/useKbConfig';
import '@/i18n/ukazka';
import { Compass } from 'lucide-react';

// Public demo (KB_DEMO=1): one bar above the header of every page that has one. Visitors share
// a single account, so the assistant's chats and the maps are visible to everybody — the bar
// says so, and that it all resets every night. The link leads to the free trial sign-up on
// the website in the visitor's language.
const registrace = (lang) => (String(lang || '').startsWith('cs') ? 'https://killbottleneck.cz/registrace' : 'https://killbottleneck.com/registration');

// Visit counting of the demo (server config demo_umami): our own Umami, no cookies, nothing stored on the
// device. It follows the route changes by itself, so its pages and exit pages show where visitors go and
// where they leave; the bar's link is counted as the event `ukazka-vlastni`. Added once per page load —
// the bar mounts on every page that has a header.
function useDemoCounting(u) {
  useEffect(() => {
    if (!u?.src || !u?.id || document.querySelector('script[data-kb-demo-umami]')) return;
    const s = document.createElement('script');
    s.defer = true;
    s.src = u.src;
    s.dataset.websiteId = u.id;
    s.dataset.kbDemoUmami = '';
    document.head.appendChild(s);
  }, [u?.src, u?.id]);
}

export default function DemoBanner() {
  const { t, i18n } = useTranslation('ukazka');
  const { config } = useKbConfig();
  useDemoCounting(config?.demo ? config.demo_umami : null);
  if (!config?.demo) return null;
  return (
    <div
      role="status"
      data-demo-banner
      className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-4 py-1 text-xs border-b shrink-0 bg-primary/10 text-foreground"
    >
      <Compass className="w-3.5 h-3.5 shrink-0 text-primary" aria-hidden="true" />
      <span className="text-center">{t('bar')}</span>
      <a href={registrace(i18n.language)} data-umami-event="ukazka-vlastni" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2 whitespace-nowrap">
        {t('cta')}
      </a>
    </div>
  );
}
