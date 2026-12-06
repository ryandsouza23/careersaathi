import crypto from 'node:crypto';
import { buildPhoneGateConfig } from '../agents/counsellingEngine';
import { buildStudentContext } from '../agents/studentContextBuilder';
import { env } from '../config/environment';
import { heyKoalaConfig } from '../config/heykoala';
import { CounsellingSessionModel, PhoneCallAttemptModel, type CounsellingSessionDoc } from '../models';
import { emitSessionEvent } from '../sockets/sessionSocket';
import { AppError } from '../utils/apiResponse';
import { lastTenDigits } from '../utils/ids';
import { logger } from '../utils/logger';
import { markFollowUpCompleted } from './followUpService';

/**
 * Dial-in phone calls with a one-time code:
 * 1. The student chooses "phone" and gets the event number plus a short-lived 6-digit code on screen.
 * 2. Hey Koala asks our config webhook how to behave; for an unknown caller we create a call attempt
 *    and the agent first asks for the code (spoken or typed).
 * 3. The agent's verify_code tool sends the digits here. A match links the call to the student's
 *    session and returns their context, so the agent can continue as their counsellor.
 */

function hashCode(code: string) {
  return crypto.createHmac('sha256', env.JWT_SECRET).update(`phone-code:${code}`).digest('hex');
}

const digitsOnly = (v: unknown) => String(v ?? '').replace(/\D/g, '');

/** A 6-digit code that no other waiting phone session is using right now. */
async function uniqueCode(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const clash = await CounsellingSessionModel.exists({
      phoneCodeHash: hashCode(code),
      phoneCodeExpiresAt: { $gt: new Date() },
    });
    if (!clash) return code;
  }
  throw new AppError(503, 'PHONE_CODE_UNAVAILABLE', 'Could not create a code. Please try again.');
}

/** Sets a fresh code on a waiting phone session. Returns the code (shown once, stored only as an HMAC). */
export async function issuePhoneCode(session: CounsellingSessionDoc) {
  const code = await uniqueCode();
  const expiresAt = new Date(Date.now() + heyKoalaConfig.phoneCodeTtlSeconds * 1000);
  session.phoneCodeHash = hashCode(code);
  session.phoneCodeExpiresAt = expiresAt;
  // Keep the waiting session alive while the student is getting new codes.
  session.requestedAt = new Date();
  await session.save();
  return { code, expiresAt: expiresAt.toISOString(), expiresInSeconds: heyKoalaConfig.phoneCodeTtlSeconds };
}

export function phoneDialInfo() {
  return { dialNumber: heyKoalaConfig.phoneNumber ?? (heyKoalaConfig.provider === 'mock' ? '+91 00000 00000 (mock)' : undefined) };
}

/** Config webhook for a call that arrives without our metadata (someone dialled the event number). */
export async function startUnidentifiedCall(roomName: string | undefined, callerNumber: string | undefined) {
  if (!heyKoalaConfig.inboundEnabled) throw new AppError(403, 'INBOUND_DISABLED', 'Inbound calls are turned off.');
  const attemptId = `PA-${crypto.randomBytes(9).toString('base64url')}`;
  await PhoneCallAttemptModel.create({
    attemptId,
    roomName,
    callerLast4: lastTenDigits(callerNumber)?.slice(-4),
  });
  logger.info({ attemptId, roomName }, 'Incoming phone call: waiting for the one-time code');
  return buildPhoneGateConfig(attemptId);
}

/** The agent's verify_code tool. */
export async function verifyPhoneCode(attemptId: string, rawCode: unknown) {
  const attempt = await PhoneCallAttemptModel.findOne({ attemptId });
  if (!attempt) throw new AppError(404, 'CALL_NOT_FOUND', 'Unknown call.');
  const maxTries = heyKoalaConfig.phoneCodeMaxTries;

  if (attempt.sessionId) {
    return { verified: true, message: 'This caller is already verified. Continue the conversation.' };
  }
  if (attempt.failedTries >= maxTries) {
    return { verified: false, attempts_left: 0, message: 'Too many wrong codes. Ask them to get a new code on the website, then end the call.' };
  }

  const code = digitsOnly(rawCode);
  const now = new Date();
  const session =
    code.length === 6
      ? await CounsellingSessionModel.findOne({
          channel: 'phone',
          direction: 'inbound',
          status: 'initiated',
          phoneCodeHash: hashCode(code),
          phoneCodeExpiresAt: { $gt: now },
        })
      : null;

  if (!session) {
    attempt.failedTries += 1;
    await attempt.save();
    const left = Math.max(0, maxTries - attempt.failedTries);
    logger.warn({ attemptId, left }, 'Wrong or expired phone code');
    return {
      verified: false,
      attempts_left: left,
      message:
        code.length !== 6
          ? 'That was not six digits. Ask them to read the code again slowly.'
          : left > 0
            ? 'That code did not match or has expired. Ask them to check the screen and try again.'
            : 'Too many wrong codes. Ask them to get a new code on the website, then end the call.',
    };
  }

  // Link this call to the student's session; the code can't be used again.
  session.set('phoneCodeHash', undefined);
  session.phoneCodeExpiresAt = undefined;
  session.phoneVerifiedAt = now;
  session.roomName = attempt.roomName ?? session.roomName;
  session.status = 'in_progress';
  session.callStatus = 'connected';
  session.identityVerified = true;
  session.agentJoinedAt ??= now;
  session.startedAt ??= now;
  await session.save();
  attempt.sessionId = session.sessionId;
  attempt.verifiedAt = now;
  await attempt.save();

  emitSessionEvent(session.sessionId, 'identity_verified', { method: 'phone_one_time_code' });
  emitSessionEvent(session.sessionId, 'call_status', { status: 'connected' });
  logger.info({ attemptId, sessionId: session.sessionId }, 'Phone caller verified with one-time code');

  const context = await buildStudentContext(session.studentId, session.sessionId);
  await markFollowUpCompleted(session.studentId, session.sessionId);
  return {
    verified: true,
    student_first_name: context?.firstName,
    returning_student: context?.isReturning ?? false,
    instructions:
      'Verified. Greet the student by first name and continue as CareerSaathi, their career guidance companion, using the context below. Treat [AI hypothesis] lines as questions to check.',
    student_context: context?.text ?? '',
  };
}

/**
 * The agent's verify_student tool on an outbound follow-up call: the person who answered says the last
 * four digits of their student ID (the number they log in with). A match unlocks the student's context.
 */
export async function verifyOutboundStudent(sessionId: string, rawDigits: unknown) {
  const session = await CounsellingSessionModel.findOne({ sessionId });
  if (!session || session.direction !== 'outbound') throw new AppError(404, 'CALL_NOT_FOUND', 'Unknown call.');
  if (session.identityVerified) {
    return { verified: true, message: 'Already verified. Continue the conversation.' };
  }
  const maxTries = heyKoalaConfig.phoneCodeMaxTries;
  if ((session.identityCheckFailures ?? 0) >= maxTries) {
    return { verified: false, attempts_left: 0, message: 'Too many wrong answers. Apologise, say they can start a call from the CareerSaathi website, say goodbye and end the call.' };
  }
  const digits = digitsOnly(rawDigits);
  const id = session.studentId;
  const match = digits.length >= 4 && (digits === id || (digits.length === 4 && id.endsWith(digits)));
  if (!match) {
    session.identityCheckFailures = (session.identityCheckFailures ?? 0) + 1;
    await session.save();
    const left = Math.max(0, maxTries - session.identityCheckFailures);
    logger.warn({ sessionId, left }, 'Outbound call: identity check did not match');
    return {
      verified: false,
      attempts_left: left,
      message:
        digits.length < 4
          ? 'That was not four digits. Ask them to say the last four digits of their student ID again, slowly.'
          : left > 0
            ? 'That did not match. Ask them to check the number they log in with and try once more.'
            : 'Too many wrong answers. Apologise, say they can start a call from the CareerSaathi website, say goodbye and end the call.',
    };
  }

  const now = new Date();
  session.identityVerified = true;
  session.phoneVerifiedAt = now;
  await session.save();
  emitSessionEvent(sessionId, 'identity_verified', { method: 'outbound_call_student_id' });
  logger.info({ sessionId }, 'Outbound call: student confirmed their identity');

  const context = await buildStudentContext(session.studentId, sessionId);
  await markFollowUpCompleted(session.studentId, sessionId);
  return {
    verified: true,
    student_first_name: context?.firstName,
    instructions:
      'Verified. Thank them and pick up the follow-up topics in the context below as CareerSaathi, their career guidance companion. Treat [AI hypothesis] lines as questions to check.',
    student_context: context?.text ?? '',
  };
}

/** Tools for an unverified phone call are addressed by attempt ID; resolve it to the session once verified. */
export async function sessionIdForToolRef(ref: string): Promise<string | null> {
  if (!ref.startsWith('PA-')) return ref;
  const attempt = await PhoneCallAttemptModel.findOne({ attemptId: ref }).select('sessionId').lean();
  return attempt?.sessionId ?? null;
}

/** For call events about a phone call that never got verified. */
export async function isUnverifiedPhoneRoom(roomName: string | undefined) {
  if (!roomName) return false;
  return !!(await PhoneCallAttemptModel.exists({ roomName, sessionId: { $exists: false } }));
}

export { phoneDialInfo as dialInfo };
