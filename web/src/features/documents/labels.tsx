import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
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

export function Blockers({ blockers }: { blockers: Blocker[] }) {
  const { t } = useTranslation();
  if (!blockers.length) return null;
  return (
    <div className="notice notice-warning" role="status">
      <AlertTriangle size={18} />
      <div>
        <strong>{t('blockers.title')}</strong>
        <ul>
          {blockers.map((b) => (
            <li key={b}>{t(`blockers.${b}`)}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// Q01 … Q40
export const Q_CODES = Array.from({ length: 40 }, (_, i) => `Q${String(i + 1).padStart(2, '0')}`);
