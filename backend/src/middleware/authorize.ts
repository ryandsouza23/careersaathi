import type { NextFunction, Request, Response } from 'express';
import { can, isAdminRole, isTeacherRole, STAFF_ROLES as STAFF, type Capability, type UserRole } from '../config/permissions';
import { CounsellingSessionModel, StudentModel, type CounsellingSessionDoc, type StudentDoc } from '../models';
import type { AuthContext } from '../services/authService';
import { Errors } from '../utils/apiResponse';

/** Every staff role: super_admin, institution_admin, instructor, counsellor. */
export const STAFF_ROLES: UserRole[] = STAFF;

export function isStaff(auth: AuthContext) {
  return STAFF_ROLES.includes(auth.role);
}

export function isAdmin(auth: AuthContext) {
  return isAdminRole(auth.role);
}

export function isTeacher(auth: AuthContext) {
  return isTeacherRole(auth.role);
}

/** Route guard: only the listed roles may continue. */
export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(Errors.unauthorized());
    if (!roles.includes(req.auth.role)) return next(Errors.forbidden());
    next();
  };
}

/** Route guard: the role must have every listed capability (config/permissions.ts). */
export function requireCap(...caps: Capability[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(Errors.unauthorized());
    if (!caps.every((c) => can(req.auth!.role, c))) return next(Errors.forbidden());
    next();
  };
}

export function assertCap(auth: AuthContext, cap: Capability, message?: string) {
  if (!can(auth.role, cap)) throw Errors.forbidden(message);
}

/** "10-A" → { grade: "10", section: "A" }. */
export function splitClassId(classId: string) {
  const i = classId.lastIndexOf('-');
  return i > 0 ? { grade: classId.slice(0, i), section: classId.slice(i + 1) } : { grade: classId, section: undefined };
}

export const classIdOf = (s: { class?: string | null; section?: string | null }) => `${s.class ?? ''}-${s.section ?? 'A'}`;

/**
 * Classes a teacher may see, or null for "no class limit" (everyone else, and legacy instructors
 * without any assignment).
 */
export function teacherClassScope(auth: AuthContext): { classIds?: Set<string>; grades?: string[] } | null {
  if (!isTeacher(auth)) return null;
  if (auth.assignments.length) return { classIds: new Set(auth.assignments.map((a) => a.classId)) };
  if (auth.assignedClasses.length) return { grades: auth.assignedClasses };
  return null;
}

function teacherMaySee(auth: AuthContext, studentClass?: string | null, section?: string | null) {
  const scope = teacherClassScope(auth);
  if (!scope) return true;
  if (scope.classIds) return !!studentClass && scope.classIds.has(`${studentClass}-${section ?? 'A'}`);
  return !!studentClass && scope.grades!.includes(studentClass);
}

/**
 * Loads a student the caller may access.
 * - Students: only themselves (any other ID → 403, without revealing whether it exists).
 * - Staff: students of their own institution (other institutions → 404); teachers are further
 *   limited to the classes they teach.
 */
export async function loadAccessibleStudent(auth: AuthContext, studentId: string): Promise<StudentDoc> {
  if (auth.role === 'student' && auth.studentId !== studentId) throw Errors.forbidden();
  const student = await StudentModel.findOne({ studentId });
  if (!student) throw Errors.studentNotFound();
  if (isStaff(auth)) {
    if (String(student.institutionId) !== auth.institutionId) throw Errors.studentNotFound();
    if (!teacherMaySee(auth, student.class, student.section)) throw Errors.forbidden();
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
    const scope = teacherClassScope(auth);
    if (scope?.classIds) {
      const st = await StudentModel.findOne({ studentId: session.studentId }).select('class section').lean();
      if (!teacherMaySee(auth, st?.class, st?.section)) throw Errors.forbidden();
    } else if (!teacherMaySee(auth, session.studentClass)) {
      throw Errors.forbidden();
    }
  } else {
    throw Errors.forbidden();
  }
  return session;
}

/** Mongo filter limiting a student query to what the staff member may see. */
export function staffStudentFilter(auth: AuthContext): Record<string, unknown> {
  const filter: Record<string, unknown> = { institutionId: auth.institutionId };
  const scope = teacherClassScope(auth);
  if (scope?.classIds) {
    const pairs = [...scope.classIds].map((id) => {
      const { grade, section } = splitClassId(id);
      return { class: grade, section };
    });
    filter.$or = pairs.length ? pairs : [{ _id: null }];
  } else if (scope?.grades) {
    filter.class = { $in: scope.grades };
  }
  return filter;
}

/** Mongo filter for counselling sessions the staff member may see. */
export async function staffSessionFilter(auth: AuthContext): Promise<Record<string, unknown>> {
  const filter: Record<string, unknown> = { institutionId: auth.institutionId };
  const scope = teacherClassScope(auth);
  if (scope?.classIds) {
    const ids = (await StudentModel.find(staffStudentFilter(auth)).select('studentId').lean()).map((s) => s.studentId);
    filter.studentId = { $in: ids };
  } else if (scope?.grades) {
    filter.studentClass = { $in: scope.grades };
  }
  return filter;
}
