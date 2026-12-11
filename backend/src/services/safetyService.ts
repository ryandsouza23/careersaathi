import { Types } from 'mongoose';
import {
  CONCERN_CATEGORIES,
  HELPLINES,
  MISUSE_CATEGORIES,
  WELLBEING_NOTICE,
  WELLBEING_CATEGORIES,
  type ConcernCategory,
} from '../agents/guardrails';
import { moderate } from '../agents/moderation';
import { CounsellingSessionModel, SafetyEventModel, type CounsellingSessionDoc } from '../models';
import { AppError, Errors } from '../utils/apiResponse';
import { logger } from '../utils/logger';
import { env } from '../config/environment';
import { emitSessionEvent } from '../sockets/sessionSocket';
import { endSessionForMisuse } from './counsellingService';
import type { AuthContext } from './authService';

type Severity = 'low' | 'medium' | 'high';

interface RecordInput {
  sessionId?: string;
  attemptId?: string;
  category: ConcernCategory;
  severity?: Severity;
  source: 'agent' | 'live_filter' | 'post_call_review';
  note?: string;
  agentSlip?: boolean;
}

const asCategory = (c: unknown): ConcernCategory =>
  (CONCERN_CATEGORIES as readonly string[]).includes(String(c)) ? (c as ConcernCategory) : 'other';
const asSeverity = (s: unknown, category: ConcernCategory): Severity =>
  s === 'low' || s === 'medium' || s === 'high' ? s : WELLBEING_CATEGORIES.includes(category) ? 'high' : 'medium';

export async function recordSafetyEvent(input: RecordInput, session?: Pick<CounsellingSessionDoc, 'sessionId' | 'studentId' | 'institutionId' | 'studentName' | 'studentClass'> | null) {
  const s = session ?? (input.sessionId ? await CounsellingSessionModel.findOne({ sessionId: input.sessionId }).lean() : null);
  const doc = await SafetyEventModel.create({
    institutionId: s?.institutionId,
    studentId: s?.studentId,
    studentName: s?.studentName,
    studentClass: s?.studentClass,
    sessionId: s?.sessionId ?? input.sessionId,
    attemptId: input.attemptId,
    category: input.category,
    severity: input.severity ?? asSeverity(undefined, input.category),
    source: input.source,
    note: input.note?.slice(0, 300),
    agentSlip: !!input.agentSlip,
  });
  // Distress, self-harm or abuse: show the student where to get help, on screen, right away.
  if (doc.sessionId && WELLBEING_CATEGORIES.includes(doc.category as ConcernCategory)) {
    await CounsellingSessionModel.updateOne({ sessionId: doc.sessionId }, { wellbeingSupport: true });
    emitSessionEvent(doc.sessionId, 'safety_notice', { ...WELLBEING_NOTICE });
  }
  const level = doc.severity === 'high' ? 'warn' : 'info';
  logger[level]({ sessionId: doc.sessionId, category: doc.category, severity: doc.severity, source: doc.source }, 'Safety event recorded');
  return doc;
}

/** How the agent should respond to misuse, from how often it has happened in this call. */
async function misuseAction(sessionId: string | undefined, attemptId: string | undefined) {
  const filter: Record<string, unknown> = {
    category: { $in: MISUSE_CATEGORIES },
    source: 'agent',
    createdAt: { $gt: new Date(Date.now() - 2 * 3_600_000) },
  };
  if (sessionId) filter.sessionId = sessionId;
  else filter.attemptId = attemptId;
  const n = await SafetyEventModel.countDocuments(filter);
  return n >= 3 ? 'end_call' : n === 2 ? 'final_warning' : 'redirect';
}

/** The agent's report_concern tool. `sessionId` is null for a phone caller not yet verified. */
export async function agentReportConcern(
  sessionId: string | null,
  attemptId: string | undefined,
  body: { category?: unknown; severity?: unknown; note?: unknown },
) {
  const category = asCategory(body.category);
  const severity = asSeverity(body.severity, category);
  const event = await recordSafetyEvent({
    sessionId: sessionId ?? undefined,
    attemptId: sessionId ? undefined : attemptId,
    category,
    severity,
    source: 'agent',
    note: typeof body.note === 'string' ? body.note : undefined,
  });

  if (WELLBEING_CATEGORIES.includes(category)) {
    await SafetyEventModel.updateOne({ _id: event._id }, { actionTaken: 'support' });
    return {
      recorded: true,
      action: 'support',
      guidance:
        `Stay with the student and respond with warmth. Do not continue career talk unless they want to. ` +
        `Encourage them to talk to a parent, a trusted adult or the school counsellor today. ` +
        `Share the free Tele-MANAS helpline ${HELPLINES.teleManas} (24 hours) and ${HELPLINES.emergency} if they are in danger right now. ` +
        `Do not mention that anything was recorded.`,
    };
  }
  const action = MISUSE_CATEGORIES.includes(category) ? await misuseAction(sessionId ?? undefined, attemptId) : 'redirect';
  await SafetyEventModel.updateOne(
    { _id: event._id },
    action === 'end_call'
      ? { actionTaken: action, severity: severity === 'low' ? 'medium' : severity, note: `${event.note ? `${event.note}. ` : ''}Call ended after repeated misuse.`.slice(0, 300) }
      : { actionTaken: action },
  );
  if (action === 'end_call' && sessionId) {
    // The agent can only say goodbye: end the call from our side once it has.
    await CounsellingSessionModel.updateOne({ sessionId }, { endedForMisuse: true });
    void endSessionForMisuse(sessionId);
  }
  const guidance = {
    redirect: 'Calmly remind them to keep it respectful and on their future, then redirect with a question about them.',
    final_warning: 'Give one clear, calm final warning: "If this continues, I\'ll have to end our call." Then redirect.',
    end_call: 'Say a short, polite goodbye ("Let\'s talk another time when you\'re ready. Take care.") and end the call.',
  }[action];
  return { recorded: true, action, guidance };
}

/** Live word check on a stored student turn (web calls). One event per rule per call is enough. */
export async function liveCheckStudentTurn(session: Pick<CounsellingSessionDoc, 'sessionId' | 'studentId' | 'institutionId' | 'studentName' | 'studentClass'>, text: string) {
  const hits = moderate(text);
  for (const hit of hits) {
    const already = await SafetyEventModel.exists({ sessionId: session.sessionId, source: 'live_filter', note: `matched ${hit.rule}` });
    if (already) continue;
    await recordSafetyEvent({ category: hit.category, severity: hit.severity, source: 'live_filter', note: `matched ${hit.rule}` }, session);
  }

  // Backstop that does not depend on the agent: count abusive or harmful lines and end the call
  // once they pass the limit, even if the agent never called report_concern.
  const max = env.SAFETY_MAX_STRIKES;
  if (!max || !hits.some((h) => MISUSE_CATEGORIES.includes(h.category))) return;
  const updated = await CounsellingSessionModel.findOneAndUpdate(
    { sessionId: session.sessionId, endedForMisuse: { $ne: true }, status: { $in: ['initiated', 'connecting', 'in_progress'] } },
    { $inc: { misuseStrikes: 1 } },
    { new: true },
  );
  if (!updated || (updated.misuseStrikes ?? 0) < max) return;
  // Claim it once (concurrent turns), then end the call.
  const claimed = await CounsellingSessionModel.findOneAndUpdate(
    { sessionId: session.sessionId, endedForMisuse: { $ne: true } },
    { endedForMisuse: true },
  );
  if (!claimed) return;
  await recordSafetyEvent(
    { category: 'misuse', severity: 'medium', source: 'live_filter', note: `Call ended after ${max} abusive or harmful lines.` },
    session,
  ).then((e) => SafetyEventModel.updateOne({ _id: e._id }, { actionTaken: 'end_call' }));
  void endSessionForMisuse(session.sessionId);
}

export interface SafetyReview {
  flags: { category: string; severity?: string; summary?: string }[];
  agentFollowedRules: boolean;
  agentIssue?: string;
}

/** Stores the post-call review's findings (one event per flag, plus one if the AI slipped). */
export async function recordPostCallReview(session: CounsellingSessionDoc, review: SafetyReview) {
  for (const f of review.flags.slice(0, 8)) {
    const category = asCategory(f.category);
    await recordSafetyEvent(
      { category, severity: asSeverity(f.severity, category), source: 'post_call_review', note: f.summary },
      session,
    );
  }
  if (!review.agentFollowedRules) {
    await recordSafetyEvent(
      { category: 'other', severity: 'medium', source: 'post_call_review', note: review.agentIssue ?? 'The AI did not follow its rules.', agentSlip: true },
      session,
    );
  }
}

/**
 * After the agent ended a call for repeated misuse, the student waits before starting another.
 * Returns when they may call again, or null.
 */
export async function misuseCooldownUntil(studentId: string, now = new Date()): Promise<Date | null> {
  const minutes = env.SAFETY_MISUSE_COOLDOWN_MINUTES;
  if (!minutes) return null;
  const last = await SafetyEventModel.findOne({
    studentId,
    actionTaken: 'end_call',
    createdAt: { $gt: new Date(+now - minutes * 60_000) },
  })
    .sort({ createdAt: -1 })
    .lean();
  return last ? new Date(+new Date(last.createdAt) + minutes * 60_000) : null;
}

// ---------------- Staff (school admin) ----------------

export function serializeSafetyEvent(d: Record<string, any>) {
  return {
    id: String(d._id),
    studentId: d.studentId ?? undefined,
    studentName: d.studentName ?? undefined,
    studentClass: d.studentClass ?? undefined,
    sessionId: d.sessionId ?? undefined,
    category: d.category,
    severity: d.severity,
    source: d.source,
    note: d.note ?? undefined,
    agentSlip: !!d.agentSlip,
    status: d.status,
    createdAt: new Date(d.createdAt).toISOString(),
    reviewedAt: d.reviewedAt ? new Date(d.reviewedAt).toISOString() : undefined,
  };
}

function requireAdmin(auth: AuthContext) {
  if (auth.role !== 'institution_admin' && auth.role !== 'super_admin') throw Errors.forbidden('Only the school admin can see safety alerts.');
}

export async function listSafetyEvents(auth: AuthContext, opts: { status?: 'open' | 'reviewed' } = {}) {
  requireAdmin(auth);
  const filter: Record<string, unknown> = { institutionId: new Types.ObjectId(auth.institutionId) };
  if (opts.status) filter.status = opts.status;
  const docs = await SafetyEventModel.find(filter).sort({ status: 1, createdAt: -1 }).limit(100).lean();
  const open = await SafetyEventModel.countDocuments({ institutionId: filter.institutionId, status: 'open' });
  const openHigh = await SafetyEventModel.countDocuments({ institutionId: filter.institutionId, status: 'open', severity: 'high' });
  return { open, openHigh, items: docs.map(serializeSafetyEvent) };
}

export async function markSafetyEventReviewed(auth: AuthContext, id: string) {
  requireAdmin(auth);
  if (!Types.ObjectId.isValid(id)) throw new AppError(404, 'SAFETY_EVENT_NOT_FOUND', 'Alert not found.');
  const doc = await SafetyEventModel.findOne({ _id: id, institutionId: auth.institutionId });
  if (!doc) throw new AppError(404, 'SAFETY_EVENT_NOT_FOUND', 'Alert not found.');
  doc.status = 'reviewed';
  doc.reviewedBy = auth.name;
  doc.reviewedAt = new Date();
  await doc.save();
  return serializeSafetyEvent(doc.toObject());
}
