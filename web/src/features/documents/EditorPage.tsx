import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ClipboardList, Sparkles } from 'lucide-react';
import { briefIsFilled, EDITABLE_STATUSES, filterIsCurrent, totalMinutes } from '@shared/document';
import { PageMessage } from '../../shared/ui/Page';
import { formatDateTime } from '../../shared/lib/datetime';
import { useAuth } from '../auth/AuthContext';
import { useDocument, useEvents, type Doc, type DocEvent } from './api';
import { RiskPill, StatusPill } from './labels';
import { StageBrief, StageDraft, StageLimit } from './StagePrepare';
import { StageFilters, StageFixes } from './StageCheck';
import { StageDecision, StageTime } from './StageFinal';
import './editor.css';

const STAGES = ['limit', 'brief', 'draft', 'filters', 'fixes', 'decision', 'time'] as const;
type Stage = (typeof STAGES)[number];

// С какого этапа открыть документ — по тому, что уже сделано
function suggestedStage(doc: Doc): Stage {
  if (doc.status === 'draft') return !doc.dataConfirmed || doc.risk === 'red' ? 'limit' : !briefIsFilled(doc.brief) ? 'brief' : 'draft';
  if (doc.status === 'checking') return doc.filters.every((f) => filterIsCurrent(f, doc.text)) ? 'fixes' : 'filters';
  return 'decision';
}

// Этап «пройден» — для отметки в степпере
function stageDone(doc: Doc, stage: Stage): boolean {
  switch (stage) {
    case 'limit':
      return doc.dataConfirmed && doc.risk !== 'red';
    case 'brief':
      return briefIsFilled(doc.brief);
    case 'draft':
      return doc.status !== 'draft';
    case 'filters':
      return doc.filters.every((f) => filterIsCurrent(f, doc.text) && f.result === 'pass');
    case 'fixes':
      return ['recheck', 'ready', 'approved'].includes(doc.status);
    case 'decision':
      return doc.status === 'approved';
    case 'time':
      return totalMinutes(doc.minutes) !== null;
  }
}

function eventDetail(e: DocEvent, t: (k: string, o?: Record<string, unknown>) => string): string {
  const d = e.detail ?? {};
  if (e.action === 'filter') return `${String(d.code)}: ${t(`check.${String(d.result)}`)}`;
  if (e.action === 'recheck' && d.counts) return t('decision.finalCounts', d.counts as Record<string, unknown>);
  if (e.action === 'minutes' && d.total !== null && d.total !== undefined) return `${String(d.total)} ${t('common.min')}`;
  if (e.action === 'limitSet') return `${t(`risk.${String(d.risk)}`)} · ${t(`mode.${String(d.mode)}Short`)}`;
  if (typeof d.note === 'string' && d.note) return d.note;
  return '';
}

function Journal({ docId }: { docId: string }) {
  const { t } = useTranslation();
  const events = useEvents(docId);
  return (
    <aside className="journal">
      <h3>{t('journal.title')}</h3>
      {events.length ? (
        <ol>
          {events.map((e) => {
            const detail = eventDetail(e, t);
            return (
              <li key={e.id}>
                <strong>{t(`events.${e.action}`, { defaultValue: e.action })}</strong>
                {detail && <span>{detail}</span>}
                <small>
                  {e.name} · {t(`roles.${e.role}`)} · {formatDateTime(e.at, 'kk')}
                </small>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="muted">{t('journal.empty')}</p>
      )}
    </aside>
  );
}

export default function EditorPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { user } = useAuth();
  const { data: doc, loading } = useDocument(id);
  const [params, setParams] = useSearchParams();

  // Статус сменился (тексеруге өтті, жіберілді, бекітілді…) — уходим со «своего» этапа на тот, где теперь работа
  // На телефоне степпер прокручивается вбок — держим текущий этап в поле зрения
  const stepper = useRef<HTMLElement>(null);
  const stageParam = params.get('stage');
  useEffect(() => {
    stepper.current?.querySelector('.step-active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [stageParam, doc?.status]);

  const status = doc?.status;
  const prevStatus = useRef(status);
  useEffect(() => {
    if (prevStatus.current && status && prevStatus.current !== status) {
      setParams({}, { replace: true });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    prevStatus.current = status;
  }, [status, setParams]);

  if (loading) return <PageMessage>{t('common.loading')}</PageMessage>;
  if (!doc || !user) return <PageMessage tone="error">{t('docs.notFound')}</PageMessage>;

  const stage = (STAGES as readonly string[]).includes(params.get('stage') ?? '') ? (params.get('stage') as Stage) : suggestedStage(doc);
  // Бастамашы заполняет только этапы 0–1 и только в черновике (см. firestore.rules → initiatorOk)
  const initiator = user.role === 'initiator';
  const editable = EDITABLE_STATUSES.includes(doc.status) && (!initiator || doc.status === 'draft');
  const props = { doc, user, editable };
  const workProps = { ...props, editable: editable && !initiator };
  const index = STAGES.indexOf(stage);
  const prev = STAGES[index - 1];
  const next = STAGES[index + 1];
  const go = (s: Stage) => {
    setParams({ stage: s }, { replace: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="page editor">
      <Link to="/documents" className="back-link">
        <ArrowLeft size={16} /> {t('docs.title')}
      </Link>
      <header className="editor-head">
        <div>
          <div className="editor-meta">
            <span className="mono">{doc.code}</span>
            <StatusPill status={doc.status} />
            <RiskPill risk={doc.risk} />
            <span className="pill pill-gray">{t(`docType.${doc.type}`)}</span>
            <span className="pill pill-gray">{t(`mode.${doc.mode}Short`)}</span>
            {doc.qCode && <span className="pill pill-gray">{doc.qCode}</span>}
            {doc.aiUsed && (
              <span className="pill pill-cyan">
                <Sparkles size={12} /> {t('draft.aiUsed')}
              </span>
            )}
          </div>
          <h1>{doc.title}</h1>
          <p className="muted text-sm">
            {t('docs.author')}: {doc.createdByName} · {formatDateTime(doc.createdAt, 'kk')}
          </p>
        </div>
        <Link to={`/documents/${doc.id}/protocol`} className="btn btn-outline">
          <ClipboardList size={18} /> {t('docs.protocol')}
        </Link>
      </header>

      <nav className="stepper" aria-label={t('method.stagesTitle')} ref={stepper}>
        {STAGES.map((s) => (
          <button
            key={s}
            type="button"
            className={`step ${s === stage ? 'step-active' : ''} ${stageDone(doc, s) ? 'step-done' : ''}`}
            aria-current={s === stage ? 'step' : undefined}
            onClick={() => setParams({ stage: s }, { replace: true })}
          >
            {t(`stages.${s}`)}
          </button>
        ))}
      </nav>

      <div className="editor-body">
        <div className="editor-main">
          {stage === 'limit' && <StageLimit key={doc.id} {...props} />}
          {stage === 'brief' && <StageBrief {...props} />}
          {stage === 'draft' && <StageDraft {...workProps} />}
          {stage === 'filters' && <StageFilters {...workProps} />}
          {stage === 'fixes' && <StageFixes {...workProps} />}
          {stage === 'decision' && <StageDecision {...workProps} />}
          {stage === 'time' && <StageTime {...props} />}
          <nav className="stage-nav" aria-label={t('method.stagesTitle')}>
            {prev ? (
              <button type="button" className="btn btn-ghost" onClick={() => go(prev)}>
                <ArrowLeft size={16} /> {t(`stages.${prev}`)}
              </button>
            ) : (
              <span />
            )}
            {next ? (
              <button type="button" className={`btn ${stageDone(doc, stage) ? 'btn-primary' : 'btn-outline'}`} onClick={() => go(next)}>
                {t('editor.next', { stage: t(`stages.${next}`) })} <ArrowRight size={16} />
              </button>
            ) : (
              <Link to={`/documents/${doc.id}/protocol`} className={`btn ${stageDone(doc, stage) ? 'btn-primary' : 'btn-outline'}`}>
                <ClipboardList size={16} /> {t('editor.toProtocol')}
              </Link>
            )}
          </nav>
        </div>
        <Journal docId={doc.id} />
      </div>
    </div>
  );
}
