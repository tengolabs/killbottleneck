// Jediný zdroj pravdy o typech notifikací pro FE — zvoneček, stránka /notifications
// i panel preferencí. Dřív byla mapa ikon zadrátovaná uvnitř NotificationBell,
// takže každý nový typ se musel dopisovat na víc míst (a na některé se zapomnělo).
//
// Pořadí v NOTIFY_TYPES = pořadí řádků v nastavení notifikací.
// Server má vlastní seznam v pb_hooks/helpers.js (NOTIFY_TYPES) — držet v syncu!
import {
  KeyRound,
  MessageSquare, UserPlus, UserMinus, Target, PlayCircle, Timer,
  Share2, Bot, CalendarClock, CheckCircle2, AlertTriangle, Zap, Sparkles, Bell, CalendarPlus,
} from 'lucide-react';

export const NOTIFY_TYPES = [
  'task_assigned',
  'task_comment',
  'node_assigned',
  'node_unassigned',
  'node_unblocked',
  'node_comment',
  'map_shared',
  'map_created',
  'automation_ready',
  'deadline',
  'deadline_request',
  'deadline_request_resolved',
  'ai_request',
  'agent_done',
  'agent_failed',
  'user_joined',
  'rule_notice',
  'rule_broken',
  'timer_autostop',
  // časová připomínka (událost i uzel) + pozvání na událost (19. 9. 2026)
  'reminder',
  'event_invited',
  // nepřítomnost se schvalováním (týmový kalendář, 14. 10. 2026)
  'absence_requested',
  'absence_decided',
  'org_notice',
];

// E-mail výchozí ZAPNUTÝ (zrcadlo helpers.js NOTIFY_EMAIL_DEFAULT_ON): připomínka
// s časem bez e-mailu by v zavřené aplikaci nedorazila; panel předvoleb ukáže
// zaškrtnuto, dokud si to člověk nevypne.
export const NOTIFY_EMAIL_DEFAULT_ON = ['reminder'];

const META = {
  // Oznámení o nové verzi. ZÁMĚRNĚ není v NOTIFY_TYPES: chodí jednou za vydání
  // a nastavovat se nemá co. E-mailem nechodí nikdy (helpers.js).
  new_version: { icon: Sparkles, className: 'text-primary' },
  task_assigned: { icon: UserPlus, className: 'text-primary' },
  task_comment: { icon: MessageSquare, className: 'text-primary' },
  node_assigned: { icon: Target, className: 'text-primary' },
  node_unassigned: { icon: UserMinus, className: 'text-muted-foreground' },
  node_unblocked: { icon: PlayCircle, className: 'text-green-600' },
  node_comment: { icon: MessageSquare, className: 'text-primary' },
  map_shared: { icon: Share2, className: 'text-primary' },
  map_created: { icon: Target, className: 'text-primary' },
  deadline: { icon: CalendarClock, className: 'text-amber-600' },
  deadline_request: { icon: CalendarClock, className: 'text-violet-600' },
  deadline_request_resolved: { icon: CalendarClock, className: 'text-green-600' },
  ai_request: { icon: Bot, className: 'text-violet-600' },
  automation_ready: { icon: Bot, className: 'text-green-600' },
  agent_done: { icon: CheckCircle2, className: 'text-green-600' },
  agent_failed: { icon: AlertTriangle, className: 'text-red-600' },
  timer_autostop: { icon: Timer, className: 'text-amber-600' },
  // automatizační pravidla: zpráva z akce „pošli notifikaci" / rozbité pravidlo
  rule_notice: { icon: Zap, className: 'text-sky-600' },
  rule_broken: { icon: AlertTriangle, className: 'text-amber-600' },
  reminder: { icon: Bell, className: 'text-sky-600' },
  event_invited: { icon: CalendarPlus, className: 'text-sky-600' },
  absence_requested: { icon: CalendarClock, className: 'text-teal-600' },
  absence_decided: { icon: CheckCircle2, className: 'text-teal-600' },
  // bezpečnostní poplach „někdo jiný ti změnil heslo" — červená, ať nezapadne
  // mezi běžné zprávy; vypnout ho nejde (server: NOTIFY_ALWAYS)
  password_reset: { icon: KeyRound, className: 'text-red-600' },
  // přetokový souhrn nad denním stropem (B1) — systémový typ, NENÍ v NOTIFY_TYPES
  // (nemá per-typ preference; vzniká právě proto, že ostatních přišlo moc)
  overflow: { icon: AlertTriangle, className: 'text-amber-600' },
};

// Neznámý typ (starší server, novější klient) nesmí shodit render — fallback ikona.
export const notifyMeta = (type) => META[type] || { icon: UserPlus, className: 'text-muted-foreground' };

// Kam notifikace vede po kliknutí. Typy vázané na uzel/mapu otevírají mapu
// s vybraným uzlem, ostatní úkoly.
// ⚠️ The server has a twin of this function (pb_hooks/helpers.js notifyTargetPath) for the
// button in the e-mail — change both together.
// The step's id goes into the address encoded (an id with & or # would cut the address short); the
// map reads it through URLSearchParams, which decodes it. An ordinary id comes out unchanged.
const nodeQuery = (n, tail = '') => (n.node_id ? `?node=${encodeURIComponent(n.node_id)}${tail}` : '');

export const notifyTarget = (n) => {
  const kind = n.extra && n.extra.kind;
  // pobídka asistenta z pravidla (akce offer_assistant): otevřít mapu a rovnou spustit balíček asistenta
  if (n.extra && n.extra.asistent && n.map_id) return `/map/${n.map_id}?asistent=${encodeURIComponent(n.extra.asistent)}${n.node_id ? `&node=${encodeURIComponent(n.node_id)}` : ''}`;
  // access removed: the project can no longer be opened
  if (kind === 'unshared') return '/';
  // work assigned / its due date or brief changed / done → the STEP itself, opened (&open=1);
  // a deleted step and an archived project have no step to open
  if (n.type === 'node_assigned' && n.map_id) {
    return `/map/${n.map_id}${kind !== 'deleted' && kind !== 'archived' ? nodeQuery(n, '&open=1') : ''}`;
  }
  // a comment opens the task itself — its window carries the thread
  if (n.type === 'node_comment' && n.map_id) return `/map/${n.map_id}${nodeQuery(n, '&open=1')}`;
  const nodeBound = n.type?.startsWith('node_') || n.type?.startsWith('agent_') ||
    n.type === 'map_created' || n.type === 'map_shared' || n.type === 'ai_request' ||
    n.type === 'automation_ready' || n.type?.startsWith('deadline_request') ||
    n.type?.startsWith('rule_'); // pravidla jsou vždy vázaná na mapu (příp. uzel)
  if (nodeBound && n.map_id) return `/map/${n.map_id}${nodeQuery(n)}`;
  // Organizační struktura: buď rovnou mapa (uvolněné pozice po odchodu člena),
  // nebo Správa organizace — tam žije tabulka struktury i seznam lidí.
  // ⚠️ Bez tohohle spadl klik na oznámení „jste správcem struktury" do TABULKY
  // ÚKOLŮ (výchozí větev níž) — Richardův nález 17. 8.
  // žádost „pozvěte X do organizace" (člen sdílel projekt s adresou bez účtu):
  // rovnou pozvánkový dialog s předvyplněnou adresou, ne mapa
  if (n.type === 'org_notice' && n.extra && n.extra.pozvat) return `/admin/users?pozvat=${encodeURIComponent(n.extra.pozvat)}`;
  if (n.type === 'org_notice') return n.map_id ? `/map/${n.map_id}` : '/admin/users';
  // připomínka: událost → kalendář s otevřeným detailem; uzel → mapa s uzlem
  if (n.type === 'reminder' || n.type === 'event_invited' || n.type === 'absence_requested' || n.type === 'absence_decided') {
    if (n.event_id && kind !== 'cancelled') return `/kalendar?udalost=${encodeURIComponent(n.event_id)}`; // a cancelled event no longer exists
    if (n.map_id) return `/map/${n.map_id}${nodeQuery(n)}`;
    return '/kalendar';
  }
  // a new member → Users; alarms and news that belong to no task stay on the notifications page
  // (they used to open the task table, code analysis 4, F5-09)
  if (n.type === 'user_joined') return '/admin/users';
  if (n.type === 'password_reset' || n.type === 'new_version') return '/notifications';
  if (n.type === 'deadline') {
    // several items: My day lists them all — the first one alone would hide the rest
    if (n.extra && Number(n.extra.items) > 1) return '/';
    if (n.task_id) return `/tasks?task=${n.task_id}`;
    if (n.map_id) return `/map/${n.map_id}${nodeQuery(n)}`;
    return '/tasks';
  }
  return n.task_id ? `/tasks?task=${n.task_id}` : '/tasks';
};
