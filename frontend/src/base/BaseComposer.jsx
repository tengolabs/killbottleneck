// The one field at the bottom (the approved mock-up): Task (the default — added at once, without the assistant and
// free), Message (a comment at the project's goal — everybody in the project sees it in the Activity) and Assistant
// (a conversation that sees this project; whatever it would change it shows for approval first). Without AI the
// field keeps adding tasks and messages — the assistant's mode is greyed with the reason.
// The microphone (the mock-up's 🎤, shown where the server can transcribe): dictate, the text is written into the
// field (BaseDictate.jsx), the person reads it and sends it in the mode chosen.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, MessageSquare, Mic, Sparkles, Plus, Send, ChevronDown, X } from 'lucide-react';
import { isEmoji } from './util';

const loadDictate = () => import('./BaseDictate');
const BaseDictate = lazy(loadDictate);

export default function BaseComposer({ view, canTask, ownOnly, members, me, nameOf, assistant, dayProject, onPickDayProject,
  target, onClearTarget, onTask, onMessage, onAsk, focusKey, dictate = false }) {
  const { t } = useTranslation('base');
  const inProject = view === 'proj';
  const aiOk = assistant.shown && assistant.works;
  const [mode, setMode] = useState(canTask ? 'task' : 'msg');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [dictating, setDictating] = useState(false);
  const input = useRef(null);
  // the recorder is fetched after the first screen, so the first tap on the microphone records at once
  useEffect(() => { if (dictate) loadDictate().catch(() => { /* fetched again on the tap */ }); }, [dictate]);
  // back from the bar the field is mounted again: the caret goes to its end once it is there (Enter sends at once)
  const refocus = useRef(false);
  useEffect(() => {
    if (dictating || !refocus.current) return;
    refocus.current = false;
    const el = input.current;
    if (!el) return;
    el.focus();
    try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* the caret stays where it is */ }
  }, [dictating]);
  const backToField = () => { refocus.current = true; setDictating(false); };
  // the transcript goes after what is already written — read it, fix it, send it
  const dictated = (said) => { setText((cur) => (cur.trim() ? `${cur.trim()} ${said}` : said)); backToField(); };

  // a project I only read: the field starts on Message; a lost assistant falls back. A collaborator (ownOnly) adds
  // tasks for herself only, without a due date — the hint says so instead of "yours until you assign it"
  useEffect(() => { setMode((m) => (m === 'task' && !canTask ? (inProject ? 'msg' : 'ai') : m === 'ai' && !aiOk ? (canTask ? 'task' : 'msg') : m)); }, [canTask, aiOk, inProject]);
  // (a new project or view = a fresh field: the parent gives the composer a key per view and project)
  useEffect(() => { if (target && input.current) { setMode('task'); input.current.focus(); } }, [target]);
  useEffect(() => { if (focusKey && input.current) input.current.focus(); }, [focusKey]);

  const modes = [
    { k: 'task', Icon: Check, label: t('comp.task'), ok: canTask, why: t('comp.taskDenied') },
    ...(inProject ? [{ k: 'msg', Icon: MessageSquare, label: t('comp.msg'), ok: true, why: '' }] : []),
    ...(assistant.shown ? [{ k: 'ai', Icon: Sparkles, label: t('comp.ai'), ok: aiOk, why: assistant.why }] : []),
  ];
  const others = (members || []).filter((m) => m && m !== me);
  const placeholder = mode === 'task' ? (inProject ? t('comp.phTaskProj') : t('comp.phTaskDay'))
    : mode === 'msg' ? t('comp.phMsg') : inProject ? t('comp.phAiProj') : t('comp.phAi');
  let hint;
  if (mode === 'task') {
    hint = inProject ? t(ownOnly ? 'comp.hintTaskWork' : 'comp.hintTaskProj')
      : dayProject ? t('comp.hintTaskDay', { project: dayProject.title }) : t('comp.hintTaskIdea');
  } else if (mode === 'msg') {
    hint = others.length ? t('comp.hintMsg', { names: others.map(nameOf).join(', ') }) : t('comp.hintMsgAlone');
  } else {
    hint = inProject ? t('comp.hintAi') : t('comp.hintAiDay');
  }
  const looksLikeQuestion = mode === 'task' && aiOk && /\?\s*$/.test(text);

  const submit = async (as) => {
    const value = text.trim();
    if (!value) { if (input.current) input.current.focus(); return; }
    const how = as || mode;
    if (busy) return;
    setBusy(true);
    try {
      let ok = true;
      if (how === 'ai') ok = (await onAsk(value)) !== false;
      else if (how === 'msg') ok = (await onMessage(value)) !== false;
      else ok = (await onTask(value)) !== false;
      if (ok) setText('');
    } finally {
      setBusy(false);
      if (input.current && how !== 'ai') input.current.focus();
    }
  };

  const dayChip = !inProject && mode === 'task' && (
    <button type="button" className="zb-chip zb-chip-proj zb-target" onClick={(e) => onPickDayProject(e.currentTarget)} data-testid="zb-day-project">
      <span>{dayProject ? t('comp.dayProject', { project: `${isEmoji(dayProject.icon) ? `${dayProject.icon} ` : ''}${dayProject.title}` }) : t('comp.dayIdeas')}</span><ChevronDown />
    </button>
  );
  const targetChip = inProject && mode === 'task' && target && (
    <span className="zb-chip zb-chip-proj zb-target" data-testid="zb-target">
      <span>{t('comp.into', { title: target.title })}</span>
      <button type="button" className="kb-tap-area -mr-1" aria-label={t('comp.intoClear')} title={t('comp.intoClear')} onClick={onClearTarget}><X /></button>
    </span>
  );

  return (
    <div className="zb-composer" data-testid="zb-composer">
      <div className="zb-composer-in kb-card">
        <div className="zb-modes" role="group" aria-label={t('comp.modes')}>
          {modes.map(({ k, Icon, label, ok, why }) => (
            <button key={k} type="button" className="zb-mode" aria-pressed={mode === k} aria-disabled={ok ? undefined : 'true'} title={ok ? undefined : why}
              onClick={() => { if (!ok) { assistant.say(why); return; } setMode(k); if (input.current) input.current.focus(); }} data-testid={`zb-mode-${k}`}>
              <Icon className="w-3.5 h-3.5" />{label}
            </button>
          ))}
          {dayChip}{targetChip}
        </div>
        <div className="zb-c-row">
          {dictating ? (
            <Suspense fallback={<div className="zb-dict" data-state="rec" data-testid="zb-dict-bar"><span className="zb-dict-msg">{t('dict.allow')}</span></div>}>
              <BaseDictate onText={dictated} onClose={backToField} />
            </Suspense>
          ) : (
            <>
              <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder}
                autoComplete="off" enterKeyHint="send" maxLength={500} data-testid="zb-input"
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
              {dictate && (
                <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon h-10 w-10 shrink-0" title={t('dict.micHint')} aria-label={t('dict.mic')}
                  onClick={() => setDictating(true)} data-testid="zb-dict">
                  <Mic className="w-4 h-4" />
                </button>
              )}
              <button type="button" className="kb-btn kb-btn-primary kb-btn-icon h-10 w-10 shrink-0" title={mode === 'task' ? t('comp.add') : t('comp.send')} aria-label={mode === 'task' ? t('comp.add') : t('comp.send')}
                onClick={() => submit()} disabled={busy} data-testid="zb-send">
                {mode === 'task' ? <Plus className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              </button>
            </>
          )}
        </div>
        <div className="zb-hint" data-testid="zb-hint">
          {looksLikeQuestion ? (
            <button type="button" className="zb-chip zb-chip-plan" onClick={() => { setMode('ai'); submit('ai'); }} data-testid="zb-as-question">
              <Sparkles /><span>{t('comp.question')}</span>
            </button>
          ) : hint}
        </div>
      </div>
    </div>
  );
}
