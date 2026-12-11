/**
 * Staff sign-in for the Raahi admin portal: email → one-time code → (admins) a second code.
 * - /otp/request always answers 200 with a challenge, whether or not the email exists.
 * - Codes are 6 digits, stored only as an HMAC, valid for 5 minutes, 5 tries per challenge.
 * - 10 wrong codes for one account lock it for 15 minutes.
 * - Admins and the Raahi team get a second code by email (the agreed 2-step check until an
 *   authenticator-app enrolment screen exists).
 * - Development and tests accept RAAHI_DEMO_OTP as well as the real code.
 */
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { env, isProduction } from '../config/environment';
import { isAdminRole, roleLabel } from '../config/permissions';
import { InstitutionModel, InviteModel, OtpChallengeModel, UserModel, type UserDoc } from '../models';
import { AppError } from '../utils/apiResponse';
import { hmac, maskEmail, randomToken, safeEqual, sha256 } from '../utils/crypto';
import { logActivity } from './activityService';
import { hashPassword, issueToken, serializeUser, toAuthContext } from './authService';
import { sendMessage } from './messagingService';

const CODE_TTL_SECONDS = 300;
const MAX_TRIES_PER_CHALLENGE = 5;
const MAX_FAILURES_PER_ACCOUNT = 10;
const LOCK_MINUTES = 15;
const INVITE_DAYS = 7;

const invalidCode = () => new AppError(400, 'INVALID_CODE', "That code isn't right. Check the latest email and try again.");
const expired = () => new AppError(400, 'CHALLENGE_EXPIRED', 'This code has expired. Please ask for a new one.');
const tooMany = () =>
  new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong codes. Please wait 15 minutes and ask for a new code.');

function newCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

async function createChallenge(user: UserDoc | null, purpose: 'sign_in' | 'second_factor', opts: { send?: boolean } = {}) {
  const challengeId = `ch_${randomToken(18)}`;
  const code = newCode();
  await OtpChallengeModel.create({
    challengeId,
    userId: user?._id,
    purpose,
    codeHash: hmac(`${challengeId}:${code}`, 'otp'),
    expiresAt: new Date(Date.now() + CODE_TTL_SECONDS * 1000),
  });
  if (user?.email && opts.send !== false) {
    const second = purpose === 'second_factor';
    await sendMessage({
      channel: 'email',
      to: user.email,
      template: second ? 'staff_second_code' : 'staff_sign_in_code',
      subject: second ? 'Your Raahi 2-step check code' : 'Your Raahi sign-in code',
      text: `${second ? 'Your Raahi 2-step check code' : 'Your Raahi sign-in code'} is ${code}. It expires in 5 minutes. If you did not try to sign in, ignore this email.`,
    });
  }
  return challengeId;
}

/** POST /api/auth/otp/request. Same answer whether or not the email belongs to a staff account. */
export async function requestOtp(email: string) {
  const normalized = email.trim().toLowerCase();
  const user = await UserModel.findOne({ email: normalized, role: { $ne: 'student' }, status: 'active' }).select('+otpLockUntil');
  const locked = user?.otpLockUntil && user.otpLockUntil > new Date();
  // A locked account gets no email; verifying then answers TOO_MANY_ATTEMPTS until the lock ends.
  const challengeId = await createChallenge(user, 'sign_in', { send: !locked });
  return { challengeId, maskedEmail: maskEmail(normalized), expiresInSeconds: CODE_TTL_SECONDS };
}

function demoCodeMatches(code: string) {
  return !isProduction && !!env.RAAHI_DEMO_OTP && safeEqual(code, env.RAAHI_DEMO_OTP);
}

async function recordFailure(userId: unknown) {
  if (!userId) return;
  const user = await UserModel.findOneAndUpdate({ _id: userId }, { $inc: { otpFailures: 1 } }, { new: true }).select('+otpFailures');
  if ((user?.otpFailures ?? 0) >= MAX_FAILURES_PER_ACCOUNT) {
    await UserModel.updateOne({ _id: userId }, { otpFailures: 0, otpLockUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) });
  }
}

/** Checks a code against a challenge; consumes the challenge on success. Returns the user. */
async function checkCode(challengeId: string, code: string, purpose: 'sign_in' | 'second_factor') {
  if (!/^\d{6}$/.test(code)) {
    throw new AppError(400, 'INVALID_CODE', purpose === 'sign_in' ? 'Enter the 6-digit code from your email.' : 'Enter the 6-digit code from your second email.');
  }
  const ch = await OtpChallengeModel.findOne({ challengeId, purpose });
  if (!ch || ch.consumedAt || ch.expiresAt < new Date()) throw expired();
  if (ch.attempts >= MAX_TRIES_PER_CHALLENGE) throw tooMany();

  const user = ch.userId ? await UserModel.findById(ch.userId).select('+otpLockUntil') : null;
  if (user?.otpLockUntil && user.otpLockUntil > new Date()) throw tooMany();

  const ok = !!user && (safeEqual(hmac(`${challengeId}:${code}`, 'otp'), ch.codeHash) || demoCodeMatches(code));
  if (!ok || !user || user.status !== 'active') {
    ch.attempts += 1;
    await ch.save();
    await recordFailure(ch.userId);
    if (ch.attempts >= MAX_TRIES_PER_CHALLENGE) throw tooMany();
    throw invalidCode();
  }
  ch.consumedAt = new Date();
  await ch.save();
  await UserModel.updateOne({ _id: user._id }, { $set: { otpFailures: 0 }, $unset: { otpLockUntil: 1 } });
  return user;
}

async function assertSchoolOpen(user: UserDoc) {
  if (user.role === 'super_admin') return;
  const school = await InstitutionModel.findById(user.institutionId).select('status').lean();
  if (school?.status === 'suspended') {
    throw new AppError(403, 'SCHOOL_SUSPENDED', 'Your school’s Raahi account is suspended. Please contact the Raahi team.');
  }
}

async function completeSignIn(user: UserDoc, method: string) {
  await assertSchoolOpen(user);
  await UserModel.updateOne({ _id: user._id }, { lastLoginAt: new Date(), lastActiveAt: new Date() });
  const auth = toAuthContext(user);
  await logActivity(auth, { category: 'auth', action: method });
  return { user: await serializeUser(auth), token: issueToken(user) };
}

/** POST /api/auth/otp/verify → { user, token } or { twoFactorRequired, challengeId }. */
export async function verifyOtp(challengeId: string, code: string) {
  const user = await checkCode(challengeId, code, 'sign_in');
  if (isAdminRole(user.role)) {
    await assertSchoolOpen(user);
    return { twoFactorRequired: true as const, challengeId: await createChallenge(user, 'second_factor') };
  }
  return completeSignIn(user, 'Signed in with one-time code');
}

/** POST /api/auth/2fa/verify → { user, token }. */
export async function verifySecondFactor(challengeId: string, code: string) {
  const user = await checkCode(challengeId, code, 'second_factor');
  return completeSignIn(user, 'Signed in with one-time code and 2-step check');
}

// ---------------------------------------------------------------- Invites

function inviteLink(token: string) {
  const base = env.FRONTEND_URL.split(',')[0]!.trim().replace(/\/$/, '');
  return `${base}/invite/${encodeURIComponent(token)}`;
}

/** Creates the invite for an already-created invited user and emails the link. */
export async function createInvite(user: UserDoc, invitedBy: { userId: string; name: string }, schoolName: string, token = randomToken(32)) {
  await InviteModel.deleteMany({ userId: user._id, acceptedAt: { $exists: false } });
  await InviteModel.create({
    institutionId: user.institutionId,
    tokenHash: sha256(token),
    userId: user._id,
    email: user.email,
    name: user.name,
    role: user.role,
    assignments: user.assignments ?? [],
    invitedById: invitedBy.userId,
    invitedByName: invitedBy.name,
    expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
  });
  await sendMessage({
    channel: 'email',
    to: user.email!,
    template: 'staff_invite',
    subject: `You're invited to ${schoolName} on Raahi`,
    text: `${invitedBy.name} invited you to join ${schoolName} on Raahi as ${roleLabel(user.role)}. Accept within ${INVITE_DAYS} days: ${inviteLink(token)}`,
  });
  return token;
}

async function findInvite(token: string) {
  const invite = await InviteModel.findOne({ tokenHash: sha256(token) });
  if (!invite || invite.acceptedAt) {
    throw new AppError(404, 'INVITE_NOT_FOUND', 'This invite link has expired or was already used. Ask your school admin for a new one.');
  }
  if (invite.expiresAt < new Date()) {
    throw new AppError(410, 'INVITE_EXPIRED', 'This invite link has expired. Ask your school admin to send a new one.');
  }
  return invite;
}

/** GET /api/invites/:token */
export async function getInvite(token: string) {
  const invite = await findInvite(token);
  const school = await InstitutionModel.findById(invite.institutionId).select('name').lean();
  return {
    email: invite.email,
    name: invite.name ?? undefined,
    role: invite.role,
    schoolName: school?.name ?? 'your school',
    invitedBy: invite.invitedByName ?? 'Your school admin',
    assignments: invite.assignments.map((a) => ({ classId: a.classId!, subjectId: a.subjectId! })),
  };
}

/**
 * POST /api/invites/:token/accept { name, password?, agree }. The link proves the person owns the
 * email, so accepting activates the account and signs them in. A password is optional: staff can
 * always sign in with an email code; the password is a fallback.
 */
export async function acceptInvite(token: string, input: { name?: string; password?: string; agree: boolean }) {
  if (!input.agree) throw new AppError(400, 'VALIDATION_ERROR', 'Please accept the data protection terms to continue.');
  const invite = await findInvite(token);
  const user = await UserModel.findById(invite.userId);
  if (!user || user.status === 'disabled') throw new AppError(404, 'INVITE_NOT_FOUND', 'This invite is no longer valid. Ask your school admin for a new one.');
  if (input.name?.trim()) user.name = input.name.trim();
  if (input.password) user.passwordHash = await hashPassword(input.password);
  user.status = 'active';
  await user.save();
  invite.acceptedAt = new Date();
  await invite.save();
  const auth = toAuthContext(user);
  await logActivity(auth, { category: 'auth', action: 'Accepted staff invite' });
  await UserModel.updateOne({ _id: user._id }, { lastLoginAt: new Date(), lastActiveAt: new Date() });
  return { user: await serializeUser(auth), token: issueToken(user) };
}

/** Invited staff can't sign in with a password until they accept, so they get an unusable one. */
export function unusablePasswordHash() {
  return bcrypt.hash(randomToken(24), 4);
}
