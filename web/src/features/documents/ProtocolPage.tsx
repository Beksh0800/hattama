import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, FileDown, Printer } from 'lucide-react';
import Button from '../../shared/ui/Button';
import { PageMessage } from '../../shared/ui/Page';
import { useDocument, useEvents } from './api';
import { buildProtocol } from './protocolData';
import './protocol.css';

// Печатная форма протокола одного документа (материал 02)
export default function ProtocolPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { data: doc, loading } = useDocument(id);
  const events = useEvents(id);
  const [busy, setBusy] = useState(false);
  const protocol = useMemo(() => (doc ? buildProtocol(doc, events, t) : null), [doc, events, t]);

  if (loading) return <PageMessage>{t('common.loading')}</PageMessage>;
  if (!doc || !protocol) return <PageMessage tone="error">{t('docs.notFound')}</PageMessage>;

  const issueHeader = ['№', `${t('fixes.filter')} · C/M/m`, t('fixes.before'), t('fixes.after'), t('fixes.source')];
  const filterHeader = [t('fixes.filter'), t('protocol.value'), t('check.evidence'), t('common.who')];

  const docx = async () => {
    setBusy(true);
    try {
      // Библиотека docx большая — грузим её только при выгрузке
      const { downloadProtocolDocx } = await import('./protocolDocx');
      await downloadProtocolDocx(doc, protocol, {
        title: t('protocol.title'),
        subtitle: t('protocol.subtitle'),
        field: t('protocol.field'),
        value: t('protocol.value'),
        filters: t('protocol.filters'),
        fixes: t('protocol.fixes'),
        timing: t('protocol.timing'),
        total: t('time.total'),
        memo: t('protocol.memo'),
        textTitle: `${t('protocol.textTitle')}: ${doc.title}`,
        issueHeader,
        filterHeader,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="protocol-page">
      <div className="protocol-toolbar no-print">
        <Link to={`/documents/${doc.id}`} className="back-link">
          <ArrowLeft size={16} /> {doc.code}
        </Link>
        <div className="protocol-actions">
          <Button variant="outline" icon={<FileDown size={16} />} onClick={() => void import('./protocolDocx').then((m) => m.downloadTextDocx(doc))}>
            {t('protocol.docxText')}
          </Button>
          <Button variant="outline" icon={<FileDown size={16} />} onClick={() => void docx()} isLoading={busy}>
            {t('protocol.docx')}
          </Button>
          <Button icon={<Printer size={16} />} onClick={() => window.print()}>
            {t('common.print')}
          </Button>
        </div>
      </div>

      <article className="protocol-sheet">
        <h1>«{t('protocol.title')}»</h1>
        <p className="protocol-sub">{t('protocol.subtitle')}</p>

        <table className="ptable">
          <thead>
            <tr>
              <th>{t('protocol.field')}</th>
              <th>{t('protocol.value')}</th>
            </tr>
          </thead>
          <tbody>
            {protocol.rows.map((r) => (
              <tr key={r.field}>
                <th>{r.field}</th>
                <td>{r.value}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2>{t('protocol.filters')}</h2>
        <table className="ptable">
          <thead>
            <tr>
              {filterHeader.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {protocol.filters.map((f) => (
              <tr key={f.code}>
                <th>
                  {f.code} {f.name}
                </th>
                <td>{f.result}</td>
                <td>{f.note}</td>
                <td>{f.by}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2>{t('protocol.fixes')}</h2>
        {protocol.issues.length ? (
          <table className="ptable">
            <thead>
              <tr>
                {issueHeader.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {protocol.issues.map((i) => (
                <tr key={i.n}>
                  <td>{i.n}</td>
                  <td>
                    {i.filter} · {i.severity}
                  </td>
                  <td>{i.before}</td>
                  <td>{i.after}</td>
                  <td>{i.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>—</p>
        )}

        <h2>{t('protocol.timing')}</h2>
        <table className="ptable ptable-narrow">
          <tbody>
            {protocol.timing.map((r) => (
              <tr key={r.label}>
                <th>{r.label}</th>
                <td>{r.value}</td>
              </tr>
            ))}
            <tr>
              <th>{t('time.total')}</th>
              <td>
                <strong>{protocol.total}</strong>
              </td>
            </tr>
          </tbody>
        </table>

        <p className="protocol-memo">{t('protocol.memo')}</p>

        <section className="protocol-text">
          <h2>
            {t('protocol.textTitle')}: {doc.title}
          </h2>
          <div className="doc-print">{doc.text}</div>
        </section>
      </article>
    </div>
  );
}
