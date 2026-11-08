import { describe, expect, it } from 'vitest';
import {
  canForward,
  emptyMinutes,
  forwardBlockers,
  freshFilters,
  reviseText,
  textHash,
  totalMinutes,
  transition,
  type DocData,
  type FilterCheck,
} from './document';
import { buildHints } from './hints';
import { findPii, hasBlockingPii } from './pii';
import { buildPairs, decide, FORECAST, summarize, weeklyKpi, weekStart, type Measurement } from './kpi';
import { SAMPLE_BAD_TEXT, SAMPLE_BRIEF, SAMPLE_GOOD_TEXT } from './sample';

const passed = (text: string, by = 'rev'): FilterCheck[] =>
  freshFilters().map(() => ({ result: 'pass', note: 'брифпен салыстырылды', by, byName: by, at: '2026-11-02', textHash: textHash(text) }));

function doc(over: Partial<DocData> = {}): DocData {
  const text = over.text ?? SAMPLE_GOOD_TEXT;
  return {
    code: 'Q-001',
    title: 't',
    type: 'notice',
    risk: 'green',
    mode: 'protocol',
    qCode: null,
    dataConfirmed: true,
    brief: SAMPLE_BRIEF,
    text,
    aiUsed: true,
    status: 'checking',
    filters: passed(text),
    issues: [],
    minutes: emptyMinutes(),
    finalCounts: null,
    createdBy: 'prep',
    createdByName: 'P',
    recheckBy: null,
    decidedBy: null,
    decisionNote: '',
    createdAt: '',
    updatedAt: '',
    ...over,
  };
}

describe('допуск к утверждению', () => {
  it('проверенный документ без ошибок можно передать', () => {
    expect(canForward(doc())).toBe(true);
  });

  it('красная категория, неподтверждённые данные, пустой текст — нельзя', () => {
    expect(forwardBlockers(doc({ risk: 'red' }))).toContain('red');
    expect(forwardBlockers(doc({ dataConfirmed: false }))).toContain('dataNotConfirmed');
    expect(forwardBlockers(doc({ text: ' ', filters: passed(' ') }))).toContain('noText');
  });

  it('проверка F1–F6 без дәлел или по старому тексту не засчитывается', () => {
    const noNote = passed(SAMPLE_GOOD_TEXT).map((f, i) => (i === 2 ? { ...f, note: '' } : f));
    expect(forwardBlockers(doc({ filters: noNote }))).toContain('filtersIncomplete');
    expect(forwardBlockers(doc({ filters: passed('басқа мәтін') }))).toContain('filtersIncomplete');
  });

  it('открытая ошибка или ошибка без источника — нельзя', () => {
    const issue = { id: '1', filter: 'F2' as const, severity: 'M' as const, before: 'a', after: 'b', source: 'бриф', resolved: false };
    expect(forwardBlockers(doc({ issues: [issue] }))).toContain('issuesOpen');
    expect(forwardBlockers(doc({ issues: [{ ...issue, resolved: true, source: '' }] }))).toContain('issuesWithoutSource');
  });

  it('пометка ЖИ [НАҚТЫЛАУ КЕРЕК] в тексте — нельзя', () => {
    const text = `${SAMPLE_GOOD_TEXT} Орны: [НАҚТЫЛАУ КЕРЕК].`;
    expect(forwardBlockers(doc({ text, filters: passed(text) }))).toEqual(['placeholderLeft']);
  });

  it('после правки текста F1–F6 устаревают и не засчитываются, пока их не подтвердят заново', () => {
    const d = doc();
    const revised = reviseText(d, d.text + ' Қосымша сөйлем.');
    expect(revised.filters.map((f) => f.result)).toEqual(d.filters.map((f) => f.result));
    expect(forwardBlockers(revised)).toContain('filtersIncomplete');
    expect(reviseText(d, d.text)).toBe(d);
  });
});

describe('переходы статусов', () => {
  const director = { uid: 'dir', role: 'director' as const };
  const reviewer = { uid: 'rev2', role: 'reviewer' as const };

  it('независимую проверку не может делать автор или тот, кто проходил F1–F6', () => {
    const d = doc({ status: 'recheck' });
    expect(transition(d, 'recheck', { uid: 'prep', role: 'director' }, { counts: { C: 0, M: 0, m: 0 } })).toMatchObject({ error: 'notIndependent' });
    expect(transition(d, 'recheck', { uid: 'rev', role: 'reviewer' }, { counts: { C: 0, M: 0, m: 0 } })).toMatchObject({ error: 'notIndependent' });
    expect(transition(d, 'recheck', reviewer, { counts: { C: 0, M: 1, m: 0 } })).toEqual({ ok: true, status: 'ready', finalCounts: { C: 0, M: 1, m: 0 } });
  });

  it('кто правил текст — тоже не независимый', () => {
    const d = doc({ status: 'recheck', writers: ['rev2'] });
    expect(transition(d, 'recheck', reviewer, { counts: { C: 0, M: 0, m: 0 } })).toMatchObject({ error: 'notIndependent' });
  });

  it('бастамашы не меняет статусы', () => {
    const ini = { uid: 'ini', role: 'initiator' as const };
    expect(transition(doc({ status: 'draft' }), 'startCheck', ini)).toMatchObject({ error: 'forbiddenRole' });
    expect(transition(doc({ status: 'recheck' }), 'recheck', ini, { counts: { C: 0, M: 0, m: 0 } })).toMatchObject({ error: 'forbiddenRole' });
  });

  it('критическая ошибка при перепроверке возвращает документ на түзету', () => {
    const r = transition(doc({ status: 'recheck' }), 'recheck', reviewer, { counts: { C: 1, M: 0, m: 0 } });
    expect(r).toMatchObject({ ok: true, status: 'checking' });
  });

  it('утверждает только директор и только при C = 0', () => {
    const ready = doc({ status: 'ready', finalCounts: { C: 0, M: 0, m: 1 } });
    expect(transition(ready, 'approve', reviewer)).toMatchObject({ error: 'forbiddenRole' });
    expect(transition(ready, 'approve', director)).toEqual({ ok: true, status: 'approved' });
    expect(transition({ ...ready, finalCounts: { C: 1, M: 0, m: 0 } }, 'approve', director)).toMatchObject({ error: 'criticalLeft' });
  });

  it('передать на перепроверку с открытыми ошибками нельзя', () => {
    const issue = { id: '1', filter: 'F3' as const, severity: 'C' as const, before: '№ 999', after: 'алынды', source: 'бриф', resolved: false };
    expect(transition(doc({ issues: [issue] }), 'submit', reviewer)).toMatchObject({ error: 'blocked', blockers: ['issuesOpen'] });
  });
});

describe('автоподсказки на учебном примере', () => {
  const hints = buildHints(SAMPLE_BRIEF, SAMPLE_BAD_TEXT);
  const has = (filter: string, kind: string, part?: string) =>
    hints.some((h) => h.filter === filter && h.kind === kind && (!part || h.match.includes(part)));

  it('находит все 4 намеренные ошибки', () => {
    expect(has('F2', 'timeNotInBrief', '14:00')).toBe(true);
    expect(has('F2', 'dateNotInBrief', '21')).toBe(true);
    expect(has('F6', 'extraDuty', 'міндетті')).toBe(true);
    expect(has('F3', 'legalRef', '№ 999')).toBe(true);
    expect(has('F4', 'factMissing', 'Мәжіліс залы')).toBe(true);
  });

  it('исправленный текст подсказок не вызывает', () => {
    expect(buildHints(SAMPLE_BRIEF, SAMPLE_GOOD_TEXT + '\n\nАдам тексеруі міндетті.')).toEqual([]);
  });
});

describe('персональные данные', () => {
  it('ЖСН, телефон, email, карта блокируют отправку', () => {
    expect(findPii('ЖСН 990101300123').map((f) => f.kind)).toEqual(['iin']);
    expect(findPii('тел: +7 (701) 123-45-67').map((f) => f.kind)).toEqual(['phone']);
    expect(findPii('8 701 123 45 67').map((f) => f.kind)).toEqual(['phone']);
    expect(findPii('a.b@mail.kz').map((f) => f.kind)).toEqual(['email']);
    expect(findPii('4400 4301 2345 6789').map((f) => f.kind)).toEqual(['card']);
    expect(hasBlockingPii('ЖСН 990101300123')).toBe(true);
  });

  it('фамилия и здоровье — предупреждение', () => {
    expect(findPii('Ахметов Серік').map((f) => [f.kind, f.level])).toEqual([['personName', 'warn']]);
    expect(findPii('оқушының денсаулығы туралы').map((f) => f.kind)).toEqual(['sensitive']);
  });

  it('даты, время, номера кабинетов не считаются персональными данными', () => {
    expect(findPii(SAMPLE_BAD_TEXT + ' ' + SAMPLE_GOOD_TEXT + ' 2026 жылғы 20 қазан, 15:00, 204 кабинет')).toEqual([]);
  });
});

describe('KPI', () => {
  it('апталық панель: неделя по Алматы, средние и үнем по режимам', () => {
    expect(weekStart('2026-11-04T10:00:00Z')).toBe('2026-11-02');
    // Вс 08.11 20:00 UTC — это уже понедельник 09.11 в Алматы
    expect(weekStart('2026-11-08T20:00:00Z')).toBe('2026-11-09');
    const m = (mode: 'traditional' | 'protocol', t: number, at: string): Measurement => ({
      qCode: 'Q01', type: 'notice', mode, minutes: [t, 0, 0, 0, 0], counts: mode === 'protocol' ? { C: 0, M: 0, m: 1 } : null, source: 'manual', ref: '', at,
    });
    const rows = weeklyKpi([m('traditional', 50, '2026-11-03T09:00:00Z'), m('protocol', 30, '2026-11-05T09:00:00Z'), m('protocol', 20, '2026-11-10T09:00:00Z')]);
    expect(rows.map((r) => r.week)).toEqual(['2026-11-02', '2026-11-09']);
    expect(rows[0]).toMatchObject({ savingPct: 40, traditional: { docs: 1, avg: 50 }, protocol: { docs: 1, avg: 30, checked: 1 } });
    expect(rows[1]!.savingPct).toBeNull();
  });

  it('прогноз 01 §10: 50,0 → 30,5 мин, −39 %, 780 мин', () => {
    const ms: Measurement[] = FORECAST.flatMap((row) =>
      Array.from({ length: row.count }, (_, i) => {
        const qCode = `${row.type}-${i}`;
        const at = (t: number): Measurement['minutes'] => [t, 0, 0, 0, 0];
        return [
          { qCode, type: row.type, mode: 'traditional' as const, minutes: at(row.traditional), counts: null, source: 'manual' as const, ref: '' },
          { qCode, type: row.type, mode: 'protocol' as const, minutes: at(row.protocol), counts: { C: 0, M: 0, m: 0 }, source: 'manual' as const, ref: '' },
        ];
      }),
    ).flat();
    const s = summarize(buildPairs(ms));
    expect(s.pairs).toBe(40);
    expect(s.traditionalAvg).toBe(50);
    expect(s.protocolAvg).toBe(30.5);
    expect(s.savingPct).toBe(39);
    expect(s.savedMinutes).toBe(780);
    expect(s.protocolDensity).toBe(0);
    expect(decide(s)).toBe('adopt');
  });

  it('незамеренный этап — пара не считается; C ≥ 1 — стоп', () => {
    expect(totalMinutes([1, null, 0, 0, 0])).toBeNull();
    const pair = (counts: { C: number; M: number; m: number }): Measurement[] => [
      { qCode: 'Q01', type: 'order', mode: 'traditional', minutes: [10, 10, 10, 10, 10], counts: null, source: 'manual', ref: '' },
      { qCode: 'Q01', type: 'order', mode: 'protocol', minutes: [6, 5, 10, 10, 10], counts,source: 'manual', ref: '' },
    ];
    expect(decide(summarize(buildPairs(pair({ C: 1, M: 0, m: 0 }))))).toBe('stop');
    expect(decide(summarize(buildPairs(pair({ C: 0, M: 0, m: 0 }))))).toBe('revise');
    expect(decide(summarize([]))).toBe('insufficient');
    expect(decide(summarize([]), true)).toBe('incident');
  });
});
