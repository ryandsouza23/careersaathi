import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, List } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SessionStatusBadge } from '@/components/shared/StatusBadge';
import { EmptyState } from '@/components/shared/States';
import { dayKey, formatDateShort, formatTime } from '@/utils/formatDate';
import { formatDuration } from '@/utils/formatDuration';
import { cn } from '@/lib/cn';
import type { SessionMeta } from '@/types/session';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function sessionDate(s: SessionMeta) {
  return s.startedAt ?? s.createdAt;
}

/**
 * Monthly calendar with markers on days that have counselling sessions.
 * Selecting a day lists its sessions; each links to the session's summary page.
 * On small screens it offers a list view.
 */
export function SessionCalendar({
  sessions,
  sessionHref,
  showStudent,
  className,
}: {
  sessions: SessionMeta[];
  sessionHref: (s: SessionMeta) => string;
  showStudent?: boolean;
  className?: string;
}) {
  const byDay = useMemo(() => {
    const m = new Map<string, SessionMeta[]>();
    for (const s of sessions) {
      const k = dayKey(sessionDate(s));
      if (!k) continue;
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return m;
  }, [sessions]);

  const latest = useMemo(() => {
    const dates = sessions.map(sessionDate).filter(Boolean).sort() as string[];
    return dates.length ? new Date(dates[dates.length - 1]) : new Date();
  }, [sessions]);

  const [cursor, setCursor] = useState(() => new Date(latest.getFullYear(), latest.getMonth(), 1));
  const [selected, setSelected] = useState<string>(() => dayKey(latest));
  const [view, setView] = useState<'month' | 'list'>('month');

  const todayKey = dayKey(new Date());
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7; // Monday-first
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);

  const monthSessions = sessions.filter((s) => {
    const d = new Date(sessionDate(s) ?? '');
    return d.getFullYear() === year && d.getMonth() === month;
  });
  const selectedSessions = byDay.get(selected) ?? [];
  const keyFor = (d: number) =>
    `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  const SessionRow = ({ s }: { s: SessionMeta }) => (
      <Link
        to={sessionHref(s)}
        className="flex items-center gap-3 rounded-lg border border-line p-3 transition-colors hover:border-teal-600/40 hover:bg-mint-50"
      >
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-mint-100 text-teal-700">
          <Clock className="size-4" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">
            {showStudent && s.studentName ? `${s.studentName} · ` : ''}
            {formatTime(sessionDate(s))}
          </p>
          <p className="truncate text-xs text-ink-muted">
            {formatDuration(s.duration)}
            {s.topics?.length ? ` · ${s.topics.slice(0, 2).join(', ')}` : ''}
          </p>
        </div>
        <SessionStatusBadge status={s.status} />
      </Link>
  );

  return (
    <Card className={cn('overflow-hidden', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-5">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setCursor(new Date(year, month - 1, 1))}>
            <ChevronLeft />
          </Button>
          <h2 className="min-w-36 text-center font-semibold" aria-live="polite">
            {cursor.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
          </h2>
          <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => setCursor(new Date(year, month + 1, 1))}>
            <ChevronRight />
          </Button>
        </div>
        <div className="flex rounded-lg bg-canvas p-0.5" role="radiogroup" aria-label="Calendar view">
          {(['month', 'list'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              onClick={() => setView(v)}
              className={cn(
                'flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium',
                view === v ? 'bg-white shadow-card' : 'text-ink-muted',
              )}
            >
              {v === 'month' ? <CalendarDays className="size-4" /> : <List className="size-4" />}
              {v === 'month' ? 'Month' : 'List'}
            </button>
          ))}
        </div>
      </div>

      {view === 'month' ? (
        <div className="grid gap-0 md:grid-cols-[1fr_300px]">
          <div className="p-3 sm:p-5">
            <div className="grid grid-cols-7 text-center text-xs font-medium text-ink-muted">
              {WEEKDAYS.map((d) => (
                <div key={d} className="pb-2">
                  <span className="sm:hidden">{d[0]}</span>
                  <span className="hidden sm:inline">{d}</span>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1" role="grid">
              {cells.map((d, i) => {
                if (!d) return <div key={i} />;
                const k = keyFor(d);
                const count = byDay.get(k)?.length ?? 0;
                const isSel = k === selected;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setSelected(k)}
                    aria-pressed={isSel}
                    aria-label={`${d} ${cursor.toLocaleDateString('en-IN', { month: 'long' })}${count ? `, ${count} session${count > 1 ? 's' : ''}` : ''}`}
                    className={cn(
                      'relative flex aspect-square min-h-10 flex-col items-center justify-center rounded-lg text-sm transition-colors',
                      isSel
                        ? 'bg-navy-900 font-semibold text-white'
                        : count
                          ? 'bg-mint-100 font-medium text-teal-800 hover:bg-mint-200'
                          : 'text-ink-soft hover:bg-canvas',
                      k === todayKey && !isSel && 'ring-1 ring-teal-600',
                    )}
                  >
                    {d}
                    {count > 0 && (
                      <span className="absolute bottom-1.5 flex gap-0.5" aria-hidden>
                        {Array.from({ length: Math.min(count, 3) }).map((_, j) => (
                          <span key={j} className={cn('size-1 rounded-full', isSel ? 'bg-teal-300' : 'bg-teal-600')} />
                        ))}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="border-t border-line p-4 sm:p-5 md:border-t-0 md:border-l">
            <h3 className="text-sm font-semibold">{formatDateShort(selected ? new Date(selected + 'T00:00') : null)}</h3>
            {selectedSessions.length ? (
              <ul className="mt-3 space-y-2">
                {selectedSessions.map((s) => (
                  <li key={s.sessionId}>
                    <SessionRow s={s} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-ink-muted">No sessions on this day.</p>
            )}
          </div>
        </div>
      ) : monthSessions.length ? (
        <ul className="space-y-2 p-4 sm:p-5">
          {[...monthSessions]
            .sort((a, b) => (sessionDate(b) ?? '').localeCompare(sessionDate(a) ?? ''))
            .map((s) => (
              <li key={s.sessionId}>
                <p className="mb-1 text-xs font-medium text-ink-muted">{formatDateShort(sessionDate(s))}</p>
                <SessionRow s={s} />
              </li>
            ))}
        </ul>
      ) : (
        <EmptyState title="No sessions this month" />
      )}
    </Card>
  );
}
