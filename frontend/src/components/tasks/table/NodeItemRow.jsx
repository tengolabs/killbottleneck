import { TableCell, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { ChevronRight, Pencil, Plus, Calendar, ExternalLink, Inbox, CalendarCheck } from 'lucide-react';
import TaskRowActions from '@/components/shared/TaskRowActions';
import { planState } from '@/lib/taskActions';
import { formatDeadline } from '@/lib/nodeMeta';
import { rhythmLabel } from '@/lib/rhythm';
import { useTranslation } from 'react-i18next';
import { useTaskTable } from './TaskTableContext';
import AssigneePicker from './AssigneePicker';
import { labelForEmail } from '@/lib/memberLabel';
import { RowTimerButton, StatusBadge, NodeIconPopover, deadlineClass } from './RowBits';
import { toast } from '@/components/ui/use-toast';
import { DENIED_CLASS, deniedTitle } from '@/lib/permissions';
import { LIGHT_ROW, LightNodeCells } from './RowWindow';

// Řádek uzlu mapy — osnova projektu. Data žijí v mapě (mapa je nadřazená),
// ale jdou upravit i odsud — stav klikem, osoba pickerem, zbytek dialogem.
// light = the row is far from the screen: the same <tr> with only the title in it (table/RowWindow.jsx);
// rowRef goes on the <tr> in both forms.
export default function NodeItemRow({ item, depth = 0, hasChildren, collapsed, onToggleCollapse, light = false, rowRef }) {
  const { t } = useTranslation('tasks');
  const {
    members,
    accessOf, onShareMap, onContactsChanged,
    meEmail,
    onRowAction,
    rhythms,
    stepPerms,
    isMyWork,
    node: { onEdit, onCycle, onAssign, onAddChild, onOpen: onOpenNode, onSetIcon: onSetNodeIcon, onStash: onStashNodeItem },
  } = useTaskTable();
  if (light) {
    return (
      <TableRow ref={rowRef} {...LIGHT_ROW} className="bg-secondary/20 hover:bg-secondary/20">
        <LightNodeCells item={item} depth={depth} />
      </TableRow>
    );
  }
  const isDone = item.status === 'done';
  // what I may do with THIS step (project level + is it my work + instance lock); a denied
  // control stays in its place, greyed, with the reason — the server would refuse it (x7-1)
  const mine = isMyWork(item.map_id, item.node_id);
  const may = stepPerms(item.map_id, mine);
  // the row's "+" makes a step called "New sub-goal" and opens it to be renamed, so it needs the rename too: a
  // collaborator (who adds, but renames nothing) adds with a typed title — the add line of the project below
  const p = may.addChild && !may.edit ? { ...may, addChild: false } : may;
  // `what` = what the button does; a denied one says both (what + why not)
  const deniedBtn = (action, what) => (p[action] ? {} : {
    'aria-disabled': 'true', 'data-denied': action, title: deniedTitle(what, p.why),
    onClick: (e) => { e.stopPropagation(); toast({ title: p.why }); },
  });
  const deniedCls = (action) => (p[action] ? '' : `${DENIED_CLASS} hover:bg-transparent`);
  // who may not edit the step gets the short window (reads, own status, comments) — the pencil
  // must not promise "deadline, assignee…"
  const pencilTitle = p.edit ? null : t('taskTable.openTask');
  const planned = planState(item.plannedOn);
  const rytmus = item.inProcess ? rhythms?.[item.map_id]?.[item.node_id] : null;
  return (
    <TableRow ref={rowRef} data-row-full="" className="group cursor-pointer bg-secondary/20 hover:bg-secondary/40" onClick={() => onOpenNode(item)}>
      <TableCell className="w-[110px]">
        <StatusBadge task={item} onCycle={onCycle} denied={p.status ? '' : p.why} />
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-1.5" style={{ paddingLeft: `${depth * 1.5}rem` }}>
          {hasChildren ? (
            <button
              onClick={(e) => { e.stopPropagation(); onToggleCollapse(item.id); }}
              className="shrink-0 text-muted-foreground hover:text-foreground"
              title={collapsed ? t('taskTable.expandBranch') : t('taskTable.collapseBranch')}
            >
              <ChevronRight className={`w-4 h-4 transition-transform ${collapsed ? '' : 'rotate-90'}`} />
            </button>
          ) : depth > 0 ? (
            // podkrok bez vlastních podkroků: odrážka „└“ jako na kartě asistenta — bez ní pod šipkou větve
            // „nebylo nic“ a nebylo vidět, že řádek patří pod ten nad ním (Richard 15. 10. 2026)
            <span className="w-4 shrink-0 text-center text-xs leading-none text-muted-foreground" aria-hidden="true" data-testid="task-node-odrazka">└</span>
          ) : (
            <span className="w-4 shrink-0" />
          )}
          {/* kolečko (Target) před názvem pryč — Richard 15. 10. 2026: jen odrážka „└“, nebo ikonka, když si ji uživatel nastaví */}
          {item.icon && <span className="text-sm leading-none shrink-0 w-3.5 text-center">{item.icon}</span>}
          <span className={`text-sm ${item.isApex ? 'font-semibold' : ''} ${isDone ? 'line-through opacity-50' : ''}`}>{item.title}</span>
          {planned && (
            <span
              className="inline-flex items-center gap-0.5 text-3xs font-semibold px-1.5 py-0.5 rounded-full bg-primary/10 text-primary shrink-0"
              title={t(`common:rowActions.planned.${planned}`)}
            >
              <CalendarCheck className="w-2.5 h-2.5" />{t('common:rowActions.plannedBadge')}
            </span>
          )}
          {depth === 0 && (
            <span className="text-3xs font-medium px-1.5 py-0.5 rounded-full bg-primary/10 text-primary shrink-0">
              {t(`taskTable.${item.isApex ? 'apexBadge' : 'nodeBadge'}${item.inProcess ? 'Process' : ''}`)}
            </span>
          )}
          {rytmus && (
            <span className="text-3xs font-medium px-1.5 py-0.5 rounded-full bg-secondary text-muted-foreground shrink-0" data-testid="task-node-rhythm">
              🔁 {rhythmLabel(t, rytmus, item.deadline)}
            </span>
          )}
          {item.waiting && (
            <span
              className="text-3xs font-medium px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 shrink-0"
              title={t('taskTable.waitingTitle')}
            >
              {t('taskTable.waitingBadge')}
            </span>
          )}
          <button
            onClick={(e) => { e.stopPropagation(); onEdit(item); }}
            title={pencilTitle || t('taskTable.editGoalTitle')}
            className="shrink-0 text-muted-foreground hover:text-primary transition-colors"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          {onSetNodeIcon && <NodeIconPopover item={item} onSetNodeIcon={onSetNodeIcon} denied={p.icon ? '' : p.why} />}
        </div>
      </TableCell>
      <TableCell className="hidden md:table-cell">
        <span className="text-xs text-muted-foreground">—</span>
      </TableCell>
      <TableCell className="w-[90px]">
        <AssigneePicker value={item.assignee_email} members={members} onAssign={onAssign ? (email) => onAssign(item, email) : undefined} denied={p.assign ? '' : p.why}
          access={accessOf?.(item.map_id)} onShareAdd={onShareMap ? (email) => onShareMap(item.map_id, email) : undefined} onContactsChanged={onContactsChanged} />
        {item.created_by && item.assignee_email && item.created_by !== item.assignee_email && (
          <span className="block text-3xs text-muted-foreground truncate mt-0.5" title={item.created_by}>
            {t('taskTable.assignedByShort', { email: labelForEmail(members, item.created_by) })}
          </span>
        )}
      </TableCell>
      <TableCell className="w-[110px]">
        {item.deadline ? (
          <span className={`inline-flex items-center gap-1 text-xs whitespace-nowrap ${deadlineClass(item)}`}>
            <Calendar className="w-3 h-3" />
            {formatDeadline(item.deadline)}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell className="w-[110px] text-right">
        {/* hodinky VŽDY viditelné i u cílů-uzlů mapy */}
        <RowTimerButton target={{ node_id: item.node_id, map_id: item.map_id, label: item.title }} />
        {/* Akce se schovávají do hoveru JEN na zařízeních, která hover mají.
            Na dotyku (tablet, telefon v šířce tabulky) hover neexistuje a
            řádkové akce by byly nedosažitelné — stejné pravidlo jako v lite
            režimu, kde jsou vidět pořád. focus-within je odbočka pro klávesnici. */}
        <div className="inline-flex items-center gap-0.5 transition-opacity focus-within:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100">
          {/* „hotovo" tu záměrně NENÍ — cykluje ho štítek stavu vlevo */}
          {onRowAction && (
            <TaskRowActions item={{ ...item, planned: item.plannedOn }} only={['plan']}
              access={{ level: p.level, mine, locked: p.locked }}
              onDone={(res, note, undo, name) => onRowAction(null, note, null, undo, name)} onError={(e, retry) => onRowAction(e, null, retry)} />
          )}
          {onStashNodeItem && !item.isApex && (
            <Button variant="ghost" size="icon" className={`h-7 w-7 ${deniedCls('defer')}`} title={t('taskTable.stashTitle')}
              onClick={(e) => { e.stopPropagation(); onStashNodeItem(item); }} {...deniedBtn('defer', t('taskTable.stashTitle'))}>
              <Inbox className="w-3.5 h-3.5" />
            </Button>
          )}
          {onAddChild && (
            <Button variant="ghost" size="icon" className={`h-7 w-7 ${deniedCls('addChild')}`} title={t('taskTable.addSubgoal')}
              onClick={(e) => { e.stopPropagation(); onAddChild(item); }} {...deniedBtn('addChild', t('taskTable.addSubgoal'))}>
              <Plus className="w-3.5 h-3.5" />
            </Button>
          )}
          <Button variant="ghost" size="icon" className="h-7 w-7" title={pencilTitle || t('common:actions.edit')}
            onClick={(e) => { e.stopPropagation(); onEdit(item); }}>
            <Pencil className="w-3.5 h-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" title={t('taskTable.openInMap')}
            onClick={(e) => { e.stopPropagation(); onOpenNode(item); }}>
            <ExternalLink className="w-3.5 h-3.5" />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}
