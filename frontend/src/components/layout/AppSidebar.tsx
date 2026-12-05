import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { homePathFor } from '@/app/guards';
import type { NavItem } from './nav';
import { cn } from '@/lib/cn';

/** Full-width nav list, used in the mobile drawer. */
export function SidebarNav({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'flex min-h-12 items-center gap-3 rounded-full pr-4 pl-1.5 text-sm font-medium transition-colors',
              isActive ? 'bg-navy-900 text-white' : 'text-ink-soft hover:bg-mint-50 hover:text-ink',
            )
          }
        >
          {({ isActive }) => (
            <>
              <span className={cn('grid size-9 place-items-center rounded-full', isActive ? 'bg-white text-navy-900' : 'bg-canvas')}>
                <item.icon className="size-[18px]" aria-hidden />
              </span>
              {item.label}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}

/** Floating icon rail (desktop). Labels appear as tooltips on hover/focus and are exposed to screen readers. */
export function AppSidebar({ items }: { items: NavItem[] }) {
  const main = items.filter((i) => !i.to.endsWith('/settings'));
  const settings = items.find((i) => i.to.endsWith('/settings'));
  const { user } = useAuth();
  const RailLink = ({ item }: { item: NavItem }) => (
    <NavLink
      to={item.to}
      end={item.end}
      aria-label={item.label}
      className={({ isActive }) =>
        cn(
          'group relative grid size-12 place-items-center rounded-full transition-colors',
          isActive ? 'bg-navy-900 text-white shadow-lg shadow-navy-900/20' : 'bg-white text-ink-soft hover:bg-mint-100 hover:text-teal-800',
        )
      }
    >
      <item.icon className="size-5" aria-hidden />
      <span
        role="tooltip"
        className="pointer-events-none absolute left-full z-50 ml-3 rounded-lg bg-navy-900 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-white opacity-0 shadow-pop transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        {item.label}
      </span>
    </NavLink>
  );
  return (
    <aside className="sticky top-4 z-30 hidden h-[calc(100dvh-2rem)] w-[84px] shrink-0 flex-col items-center rounded-[32px] bg-mint-100/70 py-6 lg:flex">
      <Link to={homePathFor(user?.role)} aria-label="CareerSaathi home" className="rounded-[10px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-600">
      <svg viewBox="0 0 32 32" className="size-9" aria-hidden>
        <rect width="32" height="32" rx="9" fill="#14283F" />
        <path d="M9 19.5c2.5 3 11.5 3 14 0M11 12.5h.01M21 12.5h.01" stroke="#5FD3C6" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      </svg>
      </Link>
      <nav aria-label="Main" className="my-auto flex flex-col gap-4">
        {main.map((item) => (
          <RailLink key={item.to} item={item} />
        ))}
      </nav>
      {settings && <RailLink item={settings} />}
    </aside>
  );
}
