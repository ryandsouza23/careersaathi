import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

import { ROLES } from '../config/permissions';

export { ROLES, type UserRole } from '../config/permissions';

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
    /** invited: created by an invite that has not been accepted yet (cannot sign in). */
    status: { type: String, enum: ['active', 'invited', 'disabled'], default: 'active' },
    /**
     * Instructors (legacy CareerSaathi): grades they may see, e.g. ["11", "12"]. Empty = every class.
     * Raahi teachers use `assignments` instead, which take precedence when present.
     */
    assignedClasses: { type: [String], default: [] },
    /** Teachers: the classes and subjects they teach, e.g. { classId: "10-A", subjectId: "mat" }. */
    assignments: {
      type: [{ _id: false, classId: { type: String, required: true }, subjectId: { type: String, required: true } }],
      default: [],
    },
    invitedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    lastActiveAt: { type: Date },
    /** Staff one-time-code failures (separate from password failures). */
    otpFailures: { type: Number, default: 0, select: false },
    otpLockUntil: { type: Date, select: false },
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
