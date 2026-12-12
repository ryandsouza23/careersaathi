/**
 * What each Raahi company role can do in Raahi Ops. A copy of company-admin/src/lib/permissions.ts:
 * the panel hides what a role can't use and the backend enforces the same map (403 FORBIDDEN).
 */
import type { CompanyRole } from '../models';

export type PlatformCapability =
  | 'dashboard.view' | 'schools.view' | 'schools.manage' | 'schools.offboard' | 'schools.staff' | 'schools.notes'
  | 'support.sessions' | 'plans.view' | 'plans.manage' | 'subscriptions.manage' | 'features.manage'
  | 'billing.view' | 'billing.manage' | 'data.view' | 'data.manage' | 'data.delete'
  | 'announcements.view' | 'announcements.manage' | 'health.view' | 'team.manage' | 'settings.manage' | 'audit.view';

const READ: PlatformCapability[] = ['dashboard.view', 'schools.view', 'plans.view', 'billing.view', 'data.view', 'announcements.view', 'health.view', 'audit.view'];

const BY_ROLE: Record<CompanyRole, PlatformCapability[]> = {
  owner: [
    ...READ, 'schools.manage', 'schools.offboard', 'schools.staff', 'schools.notes', 'support.sessions', 'plans.manage', 'subscriptions.manage',
    'features.manage', 'billing.manage', 'data.manage', 'data.delete', 'announcements.manage', 'team.manage', 'settings.manage',
  ],
  admin: [...READ, 'schools.manage', 'schools.offboard', 'schools.staff', 'schools.notes', 'support.sessions', 'plans.manage', 'subscriptions.manage', 'features.manage', 'data.manage', 'announcements.manage'],
  finance: ['dashboard.view', 'schools.view', 'plans.view', 'subscriptions.manage', 'billing.view', 'billing.manage', 'audit.view'],
  support: ['dashboard.view', 'schools.view', 'schools.staff', 'schools.notes', 'support.sessions', 'plans.view', 'health.view', 'announcements.view'],
  viewer: READ,
};

export function canPlatform(role: CompanyRole | undefined, cap: PlatformCapability) {
  return !!role && BY_ROLE[role].includes(cap);
}
