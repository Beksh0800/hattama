// Поиск персональных и закрытых данных (сүзгі F1). Эвристика, не гарантия обезличивания:
// «block» — точно нельзя отправлять во внешний ИИ, «warn» — человек должен проверить сам.

export type PiiKind = 'iin' | 'phone' | 'email' | 'card' | 'address' | 'personName' | 'sensitive';

export interface PiiFinding {
  kind: PiiKind;
  match: string;
  index: number;
  level: 'block' | 'warn';
}

interface Rule {
  kind: PiiKind;
  level: 'block' | 'warn';
  pattern: RegExp;
}

// Буквы кириллицы с казахскими, чтобы границы слов работали без \b (он понимает только латиницу)
const L = 'A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі';

const RULES: Rule[] = [
  // ЖСН/БСН — 12 цифр подряд
  { kind: 'iin', level: 'block', pattern: /(?<!\d)\d{12}(?!\d)/g },
  // Номер карты — 16 цифр, можно с пробелами/дефисами
  { kind: 'card', level: 'block', pattern: /(?<!\d)(?:\d{4}[\s-]?){3}\d{4}(?!\d)/g },
  // Телефон: +7 / 8, затем 10 цифр с любыми разделителями
  { kind: 'phone', level: 'block', pattern: /(?:\+7|(?<!\d)8)[\s\-()]*\d{3}[\s\-()]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?!\d)/g },
  { kind: 'email', level: 'block', pattern: /[\w.+-]+@[\w-]+\.[\w.-]+/g },
  // Адрес: «көшесі 5», «ул. Абая, 10», «пәтер 12», «кв. 3»
  {
    kind: 'address',
    level: 'warn',
    pattern: new RegExp(`(?<![${L}])(?:көшесі|даңғылы|ул\\.|улица|пр\\.|проспект|пәтер|кв\\.|үй)\\s*[${L}\\s,.]{0,20}\\d+`, 'gi'),
  },
  // Фамилия по казахским/русским окончаниям: «Ахметов», «Серікқызы», «Иванова»
  {
    kind: 'personName',
    level: 'warn',
    pattern: new RegExp(`(?<![${L}])[А-ЯЁӘҒҚҢӨҰҮҺІ][${L}]{2,}(?:ов|ова|ев|ева|ин|ина|ұлы|улы|қызы|кызы|ский|ская)(?![${L}])`, 'g'),
  },
  // Чувствительные темы: здоровье, оценки, дисциплина, пароли
  {
    kind: 'sensitive',
    level: 'warn',
    pattern: new RegExp(
      `(?<![${L}])(?:диагноз|денсаулығ|ауру|мүгедек|инвалид|здоровь|бағасы|оценк|пароль|құпия сөз|тәртіп бұзу|жеке іс|личное дело)[${L}]*`,
      'gi',
    ),
  },
];

export function findPii(text: string): PiiFinding[] {
  const findings: PiiFinding[] = [];
  for (const rule of RULES) {
    for (const m of text.matchAll(rule.pattern)) {
      const index = m.index ?? 0;
      // Номер карты содержит 12 цифр подряд не всегда, но ЖСН может попасть внутрь карты — не дублируем
      if (findings.some((f) => index >= f.index && index < f.index + f.match.length)) continue;
      findings.push({ kind: rule.kind, match: m[0].trim(), index, level: rule.level });
    }
  }
  return findings.sort((a, b) => a.index - b.index);
}

export const hasBlockingPii = (text: string) => findPii(text).some((f) => f.level === 'block');
