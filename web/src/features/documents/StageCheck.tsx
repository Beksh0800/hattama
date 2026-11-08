// Этапы 3–4: алты сүзгі и түзету журналы
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, CircleAlert, CircleDashed, ListPlus, Send, Trash2 } from 'lucide-react';
import {
  countIssues,
  FILTER_CODES,
  filterIsCurrent,
  forwardBlockers,
  SEVERITIES,
  textHash,
  type FilterCheck,
  type FilterCode,
  type Issue,
  type Severity,
} from '@shared/document';
import { buildHints, type Hint } from '@shared/hints';
import Button from '../../shared/ui/Button';
import { formatDateTime } from '../../shared/lib/datetime';
import { addEvent, changeStatus, saveWork, type Doc } from './api';
import { hasUnsaved, useDraft } from '../../shared/lib/draft';
import { useToast } from '../../shared/contexts/ToastContext';
import { Blockers } from './labels';
import { TextEditor, useSaver, type StageProps } from './StagePrepare';

// Фрагменты, на которые указывают подсказки, подсвечиваются в тексте
function Highlighted({ text, hints }: { text: string; hints: Hint[] }) {
  const parts = useMemo(() => {
    const ranges: { start: number; end: number; filter: FilterCode }[] = [];
    for (const h of hints) {
      if (h.kind === 'factMissing') continue;
      let from = 0;
      for (;;) {
        const i = text.indexOf(h.match, from);
        if (i < 0) break;
        if (!ranges.some((r) => i < r.end && i + h.match.length > r.start)) ranges.push({ start: i, end: i + h.match.length, filter: h.filter });
        from = i + h.match.length;
      }
    }
    ranges.sort((a, b) => a.start - b.start);
    const out: ReactNode[] = [];
    let pos = 0;
    ranges.forEach((r, n) => {
      if (r.start > pos) out.push(text.slice(pos, r.start));
      out.push(
        <mark key={n} className={`hl hl-${r.filter}`} title={r.filter}>
          {text.slice(r.start, r.end)}
        </mark>,
      );
      pos = r.end;
    });
    out.push(text.slice(pos));
    return out;
  }, [text, hints]);
  return <div className="doc-view">{parts}</div>;
}

// По умолчанию: утечка данных и выдуманная норма — критические, остальное — маңызды
const defaultSeverity = (filter: FilterCode): Severity => (filter === 'F1' || filter === 'F3' ? 'C' : filter === 'F5' ? 'm' : 'M');

const newIssue = (filter: FilterCode, before = ''): Issue => ({
  id: crypto.randomUUID(),
  filter,
  severity: defaultSeverity(filter),
  before,
  after: '',
  source: '',
  resolved: false,
});

// Сүзгі «Ақау бар», а открытой строки по ней в журнале түзету нет — ошибку надо туда занести
const failedWithoutIssue = (doc: Doc) =>
  FILTER_CODES.filter(
    (code, i) => doc.filters[i]?.result === 'fail' && filterIsCurrent(doc.filters[i]!, doc.text) && !doc.issues.some((x) => x.filter === code && !x.resolved),
  );

function FilterCard({
  code,
  check,
  hints,
  current,
  editable,
  onSave,
  onAddIssue,
  draftKey,
}: {
  draftKey: string;
  code: FilterCode;
  check: FilterCheck;
  hints: Hint[];
  current: boolean;
  editable: boolean;
  onSave: (result: 'pass' | 'fail', note: string) => Promise<boolean>;
  onAddIssue: (hint: Hint) => void;
}) {
  const { t } = useTranslation();
  const draft = useDraft(editable ? `${draftKey}:${code}` : null, { result: check.result, note: check.note });
  const { result, note } = draft.value;
  const setResult = (r: 'pass' | 'fail') => draft.set((d) => ({ ...d, result: r }));
  const setNote = (n: string) => draft.set((d) => ({ ...d, note: n }));
  const [busy, setBusy] = useState(false);

  const stale = check.result !== null && !current;
  // Отметка уже сохранена по текущему тексту и в форме ничего не менялось — сохранять нечего
  const saved = current && check.result !== null && !draft.dirty;
  const Icon = current ? (check.result === 'pass' ? CheckCircle2 : CircleAlert) : CircleDashed;

  return (
    <article className={`filter-card ${current ? `filter-card-${check.result}` : ''}`}>
      <header>
        <Icon size={20} />
        <strong>
          {code} — {t(`filters.${code}.name`)}
        </strong>
        {stale && <span className="pill pill-yellow">{t('check.stale')}</span>}
      </header>
      <p className="filter-q">{t(`filters.${code}.q`)}</p>
      <p className="filter-rule">{t(`filters.${code}.rule`)}</p>

      {hints.length > 0 && (
        <ul className="hint-list">
          {hints.map((h, i) => (
            <li key={i} className={h.level === 'block' ? 'hint-block' : ''}>
              <span>
                {t(`hints.${h.kind}`)}
                {h.piiKind ? ` (${t(`pii.${h.piiKind}`)})` : ''}: <q>{h.match}</q>
              </span>
              {editable && (
                <button type="button" className="hint-add" onClick={() => onAddIssue(h)} title={t('check.addIssue')}>
                  <ListPlus size={16} /> {t('hints.toIssue')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {editable ? (
        <div className="filter-form">
          <div className="segmented" role="radiogroup" aria-label={code}>
            <label className={result === 'pass' ? 'seg-active seg-pass' : ''}>
              <input type="radio" checked={result === 'pass'} onChange={() => setResult('pass')} />
              {t('check.pass')}
            </label>
            <label className={result === 'fail' ? 'seg-active seg-fail' : ''}>
              <input type="radio" checked={result === 'fail'} onChange={() => setResult('fail')} />
              {t('check.fail')}
            </label>
          </div>
          <textarea className="form-input" rows={2} placeholder={t('check.evidence')} value={note} onChange={(e) => setNote(e.target.value)} />
          {/* Что с отметкой сейчас — чтобы выбранное «Өтті» не выглядело уже сохранённым */}
          {draft.restored ? (
            <span className="text-warning text-sm">{note.trim() ? t('common.restored', { action: t('check.saveFilter') }) : t('check.restoredNoNote')}</span>
          ) : stale && !draft.dirty ? (
            <span className="text-warning text-sm">{t('check.staleHint')}</span>
          ) : (
            !saved &&
            result && <span className="text-warning text-sm">{note.trim() ? t('check.notSaved') : t('check.needNote')}</span>
          )}
          <Button
            size="sm"
            variant={saved ? 'outline' : 'primary'}
            icon={saved ? <CheckCircle2 size={14} /> : undefined}
            disabled={saved || !result || !note.trim()}
            isLoading={busy}
            onClick={async () => {
              if (!result) return;
              setBusy(true);
              await onSave(result, note.trim());
              setBusy(false);
            }}
          >
            {saved ? t('check.savedFilter') : t('check.saveFilter')}
          </Button>
        </div>
      ) : (
        check.result && (
          <p className="filter-note">
            <strong>{t(`check.${check.result}`)}</strong> — {check.note}
          </p>
        )
      )}
      {check.byName && check.at && <p className="muted text-xs">{t('check.checkedBy', { name: check.byName, date: formatDateTime(check.at, 'kk') })}</p>}
    </article>
  );
}

export function StageFilters({ doc, user, editable }: StageProps) {
  const { t } = useTranslation();
  const saver = useSaver();
  const toast = useToast();
  const hints = useMemo(() => buildHints(doc.brief, doc.text), [doc.brief, doc.text]);
  const canCheck = editable && doc.status === 'checking';
  const done = doc.filters.filter((f) => filterIsCurrent(f, doc.text) && f.result === 'pass').length;
  const staleCount = doc.filters.filter((f) => f.result !== null && !filterIsCurrent(f, doc.text)).length;

  // «Ақау бар» сразу заводит строку в журнале түзету (этап 4), если по этой сүзгі открытой ещё нет
  const saveFilter = (index: number, result: 'pass' | 'fail', note: string) =>
    saver.run(async () => {
      const code = FILTER_CODES[index]!;
      const filters = doc.filters.map((f, i) =>
        i === index ? { result, note, by: user.uid, byName: user.name, at: new Date().toISOString(), textHash: textHash(doc.text) } : f,
      );
      const issue = result === 'fail' && !doc.issues.some((x) => x.filter === code && !x.resolved) ? newIssue(code, note) : null;
      await saveWork(doc.id, issue ? { filters, issues: [...doc.issues, issue] } : { filters });
      await addEvent(doc.id, user, 'filter', { code, result });
      if (issue) {
        await addEvent(doc.id, user, 'issueAdd', { filter: issue.filter, severity: issue.severity });
        toast.info(t('check.issueLogged', { code }));
      }
    });

  const addIssue = (hint: Hint) =>
    saver.run(async () => {
      const issue = newIssue(hint.filter, hint.kind === 'factMissing' ? `— (${hint.match})` : hint.match);
      await saveWork(doc.id, { issues: [...doc.issues, issue] });
      await addEvent(doc.id, user, 'issueAdd', { filter: issue.filter, severity: issue.severity });
    }, t('common.saved'));

  return (
    <section className="stage">
      <h2>{t('check.title')}</h2>
      <p className="stage-subtitle">{t('check.subtitle')}</p>
      {doc.status === 'draft' && <div className="notice notice-info">{t('check.notYet')}</div>}
      {staleCount > 0 && doc.status === 'checking' && <div className="notice notice-warning">{t('check.staleNotice', { count: staleCount })}</div>}

      <div className="check-layout">
        <div className="check-text">
          <div className="check-text-head">
            <span className="form-label">{t('check.textView')}</span>
            <span className="pill pill-gray">{t('check.progress', { done })}</span>
          </div>
          <Highlighted text={doc.text} hints={hints} />
          <div className="hint-summary">
            <strong>{t('hints.title')}</strong>
            <p className="muted text-sm">{hints.length ? t('hints.subtitle') : t('hints.none')}</p>
          </div>
        </div>
        <div className="filter-grid">
          {FILTER_CODES.map((code, i) => (
            <FilterCard
              key={code}
              draftKey={`${user.uid}:${doc.id}`}
              code={code}
              check={doc.filters[i]!}
              hints={hints.filter((h) => h.filter === code)}
              current={filterIsCurrent(doc.filters[i]!, doc.text)}
              editable={canCheck}
              onSave={(result, note) => saveFilter(i, result, note)}
              onAddIssue={(h) => void addIssue(h)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

// ——— 4. Түзету ———

function IssueRow({ issue, editable, onChange, onDelete, draftKey }: { issue: Issue; editable: boolean; onChange: (i: Issue) => void; onDelete: () => void; draftKey: string }) {
  const { t } = useTranslation();
  const form = useDraft(editable ? `${draftKey}:issue:${issue.id}` : null, issue);
  const [draft, setDraft] = [form.value, form.set];
  const dirty = form.dirty;
  const complete = !!draft.before.trim() && !!draft.after.trim() && !!draft.source.trim();
  // «Түзетілді» без источника не закрывается (01, §3) — но флажок не «мёртвый»: подсвечиваем, что дописать
  const [showMissing, setShowMissing] = useState(false);
  const missing = (v: string) => (showMissing && !v.trim() ? ' input-missing' : '');

  if (!editable) {
    return (
      <tr className={issue.resolved ? '' : 'row-open'}>
        <td>{issue.filter}</td>
        <td>
          <span className={`sev sev-${issue.severity}`}>{issue.severity}</span>
        </td>
        <td>{issue.before}</td>
        <td>{issue.after}</td>
        <td>{issue.source}</td>
        <td>{issue.resolved ? '✓' : '—'}</td>
      </tr>
    );
  }

  return (
    <tr className={issue.resolved ? '' : 'row-open'}>
      <td>
        <select className="form-input form-input-sm" value={draft.filter} onChange={(e) => setDraft({ ...draft, filter: e.target.value as FilterCode })}>
          {FILTER_CODES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </td>
      <td>
        <select className="form-input form-input-sm" value={draft.severity} onChange={(e) => setDraft({ ...draft, severity: e.target.value as Severity })}>
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </td>
      <td>
        <textarea className={`form-input form-input-sm${missing(draft.before)}`} rows={2} value={draft.before} onChange={(e) => setDraft({ ...draft, before: e.target.value })} aria-label={t('fixes.before')} />
      </td>
      <td>
        <textarea className={`form-input form-input-sm${missing(draft.after)}`} rows={2} value={draft.after} onChange={(e) => setDraft({ ...draft, after: e.target.value })} aria-label={t('fixes.after')} />
      </td>
      <td>
        <textarea
          className={`form-input form-input-sm${missing(draft.source)}`}
          rows={2}
          value={draft.source}
          placeholder={t('fixes.sourceHint')}
          onChange={(e) => setDraft({ ...draft, source: e.target.value })}
          aria-label={t('fixes.source')}
        />
      </td>
      <td className="issue-actions">
        <label className="check-row">
          <input
            type="checkbox"
            checked={draft.resolved}
            onChange={(e) => {
              if (e.target.checked && !complete) return setShowMissing(true);
              setShowMissing(false);
              const next = { ...draft, resolved: e.target.checked };
              setDraft(next);
              onChange(next);
            }}
          />
          <span className="text-sm">{t('fixes.resolved')}</span>
        </label>
        {showMissing && !complete && (
          <span className="text-xs issue-missing" role="alert">
            {t('fixes.fillAll')}
          </span>
        )}
        {dirty && (
          <Button size="sm" variant="secondary" onClick={() => onChange(draft)}>
            {t('common.save')}
          </Button>
        )}
        <button type="button" className="icon-btn" onClick={onDelete} aria-label={t('common.delete')}>
          <Trash2 size={16} />
        </button>
      </td>
    </tr>
  );
}

export function StageFixes({ doc, user, editable }: StageProps) {
  const { t } = useTranslation();
  const saver = useSaver();
  const canFix = editable && doc.status === 'checking';
  const blockers = forwardBlockers(doc);
  const counts = countIssues(doc.issues);

  const updateIssues = (issues: Issue[], action: string, detail: Record<string, unknown>) =>
    saver.run(async () => {
      await saveWork(doc.id, { issues });
      await addEvent(doc.id, user, action, detail);
    });

  const toast = useToast();
  const unlogged = failedWithoutIssue(doc);
  const failed = FILTER_CODES.filter((code, i) => doc.filters[i]?.result === 'fail' && filterIsCurrent(doc.filters[i]!, doc.text));
  const logFailed = () =>
    void updateIssues(
      [...doc.issues, ...unlogged.map((code) => newIssue(code, doc.filters[FILTER_CODES.indexOf(code)]!.note))],
      'issueAdd',
      { filter: unlogged.join(', ') },
    );
  const submit = () => {
    if (hasUnsaved()) return toast.warning(t('common.saveFirst'));
    return saver.run(() => changeStatus({ docId: doc.id, action: 'submit' }), t('fixes.submitted'));
  };

  return (
    <section className="stage">
      <h2>{t('fixes.title')}</h2>
      <p className="stage-subtitle">{t('fixes.subtitle')}</p>
      <p className="text-sm">{t('fixes.counts', { ...counts })}</p>

      {doc.issues.length ? (
        <div className="table-wrap">
          <table className="table issue-table">
            <thead>
              <tr>
                <th>{t('fixes.filter')}</th>
                <th>{t('fixes.severity')}</th>
                <th>{t('fixes.before')}</th>
                <th>{t('fixes.after')}</th>
                <th>{t('fixes.source')}</th>
                <th>{t('fixes.resolved')}</th>
              </tr>
            </thead>
            <tbody>
              {doc.issues.map((issue) => (
                <IssueRow
                  key={issue.id}
                  draftKey={`${user.uid}:${doc.id}`}
                  issue={issue}
                  editable={canFix}
                  onChange={(next) =>
                    void updateIssues(
                      doc.issues.map((i) => (i.id === next.id ? next : i)),
                      next.resolved && !issue.resolved ? 'issueResolve' : 'issueEdit',
                      { filter: next.filter, severity: next.severity },
                    )
                  }
                  onDelete={() => void updateIssues(doc.issues.filter((i) => i.id !== issue.id), 'issueDelete', { filter: issue.filter })}
                />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">{t('fixes.empty')}</p>
      )}

      {canFix && (
        <div className="stage-actions stage-actions-left">
          <Button variant="outline" size="sm" icon={<ListPlus size={16} />} onClick={() => void updateIssues([...doc.issues, newIssue('F2')], 'issueAdd', { filter: 'F2' })}>
            {t('fixes.add')}
          </Button>
        </div>
      )}

      <h3 className="stage-h3">{t('fixes.editText')}</h3>
      <TextEditor doc={doc} user={user} editable={canFix} />

      {doc.status === 'checking' && (
        <>
          {canFix && unlogged.length > 0 && (
            <div className="notice notice-danger" role="status">
              <span>{t('fixes.unlogged', { codes: unlogged.map((c) => `${c} — ${t(`filters.${c}.name`)}`).join(', ') })}</span>
              <Button size="sm" variant="outline" icon={<ListPlus size={16} />} onClick={logFailed}>
                {t('fixes.logFailed')}
              </Button>
            </div>
          )}
          <Blockers blockers={blockers} stage="fixes" failed={failed.map((c) => `${c} — ${t(`filters.${c}.name`)}`)} />
          {editable && (
            <div className="stage-actions">
              <Button icon={<Send size={18} />} disabled={blockers.length > 0} isLoading={saver.busy} onClick={() => void submit()}>
                {t('fixes.submit')}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
