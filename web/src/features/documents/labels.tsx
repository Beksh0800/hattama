import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import type { Blocker, Risk, Status } from '@shared/document';

const STATUS_COLOR: Record<Status, string> = {
  draft: 'gray',
  checking: 'yellow',
  recheck: 'blue',
  ready: 'cyan',
  approved: 'green',
  stopped: 'red',
};

export function StatusPill({ status }: { status: Status }) {
  const { t } = useTranslation();
  return <span className={`pill pill-${STATUS_COLOR[status]}`}>{t(`status.${status}`)}</span>;
}

export function RiskPill({ risk }: { risk: Risk }) {
  const { t } = useTranslation();
  return <span className={`pill pill-risk-${risk}`}>{t(`risk.${risk}`)}</span>;
}

// На каком этапе снимается каждый запрет — у пункта ссылка туда (кроме текущего этапа)
const BLOCKER_STAGE: Record<Blocker, string> = {
  red: 'limit',
  dataNotConfirmed: 'limit',
  noText: 'draft',
  filtersIncomplete: 'filters',
  filterFailed: 'filters',
  issuesOpen: 'fixes',
  issuesWithoutSource: 'fixes',
  placeholderLeft: 'fixes',
};

export function Blockers({ blockers, stage, failed = [] }: { blockers: Blocker[]; stage?: string; failed?: string[] }) {
  const { t } = useTranslation();
  const [, setParams] = useSearchParams();
  if (!blockers.length) return null;
  const go = (s: string) => {
    setParams({ stage: s }, { replace: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return (
    <div className="notice notice-warning" role="status">
      <AlertTriangle size={18} />
      <div>
        <strong>{t('blockers.title')}</strong>
        <ul>
          {blockers.map((b) => (
            <li key={b}>
              {t(`blockers.${b}`)}
              {b === 'filterFailed' && failed.length > 0 && <strong> ({failed.join(', ')})</strong>}
              {BLOCKER_STAGE[b] !== stage && (
                <>
                  {' '}
                  <button type="button" className="link-button blocker-link" onClick={() => go(BLOCKER_STAGE[b])}>
                    {t(`stages.${BLOCKER_STAGE[b]}`)} <ArrowRight size={14} />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// Q01 … Q40
export const Q_CODES = Array.from({ length: 40 }, (_, i) => `Q${String(i + 1).padStart(2, '0')}`);
