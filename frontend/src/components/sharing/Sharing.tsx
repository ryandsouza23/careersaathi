import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, FileText, Inbox, Lock, Send, UserRound, X } from 'lucide-react';
import { Card, CardBody, CardHeader, IconBubble, TintCard } from '@/components/ui/card';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Select, Textarea, ToggleChip } from '@/components/ui/form';
import { Skeleton } from '@/components/ui/misc';
import { ErrorState } from '@/components/shared/States';
import {
  useClassTeachers,
  usePendingRequests,
  useSessionShares,
  useShareMutation,
  useTeacherShares,
} from '@/hooks/useShares';
import { shareService, type ShareScope } from '@/services/shareService';
import { formatDate } from '@/utils/formatDate';
import type { RecordShare, RecordShareStatus } from '@/types/session';

/** "Summary", "Transcript" or "Summary and transcript". */
export function scopeLabel(r: ShareScope) {
  if (r.summary && r.transcript) return 'Summary and transcript';
  return r.summary ? 'Summary' : 'Transcript';
}

const STATUS: Record<RecordShareStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: 'Waiting for answer', tone: 'amber' },
  approved: { label: 'Shared', tone: 'teal' },
  declined: { label: 'Declined', tone: 'neutral' },
  revoked: { label: 'Sharing stopped', tone: 'neutral' },
  cancelled: { label: 'Request cancelled', tone: 'neutral' },
};

export function ShareStatusBadge({ status }: { status: RecordShareStatus }) {
  const s = STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

function errorText(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong. Please try again.';
}

/** Two toggle chips: Summary / Transcript (both = "Both"). */
function ScopePicker({ value, onChange }: { value: ShareScope; onChange: (v: ShareScope) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="What to share">
      <ToggleChip selected={value.summary} onToggle={() => onChange({ ...value, summary: !value.summary })}>Summary</ToggleChip>
      <ToggleChip selected={value.transcript} onToggle={() => onChange({ ...value, transcript: !value.transcript })}>Transcript</ToggleChip>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Student                                                            */
/* ------------------------------------------------------------------ */

/** Dashboard box: teacher requests waiting for the student's answer. Hidden when there are none. */
export function PendingRequestsBox({ studentId }: { studentId: string }) {
  const pending = usePendingRequests(studentId);
  if (!pending.data?.length) return null;
  return (
    <section aria-labelledby="requests-heading">
      <h2 id="requests-heading" className="mb-4 text-2xl font-semibold tracking-tight text-ink">Requests from your teachers</h2>
      <TintCard tint="mint" className="space-y-4">
        {pending.data.map((r) => (
          <RequestRow key={r.id} request={r} showSessionLink />
        ))}
      </TintCard>
    </section>
  );
}

/** One teacher request with Share / Don't share buttons. */
function RequestRow({ request: r, showSessionLink }: { request: RecordShare; showSessionLink?: boolean }) {
  const respond = useShareMutation((approve: boolean) => shareService.respond(r.id, approve));
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-line sm:p-5">
      <div className="flex items-start gap-3">
        <IconBubble className="bg-amber-soft text-amber-ink"><UserRound /></IconBubble>
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-ink">
            {r.teacherName ?? 'Your teacher'} asked to see your {scopeLabel(r).toLowerCase()}
          </p>
          <p className="mt-0.5 text-sm text-ink-muted">
            {showSessionLink ? (
              <Link className="font-medium text-teal-800 hover:underline" to={`/student/sessions/${encodeURIComponent(r.sessionId)}`}>
                Open this conversation
              </Link>
            ) : (
              'For this conversation'
            )}
            {r.createdAt ? ` · asked ${formatDate(r.createdAt)}` : ''}
          </p>
          {r.reason && <p className="mt-2 rounded-xl bg-canvas px-3 py-2 text-sm text-ink">“{r.reason}”</p>}
          <p className="mt-2 text-sm text-ink-muted">It's your choice. You can stop sharing later.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" loading={respond.isPending && respond.variables === true} disabled={respond.isPending} onClick={() => respond.mutate(true)}>
              <Check /> Share
            </Button>
            <Button size="sm" variant="outline" loading={respond.isPending && respond.variables === false} disabled={respond.isPending} onClick={() => respond.mutate(false)}>
              <X /> Don't share
            </Button>
          </div>
          {respond.isError && <p role="alert" className="mt-2 text-sm text-danger-ink">{errorText(respond.error)}</p>}
        </div>
      </div>
    </div>
  );
}

/** Student session page: who can see this conversation, with Stop sharing and Send to a teacher. */
export function StudentSharingCard({ sessionId, studentId, completed }: { sessionId: string; studentId: string; completed: boolean }) {
  const shares = useSessionShares(sessionId, completed);
  const [open, setOpen] = useState(false);
  const stop = useShareMutation((id: string) => shareService.withdraw(id));

  if (!completed) return null;
  const pending = shares.data?.filter((r) => r.status === 'pending') ?? [];
  const active = shares.data?.filter((r) => r.status === 'approved') ?? [];
  const past = shares.data?.filter((r) => !['pending', 'approved'].includes(r.status)) ?? [];

  return (
    <Card className="mb-6">
      <CardHeader
        icon={<Send />}
        title="Shared with your teachers"
        description="Only teachers you choose can see this conversation."
        action={<Button size="sm" onClick={() => setOpen(true)}><Send /> Send to a teacher</Button>}
      />
      <CardBody className="space-y-3">
        {shares.isPending ? (
          <Skeleton className="h-14" />
        ) : shares.isError ? (
          <ErrorState error={shares.error} onRetry={() => shares.refetch()} />
        ) : !shares.data.length ? (
          <p className="flex items-center gap-2 text-sm text-ink-muted"><Lock className="size-4" /> Not shared with any teacher.</p>
        ) : (
          <>
            {pending.map((r) => <RequestRow key={r.id} request={r} />)}
            {active.map((r) => (
              <ShareLine key={r.id} share={r}>
                <Button size="sm" variant="outline" loading={stop.isPending && stop.variables === r.id} disabled={stop.isPending} onClick={() => stop.mutate(r.id)}>
                  Stop sharing
                </Button>
              </ShareLine>
            ))}
            {past.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-ink-muted">Earlier ({past.length})</summary>
                <div className="mt-2 space-y-2">{past.map((r) => <ShareLine key={r.id} share={r} />)}</div>
              </details>
            )}
            {stop.isError && <p role="alert" className="text-sm text-danger-ink">{errorText(stop.error)}</p>}
          </>
        )}
      </CardBody>
      <SendToTeacherDialog open={open} onClose={() => setOpen(false)} sessionId={sessionId} studentId={studentId} />
    </Card>
  );
}

function ShareLine({ share: r, children }: { share: RecordShare; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl p-3 ring-1 ring-line">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-ink">{r.teacherName ?? 'Teacher'}</p>
        <p className="text-sm text-ink-muted">
          {scopeLabel(r)} · {r.origin === 'student_share' ? 'you sent it' : 'they asked'}
          {r.respondedAt || r.createdAt ? ` · ${formatDate(r.respondedAt ?? r.createdAt)}` : ''}
        </p>
      </div>
      <ShareStatusBadge status={r.status} />
      {children}
    </div>
  );
}

function SendToTeacherDialog({ open, onClose, sessionId, studentId }: { open: boolean; onClose: () => void; sessionId: string; studentId: string }) {
  const teachers = useClassTeachers(open ? studentId : undefined);
  const [teacherId, setTeacherId] = useState('');
  const [scope, setScope] = useState<ShareScope>({ summary: true, transcript: false });
  const send = useShareMutation((input: ShareScope & { teacherId: string }) => shareService.share(sessionId, input));
  const chosen = teacherId || teachers.data?.[0]?.id || '';

  const close = () => {
    send.reset();
    onClose();
  };

  return (
    <Dialog open={open} onClose={close} title="Send to a teacher" description="Choose a class teacher and what they can see.">
      {send.isSuccess ? (
        <div className="space-y-4">
          <p className="flex items-center gap-2 text-ink"><Check className="size-5 text-teal-700" /> Sent. You can stop sharing at any time.</p>
          <Button onClick={close}>Done</Button>
        </div>
      ) : teachers.isPending ? (
        <Skeleton className="h-24" />
      ) : teachers.isError ? (
        <ErrorState error={teachers.error} onRetry={() => teachers.refetch()} />
      ) : !teachers.data.length ? (
        <p className="text-sm text-ink-muted">No class teacher is set up for your class yet. Ask your school to add one.</p>
      ) : (
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate({ teacherId: chosen, ...scope });
          }}
        >
          <Field label="Teacher" htmlFor="share-teacher">
            <Select id="share-teacher" value={chosen} onChange={(e) => setTeacherId(e.target.value)}>
              {teachers.data.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
          <Field label="What to share" hint="The summary leaves out your private reflections.">
            <ScopePicker value={scope} onChange={setScope} />
          </Field>
          {send.isError && <p role="alert" className="text-sm text-danger-ink">{errorText(send.error)}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
            <Button type="submit" loading={send.isPending} disabled={!scope.summary && !scope.transcript}><Send /> Send</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Staff                                                              */
/* ------------------------------------------------------------------ */

/**
 * Staff session page: a class teacher can ask the student for the summary, transcript or both,
 * and see the state of their own requests. Other staff are told who can ask.
 */
export function TeacherRequestCard({
  sessionId,
  studentId,
  userId,
  completed,
}: {
  sessionId: string;
  studentId: string;
  userId?: string;
  completed: boolean;
}) {
  const teachers = useClassTeachers(studentId);
  const isClassTeacher = !!userId && !!teachers.data?.some((t) => t.id === userId);
  const shares = useSessionShares(sessionId, isClassTeacher && completed);
  const [open, setOpen] = useState(false);
  const cancel = useShareMutation((id: string) => shareService.withdraw(id));

  if (!completed || teachers.isPending) return null;
  if (!isClassTeacher) {
    return (
      <p className="mb-6 flex items-center gap-2 text-sm text-ink-muted">
        <Lock className="size-4" /> Only the student's class teacher can ask to see this conversation.
      </p>
    );
  }

  const mine = shares.data ?? [];
  const pending = mine.find((r) => r.status === 'pending');
  const approved = mine.filter((r) => r.status === 'approved');
  const latest = mine[0];

  return (
    <Card className="mb-6">
      <CardHeader
        icon={<Inbox />}
        title="Ask the student to share"
        description="The student decides. Nothing is visible until they agree."
        action={
          !pending && (
            <Button size="sm" onClick={() => setOpen(true)}>
              <FileText /> Request
            </Button>
          )
        }
      />
      <CardBody className="space-y-3">
        {shares.isPending ? (
          <Skeleton className="h-12" />
        ) : pending ? (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl p-3 ring-1 ring-line">
            <p className="min-w-0 flex-1 text-sm text-ink">
              You asked for the <strong>{scopeLabel(pending).toLowerCase()}</strong> on {formatDate(pending.createdAt)}.
            </p>
            <ShareStatusBadge status="pending" />
            <Button size="sm" variant="outline" loading={cancel.isPending} onClick={() => cancel.mutate(pending.id)}>Cancel request</Button>
          </div>
        ) : approved.length ? (
          <p className="text-sm text-ink">
            <Badge tone="teal">Shared</Badge>{' '}
            You can see the {scopeLabel({ summary: approved.some((r) => r.summary), transcript: approved.some((r) => r.transcript) }).toLowerCase()} below.
          </p>
        ) : latest ? (
          <p className="text-sm text-ink-muted">Your last request ({scopeLabel(latest).toLowerCase()}): <ShareStatusBadge status={latest.status} /></p>
        ) : (
          <p className="text-sm text-ink-muted">You haven't asked for this conversation yet.</p>
        )}
        {cancel.isError && <p role="alert" className="text-sm text-danger-ink">{errorText(cancel.error)}</p>}
      </CardBody>
      <RequestDialog open={open} onClose={() => setOpen(false)} sessionId={sessionId} />
    </Card>
  );
}

function RequestDialog({ open, onClose, sessionId }: { open: boolean; onClose: () => void; sessionId: string }) {
  const [scope, setScope] = useState<ShareScope>({ summary: true, transcript: false });
  const [reason, setReason] = useState('');
  const send = useShareMutation((input: ShareScope & { reason?: string }) => shareService.request(sessionId, input));
  const close = () => {
    send.reset();
    onClose();
  };
  return (
    <Dialog open={open} onClose={close} title="Request from the student" description="The student will see your request and can say yes or no.">
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate({ ...scope, reason: reason.trim() || undefined }, { onSuccess: close });
        }}
      >
        <Field label="What you'd like to see">
          <ScopePicker value={scope} onChange={setScope} />
        </Field>
        <Field label="Why (shown to the student)" htmlFor="req-reason" optional hint={`${reason.length}/300`}>
          <Textarea id="req-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. To help plan subject choices for next year" />
        </Field>
        {send.isError && <p role="alert" className="text-sm text-danger-ink">{errorText(send.error)}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
          <Button type="submit" loading={send.isPending} disabled={!scope.summary && !scope.transcript}>Send request</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Staff dashboard (teachers only): conversations students have shared with you, and your open requests. */
export function TeacherSharesCard() {
  const q = useTeacherShares();
  const items = (q.data ?? []).filter((r) => r.status === 'approved' || r.status === 'pending').slice(0, 8);
  return (
    <Card>
      <CardHeader icon={<Inbox />} title="Shared with you" description="Conversations your students chose to share, and requests waiting for an answer." />
      <CardBody className="space-y-2 pt-3">
        {q.isPending ? (
          <Skeleton className="h-14" />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : !items.length ? (
          <p className="text-sm text-ink-muted">Nothing shared with you yet. Open a session to ask the student.</p>
        ) : (
          items.map((r) => (
            <Link
              key={r.id}
              to={`/institution/sessions/${encodeURIComponent(r.sessionId)}`}
              className="flex flex-wrap items-center gap-3 rounded-2xl p-3 ring-1 ring-line transition-shadow hover:shadow-pop"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">
                  {r.studentName ?? r.studentId}
                  {r.studentClass ? <span className="font-normal text-ink-muted"> · Class {r.studentClass}</span> : null}
                </p>
                <p className="text-sm text-ink-muted">
                  {scopeLabel(r)} · {r.origin === 'student_share' ? 'sent by the student' : 'you asked'} · {formatDate(r.respondedAt ?? r.createdAt)}
                </p>
              </div>
              <ShareStatusBadge status={r.status} />
            </Link>
          ))
        )}
      </CardBody>
    </Card>
  );
}
