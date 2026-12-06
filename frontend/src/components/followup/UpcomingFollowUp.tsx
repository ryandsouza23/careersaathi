import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, Phone, PhoneIncoming } from 'lucide-react';
import { buttonClasses } from '@/components/ui/button';
import { followUpService } from '@/services/followUpService';
import { cn } from '@/lib/cn';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "6 days, 10 hours, 15 minutes" (under an hour: "12 minutes, 30 seconds"). */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return [plural(days, 'day'), plural(hours, 'hour'), plural(minutes, 'minute')].join(', ');
  if (hours > 0) return [plural(hours, 'hour'), plural(minutes, 'minute')].join(', ');
  return minutes > 0 ? `${plural(minutes, 'minute')}, ${plural(seconds, 'second')}` : plural(seconds, 'second');
}

/** Current time, refreshed every second (every 30 s when the time is far away). */
function useNow(fast: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), fast ? 1000 : 30_000);
    return () => clearInterval(t);
  }, [fast]);
  return now;
}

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
    // Near the booked time, refresh often so the card clears once the call has happened.
    refetchInterval: (query) => {
      const at = query.state.data?.upcoming?.scheduledFor;
      return at && Math.abs(Date.parse(at) - Date.now()) < 30 * 60_000 ? 15_000 : 60_000;
    },
  });
  const cancel = useMutation({
    mutationFn: (id: string) => followUpService.cancel(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['students', studentId, 'follow-ups'] }),
  });
  const callMe = useMutation({ mutationFn: (id: string) => followUpService.callMe(id) });
  const f = q.data?.upcoming;
  const msLeft = f ? Date.parse(f.scheduledFor) - Date.now() : Infinity;
  const now = useNow(msLeft < 3_600_000);
  if (!f) return null;

  const left = Date.parse(f.scheduledFor) - now;
  const isTime = left <= 15 * 60_000;
  const due = left <= 0;
  const willCall = f.reminder === 'call';
  const headline = due
    ? willCall
      ? 'CareerSaathi is calling your phone now'
      : 'It is time for your follow-up'
    : `In ${formatCountdown(left)}`;

  return (
    <section
      aria-label="Upcoming follow-up"
      className={cn('flex flex-col gap-4 rounded-3xl p-5 ring-1 sm:flex-row sm:items-center sm:p-6', isTime ? 'bg-teal-600 text-white ring-teal-600' : 'bg-mint-100 ring-teal-300')}
    >
      <span className={cn('grid size-12 shrink-0 place-items-center rounded-2xl', isTime ? 'bg-white/15' : 'bg-white text-teal-700')}>
        {due && willCall ? <PhoneIncoming className="size-6 animate-pulse" aria-hidden /> : <CalendarCheck className="size-6" aria-hidden />}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-medium', isTime ? 'text-teal-50' : 'text-teal-800')}>Follow-up booked with CareerSaathi</p>
        <p className="mt-0.5 text-lg font-semibold" aria-live="polite">{headline}</p>
        <p className={cn('text-sm', isTime ? 'text-teal-50' : 'text-ink-soft')}>{f.whenText}</p>
        {!!f.topics?.length && (
          <p className={cn('mt-1 text-sm', isTime ? 'text-teal-50' : 'text-ink-soft')}>To pick up: {f.topics.join(', ')}</p>
        )}
        {willCall && (
          <p className={cn('mt-1 text-sm', isTime ? 'text-teal-50' : 'text-ink-soft')}>
            {callMe.isSuccess
              ? 'Calling your registered mobile now. Pick up when it rings.'
              : due
                ? 'Pick up when your registered mobile rings. No call yet? Tap "Call my phone now".'
                : 'CareerSaathi will call your registered mobile at this time.'}
          </p>
        )}
        {callMe.isError && (
          <p role="alert" className="mt-2 rounded-xl bg-white/90 px-3 py-2 text-sm font-medium text-red-700">
            {callMe.error instanceof Error ? callMe.error.message : 'Could not place the call.'}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {due && willCall && (
          <button
            type="button"
            onClick={() => callMe.mutate(f.id)}
            disabled={callMe.isPending}
            className={buttonClasses('outline', 'md', 'bg-white text-teal-800')}
          >
            <PhoneIncoming /> {callMe.isPending ? 'Calling…' : 'Call my phone now'}
          </button>
        )}
        <Link to="/student/request-call" className={buttonClasses(isTime ? 'outline' : 'primary', 'md', isTime ? (due && willCall ? 'border-white/60 bg-transparent text-white' : 'bg-white text-teal-800') : '')}>
          <Phone /> {due && willCall ? 'Talk in the browser instead' : isTime ? 'Start now' : 'Talk earlier'}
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
