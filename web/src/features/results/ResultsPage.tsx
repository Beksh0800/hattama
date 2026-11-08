import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Download, Plus, TriangleAlert } from 'lucide-react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { DOC_TYPES, STAGE_KEYS, totalMinutes, type Counts, type DocType, type Minutes, type Mode } from '@shared/document';
import { buildPairs, decide, FORECAST, FORECAST_SCENARIOS, formatHours, summarize, summarizeByType, weeklyKpi, type Measurement, type Pair, type WeekRow } from '@shared/kpi';
import Button from '../../shared/ui/Button';
import Modal from '../../shared/ui/Modal';
import { PageHeader } from '../../shared/ui/Page';
import { useToast } from '../../shared/contexts/ToastContext';
import { db } from '../../firebase';
import { useAuth } from '../auth/AuthContext';
import { addMeasurement, errorKey, useDocuments, useMeasurements } from '../documents/api';
import { Q_CODES } from '../documents/labels';
import './results.css';

const fmt = (n: number | null, suffix = '') => (n === null ? '—' : `${String(n).replace('.', ',')}${suffix}`);
const countsText = (c: Counts | null) => (c ? `${c.C}/${c.M}/${c.m}` : '—');

function ManualModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const [qCode, setQCode] = useState('Q01');
  const [type, setType] = useState<DocType>('order');
  const [mode, setMode] = useState<Mode>('traditional');
  const [minutes, setMinutes] = useState<string[]>(['', '', '', '', '']);
  const [counts, setCounts] = useState<string[]>(['', '', '']);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;
    const parsed = minutes.map((v) => (v.trim() === '' ? null : Math.max(0, Math.round(Number(v)) || 0))) as Minutes;
    const hasCounts = counts.some((c) => c.trim() !== '');
    setBusy(true);
    try {
      await addMeasurement(user, {
        qCode,
        type,
        mode,
        minutes: parsed,
        counts: hasCounts ? { C: Number(counts[0]) || 0, M: Number(counts[1]) || 0, m: Number(counts[2]) || 0 } : null,
        note: note.slice(0, 500),
      });
      onClose();
    } catch (err) {
      toast.error(t(errorKey(err)));
      setBusy(false);
    }
  };

  return (
    <Modal title={t('results.manualTitle')} onClose={onClose}>
      <form className="form manual-form" onSubmit={(e) => void submit(e)}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label">{t('limit.qCode')}</label>
            <select className="form-input" value={qCode} onChange={(e) => setQCode(e.target.value)}>
              {Q_CODES.map((q) => (
                <option key={q}>{q}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">{t('limit.type')}</label>
            <select className="form-input" value={type} onChange={(e) => setType(e.target.value as DocType)}>
              {DOC_TYPES.map((k) => (
                <option key={k} value={k}>
                  {t(`docType.${k}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group form-row-full">
            <label className="form-label">{t('limit.mode')}</label>
            <select className="form-input" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
              <option value="traditional">{t('mode.traditionalShort')}</option>
              <option value="protocol">{t('mode.protocolShort')}</option>
            </select>
          </div>
        </div>
        <p className="form-hint">{t('time.subtitle')}</p>
        <div className="manual-grid">
          {STAGE_KEYS.map((k, i) => (
            <label key={k} className="form-group">
              <span className="form-label">{t(`time.${k}`)}</span>
              <input
                type="number"
                min={0}
                className="form-input"
                placeholder={t('common.notMeasured')}
                value={minutes[i]}
                onChange={(e) => setMinutes(minutes.map((v, n) => (n === i ? e.target.value : v)))}
              />
            </label>
          ))}
        </div>
        <span className="form-label">{t('decision.remaining')}</span>
        <div className="manual-counts">
          {(['C', 'M', 'm'] as const).map((s, i) => (
            <label key={s} className="manual-count">
              <span className={`sev sev-${s}`}>{s}</span>
              <input type="number" min={0} className="form-input" value={counts[i]} onChange={(e) => setCounts(counts.map((v, n) => (n === i ? e.target.value : v)))} />
            </label>
          ))}
        </div>
        <div className="form-group">
          <label className="form-label">{t('decision.note')}</label>
          <input className="form-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </div>
        <Button type="submit" fullWidth isLoading={busy}>
          {t('common.save')}
        </Button>
      </form>
    </Modal>
  );
}

function downloadCsv(pairs: Pair[], t: (k: string) => string) {
  const head = ['ID', t('results.type'), t('docs.mode'), ...STAGE_KEYS.map((k) => t(`time.${k}`)), t('results.total'), 'C', 'M', 'm', t('results.source')];
  const rows: string[][] = [];
  for (const p of pairs) {
    for (const m of [p.traditional, p.protocol]) {
      if (!m) continue;
      rows.push([
        p.qCode,
        t(`docType.${p.type}`),
        t(`mode.${m.mode}Short`),
        ...m.minutes.map((v) => (v === null ? '' : String(v))),
        String(totalMinutes(m.minutes) ?? ''),
        ...(m.counts ? [m.counts.C, m.counts.M, m.counts.m].map(String) : ['', '', '']),
        m.source === 'document' ? m.ref : t('results.manual'),
      ]);
    }
  }
  const csv = [head, ...rows].map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(';')).join('\r\n');
  // BOM — чтобы Excel открыл кириллицу правильно
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'aprobaciya_40_jup.csv';
  a.click();
}

interface AiStats {
  runs: number;
  failed: number;
  cost: number;
}

function useAiStats(enabled: boolean): AiStats | null {
  const [stats, setStats] = useState<AiStats | null>(null);
  useEffect(() => {
    if (!enabled) return;
    void getDocs(query(collection(db, 'aiRuns'), orderBy('at', 'desc'), limit(1000))).then((snap) => {
      let failed = 0;
      let cost = 0;
      snap.forEach((d) => {
        const r = d.data() as { ok?: boolean; usage?: { costUsd?: number | null } };
        if (!r.ok) failed++;
        cost += r.usage?.costUsd ?? 0;
      });
      setStats({ runs: snap.size, failed, cost });
    });
  }, [enabled]);
  return stats;
}

// 01, §3 этап 6: «Апталық KPI панелі»
function WeeklyPanel({ weeks }: { weeks: WeekRow[] }) {
  const { t } = useTranslation();
  const label = (week: string) => {
    const start = new Date(`${week}T00:00:00Z`);
    const end = new Date(start.getTime() + 6 * 86_400_000);
    const d = (x: Date) => `${String(x.getUTCDate()).padStart(2, '0')}.${String(x.getUTCMonth() + 1).padStart(2, '0')}`;
    return `${d(start)}–${d(end)}`;
  };
  return (
    <section className="panel">
      <h2>{t('results.weekly')}</h2>
      <p className="muted text-sm">{t('results.weeklyHint')}</p>
      {weeks.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('results.week')}</th>
                <th>{t('results.weekDocs')}</th>
                <th>{t('results.tradAvg')}</th>
                <th>{t('results.protAvg')}</th>
                <th>{t('results.saving')}</th>
                <th>{t('results.residual')}</th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((w) => (
                <tr key={w.week}>
                  <td className="mono">{label(w.week)}</td>
                  <td>
                    {w.traditional.docs} / {w.protocol.docs}
                  </td>
                  <td>{fmt(w.traditional.avg)}</td>
                  <td>{fmt(w.protocol.avg)}</td>
                  <td>{fmt(w.savingPct, '%')}</td>
                  <td>{w.protocol.checked ? countsText(w.protocol.counts) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">{t('results.weeklyEmpty')}</p>
      )}
    </section>
  );
}

export default function ResultsPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { data: docs } = useDocuments();
  const manual = useMeasurements();
  const [adding, setAdding] = useState(false);
  const [incident, setIncident] = useState(false);
  const ai = useAiStats(user?.role === 'director');

  const pairs = useMemo(() => {
    const fromDocs: Measurement[] = docs
      .filter((d) => d.qCode && d.status !== 'stopped')
      .map((d) => ({ qCode: d.qCode!, type: d.type, mode: d.mode, minutes: d.minutes, counts: d.finalCounts, source: 'document', ref: d.code }));
    const fromManual: Measurement[] = manual.map((m) => ({ qCode: m.qCode, type: m.type, mode: m.mode, minutes: m.minutes, counts: m.counts, source: 'manual', ref: m.id }));
    return buildPairs([...fromDocs, ...fromManual]);
  }, [docs, manual]);

  // Недельная панель: все документы с хронометражем (не только пары Q01–Q40) и ручные замеры
  const weeks = useMemo(() => {
    const fromDocs: Measurement[] = docs
      .filter((d) => d.status !== 'stopped' && (d.minutes.some((v) => v !== null) || d.finalCounts))
      .map((d) => ({ qCode: d.qCode ?? '', type: d.type, mode: d.mode, minutes: d.minutes, counts: d.finalCounts, source: 'document', ref: d.code, at: d.updatedAt }));
    const fromManual: Measurement[] = manual.map((m) => ({ qCode: m.qCode, type: m.type, mode: m.mode, minutes: m.minutes, counts: m.counts, source: 'manual', ref: m.id, at: m.createdAt }));
    return weeklyKpi([...fromDocs, ...fromManual]);
  }, [docs, manual]);

  const summary = summarize(pairs);
  const byType = summarizeByType(pairs);
  const decision = decide(summary, incident);
  const docIds = new Map(docs.map((d) => [d.code, d.id]));

  const cell = (m: Measurement | undefined) => {
    if (!m) return <td colSpan={2} className="muted">—</td>;
    const total = totalMinutes(m.minutes);
    const ref = m.source === 'document' ? <Link to={`/documents/${docIds.get(m.ref)}`}>{m.ref}</Link> : <span className="muted">{t('results.manual')}</span>;
    return (
      <>
        <td>
          {total === null ? <span className="muted">{t('common.notMeasured')}</span> : `${total} ${t('common.min')}`} <small>· {ref}</small>
        </td>
        <td>{countsText(m.counts)}</td>
      </>
    );
  };

  return (
    <div className="page">
      <PageHeader
        title={t('results.title')}
        subtitle={t('results.subtitle')}
        actions={
          <>
            <Button variant="outline" icon={<Download size={18} />} onClick={() => downloadCsv(pairs, t)} disabled={!pairs.length}>
              {t('results.csv')}
            </Button>
            <Button icon={<Plus size={18} />} onClick={() => setAdding(true)}>
              {t('results.addManual')}
            </Button>
          </>
        }
      />

      <h2 className="section-title">{t('results.measured')}</h2>
      <div className="tiles">
        <div className="tile tile-plain">
          <span className="tile-label">{t('results.pairs')}</span>
          <strong className="tile-value">{t('results.of40', { n: summary.pairs })}</strong>
        </div>
        <div className="tile tile-plain">
          <span className="tile-label">{t('results.tradAvg')}</span>
          <strong className="tile-value">{fmt(summary.traditionalAvg)}</strong>
        </div>
        <div className="tile tile-plain">
          <span className="tile-label">{t('results.protAvg')}</span>
          <strong className="tile-value">{fmt(summary.protocolAvg)}</strong>
        </div>
        <div className="tile tile-plain">
          <span className="tile-label">{t('results.saving')}</span>
          <strong className="tile-value">{fmt(summary.savingPct, '%')}</strong>
          {summary.pairs > 0 && <small className="muted">{formatHours(summary.savedMinutes)}</small>}
        </div>
        <div className="tile tile-plain">
          <span className="tile-label">{t('results.residual')}</span>
          <strong className="tile-value">{summary.protocolChecked ? countsText(summary.protocolCounts) : '—'}</strong>
          <small className="muted">
            {t('results.density')}: {fmt(summary.protocolDensity)}
          </small>
        </div>
      </div>

      <div className={`decision decision-${decision}`}>
        <strong>{t('results.decisionTitle')}</strong>
        <p>{t(`results.decision.${decision}`)}</p>
        <label className="check-row">
          <input type="checkbox" checked={incident} onChange={(e) => setIncident(e.target.checked)} />
          <span className="text-sm">{t('results.piiIncident')}</span>
        </label>
      </div>

      <section className="panel">
        <h2>{t('results.byType')}</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('results.type')}</th>
                <th>{t('results.pairs')}</th>
                <th>{t('results.tradAvg')}</th>
                <th>{t('results.protAvg')}</th>
                <th>{t('results.saving')}</th>
                <th>{t('results.residual')}</th>
              </tr>
            </thead>
            <tbody>
              {DOC_TYPES.map((type) => {
                const s = byType[type];
                return (
                  <tr key={type}>
                    <td>{t(`docType.${type}`)}</td>
                    <td>{s.pairs} / 10</td>
                    <td>{fmt(s.traditionalAvg)}</td>
                    <td>{fmt(s.protocolAvg)}</td>
                    <td>{fmt(s.savingPct, '%')}</td>
                    <td>{s.protocolChecked ? countsText(s.protocolCounts) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <WeeklyPanel weeks={weeks} />

      <section className="panel">
        <h2>{t('results.table')}</h2>
        <p className="muted text-sm">{t('results.tableHint')}</p>
        {pairs.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>{t('results.type')}</th>
                  <th>{t('mode.traditionalShort')}</th>
                  <th>{t('results.counts')}</th>
                  <th>{t('mode.protocolShort')}</th>
                  <th>{t('results.counts')}</th>
                </tr>
              </thead>
              <tbody>
                {pairs.map((p) => (
                  <tr key={p.qCode}>
                    <td className="mono">{p.qCode}</td>
                    <td>{t(`docType.${p.type}`)}</td>
                    {cell(p.traditional)}
                    {cell(p.protocol)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">{t('results.noData')}</p>
        )}
      </section>

      <section className="panel forecast">
        <h2>
          <TriangleAlert size={18} /> {t('results.forecastTitle')}
        </h2>
        <p className="text-sm">{t('results.forecastText')}</p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('results.type')}</th>
                <th>N</th>
                <th>{t('results.tradAvg')}</th>
                <th>{t('results.protAvg')}</th>
                <th>{t('results.saved')}</th>
              </tr>
            </thead>
            <tbody>
              {FORECAST.map((r) => (
                <tr key={r.type}>
                  <td>{t(`docType.${r.type}`)}</td>
                  <td>{r.count}</td>
                  <td>{r.traditional}</td>
                  <td>{r.protocol}</td>
                  <td>{(r.traditional - r.protocol) * r.count} {t('common.min')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm">
          <strong>{t('results.forecastTotal')}</strong>
        </p>
        <div className="scenarios">
          {FORECAST_SCENARIOS.map((s) => (
            <div key={s.key}>
              <span>{t(`results.scenario.${s.key}`)}</span>
              <strong>
                {fmt(s.protocolAvg)} {t('common.min')} · −{fmt(s.savingPct)}%
              </strong>
            </div>
          ))}
        </div>
        <p className="muted text-sm">{t('results.targets')}</p>
      </section>

      {ai && (
        <section className="panel">
          <h2>{t('results.aiUsage')}</h2>
          <div className="scenarios">
            <div>
              <span>{t('results.aiRuns')}</span>
              <strong>{ai.runs}</strong>
            </div>
            <div>
              <span>{t('results.aiFailed')}</span>
              <strong>{ai.failed}</strong>
            </div>
            <div>
              <span>{t('results.aiCost')}</span>
              <strong>{ai.cost.toFixed(4)}</strong>
            </div>
          </div>
        </section>
      )}

      {adding && <ManualModal onClose={() => setAdding(false)} />}
    </div>
  );
}
