import { askIrreversible, sayDone } from '@/lib/confirmUndo';
import { useState, useEffect, useCallback } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Loader2, Send, Trash2, MessageSquare } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { getInitials } from '@/lib/nodeMeta';
import { intlLocale } from '@/lib/locale';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/components/ui/use-toast';
import ListState from '@/components/shared/ListState';
import BusyIcon from '@/components/shared/BusyIcon';
import { useBusy } from '@/hooks/useBusy';
import { usePersonLabel } from '@/lib/people';

const PAGE = 100; // comments loaded at once — the NEWEST ones

// Jedno diskusní vlákno pro obě kolekce (comments uzlů i task_comments úkolů).
// entity = 'Comment' | 'TaskComment'; filter = identifikace vlákna
// (Comment: {goalmap_id, node_id}, TaskComment: {task_id}).
export default function CommentThread({ entity, filter, onCountChange }) {
  const nameOf = usePersonLabel(); // a person is shown by name (lib/people.js)
  const { t } = useTranslation('tasks');
  const { user } = useAuth();
  const [comments, setComments] = useState([]);
  const [text, setText] = useState('');
  const { toast } = useToast();
  const [olderHidden, setOlderHidden] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [submitting, run] = useBusy();
  const [deleting, runDelete] = useBusy();

  const ready = filter && Object.values(filter).every(Boolean);
  const filterKey = JSON.stringify(filter);

  const loadComments = useCallback(async () => {
    if (!ready) return;
    setLoading(true);
    try {
      // newest first from the server, shown oldest → newest: with more than PAGE comments it used to be
      // the newest ones that were missing — including the one just written, after reopening (F6-07)
      const result = ((await base44.entities[entity].filter(filter, '-created_date', PAGE)) || []).slice().reverse();
      setComments(result);
      setOlderHidden(result.length >= PAGE);
      onCountChange?.(result.length);
      setLoadError(null);
    } catch (e) {
      console.error(e);
      setLoadError(e || true); // comments that did not load are not "no comments yet" (x2-3)
    } finally {
      setLoading(false);
    }
     
  }, [entity, filterKey, ready]);

  useEffect(() => {
    setText('');
    if (ready) loadComments();
    else setComments([]);
  }, [loadComments, ready]);

  const handleAdd = () => run(async () => {
    if (!text.trim() || !ready) return;
    try {
      const created = await base44.entities[entity].create({ ...filter, text: text.trim() });
      setComments((prev) => {
        const next = [...prev, created];
        onCountChange?.(next.length);
        return next;
      });
      setText('');
    } catch (e) {
      console.error(e);
      toast({ title: t('common:misc.saveFailed'), variant: 'destructive' }); // the text stays in the field
    }
  });

  // A comment is not in the editor's Undo (decision 17) and the server keeps no copy → ask first,
  // with the beginning of the comment as its name.
  const handleDelete = async (c) => {
    const commentId = c.id;
    const name = String(c.text || '').replace(/\s+/g, ' ').trim();
    if (!(await askIrreversible('ask.comment', { name: name.length > 60 ? `${name.slice(0, 60)}…` : name }))) return;
    await runDelete(async () => {
    try {
      await base44.entities[entity].delete(commentId);
      setComments((prev) => {
        const next = prev.filter((x) => x.id !== commentId);
        onCountChange?.(next.length);
        return next;
      });
      sayDone('done.commentDeleted');
    } catch (e) {
      console.error(e);
      toast({ title: t('comments.deleteFailed'), variant: 'destructive' });
    }
    }, { key: commentId });
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    return d.toLocaleDateString(intlLocale(), { day: 'numeric', month: 'short' }) +
      ' ' + d.toLocaleTimeString(intlLocale(), { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="space-y-2 pt-2 border-t">
      <div className="flex items-center gap-2">
        <MessageSquare className="w-4 h-4 text-muted-foreground" />
        <Label className="text-sm font-medium">{t('comments.heading', { count: comments.length })}</Label>
      </div>

      <ListState compact="sm" testid="comments" loading={loading} error={loadError} onRetry={loadComments} empty={loading || comments.length === 0}
        emptyState={<p className="text-xs text-muted-foreground py-2">{t('comments.empty')}</p>}>
        <div className="space-y-2 max-h-40 overflow-y-auto">
          {olderHidden && <p className="text-3xs text-muted-foreground" data-testid="comments-older-hidden">{t('comments.olderHidden', { count: PAGE })}</p>}
          {comments.map((c) => (
            <div key={c.id} className="flex gap-2 p-2 rounded-lg bg-secondary/50">
              <span className="w-6 h-6 rounded-full bg-primary/20 text-primary text-3xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                {getInitials(nameOf(c.author_email)) || '?'}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium truncate" title={c.author_email || undefined}>{nameOf(c.author_email) || t('comments.anonymous')}</span>
                  <span className="text-3xs text-muted-foreground shrink-0">{formatDate(c.created_date)}</span>
                </div>
                <p className="text-xs text-foreground mt-0.5 break-words whitespace-pre-wrap">{c.text}</p>
              </div>
              {c.author_email === user?.email && (
                <button
                  onClick={() => handleDelete(c)}
                  disabled={!!deleting}
                  className="text-muted-foreground hover:text-destructive transition-colors shrink-0 mt-0.5 disabled:opacity-50"
                  title={t('comments.deleteTitle')}
                >
                  <BusyIcon busy={deleting === c.id} icon={Trash2} className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </ListState>

      <div className="flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), handleAdd())}
          placeholder={t('comments.inputPlaceholder')}
          className="kb-tap flex-1 h-8 px-2 rounded-md border border-input bg-background text-sm outline-none focus:ring-2 focus:ring-ring"
          disabled={submitting || !ready}
        />
        <Button size="icon" className="kb-tap" onClick={handleAdd} disabled={submitting || !text.trim() || !ready} title={t('comments.addTitle')}>
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </Button>
      </div>
    </div>
  );
}
