// Типы, нужные общим UI-компонентам (перенесено из старого проекта)
export type Theme = 'light' | 'dark';

export interface Tab {
  id: string;
  label: string;
  isActive?: boolean;
}
