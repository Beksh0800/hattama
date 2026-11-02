// Данные протокола «ЖИ қолдану мен тексеру хаттамасы» (материал 02 / 01, Қосымша 2) — общие для экрана и DOCX
import type { TFunction } from 'i18next';
import { FILTER_CODES, filterIsCurrent, STAGE_KEYS, totalMinutes } from '@shared/document';
import { formatDateTime } from '../../shared/lib/datetime';
import type { Doc, DocEvent } from './api';

export interface ProtocolRow {
  field: string;
  value: string;
}

export interface Protocol {
  rows: ProtocolRow[];
  filters: { code: string; name: string; result: string; note: string; by: string }[];
  issues: { n: number; severity: string; filter: string; before: string; after: string; source: string }[];
  timing: { label: string; value: string }[];
  total: string;
}

const uniq = (items: string[]) => [...new Set(items.filter(Boolean))];

export function buildProtocol(doc: Doc, events: DocEvent[], t: TFunction): Protocol {
  const by = (action: string) => uniq(events.filter((e) => e.action === action).map((e) => e.name));
  const models = uniq(events.filter((e) => e.action === 'aiDraft').map((e) => String(e.detail?.model ?? '')));
  const aiAt = events.find((e) => e.action === 'aiDraft')?.at;
  const reviewers = uniq([...doc.filters.map((f) => f.byName ?? ''), ...by('recheck')]);
  const deciders = uniq([...by('approve'), ...by('stop'), ...by('return')]);
  // Бастамашы — кто создал документ и задал бриф; дайындаушы — кто писал текст (сам или через ЖИ)
  const initiators = uniq([doc.createdByName, ...by('briefSaved')]);
  const preparers = uniq([...by('textEdit'), ...by('aiDraft')]);

  const decision =
    doc.status === 'approved'
      ? t('protocol.decisionApproved')
      : doc.status === 'stopped'
        ? t('protocol.decisionStopped')
        : events.some((e) => e.action === 'return') && doc.status === 'checking'
          ? t('protocol.decisionReturned')
          : t('protocol.decisionPending');

  const minutes = (v: number | null) => (v === null ? t('common.notMeasured') : `${v} ${t('common.min')}`);
  const total = totalMinutes(doc.minutes);

  return {
    rows: [
      { field: t('protocol.code'), value: `${doc.code}${doc.qCode ? ` · ${doc.qCode}` : ''}` },
      { field: t('protocol.typeRisk'), value: `${t(`docType.${doc.type}`)}; ${t(`risk.${doc.risk}`)}; ${t(`mode.${doc.mode}`)}` },
      {
        field: t('protocol.brief'),
        value: [doc.brief.purpose, doc.brief.facts.replace(/\n+/g, '; '), doc.brief.audience].filter((s) => s.trim()).join(' — '),
      },
      {
        field: t('protocol.ai'),
        value: doc.aiUsed ? t('protocol.aiYes', { models: `${models.join(', ')}${aiAt ? `, ${formatDateTime(aiAt, 'kk')}` : ''}` }) : t('protocol.aiNo'),
      },
      { field: t('protocol.final'), value: doc.finalCounts ? `C ${doc.finalCounts.C}; M ${doc.finalCounts.M}; m ${doc.finalCounts.m}` : t('protocol.finalNone') },
      { field: t('protocol.decision'), value: `${decision}${doc.decisionNote ? ` — ${doc.decisionNote}` : ''}` },
      {
        field: t('protocol.responsible'),
        value: t('protocol.responsibleText', { init: initiators.join(', '), prep: preparers.join(', ') || doc.createdByName, rev: reviewers.join(', ') || '—', dir: deciders.join(', ') || '—' }),
      },
    ],
    filters: FILTER_CODES.map((code, i) => {
      const f = doc.filters[i]!;
      const current = filterIsCurrent(f, doc.text);
      return {
        code,
        name: t(`filters.${code}.name`),
        result: current && f.result ? (f.result === 'pass' ? `☑ ${t('check.pass')}` : `☒ ${t('check.fail')}`) : '☐',
        note: current ? f.note : '',
        by: current ? (f.byName ?? '') : '',
      };
    }),
    issues: doc.issues.map((i, n) => ({ n: n + 1, severity: i.severity, filter: i.filter, before: i.before, after: i.after, source: i.source })),
    timing: STAGE_KEYS.map((key, i) => ({ label: t(`time.${key}`), value: minutes(doc.minutes[i] ?? null) })),
    total: minutes(total),
  };
}
