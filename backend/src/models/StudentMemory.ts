import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const MEMORY_TYPES = ['interest', 'goal', 'open_question', 'insight', 'change', 'strength', 'preference'] as const;
export const MEMORY_SOURCES = ['student_stated', 'exploratory_inference', 'institution', 'ai_generated'] as const;

const memoryItemSchema = new Schema(
  {
    itemId: { type: String, required: true },
    type: { type: String, enum: MEMORY_TYPES, required: true },
    text: { type: String, required: true },
    reason: { type: String },
    /** Who the information came from. AI guesses stay 'exploratory_inference'. */
    sourceType: { type: String, enum: MEMORY_SOURCES, required: true },
    confidence: { type: String, enum: ['confirmed', 'tentative'], default: 'tentative' },
    verifiedByStudent: { type: Boolean, default: false },
    /** superseded = the student changed their mind; rejected = the student said it is wrong. */
    status: { type: String, enum: ['active', 'superseded', 'rejected'], default: 'active' },
    supersededBy: { type: String },
    sessionId: { type: String },
  },
  { timestamps: true, _id: false },
);

const studentMemorySchema = new Schema(
  {
    studentId: { type: String, required: true, unique: true },
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    memoryItems: { type: [memoryItemSchema], default: [] },
  },
  { timestamps: true },
);

export type StudentMemory = InferSchemaType<typeof studentMemorySchema>;
export type MemoryItem = InferSchemaType<typeof memoryItemSchema>;
export type StudentMemoryDoc = HydratedDocument<StudentMemory>;
export const StudentMemoryModel = model('StudentMemory', studentMemorySchema);
