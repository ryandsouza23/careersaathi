/** Shared helpers for Raahi Ops services: settings, paging, school rows and money/date helpers. */
import { Types } from 'mongoose';
import { env } from '../../config/environment';
import {
  CompanySettingsModel,
  InstitutionModel,
  PlanModel,
  PlatformInvoiceModel,
  StudentModel,
  SubscriptionModel,
  UserModel,
  type FeatureKey,
} from '../../models';
import { AppError } from '../../utils/apiResponse';
import { effectiveFeatures } from '../planService';

export const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : undefined);
export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what} not found.`);
export const invalidState = (message: string) => new AppError(409, 'INVALID_STATE', message);
export const oid = (id: string) => {
  if (!Types.ObjectId.isValid(id)) throw new AppError(404, 'NOT_FOUND', 'Not found.');
  return new Types.ObjectId(id);
};

export function requireReason(reason: unknown, label = 'a reason') {
  const r = String(reason ?? '').trim();
  if (!r) throw new AppError(400, 'VALIDATION_ERROR', `Please give ${label}.`);
  return r;
}

export interface PageQuery {
  page?: number;
  pageSize?: number;
}
export function pageOf(q: PageQuery) {
  const page = Math.max(1, Math.floor(Number(q.page) || 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(q.pageSize) || 25)));
  return { page, pageSize, skip: (page - 1) * pageSize };
}

// ---------------------------------------------------------------- Settings

export async function companySettings() {
  let s = await CompanySettingsModel.findOne({ key: 'company' });
  if (!s) {
    s = await CompanySettingsModel.create({
      key: 'company',
      state: env.COMPANY_STATE,
      consentVersions: [{ version: 'v1-2026-11', publishedAt: new Date('2026-11-01T00:00:00Z'), current: true }],
    });
  }
  return s;
}

export function serializeSettings(s: Record<string, any>) {
  return {
    legalName: s.legalName,
    address: s.address,
    gstin: s.gstin,
    state: s.state,
    sacCode: s.sacCode,
    invoicePrefix: s.invoicePrefix,
    paymentTermsDays: s.paymentTermsDays,
    defaultTrialDays: s.defaultTrialDays,
    supportEmail: s.supportEmail,
    supportPhone: s.supportPhone,
    consentVersions: (s.consentVersions ?? []).map((v: any) => ({ version: v.version, publishedAt: iso(v.publishedAt), current: !!v.current })),
  };
}

// ---------------------------------------------------------------- Dates

/** India financial year for a date: "2026-27" (April to March). */
export function financialYear(d = new Date()) {
  const ist = new Date(+d + 5.5 * 3_600_000);
  const y = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export const addDays = (d: Date | string | number, days: number) => new Date(+new Date(d) + days * 86_400_000);
export const periodDays = (period: string) => (period === 'yearly' ? 365 : 30);
export const within = (d: Date | undefined | null, days: number, now = Date.now()) => !!d && +d > now && +d - now <= days * 86_400_000;

// ---------------------------------------------------------------- Schools

export async function overdueBySchool(ids?: Types.ObjectId[]) {
  const rows = await PlatformInvoiceModel.aggregate<{ _id: Types.ObjectId; amount: number }>([
    { $match: { status: 'overdue', ...(ids ? { institutionId: { $in: ids } } : {}) } },
    { $group: { _id: '$institutionId', amount: { $sum: '$balance' } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.amount]));
}

/** Rows for many schools in one go (the list page). */
export async function schoolRows(schools: Record<string, any>[]) {
  const ids = schools.map((s) => s._id as Types.ObjectId);
  const [subs, students, overdue, lastActive] = await Promise.all([
    SubscriptionModel.find({ institutionId: { $in: ids } }).lean(),
    StudentModel.aggregate<{ _id: Types.ObjectId; n: number }>([{ $match: { institutionId: { $in: ids }, status: 'active' } }, { $group: { _id: '$institutionId', n: { $sum: 1 } } }]),
    overdueBySchool(ids),
    UserModel.aggregate<{ _id: Types.ObjectId; at: Date }>([{ $match: { institutionId: { $in: ids }, role: { $ne: 'student' } } }, { $group: { _id: '$institutionId', at: { $max: '$lastActiveAt' } } }]),
  ]);
  const subBy = new Map(subs.map((s) => [String(s.institutionId), s]));
  const studentsBy = new Map(students.map((s) => [String(s._id), s.n]));
  const activeBy = new Map(lastActive.map((s) => [String(s._id), s.at]));
  return schools.map((s) => {
    const id = String(s._id);
    const sub = subBy.get(id);
    const n = studentsBy.get(id) ?? 0;
    return {
      id,
      name: s.name,
      code: s.institutionCode,
      city: s.city ?? '',
      state: s.state ?? '',
      board: s.board ?? 'CBSE',
      status: s.status ?? 'active',
      planId: sub ? String(sub.planId) : '',
      planName: sub?.planName ?? 'No plan',
      subscriptionStatus: sub?.status ?? 'expired',
      seatsUsed: n,
      seatsTotal: sub?.seats ?? 0,
      renewsOn: sub && !['trial', 'cancelled', 'expired'].includes(sub.status) ? iso(sub.currentPeriodEnd) : undefined,
      trialEndsAt: sub?.status === 'trial' ? iso(sub.trialEndsAt) : undefined,
      lastActiveAt: iso(activeBy.get(id) ?? s.lastActiveAt),
      students: n,
      overdueAmount: overdue.get(id) ?? 0,
      hasDemoData: !!s.hasDemoData,
    };
  });
}

export async function loadSchoolDoc(id: string) {
  const s = await InstitutionModel.findById(oid(id));
  if (!s) throw notFound('School');
  return s;
}

export async function schoolDetail(id: string) {
  const s = await loadSchoolDoc(id);
  const [row] = await schoolRows([s.toObject()]);
  const [staffCount, features] = await Promise.all([
    UserModel.countDocuments({ institutionId: s._id, role: { $ne: 'student' }, status: { $ne: 'disabled' } }),
    effectiveFeatures(s._id),
  ]);
  return {
    ...row!,
    address: s.address ?? '',
    academicYear: s.academicYear ?? '',
    grades: (s.grades ?? []).map(Number).filter((n) => !Number.isNaN(n)),
    contactName: s.contactName ?? '',
    contactEmail: s.contactEmail ?? '',
    contactPhone: s.contactPhone ?? '',
    billingName: s.billingName ?? s.name,
    gstin: s.gstin ?? undefined,
    staffCount,
    createdAt: iso(s.createdAt)!,
    offboarding: s.offboarding?.requestedAt
      ? { requestedAt: iso(s.offboarding.requestedAt)!, deleteAfter: iso(s.offboarding.deleteAfter)!, exportFirst: !!s.offboarding.exportFirst, reason: s.offboarding.reason ?? '' }
      : undefined,
    features: features as FeatureKey[],
  };
}

/** Keeps Institution.plan (read by the school portal) in step with the subscription. */
export async function syncInstitutionPlan(institutionId: unknown) {
  const sub = await SubscriptionModel.findOne({ institutionId }).lean();
  if (!sub) return;
  await InstitutionModel.updateOne(
    { _id: institutionId },
    { plan: { name: sub.planName, seats: sub.seats, renewsOn: sub.currentPeriodEnd.toISOString().slice(0, 10) } },
  );
}

export async function planOf(id: string | Types.ObjectId) {
  const p = await PlanModel.findById(typeof id === 'string' ? oid(id) : id);
  if (!p) throw notFound('Plan');
  return p;
}
