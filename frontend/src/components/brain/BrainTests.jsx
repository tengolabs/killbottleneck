import { useTranslation } from 'react-i18next';
import { ArrowLeft, Eye, EyeOff, RotateCcw, UsersRound } from 'lucide-react';
import { TESTS, testMeta, BIG5_DIMS, WORK_ROLES, WORK_AXES, REASON_PARTS, EQ_PARTS, band3, band5 } from './brainApi';

const REASON_MAX = Object.values(REASON_PARTS).reduce((a, n) => a + n, 0);

// Tests tab of the brain zone (owner's plan 18 Nov 2026): one card per test and the result screen of one test.
// Loaded lazily by BrainLayer (only when the tab or a result is open). Results are private; the work style can be shown
// to the team (the owner's switch). No IQ number and no norms: points, bands in words and the change since last time.

const fmtDate = (iso, lng) => { try { return new Date(String(iso).replace(' ', 'T')).toLocaleDateString(lng, { day: 'numeric', month: 'numeric', year: 'numeric' }); } catch { return ''; } };

// one 0–100 meter: a single hue (the app's primary), the value as text — never colour alone
function Meter({ value, max = 100, label, right, testid, poles }) {
  const pct = Math.max(0, Math.min(100, Math.round((Number(value) / max) * 100)));
  return (
    <div className="flex flex-col gap-1" data-testid={testid} data-hodnota={value}>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums text-muted-foreground">{right}</span>
      </div>
      <div className="h-2 rounded-full bg-secondary" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Number(value)}>
        <div className="h-2 rounded-full bg-primary" style={{ width: `${Math.max(pct, 2)}%` }} />
      </div>
      {poles && <div className="flex justify-between text-xs text-muted-foreground"><span>{poles[0]}</span><span>{poles[1]}</span></div>}
    </div>
  );
}

// a two-sided axis (work style): a marker between the left and the right description
function Axis({ value, name, left, right, testid }) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="flex flex-col gap-1" data-testid={testid} data-hodnota={v}>
      <span className="text-sm font-medium">{name}</span>
      <div className="relative h-2 rounded-full bg-secondary" role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v}>
        <span className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-primary shadow" style={{ left: `${v}%` }} />
      </div>
      <div className="flex justify-between gap-2 text-xs text-muted-foreground"><span>{left}</span><span className="text-right">{right}</span></div>
    </div>
  );
}

function Delta({ now, before, t }) {
  if (before === undefined || before === null || !isFinite(Number(before))) return null;
  const d = Math.round(Number(now) - Number(before));
  return <span className="text-xs text-muted-foreground" data-testid="brain-test-zmena" data-zmena={d}>{d > 0 ? t('tests.deltaUp', { n: d }) : d < 0 ? t('tests.deltaDown', { n: -d }) : t('tests.deltaSame')}</span>;
}

// the line a card / a history row shows for one stored result
function shortLine(test, s, t) {
  if (!s) return '';
  if (test === 'big5') return BIG5_DIMS.map((d) => `${t(`tests.big5.${d}.name`).split(' (')[0]} ${s[d]}`).join(' · ');
  if (test === 'reason') return t('tests.total', { got: s.total, max: REASON_MAX });
  if (test === 'eq') return `${s.faces ?? 0} · ${s.situations ?? 0} · ${s.self ?? 0} %`;
  if (test === 'work') return (s.top || []).map((r) => t(`tests.work.role.${r}.name`)).join(' + ');
  return '';
}

export function TestsList({ history, onStart, onResult }) {
  const { t, i18n } = useTranslation('brain');
  const tests = (history && history.tests) || {};
  return (
    <div className="flex flex-col gap-3" data-testid="brain-testy">
      <p className="text-sm text-muted-foreground">{t('tests.intro')}</p>
      {history && history.demo && <p className="rounded-xl border px-3 py-2 text-sm" data-testid="brain-test-ukazka">{t('tests.demoNote')}</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {TESTS.map(({ id, Icon, minutes, questions, timed, ready }) => {
          const last = (tests[id] || [])[0];
          const off = ready === false;
          return (
            <div key={id} className={`flex flex-col gap-2 rounded-2xl border bg-card p-3 ${off ? 'opacity-60' : ''}`} data-testid={`brain-test-karta-${id}`} data-hotovo={last ? '1' : '0'}>
              <div className="flex items-start gap-2">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary"><Icon className="h-5 w-5" /></span>
                <span className="min-w-0">
                  <span className="block font-medium">{t(`tests.name.${id}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`tests.what.${id}`)}</span>
                  <span className="block text-xs text-muted-foreground">{t('tests.meta', { questions, minutes })}{timed ? ` · ${t('tests.timed')}` : ''}</span>
                </span>
              </div>
              {last && <p className="text-xs text-muted-foreground" data-testid={`brain-test-posledni-${id}`}>{t('tests.last', { date: fmtDate(last.finished, i18n.language) })} · {shortLine(id, last.scores, t)}</p>}
              <div className="mt-auto flex flex-wrap gap-2">
                {off
                  ? <span className="rounded-lg border px-3 py-1 text-xs text-muted-foreground" data-testid={`brain-test-pripravujeme-${id}`}>{t('tests.soon')}</span>
                  : <button type="button" onClick={() => onStart(id)} className="rounded-lg bg-primary px-3 py-1 text-sm font-medium text-primary-foreground hover:opacity-90" data-testid={`brain-test-zacit-${id}`}>{last ? t('tests.again') : t('tests.start')}</button>}
                {last && <button type="button" onClick={() => onResult(id)} className="rounded-lg border px-3 py-1 text-sm hover:bg-secondary" data-testid={`brain-test-vysledek-${id}`}>{t('tests.showResult')}</button>}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-center text-xs text-muted-foreground">{t('tests.notDiagnosis')}</p>
    </div>
  );
}

function Big5({ s, prev, t }) {
  return (
    <div className="flex flex-col gap-4">
      {BIG5_DIMS.map((d) => (
        <div key={d} className="flex flex-col gap-1">
          <Meter value={s[d]} label={t(`tests.big5.${d}.name`)} right={`${s[d]} / 100`} testid={`brain-big5-${d}`}
            poles={[t(`tests.big5.${d}.left`), t(`tests.big5.${d}.right`)]} />
          <p className="text-sm">{t(`tests.big5.${d}.${band3(s[d])}`)} <Delta now={s[d]} before={prev && prev[d]} t={t} /></p>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">{t('tests.ipip')}</p>
    </div>
  );
}

function Parts({ s, prev, parts, t, ns }) {
  return (
    <div className="flex flex-col gap-4">
      {Object.keys(parts).map((k) => (
        <div key={k} className="flex flex-col gap-1">
          <Meter value={s[k] || 0} max={parts[k]} label={t(`tests.${ns}.${k}`)} right={parts[k] === 100 ? `${s[k] || 0} %` : t('tests.outOf', { got: s[k] || 0, max: parts[k] })} testid={`brain-${ns}-${k}`} />
          <p className="text-sm">{t(`tests.band.${band5(s[k] || 0, parts[k])}`)} <Delta now={s[k] || 0} before={prev && prev[k]} t={t} /></p>
        </div>
      ))}
    </div>
  );
}

function Work({ s, sharing, onShare, team, demo, t }) {
  const top = s.top || [];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold">{t('tests.work.topRoles')}</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {top.map((r) => (
            <div key={r} className="rounded-xl border border-primary/50 bg-card p-3" data-testid={`brain-work-hlavni-${r}`}>
              <p className="font-semibold">{t(`tests.work.role.${r}.name`)}</p>
              <p className="text-sm text-muted-foreground">{t(`tests.work.role.${r}.desc`)}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <p className="text-sm font-semibold">{t('tests.work.allRoles')}</p>
        {WORK_ROLES.map((r) => <Meter key={r} value={(s.roles || {})[r] || 0} label={t(`tests.work.role.${r}.name`)} right={`${(s.roles || {})[r] || 0} / 100`} testid={`brain-work-role-${r}`} />)}
      </div>
      <div className="flex flex-col gap-3">
        <p className="text-sm font-semibold">{t('tests.work.style')}</p>
        {WORK_AXES.map((x) => <Axis key={x} value={(s.axes || {})[x]} name={t(`tests.work.axis.${x}.name`)} left={t(`tests.work.axis.${x}.left`)} right={t(`tests.work.axis.${x}.right`)} testid={`brain-work-osa-${x}`} />)}
      </div>
      {demo ? <p className="rounded-xl border px-3 py-2 text-sm" data-testid="brain-test-ukazka">{t('tests.demoNote')}</p> : (
      <div className="flex flex-col gap-2 rounded-2xl border bg-card p-3" data-testid="brain-work-sdileni" data-sdili={sharing ? '1' : '0'}>
        <div className="flex flex-wrap items-center gap-2">
          <UsersRound className="h-4 w-4" />
          <span className="mr-auto text-sm font-semibold">{sharing ? t('tests.work.sharing') : t('tests.work.team')}</span>
          <button type="button" onClick={() => onShare(!sharing)} className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-sm ${sharing ? 'border hover:bg-secondary' : 'bg-primary font-medium text-primary-foreground hover:opacity-90'}`} data-testid="brain-work-sdilet">
            {sharing ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}{sharing ? t('tests.work.stopShare') : t('tests.work.share')}
          </button>
        </div>
        <p className="text-xs text-muted-foreground">{t('tests.work.shareHint')}</p>
        {team && (
          <div className="flex flex-col gap-2" data-testid="brain-work-tym" data-pocet={team.people.length}>
            {team.people.length === 0
              ? <p className="text-sm text-muted-foreground">{t('tests.work.teamEmpty')}</p>
              : <>
                  <p className="text-xs text-muted-foreground">{t('tests.work.teamCount', { count: team.people.length })}</p>
                  <ul className="flex flex-col gap-1">
                    {team.people.map((p) => (
                      <li key={p.user} className="flex flex-wrap items-baseline gap-x-2 text-sm" data-testid="brain-work-tym-clovek">
                        <span className="font-medium">{p.name}{p.user === team.me ? ` (${t('tests.work.you')})` : ''}</span>
                        <span className="text-muted-foreground">{(p.top || []).map((r) => t(`tests.work.role.${r}.name`)).join(' + ')}</span>
                      </li>
                    ))}
                  </ul>
                  {team.missing && team.missing.length > 0 && <p className="text-xs text-muted-foreground" data-testid="brain-work-tym-chybi">{t('tests.work.teamMissing', { roles: team.missing.map((r) => t(`tests.work.role.${r}.name`)).join(', ') })}</p>}
                </>}
          </div>
        )}
      </div>
      )}
      <p className="text-xs text-muted-foreground">{t('tests.ownModel')}</p>
    </div>
  );
}

export function TestResult({ test, history, team, onShare, onRetake, onBack }) {
  const { t, i18n } = useTranslation('brain');
  const rows = (history && history.tests && history.tests[test]) || [];
  const cur = rows[0];
  const prev = rows[1] ? rows[1].scores : null;
  const meta = testMeta(test);
  if (!cur || !meta) return null;
  const s = cur.scores || {};
  return (
    <div className="flex flex-col gap-4" data-testid="brain-test-vysledek" data-test={test}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-sm hover:bg-secondary" data-testid="brain-test-zpet"><ArrowLeft className="h-4 w-4" />{t('tests.backToTests')}</button>
        <span className="flex-1" />
        <button type="button" onClick={() => onRetake(test)} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-sm hover:bg-secondary" data-testid="brain-test-znovu"><RotateCcw className="h-4 w-4" />{t('tests.retake')}</button>
      </div>
      <div>
        <p className="text-lg font-semibold">{t(`tests.name.${test}`)}</p>
        <p className="text-xs text-muted-foreground">{t('tests.taken', { date: fmtDate(cur.finished, i18n.language), minutes: Math.max(1, Math.round((cur.duration_ms || 0) / 60000)) })}</p>
      </div>
      {test === 'big5' && <Big5 s={s} prev={prev} t={t} />}
      {test === 'reason' && (
        <>
          <div className="rounded-2xl border bg-card p-3" data-testid="brain-reason-celkem" data-hodnota={s.total}>
            <p className="text-2xl font-bold tabular-nums">{t('tests.total', { got: s.total || 0, max: REASON_MAX })}</p>
            <p className="text-sm">{t(`tests.band.${band5(s.total || 0, REASON_MAX)}`)} <Delta now={s.total || 0} before={prev && prev.total} t={t} /></p>
          </div>
          <Parts s={s} prev={prev} parts={REASON_PARTS} t={t} ns="reason" />
          <p className="text-xs text-muted-foreground">{t('tests.indicative')}</p>
        </>
      )}
      {test === 'eq' && (
        <>
          <Parts s={s} prev={prev} parts={EQ_PARTS} t={t} ns="eq" />
          <p className="text-xs text-muted-foreground">{t('tests.indicative')}</p>
        </>
      )}
      {test === 'work' && <Work s={s} sharing={!!cur.shared} onShare={onShare} team={team} demo={!!(history && history.demo)} t={t} />}
      {rows.length > 1 && (
        <div className="flex flex-col gap-1" data-testid="brain-test-historie" data-pocet={rows.length - 1}>
          <p className="text-sm font-semibold">{t('tests.history')}</p>
          <ul className="flex flex-col gap-0.5 text-sm">
            {rows.slice(1).map((r) => <li key={r.id} className="flex flex-wrap gap-x-2"><span className="tabular-nums text-muted-foreground">{fmtDate(r.finished, i18n.language)}</span><span>{shortLine(test, r.scores, t)}</span></li>)}
          </ul>
        </div>
      )}
      {history && history.demo && test !== 'work' && <p className="rounded-xl border px-3 py-2 text-sm" data-testid="brain-test-ukazka">{t('tests.demoNote')}</p>}
      <p className="text-xs text-muted-foreground">{t('tests.notDiagnosis')} {t('tests.retakeHint')}</p>
    </div>
  );
}

export default function BrainTests({ history, team, result, onStart, onResult, onShare, onBack }) {
  return result
    ? <TestResult test={result} history={history} team={team} onShare={onShare} onRetake={onStart} onBack={onBack} />
    : <TestsList history={history} onStart={onStart} onResult={onResult} />;
}
