import { useTranslation } from 'react-i18next';
import { Menu } from 'lucide-react';
import { useAuth } from '../../features/auth/AuthContext';
import { getAvatarColor, getInitials } from '../../shared/lib/avatar';
import './Header.css';

interface HeaderProps {
  onMenuToggle: () => void;
}

// Шапка: кнопка меню на телефоне, имя и роль
export default function Header({ onMenuToggle }: HeaderProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  if (!user) return null;
  const name = user.name;

  return (
    <header className="header">
      <button type="button" className="header-menu-btn" onClick={onMenuToggle} aria-label={t('common.openMenu')}>
        <Menu size={20} />
      </button>

      <div className="header-actions">
        <div className="header-profile">
          <div className="header-profile-info">
            <div className="header-profile-name">{name}</div>
            <div className="header-profile-role">{t(`roles.${user.role}`)}</div>
          </div>
          <div className="header-profile-avatar" style={{ backgroundColor: getAvatarColor(user.uid, user.role) }}>
            {getInitials(name)}
          </div>
        </div>
      </div>
    </header>
  );
}
