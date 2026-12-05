import { Badge, type BadgeTone } from '@/components/ui/badge';
import type { SessionStatus } from '@/types/session';
import type { ProfileStatus } from '@/types/student';

const SESSION: Record<SessionStatus, [string, BadgeTone]> = {
  pending: ['Pending', 'neutral'],
  initiated: ['Starting', 'info'],
  connecting: ['Connecting', 'info'],
  in_progress: ['In progress', 'teal'],
  completed: ['Completed', 'ok'],
  failed: ['Failed', 'danger'],
  cancelled: ['Cancelled', 'neutral'],
};

export function SessionStatusBadge({ status }: { status: SessionStatus | string }) {
  const [label, tone] = SESSION[status as SessionStatus] ?? [status, 'neutral'];
  return <Badge tone={tone}>{label}</Badge>;
}

const PROFILE: Record<ProfileStatus, [string, BadgeTone]> = {
  completed: ['Profile complete', 'ok'],
  in_progress: ['In progress', 'amber'],
  not_started: ['Not started', 'neutral'],
};

export function ProfileStatusBadge({ status }: { status: ProfileStatus | string }) {
  const [label, tone] = PROFILE[status as ProfileStatus] ?? [status, 'neutral'];
  return <Badge tone={tone}>{label}</Badge>;
}
