/** Exams, grading, marks sheets and the review workflow, imports, report cards, publishing, analytics. */
import { isAdmin, isTeacher, splitClassId } from '../../middleware/authorize';
import {
  AcademicRecordModel,
  BoardResultModel,
  ConsentRecordModel,
  ExamModel,
  MarkEntryModel,
  MarksSheetModel,
  PublishRecordModel,
  ReportCardImportModel,
  StudentDocumentModel,
  StudentModel,
  SubjectModel,
  type ExamDoc,
} from '../../models';
import { AppError, Errors } from '../../utils/apiResponse';
import { logActivity } from '../activityService';
import type { AuthContext } from '../authService';
import { sendMessage } from '../messagingService';
import { assertChannel } from '../planService';
import { notify } from '../notificationService';
import { serializeStudent } from '../studentService';
import {
  classCounts,
  classIdOfStudent,
  findStudentInSchool,
  GRADING_PRESETS,
  gradeFor,
  iso,
  loadSchool,
  loadStaff,
  loadStructure,
  notFound,
  pct,
  scaleOf,
  serializeExam,
  serializeProfile,
  studentsInClass,
  subjectsForClass,
  teacherFor,
  validateScale,
  type GradingScale,
  type Id,
} from './common';
import { extractReportCard } from './reportCardExtractor';

type Components = Record<string, number | null>;
type Code = 'AB' | 'EX' | 'ML' | null;
const today = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------- Totals

export function entryTotal(e: { components?: unknown; code?: string | null } | null | undefined): number | null {
  if (!e || e.code) return null;
  const vals = Object.values((e.components ?? {}) as Components);
  if (!vals.length || vals.some((v) => v == null)) return null;
  return vals.reduce<number>((s, v) => s + (v ?? 0), 0);
}

const isComplete = (e: { components?: unknown; code?: string | null } | null | undefined) => !!e && (!!e.code || entryTotal(e) != null);

/** The exam screens open on: the school's choice, else the latest exam that has started. */
export function currentExamId(school: { currentExamId?: string | null }, exams: { key: string; startDate: string }[]) {
  if (school.currentExamId && exams.some((e) => e.key === school.currentExamId)) return school.currentExamId;
  const started = exams.filter((e) => e.startDate <= today()).sort((a, b) => b.startDate.localeCompare(a.startDate));
  return started[0]?.key ?? exams[0]?.key ?? '';
}

// ---------------------------------------------------------------- Sheets

/** Creates any missing sheet for every exam × class × subject. Idempotent. */
export async function ensureSheets(institutionId: Id) {
  const { classes, subjects, exams } = await loadStructure(institutionId);
  const ops = [];
  for (const exam of exams)
    for (const cls of classes.filter((c) => exam.grades.includes(c.grade)))
      for (const sub of subjectsForClass(cls, subjects)) {
        const key = `${exam.key}~${cls.key}~${sub.key}`;
        ops.push({
          updateOne: {
            filter: { institutionId, key },
            update: { $setOnInsert: { institutionId, key, examId: exam.key, classId: cls.key, subjectId: sub.key, status: 'not_started', entered: 0, source: 'manual' } },
            upsert: true,
          },
        });
      }
  if (ops.length) await MarksSheetModel.bulkWrite(ops as never, { ordered: false });
}

const ownsSheet = (auth: AuthContext, s: { classId: string; subjectId: string }) =>
  auth.assignments.some((a) => a.classId === s.classId && a.subjectId === s.subjectId);

function canEditSheet(auth: AuthContext, s: { classId: string; subjectId: string }) {
  return isAdmin(auth) || (isTeacher(auth) && ownsSheet(auth, s));
}

async function sheetContext(institutionId: Id) {
  const [{ exams, subjects }, staff, counts] = await Promise.all([loadStructure(institutionId), loadStaff(institutionId), classCounts(institutionId)]);
  return { exams, subjects, staff, counts };
}

function serializeSheet(s: Record<string, any>, ctx: Awaited<ReturnType<typeof sheetContext>>) {
  const exam = ctx.exams.find((e) => e.key === s.examId);
  const sub = ctx.subjects.find((x) => x.key === s.subjectId);
  const t = teacherFor(ctx.staff, s.classId, s.subjectId);
  return {
    id: s.key,
    examId: s.examId,
    examName: exam?.name ?? s.examId,
    classId: s.classId,
    subjectId: s.subjectId,
    subjectName: sub?.name ?? s.subjectId,
    teacherId: t?.id,
    teacherName: t?.name,
    status: s.status,
    entered: s.entered ?? 0,
    total: ctx.counts.get(s.classId) ?? 0,
    updatedAt: iso(s.marksUpdatedAt),
    submittedAt: iso(s.submittedAt),
    lockedAt: iso(s.lockedAt),
    source: s.source ?? 'manual',
  };
}

/** GET /api/admin/marks/sheets?examId=: teachers get only the sheets they teach. */
export async function listSheets(auth: AuthContext, q: { examId?: string } = {}) {
  const filter: Record<string, unknown> = { institutionId: auth.institutionId };
  if (q.examId) filter.examId = q.examId;
  let docs = await MarksSheetModel.find(filter).lean();
  if (isTeacher(auth)) docs = docs.filter((s) => ownsSheet(auth, s));
  const ctx = await sheetContext(auth.institutionId);
  return docs
    .map((s) => serializeSheet(s, ctx))
    .sort((a, b) => a.classId.localeCompare(b.classId, undefined, { numeric: true }) || a.subjectName.localeCompare(b.subjectName));
}

async function findSheet(auth: AuthContext, key: string) {
  const sheet = await MarksSheetModel.findOne({ institutionId: auth.institutionId, key });
  if (!sheet) throw new AppError(404, 'SHEET_NOT_FOUND', 'Marks sheet not found.');
  return sheet;
}

async function examOf(institutionId: Id, key: string) {
  const exam = await ExamModel.findOne({ institutionId, key });
  if (!exam) throw notFound('Exam');
  return exam;
}

/** Counts students with a mark or a code, and stores it on the sheet. */
async function refreshSheet(institutionId: Id, sheet: InstanceType<typeof MarksSheetModel>) {
  const roster = await studentsInClass(institutionId, sheet.classId);
  const entries = await MarkEntryModel.find({
    institutionId,
    examId: sheet.examId,
    subjectId: sheet.subjectId,
    studentId: { $in: roster.map((s) => s.studentId) },
  }).lean();
  sheet.entered = entries.filter(isComplete).length;
}

function decorate(e: Record<string, any>, exam: { maxMarks: number }, scale: GradingScale) {
  const total = entryTotal(e);
  return {
    studentId: e.studentId,
    components: e.components ?? {},
    code: e.code ?? null,
    total,
    grade: total == null ? undefined : gradeFor((total / exam.maxMarks) * 100, scale),
    source: e.source ?? 'manual',
    updatedAt: iso(e.updatedAt),
    updatedBy: e.updatedByName ?? undefined,
  };
}

/** GET /api/admin/marks/sheets/:id */
export async function sheetDetail(auth: AuthContext, key: string) {
  const sheet = await findSheet(auth, key);
  if (isTeacher(auth) && !ownsSheet(auth, sheet)) throw Errors.forbidden('This class and subject is not assigned to you.');
  const [exam, roster, school, ctx] = await Promise.all([
    examOf(auth.institutionId, sheet.examId),
    studentsInClass(auth.institutionId, sheet.classId),
    loadSchool(auth.institutionId),
    sheetContext(auth.institutionId),
  ]);
  const scale = scaleOf(school);
  const entries = await MarkEntryModel.find({ institutionId: auth.institutionId, examId: sheet.examId, subjectId: sheet.subjectId, studentId: { $in: roster.map((s) => s.studentId) } }).lean();
  const byStudent = new Map(entries.map((e) => [e.studentId, e]));
  const empty = Object.fromEntries(exam.components.map((c) => [c.id, null]));
  return {
    sheet: serializeSheet(sheet.toObject(), ctx),
    exam: serializeExam(exam),
    scale,
    students: roster.map((s) => ({ studentId: s.studentId, name: s.name, studentCode: s.studentCode, institutionCode: s.institutionCode })),
    entries: roster.map((s) => decorate(byStudent.get(s.studentId) ?? { studentId: s.studentId, components: empty, code: null, source: 'manual' }, exam, scale)),
  };
}

/** Validates one row; returns an error message or null. */
function checkRow(exam: ExamDoc, subjectName: string, studentName: string, row: { components?: Components; code?: Code }) {
  if (row.code && !['AB', 'EX', 'ML'].includes(row.code)) return `${studentName}: "${row.code}" is not a valid code (use AB, EX or ML).`;
  for (const [id, v] of Object.entries(row.components ?? {})) {
    const comp = exam.components.find((c) => c.id === id);
    if (!comp) return `${studentName}: ${subjectName} has no "${id}" component in ${exam.name}.`;
    if (v == null) continue;
    if (typeof v !== 'number' || !Number.isFinite(v)) return `${studentName}: ${subjectName} ${comp.label} must be a number.`;
    if (v < 0) return `${studentName}: ${subjectName} ${comp.label} marks can't be negative.`;
    if (v > comp.max) return `${studentName}: ${subjectName} ${comp.label} marks ${v} are above the maximum of ${comp.max}.`;
  }
  return null;
}

/** PUT /api/admin/marks/sheets/:id: autosave (partial rows are fine). */
export async function saveSheet(auth: AuthContext, key: string, body: { entries: { studentId: string; components?: Components; code?: Code }[]; reason?: string }) {
  const sheet = await findSheet(auth, key);
  if (!canEditSheet(auth, sheet)) throw Errors.forbidden('This class and subject is not assigned to you.');
  const reason = body.reason?.trim();
  if (sheet.status === 'locked') {
    if (!isAdmin(auth)) throw new AppError(409, 'SHEET_LOCKED', 'These marks are locked. Ask your school admin to make a change.');
    if (!reason) throw new AppError(400, 'REASON_REQUIRED', 'Give a reason for changing locked marks.');
  } else if (['submitted', 'approved'].includes(sheet.status) && !isAdmin(auth)) {
    throw new AppError(409, 'SHEET_SUBMITTED', 'These marks were submitted for review. Ask your school admin to send them back if you need to change them.');
  }
  const [exam, roster, subject] = await Promise.all([
    examOf(auth.institutionId, sheet.examId),
    studentsInClass(auth.institutionId, sheet.classId),
    SubjectModel.findOne({ institutionId: auth.institutionId, key: sheet.subjectId }).lean(),
  ]);
  const inClass = new Map(roster.map((s) => [s.studentId, s]));
  const subjectName = subject?.name ?? sheet.subjectId;

  const errors: { studentId: string; message: string }[] = [];
  for (const row of body.entries) {
    const st = inClass.get(row.studentId);
    if (!st) {
      errors.push({ studentId: row.studentId, message: `Student ${row.studentId} is not in ${sheet.classId}.` });
      continue;
    }
    const msg = checkRow(exam, subjectName, st.name, row);
    if (msg) errors.push({ studentId: row.studentId, message: msg });
  }
  if (errors.length) throw new AppError(400, 'MARKS_OUT_OF_RANGE', errors[0]!.message, { rows: errors });

  const existing = await MarkEntryModel.find({ institutionId: auth.institutionId, examId: sheet.examId, subjectId: sheet.subjectId, studentId: { $in: body.entries.map((e) => e.studentId) } });
  const byStudent = new Map(existing.map((e) => [e.studentId, e]));
  const now = new Date();
  let changed = 0;
  for (const row of body.entries) {
    const prev = byStudent.get(row.studentId);
    const base = Object.fromEntries(exam.components.map((c) => [c.id, null])) as Components;
    const components = { ...base, ...((prev?.components as Components) ?? {}), ...(row.components ?? {}) };
    const code = row.code === undefined ? ((prev?.code as Code) ?? null) : row.code;
    const before = prev ? entryTotal(prev) ?? prev.code ?? null : null;
    if (prev && JSON.stringify(prev.components) === JSON.stringify(components) && (prev.code ?? null) === code) continue;
    changed++;
    await MarkEntryModel.updateOne(
      { institutionId: auth.institutionId, examId: sheet.examId, subjectId: sheet.subjectId, studentId: row.studentId },
      {
        $set: { classId: sheet.classId, components, code, source: 'manual', updatedByName: auth.name, updatedById: auth.userId, raahiEditedAt: now, raahiEditedBy: auth.name },
      },
      { upsert: true },
    );
    if (sheet.status === 'locked') {
      const after = entryTotal({ components, code }) ?? code ?? null;
      await logActivity(auth, {
        category: 'marks',
        action: `Edited locked mark ${before ?? '—'} → ${after ?? '—'}`,
        target: `${exam.name} · ${sheet.classId} ${subjectName} · ${inClass.get(row.studentId)?.name}`,
        studentId: row.studentId,
        reason,
        before,
        after,
      });
    }
  }
  await refreshSheet(auth.institutionId, sheet);
  if (sheet.status === 'not_started' && (sheet.entered || changed)) sheet.status = 'in_progress';
  sheet.marksUpdatedAt = now;
  await sheet.save();
  if (sheet.status === 'locked' && changed) await syncAcademicRecords(auth.institutionId, sheet.key, auth.name);
  if (changed && sheet.status !== 'locked') {
    await logActivity(auth, { category: 'marks', action: `Entered ${changed} mark${changed === 1 ? '' : 's'}`, target: `${sheet.classId} ${subjectName} · ${exam.name}` });
  }
  const ctx = await sheetContext(auth.institutionId);
  return { sheet: serializeSheet(sheet.toObject(), ctx), savedAt: now.toISOString() };
}

/** POST /api/admin/marks/sheets/:id/{submit,approve,lock,return} */
export async function sheetAction(auth: AuthContext, key: string, action: string, reason?: string) {
  const sheet = await findSheet(auth, key);
  const [exam, subject] = await Promise.all([examOf(auth.institutionId, sheet.examId), SubjectModel.findOne({ institutionId: auth.institutionId, key: sheet.subjectId }).lean()]);
  const label = `${sheet.classId} ${subject?.name ?? sheet.subjectId} · ${exam.name}`;
  const now = new Date();
  if (action === 'submit') {
    if (!canEditSheet(auth, sheet)) throw Errors.forbidden('This class and subject is not assigned to you.');
    if (!['not_started', 'in_progress'].includes(sheet.status)) throw new AppError(409, 'INVALID_STATUS', 'These marks were already submitted.');
    await refreshSheet(auth.institutionId, sheet);
    const total = (await studentsInClass(auth.institutionId, sheet.classId)).length;
    if (sheet.entered < total) {
      throw new AppError(409, 'SHEET_INCOMPLETE', `${total - sheet.entered} students still have no marks. Enter marks or mark them absent, exempt or medical.`);
    }
    sheet.status = 'submitted';
    sheet.submittedAt = now;
    await sheet.save();
    await logActivity(auth, { category: 'marks', action: 'Submitted marks for review', target: label });
    await notify(auth.institutionId, { title: `${sheet.classId} ${subject?.name ?? ''} submitted`, body: `${auth.name} submitted ${exam.name} marks for review.`, link: '/institution/marks?status=submitted' });
  } else {
    if (!isAdmin(auth)) throw Errors.forbidden('Only school admins can review marks.');
    if (action === 'approve') {
      if (sheet.status !== 'submitted') throw new AppError(409, 'INVALID_STATUS', 'Only submitted marks can be approved.');
      sheet.status = 'approved';
      sheet.approvedAt = now;
    } else if (action === 'lock') {
      if (!['submitted', 'approved'].includes(sheet.status)) throw new AppError(409, 'INVALID_STATUS', 'Approve these marks before locking them.');
      sheet.status = 'locked';
      sheet.lockedAt = now;
    } else if (action === 'return') {
      if (!reason?.trim()) throw new AppError(400, 'REASON_REQUIRED', 'Tell the teacher what to fix.');
      if (sheet.status === 'locked') throw new AppError(409, 'SHEET_LOCKED', 'Locked marks cannot be sent back. Edit them with a reason instead.');
      if (!['submitted', 'approved'].includes(sheet.status)) throw new AppError(409, 'INVALID_STATUS', 'Only submitted marks can be sent back.');
      sheet.status = 'in_progress';
      sheet.returnReason = reason.trim();
      const t = teacherFor(await loadStaff(auth.institutionId), sheet.classId, sheet.subjectId);
      if (t) await notify(auth.institutionId, { title: `${label} sent back`, body: reason.trim(), link: `/institution/marks/entry/${encodeURIComponent(sheet.key)}`, audience: 'user', userId: t.id });
    } else {
      throw new AppError(404, 'NOT_FOUND', 'Not found.');
    }
    await sheet.save();
    if (sheet.status === 'locked') await syncAcademicRecords(auth.institutionId, sheet.key, auth.name);
    const verb = { approve: 'Approved marks', lock: 'Locked marks', return: 'Sent marks back to teacher' }[action]!;
    await logActivity(auth, { category: 'marks', action: verb, target: label, reason: reason?.trim() || undefined });
  }
  return serializeSheet(sheet.toObject(), await sheetContext(auth.institutionId));
}

/** POST /api/admin/marks/bulk { sheetIds, action: approve | lock } */
export async function bulkSheets(auth: AuthContext, sheetIds: string[], action: 'approve' | 'lock') {
  const sheets = await MarksSheetModel.find({ institutionId: auth.institutionId, key: { $in: sheetIds } });
  let done = 0;
  let skipped = 0;
  for (const s of sheets) {
    if (action === 'approve' && s.status === 'submitted') {
      s.status = 'approved';
      s.approvedAt = new Date();
    } else if (action === 'lock' && (s.status === 'approved' || s.status === 'submitted')) {
      s.status = 'locked';
      s.lockedAt = new Date();
    } else {
      skipped++;
      continue;
    }
    await s.save();
    if (s.status === 'locked') await syncAcademicRecords(auth.institutionId, s.key, auth.name);
    done++;
  }
  skipped += sheetIds.length - sheets.length;
  await logActivity(auth, { category: 'marks', action: `${action === 'approve' ? 'Approved' : 'Locked'} ${done} marks sheets` });
  return { done, skipped };
}

/**
 * Locked marks become AcademicRecords, so the CareerSaathi AI counsellor (studentContextBuilder) sees
 * the latest results. One record per student, subject and exam; updated in place.
 */
export async function syncAcademicRecords(institutionId: Id, sheetKey: string, by: string) {
  const sheet = await MarksSheetModel.findOne({ institutionId, key: sheetKey }).lean();
  if (!sheet || sheet.status !== 'locked') return;
  const [exam, subject, school] = await Promise.all([
    ExamModel.findOne({ institutionId, key: sheet.examId }).lean(),
    SubjectModel.findOne({ institutionId, key: sheet.subjectId }).lean(),
    loadSchool(institutionId),
  ]);
  if (!exam || !subject) return;
  const scale = scaleOf(school);
  const entries = await MarkEntryModel.find({ institutionId, examId: sheet.examId, subjectId: sheet.subjectId, classId: sheet.classId }).lean();
  const ops = entries.map((e) => {
    const total = entryTotal(e);
    return {
      updateOne: {
        filter: { institutionId, studentId: e.studentId, subject: subject.name, assessmentName: exam.name },
        update: {
          $set: {
            marks: total ?? undefined,
            maximumMarks: exam.maxMarks,
            grade: total == null ? (e.code ?? undefined) : gradeFor((total / exam.maxMarks) * 100, scale),
            assessmentDate: new Date(exam.endDate ?? exam.startDate),
            source: 'Raahi marks (locked)',
            uploadedBy: by,
          },
        },
        upsert: true,
      },
    };
  });
  if (ops.length) await AcademicRecordModel.bulkWrite(ops as never, { ordered: false });
}

/** POST /api/admin/marks/import: rows already validated in the browser; validated again here. */
export async function importMarks(
  auth: AuthContext,
  body: { examId: string; fileName?: string; failed?: number; rows: { studentId: string; subjectId: string; components: Components; code?: string | null }[] },
) {
  const exam = await examOf(auth.institutionId, body.examId);
  const subjects = await SubjectModel.find({ institutionId: auth.institutionId }).lean();
  const students = await StudentModel.find({ institutionId: auth.institutionId, studentId: { $in: body.rows.map((r) => r.studentId) } }).lean();
  const stById = new Map(students.map((s) => [s.studentId, s]));
  const sheets = new Map((await MarksSheetModel.find({ institutionId: auth.institutionId, examId: exam.key })).map((s) => [s.key, s]));
  let added = 0;
  let updated = 0;
  let skipped = 0;
  let failed = body.failed ?? 0;
  const touched = new Set<string>();
  for (const r of body.rows) {
    const st = stById.get(r.studentId);
    const sub = subjects.find((s) => s.key === r.subjectId);
    if (!st || !sub) {
      failed++;
      continue;
    }
    const sheet = sheets.get(`${exam.key}~${classIdOfStudent(st)}~${sub.key}`);
    if (!sheet || sheet.status === 'locked' || !canEditSheet(auth, sheet) || (!isAdmin(auth) && ['submitted', 'approved'].includes(sheet.status))) {
      skipped++;
      continue;
    }
    const code = (r.code || null) as Code;
    if (checkRow(exam, sub.name, st.name, { components: r.components, code })) {
      failed++;
      continue;
    }
    const prev = await MarkEntryModel.findOne({ institutionId: auth.institutionId, examId: exam.key, subjectId: sub.key, studentId: st.studentId }).lean();
    if (prev && isComplete(prev)) updated++;
    else added++;
    await MarkEntryModel.updateOne(
      { institutionId: auth.institutionId, examId: exam.key, subjectId: sub.key, studentId: st.studentId },
      { $set: { classId: sheet.classId, components: { ...(prev?.components ?? {}), ...r.components }, code, source: 'imported', updatedByName: auth.name, updatedById: auth.userId, raahiEditedAt: new Date(), raahiEditedBy: auth.name } },
      { upsert: true },
    );
    touched.add(sheet.key);
  }
  for (const key of touched) {
    const sheet = sheets.get(key)!;
    await refreshSheet(auth.institutionId, sheet);
    if (sheet.status === 'not_started') sheet.status = 'in_progress';
    sheet.marksUpdatedAt = new Date();
    if (sheet.source === 'manual') sheet.source = 'imported';
    await sheet.save();
  }
  await logActivity(auth, { category: 'marks', action: `Imported marks from ${body.fileName ?? 'Excel'} (${added} added, ${updated} updated)`, target: exam.name });
  return { added, updated, skipped, failed };
}

// ---------------------------------------------------------------- Exams and grading

function checkExam(e: { components: { id: string; label: string; max: number }[]; maxMarks: number; passMarks: number }) {
  if (!e.components.length) return 'Add at least one component (for example Theory).';
  const ids = new Set(e.components.map((c) => c.id));
  if (ids.size !== e.components.length) return 'Each component needs a different short id.';
  const sum = e.components.reduce((a, c) => a + c.max, 0);
  if (sum !== e.maxMarks) return `The components add up to ${sum}, but the maximum marks are ${e.maxMarks}.`;
  if (e.passMarks < 0 || e.passMarks > e.maxMarks) return 'Pass marks must be between 0 and the maximum marks.';
  return null;
}

const examSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'exam';

export async function createExam(auth: AuthContext, body: Record<string, any>) {
  const problem = checkExam(body as never);
  if (problem) throw new AppError(400, 'VALIDATION_ERROR', problem);
  let key = `ex-${examSlug(body.name)}-${String(body.academicYear ?? '').replace(/\D/g, '').slice(-4)}`;
  if (await ExamModel.exists({ institutionId: auth.institutionId, key })) key = `${key}-${Date.now().toString(36).slice(-4)}`;
  const exam = await ExamModel.create({ ...body, institutionId: auth.institutionId, key, source: 'manual' });
  await ensureSheets(auth.institutionId);
  await logActivity(auth, { category: 'marks', action: `Created exam ${exam.name}` });
  return serializeExam(exam);
}

export async function updateExam(auth: AuthContext, key: string, patch: Record<string, any>) {
  const exam = await examOf(auth.institutionId, key);
  const locked = await MarksSheetModel.exists({ institutionId: auth.institutionId, examId: key, status: 'locked' });
  const structural = (patch.maxMarks != null && patch.maxMarks !== exam.maxMarks) || (patch.components && JSON.stringify(patch.components) !== JSON.stringify(exam.components));
  if (locked && structural) throw new AppError(409, 'EXAM_LOCKED', 'Marks for this exam are locked, so its maximum marks and components cannot change.');
  const next = { components: patch.components ?? exam.components, maxMarks: patch.maxMarks ?? exam.maxMarks, passMarks: patch.passMarks ?? exam.passMarks };
  const problem = checkExam(next as never);
  if (problem) throw new AppError(400, 'VALIDATION_ERROR', problem);
  for (const k of ['name', 'kind', 'academicYear', 'grades', 'startDate', 'endDate', 'maxMarks', 'passMarks', 'components'] as const) {
    if (patch[k] !== undefined) exam.set(k, patch[k]);
  }
  await exam.save();
  await ensureSheets(auth.institutionId);
  await logActivity(auth, { category: 'marks', action: `Updated exam ${exam.name}` });
  return serializeExam(exam);
}

export async function deleteExam(auth: AuthContext, key: string) {
  const exam = await examOf(auth.institutionId, key);
  if (await MarksSheetModel.exists({ institutionId: auth.institutionId, examId: key, status: 'locked' })) {
    throw new AppError(409, 'EXAM_LOCKED', `${exam.name} has locked marks, so it can't be deleted.`);
  }
  if (await MarkEntryModel.exists({ institutionId: auth.institutionId, examId: key })) {
    throw new AppError(409, 'EXAM_HAS_MARKS', `${exam.name} already has marks entered, so it can't be deleted.`);
  }
  await MarksSheetModel.deleteMany({ institutionId: auth.institutionId, examId: key });
  await exam.deleteOne();
  await logActivity(auth, { category: 'marks', action: `Deleted exam ${exam.name}` });
  return null;
}

export async function grading(auth: AuthContext) {
  return { scale: scaleOf(await loadSchool(auth.institutionId)), presets: GRADING_PRESETS };
}

export async function saveGrading(auth: AuthContext, scale: GradingScale) {
  const problem = validateScale(scale);
  if (problem) throw new AppError(400, 'INVALID_SCALE', problem);
  const school = await loadSchool(auth.institutionId);
  school.gradingScale = { ...scale, bands: [...scale.bands].sort((a, b) => b.min - a.min) };
  school.markModified('gradingScale');
  await school.save();
  await logActivity(auth, { category: 'marks', action: `Updated grading scale (${scale.name})` });
  return school.gradingScale as GradingScale;
}

// ---------------------------------------------------------------- Results, report card data, analytics

async function classPercentages(institutionId: Id, classId: string, exam: { key: string; maxMarks: number }) {
  const roster = await studentsInClass(institutionId, classId);
  const entries = await MarkEntryModel.find({ institutionId, examId: exam.key, studentId: { $in: roster.map((s) => s.studentId) } }).lean();
  return roster
    .map((s) => {
      const totals = entries.filter((e) => e.studentId === s.studentId).map(entryTotal).filter((v): v is number => v != null);
      return { studentId: s.studentId, name: s.name, percentage: totals.length ? Math.round((totals.reduce((a, b) => a + b, 0) / (totals.length * exam.maxMarks)) * 1000) / 10 : null };
    })
    .filter((x): x is { studentId: string; name: string; percentage: number } => x.percentage != null)
    .sort((a, b) => b.percentage - a.percentage);
}

/** One student's results per exam (profile Academics tab). */
export async function studentResults(auth: AuthContext, studentId: string) {
  const st = await findStudentInSchool(auth, studentId);
  const classId = classIdOfStudent(st);
  const [{ exams, subjects, classes }, school] = await Promise.all([loadStructure(auth.institutionId), loadSchool(auth.institutionId)]);
  const scale = scaleOf(school);
  const cls = classes.find((c) => c.key === classId);
  const subs = subjectsForClass(cls ?? { key: classId, grade: st.class }, subjects);
  const entries = await MarkEntryModel.find({ institutionId: auth.institutionId, studentId }).lean();
  const sheets = await MarksSheetModel.find({ institutionId: auth.institutionId, classId }).select('examId status').lean();
  const out = [];
  for (const exam of exams.filter((e) => e.startDate <= today())) {
    const rows = subs.map((sub) => {
      const e = entries.find((x) => x.examId === exam.key && x.subjectId === sub.key);
      const total = entryTotal(e);
      return {
        subjectId: sub.key,
        subject: sub.name,
        marks: total,
        max: exam.maxMarks,
        code: (e?.code as Code) ?? null,
        grade: total == null ? undefined : gradeFor((total / exam.maxMarks) * 100, scale),
        source: e?.source ?? 'manual',
      };
    });
    if (!rows.some((r) => r.marks != null || r.code)) continue;
    const scored = rows.filter((r) => r.marks != null);
    const statuses = sheets.filter((s) => s.examId === exam.key).map((s) => s.status);
    const status = statuses.length && statuses.every((x) => x === 'locked') ? 'locked' : statuses.length && statuses.every((x) => x === 'approved' || x === 'locked') ? 'approved' : 'in_progress';
    const ranks = await classPercentages(auth.institutionId, classId, exam);
    const rank = ranks.findIndex((r) => r.studentId === studentId);
    out.push({
      examId: exam.key,
      examName: exam.name,
      academicYear: exam.academicYear,
      date: exam.startDate,
      subjects: rows,
      percentage: scored.length ? Math.round((scored.reduce((a, r) => a + (r.marks ?? 0), 0) / (scored.length * exam.maxMarks)) * 1000) / 10 : null,
      status,
      rank: rank >= 0 ? rank + 1 : undefined,
    });
  }
  return out;
}

/** GET /api/admin/report-card/:studentId?examId= (not for teachers). */
export async function reportCard(auth: AuthContext, studentId: string, examId?: string) {
  const st = await findStudentInSchool(auth, studentId);
  const school = await loadSchool(auth.institutionId);
  const results = await studentResults(auth, studentId);
  const { exams } = await loadStructure(auth.institutionId);
  const want = examId || currentExamId(school, exams);
  const exam = results.find((r) => r.examId === want) ?? results[results.length - 1];
  const classSize = (await studentsInClass(auth.institutionId, classIdOfStudent(st))).length;
  return {
    student: serializeStudent(st, { institutionName: school.name }),
    school: serializeProfile(school, 0),
    exam,
    attendance: st.attendancePct ?? 92,
    classSize,
    remarks: exam?.percentage != null && exam.percentage >= 80 ? 'Consistent effort and curiosity. Keep it up.' : 'Steady progress. Regular revision will help.',
  };
}

export async function analytics(auth: AuthContext, q: { classId?: string; examId?: string }) {
  const school = await loadSchool(auth.institutionId);
  const { exams, subjects, classes } = await loadStructure(auth.institutionId);
  const classId = q.classId || classes[0]?.key || '';
  if (isTeacher(auth) && !auth.assignments.some((a) => a.classId === classId)) throw Errors.forbidden("You don't teach this class.");
  const examId = q.examId || currentExamId(school, exams);
  const exam = exams.find((e) => e.key === examId);
  if (!exam) throw notFound('Exam');
  const prev = exams.filter((e) => e.startDate < exam.startDate).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  const roster = await studentsInClass(auth.institutionId, classId);
  const subs = subjectsForClass(classes.find((c) => c.key === classId), subjects);
  const entries = await MarkEntryModel.find({ institutionId: auth.institutionId, examId: { $in: [exam.key, prev?.key].filter(Boolean) }, studentId: { $in: roster.map((s) => s.studentId) } }).lean();
  const totals = (eid: string, sid: string) => entries.filter((e) => e.examId === eid && e.subjectId === sid).map(entryTotal).filter((v): v is number => v != null);
  const avg = (vals: number[], max: number) => (vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length / max) * 1000) / 10 : 0);
  return {
    classId,
    examId: exam.key,
    subjectAverages: subs.map((sub) => {
      const vals = totals(exam.key, sub.key);
      return { subject: sub.name, average: avg(vals, exam.maxMarks), previous: prev ? avg(totals(prev.key, sub.key), prev.maxMarks) : undefined, passRate: pct(vals.filter((v) => v >= exam.passMarks).length, vals.length) };
    }),
    topPerformers: (await classPercentages(auth.institutionId, classId, exam)).slice(0, 5),
    belowPass: roster.flatMap((s) =>
      subs.flatMap((sub) => {
        const e = entries.find((x) => x.examId === exam.key && x.subjectId === sub.key && x.studentId === s.studentId);
        const t = entryTotal(e);
        return t != null && t < exam.passMarks ? [{ studentId: s.studentId, name: s.name, subject: sub.name, marks: t, passMarks: exam.passMarks }] : [];
      }),
    ),
  };
}

// ---------------------------------------------------------------- Publishing (never without parental consent)

export async function publishStatus(auth: AuthContext, q: { classId?: string }) {
  const school = await loadSchool(auth.institutionId);
  const { exams } = await loadStructure(auth.institutionId);
  const examId = currentExamId(school, exams);
  const filter: Record<string, unknown> = { institutionId: auth.institutionId, status: 'active' };
  if (q.classId) Object.assign(filter, (({ grade, section }) => ({ class: grade, section }))(splitClassId(q.classId)));
  const students = await StudentModel.find(filter).sort({ class: 1, section: 1, name: 1 }).lean();
  const pubs = new Map((await PublishRecordModel.find({ institutionId: auth.institutionId, examId }).lean()).map((p) => [p.studentId, p]));
  return students.map((s) => {
    const p = pubs.get(s.studentId);
    const consent = s.consentStatus ?? 'not_sent';
    return {
      studentId: s.studentId,
      studentName: s.name,
      classId: classIdOfStudent(s),
      consent,
      status: consent !== 'accepted' ? 'blocked_no_consent' : p ? (p.viewedAt ? 'viewed' : 'published') : 'not_published',
      channel: p?.channel ?? undefined,
      publishedAt: iso(p?.publishedAt),
    };
  });
}

export async function publish(auth: AuthContext, body: { studentIds: string[]; channel: 'link' | 'sms' | 'whatsapp' | 'email'; examName?: string }) {
  await assertChannel(auth.institutionId, body.channel);
  const school = await loadSchool(auth.institutionId);
  const { exams } = await loadStructure(auth.institutionId);
  const exam = exams.find((e) => e.name === body.examName) ?? exams.find((e) => e.key === currentExamId(school, exams));
  if (!exam) throw notFound('Exam');
  const students = await StudentModel.find({ institutionId: auth.institutionId, studentId: { $in: body.studentIds } }).lean();
  // Double-check consent against the consent records, not only the denormalised field.
  const consented = new Set((await ConsentRecordModel.find({ institutionId: auth.institutionId, studentId: { $in: body.studentIds }, status: 'accepted' }).lean()).map((c) => c.studentId));
  let done = 0;
  let blocked = body.studentIds.length - students.length;
  for (const s of students) {
    if (s.consentStatus !== 'accepted' || !consented.has(s.studentId) || s.status !== 'active') {
      blocked++;
      continue;
    }
    await PublishRecordModel.updateOne(
      { institutionId: auth.institutionId, examId: exam.key, studentId: s.studentId },
      { $set: { channel: body.channel, publishedAt: new Date(), publishedById: auth.userId, examName: exam.name }, $unset: { viewedAt: 1 } },
      { upsert: true },
    );
    const to = body.channel === 'email' ? s.guardianEmail : s.guardianMobile;
    if (to && body.channel !== 'link') {
      await sendMessage({ institutionId: auth.institutionId, channel: body.channel, to, template: 'report_card_published', text: `Dear ${s.guardianName ?? 'parent'}, the ${exam.name} report card for ${s.name} is ready on Raahi.` });
    }
    done++;
  }
  await logActivity(auth, { category: 'marks', action: `Published ${done} report cards to parents by ${body.channel === 'link' ? 'secure link' : body.channel}`, target: exam.name });
  return { done, blocked };
}

// ---------------------------------------------------------------- Report card imports and board results

function serializeImport(r: Record<string, any>, names: Map<string, string>) {
  return {
    id: String(r._id),
    fileName: r.fileName,
    studentId: r.studentId ?? undefined,
    studentName: r.studentId ? names.get(r.studentId) : undefined,
    matchedBy: r.matchedBy ?? undefined,
    examId: r.examId,
    status: r.status === 'reading' ? 'needs_review' : r.status,
    fields: (r.fields ?? []).map((f: any) => ({ subject: f.subject, marks: f.marks ?? null, max: f.max, confidence: f.confidence })),
    uploadedAt: iso(r.createdAt)!,
  };
}

async function namesOf(institutionId: Id, ids: (string | undefined | null)[]) {
  const list = await StudentModel.find({ institutionId, studentId: { $in: ids.filter(Boolean) } }).select('studentId name').lean();
  return new Map(list.map((s) => [s.studentId, s.name]));
}

/** "0123_reportcard.pdf" → the student with that admission number (3–6 digits, before _ - . or space). */
export async function matchFileName(institutionId: Id, name: string) {
  const m = name.match(/(?:^|[^0-9])(\d{3,6})(?=[_\-. ])/);
  if (!m) return null;
  const n = m[1]!;
  return StudentModel.findOne({ institutionId, $or: [{ admissionNo: n }, { studentCode: n.padStart(4, '0') }, { admissionNo: n.padStart(4, '0') }] }).lean();
}

export async function listReportCardImports(auth: AuthContext) {
  const docs = await ReportCardImportModel.find({ institutionId: auth.institutionId }).sort({ createdAt: -1 }).limit(200).lean();
  const names = await namesOf(auth.institutionId, docs.map((d) => d.studentId));
  return docs.map((d) => serializeImport(d, names));
}

/** POST /api/admin/report-card-imports { examId, files: [{ name, uploadId? }] } */
export async function uploadReportCards(auth: AuthContext, body: { examId: string; files: { name: string; uploadId?: string; sizeKb?: number; mime?: string }[] }) {
  const exam = await examOf(auth.institutionId, body.examId);
  const school = await loadSchool(auth.institutionId);
  const { classes, subjects } = await loadStructure(auth.institutionId);
  const created = [];
  for (const f of body.files) {
    const st = await matchFileName(auth.institutionId, f.name);
    const cls = st ? classes.find((c) => c.key === classIdOfStudent(st)) : undefined;
    const subs = subjectsForClass(cls ?? classes.find((c) => exam.grades.includes(c.grade)), subjects);
    const fields = await extractReportCard({ fileId: f.uploadId, fileName: f.name, subjects: subs.map((s) => s.name), max: exam.maxMarks });
    const doc = await ReportCardImportModel.create({
      institutionId: auth.institutionId,
      fileName: f.name,
      fileId: f.uploadId,
      studentId: st?.studentId,
      matchedBy: st ? 'filename' : undefined,
      examId: exam.key,
      status: st ? 'needs_review' : 'unmatched',
      fields,
      uploadedById: auth.userId,
      uploadedByName: auth.name,
    });
    await StudentDocumentModel.create({
      institutionId: auth.institutionId,
      studentId: st?.studentId,
      fileName: f.name,
      type: 'report_card',
      year: school.academicYear ?? exam.academicYear,
      sizeKb: f.sizeKb ?? 0,
      mime: f.mime && ['application/pdf', 'image/jpeg', 'image/png'].includes(f.mime) ? f.mime : 'application/pdf',
      fileId: f.uploadId,
      source: 'imported',
      uploadedByName: auth.name,
      uploadedById: auth.userId,
    });
    created.push(doc.toObject());
  }
  await logActivity(auth, { category: 'documents', action: `Uploaded ${created.length} report cards for reading` });
  const names = await namesOf(auth.institutionId, created.map((d) => d.studentId));
  return created.map((d) => serializeImport(d, names));
}

/** PUT /api/admin/report-card-imports/:id { studentId?, fields?, approve? } */
export async function updateReportCardImport(auth: AuthContext, id: string, body: { studentId?: string; fields?: { subject: string; marks: number | null; max: number }[]; approve?: boolean }) {
  const r = await ReportCardImportModel.findOne({ _id: id, institutionId: auth.institutionId }).catch(() => null);
  if (!r) throw notFound('Report card');
  if (r.status === 'approved') throw new AppError(409, 'ALREADY_APPROVED', 'These marks were already approved.');
  if (body.studentId) {
    const st = await findStudentInSchool(auth, body.studentId);
    r.studentId = st.studentId;
    r.matchedBy = 'manual';
    r.status = 'needs_review';
    await StudentDocumentModel.updateMany({ institutionId: auth.institutionId, fileName: r.fileName, studentId: { $in: [null, undefined] } }, { studentId: st.studentId });
  }
  if (body.fields) r.set('fields', body.fields.map((f) => ({ ...f, confidence: 1 })));
  if (body.approve) {
    if (!r.studentId) throw new AppError(409, 'UNMATCHED', 'Match this report card to a student first.');
    if (r.fields.some((f) => f.marks == null)) throw new AppError(400, 'MISSING_VALUES', 'Fill in every subject before approving (use 0 if the report card shows 0).');
    const over = r.fields.find((f) => (f.marks ?? 0) > (f.max ?? 0) || (f.marks ?? 0) < 0);
    if (over) throw new AppError(400, 'MARKS_OUT_OF_RANGE', `${over.subject} marks are outside 0–${over.max}.`);
    const exam = await examOf(auth.institutionId, r.examId);
    const st = await StudentModel.findOne({ institutionId: auth.institutionId, studentId: r.studentId }).lean();
    const subjects = await SubjectModel.find({ institutionId: auth.institutionId }).lean();
    const classId = classIdOfStudent(st ?? {});
    const skippedLocked: string[] = [];
    for (const f of r.fields) {
      const sub = subjects.find((s) => s.name.toLowerCase() === String(f.subject).toLowerCase());
      if (!sub) continue;
      const sheet = await MarksSheetModel.findOne({ institutionId: auth.institutionId, key: `${exam.key}~${classId}~${sub.key}` });
      if (sheet?.status === 'locked') {
        skippedLocked.push(sub.name); // locked marks are never overwritten
        continue;
      }
      // Spread the total over the exam's components in proportion to their maximums.
      const comps: Components = {};
      const scaled = Math.round(((f.marks ?? 0) * exam.maxMarks) / (f.max || exam.maxMarks));
      let left = scaled;
      exam.components.forEach((c, i) => {
        const v = i === exam.components.length - 1 ? left : Math.round((scaled * c.max) / exam.maxMarks);
        comps[c.id] = Math.max(0, Math.min(c.max, v));
        left -= v;
      });
      await MarkEntryModel.updateOne(
        { institutionId: auth.institutionId, examId: exam.key, subjectId: sub.key, studentId: r.studentId },
        { $set: { classId, components: comps, code: null, source: 'imported', updatedByName: auth.name, updatedById: auth.userId, raahiEditedAt: new Date(), raahiEditedBy: auth.name } },
        { upsert: true },
      );
      if (sheet) {
        await refreshSheet(auth.institutionId, sheet);
        if (sheet.status === 'not_started') sheet.status = 'in_progress';
        sheet.marksUpdatedAt = new Date();
        await sheet.save();
      }
    }
    r.status = 'approved';
    r.approvedAt = new Date();
    await logActivity(auth, {
      category: 'marks',
      action: `Approved marks read from a report card${skippedLocked.length ? ` (skipped locked: ${skippedLocked.join(', ')})` : ''}`,
      target: `${st?.name ?? r.studentId} · ${exam.name}`,
      studentId: r.studentId ?? undefined,
    });
  }
  await r.save();
  const names = await namesOf(auth.institutionId, [r.studentId]);
  return serializeImport(r.toObject(), names);
}

export async function listBoardResults(auth: AuthContext, studentId?: string) {
  const filter: Record<string, unknown> = { institutionId: auth.institutionId };
  if (studentId) filter.studentId = studentId;
  const docs = await BoardResultModel.find(filter).sort({ createdAt: -1 }).lean();
  const names = await namesOf(auth.institutionId, docs.map((d) => d.studentId));
  return docs.map((d) => ({
    id: String(d._id),
    studentId: d.studentId,
    studentName: names.get(d.studentId) ?? '',
    board: d.board,
    year: d.year,
    rollNo: d.rollNo,
    percentage: d.percentage,
    fileName: d.fileName,
    uploadedAt: iso(d.createdAt)!,
    source: d.source,
  }));
}

export async function addBoardResult(auth: AuthContext, body: { studentId: string; board: string; year: string; rollNo: string; percentage: number; fileName?: string; uploadId?: string }) {
  const st = await findStudentInSchool(auth, body.studentId);
  if (body.percentage < 0 || body.percentage > 100) throw new AppError(400, 'VALIDATION_ERROR', 'Percentage must be between 0 and 100.');
  const doc = await BoardResultModel.create({ ...body, fileId: body.uploadId, institutionId: auth.institutionId, studentId: st.studentId, source: 'manual' });
  await logActivity(auth, { category: 'marks', action: `Added ${body.board} ${body.year} board marksheet`, target: st.name, studentId: st.studentId });
  return { id: String(doc._id), studentId: st.studentId, studentName: st.name, board: doc.board, year: doc.year, rollNo: doc.rollNo, percentage: doc.percentage, fileName: doc.fileName, uploadedAt: iso(doc.createdAt)!, source: doc.source };
}

