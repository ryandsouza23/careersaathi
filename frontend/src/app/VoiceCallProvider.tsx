import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { HeyKoalaCall, HeyKoalaError, TranscriptSegment } from '@heykoalaai/client';
import {
  VoiceCallContext,
  type AgentState,
  type ProviderTranscript,
  type VoiceCallValue,
  type VoiceError,
  type VoicePhase,
} from '@/hooks/useVoiceCall';
import { sessionService } from '@/services/sessionService';
import { env } from '@/lib/env';
import type { RequestCallResponse } from '@/types/voice';

function micError(err: unknown): VoiceError {
  const name = (err as DOMException)?.name ?? ((err as { cause?: DOMException })?.cause?.name);
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return {
      kind: 'mic_denied',
      message:
        'Microphone access was blocked. Allow microphone access for this site in your browser settings, then try again.',
    };
  return {
    kind: 'mic_unavailable',
    message: 'No working microphone was found. Connect a microphone or headset and try again.',
  };
}

function sdkError(err: HeyKoalaError): VoiceError {
  if (err.code === 'microphone_failed') return micError(err);
  return {
    kind: 'connect_failed',
    message: "We couldn't connect to the voice session. Check your internet connection and try again.",
  };
}

/** Reads LiveKit audio levels from the SDK's room, if available (used only for the activity bars). */
function levelsOf(call: HeyKoalaCall | null): { student: number; agent: number } {
  const room = (call as unknown as { room?: any } | null)?.room;
  if (!room) return { student: 0, agent: 0 };
  const remotes = [...(room.remoteParticipants?.values?.() ?? [])] as { isAgent?: boolean; audioLevel?: number }[];
  const agent = remotes.find((p) => p.isAgent) ?? remotes[0];
  return { student: room.localParticipant?.audioLevel ?? 0, agent: agent?.audioLevel ?? 0 };
}

/**
 * Owns the Hey Koala web call, joined with the official @heykoalaai/client SDK (which handles the
 * connection, microphone, agent audio and transcripts). Lives above the router so the call survives
 * navigation from Request a Call → Live Session, and join() runs inside the user's click (needed for
 * microphone permission and audio autoplay).
 */
export function VoiceCallProvider({ children }: { children: ReactNode }) {
  const callRef = useRef<HeyKoalaCall | null>(null);
  const offRef = useRef<(() => void)[]>([]);
  const leavingRef = useRef(false);
  const listeners = useRef(new Set<(t: ProviderTranscript) => void>());
  /** Segments waiting to be stored: Hey Koala marks the student's speech final, but not the agent's. */
  const pendingSegs = useRef(new Map<string, { sid: string; t: ProviderTranscript; timer: ReturnType<typeof setTimeout> }>());

  const relay = (sid: string, t: ProviderTranscript) =>
    sessionService
      .relayTranscript(sid, [{ id: t.id, speaker: t.speaker, text: t.text.trim(), final: true, timestamp: t.timestamp }])
      .catch((e) => console.warn('[voice] transcript relay failed', e));

  const flushSegments = () => {
    for (const [id, p] of pendingSegs.current) {
      clearTimeout(p.timer);
      void relay(p.sid, p.t);
      pendingSegs.current.delete(id);
    }
  };

  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [error, setError] = useState<VoiceError | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [agentPresent, setAgentPresent] = useState(false);
  const [agentState, setAgentState] = useState<AgentState | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [isMock, setIsMock] = useState(false);

  const detach = () => {
    offRef.current.forEach((off) => off());
    offRef.current = [];
  };

  const join = useCallback(async (info: RequestCallResponse) => {
    leavingRef.current = false;
    setError(null);
    setSessionId(info.sessionId);
    setAgentPresent(false);
    setAgentState(null);
    setMicEnabled(true);

    if (env.useMock || info.mock) {
      // Mock mode plays no audio and joins no room, so the microphone is not needed.
      setIsMock(true);
      setPhase('connected');
      return;
    }
    setIsMock(false);

    // 1. Microphone permission (explicit so we can show a precise error).
    setPhase('requesting_microphone');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
    } catch (err) {
      setError(micError(err));
      setPhase('failed');
      return;
    }

    // 2. Join with the Hey Koala SDK using the backend-issued token.
    setPhase('connecting');
    const { HeyKoalaCall } = await import('@heykoalaai/client'); // loaded on demand
    detach();
    const call = new HeyKoalaCall();
    callRef.current = call;
    const sid = info.sessionId;

    offRef.current = [
      call.on('status', (status) => {
        if (status === 'connecting') setPhase('connecting');
        else if (status === 'listening' || status === 'thinking' || status === 'speaking') {
          setAgentPresent(true);
          setAgentState(status);
          setPhase('connected');
        } else if (status === 'ended') {
          flushSegments();
          setAgentPresent(false);
          setAgentState(null);
          setPhase((p) => (p === 'failed' ? p : 'ended'));
          // The agent or the network ended the call: tell the backend so the summary starts.
          if (!leavingRef.current) sessionService.end(sid).catch(() => undefined);
        }
      }),
      call.on('muted', (muted) => setMicEnabled(!muted)),
      call.on('error', (err) => {
        console.error('[voice]', err.code, err.message);
        setError(sdkError(err));
        setPhase('failed');
      }),
      call.on('transcript', (seg: TranscriptSegment) => {
        const prev = pendingSegs.current.get(seg.id);
        const t: ProviderTranscript = {
          id: seg.id,
          speaker: seg.speaker === 'user' ? 'student' : 'assistant',
          text: seg.text,
          // Keep the time the segment started, so turns stay in speaking order.
          timestamp: prev?.t.timestamp ?? new Date().toISOString(),
          final: seg.final,
        };
        listeners.current.forEach((fn) => fn(t));
        if (prev) clearTimeout(prev.timer);
        if (!seg.text.trim()) return;
        // Store each segment on the backend (it keeps the fullest text per id) for the live screen and
        // summary: right away when final, otherwise once it has stopped changing (agent speech).
        if (seg.final) {
          pendingSegs.current.delete(seg.id);
          void relay(sid, t);
          return;
        }
        const timer = setTimeout(() => {
          pendingSegs.current.delete(seg.id);
          void relay(sid, t);
        }, 1500);
        pendingSegs.current.set(seg.id, { sid, t, timer });
      }),
    ];

    try {
      await call.start({ token: info.token });
      setPhase((p) => (p === 'connecting' ? 'connected' : p));
    } catch (err) {
      console.error('[voice] start failed', err);
      callRef.current = null;
      detach();
      setError((e) => e ?? sdkError(err as HeyKoalaError));
      setPhase('failed');
    }
  }, []);

  const leave = useCallback(async () => {
    leavingRef.current = true;
    if (env.useMock && sessionId) {
      const { mockEndCall } = await import('@/services/mock/mockRealtime');
      mockEndCall(sessionId);
      setPhase('ended');
      return;
    }
    const call = callRef.current;
    callRef.current = null;
    if (call) await call.end().catch(() => undefined);
    detach();
    flushSegments();
    setPhase('ended');
    // Lets the backend close the session and start the summary now.
    if (sessionId) await sessionService.end(sessionId).catch((e) => console.warn('[voice] end call failed', e));
  }, [isMock, sessionId]);

  const reset = useCallback(() => {
    leavingRef.current = true;
    void callRef.current?.end().catch(() => undefined);
    callRef.current = null;
    detach();
    setPhase('idle');
    setError(null);
    setSessionId(null);
    setAgentPresent(false);
    setAgentState(null);
  }, []);

  const toggleMic = useCallback(async () => {
    const call = callRef.current;
    if (call) await call.toggleMute();
    else setMicEnabled((m) => !m);
  }, []);

  // The SDK starts audio inside the Join click, so autoplay is handled there.
  const enableAudio = useCallback(async () => undefined, []);

  const getLevels = useCallback(
    () => (micEnabled ? levelsOf(callRef.current) : { ...levelsOf(callRef.current), student: 0 }),
    [micEnabled],
  );

  const onProviderTranscript = useCallback((fn: (t: ProviderTranscript) => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  // Always release the microphone if the app unmounts or the tab closes.
  useEffect(() => {
    const onUnload = () => void callRef.current?.end();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      onUnload();
    };
  }, []);

  const value = useMemo<VoiceCallValue>(
    () => ({
      phase,
      error,
      sessionId,
      agentPresent,
      agentState,
      micEnabled,
      canPlayAudio: true,
      isMock,
      join,
      leave,
      reset,
      toggleMic,
      enableAudio,
      getLevels,
      onProviderTranscript,
    }),
    [phase, error, sessionId, agentPresent, agentState, micEnabled, isMock, join, leave, reset, toggleMic, enableAudio, getLevels, onProviderTranscript],
  );

  return <VoiceCallContext.Provider value={value}>{children}</VoiceCallContext.Provider>;
}
