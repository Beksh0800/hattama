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

const as = (uid: string, role?: string) => env.authenticatedContext(uid, role ? { role } : {}).firestore();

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
    await assertSucceeds(updateDoc(doc(as('prep', 'preparer'), 'documents/d1'), { text: 'жаңа', updatedAt: 'x' }));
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
