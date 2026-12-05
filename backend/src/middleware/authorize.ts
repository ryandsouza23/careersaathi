import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../models';
import { CounsellingSessionModel, StudentModel, type CounsellingSessionDoc, type StudentDoc } from '../models';
import type { AuthContext } from '../services/authService';
import { Errors } from '../utils/apiResponse';

export const STAFF_ROLES: UserRole[] = ['institution_admin', 'instructor'];

export function isStaff(auth: AuthContext) {
  return auth.role === 'institution_admin' || auth.role === 'instructor';
}

/** Route guard: only the listed roles may continue. */
export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(Errors.unauthorized());
    if (!roles.includes(req.auth.role)) return next(Errors.forbidden());
    next();
  };
}

function instructorMaySee(auth: AuthContext, studentClass: string | undefined | null) {
  if (auth.role !== 'instructor' || auth.assignedClasses.length === 0) return true;
  return !!studentClass && auth.assignedClasses.includes(studentClass);
}

/**
 * Loads a student the caller may access.
 * - Students: only themselves (any other ID → 403, without revealing whether it exists).
 * - Staff: students of their own institution (other institutions → 404); instructors are
 *   further limited to their assigned classes.
 */
export async function loadAccessibleStudent(auth: AuthContext, studentId: string): Promise<StudentDoc> {
  if (auth.role === 'student' && auth.studentId !== studentId) throw Errors.forbidden();
  const student = await StudentModel.findOne({ studentId });
  if (!student) throw Errors.studentNotFound();
  if (isStaff(auth)) {
    if (String(student.institutionId) !== auth.institutionId) throw Errors.studentNotFound();
    if (!instructorMaySee(auth, student.class)) throw Errors.forbidden();
  }
  return student;
}

/** Loads a counselling session the caller may access (same rules as students). */
export async function loadAccessibleSession(auth: AuthContext, sessionId: string): Promise<CounsellingSessionDoc> {
  const session = await CounsellingSessionModel.findOne({ sessionId });
  if (!session) throw Errors.sessionNotFound();
  if (auth.role === 'student') {
    if (session.studentId !== auth.studentId) throw Errors.forbidden();
  } else if (isStaff(auth)) {
    if (String(session.institutionId) !== auth.institutionId) throw Errors.sessionNotFound();
    if (!instructorMaySee(auth, session.studentClass)) throw Errors.forbidden();
  } else {
    throw Errors.forbidden();
  }
  return session;
}

/** Mongo filter limiting a student query to what the staff member may see. */
export function staffStudentFilter(auth: AuthContext): Record<string, unknown> {
  const filter: Record<string, unknown> = { institutionId: auth.institutionId };
  if (auth.role === 'instructor' && auth.assignedClasses.length) filter.class = { $in: auth.assignedClasses };
  return filter;
}

export function staffSessionFilter(auth: AuthContext): Record<string, unknown> {
  const filter: Record<string, unknown> = { institutionId: auth.institutionId };
  if (auth.role === 'instructor' && auth.assignedClasses.length) filter.studentClass = { $in: auth.assignedClasses };
  return filter;
}
