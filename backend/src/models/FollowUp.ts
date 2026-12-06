import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const FOLLOW_UP_STATUSES = ['scheduled', 'cancelled', 'completed', 'missed'] as const;

/**
 * A follow-up conversation the student agreed to during a call. For now it is a reminder on the
 * student's dashboard; when FOLLOWUP_AUTO_CALL is on, the scheduler also rings them.
 */
const followUpSchema = new Schema(
  {
    studentId: { type: String, required: true, index: true },
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    /** The call in which it was booked. */
    sessionId: { type: String },
    scheduledFor: { type: Date, required: true, index: true },
    timeZone: { type: String, default: 'Asia/Kolkata' },
    /** What to pick up next time (student-agreed). */
    topics: { type: [String], default: [] },
    channel: { type: String, enum: ['phone', 'web', 'either'], default: 'either' },
    status: { type: String, enum: FOLLOW_UP_STATUSES, default: 'scheduled', index: true },
    bookedBy: { type: String, enum: ['agent', 'student'], default: 'agent' },
    /** The call that fulfilled it, once the student talked again. */
    completedSessionId: { type: String },
    cancelledAt: { type: Date },
    // Outbound calling (FOLLOWUP_AUTO_CALL=true): attempts made by the follow-up scheduler.
    autoCallAttempts: { type: Number, default: 0 },
    lastAutoCallAt: { type: Date },
  },
  { timestamps: true },
);

export type FollowUp = InferSchemaType<typeof followUpSchema>;
export type FollowUpDoc = HydratedDocument<FollowUp>;
export const FollowUpModel = model('FollowUp', followUpSchema);
