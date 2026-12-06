import { Link } from 'react-router-dom';
import { LogOut, Pencil, Settings } from 'lucide-react';
import { Avatar, Progress, Skeleton } from '@/components/ui/misc';
import { useStudent } from '@/hooks/useStudents';
import { formatStudentId } from '@/utils/text';

const ROW = 'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium';

/** The student's profile, opened from their name at the top of every page. */
export function StudentProfilePanel({
  studentId,
  settingsPath,
  onClose,
  onLogout,
}: {
  studentId: string;
  settingsPath: string;
  onClose: () => void;
  onLogout: () => void;
}) {
  const student = useStudent(studentId);
  const s = student.data;
  const completion = s?.profileCompletion ?? (s?.profileStatus === 'completed' ? 100 : s?.profileStatus === 'in_progress' ? 50 : 0);

  return (
    <div
      role="dialog"
      aria-label="Your profile"
      className="absolute right-0 z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-[28px] bg-white p-4 shadow-pop ring-1 ring-line"
    >
      <div className="flex flex-col items-center pt-2 text-center">
        <div className="rounded-full bg-gradient-to-br from-teal-300 to-teal-600 p-1">
          <Avatar name={s?.name} className="size-16 border-4 border-white text-lg" />
        </div>
        {s ? (
          <>
            <p className="mt-3 text-lg font-semibold text-ink">{s.name}</p>
            <p className="text-sm text-ink-muted">
              Class {s.class}
              {s.section ? `-${s.section}` : ''} · <span className="font-mono">{formatStudentId(s.studentId, s.institutionCode)}</span>
            </p>
          </>
        ) : (
          <Skeleton className="mt-3 h-10 w-44" />
        )}
      </div>

      <div className="mt-4 rounded-2xl bg-mint-50 p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-ink">Profile completion</span>
          <span className="text-sm tabular-nums text-ink-muted">{completion}%</span>
        </div>
        <Progress value={completion} className="mt-2" label="Profile completion" />
        <Link
          to="/student/interests"
          onClick={onClose}
          className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-teal-800 hover:underline"
        >
          <Pencil className="size-3.5" /> {s?.profileStatus === 'completed' ? 'Update my interests' : 'Continue questionnaire'}
        </Link>
      </div>

      <div className="mt-3 border-t border-line pt-2">
        <Link to={settingsPath} onClick={onClose} className={`${ROW} text-ink hover:bg-canvas`}>
          <Settings className="size-4 text-ink-muted" /> Settings
        </Link>
        <button type="button" onClick={onLogout} className={`${ROW} text-danger-ink hover:bg-danger-soft`}>
          <LogOut className="size-4" /> Sign out
        </button>
      </div>
    </div>
  );
}
