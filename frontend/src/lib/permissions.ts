import type { Role } from '@/types/api';

/**
 * What each staff role may see in the admin portal. The UI hides what a role can't use;
 * the backend must enforce the same rules (docs/API_CONTRACT.md → "School Admin Portal").
 */
export type Capability =
  | 'students.view'
  | 'students.manage'
  | 'upload.students'
  | 'documents.view'
  | 'documents.manage'
  | 'consent.view'
  | 'consent.manage'
  | 'marks.view'
  | 'marks.enter'
  | 'marks.review'
  | 'marks.setup'
  | 'sessions.view'
  | 'counselling.notes'
  | 'assessments.view'
  | 'assessments.manage'
  | 'reports.view'
  | 'communication.send'
  | 'integrations.manage'
  | 'activity.view'
  | 'settings.manage'
  | 'promotion.run'
  | 'schools.manage';

const ADMIN: Capability[] = [
  'students.view', 'students.manage', 'upload.students', 'documents.view', 'documents.manage', 'consent.view', 'consent.manage',
  'marks.view', 'marks.enter', 'marks.review', 'marks.setup', 'sessions.view', 'counselling.notes', 'assessments.view', 'assessments.manage',
  'reports.view', 'communication.send', 'integrations.manage', 'activity.view', 'settings.manage', 'promotion.run',
];

const BY_ROLE: Partial<Record<Role, Capability[]>> = {
  super_admin: [...ADMIN, 'schools.manage'],
  institution_admin: ADMIN,
  institution: ADMIN,
  admin: ADMIN,
  // Teachers: their own classes and subjects; no counselling notes, no consent or integrations.
  instructor: ['students.view', 'documents.view', 'marks.view', 'marks.enter', 'sessions.view', 'assessments.view', 'reports.view'],
  staff: ['students.view', 'documents.view', 'marks.view', 'marks.enter', 'sessions.view', 'assessments.view', 'reports.view'],
  // Counsellor: students, profiles, assessments and notes; marks read-only.
  counsellor: ['students.view', 'documents.view', 'consent.view', 'marks.view', 'sessions.view', 'counselling.notes', 'assessments.view', 'assessments.manage', 'reports.view', 'communication.send'],
};

export function can(role: Role | undefined, cap: Capability) {
  return !!role && (BY_ROLE[role]?.includes(cap) ?? false);
}

export function isTeacherRole(role?: Role) {
  return role === 'instructor' || role === 'staff';
}

export function isAdminRole(role?: Role) {
  return role === 'institution_admin' || role === 'institution' || role === 'admin' || role === 'super_admin';
}

export function roleLabel(role?: Role | 'system') {
  switch (role) {
    case 'super_admin':
      return 'Raahi team';
    case 'institution_admin':
    case 'institution':
    case 'admin':
      return 'School admin';
    case 'instructor':
    case 'staff':
      return 'Teacher';
    case 'counsellor':
      return 'Counsellor';
    case 'student':
      return 'Student';
    case 'system':
      return 'System';
    default:
      return 'Institution staff';
  }
}
