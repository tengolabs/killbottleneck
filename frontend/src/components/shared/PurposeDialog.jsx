import { useState } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useTranslation } from 'react-i18next';
import { savePurpose } from '@/api/kb';
import { invalidateKbConfig } from '@/hooks/useKbConfig';
import { base44 } from '@/api/base44Client';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Building2, Home, User } from 'lucide-react';
import BusyIcon from '@/components/shared/BusyIcon';
import { useDialogForm } from '@/hooks/useDialogForm';
import { useLazyNs } from '@/i18n/lazyNs';
import { PURPOSES } from '@/lib/purpose';
import { notifyFailure } from '@/lib/notifyFailure';
import { leavingApp } from '@/lib/backLayers';

// Dotazník účelu (Richard 25. 8. 2026, analýza „sedm pohledů"): „sólo" se
// z počtu lidí poznat nedá — každý je při registraci sám a teprve pak zve.
// Ptáme se JEDNOU, prvního admina, hned po prvním přihlášení; volba řídí
// obsah úvodní mapy (jeho nedotčenou mapu server nahradí variantou) a dědí
// se všem pozvaným. Přeskočit = firma/tým (dnešní chování), ať se dialog už
// neptá. Změna později: Správa organizace → Organizace.
// Anti-bloat: jedna obrazovka, jednou, přeskočitelná.
const ICONS = { team: Building2, family: Home, solo: User };

// Vlastní dialog — NAČÍTÁ SE LÍNĚ z PurposeGate (App.jsx), jen když se má ukázat:
// jinak by Radix Dialog + ikony spadly do balíčku /lite (lite-bundle.js drží
// strop 500 kB; s dialogem natvrdo bylo 535 kB).
export default function PurposeDialog() {
  // texty v líném namespace `ucel` — home.json se veze do lite celý a je na stropu
  const nsReady = useLazyNs('ucel');
  const { t } = useTranslation('ucel');
  const { user, patchUser } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(true);
  const [choice, setChoice] = useState('team');
  // a failure is said; the dialog stays open and the choice can be made again (x1-2)
  const f = useDialogForm({ open, onError: (e) => notifyFailure(t('common:misc.saveFailed'), e) });

  // replace:true = jen z tohoto dialogu smí server nahradit nedotčené úvodní
  // projekty variantou pro účel (select ve Správě organizace ho neposílá)
  const save = (purpose) => f.run(async () => {
    const r = await savePurpose(purpose, { replace: true });
    base44.org.forget();
    invalidateKbConfig(); // účel je i v /api/kb/config (PurposeGate, dotazník)
    setOpen(false);
    // three levels (Dec 2026): on a new instance the answer decided where the administrator starts (server:
    // helpers.js startLevel); the app takes it over and the home address (App.jsx HomeOrLite) sends them there
    const level = r?.ui_level || '';
    const moved = !!level && level !== user?.ui_level;
    // flushSync: the account must hold the new level BEFORE the home address decides — after the await React
    // rendered the navigation first and a phone (narrow → Focus by the old rule) stayed in Focus (uroven-uctu.js)
    if (moved) flushSync(() => patchUser({ ui_level: level }));
    const path = window.location.pathname;
    const home = path === '/' || path.startsWith('/lite') || path.startsWith('/base');
    // nahrazená úvodní mapa → přehled projektů musí načíst znovu
    if (r?.regenerated) {
      // the closing dialog would step back over its Back guard (lib/backLayers.js) and that step cancels the reload
      // — the overview then kept the old welcome projects (found 16 Dec 2026, uroven-uctu.js / ui-dotaznik-ucelu.js)
      leavingApp();
      if (moved && home) window.location.replace('/'); else window.location.reload();
      return;
    }
    if (moved && home) navigate('/', { replace: true });
  });

  if (!open || !nsReady) return null;
  return (
    // Escape / klik mimo = jen zavřít, NIC neuložit — příště se zeptáme znovu.
    // „Firma natrvalo" je jen výslovné tlačítko Přeskočit (schválené znění);
    // zabloudilý klik nesmí sólistovi navždy sebrat mapu pro sebe.
    <Dialog open={open} onOpenChange={(v) => { if (!v && !f.busy) setOpen(false); }}>
      <DialogContent className="sm:max-w-md" data-testid="purpose-dialog">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {PURPOSES.map((p) => {
            const Icon = ICONS[p];
            const sel = choice === p;
            return (
              <button
                key={p}
                type="button"
                data-testid={`purpose-${p}`}
                onClick={() => setChoice(p)}
                className={`w-full flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${sel ? 'border-primary bg-primary/5' : 'border-border hover:bg-secondary/40'}`}
              >
                <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${sel ? 'text-primary' : 'text-muted-foreground'}`} />
                <span>
                  <span className="block font-medium">{t(p)}</span>
                  {/* klíče teamHint/familyHint/soloHint — skládané dynamicky, při úklidu i18n
                      nemazat (27. 8. 2026 je úklid „nepoužitých" klíčů smazal a dialog od
                      v0.46.1-beta ukazoval syrové názvy; hlídá ui-dotaznik-ucelu.js) */}
                  <span className="block text-xs text-muted-foreground">{t(`${p}Hint`)}</span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center justify-between pt-1">
          <button type="button" className="text-xs text-muted-foreground underline underline-offset-2" onClick={() => save('team')} disabled={f.busy} data-testid="purpose-skip">
            {t('skip')}
          </button>
          <Button onClick={() => save(choice)} disabled={f.busy} data-testid="purpose-continue">
            <BusyIcon busy={f.busy} /> {t('continue')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
