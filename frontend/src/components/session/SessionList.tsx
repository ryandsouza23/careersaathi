import { Link } from 'react-router-dom';
import { ChevronRight, Lock, Share2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { SessionStatusBadge } from '@/components/shared/StatusBadge';
import { formatDate, formatTime } from '@/utils/formatDate';
import { formatDuration } from '@/utils/formatDuration';
import type { SessionMeta } from '@/types/session';

function sessionDate(s: SessionMeta) {
  return s.startedAt ?? s.createdAt ?? '';
}

function monthHeading(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(+d) ? 'Date not recorded' : d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

/**
 * All sessions, newest first, grouped under month headings.
 * Each row leads with what was talked about; the whole row opens the session.
 */
export function SessionList({
  sessions,
  href,
  showStudent,
  showSharing,
}: {
  sessions: SessionMeta[];
  href: (s: SessionMeta) => string;
  showStudent?: boolean;
  showSharing?: boolean;
}) {
  const sorted = [...sessions].sort((a, b) => sessionDate(b).localeCompare(sessionDate(a)));
  const groups: { month: string; items: SessionMeta[] }[] = [];
  for (const s of sorted) {
    const month = monthHeading(sessionDate(s));
    const last = groups[groups.length - 1];
    if (last?.month === month) last.items.push(s);
    else groups.push({ month, items: [s] });
  }

  return (
    <div className="space-y-8">
      {groups.map((g) => (
        <section key={g.month} aria-label={g.month}>
          <h2 className="mb-3 text-2xl font-semibold tracking-tight text-ink">{g.month}</h2>
          <ul className="space-y-3">
            {g.items.map((s) => (
              <li key={s.sessionId}>
                <Link
                  to={href(s)}
                  className="group flex items-center gap-4 rounded-3xl bg-white p-4 ring-1 ring-line transition-shadow hover:shadow-pop sm:p-5"
                >
                  <div className="min-w-0 flex-1">
                    {showStudent && (
                      <p className="text-sm font-medium text-teal-800">
                        {s.studentName ?? s.studentId}
                        {s.studentClass ? ` · Class ${s.studentClass}` : ''}
                      </p>
                    )}
                    <p className="text-lg font-semibold text-ink">{s.topics?.length ? s.topics.join(', ') : 'Counselling session'}</p>
                    <p className="mt-0.5 text-sm text-ink-muted">
                      {formatDate(sessionDate(s))} · {formatTime(sessionDate(s))}
                      {s.duration ? ` · ${formatDuration(s.duration)}` : ''}
                    </p>
                    {(showSharing || s.status !== 'completed') && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {s.status !== 'completed' && <SessionStatusBadge status={s.status} />}
                        {showSharing && s.status === 'completed' &&
                          (s.summaryShared ? (
                            <Badge tone="teal"><Share2 /> Summary shared</Badge>
                          ) : (
                            <Badge tone="neutral"><Lock /> {showStudent ? 'Not shared' : 'Private'}</Badge>
                          ))}
                      </div>
                    )}
                  </div>
                  <ChevronRight className="size-5 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-teal-700" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
