import { createContext, useContext } from 'react';
import type { RequestCallResponse } from '@/types/voice';
import type { Speaker } from '@/types/session';

/** Lifecycle of the browser's LiveKit connection (the Hey Koala web call). */
export type VoicePhase =
  | 'idle'
  | 'requesting_microphone'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'ended'
  | 'failed';

export type VoiceErrorKind =
  | 'mic_denied'
  | 'mic_unavailable'
  | 'no_server_url'
  | 'connect_failed'
  | 'disconnected';

export interface VoiceError {
  kind: VoiceErrorKind;
  message: string;
}

/** lk.agent.state published by the LiveKit agent participant (provider event). */
export type AgentState = 'initializing' | 'listening' | 'thinking' | 'speaking' | string;

export interface ProviderTranscript {
  id: string;
  speaker: Speaker;
  text: string;
  timestamp: string;
  /** false while the segment is still being spoken. */
  final?: boolean;
}

export interface VoiceCallValue {
  phase: VoicePhase;
  error: VoiceError | null;
  sessionId: string | null;
  agentPresent: boolean;
  agentState: AgentState | null;
  micEnabled: boolean;
  /** False when the browser blocked autoplay; show a button that calls enableAudio(). */
  canPlayAudio: boolean;
  /** True in VITE_USE_MOCK mode: no real audio is connected. */
  isMock: boolean;
  join: (info: RequestCallResponse) => Promise<void>;
  leave: () => Promise<void>;
  reset: () => void;
  toggleMic: () => Promise<void>;
  enableAudio: () => Promise<void>;
  /** Current audio levels (0–1) reported by LiveKit; polled by the activity indicator. */
  getLevels: () => { student: number; agent: number };
  /** Subscribe to the call's transcript segments as they are spoken (interim and final). */
  onProviderTranscript: (fn: (t: ProviderTranscript) => void) => () => void;
}

export const VoiceCallContext = createContext<VoiceCallValue | null>(null);

export function useVoiceCall(): VoiceCallValue {
  const ctx = useContext(VoiceCallContext);
  if (!ctx) throw new Error('useVoiceCall must be used inside <VoiceCallProvider>');
  return ctx;
}
