import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './Page.css';

// Заголовок страницы: название, подзаголовок и кнопки справа
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-header">
      <div className="page-header-text">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </div>
  );
}

// Пусто / загрузка / ошибка — один вид для всех списков
export function PageMessage({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'error' }) {
  return (
    <div className={`page-message page-message-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
}

export function Pagination({ page, pageSize, total, onChange }: PaginationProps) {
  const { t } = useTranslation();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="pagination" aria-label={t('common.pagination')}>
      <button type="button" className="pagination-btn" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label={t('common.previousPage')}>
        <ChevronLeft size={16} />
      </button>
      <span>{t('common.pageOf', { page, pages })}</span>
      <button type="button" className="pagination-btn" disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label={t('common.nextPage')}>
        <ChevronRight size={16} />
      </button>
    </nav>
  );
}
