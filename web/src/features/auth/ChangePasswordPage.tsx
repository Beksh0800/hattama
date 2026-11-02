import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import Button from '../../shared/ui/Button';
import PasswordInput from '../../shared/ui/PasswordInput';
import { useToast } from '../../shared/contexts/ToastContext';
import { auth, callable } from '../../firebase';
import { useAuth } from './AuthContext';
import { AuthShell } from './LoginPage';

const passwordChanged = callable<Record<string, never>, { ok: boolean }>('passwordChanged');

// Смена пароля; при первом входе с временным паролем — обязательна
export default function ChangePasswordPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const { user, refresh, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (next.length < 8) return setError(t('auth.tooShort'));
    if (next !== repeat) return setError(t('auth.mismatch'));
    const fb = auth.currentUser;
    if (!fb?.email) return;
    setBusy(true);
    setError('');
    try {
      await reauthenticateWithCredential(fb, EmailAuthProvider.credential(fb.email, current));
      await updatePassword(fb, next);
      await passwordChanged({});
      await refresh();
      toast.success(t('auth.changed'));
      navigate('/', { replace: true });
    } catch {
      setError(t('auth.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title={t('auth.changeTitle')} subtitle={t('auth.changeSubtitle')}>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <input type="email" autoComplete="username" value={user?.email ?? ''} readOnly hidden />
        <div className="form-group">
          <label className="form-label" htmlFor="current">
            {t('auth.current')}
          </label>
          <PasswordInput id="current" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="next">
            {t('auth.newPassword')}
          </label>
          <PasswordInput id="next" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="repeat">
            {t('auth.repeat')}
          </label>
          <PasswordInput id="repeat" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} required />
        </div>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <Button type="submit" fullWidth isLoading={busy}>
          {t('common.save')}
        </Button>
        {user?.mustChangePassword ? (
          <Button type="button" variant="ghost" fullWidth onClick={() => void logout()}>
            {t('nav.logout')}
          </Button>
        ) : (
          <Button type="button" variant="ghost" fullWidth onClick={() => navigate(-1)}>
            {t('common.back')}
          </Button>
        )}
      </form>
    </AuthShell>
  );
}
