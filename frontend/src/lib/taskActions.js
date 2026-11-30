// Řádkové akce nad položkou práce — JEDINÉ místo, kde se v celé aplikaci píše
// „hotovo / naplánovat / delegovat" bez otevírání dialogu.
//
// Proč sdílený primitiv: tyhle akce potřebuje „Můj den", stránka Úkoly i
// zjednodušený (light) režim. Kdyby vznikly v každém pohledu zvlášť, budou
// tři různá chování téže věci a rozejdou se — přesně ten tichý drift, na který
// se doplácí později. Změna sémantiky se dělá TADY, ne v komponentě.
//
// Práce má v aplikaci dvě podoby a obě musí umět totéž:
//   • úkol   = záznam v kolekci `tasks`
//   • uzel   = položka v JSON blobu mapy (`goalmaps.nodes`), bez vlastní DB identity
//   • nápad  = `buffer_nodes` (zásobník) — nese jen termín, „hotovo" u něj nedává smysl
// Volající proto nepracuje s kolekcemi, ale s cílem (`target`) z toTarget().

import { base44 } from '@/api/base44Client';
import { nodeStatus } from '@/api/kb';
import { ulozDoMapy } from '@/lib/mapNodes';
import { stepPermissions, deniedReasonKey } from '@/lib/permissions';

// 'en-CA' = datový klíč YYYY-MM-DD v LOKÁLNÍ zóně (formát DB), NE zobrazení —
// neměnit podle jazyka (stejná konvence jako v MyDaySection).
// Pozn.: pomocné funkce nad daty jsou ZÁMĚRNĚ deklarace `function`, ne šipky —
// unit test product/tests/task-actions.js si je vytahuje ze zdrojáku (stejný
// postup jako cleanmap-parity.js), protože soubor jinak importuje datovou
// vrstvu přes alias @/, který mimo Vite neexistuje.
export function todayKey(d = new Date()) {
  return d.toLocaleDateString('en-CA');
}

function addDays(n) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + n);
  return todayKey(d);
}

// Den, na který si práci plánuji. Počítá se VŽDY ode dneška, ne od termínu:
// „zítra" musí znamenat zítra i u úkolu, který je týden po termínu.
export function planDate(when) {
  if (when === 'today') return todayKey();
  if (when === 'tomorrow') return addDays(1);
  if (when === 'nextWeek') {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    // nejbližší pondělí (dnešní pondělí = za týden, ne dnes)
    const delta = ((8 - d.getDay()) % 7) || 7;
    d.setDate(d.getDate() + delta);
    return todayKey(d);
  }
  throw new Error(`neznámé naplánování: ${when}`);
}

// Plán do MINULOSTI je neplatný — po půlnoci se seznam nevleče včerejškem
// a není potřeba žádný úklidový cron. Vrací '' | 'today' | 'tomorrow' | 'later'.
export function planState(value) {
  if (!value) return '';
  const today = todayKey();
  if (value < today) return '';        // propadlý plán = žádný plán
  if (value === today) return 'today';
  if (value === planDate('tomorrow')) return 'tomorrow';
  return 'later';
}


// Sjednocení dvou tvarů položky, které v aplikaci existují:
//   „Můj den"  → { kind: 'task'|'node'|'delegated'|'idea', id, mapId, isNode }
//   Úkoly      → { id, map_id, node_id, isNode }
// Vrací { kind, id, mapId, nodeId } — nebo null, když položka není akční.
export function toTarget(item) {
  if (!item) return null;
  const mapId = item.mapId || item.map_id || '';
  if (item.kind === 'idea') return { kind: 'idea', id: item.id, mapId: '', nodeId: '' };
  if (item.kind === 'node' || item.isNode) {
    const nodeId = item.nodeId || item.node_id || (item.kind === 'node' ? item.id : '');
    if (!mapId || !nodeId) return null; // uzel bez mapy = osiřelý řádek, nesahat
    return { kind: 'node', id: nodeId, mapId, nodeId };
  }
  return { kind: 'task', id: item.id, mapId, nodeId: item.node_id || '' };
}

// Zápis do uzlu mapy s optimistickým zámkem (ulozDoMapy: čerstvé načtení + base_updated,
// při 409 jedno opakování nad čerstvým stavem). Do 27. 8. 2026 se base_updated ZÁMĚRNĚ
// neposílal („řádková akce mění jediné pole"), jenže celé `nodes` bez zámku při souběhu
// s otevřeným editorem tiše přepsalo kolegovu změnu (nález S6-04; rozhodnutí Richarda).
// nodePatch = volitelná pole SAMOTNÉHO uzlu (dnes jen `type`). Je tu schválně:
// volající, který mění typ i data, musí uložit JEDNOU. Dvojí uložení za sebou
// znamená dvojí okno pro kolizi s auto-savem otevřeného editoru a dva řádky
// v záznamníku změn za jednu akci uživatele.
// volby.ocekavane = { pole: hodnota } — compare-and-set JEDNOHO uzlu: zapíše se jen
// tehdy, když čerstvě načtený uzel nese očekávané hodnoty (kalendář: termín
// v potvrzovacím dialogu musí být ten, který se doopravdy mění). Neshoda →
// Error('kalendarZmenaMezitim') s .pole a .aktualni; zámek base_updated chrání
// celou mapu, tohle chrání jedno pole před tichým přepsáním kolegovy změny.
export async function patchNodeData(mapId, nodeId, patch, nodePatch, volby) {
  const ocekavane = volby && volby.ocekavane;
  let posledniZname = null; // uzly z posledního čtení mapy — záchrana pro fallback níž
  const mutace = (fresh) => {
    posledniZname = fresh.nodes || [];
    if (ocekavane) {
      const cil = posledniZname.find((n) => n.id === nodeId);
      for (const k of Object.keys(ocekavane)) {
        const ted = (cil && cil.data && cil.data[k]) || '';
        if (ted !== (ocekavane[k] || '')) {
          const e = new Error('kalendarZmenaMezitim');
          e.pole = k;
          e.aktualni = ted;
          throw e;
        }
      }
    }
    return { nodes: (fresh.nodes || []).map((n) =>
      n.id === nodeId ? { ...n, ...(nodePatch || {}), data: { ...n.data, ...patch } } : n) };
  };
  try {
    return (await ulozDoMapy(mapId, mutace)).nodes;
  } catch (e) {
    // Spolupracovník (work) nemá RLS právo na PATCH mapy — čistou změnu STAVU
    // pustí cílená routa /node-status (jeho jediná zapisovací cesta). Bez tohohle
    // by mu odškrtnutí z Mého dne / stránky Úkoly / mobilu spadlo na 403/404.
    const statusOnly = !nodePatch && Object.keys(patch || {}).every((k) => k === 'status');
    if (!statusOnly || !(e?.status === 403 || e?.status === 404)) throw e;
    await nodeStatus(mapId, nodeId, patch.status);
    // Čtení po nodeStatus je jen osvěžení pro volajícího — když selže nebo vrátí
    // prázdno, NEVRACET []: volající si návratem přepisuje stav a mapa by mu
    // v UI „zmizela" (panel 31. 8. 2026). Místo toho poslední známé uzly
    // s promítnutým stavem (ten server přes /node-status právě zapsal).
    try {
      const fresh = (await base44.entities.GoalMap.filter({ id: mapId }))[0];
      if (fresh && (fresh.nodes || []).length) return fresh.nodes;
    } catch { /* fallback níž */ }
    return (posledniZname || []).map((n) => (
      n.id === nodeId ? { ...n, data: { ...(n.data || {}), ...patch } } : n));
  }
}

// Každá akce vrací { target, patch, nodes? } — volající si podle toho posune
// vlastní stav bez dalšího dotazu na server (nodes = nový obsah mapy).
const applyTask = async (target, patch) => {
  await base44.entities.Task.update(target.id, patch);
  return { target, patch };
};

const applyNode = async (target, patch) => {
  const nodes = await patchNodeData(target.mapId, target.nodeId, patch);
  return { target, patch, nodes };
};

const applyIdea = async (target, patch) => {
  await base44.entities.BufferNode.update(target.id, patch);
  return { target, patch };
};

// Úkol i uzel nesou tutéž vlastnost pod jiným názvem — mapa polí na jednom místě.
// `deadline` tu zůstává jako dokumentace modelu — ŽÁDNÁ řádková akce ho nemění:
// termín je dohoda s někým jiným a mění se jen VĚDOMĚ, tj. v detailu úkolu, nebo
// přetažením v kalendáři PO VÝSLOVNÉM POTVRZENÍ (Richard 7. 9. 2026,
// hooks/useKalendarZapis.js přes patchNodeData s compare-and-set).
const FIELD = {
  task: { status: 'status', deadline: 'deadline', planned: 'planned_on', assignee: 'assignee_email' },
  node: { status: 'status', deadline: 'deadline', planned: 'plannedOn', assignee: 'owner' },
  // nápad ze zásobníku plánovat jde, hotovo u něj nedává smysl
  idea: { deadline: 'deadline', planned: 'planned_on' },
};

const apply = (target, patch) => {
  if (target.kind === 'node') return applyNode(target, patch);
  if (target.kind === 'idea') return applyIdea(target, patch);
  return applyTask(target, patch);
};

const fieldPatch = (target, key, value) => {
  const name = FIELD[target.kind]?.[key];
  if (!name) throw new Error(`akce ${key} není pro ${target.kind} podporovaná`);
  return { [name]: value };
};

export const markDone = (target) => apply(target, fieldPatch(target, 'status', 'done'));
// vrácení omylem odbavené práce PŘESNĚ do stavu, ve kterém byla
export const setStatus = (target, status) => apply(target, fieldPatch(target, 'status', status));

// ⚠️ PLÁNOVÁNÍ SE NEDOTÝKÁ TERMÍNU. Dřív „odložit na zítra" přepsalo termín,
// což tichým kliknutím v seznamu měnilo dohodu s někým jiným. Termín se mění
// výhradně vědomě: kalendářem v detailu (Richard 27. 7. 2026: „termín je termín")
// nebo přetažením v kalendáři Úkolů s potvrzovacím dialogem (Richard 7. 9. 2026).
// Tohle je jen MŮJ plán, kdy se tomu chci věnovat.
export const plan = (target, when) => apply(target, fieldPatch(target, 'planned', planDate(when)));
export const unplan = (target) => apply(target, fieldPatch(target, 'planned', ''));

// Které akce dávají u dané položky smysl. Řídí se tím jak řádková lišta, tak
// lite režim — ať se nabídka nerozejde s tím, co server přijme.
// Delegovanou položku (práce někoho jiného) záměrně NEjde odbavit za něj:
// řádek ji ukazuje jen proto, abych hlídal termín.
export function availableActions(item) {
  const target = toTarget(item);
  if (!target) return [];
  if (item.kind === 'delegated') return [];
  if (target.kind === 'idea') return ['plan'];
  return ['done', 'plan'];
}

// Which of the offered row actions I MAY do — the offer above stays the same for everybody (the
// row keeps its layout), the denied ones are greyed with the reason (analysis 5, x7-1).
// access = { level, mine, locked } (lib/permissions.js); without it nothing is denied — the
// caller does not know the project (the row then behaves as before).
// Returns { denied: { <action>: true }, reasonKey } — reasonKey = i18n key in `common`.
// A step of a project follows the project's level; an idea and a leftover task record are my
// own records, only the instance lock stops them. The focus star is kept on my account.
export function rowActionAccess(item, access) {
  const denied = {};
  if (!access) return { denied, reasonKey: '' };
  const target = toTarget(item);
  const step = !!target && target.kind === 'node';
  const perms = stepPermissions(step ? access : { level: 'owner', locked: access.locked });
  if (!perms.status) denied.done = true;
  if (!perms.plan) denied.plan = true;
  if (perms.reason === 'locked') denied.focus = true;
  return { denied, reasonKey: Object.keys(denied).length ? deniedReasonKey(perms, access.locked) : '' };
}
