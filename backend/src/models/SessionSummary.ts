import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const sessionSummarySchema = new Schema(
  {
    sessionId: { type: String, required: true, unique: true },
    studentId: { type: String, required: true, index: true },
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    sessionSummary: { type: String, required: true },
    topicsDiscussed: { type: [String], default: [] },
    /** Private reflections: never sent to staff. */
    studentInsights: { type: [String], default: [] },
    careerPathsExplored: { type: [String], default: [] },
    nextSteps: { type: [String], default: [] },
    openQuestions: { type: [String], default: [] },
    /** Private: never sent to staff. */
    changesToProfile: { type: [String], default: [] },
    generatedAt: { type: Date, default: () => new Date() },
    generatedBy: { provider: String, model: String },
    isMock: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export type SessionSummary = InferSchemaType<typeof sessionSummarySchema>;
export type SessionSummaryDoc = HydratedDocument<SessionSummary>;
export const SessionSummaryModel = model('SessionSummary', sessionSummarySchema);
