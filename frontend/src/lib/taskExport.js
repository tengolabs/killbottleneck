import i18next from 'i18next';
import { statusConfig } from '@/lib/statusMeta';
import { fmtDate } from '@/lib/locale';
import { downloadText, csvEscape, dateStamp } from '@/lib/saveFile';
import { todayKey } from '@/lib/day';
import { isOverdue } from '@/lib/placement';
import { labelForEmail } from '@/lib/memberLabel';
import { isExternalOwner } from '@/lib/externalContacts';

// Export úkolů: CSV (tabulkový) a Markdown report (podklad i pro budoucí AI souhrn).
// Texty přes i18next.t (modul mimo React) — jazyk dle aktuální volby uživatele.

const t = (key, params) => i18next.t(`common:export.${key}`, params);

// download/csvEscape/datum: sdílené jádro v lib/saveFile.js. BOM dostává CSV (Excel) i Markdown —
// tak to bylo od začátku (stará `download` ho přidávala vždy) a zůstává 1:1.

const statusLabel = (s) => statusConfig[s]?.label || s;

// the title of the step above this one, '' for a step without a parent
const parentTitleOf = (map, nodeId) => {
  const parentId = (map?.edges || []).find((e) => e.target === nodeId)?.source;
  const parent = parentId && (map.nodes || []).find((n) => n.id === parentId);
  return parent ? (parent.data?.title || parent.data?.apexText || '') : '';
};

// nodes = the steps of the projects that match the filters themselves (useTaskTrees → boardNodeItems):
// a task IS a step, so these are the rows. maps = full maps.
export function exportTasksCsv({ nodes, maps, members }) {
  const mapById = Object.fromEntries(maps.map((m) => [m.id, m]));
  const header = [
    t('colProject'), t('colTask'), t('colParentTask'),
    t('colStatus'), t('colAssignee'), t('colDeadline'), t('colCreatedBy'),
  ];
  const rows = [header];
  for (const n of nodes) {
    rows.push([
      mapById[n.map_id]?.title || '',
      n.title,
      parentTitleOf(mapById[n.map_id], n.node_id),
      statusLabel(n.status),
      labelForEmail(members, n.assignee_email),
      n.deadline || '',
      labelForEmail(members, n.created_by),
    ]);
  }
  const csv = rows.map((r) => r.map(csvEscape).join(';')).join('\r\n');
  downloadText(`${t('csvFilename')}-${dateStamp()}.csv`, csv, 'text/csv;charset=utf-8', { bom: true });
}

// nodeTrees = { mapId: [kořeny] } — osnova projektů, nodes jako výše
export function exportMarkdownReport({ nodes, maps, nodeTrees, members, orgName }) {
  const mapById = Object.fromEntries(maps.map((m) => [m.id, m]));
  const today = fmtDate(new Date());
  const mark = (s) => (s === 'done' ? 'x' : ' ');
  // an external contact has no address, only an internal key that is never shown
  const who = (email) => (isExternalOwner(email) ? labelForEmail(members, email) : email);
  const agreed = (n) => `${n.assignee_email ? ` — @${who(n.assignee_email)}` : ''}${n.deadline ? ` (${t('deadlineNote', { date: n.deadline })})` : ''}`;

  let md = `# ${t('reportTitle')}${orgName ? ` — ${orgName}` : ''}\n\n*${t('generated', { date: today })}*\n`;

  for (const [mapId, roots] of Object.entries(nodeTrees)) {
    md += `\n## ${t('projectHeading', { title: mapById[mapId]?.title || t('unknownProject') })}\n`;
    const walk = (items, depth) => {
      for (const n of items) {
        md += `${'  '.repeat(depth)}- [${mark(n.status)}] **${n.title}**${agreed(n)}\n`;
        walk(n.children, depth + 1);
      }
    };
    walk(roots, 0);
  }

  // skluzy na závěr
  const dnes = todayKey();
  const overdue = nodes.filter((n) => isOverdue(n.deadline, n.status === 'done', dnes));
  if (overdue.length) {
    md += `\n## ${t('overdueHeading', { count: overdue.length })}\n`;
    for (const n of overdue) {
      md += `- [${mark(n.status)}] ${n.title}${agreed(n)}${n.status === 'in_progress' ? ` *(${t('inProgressNote')})*` : ''}\n`;
    }
  }

  downloadText(`${t('reportFilename')}-${dateStamp()}.md`, md, 'text/markdown;charset=utf-8', { bom: true });
}
