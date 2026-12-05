import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { FileText, Lock, Share2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { KeyValue, Skeleton } from '@/components/ui/misc';
import { Tabs } from '@/components/ui/tabs';
import { SessionStatusBadge } from '@/components/shared/StatusBadge';
import { EmptyState, ErrorState, LoadingBlock, QueryState } from '@/components/shared/States';
import { SessionSummaryView } from '@/components/session/SessionSummaryView';
import { StaticTranscript } from '@/components/transcript/StaticTranscript';
import { StudentSharingCard } from '@/components/sharing/Sharing';
import { useSessionShares } from '@/hooks/useShares';
import { useSession, useSessionSummary, useSessionTranscript } from '@/hooks/useSessions';
import { ApiError } from '@/services/api';
import { formatDateTime } from '@/utils/formatDate';
import { formatDuration } from '@/utils/formatDuration';

export default function StudentSessionDetail() {
  const { sessionId = '' } = useParams();
  const [tab, setTab] = useState<'summary' | 'transcript'>('summary');
  const meta = useSession(sessionId);
  const summary = useSessionSummary(sessionId);
  const transcript = useSessionTranscript(sessionId, tab === 'transcript');
  const back = { to: '/student/sessions', label: 'Session history' };
  const shares = useSessionShares(sessionId, meta.data?.status === 'completed');
  const transcriptSharedWith = (shares.data ?? []).filter((r) => r.status === 'approved' && r.transcript).map((r) => r.teacherName ?? 'a teacher');

  if (meta.isError) {
    return (
      <>
        <PageHeader title="Session" back={back} />
        <Card><ErrorState error={meta.error} onRetry={() => meta.refetch()} /></Card>
      </>
    );
  }
  const s = meta.data;
  const notReady = summary.error instanceof ApiError && summary.error.isNotFound;

  return (
    <>
      <PageHeader
        back={back}
        title={s ? 'Session summary' : <Skeleton className="h-9 w-64" />}
        description={s ? formatDateTime(s.startedAt) : undefined}
      />
      <Card className="mb-6">
        <CardBody>
          {s ? (
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <KeyValue label="Date">{formatDateTime(s.startedAt)}</KeyValue>
              <KeyValue label="Duration">{formatDuration(s.duration)}</KeyValue>
              <div>
                <dt className="text-xs font-medium tracking-wide text-ink-muted uppercase">Status</dt>
                <dd className="mt-1"><SessionStatusBadge status={s.status} /></dd>
              </div>
              <div>
                <dt className="text-xs font-medium tracking-wide text-ink-muted uppercase">Shared with school</dt>
                <dd className="mt-1">
                  {s.summaryShared ? <Badge tone="teal"><Share2 /> Summary shared</Badge> : <Badge><Lock /> Private</Badge>}
                </dd>
              </div>
            </dl>
          ) : (
            <LoadingBlock rows={2} className="p-0" />
          )}
        </CardBody>
      </Card>

      {s && <StudentSharingCard sessionId={sessionId} studentId={s.studentId} completed={s.status === 'completed'} />}

      <Tabs
        className="mb-6"
        value={tab}
        onChange={(t) => setTab(t as 'summary' | 'transcript')}
        items={[{ id: 'summary', label: 'Summary' }, { id: 'transcript', label: 'Transcript' }]}
      />

      {tab === 'summary' &&
        (summary.isPending ? (
          <Card><LoadingBlock rows={6} /></Card>
        ) : notReady ? (
          <Card><EmptyState title="Summary not ready yet" description="It's usually ready a minute or two after the call ends." /></Card>
        ) : summary.isError ? (
          <Card><ErrorState error={summary.error} onRetry={() => summary.refetch()} /></Card>
        ) : (
          <SessionSummaryView summary={summary.data} audience="student" />
        ))}

      {tab === 'transcript' && (
        <Card>
          <CardHeader
            icon={<FileText />}
            title="Transcript"
            description={
              <span className="inline-flex items-center gap-1.5">
                <Lock className="size-3.5" />
                {transcriptSharedWith.length ? `You and ${transcriptSharedWith.join(', ')} can see this.` : 'Only you can see this.'}
              </span>
            }
            action={
              transcript.data?.kind === 'post_call' ? <Badge tone="info">Post-call transcript</Badge> : transcript.data ? <Badge tone="teal">Captured live</Badge> : null
            }
          />
          <CardBody>
            <QueryState query={transcript} isEmpty={(d) => !d.messages.length} empty={<EmptyState title="No transcript available" description="A transcript wasn't recorded for this session." />}>
              {(d) => <StaticTranscript messages={d.messages} studentLabel="You" />}
            </QueryState>
          </CardBody>
        </Card>
      )}
    </>
  );
}
