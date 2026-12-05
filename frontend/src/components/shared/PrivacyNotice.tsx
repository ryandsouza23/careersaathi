import { ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Plain-language notice about what is stored and who can see it. */
export function PrivacyNotice({ audience, className }: { audience: 'student' | 'institution'; className?: string }) {
  return (
    <div className={cn('flex gap-3 rounded-xl border border-mint-200 bg-mint-50 p-4 text-sm', className)}>
      <ShieldCheck className="mt-0.5 size-5 shrink-0 text-teal-700" aria-hidden />
      {audience === 'student' ? (
        <div className="space-y-1 text-ink-soft">
          <p className="font-medium text-ink">Your conversations belong to you</p>
          <p>
            CareerSaathi saves your answers, session summaries and transcripts so it can remember what you talked about.
            You can always see them here. Your school sees session dates, duration and only the summaries you choose to
            share — not your full transcript or private reflections.
          </p>
        </div>
      ) : (
        <div className="space-y-1 text-ink-soft">
          <p className="font-medium text-ink">What institution staff can see</p>
          <p>
            You can see academic records, session dates and durations, and summaries students have shared. Full transcripts
            and private reflections stay private to the student unless they explicitly authorise access.
          </p>
        </div>
      )}
    </div>
  );
}
