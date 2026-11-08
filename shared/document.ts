// Модель документа и правила методики «Жобалау → 6 сүзгі → түзету → бекіту» (материал 01, §3–5).
// Этот файл используют и веб, и Cloud Functions: проверки на сервере те же, что в интерфейсе.

// Материал 01, §3: бастамашы (мақсатты анықтайды), мәтін дайындаушы, сарапшы-тексеруші, директор
export type Role = 'director' | 'initiator' | 'preparer' | 'reviewer';
export const ROLES: readonly Role[] = ['director', 'initiator', 'preparer', 'reviewer'];

// Бұйрық / қызметтік хат / хабарландыру / күн тәртібі
export type DocType = 'order' | 'letter' | 'notice' | 'agenda';
export const DOC_TYPES: readonly DocType[] = ['order', 'letter', 'notice', 'agenda'];

// Рұқсат матрицасы: жасыл — рұқсат, сары — шектеулі, қызыл — тыйым
export type Risk = 'green' | 'yellow' | 'red';

// Дәстүрлі — без ИИ, хаттама — по протоколу с ИИ (для сравнения 40 пар)
export type Mode = 'traditional' | 'protocol';

// draft — этапы 0–2; checking — F1–F6 и түзету; recheck — ждёт независимой проверки;
// ready — передан на утверждение; approved / stopped — итог. Возврат на доработку = снова checking.
export type Status = 'draft' | 'checking' | 'recheck' | 'ready' | 'approved' | 'stopped';

export type Severity = 'C' | 'M' | 'm';
export const SEVERITIES: readonly Severity[] = ['C', 'M', 'm'];

// F1 құпиялық, F2 факт, F3 құқық, F4 нысан, F5 тіл, F6 орындалым
export const FILTER_CODES = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6'] as const;
export type FilterCode = (typeof FILTER_CODES)[number];

export interface FilterCheck {
  result: 'pass' | 'fail' | null;
  // Дәлел: с чем сравнили, что нашли
  note: string;
  by: string | null;
  byName: string | null;
  at: string | null;
  // Хеш текста на момент проверки: если текст потом изменили, проверка недействительна
  textHash: string | null;
}

export interface Issue {
  id: string;
  filter: FilterCode;
  severity: Severity;
  before: string;
  after: string;
  // Растау көзі: бриф, ресми дереккөз, т.б.
  source: string;
  resolved: boolean;
}

export interface Brief {
  purpose: string;
  audience: string;
  // Расталған фактілер — по одному на строку
  facts: string;
  structure: string;
  deadline: string;
}

// Хронометраж: бриф, жазу, тексеру, түзету, бекітуге дайындау. null — не измерено (не то же, что 0).
export const STAGE_KEYS = ['brief', 'write', 'check', 'fix', 'approve'] as const;
export type Minutes = [number | null, number | null, number | null, number | null, number | null];

export interface Counts {
  C: number;
  M: number;
  m: number;
}

export interface DocData {
  code: string;
  title: string;
  type: DocType;
  risk: Risk;
  mode: Mode;
  // Код пары апробации Q01–Q40 (необязательно)
  qCode: string | null;
  dataConfirmed: boolean;
  brief: Brief;
  text: string;
  aiUsed: boolean;
  status: Status;
  filters: FilterCheck[];
  issues: Issue[];
  minutes: Minutes;
  // Қорытынды ақау после независимой проверки
  finalCounts: Counts | null;
  createdBy: string;
  createdByName: string;
  // Кто менял текст (вписывают rules и generateDraft): эти люди не могут делать независимую проверку
  writers?: string[];
  recheckBy: string | null;
  decidedBy: string | null;
  decisionNote: string;
  createdAt: string;
  updatedAt: string;
}

export const emptyBrief = (): Brief => ({ purpose: '', audience: '', facts: '', structure: '', deadline: '' });

export const freshFilters = (): FilterCheck[] =>
  FILTER_CODES.map(() => ({ result: null, note: '', by: null, byName: null, at: null, textHash: null }));

export const emptyMinutes = (): Minutes => [null, null, null, null, null];

// FNV-1a — короткий отпечаток текста, одинаковый в браузере и на сервере
export function textHash(text: string): string {
  let hash = 0x811c9dc5;
  const normalized = text.replace(/\r\n/g, '\n').trim();
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function briefIsFilled(brief: Brief): boolean {
  return !!brief.purpose.trim() && !!brief.facts.trim();
}

// Проверка действительна, только если сделана для текущего текста
export function filterIsCurrent(filter: FilterCheck, text: string): boolean {
  return filter.result !== null && !!filter.note.trim() && filter.textHash === textHash(text);
}

// Почему документ нельзя передать на независимую проверку. Пустой список — можно.
export type Blocker =
  | 'red'
  | 'dataNotConfirmed'
  | 'noText'
  | 'filtersIncomplete'
  | 'filterFailed'
  | 'issuesOpen'
  | 'issuesWithoutSource'
  | 'placeholderLeft';

export function forwardBlockers(doc: Pick<DocData, 'risk' | 'dataConfirmed' | 'text' | 'filters' | 'issues'>): Blocker[] {
  const blockers: Blocker[] = [];
  if (doc.risk === 'red') blockers.push('red');
  if (!doc.dataConfirmed) blockers.push('dataNotConfirmed');
  if (!doc.text.trim()) blockers.push('noText');
  // Этап 4: непроверенное убирают из текста — пометка ЖИ «[НАҚТЫЛАУ КЕРЕК]» не может уйти на подпись
  if (/\[\s*(НАҚТЫЛАУ КЕРЕК|УТОЧНИТЬ)/i.test(doc.text)) blockers.push('placeholderLeft');
  if (doc.filters.length !== FILTER_CODES.length || !doc.filters.every((f) => filterIsCurrent(f, doc.text))) {
    blockers.push('filtersIncomplete');
  } else if (doc.filters.some((f) => f.result === 'fail')) {
    blockers.push('filterFailed');
  }
  if (doc.issues.some((i) => !i.resolved)) blockers.push('issuesOpen');
  if (doc.issues.some((i) => !i.before.trim() || !i.after.trim() || !i.source.trim())) blockers.push('issuesWithoutSource');
  return blockers;
}

export const canForward = (doc: Parameters<typeof forwardBlockers>[0]) => forwardBlockers(doc).length === 0;

// Изменение текста сбрасывает F1–F6: проверять надо то, что пойдёт на подпись
// Правка текста: F1–F6 не стираются, а устаревают (textHash не совпадает → filterIsCurrent = false).
// Человек проверяет каждую заново по новому тексту и подтверждает «Белгілеу»; прежний дәлел остаётся как подсказка.
export function reviseText<T extends Pick<DocData, 'text' | 'filters'>>(doc: T, text: string): T {
  if (text === doc.text) return doc;
  return { ...doc, text };
}

export function totalMinutes(minutes: Minutes): number | null {
  return minutes.every((m) => typeof m === 'number') ? (minutes as number[]).reduce((a, b) => a + b, 0) : null;
}

export function countIssues(issues: Pick<Issue, 'severity'>[]): Counts {
  const counts: Counts = { C: 0, M: 0, m: 0 };
  for (const issue of issues) counts[issue.severity]++;
  return counts;
}

// ——— Переходы статусов (выполняет сервер, функция transition) ———

export type Action = 'startCheck' | 'submit' | 'recheck' | 'approve' | 'return' | 'stop';

export interface Actor {
  uid: string;
  role: Role;
}

export type TransitionError =
  | 'wrongStatus'
  | 'forbiddenRole'
  | 'notIndependent'
  | 'blocked'
  | 'badCounts'
  | 'criticalLeft';

export type TransitionResult =
  | { ok: true; status: Status; finalCounts?: Counts | null }
  | { ok: false; error: TransitionError; blockers?: Blocker[] };

export interface TransitionInput {
  // Для recheck: сколько ошибок нашёл независимый проверяющий в итоговом тексте
  counts?: Counts;
}

const validCounts = (c: unknown): c is Counts =>
  !!c &&
  typeof c === 'object' &&
  SEVERITIES.every((s) => Number.isInteger((c as Record<string, unknown>)[s]) && ((c as Record<string, number>)[s] ?? -1) >= 0);

// Тәуелсіз тексеруші: не создавал документ, не менял текст и не проходил F1–F6
export function isIndependent(doc: Pick<DocData, 'createdBy' | 'writers' | 'filters'>, uid: string): boolean {
  return uid !== doc.createdBy && !(doc.writers ?? []).includes(uid) && !doc.filters.some((f) => f.by === uid);
}

export function transition(doc: DocData, action: Action, actor: Actor, input: TransitionInput = {}): TransitionResult {
  const fail = (error: TransitionError, blockers?: Blocker[]): TransitionResult => ({ ok: false, error, blockers });
  // Бастамашы ставит цель и бриф (этапы 0–1); текст, проверка и решение — не его
  if (actor.role === 'initiator') return fail('forbiddenRole');
  switch (action) {
    case 'startCheck':
      // Текст готов — переходим к F1–F6
      if (doc.status !== 'draft') return fail('wrongStatus');
      if (doc.risk === 'red') return fail('blocked', ['red']);
      if (!doc.dataConfirmed) return fail('blocked', ['dataNotConfirmed']);
      if (!doc.text.trim()) return fail('blocked', ['noText']);
      return { ok: true, status: 'checking' };
    case 'submit': {
      if (doc.status !== 'checking') return fail('wrongStatus');
      const blockers = forwardBlockers(doc);
      return blockers.length ? fail('blocked', blockers) : { ok: true, status: 'recheck' };
    }
    case 'recheck': {
      // Тәуелсіз қайта тексеру: не автор текста и не тот, кто проходил F1–F6
      if (doc.status !== 'recheck') return fail('wrongStatus');
      if (actor.role === 'preparer') return fail('forbiddenRole');
      if (!isIndependent(doc, actor.uid)) return fail('notIndependent');
      if (!validCounts(input.counts)) return fail('badCounts');
      // Критикалық ақау қалса — документ возвращается на түзету
      if (input.counts.C > 0) return { ok: true, status: 'checking', finalCounts: input.counts };
      return { ok: true, status: 'ready', finalCounts: input.counts };
    }
    case 'approve':
      if (doc.status !== 'ready') return fail('wrongStatus');
      if (actor.role !== 'director') return fail('forbiddenRole');
      if (!doc.finalCounts || doc.finalCounts.C > 0) return fail('criticalLeft');
      {
        const blockers = forwardBlockers(doc);
        if (blockers.length) return fail('blocked', blockers);
      }
      return { ok: true, status: 'approved' };
    case 'return':
      if (doc.status !== 'ready' && doc.status !== 'recheck') return fail('wrongStatus');
      if (actor.role === 'preparer') return fail('forbiddenRole');
      return { ok: true, status: 'checking' };
    case 'stop':
      if (doc.status === 'approved' || doc.status === 'stopped') return fail('wrongStatus');
      if (actor.role !== 'director') return fail('forbiddenRole');
      return { ok: true, status: 'stopped' };
  }
}

// В каких статусах текст и проверку можно редактировать
export const EDITABLE_STATUSES: readonly Status[] = ['draft', 'checking'];
