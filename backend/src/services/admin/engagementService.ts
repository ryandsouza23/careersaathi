/**
 * Assessments, counselling bookings, reports, communication, activity log, year-end promotion and
 * the Raahi team's school list (contract §7).
 */
import { Types } from 'mongoose';
import { isTeacher, splitClassId, staffStudentFilter } from '../../middleware/authorize';
import {
  ActivityEntryModel,
  AnnouncementModel,
  AssessmentAssignmentModel,
  AssessmentModel,
  ConsentRecordModel,
  CounsellingBookingModel,
  CounsellingSessionModel,
  ExamModel,
  InstitutionModel,
  IntegrationConnectionModel,
  MarkEntryModel,
  MessageTemplateModel,
  StudentModel,
  UserModel,
} from '../../models';
import { AppError, Errors } from '../../utils/apiResponse';
import { maskMobile } from '../../utils/ids';
import { logActivity, serializeActivity } from '../activityService';
import type { AuthContext } from '../authService';
import { sendMessage, type MessageChannel } from '../messagingService';
import { classIdOfStudent, clusterFor, findStudentInSchool, interestsFor, iso, loadSchool, loadStructure, notFound, subjectsForClass } from './common';
import { currentExamId, entryTotal } from './marksService';
import { promoteOne } from './studentsService';

// ---------------------------------------------------------------- Assessments

async function counts(institutionId: string, assessmentKey: string) {
  const rows = await AssessmentAssignmentModel.aggregate<{ _id: string; n: number }>([
    { $match: { institutionId: new Types.ObjectId(institutionId), assessmentId: assessmentKey } },
    { $group: { _id: '$status', n: { $sum: 1 } } },
  ]);
  const by = Object.fromEntries(rows.map((r) => [r._id, r.n]));
  return { assigned: (by.assigned ?? 0) + (by.in_progress ?? 0) + (by.completed ?? 0), completed: by.completed ?? 0, inProgress: by.in_progress ?? 0 };
}

function serializeAssessment(a: Record<string, any>, c: { assigned: number; completed: number; inProgress: number }) {
  return {
    id: a.key,
    name: a.name,
    description: a.description ?? '',
    durationMin: a.durationMin ?? 15,
    audience: { grades: a.audience?.grades ?? [], sections: a.audience?.sections ?? [] },
    dueDate: a.dueDate ?? '',
    ...c,
    createdAt: iso(a.createdAt)!,
  };
}

export async function listAssessments(auth: AuthContext) {
  const list = await AssessmentModel.find({ institutionId: auth.institutionId }).sort({ createdAt: 1 }).lean();
  return Promise.all(list.map(async (a) => serializeAssessment(a, await counts(auth.institutionId, a.key))));
}

async function findAssessment(auth: AuthContext, key: string) {
  const a = await AssessmentModel.findOne({ institutionId: auth.institutionId, key });
  if (!a) throw new AppError(404, 'NOT_FOUND', 'Assessment not found.');
  return a;
}

/** Assigns to every active student in the chosen grades and sections (or the listed students). Needs parental consent. */
export async function assignAssessment(auth: AuthContext, key: string, body: { grades?: string[]; sections?: string[]; studentIds?: string[]; dueDate?: string }) {
  const a = await findAssessment(auth, key);
  const filter: Record<string, unknown> = { institutionId: auth.institutionId, status: 'active' };
  if (body.studentIds?.length) filter.studentId = { $in: body.studentIds };
  else Object.assign(filter, { class: { $in: body.grades ?? [] }, section: { $in: body.sections ?? [] } });
  const target = await StudentModel.find(filter);
  let assigned = 0;
  let already = 0;
  let noConsent = 0;
  for (const s of target) {
    if (s.consentStatus !== 'accepted') {
      noConsent++;
      continue;
    }
    const res = await AssessmentAssignmentModel.updateOne(
      { institutionId: auth.institutionId, assessmentId: a.key, studentId: s.studentId },
      { $setOnInsert: { status: 'assigned', dueDate: body.dueDate ?? a.dueDate, assignedAt: new Date() } },
      { upsert: true },
    );
    if (res.upsertedCount) {
      assigned++;
      if (s.assessmentStatus === 'not_assigned') {
        s.assessmentStatus = 'assigned';
        await s.save();
      }
    } else already++;
  }
  if (body.dueDate) a.dueDate = body.dueDate;
  await a.save();
  await logActivity(auth, { category: 'students', action: `Assigned ${a.name} to ${assigned} students${noConsent ? ` (${noConsent} skipped: no parental consent)` : ''}` });
  return { assigned, alreadyAssigned: already, skippedNoConsent: noConsent };
}

export async function remindAssessment(auth: AuthContext, key: string) {
  const a = await findAssessment(auth, key);
  const pending = await AssessmentAssignmentModel.find({ institutionId: auth.institutionId, assessmentId: a.key, status: { $in: ['assigned', 'in_progress'] } });
  await AssessmentAssignmentModel.updateMany({ _id: { $in: pending.map((p) => p._id) } }, { remindedAt: new Date() });
  await logActivity(auth, { category: 'students', action: `Sent ${a.name} reminders to ${pending.length} students` });
  return { reminded: pending.length };
}

export async function assessmentResults(auth: AuthContext, key: string) {
  const a = await findAssessment(auth, key);
  const students = await StudentModel.find({ ...staffStudentFilter(auth), status: 'active', class: { $in: a.audience?.grades ?? [] } }).sort({ class: 1, section: 1, name: 1 }).lean();
  const assignments = new Map((await AssessmentAssignmentModel.find({ institutionId: auth.institutionId, assessmentId: a.key }).lean()).map((x) => [x.studentId, x]));
  const interests = await interestsFor(students.map((s) => s.studentId));
  return students.map((s) => {
    const asg = assignments.get(s.studentId);
    const done = asg?.status === 'completed';
    const list = interests.get(s.studentId) ?? [];
    return {
      studentId: s.studentId,
      name: s.name,
      classId: classIdOfStudent(s),
      status: asg?.status ?? 'not_assigned',
      completedAt: iso(asg?.completedAt),
      topInterests: done ? list.slice(0, 3) : undefined,
      cluster: done ? clusterFor(list) : undefined,
    };
  });
}

// ---------------------------------------------------------------- Counselling bookings

function serializeBooking(b: Record<string, any>, st?: { name: string; class?: string | null; section?: string | null }) {
  return {
    id: String(b._id),
    studentId: b.studentId,
    studentName: st?.name ?? '',
    classId: st ? classIdOfStudent(st) : '',
    at: iso(b.at)!,
    mode: b.mode,
    withName: b.withName,
    purpose: b.purpose,
    status: b.status,
  };
}

export async function listBookings(auth: AuthContext) {
  const list = await CounsellingBookingModel.find({ institutionId: auth.institutionId }).sort({ at: 1 }).lean();
  const students = new Map((await StudentModel.find({ institutionId: auth.institutionId, studentId: { $in: list.map((b) => b.studentId) } }).lean()).map((s) => [s.studentId, s]));
  return list.map((b) => serializeBooking(b, students.get(b.studentId)));
}

export async function book(auth: AuthContext, body: { studentId: string; at: string; mode: 'in_person' | 'phone' | 'voice_ai'; purpose?: string }) {
  const st = await findStudentInSchool(auth, body.studentId);
  const at = new Date(body.at);
  if (Number.isNaN(+at) || +at < Date.now() - 60_000) throw new AppError(400, 'VALIDATION_ERROR', 'Choose a date and time in the future.');
  const b = await CounsellingBookingModel.create({
    institutionId: auth.institutionId,
    studentId: st.studentId,
    at,
    mode: body.mode,
    withId: body.mode === 'voice_ai' ? undefined : auth.userId,
    withName: body.mode === 'voice_ai' ? 'CareerSaathi voice AI' : auth.name,
    purpose: body.purpose?.trim() || 'Follow-up',
  });
  await logActivity(auth, { category: 'students', action: 'Booked a counselling follow-up', target: st.name, studentId: st.studentId });
  return serializeBooking(b.toObject(), st);
}

export async function updateBooking(auth: AuthContext, id: string, patch: { at?: string; status?: string; purpose?: string; mode?: string }) {
  const b = await CounsellingBookingModel.findOne({ _id: id, institutionId: auth.institutionId }).catch(() => null);
  if (!b) throw new AppError(404, 'NOT_FOUND', 'Booking not found.');
  if (patch.at) {
    const at = new Date(patch.at);
    if (Number.isNaN(+at)) throw new AppError(400, 'VALIDATION_ERROR', 'Choose a valid date and time.');
    b.at = at;
  }
  if (patch.status) b.status = patch.status as never;
  if (patch.purpose) b.purpose = patch.purpose;
  if (patch.mode) b.mode = patch.mode as never;
  await b.save();
  const st = await StudentModel.findOne({ institutionId: auth.institutionId, studentId: b.studentId }).lean();
  return serializeBooking(b.toObject(), st ?? undefined);
}

// ---------------------------------------------------------------- Reports (the browser does the Excel/PDF export)

export async function reportPreview(auth: AuthContext, body: { type: string; filters?: Record<string, string> }) {
  const f = body.filters ?? {};
  const filter: Record<string, unknown> = { ...staffStudentFilter(auth), status: 'active' };
  if (f.grade) filter.class = f.grade;
  if (f.section) filter.section = f.section;
  const list = await StudentModel.find(filter).sort({ class: 1, section: 1, name: 1 }).lean();
  switch (body.type) {
    case 'class_marks': {
      const classId = `${f.grade || '10'}-${f.section || 'A'}`;
      if (isTeacher(auth) && !auth.assignments.some((a) => a.classId === classId)) throw Errors.forbidden("You don't teach this class.");
      const school = await loadSchool(auth.institutionId);
      const { classes, subjects, exams } = await loadStructure(auth.institutionId);
      const exam = exams.find((e) => e.key === (f.examId || currentExamId(school, exams)));
      if (!exam) throw notFound('Exam');
      const subs = subjectsForClass(classes.find((c) => c.key === classId), subjects);
      const { grade, section } = splitClassId(classId);
      const roster = await StudentModel.find({ institutionId: auth.institutionId, class: grade, section, status: 'active' }).sort({ name: 1 }).lean();
      const entries = await MarkEntryModel.find({ institutionId: auth.institutionId, examId: exam.key, studentId: { $in: roster.map((s) => s.studentId) } }).lean();
      return {
        title: `${classId} · ${exam.name} marks`,
        columns: ['Student', 'ID', ...subs.map((s) => s.name), 'Percentage'],
        rows: roster.map((s) => {
          const vals = subs.map((sub) => {
            const e = entries.find((x) => x.studentId === s.studentId && x.subjectId === sub.key);
            return e?.code ?? entryTotal(e) ?? '—';
          });
          const nums = vals.filter((v): v is number => typeof v === 'number');
          return [s.name, s.studentId, ...vals, nums.length ? `${Math.round((nums.reduce((a, b) => a + b, 0) / (nums.length * exam.maxMarks)) * 100)}%` : '—'];
        }),
      };
    }
    case 'consent': {
      if (isTeacher(auth)) throw Errors.forbidden("Teachers can't view consent.");
      const recs = new Map((await ConsentRecordModel.find({ institutionId: auth.institutionId, studentId: { $in: list.map((s) => s.studentId) } }).lean()).map((r) => [r.studentId, r]));
      return {
        title: 'Consent status',
        columns: ['Student', 'Class', 'Guardian', 'Status', 'Sent', 'Channel'],
        rows: list.map((s) => {
          const r = recs.get(s.studentId);
          return [s.name, classIdOfStudent(s), s.guardianName ?? '—', (s.consentStatus ?? 'not_sent').replace('_', ' '), r?.sentAt ? new Date(r.sentAt).toISOString().slice(0, 10) : '—', r?.channel ?? '—'];
        }),
      };
    }
    case 'assessment':
    case 'career_interest': {
      const interests = await interestsFor(list.map((s) => s.studentId));
      return body.type === 'assessment'
        ? { title: 'Assessment completion', columns: ['Student', 'Class', 'Status', 'Top interests'], rows: list.map((s) => [s.name, classIdOfStudent(s), (s.assessmentStatus ?? '').replace('_', ' '), (interests.get(s.studentId) ?? []).slice(0, 3).join(', ') || '—']) }
        : { title: 'Career interest by student', columns: ['Student', 'Class', 'Leading cluster (AI suggestion)', 'Interests'], rows: list.map((s) => [s.name, classIdOfStudent(s), clusterFor(interests.get(s.studentId)) ?? '—', (interests.get(s.studentId) ?? []).join(', ') || '—']) };
    }
    default:
      return {
        title: 'Student list',
        columns: ['Student', 'ID', 'Class', 'Guardian', 'Guardian phone', 'Source'],
        rows: list.map((s) => [s.name, s.studentId, classIdOfStudent(s), s.guardianName ?? '—', s.guardianMobile ? maskMobile(s.guardianMobile) ?? '—' : '—', s.dataSource ?? '—']),
      };
  }
}

// ---------------------------------------------------------------- Communication

function serializeAnnouncement(a: Record<string, any>) {
  return { id: String(a._id), title: a.title, body: a.body, audience: a.audience, channels: a.channels, sentAt: iso(a.sentAt)!, sentBy: a.sentByName, recipients: a.recipients };
}

export async function listAnnouncements(auth: AuthContext) {
  return (await AnnouncementModel.find({ institutionId: auth.institutionId }).sort({ sentAt: -1 }).limit(100).lean()).map(serializeAnnouncement);
}

export async function sendAnnouncement(auth: AuthContext, body: { title: string; body: string; audience: { grades: string[]; sections: string[] }; channels: string[] }) {
  if (!body.title?.trim() || !body.body?.trim()) throw new AppError(400, 'VALIDATION_ERROR', 'Add a title and a message.');
  const students = await StudentModel.find({ institutionId: auth.institutionId, status: 'active', class: { $in: body.audience.grades }, section: { $in: body.audience.sections } }).lean();
  for (const ch of body.channels.filter((c) => c !== 'portal') as MessageChannel[]) {
    for (const s of students) {
      const to = ch === 'email' ? s.guardianEmail : s.guardianMobile;
      if (to) await sendMessage({ channel: ch, to, template: 'announcement', text: `${body.title}: ${body.body}` });
    }
  }
  const a = await AnnouncementModel.create({ institutionId: auth.institutionId, ...body, sentAt: new Date(), sentByName: auth.name, recipients: students.length });
  await logActivity(auth, { category: 'settings', action: `Sent announcement "${a.title}" to ${students.length} students' families` });
  return serializeAnnouncement(a.toObject());
}

const serializeTemplate = (t: Record<string, any>) => ({ id: String(t._id), name: t.name, channel: t.channel, body: t.body });

export async function listTemplates(auth: AuthContext) {
  return (await MessageTemplateModel.find({ institutionId: auth.institutionId }).sort({ createdAt: 1 }).lean()).map(serializeTemplate);
}

export async function createTemplate(auth: AuthContext, body: { name: string; channel: string; body: string }) {
  const t = await MessageTemplateModel.create({ institutionId: auth.institutionId, name: body.name, channel: body.channel, body: body.body });
  await logActivity(auth, { category: 'settings', action: `Added message template "${t.name}"` });
  return serializeTemplate(t.toObject());
}

export async function updateTemplate(auth: AuthContext, id: string, patch: { name?: string; channel?: string; body?: string }) {
  const t = await MessageTemplateModel.findOne({ _id: id, institutionId: auth.institutionId }).catch(() => null);
  if (!t) throw new AppError(404, 'NOT_FOUND', 'Template not found.');
  if (patch.name) t.name = patch.name;
  if (patch.channel) t.channel = patch.channel as never;
  if (patch.body) t.body = patch.body;
  await t.save();
  await logActivity(auth, { category: 'settings', action: `Updated message template "${t.name}"` });
  return serializeTemplate(t.toObject());
}

// ---------------------------------------------------------------- Activity log

export async function activity(auth: AuthContext) {
  return (await ActivityEntryModel.find({ institutionId: auth.institutionId }).sort({ at: -1 }).limit(300).lean()).map(serializeActivity);
}

// ---------------------------------------------------------------- Year-end promotion

async function heldStudents(auth: AuthContext) {
  // Students below the pass mark in 2+ subjects in last year's final exam: check before promoting.
  const finals = await ExamModel.find({ institutionId: auth.institutionId, kind: 'final', startDate: { $lte: new Date().toISOString().slice(0, 10) } }).sort({ startDate: -1 }).limit(1).lean();
  const exam = finals[0];
  if (!exam) return [];
  const entries = await MarkEntryModel.find({ institutionId: auth.institutionId, examId: exam.key }).lean();
  const fails = new Map<string, number>();
  entries.forEach((e) => {
    const t = entryTotal(e);
    if (t != null && t < exam.passMarks) fails.set(e.studentId, (fails.get(e.studentId) ?? 0) + 1);
  });
  const ids = [...fails.entries()].filter(([, n]) => n >= 2).map(([id]) => id);
  return StudentModel.find({ institutionId: auth.institutionId, studentId: { $in: ids }, status: 'active' }).lean();
}

export async function promotionPreview(auth: AuthContext) {
  const school = await loadSchool(auth.institutionId);
  const connection = await IntegrationConnectionModel.findOne({ institutionId: auth.institutionId }).lean();
  const active = await StudentModel.find({ institutionId: auth.institutionId, status: 'active' }).select('studentId class').lean();
  const held = await heldStudents(auth);
  const heldIds = new Set(held.map((s) => s.studentId));
  const grades = (school.grades?.length ? school.grades : [...new Set(active.map((s) => s.class))]).slice().sort((a, b) => Number(a) - Number(b));
  return {
    handledBySync: !!connection?.handlesPromotion,
    moves: grades.map((g) => ({ from: `Grade ${g}`, to: g === '12' ? 'Alumni' : `Grade ${Number(g) + 1}`, count: active.filter((s) => s.class === g && !heldIds.has(s.studentId)).length })),
    held: held.map((s) => ({ studentId: s.studentId, name: s.name, classId: classIdOfStudent(s), reason: 'Below pass mark in 2 or more subjects last year. Check before promoting.' })),
  };
}

const nextYear = (y: string) => {
  const m = y.match(/^(\d{4})-(\d{2})$/);
  return m ? `${Number(m[1]) + 1}-${String(Number(m[2]) + 1).padStart(2, '0')}` : y;
};

export async function promote(auth: AuthContext, body: { holdIds?: string[]; confirmText: string }) {
  const connection = await IntegrationConnectionModel.findOne({ institutionId: auth.institutionId }).lean();
  if (connection?.handlesPromotion) throw new AppError(409, 'HANDLED_BY_SYNC', 'Your school system handles promotion. It will flow in with the next sync.');
  if (body.confirmText !== 'PROMOTE') throw new AppError(400, 'VALIDATION_ERROR', 'Type PROMOTE to confirm.');
  const hold = new Set(body.holdIds ?? []);
  const students = await StudentModel.find({ institutionId: auth.institutionId, status: 'active' });
  let promoted = 0;
  let alumni = 0;
  for (const s of students) {
    if (hold.has(s.studentId)) continue;
    if (promoteOne(s) === 'alumni') alumni++;
    else promoted++;
    await s.save();
  }
  const school = await loadSchool(auth.institutionId);
  const from = school.academicYear ?? '';
  school.academicYear = nextYear(from);
  await school.save();
  await logActivity(auth, { category: 'students', action: `Year-end promotion ${from} → ${school.academicYear}: ${promoted} promoted, ${alumni} moved to alumni, ${hold.size} held back` });
  return { promoted, alumni, held: hold.size };
}

// ---------------------------------------------------------------- Raahi team: every school

function serializeSchool(s: Record<string, any>, students: number) {
  return {
    id: String(s._id),
    name: s.name,
    code: s.institutionCode,
    city: s.city ?? '',
    board: s.board ?? 'CBSE',
    students,
    status: s.status ?? 'active',
    plan: s.plan?.name ?? 'Trial',
    lastActiveAt: iso(s.lastActiveAt),
    hasDemoData: !!s.hasDemoData,
  };
}

export async function schools(_auth: AuthContext) {
  const list = await InstitutionModel.find().sort({ name: 1 }).lean();
  const counts = new Map(
    (await StudentModel.aggregate<{ _id: unknown; n: number }>([{ $match: { status: 'active' } }, { $group: { _id: '$institutionId', n: { $sum: 1 } } }])).map((r) => [String(r._id), r.n]),
  );
  // Last activity: the latest staff sign-in at each school.
  const active = await UserModel.aggregate<{ _id: unknown; at: Date }>([{ $match: { role: { $ne: 'student' } } }, { $group: { _id: '$institutionId', at: { $max: '$lastActiveAt' } } }]);
  const lastActive = new Map(active.map((a) => [String(a._id), a.at]));
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const rows = list.map((s) => serializeSchool({ ...s, lastActiveAt: lastActive.get(String(s._id)) ?? s.lastActiveAt }, counts.get(String(s._id)) ?? 0));
  return {
    schools: rows,
    stats: {
      schools: rows.filter((s) => s.status === 'active').length,
      pending: rows.filter((s) => s.status === 'pending_approval').length,
      students: rows.reduce((a, s) => a + s.students, 0),
      sessionsThisMonth: await CounsellingSessionModel.countDocuments({ requestedAt: { $gte: monthStart }, status: { $nin: ['cancelled', 'failed'] } }),
    },
  };
}

export async function schoolAction(auth: AuthContext, id: string, action: 'approve' | 'suspend') {
  const s = await InstitutionModel.findById(id).catch(() => null);
  if (!s) throw new AppError(404, 'NOT_FOUND', 'School not found.');
  if (action === 'suspend' && String(s._id) === auth.institutionId) throw new AppError(409, 'SELF_SUSPEND', "You can't suspend your own school.");
  s.status = action === 'approve' ? 'active' : 'suspended';
  await s.save();
  await logActivity({ ...auth, institutionId: String(s._id) }, { category: 'settings', action: action === 'approve' ? 'Raahi team approved this school' : 'Raahi team suspended this school' });
  const students = await StudentModel.countDocuments({ institutionId: s._id, status: 'active' });
  return serializeSchool(s.toObject(), students);
}

