import { Link, useParams } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/card';
import { KeyValue, Skeleton } from '@/components/ui/misc';
import { SessionStatusBadge } from '@/components/shared/StatusBadge';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { SessionSummaryView } from '@/components/session/SessionSummaryView';
import { useSession, useSessionSummary } from '@/hooks/useSessions';
import { ApiError } from '@/services/api';
import { formatDateTime } from '@/utils/formatDate';
import { formatDuration } from '@/utils/formatDuration';

/** Institution view of one session: metadata + shared summary only. No transcript. */
export default function InstitutionSessionDetail() {
  const { sessionId = '' } = useParams();
  const meta = useSession(sessionId);
  const summary = useSessionSummary(sessionId, meta.data?.status === 'completed');
  const back = { to: '/institution/sessions', label: 'All sessions' };

  if (meta.isError) {
    return (
      <>
        <PageHeader title="Session" back={back} />
        <Card><ErrorState error={meta.error} onRetry={() => meta.refetch()} /></Card>
      </>
    );
  }

  const s = meta.data;
  const notShared =
    summary.error instanceof ApiError && (summary.error.isForbidden || summary.error.code === 'SUMMARY_NOT_SHARED');
  const notReady = summary.error instanceof ApiError && summary.error.isNotFound;

  return (
    <>
      <PageHeader
        back={back}
        title={s ? `Session with ${s.studentName ?? s.studentId}` : <Skeleton className="h-8 w-64" />}
        description={s ? formatDateTime(s.startedAt) : undefined}
      />
      <Card className="mb-6">
        <CardBody>
          {s ? (
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <KeyValue label="Student">
                <Link className="text-teal-700 hover:underline" to={`/institution/students/${encodeURIComponent(s.studentId)}`}>{s.studentName ?? s.studentId}</Link>
              </KeyValue>
              <KeyValue label="Duration">{formatDuration(s.duration)}</KeyValue>
              <KeyValue label="Channel">{s.channel === 'phone' ? 'Phone call' : 'Web voice call'}</KeyValue>
              <div>
                <dt className="text-xs font-medium tracking-wide text-ink-muted uppercase">Status</dt>
                <dd className="mt-1"><SessionStatusBadge status={s.status} /></dd>
              </div>
            </dl>
          ) : (
            <LoadingBlock rows={2} className="p-0" />
          )}
        </CardBody>
      </Card>

      {s && s.status !== 'completed' ? (
        <Card><EmptyState title="No summary yet" description="A summary is available after the session has ended." /></Card>
      ) : summary.isPending ? (
        <Card><LoadingBlock rows={5} /></Card>
      ) : notShared ? (
        <Card>
          <EmptyState
            icon={<Lock />}
            title="Summary not shared"
            description="The student has kept this session's summary private. You can still see the date, duration and status."
          />
        </Card>
      ) : notReady ? (
        <Card><EmptyState title="Summary not ready yet" description="It will appear here once it has been generated." /></Card>
      ) : summary.isError ? (
        <Card><ErrorState error={summary.error} onRetry={() => summary.refetch()} /></Card>
      ) : (
        <>
          <SessionSummaryView summary={summary.data} audience="institution" />
          <p className="mt-6 flex items-center gap-2 text-sm text-ink-muted">
            <Lock className="size-4" /> The full transcript and private reflections are visible only to the student.
          </p>
        </>
      )}
    </>
  );
}
