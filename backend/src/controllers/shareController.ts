import type { Request, Response } from 'express';
import { requireAuth } from '../middleware/authenticate';
import { loadAccessibleStudent } from '../middleware/authorize';
import * as shares from '../services/recordShareService';
import { Errors, sendSuccess } from '../utils/apiResponse';

/** GET /api/students/:studentId/teachers: the student's class teachers (for "Send to a teacher"). */
export async function classTeachersForStudent(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, String(req.params.studentId));
  const list = await shares.classTeachers(student.institutionId, student.class);
  return sendSuccess(res, list, `${list.length} class teachers`);
}

/** GET /api/students/:studentId/access-requests: teacher requests waiting for the student. */
export async function pendingRequests(req: Request, res: Response) {
  const auth = requireAuth(req);
  if (auth.role !== 'student') throw Errors.forbidden('Only the student can see their requests.');
  const student = await loadAccessibleStudent(auth, String(req.params.studentId));
  return sendSuccess(res, await shares.pendingForStudent(student.studentId), 'Pending requests');
}

/** GET /api/institution/record-shares: what this teacher has requested or been sent. */
export async function teacherShares(req: Request, res: Response) {
  return sendSuccess(res, await shares.listForTeacher(requireAuth(req)), 'Requests and shares');
}
