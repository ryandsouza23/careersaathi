import { Types } from 'mongoose';
import { RecordShareModel, UserModel, type CounsellingSessionDoc, type RecordShareDoc } from '../models';
import { AppError, Errors } from '../utils/apiResponse';
import type { AuthContext } from './authService';

/**
 * Teacher requests and student shares of a session's summary and/or transcript.
 *
 * Rules:
 * - Only instructors explicitly assigned to the session's class ("class teachers") can request or receive records.
 * - Nothing is visible to a teacher until the student approves a request or shares directly.
 * - The student can stop sharing at any time; a teacher can cancel their own pending request.
 * Notifications (SMS / email to the registered contacts) are intentionally not sent yet.
 */

export interface Scope {
  summary: boolean;
  transcript: boolean;
}

export function serializeShare(doc: RecordShareDoc | (Record<string, any> & { _id: unknown })) {
  const d = doc as Record<string, any>;
  return {
    id: String(d._id),
    sessionId: d.sessionId,
    studentId: d.studentId,
    studentName: d.studentName ?? undefined,
    studentClass: d.studentClass ?? undefined,
    teacherId: String(d.teacherUserId),
    teacherName: d.teacherName ?? undefined,
    summary: !!d.summary,
    transcript: !!d.transcript,
    origin: d.origin,
    reason: d.reason ?? undefined,
    status: d.status,
    createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : undefined,
    respondedAt: d.respondedAt ? new Date(d.respondedAt).toISOString() : undefined,
  };
}

/** True when the caller is an instructor explicitly assigned to this class. */
export function isClassTeacher(auth: AuthContext, studentClass: string | null | undefined) {
  return auth.role === 'instructor' && !!studentClass && auth.assignedClasses.includes(studentClass);
}

/** Active instructors assigned to the class, for the student's "send to a teacher" picker. */
export async function classTeachers(institutionId: string | Types.ObjectId, studentClass: string | null | undefined) {
  if (!studentClass) return [];
  const users = await UserModel.find({
    institutionId,
    role: 'instructor',
    status: 'active',
    assignedClasses: studentClass,
  })
    .sort({ name: 1 })
    .lean();
  return users.map((u) => ({ id: String(u._id), name: u.name }));
}

function requireScope(scope: Scope) {
  if (!scope.summary && !scope.transcript) {
    throw Errors.validation([{ path: 'summary', message: 'Choose the summary, the transcript or both.' }]);
  }
}

function requireCompleted(session: CounsellingSessionDoc) {
  if (session.status !== 'completed') {
    throw new AppError(409, 'SESSION_NOT_COMPLETED', 'Records can only be shared after the session has finished.');
  }
}

/** What a teacher may currently read for a session, from approved records. */
export async function teacherAccess(auth: AuthContext, sessionId: string): Promise<Scope> {
  if (auth.role !== 'instructor') return { summary: false, transcript: false };
  const approved = await RecordShareModel.find({ sessionId, teacherUserId: auth.userId, status: 'approved' }).lean();
  return {
    summary: approved.some((r) => r.summary),
    transcript: approved.some((r) => r.transcript),
  };
}

/** Student: every request and share for the session. Teacher: only their own. Admin: none. */
export async function listForSession(auth: AuthContext, session: CounsellingSessionDoc) {
  if (auth.role === 'student') {
    const docs = await RecordShareModel.find({ sessionId: session.sessionId }).sort({ createdAt: -1 }).lean();
    return docs.map(serializeShare);
  }
  if (auth.role === 'instructor') {
    const docs = await RecordShareModel.find({ sessionId: session.sessionId, teacherUserId: auth.userId })
      .sort({ createdAt: -1 })
      .lean();
    return docs.map(serializeShare);
  }
  return [];
}

export async function requestRecords(
  auth: AuthContext,
  session: CounsellingSessionDoc,
  input: Scope & { reason?: string },
) {
  if (!isClassTeacher(auth, session.studentClass)) {
    throw Errors.forbidden("Only the student's class teachers can request their records.");
  }
  requireScope(input);
  requireCompleted(session);

  const pending = await RecordShareModel.exists({ sessionId: session.sessionId, teacherUserId: auth.userId, status: 'pending' });
  if (pending) throw Errors.conflict('REQUEST_PENDING', 'You already have a request waiting for the student.');

  const access = await teacherAccess(auth, session.sessionId);
  if ((!input.summary || access.summary) && (!input.transcript || access.transcript)) {
    throw Errors.conflict('ALREADY_SHARED', 'The student has already shared this with you.');
  }

  const doc = await RecordShareModel.create({
    institutionId: session.institutionId,
    sessionId: session.sessionId,
    studentId: session.studentId,
    studentName: session.studentName,
    studentClass: session.studentClass,
    teacherUserId: auth.userId,
    teacherName: auth.name,
    summary: input.summary,
    transcript: input.transcript,
    reason: input.reason || undefined,
    origin: 'teacher_request',
    status: 'pending',
  });
  return serializeShare(doc);
}

export async function shareWithTeacher(
  auth: AuthContext,
  session: CounsellingSessionDoc,
  input: Scope & { teacherId: string },
) {
  if (auth.role !== 'student' || auth.studentId !== session.studentId) throw Errors.forbidden('Only the student can share this.');
  requireScope(input);
  requireCompleted(session);

  const teachers = await classTeachers(session.institutionId, session.studentClass);
  const teacher = teachers.find((t) => t.id === input.teacherId);
  if (!teacher) throw Errors.validation([{ path: 'teacherId', message: 'Choose one of your class teachers.' }]);

  const doc = await RecordShareModel.create({
    institutionId: session.institutionId,
    sessionId: session.sessionId,
    studentId: session.studentId,
    studentName: session.studentName,
    studentClass: session.studentClass,
    teacherUserId: new Types.ObjectId(teacher.id),
    teacherName: teacher.name,
    summary: input.summary,
    transcript: input.transcript,
    origin: 'student_share',
    status: 'approved',
    respondedAt: new Date(),
  });
  return serializeShare(doc);
}

async function loadShare(shareId: string) {
  if (!Types.ObjectId.isValid(shareId)) throw new AppError(404, 'SHARE_NOT_FOUND', 'Request not found.');
  const doc = await RecordShareModel.findById(shareId);
  if (!doc) throw new AppError(404, 'SHARE_NOT_FOUND', 'Request not found.');
  return doc;
}

/** Student approves or declines a pending teacher request for one of their own sessions. */
export async function respond(auth: AuthContext, shareId: string, approve: boolean) {
  const doc = await loadShare(shareId);
  if (auth.role !== 'student' || doc.studentId !== auth.studentId) throw Errors.forbidden();
  if (doc.status !== 'pending') throw Errors.conflict('REQUEST_NOT_PENDING', 'This request has already been answered.');
  doc.status = approve ? 'approved' : 'declined';
  doc.respondedAt = new Date();
  await doc.save();
  return serializeShare(doc);
}

/**
 * Student: stop sharing (approved → revoked) or decline a pending request.
 * Teacher: cancel their own pending request.
 */
export async function withdraw(auth: AuthContext, shareId: string) {
  const doc = await loadShare(shareId);
  if (auth.role === 'student' && doc.studentId === auth.studentId) {
    if (doc.status === 'approved') doc.status = 'revoked';
    else if (doc.status === 'pending') doc.status = 'declined';
    else throw Errors.conflict('SHARE_NOT_ACTIVE', 'This is no longer shared.');
  } else if (auth.role === 'instructor' && String(doc.teacherUserId) === auth.userId) {
    if (doc.status !== 'pending') throw Errors.conflict('REQUEST_NOT_PENDING', 'Only a waiting request can be cancelled.');
    doc.status = 'cancelled';
  } else {
    throw Errors.forbidden();
  }
  doc.respondedAt = new Date();
  await doc.save();
  return serializeShare(doc);
}

/** Student dashboard: teacher requests waiting for an answer. */
export async function pendingForStudent(studentId: string) {
  const docs = await RecordShareModel.find({ studentId, status: 'pending' }).sort({ createdAt: -1 }).lean();
  return docs.map(serializeShare);
}

/** Teacher portal: everything the teacher has requested or been sent, newest first. */
export async function listForTeacher(auth: AuthContext) {
  if (auth.role !== 'instructor') return [];
  const docs = await RecordShareModel.find({ teacherUserId: auth.userId }).sort({ createdAt: -1 }).limit(200).lean();
  return docs.map(serializeShare);
}
