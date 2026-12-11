import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const PROFILE_STATUSES = ['not_started', 'in_progress', 'completed'] as const;

const studentSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    /** Stored separately from studentCode. String, e.g. "123". */
    institutionCode: { type: String, required: true },
    /** String so leading zeros survive, e.g. "0024". */
    studentCode: { type: String, required: true },
    /** institutionCode + studentCode, e.g. "1230024". Never numeric. */
    studentId: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    class: { type: String, required: true, trim: true },
    section: { type: String, trim: true },
    /** Full number, only ever returned masked. */
    registeredMobile: { type: String },
    preferredLanguage: { type: String, default: 'English' },
    profileStatus: { type: String, enum: PROFILE_STATUSES, default: 'not_started' },
    needsFollowUp: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },

    // ---- Raahi school admin fields ----
    /** The school's admission number. Same as studentCode unless the school uses its own. */
    admissionNo: { type: String, trim: true },
    dob: { type: String },
    gender: { type: String, enum: ['female', 'male', 'other'] },
    stream: { type: String, enum: ['Science', 'Commerce', 'Humanities'] },
    guardianName: { type: String, trim: true },
    /** Full number, only ever returned masked. */
    guardianMobile: { type: String, trim: true },
    guardianEmail: { type: String, trim: true, lowercase: true },
    /** active, archived (left the school) or alumni (after Grade 12 promotion). */
    status: { type: String, enum: ['active', 'archived', 'alumni'], default: 'active', index: true },
    /** Denormalised from ConsentRecord / assessment assignments for fast lists and filters. */
    consentStatus: { type: String, enum: ['not_sent', 'sent', 'accepted', 'declined'], default: 'not_sent' },
    assessmentStatus: { type: String, enum: ['not_assigned', 'assigned', 'in_progress', 'completed'], default: 'not_assigned' },
    dataSource: { type: String, enum: ['synced', 'imported', 'manual'], default: 'manual' },
    /** The record's id in the school's own system, once synced. */
    externalId: { type: String },
    /** Fields changed in Raahi, with who and when: a sync never silently overwrites these. */
    raahiEdits: { type: Schema.Types.Mixed, default: {} },
    /** Last value of each field seen from the school system: tells a school-side change from a Raahi edit. */
    syncedValues: { type: Schema.Types.Mixed },
    attendancePct: { type: Number },
  },
  { timestamps: true, minimize: false },
);

studentSchema.index({ institutionId: 1, studentCode: 1 }, { unique: true });
studentSchema.index({ institutionId: 1, class: 1 });
studentSchema.index(
  { institutionId: 1, admissionNo: 1 },
  { unique: true, partialFilterExpression: { admissionNo: { $type: 'string' } } },
);

export type Student = InferSchemaType<typeof studentSchema>;
export type StudentDoc = HydratedDocument<Student>;
export const StudentModel = model('Student', studentSchema);
