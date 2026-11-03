import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, FilePen, Files, GraduationCap, Hourglass, Plus } from 'lucide-react';
import Button from '../../shared/ui/Button';
import { PageHeader, PageMessage } from '../../shared/ui/Page';
import { briefIsFilled, isIndependent } from '@shared/document';
import { useAuth, type User } from '../auth/AuthContext';
import { useDocuments, type Doc } from '../documents/api';
import { DocumentTable, useCreateSample } from '../documents/DocumentsPage';
import '../documents/editor.css';

const STAGE_KEYS = ['limit', 'brief', 'draft', 'filters', 'fixes', 'decision', 'time'] as const;

// Документы, где следующий шаг — за этим пользователем
function myQueue(docs: Doc[], user: User): Doc[] {
  return docs.filter((d) => {
    if (d.status === 'recheck') return (user.role === 'reviewer' || user.role === 'director') && isIndependent(d, user.uid);
    if (d.status === 'ready') return user.role === 'director';
    // Бастамашы: свои черновики, где ещё нет брифа; дайындаушы: свои + брифы бастамашы, ожидающие текста
    if (user.role === 'initiator') return d.status === 'draft' && d.createdBy === user.uid && !briefIsFilled(d.brief);
    if (d.status === 'draft' && user.role === 'preparer' && briefIsFilled(d.brief) && !d.text.trim()) return true;
    if (d.status === 'draft' || d.status === 'checking') return d.createdBy === user.uid || (d.status === 'checking' && user.role === 'reviewer');
    return false;
  });
}

export default function DashboardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data, loading } = useDocuments();
  const sample = useCreateSample();
  if (!user) return null;

  const count = (pred: (d: Doc) => boolean) => data.filter(pred).length;
  const tiles = [
    { label: t('home.total'), value: data.length, icon: Files, tone: 'blue' },
    { label: t('home.inWork'), value: count((d) => d.status === 'draft' || d.status === 'checking'), icon: FilePen, tone: 'yellow' },
    { label: t('home.toRecheck'), value: count((d) => d.status === 'recheck'), icon: ClipboardCheck, tone: 'cyan' },
    { label: t('home.toApprove'), value: count((d) => d.status === 'ready'), icon: Hourglass, tone: 'purple' },
    { label: t('home.approved'), value: count((d) => d.status === 'approved'), icon: CheckCircle2, tone: 'green' },
  ];
  const queue = myQueue(data, user);

  return (
    <div className="page">
      <PageHeader
        title={t(`home.title.${user.role}`)}
        subtitle={t('app.tagline')}
        actions={
          <Button icon={<Plus size={18} />} onClick={() => navigate('/documents?new=1')}>
            {t('docs.new')}
          </Button>
        }
      />

      <div className="tiles">
        {tiles.map(({ label, value, icon: Icon, tone }) => (
          <div key={label} className="tile">
            <span className={`tile-icon tile-${tone}`}>
              <Icon size={20} />
            </span>
            <div>
              <span className="tile-label">{label}</span>
              <strong className="tile-value">{loading ? '…' : value}</strong>
            </div>
          </div>
        ))}
      </div>

      <div className="sample-banner">
        <GraduationCap size={22} />
        <div>
          <strong>{t('docs.sample')}</strong>
          <p>{t('docs.sampleText')}</p>
        </div>
        <Button variant="outline" onClick={() => void sample.run()} isLoading={sample.busy}>
          {t('common.open')}
        </Button>
      </div>

      <div className="dash-grid">
        <section className="panel">
          <h2>{t('home.myQueue')}</h2>
          {loading ? <PageMessage>{t('common.loading')}</PageMessage> : queue.length ? <DocumentTable docs={queue.slice(0, 8)} /> : <p className="muted">{t('home.queueEmpty')}</p>}
          <h2 className="panel-h2">{t('home.recent')}</h2>
          {data.length ? <DocumentTable docs={data.slice(0, 5)} /> : <p className="muted">{t('docs.empty')}</p>}
          <Link to="/documents" className="table-link">
            {t('docs.title')} →
          </Link>
        </section>
        <aside className="panel">
          <h2>{t('home.cycle')}</h2>
          <ol className="cycle">
            {STAGE_KEYS.map((k) => (
              <li key={k}>
                <strong>{t(`stages.${k}`)}</strong>
                <span>{t(`method.stage.${k}`)}</span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}
