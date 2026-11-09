// Кодталған мәтінді екі сарапшының бағалауы (материал 01, §9): кодталған мәтін → екі тәуелсіз баға → келіспеушілікте үшінші талқылау.
// Сарапшы режимді, авторды және әріптесінің бағасын көрмейді (firestore.rules → blind, blindKeys).
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Plus, Scale } from 'lucide-react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { SEVERITIES, type Counts, type DocType, type Mode, type Role } from '@shared/document';
import Button from '../../shared/ui/Button';
import Modal from '../../shared/ui/Modal';
import { PageHeader } from '../../shared/ui/Page';
import { useToast } from '../../shared/contexts/ToastContext';
import { callable, db } from '../../firebase';
import { useAuth, type User } from '../auth/AuthContext';
import { errorKey, useDocuments } from '../documents/api';
import '../results/results.css';

type BlindStatus = 'open' | 'agreed' | 'disputed' | 'resolved';

interface BlindItem {
  id: string;
  code: string;
  type: DocType;
  text: string;
  experts: string[];
  expertNames: string[];
  submitted: string[];
  status: BlindStatus;
  final: Counts | null;
  note: string;
}

interface BlindKey {
  id: string;
  docId: string;
  docCode: string;
  mode: Mode;
  qCode: string | null;
}

interface Score extends Counts {
  note: string;
  name: string;
}

const createBlindReview = callable<{ docIds: string[]; experts: string[] }, { created: number }>('createBlindReview');
const submitBlindScore = callable<{ blindId: string; counts: Counts; note: string }, { status: BlindStatus }>('submitBlindScore');
const resolveBlind = callable<{ blindId: string; counts: Counts; note: string }, { ok: true }>('resolveBlind');
const listUsers = callable<Record<string, never>, { uid: string; displayName: string; email: string; role: Role | null; disabled: boolean }[]>('listUsers');

const countsText = (c: Counts | null | undefined) => (c ? `${c.C}/${c.M}/${c.m}` : '—');

function useBlind(user: User) {
  const [items, setItems] = useState<BlindItem[]>([]);
  useEffect(() => {
    const base = collection(db, 'blind');
    const q = user.role === 'director' ? base : query(base, where('experts', 'array-contains', user.uid));
    return onSnapshot(q, (snap) =>
      setItems(snap.docs.map((d) => ({ ...(d.data() as Omit<BlindItem, 'id'>), id: d.id })).sort((a, b) => a.code.localeCompare(b.code))),
    );
  }, [user.role, user.uid]);
  return items;
}

function useKeys(enabled: boolean) {
  const [keys, setKeys] = useState<Map<string, BlindKey>>(new Map());
  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(collection(db, 'blindKeys'), (snap) => setKeys(new Map(snap.docs.map((d) => [d.id, { ...(d.data() as Omit<BlindKey, 'id'>), id: d.id }]))));
  }, [enabled]);
  return keys;
}

function useScore(blindId: string, uid: string) {
  const [score, setScore] = useState<Score | null>(null);
  useEffect(() => onSnapshot(doc(db, 'blind', blindId, 'scores', uid), (snap) => setScore(snap.exists() ? (snap.data() as Score) : null)), [blindId, uid]);
  return score;
}

function CountsInputs({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { t } = useTranslation();
  return (
    <div className="form-row">
      {SEVERITIES.map((s, i) => (
        <div className="form-group" key={s}>
          <label className="form-label" htmlFor={`cnt-${s}`}>
            {t(`severity.${s}`)}
          </label>
          <input
            id={`cnt-${s}`}
            className="form-input"
            type="number"
            min={0}
            max={99}
            required
            value={value[i]}
            onChange={(e) => onChange(value.map((v, k) => (k === i ? e.target.value : v)))}
          />
        </div>
      ))}
    </div>
  );
}

const parseCounts = (v: string[]): Counts => ({ C: Math.max(0, Math.round(Number(v[0])) || 0), M: Math.max(0, Math.round(Number(v[1])) || 0), m: Math.max(0, Math.round(Number(v[2])) || 0) });

// Сарапшының бағалау терезесі: тек код, түр және мәтін
function ScoreModal({ item, onClose }: { item: BlindItem; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [counts, setCounts] = useState(['', '', '']);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await submitBlindScore({ blindId: item.id, counts: parseCounts(counts), note });
      toast.success(t('review.scored'));
      onClose();
    } catch (err) {
      toast.error(t(errorKey(err)));
      setBusy(false);
    }
  };

  return (
    <Modal title={`${item.code} · ${t(`docType.${item.type}`)}`} onClose={onClose}>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <p className="muted text-sm">{t('review.scoreHint')}</p>
        <pre className="blind-text">{item.text}</pre>
        <CountsInputs value={counts} onChange={setCounts} />
        <div className="form-group">
          <label className="form-label" htmlFor="score-note">
            {t('review.note')}
          </label>
          <textarea id="score-note" className="form-input" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <Button type="submit" fullWidth isLoading={busy}>
          {t('review.submit')}
        </Button>
      </form>
    </Modal>
  );
}

function MyQueue({ items, user }: { items: BlindItem[]; user: User }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<BlindItem | null>(null);
  const mine = items.filter((i) => i.experts.includes(user.uid));
  if (!mine.length) return user.role === 'director' ? null : <p className="muted">{t('review.noneForMe')}</p>;
  return (
    <section className="panel">
      <h2>{t('review.mine')}</h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t('review.code')}</th>
              <th>{t('results.type')}</th>
              <th>{t('docs.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {mine.map((item) => {
              const done = item.submitted.includes(user.uid);
              return (
                <tr key={item.id}>
                  <td className="mono">{item.code}</td>
                  <td>{t(`docType.${item.type}`)}</td>
                  <td>{done ? <span className="pill pill-green">{t('review.done')}</span> : <span className="pill pill-yellow">{t('review.waiting')}</span>}</td>
                  <td>
                    {!done && (
                      <Button size="sm" variant="outline" onClick={() => setOpen(item)}>
                        {t('review.score')}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {open && <ScoreModal item={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function ExpertCell({ item, index }: { item: BlindItem; index: number }) {
  const { t } = useTranslation();
  const uid = item.experts[index]!;
  const score = useScore(item.id, uid);
  return (
    <td>
      {item.expertNames[index]}
      <br />
      <small className={score ? '' : 'muted'}>{score ? countsText(score) : t('review.waiting')}</small>
    </td>
  );
}

function ResolveModal({ item, onClose }: { item: BlindItem; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const a = useScore(item.id, item.experts[0]!);
  const b = useScore(item.id, item.experts[1]!);
  const [counts, setCounts] = useState(['', '', '']);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await resolveBlind({ blindId: item.id, counts: parseCounts(counts), note });
      onClose();
    } catch (err) {
      toast.error(t(errorKey(err)));
      setBusy(false);
    }
  };

  return (
    <Modal title={`${t('review.resolve')} · ${item.code}`} onClose={onClose}>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <pre className="blind-text">{item.text}</pre>
        {[a, b].map((s, i) => (
          <p key={i} className="text-sm">
            <strong>{item.expertNames[i]}:</strong> {countsText(s)}
            {s?.note ? ` — ${s.note}` : ''}
          </p>
        ))}
        <p className="muted text-sm">{t('review.resolveHint')}</p>
        <CountsInputs value={counts} onChange={setCounts} />
        <div className="form-group">
          <label className="form-label" htmlFor="resolve-note">
            {t('review.note')}
          </label>
          <textarea id="resolve-note" className="form-input" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <Button type="submit" fullWidth isLoading={busy}>
          {t('review.resolveSubmit')}
        </Button>
      </form>
    </Modal>
  );
}

function NewSampleModal({ taken, onClose }: { taken: Set<string>; onClose: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const { data: docs } = useDocuments();
  const eligible = useMemo(() => docs.filter((d) => (d.status === 'approved' || d.status === 'ready') && !taken.has(d.id)), [docs, taken]);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const selected = picked ?? new Set(eligible.map((d) => d.id));
  const [staff, setStaff] = useState<{ uid: string; name: string }[]>([]);
  const [experts, setExperts] = useState(['', '']);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listUsers({})
      .then((users) =>
        setStaff(users.filter((u) => !u.disabled && (u.role === 'reviewer' || u.role === 'director')).map((u) => ({ uid: u.uid, name: u.displayName || u.email }))),
      )
      .catch((err) => toast.error(t(errorKey(err))));
  }, [t, toast]);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const { created } = await createBlindReview({ docIds: [...selected], experts });
      toast.success(t('review.created', { n: created }));
      onClose();
    } catch (err) {
      toast.error(t(errorKey(err)));
      setBusy(false);
    }
  };

  return (
    <Modal title={t('review.newTitle')} onClose={onClose}>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <p className="muted text-sm">{t('review.newHint')}</p>
        <div className="form-row">
          {[0, 1].map((i) => (
            <div className="form-group" key={i}>
              <label className="form-label" htmlFor={`expert-${i}`}>
                {t('review.expert', { n: i + 1 })}
              </label>
              <select
                id={`expert-${i}`}
                className="form-input"
                required
                value={experts[i]}
                onChange={(e) => setExperts(experts.map((v, k) => (k === i ? e.target.value : v)))}
              >
                <option value="">—</option>
                {staff.map((s) => (
                  <option key={s.uid} value={s.uid} disabled={experts[1 - i] === s.uid}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        {eligible.length ? (
          <div className="blind-pick">
            {eligible.map((d) => (
              <label key={d.id} className="check-row">
                <input type="checkbox" checked={selected.has(d.id)} onChange={() => toggle(d.id)} />
                <span className="text-sm">
                  <span className="mono">{d.code}</span> {d.title} · {t(`mode.${d.mode}Short`)}
                  {d.qCode ? ` · ${d.qCode}` : ''}
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className="muted">{t('review.noEligible')}</p>
        )}
        <Button type="submit" fullWidth isLoading={busy} disabled={!selected.size || !experts[0] || !experts[1]}>
          {t('review.create', { n: selected.size })}
        </Button>
      </form>
    </Modal>
  );
}

function DirectorView({ items }: { items: BlindItem[] }) {
  const { t } = useTranslation();
  const keys = useKeys(true);
  const { data: docs } = useDocuments();
  const docIds = new Map(docs.map((d) => [d.code, d.id]));
  const [creating, setCreating] = useState(false);
  const [resolving, setResolving] = useState<BlindItem | null>(null);

  const both = items.filter((i) => i.submitted.length === 2);
  const agreed = both.filter((i) => i.status === 'agreed').length;
  // Қалдық ақау режим бойынша — тек қорытынды бағасы бар құжаттар
  const byMode = (mode: Mode) => {
    const done = items.filter((i) => i.final && keys.get(i.id)?.mode === mode);
    const c = done.reduce((acc, i) => ({ C: acc.C + i.final!.C, M: acc.M + i.final!.M, m: acc.m + i.final!.m }), { C: 0, M: 0, m: 0 });
    return { n: done.length, c, density: done.length ? Math.round(((c.C + c.M + c.m) / done.length) * 1000) / 10 : null };
  };
  const trad = byMode('traditional');
  const prot = byMode('protocol');

  return (
    <>
      <div className="tiles">
        <div className="tile tile-plain">
          <span className="tile-label">{t('review.total')}</span>
          <strong className="tile-value">{items.length}</strong>
          <small className="muted">{t('review.bothScored', { n: both.length })}</small>
        </div>
        <div className="tile tile-plain">
          <span className="tile-label">{t('review.agreement')}</span>
          <strong className="tile-value">{both.length ? `${Math.round((agreed / both.length) * 100)}%` : '—'}</strong>
          <small className="muted">{t('review.disputed', { n: items.filter((i) => i.status === 'disputed').length })}</small>
        </div>
        {[
          ['traditional', trad],
          ['protocol', prot],
        ].map(([mode, s]) => {
          const r = s as ReturnType<typeof byMode>;
          return (
            <div className="tile tile-plain" key={mode as string}>
              <span className="tile-label">{t('review.residual', { mode: t(`mode.${mode}Short`) })}</span>
              <strong className="tile-value">{r.n ? countsText(r.c) : '—'}</strong>
              <small className="muted">
                n = {r.n} · {t('results.density')}: {r.density === null ? '—' : String(r.density).replace('.', ',')}
              </small>
            </div>
          );
        })}
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>{t('review.allTitle')}</h2>
          <Button icon={<Plus size={16} />} onClick={() => setCreating(true)}>
            {t('review.new')}
          </Button>
        </div>
        {items.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('review.code')}</th>
                  <th>{t('results.type')}</th>
                  <th>{t('review.key')}</th>
                  <th>{t('review.expert', { n: 1 })}</th>
                  <th>{t('review.expert', { n: 2 })}</th>
                  <th>{t('docs.status')}</th>
                  <th>{t('review.final')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const key = keys.get(item.id);
                  return (
                    <tr key={item.id}>
                      <td className="mono">{item.code}</td>
                      <td>{t(`docType.${item.type}`)}</td>
                      <td>
                        {key ? (
                          <>
                            <Link to={`/documents/${docIds.get(key.docCode) ?? key.docId}`}>{key.docCode}</Link> · {t(`mode.${key.mode}Short`)}
                            {key.qCode ? ` · ${key.qCode}` : ''}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <ExpertCell item={item} index={0} />
                      <ExpertCell item={item} index={1} />
                      <td>
                        <span className={`pill pill-${item.status === 'disputed' ? 'red' : item.status === 'open' ? 'gray' : 'green'}`}>{t(`review.status.${item.status}`)}</span>
                        {item.status === 'disputed' && (
                          <Button size="sm" variant="outline" onClick={() => setResolving(item)}>
                            {t('review.resolve')}
                          </Button>
                        )}
                      </td>
                      <td>{countsText(item.final)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">{t('review.empty')}</p>
        )}
      </section>
      {creating && <NewSampleModal taken={new Set([...keys.values()].map((k) => k.docId))} onClose={() => setCreating(false)} />}
      {resolving && <ResolveModal item={resolving} onClose={() => setResolving(null)} />}
    </>
  );
}

export default function ReviewPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const items = useBlind(user!);
  return (
    <div className="page">
      <PageHeader title={t('review.title')} subtitle={t('review.subtitle')} />
      <p className="principle">
        <Scale size={16} /> {t('review.principle')}
      </p>
      <MyQueue items={items} user={user!} />
      {user!.role === 'director' && <DirectorView items={items} />}
    </div>
  );
}
