import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { onIdTokenChanged, signInWithEmailAndPassword, signOut, type User as FirebaseUser } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import type { Role } from '@shared/document';
import { ROLES } from '@shared/document';
import { auth, db } from '../../firebase';
import { clearDrafts } from '../../shared/lib/draft';

export interface User {
  uid: string;
  email: string;
  name: string;
  role: Role;
  mustChangePassword: boolean;
  // Время входа (сек): сравнивается с отметкой revoked/{uid}
  authTime: number;
}

interface AuthState {
  user: User | null;
  // Вошёл, но роли нет (аккаунт не выдан директором) — доступа к данным не будет
  noRole: boolean;
  loading: boolean;
  // Директор заблокировал или сменил роль — сессию закрыли, на экране входа объясняем почему
  kicked: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  // После смены роли или пароля — перечитать claims
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

async function toUser(fb: FirebaseUser, force = false): Promise<User | null> {
  const { claims } = await fb.getIdTokenResult(force);
  const role = claims.role as Role | undefined;
  if (!role || !ROLES.includes(role)) return null;
  return {
    uid: fb.uid,
    email: fb.email ?? '',
    name: fb.displayName || fb.email || '',
    role,
    mustChangePassword: claims.mustChangePassword === true,
    authTime: Number(claims.auth_time ?? 0),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [noRole, setNoRole] = useState(false);
  const [loading, setLoading] = useState(true);
  const [kicked, setKicked] = useState(false);

  useEffect(
    () =>
      onIdTokenChanged(auth, async (fb) => {
        const next = fb ? await toUser(fb) : null;
        setUser(next);
        setNoRole(!!fb && !next);
        setLoading(false);
      }),
    [],
  );

  // Отметку ставит updateUser; правила Firestore и функции отказывают сразу, а здесь — выходим из сессии
  const uid = user?.uid;
  const authTime = user?.authTime;
  useEffect(() => {
    if (!uid || authTime === undefined) return;
    return onSnapshot(
      doc(db, 'revoked', uid),
      (snap) => {
        const at = snap.data()?.at as number | undefined;
        if (at !== undefined && authTime <= at) {
          setKicked(true);
          clearDrafts();
          void signOut(auth);
        }
      },
      () => undefined,
    );
  }, [uid, authTime]);

  const value: AuthState = {
    user,
    noRole,
    loading,
    kicked,
    login: async (email, password) => {
      setKicked(false);
      await signInWithEmailAndPassword(auth, email.trim(), password);
    },
    logout: () => {
      clearDrafts();
      return signOut(auth);
    },
    refresh: async () => {
      if (!auth.currentUser) return;
      const next = await toUser(auth.currentUser, true);
      setUser(next);
      setNoRole(!next);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
