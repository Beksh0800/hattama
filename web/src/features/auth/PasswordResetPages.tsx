// «Құпиясөзді ұмыттыңыз ба?»: стандартное письмо Firebase. Пока шаблоны в проекте заблокированы, ссылка ведёт
// на страницу Firebase (mektep-ai.firebaseapp.com). Когда будет свой домен/SMTP — в Templates → Password reset
// указать Customize action URL = https://hattama.web.app/auth/action, и сработает наша страница AuthActionPage.
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { confirmPasswordReset, sendPasswordResetEmail, signInWithEmailAndPassword, verifyPasswordResetCode } from 'firebase/auth';
import Button from '../../shared/ui/Button';
import PasswordInput from '../../shared/ui/PasswordInput';
import { auth, callable } from '../../firebase';
import { AuthShell } from './LoginPage';

const passwordChanged = callable<Record<string, never>, { ok: boolean }>('passwordChanged');
const code = (err: unknown) => (err as { code?: string })?.code ?? '';

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      try {
        await sendPasswordResetEmail(auth, email.trim(), { url: `${window.location.origin}/` });
      } catch (err) {
        // Домен сайта не в списке Authorized domains — отправляем без кнопки «продолжить»
        if (code(err) !== 'auth/unauthorized-continue-uri') throw err;
        await sendPasswordResetEmail(auth, email.trim());
      }
      // Защита от перебора почт: ответ одинаковый, есть такой адрес или нет
      setSent(true);
    } catch (err) {
      setError(t(code(err) === 'auth/too-many-requests' ? 'auth.tooMany' : code(err) === 'auth/invalid-email' ? 'auth.badEmail' : 'errors.generic'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title={t('auth.forgotTitle')} subtitle={t('auth.forgotSubtitle')}>
      {sent ? (
        <div className="form">
          <p className="form-success">{t('auth.forgotSent', { email: email.trim() })}</p>
          <p className="auth-note">{t('auth.checkSpam')}</p>
          <Link to="/" className="btn btn-outline btn-full">
            {t('auth.backToLogin')}
          </Link>
        </div>
      ) : (
        <form className="form" onSubmit={(e) => void submit(e)}>
          <div className="form-group">
            <label className="form-label" htmlFor="forgot-email">
              {t('auth.email')}
            </label>
            <input id="forgot-email" className="form-input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <Button type="submit" fullWidth isLoading={busy}>
            {t('auth.forgotSubmit')}
          </Button>
          <p className="auth-note">{t('auth.forgotHint')}</p>
          <Link to="/" className="link-button auth-link">
            {t('auth.backToLogin')}
          </Link>
        </form>
      )}
    </AuthShell>
  );
}

// Ссылка из письма: ?mode=resetPassword&oobCode=…
export function AuthActionPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const mode = params.get('mode');
  const oobCode = params.get('oobCode') ?? '';
  const [email, setEmail] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode !== 'resetPassword' || !oobCode) return setInvalid(true);
    verifyPasswordResetCode(auth, oobCode)
      .then(setEmail)
      .catch(() => setInvalid(true));
  }, [mode, oobCode]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (next.length < 8) return setError(t('auth.tooShort'));
    if (next !== repeat) return setError(t('auth.mismatch'));
    setBusy(true);
    setError('');
    try {
      await confirmPasswordReset(auth, oobCode, next);
    } catch (err) {
      setBusy(false);
      if (code(err) === 'auth/expired-action-code' || code(err) === 'auth/invalid-action-code') return setInvalid(true);
      return setError(t(code(err) === 'auth/password-does-not-meet-requirements' || code(err) === 'auth/weak-password' ? 'auth.tooShort' : 'errors.generic'));
    }
    // Пароль задан самим человеком — временный больше не нужен: входим и снимаем mustChangePassword
    try {
      await signInWithEmailAndPassword(auth, email!, next);
      await passwordChanged({});
      await auth.currentUser?.getIdToken(true);
    } catch {
      // Вход не удался (например, аккаунт отключён) — просто отправляем на экран входа
    }
    window.location.assign('/');
  };

  if (invalid) {
    return (
      <AuthShell title={t('auth.resetTitle')} subtitle={t('auth.resetInvalid')}>
        <div className="form">
          <Link to="/forgot" className="btn btn-primary btn-full">
            {t('auth.forgotSubmit')}
          </Link>
          <Link to="/" className="link-button auth-link">
            {t('auth.backToLogin')}
          </Link>
        </div>
      </AuthShell>
    );
  }

  if (email === null) return <AuthShell title={t('auth.resetTitle')} subtitle={t('common.loading')}>{null}</AuthShell>;

  return (
    <AuthShell title={t('auth.resetTitle')} subtitle={t('auth.resetSubtitle', { email })}>
      <form className="form" onSubmit={(e) => void submit(e)}>
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <div className="form-group">
          <label className="form-label" htmlFor="reset-next">
            {t('auth.newPassword')}
          </label>
          <PasswordInput id="reset-next" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="reset-repeat">
            {t('auth.repeat')}
          </label>
          <PasswordInput id="reset-repeat" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} required />
        </div>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <Button type="submit" fullWidth isLoading={busy}>
          {t('auth.resetSubmit')}
        </Button>
      </form>
    </AuthShell>
  );
}
