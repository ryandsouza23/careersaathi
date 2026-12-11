import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { env } from '../config/environment';
import { canonicalRole } from '../config/permissions';
import { InstitutionModel, UserModel, type UserDoc, type UserRole } from '../models';
import { Errors } from '../utils/apiResponse';

const BCRYPT_ROUNDS = 12;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
// Compared against when the account does not exist, so response time does not reveal valid IDs.
const DUMMY_HASH = bcrypt.hashSync('careersaathi-timing-guard', 10);

export interface AuthContext {
  userId: string;
  name: string;
  email?: string;
  role: UserRole;
  institutionId: string;
  studentId?: string;
  /** Legacy grade-level scope for instructors, e.g. ["11", "12"]. */
  assignedClasses: string[];
  /** Raahi teachers: classes and subjects they teach. Takes precedence over assignedClasses. */
  assignments: { classId: string; subjectId: string }[];
}

interface TokenPayload {
  sub: string;
  tv: number;
}

export function hashPassword(plain: string) {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export function issueToken(user: Pick<UserDoc, '_id' | 'tokenVersion'>): string {
  const payload: TokenPayload = { sub: String(user._id), tv: user.tokenVersion ?? 0 };
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: `${env.JWT_EXPIRES_IN_HOURS}h`, algorithm: 'HS256' });
}

export function tokenMaxAgeMs() {
  return env.JWT_EXPIRES_IN_HOURS * 60 * 60 * 1000;
}

export function toAuthContext(user: UserDoc): AuthContext {
  return {
    userId: String(user._id),
    name: user.name,
    email: user.email ?? undefined,
    role: (canonicalRole(user.role) ?? user.role) as UserRole,
    institutionId: String(user.institutionId),
    studentId: user.studentId ?? undefined,
    assignedClasses: user.assignedClasses ?? [],
    assignments: (user.assignments ?? []).map((a) => ({ classId: a.classId, subjectId: a.subjectId })),
  };
}

/** Verifies a JWT and returns the live user. Throws 401 for anything invalid, expired or revoked. */
export async function resolveToken(token: string): Promise<AuthContext> {
  let payload: TokenPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as TokenPayload;
  } catch {
    throw Errors.unauthorized('Your session has ended. Please sign in again.');
  }
  if (!payload?.sub || !Types.ObjectId.isValid(payload.sub)) throw Errors.unauthorized();
  const user = await UserModel.findById(payload.sub);
  if (!user || user.status !== 'active' || (user.tokenVersion ?? 0) !== payload.tv) {
    throw Errors.unauthorized('Your session has ended. Please sign in again.');
  }
  // "Last active" for staff lists: at most one write every 5 minutes per user.
  if (!user.lastActiveAt || Date.now() - +user.lastActiveAt > 5 * 60_000) {
    await UserModel.updateOne({ _id: user._id }, { lastActiveAt: new Date() }).catch(() => undefined);
  }
  return toAuthContext(user);
}

export async function login(identifier: string, password: string) {
  const loginId = identifier.trim().toLowerCase();
  const user = await UserModel.findOne({ loginId }).select('+passwordHash +failedLoginAttempts +lockUntil');

  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);
    throw Errors.invalidCredentials();
  }
  if (user.lockUntil && user.lockUntil > new Date()) throw Errors.accountLocked();

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok || user.status !== 'active') {
    const attempts = (user.failedLoginAttempts ?? 0) + 1;
    const update: Record<string, unknown> = { failedLoginAttempts: attempts };
    if (attempts >= MAX_FAILED_ATTEMPTS) {
      update.lockUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000);
      update.failedLoginAttempts = 0;
    }
    await UserModel.updateOne({ _id: user._id }, update);
    throw Errors.invalidCredentials();
  }

  await UserModel.updateOne(
    { _id: user._id },
    { $set: { failedLoginAttempts: 0, lastLoginAt: new Date() }, $unset: { lockUntil: 1 } },
  );
  return { user, token: issueToken(user) };
}

/** Revokes every token issued to the user so far. */
export async function logout(userId: string) {
  await UserModel.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
}

/** Shape the frontend reads (shared/types/api.ts → AuthUser). */
export async function serializeUser(auth: AuthContext) {
  const institution = await InstitutionModel.findById(auth.institutionId).lean();
  return {
    id: auth.userId,
    name: auth.name,
    email: auth.email,
    role: auth.role,
    institutionId: auth.institutionId,
    institutionName: institution?.name,
    institutionCode: institution?.institutionCode,
    studentId: auth.studentId,
  };
}
