import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime } from './datetime';

describe('даты по Алматы', () => {
  // 31 декабря 20:30 UTC — в Алматы (UTC+5) уже 1 января
  const iso = '2026-12-31T20:30:00.000Z';

  it('казахский — свои названия месяцев (в Chrome нет казахских данных дат)', () => {
    expect(formatDate(iso, 'kk')).toBe('1 қаңтар 2027');
    expect(formatDateTime(iso, 'kk')).toBe('1 қаңтар 2027, 01:30');
    expect(formatDate('2026-10-11T06:00:00.000Z', 'kk')).toBe('11 қазан 2026');
    // Неизвестный язык — как казахский (язык по умолчанию)
    expect(formatDate(iso, 'de')).toBe('1 қаңтар 2027');
  });

  it('русский и английский — через Intl, тоже по Алматы', () => {
    expect(formatDate(iso, 'ru')).toBe('1 янв. 2027 г.');
    expect(formatDate(iso, 'en')).toBe('1 Jan 2027');
    expect(formatDateTime(iso, 'ru')).toContain('01:30');
  });
});
