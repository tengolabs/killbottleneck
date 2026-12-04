import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import PopisEditor from '@/components/shared/PopisEditor';
import { Label } from '@/components/ui/label';
import PersonPicker from '@/components/shared/PersonPicker';

// Kategorie „Pozice" v dialogu uzlu ORGANIZAČNÍ STRUKTURY (mapa kind='org'):
// název + druh (pozice daná strukturou / jmenovaná funkce) + OBSAZENÍ —
// držitel a zástupce TÉTO pozice (zástupce je per pozice, ne per člověk;
// Richard 14. 8. 2026). Nabízejí se JEN členové instance — externí kontakt
// pozici držet nemůže (nemá účet, pravidla by mu nedoručila).

export default function OrgSection({ s, members = [] }) {
  const { t } = useTranslation('editor');
  const conflict = s.holder && s.deputy && s.holder === s.deputy;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="org-title">{t('nodeDialog.org.titleLabel')}</Label>
        <Input id="org-title" value={s.title} onChange={(e) => s.setTitle(e.target.value)}
          placeholder={t('nodeDialog.org.titlePlaceholder')} />
      </div>

      <div className="space-y-2">
        <Label>{t('nodeDialog.org.kindLabel')}</Label>
        <div className="flex gap-2">
          {['position', 'function'].map((k) => (
            <button
              key={k}
              type="button"
              data-testid={`org-kind-${k}`}
              onClick={() => s.setPositionKind(k)}
              className={`flex-1 px-3 py-2 rounded-lg border-2 text-sm font-medium transition-all ${
                s.positionKind === k ? 'border-primary bg-primary/5' : 'border-border'
              }`}
            >
              {t(`nodeDialog.org.kind_${k}`)}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t(`nodeDialog.org.kindHint_${s.positionKind}`)}</p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="org-holder">{t('nodeDialog.org.holderLabel')}</Label>
        {/* the deputy is not offered — holder ≠ deputy (the server would refuse it anyway) */}
        <PersonPicker id="org-holder" testId="org-holder" value={s.holder} onChange={s.setHolder} members={members}
          none={t('nodeDialog.org.vacant')} exclude={s.deputy ? [s.deputy] : undefined} />
        <p className="text-xs text-muted-foreground">{t('nodeDialog.org.holderHint')}</p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="org-deputy">{t('nodeDialog.org.deputyLabel')}</Label>
        <PersonPicker id="org-deputy" testId="org-deputy" value={s.deputy} onChange={s.setDeputy} members={members}
          none={t('nodeDialog.org.noDeputy')} exclude={s.holder ? [s.holder] : undefined} />
        <p className="text-xs text-muted-foreground">{t('nodeDialog.org.deputyHint')}</p>
        {conflict && <p className="text-xs text-destructive">{t('nodeDialog.org.conflict')}</p>}
      </div>

      <div className="space-y-2">
        <Label htmlFor="org-desc">{t('nodeDialog.descriptionLabel')}</Label>
        <PopisEditor id="org-desc" rows={6} value={s.description} onChange={s.setDescription}
          placeholder={t('nodeDialog.org.descPlaceholder')} prilohy={s.files} />
      </div>
    </div>
  );
}
