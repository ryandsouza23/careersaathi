import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { homePathFor } from '@/app/guards';
import { Mascot } from '@/components/layout/Logo';
import type { NavItem } from './nav';
import type { NavBadges } from '@/types/admin';
import { t } from '@/strings';
import { cn } from '@/lib/cn';

/** Count bubble on a nav icon. Text is announced with the label, never colour alone. */
function CountBubble({ n, className }: { n?: number; className?: string }) {
  if (!n) return null;
  return (
    <span aria-hidden className={cn('grid h-5 min-w-5 place-items-center rounded-full bg-danger-ink px-1 text-[11px] font-semibold text-white ring-2 ring-white', className)}>
      {n > 99 ? '99+' : n}
    </span>
  );
}

const withCount = (item: NavItem, badges?: Partial<NavBadges>) => {
  const n = item.badge ? badges?.[item.badge] : undefined;
  return { n, label: n ? `${item.label} (${n} need attention)` : item.label };
};

/** Full-width nav list, used in the mobile drawer. Groups are separated by a small heading. */
export function SidebarNav({ items, onNavigate, badges }: { items: NavItem[]; onNavigate?: () => void; badges?: Partial<NavBadges> }) {
  const groupLabel = t.nav.groups as Record<string, string>;
  return (
    <nav aria-label="Main" className="flex flex-col gap-1 overflow-y-auto">
      {items.map((item, i) => {
        const { n, label } = withCount(item, badges);
        const newGroup = item.group && item.group !== items[i - 1]?.group && groupLabel[item.group];
        return (
          <div key={item.to}>
            {newGroup && <p className="mt-3 mb-1 px-4 text-[11px] font-semibold tracking-wide text-ink-muted uppercase">{groupLabel[item.group!]}</p>}
            <NavLink
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              aria-label={label}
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
                  <span className="flex-1">{item.label}</span>
                  <CountBubble n={n} className="ring-0" />
                </>
              )}
            </NavLink>
          </div>
        );
      })}
    </nav>
  );
}

/** Rail link with a tooltip positioned on the page (so the rail itself can scroll on short screens). */
function RailLink({ item, dense, badges }: { item: NavItem; dense: boolean; badges?: Partial<NavBadges> }) {
  const [tip, setTip] = useState<{ top: number; left: number } | null>(null);
  const { n, label } = withCount(item, badges);
  const show = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setTip({ top: r.top + r.height / 2, left: r.right + 12 });
  };
  return (
    <NavLink
      to={item.to}
      end={item.end}
      aria-label={label}
      onMouseEnter={(e) => show(e.currentTarget)}
      onFocus={(e) => show(e.currentTarget)}
      onMouseLeave={() => setTip(null)}
      onBlur={() => setTip(null)}
      className={({ isActive }) =>
        cn(
          'relative grid shrink-0 place-items-center rounded-full transition-colors',
          dense ? 'size-11' : 'size-12',
          isActive ? 'bg-navy-900 text-white shadow-lg shadow-navy-900/20' : 'bg-mint-50 text-ink-soft hover:bg-mint-100 hover:text-teal-800',
        )
      }
    >
      <item.icon className="size-5" aria-hidden />
      <CountBubble n={n} className="absolute -top-1 -right-1" />
      {tip && (
        <span
          role="tooltip"
          style={{ top: tip.top, left: tip.left }}
          className="pointer-events-none fixed z-50 -translate-y-1/2 rounded-lg bg-navy-900 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-white shadow-pop"
        >
          {label}
        </span>
      )}
    </NavLink>
  );
}

/** Floating icon rail (desktop). Labels appear as tooltips on hover/focus and are exposed to screen readers. */
export function AppSidebar({ items, badges, brand }: { items: NavItem[]; badges?: Partial<NavBadges>; brand?: 'careersaathi' | 'raahi' }) {
  const main = items.filter((i) => !i.to.endsWith('/settings'));
  const settings = items.find((i) => i.to.endsWith('/settings'));
  const dense = main.length > 8;
  const { user } = useAuth();
  const { autoHide, open, show, hideSoon, cancelHide } = useAutoHideRail();

  return (
    <>
      {autoHide && !open && (
        <button
          type="button"
          onClick={show}
          onMouseEnter={show}
          aria-label="Show menu"
          className="group fixed top-1/2 left-0 z-40 hidden h-24 w-6 -translate-y-1/2 flex-col items-center justify-center gap-1.5 rounded-r-2xl bg-teal-600 shadow-pop ring-2 ring-white transition-[background-color,width] hover:w-7 hover:bg-teal-700 focus-visible:w-7 focus-visible:bg-teal-700 lg:flex"
        >
          <span aria-hidden className="h-0.5 w-3 rounded-full bg-white" />
          <span aria-hidden className="h-0.5 w-3 rounded-full bg-white" />
          <span aria-hidden className="h-0.5 w-3 rounded-full bg-white" />
        </button>
      )}
      <aside
        onMouseEnter={cancelHide}
        onMouseLeave={hideSoon}
        onFocus={show}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hideSoon();
        }}
        className={cn(
          'top-4 z-40 hidden h-[calc(100dvh-2rem)] w-[84px] shrink-0 flex-col items-center rounded-[32px] shadow-card ring-1 lg:flex',
          dense ? 'py-4' : 'py-6',
          autoHide
            ? cn(
                'fixed left-4 bg-white ring-line motion-safe:transition-[translate,opacity] motion-safe:duration-300 motion-safe:ease-out',
                open ? 'translate-x-0 opacity-100 shadow-pop' : '-translate-x-[calc(100%+2rem)] opacity-0',
              )
            : 'sticky bg-white/70 ring-white backdrop-blur-md',
        )}
      >
        <Link to={homePathFor(user?.role)} aria-label={brand === 'raahi' ? 'Raahi home' : 'CareerSaathi home'} className="shrink-0 rounded-[10px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-600">
          <Mascot className={dense ? 'size-11' : 'size-12'} />
        </Link>
        <nav aria-label="Main" className="flex min-h-0 w-full flex-1 flex-col items-center overflow-y-auto py-3 [scrollbar-width:none]">
          <div className={cn('my-auto flex flex-col items-center', dense ? 'gap-1.5' : 'gap-4')}>
            {main.map((item, i) => (
              <div key={item.to} className="flex flex-col items-center">
                {dense && i > 0 && item.group !== main[i - 1].group && <span aria-hidden className="mb-1.5 h-px w-6 bg-line" />}
                <RailLink item={item} dense={dense} badges={badges} />
              </div>
            ))}
          </div>
        </nav>
        {settings && <RailLink item={settings} dense={dense} badges={badges} />}
      </aside>
    </>
  );
}

/** Distance from the left edge (px) that brings the rail out, and the delays that stop it flickering. */
const EDGE = 72;
const OPEN_DELAY = 120;
const CLOSE_DELAY = 500;
/** Right edge of the open rail plus a little room, beyond which an unused rail tucks away. */
const RAIL_RIGHT = 160;

/**
 * On wide screens with a mouse, the rail hides off the left edge and slides back when the pointer
 * nears the edge (or the keyboard tabs into it). Touch screens and phones keep today's behaviour.
 */
function useAutoHideRail() {
  const [autoHide, setAutoHide] = useState(false);
  const [open, setOpen] = useState(false);
  const openTimer = useRef<number | undefined>(undefined);
  const closeTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine)');
    const update = () => setAutoHide(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const cancelHide = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = undefined;
  }, []);
  const show = useCallback(() => {
    cancelHide();
    setOpen(true);
  }, [cancelHide]);
  /** Starts the close countdown once; repeated calls while it is pending do not restart it. */
  const hideSoon = useCallback(() => {
    if (closeTimer.current !== undefined) return;
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = undefined;
      setOpen(false);
    }, CLOSE_DELAY);
  }, []);

  useEffect(() => {
    if (!autoHide) return;
    const onMove = (e: MouseEvent) => {
      if (e.clientX <= EDGE) {
        if (open || openTimer.current) return;
        openTimer.current = window.setTimeout(() => {
          openTimer.current = undefined;
          show();
        }, OPEN_DELAY);
      } else {
        window.clearTimeout(openTimer.current);
        openTimer.current = undefined;
        // Opened from the edge but the pointer moved away without using the rail.
        if (open && e.clientX > RAIL_RIGHT) hideSoon();
      }
    };
    document.addEventListener('mousemove', onMove);
    return () => {
      document.removeEventListener('mousemove', onMove);
      window.clearTimeout(openTimer.current);
      openTimer.current = undefined;
    };
  }, [autoHide, open, show, hideSoon]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  return { autoHide, open: !autoHide || open, show, hideSoon, cancelHide };
}
