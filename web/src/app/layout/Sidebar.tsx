import { NavLink, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../features/auth/AuthContext';
import { getAvatarColor, getInitials } from '../../shared/lib/avatar';
import { NAVIGATION } from './navigation';
import './Sidebar.css';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

// Боковое меню (из natije-ai): логотип, профиль, пункты по роли, смена пароля и выход
export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  if (!user) return null;
  const name = user.name;

  return (
    <>
      <aside className={`sidebar ${isOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-logo">
          <div className="sidebar-logo-icon">
            <ShieldCheck />
          </div>
          <div className="sidebar-logo-text">
            <h1>{t('app.short')}</h1>
            <p>{t('app.official')}</p>
          </div>
        </div>

        <div className="sidebar-profile">
          <div className="sidebar-profile-inner">
            <div className="sidebar-avatar" style={{ backgroundColor: getAvatarColor(user.uid, user.role) }}>
              {getInitials(name)}
            </div>
            <div className="sidebar-profile-info">
              <h3>{name}</h3>
              <p>{t(`roles.${user.role}`)}</p>
            </div>
          </div>
        </div>

        <nav className="sidebar-nav">
          {NAVIGATION[user.role].map(({ path, labelKey, icon: Icon }) => (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              onClick={onClose}
              className={({ isActive }) => `sidebar-nav-item ${isActive ? 'sidebar-nav-item-active' : ''}`}
            >
              <span className="sidebar-nav-icon">
                <Icon size={18} />
              </span>
              <span>{t(labelKey)}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <p className="sidebar-principle">{t('app.tagline')}</p>
          <button
            type="button"
            className="sidebar-quick-btn"
            onClick={() => {
              onClose();
              navigate('/change-password');
            }}
          >
            <span className="sidebar-nav-icon">
              <KeyRound size={18} />
            </span>
            {t('nav.changePassword')}
          </button>
          <button type="button" className="sidebar-quick-btn sidebar-logout" onClick={() => void logout()}>
            <span className="sidebar-nav-icon">
              <LogOut size={18} />
            </span>
            {t('nav.logout')}
          </button>
        </div>
      </aside>

      <div className={`sidebar-overlay ${isOpen ? 'sidebar-overlay-visible' : ''}`} onClick={onClose} aria-hidden="true" />
    </>
  );
}
