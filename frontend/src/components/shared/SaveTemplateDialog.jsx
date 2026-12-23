import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { LayoutGrid, Building2, Lock, Hash, AlarmClock } from 'lucide-react';
import BusyIcon from '@/components/shared/BusyIcon';
import { useDialogForm } from '@/hooks/useDialogForm';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { useToast } from '@/components/ui/use-toast';
import { mapToTemplateNodes } from '@/lib/templateConvert';
import { recurrenceOf } from '@/lib/recurrenceRule';
import { remapRuleIds } from '@/lib/ruleRemap';
import { categoryLabels } from '@/lib/templateCategories';
import { notifyFailure } from '@/lib/notifyFailure';

// labely dnů přes common:weekdayAcc.* (4. pád)
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

const NEW = '__new__';
const NEW_TEXTS = { description: '', category: 'procesy' };

// Uložení aktuální mapy jako šablony organizace. Termíny uzlů se převedou
// na „dny od startu" (počítáno ode dneška) — šablona je tak opakovatelná.
export default function SaveTemplateDialog({ open, mapTitle, mapKind = '', rules = [], nodes, edges, onClose }) {
  const { t } = useTranslation('editor');
  const { user } = useAuth();
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('procesy');
  const [target, setTarget] = useState(NEW); // NEW = nová šablona, jinak id vlastní k přepsání
  const [visibility, setVisibility] = useState('org');
  const [numbering, setNumbering] = useState(false);
  const [autoCreate, setAutoCreate] = useState(''); // '' | weekly | monthly
  const [autoDay, setAutoDay] = useState(1);
  const [myTemplates, setMyTemplates] = useState([]);
  const [filled, setFilled] = useState(NEW_TEXTS); // what the chosen target filled in — a text changed since is the person's own
  // The day the window shows is the day that is saved: "every month, on the 15th" switched to "every week" shows
  // Monday, but day 15 was saved and such a project was never created (analysis 6, F4-04).
  const day = autoDay >= 1 && autoDay <= (autoCreate === 'weekly' ? 7 : 31) ? autoDay : 1;
  const f = useDialogForm({ open, onClose, onError: (e) => notifyFailure(t('saveTemplate.saveFailed'), e) });

  useEffect(() => {
    if (!open) return;
    setName(mapTitle || '');
    setDescription('');
    setCategory('procesy');
    setTarget(NEW);
    setFilled(NEW_TEXTS);
    setVisibility('org');
    setNumbering(false);
    setAutoCreate('');
    setAutoDay(1);
    base44.entities.Template.filter({ owner: user?.id }, '-updated_date', 100)
      .then(setMyTemplates)
      .catch(() => setMyTemplates([]));
  }, [open, mapTitle, user]);

  const hasProcessMeta = (nodes || []).some((n) => n.data?.owner || n.data?.deadline || n.data?.waitForChildren);

  const handleSave = () => {
    if (!name.trim()) return;
    return f.run(async () => {
      const { ai_nodes: aiNodesRaw, nodeIdMap } = mapToTemplateNodes(nodes, edges);
      // opakované kroky (čistá opakovací pravidla) jdou do šablony jako pravidla
      // s šablonovými id; jejich termín si projekt dopočítá z rytmu (první
      // výskyt), ne z ofsetu — jinak by se z šablony procesu stala šablona
      // s harmonogramem (styl Proces, 21. 10. 2026)
      const opakovani = (nodes || []).map((n) => ({ n, st: recurrenceOf(rules, n.id) }))
        .filter((x) => x.st && !x.st.custom && nodeIdMap[x.n.id]);
      const opakovaneId = new Set(opakovani.map((x) => nodeIdMap[x.n.id]));
      const aiNodes = aiNodesRaw.map((n) => (opakovaneId.has(n.id) ? { ...n, deadline_offset_days: null } : n));
      const tplRules = opakovani.map((x, i) => ({ id: `r${i + 1}`, ...remapRuleIds(x.st.rule, nodeIdMap) }));
      const rootTitle = aiNodes.find((n) => !n.parentId)?.title || name.trim();
      const payload = {
        title: name.trim(),
        description: description.trim(),
        category,
        icon: 'Workflow',
        goal: rootTitle,
        node_type: nodes.find((n) => n.type === 'apexNode')?.data?.goalType || '', // typy zrušeny; pole ponecháno prázdné
        ai_nodes: aiNodes,
        visibility,
        // {nazev} = název šablony (nebo vlastní název při zakládání), {rok}-{n} =
        // řada s rokem — „Nabídka 2026-1"; nový rok začne novou řadu od 1
        number_format: numbering ? '{nazev} {rok}-{n}' : '',
        // task_seeds zrušeny 17. 8. 2026 (slovník): řešitel + lhůta žijí na uzlech
        task_seeds: [],
        auto_create: autoCreate,
        auto_day: autoCreate ? day : 0,
        map_kind: mapKind === 'process' ? 'process' : '',
        // always, also empty: a kept rule of the overwritten template would land on a different step
        rules: tplRules,
      };
      if (target === NEW) {
        await base44.entities.Template.create(payload);
      } else {
        await base44.entities.Template.update(target, payload);
      }
      toast({
        title: t('saveTemplate.savedToast'),
        description: t(visibility === 'personal' ? 'saveTemplate.savedPersonalDesc' : 'saveTemplate.savedOrgDesc', { name: name.trim() }),
      });
      onClose();
    });
  };

  return (
    <Dialog open={open} onOpenChange={f.onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LayoutGrid className="w-4 h-4 text-primary" /> {t('saveTemplate.title')}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="tpl-name">{t('saveTemplate.nameLabel')}</Label>
            <Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tpl-desc">{t('saveTemplate.descLabel')}</Label>
            <Textarea id="tpl-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder={t('saveTemplate.descPlaceholder')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>{t('saveTemplate.categoryLabel')}</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(categoryLabels).map(([k, v]) => (
                    <SelectItem key={k} value={k}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t('saveTemplate.targetLabel')}</Label>
              <Select
                value={target}
                onValueChange={(v) => {
                  setTarget(v);
                  const tpl = myTemplates.find((x) => x.id === v);
                  const own = tpl ? { description: tpl.description || '', category: tpl.category || NEW_TEXTS.category } : NEW_TEXTS;
                  if (description === filled.description) setDescription(own.description);
                  if (category === filled.category) setCategory(own.category);
                  setFilled(own);
                  if (v === NEW) {
                    setNumbering(false);
                    setAutoCreate('');
                    setAutoDay(1);
                  } else if (tpl) {
                    setVisibility(tpl.visibility === 'personal' ? 'personal' : 'org');
                    setNumbering(!!tpl.number_format);
                    setAutoCreate(tpl.auto_create || '');
                    setAutoDay(tpl.auto_day || 1);
                  }
                }}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NEW}>{t('saveTemplate.targetNew')}</SelectItem>
                  {myTemplates.map((tpl) => (
                    <SelectItem key={tpl.id} value={tpl.id}>{t('saveTemplate.targetOverwrite', { title: tpl.title })}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{t('saveTemplate.visibilityLabel')}</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setVisibility('org')}
                className={`flex items-center gap-2 rounded-lg border-2 p-2.5 text-sm text-left transition-all ${
                  visibility === 'org' ? 'border-primary bg-primary/5' : 'border-border hover:border-muted-foreground/40'
                }`}
              >
                <Building2 className="w-4 h-4 text-primary shrink-0" />
                <span>
                  <span className="font-medium block">{t('saveTemplate.visibilityOrg')}</span>
                  <span className="text-2xs text-muted-foreground">{t('saveTemplate.visibilityOrgDesc')}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => setVisibility('personal')}
                className={`flex items-center gap-2 rounded-lg border-2 p-2.5 text-sm text-left transition-all ${
                  visibility === 'personal' ? 'border-primary bg-primary/5' : 'border-border hover:border-muted-foreground/40'
                }`}
              >
                <Lock className="w-4 h-4 text-primary shrink-0" />
                <span>
                  <span className="font-medium block">{t('saveTemplate.visibilityPersonal')}</span>
                  <span className="text-2xs text-muted-foreground">{t('saveTemplate.visibilityPersonalDesc')}</span>
                </span>
              </button>
            </div>
          </div>
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setNumbering((v) => !v)}
              className={`w-full flex items-center gap-2 rounded-lg border-2 p-2.5 text-sm text-left transition-all ${
                numbering ? 'border-primary bg-primary/5' : 'border-border hover:border-muted-foreground/40'
              }`}
            >
              <Hash className="w-4 h-4 text-primary shrink-0" />
              <span>
                <span className="font-medium block">{t('saveTemplate.numberingLabel')}</span>
                <span className="text-2xs text-muted-foreground">{t('saveTemplate.numberingDesc')}</span>
              </span>
            </button>
            {numbering && (
              <p className="text-2xs text-muted-foreground">
                {t('saveTemplate.numberingHint', { name: name.trim() || t('saveTemplate.nameFallback'), year: new Date().getFullYear() })}
              </p>
            )}
          </div>


          <div className="space-y-1.5">
            <Label>{t('saveTemplate.autoLabel')}</Label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { value: '', label: t('saveTemplate.autoOff') },
                { value: 'weekly', label: t('saveTemplate.autoWeekly') },
                { value: 'monthly', label: t('saveTemplate.autoMonthly') },
              ].map((o) => (
                <button
                  key={o.value || 'off'}
                  type="button"
                  onClick={() => {
                    setAutoCreate(o.value);
                    if (o.value && !numbering) setNumbering(true); // ať se projekty nejmenují stejně
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border-2 p-2 text-sm transition-all ${
                    autoCreate === o.value ? 'border-primary bg-primary/5 font-medium' : 'border-border hover:border-muted-foreground/40'
                  }`}
                >
                  {o.value && <AlarmClock className="w-3.5 h-3.5 text-primary" />}
                  {o.label}
                </button>
              ))}
            </div>
            {autoCreate === 'weekly' && (
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">{t('saveTemplate.weeklyPrefix')}</span>
                <Select value={String(day)} onValueChange={(v) => setAutoDay(Number(v))}>
                  <SelectTrigger className="h-8 w-36"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {WEEKDAYS.map((d) => (
                      <SelectItem key={d} value={String(d)}>{t(`common:weekdayAcc.${d}`)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-2xs text-muted-foreground">{t('saveTemplate.weeklySuffix')}</span>
              </div>
            )}
            {autoCreate === 'monthly' && (
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">{t('saveTemplate.monthlyPrefix')}</span>
                <Select value={String(day)} onValueChange={(v) => setAutoDay(Number(v))}>
                  <SelectTrigger className="h-8 w-32"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-60">
                    {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                      <SelectItem key={d} value={String(d)}>{t('saveTemplate.monthlyDay', { day: d })}</SelectItem>
                    ))}
                    <SelectItem value="31">{t('saveTemplate.monthlyLastDay')}</SelectItem>
                  </SelectContent>
                </Select>
                <span className="text-2xs text-muted-foreground">{t('saveTemplate.monthlySuffix')}</span>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {hasProcessMeta ? t('saveTemplate.footerProcess') : t('saveTemplate.footerPlain')}
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('common:actions.cancel')}</Button>
          <Button onClick={handleSave} disabled={!name.trim() || f.busy}>
            <BusyIcon busy={f.busy} />
            {t('saveTemplate.saveButton')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
