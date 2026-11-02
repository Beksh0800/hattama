import { useEffect, useState } from 'react';
import { addDoc, arrayUnion, collection, doc, limit, onSnapshot, orderBy, query, updateDoc } from 'firebase/firestore';
import type { Action, Counts, DocData, DocType, Mode, Risk } from '@shared/document';
import type { Measurement } from '@shared/kpi';
import { callable, db } from '../../firebase';
import type { User } from '../auth/AuthContext';

export type Doc = DocData & { id: string };

export interface DocEvent {
  id: string;
  at: string;
  uid: string;
  name: string;
  role: string;
  action: string;
  detail: Record<string, unknown>;
}

interface Live<T> {
  data: T;
  loading: boolean;
  error: boolean;
}

export function useDocuments(): Live<Doc[]> {
  const [state, setState] = useState<Live<Doc[]>>({ data: [], loading: true, error: false });
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, 'documents'), orderBy('updatedAt', 'desc'), limit(500)),
        (snap) => setState({ data: snap.docs.map((d) => ({ ...(d.data() as DocData), id: d.id })), loading: false, error: false }),
        () => setState((s) => ({ ...s, loading: false, error: true })),
      ),
    [],
  );
  return state;
}

export function useDocument(id: string | undefined): Live<Doc | null> {
  const [state, setState] = useState<Live<Doc | null>>({ data: null, loading: true, error: false });
  useEffect(() => {
    if (!id) return;
    return onSnapshot(
      doc(db, 'documents', id),
      (snap) => setState({ data: snap.exists() ? { ...(snap.data() as DocData), id: snap.id } : null, loading: false, error: false }),
      () => setState({ data: null, loading: false, error: true }),
    );
  }, [id]);
  return state;
}

export function useEvents(id: string | undefined): DocEvent[] {
  const [events, setEvents] = useState<DocEvent[]>([]);
  useEffect(() => {
    if (!id) return;
    return onSnapshot(query(collection(db, 'documents', id, 'events'), orderBy('at', 'desc')), (snap) =>
      setEvents(snap.docs.map((d) => ({ ...(d.data() as Omit<DocEvent, 'id'>), id: d.id }))),
    );
  }, [id]);
  return events;
}

// Поля, которые клиент может менять сам (см. firestore.rules)
export type WorkPatch = Partial<Pick<DocData, 'title' | 'type' | 'risk' | 'mode' | 'qCode' | 'dataConfirmed' | 'brief' | 'text' | 'filters' | 'issues' | 'minutes'>>;

export async function saveWork(id: string, patch: WorkPatch) {
  await updateDoc(doc(db, 'documents', id), { ...patch, updatedAt: new Date().toISOString() });
}

// Правка текста: автор попадает в writers и потом не может быть независимым проверяющим (firestore.rules → writersOk)
export async function saveText(id: string, uid: string, patch: Pick<DocData, 'text' | 'filters'>) {
  await updateDoc(doc(db, 'documents', id), { ...patch, writers: arrayUnion(uid), updatedAt: new Date().toISOString() });
}

export async function addEvent(id: string, user: User, action: string, detail: Record<string, unknown> = {}) {
  await addDoc(collection(db, 'documents', id, 'events'), {
    at: new Date().toISOString(),
    uid: user.uid,
    name: user.name,
    role: user.role,
    action,
    detail,
  });
}

export const createDocument = callable<
  { title?: string; type?: DocType; risk?: Risk; mode?: Mode; qCode?: string | null; sample?: boolean },
  { id: string }
>('createDocument');

export const changeStatus = callable<{ docId: string; action: Action; counts?: Counts; note?: string }, { status: string }>('changeStatus');

export const generateDraft = callable<{ docId: string; acknowledgeWarnings?: boolean }, { text: string; model: string; ms: number }>(
  'generateDraft',
);

// ——— Ручные замеры для 40 пар ———

export interface ManualMeasurement {
  id: string;
  qCode: string;
  type: DocType;
  mode: Mode;
  minutes: Measurement['minutes'];
  counts: Counts | null;
  note: string;
  createdBy: string;
  createdAt: string;
}

export function useMeasurements(): ManualMeasurement[] {
  const [items, setItems] = useState<ManualMeasurement[]>([]);
  useEffect(
    () =>
      onSnapshot(query(collection(db, 'measurements'), orderBy('createdAt', 'desc')), (snap) =>
        setItems(snap.docs.map((d) => ({ ...(d.data() as Omit<ManualMeasurement, 'id'>), id: d.id }))),
      ),
    [],
  );
  return items;
}

export async function addMeasurement(user: User, m: Omit<ManualMeasurement, 'id' | 'createdBy' | 'createdAt'>) {
  await addDoc(collection(db, 'measurements'), { ...m, createdBy: user.uid, createdAt: new Date().toISOString() });
}

// Ошибка функции → ключ словаря errors.* (функции отдают код в message; SDK дописывает « [403]»)
export function errorKey(err: unknown): string {
  const code = /^([a-zA-Z]+)(?: \[\d+\])?$/.exec((err as { message?: string })?.message ?? '')?.[1];
  return code ? `errors.${code}` : 'errors.generic';
}

export function errorDetails<T = unknown>(err: unknown): T | undefined {
  return (err as { details?: T })?.details;
}
