import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, LogOut, Menu, Settings, X } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { homePathFor } from '@/app/guards';
import { Avatar } from '@/components/ui/misc';
import { Logo } from './Logo';
import { SidebarNav } from './AppSidebar';
import { StudentProfilePanel } from './ProfileMenu';
import type { NavItem } from './nav';
import { GlobalSearch, NotificationsMenu, SchoolSwitcher } from './TopbarTools';
import { roleLabel } from '@/lib/permissions';
import type { NavBadges } from '@/types/admin';

export function Topbar({
  items,
  settingsPath,
  portalLabel,
  badges,
  brand,
  tools,
}: {
  items: NavItem[];
  settingsPath: string;
  portalLabel: string;
  badges?: Partial<NavBadges>;
  brand?: 'careersaathi' | 'raahi';
  /** Global search, notifications and (Raahi team) school switcher. Staff portal only. */
  tools?: boolean;
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [menu]);

  useEffect(() => {
    document.body.style.overflow = drawer ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [drawer]);

  const doLogout = async () => {
    setMenu(false);
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <>
      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-white/90 px-4 backdrop-blur sm:px-6 lg:static lg:h-auto lg:border-0 lg:bg-transparent lg:px-0 lg:pt-2 lg:pb-0 lg:backdrop-blur-none">
        <button
          type="button"
          className="grid size-10 place-items-center rounded-lg text-ink-soft hover:bg-canvas lg:hidden"
          onClick={() => setDrawer(true)}
          aria-label="Open navigation"
        >
          <Menu className="size-5" />
        </button>
        <Logo className="lg:hidden pointer-fine:lg:flex" to={homePathFor(user?.role)} brand={brand} />
        <div className="hidden items-center gap-2 lg:flex">
          <span className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold tracking-wide text-teal-800 uppercase ring-1 ring-line">
            {portalLabel}
          </span>
          {user?.role === 'super_admin' ? (
            <SchoolSwitcher />
          ) : (
            user?.institutionName && <span className="text-sm text-ink-muted">{user.institutionName}</span>
          )}
        </div>
        {tools && (
          <div className="ml-auto flex items-center gap-2">
            <GlobalSearch items={items} />
            <NotificationsMenu />
          </div>
        )}
        <div className={tools ? 'relative' : 'relative ml-auto'} ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenu((v) => !v)}
            aria-haspopup={user?.studentId ? 'dialog' : 'menu'}
            aria-expanded={menu}
            aria-label={user?.studentId ? `${user.name ?? 'Your'} profile` : undefined}
            className="flex items-center gap-2.5 rounded-full py-1 pr-3 pl-1 hover:bg-white lg:bg-white lg:ring-1 lg:ring-line"
          >
            <Avatar name={user?.name} className="size-8 text-xs" />
            <span className="hidden text-left sm:block">
              <span className="block text-sm leading-tight font-medium">{user?.name}</span>
              <span className="block text-xs leading-tight text-ink-muted">
                {roleLabel(user?.role)}
              </span>
            </span>
            <ChevronDown className="size-4 text-ink-muted" aria-hidden />
          </button>
          {menu && user?.studentId && (
            <StudentProfilePanel
              studentId={user.studentId}
              settingsPath={settingsPath}
              onClose={() => setMenu(false)}
              onLogout={doLogout}
            />
          )}
          {menu && !user?.studentId && (
            <div role="menu" className="absolute right-0 z-50 mt-2 w-52 rounded-2xl border border-line bg-white p-1.5 shadow-pop">
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  setMenu(false);
                  navigate(settingsPath);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-canvas"
              >
                <Settings className="size-4 text-ink-muted" /> Settings
              </button>
              <button
                role="menuitem"
                type="button"
                onClick={doLogout}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-danger-ink hover:bg-danger-soft"
              >
                <LogOut className="size-4" /> Sign out
              </button>
            </div>
          )}
        </div>
      </header>

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-navy-950/40" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col overflow-hidden rounded-r-[28px] bg-white px-3 py-5 shadow-pop animate-fade-up">
            <div className="mb-6 flex items-center justify-between px-3">
              <Logo to={homePathFor(user?.role)} onClick={() => setDrawer(false)} brand={brand} />
              <button
                type="button"
                onClick={() => setDrawer(false)}
                className="grid size-10 place-items-center rounded-full text-ink-muted hover:bg-canvas"
                aria-label="Close navigation"
              >
                <X className="size-5" />
              </button>
            </div>
            <SidebarNav items={items} badges={badges} onNavigate={() => setDrawer(false)} />
          </div>
        </div>
      )}
    </>
  );
}
