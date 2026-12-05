import { Link } from 'react-router-dom';
import { BookOpenCheck, CheckCircle2, MessagesSquare, UserPlus } from 'lucide-react';
import { formatRelative } from '@/utils/formatDate';
import type { ActivityItem } from '@/types/session';

const ICONS: Record<string, typeof MessagesSquare> = {
  session_completed: MessagesSquare,
  profile_completed: CheckCircle2,
  student_created: UserPlus,
  record_added: BookOpenCheck,
};

export function ActivityList({ items }: { items: ActivityItem[] }) {
  return (
    <ol className="space-y-1">
      {items.map((a) => {
        const Icon = ICONS[a.type] ?? MessagesSquare;
        const body = (
          <>
            <div className="grid size-9 shrink-0 place-items-center rounded-full bg-mint-100 text-teal-700">
              <Icon className="size-4" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                {a.studentName && <span className="font-medium">{a.studentName} </span>}
                <span className="text-ink-soft">{a.description}</span>
              </p>
              <p className="text-xs text-ink-muted">{formatRelative(a.timestamp)}</p>
            </div>
          </>
        );
        return (
          <li key={a.id}>
            {a.studentId ? (
              <Link to={`/institution/students/${encodeURIComponent(a.studentId)}`} className="flex items-center gap-3 rounded-lg p-2 hover:bg-canvas">
                {body}
              </Link>
            ) : (
              <div className="flex items-center gap-3 p-2">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
