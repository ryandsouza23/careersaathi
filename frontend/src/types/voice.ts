import type { SessionMeta, Speaker } from './session';

/** data returned by POST /api/students/:studentId/request-call */
export interface RequestCallResponse {
  sessionId: string;
  token: string;
  room_name: string;
  agent_name?: string;
  /** LiveKit server URL. Any of these names is accepted; falls back to VITE_LIVEKIT_URL. */
  livekit_url?: string;
  url?: string;
  serverUrl?: string;
  /** Local development only: no real agent will join. */
  mock?: boolean;
  notice?: string;
}

/** data returned by request-call with { channel: "phone" } (and by POST /api/sessions/:id/phone-code) */
export interface PhoneCallResponse {
  sessionId: string;
  channel: 'phone';
  /** The number the student dials. */
  dialNumber: string;
  /** One-time code the student says or types when the agent asks. */
  code: string;
  expiresAt: string;
  expiresInSeconds: number;
  mock?: boolean;
  notice?: string;
}

/** POST /api/sessions/:sessionId/transcript-segments (relay of LiveKit transcription). */
export interface TranscriptSegmentsRequest {
  segments: { id?: string; speaker: Speaker; text: string; final?: boolean; timestamp?: string }[];
}

/** GET /api/voice/sessions/:sessionId */
export interface VoiceSessionState extends SessionMeta {
  callStatus?: CallStatus;
  room_name?: string;
  /** Post-call summary pipeline state. */
  pipelineStatus?: 'not_started' | 'running' | 'completed' | 'failed' | 'skipped_no_transcript';
  /** The student showed distress in this call: show where to get help (student only). */
  wellbeingSupport?: boolean;
  /** Why the call ended, e.g. "ended_by_student" or "ended_for_misuse" (student only). */
  endReason?: string;
  liveVoiceModel?: string;
}

/** States the UI can show. Each one must come from a backend or provider event. */
export type CallStatus =
  | 'initializing'
  | 'requesting_microphone'
  | 'connecting'
  | 'connected'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'reconnecting'
  | 'ended'
  | 'summary_ready'
  | 'failed';

export type LiveEventType =
  | 'call_status'
  | 'transcript'
  | 'ai_response'
  | 'identity_verified'
  | 'profile_updated'
  | 'memory_saved'
  | 'summary_generated'
  | 'safety_notice'
  | 'error';

export interface LiveEvent<P = Record<string, unknown>> {
  type: LiveEventType;
  sessionId: string;
  timestamp: string;
  /** Optional unique ID used to de-duplicate events. */
  eventId?: string;
  payload: P;
}

export interface TranscriptPayload {
  speaker: Speaker;
  text: string;
  source?: string;
  providerEventId?: string;
  /** false while a partial (interim) transcript is still being refined. */
  final?: boolean;
}

export interface CallStatusPayload {
  status: CallStatus | string;
  reason?: string;
  topic?: string;
  progress?: { stage?: string; index?: number; total?: number };
  language?: string;
}

export interface ProfileUpdatePayload {
  field?: string;
  text: string;
  source?: string;
}

export interface MemorySavedPayload {
  text: string;
  type?: string;
  source?: string;
  confidence?: string;
}
