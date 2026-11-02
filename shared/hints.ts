// Автоподсказки для F1–F6: сравнивают текст с расталған брифом и подсвечивают подозрительные места.
// Подсказка — не решение: ошибку в журнал заносит человек.
import type { Brief, FilterCode } from './document';
import { findPii, type PiiKind } from './pii';

export type HintKind =
  | 'pii'
  | 'timeNotInBrief'
  | 'dateNotInBrief'
  | 'factMissing'
  | 'legalRef'
  | 'extraDuty'
  | 'placeholder';

export interface Hint {
  filter: FilterCode;
  kind: HintKind;
  // Фрагмент текста (или факт из брифа для factMissing)
  match: string;
  piiKind?: PiiKind;
  level: 'block' | 'warn';
}

const L = 'A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі';

const MONTHS: RegExp[] = [
  /^(қаңтар|январ)/, /^(ақпан|феврал)/, /^(наурыз|март)/, /^(сәуір|апрел)/, /^(мамыр|ма[йя])/, /^(маусым|июн)/,
  /^(шілде|июл)/, /^(тамыз|август)/, /^(қыркүйек|сентябр)/, /^(қазан|октябр)/, /^(қараша|ноябр)/, /^(желтоқсан|декабр)/,
];

const lower = (s: string) => s.toLocaleLowerCase('kk');

// «14:00», «14.00-де» → «14:00»
function times(text: string): string[] {
  return [...text.matchAll(/(?<![\d.])([01]?\d|2[0-3])[:.]([0-5]\d)(?![\d.]\d)/g)].map((m) => `${Number(m[1])}:${m[2]}`);
}

// «20 қазан», «21-қазанда», «5 октября» → «20-10»
function dates(text: string): { key: string; raw: string }[] {
  const out: { key: string; raw: string }[] = [];
  for (const m of text.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})\\s*-?\\s*([${L}]+)`, 'g'))) {
    const month = MONTHS.findIndex((re) => re.test(lower(m[2])));
    if (month >= 0) out.push({ key: `${Number(m[1])}-${month + 1}`, raw: m[0] });
  }
  return out;
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Основа слова — первые 5 букв: «залы» и «залында», «бағалау» и «бағалауға» совпадают
const stem = (word: string) => lower(word).slice(0, 5);
const words = (text: string) => [...text.matchAll(new RegExp(`[${L}]{4,}`, 'g'))].map((m) => m[0]);

// Служебные слова брифа, которые не обязаны повторяться в тексте
const LABELS = new Set(['тақырып', 'жауапты', 'сағат', 'орны', 'мерзімі', 'тема', 'ответственный', 'время', 'место'].map(stem));

// «бұйрық» без притяжательной формы — это сам документ («Осы бұйрықтың…»); ссылка на чужой акт — «бұйрығына», «№ …»
const LEGAL = new RegExp(
  `№\\s*\\d+|(?<![${L}])(?:бұйрығ|заң|қаулы|бап|бабы|нормативтік|приказ|закон|постановлен|стать)[${L}]*`,
  'i',
);
const DUTY = new RegExp(
  `(?<![${L}])(?:міндетті|міндеттел|тапсыр|орындалсын|орындасын|қамтамасыз етсін|жауапкершілік|обязан|сдать|предоставить)[${L}]*`,
  'i',
);

export function buildHints(brief: Brief, text: string): Hint[] {
  const hints: Hint[] = [];
  const briefText = Object.values(brief).join('\n');
  const briefLower = lower(briefText);

  // F1 — персональные данные
  for (const f of findPii(text)) hints.push({ filter: 'F1', kind: 'pii', match: f.match, piiKind: f.kind, level: f.level });

  // F2 — время и даты, которых нет в брифе
  const briefTimes = new Set(times(briefText));
  for (const t of new Set(times(text))) if (!briefTimes.has(t)) hints.push({ filter: 'F2', kind: 'timeNotInBrief', match: t, level: 'warn' });
  const briefDates = new Set(dates(briefText).map((d) => d.key));
  const seenDates = new Set<string>();
  for (const d of dates(text)) {
    if (briefDates.has(d.key) || seenDates.has(d.key)) continue;
    seenDates.add(d.key);
    hints.push({ filter: 'F2', kind: 'dateNotInBrief', match: d.raw, level: 'warn' });
  }

  // F3 — ссылки на нормативные акты, которых нет в брифе; F6 — обязанности, которых нет в брифе
  for (const s of sentences(text)) {
    const legal = s.match(LEGAL);
    if (legal && !briefLower.includes(lower(legal[0]))) hints.push({ filter: 'F3', kind: 'legalRef', match: s, level: 'warn' });
    const duty = s.match(DUTY);
    // «Адам тексеруі міндетті» — обязательная пометка из промпта, не поручение
    if (duty && !/адам тексеруі міндетті/i.test(s) &&!briefLower.includes(stem(duty[0]))) hints.push({ filter: 'F6', kind: 'extraDuty', match: s, level: 'warn' });
  }

  // Факты брифа, которых нет в тексте: даты/время — F2, остальное (место, тема, ответственный) — F4
  const textTimes = new Set(times(text));
  const textDates = new Set(dates(text).map((d) => d.key));
  const textStems = new Set(words(text).map(stem));
  for (const fact of brief.facts.split(/\n+/).map((f) => f.trim()).filter(Boolean)) {
    const factTimes = times(fact);
    const factDates = dates(fact).map((d) => d.key);
    const missingTime = factTimes.some((t) => !textTimes.has(t)) || factDates.some((d) => !textDates.has(d));
    const content = (fact.includes(':') && !factTimes.length ? fact.slice(fact.indexOf(':') + 1) : fact).replace(/\d+[:.]\d+/g, '');
    const significant = words(content).map(stem).filter((s) => !LABELS.has(s) && !MONTHS.some((re) => re.test(s)));
    const present = significant.filter((s) => textStems.has(s)).length;
    const missingWords = significant.length > 0 && present * 2 < significant.length;
    if (missingTime) hints.push({ filter: 'F2', kind: 'factMissing', match: fact, level: 'warn' });
    else if (missingWords) hints.push({ filter: 'F4', kind: 'factMissing', match: fact, level: 'warn' });
  }

  // F4 — места, которые ИИ попросил уточнить
  for (const m of text.matchAll(/\[(?:НАҚТЫЛАУ КЕРЕК|УТОЧНИТЬ)[^\]]*\]/gi)) hints.push({ filter: 'F4', kind: 'placeholder', match: m[0], level: 'warn' });

  return hints;
}
