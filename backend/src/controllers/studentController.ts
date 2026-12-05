import type { Request, Response } from 'express';
import { requireAuth } from '../middleware/authenticate';
import { loadAccessibleStudent, staffStudentFilter, isStaff } from '../middleware/authorize';
import { CounsellingSessionModel, InstitutionModel } from '../models';
import * as students from '../services/studentService';
import * as memory from '../services/memoryService';
import { serializeSession } from '../services/counsellingService';
import { Errors, sendSuccess } from '../utils/apiResponse';

const p = (req: Request, key: string) => String(req.params[key]);
const q = (req: Request) => ((req as Request & { validatedQuery?: Record<string, any> }).validatedQuery ?? {}) as Record<string, any>;

export async function listStudents(req: Request, res: Response) {
  const auth = requireAuth(req);
  const list = await students.listStudents(staffStudentFilter(auth), q(req));
  return sendSuccess(res, list, `${list.length} students`);
}

export async function createStudent(req: Request, res: Response) {
  const result = await students.createStudent(requireAuth(req), req.body);
  return sendSuccess(res, result, 'Student created successfully', 201);
}

export async function getStudent(req: Request, res: Response) {
  const student = await loadAccessibleStudent(requireAuth(req), p(req, 'studentId'));
  const auth = requireAuth(req);
  return sendSuccess(res, await students.getStudentView(student, { includeCallChanges: !isStaff(auth) }), 'Student retrieved successfully');
}

export async function updateStudent(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, p(req, 'studentId'));
  return sendSuccess(res, await students.updateStudent(auth, student, req.body), 'Student updated successfully');
}

export async function getInterests(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, p(req, 'studentId'));
  if (auth.role === 'instructor') {
    const inst = await InstitutionModel.findById(auth.institutionId).lean();
    if (inst?.settings?.instructorsCanViewInterests === false) throw Errors.forbidden();
  }
  return sendSuccess(res, await students.getInterests(student, { includeCallChanges: !isStaff(auth) }), 'Questionnaire retrieved');
}

export async function saveInterests(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, p(req, 'studentId'));
  if (auth.role !== 'student') throw Errors.forbidden('Only the student can fill in their questionnaire.');
  return sendSuccess(res, await students.saveInterests(student, req.body), 'Questionnaire saved');
}

export async function listStudentSessions(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, p(req, 'studentId'));
  const sessions = await CounsellingSessionModel.find({ studentId: student.studentId }).sort({ requestedAt: -1 }).lean();
  return sendSuccess(res, sessions.map(serializeSession), `${sessions.length} sessions`);
}

export async function getMemory(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, p(req, 'studentId'));
  const includeInactive = !isStaff(auth) && q(req).includeInactive === true;
  return sendSuccess(res, await memory.getMemoryForViewer(auth, student.studentId, { includeInactive }), 'Memory retrieved');
}

export async function correctMemory(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, p(req, 'studentId'));
  if (auth.role !== 'student') throw Errors.forbidden('Only the student can correct their memory.');
  const item = await memory.correctMemoryItem(student.studentId, p(req, 'itemId'), req.body);
  return sendSuccess(res, item, 'Memory updated');
}
