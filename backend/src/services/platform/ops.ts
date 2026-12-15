/** Raahi Ops: dashboard, data requests, announcements, health, company team, settings and audit. */
import mongoose from 'mongoose';
import { env } from '../../config/environment';
import { heyKoalaConfig } from '../../config/heykoala';
import * as M from '../../models';
import {
  AcademicRecordModel,
  ActivityEntryModel,
  ConsentRecordModel,
  CounsellingNoteModel,
  CounsellingSessionModel,
  DataRequestModel,
  InstitutionModel,
  MarkEntryModel,
  PlatformAnnouncementModel,
  PlatformAuditModel,
  PlatformInvoiceModel,
  PlatformUserModel,
  StoredFileModel,
  StudentDocumentModel,
  StudentModel,
  SubscriptionModel,
  SyncRunModel,
  UserModel,
  type CompanyRole,
} from '../../models';
import { AppError } from '../../utils/apiResponse';
import { errorStats } from '../../utils/errorStats';
import { buildZip } from '../../utils/zip';
import { jobs } from '../jobs';
import { emailStats, sendMessage } from '../messagingService';
import { notify } from '../notificationService';
import { forgetSchoolStatus } from '../planService';
import { deleteFile, longDownloadLink, readStoredFile, storeServerFile } from '../storageService';
import { audienceSchools, deliverDueAnnouncements } from './announcements';
import { mrr, revenueByMonth } from './billing';
import { addDays, companySettings, invalidState, iso, notFound, oid, pageOf, requireReason, schoolRows, serializeSettings, within, type PageQuery } from './common';
import { createPlatformInvite, platformInviteLink, revokeAllSessions, type PlatformAuth } from './platformAuth';
import { platformAudit, serializeAudit } from './platformAudit';

// ---------------------------------------------------------------- Dashboard

function emailHealth() {
  const e = emailStats();
  const base = { key: 'email', name: 'Email / SMS / WhatsApp' };
  if (e.provider !== 'brevo') return { ...base, status: 'degraded' as const, detail: 'No email provider configured: messages are logged, not sent.' };
  const total = e.sent + e.failed;
  const errorRate = total ? Math.round((e.failed / total) * 1000) / 10 : 0;
  const status = (errorRate >= 20 ? 'down' : errorRate >= 5 || e.failed > 0 ? 'degraded' : 'ok') as 'ok' | 'degraded' | 'down';
  return { ...base, status, errorRate, detail: `Email by Brevo: ${e.sent} sent, ${e.failed} failed in 24 h. SMS and WhatsApp are logged, not sent.` };
}

/** Sync messages are written for the school and name admission numbers; Raahi staff see them without. */
export function withoutStudentIds(message: string) {
  return message
    .replace(/Student \S+ exists/g, 'A student exists')
    .replace(/admission number \S+?(?=[.,]|$)/g, 'that admission number')
    .replace(/so \S+ was not added/g, 'so a student was not added');
}

export async function dashboard() {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const since24h = new Date(Date.now() - 86_400_000);
  const schools = await InstitutionModel.find().lean();
  const by = { pending_approval: 0, active: 0, suspended: 0, offboarding: 0, offboarded: 0 } as Record<string, number>;
  schools.forEach((s) => (by[s.status ?? 'active'] = (by[s.status ?? 'active'] ?? 0) + 1));
  const [students, staff, calls, subs, overdue, openRequests, syncFails, m, months, recent] = await Promise.all([
    StudentModel.countDocuments({ status: 'active' }),
    UserModel.countDocuments({ role: { $ne: 'student' }, status: 'active' }),
    CounsellingSessionModel.aggregate<{ n: number; secs: number }>([{ $match: { startedAt: { $gte: monthStart } } }, { $group: { _id: null, n: { $sum: 1 }, secs: { $sum: { $ifNull: ['$durationSeconds', 0] } } } }]),
    SubscriptionModel.find().lean(),
    PlatformInvoiceModel.aggregate<{ b: number }>([{ $match: { status: 'overdue' } }, { $group: { _id: null, b: { $sum: '$balance' } } }]),
    DataRequestModel.countDocuments({ status: { $in: ['open', 'in_progress'] } }),
    SyncRunModel.aggregate<{ _id: unknown; n: number }>([{ $match: { startedAt: { $gte: since24h }, failed: { $gt: 0 } } }, { $group: { _id: '$institutionId', n: { $sum: '$failed' } } }]),
    mrr(),
    revenueByMonth(),
    PlatformAuditModel.find({ action: { $not: /^Signed (in|out)/ } }).sort({ at: -1 }).limit(10).lean(),
  ]);
  const rows = await schoolRows(schools);
  const attention: { kind: 'overdue' | 'trial' | 'sync' | 'pending'; schoolId: string; schoolName: string; detail: string }[] = [];
  for (const r of rows) {
    if (r.overdueAmount) attention.push({ kind: 'overdue', schoolId: r.id, schoolName: r.name, detail: `₹${(r.overdueAmount / 100).toLocaleString('en-IN')} overdue` });
    if (r.trialEndsAt && within(new Date(r.trialEndsAt), 7)) {
      attention.push({ kind: 'trial', schoolId: r.id, schoolName: r.name, detail: `Trial ends in ${Math.ceil((Date.parse(r.trialEndsAt) - Date.now()) / 86_400_000)} days` });
    }
    const f = syncFails.find((x) => String(x._id) === r.id);
    if (f) attention.push({ kind: 'sync', schoolId: r.id, schoolName: r.name, detail: `${f.n} sync failures in 24 h` });
    if (r.status === 'pending_approval') attention.push({ kind: 'pending', schoolId: r.id, schoolName: r.name, detail: 'Waiting for approval' });
  }
  return {
    schoolsByStatus: by,
    students,
    staff,
    callsThisMonth: calls[0]?.n ?? 0,
    voiceMinutesThisMonth: Math.round((calls[0]?.secs ?? 0) / 60),
    mrr: m,
    arr: m * 12,
    overdueAmount: overdue[0]?.b ?? 0,
    trialsEnding7d: subs.filter((s) => s.status === 'trial' && within(s.trialEndsAt, 7)).length,
    renewals30d: subs.filter((s) => s.status === 'active' && within(s.currentPeriodEnd, 30)).length,
    openDataRequests: openRequests,
    syncFailures24h: syncFails.reduce((a, x) => a + x.n, 0),
    revenueByMonth: months,
    attention: attention.slice(0, 8),
    recentActivity: recent.map(serializeAudit),
  };
}

// ---------------------------------------------------------------- Data requests (DPDP Act 2023)

async function hasUnpaid(institutionId: unknown) {
  return !!(await PlatformInvoiceModel.exists({ institutionId, status: { $in: ['issued', 'overdue'] }, balance: { $gt: 0 } }));
}

async function serializeRequest(r: Record<string, any>, names: Map<string, string>) {
  return {
    id: String(r._id),
    schoolId: String(r.institutionId),
    schoolName: names.get(String(r.institutionId)) ?? '',
    type: r.type,
    status: r.status,
    requestedAt: iso(r.createdAt)!,
    requestedBy: r.requestedByName ?? '',
    assignee: r.assigneeName ?? undefined,
    deleteAfter: iso(r.deleteAfter),
    downloadExpiresAt: iso(r.downloadExpiresAt),
    rejectReason: r.rejectReason ?? undefined,
    hasUnpaidInvoice: r.type === 'deletion' ? await hasUnpaid(r.institutionId) : undefined,
  };
}

const namesFor = async (ids: unknown[]) => new Map((await InstitutionModel.find({ _id: { $in: ids } }).select('name').lean()).map((s) => [String(s._id), s.name]));

export async function listDataRequests(q: PageQuery & { status?: string }) {
  const filter = q.status ? { status: q.status } : {};
  const { page, pageSize, skip } = pageOf(q);
  const [items, total] = await Promise.all([DataRequestModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(), DataRequestModel.countDocuments(filter)]);
  const names = await namesFor(items.map((i) => i.institutionId));
  return { items: await Promise.all(items.map((i) => serializeRequest(i, names))), total, page, pageSize };
}

/** A ZIP of the school's data: JSON per area, a students CSV, and the stored document files. */
export async function buildExport(institutionId: unknown) {
  const id = institutionId as mongoose.Types.ObjectId;
  const [school, students, marks, records, docs, consent, notes, activity] = await Promise.all([
    InstitutionModel.findById(id).lean(),
    StudentModel.find({ institutionId: id }).lean(),
    MarkEntryModel.find({ institutionId: id }).lean(),
    AcademicRecordModel.find({ institutionId: id }).lean(),
    StudentDocumentModel.find({ institutionId: id }).lean(),
    ConsentRecordModel.find({ institutionId: id }).lean(),
    CounsellingNoteModel.find({ institutionId: id }).lean(),
    ActivityEntryModel.find({ institutionId: id }).sort({ at: -1 }).lean(),
  ]);
  const strip = (list: Record<string, any>[]) => list.map(({ _id, __v, institutionId: _i, raahiEdits: _r, syncedValues: _s, syncedComponents: _c, tokenHash: _t, ...rest }) => rest);
  const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const studentCsv = [
    ['studentId', 'admissionNo', 'name', 'class', 'section', 'stream', 'dob', 'gender', 'guardianName', 'guardianMobile', 'guardianEmail', 'status', 'consentStatus'].join(','),
    ...students.map((s) => [s.studentId, s.admissionNo, s.name, s.class, s.section, s.stream, s.dob, s.gender, s.guardianName, s.guardianMobile, s.guardianEmail, s.status, s.consentStatus].map(csvCell).join(',')),
  ].join('\n');
  const files: { name: string; data: Buffer | string }[] = [
    { name: 'README.txt', data: `Data export for ${school?.name ?? 'your school'} from Raahi, created ${new Date().toISOString()}.\nCounselling call transcripts and summaries are private to each student and are not included.\n` },
    { name: 'school.json', data: JSON.stringify(strip(school ? [school] : [])[0] ?? {}, null, 2) },
    { name: 'students.csv', data: studentCsv },
    { name: 'students.json', data: JSON.stringify(strip(students), null, 2) },
    { name: 'marks.json', data: JSON.stringify(strip(marks), null, 2) },
    { name: 'academic-records.json', data: JSON.stringify(strip(records), null, 2) },
    { name: 'documents.json', data: JSON.stringify(strip(docs), null, 2) },
    { name: 'consent.json', data: JSON.stringify(strip(consent), null, 2) },
    { name: 'counselling-notes.json', data: JSON.stringify(strip(notes), null, 2) },
    { name: 'activity-log.json', data: JSON.stringify(strip(activity), null, 2) },
  ];
  for (const d of docs) {
    if (!d.fileId) continue;
    const f = await StoredFileModel.findById(d.fileId).catch(() => null);
    if (f?.status === 'stored') files.push({ name: `files/${d.studentId ?? 'unmatched'}/${f.id}-${d.fileName}`, data: await readStoredFile(f).catch(() => Buffer.alloc(0)) });
  }
  return buildZip(files);
}

jobs.register('export', async (p: { requestId: string }) => {
  const r = await DataRequestModel.findById(p.requestId);
  if (!r) return;
  const school = await InstitutionModel.findById(r.institutionId).lean();
  const zip = await buildExport(r.institutionId);
  const file = await storeServerFile(String(r.institutionId), 'export', `raahi-export-${school?.institutionCode ?? 'school'}.zip`, 'application/zip', zip);
  r.exportFileId = file.id;
  r.status = 'completed';
  r.downloadExpiresAt = addDays(new Date(), 7);
  await r.save();
  const admins = await UserModel.find({ institutionId: r.institutionId, role: 'institution_admin', status: 'active' }).select('email').lean();
  for (const a of admins) {
    if (a.email) {
      await sendMessage({
        institutionId: String(r.institutionId),
        channel: 'email',
        to: a.email,
        template: 'data_export_ready',
        subject: 'Your Raahi data export is ready',
        text: `Your school's data export is ready. Download it within 7 days: ${longDownloadLink(file.id, 7)}`,
      });
    }
  }
});

export async function dataRequestAction(auth: PlatformAuth, id: string, action: string, body: { reason?: string; confirmUnpaid?: boolean }, can: (cap: 'data.manage' | 'data.delete') => boolean) {
  const r = await DataRequestModel.findById(oid(id));
  if (!r) throw notFound('Request');
  if (!can('data.manage') || (r.type === 'deletion' && !can('data.delete'))) throw new AppError(403, 'FORBIDDEN', "Your role can't do this.");
  if (action === 'start') {
    if (r.status !== 'open') throw invalidState('Only open requests can be started.');
    r.status = 'in_progress';
    r.assigneeName = auth.name;
    await r.save();
    await platformAudit(auth, { action: `Started ${r.type} request`, schoolId: r.institutionId });
  } else if (action === 'complete') {
    if (r.status !== 'in_progress') throw invalidState('Start the request first.');
    if (r.type === 'deletion') {
      if ((await hasUnpaid(r.institutionId)) && !body.confirmUnpaid) {
        throw new AppError(409, 'UNPAID_INVOICE', 'This school has an unpaid invoice. Confirm to schedule the deletion anyway.');
      }
      r.status = 'scheduled';
      r.deleteAfter = addDays(new Date(), 30);
      await r.save();
      await notify(String(r.institutionId), { title: 'Data deletion scheduled', body: `Your school's data will be deleted on ${r.deleteAfter.toISOString().slice(0, 10)}. Contact Raahi to stop it.`, audience: 'admins' });
      await platformAudit(auth, { action: 'Scheduled data deletion (30-day grace period)', schoolId: r.institutionId });
    } else {
      await r.save();
      await jobs.runNow('export', { requestId: String(r._id) }, `export:${r._id}`);
      await platformAudit(auth, { action: 'Completed data export', schoolId: r.institutionId });
    }
  } else if (action === 'reject') {
    if (!['open', 'in_progress', 'scheduled'].includes(r.status)) throw invalidState('This request is already closed.');
    r.rejectReason = requireReason(body.reason);
    r.status = 'rejected';
    await r.save();
    await platformAudit(auth, { action: `Rejected ${r.type} request`, schoolId: r.institutionId, reason: r.rejectReason });
  } else {
    throw notFound('Action');
  }
  const fresh = await DataRequestModel.findById(r._id).lean();
  return serializeRequest(fresh!, await namesFor([r.institutionId]));
}

export async function exportFile(id: string) {
  const r = await DataRequestModel.findById(oid(id)).lean();
  if (!r || r.type !== 'export' || !r.exportFileId) throw notFound('Export');
  if (r.downloadExpiresAt && +r.downloadExpiresAt < Date.now()) throw new AppError(410, 'EXPIRED', 'This export has expired. Create a new one.');
  const f = await StoredFileModel.findById(r.exportFileId);
  if (!f) throw notFound('Export');
  return { data: await readStoredFile(f), name: f.originalName };
}

/**
 * Deletes a school's personal data (offboarding or a deletion request after the grace period).
 * Keeps invoices (legal requirement), the subscription record and the platform audit log, then
 * anonymises the school record.
 */
export async function purgeSchoolData(institutionId: unknown, why: string) {
  const id = institutionId as mongoose.Types.ObjectId;
  const school = await InstitutionModel.findById(id);
  if (!school) return;
  const studentIds = (await StudentModel.find({ institutionId: id }).select('studentId').lean()).map((s) => s.studentId);
  const files = await StoredFileModel.find({ institutionId: id }).select('_id').lean();
  for (const f of files) await deleteFile(String(f._id));
  const byInst = { institutionId: id };
  const models = [
    M.StudentModel, M.UserModel, M.AcademicRecordModel, M.StudentInterestModel, M.CounsellingSessionModel, M.SessionSummaryModel, M.StudentMemoryModel,
    M.CareerRecommendationModel, M.RecordShareModel, M.FollowUpModel, M.SafetyEventModel, M.ActivityEntryModel, M.AnnouncementModel,
    M.AssessmentAssignmentModel, M.AssessmentModel, M.BoardResultModel, M.ColumnMappingModel, M.ConsentRecordModel, M.CounsellingBookingModel,
    M.CounsellingNoteModel, M.ExamModel, M.InviteModel, M.MarkEntryModel, M.MarksSheetModel, M.MessageTemplateModel, M.NotificationModel,
    M.PublishRecordModel, M.ReportCardImportModel, M.SchoolClassModel, M.StudentDocumentModel, M.SubjectModel, M.SyncConflictModel, M.SyncRunModel,
    M.IntegrationConnectionModel, M.PendingCredentialModel, M.SchoolNoteModel, M.SupportSessionModel, M.UsageCounterModel,
  ];
  for (const model of models) await (model as unknown as mongoose.Model<unknown>).deleteMany(byInst);
  await M.ConversationMessageModel.deleteMany({ studentId: { $in: studentIds } });
  await SubscriptionModel.updateOne(byInst, { status: 'expired', autoRenew: false });
  school.set({
    name: `Deleted school ${school.institutionCode}`,
    address: undefined,
    city: undefined,
    principalName: undefined,
    phone: undefined,
    contactName: undefined,
    contactEmail: undefined,
    contactPhone: undefined,
    gstin: school.gstin, // kept: needed on the invoices that are kept
    status: 'offboarded',
    onboarding: undefined,
    featureOverrides: {},
    offboarding: undefined,
    hasDemoData: false,
  });
  await school.save();
  forgetSchoolStatus(String(id));
  await platformAudit({ system: 'Raahi Ops' }, { action: `Deleted the school's personal data (${why})`, schoolId: id });
}

// ---------------------------------------------------------------- Announcements

function serializeAnnouncement(a: Record<string, any>, reach: number) {
  const now = Date.now();
  return {
    id: String(a._id),
    title: a.title,
    message: a.message,
    audience: { type: a.audience?.type ?? 'all', ids: a.audience?.ids ?? [] },
    channels: a.channels ?? [],
    level: a.level,
    startsAt: iso(a.startsAt)!,
    endsAt: iso(a.endsAt)!,
    status: +a.endsAt <= now ? 'ended' : +a.startsAt <= now ? 'live' : 'scheduled',
    createdBy: a.createdByName ?? '',
    reach,
  };
}

export async function listAnnouncements() {
  const list = await PlatformAnnouncementModel.find().sort({ createdAt: -1 }).lean();
  return Promise.all(list.map(async (a) => serializeAnnouncement(a, (await audienceSchools(a.audience as never)).length)));
}

function checkTimes(startsAt: Date, endsAt: Date) {
  if (Number.isNaN(+startsAt) || Number.isNaN(+endsAt)) throw new AppError(400, 'VALIDATION_ERROR', 'Choose a start and an end time.');
  if (+endsAt <= +startsAt) throw new AppError(400, 'VALIDATION_ERROR', 'The end time must be after the start time.');
}

export async function createAnnouncement(auth: PlatformAuth, b: { title: string; message: string; audience: { type: 'all' | 'schools' | 'plans'; ids: string[] }; channels: ('notification' | 'banner')[]; level: string; startsAt: string; endsAt: string }) {
  const startsAt = new Date(b.startsAt);
  const endsAt = new Date(b.endsAt);
  checkTimes(startsAt, endsAt);
  const a = await PlatformAnnouncementModel.create({ ...b, startsAt, endsAt, createdByName: auth.name });
  await deliverDueAnnouncements();
  await platformAudit(auth, { action: `Created announcement "${a.title}"` });
  return serializeAnnouncement(a.toObject(), (await audienceSchools(a.audience as never)).length);
}

export async function updateAnnouncement(auth: PlatformAuth, id: string, b: Record<string, any>) {
  const a = await PlatformAnnouncementModel.findById(oid(id));
  if (!a) throw notFound('Announcement');
  if (b.end) {
    a.endsAt = new Date();
    await platformAudit(auth, { action: `Ended announcement "${a.title}"` });
  } else {
    for (const k of ['title', 'message', 'audience', 'channels', 'level'] as const) if (b[k] !== undefined) a.set(k, b[k]);
    if (b.startsAt) a.startsAt = new Date(b.startsAt);
    if (b.endsAt) a.endsAt = new Date(b.endsAt);
    checkTimes(a.startsAt, a.endsAt);
    await platformAudit(auth, { action: `Edited announcement "${a.title}"` });
  }
  await a.save();
  return serializeAnnouncement(a.toObject(), (await audienceSchools(a.audience as never)).length);
}

// ---------------------------------------------------------------- Health (counts only, no personal data)

export async function health() {
  const since = new Date(Date.now() - 86_400_000);
  const t0 = Date.now();
  let dbOk = true;
  try {
    await mongoose.connection.db?.admin().ping();
  } catch {
    dbOk = false;
  }
  const dbMs = Date.now() - t0;
  const [calls, pipelines, files, runs] = await Promise.all([
    CounsellingSessionModel.aggregate<{ _id: string; n: number }>([{ $match: { requestedAt: { $gte: since } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    CounsellingSessionModel.aggregate<{ _id: string; n: number }>([{ $match: { endedAt: { $gte: since }, pipelineStatus: { $in: ['completed', 'failed'] } } }, { $group: { _id: '$pipelineStatus', n: { $sum: 1 } } }]),
    StoredFileModel.aggregate<{ b: number }>([{ $match: { status: 'stored' } }, { $group: { _id: null, b: { $sum: '$sizeBytes' } } }]),
    SyncRunModel.find({ startedAt: { $gte: since }, failed: { $gt: 0 } }).sort({ startedAt: -1 }).lean(),
  ]);
  const callTotal = calls.reduce((a, c) => a + c.n, 0);
  const callFailed = calls.find((c) => c._id === 'failed')?.n ?? 0;
  const pipeTotal = pipelines.reduce((a, c) => a + c.n, 0);
  const pipeFailed = pipelines.find((c) => c._id === 'failed')?.n ?? 0;
  const rate = (f: number, t: number) => (t ? Math.round((f / t) * 1000) / 10 : 0);
  const status = (r: number) => (r >= 20 ? 'down' : r >= 5 ? 'degraded' : 'ok') as 'ok' | 'degraded' | 'down';
  const q = jobs.stats();
  const bySchool = new Map<string, { count: number; lastError: string }>();
  for (const r of runs) {
    const k = String(r.institutionId);
    const cur = bySchool.get(k) ?? { count: 0, lastError: withoutStudentIds(r.errors?.[0]?.message ?? 'Sync failed') };
    cur.count += r.failed;
    bySchool.set(k, cur);
  }
  const names = await namesFor([...bySchool.keys()]);
  return {
    checkedAt: new Date().toISOString(),
    services: [
      { key: 'heykoala', name: 'Hey Koala (voice calls)', status: heyKoalaConfig.provider === 'mock' ? 'degraded' : status(rate(callFailed, callTotal)), errorRate: rate(callFailed, callTotal), detail: heyKoalaConfig.provider === 'mock' ? 'Mock mode: no real calls.' : `${callTotal} calls in 24 h` },
      { key: 'bedrock', name: 'AWS Bedrock (summaries)', status: status(rate(pipeFailed, pipeTotal)), errorRate: rate(pipeFailed, pipeTotal), detail: `${pipeTotal} summaries in 24 h` },
      { key: 'database', name: 'Database', status: dbOk ? 'ok' : 'down', latencyMs: dbMs },
      emailHealth(),
      { key: 'queue', name: 'Job queue', status: q.failed24h > 5 ? 'degraded' : 'ok', detail: `${q.failed24h} failed jobs in 24 h` },
    ],
    queue: q,
    storage: { usedGb: Math.round(((files[0]?.b ?? 0) / 1024 ** 3) * 100) / 100, totalGb: env.PLATFORM_STORAGE_GB },
    errors: errorStats(),
    syncFailures: [...bySchool.entries()].map(([schoolId, v]) => ({ schoolId, schoolName: names.get(schoolId) ?? '', count: v.count, lastError: v.lastError })),
  };
}

// ---------------------------------------------------------------- Company team

function serializeMember(u: Record<string, any>) {
  return {
    id: String(u._id),
    name: u.name,
    email: u.email,
    role: u.role,
    status: u.status,
    mfaEnabled: !!u.mfaEnabled,
    lastActiveAt: iso(u.lastActiveAt),
    invitedBy: u.invitedByName ?? undefined,
    createdAt: iso(u.createdAt)!,
  };
}

export async function team() {
  return (await PlatformUserModel.find().sort({ status: 1, name: 1 }).lean()).map(serializeMember);
}

export async function inviteMember(auth: PlatformAuth, b: { name: string; email: string; role: CompanyRole }) {
  const email = b.email.trim().toLowerCase();
  if (await PlatformUserModel.exists({ email })) throw new AppError(409, 'DUPLICATE_EMAIL', 'Someone on the team already uses this email.');
  const u = await PlatformUserModel.create({ name: b.name.trim(), email, role: b.role, status: 'invited', invitedByName: auth.name });
  const token = await createPlatformInvite(u._id, auth.name);
  await sendMessage({ channel: 'email', to: email, template: 'ops_invite', subject: 'You are invited to Raahi Ops', text: `${auth.name} invited you to Raahi Ops as ${b.role}. Accept within 7 days: ${platformInviteLink(token)}` });
  await platformAudit(auth, { action: `Invited ${u.name} as ${u.role}` });
  return serializeMember(u.toObject());
}

async function activeOwners() {
  return PlatformUserModel.countDocuments({ role: 'owner', status: 'active' });
}

export async function changeRole(auth: PlatformAuth, id: string, role: CompanyRole) {
  const u = await PlatformUserModel.findById(oid(id));
  if (!u) throw notFound('Team member');
  if (String(u._id) === auth.userId) throw invalidState("You can't change your own role.");
  if (u.role === 'owner' && role !== 'owner' && u.status === 'active' && (await activeOwners()) <= 1) {
    throw new AppError(409, 'LAST_OWNER', "You can't remove the last owner. Make someone else an owner first.");
  }
  const old = u.role;
  u.role = role;
  await u.save();
  await revokeAllSessions(u._id);
  await platformAudit(auth, { action: `Changed ${u.name}'s role: ${old} → ${role}` });
  return serializeMember(u.toObject());
}

export async function memberAction(auth: PlatformAuth, id: string, action: string) {
  const u = await PlatformUserModel.findById(oid(id));
  if (!u) throw notFound('Team member');
  if (action === 'disable') {
    if (String(u._id) === auth.userId) throw invalidState("You can't disable yourself.");
    if (u.role === 'owner' && u.status === 'active' && (await activeOwners()) <= 1) throw new AppError(409, 'LAST_OWNER', "You can't disable the last owner.");
    u.status = 'disabled';
    await revokeAllSessions(u._id);
    await platformAudit(auth, { action: `Disabled ${u.name}` });
  } else if (action === 'enable') {
    if (u.status !== 'disabled') throw invalidState('This person is not disabled.');
    u.status = 'active';
    await platformAudit(auth, { action: `Enabled ${u.name}` });
  } else if (action === 'reset-mfa') {
    u.mfaEnabled = false;
    u.set('totpSecret', undefined);
    u.set('recoveryCodeHashes', []);
    await revokeAllSessions(u._id);
    await platformAudit(auth, { action: `Reset ${u.name}'s authenticator app` });
  } else {
    throw notFound('Action');
  }
  await u.save();
  return serializeMember(u.toObject());
}

// ---------------------------------------------------------------- Settings and audit

export async function getSettings() {
  return serializeSettings(await companySettings());
}

const SETTINGS_FIELDS = ['legalName', 'address', 'gstin', 'state', 'sacCode', 'invoicePrefix', 'paymentTermsDays', 'defaultTrialDays', 'supportEmail', 'supportPhone'] as const;

export async function saveSettings(auth: PlatformAuth, b: Record<string, unknown>) {
  const s = await companySettings();
  for (const k of SETTINGS_FIELDS) if (b[k] !== undefined) s.set(k, b[k]);
  await s.save();
  await platformAudit(auth, { action: 'Changed company settings' });
  return serializeSettings(s.toObject());
}

function auditFilter(q: { actor?: string; schoolId?: string; action?: string; from?: string; to?: string }) {
  const f: Record<string, unknown> = {};
  if (q.actor) f.actorName = q.actor;
  if (q.schoolId) f.institutionId = oid(q.schoolId);
  if (q.action) f.action = new RegExp(q.action.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  if (q.from || q.to) f.at = { ...(q.from ? { $gte: new Date(`${q.from.slice(0, 10)}T00:00:00+05:30`) } : {}), ...(q.to ? { $lte: new Date(`${q.to.slice(0, 10)}T23:59:59.999+05:30`) } : {}) };
  return f;
}

export async function auditList(q: PageQuery & Parameters<typeof auditFilter>[0]) {
  const filter = auditFilter(q);
  const { page, pageSize, skip } = pageOf(q);
  const [items, total] = await Promise.all([PlatformAuditModel.find(filter).sort({ at: -1 }).skip(skip).limit(pageSize).lean(), PlatformAuditModel.countDocuments(filter)]);
  return { items: items.map(serializeAudit), total, page, pageSize };
}

export async function auditCsv(q: Parameters<typeof auditFilter>[0]) {
  const rows = (await PlatformAuditModel.find(auditFilter(q)).sort({ at: -1 }).limit(50_000).lean()).map(serializeAudit);
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return ['time,actor,role,action,school,reason,ip', ...rows.map((r) => [r.at, r.actorName, r.actorRole, r.action, r.schoolName, r.reason, r.ip].map(cell).join(','))].join('\n');
}

