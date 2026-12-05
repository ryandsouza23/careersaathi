/** Typed access to Vite environment variables. Never put secrets in VITE_* variables. */
const raw = import.meta.env;

function stripSlash(v: string | undefined) {
  return (v ?? '').trim().replace(/\/+$/, '');
}

export const env = {
  apiBaseUrl: stripSlash(raw.VITE_API_BASE_URL),
  realtimeTransport: (raw.VITE_REALTIME_TRANSPORT === 'socketio' ? 'socketio' : 'websocket') as
    | 'websocket'
    | 'socketio',
  realtimeUrl: stripSlash(raw.VITE_REALTIME_URL),
  livekitUrl: stripSlash(raw.VITE_LIVEKIT_URL),
  useLivekitTranscription: raw.VITE_USE_LIVEKIT_TRANSCRIPTION === 'true',
  useMock: raw.VITE_USE_MOCK === 'true',
  /** 'memory' only for sandboxed preview builds; normal deployments use real URLs. */
  routerMode: (raw.VITE_ROUTER === 'memory' ? 'memory' : 'browser') as 'memory' | 'browser',
};
