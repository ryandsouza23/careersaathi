/**
 * Plan limits and feature switches, enforced in the school portal (set from Raahi Ops).
 * A school without a subscription (older data) has no limits, so nothing breaks.
 */
import type { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import {
  CounsellingSessionModel,
  FEATURE_KEYS,
  InstitutionModel,
  PlanModel,
  StudentModel,
  SubscriptionModel,
  UserModel,
  type FeatureKey,
} from '../models';
import { AppError } from '../utils/apiResponse';
import { notify } from './notificationService';

type Id = string | Types.ObjectId;

export interface FeatureOverride {
  enabled: boolean;
  reason: string;
  expiresAt?: string;
  by: string;
  at: string;
}

const live = (o?: FeatureOverride) => (o && (!o.expiresAt || Date.parse(o.expiresAt) > Date.now()) ? o : undefined);

export async function planContext(institutionId: Id) {
  const [school, sub] = await Promise.all([
    InstitutionModel.findById(institutionId).select('featureOverrides status name usageWarnings').lean(),
    SubscriptionModel.findOne({ institutionId }).lean(),
  ]);
  const plan = sub ? await PlanModel.findById(sub.planId).lean() : null;
  return { school, sub, plan };
}

/** One entry per feature: in the plan, any live override, and the effective value. */
export async function featureStates(institutionId: Id) {
  const { school, plan, sub } = await planContext(institutionId);
  const overrides = (school?.featureOverrides ?? {}) as Record<string, FeatureOverride>;
  const inPlan = new Set<string>(plan?.features ?? []);
  return FEATURE_KEYS.map((key) => {
    const o = live(overrides[key]);
    const planHas = sub ? inPlan.has(key) : true;
    return { key, inPlan: planHas, override: o, effective: o ? o.enabled : planHas };
  });
}

export async function effectiveFeatures(institutionId: Id): Promise<FeatureKey[]> {
  return (await featureStates(institutionId)).filter((f) => f.effective).map((f) => f.key);
}

export async function limitsFor(institutionId: Id) {
  const { sub, plan } = await planContext(institutionId);
  if (!sub) return null;
  return {
    seats: sub.seats,
    staffAccounts: plan?.limits?.staffAccounts ?? 0,
    voiceMinutes: plan?.limits?.voiceMinutes ?? 0,
    storageGb: plan?.limits?.storageGb ?? 0,
  };
}

export const FEATURE_LABEL: Record<FeatureKey, string> = {
  voice_calls: 'Voice calls',
  phone_calls: 'Phone calls',
  integrations: 'School system integrations',
  report_card_reading: 'Scanned report card reading',
  whatsapp: 'WhatsApp messages',
  sms: 'SMS messages',
  assessments: 'Assessments',
  analytics: 'Class analytics',
};

export async function assertFeature(institutionId: Id, key: FeatureKey) {
  const states = await featureStates(institutionId);
  if (!states.find((f) => f.key === key)?.effective) {
    throw new AppError(403, 'FEATURE_NOT_IN_PLAN', `${FEATURE_LABEL[key]} ${key === 'whatsapp' || key === 'sms' ? 'are' : 'is'} not part of your Raahi plan. Ask Raahi to add it.`);
  }
}

/** Route guard for school routes: the signed-in school must have this feature. */
export function requireFeature(key: FeatureKey) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (req.auth) await assertFeature(req.auth.institutionId, key);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Message channels map to features (portal messages are always allowed). */
export async function assertChannel(institutionId: Id, channel: string) {
  if (channel === 'whatsapp') await assertFeature(institutionId, 'whatsapp');
  if (channel === 'sms') await assertFeature(institutionId, 'sms');
}

/** Students the school can still add (Infinity without a subscription). */
export async function seatsLeft(institutionId: Id) {
  const limits = await limitsFor(institutionId);
  if (!limits) return Infinity;
  const used = await StudentModel.countDocuments({ institutionId, status: 'active' });
  return Math.max(0, limits.seats - used);
}

export function seatLimitError(seats: number) {
  return new AppError(409, 'SEAT_LIMIT', `Your plan allows ${seats} students. Ask Raahi to add seats.`);
}

export async function assertSeats(institutionId: Id, adding = 1) {
  const limits = await limitsFor(institutionId);
  if (!limits) return;
  const used = await StudentModel.countDocuments({ institutionId, status: 'active' });
  if (used + adding > limits.seats) throw seatLimitError(limits.seats);
}

/** Staff accounts (active or invited) against the plan; 0 = no limit. */
export async function assertStaffSlot(institutionId: Id) {
  const limits = await limitsFor(institutionId);
  if (!limits?.staffAccounts) return;
  const used = await UserModel.countDocuments({ institutionId, role: { $ne: 'student' }, status: { $in: ['active', 'invited'] } });
  if (used >= limits.staffAccounts) {
    throw new AppError(409, 'SEAT_LIMIT', `Your plan allows ${limits.staffAccounts} staff accounts. Ask Raahi to add more.`);
  }
}

/** "2026-12" for a date, in India time. */
export function istMonth(d = new Date()) {
  const ist = new Date(+d + 5.5 * 3_600_000);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Start of a month ("2026-12") in India time, as a UTC Date. */
export function istMonthStart(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1) - 5.5 * 3_600_000);
}

export async function voiceMinutesInMonth(institutionId: Id, month = istMonth()) {
  const start = istMonthStart(month);
  const [y, m] = month.split('-').map(Number);
  const end = istMonthStart(`${m === 12 ? y! + 1 : y}-${String(m === 12 ? 1 : m! + 1).padStart(2, '0')}`);
  const rows = await CounsellingSessionModel.aggregate<{ s: number }>([
    { $match: { institutionId: new Types.ObjectId(String(institutionId)), startedAt: { $gte: start, $lt: end } } },
    { $group: { _id: null, s: { $sum: { $ifNull: ['$durationSeconds', 0] } } } },
  ]);
  return Math.round((rows[0]?.s ?? 0) / 60);
}

/**
 * Before a call starts: the feature must be on and the month's voice minutes not used up.
 * Warns the school admins once at 80% and once at 100%.
 */
export async function assertCallAllowed(institutionId: Id, channel: 'web' | 'phone') {
  await assertFeature(institutionId, channel === 'phone' ? 'phone_calls' : 'voice_calls');
  const limits = await limitsFor(institutionId);
  if (!limits?.voiceMinutes) return;
  const month = istMonth();
  const used = await voiceMinutesInMonth(institutionId, month);
  const school = await InstitutionModel.findById(institutionId).select('usageWarnings').lean();
  const sent = new Set(school?.usageWarnings ?? []);
  for (const pctMark of [80, 100]) {
    const key = `${month}:${pctMark}`;
    if (used >= (limits.voiceMinutes * pctMark) / 100 && !sent.has(key)) {
      await InstitutionModel.updateOne({ _id: institutionId }, { $addToSet: { usageWarnings: key } });
      await notify(institutionId, {
        title: pctMark === 100 ? 'Voice minutes used up for this month' : 'Voice minutes 80% used',
        body: `${used} of ${limits.voiceMinutes} voice-call minutes used this month.${pctMark === 100 ? ' New calls are paused until next month. Ask Raahi for more minutes.' : ''}`,
        audience: 'admins',
      });
    }
  }
  if (used >= limits.voiceMinutes) {
    throw new AppError(429, 'VOICE_LIMIT_REACHED', "Your school has used this month's voice-call minutes. Calls start again next month.");
  }
}

// ---------------------------------------------------------------- School access (suspended schools)

const statusCache = new Map<string, { status: string; at: number }>();

/** Suspended and offboarded schools: staff and students are signed out (cached 30 s). */
export async function assertSchoolOpen(institutionId: string) {
  const hit = statusCache.get(institutionId);
  let status = hit && Date.now() - hit.at < 30_000 ? hit.status : undefined;
  if (!status) {
    const s = await InstitutionModel.findById(institutionId).select('status').lean();
    status = s?.status ?? 'active';
    statusCache.set(institutionId, { status, at: Date.now() });
  }
  if (status === 'suspended' || status === 'offboarded') {
    throw new AppError(403, 'SCHOOL_SUSPENDED', 'Your school’s Raahi account is suspended. Please contact Raahi.');
  }
}

export function forgetSchoolStatus(institutionId: string) {
  statusCache.delete(String(institutionId));
}
