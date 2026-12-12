import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ChevronDown, KeyRound, LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '@/app/auth';
import { can, ROLE_LABEL } from '@/lib/permissions';
import { cn } from '@/lib/cn';
import { Avatar } from '@/components/ui/misc';
import { env } from '@/lib/env';
import { GROUP_LABEL, NAV, type NavItem } from './nav';

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2 text-lg font-bold tracking-tight text-navy-900', className)}>
      <span aria-hidden className="grid size-8 place-items-center rounded-lg bg-navy-900 text-sm font-bold text-teal-300">R</span>
      <span>
        Raa<span className="text-teal-600">hi</span>
      </span>
      <span className="rounded-md bg-navy-100 px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-navy-800 uppercase">Ops</span>
    </span>
  );
}

function NavList({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {items.map((item, i) => (
        <div key={item.to}>
          {item.group !== items[i - 1]?.group && (
            <p className="mt-4 mb-1 px-3 text-[11px] font-semibold tracking-wide text-ink-muted uppercase first:mt-0">{GROUP_LABEL[item.group]}</p>
          )}
          <NavLink
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex min-h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors',
                isActive ? 'bg-navy-900 text-white' : 'text-ink-soft hover:bg-mint-50 hover:text-ink',
              )
            }
          >
            <item.icon className="size-[18px] shrink-0" aria-hidden />
            {item.label}
          </NavLink>
        </div>
      ))}
    </nav>
  );
}

function ProfileMenu() {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  if (!user) return null;
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full bg-white py-1 pr-3 pl-1 ring-1 ring-line hover:bg-canvas"
      >
        <Avatar name={user.name} className="size-8 text-xs" />
        <span className="hidden text-left sm:block">
          <span className="block text-sm leading-tight font-medium">{user.name}</span>
          <span className="block text-xs leading-tight text-ink-muted">{ROLE_LABEL[user.role]}</span>
        </span>
        <ChevronDown className="size-4 text-ink-muted" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-60 rounded-2xl border border-line bg-white p-1.5 shadow-pop animate-fade-up">
          <p className="truncate px-3 py-2 text-xs text-ink-muted">{user.email}</p>
          <Link role="menuitem" to="/account" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-canvas">
            <KeyRound className="size-4" aria-hidden /> My account
          </Link>
          <button role="menuitem" type="button" onClick={() => signOut()} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-canvas">
            <LogOut className="size-4" aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function Shell() {
  const { user } = useAuth();
  const items = NAV.filter((i) => can(user?.role, i.cap));
  const [drawer, setDrawer] = useState(false);
  const loc = useLocation();
  useEffect(() => setDrawer(false), [loc.pathname]);
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-white px-3 py-5 lg:flex">
        <Link to="/" className="mb-6 px-2" aria-label="Dashboard">
          <Wordmark />
        </Link>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <NavList items={items} />
        </div>
        {env.useMock && <p className="mt-3 rounded-lg bg-amber-soft px-3 py-2 text-xs text-amber-ink">Demo data. Changes reset when you reload.</p>}
      </aside>

      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-navy-950/40" onClick={() => setDrawer(false)} />
          <div className="relative h-full w-72 overflow-y-auto bg-white px-3 py-5 shadow-pop">
            <div className="mb-6 flex items-center justify-between px-2">
              <Wordmark />
              <button type="button" onClick={() => setDrawer(false)} aria-label="Close menu" className="grid size-9 place-items-center rounded-lg hover:bg-canvas">
                <X className="size-5" />
              </button>
            </div>
            <NavList items={items} onNavigate={() => setDrawer(false)} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-canvas/90 px-4 backdrop-blur sm:px-6">
          <button type="button" onClick={() => setDrawer(true)} aria-label="Open menu" className="grid size-10 place-items-center rounded-lg hover:bg-white lg:hidden">
            <Menu className="size-5" />
          </button>
          <span className="lg:hidden">
            <Wordmark />
          </span>
          <div className="ml-auto">
            <ProfileMenu />
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
