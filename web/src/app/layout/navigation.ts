import type { LucideIcon } from 'lucide-react';
import { BarChart3, BookOpen, FileText, Home, Users } from 'lucide-react';
import type { Role } from '@shared/document';

export interface NavItem {
  path: string;
  // Ключ словаря (nav.*)
  labelKey: string;
  icon: LucideIcon;
}

// Меню по ролям. Скрытый пункт — не защита: доступ проверяют rules и функции.
const COMMON: NavItem[] = [
  { path: '/', labelKey: 'nav.home', icon: Home },
  { path: '/documents', labelKey: 'nav.documents', icon: FileText },
  { path: '/results', labelKey: 'nav.results', icon: BarChart3 },
  { path: '/methodology', labelKey: 'nav.methodology', icon: BookOpen },
];

export const NAVIGATION: Record<Role, NavItem[]> = {
  director: [...COMMON, { path: '/users', labelKey: 'nav.users', icon: Users }],
  preparer: COMMON,
  reviewer: COMMON,
};
