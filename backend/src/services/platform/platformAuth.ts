/**
 * Raahi Ops sign-in: email + password, then an authenticator-app code (enrolment is forced on first
 * sign-in, with 10 one-time recovery codes). 5 wrong passwords or codes lock the account for 15
 * minutes. Sessions are server-side records referenced by a JWT in the rh_ops cookie, with a maximum
 * age (PLATFORM_SESSION_HOURS) and an idle timeout (PLATFORM_IDLE_MINUTES).
 */
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { env, isProduction } from '../../config/environment';
import {
  PlatformChallengeModel,
  PlatformInviteModel,
  PlatformSessionModel,
  PlatformUserModel,
  type CompanyRole,
  type PlatformUserDoc,
} from '../../models';
import { AppError } from '../../utils/apiResponse';
import { decryptJson, encryptJson, randomToken, safeEqual, sha256 } from '../../utils/crypto';
import { newTotpSecret, otpauthUrl, verifyTotp } from '../../utils/totp';
import { platformAudit } from './platformAudit';

export const PLATFORM_COOKIE = 'rh_ops';
const AUDIENCE = 'raahi-ops';
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const CHALLENGE_MINUTES = 10;
const DUMMY_HASH = bcrypt.hashSync('raahi-ops-timing-guard', 10);

export interface PlatformAuth {
  userId: string;
  sessionId: string;
  name: string;
  email: string;
  role: CompanyRole;
  ip?: string;
}

const invalidCredentials = () => new AppError(401, 'INVALID_CREDENTIALS', 'That email and password do not match.');
const challengeExpired = () => new AppError(400, 'INVALID_CODE', 'Your sign-in expired. Please sign in again.');

function lockedError(until: Date) {
  const at = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(until);
  return new AppError(423, 'ACCOUNT_LOCKED', `Too many attempts. This account is locked until ${at}.`, { unlocksAt: until.toISOString() });
}

export const toUser = (u: { _id: unknown; name: string; email: string; role: string }) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role as CompanyRole });

export function hashPlatformPassword(p: string) {
  return bcrypt.hash(p, 12);
}

async function recordFailure(user: PlatformUserDoc) {
  const failed = ((user as any).failedAttempts ?? 0) + 1;
  if (failed >= MAX_FAILURES) {
    const until = new Date(Date.now() + LOCK_MINUTES * 60_000);
    await PlatformUserModel.updateOne({ _id: user._id }, { failedAttempts: 0, lockUntil: until });
    await platformAudit({ system: 'Raahi Ops' }, { action: `Account locked after ${MAX_FAILURES} failed attempts: ${user.email}` });
    return until;
  }
  await PlatformUserModel.updateOne({ _id: user._id }, { failedAttempts: failed });
  return null;
}

async function loadForAuth(id: unknown) {
  return PlatformUserModel.findById(id).select('+passwordHash +totpSecret +lastTotpStep +recoveryCodeHashes +failedAttempts +lockUntil');
}

async function newChallenge(userId: unknown, step: 'mfa' | 'enrol') {
  const challengeId = `pc_${randomToken(18)}`;
  await PlatformChallengeModel.create({ challengeId, userId, step, expiresAt: new Date(Date.now() + CHALLENGE_MINUTES * 60_000) });
  return { step, challengeId };
}

/** POST /auth/login → { step: 'mfa' | 'enrol', challengeId }. Same error for unknown email and wrong password. */
export async function login(email: string, password: string, ip?: string) {
  const user = await PlatformUserModel.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash +failedAttempts +lockUntil');
  if (!user || user.status !== 'active' || !user.passwordHash) {
    await bcrypt.compare(password, DUMMY_HASH);
    await platformAudit({ system: 'Raahi Ops' }, { action: 'Failed sign-in (unknown or inactive account)', ip });
    throw invalidCredentials();
  }
  if (user.lockUntil && user.lockUntil > new Date()) throw lockedError(user.lockUntil);
  if (!(await bcrypt.compare(password, user.passwordHash))) {
    const until = await recordFailure(user);
    await platformAudit({ system: 'Raahi Ops' }, { action: `Failed sign-in: ${user.email}`, ip });
    if (until) throw lockedError(until);
    throw invalidCredentials();
  }
  await PlatformUserModel.updateOne({ _id: user._id }, { failedAttempts: 0 });
  return newChallenge(user._id, user.mfaEnabled ? 'mfa' : 'enrol');
}

async function findChallenge(challengeId: string) {
  const ch = await PlatformChallengeModel.findOne({ challengeId });
  if (!ch || ch.expiresAt < new Date()) throw challengeExpired();
  return ch;
}

/** POST /auth/mfa/setup (enrolment only) → { otpauthUrl, secret }. */
export async function mfaSetup(challengeId: string) {
  const ch = await findChallenge(challengeId);
  if (ch.step !== 'enrol') throw challengeExpired();
  const user = await PlatformUserModel.findById(ch.userId);
  if (!user) throw challengeExpired();
  // Same secret for repeat calls on one challenge, so the QR on screen always matches what verify checks.
  let secret = ch.pendingSecret ? decryptJson<string>(ch.pendingSecret) : null;
  if (!secret) {
    secret = newTotpSecret();
    ch.pendingSecret = encryptJson(secret);
    await ch.save();
  }
  return { otpauthUrl: otpauthUrl(secret, user.email), secret: secret.match(/.{1,4}/g)!.join(' ') };
}

function demoCode(code: string) {
  return !isProduction && !!env.RAAHI_DEMO_OTP && safeEqual(code, env.RAAHI_DEMO_OTP);
}

const recoveryCode = () => `${crypto.randomBytes(2).toString('hex')}-${crypto.randomBytes(2).toString('hex')}`;

async function startSession(user: PlatformUserDoc, ip?: string) {
  const now = new Date();
  const session = await PlatformSessionModel.create({ userId: user._id, lastSeenAt: now, expiresAt: new Date(+now + env.PLATFORM_SESSION_HOURS * 3_600_000), ip });
  await PlatformUserModel.updateOne({ _id: user._id }, { lastActiveAt: now, failedAttempts: 0, $unset: { lockUntil: 1 } });
  const token = jwt.sign({ sub: String(user._id), sid: String(session._id) }, env.JWT_SECRET, { audience: AUDIENCE, expiresIn: `${env.PLATFORM_SESSION_HOURS}h`, algorithm: 'HS256' });
  return token;
}

/** POST /auth/mfa/verify → { user, recoveryCodes? }, plus the session token for the cookie. */
export async function mfaVerify(challengeId: string, code: string, ip?: string) {
  const ch = await findChallenge(challengeId);
  const user = await loadForAuth(ch.userId);
  if (!user || user.status !== 'active') throw challengeExpired();
  if (user.lockUntil && user.lockUntil > new Date()) throw lockedError(user.lockUntil);
  const trimmed = String(code ?? '').replace(/\s/g, '');

  let step: number | null = null;
  if (ch.step === 'enrol') {
    const secret = decryptJson<string>(ch.pendingSecret);
    if (!secret) throw new AppError(400, 'INVALID_CODE', 'Scan the QR code first, then enter the code from the app.');
    step = verifyTotp(secret, trimmed) ?? (demoCode(trimmed) ? -1 : null);
    if (step != null) {
      const codes = Array.from({ length: 10 }, recoveryCode);
      user.totpSecret = encryptJson(secret);
      user.mfaEnabled = true;
      user.lastTotpStep = step >= 0 ? step : undefined;
      user.recoveryCodeHashes = codes.map(sha256);
      await user.save();
      await ch.deleteOne();
      await platformAudit({ userId: String(user._id), name: user.name, role: user.role as CompanyRole, ip }, { action: 'Set up authenticator app' });
      await platformAudit({ userId: String(user._id), name: user.name, role: user.role as CompanyRole, ip }, { action: 'Signed in' });
      return { user: toUser(user), recoveryCodes: codes, token: await startSession(user, ip) };
    }
  } else {
    const secret = decryptJson<string>(user.totpSecret);
    step = (secret ? verifyTotp(secret, trimmed, user.lastTotpStep ?? -1) : null) ?? (demoCode(trimmed) ? -1 : null);
    if (step != null) {
      if (step >= 0) user.lastTotpStep = step;
      await user.save();
      await ch.deleteOne();
      await platformAudit({ userId: String(user._id), name: user.name, role: user.role as CompanyRole, ip }, { action: 'Signed in' });
      return { user: toUser(user), token: await startSession(user, ip) };
    }
  }
  ch.attempts += 1;
  await ch.save();
  const until = await recordFailure(user);
  if (until) {
    await ch.deleteOne();
    throw lockedError(until);
  }
  throw new AppError(400, 'INVALID_CODE', "That code didn't work. Check the time on your phone and try the newest code.");
}

/** POST /auth/recovery: a one-time recovery code instead of the app. The code is used up. */
export async function recovery(challengeId: string, code: string, ip?: string) {
  const ch = await findChallenge(challengeId);
  if (ch.step !== 'mfa') throw challengeExpired();
  const user = await loadForAuth(ch.userId);
  if (!user || user.status !== 'active') throw challengeExpired();
  if (user.lockUntil && user.lockUntil > new Date()) throw lockedError(user.lockUntil);
  const h = sha256(String(code ?? '').trim().toLowerCase());
  const list = user.recoveryCodeHashes ?? [];
  if (!list.includes(h)) {
    const until = await recordFailure(user);
    if (until) throw lockedError(until);
    throw new AppError(400, 'INVALID_CODE', "That recovery code didn't work.");
  }
  user.recoveryCodeHashes = list.filter((x) => x !== h);
  await user.save();
  await ch.deleteOne();
  await platformAudit({ userId: String(user._id), name: user.name, role: user.role as CompanyRole, ip }, { action: `Signed in with a recovery code (${user.recoveryCodeHashes.length} left)` });
  return { user: toUser(user), token: await startSession(user, ip) };
}

/** Reads the cookie token. Returns null for anything missing, expired, idle, revoked or disabled. */
export async function resolvePlatformToken(token: string | undefined, ip?: string): Promise<PlatformAuth | null> {
  if (!token) return null;
  let payload: { sub?: string; sid?: string };
  try {
    payload = jwt.verify(token, env.JWT_SECRET, { audience: AUDIENCE, algorithms: ['HS256'] }) as { sub?: string; sid?: string };
  } catch {
    return null;
  }
  if (!payload.sub || !payload.sid || !Types.ObjectId.isValid(payload.sid)) return null;
  const session = await PlatformSessionModel.findById(payload.sid);
  const now = Date.now();
  if (!session || session.revokedAt || +session.expiresAt < now || now - +session.lastSeenAt > env.PLATFORM_IDLE_MINUTES * 60_000) return null;
  const user = await PlatformUserModel.findById(payload.sub);
  if (!user || user.status !== 'active' || String(session.userId) !== String(user._id)) return null;
  if (now - +session.lastSeenAt > 60_000) {
    session.lastSeenAt = new Date(now);
    await session.save();
    await PlatformUserModel.updateOne({ _id: user._id }, { lastActiveAt: new Date(now) });
  }
  return { userId: String(user._id), sessionId: String(session._id), name: user.name, email: user.email, role: user.role as CompanyRole, ip };
}

export async function logout(auth: PlatformAuth | null, everywhere: boolean) {
  if (!auth) return;
  if (everywhere) await PlatformSessionModel.updateMany({ userId: auth.userId, revokedAt: { $exists: false } }, { revokedAt: new Date() });
  else await PlatformSessionModel.updateOne({ _id: auth.sessionId }, { revokedAt: new Date() });
  await platformAudit(auth, { action: everywhere ? 'Signed out everywhere' : 'Signed out' });
}

export async function revokeAllSessions(userId: unknown) {
  await PlatformSessionModel.updateMany({ userId, revokedAt: { $exists: false } }, { revokedAt: new Date() });
}

export async function changePassword(auth: PlatformAuth, current: string, next: string) {
  if (next.length < 12) throw new AppError(400, 'VALIDATION_ERROR', 'Use at least 12 characters for your new password.');
  const user = await loadForAuth(auth.userId);
  if (!user?.passwordHash || !(await bcrypt.compare(current, user.passwordHash))) {
    throw new AppError(400, 'INVALID_CREDENTIALS', 'Your current password is not right.');
  }
  user.passwordHash = await hashPlatformPassword(next);
  await user.save();
  // Other browsers are signed out; this one stays.
  await PlatformSessionModel.updateMany({ userId: auth.userId, _id: { $ne: auth.sessionId }, revokedAt: { $exists: false } }, { revokedAt: new Date() });
  await platformAudit(auth, { action: 'Changed password' });
}

// ---------------------------------------------------------------- Invites (company staff)

export function platformInviteLink(token: string) {
  return `${env.PLATFORM_FRONTEND_URL.replace(/\/$/, '')}/invite/${encodeURIComponent(token)}`;
}

export async function createPlatformInvite(userId: unknown, invitedByName: string, token = randomToken(32)) {
  await PlatformInviteModel.deleteMany({ userId, acceptedAt: { $exists: false } });
  await PlatformInviteModel.create({ tokenHash: sha256(token), userId, invitedByName, expiresAt: new Date(Date.now() + 7 * 86_400_000) });
  return token;
}

async function findInvite(token: string) {
  const inv = await PlatformInviteModel.findOne({ tokenHash: sha256(token) });
  if (!inv || inv.acceptedAt || inv.expiresAt < new Date()) {
    throw new AppError(404, 'NOT_FOUND', 'This invite link has expired or was already used. Ask an owner for a new one.');
  }
  return inv;
}

export async function getInvite(token: string) {
  const inv = await findInvite(token);
  const user = await PlatformUserModel.findById(inv.userId).lean();
  if (!user) throw new AppError(404, 'NOT_FOUND', 'This invite link has expired or was already used.');
  return { email: user.email, role: user.role, invitedBy: inv.invitedByName ?? 'Raahi', expiresAt: inv.expiresAt.toISOString() };
}

/** POST /invites/:token/accept { name, password } → { step: 'enrol', challengeId }. */
export async function acceptInvite(token: string, name: string, password: string, ip?: string) {
  if (password.length < 12) throw new AppError(400, 'VALIDATION_ERROR', 'Use at least 12 characters for your password.');
  const inv = await findInvite(token);
  const user = await PlatformUserModel.findById(inv.userId);
  if (!user || user.status === 'disabled') throw new AppError(404, 'NOT_FOUND', 'This invite link has expired or was already used.');
  user.name = name.trim() || user.name;
  user.passwordHash = await hashPlatformPassword(password);
  user.status = 'active';
  user.mfaEnabled = false;
  await user.save();
  inv.acceptedAt = new Date();
  await inv.save();
  await platformAudit({ userId: String(user._id), name: user.name, role: user.role as CompanyRole, ip }, { action: 'Accepted company invite' });
  return newChallenge(user._id, 'enrol');
}
