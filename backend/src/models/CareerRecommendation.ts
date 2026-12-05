import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const sourceRefSchema = new Schema({ label: { type: String, required: true }, url: String }, { _id: false });

const pathwaySchema = new Schema(
  {
    title: { type: String, required: true },
    description: String,
    rationale: String,
    relevantSubjects: { type: [String], default: [] },
    educationRoutes: { type: [String], default: [] },
    requirements: { type: [String], default: [] },
    skills: { type: [String], default: [] },
    nextSteps: { type: [String], default: [] },
    sources: { type: [sourceRefSchema], default: [] },
    /** Always true for AI-generated pathways: facts must be checked on official sources. */
    needsVerification: { type: Boolean, default: true },
    status: { type: String, default: 'exploring' },
  },
  { _id: false },
);

const careerRecommendationSchema = new Schema(
  {
    studentId: { type: String, required: true, index: true },
    sessionId: { type: String, required: true, unique: true },
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    pathways: { type: [pathwaySchema], default: [] },
    rationale: { type: String },
    requirements: { type: [String], default: [] },
    preparationSteps: { type: [String], default: [] },
    officialSources: { type: [sourceRefSchema], default: [] },
    skillsToDevelop: { type: [String], default: [] },
    openQuestions: { type: [String], default: [] },
    interestsExplored: { type: [String], default: [] },
    subjectsDiscussed: { type: [String], default: [] },
    generatedAt: { type: Date, default: () => new Date() },
    generatedBy: { provider: String, model: String },
    isMock: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export type CareerRecommendation = InferSchemaType<typeof careerRecommendationSchema>;
export type CareerPathway = InferSchemaType<typeof pathwaySchema>;
export type CareerRecommendationDoc = HydratedDocument<CareerRecommendation>;
export const CareerRecommendationModel = model('CareerRecommendation', careerRecommendationSchema);
