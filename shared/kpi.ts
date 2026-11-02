// Өлшеу әдістемесі (материал 01, §9–11): пары «дәстүрлі ↔ хаттама», экономия времени, остаточные ошибки, решение.
import { DOC_TYPES, totalMinutes, type Counts, type DocType, type Minutes, type Mode } from './document';

export interface Measurement {
  qCode: string;
  type: DocType;
  mode: Mode;
  minutes: Minutes;
  // Ошибки после независимой проверки; null — проверки ещё не было
  counts: Counts | null;
  source: 'document' | 'manual';
  ref: string;
}

export interface Pair {
  qCode: string;
  type: DocType;
  traditional?: Measurement;
  protocol?: Measurement;
}

// Q01–Q40: на каждый код по одному измерению каждого режима (берётся первое — список приходит от новых к старым)
export function buildPairs(measurements: Measurement[]): Pair[] {
  const byCode = new Map<string, Pair>();
  for (const m of measurements) {
    const pair = byCode.get(m.qCode) ?? { qCode: m.qCode, type: m.type };
    if (!pair[m.mode]) pair[m.mode] = m;
    byCode.set(m.qCode, pair);
  }
  return [...byCode.values()].sort((a, b) => a.qCode.localeCompare(b.qCode));
}

export interface Summary {
  // Полных пар: у обоих режимов измерены все 5 этапов
  pairs: number;
  traditionalMinutes: number;
  protocolMinutes: number;
  traditionalAvg: number | null;
  protocolAvg: number | null;
  // Уақытты үнемдеу, % = (Tдәст − Tхат) / Tдәст × 100
  savingPct: number | null;
  savedMinutes: number;
  // Остаточные ошибки протокольных документов, прошедших независимую проверку
  protocolCounts: Counts;
  protocolChecked: number;
  // Қалдық қателердің тығыздығы = (C+M+m) / құжат саны × 100
  protocolDensity: number | null;
  traditionalCounts: Counts;
  traditionalChecked: number;
  traditionalDensity: number | null;
}

const zero = (): Counts => ({ C: 0, M: 0, m: 0 });
const add = (a: Counts, b: Counts) => ({ C: a.C + b.C, M: a.M + b.M, m: a.m + b.m });
const sumCounts = (c: Counts) => c.C + c.M + c.m;
const round1 = (n: number) => Math.round(n * 10) / 10;

export function summarize(pairs: Pair[]): Summary {
  let traditionalMinutes = 0;
  let protocolMinutes = 0;
  let complete = 0;
  let protocolCounts = zero();
  let traditionalCounts = zero();
  let protocolChecked = 0;
  let traditionalChecked = 0;
  for (const pair of pairs) {
    const t = pair.traditional && totalMinutes(pair.traditional.minutes);
    const p = pair.protocol && totalMinutes(pair.protocol.minutes);
    if (typeof t !== 'number' || typeof p !== 'number') continue;
    complete++;
    traditionalMinutes += t;
    protocolMinutes += p;
    if (pair.protocol?.counts) {
      protocolCounts = add(protocolCounts, pair.protocol.counts);
      protocolChecked++;
    }
    if (pair.traditional?.counts) {
      traditionalCounts = add(traditionalCounts, pair.traditional.counts);
      traditionalChecked++;
    }
  }
  return {
    pairs: complete,
    traditionalMinutes,
    protocolMinutes,
    traditionalAvg: complete ? round1(traditionalMinutes / complete) : null,
    protocolAvg: complete ? round1(protocolMinutes / complete) : null,
    savingPct: traditionalMinutes > 0 ? round1(((traditionalMinutes - protocolMinutes) / traditionalMinutes) * 100) : null,
    savedMinutes: traditionalMinutes - protocolMinutes,
    protocolCounts,
    protocolChecked,
    protocolDensity: protocolChecked ? round1((sumCounts(protocolCounts) / protocolChecked) * 100) : null,
    traditionalCounts,
    traditionalChecked,
    traditionalDensity: traditionalChecked ? round1((sumCounts(traditionalCounts) / traditionalChecked) * 100) : null,
  };
}

export function summarizeByType(pairs: Pair[]): Record<DocType, Summary> {
  return Object.fromEntries(DOC_TYPES.map((type) => [type, summarize(pairs.filter((p) => p.type === type))])) as Record<
    DocType,
    Summary
  >;
}

// §11: нәтижелерді шешімге айналдыру
export type Decision = 'insufficient' | 'adopt' | 'revise' | 'stop' | 'incident';

export function decide(summary: Summary, piiIncident = false): Decision {
  if (piiIncident) return 'incident';
  if (!summary.pairs || summary.savingPct === null) return 'insufficient';
  if (summary.protocolCounts.C >= 1 || summary.savingPct < 0) return 'stop';
  if (summary.savingPct >= 20) return 'adopt';
  return 'revise';
}

// §10: есептік болжам — НЕ результат, показывается только с пометкой «болжам»
export const FORECAST: { type: DocType; count: number; traditional: number; protocol: number }[] = [
  { type: 'order', count: 10, traditional: 64, protocol: 39 },
  { type: 'letter', count: 10, traditional: 46, protocol: 28 },
  { type: 'notice', count: 10, traditional: 52, protocol: 31 },
  { type: 'agenda', count: 10, traditional: 38, protocol: 24 },
];

export const FORECAST_SCENARIOS = [
  { key: 'cautious', protocolAvg: 39, savingPct: 22 },
  { key: 'base', protocolAvg: 30.5, savingPct: 39 },
  { key: 'high', protocolAvg: 26, savingPct: 48 },
] as const;

// Целевые показатели: C = 0, остаточных ошибок ≤ 2 на 40 документов, экономия ≥ 20 %
export const TARGETS = { critical: 0, residualPer40: 2, savingPct: 20 } as const;

// 1250 мин → «20 сағ 50 мин»
export function formatHours(minutes: number): string {
  const sign = minutes < 0 ? '−' : '';
  const abs = Math.abs(Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${sign}${h ? `${h} сағ` : ''}${h && m ? ' ' : ''}${m || !h ? `${m} мин` : ''}`;
}
