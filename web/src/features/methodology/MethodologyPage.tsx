import { useTranslation } from 'react-i18next';
import { FILTER_CODES, SEVERITIES } from '@shared/document';
import { Copy } from 'lucide-react';
import Button from '../../shared/ui/Button';
import { PageHeader } from '../../shared/ui/Page';
import { useToast } from '../../shared/contexts/ToastContext';
import '../documents/editor.css';

const STAGES = ['limit', 'brief', 'draft', 'filters', 'fixes', 'decision', 'time'] as const;
const RISKS = ['green', 'yellow', 'red'] as const;

// Методика из материалов 01–02 — справочник внутри программы
export default function MethodologyPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const copyDecision = async () => {
    try {
      await navigator.clipboard.writeText(t('method.decisionText'));
      toast.success(t('common.copied'));
    } catch {
      toast.error(t('errors.generic'));
    }
  };
  return (
    <div className="page">
      <PageHeader title={t('method.title')} subtitle={t('method.subtitle')} />
      <p className="principle">{t('method.principle')}</p>

      <section className="panel">
        <h2>{t('method.stagesTitle')}</h2>
        <ol className="cycle cycle-wide">
          {STAGES.map((k) => (
            <li key={k}>
              <strong>{t(`stages.${k}`)}</strong>
              <span>{t(`method.stage.${k}`)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="panel">
        <h2>{t('method.matrixTitle')}</h2>
        <div className="risk-grid">
          {RISKS.map((r) => (
            <div key={r} className={`risk-card risk-card-${r} risk-card-active`}>
              <strong>{t(`risk.${r}`)}</strong>
              <span>{t(`risk.${r}Example`)}</span>
              <em>{t(`risk.${r}Rule`)}</em>
            </div>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>{t('method.filtersTitle')}</h2>
        <div className="table-wrap">
          <table className="table">
            <tbody>
              {FILTER_CODES.map((code) => (
                <tr key={code}>
                  <th>
                    {code} — {t(`filters.${code}.name`)}
                  </th>
                  <td>{t(`filters.${code}.q`)}</td>
                  <td className="muted">{t(`filters.${code}.rule`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2>{t('method.severityTitle')}</h2>
        <ul className="severity-list">
          {SEVERITIES.map((s) => (
            <li key={s}>
              <span className={`sev sev-${s}`}>{s}</span>
              <strong>{t(`severity.${s}`)}</strong> — {t(`severity.${s}desc`)}
            </li>
          ))}
        </ul>
        <p className="text-sm">{t('method.severityRule')}</p>
      </section>

      <section className="panel">
        <h2>{t('method.rolesTitle')}</h2>
        <p>{t('method.rolesText')}</p>
        <h2 className="panel-h2">{t('method.lawTitle')}</h2>
        <p className="text-sm">{t('method.law')}</p>
      </section>

      <section className="panel">
        <h2>{t('method.decisionTitle')}</h2>
        <blockquote className="decision-draft">{t('method.decisionText')}</blockquote>
        <p className="muted text-sm">{t('method.decisionNote')}</p>
        <div>
          <Button variant="outline" icon={<Copy size={16} />} onClick={() => void copyDecision()}>
            {t('common.copy')}
          </Button>
        </div>
      </section>
    </div>
  );
}
