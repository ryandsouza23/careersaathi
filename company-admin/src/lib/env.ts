/** Typed access to Vite environment variables. Never put secrets in VITE_* variables. */
const raw = import.meta.env;

export const env = {
  apiBaseUrl: (raw.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, ''),
  useMock: raw.VITE_USE_MOCK === 'true',
  /** 'memory' only for sandboxed preview builds; real deployments use real URLs. */
  routerMode: (raw.VITE_ROUTER === 'memory' ? 'memory' : 'browser') as 'memory' | 'browser',
};
