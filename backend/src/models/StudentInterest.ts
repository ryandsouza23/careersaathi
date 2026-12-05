import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';
import { PROFILE_STATUSES } from './Student';

/**
 * Questionnaire answers. Everything here is student-stated.
 * Field names follow shared/types/student.ts (StudentInterests); the extra fields
 * (interests, strengths, aspirations, …) are optional and also student-stated.
 */
/** A change the student stated during a call, layered over the original questionnaire answers. */
const profileChangeSchema = new Schema(
  {
    field: { type: String, enum: ['interests', 'favoriteSubjects', 'difficultSubjects', 'curiousCareers'], required: true },
    value: { type: String, required: true },
    change: { type: String, enum: ['added', 'removed'], required: true },
    reason: { type: String },
    sessionId: { type: String },
    at: { type: Date, default: () => new Date() },
  },
  { _id: false },
);

const focusAreaSchema = new Schema(
  { area: { type: String, required: true }, why: { type: String }, sessionId: { type: String }, at: { type: Date, default: () => new Date() } },
  { _id: false },
);

const studentInterestSchema = new Schema(
  {
    studentId: { type: String, required: true, unique: true },
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    preferredLanguage: { type: String },
    hobbies: { type: [String], default: [] },
    interests: { type: [String], default: [] },
    favoriteSubjects: { type: [String], default: [] },
    /** a.k.a. dislikedSubjects */
    difficultSubjects: { type: [String], default: [] },
    enjoyLearningAbout: { type: String },
    /** a.k.a. extracurricularActivities */
    extracurriculars: { type: String },
    projects: { type: String },
    competitions: { type: String },
    /** a.k.a. strengths */
    skills: { type: String },
    practiceExamples: { type: String },
    /** a.k.a. careerPreferences */
    curiousCareers: { type: [String], default: [] },
    /** a.k.a. aspirations */
    wantToExplore: { type: String },
    isUncertain: { type: Boolean },
    careerValues: { type: [String], default: [] },
    preferredLearningStyle: { type: String },
    constraintsSharedByStudent: { type: String },
    status: { type: String, enum: PROFILE_STATUSES, default: 'in_progress' },
    lastCompletedStep: { type: Number, default: 0 },
    /** Student-stated changes from counselling calls. The questionnaire fields above stay as answered. */
    conversationUpdates: { type: [profileChangeSchema], default: [] },
    /** Where the student agreed to focus, from the latest call that set any. */
    focusAreas: { type: [focusAreaSchema], default: [] },
  },
  { timestamps: true },
);

export type StudentInterest = InferSchemaType<typeof studentInterestSchema>;
export type StudentInterestDoc = HydratedDocument<StudentInterest>;
export const StudentInterestModel = model('StudentInterest', studentInterestSchema);
