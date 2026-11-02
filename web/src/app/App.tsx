import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AuthProvider, useAuth } from '../features/auth/AuthContext';
import LoginPage from '../features/auth/LoginPage';
import ChangePasswordPage from '../features/auth/ChangePasswordPage';
import SetupPage from '../features/auth/SetupPage';
import DashboardPage from '../features/dashboard/DashboardPage';
import DocumentsPage from '../features/documents/DocumentsPage';
import EditorPage from '../features/documents/EditorPage';
import ProtocolPage from '../features/documents/ProtocolPage';
import ResultsPage from '../features/results/ResultsPage';
import MethodologyPage from '../features/methodology/MethodologyPage';
import UsersPage from '../features/users/UsersPage';
import { ThemeProvider } from '../shared/contexts/ThemeContext';
import { ToastProvider } from '../shared/contexts/ToastContext';
import MainLayout from './layout/MainLayout';

function AppRoutes() {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  if (loading) return <div className="app-loading">{t('common.loading')}</div>;

  if (!user) {
    return (
      <Routes>
        <Route path="/setup" element={<SetupPage />} />
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }

  // Временный пароль — сначала задать свой
  if (user.mustChangePassword) return <ChangePasswordPage />;

  return (
    <Routes>
      <Route path="/change-password" element={<ChangePasswordPage />} />
      <Route path="/documents/:id/protocol" element={<ProtocolPage />} />
      <Route element={<MainLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="/documents" element={<DocumentsPage />} />
        <Route path="/documents/:id" element={<EditorPage />} />
        <Route path="/results" element={<ResultsPage />} />
        <Route path="/methodology" element={<MethodologyPage />} />
        {user.role === 'director' && <Route path="/users" element={<UsersPage />} />}
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
