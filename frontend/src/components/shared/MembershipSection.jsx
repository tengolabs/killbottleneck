import { fmtDateShort } from '@/lib/locale';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { pb } from '@/api/pb';
import { useKbConfig, invalidateKbConfig } from '@/hooks/useKbConfig';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { ShoppingCart, Loader2, CreditCard, Landmark, Check, ExternalLink, Mail, ChevronDown, ChevronRight } from 'lucide-react';
import { useLazyNs } from '@/i18n/lazyNs';
import { TARIFY, perMonth } from '@/lib/kosikTarify';
import { useBusy } from '@/hooks/useBusy';

// Membership cart (admin only, hosted instance only). Plans and prices: lib/kosikTarify.js.
// Since 12 Nov 2026 the offer mirrors the public price list (Unlimited AI ×3 + KB Cloud Start,
// dedicated-server plans hidden) and a longer period is shown as its price per month with the
// charged total below. A TRIAL instance can pay by card for any plan that stays on the shared
// server (`selfService`: Lite and Unlimited AI) — the provider then only lifts the trial limits
// and sets the plan's AI quota. Older notes below (Czech) still apply to everything else.
// Košík členství (jen admin, jen hostovaná instance).
// SAMOOBSLUHA jen pro ZKUŠEBKU a jen na Cloud Start (rozhodnutí Richarda 14. 10.
// 2026): tahle cesta je jediná, kterou provozovatel po zaplacení povýší bez
// člověka (instanci se jen zruší konec zkušebky). Přechod na vlastní server
// (Pro / AI Agent = stěhování dat) a změna tarifu u instance, která už platí
// (změna předplatného místo druhého nákupu), se zatím domlouvají e-mailem —
// tlačítko „Napsat nám". Až bude postavený upgrade v administraci, karta se
// rozšíří.
// Platba kartou = Stripe payment link z /api/kb/config (payment_links, klíč
// `<tarif>-<období>`, plní provozovatel; bez něj se karta nenabízí). Platba
// PŘEVODEM jen u ročního Lite (Richard 8. 8. 2026; server jiný tarif odmítne)
// a vyžaduje vyplněné fakturační údaje.
const SUPPORT = 'support@killbottleneck.com';
const OBDOBI = ['month', 'quarter', 'year'];
const NABIDKA = TARIFY.filter((x) => !x.hidden);
const kc = (n) => Number(n).toLocaleString('cs-CZ').replace(/\u00a0|\u202f/g, ' ');

export default function MembershipSection({ billingComplete }) {
  const nsReady = useLazyNs('billing');
  const { t } = useTranslation('billing');
  const { user } = useAuth();
  const { config } = useKbConfig(); // follows the unlock after a payment without a reload
  const [tier, setTier] = useState('cloud-lite');
  const [period, setPeriod] = useState('year');
  const [ordering, run] = useBusy();
  const [orderDone, setOrderDone] = useState(null);
  const [error, setError] = useState('');
  // karty tarifů se rozbalují až na požádání (maketa Správy organizace 29. 10. 2026 — trvale
  // zabíraly půl obrazovky); ve zkušebce jsou rozbalené rovnou, tam je výběr tarifu hlavní úkol
  const [tarifyOtevrit, setTarifyOtevrit] = useState(null);

  if (user?.role !== 'admin' || !config?.hosted || !nsReady) return null;

  const vybrany = NABIDKA.find((x) => x.tier === tier) || NABIDKA[0];
  // zkušebka = instance s koncem zkušební doby (i prošlé); bez něj už platí
  const zkusebka = !!config.trial_until;
  // Subscription ended (config.subscription_ended): the instance is locked and has to be PAID for again,
  // so the cart offers payment exactly as for a trial. Only instances on the shared box get
  // this lock, and a new payment with the instance's slug unlocks it (the same path as paying a trial).
  const skoncilo = !!config.subscription_ended;
  const kNakupu = zkusebka || skoncilo;
  const samoobsluha = kNakupu && !!vybrany.selfService;
  const cena = vybrany.prices[period];
  const prevodem = samoobsluha && vybrany.transferYear && period === 'year';
  const links = config.payment_links || {};
  const cardLink = links[`${tier}-${period}`];
  // client_reference_id = slug instance — Stripe webhook podle něj povýší TUHLE
  // instanci místo zakládání nové. Slug nese provisioning (config.slug); z hostname
  // jen záložně: na vlastní doméně zákazníka (ukoly.firma.cz) by vyšlo „ukoly".
  const slug = config.slug || window.location.hostname.split('.')[0];
  // prefilled_email: webhook povýší instanci jen při shodě e-mailu plátce s e-mailem,
  // kterým byla založená — jinak by platba založila NOVOU instanci. Správce zkušebky
  // je skoro vždy ten, kdo ji zakládal, tak mu ho rovnou předvyplníme.
  const cardUrl = samoobsluha && cardLink
    ? `${cardLink}${cardLink.includes('?') ? '&' : '?'}client_reference_id=${encodeURIComponent(slug)}`
      + (user?.email ? `&prefilled_email=${encodeURIComponent(user.email)}` : '')
    : null;
  const mailto = `mailto:${SUPPORT}?subject=${encodeURIComponent(t('membership.mailSubject', {
    plan: t(`membership.plan.${tier}`), period: t(`membership.periodPick.${period}`), slug,
  }))}`;
  const tarifyVidet = tarifyOtevrit ?? kNakupu;
  const funkce = (x) => {
    const f = t(`membership.features.${x}`, { returnObjects: true });
    return Array.isArray(f) ? f : []; // chybějící klíč vrací řetězec — nespadnout s celou stránkou
  };

  const objednatPrevodem = () => run(async () => {
    setError('');
    try {
      const res = await pb.send('/api/kb/order-transfer', {
        method: 'POST', body: { tier, period: 'year' },
      });
      setOrderDone(res.order || {});
      invalidateKbConfig(); // objednávka mění trial_* v configu (TrialBanner)
    } catch (err) {
      setError(err?.response?.error || err.message);
    }
  });

  return (
    <div className="rounded-xl border bg-card p-4" data-testid="membership-section">
      <div className="flex items-center gap-2 mb-1">
        <ShoppingCart className="h-4 w-4 text-primary" />
        <h2 className="font-heading text-sm font-semibold">{t('membership.heading')}</h2>
      </div>
      <p className="text-sm text-muted-foreground mb-4" data-testid="membership-hint">
        {skoncilo
          ? t('membership.hintEnded')
          : zkusebka
            ? t(config.trial_expired ? 'membership.hintTrialExpired' : 'membership.hintTrial', { date: fmtDateShort(new Date(String(config.trial_until).slice(0, 10) + 'T12:00:00')) })
            : t('membership.hintActive')}
      </p>

      <button type="button" onClick={() => setTarifyOtevrit(!tarifyVidet)} aria-expanded={tarifyVidet}
        className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline mb-3" data-testid="tarify-toggle">
        {tarifyVidet ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        {t('membership.tarifyUkaz')}
      </button>

      {tarifyVidet && (<>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-3" role="radiogroup" aria-label={t('membership.planLabel')}>
        {NABIDKA.map((x) => {
          // a plan without the chosen period (quarter is Lite only) shows its yearly price
          const o = x.prices[period] ? period : 'year';
          return (
          <button key={x.tier} type="button" role="radio" aria-checked={tier === x.tier}
            onClick={() => {
              setTier(x.tier);
              if (!x.prices[period]) setPeriod('year'); // čtvrtletí má jen Lite
              setOrderDone(null); setError('');
            }}
            className={`flex flex-col justify-start rounded-lg border p-3 text-left transition-colors ${
              tier === x.tier ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-primary/50'}`}
            data-testid={`plan-${x.tier}`}>
            {/* the recommended plan is marked only while choosing what to buy, not to somebody who already pays;
                side by side the other cards keep the same height free, so the prices stay in one row */}
            {kNakupu && (x.recommended
              ? <div className="mb-1.5 h-5 self-start rounded-full bg-primary/10 px-2 text-xs leading-5 font-medium text-primary" data-testid={`recommended-${x.tier}`}>{t('membership.recommended')}</div>
              : <div className="hidden sm:block mb-1.5 h-5" aria-hidden="true" />)}
            <div className="font-medium text-sm">{t(`membership.plan.${x.tier}`)}</div>
            {/* struck-through monthly price on its own line (kept empty for monthly so the cards align) */}
            <div className="mt-1 min-h-5 text-sm text-muted-foreground" data-testid={`was-${x.tier}`}>
              {o !== 'month' && <s>{kc(x.prices.month)} Kč</s>}
            </div>
            <div className="text-lg font-bold whitespace-nowrap" data-testid={`price-${x.tier}`}>
              {kc(perMonth(x.prices[o], o))} Kč
              <span className="text-xs font-normal text-muted-foreground"> {t('membership.perMonth')}</span>
            </div>
            <div className="min-h-4 text-xs text-muted-foreground" data-testid={`total-${x.tier}`}>
              {o !== 'month' && t(`membership.total.${o}`, { amount: kc(x.prices[o]) })}
            </div>
            <ul className="mt-2 space-y-1">
              {funkce(x.tier).map((f) => (
                <li key={f} className="flex gap-1.5 text-xs text-muted-foreground">
                  <Check className="h-3.5 w-3.5 mt-px shrink-0 text-primary" />{f}
                </li>
              ))}
            </ul>
          </button>
          );
        })}
      </div>

      <a href={t('membership.pricingUrl')} target="_blank" rel="noopener noreferrer" data-testid="compare-plans"
        className="inline-flex items-center gap-1 text-sm text-primary hover:underline mb-3">
        {t('membership.compareLink')}<ExternalLink className="h-3.5 w-3.5" />
      </a>

      <div className="flex flex-wrap items-center gap-2 mb-4" role="radiogroup" aria-label={t('membership.periodLabel')}>
        {OBDOBI.filter((o) => vybrany.prices[o]).map((o) => (
          <button key={o} type="button" role="radio" aria-checked={period === o}
            onClick={() => { setPeriod(o); setOrderDone(null); setError(''); }}
            className={`rounded-full border px-3 py-1 text-sm transition-colors ${
              period === o ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:border-primary/50'}`}
            data-testid={`period-${o}`}>
            {t(`membership.periodPick.${o}`)}
          </button>
        ))}
        {period === 'year' && (
          <span className="text-xs text-muted-foreground">{t('membership.yearFree')}</span>
        )}
      </div>

      {orderDone ? (
        <div className="rounded-lg border border-primary/40 bg-primary/5 p-4 text-sm" data-testid="order-done">
          <p className="flex items-center gap-2 font-medium"><Check className="h-4 w-4" />
            {t('membership.orderReceived')}</p>
          <p className="text-muted-foreground mt-1">
            {t('membership.orderReceivedHint', { amount: orderDone.amount ?? cena })}
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {cardUrl && (
            <Button asChild>
              <a href={cardUrl} target="_blank" rel="noopener noreferrer" data-testid="pay-card">
                <CreditCard className="h-4 w-4 mr-2" />{t('membership.payByCard')}
              </a>
            </Button>
          )}
          {prevodem && (
            <Button variant="outline" onClick={objednatPrevodem}
              disabled={ordering || !billingComplete} data-testid="order-transfer">
              {ordering ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Landmark className="h-4 w-4 mr-2" />}
              {t('membership.orderByTransfer')}
            </Button>
          )}
          {(!samoobsluha || (!cardUrl && !vybrany.transferYear)) && (
            <Button asChild variant={kNakupu ? 'default' : 'outline'}>
              <a href={mailto} data-testid="write-us"><Mail className="h-4 w-4 mr-2" />{t('membership.writeUs')}</a>
            </Button>
          )}
          {prevodem && !billingComplete && (
            <span className="text-sm text-amber-600 dark:text-amber-400">{t('membership.billingFirst')}</span>
          )}
          <span className="text-sm text-muted-foreground basis-full" data-testid="membership-note">
            {!samoobsluha
              ? t(kNakupu ? 'membership.ownServerByMail' : 'membership.changeByMail')
              : !cardLink
                ? t(prevodem ? 'membership.cardUnavailable'
                  : vybrany.transferYear ? 'membership.cardUnavailableNoTransfer' : 'membership.cardUnavailableWrite')
                : [t('membership.payerEmail'), vybrany.transferYear && !prevodem && t('membership.transferYearlyOnly')].filter(Boolean).join(' ')}
          </span>
        </div>
      )}
      {error && <p className="text-sm text-destructive mt-2">{error}</p>}
      </>)}
    </div>
  );
}
