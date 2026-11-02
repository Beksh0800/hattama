import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AuthProvider, useAuth } from '../features/auth/AuthContext';
import LoginPage from '../features/auth/LoginPage';
import ChangePasswordPage from '../features/auth/ChangePasswordPage';
import SetupPage from '../features/auth/SetupPage';
import { AuthActionPage, ForgotPasswordPage } from '../features/auth/PasswordResetPages';
import DashboardPage from '../features/dashboard/DashboardPage';
import DocumentsPage from '../features/documents/DocumentsPage';
import EditorPage from '../features/documents/EditorPage';
import ProtocolPage from '../features/documents/ProtocolPage';
import ResultsPage from '../features/results/ResultsPage';
import MethodologyPage from '../features/methodology/MethodologyPage';
import UsersPage from '../features/users/UsersPage';
import ReviewPage from '../features/review/ReviewPage';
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
        <Route path="/forgot" element={<ForgotPasswordPage />} />
        <Route path="/auth/action" element={<AuthActionPage />} />
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }

  // Временный пароль — сначала задать свой (ссылку из письма о сбросе открываем и в этом случае)
  if (user.mustChangePassword) {
    return (
      <Routes>
        <Route path="/auth/action" element={<AuthActionPage />} />
        <Route path="*" element={<ChangePasswordPage />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/change-password" element={<ChangePasswordPage />} />
      <Route path="/auth/action" element={<AuthActionPage />} />
      <Route path="/documents/:id/protocol" element={<ProtocolPage />} />
      <Route element={<MainLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="/documents" element={<DocumentsPage />} />
        <Route path="/documents/:id" element={<EditorPage />} />
        <Route path="/results" element={<ResultsPage />} />
        <Route path="/methodology" element={<MethodologyPage />} />
        {(user.role === 'director' || user.role === 'reviewer') && <Route path="/review" element={<ReviewPage />} />}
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
