// Несохранённый ввод не теряется: копия лежит в localStorage, пока не совпадёт с тем, что на сервере.
// Переживает перезагрузку, закрытие вкладки, переход между этапами и обрыв интернета.
import { useCallback, useEffect, useRef, useState } from 'react';

const PREFIX = 'hattama:draft:';
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

interface Stored<T> {
  base: T;
  value: T;
}

function read<T>(key: string): Stored<T> | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as Stored<T>) : null;
  } catch {
    return null;
  }
}

// Общий компьютер в учительской: при выходе черновики не оставляем
export function clearDrafts() {
  Object.keys(localStorage)
    .filter((k) => k.startsWith(PREFIX))
    .forEach((k) => localStorage.removeItem(k));
}

// Сколько форм сейчас с несохранёнными правками — для предупреждения при закрытии вкладки
let dirtyForms = 0;
const onBeforeUnload = (e: BeforeUnloadEvent) => {
  if (dirtyForms > 0) e.preventDefault();
};
if (typeof window !== 'undefined') window.addEventListener('beforeunload', onBeforeUnload);
export const hasUnsaved = () => dirtyForms > 0;

/**
 * key — уникально для пользователя, документа и поля (null — без сохранения на устройстве).
 * Черновик восстанавливается, только если на сервере с тех пор ничего не поменялось (base совпадает).
 * Пока пользователь не правил, новые данные с сервера подхватываются сами.
 */
export function useDraft<T>(key: string | null, server: T) {
  const [state, setState] = useState(() => {
    const stored = key ? read<T>(key) : null;
    if (stored && same(stored.base, server) && !same(stored.value, server)) return { value: stored.value, base: server, restored: true };
    if (key) localStorage.removeItem(PREFIX + key);
    return { value: server, base: server, restored: false };
  });

  // Сервер изменился: если правок нет — берём новое значение, иначе оставляем ввод пользователя
  const serverJson = JSON.stringify(server);
  useEffect(() => {
    setState((s) => (same(s.base, server) ? s : same(s.value, s.base) ? { value: server, base: server, restored: false } : { ...s, base: server }));
    // server сравниваем по содержимому, а не по ссылке: снимок Firestore каждый раз даёт новый объект
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverJson]);

  const dirty = !same(state.value, server);

  useEffect(() => {
    if (!key) return;
    if (dirty) localStorage.setItem(PREFIX + key, JSON.stringify({ base: state.base, value: state.value }));
    else localStorage.removeItem(PREFIX + key);
  }, [key, dirty, state.base, state.value]);

  const counted = useRef(false);
  useEffect(() => {
    if (dirty === counted.current) return;
    counted.current = dirty;
    dirtyForms += dirty ? 1 : -1;
  }, [dirty]);
  useEffect(
    () => () => {
      if (counted.current) dirtyForms -= 1;
    },
    [],
  );

  const set = useCallback((value: T | ((prev: T) => T)) => {
    setState((s) => ({ ...s, value: typeof value === 'function' ? (value as (prev: T) => T)(s.value) : value, restored: s.restored }));
  }, []);

  return { value: state.value, set, dirty, restored: state.restored && dirty };
}
