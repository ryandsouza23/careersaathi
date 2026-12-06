import { followUpConfig } from '../config/followUp';
import { FollowUpModel, StudentModel, type StudentDoc } from '../models';
import { AppError, Errors } from '../utils/apiResponse';
import type { AuthContext } from './authService';
import { logger } from '../utils/logger';
import { closeIfQuietWebCall, startOutboundPhoneSession } from './counsellingService';
import { outboundConfigured, toE164India } from './heykoalaService';

/** How late a follow-up may still be rung (a backend that was off for hours should not call at night). */
const LATE_WINDOW_MS = 60 * 60_000;
const TICK_MS = 60_000;

export interface TickResult {
  called: string[];
  skipped: { followUpId: string; reason: string }[];
  missed: string[];
}

/**
 * One pass: ring every student whose booked follow-up is due. Safe to run from several processes:
 * each follow-up is claimed atomically before the call is placed.
 */
export async function runFollowUpTick(now = new Date()): Promise<TickResult> {
  const result: TickResult = { called: [], skipped: [], missed: [] };
  const maxAttempts = followUpConfig.autoCallRetries + 1;
  const retryGapMs = followUpConfig.autoCallRetryMinutes * 60_000;

  // Every attempt used and the student never picked up: missed. (Follow-ups that were never rung
  // stay scheduled, so the student can still call in for them from the dashboard.)
  const expired = await FollowUpModel.find({
    status: 'scheduled',
    autoCallAttempts: { $gte: maxAttempts },
    lastAutoCallAt: { $lt: new Date(+now - retryGapMs) },
  })
    .select('_id')
    .lean();
  if (expired.length) {
    await FollowUpModel.updateMany({ _id: { $in: expired.map((e) => e._id) }, status: 'scheduled' }, { status: 'missed' });
    result.missed.push(...expired.map((e) => String(e._id)));
  }

  const due = await FollowUpModel.find({
    status: 'scheduled',
    // Every channel: a follow-up booked during a web call is still rung on the phone.
    scheduledFor: { $lte: now, $gte: new Date(+now - LATE_WINDOW_MS) },
    autoCallAttempts: { $not: { $gte: maxAttempts } },
    $or: [{ lastAutoCallAt: { $exists: false } }, { lastAutoCallAt: null }, { lastAutoCallAt: { $lte: new Date(+now - retryGapMs) } }],
  })
    .sort({ scheduledFor: 1 })
    .limit(20)
    .lean();

  for (const f of due) {
    const id = String(f._id);
    // Claim it: only one process places this attempt.
    const claimed = await FollowUpModel.findOneAndUpdate(
      {
        _id: f._id,
        status: 'scheduled',
        ...(f.autoCallAttempts ? { autoCallAttempts: f.autoCallAttempts } : { autoCallAttempts: { $in: [0, null] } }),
      },
      { $inc: { autoCallAttempts: 1 }, $set: { lastAutoCallAt: now } },
      { new: true },
    );
    if (!claimed) {
      logger.info({ followUpId: id }, 'Follow-up already being called by another check');
      continue;
    }
    logger.info({ followUpId: id, studentId: f.studentId, attempt: claimed.autoCallAttempts }, 'Follow-up is due: ringing the student');

    const student = await StudentModel.findOne({ studentId: f.studentId });
    if (!student || !toE164India(student.registeredMobile ?? '')) {
      // Nothing to ring: leave it as a dashboard reminder (no lastAutoCallAt, so never marked missed here).
      await FollowUpModel.updateOne({ _id: f._id }, { $set: { autoCallAttempts: maxAttempts }, $unset: { lastAutoCallAt: 1 } });
      result.skipped.push({ followUpId: id, reason: 'no_valid_mobile' });
      logger.warn({ followUpId: id, studentId: f.studentId }, 'Follow-up call skipped: no valid registered mobile');
      continue;
    }
    try {
      await placeWithQuietWebCallCheck(student, id);
      result.called.push(id);
    } catch (err) {
      const reason = err instanceof AppError ? err.code : 'error';
      if (reason === 'CALL_IN_PROGRESS') {
        // Already talking to CareerSaathi right now: that call fulfils the follow-up.
        const busy = (err as AppError).details as { sessionId?: string } | undefined;
        if (busy?.sessionId && busy.sessionId === f.sessionId) {
          // Still on (or not yet closed) the call in which it was booked: try again next minute.
          await FollowUpModel.updateOne({ _id: f._id }, { $inc: { autoCallAttempts: -1 }, $unset: { lastAutoCallAt: 1 } });
        } else {
          await FollowUpModel.updateOne({ _id: f._id }, { status: 'completed', completedSessionId: busy?.sessionId });
        }
      }
      result.skipped.push({ followUpId: id, reason });
      logger.warn({ followUpId: id, reason, err: err instanceof AppError ? undefined : (err as Error).message }, 'Follow-up call not placed');
    }
  }
  return result;
}

/**
 * "Call my phone now" on the student's follow-up card: rings them straight away, and any reason it
 * cannot (no valid mobile, already on a call, phone not configured) goes back to the screen.
 */
export async function callMeNowForFollowUp(auth: AuthContext, followUpId: string) {
  const doc = await FollowUpModel.findById(followUpId).catch(() => null);
  if (!doc) throw new AppError(404, 'FOLLOW_UP_NOT_FOUND', 'Follow-up not found.');
  if (auth.role !== 'student' || doc.studentId !== auth.studentId) throw Errors.forbidden();
  if (doc.status !== 'scheduled') throw Errors.conflict('FOLLOW_UP_NOT_SCHEDULED', 'This follow-up is no longer scheduled.');
  if (!outboundConfigured()) {
    throw new AppError(503, 'PHONE_NOT_CONFIGURED', 'Phone calls are not set up right now. Please talk in the browser instead.');
  }
  if (doc.lastAutoCallAt && Date.now() - +doc.lastAutoCallAt < 60_000) {
    throw new AppError(429, 'CALL_JUST_PLACED', 'CareerSaathi has just called you. Please wait a minute before trying again.');
  }
  const student = await StudentModel.findOne({ studentId: doc.studentId });
  if (!student) throw Errors.studentNotFound();
  await FollowUpModel.updateOne({ _id: doc._id }, { $inc: { autoCallAttempts: 1 }, $set: { lastAutoCallAt: new Date() } });
  const call = await placeWithQuietWebCallCheck(student, followUpId);
  return { sessionId: call.sessionId, message: 'CareerSaathi is calling your registered mobile now.' };
}

/** Places the call; if a quiet web call (browser closed, end lost) is in the way, closes it and tries again. */
async function placeWithQuietWebCallCheck(student: StudentDoc, followUpId: string) {
  try {
    return await startOutboundPhoneSession(student, { followUpId });
  } catch (err) {
    const busy = err instanceof AppError && err.code === 'CALL_IN_PROGRESS' ? (err.details as { sessionId?: string } | undefined) : undefined;
    if (busy?.sessionId && (await closeIfQuietWebCall(busy.sessionId))) {
      return startOutboundPhoneSession(student, { followUpId });
    }
    throw err;
  }
}

let timer: NodeJS.Timeout | undefined;

/** Starts the once-a-minute check when FOLLOWUP_AUTO_CALL=true. */
export function startFollowUpScheduler() {
  if (!followUpConfig.enabled || !followUpConfig.autoCall || timer) return false;
  if (!outboundConfigured()) {
    logger.warn(
      'FOLLOWUP_AUTO_CALL=true but outbound calling is not configured (need HEYKOALA_BASE_URL, HEYKOALA_API_KEY, a from-number and a SIP trunk id). Follow-ups stay dashboard reminders.',
    );
    return false;
  }
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await runFollowUpTick();
      if (r.called.length || r.skipped.length || r.missed.length) logger.info(r, 'Follow-up call check');
    } catch (err) {
      logger.error({ err: (err as Error).message }, 'Follow-up call check failed');
    } finally {
      running = false;
    }
  };
  timer = setInterval(() => void tick(), TICK_MS);
  timer.unref();
  void tick();
  logger.info('Follow-up calls on: CareerSaathi will ring students at their booked time.');
  return true;
}

export function stopFollowUpScheduler() {
  if (timer) clearInterval(timer);
  timer = undefined;
}
