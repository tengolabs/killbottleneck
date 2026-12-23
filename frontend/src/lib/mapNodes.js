// Založení uzlu v projektu — JEDNO místo pro celou aplikaci.
//
// Model (Richard 27. 7. 2026): **úkol musí mít vždy uzel.** Buď žije v mapě
// pověšený na uzlu, nebo z něj vznikne nápad v zásobníku. Úkol bez uzlu je
// okrajový stav, který nemá kde bydlet a nikde se pořádně nezobrazí.
// Proto tuhle funkci potřebuje i rychlé přidání v lite režimu, nejen
// stránka Úkoly — kdyby ji každý měl vlastní, rozejdou se.
//
// Layout: stejná logika jako AI mapy a tlačítko Zarovnat, ať nový uzel
// nepřistane přes jiný.
import { base44 } from '@/api/base44Client';
import { layoutTree } from '@/lib/treeLayout';
import { optsNoveMapy, stylNoveMapy } from '@/lib/alignStyles';
import { nodeAdd } from '@/api/kbSend';

// JEDEN predikát vrcholu pro celou aplikaci (editor ho potřebuje na třech
// místech — dva vlastní tvary by se rozešly, viz historie tohohle souboru).
export const isApexNode = (n) => !!n && (n.type === 'apexNode' || n.data?.nodeType === 'apex');
// tasks of a map = its nodes without the project goal (the root) and notes — the card said "1 task" for a project
// holding only its goal (DeepSeek docs tester 16. 12. 2026; the same rule as the dashboard's empty state)
export const countTasks = (nodes) => (nodes || []).filter((n) => n && !isApexNode(n) && n.type !== 'note').length;

// parentNodeId: id rodiče, nebo 'auto' = pověsit pod vrcholový (apex) uzel.
// data: volitelná pole uzlu navíc (owner, deadline…).
// Vrací { nodeId, nodes, edges } — volající si podle toho posune vlastní stav.
// Zápis do mapy s optimistickým zámkem (Richard 27. 8. 2026, nález S6-04 analýzy kódu):
// řádkové akce (Úkoly, Můj den, zásobník) dřív zapisovaly celé `nodes` BEZ `base_updated`,
// takže při souběhu s otevřeným editorem tiše přepsaly kolegovu změnu. `mutace(fresh)`
// vrátí { nodes, edges? } (nebo null = nic); při 409 se mapa načte znovu a mutace se
// zopakuje JEDNOU — řádková akce mění jediný uzel, do čerstvého stavu se vejde;
// druhé 409 už propadne volajícímu (dialog konfliktu má editor, tady stačí hláška).
export async function ulozDoMapy(mapId, mutace) {
  for (let pokus = 0; pokus < 2; pokus++) {
    const fresh = (await base44.entities.GoalMap.filter({ id: mapId }))[0];
    if (!fresh) throw new Error('mapNotFound');
    const zmena = mutace(fresh);
    if (!zmena) return { fresh, nodes: fresh.nodes || [], edges: fresh.edges || [] };
    try {
      await base44.entities.GoalMap.update(mapId, { ...zmena, base_updated: fresh.updated_date });
      return { fresh, nodes: zmena.nodes || fresh.nodes || [], edges: zmena.edges || fresh.edges || [] };
    } catch (e) {
      if (e?.status !== 409 || pokus === 1) throw e;
    }
  }
  // Sem se dojít nedá: druhé kolo buď vrátí výsledek, nebo hodí (409 při
  // pokus === 1 se výš přehazuje). Dřívější `return null` byl mrtvý kód, a
  // kdyby smyčku někdo přepsal, volající (`(await ulozDoMapy(...)).nodes`)
  // by padli na nicneříkající TypeError — radši nahlas (panel 31. 8. 2026).
  throw new Error('mapConflict');
}

// The targeted route /api/kb/node-add builds the step, lays the tree out (the server's twin of
// layoutTree, in the same style) and stores it under the project's lock — nothing of the
// project is downloaded or sent back. It answers the stored step and its link:
//   { nodeId, added: { node, edge } }   — the caller puts them into the steps it holds
// The old path below ({ nodeId, nodes, edges }: download, add, lay out, send everything with
// base_updated) stays for a server without the route (bare 404) and for a project the route
// refuses to rewrite (code "legacy_save").
export async function addNodeToMap(mapId, parentNodeId, title, data = {}) {
  try {
    const res = await nodeAdd(mapId, parentNodeId, title, data, stylNoveMapy());
    return { nodeId: res.nodeId, added: { node: res.node || null, edge: res.edge || null } };
  } catch (e) {
    const code = e?.response?.code;
    if (code === 'map_not_found') throw new Error('mapNotFound');
    if (!(e?.status === 404 && !code) && code !== 'legacy_save') throw e;
  }
  return addNodeToMapLegacy(mapId, parentNodeId, title, data);
}

// A step made from an idea of the buffer: what it takes over. An idea that had a plan or a deadline
// becomes a step of the person who inserts it, so it stays in their My day (the server shows a step
// there only to its assignee); an idea without both has no assignee. The owner's decision, Dec 2026
// (F2-05). The assistant does the same: server/pb_hooks/chat-spolecne.js, napadNaPolozku.
export const stepFromIdea = (idea, email) => ({
  description: idea.description || '',
  color: idea.color || '',
  deadline: idea.deadline || '',
  plannedOn: idea.planned_on || '',
  owner: idea.deadline || idea.planned_on ? email || '' : '',
});

// What addNodeToMap answered, laid into the steps and links a caller holds.
export function mergeAddedNode(map, saved) {
  if (saved.nodes) return { ...map, nodes: saved.nodes, edges: saved.edges };
  const { node, edge } = saved.added || {};
  return {
    ...map,
    nodes: node ? [...(map.nodes || []).filter((n) => n.id !== node.id), node] : (map.nodes || []),
    edges: edge ? [...(map.edges || []).filter((x) => x.id !== edge.id), edge] : (map.edges || []),
  };
}

async function addNodeToMapLegacy(mapId, parentNodeId, title, data = {}) {
  let newId = null;
  const vysl = await ulozDoMapy(mapId, (fresh) => {

    let parentId = parentNodeId;
    if (parentId === 'auto') {
      const targets = new Set((fresh.edges || []).map((e) => e.target));
      const roots = (fresh.nodes || []).filter((n) => n.type !== 'note' && !targets.has(n.id));
      parentId = (roots.find((r) => r.type === 'apexNode') || roots[0])?.id || null;
    }
    const parent = parentId ? (fresh.nodes || []).find((n) => n.id === parentId) : null;

    const ts = Date.now();
    newId = `node-${ts}`;
    const newNode = {
      id: newId,
      type: 'goalNode',
      position: { x: 0, y: 0 },
      data: {
        title,
        status: 'todo',
        description: '',
        collapsed: false,
        color: parent?.data?.color || '',
        nodeType: 'normal',
        goalType: '',
        apexText: '',
        deadline: '',
        owner: '',
        ...data,
      },
    };

    let nodes = [...(fresh.nodes || []), newNode];
    const edges = parentId
      ? [...(fresh.edges || []), { id: `edge-${ts}`, source: parentId, target: newId, type: 'deletable' }]
      : (fresh.edges || []);
    // stejný styl jako u mapy ze šablony — jinak vzniká mapa klasicky,
    // popisek tlačítka hlásí něco jiného a první stisk „nic neudělá"
    // (Richard 12. 8.: „u nové mapy musím 2× zmáčknout")
    const positions = layoutTree(nodes, edges, 'vertical', optsNoveMapy());
    nodes = nodes.map((n) => (positions[n.id] ? { ...n, position: positions[n.id] } : n));

    return { nodes, edges };
  });
  return { nodeId: newId, nodes: vysl.nodes, edges: vysl.edges };
}
