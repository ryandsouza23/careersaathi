import { env } from '@/lib/env';
import type { ApiEnvelope } from '@/types';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (details && typeof details === 'object') this.details = details as Record<string, unknown>;
  }
  get isForbidden() {
    return this.status === 403;
  }
  get isNetwork() {
    return this.status === 0;
  }
  get isNotFound() {
    return this.status === 404;
  }
}

/**
 * The backend answers 404 (not 401) to every /api/platform route when the session is missing or
 * expired, so the panel can't be discovered. Any 404 therefore asks the auth provider to re-check
 * GET /auth/me; if that is 404 too, the person is signed out.
 */
type Listener = () => void;
const sessionCheckListeners = new Set<Listener>();
export function onSessionCheck(fn: Listener) {
  sessionCheckListeners.add(fn);
  return () => {
    sessionCheckListeners.delete(fn);
  };
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RequestOptions {
  body?: unknown;
  signal?: AbortSignal;
  /** Don't trigger a session check on 404 (used by /auth/* routes). */
  quiet?: boolean;
}

const FRIENDLY: Record<number, string> = {
  400: 'Some of the information sent was not valid.',
  403: "Your role can't do this.",
  404: "We couldn't find that.",
  409: 'This conflicts with existing data.',
  423: 'This account is locked for a while. Try again later.',
  429: 'Too many attempts. Please wait and try again.',
  500: 'Something went wrong on our side. Please try again.',
  502: 'The server is temporarily unavailable.',
  503: 'The server is temporarily unavailable.',
};

export const PLATFORM = '/api/platform';

async function realRequest<T>(method: Method, path: string, opts: RequestOptions): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${env.apiBaseUrl}${PLATFORM}${path}`, {
      method,
      headers,
      // Session is the httpOnly rh_ops cookie (SameSite=Strict); nothing is kept in storage.
      credentials: 'include',
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError("Can't reach the server. Check your connection.", 0, 'NETWORK_ERROR');
  }
  let envelope: Partial<ApiEnvelope<T>> | null = null;
  const text = await res.text();
  if (text) {
    try {
      envelope = JSON.parse(text);
    } catch {
      envelope = null;
    }
  }
  if (!res.ok || envelope?.success === false) {
    const status = res.ok ? 400 : res.status;
    if (status === 404 && !opts.quiet) sessionCheckListeners.forEach((fn) => fn());
    const message = (envelope?.message && envelope.message.length < 200 ? envelope.message : undefined) ?? FRIENDLY[status] ?? 'Something went wrong. Please try again.';
    throw new ApiError(message, status, envelope?.error?.code ?? `HTTP_${status}`, envelope?.error?.details);
  }
  if (envelope && 'data' in envelope) return envelope.data as T;
  return envelope as T;
}

async function request<T>(method: Method, path: string, opts: RequestOptions = {}): Promise<T> {
  if (env.useMock) {
    const { mockRequest } = await import('./mock/server');
    return mockRequest<T>(method, path, opts.body);
  }
  return realRequest<T>(method, path, opts);
}

export const api = {
  get: <T>(path: string, opts?: RequestOptions) => request<T>('GET', path, opts),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('POST', path, { ...opts, body }),
  put: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('PUT', path, { ...opts, body }),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('PATCH', path, { ...opts, body }),
  delete: <T>(path: string, opts?: RequestOptions) => request<T>('DELETE', path, opts),
};

/** Full URL of a platform file route (invoice PDF, export download, audit CSV) for a plain link. */
export function fileUrl(path: string) {
  return `${env.apiBaseUrl}${PLATFORM}${path}`;
}

export const enc = encodeURIComponent;

/** Builds ?a=1&b=2, skipping empty values. */
export function qs(params: Record<string, string | number | boolean | undefined | null>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}
