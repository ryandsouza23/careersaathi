import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, Phone } from 'lucide-react';
import { buttonClasses } from '@/components/ui/button';
import { followUpService } from '@/services/followUpService';
import { cn } from '@/lib/cn';

/**
 * "Follow-up booked" card on the student dashboard. Shown only when CareerSaathi booked a follow-up
 * during a call. When outbound calls are on (reminder "call"), CareerSaathi also rings their phone.
 */
export function UpcomingFollowUp({ studentId }: { studentId: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['students', studentId, 'follow-ups'],
    queryFn: () => followUpService.list(studentId),
    enabled: !!studentId,
    refetchInterval: 60_000,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => followUpService.cancel(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['students', studentId, 'follow-ups'] }),
  });
  const f = q.data?.upcoming;
  if (!f) return null;

  const minutes = Math.round((Date.parse(f.scheduledFor) - Date.now()) / 60_000);
  const isTime = minutes <= 15;
  const when = isTime ? (minutes > 0 ? `Starts in ${minutes} min` : 'It is time for your follow-up') : f.whenText;

  return (
    <section
      aria-label="Upcoming follow-up"
      className={cn('flex flex-col gap-4 rounded-3xl p-5 ring-1 sm:flex-row sm:items-center sm:p-6', isTime ? 'bg-teal-600 text-white ring-teal-600' : 'bg-mint-100 ring-teal-300')}
    >
      <span className={cn('grid size-12 shrink-0 place-items-center rounded-2xl', isTime ? 'bg-white/15' : 'bg-white text-teal-700')}>
        <CalendarCheck className="size-6" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-medium', isTime ? 'text-teal-50' : 'text-teal-800')}>Follow-up booked with CareerSaathi</p>
        <p className="mt-0.5 text-lg font-semibold">{isTime ? when : f.whenText}</p>
        {!!f.topics?.length && (
          <p className={cn('mt-1 text-sm', isTime ? 'text-teal-50' : 'text-ink-soft')}>To pick up: {f.topics.join(', ')}</p>
        )}
        {f.reminder === 'call' && f.channel !== 'web' && (
          <p className={cn('mt-1 text-sm', isTime ? 'text-teal-50' : 'text-ink-soft')}>
            CareerSaathi will call your registered mobile at this time.
          </p>
        )}
      </div>
      <div className="flex items-center gap-3">
        <Link to="/student/request-call" className={buttonClasses(isTime ? 'outline' : 'primary', 'md', isTime ? 'bg-white text-teal-800' : '')}>
          <Phone /> {isTime ? 'Start now' : 'Talk earlier'}
        </Link>
        <button
          type="button"
          onClick={() => cancel.mutate(f.id)}
          disabled={cancel.isPending}
          className={cn('text-sm underline-offset-2 hover:underline disabled:opacity-50', isTime ? 'text-teal-50' : 'text-ink-muted')}
        >
          Cancel
        </button>
      </div>
    </section>
  );
}
