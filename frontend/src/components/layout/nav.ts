import {
  BookOpenCheck,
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

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Short label for the mobile bottom bar. */
  short?: string;
  bottom?: boolean;
}

export const institutionNav: NavItem[] = [
  { to: '/institution', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/institution/students', label: 'Students', icon: Users },
  { to: '/institution/academic-records', label: 'Academic Records', icon: BookOpenCheck },
  { to: '/institution/sessions', label: 'Counselling Sessions', icon: MessagesSquare },
  { to: '/institution/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/institution/settings', label: 'Settings', icon: Settings },
];

export const studentNav: NavItem[] = [
  { to: '/student', label: 'My Dashboard', short: 'Home', icon: LayoutDashboard, end: true, bottom: true },
  { to: '/student/profile', label: 'My Profile', short: 'Profile', icon: UserRound, bottom: true },
  { to: '/student/interests', label: 'My Interests', icon: Heart },
  { to: '/student/request-call', label: 'Request a Call', short: 'Call', icon: Phone, bottom: true },
  { to: '/student/journey', label: 'My Career Journey', short: 'Journey', icon: Compass, bottom: true },
  { to: '/student/sessions', label: 'Session History', short: 'Sessions', icon: History, bottom: true },
  { to: '/student/settings', label: 'Settings', icon: Settings },
];
