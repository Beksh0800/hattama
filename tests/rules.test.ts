// Запуск: firebase emulators:exec --only firestore "npm --prefix tests test"
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { addDoc, collection, deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';

let env: RulesTestEnvironment;

const base = {
  code: 'Q-001',
  title: 'Хабарландыру',
  type: 'notice',
  risk: 'green',
  mode: 'protocol',
  qCode: null,
  dataConfirmed: true,
  brief: { purpose: 'a', audience: '', facts: '20 қазан', structure: '', deadline: '' },
  text: 'мәтін',
  aiUsed: false,
  status: 'checking',
  filters: [{}, {}, {}, {}, {}, {}],
  issues: [],
  minutes: [null, null, null, null, null],
  finalCounts: null,
  createdBy: 'prep',
  createdByName: 'P',
  recheckBy: null,
  decidedBy: null,
  decisionNote: '',
  createdAt: '2026-11-02',
  updatedAt: '2026-11-02',
};

const as = (uid: string, role?: string, authTime = 2_000_000_000) => env.authenticatedContext(uid, role ? { role, auth_time: authTime } : { auth_time: authTime }).firestore();

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-zhi',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'documents/d1'), base);
    await setDoc(doc(ctx.firestore(), 'documents/ready'), { ...base, status: 'ready' });
    await setDoc(doc(ctx.firestore(), 'documents/draft'), { ...base, status: 'draft', writers: ['prep'] });
    await setDoc(doc(ctx.firestore(), 'blind/b1'), { code: 'K-AAAA', type: 'notice', text: 'т', experts: ['rev', 'rev2'], submitted: [] });
    await setDoc(doc(ctx.firestore(), 'blind/b1/scores/rev2'), { C: 0, M: 1, m: 0 });
    await setDoc(doc(ctx.firestore(), 'blindKeys/b1'), { docId: 'd1', mode: 'protocol' });
    await setDoc(doc(ctx.firestore(), 'documents/d1/events/e1'), { at: '', uid: 'prep', name: '', role: 'preparer', action: 'created', detail: {} });
  });
});

describe('доступ', () => {
  it('без входа и без роли — ничего не видно', async () => {
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'documents/d1')));
    await assertFails(getDoc(doc(as('x'), 'documents/d1')));
    await assertSucceeds(getDoc(doc(as('prep', 'preparer'), 'documents/d1')));
  });

  it('создавать и удалять документы напрямую нельзя', async () => {
    await assertFails(setDoc(doc(as('dir', 'director'), 'documents/new'), base));
    await assertFails(deleteDoc(doc(as('dir', 'director'), 'documents/d1')));
  });
});

describe('документ', () => {
  it('рабочие поля в работе менять можно', async () => {
    await assertSucceeds(updateDoc(doc(as('prep', 'preparer'), 'documents/d1'), { text: 'жаңа', writers: ['prep'], updatedAt: 'x' }));
  });

  it('кто меняет текст, записывается в авторы; вычеркнуть автора нельзя', async () => {
    const db = as('rev', 'reviewer');
    await assertFails(updateDoc(doc(db, 'documents/draft'), { text: 'жаңа', updatedAt: 'x' }));
    await assertFails(updateDoc(doc(db, 'documents/draft'), { text: 'жаңа', writers: ['rev'], updatedAt: 'x' }));
    await assertSucceeds(updateDoc(doc(db, 'documents/draft'), { text: 'жаңа', writers: ['prep', 'rev'], updatedAt: 'x' }));
    await assertFails(updateDoc(doc(db, 'documents/draft'), { writers: [], updatedAt: 'x' }));
  });

  it('бастамашы: только этапы 0–1 и только в черновике', async () => {
    const db = as('ini', 'initiator');
    await assertSucceeds(updateDoc(doc(db, 'documents/draft'), { brief: { ...base.brief, purpose: 'жаңа мақсат' }, updatedAt: 'x' }));
    await assertFails(updateDoc(doc(db, 'documents/draft'), { text: 'мәтін', writers: ['prep', 'ini'], updatedAt: 'x' }));
    await assertFails(updateDoc(doc(db, 'documents/d1'), { brief: { ...base.brief, purpose: 'жаңа' }, updatedAt: 'x' }));
  });

  it('статус, итог проверки и автора менять нельзя — даже директору', async () => {
    const db = as('dir', 'director');
    await assertFails(updateDoc(doc(db, 'documents/d1'), { status: 'approved' }));
    await assertFails(updateDoc(doc(db, 'documents/d1'), { finalCounts: { C: 0, M: 0, m: 0 } }));
    await assertFails(updateDoc(doc(db, 'documents/d1'), { createdBy: 'dir' }));
    await assertFails(updateDoc(doc(db, 'documents/d1'), { aiUsed: true }));
  });

  it('после передачи на утверждение текст заморожен, хронометраж — нет', async () => {
    const db = as('prep', 'preparer');
    await assertFails(updateDoc(doc(db, 'documents/ready'), { text: 'басқа' }));
    await assertSucceeds(updateDoc(doc(db, 'documents/ready'), { minutes: [5, 10, 8, 4, 2], updatedAt: 'x' }));
  });

  it('F1–F6 можно отметить только от своего имени (иначе обходится независимая проверка)', async () => {
    const db = as('rev', 'reviewer');
    const mark = (by: string | null) => ({ result: by ? 'pass' : null, note: by ? 'тексерілді' : '', by, byName: 'R', at: 'x', textHash: by ? 'h' : null });
    await assertSucceeds(updateDoc(doc(db, 'documents/d1'), { filters: [mark('rev'), {}, {}, {}, {}, {}], updatedAt: 'x' }));
    await assertFails(updateDoc(doc(db, 'documents/d1'), { filters: [mark('rev'), mark('someoneElse'), {}, {}, {}, {}], updatedAt: 'x' }));
    // Сброс проверок (новый текст) разрешён любому
    await assertSucceeds(updateDoc(doc(db, 'documents/d1'), { filters: [mark(null), mark(null), mark(null), mark(null), mark(null), mark(null)], updatedAt: 'x' }));
  });

  it('некорректные значения отклоняются', async () => {
    const db = as('prep', 'preparer');
    await assertFails(updateDoc(doc(db, 'documents/d1'), { risk: 'blue' }));
    await assertFails(updateDoc(doc(db, 'documents/d1'), { filters: [] }));
    await assertFails(updateDoc(doc(db, 'documents/d1'), { qCode: 'X1' }));
  });
});

describe('журнал', () => {
  it('запись только от своего имени и со своей ролью; изменить нельзя', async () => {
    const db = as('rev', 'reviewer');
    const events = collection(db, 'documents/d1/events');
    await assertSucceeds(addDoc(events, { at: 'x', uid: 'rev', name: 'R', role: 'reviewer', action: 'filter', detail: {} }));
    await assertFails(addDoc(events, { at: 'x', uid: 'dir', name: 'R', role: 'reviewer', action: 'filter', detail: {} }));
    await assertFails(addDoc(events, { at: 'x', uid: 'rev', name: 'R', role: 'director', action: 'filter', detail: {} }));
    await assertFails(updateDoc(doc(as('prep', 'preparer'), 'documents/d1/events/e1'), { action: 'x' }));
    await assertFails(deleteDoc(doc(as('dir', 'director'), 'documents/d1/events/e1')));
  });
});

describe('соқыр сараптама', () => {
  it('сарапшы видит только свой текст и свою оценку; кілт — только директор; писать — никто', async () => {
    await assertSucceeds(getDoc(doc(as('rev', 'reviewer'), 'blind/b1')));
    await assertFails(getDoc(doc(as('other', 'reviewer'), 'blind/b1')));
    await assertFails(getDoc(doc(as('rev', 'reviewer'), 'blind/b1/scores/rev2')));
    await assertSucceeds(getDoc(doc(as('rev2', 'reviewer'), 'blind/b1/scores/rev2')));
    await assertFails(getDoc(doc(as('rev', 'reviewer'), 'blindKeys/b1')));
    await assertSucceeds(getDoc(doc(as('dir', 'director'), 'blindKeys/b1')));
    await assertFails(setDoc(doc(as('rev', 'reviewer'), 'blind/b1/scores/rev'), { C: 0, M: 0, m: 0 }));
    await assertFails(updateDoc(doc(as('dir', 'director'), 'blind/b1'), { status: 'agreed' }));
  });
});

describe('бұғаттау', () => {
  it('сессия до отметки revoked сразу теряет доступ; новый вход — работает', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'revoked/prep'), { at: 1_900_000_000 }));
    await assertFails(getDoc(doc(as('prep', 'preparer', 1_800_000_000), 'documents/d1')));
    await assertFails(updateDoc(doc(as('prep', 'preparer', 1_800_000_000), 'documents/d1'), { text: 'x', writers: ['prep'], updatedAt: 'x' }));
    await assertSucceeds(getDoc(doc(as('prep', 'preparer', 2_000_000_000), 'documents/d1')));
    await assertSucceeds(getDoc(doc(as('prep', 'preparer', 1_800_000_000), 'revoked/prep')));
    await assertFails(getDoc(doc(as('rev', 'reviewer'), 'revoked/prep')));
    await assertFails(setDoc(doc(as('dir', 'director'), 'revoked/rev'), { at: 0 }));
  });
});

describe('ИИ и служебные данные', () => {
  it('aiRuns видит только директор, писать не может никто', async () => {
    await assertSucceeds(getDoc(doc(as('dir', 'director'), 'aiRuns/r1')));
    await assertFails(getDoc(doc(as('rev', 'reviewer'), 'aiRuns/r1')));
    await assertFails(setDoc(doc(as('dir', 'director'), 'aiRuns/r1'), { ok: true }));
    await assertFails(setDoc(doc(as('dir', 'director'), 'meta/counter'), { documents: 0 }));
  });

  it('ручной замер — только от своего имени', async () => {
    const m = { qCode: 'Q01', type: 'order', mode: 'traditional', minutes: [1, 2, 3, 4, 5], counts: null, note: '', createdAt: 'x' };
    await assertSucceeds(addDoc(collection(as('rev', 'reviewer'), 'measurements'), { ...m, createdBy: 'rev' }));
    await assertFails(addDoc(collection(as('rev', 'reviewer'), 'measurements'), { ...m, createdBy: 'dir' }));
  });
});
