import { Activity, BarChart3, Building2, Headset, LayoutDashboard, Megaphone, ReceiptIndianRupee, ScrollText, Settings, ShieldCheck, Tags, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Capability } from '@/lib/permissions';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  cap: Capability;
  group: 'main' | 'money' | 'platform' | 'company';
  end?: boolean;
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, cap: 'dashboard.view', group: 'main', end: true },
  { to: '/schools', label: 'Schools', icon: Building2, cap: 'schools.view', group: 'main' },
  { to: '/support-sessions', label: 'Support sessions', icon: Headset, cap: 'support.sessions', group: 'main' },
  { to: '/plans', label: 'Plans', icon: Tags, cap: 'plans.view', group: 'money' },
  { to: '/billing/invoices', label: 'Invoices', icon: ReceiptIndianRupee, cap: 'billing.view', group: 'money' },
  { to: '/billing/summary', label: 'Billing summary', icon: BarChart3, cap: 'billing.view', group: 'money' },
  { to: '/data-requests', label: 'Data requests', icon: ShieldCheck, cap: 'data.view', group: 'platform' },
  { to: '/announcements', label: 'Announcements', icon: Megaphone, cap: 'announcements.view', group: 'platform' },
  { to: '/health', label: 'Platform health', icon: Activity, cap: 'health.view', group: 'platform' },
  { to: '/team', label: 'Team', icon: Users, cap: 'team.manage', group: 'company' },
  { to: '/settings', label: 'Settings', icon: Settings, cap: 'settings.manage', group: 'company' },
  { to: '/audit', label: 'Audit log', icon: ScrollText, cap: 'audit.view', group: 'company' },
];

export const GROUP_LABEL: Record<NavItem['group'], string> = {
  main: 'Schools',
  money: 'Money',
  platform: 'Platform',
  company: 'Company',
};

