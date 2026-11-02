type Locale = 'kk' | 'ru' | 'en';

// Время в базе — UTC, показываем по Алматы на языке интерфейса.
const TIME_ZONE = 'Asia/Almaty';
const INTL_LOCALE: Record<Exclude<Locale, 'kk'>, string> = { ru: 'ru-RU', en: 'en-GB' };

// В Chrome нет казахских данных дат (вместо «11 қазан 2026» выходит «2026 M10 11») —
// для казахского собираем дату сами.
const KK_MONTHS = ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'];

// День, месяц, год, часы и минуты по Алматы
function almatyParts(date: Date): Record<'day' | 'month' | 'year' | 'hour' | 'minute', string> {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  return { day: get('day'), month: get('month'), year: get('year'), hour: get('hour'), minute: get('minute') };
}

function kkDate(date: Date): string {
  const { day, month, year } = almatyParts(date);
  return `${Number(day)} ${KK_MONTHS[Number(month) - 1]} ${year}`;
}

function intlLocale(language: string): string | null {
  return language === 'ru' || language === 'en' ? INTL_LOCALE[language] : null;
}

// Язык по умолчанию — казахский
export function formatDate(iso: string, language: string): string {
  const date = new Date(iso);
  const locale = intlLocale(language);
  if (!locale) return kkDate(date);
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: TIME_ZONE }).format(date);
}

export function formatDateTime(iso: string, language: string): string {
  const date = new Date(iso);
  const locale = intlLocale(language);
  if (!locale) {
    const { hour, minute } = almatyParts(date);
    return `${kkDate(date)}, ${hour}:${minute}`;
  }
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE }).format(date);
}
