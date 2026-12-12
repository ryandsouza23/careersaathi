import { env } from '@/lib/env';
import { safeSession } from '@/lib/storage';
import type { ApiEnvelope } from '@/types/api';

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
  get isUnauthorized() {
    return this.status === 401;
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
 * Bearer token, only used if the backend returns one at login.
 * Kept in memory plus sessionStorage (cleared when the tab closes) — never localStorage.
 * If the backend uses an httpOnly session cookie, this stays null and cookies are sent instead.
 */
const TOKEN_KEY = 'cs.session';
let authToken: string | null = safeSession.get(TOKEN_KEY);

export function setAuthToken(token: string | null) {
  authToken = token;
  if (token) safeSession.set(TOKEN_KEY, token);
  else safeSession.remove(TOKEN_KEY);
}
export function getAuthToken() {
  return authToken;
}

/** Listeners notified when any request returns 401 (session expired / not logged in). */
type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();
export function onUnauthorized(fn: UnauthorizedListener) {
  unauthorizedListeners.add(fn);
  return () => unauthorizedListeners.delete(fn);
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RequestOptions {
  body?: unknown;
  signal?: AbortSignal;
  /** Don't broadcast 401 (used by /auth/me on startup and by /auth/login). */
  silent401?: boolean;
}

const FRIENDLY: Record<number, string> = {
  400: 'Some of the information sent was not valid.',
  401: 'Your session has ended. Please sign in again.',
  403: "You don't have permission to view this.",
  404: "We couldn't find what you were looking for.",
  409: 'This conflicts with existing data.',
  429: 'Too many requests. Please wait a moment and try again.',
  500: 'Something went wrong on our side. Please try again.',
  502: 'The server is temporarily unavailable.',
  503: 'The server is temporarily unavailable.',
};

async function realRequest<T>(method: Method, path: string, opts: RequestOptions): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (authToken) headers.Authorization = `Bearer ${authToken}`;

  let res: Response;
  try {
    res = await fetch(`${env.apiBaseUrl}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(
      "Can't reach the CareerSaathi server. Check your internet connection.",
      0,
      'NETWORK_ERROR',
    );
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
    if (status === 401 && !opts.silent401) unauthorizedListeners.forEach((fn) => fn());
    // Prefer the backend's human-readable message; fall back to a friendly default.
    const message =
      (envelope?.message && envelope.message.length < 200 ? envelope.message : undefined) ??
      FRIENDLY[status] ??
      'Something went wrong. Please try again.';
    throw new ApiError(
      message,
      status,
      envelope?.error?.code ?? `HTTP_${status}`,
      (envelope?.error as { details?: unknown } | null | undefined)?.details,
    );
  }

  if (envelope && 'data' in envelope) return envelope.data as T;
  return envelope as T;
}

/**
 * Read-only support sessions (Raahi support viewing a school): block writes before they leave the browser.
 * The backend enforces the same rule with 403 SUPPORT_READ_ONLY. Sign-out and previews still work.
 */
let readOnly = false;
export function setReadOnly(v: boolean) {
  readOnly = v;
}
const READ_STYLE_POST = /^\/api\/auth\/|\/preview$/;

/** Plain-language messages for plan limits and account states set from the Raahi company panel. */
const PLAN_MESSAGES: Record<string, string> = {
  SEAT_LIMIT: "Your plan's student limit is reached. Ask Raahi to add seats.",
  FEATURE_NOT_IN_PLAN: "This isn't part of your school's Raahi plan. Ask Raahi if you'd like it.",
  VOICE_LIMIT_REACHED: "Your school has used this month's call minutes. Calls start again next month, or ask your school to contact Raahi.",
  SCHOOL_SUSPENDED: "Your school's Raahi account is suspended. Please contact Raahi.",
  SUPPORT_READ_ONLY: 'Raahi support is viewing this school read-only, so changes are turned off.',
};

async function request<T>(method: Method, path: string, opts: RequestOptions = {}): Promise<T> {
  if (readOnly && method !== 'GET' && !READ_STYLE_POST.test(path.split('?')[0])) {
    throw new ApiError(PLAN_MESSAGES.SUPPORT_READ_ONLY, 403, 'SUPPORT_READ_ONLY');
  }
  try {
    return await dispatch<T>(method, path, opts);
  } catch (err) {
    if (err instanceof ApiError && PLAN_MESSAGES[err.code]) {
      if (err.code === 'SCHOOL_SUSPENDED') window.dispatchEvent(new CustomEvent('raahi:school-suspended'));
      // Keep the backend's message when it is specific (e.g. "Your plan allows 250 students…").
      if (!err.message || err.message === FRIENDLY[err.status]) err.message = PLAN_MESSAGES[err.code];
    }
    throw err;
  }
}

async function dispatch<T>(method: Method, path: string, opts: RequestOptions): Promise<T> {
  if (env.useMock) {
    const { mockRequest } = await import('./mock/mockServer');
    return mockRequest<T>(method, path, opts.body);
  }
  return realRequest<T>(method, path, opts);
}

export const api = {
  get: <T>(path: string, opts?: RequestOptions) => request<T>('GET', path, opts),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    request<T>('POST', path, { ...opts, body }),
  put: <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    request<T>('PUT', path, { ...opts, body }),
  delete: <T>(path: string, opts?: RequestOptions) => request<T>('DELETE', path, opts),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) => request<T>('PATCH', path, { ...opts, body }),
};

/** Accepts either an array or a common paginated wrapper ({ items | students | sessions }). */
export function asList<T>(value: unknown, ...keys: string[]): T[] {
  if (Array.isArray(value)) return value as T[];
  if (value && typeof value === 'object') {
    for (const k of [...keys, 'items', 'results', 'data']) {
      const v = (value as Record<string, unknown>)[k];
      if (Array.isArray(v)) return v as T[];
    }
  }
  return [];
}

export const enc = encodeURIComponent;
