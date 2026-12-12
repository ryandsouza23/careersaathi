import type { CompanyRole } from '@/types';

/**
 * What each company role can do. Mirrors the role table in docs/prompts/company-admin-backend.md.
 * The panel hides what a role can't use; the backend enforces the same rules.
 */
export type Capability =
  | 'dashboard.view'
  | 'schools.view'
  | 'schools.manage' // create, edit, activate, suspend, reactivate
  | 'schools.offboard'
  | 'schools.staff' // resend invite, disable / enable, add school admin
  | 'schools.notes'
  | 'support.sessions'
  | 'plans.view'
  | 'plans.manage'
  | 'subscriptions.manage'
  | 'features.manage'
  | 'billing.view'
  | 'billing.manage'
  | 'data.view'
  | 'data.manage'
  | 'data.delete'
  | 'announcements.view'
  | 'announcements.manage'
  | 'health.view'
  | 'team.manage'
  | 'settings.manage'
  | 'audit.view';

const READ: Capability[] = ['dashboard.view', 'schools.view', 'plans.view', 'billing.view', 'data.view', 'announcements.view', 'health.view', 'audit.view'];

const BY_ROLE: Record<CompanyRole, Capability[]> = {
  owner: [
    ...READ, 'schools.manage', 'schools.offboard', 'schools.staff', 'schools.notes', 'support.sessions', 'plans.manage', 'subscriptions.manage',
    'features.manage', 'billing.manage', 'data.manage', 'data.delete', 'announcements.manage', 'team.manage', 'settings.manage',
  ],
  admin: [...READ, 'schools.manage', 'schools.offboard', 'schools.staff', 'schools.notes', 'support.sessions', 'plans.manage', 'subscriptions.manage', 'features.manage', 'data.manage', 'announcements.manage'],
  finance: ['dashboard.view', 'schools.view', 'plans.view', 'subscriptions.manage', 'billing.view', 'billing.manage', 'audit.view'],
  support: ['dashboard.view', 'schools.view', 'schools.staff', 'schools.notes', 'support.sessions', 'plans.view', 'health.view', 'announcements.view'],
  viewer: READ,
};

export function can(role: CompanyRole | undefined, cap: Capability) {
  return !!role && BY_ROLE[role].includes(cap);
}

export const ROLE_LABEL: Record<CompanyRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  finance: 'Finance',
  support: 'Support',
  viewer: 'Viewer',
};

export const ROLE_HELP: Record<CompanyRole, string> = {
  owner: 'Everything, including the team, settings and deleting school data.',
  admin: 'Schools, plans, subscriptions, features, data requests, announcements and support sessions.',
  finance: 'Subscriptions, invoices, payments and billing reports. Schools and plans read-only.',
  support: 'Schools read-only, school staff, support sessions, notes and platform health.',
  viewer: 'Read-only everywhere except settings and team.',
};
