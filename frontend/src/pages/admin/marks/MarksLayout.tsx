import { NavLink, Outlet, useMatch } from 'react-router-dom';
import { PageHeader } from '@/components/layout/PageHeader';
import { useAuth } from '@/hooks/useAuth';
import { can, isTeacherRole } from '@/lib/permissions';
import { cn } from '@/lib/cn';
import { t } from '@/strings';
import type { Capability } from '@/lib/permissions';
import { usePlanFeature } from '@/hooks/useAdmin';
import type { PlanFeature } from '@/types/admin';

const TABS: { to: string; label: string; cap?: Capability; end?: boolean; feature?: PlanFeature }[] = [
  { to: '', label: t.marks.tabs.overview, end: true },
  { to: 'setup', label: t.marks.tabs.setup, cap: 'marks.setup' },
  { to: 'import', label: t.marks.tabs.import, cap: 'marks.enter' },
  { to: 'report-cards', label: t.marks.tabs.reportCards, cap: 'marks.review' },
  { to: 'board', label: t.marks.tabs.board, cap: 'consent.view' },
  { to: 'analytics', label: t.marks.tabs.analytics, feature: 'analytics' },
  { to: 'records', label: t.marks.tabs.records },
];

/** Report Cards & Marks: shared header and sub-navigation. The marks grid gets the full width. */
export default function MarksLayout() {
  const { user } = useAuth();
  const inGrid = useMatch('/institution/marks/entry/:sheetId');
  const teacher = isTeacherRole(user?.role);
  const hasFeature = usePlanFeature();
  if (inGrid) return <Outlet />;
  return (
    <>
      <PageHeader title={t.marks.title} description={teacher ? 'Your classes and subjects. Enter marks, paste from Excel, then submit for review.' : t.marks.description} />
      <nav aria-label="Report Cards & Marks sections" className="-mx-1 mb-6 flex gap-2 overflow-x-auto px-1 pb-1">
        {TABS.filter((x) => (!x.cap || can(user?.role, x.cap)) && (!x.feature || hasFeature(x.feature))).map((x) => (
          <NavLink
            key={x.to}
            to={x.to ? `/institution/marks/${x.to}` : '/institution/marks'}
            end={x.end}
            className={({ isActive }) =>
              cn('flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors', isActive ? 'bg-navy-900 text-white' : 'bg-white text-ink ring-1 ring-line hover:bg-mint-50')
            }
          >
            {x.to === '' && teacher ? t.marks.tabs.mine : x.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}
