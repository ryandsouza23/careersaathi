/** Students, bulk actions, import, student sub-resources, documents and parental consent. */
import { env } from '../../config/environment';
import { isAdmin, staffStudentFilter } from '../../middleware/authorize';
import {
  ActivityEntryModel,
  AssessmentAssignmentModel,
  AssessmentModel,
  ConsentRecordModel,
  CounsellingNoteModel,
  StudentDocumentModel,
  StudentInterestModel,
  StudentModel,
  UserModel,
} from '../../models';
import { AppError, Errors } from '../../utils/apiResponse';
import { randomToken, sha256 } from '../../utils/crypto';
import { maskMobile, normaliseMobile } from '../../utils/ids';
import { assertChannel, seatsLeft } from '../planService';
import { logActivity, serializeActivity } from '../activityService';
import type { AuthContext } from '../authService';
import { sendMessage, type MessageChannel } from '../messagingService';
import { deleteFile, downloadLink, storedFileFor } from '../storageService';
import { createStudent as createStudentAccount, serializeStudent, staffInterestList } from '../studentService';
import { unusablePasswordHash } from '../staffAuthService';
import { careerMatches, classIdOfStudent, clusterFor, findStudentInSchool, iso, loadSchool, notFound } from './common';
import { matchFileName } from './marksService';

const pad = (code: string) => code.trim().padStart(4, '0');
const MOBILE_RX = /^(\+?91)?[6-9]\d{9}$/;
const validMobile = (v: string) => MOBILE_RX.test(v.replace(/[\s\-()]/g, ''));
const validDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;

/** Fields a school system may also own: edits here are remembered so a sync never silently overwrites them. */
export const TRACKED_FIELDS = ['name', 'class', 'section', 'dob', 'gender', 'guardianName', 'guardianMobile', 'guardianEmail', 'stream'] as const;

function markEdited(student: InstanceType<typeof StudentModel>, fields: string[], by: string) {
  const edits = { ...((student.raahiEdits as Record<string, unknown>) ?? {}) };
  for (const f of fields) edits[f] = { at: new Date().toISOString(), by };
  student.raahiEdits = edits;
  student.markModified('raahiEdits');
}

// ---------------------------------------------------------------- Create / update

export interface AdminStudentInput {
  name: string;
  studentCode: string;
  class: string;
  section: string;
  stream?: string;
  dob?: string;
  gender?: string;
  preferredLanguage?: string;
  guardianName?: string;
  guardianMobile?: string;
  guardianEmail?: string;
  registeredMobile?: string;
}

export async function createStudent(auth: AuthContext, input: AdminStudentInput) {
  const code = pad(input.studentCode);
  if (await StudentModel.exists({ institutionId: auth.institutionId, $or: [{ studentCode: code }, { admissionNo: code }] })) {
    throw new AppError(409, 'DUPLICATE_STUDENT', `Admission number ${code} is already used by another student.`);
  }
  const mobile = input.registeredMobile || input.guardianMobile;
  const { student, temporaryPassword } = await createStudentAccount(auth, {
    name: input.name.trim(),
    class: input.class,
    section: input.section.toUpperCase(),
    studentCode: code,
    registeredMobile: mobile ?? '',
    preferredLanguage: input.preferredLanguage || 'English',
  });
  const doc = await StudentModel.findOne({ studentId: student.studentId });
  if (!doc) throw Errors.studentNotFound();
  Object.assign(doc, {
    admissionNo: code,
    dob: input.dob || undefined,
    gender: input.gender || undefined,
    stream: Number(input.class) >= 11 ? input.stream || undefined : undefined,
    guardianName: input.guardianName?.trim() || undefined,
    guardianMobile: input.guardianMobile ? normaliseMobile(input.guardianMobile) : undefined,
    guardianEmail: input.guardianEmail?.trim().toLowerCase() || undefined,
    registeredMobile: mobile ? normaliseMobile(mobile) : undefined,
    dataSource: 'manual',
  });
  await doc.save();
  await ConsentRecordModel.updateOne({ institutionId: auth.institutionId, studentId: doc.studentId }, { $setOnInsert: { status: 'not_sent' } }, { upsert: true });
  await logActivity(auth, { category: 'students', action: 'Added a student manually', target: doc.name, studentId: doc.studentId });
  return { student: serializeStudent(doc), temporaryPassword };
}

const EDITABLE = ['name', 'class', 'section', 'stream', 'dob', 'gender', 'preferredLanguage', 'guardianName', 'guardianMobile', 'guardianEmail', 'registeredMobile'] as const;

export async function updateStudent(auth: AuthContext, studentId: string, patch: Record<string, unknown>) {
  const s = await findStudentInSchool(auth, studentId);
  const changed: string[] = [];
  const before: Record<string, unknown> = {};
  for (const k of EDITABLE) {
    let v = patch[k];
    if (v === undefined) continue;
    if ((k === 'guardianMobile' || k === 'registeredMobile') && typeof v === 'string') {
      if (v.includes('•')) continue; // masked value sent back unchanged
      if (v && !validMobile(v)) throw new AppError(400, 'VALIDATION_ERROR', 'Enter a 10-digit Indian mobile number.');
      v = v ? normaliseMobile(v) : undefined;
    }
    if (k === 'section' && typeof v === 'string') v = v.toUpperCase();
    if (k === 'dob' && v && !validDate(String(v))) throw new AppError(400, 'VALIDATION_ERROR', 'Date of birth should be a real date (YYYY-MM-DD).');
    if ((s as any)[k] === v) continue;
    before[k] = k.endsWith('Mobile') ? '[masked]' : (s as any)[k];
    (s as any)[k] = v === '' ? undefined : v;
    changed.push(k);
  }
  if (Number(s.class) < 11) s.stream = undefined;
  markEdited(s, changed.filter((k) => (TRACKED_FIELDS as readonly string[]).includes(k)), auth.name);
  await s.save();
  if (changed.includes('name')) await UserModel.updateOne({ studentId: s.studentId }, { name: s.name });
  if (changed.length) {
    await logActivity(auth, { category: 'students', action: `Edited student details (${changed.join(', ')})`, target: s.name, studentId: s.studentId, before });
  }
  return serializeStudent(s);
}

// ---------------------------------------------------------------- Bulk actions

/** Moves a student up one grade, or to alumni after Grade 12. */
export function promoteOne(s: InstanceType<typeof StudentModel>) {
  if (s.class === '12') {
    s.status = 'alumni';
    return 'alumni' as const;
  }
  s.class = String(Number(s.class) + 1);
  if (Number(s.class) < 11) s.stream = undefined;
  return 'promoted' as const;
}

export async function bulk(auth: AuthContext, body: { action: string; studentIds: string[]; channel?: MessageChannel }) {
  if (body.action === 'send_consent') {
    const r = await sendConsent(auth, body.studentIds, body.channel ?? 'sms');
    return { done: r.sent, skipped: r.skipped };
  }
  const list = await StudentModel.find({ institutionId: auth.institutionId, studentId: { $in: body.studentIds } });
  let done = 0;
  let skipped = body.studentIds.length - list.length;
  if (body.action === 'assign_assessment') {
    const assessments = await AssessmentModel.find({ institutionId: auth.institutionId }).sort({ createdAt: 1 }).lean();
    for (const s of list) {
      const a = assessments.find((x) => x.audience?.grades?.includes(s.class));
      if (!a || s.status !== 'active' || s.assessmentStatus !== 'not_assigned') {
        skipped++;
        continue;
      }
      await AssessmentAssignmentModel.updateOne(
        { institutionId: auth.institutionId, assessmentId: a.key, studentId: s.studentId },
        { $setOnInsert: { status: 'assigned', dueDate: a.dueDate, assignedAt: new Date() } },
        { upsert: true },
      );
      s.assessmentStatus = 'assigned';
      await s.save();
      done++;
    }
  } else if (body.action === 'archive') {
    for (const s of list) {
      if (s.status === 'archived') {
        skipped++;
        continue;
      }
      s.status = 'archived';
      await s.save();
      await UserModel.updateOne({ studentId: s.studentId }, { status: 'disabled', $inc: { tokenVersion: 1 } });
      done++;
    }
  } else if (body.action === 'promote') {
    for (const s of list) {
      if (s.status !== 'active') {
        skipped++;
        continue;
      }
      promoteOne(s);
      markEdited(s, ['class'], auth.name);
      await s.save();
      done++;
    }
  } else {
    throw new AppError(400, 'VALIDATION_ERROR', 'Unknown action.');
  }
  const label = { archive: 'Archived', assign_assessment: 'Assigned an assessment to', promote: 'Promoted' }[body.action] ?? body.action;
  await logActivity(auth, { category: 'students', action: `${label} ${done} students` });
  return { done, skipped };
}

// ---------------------------------------------------------------- Import (re-validated on the server)

export async function importStudents(auth: AuthContext, body: { rows: Record<string, string>[]; fileName?: string; skipped?: number; failed?: number }) {
  const school = await loadSchool(auth.institutionId);
  const grades = school.grades?.length ? school.grades : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
  let added = 0;
  let updated = 0;
  let skipped = body.skipped ?? 0;
  let failed = body.failed ?? 0;
  const errors: { row: number; message: string }[] = [];
  let seats = await seatsLeft(auth.institutionId);
  for (const [i, r] of body.rows.entries()) {
    const fail = (message: string) => {
      failed++;
      errors.push({ row: i + 1, message });
    };
    const adm = String(r.admissionNo ?? '').trim();
    if (!/^\d{1,6}$/.test(adm)) { fail('Admission number should be digits only.'); continue; }
    const name = String(r.name ?? '').trim();
    if (name.length < 2) { fail('Name is missing.'); continue; }
    const cls = String(r.class ?? '').trim();
    if (!grades.includes(cls)) { fail(`Grade "${cls}" is not one of the school's grades.`); continue; }
    const section = String(r.section ?? '').trim().toUpperCase();
    if (!/^[A-Z]{1,2}$/.test(section)) { fail('Section should be a letter, for example A.'); continue; }
    if (r.dob && !validDate(r.dob)) { fail(`Date of birth "${r.dob}" is not a real date.`); continue; }
    const gender = r.gender ? r.gender.toLowerCase() : undefined;
    if (gender && !['female', 'male', 'other'].includes(gender)) { fail('Gender should be female, male or other.'); continue; }
    if (r.guardianMobile && !validMobile(r.guardianMobile)) { fail('Guardian mobile should be a 10-digit Indian number.'); continue; }
    if (r.guardianEmail && !/^\S+@\S+\.\S+$/.test(r.guardianEmail)) { fail('Guardian email is not valid.'); continue; }

    const code = pad(adm);
    const fields: Record<string, string | undefined> = {
      name,
      class: cls,
      section,
      dob: r.dob || undefined,
      gender,
      guardianName: r.guardianName?.trim() || undefined,
      guardianMobile: r.guardianMobile ? normaliseMobile(r.guardianMobile) : undefined,
      guardianEmail: r.guardianEmail?.trim().toLowerCase() || undefined,
      stream: Number(cls) >= 11 && ['Science', 'Commerce', 'Humanities'].includes(r.stream ?? '') ? r.stream : undefined,
    };
    const existing = await StudentModel.findOne({ institutionId: auth.institutionId, $or: [{ admissionNo: code }, { studentCode: code }] });
    if (existing) {
      const changed = Object.entries(fields).filter(([k, v]) => v !== undefined && (existing as any)[k] !== v).map(([k]) => k);
      if (!changed.length) { skipped++; continue; }
      changed.forEach((k) => ((existing as any)[k] = fields[k]));
      if (existing.dataSource !== 'synced') existing.dataSource = 'imported';
      markEdited(existing, changed, `${auth.name} (import)`);
      await existing.save();
      updated++;
    } else {
      if (seats <= 0) {
        fail('Your plan has no student seats left. Ask Raahi to add seats.');
        continue;
      }
      seats--;
      const studentId = `${school.institutionCode}${code}`;
      await StudentModel.create({
        institutionId: auth.institutionId,
        institutionCode: school.institutionCode,
        studentCode: code,
        admissionNo: code,
        studentId,
        ...fields,
        registeredMobile: fields.guardianMobile,
        preferredLanguage: 'English',
        profileStatus: 'not_started',
        dataSource: 'imported',
        createdBy: auth.userId,
      });
      // A login exists, but with no usable password until staff hand out one (password reset).
      await UserModel.updateOne(
        { loginId: studentId.toLowerCase() },
        { $setOnInsert: { institutionId: auth.institutionId, studentId, name, loginId: studentId.toLowerCase(), passwordHash: await unusablePasswordHash(), role: 'student' } },
        { upsert: true },
      );
      await ConsentRecordModel.updateOne({ institutionId: auth.institutionId, studentId }, { $setOnInsert: { status: 'not_sent' } }, { upsert: true });
      added++;
    }
  }
  await logActivity(auth, { category: 'students', action: `Imported students from ${body.fileName ?? 'a file'} (${added} added, ${updated} updated, ${skipped} skipped${failed ? `, ${failed} failed` : ''})`, target: 'Student upload' });
  return { added, updated, skipped, failed, errors: errors.slice(0, 50) };
}

// ---------------------------------------------------------------- Student sub-resources

function serializeDocument(d: Record<string, any>, names: Map<string, string>) {
  return {
    id: String(d._id),
    studentId: d.studentId ?? undefined,
    studentName: d.studentId ? names.get(d.studentId) : undefined,
    fileName: d.fileName,
    type: d.type,
    year: d.year,
    sizeKb: d.sizeKb ?? 0,
    mime: d.mime,
    uploadedAt: iso(d.createdAt)!,
    uploadedBy: d.uploadedByName ?? '',
    source: d.source ?? 'manual',
    matched: !!d.studentId,
    hasFile: !!d.fileId,
  };
}

async function nameMap(institutionId: string, ids: (string | null | undefined)[]) {
  const list = await StudentModel.find({ institutionId, studentId: { $in: ids.filter(Boolean) } }).select('studentId name').lean();
  return new Map(list.map((s) => [s.studentId, s.name]));
}

export async function studentDocuments(auth: AuthContext, studentId: string) {
  const s = await findStudentInSchool(auth, studentId);
  const docs = await StudentDocumentModel.find({ institutionId: auth.institutionId, studentId }).sort({ createdAt: -1 }).lean();
  return docs.map((d) => serializeDocument(d, new Map([[s.studentId, s.name]])));
}

export async function studentNotes(auth: AuthContext, studentId: string) {
  await findStudentInSchool(auth, studentId);
  const notes = await CounsellingNoteModel.find({ institutionId: auth.institutionId, studentId }).sort({ createdAt: -1 }).lean();
  return notes.map(serializeNote);
}

function serializeNote(n: Record<string, any>) {
  return {
    id: String(n._id),
    studentId: n.studentId,
    authorName: n.authorName,
    authorRole: n.authorRole,
    text: n.text,
    createdAt: iso(n.createdAt)!,
    followUp: n.followUp?.due ? { due: n.followUp.due, done: !!n.followUp.done } : undefined,
  };
}

export async function addNote(auth: AuthContext, studentId: string, body: { text: string; followUpDue?: string }) {
  const s = await findStudentInSchool(auth, studentId);
  if (!body.text?.trim()) throw new AppError(400, 'VALIDATION_ERROR', 'Write a note before saving.');
  const n = await CounsellingNoteModel.create({
    institutionId: auth.institutionId,
    studentId,
    authorId: auth.userId,
    authorName: auth.name,
    authorRole: auth.role,
    text: body.text.trim(),
    followUp: body.followUpDue ? { due: body.followUpDue, done: false } : undefined,
  });
  // The note text is private to counselling staff: the log records only that a note was added.
  await logActivity(auth, { category: 'students', action: 'Added a counselling note', target: s.name, studentId });
  return serializeNote(n.toObject());
}

export async function updateNote(auth: AuthContext, id: string, body: { done?: boolean; text?: string }) {
  const n = await CounsellingNoteModel.findOne({ _id: id, institutionId: auth.institutionId }).catch(() => null);
  if (!n) throw notFound('Note');
  if (body.done != null && n.followUp?.due) n.followUp.done = !!body.done;
  if (body.text?.trim() && n.authorId === auth.userId) n.text = body.text.trim();
  await n.save();
  return serializeNote(n.toObject());
}

export async function followUps(auth: AuthContext) {
  const notes = await CounsellingNoteModel.find({ institutionId: auth.institutionId, 'followUp.due': { $exists: true, $ne: null } }).sort({ 'followUp.due': 1 }).lean();
  const names = await nameMap(auth.institutionId, notes.map((n) => n.studentId));
  return notes.map((n) => ({ ...serializeNote(n), studentName: names.get(n.studentId) }));
}

export async function matches(auth: AuthContext, studentId: string) {
  await findStudentInSchool(auth, studentId);
  const doc = await StudentInterestModel.findOne({ studentId }).lean();
  return careerMatches(staffInterestList(doc as never));
}

export async function studentActivity(auth: AuthContext, studentId: string) {
  const s = await findStudentInSchool(auth, studentId);
  const rows = await ActivityEntryModel.find({ institutionId: auth.institutionId, $or: [{ studentId }, { target: s.name }] }).sort({ at: -1 }).limit(20).lean();
  return rows.map(serializeActivity);
}

export async function studentAssessments(auth: AuthContext, studentId: string) {
  const s = await findStudentInSchool(auth, studentId);
  const [assessments, assignments, interestDoc] = await Promise.all([
    AssessmentModel.find({ institutionId: auth.institutionId }).sort({ createdAt: 1 }).lean(),
    AssessmentAssignmentModel.find({ institutionId: auth.institutionId, studentId }).lean(),
    StudentInterestModel.findOne({ studentId }).lean(),
  ]);
  const interests = staffInterestList(interestDoc as never);
  return assessments
    .filter((a) => a.audience?.grades?.includes(s.class) || assignments.some((x) => x.assessmentId === a.key))
    .map((a) => {
      const asg = assignments.find((x) => x.assessmentId === a.key);
      const status = asg?.status ?? 'not_assigned';
      return {
        assessmentId: a.key,
        name: a.name,
        status,
        dueDate: asg?.dueDate ?? a.dueDate ?? '',
        topInterests: status === 'completed' ? interests.slice(0, 3) : undefined,
        cluster: status === 'completed' ? clusterFor(interests) : undefined,
      };
    });
}

// ---------------------------------------------------------------- Documents

export async function listDocuments(auth: AuthContext) {
  const filter: Record<string, unknown> = { institutionId: auth.institutionId };
  if (!isAdmin(auth)) {
    const visible = (await StudentModel.find(staffStudentFilter(auth)).select('studentId').lean()).map((s) => s.studentId);
    filter.studentId = { $in: visible };
  }
  const docs = await StudentDocumentModel.find(filter).sort({ createdAt: -1 }).limit(2000).lean();
  const names = await nameMap(auth.institutionId, docs.map((d) => d.studentId));
  return docs.map((d) => serializeDocument(d, names));
}

const DOC_MIME = ['application/pdf', 'image/jpeg', 'image/png'];

/** POST /api/admin/documents/upload { files: [{ name, sizeKb, mime, uploadId? }], type, year } */
export async function uploadDocuments(auth: AuthContext, body: { files: { name: string; sizeKb: number; mime: string; uploadId?: string }[]; type?: string; year?: string }) {
  const school = await loadSchool(auth.institutionId);
  const created = [];
  for (const f of body.files) {
    if (!DOC_MIME.includes(f.mime)) throw new AppError(400, 'FILE_TYPE_NOT_ALLOWED', `${f.name}: only PDF, JPG or PNG files can be uploaded.`);
    if (f.sizeKb > env.UPLOAD_MAX_MB * 1024) throw new AppError(400, 'FILE_TOO_LARGE', `${f.name} is larger than ${env.UPLOAD_MAX_MB} MB.`);
    const stored = await storedFileFor(auth, f.uploadId, 'document');
    const st = await matchFileName(auth.institutionId, f.name);
    const doc = await StudentDocumentModel.create({
      institutionId: auth.institutionId,
      studentId: st?.studentId,
      fileName: f.name,
      type: body.type ?? 'other',
      year: body.year ?? school.academicYear ?? '2026-27',
      sizeKb: stored ? Math.ceil((stored.sizeBytes ?? 0) / 1024) : f.sizeKb,
      mime: f.mime,
      fileId: stored?.id,
      source: 'imported',
      uploadedByName: auth.name,
      uploadedById: auth.userId,
    });
    created.push(doc.toObject());
  }
  const matched = created.filter((d) => d.studentId).length;
  await logActivity(auth, { category: 'documents', action: `Uploaded ${created.length} files; ${matched} matched, ${created.length - matched} need matching` });
  const names = await nameMap(auth.institutionId, created.map((d) => d.studentId));
  return { matched, unmatched: created.length - matched, documents: created.map((d) => serializeDocument(d, names)) };
}

export async function updateDocument(auth: AuthContext, id: string, patch: { studentId?: string; type?: string; year?: string }) {
  const d = await StudentDocumentModel.findOne({ _id: id, institutionId: auth.institutionId }).catch(() => null);
  if (!d) throw notFound('Document');
  let name: string | undefined;
  if (patch.studentId) {
    const st = await findStudentInSchool(auth, patch.studentId);
    d.studentId = st.studentId;
    name = st.name;
    await logActivity(auth, { category: 'documents', action: `Matched ${d.fileName}`, target: st.name, studentId: st.studentId });
  }
  if (patch.type) d.type = patch.type as never;
  if (patch.year) d.year = patch.year;
  await d.save();
  const names = name ? new Map([[d.studentId!, name]]) : await nameMap(auth.institutionId, [d.studentId]);
  return serializeDocument(d.toObject(), names);
}

export async function deleteDocument(auth: AuthContext, id: string) {
  const d = await StudentDocumentModel.findOne({ _id: id, institutionId: auth.institutionId }).catch(() => null);
  if (!d) throw notFound('Document');
  const names = await nameMap(auth.institutionId, [d.studentId]);
  await deleteFile(d.fileId);
  await d.deleteOne();
  await logActivity(auth, { category: 'documents', action: `Deleted ${d.fileName}`, target: d.studentId ? names.get(d.studentId) : undefined, studentId: d.studentId ?? undefined });
  return null;
}

/** GET /api/admin/documents/:id/download → a short-lived signed link. */
export async function documentDownload(auth: AuthContext, id: string) {
  const d = await StudentDocumentModel.findOne({ _id: id, institutionId: auth.institutionId }).lean().catch(() => null);
  if (!d) throw notFound('Document');
  if (!isAdmin(auth)) {
    if (!d.studentId) throw Errors.forbidden();
    await findStudentInSchool(auth, d.studentId);
  }
  return downloadLink(auth.institutionId, d.fileId);
}

// ---------------------------------------------------------------- Consent (DPDP Act 2023)

export async function listConsent(auth: AuthContext) {
  const students = await StudentModel.find({ institutionId: auth.institutionId, status: 'active' }).sort({ class: 1, section: 1, name: 1 }).lean();
  const records = new Map((await ConsentRecordModel.find({ institutionId: auth.institutionId }).lean()).map((r) => [r.studentId, r]));
  return students.map((s) => {
    const r = records.get(s.studentId);
    return {
      studentId: s.studentId,
      studentName: s.name,
      classId: classIdOfStudent(s),
      guardianName: s.guardianName ?? '—',
      guardianMobile: s.guardianMobile ? maskMobile(s.guardianMobile) ?? '—' : '—',
      status: s.consentStatus ?? 'not_sent',
      channel: r?.channel ?? undefined,
      sentAt: iso(r?.sentAt),
      respondedAt: iso(r?.respondedAt),
      reminders: r?.reminders ?? 0,
    };
  });
}

function consentLink(token: string) {
  const base = env.FRONTEND_URL.split(',')[0]!.trim().replace(/\/$/, '');
  return `${base}/consent/${encodeURIComponent(token)}`;
}

/** Sends (or re-sends) consent requests. Students whose guardian already consented are skipped. */
export async function sendConsent(auth: AuthContext, studentIds: string[], channel: MessageChannel) {
  await assertChannel(auth.institutionId, channel);
  const school = await loadSchool(auth.institutionId);
  const students = await StudentModel.find({ institutionId: auth.institutionId, studentId: { $in: studentIds }, status: 'active' });
  let sent = 0;
  let skipped = studentIds.length - students.length;
  for (const s of students) {
    if (s.consentStatus === 'accepted') {
      skipped++;
      continue;
    }
    const to = channel === 'email' ? s.guardianEmail : s.guardianMobile;
    if (!to) {
      skipped++;
      continue;
    }
    const token = randomToken(24);
    const prev = await ConsentRecordModel.findOne({ institutionId: auth.institutionId, studentId: s.studentId });
    const reminder = prev?.status === 'sent';
    await ConsentRecordModel.updateOne(
      { institutionId: auth.institutionId, studentId: s.studentId },
      {
        $set: { status: 'sent', channel, sentAt: new Date(), tokenHash: sha256(token), tokenExpiresAt: new Date(Date.now() + 30 * 86_400_000), textVersion: school.consentTextVersion },
        $inc: { reminders: reminder ? 1 : 0 },
        $push: { history: { status: 'sent', at: new Date(), channel, byName: auth.name, textVersion: school.consentTextVersion } },
      },
      { upsert: true },
    );
    s.consentStatus = 'sent';
    await s.save();
    await sendMessage({
      institutionId: auth.institutionId,
      channel,
      to,
      template: 'consent_request',
      text: `Dear ${s.guardianName ?? 'parent'}, ${school.name} uses Raahi for career guidance. Please review and give consent for ${s.name}: ${consentLink(token)}`,
    });
    sent++;
  }
  await logActivity(auth, { category: 'consent', action: `Sent consent requests by ${channel === 'whatsapp' ? 'WhatsApp' : channel.toUpperCase()} to ${sent} guardians` });
  return { sent, skipped };
}

/**
 * Guardian's answer from the consent link (no sign-in: the link is the proof). Records who answered,
 * when, how, and which version of the consent text they saw.
 */
export async function recordConsentResponse(token: string, body: { decision: 'accepted' | 'declined'; guardianName?: string }) {
  const r = await ConsentRecordModel.findOne({ tokenHash: sha256(token) });
  if (!r || (r.tokenExpiresAt && r.tokenExpiresAt < new Date())) {
    throw new AppError(404, 'CONSENT_LINK_EXPIRED', 'This consent link has expired. Please ask the school to send a new one.');
  }
  const now = new Date();
  r.status = body.decision;
  r.respondedAt = now;
  r.respondedBy = body.guardianName?.trim() || 'Guardian';
  r.method = `link (${r.channel ?? 'unknown'})`;
  r.history.push({ status: body.decision, at: now, channel: r.channel, byName: r.respondedBy, method: r.method, textVersion: r.textVersion });
  r.tokenHash = undefined;
  await r.save();
  await StudentModel.updateOne({ institutionId: r.institutionId, studentId: r.studentId }, { consentStatus: body.decision });
  await logActivity({ system: 'Guardian (consent link)', institutionId: r.institutionId }, { category: 'consent', action: `Guardian ${body.decision === 'accepted' ? 'gave' : 'declined'} consent`, studentId: r.studentId });
  return { status: body.decision };
}

