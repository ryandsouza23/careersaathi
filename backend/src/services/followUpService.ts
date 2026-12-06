import { followUpConfig } from '../config/followUp';
import { CounsellingSessionModel, FollowUpModel, type FollowUpDoc } from '../models';
import { emitSessionEvent } from '../sockets/sessionSocket';
import { AppError, Errors } from '../utils/apiResponse';
import { localParts, spokenDateTime, spokenNow, zonedToUtc } from '../utils/timeZone';
import { logger } from '../utils/logger';
import type { AuthContext } from './authService';
import { isStaff } from '../middleware/authorize';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hourText = (h: number) => (h === 0 || h === 24 ? '12 am' : h === 12 ? '12 pm' : h < 12 ? `${h} am` : `${h - 12} pm`);

/** One line the agent can read: when follow-ups can be booked. */
export function followUpRulesText() {
  const c = followUpConfig;
  const days = c.days.length === 7 ? 'any day' : c.days.map((d) => DAY_NAMES[d]).join(', ');
  return `${days}, between ${hourText(c.startHour)} and ${hourText(c.endHour)} India time, at least ${c.minMinutesAhead} minutes from now and within ${c.maxDaysAhead} days`;
}

export function nowForAgent(now = new Date()) {
  return spokenNow(now, followUpConfig.timeZone);
}

function isAllowed(at: Date, now: Date): string | null {
  const c = followUpConfig;
  if (+at < +now + c.minMinutesAhead * 60_000) return 'too_soon';
  if (+at > +now + c.maxDaysAhead * 86_400_000) return 'too_far';
  const p = localParts(at, c.timeZone);
  if (!c.days.includes(p.weekday)) return 'day_not_allowed';
  const minutes = p.hour * 60 + p.minute;
  if (minutes < c.startHour * 60 || minutes >= c.endHour * 60) return 'outside_hours';
  return null;
}

/** The earliest allowed slot at or after `from`, on the hour or half hour. */
export function nearestAllowedSlot(from: Date, now = new Date()): Date | null {
  const c = followUpConfig;
  let t = new Date(Math.max(+from, +now + c.minMinutesAhead * 60_000));
  t = new Date(Math.ceil(+t / 1_800_000) * 1_800_000); // round up to :00 / :30
  for (let i = 0; i < 48 * (c.maxDaysAhead + 1); i++) {
    if (!isAllowed(t, now)) return t;
    const p = localParts(t, c.timeZone);
    const minutes = p.hour * 60 + p.minute;
    // Jump straight to the opening hour when before/after hours or on a closed day.
    const jump =
      !c.days.includes(p.weekday) || minutes >= c.endHour * 60
        ? (24 * 60 - minutes + c.startHour * 60) * 60_000
        : minutes < c.startHour * 60
          ? (c.startHour * 60 - minutes) * 60_000
          : 1_800_000;
    t = new Date(+t + jump);
  }
  return null;
}

const REASONS: Record<string, string> = {
  invalid: 'That date or time could not be understood. Ask the student again and pass date as YYYY-MM-DD and time as HH:MM (24-hour).',
  in_past: 'That time has already passed.',
  too_soon: 'That is too soon.',
  too_far: 'That is too far ahead.',
  day_not_allowed: 'Follow-ups cannot be booked on that day.',
  outside_hours: 'That time is outside the hours when follow-ups can be booked.',
};

export function serializeFollowUp(doc: FollowUpDoc | Record<string, any>, opts: { forStaff?: boolean } = {}) {
  const d = doc as Record<string, any>;
  const at = new Date(d.scheduledFor);
  // A booking more than a day in the past that never happened counts as missed.
  const status = d.status === 'scheduled' && +at < Date.now() - 86_400_000 ? 'missed' : d.status;
  return {
    id: String(d._id),
    studentId: d.studentId,
    sessionId: d.sessionId ?? undefined,
    scheduledFor: at.toISOString(),
    whenText: spokenDateTime(at, d.timeZone ?? followUpConfig.timeZone),
    timeZone: d.timeZone ?? followUpConfig.timeZone,
    // What to talk about came from a private conversation: student only.
    topics: opts.forStaff ? undefined : d.topics ?? [],
    channel: d.channel,
    status,
    bookedBy: d.bookedBy,
    completedSessionId: d.completedSessionId ?? undefined,
    /** How the student will be reminded (outbound calls are not switched on yet). */
    reminder: followUpConfig.autoCall ? 'call' : 'dashboard',
  };
}

export interface BookInput {
  date: string;
  time: string;
  topics?: string | string[];
  channel?: string;
}

/** The agent's schedule_follow_up tool. Returns a result the agent reads back to the student. */
export async function bookFollowUpFromCall(sessionId: string, input: BookInput, now = new Date()) {
  if (!followUpConfig.enabled) {
    return { scheduled: false, message: 'Follow-ups are not available right now. Tell the student they can request a call any time from the website.' };
  }
  const session = await CounsellingSessionModel.findOne({ sessionId }).lean();
  if (!session) throw Errors.sessionNotFound();
  if (session.direction === 'outbound' && !session.identityVerified) {
    return { scheduled: false, message: 'First check who you are speaking with: ask for the last four digits of their student ID and call verify_student.' };
  }

  const tz = followUpConfig.timeZone;
  const at = zonedToUtc(String(input.date ?? ''), String(input.time ?? ''), tz);
  const problem = !at ? 'invalid' : +at <= +now ? 'in_past' : isAllowed(at, now);
  if (problem || !at) {
    const suggestion = nearestAllowedSlot(at && +at > +now ? at : now, now);
    return {
      scheduled: false,
      reason: problem,
      message: `${REASONS[problem ?? 'invalid']} Follow-ups can be booked ${followUpRulesText()}.`,
      nearest_available: suggestion ? spokenDateTime(suggestion, tz) : undefined,
      nearest_available_date: suggestion ? toYmd(suggestion) : undefined,
      nearest_available_time: suggestion ? toHm(suggestion) : undefined,
    };
  }

  const topics = (Array.isArray(input.topics) ? input.topics : String(input.topics ?? '').split(/[,;]|\band\b/))
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((t) => t.slice(0, 120));
  const channel = input.channel === 'phone' || input.channel === 'web' ? input.channel : 'either';

  // One upcoming follow-up per student: booking again replaces the earlier one.
  await FollowUpModel.updateMany(
    { studentId: session.studentId, status: 'scheduled', scheduledFor: { $gt: now } },
    { status: 'cancelled', cancelledAt: now },
  );
  const doc = await FollowUpModel.create({
    studentId: session.studentId,
    institutionId: session.institutionId,
    sessionId,
    scheduledFor: at,
    timeZone: tz,
    topics,
    channel,
    bookedBy: 'agent',
  });
  const when = spokenDateTime(at, tz);
  logger.info({ sessionId, followUpId: String(doc._id), when }, 'Follow-up booked during call');
  emitSessionEvent(sessionId, 'profile_updated', { text: `Follow-up booked: ${when}`, field: 'follow_up', source: 'student_stated' });

  return {
    scheduled: true,
    when,
    topics,
    message: followUpConfig.autoCall
      ? `Booked for ${when}. CareerSaathi will call the student's registered phone then. Confirm the day and time back to them.`
      : `Booked for ${when}. The student will see a reminder on their CareerSaathi dashboard and can start the call from there (by phone or in the browser). Confirm the day and time back to them; do not promise that CareerSaathi will call them.`,
  };
}

const toYmd = (d: Date) => {
  const p = localParts(d, followUpConfig.timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
};
const toHm = (d: Date) => {
  const p = localParts(d, followUpConfig.timeZone);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
};

export async function listFollowUps(auth: AuthContext, studentId: string) {
  const docs = await FollowUpModel.find({ studentId, status: { $ne: 'cancelled' } }).sort({ scheduledFor: -1 }).limit(10).lean();
  const items = docs.map((d) => serializeFollowUp(d, { forStaff: isStaff(auth) }));
  const upcoming = items
    .filter((f) => f.status === 'scheduled' && +new Date(f.scheduledFor) > Date.now() - 2 * 3_600_000)
    .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor))[0];
  return { upcoming: upcoming ?? null, items };
}

export async function cancelFollowUp(auth: AuthContext, followUpId: string) {
  const doc = await FollowUpModel.findById(followUpId).catch(() => null);
  if (!doc) throw new AppError(404, 'FOLLOW_UP_NOT_FOUND', 'Follow-up not found.');
  if (auth.role !== 'student' || doc.studentId !== auth.studentId) throw Errors.forbidden();
  if (doc.status !== 'scheduled') throw Errors.conflict('FOLLOW_UP_NOT_SCHEDULED', 'This follow-up is no longer scheduled.');
  doc.status = 'cancelled';
  doc.cancelledAt = new Date();
  await doc.save();
  return serializeFollowUp(doc);
}

/** The follow-up a call is fulfilling: booked and due within the next 12 hours (or overdue by up to a day). */
export async function dueFollowUp(studentId: string, now = new Date()) {
  return FollowUpModel.findOne({
    studentId,
    status: 'scheduled',
    scheduledFor: { $gte: new Date(+now - 86_400_000), $lte: new Date(+now + 12 * 3_600_000) },
  })
    .sort({ scheduledFor: 1 })
    .lean();
}

/** When the student connects for a call, a due follow-up counts as done. */
export async function markFollowUpCompleted(studentId: string, sessionId: string) {
  const due = await dueFollowUp(studentId);
  if (!due) return;
  await FollowUpModel.updateOne({ _id: due._id }, { status: 'completed', completedSessionId: sessionId });
}
