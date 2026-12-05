import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

export const ROLES = ['institution_admin', 'instructor', 'student'] as const;
export type UserRole = (typeof ROLES)[number];

const userSchema = new Schema(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true, index: true },
    /** Set for student accounts only: the combined ID, e.g. "1230024". */
    studentId: { type: String, index: true, sparse: true },
    name: { type: String, required: true, trim: true },
    /** What the user types to sign in: staff email or student ID (lower-cased). */
    loginId: { type: String, required: true, unique: true, lowercase: true, trim: true },
    email: { type: String, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true },
    status: { type: String, enum: ['active', 'disabled'], default: 'active' },
    /** Instructors only: classes they may see. Empty = every class in the institution. */
    assignedClasses: { type: [String], default: [] },
    failedLoginAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false },
    /** Incremented on logout so earlier tokens stop working. */
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: { type: Date },
  },
  { timestamps: true },
);

export type User = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<User>;
export const UserModel = model('User', userSchema);
