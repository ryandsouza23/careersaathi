import { api, setAuthToken } from './api';
import type { AuthUser, LoginRequest, LoginResponse } from '@/types/api';

function extractUser(data: unknown): AuthUser {
  // Accept { user } or the user object directly.
  const d = data as { user?: AuthUser } & AuthUser;
  return d?.user ?? d;
}

export const authService = {
  async login(input: LoginRequest): Promise<AuthUser> {
    const data = await api.post<LoginResponse>('/api/auth/login', input, { silent401: true });
    setAuthToken(data?.token ?? null);
    return extractUser(data);
  },
  async logout(): Promise<void> {
    try {
      await api.post('/api/auth/logout', undefined, { silent401: true });
    } finally {
      setAuthToken(null);
    }
  },
  async me(): Promise<AuthUser> {
    const data = await api.get<unknown>('/api/auth/me', { silent401: true });
    return extractUser(data);
  },
};
