import { fmtDate } from '@/lib/locale';
import { taskPlacement } from '@/lib/placement';

// The colour of a deadline. A thin wrapper over lib/placement.js (the one placement of a task):
// red = the deadline has passed — whatever the plan says ("a missed deadline stays red").
export function getDeadlineStatus(deadline, status) {
  if (!deadline) return null;
  if (status === 'done') return 'normal';
  const p = taskPlacement({ deadline });
  if (p.horizon === null) return 'normal'; // not a day → nothing to colour
  if (p.overdue) return 'overdue';
  if (p.horizon <= 3) return 'upcoming';
  return 'normal';
}

export function getInitials(label) {
  // Bere e-mail I zobrazované jméno („Richard Pobříslo" → RP, „bagr" → BA).
  if (!label) return '';
  const zaklad = label.includes('@') ? label.split('@')[0] : label;
  // by characters, not UTF-16 units: an emoji or another letter outside the basic plane is two units
  const parts = zaklad.split(/[.\s_-]+/).filter(Boolean).map((p) => Array.from(p));
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return Array.from(zaklad).slice(0, 2).join('').toUpperCase();
}

export function formatDeadline(deadline) {
  if (!deadline) return '';
  return fmtDate(deadline + 'T00:00:00', { day: 'numeric', month: 'short' });
}