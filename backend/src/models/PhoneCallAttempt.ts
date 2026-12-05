import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

/**
 * An incoming phone call before the caller has proved who they are with their one-time code.
 * Linked to a counselling session once verify_code succeeds. Kept for a day.
 */
const phoneCallAttemptSchema = new Schema({
  attemptId: { type: String, required: true, unique: true },
  roomName: { type: String, index: true },
  /** Last 4 digits only, for troubleshooting. */
  callerLast4: { type: String },
  failedTries: { type: Number, default: 0 },
  sessionId: { type: String },
  verifiedAt: { type: Date },
  createdAt: { type: Date, default: () => new Date(), expires: 60 * 60 * 24 },
});

export type PhoneCallAttempt = InferSchemaType<typeof phoneCallAttemptSchema>;
export type PhoneCallAttemptDoc = HydratedDocument<PhoneCallAttempt>;
export const PhoneCallAttemptModel = model('PhoneCallAttempt', phoneCallAttemptSchema);
