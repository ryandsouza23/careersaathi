/**
 * What each role may do in a school's portal. Mirrors frontend/src/lib/permissions.ts: the UI hides
 * what a role can't use, and the backend enforces the same rules (403 FORBIDDEN). The Raahi company's
 * own staff are not school users: they will use the separate company admin panel.
 */
export const ROLES = ['institution_admin', 'instructor', 'counsellor', 'student'] as const;
export type UserRole = (typeof ROLES)[number];

export const STAFF_ROLES: UserRole[] = ['institution_admin', 'instructor', 'counsellor'];
export const ADMIN_ROLES: UserRole[] = ['institution_admin'];

/** Role names the frontend also uses, mapped to the stored role. */
const ALIASES: Record<string, UserRole> = {
  institution: 'institution_admin',
  admin: 'institution_admin',
  staff: 'instructor',
  teacher: 'instructor',
};

export function canonicalRole(role: string | undefined | null): UserRole | undefined {
  if (!role) return undefined;
  if ((ROLES as readonly string[]).includes(role)) return role as UserRole;
  return ALIASES[role];
}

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
  | 'promotion.run';

const ADMIN: Capability[] = [
  'students.view', 'students.manage', 'upload.students', 'documents.view', 'documents.manage', 'consent.view', 'consent.manage',
  'marks.view', 'marks.enter', 'marks.review', 'marks.setup', 'sessions.view', 'counselling.notes', 'assessments.view', 'assessments.manage',
  'reports.view', 'communication.send', 'integrations.manage', 'activity.view', 'settings.manage', 'promotion.run',
];

const BY_ROLE: Record<UserRole, Capability[]> = {
  institution_admin: ADMIN,
  // Teachers: their own classes and subjects; no counselling notes, no consent or integrations.
  instructor: ['students.view', 'documents.view', 'marks.view', 'marks.enter', 'sessions.view', 'assessments.view', 'reports.view'],
  // Counsellor: students, profiles, assessments and notes; marks read-only.
  counsellor: [
    'students.view', 'documents.view', 'consent.view', 'marks.view', 'sessions.view', 'counselling.notes',
    'assessments.view', 'assessments.manage', 'reports.view', 'communication.send',
  ],
  student: [],
};

export function can(role: string | undefined, cap: Capability): boolean {
  const r = canonicalRole(role);
  return !!r && BY_ROLE[r].includes(cap);
}

export const isAdminRole = (role?: string) => ADMIN_ROLES.includes(canonicalRole(role) as UserRole);
export const isTeacherRole = (role?: string) => canonicalRole(role) === 'instructor';
export const isStaffRole = (role?: string) => STAFF_ROLES.includes(canonicalRole(role) as UserRole);

export function roleLabel(role?: string) {
  switch (canonicalRole(role)) {
    case 'institution_admin':
      return 'School admin';
    case 'instructor':
      return 'Teacher';
    case 'counsellor':
      return 'Counsellor';
    case 'student':
      return 'Student';
    default:
      return 'Staff';
  }
}
