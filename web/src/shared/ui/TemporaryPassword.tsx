import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './TemporaryPassword.css';

// Временный пароль показывается один раз — сразу после создания или сброса.
// Его передают человеку лично; при первом входе он обязан задать свой.
export default function TemporaryPassword({ login, password }: { login: string; password: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${t('tempPassword.login')}: ${login}\n${t('tempPassword.password')}: ${password}`);
      setCopied(true);
    } catch {
      // буфер обмена недоступен (http, старый браузер) — пароль виден на экране
    }
  };

  return (
    <div className="temp-password" role="status">
      <dl>
        <dt>{t('tempPassword.login')}</dt>
        <dd>{login}</dd>
        <dt>{t('tempPassword.password')}</dt>
        <dd className="temp-password-value">{password}</dd>
      </dl>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copy()}>
        {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? t('common.copied') : t('common.copy')}
      </button>
      <p className="form-hint">{t('tempPassword.warning')}</p>
    </div>
  );
}
