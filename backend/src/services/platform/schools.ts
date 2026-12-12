/** Raahi Ops: schools, their staff, usage, activity, notes and support sessions. */
import { Types } from 'mongoose';
import { env } from '../../config/environment';
import {
  ActivityEntryModel,
  CounsellingSessionModel,
  DataRequestModel,
  InstitutionModel,
  PlatformAuditModel,
  SchoolNoteModel,
  StoredFileModel,
  StudentModel,
  SubscriptionModel,
  SupportSessionModel,
  SyncRunModel,
  UsageCounterModel,
  UserModel,
} from '../../models';
import { AppError } from '../../utils/apiResponse';
import { randomToken, sha256 } from '../../utils/crypto';
import { normaliseMobile } from '../../utils/ids';
import { logActivity } from '../activityService';
import { notify } from '../notificationService';
import { assertStaffSlot, forgetSchoolStatus, istMonth, istMonthStart, limitsFor } from '../planService';
import { createInvite, unusablePasswordHash } from '../staffAuthService';
import {
  addDays,
  companySettings,
  invalidState,
  iso,
  loadSchoolDoc,
  notFound,
  oid,
  pageOf,
  periodDays,
  planOf,
  requireReason,
  schoolDetail,
  schoolRows,
  syncInstitutionPlan,
  within,
  type PageQuery,
} from './common';
import type { PlatformAuth } from './platformAuth';
import { platformAudit } from './platformAudit';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------------------------------------------------------- List and codes

export async function listSchools(q: PageQuery & { search?: string; status?: string; plan?: string; board?: string; city?: string; trialEnding?: string; overdue?: string }) {
  const filter: Record<string, unknown> = {};
  if (q.search?.trim()) {
    const rx = new RegExp(esc(q.search.trim()), 'i');
    filter.$or = [{ name: rx }, { institutionCode: rx }, { city: rx }, { contactEmail: rx }];
  }
  if (q.status) filter.status = q.status;
  if (q.board) filter.board = q.board;
  if (q.city) filter.city = q.city;
  if (q.plan && Types.ObjectId.isValid(q.plan)) {
    const ids = (await SubscriptionModel.find({ planId: q.plan }).select('institutionId').lean()).map((s) => s.institutionId);
    filter._id = { $in: ids };
  }
  let rows = await schoolRows(await InstitutionModel.find(filter).sort({ name: 1 }).lean());
  if (q.trialEnding === 'true') rows = rows.filter((r) => r.subscriptionStatus === 'trial' && within(r.trialEndsAt ? new Date(r.trialEndsAt) : null, 7));
  if (q.overdue === 'true') rows = rows.filter((r) => r.overdueAmount > 0);
  const { page, pageSize, skip } = pageOf(q);
  return { items: rows.slice(skip, skip + pageSize), total: rows.length, page, pageSize };
}

export async function nextCode() {
  const codes = (await InstitutionModel.find().select('institutionCode').lean()).map((s) => Number(s.institutionCode)).filter((n) => !Number.isNaN(n));
  const used = new Set(codes);
  let n = Math.max(100, ...codes) + 1;
  while (used.has(n)) n++;
  return { code: String(n) };
}

// ---------------------------------------------------------------- Create and edit

export interface CreateSchoolInput {
  name: string;
  code: string;
  board: string;
  address: string;
  city: string;
  state: string;
  academicYear: string;
  grades: number[];
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  planId: string;
  seats: number;
  startDate?: string;
  trialDays?: number;
  priceOverride?: number;
  priceOverrideReason?: string;
  admin: { name: string; email: string };
}

export async function createSchool(auth: PlatformAuth, b: CreateSchoolInput) {
  if (!/^\d{3,6}$/.test(b.code)) throw new AppError(400, 'VALIDATION_ERROR', 'The school code must be 3 to 6 digits.');
  if (await InstitutionModel.exists({ institutionCode: b.code })) throw new AppError(409, 'DUPLICATE_CODE', `Code ${b.code} is already used by another school.`);
  const adminEmail = b.admin.email.trim().toLowerCase();
  if (await UserModel.exists({ $or: [{ loginId: adminEmail }, { email: adminEmail }] })) {
    throw new AppError(409, 'DUPLICATE_EMAIL', 'Someone already uses this email in Raahi.');
  }
  const plan = await planOf(b.planId);
  if (plan.status !== 'active') throw new AppError(409, 'PLAN_INACTIVE', 'This plan is not offered any more. Choose another.');
  if (b.priceOverride != null && !b.priceOverrideReason?.trim()) throw new AppError(400, 'VALIDATION_ERROR', 'Give a reason for the special price.');
  const settings = await companySettings();

  const school = await InstitutionModel.create({
    name: b.name.trim(),
    institutionCode: b.code,
    board: b.board,
    address: b.address,
    city: b.city,
    state: b.state,
    academicYear: b.academicYear,
    grades: b.grades.map(String),
    contactName: b.contactName,
    contactEmail: b.contactEmail?.trim().toLowerCase(),
    contactPhone: b.contactPhone ? normaliseMobile(b.contactPhone) : undefined,
    billingName: b.name.trim(),
    status: 'pending_approval',
    onboardingComplete: false,
    consentTextVersion: (settings.consentVersions ?? []).find((v) => v.current)?.version ?? 'v1-2026-11',
    lastActiveAt: new Date(),
  });

  const listPrice = plan.pricingModel === 'per_student' ? plan.price * b.seats : plan.price;
  const trialDays = b.trialDays ?? (plan.isTrial ? settings.defaultTrialDays : 0);
  const start = b.startDate ? new Date(b.startDate) : new Date();
  const trialEnds = trialDays ? addDays(start, trialDays) : undefined;
  await SubscriptionModel.create({
    institutionId: school._id,
    planId: plan._id,
    planName: plan.name,
    seats: b.seats,
    price: b.priceOverride ?? listPrice,
    listPrice,
    discountReason: b.priceOverride != null ? b.priceOverrideReason : undefined,
    period: plan.period,
    startedAt: start,
    currentPeriodEnd: trialEnds ?? addDays(start, periodDays(plan.period)),
    trialEndsAt: trialEnds,
    status: trialEnds ? 'trial' : 'active',
    autoRenew: true,
    history: [{ at: new Date(), by: auth.name, action: 'Plan assigned', detail: `${plan.name}, ${b.seats} seats${trialDays ? `, ${trialDays}-day trial` : ''}` }],
  });
  await syncInstitutionPlan(school._id);

  const admin = await UserModel.create({
    institutionId: school._id,
    name: b.admin.name.trim(),
    loginId: adminEmail,
    email: adminEmail,
    passwordHash: await unusablePasswordHash(),
    role: 'institution_admin',
    status: 'invited',
  });
  await createInvite(admin, { userId: auth.userId, name: `${auth.name} (Raahi)` }, school.name);
  await platformAudit(auth, { action: 'Created school', schoolId: school._id });
  await platformAudit(auth, { action: `Invited ${admin.name} as school admin`, schoolId: school._id });
  return schoolDetail(String(school._id));
}

const EDITABLE = ['name', 'board', 'address', 'city', 'state', 'academicYear', 'grades', 'contactName', 'contactEmail', 'contactPhone', 'billingName', 'gstin'] as const;

export async function updateSchool(auth: PlatformAuth, id: string, patch: Record<string, unknown>) {
  const s = await loadSchoolDoc(id);
  if (patch.code !== undefined && patch.code !== s.institutionCode) {
    throw new AppError(400, 'VALIDATION_ERROR', "The school code can't change after the school is created.");
  }
  const before: Record<string, unknown> = {};
  for (const k of EDITABLE) {
    if (patch[k] === undefined) continue;
    before[k] = k === 'contactPhone' ? '[masked]' : (s as any)[k];
    let v = patch[k];
    if (k === 'grades') v = (v as number[]).map(String);
    if (k === 'contactPhone' && typeof v === 'string' && v) v = normaliseMobile(v);
    (s as any)[k] = v;
  }
  await s.save();
  await platformAudit(auth, { action: 'Edited school details', schoolId: s._id, before });
  return schoolDetail(id);
}

// ---------------------------------------------------------------- Status

async function tellSchoolAdmins(institutionId: unknown, title: string, body: string) {
  await notify(institutionId as string, { title, body, audience: 'admins' });
}

export async function schoolAction(auth: PlatformAuth, id: string, action: string, body: { reason?: string; confirmName?: string; exportFirst?: boolean }) {
  const s = await loadSchoolDoc(id);
  const reason = requireReason(body.reason);
  const sub = await SubscriptionModel.findOne({ institutionId: s._id });
  const confirm = () => {
    if (String(body.confirmName ?? '').trim() !== s.name) throw new AppError(400, 'CONFIRMATION_MISMATCH', 'The school name you typed does not match.');
  };
  switch (action) {
    case 'activate':
      if (s.status !== 'pending_approval') throw invalidState('Only schools waiting for approval can be activated.');
      s.status = 'active';
      await tellSchoolAdmins(s._id, 'Your school is active on Raahi', 'Welcome to Raahi. Your school account has been approved.');
      await platformAudit(auth, { action: 'Activated school', schoolId: s._id, reason });
      break;
    case 'suspend':
      if (s.status !== 'active') throw invalidState('Only active schools can be suspended.');
      confirm();
      s.status = 'suspended';
      s.suspendedReason = reason;
      s.suspendedForPayment = false;
      await platformAudit(auth, { action: 'Suspended school', schoolId: s._id, reason });
      break;
    case 'reactivate':
      if (s.status !== 'suspended') throw invalidState('Only suspended schools can be reactivated.');
      s.status = 'active';
      s.suspendedReason = undefined;
      s.suspendedForPayment = false;
      if (sub?.status === 'suspended') {
        sub.status = 'active';
        sub.pastDueSince = undefined;
        sub.history.unshift({ at: new Date(), by: auth.name, action: 'Reactivated with the school', detail: reason });
        await sub.save();
      }
      await tellSchoolAdmins(s._id, 'Your school is active again', 'Your Raahi account has been reactivated.');
      await platformAudit(auth, { action: 'Reactivated school', schoolId: s._id, reason });
      break;
    case 'offboard': {
      if (s.status === 'offboarding' || s.status === 'offboarded') throw invalidState('This school is already being offboarded.');
      confirm();
      const requestedAt = new Date();
      s.offboarding = { requestedAt, deleteAfter: addDays(requestedAt, 30), exportFirst: !!body.exportFirst, reason };
      s.status = 'offboarding';
      if (sub) {
        sub.status = 'cancelled';
        sub.autoRenew = false;
        sub.history.unshift({ at: requestedAt, by: auth.name, action: 'Cancelled (offboarding)', detail: reason });
        await sub.save();
      }
      if (body.exportFirst) {
        await DataRequestModel.create({ institutionId: s._id, type: 'export', status: 'in_progress', requestedByName: `${auth.name} (Raahi)`, assigneeName: auth.name });
      }
      await tellSchoolAdmins(s._id, 'Your school is leaving Raahi', `Your school's data will be deleted after 30 days${body.exportFirst ? ', and an export is being prepared' : ''}. Contact Raahi to cancel.`);
      await platformAudit(auth, { action: 'Started offboarding', schoolId: s._id, reason });
      break;
    }
    case 'cancel-offboard':
      if (s.status !== 'offboarding') throw invalidState('This school is not being offboarded.');
      s.set('offboarding', undefined);
      s.status = 'active';
      if (sub) {
        sub.status = 'active';
        sub.autoRenew = true;
        sub.history.unshift({ at: new Date(), by: auth.name, action: 'Offboarding cancelled', detail: reason });
        await sub.save();
      }
      await platformAudit(auth, { action: 'Cancelled offboarding', schoolId: s._id, reason });
      break;
    default:
      throw notFound('Action');
  }
  await s.save();
  forgetSchoolStatus(String(s._id));
  return schoolDetail(id);
}

// ---------------------------------------------------------------- School staff

const serializeStaff = (u: Record<string, any>) => ({
  id: String(u._id),
  name: u.name,
  email: u.email ?? '',
  role: u.role,
  status: u.status ?? 'active',
  lastActiveAt: iso(u.lastActiveAt ?? u.lastLoginAt),
});

export async function schoolStaff(id: string) {
  const s = await loadSchoolDoc(id);
  const users = await UserModel.find({ institutionId: s._id, role: { $ne: 'student' } }).sort({ role: 1, name: 1 }).lean();
  return users.map(serializeStaff);
}

export async function inviteSchoolAdmin(auth: PlatformAuth, id: string, body: { name: string; email: string }) {
  const s = await loadSchoolDoc(id);
  const email = body.email.trim().toLowerCase();
  if (await UserModel.exists({ $or: [{ loginId: email }, { email }] })) throw new AppError(409, 'DUPLICATE_EMAIL', 'Someone already uses this email in Raahi.');
  await assertStaffSlot(s._id);
  const user = await UserModel.create({ institutionId: s._id, name: body.name.trim(), loginId: email, email, passwordHash: await unusablePasswordHash(), role: 'institution_admin', status: 'invited' });
  await createInvite(user, { userId: auth.userId, name: `${auth.name} (Raahi)` }, s.name);
  await platformAudit(auth, { action: `Invited ${user.name} as school admin`, schoolId: s._id });
  await logActivity({ system: `Raahi (${auth.name})`, institutionId: String(s._id) }, { category: 'settings', action: `Raahi invited ${user.name} as School admin`, target: 'Staff & roles' });
  return serializeStaff(user.toObject());
}

export async function staffAction(auth: PlatformAuth, id: string, userId: string, action: string) {
  const s = await loadSchoolDoc(id);
  const user = await UserModel.findOne({ _id: oid(userId), institutionId: s._id, role: { $ne: 'student' } });
  if (!user) throw notFound('Staff member');
  if (action === 'resend-invite') {
    if (user.status !== 'invited') throw invalidState('This person has already accepted their invite.');
    await createInvite(user, { userId: auth.userId, name: `${auth.name} (Raahi)` }, s.name);
    await platformAudit(auth, { action: `Resent invite to ${user.name}`, schoolId: s._id });
  } else if (action === 'disable') {
    if (user.status === 'disabled') throw invalidState('This person is already disabled.');
    user.status = 'disabled';
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    await platformAudit(auth, { action: `Disabled ${user.name}`, schoolId: s._id });
    await logActivity({ system: `Raahi (${auth.name})`, institutionId: String(s._id) }, { category: 'settings', action: `Raahi disabled ${user.name}`, target: 'Staff & roles' });
  } else if (action === 'enable') {
    if (user.status !== 'disabled') throw invalidState('This person is not disabled.');
    user.status = 'active';
    await platformAudit(auth, { action: `Enabled ${user.name}`, schoolId: s._id });
    await logActivity({ system: `Raahi (${auth.name})`, institutionId: String(s._id) }, { category: 'settings', action: `Raahi enabled ${user.name}`, target: 'Staff & roles' });
  } else {
    throw notFound('Action');
  }
  await user.save();
  return serializeStaff(user.toObject());
}

// ---------------------------------------------------------------- Usage

function lastMonths(n: number) {
  const out: string[] = [];
  const now = istMonth();
  let [y, m] = now.split('-').map(Number) as [number, number];
  for (let i = 0; i < n; i++) {
    out.unshift(`${y}-${String(m).padStart(2, '0')}`);
    m--;
    if (m === 0) {
      m = 12;
      y--;
    }
  }
  return out;
}

const nextMonthStart = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return istMonthStart(m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`);
};

export async function schoolUsage(id: string) {
  const s = await loadSchoolDoc(id);
  const months = lastMonths(12);
  const from = istMonthStart(months[0]!);
  const monthExpr = { $dateToString: { format: '%Y-%m', date: '$startedAt', timezone: 'Asia/Kolkata' } };
  const [calls, runs, counters, students, staff, files] = await Promise.all([
    CounsellingSessionModel.aggregate<{ _id: { m: string; ch: string }; n: number; secs: number }>([
      { $match: { institutionId: s._id, startedAt: { $gte: from } } },
      { $group: { _id: { m: monthExpr, ch: { $ifNull: ['$channel', 'web'] } }, n: { $sum: 1 }, secs: { $sum: { $ifNull: ['$durationSeconds', 0] } } } },
    ]),
    SyncRunModel.aggregate<{ _id: string; n: number; failed: number }>([
      { $match: { institutionId: s._id, startedAt: { $gte: from } } },
      { $group: { _id: monthExpr, n: { $sum: 1 }, failed: { $sum: { $cond: [{ $gt: ['$failed', 0] }, 1, 0] } } } },
    ]),
    UsageCounterModel.find({ institutionId: s._id, month: { $in: months } }).lean(),
    StudentModel.find({ institutionId: s._id }).select('createdAt status').lean(),
    UserModel.find({ institutionId: s._id, role: { $ne: 'student' } }).select('createdAt status').lean(),
    StoredFileModel.find({ institutionId: s._id, status: 'stored' }).select('createdAt sizeBytes').lean(),
  ]);
  const limits = (await limitsFor(s._id)) ?? { seats: 0, staffAccounts: 0, voiceMinutes: 0, storageGb: 0 };
  return {
    months: months.map((month) => {
      const end = +nextMonthStart(month);
      const c = calls.filter((x) => x._id.m === month);
      const web = c.filter((x) => x._id.ch !== 'phone');
      const run = runs.find((r) => r._id === month);
      return {
        month,
        students: students.filter((x) => +new Date(x.createdAt!) < end && x.status === 'active').length,
        staff: staff.filter((x) => +new Date(x.createdAt!) < end && x.status !== 'disabled').length,
        voiceMinutes: Math.round(c.reduce((a, x) => a + x.secs, 0) / 60),
        calls: web.reduce((a, x) => a + x.n, 0),
        phoneCalls: c.filter((x) => x._id.ch === 'phone').reduce((a, x) => a + x.n, 0),
        messages: counters.find((x) => x.month === month)?.messages ?? 0,
        storageGb: Math.round((files.filter((f) => +new Date(f.createdAt!) < end).reduce((a, f) => a + (f.sizeBytes ?? 0), 0) / 1024 ** 3) * 100) / 100,
        syncs: run?.n ?? 0,
        syncFailures: run?.failed ?? 0,
      };
    }),
    limits: { voiceMinutes: limits.voiceMinutes, staffAccounts: limits.staffAccounts, storageGb: limits.storageGb, seats: limits.seats },
  };
}

// ---------------------------------------------------------------- Activity and notes

/** The school's own activity log and Raahi's actions on the school, newest first. */
export async function schoolActivity(id: string, q: PageQuery) {
  const s = await loadSchoolDoc(id);
  const { page, pageSize, skip } = pageOf(q);
  const take = skip + pageSize;
  const [schoolSide, raahiSide, n1, n2] = await Promise.all([
    ActivityEntryModel.find({ institutionId: s._id }).sort({ at: -1 }).limit(take).lean(),
    PlatformAuditModel.find({ institutionId: s._id }).sort({ at: -1 }).limit(take).lean(),
    ActivityEntryModel.countDocuments({ institutionId: s._id }),
    PlatformAuditModel.countDocuments({ institutionId: s._id }),
  ]);
  const merged = [
    ...schoolSide.map((a) => ({ id: String(a._id), at: a.at.toISOString(), actor: a.actorName, action: a.action, detail: a.target ?? a.reason ?? undefined })),
    ...raahiSide.map((a) => ({ id: String(a._id), at: a.at.toISOString(), actor: `${a.actorName} (Raahi)`, action: a.action, detail: a.reason ?? undefined })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return { items: merged.slice(skip, take), total: n1 + n2, page, pageSize };
}

const serializeNote = (n: Record<string, any>) => ({ id: String(n._id), text: n.text, by: n.byName, at: iso(n.createdAt)! });

export async function notes(id: string) {
  const s = await loadSchoolDoc(id);
  return (await SchoolNoteModel.find({ institutionId: s._id }).sort({ createdAt: -1 }).lean()).map(serializeNote);
}

export async function addNote(auth: PlatformAuth, id: string, text: string) {
  const s = await loadSchoolDoc(id);
  if (!text?.trim()) throw new AppError(400, 'VALIDATION_ERROR', 'Write a note first.');
  const n = await SchoolNoteModel.create({ institutionId: s._id, text: text.trim(), byId: auth.userId, byName: auth.name });
  await platformAudit(auth, { action: 'Added an internal note', schoolId: s._id });
  return serializeNote(n.toObject());
}

// ---------------------------------------------------------------- Support sessions

const serializeSession = (x: Record<string, any>, schoolName: string, link?: string) => ({
  id: String(x._id),
  schoolId: String(x.institutionId),
  schoolName,
  staffName: x.staffName,
  reason: x.reason,
  startedAt: iso(x.startedAt)!,
  endsAt: iso(x.endedAt ?? x.endsAt)!,
  link,
});

export async function activeSupportSessions() {
  const list = await SupportSessionModel.find({ endedAt: { $exists: false }, endsAt: { $gt: new Date() } }).sort({ startedAt: -1 }).lean();
  const names = new Map((await InstitutionModel.find({ _id: { $in: list.map((x) => x.institutionId) } }).select('name').lean()).map((s) => [String(s._id), s.name]));
  return list.map((x) => serializeSession(x, names.get(String(x.institutionId)) ?? ''));
}

export async function startSupportSession(auth: PlatformAuth, id: string, body: { reason?: string; minutes?: number }) {
  const s = await loadSchoolDoc(id);
  const reason = requireReason(body.reason);
  const minutes = Number(body.minutes);
  if (!(minutes >= 15 && minutes <= 120)) throw new AppError(400, 'VALIDATION_ERROR', 'Choose between 15 and 120 minutes.');
  const token = randomToken(32);
  const now = new Date();
  const ss = await SupportSessionModel.create({
    institutionId: s._id,
    staffId: auth.userId,
    staffName: auth.name,
    reason,
    startedAt: now,
    endsAt: new Date(+now + minutes * 60_000),
    tokenHash: sha256(token),
  });
  await platformAudit(auth, { action: `Started a support session (${minutes} min)`, schoolId: s._id, reason });
  await logActivity({ system: `Raahi support (${auth.name})`, institutionId: String(s._id) }, { category: 'auth', action: `Raahi support started viewing the school (read-only, ${minutes} min)`, reason });
  const base = env.FRONTEND_URL.split(',')[0]!.trim().replace(/\/$/, '');
  return serializeSession(ss.toObject(), s.name, `${base}/api/support/${encodeURIComponent(token)}`);
}

export async function endSupportSession(auth: PlatformAuth, sessionId: string) {
  const ss = await SupportSessionModel.findById(oid(sessionId));
  if (!ss) throw notFound('Session');
  if (!ss.endedAt) {
    ss.endedAt = new Date();
    await ss.save();
    await platformAudit(auth, { action: 'Ended a support session', schoolId: ss.institutionId });
    await logActivity({ system: `Raahi support (${ss.staffName})`, institutionId: String(ss.institutionId) }, { category: 'auth', action: 'Raahi support stopped viewing the school' });
  }
  return null;
}

/** GET /api/support/:token (school portal): uses up the one-time link and returns the session. */
export async function redeemSupportLink(token: string) {
  const ss = await SupportSessionModel.findOne({ tokenHash: sha256(token) });
  if (!ss || ss.tokenUsedAt || ss.endedAt || +ss.endsAt < Date.now()) return null;
  ss.tokenUsedAt = new Date();
  ss.tokenHash = undefined;
  await ss.save();
  return ss;
}
