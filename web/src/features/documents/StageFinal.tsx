// Этапы 5–6: тәуелсіз тексеру, бекіту және өлшеу
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, OctagonX, Pause, Play, Undo2 } from 'lucide-react';
import { isIndependent, SEVERITIES, STAGE_KEYS, totalMinutes, type Counts, type Minutes } from '@shared/document';
import Button from '../../shared/ui/Button';
import { useToast } from '../../shared/contexts/ToastContext';
import { addEvent, changeStatus, errorKey, saveWork } from './api';
import { useDraft } from '../../shared/lib/draft';
import { useSaver, type StageProps, UnsavedNote } from './StagePrepare';

export function StageDecision({ doc, user }: StageProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const [counts, setCounts] = useState<Counts>({ C: 0, M: 0, m: 0 });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const independent = (user.role === 'reviewer' || user.role === 'director') && isIndependent(doc, user.uid);
  const isDirector = user.role === 'director';

  const act = async (action: 'recheck' | 'approve' | 'return' | 'stop') => {
    if (action === 'stop' && !window.confirm(t('decision.stopConfirm'))) return;
    setBusy(true);
    try {
      const res = await changeStatus({ docId: doc.id, action, counts: action === 'recheck' ? counts : undefined, note });
      const message =
        action === 'recheck'
          ? res.status === 'checking'
            ? t('decision.criticalBack')
            : t('decision.recheckDone')
          : action === 'approve'
            ? t('decision.approved')
            : action === 'stop'
              ? t('decision.stopped')
              : t('decision.returned');
      if (res.status === 'checking' && action === 'recheck') toast.warning(message);
      else toast.success(message);
      setNote('');
    } catch (err) {
      toast.error(t(errorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  const noteField = (
    <div className="form-group">
      <label className="form-label" htmlFor="note">
        {t('decision.note')}
      </label>
      <textarea id="note" className="form-input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
    </div>
  );

  return (
    <section className="stage">
      <h2>{t('decision.title')}</h2>
      <p className="stage-subtitle">{t('decision.rule')}</p>

      {doc.finalCounts && <p className="final-counts">{t('decision.finalCounts', { ...doc.finalCounts })}</p>}

      {(doc.status === 'draft' || doc.status === 'checking') && <div className="notice notice-info">{t('decision.notYet')}</div>}

      {doc.status === 'recheck' && (
        <div className="decision-box">
          <h3>{t('decision.recheckTitle')}</h3>
          <p>{t('decision.recheckText')}</p>
          {independent ? (
            <>
              <span className="form-label">{t('decision.remaining')}</span>
              <div className="counts-row">
                {SEVERITIES.map((s) => (
                  <label key={s} className="count-field">
                    <span className={`sev sev-${s}`}>{s}</span>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      className="form-input"
                      value={counts[s]}
                      onChange={(e) => setCounts({ ...counts, [s]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                      aria-label={t(`severity.${s}`)}
                    />
                  </label>
                ))}
              </div>
              <div className="stage-actions">
                {isDirector && (
                  <Button variant="ghost" icon={<Undo2 size={16} />} onClick={() => void act('return')} disabled={busy}>
                    {t('decision.return')}
                  </Button>
                )}
                <Button onClick={() => void act('recheck')} isLoading={busy}>
                  {t('decision.recheckSubmit')}
                </Button>
              </div>
            </>
          ) : (
            <div className="notice notice-info">{t('decision.recheckWho')}</div>
          )}
        </div>
      )}

      {doc.status === 'ready' &&
        (isDirector ? (
          <div className="decision-box">
            {noteField}
            <div className="stage-actions">
              <Button variant="danger" icon={<OctagonX size={16} />} onClick={() => void act('stop')} disabled={busy}>
                {t('decision.stop')}
              </Button>
              <Button variant="outline" icon={<Undo2 size={16} />} onClick={() => void act('return')} disabled={busy}>
                {t('decision.return')}
              </Button>
              <Button variant="success" icon={<CheckCircle2 size={16} />} onClick={() => void act('approve')} isLoading={busy}>
                {t('decision.approve')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="notice notice-info">{t('decision.waitDirector')}</div>
        ))}

      {doc.status === 'approved' && (
        <div className="notice notice-success">
          <CheckCircle2 size={20} />
          <div>
            <strong>{t('status.approved')}</strong>
            <p>{t('decision.approved')}</p>
            {doc.decisionNote && <p className="muted">{doc.decisionNote}</p>}
          </div>
        </div>
      )}
      {doc.status === 'stopped' && (
        <div className="notice notice-danger">
          <OctagonX size={20} />
          <div>
            <strong>{t('status.stopped')}</strong>
            {doc.decisionNote && <p>{doc.decisionNote}</p>}
          </div>
        </div>
      )}

      {/* Директор может остановить документ на любом этапе */}
      {isDirector && ['draft', 'checking', 'recheck'].includes(doc.status) && (
        <div className="stage-actions">
          <Button variant="ghost" icon={<OctagonX size={16} />} onClick={() => void act('stop')} disabled={busy}>
            {t('decision.stop')}
          </Button>
        </div>
      )}
    </section>
  );
}

// ——— 6. Өлшеу ———

const toInput = (m: Minutes) => m.map((v) => (v === null ? '' : String(v)));

function useStopwatch() {
  const [started, setStarted] = useState<{ stage: number; at: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!started) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [started]);
  const elapsed = started ? Math.max(0, now - started.at) : 0;
  return { started, elapsed, start: (stage: number) => (setStarted({ stage, at: Date.now() }), setNow(Date.now())), stop: () => setStarted(null) };
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function StageTime({ doc, user }: StageProps) {
  const { t } = useTranslation();
  const saver = useSaver();
  const editable = doc.status !== 'stopped';
  const draft = useDraft<string[]>(editable ? `${user.uid}:${doc.id}:minutes` : null, toInput(doc.minutes));
  const [values, setValues] = [draft.value, draft.set];
  const watch = useStopwatch();

  const parsed = values.map((v) => (v.trim() === '' ? null : Math.max(0, Math.round(Number(v)) || 0))) as Minutes;
  const dirty = JSON.stringify(parsed) !== JSON.stringify(doc.minutes);
  const total = totalMinutes(parsed);

  const save = () =>
    saver.run(async () => {
      await saveWork(doc.id, { minutes: parsed });
      await addEvent(doc.id, user, 'minutes', { total });
    }, t('common.saved'));

  const stopWatch = () => {
    if (!watch.started) return;
    // Округляем вверх до целой минуты и прибавляем к тому, что уже записано
    const add = Math.max(1, Math.ceil(watch.elapsed / 60000));
    const i = watch.started.stage;
    setValues(values.map((v, n) => (n === i ? String((Number(v) || 0) + add) : v)));
    watch.stop();
  };

  return (
    <section className="stage">
      <h2>{t('time.title')}</h2>
      <p className="stage-subtitle">{t('time.subtitle')}</p>
      <div className="time-grid">
        {STAGE_KEYS.map((key, i) => (
          <div key={key} className="time-row">
            <label className="form-label" htmlFor={`m-${key}`}>
              {t(`time.${key}`)}
            </label>
            <div className="time-input">
              <input
                id={`m-${key}`}
                type="number"
                min={0}
                max={600}
                inputMode="numeric"
                className="form-input"
                placeholder={t('common.notMeasured')}
                value={values[i]}
                disabled={!editable}
                onChange={(e) => setValues(values.map((v, n) => (n === i ? e.target.value : v)))}
              />
              <span className="muted">{t('common.min')}</span>
              {editable &&
                (watch.started?.stage === i ? (
                  <Button size="sm" variant="secondary" icon={<Pause size={14} />} onClick={stopWatch}>
                    {t('time.stop', { min: Math.max(1, Math.ceil(watch.elapsed / 60000)) })} · {clock(watch.elapsed)}
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" icon={<Play size={14} />} disabled={!!watch.started} onClick={() => watch.start(i)}>
                    {t('time.start')}
                  </Button>
                ))}
            </div>
          </div>
        ))}
        <div className="time-row time-total">
          <strong>{t('time.total')}</strong>
          <strong>{total === null ? t('common.notMeasured') : `${total} ${t('common.min')}`}</strong>
        </div>
      </div>
      {editable && (
        <div className="stage-actions">
          <UnsavedNote dirty={dirty} restored={draft.restored} />
          <Button onClick={() => void save()} disabled={!dirty} isLoading={saver.busy}>
            {t('common.save')}
          </Button>
        </div>
      )}
    </section>
  );
}
