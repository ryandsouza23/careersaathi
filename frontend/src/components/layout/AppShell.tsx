import { NavLink, Outlet } from 'react-router-dom';
import { AppSidebar } from './AppSidebar';
import { Topbar } from './Topbar';
import { PortalBackdrop } from './Backdrops';
import { navForRole, studentNav } from './nav';
import { cn } from '@/lib/cn';
import { useAuth } from '@/hooks/useAuth';
import { useBadges, usePlanFeature } from '@/hooks/useAdmin';
import { isAdminRole } from '@/lib/permissions';
import { PlatformBanners } from '@/components/shared/PlatformBanners';
import { ReadOnlyContext } from '@/lib/readOnly';

export function AppShell({ portal }: { portal: 'institution' | 'student' }) {
  const { user } = useAuth();
  const staff = portal === 'institution';
  const hasFeature = usePlanFeature(staff);
  const items = staff ? navForRole(user?.role).filter((i) => !i.feature || hasFeature(i.feature)) : studentNav;
  const readOnly = staff && !!user?.supportSession && new Date(user.supportSession.endsAt).getTime() > Date.now();
  const badges = useBadges(staff && isAdminRole(user?.role)).data;
  const brand = staff ? 'raahi' : 'careersaathi';
  const bottom = items.filter((i) => i.bottom);
  return (
    <div className="flex min-h-dvh gap-6 lg:p-4">
      <PortalBackdrop subtle={portal === 'institution'} />
      <AppSidebar items={items} badges={badges} brand={brand} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          items={items}
          settingsPath={`/${portal}/settings`}
          portalLabel={portal === 'institution' ? 'Institution portal' : 'Student portal'}
          badges={badges}
          brand={brand}
          tools={staff}
        />
        <main className={cn('mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-2 lg:py-6', bottom.length && 'pb-24 lg:pb-6')}>
          {staff && <PlatformBanners />}
          <ReadOnlyContext.Provider value={readOnly}>
            <Outlet />
          </ReadOnlyContext.Provider>
        </main>
      </div>

      {bottom.length > 0 && (
        <nav
          aria-label="Quick navigation"
          className="fixed inset-x-0 bottom-0 z-30 grid border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
          style={{ gridTemplateColumns: `repeat(${bottom.length}, minmax(0, 1fr))` }}
        >
          {bottom.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
                  isActive ? 'text-teal-700' : 'text-ink-muted',
                )
              }
            >
              <item.icon className="size-5" aria-hidden />
              {item.short ?? item.label}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
