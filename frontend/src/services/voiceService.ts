import { io, type Socket } from 'socket.io-client';
import { api, enc, getAuthToken } from './api';
import { env } from '@/lib/env';
import type { LiveEvent, PhoneCallResponse, RequestCallResponse, VoiceSessionState } from '@/types/voice';

export const voiceService = {
  /** Backend creates the Hey Koala web call and returns LiveKit join details. */
  requestCall: (studentId: string) =>
    api.post<RequestCallResponse>(`/api/students/${enc(studentId)}/request-call`, {
      channel: 'web',
    }),

  /** Phone: the backend returns the number to dial and a short-lived one-time code. */
  requestPhoneCall: (studentId: string) =>
    api.post<PhoneCallResponse>(`/api/students/${enc(studentId)}/request-call`, { channel: 'phone' }),

  /** A fresh code for a phone call that is still waiting. */
  refreshPhoneCode: (sessionId: string) => api.post<PhoneCallResponse>(`/api/sessions/${enc(sessionId)}/phone-code`),

  sessionState: (sessionId: string) =>
    api.get<VoiceSessionState>(`/api/voice/sessions/${enc(sessionId)}`),

  /** LiveKit server URL: from the backend response, else VITE_LIVEKIT_URL. */
  resolveLivekitUrl(join: RequestCallResponse): string | null {
    return join.livekit_url || join.url || join.serverUrl || env.livekitUrl || null;
  },
};

// --------------------------------------------------------------------------------------------
// Realtime event stream (backend → browser)
// --------------------------------------------------------------------------------------------

export type RealtimeStatus = 'connecting' | 'open' | 'reconnecting' | 'closed' | 'unauthorized';

export interface RealtimeHandlers {
  onEvent: (event: LiveEvent) => void;
  onStatus: (status: RealtimeStatus) => void;
}

export interface RealtimeConnection {
  close: () => void;
}

const EVENT_TYPES = new Set([
  'call_status',
  'transcript',
  'ai_response',
  'identity_verified',
  'profile_updated',
  'memory_saved',
  'summary_generated',
  'safety_notice',
  'error',
]);

function isLiveEvent(v: unknown): v is LiveEvent {
  return (
    !!v &&
    typeof v === 'object' &&
    EVENT_TYPES.has((v as LiveEvent).type) &&
    typeof (v as LiveEvent).sessionId === 'string'
  );
}

function realtimeOrigin(): string {
  const base = env.realtimeUrl || env.apiBaseUrl || window.location.origin;
  return base.replace(/^http/, 'ws');
}

/**
 * Plain WebSocket at /ws/sessions/:sessionId. Auth: session cookie is sent automatically for
 * same-site origins; if the backend issued a bearer token it is passed as ?token=.
 * Reconnects with exponential backoff; close code 4401/4403 (or 1008) = unauthorized.
 */
function connectWebSocket(sessionId: string, h: RealtimeHandlers): RealtimeConnection {
  let ws: WebSocket | null = null;
  let closedByUs = false;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const open = () => {
    const token = getAuthToken();
    const url = `${realtimeOrigin()}/ws/sessions/${enc(sessionId)}${token ? `?token=${enc(token)}` : ''}`;
    h.onStatus(attempt === 0 ? 'connecting' : 'reconnecting');
    ws = new WebSocket(url);
    ws.onopen = () => {
      attempt = 0;
      h.onStatus('open');
    };
    ws.onmessage = (msg) => {
      try {
        const data = JSON.parse(msg.data as string);
        if (isLiveEvent(data) && data.sessionId === sessionId) h.onEvent(data);
      } catch {
        /* ignore non-JSON frames (pings) */
      }
    };
    ws.onclose = (ev) => {
      if (closedByUs) return;
      if (ev.code === 4401 || ev.code === 4403 || ev.code === 1008) {
        h.onStatus('unauthorized');
        return;
      }
      attempt += 1;
      h.onStatus('reconnecting');
      timer = setTimeout(open, Math.min(1000 * 2 ** (attempt - 1), 15000));
    };
  };
  open();

  return {
    close() {
      closedByUs = true;
      clearTimeout(timer);
      ws?.close();
      h.onStatus('closed');
    },
  };
}

/** Socket.IO alternative. Joins the session room and accepts events on any channel name. */
function connectSocketIO(sessionId: string, h: RealtimeHandlers): RealtimeConnection {
  const token = getAuthToken();
  const origin = env.realtimeUrl || env.apiBaseUrl || window.location.origin;
  const socket: Socket = io(origin, {
    withCredentials: true,
    auth: token ? { token } : undefined,
    query: { sessionId },
    reconnectionDelayMax: 15000,
  });
  h.onStatus('connecting');
  socket.on('connect', () => {
    h.onStatus('open');
    socket.emit('join_session', { sessionId });
  });
  socket.io.on('reconnect_attempt', () => h.onStatus('reconnecting'));
  socket.on('connect_error', (err) => {
    if (/unauthori[sz]ed|forbidden/i.test(err.message)) h.onStatus('unauthorized');
    else h.onStatus('reconnecting');
  });
  socket.on('disconnect', () => h.onStatus('reconnecting'));
  socket.onAny((_name, data) => {
    if (isLiveEvent(data) && data.sessionId === sessionId) h.onEvent(data);
  });
  return {
    close() {
      socket.close();
      h.onStatus('closed');
    },
  };
}

export async function connectRealtime(
  sessionId: string,
  handlers: RealtimeHandlers,
): Promise<RealtimeConnection> {
  if (env.useMock) {
    const { connectMockRealtime } = await import('./mock/mockRealtime');
    return connectMockRealtime(sessionId, handlers);
  }
  return env.realtimeTransport === 'socketio'
    ? connectSocketIO(sessionId, handlers)
    : connectWebSocket(sessionId, handlers);
}
