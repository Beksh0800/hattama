import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyRound, Plus } from 'lucide-react';
import { ROLES, type Role } from '@shared/document';
import Button from '../../shared/ui/Button';
import Modal from '../../shared/ui/Modal';
import TemporaryPassword from '../../shared/ui/TemporaryPassword';
import { PageHeader, PageMessage } from '../../shared/ui/Page';
import { useToast } from '../../shared/contexts/ToastContext';
import { formatDateTime } from '../../shared/lib/datetime';
import { callable } from '../../firebase';
import { useAuth } from '../auth/AuthContext';
import { errorKey } from '../documents/api';

interface Staff {
  uid: string;
  email: string;
  displayName: string;
  role: Role | null;
  disabled: boolean;
  lastSignIn: string | null;
}

interface Credentials {
  email: string;
  password: string;
}

const listUsers = callable<Record<string, never>, Staff[]>('listUsers');
const createUser = callable<{ email: string; displayName: string; role: Role }, Credentials>('createUser');
const updateUser = callable<{ uid: string; role?: Role; disabled?: boolean; resetPassword?: boolean }, Partial<Credentials>>('updateUser');

function AddModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<Role>('preparer');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Credentials | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      setCreated(await createUser({ email, displayName, role }));
      onCreated();
    } catch (err) {
      toast.error(t(errorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={created ? t('users.created') : t('users.add')} onClose={onClose}>
      {created ? (
        <TemporaryPassword login={created.email} password={created.password} />
      ) : (
        <form className="form" onSubmit={(e) => void submit(e)}>
          <div className="form-group">
            <label className="form-label" htmlFor="u-name">
              {t('users.name')}
            </label>
            <input id="u-name" className="form-input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required maxLength={100} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="u-email">
              {t('users.email')}
            </label>
            <input id="u-email" type="email" className="form-input" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="u-role">
              {t('users.role')}
            </label>
            <select id="u-role" className="form-input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {t(`roles.${r}`)}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" fullWidth isLoading={busy}>
            {t('common.add')}
          </Button>
        </form>
      )}
    </Modal>
  );
}

export default function UsersPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [reset, setReset] = useState<Credentials | null>(null);
  // uid строки, по которой ждём ответ сервера
  const [pending, setPending] = useState<Set<string>>(new Set());

  const load = useCallback(() => {
    listUsers({})
      .then((list) => setStaff(list.sort((a, b) => a.displayName.localeCompare(b.displayName, 'kk'))))
      .catch((err) => toast.error(t(errorKey(err))));
    // toast — новый объект на каждый рендер; список грузим один раз
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(load, [load]);

  const mark = (uid: string, on: boolean) =>
    setPending((prev) => {
      const next = new Set(prev);
      if (on) next.add(uid);
      else next.delete(uid);
      return next;
    });

  // Строка меняется сразу, сервер подтверждает в фоне (функция может «просыпаться» несколько секунд).
  // При ошибке — откат к прежнему значению.
  const update = async (uid: string, patch: { role?: Role; disabled?: boolean; resetPassword?: boolean }) => {
    const before = staff?.find((s) => s.uid === uid);
    const { resetPassword, ...visible } = patch;
    if (before && !resetPassword) setStaff((list) => list?.map((s) => (s.uid === uid ? { ...s, ...visible } : s)) ?? null);
    mark(uid, true);
    try {
      const res = await updateUser({ uid, ...patch });
      if (resetPassword && res.email && res.password) setReset({ email: res.email, password: res.password });
      else toast.success(t('common.saved'));
    } catch (err) {
      if (before) setStaff((list) => list?.map((s) => (s.uid === uid ? before : s)) ?? null);
      toast.error(t(errorKey(err)));
    } finally {
      mark(uid, false);
    }
  };

  return (
    <div className="page">
      <PageHeader
        title={t('users.title')}
        subtitle={t('users.subtitle')}
        actions={
          <Button icon={<Plus size={18} />} onClick={() => setAdding(true)}>
            {t('users.add')}
          </Button>
        }
      />
      {!staff ? (
        <PageMessage>{t('common.loading')}</PageMessage>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('users.name')}</th>
                <th className="hide-on-mobile">{t('users.email')}</th>
                <th>{t('users.role')}</th>
                <th className="hide-on-mobile">{t('users.lastSignIn')}</th>
                <th>{t('users.state')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {staff.map((s) => {
                const self = s.uid === user?.uid;
                const busy = pending.has(s.uid);
                return (
                  <tr key={s.uid}>
                    <td>{s.displayName || '—'}</td>
                    <td className="hide-on-mobile">{s.email}</td>
                    <td>
                      <select
                        className="form-input form-input-sm"
                        value={s.role ?? ''}
                        disabled={self || busy}
                        onChange={(e) => void update(s.uid, { role: e.target.value as Role })}
                        aria-label={t('users.role')}
                      >
                        {!s.role && <option value="">—</option>}
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {t(`roles.${r}`)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="hide-on-mobile muted">{s.lastSignIn ? formatDateTime(new Date(s.lastSignIn).toISOString(), 'kk') : t('users.never')}</td>
                    <td>
                      <span className={`pill ${s.disabled ? 'pill-red' : 'pill-green'}`}>{s.disabled ? t('users.disabled') : t('users.active')}</span>
                    </td>
                    <td className="row-actions">
                      {!self && (
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void update(s.uid, { disabled: !s.disabled })}>
                          {s.disabled ? t('users.enable') : t('users.disable')}
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" icon={<KeyRound size={14} />} disabled={busy} onClick={() => void update(s.uid, { resetPassword: true })}>
                        {t('users.reset')}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {adding && <AddModal onClose={() => setAdding(false)} onCreated={load} />}
      {reset && (
        <Modal title={t('users.resetDone')} onClose={() => setReset(null)}>
          <TemporaryPassword login={reset.email} password={reset.password} />
        </Modal>
      )}
    </div>
  );
}
