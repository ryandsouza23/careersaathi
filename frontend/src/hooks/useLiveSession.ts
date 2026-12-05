import { useEffect, useReducer, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { connectRealtime, voiceService, type RealtimeStatus } from '@/services/voiceService';
import { sessionService } from '@/services/sessionService';
import { useVoiceCall } from './useVoiceCall';
import { env } from '@/lib/env';
import type { Speaker } from '@/types/session';
import type {
  CallStatus,
  CallStatusPayload,
  LiveEvent,
  MemorySavedPayload,
  ProfileUpdatePayload,
  TranscriptPayload,
} from '@/types/voice';

export interface LiveMessage {
  key: string;
  speaker: Speaker;
  text: string;
  timestamp: string;
  source?: string;
  /** Where the UI got it from. "history" = loaded from the stored transcript. */
  origin: 'realtime' | 'livekit' | 'history';
}

export interface LiveNote {
  key: string;
  text: string;
  source?: string;
  type?: string;
  confidence?: string;
  timestamp: string;
}

export interface LiveState {
  messages: LiveMessage[];
  /** In-progress (non-final) transcript per speaker, if the provider sends interim results. */
  partial: Partial<Record<Speaker, string>>;
  callStatus: CallStatus | null;
  statusReason?: string;
  topic?: string;
  progress?: CallStatusPayload['progress'];
  language?: string;
  identityVerified: boolean;
  profileUpdates: LiveNote[];
  memories: LiveNote[];
  summaryReady: boolean;
  /** A safety_notice arrived: show the help card. */
  wellbeingSupport: boolean;
  errors: LiveNote[];
  connectedAt?: string;
  endedAt?: string;
  transcriptKind: 'live' | 'post_call' | null;
  lastEventAt?: string;
}

const initial: LiveState = {
  messages: [],
  partial: {},
  callStatus: null,
  identityVerified: false,
  profileUpdates: [],
  memories: [],
  summaryReady: false,
  wellbeingSupport: false,
  errors: [],
  transcriptKind: null,
};

type Action =
  | { type: 'event'; event: LiveEvent; key: string }
  | { type: 'history'; messages: LiveMessage[]; kind: 'live' | 'post_call' | null }
  | { type: 'livekit'; message: LiveMessage }
  | { type: 'live_partial'; speaker: Speaker; text: string }
  | { type: 'polled_status'; status: CallStatus }
  | { type: 'reset' };

const KNOWN_STATUSES = new Set<CallStatus>([
  'initializing', 'requesting_microphone', 'connecting', 'connected', 'listening', 'thinking',
  'speaking', 'reconnecting', 'ended', 'summary_ready', 'failed',
]);

function normaliseStatus(s: string | undefined): CallStatus | null {
  if (!s) return null;
  const v = s.toLowerCase();
  if (KNOWN_STATUSES.has(v as CallStatus)) return v as CallStatus;
  if (v === 'completed' || v === 'call_completed' || v === 'disconnected') return 'ended';
  if (v === 'in_progress' || v === 'call_connected') return 'connected';
  if (v === 'ringing' || v === 'initiated' || v === 'pending') return 'connecting';
  if (v === 'responding') return 'speaking';
  return null;
}

function insertSorted(list: LiveMessage[], m: LiveMessage) {
  const next = [...list, m];
  next.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  return next;
}

function messageKey(speaker: string, text: string, timestamp: string) {
  return `${speaker}|${timestamp.slice(0, 19)}|${text.trim()}`;
}

function reducer(state: LiveState, action: Action): LiveState {
  switch (action.type) {
    case 'reset':
      return initial;
    case 'history': {
      const have = new Set(state.messages.map((m) => m.key));
      let messages = state.messages;
      for (const m of action.messages) if (!have.has(m.key)) messages = insertSorted(messages, m);
      return { ...state, messages, transcriptKind: action.kind ?? state.transcriptKind };
    }
    case 'live_partial':
      if (state.callStatus === 'ended' || state.callStatus === 'summary_ready') return state;
      return { ...state, partial: { ...state.partial, [action.speaker]: action.text || undefined } };
    case 'livekit':
      if (state.messages.some((m) => m.key === action.message.key)) return state;
      return { ...state, messages: insertSorted(state.messages, action.message), transcriptKind: 'live' };
    case 'polled_status':
      // Polling only fills gaps; it never overrides a fresher pushed status with an older one.
      if (state.callStatus === action.status) return state;
      if (action.status === 'ended' || state.callStatus === null)
        return { ...state, callStatus: action.status };
      return state;
    case 'event': {
      const { event: ev, key } = action;
      const s = { ...state, lastEventAt: ev.timestamp };
      switch (ev.type) {
        case 'transcript':
        case 'ai_response': {
          const p = ev.payload as unknown as TranscriptPayload;
          const speaker: Speaker = p.speaker ?? (ev.type === 'ai_response' ? 'assistant' : 'student');
          if (!p.text?.trim()) return s;
          if (p.final === false) return { ...s, partial: { ...s.partial, [speaker]: p.text } };
          const msgKey = p.providerEventId ?? messageKey(speaker, p.text, ev.timestamp);
          const existing = s.messages.find((m) => m.key === msgKey || m.key === key);
          if (existing) {
            // Same turn delivered again with more text (streamed speech): show the fuller version.
            if (p.text.length <= existing.text.length) return { ...s, partial: { ...s.partial, [speaker]: undefined } };
            return {
              ...s,
              partial: { ...s.partial, [speaker]: undefined },
              messages: s.messages.map((m) => (m === existing ? { ...m, text: p.text } : m)),
            };
          }
          return {
            ...s,
            partial: { ...s.partial, [speaker]: undefined },
            transcriptKind: 'live',
            messages: insertSorted(s.messages, {
              key: msgKey,
              speaker,
              text: p.text,
              timestamp: ev.timestamp,
              source: p.source,
              origin: 'realtime',
            }),
          };
        }
        case 'call_status': {
          const p = ev.payload as unknown as CallStatusPayload;
          const status = normaliseStatus(p.status) ?? s.callStatus;
          return {
            ...s,
            callStatus: status,
            statusReason: p.reason ?? s.statusReason,
            topic: p.topic ?? s.topic,
            progress: p.progress ?? s.progress,
            language: p.language ?? s.language,
            connectedAt: status === 'connected' && !s.connectedAt ? ev.timestamp : s.connectedAt,
            endedAt: status === 'ended' && !s.endedAt ? ev.timestamp : s.endedAt,
            partial: status === 'ended' ? {} : s.partial,
          };
        }
        case 'identity_verified':
          return { ...s, identityVerified: true };
        case 'profile_updated': {
          const p = ev.payload as unknown as ProfileUpdatePayload;
          if (!p.text) return s;
          return { ...s, profileUpdates: [...s.profileUpdates, { key, text: p.text, source: p.source, type: p.field, timestamp: ev.timestamp }] };
        }
        case 'memory_saved': {
          const p = ev.payload as unknown as MemorySavedPayload;
          if (!p.text) return s;
          return { ...s, memories: [...s.memories, { key, text: p.text, source: p.source, type: p.type, confidence: p.confidence, timestamp: ev.timestamp }] };
        }
        case 'safety_notice':
          return { ...s, wellbeingSupport: true };
        case 'summary_generated':
          return { ...s, summaryReady: true, callStatus: 'summary_ready', endedAt: s.endedAt ?? ev.timestamp };
        case 'error': {
          const msg = String((ev.payload as { message?: string }).message ?? 'The voice service reported a problem.');
          return { ...s, errors: [...s.errors, { key, text: msg, timestamp: ev.timestamp }] };
        }
      }
      return s;
    }
  }
}

/**
 * Subscribes to the backend's realtime stream for one session, backfills stored transcript turns,
 * polls GET /api/voice/sessions/:id as a fallback, and (optionally) merges LiveKit transcription.
 * Every value exposed here originates from a backend or provider event — nothing is synthesised.
 */
export function useLiveSession(sessionId: string) {
  const qc = useQueryClient();
  const voice = useVoiceCall();
  const [state, dispatch] = useReducer(reducer, initial);
  const [realtime, setRealtime] = useState<RealtimeStatus>('connecting');
  const seen = useRef(new Set<string>());

  // Reset when the session changes.
  useEffect(() => {
    seen.current = new Set();
    dispatch({ type: 'reset' });
  }, [sessionId]);

  // Realtime stream.
  useEffect(() => {
    if (!sessionId) return;
    let conn: { close: () => void } | null = null;
    let cancelled = false;
    connectRealtime(sessionId, {
      onStatus: (st) => !cancelled && setRealtime(st),
      onEvent: (ev) => {
        if (cancelled) return;
        const p = ev.payload as { providerEventId?: string; text?: string; final?: boolean };
        const key =
          ev.eventId ?? p.providerEventId ?? `${ev.type}|${ev.timestamp}|${p.text ?? JSON.stringify(ev.payload)}`;
        // Interim transcript updates share keys; only de-duplicate final events.
        if (p.final !== false) {
          if (seen.current.has(key)) return;
          seen.current.add(key);
        }
        dispatch({ type: 'event', event: ev, key });
        if (ev.type === 'summary_generated' || (ev.type === 'call_status' && normaliseStatus((ev.payload as unknown as CallStatusPayload).status) === 'ended')) {
          qc.invalidateQueries({ queryKey: ['sessions', sessionId] });
          qc.invalidateQueries({ queryKey: ['students'] });
        }
      },
    }).then((c) => {
      if (cancelled) c.close();
      else conn = c;
    });
    return () => {
      cancelled = true;
      conn?.close();
    };
  }, [sessionId, qc]);

  // Backfill turns already stored (e.g. after a page refresh or socket reconnect).
  const history = useQuery({
    queryKey: ['sessions', sessionId, 'transcript', 'live-backfill'],
    queryFn: () => sessionService.transcript(sessionId),
    enabled: !!sessionId,
    retry: false,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (!history.data) return;
    dispatch({
      type: 'history',
      kind: history.data.kind ?? null,
      messages: history.data.messages
        .filter((m) => m.text?.trim())
        .map((m) => ({
          key: m.providerEventId ?? messageKey(m.speaker, m.text, m.timestamp),
          speaker: m.speaker,
          text: m.text,
          timestamp: m.timestamp,
          source: m.source,
          origin: 'history' as const,
        })),
    });
  }, [history.data]);

  // Re-backfill after a realtime reconnect so no turns are missed.
  const prevRealtime = useRef(realtime);
  useEffect(() => {
    if (prevRealtime.current === 'reconnecting' && realtime === 'open') void history.refetch();
    prevRealtime.current = realtime;
  }, [realtime, history]);

  // Session metadata, polled faster when the realtime stream is down.
  const ended = state.callStatus === 'ended' || state.callStatus === 'summary_ready';
  const meta = useQuery({
    queryKey: ['sessions', sessionId, 'voice-state'],
    queryFn: () => voiceService.sessionState(sessionId),
    enabled: !!sessionId,
    refetchInterval: ended && state.summaryReady ? false : realtime === 'open' ? 30000 : 5000,
  });
  useEffect(() => {
    const st = normaliseStatus(meta.data?.callStatus ?? meta.data?.status);
    if (st) dispatch({ type: 'polled_status', status: st });
  }, [meta.data]);

  // What is being said right now (from the call itself), shown until the stored turn arrives.
  useEffect(() => {
    if (env.useLivekitTranscription || voice.sessionId !== sessionId) return;
    return voice.onProviderTranscript((t) => dispatch({ type: 'live_partial', speaker: t.speaker, text: t.text }));
  }, [voice, sessionId]);

  // Optional LiveKit transcription (provider-generated) merged into the same list.
  useEffect(() => {
    if (!env.useLivekitTranscription || voice.sessionId !== sessionId) return;
    return voice.onProviderTranscript((t) =>
      dispatch({
        type: 'livekit',
        message: { key: `lk|${t.id}`, speaker: t.speaker, text: t.text, timestamp: t.timestamp, source: 'livekit', origin: 'livekit' },
      }),
    );
  }, [voice, sessionId]);

  return { state, realtime, meta, history };
}
