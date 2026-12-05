import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DisconnectReason, Participant, RemoteParticipant, RemoteTrack, Room } from 'livekit-client';
import {
  VoiceCallContext,
  type AgentState,
  type ProviderTranscript,
  type VoiceCallValue,
  type VoiceError,
  type VoicePhase,
} from '@/hooks/useVoiceCall';
import { voiceService } from '@/services/voiceService';
import { sessionService } from '@/services/sessionService';
import { env } from '@/lib/env';
import type { RequestCallResponse } from '@/types/voice';

function micError(err: unknown): VoiceError {
  const name = (err as DOMException)?.name;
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

/**
 * Owns the LiveKit Room for the Hey Koala web call. Lives above the router so the call survives
 * navigation from Request a Call → Live Session, and so join() runs inside the user's click
 * (needed for microphone permission and audio autoplay).
 */
export function VoiceCallProvider({ children }: { children: ReactNode }) {
  const roomRef = useRef<Room | null>(null);
  const leavingRef = useRef(false);
  const listeners = useRef(new Set<(t: ProviderTranscript) => void>());
  const audioEls = useRef<HTMLMediaElement[]>([]);

  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [error, setError] = useState<VoiceError | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [agentPresent, setAgentPresent] = useState(false);
  const [agentState, setAgentState] = useState<AgentState | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [canPlayAudio, setCanPlayAudio] = useState(true);
  const [isMock, setIsMock] = useState(false);

  const cleanupAudio = () => {
    audioEls.current.forEach((el) => el.remove());
    audioEls.current = [];
  };

  const findAgent = (room: Room): RemoteParticipant | undefined =>
    [...room.remoteParticipants.values()].find((p) => p.isAgent) ??
    [...room.remoteParticipants.values()][0];

  const refreshAgent = useCallback((room: Room) => {
    const agent = findAgent(room);
    setAgentPresent(!!agent);
    setAgentState(agent?.attributes?.['lk.agent.state'] ?? null);
  }, []);

  const join = useCallback(
    async (info: RequestCallResponse) => {
      leavingRef.current = false;
      setError(null);
      setSessionId(info.sessionId);
      setAgentPresent(false);
      setAgentState(null);
      setMicEnabled(true);

      // 1. Microphone permission (explicit so we can show a precise error).
      if (env.useMock) {
        // Mock mode plays no audio and joins no room, so the microphone is not needed.
        setIsMock(true);
        setPhase('connected');
        return;
      }
      setPhase('requesting_microphone');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      } catch (err) {
        setError(micError(err));
        setPhase('failed');
        return;
      }

      setIsMock(false);

      const url = voiceService.resolveLivekitUrl(info);
      if (!url) {
        setError({
          kind: 'no_server_url',
          message:
            'The call could not start because the voice server address is missing. Ask the team to set VITE_LIVEKIT_URL or return it from the backend.',
        });
        setPhase('failed');
        return;
      }

      // 2. Connect to the LiveKit room using the backend-issued token.
      setPhase('connecting');
      // Loaded on demand so the SDK isn't in the initial bundle.
      const { Room, RoomEvent, Track, DisconnectReason: DR } = await import('livekit-client');
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;

      room
        .on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
          if (track.kind === Track.Kind.Audio) {
            const el = track.attach();
            el.setAttribute('data-careersaathi-audio', '');
            document.body.appendChild(el);
            audioEls.current.push(el);
          }
        })
        .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
          track.detach().forEach((el) => el.remove());
        })
        .on(RoomEvent.ParticipantConnected, () => refreshAgent(room))
        .on(RoomEvent.ParticipantDisconnected, () => refreshAgent(room))
        .on(RoomEvent.ParticipantAttributesChanged, (_c: Record<string, string>, p: Participant) => {
          if (p !== room.localParticipant) refreshAgent(room);
        })
        .on(RoomEvent.AudioPlaybackStatusChanged, () => setCanPlayAudio(room.canPlaybackAudio))
        .on(RoomEvent.Reconnecting, () => setPhase('reconnecting'))
        .on(RoomEvent.Reconnected, () => setPhase('connected'))
        .on(RoomEvent.MediaDevicesError, (e: Error) => setError(micError(e)))
        .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
          cleanupAudio();
          setAgentPresent(false);
          setAgentState(null);
          const normal =
            leavingRef.current ||
            reason === DR.CLIENT_INITIATED ||
            reason === DR.ROOM_DELETED ||
            reason === DR.PARTICIPANT_REMOVED;
          if (normal) {
            setPhase('ended');
          } else {
            setError({ kind: 'disconnected', message: 'The call was disconnected unexpectedly.' });
            setPhase('failed');
          }
        });

      if (env.useLivekitTranscription) {
        room.registerTextStreamHandler('lk.transcription', async (reader, participantInfo) => {
          const text = (await reader.readAll()).trim();
          if (!text) return;
          const t: ProviderTranscript = {
            id: reader.info.id,
            speaker: participantInfo.identity === room.localParticipant.identity ? 'student' : 'assistant',
            text,
            timestamp: new Date().toISOString(),
          };
          listeners.current.forEach((fn) => fn(t));
          // Store it on the backend too (it de-duplicates by id), so it reaches the summary.
          sessionService
            .relayTranscript(info.sessionId, [{ id: t.id, speaker: t.speaker, text, final: true, timestamp: t.timestamp }])
            .catch((e) => console.warn('[voice] transcript relay failed', e));
        });
      }

      try {
        await room.connect(url, info.token);
        await room.localParticipant.setMicrophoneEnabled(true);
        try {
          await room.startAudio();
        } catch {
          /* autoplay blocked – handled via canPlayAudio */
        }
        setCanPlayAudio(room.canPlaybackAudio);
        refreshAgent(room);
        setPhase('connected');
      } catch (err) {
        console.error('[voice] connect failed', err);
        roomRef.current = null;
        await room.disconnect().catch(() => undefined);
        setError({
          kind: 'connect_failed',
          message: "We couldn't connect to the voice session. Check your internet connection and try again.",
        });
        setPhase('failed');
      }
    },
    [refreshAgent],
  );

  const leave = useCallback(async () => {
    leavingRef.current = true;
    if (isMock && sessionId) {
      const { mockEndCall } = await import('@/services/mock/mockRealtime');
      mockEndCall(sessionId);
      setPhase('ended');
      return;
    }
    const room = roomRef.current;
    roomRef.current = null;
    if (room) await room.disconnect();
    cleanupAudio();
    setPhase('ended');
    // Lets the backend close the session and start the summary now. Failure isn't fatal:
    // the provider's end-of-call webhook does the same.
    if (sessionId) await sessionService.end(sessionId).catch((e) => console.warn('[voice] end call failed', e));
  }, [isMock, sessionId]);

  const reset = useCallback(() => {
    if (roomRef.current) {
      leavingRef.current = true;
      void roomRef.current.disconnect();
      roomRef.current = null;
    }
    cleanupAudio();
    setPhase('idle');
    setError(null);
    setSessionId(null);
    setAgentPresent(false);
    setAgentState(null);
  }, []);

  const toggleMic = useCallback(async () => {
    const room = roomRef.current;
    const next = !micEnabled;
    if (room) await room.localParticipant.setMicrophoneEnabled(next);
    setMicEnabled(next);
  }, [micEnabled]);

  const enableAudio = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    await room.startAudio();
    setCanPlayAudio(room.canPlaybackAudio);
  }, []);

  const getLevels = useCallback(() => {
    const room = roomRef.current;
    if (!room) return { student: 0, agent: 0 };
    return {
      student: micEnabled ? room.localParticipant.audioLevel : 0,
      agent: findAgent(room)?.audioLevel ?? 0,
    };
  }, [micEnabled]);

  const onProviderTranscript = useCallback((fn: (t: ProviderTranscript) => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  // Always release the microphone if the app unmounts or the tab closes.
  useEffect(() => {
    const onUnload = () => roomRef.current?.disconnect();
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
      canPlayAudio,
      isMock,
      join,
      leave,
      reset,
      toggleMic,
      enableAudio,
      getLevels,
      onProviderTranscript,
    }),
    [phase, error, sessionId, agentPresent, agentState, micEnabled, canPlayAudio, isMock, join, leave, reset, toggleMic, enableAudio, getLevels, onProviderTranscript],
  );

  return <VoiceCallContext.Provider value={value}>{children}</VoiceCallContext.Provider>;
}
