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
    registeredMobile: { type: String, required: true },
    preferredLanguage: { type: String, default: 'English' },
    profileStatus: { type: String, enum: PROFILE_STATUSES, default: 'not_started' },
    needsFollowUp: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

studentSchema.index({ institutionId: 1, studentCode: 1 }, { unique: true });
studentSchema.index({ institutionId: 1, class: 1 });

export type Student = InferSchemaType<typeof studentSchema>;
export type StudentDoc = HydratedDocument<Student>;
export const StudentModel = model('Student', studentSchema);
