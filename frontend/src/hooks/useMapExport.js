import { useState } from 'react';
import { rulesApi } from '@/components/rules/rulesApi';
import { captureAndSave } from '@/lib/mapExport';
import { buildMapExport, downloadJson, exportFilename } from '@/lib/mapPortable';

// Export mapy z editoru: obrázek/PDF plátna (captureAndSave) a přenosný JSON
// (kanonický tvar + pravidla). `exporting` zároveň schovává ovládací
// prvky plátna při snímání. Vytaženo z GoalMapEditor.jsx (analýza kódu
// 27. 8. 2026, F1-07) BEZE ZMĚNY chování — vše ostatní přichází parametry.
export function useMapExport({ visibleNodes, title, cleanMapData, activeMapId, user, t, toast, mapKind = '' }) {
  const [exporting, setExporting] = useState(false);

  const handleExport = async (format) => {
    setExporting(true);
    await new Promise((resolve) => setTimeout(resolve, 200));
    try {
      const saved = await captureAndSave(visibleNodes, title, format);
      // the export used to end without a word — after a few seconds of nothing a file just appeared (c4-2)
      if (saved) toast({ title: t(format === 'png' ? 'toasts.pngExported' : 'toasts.pdfExported') });
    } catch (e) {
      console.error(e);
      // a failed picture / PDF export used to end in silence (code analysis 4, F1-13)
      toast({ title: t('toasts.exportFailed'), variant: 'destructive' });
    } finally {
      setExporting(false);
    }
  };

  // Export schématu do JSON — pro sdílení mezi lidmi i instancemi. Skládá se
  // z KANONICKÉHO tvaru (cleanMapData), tedy přesně z toho, co je v DB.
  const handleExportJson = async (includePeople) => {
    setExporting(true);
    try {
      const { cleanNodes, cleanEdges } = cleanMapData();
      let exportRules = [];
      try {
        // čerstvě ze serveru (stav v editoru může být starší); GET /rules chce
        // editační práva — divák exportuje bez pravidel, to je záměr
        exportRules = await rulesApi.list(activeMapId);
      } catch (err) { /* bez práv na pravidla → export bez nich */ }
      downloadJson(exportFilename(title), buildMapExport({
        map: { title, description: '', kind: mapKind },
        nodes: cleanNodes,
        edges: cleanEdges,
        rules: exportRules,
        includePeople,
        exportedBy: user?.email || '',
      }));
      toast({ title: t('toasts.jsonExported') });
    } catch (e) {
      console.error(e);
      toast({ title: t('toasts.jsonExportFailed'), variant: 'destructive' });
    } finally {
      setExporting(false);
    }
  };

  return { exporting, handleExport, handleExportJson };
}
