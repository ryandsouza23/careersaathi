import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const SESSION_STATUSES = [
  'pending',
  'initiated',
  'connecting',
  'in_progress',
  'completed',
  'failed',
  'cancelled',
] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const CALL_STATUSES = [
  'initializing',
  'connecting',
  'connected',
  'listening',
  'thinking',
  'speaking',
  'reconnecting',
  'ended',
  'summary_ready',
  'failed',
] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];

export const ACTIVE_SESSION_STATUSES: SessionStatus[] = ['pending', 'initiated', 'connecting', 'in_progress'];

const counsellingSessionSchema = new Schema(
  {
    /** Human-readable ID used in routes, e.g. "CS-0005". */
    sessionId: { type: String, required: true, unique: true },
    studentId: { type: String, required: true, index: true },
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    /** Snapshot for listing without a join. */
    studentName: { type: String },
    studentClass: { type: String },
    provider: { type: String, enum: ['heykoala', 'mock'], required: true },
    channel: { type: String, enum: ['web', 'phone'], default: 'web' },
    /** Phone calls only: we dialled the student (outbound) or the student dialled in (inbound). */
    direction: { type: String, enum: ['outbound', 'inbound'] },
    /** Dial-in phone calls: HMAC of the one-time code shown to the student, and when it expires. */
    phoneCodeHash: { type: String, select: false },
    phoneCodeExpiresAt: { type: Date },
    phoneVerifiedAt: { type: Date },
    /** Outbound calls: wrong answers to the identity check (last 4 digits of the student ID). */
    identityCheckFailures: { type: Number, default: 0 },
    /** Provider identifier for the call, if the provider returns one. */
    providerCallId: { type: String, index: true, sparse: true },
    roomName: { type: String, index: true, sparse: true },
    agentName: { type: String },
    status: { type: String, enum: SESSION_STATUSES, default: 'pending', index: true },
    callStatus: { type: String, enum: CALL_STATUSES, default: 'initializing' },
    requestedAt: { type: Date, default: () => new Date() },
    agentJoinedAt: { type: Date },
    startedAt: { type: Date },
    endedAt: { type: Date },
    durationSeconds: { type: Number },
    endReason: { type: String },
    identityVerified: { type: Boolean, default: false },
    topics: { type: [String], default: [] },
    summaryId: { type: Schema.Types.ObjectId, ref: 'SessionSummary' },
    /** The student chose to share the (reduced) summary with their institution. */
    summaryShared: { type: Boolean, default: false },
    /** 'live' if turns arrived during the call, 'post_call' if only after it ended. */
    transcriptKind: { type: String, enum: ['live', 'post_call'] },
    /** Only set when the provider actually supplies one. */
    recordingUrl: { type: String },
    /** Hey Koala has a recording for this call (links are fetched fresh, they expire). */
    recordingAvailable: { type: Boolean, default: false },
    /** How many times we asked Hey Koala for the post-call transcript. */
    transcriptFetchAttempts: { type: Number, default: 0 },
    /** Which model the voice agent was configured with (for honest reporting). */
    liveModel: { provider: String, model: String },
    /** Language guardrail: the student's preferred language at the start, languages used, switches. */
    studentLanguage: { type: String },
    currentLanguage: { type: String },
    languagesUsed: { type: [String], default: [] },
    languageSwitches: { type: Number, default: 0 },
    languageRefusals: { type: Number, default: 0 },
    /** Abusive or harmful lines counted by the live word check in this call. */
    misuseStrikes: { type: Number, default: 0 },
    /** The backend ended (or is ending) this call because of repeated misuse. */
    endedForMisuse: { type: Boolean, default: false },
    /** The student showed distress in this call: their screen shows where to get help. Student-only. */
    wellbeingSupport: { type: Boolean, default: false },
    pipelineStatus: {
      type: String,
      enum: ['not_started', 'running', 'completed', 'failed', 'skipped_no_transcript'],
      default: 'not_started',
    },
    pipelineError: { type: String },
    isMock: { type: Boolean, default: false },
  },
  { timestamps: true },
);

counsellingSessionSchema.index({ studentId: 1, createdAt: -1 });
counsellingSessionSchema.index({ institutionId: 1, createdAt: -1 });

export type CounsellingSession = InferSchemaType<typeof counsellingSessionSchema>;
export type CounsellingSessionDoc = HydratedDocument<CounsellingSession>;
export const CounsellingSessionModel = model('CounsellingSession', counsellingSessionSchema);
