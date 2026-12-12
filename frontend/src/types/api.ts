/** Response envelope shared with the backend (see README → "API contract"). */
export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
  error: { code: string; details?: unknown } | null;
}

export type Role =
  | 'student'
  | 'institution_admin'
  | 'instructor'
  | 'institution'
  | 'admin'
  | 'staff'
  /** Reviews profiles, assessments and counselling follow-ups. Marks are read-only. */
  | 'counsellor';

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
  /** Set when Raahi support is viewing this school read-only (company admin panel → Open as support). */
  supportSession?: { staffName: string; endsAt: string; reason?: string };
}

export interface LoginRequest {
  /** Email for staff, institution student ID for students. */
  identifier: string;
  password: string;
}

/** Staff sign-in: email → one-time code → (admins) second factor. */
export interface OtpRequestResponse {
  challengeId: string;
  /** e.g. "ad•••@nexus.example" */
  maskedEmail: string;
  expiresInSeconds: number;
}

export interface OtpVerifyResponse {
  /** Present when the role needs a second step (school admins, Raahi team). */
  twoFactorRequired?: boolean;
  challengeId?: string;
  user?: AuthUser;
  token?: string;
}

export interface LoginResponse {
  user: AuthUser;
  /** Only if the backend uses bearer tokens instead of an httpOnly cookie. */
  token?: string;
}

export function isStudentRole(role: Role | undefined) {
  return role === 'student';
}
