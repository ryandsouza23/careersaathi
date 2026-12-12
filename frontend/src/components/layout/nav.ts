import {
  BarChart3,
  BookOpenCheck,
  ClipboardList,
  FolderOpen,
  Megaphone,
  PlugZap,
  ScrollText,
  ShieldCheck,
  Upload,
  CalendarDays,
  Compass,
  Heart,
  History,
  LayoutDashboard,
  MessagesSquare,
  Phone,
  Settings,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { can, type Capability } from '@/lib/permissions';
import { t } from '@/strings';
import type { Role } from '@/types/api';
import type { NavBadges, PlanFeature } from '@/types/admin';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Short label for the mobile bottom bar. */
  short?: string;
  bottom?: boolean;
  /** Items with the same group sit together in the rail, with a divider between groups. */
  group?: string;
  /** Hidden from roles without this capability. */
  cap?: Capability;
  /** Count shown on the icon (e.g. sync conflicts waiting). */
  badge?: keyof NavBadges;
  /** Hidden when the school's Raahi plan doesn't include this feature. */
  feature?: PlanFeature;
}

const n = t.nav;
export const institutionNav: NavItem[] = [
  { to: '/institution', label: n.overview, icon: LayoutDashboard, end: true, group: 'home' },
  { to: '/institution/students', label: n.students, icon: Users, group: 'students', cap: 'students.view' },
  { to: '/institution/upload', label: n.upload, icon: Upload, group: 'students', cap: 'upload.students' },
  { to: '/institution/documents', label: n.documents, icon: FolderOpen, group: 'students', cap: 'documents.view', badge: 'unmatchedDocuments' },
  { to: '/institution/consent', label: n.consent, icon: ShieldCheck, group: 'students', cap: 'consent.view', badge: 'consentMissing' },
  { to: '/institution/marks', label: n.marks, icon: BookOpenCheck, group: 'academics', cap: 'marks.view', badge: 'marksToReview' },
  { to: '/institution/assessments', label: n.assessments, icon: ClipboardList, group: 'academics', cap: 'assessments.view', feature: 'assessments' },
  { to: '/institution/sessions', label: n.sessions, icon: MessagesSquare, group: 'guidance', cap: 'sessions.view' },
  { to: '/institution/calendar', label: n.calendar, icon: CalendarDays, group: 'guidance', cap: 'sessions.view' },
  { to: '/institution/reports', label: n.reports, icon: BarChart3, group: 'school', cap: 'reports.view' },
  { to: '/institution/communication', label: n.communication, icon: Megaphone, group: 'school', cap: 'communication.send' },
  { to: '/institution/integrations', label: n.integrations, icon: PlugZap, group: 'school', cap: 'integrations.manage', badge: 'conflicts', feature: 'integrations' },
  { to: '/institution/activity', label: n.activity, icon: ScrollText, group: 'school', cap: 'activity.view' },
  { to: '/institution/settings', label: n.settings, icon: Settings },
];

/** The institution nav for one role: items the role can't use are hidden, not disabled. */
export function navForRole(role?: Role) {
  return institutionNav.filter((i) => !i.cap || can(role, i.cap));
}

export const studentNav: NavItem[] = [
  { to: '/student', label: 'My Dashboard', short: 'Home', icon: LayoutDashboard, end: true, bottom: true },
  { to: '/student/profile', label: 'My Profile', short: 'Profile', icon: UserRound, bottom: true },
  { to: '/student/interests', label: 'My Interests', icon: Heart },
  { to: '/student/request-call', label: 'Request a Call', short: 'Call', icon: Phone, bottom: true },
  { to: '/student/journey', label: 'My Career Journey', short: 'Journey', icon: Compass, bottom: true },
  { to: '/student/sessions', label: 'Session History', short: 'Sessions', icon: History, bottom: true },
  { to: '/student/settings', label: 'Settings', icon: Settings },
];
