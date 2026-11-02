import type { LucideIcon } from 'lucide-react';
import { BarChart3, BookOpen, FileText, Home, Scale, Users } from 'lucide-react';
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

const REVIEW: NavItem = { path: '/review', labelKey: 'nav.review', icon: Scale };

export const NAVIGATION: Record<Role, NavItem[]> = {
  director: [...COMMON.slice(0, 3), REVIEW, ...COMMON.slice(3), { path: '/users', labelKey: 'nav.users', icon: Users }],
  initiator: COMMON,
  preparer: COMMON,
  reviewer: [...COMMON.slice(0, 3), REVIEW, ...COMMON.slice(3)],
};
