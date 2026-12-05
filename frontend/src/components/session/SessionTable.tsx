import { Link } from 'react-router-dom';
import { ChevronRight, Lock, Share2 } from 'lucide-react';
import { SessionStatusBadge } from '@/components/shared/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { formatDate, formatTime } from '@/utils/formatDate';
import { formatDuration } from '@/utils/formatDuration';
import type { SessionMeta } from '@/types/session';

/** Session list. Desktop table, mobile cards. */
export function SessionTable({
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
  const sorted = [...sessions].sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''));
  const Sharing = ({ s }: { s: SessionMeta }) =>
    s.summaryShared ? (
      <Badge tone="teal"><Share2 /> Summary shared</Badge>
    ) : (
      <Badge tone="neutral"><Lock /> Private</Badge>
    );
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs tracking-wide text-ink-muted uppercase">
              <th className="px-5 py-3 font-medium">Date</th>
              {showStudent && <th className="px-3 py-3 font-medium">Student</th>}
              <th className="px-3 py-3 font-medium">Duration</th>
              <th className="px-3 py-3 font-medium">Topics</th>
              <th className="px-3 py-3 font-medium">Status</th>
              {showSharing && <th className="px-3 py-3 font-medium">Summary</th>}
              <th className="w-10 px-3 py-3"><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((s) => (
              <tr key={s.sessionId} className="group border-b border-line/70 last:border-0 hover:bg-canvas/60">
                <td className="px-5 py-3.5 whitespace-nowrap">
                  <Link to={href(s)} className="font-medium hover:text-teal-700 hover:underline">
                    {formatDate(s.startedAt)}
                  </Link>
                  <p className="text-xs text-ink-muted">{formatTime(s.startedAt)}</p>
                </td>
                {showStudent && (
                  <td className="px-3 py-3.5">
                    <p className="font-medium whitespace-nowrap">{s.studentName ?? s.studentId}</p>
                    {s.studentClass && <p className="text-xs text-ink-muted">Class {s.studentClass}</p>}
                  </td>
                )}
                <td className="px-3 py-3.5 whitespace-nowrap tabular-nums text-ink-soft">{formatDuration(s.duration)}</td>
                <td className="max-w-64 px-3 py-3.5 text-ink-soft">
                  <span className="line-clamp-1">{s.topics?.join(', ') || '—'}</span>
                </td>
                <td className="px-3 py-3.5"><SessionStatusBadge status={s.status} /></td>
                {showSharing && <td className="px-3 py-3.5"><Sharing s={s} /></td>}
                <td className="relative px-3 py-3.5 text-ink-muted">
                  <Link to={href(s)} aria-label={`Open session from ${formatDate(s.startedAt)}`} className="absolute inset-0 grid place-items-center">
                    <ChevronRight className="size-4" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line md:hidden">
        {sorted.map((s) => (
          <li key={s.sessionId}>
            <Link to={href(s)} className="flex items-center gap-3 px-4 py-3.5 hover:bg-canvas">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {showStudent && s.studentName ? `${s.studentName} · ` : ''}
                  {formatDate(s.startedAt)}
                </p>
                <p className="truncate text-sm text-ink-muted">
                  {formatDuration(s.duration)}{s.topics?.length ? ` · ${s.topics.join(', ')}` : ''}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <SessionStatusBadge status={s.status} />
                  {showSharing && <Sharing s={s} />}
                </div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-ink-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
