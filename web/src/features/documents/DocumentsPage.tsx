import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { GraduationCap, Plus, Search } from 'lucide-react';
import { DOC_TYPES, type DocType, type Mode, type Status } from '@shared/document';
import Button from '../../shared/ui/Button';
import Modal from '../../shared/ui/Modal';
import { PageHeader, PageMessage } from '../../shared/ui/Page';
import { useToast } from '../../shared/contexts/ToastContext';
import { formatDateTime } from '../../shared/lib/datetime';
import { createDocument, errorKey, useDocuments, type Doc } from './api';
import { Q_CODES, StatusPill } from './labels';

const STATUSES: Status[] = ['draft', 'checking', 'recheck', 'ready', 'approved', 'stopped'];

export function useCreateSample() {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const { id } = await createDocument({ sample: true });
      navigate(`/documents/${id}`);
    } catch (err) {
      toast.error(t(errorKey(err)));
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

export function DocumentTable({ docs }: { docs: Doc[] }) {
  const { t } = useTranslation();
  return (
    <div className="table-wrap doc-table">
      <table className="table">
        <thead>
          <tr>
            <th>{t('docs.code')}</th>
            <th>{t('docs.name')}</th>
            <th className="hide-on-mobile col-opt">{t('docs.type')}</th>
            <th className="hide-on-mobile col-opt">{t('docs.mode')}</th>
            <th>{t('docs.status')}</th>
            <th className="hide-on-mobile col-opt">{t('docs.updated')}</th>
          </tr>
        </thead>
        <tbody>
          {docs.map((d) => (
            <tr key={d.id}>
              <td className="mono">{d.code}</td>
              <td>
                <Link to={`/documents/${d.id}`} className="table-link">
                  {d.title}
                </Link>
                {d.qCode && <span className="muted"> · {d.qCode}</span>}
                {/* Когда колонки «Түрі / Режим» скрыты (узкое место) — тип и режим под названием */}
                <span className="col-opt-inline muted text-sm">
                  {t(`docType.${d.type}`)} · {t(`mode.${d.mode}Short`)}
                </span>
              </td>
              <td className="hide-on-mobile col-opt">{t(`docType.${d.type}`)}</td>
              <td className="hide-on-mobile col-opt">{t(`mode.${d.mode}Short`)}</td>
              <td>
                <StatusPill status={d.status} />
              </td>
              <td className="hide-on-mobile col-opt muted">{formatDateTime(d.updatedAt, 'kk')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NewDocumentModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [type, setType] = useState<DocType>('notice');
  const [mode, setMode] = useState<Mode>('protocol');
  const [qCode, setQCode] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return toast.error(t('docs.titleRequired'));
    setBusy(true);
    try {
      const { id } = await createDocument({ title, type, mode, qCode: qCode || null });
      navigate(`/documents/${id}`);
    } catch (err) {
      toast.error(t(errorKey(err)));
      setBusy(false);
    }
  };

  return (
    <Modal title={t('docs.new')} onClose={onClose}>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <div className="form-group">
          <label className="form-label" htmlFor="title">
            {t('limit.title_')}
          </label>
          <input id="title" className="form-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required />
          <p className="form-hint">{t('docs.titleHint')}</p>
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
          <p className="form-hint">{t('limit.modeHint')}</p>
        </div>
        <Button type="submit" fullWidth isLoading={busy}>
          {t('docs.create')}
        </Button>
      </form>
    </Modal>
  );
}

export default function DocumentsPage() {
  const { t } = useTranslation();
  const { data, loading, error } = useDocuments();
  const sample = useCreateSample();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(params.get('new') === '1');
  useEffect(() => {
    if (params.has('new')) setParams({}, { replace: true });
  }, [params, setParams]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Status | ''>('');
  const [type, setType] = useState<DocType | ''>('');

  const docs = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('kk');
    return data.filter(
      (d) =>
        (!status || d.status === status) &&
        (!type || d.type === type) &&
        (!q || `${d.code} ${d.title} ${d.qCode ?? ''}`.toLocaleLowerCase('kk').includes(q)),
    );
  }, [data, search, status, type]);

  return (
    <div className="page">
      <PageHeader
        title={t('docs.title')}
        subtitle={t('docs.subtitle')}
        actions={
          <>
            <Button variant="outline" icon={<GraduationCap size={18} />} onClick={() => void sample.run()} isLoading={sample.busy}>
              {t('docs.sample')}
            </Button>
            <Button icon={<Plus size={18} />} onClick={() => setCreating(true)}>
              {t('docs.new')}
            </Button>
          </>
        }
      />

      <div className="toolbar">
        <div className="search">
          <Search size={16} />
          <input className="form-input" placeholder={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="form-input" value={status} onChange={(e) => setStatus(e.target.value as Status | '')} aria-label={t('docs.status')}>
          <option value="">{t('docs.filterAll')}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`status.${s}`)}
            </option>
          ))}
        </select>
        <select className="form-input" value={type} onChange={(e) => setType(e.target.value as DocType | '')} aria-label={t('docs.type')}>
          <option value="">{t('common.all')}</option>
          {DOC_TYPES.map((k) => (
            <option key={k} value={k}>
              {t(`docType.${k}`)}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <PageMessage>{t('common.loading')}</PageMessage>
      ) : error ? (
        <PageMessage tone="error">{t('errors.generic')}</PageMessage>
      ) : docs.length ? (
        <DocumentTable docs={docs} />
      ) : (
        <PageMessage>{t('docs.empty')}</PageMessage>
      )}

      {creating && <NewDocumentModal onClose={() => setCreating(false)} />}
    </div>
  );
}
