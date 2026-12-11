import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, Building2, Check, ChevronDown, Search } from 'lucide-react';
import { useInstitutionStudents } from '@/hooks/useStudents';
import { useAdminMutation, useNotifications, useSchools } from '@/hooks/useAdmin';
import { adminService } from '@/services/adminService';
import { useAuth } from '@/hooks/useAuth';
import { formatRelative } from '@/utils/formatDate';
import { formatStudentId } from '@/utils/text';
import { cn } from '@/lib/cn';
import type { NavItem } from './nav';

/** Closes a popover on outside click or Escape. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return { open, setOpen, ref };
}

function Popover({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('absolute z-50 mt-2 rounded-2xl border border-line bg-white p-1.5 shadow-pop animate-fade-up', className)}>{children}</div>;
}

/** Global search: students by name or ID, and pages. Press "/" to focus. */
export function GlobalSearch({ items }: { items: NavItem[] }) {
  const navigate = useNavigate();
  const students = useInstitutionStudents();
  const { open, setOpen, ref } = usePopover();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return [];
    const pages = items
      .filter((i) => i.label.toLowerCase().includes(term))
      .slice(0, 4)
      .map((i) => ({ id: i.to, label: i.label, sub: 'Page', to: i.to }));
    const studs = (students.data ?? [])
      .filter((s) => s.name.toLowerCase().includes(term) || s.studentId.includes(term))
      .slice(0, 6)
      .map((s) => ({
        id: s.studentId,
        label: s.name,
        sub: `Class ${s.class}${s.section ? `-${s.section}` : ''} · ${formatStudentId(s.studentId, s.institutionCode)}`,
        to: `/institution/students/${encodeURIComponent(s.studentId)}`,
      }));
    return [...studs, ...pages];
  }, [q, items, students.data]);

  const go = (to: string) => {
    setOpen(false);
    setQ('');
    navigate(to);
  };

  return (
    <div ref={ref} className="relative hidden md:block">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls="global-search-results"
        aria-label="Search students and pages"
        placeholder="Search students, pages…  ( / )"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, results.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && results[active]) go(results[active].to);
        }}
        className="h-10 w-56 rounded-full border border-line bg-white pr-3 pl-9 text-sm placeholder:text-ink-muted/80 focus:border-teal-600 focus:ring-3 focus:ring-teal-600/15 focus:outline-none lg:w-72"
      />
      {open && q.trim() && (
        <Popover className="right-0 w-80">
          {results.length === 0 ? (
            <p className="px-3 py-4 text-sm text-ink-muted">No students or pages match "{q}".</p>
          ) : (
            <ul id="global-search-results" role="listbox">
              {results.map((r, i) => (
                <li key={r.id} role="option" aria-selected={i === active}>
                  <button
                    type="button"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(r.to)}
                    className={cn('flex w-full flex-col items-start rounded-lg px-3 py-2 text-left', i === active ? 'bg-mint-50' : '')}
                  >
                    <span className="text-sm font-medium">{r.label}</span>
                    <span className="text-xs text-ink-muted">{r.sub}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Popover>
      )}
    </div>
  );
}

export function NotificationsMenu() {
  const q = useNotifications();
  const markRead = useAdminMutation(adminService.markNotificationsRead);
  const { open, setOpen, ref } = usePopover();
  const unread = q.data?.filter((n) => !n.read).length ?? 0;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        className="relative grid size-10 place-items-center rounded-full text-ink-soft hover:bg-white lg:bg-white lg:ring-1 lg:ring-line"
      >
        <Bell className="size-[18px]" aria-hidden />
        {unread > 0 && (
          <span aria-hidden className="absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-danger-ink px-1 text-[11px] font-semibold text-white ring-2 ring-white">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <Popover className="right-0 w-[min(360px,calc(100vw-2rem))]">
          <div className="flex items-center justify-between px-3 py-2">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 && (
              <button type="button" onClick={() => markRead.mutate(undefined)} className="text-xs font-medium text-teal-700 hover:underline">
                Mark all as read
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {(q.data ?? []).map((n) => (
              <li key={n.id}>
                <Link to={n.link ?? '#'} onClick={() => setOpen(false)} className="flex gap-3 rounded-lg px-3 py-2.5 hover:bg-canvas">
                  <span aria-hidden className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-teal-600')} />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{n.title}{!n.read && <span className="sr-only"> (unread)</span>}</span>
                    <span className="block text-sm text-ink-muted">{n.body}</span>
                    <span className="mt-0.5 block text-xs text-ink-muted">{formatRelative(n.at)}</span>
                  </span>
                </Link>
              </li>
            ))}
            {q.data?.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-muted">You're all caught up.</li>}
          </ul>
        </Popover>
      )}
    </div>
  );
}

/** Raahi team only: switch between schools. Schools without demo data can't be opened in mock mode. */
export function SchoolSwitcher() {
  const { user } = useAuth();
  const q = useSchools(user?.role === 'super_admin');
  const { open, setOpen, ref } = usePopover();
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-sm ring-1 ring-line hover:bg-mint-50"
      >
        <Building2 className="size-4 text-teal-700" aria-hidden />
        <span className="max-w-48 truncate">{user?.institutionName}</span>
        <ChevronDown className="size-4 text-ink-muted" aria-hidden />
      </button>
      {open && (
        <Popover className="left-0 w-80">
          <p className="px-3 py-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">Switch school</p>
          <ul role="listbox" aria-label="Schools">
            {(q.data?.schools ?? []).map((s) => {
              const current = s.id === user?.institutionId;
              const disabled = !current && !s.hasDemoData;
              return (
                <li key={s.id} role="option" aria-selected={current} aria-disabled={disabled}>
                  <div className={cn('flex items-center gap-3 rounded-lg px-3 py-2', current ? 'bg-mint-50' : disabled ? 'opacity-60' : 'hover:bg-canvas')}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{s.name}</span>
                      <span className="block text-xs text-ink-muted">
                        Code {s.code} · {s.city} · {s.status === 'pending_approval' ? 'Waiting for approval' : disabled ? 'No demo data' : `${s.students} students`}
                      </span>
                    </span>
                    {current && <Check className="size-4 text-teal-700" aria-label="Current school" />}
                  </div>
                </li>
              );
            })}
          </ul>
          <Link to="/institution/schools" onClick={() => setOpen(false)} className="mt-1 block rounded-lg px-3 py-2 text-sm font-medium text-teal-700 hover:bg-canvas">
            See all schools and approvals
          </Link>
        </Popover>
      )}
    </div>
  );
}
