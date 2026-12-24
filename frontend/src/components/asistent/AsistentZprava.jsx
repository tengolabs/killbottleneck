import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDown, Award, BookOpen, CalendarClock, Check, CheckCheck, ClipboardList, Copy, CornerDownRight, Download, ExternalLink, FileText, Folder, Gift, Inbox, Lightbulb, Loader2, Mail, MapPin, Megaphone, Mic, NotebookPen, PanelLeftOpen, Pencil, Phone, Plus, Presentation, RefreshCw, ScrollText, Undo2, Upload, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { saveBlob, safeFilename } from '@/lib/saveFile';
import { copyToClipboard } from '@/lib/clipboard';
import { PAMET, STRANKA, useAsistent } from '@/lib/AsistentContext';
import { ZNACKA_PREPISU, ZNACKA_PDF, ZNACKA_HLASU } from '@/lib/prepisZpravy';
import { ulozRizika, zrusRizika, nactiRizika, BARVY, PORADI_DRUHU } from '@/lib/rizika';
import { obrazek as nactiObrazek, obrazekVytvorit } from '@/api/asistentApi';
import { pb } from '@/api/pb';
import { ROTACE_ID } from '@/lib/skins';

// Jedna zpráva chatu + její karty (otázky s volbami, akce k potvrzení, skin,
// paměť, nápad, „nahlédl do"). Zprávy nástrojů (role tool) se nekreslí —
// jsou pro model; uživatel vidí místo nich kartu „nahlédl do".

// Otázky s předpřipravenými odpověďmi (nástroj ask_user): čipy + vlastní text,
// odešle se jedna zpráva „1) … 2) …" — server ji modelu podá jako výsledek
// nástroje. Aktivní jen u POSLEDNÍ zprávy (starší už odpovězené jsou jen text).
function KartaOtazky({ karta, aktivni, onSend, loading }) {
  const { t } = useTranslation('asistent');
  const [odpovedi, setOdpovedi] = useState(() => karta.questions.map(() => ''));
  const nastav = (i, v) => setOdpovedi((o) => o.map((x, j) => (j === i ? v : x)));
  const hotovo = odpovedi.some((o) => o.trim());
  const odeslat = () => {
    const radky = karta.questions.map((q, i) => `${i + 1}) ${odpovedi[i].trim() || '—'}`);
    onSend(radky.join('\n'));
  };
  // Enter v poli vlastní odpovědi = odeslat (Richard 1. 10. 2026). U víc otázek nejdřív skočí na další
  // nezodpovězenou — nedopsaný formulář neodejde omylem; tlačítkem jde odeslat kdykoli.
  const pole = useRef([]);
  const enter = (i) => {
    if (loading) return;
    const dalsi = karta.questions.findIndex((q, j) => j !== i && !odpovedi[j].trim());
    if (odpovedi[i].trim() && dalsi >= 0) { if (pole.current[dalsi]) pole.current[dalsi].focus(); return; }
    if (hotovo) odeslat();
  };
  return (
    // výrazně oddělený blok (Richard 13. 9.: „oblast otázek by mohla být oddělená ještě víc")
    // číslované mini-sekce s vlastním rámečkem: nezvyklý uživatel má poznat, že
    // ho AI o něco žádá a kde jedna otázka končí (Richard 13. 9., z telefonu)
    <div className="mt-3 space-y-2 rounded-lg border border-primary/40 border-l-4 border-l-primary bg-primary/5 p-2.5 shadow-sm" data-testid="chat-otazky">
      <p className="text-xs font-semibold text-primary">{t('questionsIntro', { count: karta.questions.length })}</p>
      {karta.questions.map((q, i) => (
        <div key={i} className="space-y-1.5 rounded-md border border-border bg-card/70 p-2" data-testid="chat-otazka">
          <p className="text-sm font-medium leading-snug flex gap-2">
            <span className="shrink-0 w-5 h-5 rounded-full bg-primary text-primary-foreground text-2xs font-bold inline-flex items-center justify-center">{i + 1}</span>
            <span>{q.text}</span>
          </p>
          {aktivni && (
            <>
              <div className="flex flex-wrap gap-1.5">
                {q.options.map((o) => (
                  <button
                    key={o}
                    type="button"
                    data-testid="chat-otazka-volba"
                    onClick={() => nastav(i, o)}
                    className={`text-xs rounded-full border px-2.5 py-1 text-left transition-colors ${odpovedi[i] === o ? 'bg-primary text-primary-foreground border-primary' : 'bg-secondary hover:bg-accent border-border'}`}
                  >
                    {o}
                  </button>
                ))}
              </div>
              <Input
                value={q.options.includes(odpovedi[i]) ? '' : odpovedi[i]}
                onChange={(e) => nastav(i, e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enter(i); } }}
                ref={(el) => { pole.current[i] = el; }}
                placeholder={t('questionsAnswer')}
                className="h-8 text-xs"
                data-testid="chat-otazka-text"
              />
            </>
          )}
        </div>
      ))}
      {aktivni && (
        <Button size="sm" className="w-full" disabled={!hotovo || loading} onClick={odeslat} data-testid="chat-otazky-odeslat">
          {t('questionsSend')}
        </Button>
      )}
    </div>
  );
}

// Pozadí karty drží tokeny skinu (bg-background), stav nese jen barva hrany —
// pevné světlé barvy (emerald-50) na tmavém skinu Půlnoc vybledly text
// (snímek Richarda 13. 9. 2026).
const STAV_STYL = {
  ceka: 'border-amber-500 bg-background/70',
  hotovo: 'border-emerald-500 bg-background/70',
  zamitnuto: 'border-border bg-background/40 opacity-80',
  chyba: 'border-destructive bg-background/70',
};

// The card shows the WHOLE change (code analysis 6, S4-04): what is long is folded, never cut without this button.
function ShowAll({ all, onToggle, label, testid }) {
  const { t } = useTranslation('asistent');
  return (
    <button type="button" className="kb-tap-area mt-1 text-xs text-primary hover:underline" aria-expanded={all} onClick={onToggle} data-testid={testid}>
      {all ? t('treeLess') : label}
    </button>
  );
}
// a text that is going to be saved or sent: a comment, a note, a description
const FOLDED_TEXT = { characters: 400, lines: 6 };
function CardText({ text, className = '', testid }) {
  const { t } = useTranslation('asistent');
  const [all, setAll] = useState(false);
  const long = text.length > FOLDED_TEXT.characters || text.split('\n').length > FOLDED_TEXT.lines;
  return (
    <>
      <p className={`whitespace-pre-line break-words ${long && !all ? 'line-clamp-6' : ''} ${className}`} data-testid={testid}>{text}</p>
      {long && <ShowAll all={all} onToggle={() => setAll((v) => !v)} label={t('showWhole')} testid="chat-akce-text-vse" />}
    </>
  );
}
// A text that is rewritten (the memory, a document, a description): the lines that come and those that disappear
const FOLDED_ROWS = 12;
const longRow = (text) => !!text && text.length > 240;
function CardChanges({ changes }) {
  const { t } = useTranslation('asistent');
  const [all, setAll] = useState(false);
  const rows = changes.added.map((text) => ({ text, added: true })).concat(changes.removed.map((text) => ({ text })));
  const folded = rows.length > FOLDED_ROWS || rows.some((r) => longRow(r.text));
  return (
    <div className="mt-1.5 rounded-md border bg-background/60 px-2 py-1.5 text-xs" data-testid="chat-akce-zmeny">
      <ul>
        {(all ? rows : rows.slice(0, FOLDED_ROWS)).map((r, i) => (
          <li key={i} className="flex items-baseline gap-1.5 py-0.5" data-testid={r.added ? 'chat-akce-pribude' : 'chat-akce-zmizi'}>
            <span className={`shrink-0 font-medium ${r.added ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`} aria-hidden="true">{r.added ? '+' : '−'}</span>
            <span className="sr-only">{r.added ? t('changeAdded') : t('changeRemoved')}</span>
            <span className={`min-w-0 break-words ${r.added ? '' : 'line-through text-muted-foreground'} ${!all && longRow(r.text) ? 'line-clamp-4' : ''}`}>{r.text.replace(/^[-*•]\s+/, '')}</span>{/* a list item: "+ - text" would be two marks */}
          </li>
        ))}
        {changes.more > 0 && <li className="py-0.5 text-muted-foreground" data-testid="chat-akce-zmizi-dalsi">{t('changesMore', { count: changes.more })}</li>}
      </ul>
      {folded && <ShowAll all={all} onToggle={() => setAll((v) => !v)} label={rows.length > FOLDED_ROWS ? t('changesAll', { count: rows.length }) : t('showWhole')} testid="chat-akce-zmeny-vse" />}
    </div>
  );
}

// Akce čekající na potvrzení (zapisovací nástroj). Ano → server ji vykoná
// vlastním v1 API; Ne → model dostane „zamítnuto" a hledá jinou cestu.
// Celý strom nových uzlů na kartě (fáze C, 1. 10. 2026): prvních 12 řádků, zbytek po rozbalení — náhled
// před založením, jaký měl starý Poradce. Řádek = odsazení podle úrovně, řešitel, termín, plán.
// zaklad = o kolik úrovní je strom zavěšený pod cestou (KartaCesta u add_nodes) — odsazuje řádky, ne celý rámeček
function KartaStrom({ strom, zaklad = 0 }) {
  const { t } = useTranslation('asistent');
  const [vse, setVse] = useState(false);
  const radky = vse ? strom : strom.slice(0, FOLDED_ROWS);
  const folded = strom.length > FOLDED_ROWS || strom.some((r) => longRow(r.k));
  return (
    <div className={zaklad > 0 ? 'mt-0.5 text-xs' : 'mt-1.5 rounded-md border bg-background/60 px-2 py-1.5 text-xs'} data-testid="chat-akce-strom">
      {/* flex-wrap + min-w názvu: v úzkém panelu řešitel a datum zalomí POD název — bez toho se název (flex-1 min-w-0)
          smrskl na sloupec písmen vedle pevně širokých štítků (Richard 15. 10. 2026, snímek) */}
      {radky.map((r, i) => (
        <div key={i} className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 py-0.5" style={{ paddingLeft: `${Math.min(zaklad + r.u, 6) * 14}px` }} data-testid="chat-akce-strom-uzel" data-uroven={r.u}>
          {/* ikona kroku od asistenta (15. 10. 2026) místo obecné odrážky */}
          <span className={r.i ? 'shrink-0' : 'text-muted-foreground'} data-testid={r.i ? 'chat-akce-strom-ikona' : undefined}>{r.i ? r.i : (r.u === 0 ? '•' : '–')}</span>
          <span className="flex-1 min-w-[9rem] break-words">{r.t}{r.z ? <span className="text-muted-foreground"> · {t('treeFromBuffer')}</span> : null}
            {/* popis kroku (třeba měřitelný cíl od AI) musí být vidět PŘED potvrzením — klik-test 1. 10. 2026 */}
            {r.k ? <span className={`${!vse && longRow(r.k) ? 'line-clamp-4' : 'block'} whitespace-pre-line text-muted-foreground`} data-testid="chat-akce-strom-popis">{r.k}</span> : null}
          </span>
          {(r.s === 'done' || r.s === 'in_progress') && <span className="shrink-0 rounded bg-muted px-1 text-muted-foreground" data-testid="chat-akce-strom-stav">{t(r.s === 'done' ? 'common:status.done' : 'common:status.inProgress')}</span>}
          {r.o && <span className="min-w-0 break-words text-muted-foreground" data-testid="chat-akce-strom-resitel">{r.o}</span>}
          {r.d && <span className="shrink-0 rounded bg-destructive/10 px-1 text-destructive">{r.d.slice(8, 10)}. {Number(r.d.slice(5, 7))}.</span>}
          {r.p && <span className="shrink-0 rounded bg-primary/10 px-1 text-primary">{t('treePlan')} {r.p.slice(8, 10)}. {Number(r.p.slice(5, 7))}.</span>}
        </div>
      ))}
      {/* ideas and invoice rows are a list, not a tree; a few rows with a long description just open */}
      {folded && <ShowAll all={vse} onToggle={() => setVse((v) => !v)} label={strom.length > FOLDED_ROWS ? t(strom.some((r) => r.u > 0) ? 'treeAll' : 'rowsAll', { count: strom.length }) : t('showWhole')} testid="chat-akce-strom-vse" />}
    </div>
  );
}

// Cesta „odkud → kam → pod co“ (15. 10. 2026, schválený náhled A): nápad ze zásobníku / přesouvaný krok nahoře,
// šipka, pak projekt → nadřazené kroky → nový řádek zvýrazněný čárkovaně. U add_nodes se pod rodiče zavěsí celý strom
// nových uzlů (KartaStrom) odsazený o hloubku rodičů.
function Radek({ u, ik, children, testid }) {
  return (
    <div className="flex items-baseline gap-1.5 py-0.5" style={{ paddingLeft: `${Math.min(u, 6) * 14}px` }} data-testid={testid}>
      <span className="shrink-0 text-muted-foreground w-[1.1em] text-center">{ik}</span>
      <span className="flex-1 min-w-0 break-words">{children}</span>
    </div>
  );
}
function KartaCesta({ cesta, strom }) {
  const { t } = useTranslation('asistent');
  const rodice = Array.isArray(cesta.rodice) ? cesta.rodice : [];
  const hl = rodice.length + 1;
  const podkroky = (n) => (n > 0 ? <span className="text-muted-foreground"> (+{n} {t('pathSubsteps', { count: n })})</span> : null);
  const odkud = cesta.odkud;
  return (
    <div className="mt-1.5 rounded-md border bg-background/60 px-2 py-1.5 text-xs" data-testid="chat-akce-cesta">
      {odkud && odkud.druh === 'zasobnik' && (
        <>
          <Radek u={0} ik={<Inbox className="w-3.5 h-3.5 inline" />} testid="chat-akce-cesta-odkud"><span className="text-muted-foreground">{t('pathBuffer')}</span></Radek>
          <Radek u={1} ik={<Lightbulb className="w-3.5 h-3.5 inline" />}>{odkud.t}</Radek>
        </>
      )}
      {odkud && odkud.druh === 'uzel' && (
        <>
          <Radek u={0} ik={<Folder className="w-3.5 h-3.5 inline" />} testid="chat-akce-cesta-odkud"><b>{cesta.mapa.t}</b>{cesta.mapa.c ? <span className="text-muted-foreground"> {cesta.mapa.c}</span> : null}</Radek>
          {(odkud.rodice || []).map((r, i) => <Radek key={i} u={i + 1} ik="└">{r}</Radek>)}
          <Radek u={(odkud.rodice || []).length + 1} ik="└"><span className="line-through text-muted-foreground">{odkud.t}</span>{podkroky(odkud.pocet)}<span className="text-muted-foreground"> → {t('pathFromHere')}</span></Radek>
        </>
      )}
      {odkud && <div className="text-center text-amber-600 dark:text-amber-400 py-0.5" aria-hidden="true"><ArrowDown className="w-4 h-4 inline" /></div>}
      <Radek u={0} ik={<Folder className="w-3.5 h-3.5 inline" />} testid="chat-akce-cesta-mapa"><b>{cesta.mapa.t}</b>{cesta.mapa.c ? <span className="text-muted-foreground"> {cesta.mapa.c}</span> : null}</Radek>
      {rodice.map((r, i) => <Radek key={i} u={i + 1} ik="└" testid="chat-akce-cesta-rodic">{r}</Radek>)}
      {cesta.novy && (
        <Radek u={hl} ik="└" testid="chat-akce-cesta-novy">
          <span className="inline-block rounded-md border border-dashed border-emerald-500 bg-emerald-500/10 px-1.5 py-0.5">
            {cesta.novy.druh === 'presun' ? <CornerDownRight className="w-3 h-3 inline mr-1" /> : <Plus className="w-3 h-3 inline mr-1" />}{cesta.novy.t}
          </span>
          {podkroky(cesta.novy.pocet)}
          <span className="text-muted-foreground"> {cesta.novy.druh === 'presun' ? t('pathHere') : t('pathNewStep')}</span>
        </Radek>
      )}
      {Array.isArray(strom) && strom.length > 0 && <KartaStrom strom={strom} zaklad={hl} />}
    </div>
  );
}

// Víc událostí z pozvánky (create_events, 22. 10. 2026): VŠECHNY termíny s dnem v týdnu, časem a místem — tady si
// uživatel všimne špatně přečteného data dřív, než se uloží. Dlouhá série je sbalená (prvních 6 + „a dalších N“).
const UDALOSTI_SBALENO = 6;
function KartaUdalosti({ udalosti }) {
  const { t } = useTranslation('asistent');
  const [vse, setVse] = useState(false);
  const vidim = vse ? udalosti : udalosti.slice(0, UDALOSTI_SBALENO);
  // stejný název celé série je už v popisu karty — v řádcích by se jen opakoval (a na telefonu ořezával)
  const stejnyNazev = udalosti.every((u) => u.title === udalosti[0].title);
  return (
    <ul className="mt-1.5 rounded-md border bg-background/60 px-2 py-1 text-xs divide-y" data-testid="chat-akce-udalosti">
      {vidim.map((u, i) => (
        <li key={i} className={`py-1 ${u.stav === 'dup' ? 'text-muted-foreground' : ''}`} data-testid="chat-akce-udalost" data-stav={u.stav || 'nova'}>
          <div className="flex items-start gap-1.5">
            <CalendarClock className="w-3.5 h-3.5 mt-px shrink-0 text-primary" />
            <span className={`tabular-nums font-medium shrink-0 ${u.stav === 'dup' ? 'line-through' : ''}`}>{u.kdy}</span>
            {!stejnyNazev && <span className={`min-w-0 break-words ${u.stav === 'dup' ? 'line-through' : ''}`}>{u.title}</span>}
          </div>
          {u.place && <p className="pl-5 flex items-start gap-1 text-muted-foreground"><MapPin className="w-3 h-3 mt-0.5 shrink-0" /> <span className="min-w-0 break-words">{u.place}</span></p>}
          {u.note && <div className="pl-5 text-muted-foreground"><CardText text={u.note} testid="chat-akce-udalost-poznamka" /></div>}
          {u.stav === 'dup' && <p className="pl-5 italic">{t('udalostDup')}</p>}
          {u.stav === 'minulost' && <p className="pl-5 italic text-muted-foreground">{t('udalostMinulost')}</p>}
          {u.stav === 'prekryv' && <p className="pl-5 flex items-center gap-1 text-amber-700 dark:text-amber-400"><AlertTriangle className="w-3 h-3 shrink-0" /> {t('udalostPrekryv', { co: u.info })}</p>}
        </li>
      ))}
      {udalosti.length > UDALOSTI_SBALENO && (
        <li className="py-1">
          <ShowAll all={vse} onToggle={() => setVse(!vse)} label={t('udalostiDalsi', { count: udalosti.length - UDALOSTI_SBALENO })} testid="chat-akce-udalosti-vse" />
        </li>
      )}
    </ul>
  );
}

function KartaAkce({ karta, onPotvrd, onKlientSkin, loading, onOdkaz, najdiPdf, ulozPdf, drivejsiOpravy, onOtevriDokument, onRevertNastaveni }) {
  const { t } = useTranslation('asistent');
  const stav = karta.stav || 'ceka';
  // výchozí skin instance vykoná prohlížeč (má JSON vestavěných skinů) — Ano jde přes panel, ne rovnou na server
  const ano = () => (karta.klient === 'instance_skin' && onKlientSkin ? onKlientSkin(karta) : onPotvrd(karta.id, true));
  if (karta.klient === 'pdf_nahrada') return <KartaPdfOprava karta={karta} onPotvrd={onPotvrd} loading={loading} najdiPdf={najdiPdf} ulozPdf={ulozPdf} drivejsiOpravy={drivejsiOpravy} />;
  const popisek = { ceka: t('actionWaiting'), hotovo: t('actionDone'), zamitnuto: t('actionDeclined'), chyba: t('actionError') }[stav];
  const about = karta.about ?? karta.detail; // beside the list of changes `detail` repeats the text for windows that cannot draw it
  return (
    <div className={`mt-2 rounded-lg border p-2.5 text-sm ${STAV_STYL[stav] || STAV_STYL.ceka}`} data-testid="chat-akce" data-stav={stav}>
      <p className="font-medium leading-snug break-words">{karta.popis}</p>
      {about && <CardText text={about} className="text-xs text-muted-foreground mt-0.5" testid="chat-akce-detail" />}
      {karta.changes && <CardChanges changes={karta.changes} />}
      {karta.dal && stav === 'ceka' && <p className="text-xs text-muted-foreground mt-0.5" data-testid="chat-akce-potom">{t('actionThen', { text: karta.dal })}</p>}
      {Array.isArray(karta.udalosti) && karta.udalosti.length > 0 && <KartaUdalosti udalosti={karta.udalosti} />}
      {karta.cesta && karta.cesta.mapa ? <KartaCesta cesta={karta.cesta} strom={karta.strom} /> : (Array.isArray(karta.strom) && karta.strom.length > 0 && <KartaStrom strom={karta.strom} />)}
      {karta.jednorazove && karta.jednorazove.temp_password && <DocasneHeslo udaj={karta.jednorazove} />}
      {stav === 'ceka' ? (
        <div className="mt-2 flex gap-2">
          <Button size="sm" disabled={loading} onClick={ano} data-testid="chat-akce-ano">
            <Check className="w-3.5 h-3.5 mr-1" />{t('actionYes')}
          </Button>
          <Button size="sm" variant="outline" disabled={loading} onClick={() => onPotvrd(karta.id, false)} data-testid="chat-akce-ne">
            <X className="w-3.5 h-3.5 mr-1" />{t('actionNo')}
          </Button>
        </div>
      ) : (
        <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{popisek}{stav === 'chyba' && karta.vysledek ? ` — ${karta.vysledek}` : ''}</span>
          {stav === 'hotovo' && karta.odkaz && karta.odkaz.udalost_id && (
            <Link to={`/kalendar?udalost=${encodeURIComponent(karta.odkaz.udalost_id)}`} onClick={onOdkaz} className="inline-flex items-center gap-1 text-primary hover:underline" data-testid="chat-akce-odkaz">
              {karta.odkaz.serie ? t('actionOpenCalendar') : t('actionOpenEvent')} <ExternalLink className="w-3 h-3" />
            </Link>
          )}
          {stav === 'hotovo' && karta.odkaz && karta.odkaz.type === 'dokument' && karta.odkaz.doc_id && onOtevriDokument && (
            <button type="button" onClick={() => onOtevriDokument(karta.odkaz.doc_id)} className="inline-flex items-center gap-1 text-primary hover:underline" data-testid="chat-akce-dokument">
              {t('dok.open')} <PanelLeftOpen className="w-3 h-3" />
            </button>
          )}
          {/* sdílení / návrat verze stránky přes kartu (share_page, revert_page): otevřít ji v panelu Stránek */}
          {stav === 'hotovo' && karta.odkaz && karta.odkaz.odkaz && karta.odkaz.odkaz.type === 'stranka' && karta.odkaz.odkaz.page_id && onOtevriDokument && (
            <button type="button" onClick={() => onOtevriDokument(STRANKA + karta.odkaz.odkaz.page_id)} className="inline-flex items-center gap-1 text-primary hover:underline" data-testid="chat-akce-stranka">
              {t('str.open')} <PanelLeftOpen className="w-3 h-3" />
            </button>
          )}
          {/* připomínka ke kroku žije v kalendáři (klik-test 5. 10. 2026: „Ukázat v mapě“ u připomínky mátlo) */}
          {stav === 'hotovo' && karta.odkaz && karta.odkaz.pripominka && (
            <Link to="/kalendar" onClick={onOdkaz} className="inline-flex items-center gap-1 text-primary hover:underline" data-testid="chat-akce-odkaz">
              {t('actionOpenEvent')} <ExternalLink className="w-3 h-3" />
            </Link>
          )}
          {stav === 'hotovo' && karta.odkaz && karta.odkaz.type === 'faktura' && (
            <KartaFaktura odkaz={karta.odkaz} onOtevriDokument={onOtevriDokument} />
          )}
          {/* založený/upravený klient → dialog Klienti s ním rozbaleným; uložené údaje dodavatele → Správa organizace / Můj účet (Richard 24. 10. 2026) */}
          {stav === 'hotovo' && karta.odkaz && karta.odkaz.type === 'klient' && (
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('kb-otevri-klienty', { detail: { id: karta.odkaz.id } }))} className="inline-flex items-center gap-1 text-primary hover:underline" data-testid="chat-akce-klient" data-id={karta.odkaz.id}>
              {t('klient.open')} <Users className="w-3 h-3" />
            </button>
          )}
          {stav === 'hotovo' && karta.odkaz && karta.odkaz.type === 'dodavatel' && karta.odkaz.scope === 'org' && (
            <Link to="/admin/users?fakturace=1" onClick={onOdkaz} className="inline-flex items-center gap-1 text-primary hover:underline" data-testid="chat-akce-dodavatel" data-scope="org">
              {t('dodavatel.openOrg')} <ExternalLink className="w-3 h-3" />
            </Link>
          )}
          {stav === 'hotovo' && karta.odkaz && karta.odkaz.type === 'dodavatel' && karta.odkaz.scope === 'me' && (
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('kb-otevri-ucet', { detail: { sekce: 'faktury' } }))} className="inline-flex items-center gap-1 text-primary hover:underline" data-testid="chat-akce-dodavatel" data-scope="me">
              {t('dodavatel.openMe')} <ExternalLink className="w-3 h-3" />
            </button>
          )}
          {stav === 'hotovo' && karta.odkaz && karta.odkaz.map_id && !karta.odkaz.pripominka && (
            <Link to={`/map/${karta.odkaz.map_id}${karta.odkaz.node_id ? `?node=${encodeURIComponent(karta.odkaz.node_id)}` : ''}`} onClick={onOdkaz} className="inline-flex items-center gap-1 text-primary hover:underline" data-testid="chat-akce-odkaz">
              {karta.odkaz.node_id ? t('actionOpenNode') : t('actionOpen')} <ExternalLink className="w-3 h-3" />
            </Link>
          )}
        </div>
      )}
      {/* nastavení provedené přes kartu (jazyk, režim e-mailů, vypnutí upozornění): výsledek s Vrátit jako u přímé karty;
          the view (Focus, the account view) changed the screen — the card names the way back on the screen instead */}
      {stav === 'hotovo' && karta.odkaz && karta.odkaz.type === 'nastaveni' && karta.odkaz.co !== 'mode' && karta.odkaz.co !== 'level' && (
        <KartaNastaveni karta={karta.odkaz} onRevert={onRevertNastaveni} />
      )}
    </div>
  );
}

// Vystavená faktura (create_invoice po potvrzení): číslo, částka, Stáhnout PDF (vyrobí prohlížeč z DTO — lib/faktura,
// líně) a Otevřít v Dokumentech → Faktury (dokId „faktura:<id>“). Server PDF nikdy nedrží.
function KartaFaktura({ odkaz, onOtevriDokument }) {
  const { t, i18n } = useTranslation('asistent');
  const [bezi, setBezi] = useState(false);
  const [chyba, setChyba] = useState('');
  const stahni = async () => {
    setBezi(true); setChyba('');
    try { const { stahniFakturu } = await import('@/lib/faktura/stahni'); await stahniFakturu(odkaz.id, { lang: i18n.language === 'en' ? 'en' : 'cs' }); }
    catch (e) { setChyba(t('faktura.error', { detail: (e && (e.message || e.status)) || '?' })); }
    finally { setBezi(false); }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2" data-testid="chat-faktura" data-id={odkaz.id} data-cislo={odkaz.cislo}>
      <button type="button" onClick={stahni} disabled={bezi} className="inline-flex items-center gap-1 text-primary hover:underline disabled:opacity-60" data-testid="chat-faktura-pdf">
        {bezi ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}{bezi ? t('faktura.downloading') : t('faktura.download')}
      </button>
      {onOtevriDokument && (
        <button type="button" onClick={() => onOtevriDokument(`faktura:${odkaz.id}`)} className="inline-flex items-center gap-1 text-primary hover:underline" data-testid="chat-faktura-otevrit">
          {t('faktura.open')} <PanelLeftOpen className="w-3 h-3" />
        </button>
      )}
      {chyba && <span className="text-destructive" data-testid="chat-faktura-chyba">{chyba}</span>}
    </span>
  );
}

// Dočasné heslo pozvánky bez SMTP: přijde JEN v odpovědi na potvrzení (server ho do rozhovoru neukládá) —
// po obnovení stránky už není; uživatel ho zkopíruje a předá osobně (vzor InviteDialog)
function DocasneHeslo({ udaj }) {
  const { t } = useTranslation('asistent');
  const [ok, setOk] = useState(false);
  const kopiruj = async () => { try { await copyToClipboard(`${udaj.email}\n${udaj.temp_password}`); setOk(true); } catch { setOk(false); } };
  return (
    <div className="mt-2 rounded-md border border-amber-500/60 bg-amber-50/70 dark:bg-amber-950/30 p-2 text-xs" data-testid="chat-akce-heslo">
      <p className="text-muted-foreground">{t('nastaveni.tempPassword', { email: udaj.email })}</p>
      <div className="mt-1 flex items-center justify-between gap-2">
        <code className="font-mono text-sm select-all" data-testid="chat-akce-heslo-text">{udaj.temp_password}</code>
        <button type="button" onClick={kopiruj} className="inline-flex items-center gap-1 text-primary hover:underline" data-testid="chat-akce-heslo-kopirovat">
          <Copy className="w-3 h-3" />{ok ? t('nastaveni.copied') : t('nastaveni.copy')}
        </button>
      </div>
      <p className="mt-1 text-muted-foreground">{t('nastaveni.tempPasswordHint')}</p>
    </div>
  );
}

// Nastavení provedené hned (jazyk, motiv, zjednodušené zobrazení, čitelnost, zámek, jméno, upozornění) s Vrátit —
// vzor KartaSkin. Vrátit = tatáž cesta s předchozí hodnotou (panel.vratNastaveni).
function KartaNastaveni({ karta, onRevert }) {
  const { t } = useTranslation('asistent');
  const { t: tn } = useTranslation('notify');
  let text;
  if (karta.co === 'notify') {
    const typ = karta.typ === 'all' ? t('nastaveni.allTypes') : tn(`type.${karta.typ}`, { defaultValue: karta.typ });
    const kanaly = [];
    if (karta.in_app !== undefined && karta.in_app !== null) kanaly.push(`${t('nastaveni.inApp')} ${karta.in_app ? t('nastaveni.on') : t('nastaveni.off')}`);
    if (karta.email !== undefined && karta.email !== null) kanaly.push(`${t('nastaveni.email')} ${karta.email ? t('nastaveni.on') : t('nastaveni.off')}`);
    text = t('nastaveni.notify', { type: typ, channels: kanaly.join(', ') });
  } else {
    const nazev = t(`nastaveni.pole.${karta.co}`, { defaultValue: karta.co });
    const hodnota = ['full_name', 'display_name'].includes(karta.co) ? (karta.hodnota || '—') : t(`nastaveni.hodnoty.${karta.co}.${karta.hodnota}`, { defaultValue: karta.hodnota });
    text = t('nastaveni.changed', { name: nazev, value: hodnota });
  }
  return (
    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-border bg-background/60 px-2.5 py-1.5 text-xs" data-testid="chat-nastaveni" data-co={karta.co}>
      <span>{text}</span>
      {karta.vraceno ? (
        <span className="text-muted-foreground" data-testid="chat-nastaveni-vraceno">{t('nastaveni.reverted')}</span>
      ) : onRevert && (
        <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline" onClick={() => onRevert(karta)} data-testid="chat-nastaveni-vratit">
          <Undo2 className="w-3 h-3" />{t('nastaveni.revert')}
        </button>
      )}
    </div>
  );
}

// Oprava PDF (nástroj pdf_replace_text, kind client): server soubor nemá — po potvrzení
// ho opraví PROHLÍŽEČ (lib/pdf.nahradText, přelepka), ukáže náhled dotčené strany a
// nabídne stažení; výsledek (co se povedlo / nenašlo) pošle serveru v /chat/potvrdit,
// aby model dopověděl pravdu. Po reloadu bajty PDF nejsou → karta si soubor vyžádá znovu.
function KartaPdfOprava({ karta, onPotvrd, loading, najdiPdf, ulozPdf, drivejsiOpravy }) {
  const { t } = useTranslation('asistent');
  const stav = karta.stav || 'ceka';
  const nahrady = (karta.args && karta.args.replacements) || [];
  const jmeno = (karta.pdf && karta.pdf.name) || (karta.args && karta.args.file) || '';
  const stran = (karta.pdf && karta.pdf.pages) || 0;
  const [vybrane, setVybrane] = useState(() => nahrady.map(() => true));
  const [bezi, setBezi] = useState(false);
  const [vysledek, setVysledek] = useState(null);   // { blob, provedeno, nenalezeno, nahled, page }
  const [chyba, setChyba] = useState('');
  const [maSoubor, setMaSoubor] = useState(() => !!(najdiPdf && najdiPdf(jmeno, stran)));
  const inputRef = useRef(null);
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const [odlozene, setOdlozene] = useState(null); // result waiting for the running turn to end
  const zivy = useRef(true);
  useEffect(() => () => { zivy.current = false; }, []);
  const vk = karta.vysledek_klienta;
  const nahraj = async (f) => {
    if (!f) return;
    try {
      const P = await import('@/lib/pdf');
      const b = await P.bajty(f);
      // po reloadu: musí to být TEN soubor (stejný počet stran), jinak by náhrady sedly jinam
      if (stran && await P.pocetStran(b) !== stran) { setChyba('jinySoubor'); return; }
      if (ulozPdf) ulozPdf(jmeno, stran, b);
      setMaSoubor(true); setChyba('');
    } catch (e) { setChyba(e && e.kod ? e.kod : 'poskozeno'); }
  };
  const proved = async () => {
    const rec = najdiPdf ? najdiPdf(jmeno, stran) : null;
    if (!rec) { setMaSoubor(false); return; }
    setBezi(true); setChyba('');
    // výsledek jde serveru VŽDY (i když se karta mezitím odmontovala — jinak by čekala navěky)
    let hlaseni = null;
    try {
      const P = await import('@/lib/pdf');
      const vyber = nahrady.filter((_, i) => vybrane[i]);
      const preskoceno = nahrady.filter((_, i) => !vybrane[i]);
      // na originál se aplikují i opravy z dřívějších karet (z rozhovoru na serveru) → druhá
      // oprava neztratí první, a to i po obnovení stránky
      const drive = (drivejsiOpravy ? drivejsiOpravy(karta.id, jmeno, stran) : []).map((x) => ({ ...x, klic: 'drive' }));
      const v = await P.nahradText(rec.bytes, drive.concat(vyber));
      const provedeno = v.provedeno.filter((x) => x.klic !== 'drive').map(({ klic: _k, ...x }) => x);
      const nenalezeno = v.nenalezeno.filter((x) => x.klic !== 'drive').map(({ klic: _k, ...x }) => x);
      const page = (v.strany.length ? provedeno[0] && provedeno[0].page : 0) || v.strany[0] || (vyber[0] && vyber[0].page) || 1;
      let nahled = '';
      try { nahled = await P.nahledStrany(v.bytes, page); } catch { /* náhled je bonus */ }
      hlaseni = { provedeno, nenalezeno, preskoceno: preskoceno.length };
      if (zivy.current) setVysledek({ blob: v.blob, provedeno, nenalezeno, nahled, page, celkem: drive.length });
    } catch (e) {
      const kod = e && e.kod ? e.kod : 'poskozeno';
      if (zivy.current) setChyba(kod);
      hlaseni = { provedeno: [], nenalezeno: [], chyba: kod };
    } finally {
      if (zivy.current) setBezi(false);
    }
    // model dostane pravdu: co se povedlo, co ne a co uživatel odškrtl
    // Another turn is running (the person sent a message while the PDF was being rewritten): the confirm call
    // would be dropped without a word and the card would stay "waiting" on the server for good. Hold the
    // result and send it as soon as that turn ends (code analysis 4, F2-14).
    if (loadingRef.current && zivy.current) setOdlozene(hlaseni);
    else onPotvrd(karta.id, true, hlaseni);
  };
  useEffect(() => {
    if (!odlozene || loading) return;
    const h = odlozene;
    setOdlozene(null);
    onPotvrd(karta.id, true, h);
  }, [odlozene, loading, karta.id, onPotvrd]);
  const stahni = () => { if (vysledek) saveBlob(vysledek.blob, safeFilename(jmeno.replace(/\.pdf$/i, ''), 'dokument') + '-opraveno.pdf'); };
  const popisek = { ceka: t('actionWaiting'), hotovo: t('pdf.cardDone'), zamitnuto: t('actionDeclined'), chyba: t('actionError') }[stav];
  return (
    <div className={`mt-2 rounded-lg border p-2.5 text-sm ${STAV_STYL[stav] || STAV_STYL.ceka}`} data-testid="chat-akce" data-stav={stav} data-klient="pdf_nahrada">
      <p className="font-medium leading-snug inline-flex items-center gap-1.5"><FileText className="w-4 h-4 text-primary shrink-0" />{karta.popis}</p>
      <ul className="mt-1.5 space-y-1 text-xs" data-testid="chat-pdf-nahrady">
        {nahrady.map((n, i) => (
          <li key={i} className="flex items-start gap-1.5">
            {stav === 'ceka' && <input type="checkbox" className="mt-0.5" checked={!!vybrane[i]} onChange={(e) => setVybrane((v) => v.map((x, j) => (j === i ? e.target.checked : x)))} data-testid="chat-pdf-nahrada-vyber" />}
            <span className="min-w-0"><span className="text-muted-foreground">{t('pdf.page', { n: n.page })}</span> {t('pdf.quoted', { v: n.find })} → <span className="font-medium">{t('pdf.quoted', { v: n.replace })}</span></span>
          </li>
        ))}
      </ul>
      {stav === 'ceka' && (
        <div className="mt-2 space-y-1.5">
          {!maSoubor && (
            <div className="rounded-md border border-dashed border-border p-2 text-xs" data-testid="chat-pdf-znovu">
              <p className="text-muted-foreground">{t('pdf.needFile', { name: jmeno })}</p>
              <input ref={inputRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => { nahraj(e.target.files?.[0]); e.target.value = ''; }} data-testid="chat-pdf-znovu-input" />
              <Button size="sm" variant="outline" className="h-7 text-xs mt-1" onClick={() => inputRef.current?.click()}><Upload className="w-3.5 h-3.5 mr-1" />{t('pdf.chooseFile')}</Button>
            </div>
          )}
          <div className="flex gap-2">
            <Button size="sm" disabled={loading || bezi || !maSoubor || !vybrane.some(Boolean)} onClick={proved} data-testid="chat-akce-ano">
              {bezi ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Check className="w-3.5 h-3.5 mr-1" />}{t('pdf.apply')}
            </Button>
            <Button size="sm" variant="outline" disabled={loading || bezi} onClick={() => onPotvrd(karta.id, false)} data-testid="chat-akce-ne">
              <X className="w-3.5 h-3.5 mr-1" />{t('actionNo')}
            </Button>
          </div>
        </div>
      )}
      {chyba && <p className="mt-1.5 text-xs text-destructive" data-testid="chat-pdf-karta-chyba">{t(`pdf.chyba.${chyba}`, { defaultValue: t('pdf.chyba.poskozeno') })}</p>}
      {stav !== 'ceka' && (
        <div className="mt-1.5 text-xs text-muted-foreground" data-testid="chat-pdf-vysledek">
          <span>{popisek}</span>
          {vk && (vk.provedeno || []).length > 0 && <span> — {t('pdf.replaced', { done: vk.provedeno.length, total: (vk.provedeno || []).length + (vk.nenalezeno || []).length })}</span>}
          {vk && (vk.nenalezeno || []).length > 0 && (
            <ul className="mt-1 list-disc pl-4" data-testid="chat-pdf-nenalezeno">
              {vk.nenalezeno.map((n, i) => <li key={i}>{t('pdf.page', { n: n.page })} {t('pdf.quoted', { v: n.find })} — {t(`pdf.chyba.${n.kod || 'nenalezeno'}`, { defaultValue: t('pdf.chyba.nenalezeno') })}</li>)}
            </ul>
          )}
        </div>
      )}
      {vysledek && (
        <div className="mt-2 space-y-1.5" data-testid="chat-pdf-hotovo">
          {vysledek.nahled && <div className="max-h-[26rem] overflow-y-auto rounded border bg-white"><img src={vysledek.nahled} alt="" className="w-full" data-testid="chat-pdf-nahled-strany" /></div>}
          {vysledek.provedeno.length > 0 && (
            <>
              <Button size="sm" className="w-full" onClick={stahni} data-testid="chat-pdf-stahnout"><Download className="w-3.5 h-3.5 mr-1" />{t('pdf.download')}</Button>
              {vysledek.celkem > 0 && <p className="text-2xs text-muted-foreground" data-testid="chat-pdf-vcetne-drivejsich">{t('pdf.includesEarlier', { count: vysledek.celkem })}</p>}
              <p className="text-2xs text-muted-foreground">{t('pdf.overlayNote')}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function KartaSkin({ karta, onRevert }) {
  const { t } = useTranslation('asistent');
  const { t: tc } = useTranslation('common');
  return (
    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-border bg-background/60 px-2.5 py-1.5 text-xs" data-testid="chat-skin">
      <span>{karta.skin_id === ROTACE_ID ? t('skinRotace') : t('skinChanged', { name: tc(`skins.${karta.skin_id}`, { defaultValue: karta.skin_id }) })}</span>
      <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline" onClick={() => onRevert(karta.predchozi)} data-testid="chat-skin-vratit">
        <Undo2 className="w-3 h-3" />{t('skinRevert')}
      </button>
    </div>
  );
}

// Nabídka „co dál" (nástroj suggest_next): čipy, klik pošle text jako zprávu.
// Aktivní jen u poslední zprávy — starší nabídky zůstávají jako muted text.
// Rizika v mapě (nástroj map_risks): počty podle druhu + „Zvýraznit v mapě“ (dočasné obarvení uzlů v editoru,
// jen v prohlížeči) / „Zrušit zvýraznění“. Bez položek jen věta, že mapa nemá rizika.
function KartaRizika({ karta, onOdkaz }) {
  const { t } = useTranslation('asistent');
  const [aktivni, setAktivni] = useState(() => !!nactiRizika(karta.map_id));
  useEffect(() => {
    const f = (e) => { if (!e.detail || e.detail.mapId === karta.map_id) setAktivni(!!nactiRizika(karta.map_id)); };
    window.addEventListener('kb-rizika', f);
    return () => window.removeEventListener('kb-rizika', f);
  }, [karta.map_id]);
  const pocty = karta.pocty || {};
  const items = Array.isArray(karta.items) ? karta.items : [];
  return (
    <div className="mt-2 rounded-lg border border-border bg-background/60 px-2.5 py-2 text-xs" data-testid="chat-rizika-karta">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium">{t('rizika.titulek', { title: karta.map_title || '' })}</span>
        {items.length === 0 && <span className="text-muted-foreground">{t('rizika.nic')}</span>}
        {PORADI_DRUHU.filter((d) => pocty[d] > 0).map((d) => (
          <span key={d} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5" data-testid={`chat-rizika-${d}`}>
            <span className="inline-block w-2 h-2 rounded-full" style={{ background: BARVY[d] }} />{t(`rizika.${d}`, { n: pocty[d] })}
          </span>
        ))}
      </div>
      {items.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <Link to={`/map/${karta.map_id}`} onClick={() => { ulozRizika(karta.map_id, { items, pocty }); if (onOdkaz) onOdkaz(); }} className="inline-flex items-center gap-1 rounded-lg border border-primary/60 px-2 py-1 font-medium text-primary hover:bg-primary hover:text-primary-foreground" data-testid="chat-rizika-zvyraznit">
            {t('rizika.zvyraznit')} <ExternalLink className="w-3 h-3" />
          </Link>
          {aktivni && <button type="button" onClick={() => zrusRizika(karta.map_id)} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-muted-foreground hover:text-foreground" data-testid="chat-rizika-zrusit">{t('rizika.zrusit')}</button>}
        </div>
      )}
    </div>
  );
}

// extra = čip navíc od APLIKACE (ne od modelu): „🐟 Relax 5 min“ po větší akci (Richard 14. 10. 2026) — jen u poslední zprávy;
// klik pošle text, který panel zachytí sám (odesli → spustRelax), model se nevolá
function KartaNavrhy({ karta, aktivni, onSend, loading, extra }) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5" data-testid="chat-navrhy">
      {karta.items.map((n) => (
        aktivni
          ? <button key={n} type="button" disabled={loading} onClick={() => onSend(n)} className="text-xs rounded-full border border-primary/50 bg-background/70 px-2.5 py-1 hover:bg-primary hover:text-primary-foreground transition-colors" data-testid="chat-navrh">{n}</button>
          : <span key={n} className="text-xs rounded-full border border-border px-2.5 py-1 text-muted-foreground">{n}</span>
      ))}
      {aktivni && extra && <button type="button" disabled={loading} onClick={() => onSend(extra)} className="text-xs rounded-full border border-dashed border-primary/50 bg-background/70 px-2.5 py-1 hover:bg-primary hover:text-primary-foreground transition-colors" data-testid="chat-navrh-relax">{extra}</button>}
    </div>
  );
}

// Koncept k použití (nástroj draft_text): e-mail / body k poradě / k telefonátu
// v poli s ikonou kopírování — jako blok kódu (Richard 13. 9. 2026).
// Od 30. 9. 2026 se koncept sám ukládá do Dokumentů (doc_id) → „Otevřít vedle“ ho ukáže v panelu vlevo od chatu.
// „Uložit do projektu“ (připsání do poznámek projektu) zrušeno 1. 10. 2026 (Richard): dokument si projekt
// pamatuje sám a odkazuje na mapu; celé texty v poznámkách projektu vytlačovaly poznatky o projektu.
const KONCEPT_IKONA = { email: Mail, meeting: Users, call: Phone, note: NotebookPen, summary: ClipboardList, other: ScrollText };
// Obrázek asistenta (generate_image, 29. 10. 2026): karta nese jen id — zadaný obrázek („ceka“) karta sama
// nakreslí (POST /chat/obrazek/vytvorit, sekundy). Stáhnout + Nakreslit znovu (nový seed, nahradí obrázek).
// Kreslí-li ho jiná karta / prohlížeč („pise“), karta se za chvíli zeptá znovu.
function KartaObrazek({ karta, onStav }) {
  const { t } = useTranslation('asistent');
  const { otevriObrazek } = useAsistent();
  const [o, setO] = useState(null);
  const [kresli, setKresli] = useState(false);
  const [chyba, setChyba] = useState('');
  const spusteno = useRef(false);
  const nakresli = useCallback(async (znovu) => {
    setKresli(true); setChyba('');
    try {
      const r = await obrazekVytvorit(karta.image_id, znovu);
      setO(r.obrazek);
    } catch (e) {
      setChyba(e.isTimeout ? t('img.timeout') : e.message);
      // odmítnuto dřív, než se kreslilo (síť, limit): zůstal-li „ceka“, karta ho ukáže jako chybu se Zkusit znovu — ne věčné točení
      try {
        const ob = (await nactiObrazek(karta.image_id)).obrazek || { id: karta.image_id, stav: 'smazano' };
        setO(ob.stav === 'ceka' ? { ...ob, stav: 'chyba' } : ob);
      } catch { setO((p) => (p && p.stav === 'ceka' ? { ...p, stav: 'chyba' } : p)); }
    } finally { setKresli(false); }
  }, [karta.image_id, t]);
  useEffect(() => {
    let zrus = false;
    nactiObrazek(karta.image_id).then((r) => {
      if (zrus) return;
      if (!r.obrazek) { setO({ id: karta.image_id, stav: 'smazano' }); return; } // smazaný (úklid / záložka Obrázky)
      setO(r.obrazek);
      if (r.obrazek.stav === 'ceka' && !spusteno.current) { spusteno.current = true; nakresli(false); }
    }).catch((e) => { if (!zrus) setChyba(e.message); });
    return () => { zrus = true; };
  }, [karta.image_id, nakresli]);
  useEffect(() => { // redrawn or deleted in the picture viewer / the Pictures tab → read the state again (F2-11)
    const f = (e) => {
      if (!e.detail || e.detail.id !== karta.image_id) return;
      nactiObrazek(karta.image_id).then((r) => setO(r.obrazek || { id: karta.image_id, stav: 'smazano' })).catch(() => {});
    };
    window.addEventListener('kb-obrazek-zmenen', f);
    return () => window.removeEventListener('kb-obrazek-zmenen', f);
  }, [karta.image_id]);
  useEffect(() => { // kreslí jiná karta / prohlížeč → za 3 s zjistit, jak to dopadlo
    if (!o || o.stav !== 'pise' || kresli) return undefined;
    const tm = setTimeout(() => nactiObrazek(karta.image_id).then((r) => setO(r.obrazek || { id: karta.image_id, stav: 'smazano' })).catch(() => {}), 3000);
    return () => clearTimeout(tm);
  }, [o, kresli, karta.image_id]);
  // report the drawn state up: a message whose only picture failed must not keep the model's "done" sentence (DS1214 test, 16. 12. 2026)
  const stavKarty = kresli ? 'pise' : (o ? o.stav : '');
  useEffect(() => { if (onStav) onStav(karta.image_id, stavKarty); }, [onStav, karta.image_id, stavKarty]);
  const src = o && o.url ? pb.baseURL.replace(/\/$/, '') + o.url : '';
  const nazev = (o && o.title) || karta.title || t('img.untitled');
  const stahni = async () => {
    try { const res = await fetch(src); if (!res.ok) throw new Error(t('img.failed')); await saveBlob(await res.blob(), `${safeFilename(nazev)}.jpg`); } catch (e) { setChyba(e.message); }
  };
  const w = (o && o.width) || 1024, h = (o && o.height) || 1024;
  const hotovo = o && o.stav === 'hotovo' && src;
  const bezi = kresli || (o && (o.stav === 'ceka' || o.stav === 'pise'));
  return (
    <div className="mt-2 w-80 max-w-full rounded-lg border border-border bg-background/60 p-2 text-xs" data-testid="chat-obrazek-karta" data-id={karta.image_id} data-stav={kresli ? 'pise' : (o ? o.stav : '')} data-model={(o && o.model) || karta.model}>
      <p className="mb-1.5 font-medium text-foreground">{nazev}</p>
      {hotovo && !kresli ? (
        // klik = prohlížeč vlevo místo mapy / přes celou obrazovku (4. 11. 2026), ne nové okno
        <button type="button" className="block w-full cursor-zoom-in" title={t('obr.zvetsit')} onClick={() => otevriObrazek({ polozky: [{ ...o, title: nazev }] })} data-testid="chat-obrazek-zvetsit">
          <img src={src} alt={nazev} width={w} height={h} loading="lazy" className="w-full h-auto rounded-md" data-testid="chat-obrazek-img" />
        </button>
      ) : (
        <div className="flex w-full items-center justify-center rounded-md bg-secondary text-muted-foreground" style={{ aspectRatio: `${w} / ${h}` }}>
          {bezi ? <span className="inline-flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" />{t('img.drawing')}</span>
            : <span className="px-2 text-center" data-testid={o && o.stav === 'smazano' ? 'chat-obrazek-smazany' : undefined}>{o && o.stav === 'smazano' ? t('img.deleted') : (o && o.chyba) || chyba || t('img.failed')}</span>}
        </div>
      )}
      {chyba && hotovo && <p className="mt-1 text-destructive" data-testid="chat-obrazek-chyba">{chyba}</p>}
      {o && o.model === 'flux3' && hotovo && <p className="mt-1 text-muted-foreground">{t('img.textHint')}</p>}
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {hotovo && !kresli && (
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={stahni} data-testid="chat-obrazek-stahnout"><Download className="w-3.5 h-3.5 mr-1" />{t('img.download')}</Button>
        )}
        {o && !bezi && o.stav !== 'smazano' && (
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => nakresli(o.stav === 'hotovo')} data-testid="chat-obrazek-znovu"><RefreshCw className="w-3.5 h-3.5 mr-1" />{t(o.stav === 'hotovo' ? 'img.redraw' : 'img.retry')}</Button>
        )}
      </div>
    </div>
  );
}

function KartaKoncept({ karta, onOtevriDokument }) {
  const { t } = useTranslation('asistent');
  const [zkopirovano, setZkopirovano] = useState(false);
  const Ikona = KONCEPT_IKONA[karta.kind] || ScrollText;
  const kopiruj = async () => {
    if (!(await copyToClipboard(karta.text))) return; // „Zkopírováno“ jen když se to opravdu povedlo
    setZkopirovano(true);
    setTimeout(() => setZkopirovano(false), 1500);
  };
  return (
    <div className="mt-2 rounded-lg border border-border bg-background/80 text-xs" data-testid="chat-koncept" data-kind={karta.kind}>
      <div className="flex items-center justify-between gap-2 border-b border-border px-2.5 py-1.5">
        <span className="inline-flex items-center gap-1.5 font-medium"><Ikona className="w-3.5 h-3.5 text-primary" />{karta.title || t(`draft.${karta.kind}`)}</span>
        <button type="button" onClick={kopiruj} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 hover:bg-secondary" title={t('draft.copy')} data-testid="chat-koncept-kopirovat">
          {zkopirovano ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}{zkopirovano ? t('draft.copied') : t('draft.copy')}
        </button>
      </div>
      {/* adresát i předmět vidět už na kartě — e-mail z tahu s cizím PDF nesmí nést skrytého adresáta (checkup 1. 10.) */}
      {karta.to && <p className="px-2.5 pt-2 text-muted-foreground break-all" data-testid="chat-koncept-komu">{t('dok.to')}: <span className="text-foreground">{karta.to}</span></p>}
      {karta.subject && <p className={`px-2.5 ${karta.to ? 'pt-0.5' : 'pt-2'} text-muted-foreground`} data-testid="chat-koncept-predmet">{t('dok.subject')}: <span className="text-foreground">{karta.subject}</span></p>}
      <pre className="whitespace-pre-wrap break-words font-sans px-2.5 py-2 max-h-72 overflow-y-auto select-text" data-testid="chat-koncept-text">{karta.text}</pre>
      {karta.doc_id && onOtevriDokument && (
        <div className="border-t border-border px-2.5 py-1.5 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onOtevriDokument(karta.doc_id)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline" data-testid="chat-koncept-otevrit">
            <PanelLeftOpen className="w-3.5 h-3.5" />{t('dok.openBeside')}
          </button>
        </div>
      )}
    </div>
  );
}

// Prostý text s členěním do sekcí (Richard 15. 10. 2026, schválený náhled A): „Název: text“ nebo řádek „Název:“ = sekce
// s ikonou, tučným názvem a barevným proužkem; tělo = zbytek řádku + další řádky až po prázdný řádek / další sekci.
// Známé názvy (cs/en) mají ikonu a barvu, ostatní obecnou odrážku. Žádný markdown, model ho nemá psát.
const SEKCE_ZNAME = [
  [/^(hotov[éoe]|done|completed|finished)$/i, '✅', 'border-emerald-500 bg-emerald-500/10'],
  [/^(stoj[íi]|blocked|stuck|waiting|čeká)$/i, '⏸️', 'border-muted-foreground/60 bg-muted/40'],
  [/^(ho[řr][íi]|co ho[řr][íi]|urgent|burning|on fire)$/i, '🔥', 'border-orange-500 bg-orange-500/10'],
  [/^(dnes|today)$/i, '📅', 'border-sky-500 bg-sky-500/10'],
  [/^(bl[íi][žz][íi] se|na p[řr][íi][šs]t[íi] t[ýy]den|upcoming|next week|coming up)$/i, '⏳', 'border-amber-500 bg-amber-500/10'],
  [/^(doporu[čc]en[íi]|recommendation|doporu[čc]uji|i recommend)$/i, '💡', 'border-primary bg-primary/10'],
  [/^(dal[šs][íi] krok|nejmen[šs][íi] krok|next step|smallest step|co d[áa]l|what next)$/i, '➡️', 'border-primary bg-primary/10'],
  [/^(shrnut[íi]|summary|n[áa]zev|title)$/i, '📝', 'border-primary bg-primary/10'],
  [/^(rizik[ao]|risks?|pozor|warning)$/i, '⚠️', 'border-destructive bg-destructive/10'],
];
const sekceInfo = (nazev) => { const n = nazev.trim(); for (const [re, ik, b] of SEKCE_ZNAME) if (re.test(n)) return { ik, b }; return { ik: '•', b: 'border-border bg-muted/30' }; };
// „Název: text“ — název do 4 slov / 40 znaků, bez uvozovek, čísel a interpunkce (ať „Zapíšu „X“ na dnešek: …“, čas „10:30“
// ani „Ano, udělám to: zítra.“ nejsou sekce). Neznámý název je sekce jen s delším textem — řádek „Zavolat Novákovi: hotovo“
// je položka seznamu, ne blok (panel 18. 10. 2026).
const RE_SEKCE = /^([^-•\s"„“(][^:"„“(),.!?\d]{0,38}?)\s*:(?:\s+(.*))?$/;
const jeZnamaSekce = (n) => SEKCE_ZNAME.some(([re]) => re.test(n.trim()));
function rozdelSekce(text) {
  const out = []; let akt = null;
  for (const r of String(text).split('\n')) {
    const m = RE_SEKCE.exec(r.trim());
    let nazev = m && m[1].trim().split(/\s+/).length <= 4 ? m[1].trim() : null;
    if (nazev && !jeZnamaSekce(nazev) && m[2] && m[2].trim().length < 25) nazev = null;
    if (nazev) { akt = { nazev, radky: m[2] ? [m[2]] : [] }; out.push(akt); continue; }
    if (akt && r.trim() === '') { akt = null; out.push({ radky: [''] }); continue; }
    if (akt) akt.radky.push(r); else if (out.length && !out[out.length - 1].nazev) out[out.length - 1].radky.push(r); else out.push({ radky: [r] });
  }
  return out;
}
// Odrážky („- “, „• “, „1) “) odskočené od textu s předsazením — zalomený řádek se zarovná za značku (Richard 15. 10. 2026)
const RE_ODRAZKA = /^(\s*)([-•–]|\d{1,2}[.)](?!\s+\d))\s+/; // „15. 10. 2026 — schůzka“ není odrážka
function Odstavec({ text, className }) {
  const radky = String(text).replace(/^\n+|\n+$/g, '').split('\n');
  if (!radky.some((r) => RE_ODRAZKA.test(r))) return <p className={`whitespace-pre-wrap break-words ${className || ''}`}>{radky.join('\n')}</p>;
  return (
    <div className={`break-words ${className || ''}`}>
      {radky.map((r, i) => (RE_ODRAZKA.test(r)
        ? <div key={i} className="whitespace-pre-wrap" style={{ paddingLeft: '1.75rem', textIndent: '-1rem' }} data-testid="chat-odrazka">{r.replace(/^\s+/, '')}</div>
        : <div key={i} className="whitespace-pre-wrap min-h-[0.5em]">{r}</div>))}
    </div>
  );
}
// Kancelář (14. 10. 2026): draft_presentation / draft_card → dokument v Dokumentech + karta se stažením souboru.
// Soubor (PPTX / PDF / Word) vzniká až po kliknutí V PROHLÍŽEČI z DTO dokumentu (líný import lib/kancelar/stahni —
// knihovny nesmí do hlavního balíku, lite-bundle.js). Neuložený dokument (plné Dokumenty) = karta bez tlačítek.
const SOUBOR_IKONA = { presentation: Presentation, greeting: Gift, invitation: Mail, poster: Megaphone, certificate: Award };
// AI obrázky prezentace / přání (3. 11. 2026): karta je hned po tahu nakreslí po jednom (zadané = stav „ceka“);
// po reloadu jen načte stav (hotové znovu nekreslí). Stažení počká, ať soubor obrázky má.
function useObrazkyKarty(ids) {
  const [obr, setObr] = useState({});
  const [kresli, setKresli] = useState(false);
  const zive = useRef(true);
  const spusteno = useRef(false);
  const klic = (ids || []).join(',');
  useEffect(() => { zive.current = true; return () => { zive.current = false; }; }, []);
  useEffect(() => {
    if (!klic || spusteno.current) return;
    spusteno.current = true;
    (async () => {
      const seznam = klic.split(','); const stavy = {};
      for (const id of seznam) { try { stavy[id] = (await nactiObrazek(id)).obrazek || { id, stav: 'smazano' }; } catch { stavy[id] = { id, stav: 'chyba' }; } }
      if (zive.current) setObr({ ...stavy });
      const cekaji = seznam.filter((id) => stavy[id].stav === 'ceka');
      if (!cekaji.length) return;
      if (zive.current) setKresli(true);
      for (const id of cekaji) {
        try { stavy[id] = (await obrazekVytvorit(id, false)).obrazek; } catch { try { stavy[id] = (await nactiObrazek(id)).obrazek || { id, stav: 'smazano' }; } catch { /* stav zůstane */ } }
        if (zive.current) setObr({ ...stavy });
      }
      // kreslí jiná karta / panel (409) → počkat, jak to dopadne (nejvýš ~2 min jako timeout kreslení)
      for (let i = 0; i < 40 && zive.current; i++) {
        const bezi = seznam.filter((id) => ['ceka', 'pise'].includes(stavy[id].stav));
        if (!bezi.length) break;
        await new Promise((r) => setTimeout(r, 3000));
        for (const id of bezi) { try { stavy[id] = (await nactiObrazek(id)).obrazek || { id, stav: 'smazano' }; } catch { /* zkusí příště */ } }
        if (zive.current) setObr({ ...stavy });
      }
      // co se ani po čekání nenakreslilo (odmítnuto limitem, kreslení jinde nedoběhlo) = nepovedené, ne věčné točení
      for (const id of seznam) if (['ceka', 'pise'].includes(stavy[id].stav)) stavy[id] = { ...stavy[id], stav: 'chyba' };
      if (zive.current) { setObr({ ...stavy }); setKresli(false); }
    })();
  }, [klic]);
  useEffect(() => { // a picture of this document was redrawn or deleted elsewhere → read that one again (F2-11)
    const f = (e) => {
      const id = e.detail && e.detail.id;
      if (!id || !klic.split(',').includes(id)) return;
      nactiObrazek(id).then((r) => { if (zive.current) setObr((p) => ({ ...p, [id]: r.obrazek || { id, stav: 'smazano' } })); }).catch(() => {});
    };
    window.addEventListener('kb-obrazek-zmenen', f);
    return () => window.removeEventListener('kb-obrazek-zmenen', f);
  }, [klic]);
  return { obr, kresli };
}

function KartaSoubor({ karta, onOtevriDokument }) {
  const { t, i18n } = useTranslation('asistent');
  const { otevriObrazek } = useAsistent();
  const [stav, setStav] = useState({ format: '', chyba: '' });
  const { obr, kresli } = useObrazkyKarty(karta.obrazky);
  // smazaný obrázek (úklid, záložka Obrázky, odebraný z dokumentu) na kartě nechybí jako chyba — prostě tam není
  const obrazky = (karta.obrazky || []).map((id) => obr[id] || { id, stav: 'ceka' }).filter((o) => o.stav !== 'smazano');
  const nepovedlo = !kresli && obrazky.some((o) => o.stav === 'chyba');
  const Ikona = SOUBOR_IKONA[karta.druh === 'card' ? karta.template : karta.druh] || FileText;
  const stahni = async (format) => {
    if (stav.format) return;
    setStav({ format, chyba: '' });
    try {
      const { stahniDokument } = await import('@/lib/kancelar/stahni');
      await stahniDokument(karta.doc_id, format, { lang: i18n.language === 'en' ? 'en' : 'cs' });
      setStav({ format: '', chyba: '' });
    } catch (e) {
      setStav({ format: '', chyba: e && e.status === 404 ? t('dok.notFound') : t('soubor.error') });
    }
  };
  return (
    <div className="mt-2 rounded-lg border border-border bg-background/80 text-xs" data-testid="chat-soubor" data-druh={karta.druh} data-template={karta.template || ''} data-doc-id={karta.doc_id || ''}>
      <div className="flex items-center gap-2 border-b border-border px-2.5 py-1.5">
        <Ikona className="w-3.5 h-3.5 text-primary shrink-0" />
        <span className="font-medium truncate flex-1">{karta.title}</span>
        {karta.druh === 'presentation' && karta.pocet > 0 && <span className="text-muted-foreground shrink-0">{t('soubor.slides', { count: karta.pocet })}</span>}
      </div>
      {obrazky.length > 0 && (
        <div className="px-2.5 pt-2 flex flex-wrap items-center gap-1.5" data-testid="chat-soubor-obrazky" data-stav={kresli ? 'pise' : 'hotovo'}>
          {obrazky.map((o) => (o.stav === 'hotovo' && o.url
            ? <button key={o.id} type="button" className="cursor-zoom-in" title={t('obr.zvetsit')} onClick={() => { const h = obrazky.filter((x) => x.stav === 'hotovo' && x.url); otevriObrazek({ polozky: h, index: h.indexOf(o) }); }}>
              <img src={pb.baseURL.replace(/\/$/, '') + o.url} alt={o.title || ''} width={o.width} height={o.height} className="h-16 w-auto rounded border border-border" data-testid="chat-soubor-obrazek" data-stav="hotovo" />
            </button>
            : <span key={o.id} className="inline-flex h-16 w-12 items-center justify-center rounded border border-border bg-secondary text-muted-foreground" data-testid="chat-soubor-obrazek" data-stav={o.stav}>
              {o.stav === 'chyba' ? <AlertTriangle className="w-3.5 h-3.5" /> : <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            </span>))}
          {kresli && <span className="text-muted-foreground">{t('soubor.drawing')}</span>}
        </div>
      )}
      <div className="px-2.5 py-2 flex flex-wrap items-center gap-1.5">
        {karta.doc_id ? (karta.formaty || []).map((f) => (
          <button key={f} type="button" disabled={!!stav.format || kresli} onClick={() => stahni(f)} className="inline-flex items-center gap-1 rounded-md border border-primary/60 px-2 py-1 font-medium text-primary hover:bg-primary/10 disabled:opacity-60" data-testid={`chat-soubor-${f}`}>
            {stav.format === f ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}{t(`soubor.${f}`)}
          </button>
        )) : <span className="text-muted-foreground" data-testid="chat-soubor-neulozeno">{t('soubor.notSaved')}</span>}
        {karta.doc_id && onOtevriDokument && (
          <button type="button" onClick={() => onOtevriDokument(karta.doc_id, { preview: !kresli })} className="inline-flex items-center gap-1 font-medium text-primary hover:underline ml-auto" data-testid="chat-soubor-otevrit">
            <PanelLeftOpen className="w-3.5 h-3.5" />{t('dok.openBeside')}
          </button>
        )}
      </div>
      {karta.doc_id && <p className="px-2.5 pb-2 text-2xs text-muted-foreground">{t(karta.druh === 'card' ? 'soubor.hintCard' : 'soubor.hintDeck')}</p>}
      {nepovedlo && <p className="px-2.5 pb-2 text-2xs text-muted-foreground" data-testid="chat-soubor-obrazek-chyba">{t('soubor.imgFailed')}</p>}
      {stav.chyba && <p className="px-2.5 pb-2 text-destructive" data-testid="chat-soubor-chyba">{stav.chyba}</p>}
    </div>
  );
}

function Text({ text }) {
  const casti = rozdelSekce(text);
  if (!casti.some((c) => c.nazev)) return <Odstavec text={text} />;
  return (
    <div className="space-y-1.5" data-testid="chat-text-sekce">
      {casti.map((c, i) => {
        if (!c.nazev) { const t = c.radky.join('\n').replace(/^\n+|\n+$/g, ''); return t ? <Odstavec key={i} text={t} /> : null; }
        const { ik, b } = sekceInfo(c.nazev);
        const telo = c.radky.join('\n').replace(/\n+$/g, '');
        return (
          <div key={i} className={`border-l-4 rounded-r-md pl-2.5 pr-2 py-1 ${b}`} data-testid="chat-sekce" data-nazev={c.nazev}>
            <div className="font-semibold leading-snug"><span className="mr-1.5" aria-hidden="true">{ik}</span>{c.nazev}</div>
            {telo && <Odstavec text={telo} className="mt-0.5" />}
          </div>
        );
      })}
    </div>
  );
}

// Zpráva uživatele s obrázkem: server do ní složí doprovodný text a pod značkou přepis.
// Značku (je pro model) uživateli neukazujeme — přepis dostane vlastní podložený blok.
// PDF: pod značkou je text stran — uživateli jen štítek přílohy a text sbalený (je dlouhý; on svůj soubor zná).
// Hlasovka (1. 10. 2026): pod značkou je přepis — uživatel vidí „🎤 Hlasovka 0:42“ a co z nahrávky vyšlo.
// Značky jsou v lib/prepisZpravy.js (sdílí je oprava přepisu).
const mmss = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;

// Oprava přepisu (tužka v bublině, Richard 1. 10. 2026): jen u POSLEDNÍ hlasovky / fotky a jen dokud z jejího tahu nic
// nevzniklo (rozhoduje server: chat.lze_opravit). Odeslání zahodí nepotvrzené návrhy a asistent odpoví znovu.
function TuzkaPrepisu({ onClick }) {
  const { t } = useTranslation('asistent');
  return (
    <button type="button" onClick={onClick} title={t('transcriptEdit')} aria-label={t('transcriptEdit')} className="ml-auto -my-1 -mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md opacity-80 hover:opacity-100 hover:bg-primary-foreground/15" data-testid="chat-prepis-upravit">
      <Pencil className="w-3.5 h-3.5" />
    </button>
  );
}
function OpravaPrepisu({ text, onOdeslat, onZrusit, zaneprazdnen }) {
  const { t } = useTranslation('asistent');
  const [hodnota, setHodnota] = useState(text);
  const pole = useRef(null);
  useEffect(() => { if (pole.current) { pole.current.focus(); pole.current.setSelectionRange(pole.current.value.length, pole.current.value.length); } }, []);
  const zmena = hodnota.trim() && hodnota.trim() !== String(text).trim();
  return (
    <div data-testid="chat-prepis-oprava">
      <textarea ref={pole} value={hodnota} onChange={(e) => setHodnota(e.target.value)} rows={Math.min(10, Math.max(3, Math.ceil(hodnota.length / 42)))} maxLength={8000}
        className="w-full rounded-md border border-border bg-background p-1.5 text-base leading-snug text-foreground sm:text-sm" data-testid="chat-prepis-pole" />
      <p className="mt-0.5 opacity-75">{t('transcriptEditHint')}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <button type="button" disabled={!zmena || zaneprazdnen} onClick={() => onOdeslat(hodnota.trim())} className="rounded-md border border-border bg-background px-2 py-1 font-medium text-foreground disabled:opacity-50" data-testid="chat-prepis-odeslat">{t('transcriptEditSend')}</button>
        <button type="button" onClick={onZrusit} className="px-1 py-1 underline opacity-80 hover:opacity-100" data-testid="chat-prepis-zrusit">{t('transcriptEditCancel')}</button>
      </div>
    </div>
  );
}
function ZpravaUzivatele({ zprava, lzeOpravit, onOprav, loading }) {
  const { t } = useTranslation('asistent');
  const [editStav, setEdit] = useState(false);
  const edit = editStav && !!lzeOpravit; // úprava jen tam, kde ji server dovolí (ne po přepnutí rozhovoru, ne po další zprávě)
  const odesliOpravu = (txt) => { setEdit(false); if (onOprav) onOprav(txt); };
  const obr = zprava.obrazek || {};
  const pdf = zprava.pdf || null;
  const zdroj = String(zprava.content || '');
  const mp = pdf ? zdroj.split(ZNACKA_PDF) : [zdroj];
  const textPdf = mp.length > 1 ? mp.slice(1).join('\n') : '';
  const mh = (mp.length > 1 ? mp[0] : zdroj).split(ZNACKA_HLASU);
  // a waiting voice memo shows the transcript as soon as the server has it (useAsistentChat, hlasPrepis)
  const prepisHlasu = mh.length > 1 ? mh.slice(1).join('\n') : (zprava.docasna && zprava.hlasPrepis) || '';
  const m = mh[0].split(ZNACKA_PREPISU);
  const doprovod = m.length > 1 ? m[0] : (mp.length > 1 || mh.length > 1 ? mh[0] : zprava.content);
  const prepis = m.length > 1 ? m.slice(1).join('\n') : '';
  const hlas = zprava.hlas || (prepisHlasu ? {} : null);
  return (
    <>
      {obr.nahled && <img src={`data:${obr.mime || 'image/webp'};base64,${obr.nahled}`} alt="" className="mb-1.5 max-h-40 rounded-md" data-testid="chat-zprava-obrazek" />}
      {obr.orez && <p className="text-2xs opacity-75 mb-1" data-testid="chat-zprava-obrazek-orez">{t('imageDropped')}</p>}
      {pdf && (
        <span className="mb-1.5 inline-flex items-center gap-1.5 rounded-md bg-primary-foreground/15 px-2 py-1 text-xs max-w-full" data-testid="chat-zprava-pdf">
          <FileText className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{pdf.name}</span>{pdf.pages ? <span className="opacity-75 shrink-0">· {t('pdf.pages', { count: pdf.pages })}</span> : null}
        </span>
      )}
      {doprovod && <p className="whitespace-pre-wrap break-words">{doprovod}</p>}
      {hlas && (
        <div className={`${doprovod ? 'mt-1.5 ' : ''}rounded-lg bg-primary-foreground/10 px-2 py-1.5 text-xs`} data-testid="chat-zprava-hlas">
          <p className="flex items-center gap-1 opacity-90 font-medium mb-0.5"><Mic className="w-3.5 h-3.5 shrink-0" />{hlas.s ? t('voiceNote', { cas: mmss(hlas.s) }) : t('voiceNoteNoTime')}{zprava.docasna && !zprava.hlasPrepis ? <span className="opacity-75 font-normal"> · {t('voiceReading')}</span> : null}{zprava.opraveno ? <span className="opacity-75 font-normal" data-testid="chat-prepis-upraveno"> · {t('transcriptEdited')}</span> : null}
            {lzeOpravit && !loading && prepisHlasu && !edit && <TuzkaPrepisu onClick={() => setEdit(true)} />}
          </p>
          {edit && prepisHlasu ? <OpravaPrepisu text={prepisHlasu} onOdeslat={odesliOpravu} onZrusit={() => setEdit(false)} zaneprazdnen={loading} /> : prepisHlasu && (prepisHlasu.length > 600 ? (
            <details data-testid="chat-zprava-hlas-dlouhy"><summary className="cursor-pointer opacity-75">{prepisHlasu.slice(0, 160)}… {t('voiceShowAll')}</summary><p className="whitespace-pre-wrap break-words mt-1 max-h-60 overflow-y-auto">{prepisHlasu}</p></details>
          ) : <p className="whitespace-pre-wrap break-words" data-testid="chat-zprava-hlas-prepis">{prepisHlasu}</p>)}
        </div>
      )}
      {textPdf && (
        <details className={`${doprovod ? 'mt-1.5 ' : ''}rounded-lg bg-primary-foreground/10 px-2 py-1.5 text-xs`} data-testid="chat-zprava-pdf-text">
          <summary className="cursor-pointer opacity-75">{pdf && pdf.orez ? t('pdf.textDropped') : t('pdf.textShow')}</summary>
          <p className="whitespace-pre-wrap break-words mt-1 max-h-60 overflow-y-auto">{textPdf}</p>
        </details>
      )}
      {prepis && (
        <div className={`${doprovod ? 'mt-1.5 ' : ''}rounded-lg bg-primary-foreground/10 px-2 py-1.5 text-xs`} data-testid="chat-zprava-prepis">
          <p className="flex items-center gap-1 mb-0.5"><span className="opacity-75">{t('imageTranscript')}{zprava.opraveno ? <span data-testid="chat-prepis-upraveno"> · {t('transcriptEdited')}</span> : null}</span>
            {lzeOpravit && !loading && !edit && <TuzkaPrepisu onClick={() => setEdit(true)} />}
          </p>
          {edit ? <OpravaPrepisu text={prepis} onOdeslat={odesliOpravu} onZrusit={() => setEdit(false)} zaneprazdnen={loading} /> : <p className="whitespace-pre-wrap break-words">{prepis}</p>}
        </div>
      )}
    </>
  );
}

// obrazkySelhaly: every picture of this turn failed (the panel knows the turn — the picture card and the model's sentence
// are two messages of it). The model writes its sentence before the picture is drawn ("Done, the picture is on the card"),
// so on a failure the sentence and the follow-ups would contradict the error on the card → hidden; "Try again" that
// succeeds brings them back (DeepSeek tester 16. 12. 2026).
// the card types drawn below ('nastroje' is the "Looked into" line above the text) — keep in sync with the render chain
const VIDITELNE_KARTY = new Set(['otazky', 'akce', 'navrhy', 'relax', 'koncept', 'soubor', 'stranka', 'obrazek', 'dokument', 'skin', 'nastaveni', 'theme', 'pamet', 'rizika', 'otevrit', 'napoveda', 'napad']);

export default function AsistentZprava({ zprava, posledni, odkazDole, loading, onSend, onPotvrd, onRevertSkin, onRevertNastaveni, onKlientSkin, onOdkaz, najdiPdf, ulozPdf, drivejsiOpravy, onOtevriDokument, lzeOpravit, onOprav, extraNavrh, obrazkySelhaly = false, onStavObrazku }) {
  const { t } = useTranslation('asistent');
  if (zprava.role === 'tool') return null;
  const jaUzivatel = zprava.role === 'user';
  const karty = zprava.karty || [];
  // all pictures of the turn failed and this message holds nothing but the hidden sentence and chips → no empty bubble
  if (obrazkySelhaly && !jaUzivatel && !odkazDole && !karty.some((k) => k.type !== 'navrhy' && k.type !== 'nastroje')) return null;
  const nahlednuto = karty.filter((k) => k.type === 'nastroje').flatMap((k) => k.jmena || []);
  // A step of the assistant with nothing to show — no text, no card this panel draws (a write the server refused,
  // e.g. a booking of a taken van: the step holds only the call) — is no bubble at all. It was an empty grey
  // bubble between "Looked into" and the questions (found 18. 12. 2026).
  if (!jaUzivatel && !odkazDole && !nahlednuto.length
    && !((zprava.content || '').trim() && !obrazkySelhaly)
    && !karty.some((k) => VIDITELNE_KARTY.has(k.type) && !(k.type === 'navrhy' && obrazkySelhaly))) return null;
  // „Provést vše": když čeká víc akcí naráz (termín + řešitel na pěti uzlech), jednotlivé
  // potvrzení zůstává, ale navrch je jedno tlačítko pro všechny (Richard 29. 9. 2026).
  // Karty vykonávané prohlížečem (oprava PDF) mají vlastní výběr — do dávky nejdou.
  const cekajici = karty.filter((k) => k.type === 'akce' && k.stav === 'ceka' && !k.klient);
  const prvniCekajici = karty.indexOf(cekajici[0]);
  // …and once more under the last waiting card, where reading ends (Richard 16. 11. 2026: with three rule
  // cards he looked for "confirm all" below them and did not notice the one on top)
  const posledniCekajici = karty.indexOf(cekajici[cekajici.length - 1]);
  const tlacitkoVse = (testId) => (
    <div className="mt-2 flex justify-end">
      <Button size="sm" disabled={loading} onClick={() => onPotvrd(cekajici.map((c) => c.id), true)} data-testid={testId} data-pocet={cekajici.length}>
        <CheckCheck className="w-3.5 h-3.5 mr-1" />{t('actionAll', { count: cekajici.length })}
      </Button>
    </div>
  );
  return (
    <div className={`flex ${jaUzivatel ? 'justify-end' : 'justify-start'}`} data-testid="chat-msg" data-role={zprava.role}>
      <div className={`max-w-[92%] rounded-2xl px-3 py-2 text-sm leading-relaxed ${jaUzivatel ? 'bg-primary text-primary-foreground rounded-br-md' : 'bg-secondary text-foreground rounded-bl-md'}`}>
        {nahlednuto.length > 0 && (
          <p className="text-2xs text-muted-foreground mb-1" data-testid="chat-nahlednuto">
            {t('toolsLooked', { names: [...new Set(nahlednuto)].map((n) => t(`toolNames.${n}`, { defaultValue: n })).join(', ') })}
          </p>
        )}
        {jaUzivatel ? <ZpravaUzivatele zprava={zprava} lzeOpravit={!!lzeOpravit && !zprava.docasna} onOprav={onOprav} loading={loading} /> : (zprava.content && !obrazkySelhaly && <Text text={zprava.content} />)}
        {zprava.docasna && loading && <Loader2 className="w-3 h-3 animate-spin inline-block ml-1 opacity-70" />}
        {karty.map((k, i) => {
          if (k.type === 'otazky') return <KartaOtazky key={i} karta={k} aktivni={posledni} onSend={onSend} loading={loading} />;
          if (k.type === 'akce') return (
            <Fragment key={i}>
              {i === prvniCekajici && cekajici.length > 1 && tlacitkoVse('chat-akce-vse')}
              <KartaAkce karta={k} onPotvrd={onPotvrd} onKlientSkin={onKlientSkin} loading={loading} onOdkaz={onOdkaz} najdiPdf={najdiPdf} ulozPdf={ulozPdf} drivejsiOpravy={drivejsiOpravy} onOtevriDokument={onOtevriDokument} onRevertNastaveni={onRevertNastaveni} />
              {i === posledniCekajici && cekajici.length > 1 && tlacitkoVse('chat-akce-vse-dole')}
            </Fragment>
          );
          if (k.type === 'navrhy') return obrazkySelhaly ? null : <KartaNavrhy key={i} karta={k} aktivni={posledni} onSend={onSend} loading={loading} extra={extraNavrh} />;
          if (k.type === 'relax') return <p key={i} className="mt-1.5 text-xs text-muted-foreground" data-testid="chat-relax-karta" data-minut={k.minutes}>{k.minutes ? t('relaxKarta', { count: k.minutes }) : t('relaxKartaVolny')}</p>;
          if (k.type === 'koncept') return <KartaKoncept key={i} karta={k} onOtevriDokument={onOtevriDokument} />;
          if (k.type === 'soubor') return <KartaSoubor key={i} karta={k} onOtevriDokument={onOtevriDokument} />;
          {/* stránka asistenta (create_page / update_page): karta nese jen id — HTML píše server po tahu, panel ji ukáže (14. 10. 2026) */}
          if (k.type === 'stranka') return (
            <button key={i} type="button" onClick={() => onOtevriDokument && onOtevriDokument(STRANKA + k.page_id)} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-primary/60 bg-background/60 px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-secondary" data-testid="chat-stranka-karta" data-id={k.page_id} data-akce={k.akce}>
              <PanelLeftOpen className="w-3.5 h-3.5" />{t(k.akce === 'prepis' ? 'str.cardRewrite' : 'str.card', { title: k.title })}
            </button>
          );
          if (k.type === 'obrazek') return <KartaObrazek key={i} karta={k} onStav={onStavObrazku} />;
          if (k.type === 'dokument') return (
            <button key={i} type="button" onClick={() => onOtevriDokument && onOtevriDokument(k.doc_id)} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-primary/60 bg-background/60 px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-secondary" data-testid="chat-dokument-karta">
              <PanelLeftOpen className="w-3.5 h-3.5" />{t('dok.updatedCard', { title: k.title })}
            </button>
          );
          if (k.type === 'skin') return <KartaSkin key={i} karta={k} onRevert={onRevertSkin} />;
          if (k.type === 'nastaveni') return <KartaNastaveni key={i} karta={k} onRevert={onRevertNastaveni} />;
          if (k.type === 'theme') return <p key={i} className="mt-1.5 text-xs text-muted-foreground">{t('themeChanged', { name: k.theme === 'dark' ? t('themeDark') : t('themeLight') })}</p>;
          if (k.type === 'pamet') return (
            <div key={i} className="mt-2 rounded-lg border border-border bg-background/60 p-2 text-xs" data-testid="chat-pamet-karta">
              <p className="text-muted-foreground mb-1">{t('memorySaved')}</p>
              <p className="whitespace-pre-wrap">{k.text}</p>
              {/* paměť bydlí od 1. 10. 2026 v Dokumentech (připnutá nahoře) */}
              {onOtevriDokument && (
                <button type="button" onClick={() => onOtevriDokument(PAMET)} className="mt-1.5 inline-flex items-center gap-1 font-medium text-primary hover:underline" data-testid="chat-pamet-otevrit">
                  <PanelLeftOpen className="w-3.5 h-3.5" />{t('dok.memoryOpen')}
                </button>
              )}
            </div>
          );
          if (k.type === 'rizika') return <KartaRizika key={i} karta={k} onOdkaz={onOdkaz} />;
          if (k.type === 'otevrit') return (
            <Link key={i} to={`/map/${k.map_id}`} onClick={onOdkaz} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-primary/60 bg-background/60 px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-secondary" data-testid="chat-otevrit-projekt">
              {k.map_title ? t('openProjectNamed', { title: k.map_title }) : t('actionOpen')} <ExternalLink className="w-3 h-3" />
            </Link>
          );
          {/* nápověda z dokumentace (nástroj help): odkazy na sekce návodu jdou do karty — text zprávy je prostý, URL by nebyla klikatelná */}
          if (k.type === 'napoveda') return (
            <div key={i} className="mt-2 flex flex-wrap items-center gap-1.5" data-testid="chat-napoveda-karta">
              <span className="text-2xs text-muted-foreground">{t('helpLinks')}</span>
              {(k.polozky || []).map((p, j) => (
                <a key={j} href={p.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-primary/60 bg-background/60 px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10" data-testid="chat-napoveda-odkaz">
                  <BookOpen className="w-3 h-3" />{p.h ? `${p.title} › ${p.h}` : p.title}
                </a>
              ))}
            </div>
          );
          if (k.type === 'napad') return <p key={i} className="mt-1.5 text-xs text-muted-foreground" data-testid="chat-napad-karta">{t('ideaSaved', { title: k.title })}</p>;
          return null;
        })}
        {odkazDole && (
          <div className="mt-2 pt-1.5 border-t border-border/50 flex justify-end text-xs" data-testid="chat-odkaz-dole">
            <Link to={`/map/${odkazDole.map_id}${odkazDole.node_id ? `?node=${encodeURIComponent(odkazDole.node_id)}` : ''}`} onClick={onOdkaz} className="inline-flex items-center gap-1 text-primary hover:underline">
              {odkazDole.node_id ? t('actionOpenNode') : t('actionOpen')} <ExternalLink className="w-3 h-3" />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
