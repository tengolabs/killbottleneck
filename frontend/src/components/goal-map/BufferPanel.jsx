import { sayDone } from '@/lib/confirmUndo';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { readMoves, addMove, dropMove, settledBy } from '@/lib/bufferMoves';
import { askDelete } from '@/lib/appDialogs';
import { useSpodekHlavicky } from '@/hooks/useSpodekHlavicky';
import { useTranslation } from 'react-i18next';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { X, Plus, Trash2, Inbox, GripVertical, ArrowRight, Loader2, Pencil, Calendar, X as XIcon, Network, Sparkles } from 'lucide-react';
import DatePicker from '@/components/DatePicker';
import { intlLocale } from '@/lib/locale';
import { popisJakoText } from '@/lib/popisFormat';
import { useAsistent } from '@/lib/AsistentContext';
import { notifyFailure } from '@/lib/notifyFailure';
import i18next from 'i18next';
import ListState from '@/components/shared/ListState';
import { useBusy } from '@/hooks/useBusy';

export const BUFFER_DRAG_MIME = 'application/kb-buffer';

// Osobní zásobník nápadů — sdílený napříč všemi mapami uživatele.
// Stav vlastní editor (hook), aby mohl odkládat uzly z mapy a mazat po vložení.
export function useBufferNodes(user) {
  const [allItems, setItems] = useState([]);
  // ideas on their way into a map (KB-02): still in the database, not shown in the panel
  const [moving, setMoving] = useState(() => new Set(readMoves(user?.id || '').map((m) => m.itemId)));
  const [loading, setLoading] = useState(false);
  // loaded = proběhl aspoň jeden fetch — odlišuje „ještě nenačteno" od „prázdný zásobník"
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);

  const userId = user?.id || '';
  const refresh = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      setItems(await base44.entities.BufferNode.list('-created_date'));
      setError(null);
    } catch (e) {
      // a buffer that did not load is not an empty buffer — the panel says so (x2-3)
      setError(e || true);
    } finally {
      setLoading(false);
      setLoaded(true);
    }
    // the ID, not the identity of the `user` object (patchUser makes a new one — F3-04)
  }, [userId]);

  useEffect(() => { refresh(); }, [refresh]);

  // Zásobník změnil někdo mimo tento hook (AI asistent přidal nápad nebo ho
  // přesunul do projektu) → znovu načíst hned, ne až po reloadu stránky.
  // Bez toho asistent řekl „nápad je v zásobníku“, záznam v DB byl, ale panel
  // ho neukázal (13. 9. 2026, tengo).
  useEffect(() => {
    if (!user) return undefined;
    const tick = () => { refresh(); };
    window.addEventListener('kb-buffer-changed', tick);
    return () => window.removeEventListener('kb-buffer-changed', tick);
  }, [user, refresh]);

  const add = useCallback(async ({ title, description = '', color = '', deadline = '', planned_on = '' }) => {
    const item = await base44.entities.BufferNode.create({ title, description, color, deadline, planned_on });
    setItems((prev) => [item, ...prev]);
    return item;
  }, []);

  const remove = useCallback(async (id) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
    try {
      await base44.entities.BufferNode.delete(id);
      return true;
    } catch (e) {
      // the idea comes back into the list — say why, it used to reappear without a word
      refresh();
      notifyFailure(i18next.t('common:failure.deleteFailed'), e);
      return false;
    }
  }, [refresh]);

  // KB-02: an idea moved into a map leaves the buffer only after a save of the map holding its task
  // was confirmed — until then it is merely hidden here (see lib/bufferMoves.js).
  const syncMoving = useCallback(() => setMoving(new Set(readMoves(userId).map((m) => m.itemId))), [userId]);
  useEffect(() => { syncMoving(); }, [syncMoving]); // the user is known only after the first render
  const startMove = useCallback((item, nodeId, mapId) => {
    addMove(userId, { itemId: item.id, nodeId, mapId });
    syncMoving();
  }, [userId, syncMoving]);
  // the move is called off (Undo before the save, the task never reached the map): the idea shows again
  const cancelMove = useCallback((itemId) => {
    const was = readMoves(userId).some((m) => m.itemId === itemId);
    dropMove(userId, itemId);
    syncMoving();
    return was;
  }, [userId, syncMoving]);
  // a save (or a load) of `mapId` with `nodes`: finish the moves it settles. A failed delete keeps
  // the move written down and the idea hidden — the next save or opening of the map tries again.
  const settle = useCallback(async (mapId, nodes) => {
    if (!userId) return;
    const { done, gone } = settledBy(userId, mapId, nodes);
    for (const m of gone) dropMove(userId, m.itemId);
    for (const m of done) {
      try {
        await base44.entities.BufferNode.delete(m.itemId);
        dropMove(userId, m.itemId);
      } catch (e) {
        if (e && e.status === 404) dropMove(userId, m.itemId); // deleted already (another tab, the assistant)
        else console.warn('buffer: the idea stays until the next save', e && e.status);
      }
    }
    if (done.length || gone.length) {
      const left = new Set(readMoves(userId).map((m) => m.itemId));
      const finished = new Set(done.filter((m) => !left.has(m.itemId)).map((m) => m.itemId));
      syncMoving();
      if (finished.size) setItems((prev) => prev.filter((i) => !finished.has(i.id)));
    }
  }, [userId, syncMoving]);
  const items = useMemo(() => allItems.filter((i) => !moving.has(i.id)), [allItems, moving]);

  const update = useCallback(async (id, patch) => {
    const item = await base44.entities.BufferNode.update(id, patch);
    setItems((prev) => prev.map((i) => (i.id === id ? item : i)));
    return item;
  }, []);

  return { items, loading, loaded, error, add, remove, update, refresh, startMove, cancelMove, settle, isMoving: (id) => moving.has(id) };
}

const formatDeadline = (d) => {
  const date = new Date(d);
  return isNaN(date) ? d : date.toLocaleDateString(intlLocale());
};

// Převod nápadu na úkol — přesun (nápad zmizí, vznikne úkol v CÍLOVÉM projektu;
// úkol bez projektu neexistuje, server ho odmítne). Cíl vybírá volající:
// stránka Úkoly přes dialog, editor mapy použije otevřený projekt.
export function BufferEditDialog({ item, onSave, onClose }) {
  const { t } = useTranslation('editor');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deadline, setDeadline] = useState('');
  const [saving, run] = useBusy();

  useEffect(() => {
    if (item) {
      setTitle(item.title || '');
      setDescription(item.description || '');
      setDeadline(item.deadline || '');
    }
  }, [item]);

  const handleSave = () => {
    if (!title.trim()) return;
    run(async () => {
      await onSave(item.id, { title: title.trim(), description, deadline });
      onClose();
    }, { failed: t('common:misc.saveFailed') }); // on a failure the dialog stays open with the text
  };

  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('buffer.editTitle')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="buffer-title">{t('tasks:taskDialog.labelTitle')}</Label>
            <Input
              id="buffer-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSave()}
              autoFocus
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="buffer-desc">{t('tasks:taskDialog.labelDescription')}</Label>
            <Textarea
              id="buffer-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={4}
              placeholder={t('buffer.descPlaceholder')}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="buffer-deadline">{t('tasks:taskDialog.labelDeadline')}</Label>
            <div className="flex gap-2">
              <DatePicker id="buffer-deadline" value={deadline} onChange={setDeadline} className="flex-1 h-8" />
              {deadline && (
                <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setDeadline('')} title={t('tasks:taskDialog.clearDeadline')}>
                  <XIcon className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common:actions.cancel')}
          </Button>
          <Button onClick={handleSave} disabled={!title.trim() || saving}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : t('common:actions.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// fixed: na stránkách, co rolují (titulka), se panel ukotví k oknu;
// v editoru zůstává absolute uvnitř plátna (pod hlavičkou).
// leftOffset: posun zavřeného ouška doprava (px) — když je otevřený DRUHÝ levý
// panel, ouško se přilepí na jeho hranu místo plavání přes jeho obsah.
export default function BufferPanel({ buffer, canEdit, onInsert, onConvert, open, onToggle, fixed = false, leftOffset = 0 }) {
  const { t } = useTranslation('editor');
  // „Roztřídit s AI“ (1. 10. 2026): asistent roztřídí zásobník (balíček trideni, varianta zásobník) —
  // jen kde asistent běží a je co třídit (aspoň 2 nápady)
  const asistent = useAsistent();
  const { setLeftPanelWidth } = asistent;
  useEffect(() => { if (!open) return undefined; setLeftPanelWidth('buffer', 288); return () => setLeftPanelWidth('buffer', 0); }, [open, setLeftPanelWidth]); // sm:w-72
  const [newTitle, setNewTitle] = useState('');
  const [adding, run] = useBusy();
  const [editItem, setEditItem] = useState(null);
  const { items, loading } = buffer;
  const toggle = onToggle;
  const pos = fixed ? 'fixed' : 'absolute';
  // fixed ouško: pod skutečnou hlavičkou (na telefonu dvouřádkovou), ne pevných 64 px
  const spodek = useSpodekHlavicky(fixed);
  // fixed (Home/Tasks): an assistant docked on the LEFT takes the edge → start next to it (10 Nov 2026)
  const levo = fixed ? asistent.leftInset || 0 : 0;

  const handleAdd = async () => {
    const title = newTitle.trim();
    if (!title) return;
    run(async () => {
      await buffer.add({ title });
      setNewTitle('');
    }, { failed: t('common:misc.saveFailed') }); // on a failure the text stays in the field
  };

  if (!open) {
    return (
      <button
        onClick={toggle}
        data-testid="buffer-toggle"
        title={t('tasks:taskTable.bufferSection')}
        aria-label={t('tasks:taskTable.bufferSection')}
        style={{ left: leftOffset + levo, marginTop: asistent.railOffset || 0, ...(fixed ? { top: spodek + 8 } : {}) }}
        className={`${pos} ${fixed ? '' : 'top-16'} z-30 kb-tap flex items-center justify-center gap-1.5 rounded-r-lg border bg-card px-2 py-2.5 shadow-md hover:bg-secondary transition-all ${leftOffset || levo ? '' : 'border-l-0'}`}
      >
        <Inbox className="w-4 h-4 text-primary" />
        {items.length > 0 && (
          <span className="min-w-5 h-5 px-1 rounded-full bg-primary text-primary-foreground text-xs font-semibold flex items-center justify-center">
            {items.length}
          </span>
        )}
      </button>
    );
  }

  return (
    <div data-testid="buffer-panel" style={fixed ? { top: spodek, left: levo } : undefined} className={`${pos} left-0 ${fixed ? '' : 'top-0'} bottom-0 w-full sm:w-72 bg-card border-r shadow-xl flex flex-col z-20`}>
      <div className="kb-lista-2 h-12 border-b flex items-center justify-between px-4 shrink-0">
        {/* klik na ikonku/název zavírá stejně jako křížek — jedním klikem tam i zpět */}
        <button onClick={toggle} title={t('buffer.closeTitle')} className="flex items-center gap-2 hover:opacity-70 transition-opacity">
          <Inbox className="w-4 h-4 text-primary" />
          <span className="font-heading font-semibold text-sm">{t('buffer.heading')}</span>
          {items.length > 0 && (
            <span className="text-xs text-muted-foreground">({items.length})</span>
          )}
        </button>
        <Button variant="ghost" size="icon" className="kb-tap-area h-7 w-7" onClick={toggle} aria-label={t('common:actions.close')}>
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="p-3 border-b shrink-0">
        <div className="flex gap-2">
          <Input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
            placeholder={t('buffer.newPlaceholder')}
            className="h-8 text-sm"
          />
          <Button size="icon" className="h-8 w-8 shrink-0" onClick={handleAdd} disabled={!newTitle.trim() || adding}>
            {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          </Button>
        </div>
        {asistent.funkcni && items.length >= 2 && (
          <Button variant="outline" size="sm" className="mt-2 w-full h-8 text-xs" title={t('buffer.sortAiHint')} onClick={() => asistent.spust('trideni', { zdroj: 'zasobnik' })} data-testid="buffer-roztridit">
            <Sparkles className="w-3.5 h-3.5 mr-1.5 text-primary" />{t('buffer.sortAi')}
          </Button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        <ListState compact testid="buffer" loading={loading} error={buffer.error} onRetry={buffer.refresh} empty={items.length === 0} emptyState={(
          <div className="text-center text-muted-foreground text-sm py-8">
            <Inbox className="w-8 h-8 mx-auto mb-2 opacity-40" />
            <p>{t('buffer.emptyTitle')}</p>
            <p className="text-xs mt-1">{t('buffer.emptyHint')}</p>
          </div>
        )} />
        {items.map((item) => (
          <div
            key={item.id}
            data-testid="buffer-item"
            draggable={canEdit}
            onDragStart={(e) => {
              e.dataTransfer.setData(BUFFER_DRAG_MIME, JSON.stringify(item));
              e.dataTransfer.effectAllowed = 'move';
            }}
            className={`group rounded-lg border bg-background p-2.5 flex items-start gap-2 ${canEdit ? 'cursor-grab active:cursor-grabbing' : ''}`}
          >
            {canEdit && <GripVertical className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground/50" />}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium break-words">{item.title}</p>
              {item.description && (
                <p className="text-xs text-muted-foreground break-words line-clamp-2 mt-0.5">{popisJakoText(item.description)}</p>
              )}
              {item.deadline && (
                <span className="inline-flex items-center gap-1 text-3xs font-medium mt-1 px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground">
                  <Calendar className="w-2.5 h-2.5" />
                  {formatDeadline(item.deadline)}
                </span>
              )}
            </div>
            <div className="flex flex-col gap-1 shrink-0 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100">
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  title={t('buffer.insertTitle')}
                  onClick={() => onInsert(item)}
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              )}
              {/* vložení do projektu (výběr mapy dodá stránka) — uzel pod hlavní
                  cíl; převod na volný úkolový záznam byl pozůstatek a je pryč
                  (Richard 7. 8. 2026: „uzel je úkol a musí být vždy v mapě") */}
              {onConvert && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  title={t('tasks:taskTable.insertToProject')}
                  onClick={() => onConvert(item)}
                >
                  <Network className="w-3.5 h-3.5" />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                title={t('common:actions.edit')}
                onClick={() => setEditItem(item)}
              >
                <Pencil className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-destructive/70 hover:text-destructive"
                title={t('tasks:taskTable.deleteFromBuffer')}
                onClick={async () => {
                  // STEJNÉ potvrzení jako na stránce Úkoly — tady chybělo a na
                  // mobilu (drobné ikonky, žádný tooltip) stálo Richarda nápad,
                  // nenávratně (7. 8. 2026 v noci, ověřeno v datech instance).
                  if (!(await askDelete(t('tasks:tasksPage.confirmDeleteIdea', { title: item.title })))) return;
                  if (await buffer.remove(item.id)) sayDone('done.ideaDeleted', { name: item.title });
                }}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        ))}
        {canEdit && items.length > 0 && (
          <p className="text-xs text-muted-foreground text-center pt-2">
            {t('buffer.dragHint')}
          </p>
        )}
      </div>
      <BufferEditDialog item={editItem} onSave={buffer.update} onClose={() => setEditItem(null)} />
    </div>
  );
}
