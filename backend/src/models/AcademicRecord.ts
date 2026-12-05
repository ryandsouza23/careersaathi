import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const academicRecordSchema = new Schema(
  {
    studentId: { type: String, required: true, index: true },
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    subject: { type: String, required: true, trim: true },
    assessmentName: { type: String, required: true, trim: true },
    marks: { type: Number },
    maximumMarks: { type: Number },
    grade: { type: String, trim: true },
    assessmentDate: { type: Date, required: true },
    /** Where the record came from, e.g. "Mid-term report card". */
    source: { type: String, required: true, trim: true },
    /** Display name of the staff member who added it. */
    uploadedBy: { type: String },
    uploadedById: { type: Schema.Types.ObjectId, ref: 'User' },
    notes: { type: String, trim: true },
  },
  { timestamps: true },
);

academicRecordSchema.index({ studentId: 1, assessmentDate: -1 });

export type AcademicRecord = InferSchemaType<typeof academicRecordSchema>;
export type AcademicRecordDoc = HydratedDocument<AcademicRecord>;
export const AcademicRecordModel = model('AcademicRecord', academicRecordSchema);
