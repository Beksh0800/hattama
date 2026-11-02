// Cloud Functions: всё, что нельзя доверить браузеру — номер документа, смена статуса, вызов ИИ, пользователи.
import { randomInt } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { defineInt, defineSecret, defineString } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import {
  briefIsFilled,
  DOC_TYPES,
  emptyBrief,
  emptyMinutes,
  EDITABLE_STATUSES,
  freshFilters,
  ROLES,
  transition as applyTransition,
  type Action,
  type DocData,
  type DocType,
  type Mode,
  type Risk,
  type Role,
} from '../../shared/document';
import { findPii } from '../../shared/pii';
import { PROMPT_VERSION, SYSTEM_PROMPT, userPrompt } from '../../shared/prompt';
import { SAMPLE_BAD_TEXT, SAMPLE_BRIEF, SAMPLE_TITLE } from '../../shared/sample';
import { callOpenRouter } from './openrouter';

initializeApp();
const db = getFirestore();
setGlobalOptions({ region: 'europe-west1', maxInstances: 10 });

const OPENROUTER_API_KEY = defineSecret('OPENROUTER_API_KEY');
// Одноразовый код для создания первого директора (страница /setup)
const BOOTSTRAP_CODE = defineSecret('BOOTSTRAP_CODE');
const OPENROUTER_MODEL = defineString('OPENROUTER_MODEL', { default: 'openai/gpt-6-luna' });
const OPENROUTER_FALLBACK_MODEL = defineString('OPENROUTER_FALLBACK_MODEL', { default: 'anthropic/claude-haiku-5.5' });
const AI_DAILY_LIMIT = defineInt('AI_DAILY_LIMIT', { default: 40 });

interface Caller {
  uid: string;
  role: Role;
  name: string;
}

function caller(req: CallableRequest): Caller {
  const role = req.auth?.token.role as Role | undefined;
  if (!req.auth || !role || !ROLES.includes(role)) throw new HttpsError('permission-denied', 'noRole');
  return { uid: req.auth.uid, role, name: (req.auth.token.name as string | undefined) ?? req.auth.token.email ?? '' };
}

const requireDirector = (req: CallableRequest) => {
  const c = caller(req);
  if (c.role !== 'director') throw new HttpsError('permission-denied', 'directorOnly');
  return c;
};

const docRef = (id: unknown) => {
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) throw new HttpsError('invalid-argument', 'badId');
  return db.collection('documents').doc(id);
};

function addEvent(tx: Transaction, ref: DocumentReference, who: Caller, action: string, detail: Record<string, unknown> = {}) {
  tx.create(ref.collection('events').doc(), { at: new Date().toISOString(), uid: who.uid, name: who.name, role: who.role, action, detail });
}

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

// ——— Документы ———

// Создание документа: сквозной номер Q-001, Q-002… выдаёт сервер
export const createDocument = onCall(async (req) => {
  const who = caller(req);
  const data = (req.data ?? {}) as Record<string, unknown>;
  const sample = data.sample === true;
  const title = sample ? SAMPLE_TITLE : String(data.title ?? '').trim().slice(0, 200);
  if (!title) throw new HttpsError('invalid-argument', 'titleRequired');
  const qCode = typeof data.qCode === 'string' && /^Q\d{2}$/.test(data.qCode) ? data.qCode : null;
  const ref = db.collection('documents').doc();
  const counter = db.collection('meta').doc('counter');
  await db.runTransaction(async (tx) => {
    const next = ((await tx.get(counter)).data()?.documents ?? 0) + 1;
    const now = new Date().toISOString();
    const doc: DocData = {
      code: `Q-${String(next).padStart(3, '0')}`,
      title,
      type: sample ? 'notice' : pick<DocType>(data.type, DOC_TYPES, 'notice'),
      risk: sample ? 'green' : pick<Risk>(data.risk, ['green', 'yellow', 'red'], 'green'),
      mode: sample ? 'protocol' : pick<Mode>(data.mode, ['protocol', 'traditional'], 'protocol'),
      qCode: sample ? null : qCode,
      dataConfirmed: sample,
      brief: sample ? SAMPLE_BRIEF : emptyBrief(),
      text: sample ? SAMPLE_BAD_TEXT : '',
      aiUsed: false,
      status: 'draft',
      filters: freshFilters(),
      issues: [],
      minutes: emptyMinutes(),
      finalCounts: null,
      createdBy: who.uid,
      createdByName: who.name,
      recheckBy: null,
      decidedBy: null,
      decisionNote: '',
      createdAt: now,
      updatedAt: now,
    };
    tx.set(counter, { documents: next }, { merge: true });
    tx.create(ref, doc);
    addEvent(tx, ref, who, sample ? 'createdSample' : 'created');
  });
  return { id: ref.id };
});

// Смена статуса по правилам методики (shared/document.ts → transition)
export const changeStatus = onCall(async (req) => {
  const who = caller(req);
  const data = (req.data ?? {}) as Record<string, unknown>;
  const action = data.action as Action;
  if (!['startCheck', 'submit', 'recheck', 'approve', 'return', 'stop'].includes(action)) throw new HttpsError('invalid-argument', 'badAction');
  const ref = docRef(data.docId);
  const note = String(data.note ?? '').slice(0, 1000);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'notFound');
    const doc = snap.data() as DocData;
    const result = applyTransition(doc, action, who, { counts: data.counts as DocData['finalCounts'] & object });
    if (!result.ok) throw new HttpsError('failed-precondition', result.error, { blockers: result.blockers ?? [] });
    const update: Record<string, unknown> = { status: result.status, updatedAt: new Date().toISOString() };
    if (action === 'recheck') {
      update.finalCounts = result.finalCounts;
      update.recheckBy = who.uid;
    }
    if (action === 'approve' || action === 'stop' || action === 'return') {
      update.decidedBy = who.uid;
      update.decisionNote = note;
    }
    tx.update(ref, update);
    addEvent(tx, ref, who, action, { from: doc.status, to: result.status, ...(result.finalCounts ? { counts: result.finalCounts } : {}), ...(note ? { note } : {}) });
    return { status: result.status };
  });
});

// ——— ИИ-жоба ———

function almatyDayStart(): string {
  // Сутки считаем по Алматы (UTC+5)
  const now = new Date(Date.now() + 5 * 3600_000);
  now.setUTCHours(0, 0, 0, 0);
  return new Date(now.getTime() - 5 * 3600_000).toISOString();
}

export const generateDraft = onCall({ secrets: [OPENROUTER_API_KEY], timeoutSeconds: 90 }, async (req) => {
  const who = caller(req);
  const data = (req.data ?? {}) as Record<string, unknown>;
  const ref = docRef(data.docId);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'notFound');
  const doc = snap.data() as DocData;

  // Шектеу: ИИ только для разрешённых документов с подтверждённым отсутствием персональных данных
  if (!EDITABLE_STATUSES.includes(doc.status)) throw new HttpsError('failed-precondition', 'notEditable');
  if (doc.mode !== 'protocol') throw new HttpsError('failed-precondition', 'traditionalMode');
  if (doc.risk === 'red') throw new HttpsError('failed-precondition', 'red');
  if (!doc.dataConfirmed) throw new HttpsError('failed-precondition', 'dataNotConfirmed');
  if (!briefIsFilled(doc.brief)) throw new HttpsError('failed-precondition', 'briefEmpty');

  // Персональные данные проверяем на сервере ещё раз: во внешний сервис уходит только то, что прошло проверку
  const outgoing = [doc.title, ...Object.values(doc.brief)].join('\n');
  const findings = findPii(outgoing);
  const blocking = findings.filter((f) => f.level === 'block');
  if (blocking.length) throw new HttpsError('failed-precondition', 'pii', { findings: blocking.map((f) => ({ kind: f.kind, match: f.match })) });
  if (findings.length && data.acknowledgeWarnings !== true) {
    throw new HttpsError('failed-precondition', 'piiWarn', { findings: findings.map((f) => ({ kind: f.kind, match: f.match })) });
  }

  const limit = AI_DAILY_LIMIT.value();
  const used = (await db.collection('aiRuns').where('uid', '==', who.uid).where('at', '>=', almatyDayStart()).count().get()).data().count;
  if (used >= limit) throw new HttpsError('resource-exhausted', 'dailyLimit', { limit });

  const models = [OPENROUTER_MODEL.value(), OPENROUTER_FALLBACK_MODEL.value()].filter(Boolean);
  const started = Date.now();
  const run = { uid: who.uid, docId: ref.id, at: new Date().toISOString(), promptVersion: PROMPT_VERSION, models };
  try {
    const result = await callOpenRouter(OPENROUTER_API_KEY.value(), {
      models,
      system: SYSTEM_PROMPT,
      user: userPrompt(doc.type, doc.title, doc.brief),
      maxTokens: 4000,
    });
    const ms = Date.now() - started;
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(ref);
      if (!EDITABLE_STATUSES.includes((fresh.data() as DocData).status)) throw new HttpsError('failed-precondition', 'notEditable');
      // Новый текст — проверки F1–F6 начинаются заново
      tx.update(ref, { text: result.content, aiUsed: true, filters: freshFilters(), updatedAt: new Date().toISOString() });
      tx.create(db.collection('aiRuns').doc(), { ...run, ok: true, model: result.model, ms, usage: result.usage });
      addEvent(tx, ref, who, 'aiDraft', { model: result.model, promptVersion: PROMPT_VERSION, ms });
    });
    return { text: result.content, model: result.model, ms };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    // Неудачная попытка тоже считается в дневной лимит
    await db.collection('aiRuns').add({ ...run, ok: false, ms: Date.now() - started, error: String(err).slice(0, 300) });
    logger.error('generateDraft failed', { docId: ref.id, error: String(err).slice(0, 300) });
    throw new HttpsError('unavailable', 'aiFailed');
  }
});

// ——— Пользователи (одна школа, регистрации нет: аккаунты создаёт директор) ———

function tempPassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join('');
}

function userInput(data: Record<string, unknown>) {
  const email = String(data.email ?? '').trim().toLowerCase();
  const displayName = String(data.displayName ?? '').trim().slice(0, 100);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError('invalid-argument', 'badEmail');
  if (!displayName) throw new HttpsError('invalid-argument', 'nameRequired');
  return { email, displayName };
}

async function createAccount(email: string, displayName: string, role: Role) {
  const password = tempPassword();
  try {
    const user = await getAuth().createUser({ email, displayName, password });
    await getAuth().setCustomUserClaims(user.uid, { role, mustChangePassword: true });
    return { uid: user.uid, email, password };
  } catch (err) {
    if ((err as { code?: string }).code === 'auth/email-already-exists') throw new HttpsError('already-exists', 'emailTaken');
    throw err;
  }
}

export const createUser = onCall(async (req) => {
  requireDirector(req);
  const data = (req.data ?? {}) as Record<string, unknown>;
  const { email, displayName } = userInput(data);
  const role = pick<Role>(data.role, ROLES, 'preparer');
  return createAccount(email, displayName, role);
});

export const listUsers = onCall(async (req) => {
  requireDirector(req);
  const { users } = await getAuth().listUsers(1000);
  return users.map((u) => ({
    uid: u.uid,
    email: u.email ?? '',
    displayName: u.displayName ?? '',
    role: (u.customClaims?.role as Role | undefined) ?? null,
    disabled: u.disabled,
    lastSignIn: u.metadata.lastSignInTime ?? null,
  }));
});

export const updateUser = onCall(async (req) => {
  const director = requireDirector(req);
  const data = (req.data ?? {}) as Record<string, unknown>;
  const uid = String(data.uid ?? '');
  if (!uid) throw new HttpsError('invalid-argument', 'badId');
  // Директор не может случайно лишить доступа сам себя
  if (uid === director.uid && (data.disabled === true || (data.role && data.role !== 'director'))) throw new HttpsError('failed-precondition', 'selfLockout');
  const user = await getAuth().getUser(uid);
  if (typeof data.disabled === 'boolean') await getAuth().updateUser(uid, { disabled: data.disabled });
  if (data.role) {
    const role = pick<Role>(data.role, ROLES, 'preparer');
    await getAuth().setCustomUserClaims(uid, { ...user.customClaims, role });
    await getAuth().revokeRefreshTokens(uid);
  }
  if (data.resetPassword === true) {
    const password = tempPassword();
    await getAuth().updateUser(uid, { password });
    await getAuth().setCustomUserClaims(uid, { ...(await getAuth().getUser(uid)).customClaims, mustChangePassword: true });
    return { email: user.email, password };
  }
  return { ok: true };
});

// После смены временного пароля снимаем отметку mustChangePassword
export const passwordChanged = onCall(async (req) => {
  const who = caller(req);
  const user = await getAuth().getUser(who.uid);
  await getAuth().setCustomUserClaims(who.uid, { ...user.customClaims, mustChangePassword: false });
  return { ok: true };
});

// Первый директор: работает один раз и только с кодом из Secret Manager
export const bootstrapDirector = onCall({ secrets: [BOOTSTRAP_CODE] }, async (req) => {
  const data = (req.data ?? {}) as Record<string, unknown>;
  const code = String(data.code ?? '');
  if (!code || code !== BOOTSTRAP_CODE.value()) throw new HttpsError('permission-denied', 'badCode');
  const { email, displayName } = userInput(data);
  const flag = db.collection('meta').doc('bootstrap');
  await db.runTransaction(async (tx) => {
    if ((await tx.get(flag)).exists) throw new HttpsError('failed-precondition', 'alreadyDone');
    tx.create(flag, { at: FieldValue.serverTimestamp(), email });
  });
  try {
    return await createAccount(email, displayName, 'director');
  } catch (err) {
    // Аккаунт не создан — разрешаем повторить
    await flag.delete();
    throw err;
  }
});
