import { CheckCircle2, CircleDashed, Clock3, Lock, Send, ShieldAlert, ShieldCheck, ShieldX, UserCheck, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { t } from '@/strings';
import type { AssessmentStatus, ConsentStatus, SheetStatus } from '@/types/admin';

/** Consent status: always text + icon, never colour alone. */
export function ConsentBadge({ status }: { status?: ConsentStatus }) {
  const s = status ?? 'not_sent';
  const map = {
    accepted: { tone: 'ok', Icon: ShieldCheck },
    sent: { tone: 'info', Icon: Send },
    declined: { tone: 'danger', Icon: ShieldX },
    not_sent: { tone: 'amber', Icon: ShieldAlert },
  } as const;
  const { tone, Icon } = map[s];
  return (
    <Badge tone={tone}>
      <Icon aria-hidden /> {t.consent.status[s]}
    </Badge>
  );
}

export function SheetStatusBadge({ status }: { status: SheetStatus }) {
  const map = {
    not_started: { tone: 'neutral', Icon: CircleDashed },
    in_progress: { tone: 'amber', Icon: Clock3 },
    submitted: { tone: 'info', Icon: Send },
    approved: { tone: 'ok', Icon: CheckCircle2 },
    locked: { tone: 'navy', Icon: Lock },
  } as const;
  const { tone, Icon } = map[status];
  return (
    <Badge tone={tone}>
      <Icon aria-hidden /> {t.marks.status[status]}
    </Badge>
  );
}

export function AssessmentBadge({ status }: { status?: AssessmentStatus | string }) {
  const map: Record<string, { tone: 'neutral' | 'amber' | 'info' | 'ok'; label: string; Icon: typeof CircleDashed }> = {
    not_assigned: { tone: 'neutral', label: 'Not assigned', Icon: XCircle },
    assigned: { tone: 'info', label: 'Assigned', Icon: Send },
    in_progress: { tone: 'amber', label: 'In progress', Icon: Clock3 },
    completed: { tone: 'ok', label: 'Completed', Icon: UserCheck },
  };
  const m = map[status ?? 'not_assigned'] ?? map.not_assigned;
  return (
    <Badge tone={m.tone}>
      <m.Icon aria-hidden /> {m.label}
    </Badge>
  );
}
