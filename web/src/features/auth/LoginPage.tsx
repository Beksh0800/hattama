import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import Button from '../../shared/ui/Button';
import PasswordInput from '../../shared/ui/PasswordInput';
import { useAuth } from './AuthContext';
import './auth.css';

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="auth-brand-icon">
            <ShieldCheck size={22} />
          </span>
          <div>
            <strong>{t('app.name')}</strong>
            <span>{t('app.tagline')}</span>
          </div>
        </div>
        <h1>{title}</h1>
        <p className="auth-subtitle">{subtitle}</p>
        {children}
      </div>
    </div>
  );
}

export default function LoginPage() {
  const { t } = useTranslation();
  const { login, noRole, logout, kicked } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email, password);
    } catch (err) {
      setError(t((err as { code?: string })?.code === 'auth/user-disabled' ? 'auth.userDisabled' : 'auth.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title={t('auth.title')} subtitle={t('auth.subtitle')}>
      {kicked && !error && (
        <div className="form-error" role="alert">
          {t('auth.kicked')}
        </div>
      )}
      {noRole && (
        <div className="form-error" role="alert">
          {t('auth.noRole')}{' '}
          <button type="button" className="link-button" onClick={() => void logout()}>
            {t('nav.logout')}
          </button>
        </div>
      )}
      <form className="form" onSubmit={(e) => void submit(e)}>
        <div className="form-group">
          <label className="form-label" htmlFor="email">
            {t('auth.email')}
          </label>
          <input id="email" className="form-input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="password">
            {t('auth.password')}
          </label>
          <PasswordInput id="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <Button type="submit" fullWidth isLoading={busy}>
          {t('auth.submit')}
        </Button>
        <Link to="/forgot" className="link-button auth-link">
          {t('auth.forgot')}
        </Link>
      </form>
    </AuthShell>
  );
}
