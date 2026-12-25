import { useState, useEffect } from 'react';
import { base44 } from '@/api/base44Client';
import { sledujKolekci } from '@/api/udalosti';

// Odznaky na kartách uzlů: počty komentářů, příloh a uzly s právě běžící
// automatizací (realtime na agent_runs). Vlastní kolekce
// mimo JSON mapy — do autosave nezasahují. Vytaženo z GoalMapEditor.jsx
// (analýza kódu 27. 8. 2026, F1-07) BEZE ZMĚNY chování.
export function useMapCounts({ activeMapId, isPublicView, editNodeId }) {
  const [commentCounts, setCommentCounts] = useState({});
  const [fileCounts, setFileCounts] = useState({});
  // uzly, nad kterými PRÁVĚ běží automatizace (pending/running běh) — jen pro
  // indikátor na uzlu; realtime na agent_runs drží stav bez reloadu
  const [runningAgentNodes, setRunningAgentNodes] = useState(new Set());

  // Load comment counts for this map
  useEffect(() => {
    if (!activeMapId || isPublicView) return;
    (async () => {
      try {
        const comments = await base44.entities.Comment.filter({ goalmap_id: activeMapId }, 'created_date', 500);
        const counts = {};
        for (const c of comments || []) {
          counts[c.node_id] = (counts[c.node_id] || 0) + 1;
        }
        setCommentCounts(counts);
      } catch (e) {
        console.error(e);
      }
    })();
  }, [activeMapId, isPublicView, editNodeId]);

  // Počty příloh → odznak se sponkou na kartě uzlu. Stejný spouštěč jako
  // u komentářů (zavření detailu uzlu), ať se odznak objeví hned po přidání.
  useEffect(() => {
    if (!activeMapId || isPublicView) return;
    (async () => {
      try {
        setFileCounts(await base44.nodeFiles.counts(activeMapId));
      } catch (e) {
        setFileCounts({});   // bez příloh se mapa kreslí dál, odznak je bonus
      }
    })();
  }, [activeMapId, isPublicView, editNodeId]);

  useEffect(() => {
    if (!activeMapId) { setRunningAgentNodes(new Set()); return undefined; }
    const load = () => {
      base44.entities.AgentRun
        .filter({ map_id: activeMapId }, '-created_date', 200)
        .then((rows) => setRunningAgentNodes(new Set(
          rows.filter((r) => r.status === 'pending' || r.status === 'running').map((r) => r.node_id)
        )))
        .catch(() => {});
    };
    load();
    // callback agenta mění běh mimo tenhle prohlížeč → bez realtime by indikátor
    // zůstal tepat i po doběhnutí. Debounce: cron odešle dávku běhů naráz a bez
    // něj by každá událost spustila vlastní dotaz na 200 řádků.
    let timer;
    const debounced = () => { clearTimeout(timer); timer = setTimeout(load, 300); };
    const unsubscribe = sledujKolekci('agent_runs', debounced);
    return () => { clearTimeout(timer); unsubscribe(); };
  }, [activeMapId]);

  return { commentCounts, fileCounts, runningAgentNodes };
}
