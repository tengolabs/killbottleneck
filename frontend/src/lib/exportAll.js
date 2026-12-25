import i18next from 'i18next';
import { pb } from '@/api/pb';
import { saveBlob, dateStamp } from '@/lib/saveFile';
import { toast } from '@/components/ui/use-toast';
import { ensureNs } from '@/i18n/lazyNs';

// A very long list is cut by the server and the file then lacks its OLDEST records. The person learns it right after
// the download, from both places with the button (S3-07). The names of the lists come in a header: the file itself is
// saved without being read here. A list this version does not know yet is called "other records".
async function tellCut(header) {
  const lists = (header || '').split(',').filter(Boolean);
  if (!lists.length) return;
  await ensureNs('billing');
  const names = lists.map((k) => i18next.t([`billing:account.data.cut.${k}`, 'billing:account.data.cut.other']));
  toast({
    title: i18next.t('billing:account.data.cutTitle'),
    description: i18next.t('billing:account.data.cutText', { lists: [...new Set(names)].join(', ') }),
    duration: 30000,
  });
}

// „Stáhnout všechna moje data" — GET /api/kb/export (session) → jeden JSON
// killbottleneck.export/1 → uložit jako soubor. Token jde v hlavičce, ne
// v adrese (auth token v URL by skončil v logách proxy). Odpověď se bere jako
// PROUD do Blobu (ne pb.send → objekt → stringify), ať velký export nedrží
// prohlížeč třikrát v paměti; název souboru dává server (Content-Disposition).
// Funguje i po vypršení zkušebky (čtení middleware nezastaví).
export async function downloadAllMyData() {
  // past pb.send but by its rules: as the person of this page, also after somebody else signed in in another tab (F4-03)
  const { url, options } = pb.beforeSend(pb.buildURL('/api/kb/export'), { headers: { Authorization: pb.authStore.token || '' } });
  const res = await fetch(url, options);
  if (!res.ok) {
    const err = new Error(`export ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const cd = res.headers.get('content-disposition') || '';
  const m = /filename="?([^";]+)"?/.exec(cd);
  const den = dateStamp(); // místní den (dřív UTC → po 22:00 SELČ včerejšek)
  const name = (m && m[1]) || `killbottleneck-export-${den}.json`;
  await saveBlob(await res.blob(), name);
  // the file is saved by now: a message that could not be shown must not turn into "the download failed"
  await tellCut(res.headers.get('x-kb-export-truncated')).catch((e) => console.warn('export', e));
  return name;
}

// "Upload data from an export": the file killbottleneck.export/1 → POST /api/kb/import-all, a write (402 after the trial).
// Only what the server founds is sent: projects with their rules, ideas, calendars and events. The history, comments,
// conversations, documents and pages make up most of a big file and a request over 32 MB is refused (S1-07).
export async function uploadAllMyData({ format, maps, buffer_nodes, calendars, events }) {
  const projects = (Array.isArray(maps) ? maps : []).map((m) => m && { format: m.format, map: m.map, tasks: m.tasks, rules: m.rules });
  return pb.send('/api/kb/import-all', { method: 'POST', body: { format, maps: projects, buffer_nodes, calendars, events } });
}
