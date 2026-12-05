import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const SHARE_STATUSES = ['pending', 'approved', 'declined', 'revoked', 'cancelled'] as const;
export type ShareStatus = (typeof SHARE_STATUSES)[number];

/**
 * One request from a class teacher, or one share started by the student, for a single session.
 * A teacher may read a session's summary/transcript only through an `approved` record that covers it.
 * Nothing becomes visible without the student's action (approving a request or sharing directly).
 */
const recordShareSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    sessionId: { type: String, required: true, index: true },
    studentId: { type: String, required: true, index: true },
    teacherUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    /** Snapshots for listing without a join. */
    teacherName: { type: String },
    studentName: { type: String },
    studentClass: { type: String },
    summary: { type: Boolean, default: false },
    transcript: { type: Boolean, default: false },
    origin: { type: String, enum: ['teacher_request', 'student_share'], required: true },
    /** Optional note from the teacher explaining the request. */
    reason: { type: String, trim: true, maxlength: 300 },
    status: { type: String, enum: SHARE_STATUSES, default: 'pending', index: true },
    respondedAt: { type: Date },
  },
  { timestamps: true },
);

recordShareSchema.index({ sessionId: 1, teacherUserId: 1, status: 1 });

export type RecordShare = InferSchemaType<typeof recordShareSchema>;
export type RecordShareDoc = HydratedDocument<RecordShare>;
export const RecordShareModel = model('RecordShare', recordShareSchema);
