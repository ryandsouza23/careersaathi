import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue, type AuthStatus } from '@/hooks/useAuth';
import { authService } from '@/services/authService';
import { onUnauthorized, setAuthToken } from '@/services/api';
import type { AuthUser, LoginRequest } from '@/types/api';

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);

  // Restore the session on page load.
  useEffect(() => {
    let cancelled = false;
    authService
      .me()
      .then((u) => {
        if (cancelled) return;
        setUser(u);
        setStatus('authenticated');
      })
      .catch(() => {
        if (cancelled) return;
        setUser(null);
        setStatus('anonymous');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Any 401 from a protected request → session expired → back to login.
  useEffect(() => {
    const off = onUnauthorized(() => {
      setUser(null);
      setStatus('anonymous');
      setSessionExpired(true);
      qc.clear();
    });
    return () => {
      off();
    };
  }, [qc]);

  const login = useCallback(
    async (input: LoginRequest) => {
      const u = await authService.login(input);
      qc.clear();
      setUser(u);
      setSessionExpired(false);
      setStatus('authenticated');
      return u;
    },
    [qc],
  );

  const completeSignIn = useCallback(
    (u: AuthUser, token?: string) => {
      if (token) setAuthToken(token);
      qc.clear();
      setUser(u);
      setSessionExpired(false);
      setStatus('authenticated');
    },
    [qc],
  );

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } finally {
      qc.clear();
      setUser(null);
      setSessionExpired(false);
      setStatus('anonymous');
    }
  }, [qc]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, sessionExpired, login, logout, completeSignIn }),
    [status, user, sessionExpired, login, logout, completeSignIn],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
