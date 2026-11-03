import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router-dom';
import { RefreshCw, WifiOff } from 'lucide-react';
import { useNewVersion, useOnline } from '../../shared/lib/version';
import Header from './Header';
import Sidebar from './Sidebar';
import './MainLayout.css';

// Макет страниц после входа: меню слева, шапка сверху, содержимое — Outlet
export default function MainLayout() {
  const { t } = useTranslation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const outdated = useNewVersion();
  const online = useOnline();
  return (
    <div className="main-layout">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="main-content-wrapper">
        <Header onMenuToggle={() => setSidebarOpen((open) => !open)} />
        <main className="main-content">
          {!online && (
            <div className="notice notice-warning app-banner" role="status">
              <WifiOff size={18} />
              <span>{t('app.offline')}</span>
            </div>
          )}
          {outdated && (
            <div className="notice notice-info app-banner" role="status">
              <RefreshCw size={18} />
              <span>{t('app.newVersion')}</span>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>
                {t('app.reload')}
              </button>
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
