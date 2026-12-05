import { Link, useParams } from 'react-router-dom';
import { FileText, Lock } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { KeyValue, Skeleton } from '@/components/ui/misc';
import { SessionStatusBadge } from '@/components/shared/StatusBadge';
import { EmptyState, ErrorState, LoadingBlock, QueryState } from '@/components/shared/States';
import { SessionSummaryView } from '@/components/session/SessionSummaryView';
import { StaticTranscript } from '@/components/transcript/StaticTranscript';
import { TeacherRequestCard } from '@/components/sharing/Sharing';
import { useAuth } from '@/hooks/useAuth';
import { useSession, useSessionSummary, useSessionTranscript } from '@/hooks/useSessions';
import { useSessionShares } from '@/hooks/useShares';
import { ApiError } from '@/services/api';
import { formatDateTime } from '@/utils/formatDate';
import { formatDuration } from '@/utils/formatDuration';

/**
 * Staff view of one session: metadata + the summary if shared. The transcript appears only for a
 * class teacher the student has shared it with (the backend enforces this).
 */
export default function InstitutionSessionDetail() {
  const { sessionId = '' } = useParams();
  const meta = useSession(sessionId);
  const summary = useSessionSummary(sessionId, meta.data?.status === 'completed');
  const back = { to: '/institution/sessions', label: 'All sessions' };
  const { user } = useAuth();
  const completed = meta.data?.status === 'completed';
  const shares = useSessionShares(sessionId, completed && user?.role === 'instructor');
  const canReadTranscript = !!shares.data?.some((r) => r.status === 'approved' && r.transcript);
  const transcript = useSessionTranscript(sessionId, canReadTranscript);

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

      {s && <TeacherRequestCard sessionId={sessionId} studentId={s.studentId} userId={user?.id} completed={s.status === 'completed'} />}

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
          {!canReadTranscript && (
            <p className="mt-6 flex items-center gap-2 text-sm text-ink-muted">
              <Lock className="size-4" /> The full transcript and private reflections are visible only to the student.
            </p>
          )}
        </>
      )}

      {canReadTranscript && (
        <Card className="mt-6">
          <CardHeader icon={<FileText />} title="Transcript" description="Shared with you by the student. Please keep it confidential." />
          <CardBody>
            <QueryState query={transcript} isEmpty={(d) => !d.messages.length} empty={<EmptyState title="No transcript available" description="A transcript wasn't recorded for this session." />}>
              {(d) => <StaticTranscript messages={d.messages} studentLabel={s?.studentName ?? 'Student'} />}
            </QueryState>
          </CardBody>
        </Card>
      )}
    </>
  );
}
