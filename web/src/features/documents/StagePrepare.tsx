// Этапы 0–2: шектеу, бриф, жоба мәтіні
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Ban, FileWarning, ShieldAlert, Sparkles } from 'lucide-react';
import { briefIsFilled, DOC_TYPES, filterIsCurrent, reviseText, type Brief, type DocType, type Mode, type Risk } from '@shared/document';
import { findPii, type PiiFinding } from '@shared/pii';
import Button from '../../shared/ui/Button';
import Modal from '../../shared/ui/Modal';
import { useToast } from '../../shared/contexts/ToastContext';
import { hasUnsaved, useDraft } from '../../shared/lib/draft';
import type { User } from '../auth/AuthContext';
import { addEvent, changeStatus, errorDetails, errorKey, generateDraft, saveText, saveWork, type Doc } from './api';
import { Q_CODES } from './labels';

export interface StageProps {
  doc: Doc;
  user: User;
  editable: boolean;
}

export function useSaver() {
  const { t } = useTranslation();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    try {
      await action();
      if (success) toast.success(success);
      return true;
    } catch (err) {
      const key = errorKey(err);
      toast.error(t(key === 'errors.generic' ? 'errors.saveFailed' : key));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

// Подпись у кнопки «Сақтау»: есть несохранённые правки / правки восстановлены после перезагрузки
// action — подпись той кнопки, что стоит рядом, чтобы подсказка не отсылала к несуществующей «Сақтау»
export function UnsavedNote({ dirty, restored, action }: { dirty: boolean; restored?: boolean; action?: string }) {
  const { t } = useTranslation();
  if (!dirty) return null;
  return <span className={restored ? 'text-warning text-sm' : 'muted'}>{restored ? t('common.restored', { action: action ?? t('common.save') }) : t('common.unsaved')}</span>;
}

// ——— 0. Шектеу ———

const RISKS: Risk[] = ['green', 'yellow', 'red'];

export function StageLimit({ doc, user, editable }: StageProps) {
  const { t } = useTranslation();
  const saver = useSaver();
  const form = useDraft(editable ? `${user.uid}:${doc.id}:limit` : null, {
    title: doc.title,
    type: doc.type as DocType,
    mode: doc.mode as Mode,
    risk: doc.risk as Risk,
    qCode: doc.qCode ?? '',
    confirmed: doc.dataConfirmed,
  });
  const { title, type, mode, risk, qCode, confirmed } = form.value;
  type LimitForm = typeof form.value;
  const field =
    <K extends keyof LimitForm>(k: K) =>
    (v: LimitForm[K]) =>
      form.set((f) => ({ ...f, [k]: v }));
  const [setTitle, setType, setMode, setRisk, setQCode, setConfirmed] = [field('title'), field('type'), field('mode'), field('risk'), field('qCode'), field('confirmed')];
  const dirty = form.dirty;

  const save = () =>
    saver.run(async () => {
      await saveWork(doc.id, { title: title.trim() || doc.title, type, mode, risk, qCode: qCode || null, dataConfirmed: risk !== 'red' && confirmed });
      await addEvent(doc.id, user, 'limitSet', { type, mode, risk, dataConfirmed: risk !== 'red' && confirmed });
    }, t('common.saved'));

  const stop = () =>
    saver.run(async () => {
      if (!window.confirm(t('decision.stopConfirm'))) return;
      await changeStatus({ docId: doc.id, action: 'stop', note: t('limit.redTitle') });
    });

  return (
    <section className="stage">
      <h2>{t('limit.title')}</h2>
      <fieldset className="form" disabled={!editable}>
        <div className="form-group">
          <label className="form-label" htmlFor="title">
            {t('limit.title_')}
          </label>
          <input id="title" className="form-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="type">
              {t('limit.type')}
            </label>
            <select id="type" className="form-input" value={type} onChange={(e) => setType(e.target.value as DocType)}>
              {DOC_TYPES.map((k) => (
                <option key={k} value={k}>
                  {t(`docType.${k}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="mode">
              {t('limit.mode')}
            </label>
            <select id="mode" className="form-input" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
              <option value="protocol">{t('mode.protocol')}</option>
              <option value="traditional">{t('mode.traditional')}</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="q">
              {t('limit.qCode')}
            </label>
            <select id="q" className="form-input" value={qCode} onChange={(e) => setQCode(e.target.value)}>
              <option value="">{t('limit.qNone')}</option>
              {Q_CODES.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-group">
          <span className="form-label">{t('limit.risk')}</span>
          <div className="risk-grid" role="radiogroup" aria-label={t('limit.risk')}>
            {RISKS.map((r) => (
              <label key={r} className={`risk-card risk-card-${r} ${risk === r ? 'risk-card-active' : ''}`}>
                <input type="radio" name="risk" value={r} checked={risk === r} onChange={() => setRisk(r)} />
                <strong>{t(`risk.${r}`)}</strong>
                <span>{t(`risk.${r}Example`)}</span>
                <em>{t(`risk.${r}Rule`)}</em>
              </label>
            ))}
          </div>
        </div>

        {risk === 'red' ? (
          <div className="notice notice-danger">
            <Ban size={20} />
            <div>
              <strong>{t('limit.redTitle')}</strong>
              <p>{t('limit.redText')}</p>
            </div>
          </div>
        ) : (
          <label className="check-row">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>{t('limit.confirm')}</span>
          </label>
        )}
      </fieldset>

      {editable && (
        <div className="stage-actions">
          <UnsavedNote dirty={dirty} restored={form.restored} />
          {risk === 'red' && doc.risk === 'red' && user.role === 'director' && (
            <Button variant="danger" onClick={() => void stop()} isLoading={saver.busy}>
              {t('decision.stop')}
            </Button>
          )}
          <Button onClick={() => void save()} disabled={!dirty} isLoading={saver.busy}>
            {t('common.save')}
          </Button>
        </div>
      )}
    </section>
  );
}

// ——— 1. Бриф ———

export function PiiList({ findings }: { findings: Pick<PiiFinding, 'kind' | 'match'>[] }) {
  const { t } = useTranslation();
  return (
    <ul className="pii-list">
      {findings.map((f, i) => (
        <li key={i}>
          <strong>{t(`pii.${f.kind}`)}:</strong> «{f.match}»
        </li>
      ))}
    </ul>
  );
}

const BRIEF_FIELDS: (keyof Brief)[] = ['purpose', 'audience', 'facts', 'structure', 'deadline'];

export function StageBrief({ doc, user, editable }: StageProps) {
  const { t } = useTranslation();
  const saver = useSaver();
  const draft = useDraft<Brief>(editable ? `${user.uid}:${doc.id}:brief` : null, doc.brief);
  const [brief, setBrief] = [draft.value, draft.set];
  const dirty = draft.dirty;
  const findings = findPii([doc.title, ...Object.values(brief)].join('\n'));
  const blocking = findings.filter((f) => f.level === 'block');
  const warnings = findings.filter((f) => f.level === 'warn');

  const save = () =>
    saver.run(async () => {
      await saveWork(doc.id, { brief });
      await addEvent(doc.id, user, 'briefSaved');
    }, t('common.saved'));

  return (
    <section className="stage">
      <h2>{t('brief.title')}</h2>
      <p className="stage-subtitle">{t('brief.subtitle')}</p>
      <fieldset className="form" disabled={!editable}>
        {BRIEF_FIELDS.map((k) => (
          <div className="form-group" key={k}>
            <label className="form-label" htmlFor={`brief-${k}`}>
              {t(`brief.${k}`)}
            </label>
            {k === 'facts' || k === 'purpose' || k === 'structure' ? (
              <textarea
                id={`brief-${k}`}
                className="form-input"
                rows={k === 'facts' ? 6 : 2}
                value={brief[k]}
                placeholder={k === 'facts' ? t('brief.factsHint') : undefined}
                onChange={(e) => setBrief({ ...brief, [k]: e.target.value })}
              />
            ) : (
              <input id={`brief-${k}`} className="form-input" value={brief[k]} onChange={(e) => setBrief({ ...brief, [k]: e.target.value })} />
            )}
          </div>
        ))}
      </fieldset>

      {blocking.length > 0 && (
        <div className="notice notice-danger" role="alert">
          <ShieldAlert size={20} />
          <div>
            <strong>{t('pii.blockTitle')}</strong>
            <p>{t('pii.blockText')}</p>
            <PiiList findings={blocking} />
          </div>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="notice notice-warning">
          <FileWarning size={20} />
          <div>
            <strong>{t('pii.warnTitle')}</strong>
            <PiiList findings={warnings} />
          </div>
        </div>
      )}

      {editable && (
        <div className="stage-actions">
          {!briefIsFilled(brief) && <span className="muted">{t('brief.required')}</span>}
          <UnsavedNote dirty={dirty} restored={draft.restored} />
          <Button onClick={() => void save()} disabled={!dirty} isLoading={saver.busy}>
            {t('common.save')}
          </Button>
        </div>
      )}
    </section>
  );
}

// ——— 2. Жоба мәтіні ———

// Редактор текста: сохранение сбрасывает F1–F6 (reviseText)
export function TextEditor({ doc, user, editable }: StageProps) {
  const { t } = useTranslation();
  const saver = useSaver();
  const draft = useDraft(editable ? `${user.uid}:${doc.id}:text` : null, doc.text);
  const [text, setText] = [draft.value, draft.set];
  const dirty = draft.dirty;
  const anyChecked = doc.filters.some((f) => filterIsCurrent(f, doc.text));

  const save = () =>
    saver.run(async () => {
      const revised = reviseText(doc, text);
      await saveText(doc.id, user.uid, { text: revised.text, filters: revised.filters });
      await addEvent(doc.id, user, 'textEdit', { chars: text.length });
    }, t('common.saved'));

  return (
    <div className="form-group">
      <label className="form-label" htmlFor="doc-text">
        {t('draft.text')}
      </label>
      <textarea id="doc-text" className="form-input doc-text" rows={14} value={text} readOnly={!editable} onChange={(e) => setText(e.target.value)} />
      {editable && (
        <div className="stage-actions">
          <UnsavedNote dirty={dirty} restored={draft.restored} action={t('draft.saveText')} />
          {dirty && anyChecked && <span className="text-warning text-sm">{t('draft.resetWarning')}</span>}
          <Button variant="secondary" onClick={() => void save()} disabled={!dirty} isLoading={saver.busy}>
            {t('draft.saveText')}
          </Button>
        </div>
      )}
    </div>
  );
}

export function StageDraft({ doc, user, editable }: StageProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const saver = useSaver();
  const [generating, setGenerating] = useState(false);
  const [blocked, setBlocked] = useState<Pick<PiiFinding, 'kind' | 'match'>[] | null>(null);
  const [warn, setWarn] = useState<Pick<PiiFinding, 'kind' | 'match'>[] | null>(null);

  const aiReady = doc.mode === 'protocol' && doc.risk !== 'red' && doc.dataConfirmed && briefIsFilled(doc.brief);
  const verified = doc.status !== 'draft' && doc.filters.every((f) => filterIsCurrent(f, doc.text) && f.result === 'pass');

  const generate = async (acknowledgeWarnings = false) => {
    if (doc.text.trim() && !acknowledgeWarnings && !window.confirm(t('draft.replaceConfirm'))) return;
    setWarn(null);
    setBlocked(null);
    setGenerating(true);
    try {
      const res = await generateDraft({ docId: doc.id, acknowledgeWarnings });
      toast.success(t('draft.generated', { sec: Math.round(res.ms / 1000) }));
    } catch (err) {
      const key = errorKey(err);
      const findings = errorDetails<{ findings?: Pick<PiiFinding, 'kind' | 'match'>[] }>(err)?.findings ?? [];
      if (key === 'errors.piiWarn') setWarn(findings);
      else if (key === 'errors.pii') setBlocked(findings);
      else toast.error(t(key));
    } finally {
      setGenerating(false);
    }
  };

  const startCheck = () => {
    if (hasUnsaved()) return toast.warning(t('common.saveFirst'));
    return saver.run(() => changeStatus({ docId: doc.id, action: 'startCheck' }));
  };

  return (
    <section className="stage">
      <h2>{t('draft.title')}</h2>

      {doc.mode === 'traditional' ? (
        <p className="stage-subtitle">{t('draft.traditionalText')}</p>
      ) : (
        editable && (
          <div className="ai-bar">
            <Button icon={<Sparkles size={18} />} onClick={() => void generate()} isLoading={generating} disabled={!aiReady}>
              {generating ? t('draft.generating') : doc.aiUsed ? t('draft.regenerate') : t('draft.generate')}
            </Button>
            {!aiReady && (
              <span className="muted text-sm">
                {t('draft.notAvailable')}
                {doc.risk === 'red' ? t('errors.red') : !doc.dataConfirmed ? t('errors.dataNotConfirmed') : t('errors.briefEmpty')}
              </span>
            )}
          </div>
        )
      )}

      {blocked && (
        <div className="notice notice-danger" role="alert">
          <ShieldAlert size={20} />
          <div>
            <strong>{t('pii.blockTitle')}</strong>
            <p>{t('pii.blockText')}</p>
            <PiiList findings={blocked} />
          </div>
        </div>
      )}

      {doc.text.trim() && !verified && (
        <div className="notice notice-unverified">
          <FileWarning size={20} />
          <div>
            <strong>{t('draft.unverified')}</strong>
            <p>{t('draft.unverifiedText')}</p>
          </div>
        </div>
      )}

      <TextEditor doc={doc} user={user} editable={editable} />

      {doc.status === 'draft' && editable && (
        <div className="stage-actions">
          <Button onClick={() => void startCheck()} disabled={!doc.text.trim() || !doc.dataConfirmed || doc.risk === 'red'} isLoading={saver.busy}>
            {t('draft.startCheck')}
          </Button>
        </div>
      )}

      {warn && (
        <Modal
          title={t('pii.warnTitle')}
          onClose={() => setWarn(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setWarn(null)}>
                {t('common.cancel')}
              </Button>
              <Button onClick={() => void generate(true)}>{t('pii.warnConfirm')}</Button>
            </>
          }
        >
          <p>{t('pii.warnText')}</p>
          <PiiList findings={warn} />
        </Modal>
      )}
    </section>
  );
}
