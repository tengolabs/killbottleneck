// Dictation in the Everyday field (Dec 2026, the approved mock-up's microphone: "you dictate and it is written into
// the field"): record → the server writes it down (/api/kb/dictate, the transcriber of the assistant's voice
// messages) → the text lands in the field, where the person reads it and sends it as a task, a message or a
// question. Nothing is sent by itself. The bar takes the field's place while it records and transcribes; a failed
// transcript keeps the recording (try again / discard), as a voice message to the assistant does.
// Loaded after Everyday's first screen (BaseComposer) — the recorder is not part of it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Loader2, Mic, RotateCcw, Trash2, X } from 'lucide-react';
import useNahravani, { naBase64 } from '@/components/asistent/useNahravani';
import { kbSend } from '@/api/kbSend';
import { serverReason } from '@/lib/serverReason';

export const DICTATE_MAX_S = 60; // a task, a message or a question — a longer voice message goes to the assistant
const MIN_S = 1; // below a second the transcriber makes text up from silence (as for voice messages)
const mmss = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;

export default function BaseDictate({ onText, onClose, maxS = DICTATE_MAX_S, maxMb = 3 }) {
  const { t } = useTranslation('base');
  // rec = the recorder decides (asking for the microphone / recording / its error); work = transcribing;
  // failed = no text, the recording kept; empty = no speech heard; short = under a second
  const [phase, setPhase] = useState('rec');
  const [kept, setKept] = useState(null); // { blob, s, error }
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const transcribe = useCallback(async (blob, s) => {
    if (s < MIN_S) { setPhase('short'); return; }
    setPhase('work');
    try {
      const audio = await naBase64(blob);
      const r = await kbSend('/api/kb/dictate', { body: { audio_base64: audio }, timeoutMs: 180000 });
      const text = String((r && r.text) || '').trim();
      if (!alive.current) return;
      if (!text) { setKept({ blob: null, s, error: t('dict.empty') }); setPhase('empty'); return; }
      onText(text);
    } catch (e) {
      if (!alive.current) return;
      const said = serverReason(e); // the server's own sentence, never PocketBase's raw one (tests/failure-reason.js)
      if (e && e.status === 422) { setKept({ blob: null, s, error: said || t('dict.empty') }); setPhase('empty'); return; }
      setKept({ blob, s, error: e && e.isTimeout ? t('dict.timeout') : said }); setPhase('failed');
    }
  }, [onText, t]);

  const rec = useNahravani({ maxS, maxBajtu: Math.round(maxMb * 1024 * 1024 * 0.95), onNahrano: transcribe });
  const { zacni } = rec;
  const again = useCallback(() => { setKept(null); setPhase('rec'); zacni(); }, [zacni]);
  // the tap on the microphone opened this bar: start at once
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; zacni(); } }, [zacni]);
  const cancel = () => { rec.zrus(); onClose(); };

  const close = (
    <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon h-9 w-9 shrink-0" onClick={onClose} aria-label={t('dict.close')} title={t('dict.close')} data-testid="zb-dict-close">
      <X className="w-4 h-4" />
    </button>
  );
  let body;
  if (phase === 'work') {
    body = (
      <div className="zb-dict" data-state="work" data-testid="zb-dict-bar" role="status">
        <Loader2 className="w-4 h-4 animate-spin text-primary shrink-0" /><span className="zb-dict-msg">{t('dict.working')}</span>
      </div>
    );
  } else if (phase === 'failed') {
    body = (
      <div className="zb-dict" data-state="failed" data-testid="zb-dict-bar" role="alert">
        <span className="zb-dict-msg">{kept && kept.error ? t('dict.failedWhy', { why: kept.error }) : t('dict.failed')}</span>
        <button type="button" className="kb-btn kb-btn-outline kb-btn-sm shrink-0" onClick={() => transcribe(kept.blob, kept.s)} data-testid="zb-dict-retry">
          <RotateCcw className="w-4 h-4" />{t('dict.retry')}
        </button>
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon h-9 w-9 shrink-0" onClick={onClose} aria-label={t('dict.discard')} title={t('dict.discard')} data-testid="zb-dict-discard">
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    );
  } else if (phase === 'empty' || phase === 'short' || rec.stav === 'chyba') {
    const why = phase === 'empty' ? (kept && kept.error) || t('dict.empty') : phase === 'short' ? t('dict.short') : t(`dict.err.${rec.chyba || 'nepodporovano'}`);
    body = (
      <div className="zb-dict" data-state="error" data-testid="zb-dict-bar" role="alert">
        <span className="zb-dict-msg">{why}</span>
        {rec.stav !== 'chyba' && (
          <button type="button" className="kb-btn kb-btn-outline kb-btn-sm shrink-0" onClick={again} data-testid="zb-dict-again">
            <Mic className="w-4 h-4" />{t('dict.again')}
          </button>
        )}
        {close}
      </div>
    );
  } else {
    const recording = rec.stav === 'nahrava';
    body = (
      <div className="zb-dict" data-state="rec" data-testid="zb-dict-bar">
        <span className={`zb-dict-dot${recording ? ' animate-pulse' : ' opacity-40'}`} aria-hidden="true" />
        <span className="tabular-nums whitespace-nowrap" data-testid="zb-dict-time">{mmss(rec.sekundy)} <span className="text-muted-foreground">/ {mmss(maxS)}</span></span>
        <span className="zb-dict-msg">{recording ? t('dict.recording') : t('dict.allow')}</span>
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon h-9 w-9 shrink-0" onClick={cancel} aria-label={t('dict.cancel')} title={t('dict.cancel')} data-testid="zb-dict-cancel">
          <X className="w-4 h-4" />
        </button>
        <button type="button" className="kb-btn kb-btn-primary kb-btn-sm shrink-0" disabled={!recording} onClick={rec.zastav} data-testid="zb-dict-done">
          <Check className="w-4 h-4" />{t('dict.done')}
        </button>
      </div>
    );
  }
  return body;
}
