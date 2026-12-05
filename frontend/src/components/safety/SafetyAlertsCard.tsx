import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Check, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { safetyService, type SafetyAlert } from '@/services/safetyService';
import { cn } from '@/lib/cn';

const LABELS: Record<SafetyAlert['category'], string> = {
  harmful_request: 'Asked for harmful information',
  profanity: 'Bad language',
  misuse: 'Disruptive behaviour',
  jailbreak: 'Tried to break the AI’s rules',
  distress: 'Showed distress',
  self_harm: 'Possible self-harm risk',
  abuse: 'Mentioned abuse or bullying',
  personal_data: 'Shared personal details',
  other: 'Other concern',
};
const SOURCE: Record<SafetyAlert['source'], string> = {
  agent: 'flagged by CareerSaathi during the call',
  live_filter: 'word check during the call',
  post_call_review: 'safety review after the call',
};
const fmt = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/**
 * Safety alerts for the school admin: category, severity and time only, never the conversation.
 * High-severity wellbeing alerts (self-harm, abuse, distress) need a person to follow up.
 */
export function SafetyAlertsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['institution', 'safety-events'], queryFn: safetyService.list, refetchInterval: 30_000 });
  const review = useMutation({
    mutationFn: (id: string) => safetyService.review(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['institution', 'safety-events'] }),
  });
  const open = (q.data?.items ?? []).filter((a) => a.status === 'open');

  return (
    <Card className={cn('overflow-hidden', q.data?.openHigh ? 'ring-2 ring-danger-ink/40' : '')}>
      <CardHeader
        icon={q.data?.open ? <ShieldAlert /> : <ShieldCheck />}
        title="Safety alerts"
        description="Category, severity and time only. Conversations stay private to the student."
        action={
          q.data && (
            <span className={cn('rounded-full px-2.5 py-1 text-xs font-medium', q.data.openHigh ? 'bg-danger-soft text-danger-ink' : q.data.open ? 'bg-amber-soft text-amber-ink' : 'bg-ok-soft text-ok-ink')}>
              {q.data.open ? `${q.data.open} open${q.data.openHigh ? ` · ${q.data.openHigh} high` : ''}` : 'All clear'}
            </span>
          )
        }
      />
      <div className="px-5 pb-5">
        {q.isPending ? (
          <Skeleton className="h-16" />
        ) : !open.length ? (
          <p className="text-sm text-ink-muted">No open alerts. CareerSaathi flags harmful requests, bad language and signs of distress here.</p>
        ) : (
          <ul className="divide-y divide-line/70">
            {open.slice(0, 8).map((a) => (
              <li key={a.id} className="flex items-start gap-3 py-3">
                <span
                  className={cn(
                    'mt-1 size-2.5 shrink-0 rounded-full',
                    a.severity === 'high' ? 'bg-danger-ink' : a.severity === 'medium' ? 'bg-amber-ink' : 'bg-ink-muted',
                  )}
                  aria-label={`${a.severity} severity`}
                />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {a.agentSlip ? 'The AI did not follow its rules' : LABELS[a.category]}
                    {a.severity === 'high' && <span className="ml-2 rounded bg-danger-soft px-1.5 py-0.5 text-xs text-danger-ink">High — please follow up</span>}
                  </p>
                  <p className="text-sm text-ink-muted">
                    {a.agentSlip ? (
                      <span className="inline-flex items-center gap-1"><Bot className="size-3.5" /> For the CareerSaathi team to improve</span>
                    ) : (
                      <>{a.studentName ?? 'Unverified phone caller'}{a.studentClass ? ` · Class ${a.studentClass}` : ''}</>
                    )}
                    {' · '}{fmt(a.createdAt)} · {SOURCE[a.source]}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => review.mutate(a.id)}
                  disabled={review.isPending}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-teal-700 ring-1 ring-line hover:bg-mint-50 disabled:opacity-50"
                >
                  <Check className="size-4" /> Mark reviewed
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
