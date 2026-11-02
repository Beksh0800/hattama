import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import Button from '../../shared/ui/Button';
import TemporaryPassword from '../../shared/ui/TemporaryPassword';
import { callable } from '../../firebase';
import { errorKey } from '../documents/api';
import { AuthShell } from './LoginPage';

const bootstrapDirector = callable<{ code: string; email: string; displayName: string }, { email: string; password: string }>('bootstrapDirector');

// /setup — создание первого директора по одноразовому коду (секрет BOOTSTRAP_CODE)
export default function SetupPage() {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ email: string; password: string } | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      setDone(await bootstrapDirector({ code, email, displayName }));
    } catch (err) {
      setError(t(errorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title={t('auth.setupTitle')} subtitle={t('auth.setupSubtitle')}>
      {done ? (
        <div className="form">
          <p className="form-success">{t('auth.setupDone')}</p>
          <TemporaryPassword login={done.email} password={done.password} />
          <Link to="/" className="btn btn-primary btn-full">
            {t('auth.submit')}
          </Link>
        </div>
      ) : (
        <form className="form" onSubmit={(e) => void submit(e)}>
          <div className="form-group">
            <label className="form-label" htmlFor="code">
              {t('auth.setupCode')}
            </label>
            <input id="code" className="form-input" value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="off" />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="name">
              {t('auth.displayName')}
            </label>
            <input id="name" className="form-input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="email">
              {t('auth.email')}
            </label>
            <input id="email" className="form-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <Button type="submit" fullWidth isLoading={busy}>
            {t('auth.setupSubmit')}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
