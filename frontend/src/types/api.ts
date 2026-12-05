/** Response envelope shared with the backend (see README → "API contract"). */
export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
  error: { code: string; details?: unknown } | null;
}

export type Role = 'student' | 'institution_admin' | 'instructor' | 'institution' | 'admin' | 'staff';

export interface AuthUser {
  id: string;
  name: string;
  email?: string;
  role: Role;
  institutionId?: string;
  institutionName?: string;
  institutionCode?: string;
  /** Combined institution-scoped student ID (e.g. "1230024"); present for student accounts. */
  studentId?: string;
}

export interface LoginRequest {
  /** Email for staff, institution student ID for students. */
  identifier: string;
  password: string;
}

export interface LoginResponse {
  user: AuthUser;
  /** Only if the backend uses bearer tokens instead of an httpOnly cookie. */
  token?: string;
}

export function isStudentRole(role: Role | undefined) {
  return role === 'student';
}
