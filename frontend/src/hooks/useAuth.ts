import { createContext, useContext } from 'react';
import type { AuthUser, LoginRequest } from '@/types/api';

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  /** Set when the session expired (401 on a protected request). */
  sessionExpired: boolean;
  login: (input: LoginRequest) => Promise<AuthUser>;
  logout: () => Promise<void>;
  /** Finishes a sign-in that the caller verified itself (one-time code, 2-step check, invite). */
  completeSignIn: (user: AuthUser, token?: string) => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** For pages under /student: the logged-in student's combined ID. */
export function useStudentId(): string {
  const { user } = useAuth();
  if (!user?.studentId) throw new Error('This account is not linked to a student record.');
  return user.studentId;
}
