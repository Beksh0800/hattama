import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { onIdTokenChanged, signInWithEmailAndPassword, signOut, type User as FirebaseUser } from 'firebase/auth';
import type { Role } from '@shared/document';
import { ROLES } from '@shared/document';
import { auth } from '../../firebase';

export interface User {
  uid: string;
  email: string;
  name: string;
  role: Role;
  mustChangePassword: boolean;
}

interface AuthState {
  user: User | null;
  // Вошёл, но роли нет (аккаунт не выдан директором) — доступа к данным не будет
  noRole: boolean;
  loading: boolean;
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
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [noRole, setNoRole] = useState(false);
  const [loading, setLoading] = useState(true);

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

  const value: AuthState = {
    user,
    noRole,
    loading,
    login: async (email, password) => {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    },
    logout: () => signOut(auth),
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
