import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { CONCERN_CATEGORIES } from '../agents/guardrails';

/**
 * A safety concern in a call: raised by the agent (report_concern), the live word check, or the
 * post-call review. Holds no transcript: staff see the category, severity and time only.
 */
const safetyEventSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', index: true },
    studentId: { type: String, index: true },
    studentName: { type: String },
    studentClass: { type: String },
    sessionId: { type: String, index: true },
    /** Phone calls before the one-time code was accepted. */
    attemptId: { type: String },
    category: { type: String, enum: CONCERN_CATEGORIES, required: true },
    severity: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    source: { type: String, enum: ['agent', 'live_filter', 'post_call_review'], required: true },
    /** Short description without quotes of what was said. */
    note: { type: String, maxlength: 300 },
    /** What the agent was told to do (report_concern): redirect, final_warning, end_call or support. */
    actionTaken: { type: String, enum: ['redirect', 'final_warning', 'end_call', 'support'] },
    /** Post-call review: the AI itself did not follow the rules. */
    agentSlip: { type: Boolean, default: false },
    status: { type: String, enum: ['open', 'reviewed'], default: 'open', index: true },
    reviewedBy: { type: String },
    reviewedAt: { type: Date },
  },
  { timestamps: true },
);

export type SafetyEvent = InferSchemaType<typeof safetyEventSchema>;
export type SafetyEventDoc = HydratedDocument<SafetyEvent>;
export const SafetyEventModel = model('SafetyEvent', safetyEventSchema);
