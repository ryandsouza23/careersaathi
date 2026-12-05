import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  Lightbulb,
  Pencil,
  Phone,
  Settings,
} from 'lucide-react';
import { Card, IconBubble, TintCard } from '@/components/ui/card';
import { buttonClasses } from '@/components/ui/button';
import { Avatar, Progress, Skeleton } from '@/components/ui/misc';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { ErrorState, QueryState } from '@/components/shared/States';
import { MarksChart } from '@/components/profile/MarksChart';
import { PendingRequestsBox } from '@/components/sharing/Sharing';
import { UpcomingFollowUp } from '@/components/followup/UpcomingFollowUp';
import { useStudentId } from '@/hooks/useAuth';
import { useAcademicRecords, useRecommendations, useStudent, useStudentInterests } from '@/hooks/useStudents';
import { useStudentSessions } from '@/hooks/useSessions';
import { formatDate, formatTime } from '@/utils/formatDate';
import { formatDuration } from '@/utils/formatDuration';
import { firstName, formatStudentId } from '@/utils/text';
import { cn } from '@/lib/cn';

export default function StudentDashboard() {
  const studentId = useStudentId();
  const student = useStudent(studentId);
  const interests = useStudentInterests(studentId);
  const records = useAcademicRecords(studentId);
  const sessions = useStudentSessions(studentId);
  const recs = useRecommendations(studentId);

  if (student.isError) return <Card><ErrorState error={student.error} onRetry={() => student.refetch()} /></Card>;

  const s = student.data;
  const completion = s?.profileCompletion ?? (s?.profileStatus === 'completed' ? 100 : s?.profileStatus === 'in_progress' ? 50 : 0);
  const profileDone = s?.profileStatus === 'completed';
  const completed = [...(sessions.data ?? [])]
    .filter((x) => x.status === 'completed')
    .sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''));
  const lastSession = completed[0];
  const hobbies = interests.data?.hobbies?.length ? interests.data.hobbies : s?.interests ?? [];
  const nextStep = recs.data?.nextSteps?.[0];
  const pathways = recs.data?.pathways ?? [];

  return (
    <div className="grid gap-8 xl:grid-cols-[1fr_320px]">
      {/* ================= Main column ================= */}
      <div className="min-w-0 space-y-10">
        <section>
          {s ? (
            <h1 className="max-w-2xl text-4xl leading-[1.08] font-medium tracking-tight sm:text-6xl">
              Explore what you love, {firstName(s.name)}.
            </h1>
          ) : (
            <Skeleton className="h-28 max-w-xl" />
          )}
          <p className="mt-4 max-w-xl text-base text-ink-muted sm:text-lg">
            Talk about what you enjoy. CareerSaathi helps you explore — you decide.
          </p>
        </section>

        {/* Request a call */}
        <TintCard tint="navy" className="relative overflow-hidden p-7 sm:p-8">
          <div className="relative z-10 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-md">
              <p className="text-sm font-medium text-teal-300">Voice session · 10–15 minutes</p>
              <h2 className="mt-2 text-2xl font-semibold text-white sm:text-3xl">Ready for a conversation?</h2>
              <p className="mt-2 text-navy-100/80">
                {lastSession ? 'CareerSaathi remembers your last talk and will ask what has changed.' : 'A relaxed chat about what you enjoy — not a test.'}
              </p>
            </div>
            <Link to="/student/request-call" className={buttonClasses('primary', 'lg', 'h-14 rounded-full bg-teal-500 px-7 text-base hover:bg-teal-600')}>
              <Phone /> Request a Call
            </Link>
          </div>
          <div aria-hidden className="absolute -right-10 -bottom-24 size-72 rounded-full border-[44px] border-white/[0.05]" />
        </TintCard>

        {/* ---------- Follow-up booked during a call (only when there is one) ---------- */}
        <UpcomingFollowUp studentId={studentId} />

        {/* ---------- Teacher requests (only when there are some) ---------- */}
        <PendingRequestsBox studentId={studentId} />

        {/* ---------- Your conversations ---------- */}
        <section aria-labelledby="conv-heading">
          <SectionHeading
            id="conv-heading"
            title="Your conversations"
            action={
              <Link to="/student/sessions" className={LINK}>
                See all{sessions.data ? ` (${sessions.data.length})` : ''} <ArrowRight className="size-4" />
              </Link>
            }
          />
          <div className="grid gap-4 md:grid-cols-2">
            {/* Last conversation */}
            <TintCard tint="mint" className="flex min-h-48 flex-col">
              <BoxTitle icon={<CalendarClock />}>Last conversation</BoxTitle>
              {sessions.isPending ? (
                <Skeleton className="mt-4 h-14 bg-white/60" />
              ) : lastSession ? (
                <>
                  <p className="mt-4 text-base font-medium text-ink">
                    {lastSession.topics?.slice(0, 2).join(' & ') || 'Counselling session'}
                  </p>
                  <p className="mt-1 text-sm text-ink-muted">
                    {formatDate(lastSession.startedAt)} · {formatTime(lastSession.startedAt)} · {formatDuration(lastSession.duration)}
                  </p>
                  <Link to={`/student/sessions/${encodeURIComponent(lastSession.sessionId)}`} className={cn(LINK, 'mt-auto pt-4')}>
                    Read summary <ArrowRight className="size-4" />
                  </Link>
                </>
              ) : (
                <>
                  <p className="mt-4 text-base font-medium text-ink">No conversations yet</p>
                  <p className="mt-1 text-sm text-ink-muted">Your summaries will appear here.</p>
                </>
              )}
            </TintCard>

            {/* Next step */}
            <TintCard tint="amber" className="flex min-h-48 flex-col">
              <BoxTitle icon={<Lightbulb />}>Suggested next step</BoxTitle>
              {!profileDone && s ? (
                <>
                  <p className="mt-4 text-base font-medium text-ink">Finish your questionnaire</p>
                  <p className="mt-1 text-sm text-ink-muted">About 5 minutes. It makes your conversations more personal.</p>
                  <Link to="/student/interests" className={cn(LINK, 'mt-auto pt-4')}>
                    Continue <ArrowRight className="size-4" />
                  </Link>
                </>
              ) : recs.isPending ? (
                <Skeleton className="mt-4 h-14 bg-white/60" />
              ) : nextStep ? (
                <>
                  <p className="mt-4 text-base font-medium text-ink">{nextStep}</p>
                  <p className="mt-1 text-sm text-ink-muted">An idea from your last conversation, not a rule.</p>
                  <Link to="/student/journey" className={cn(LINK, 'mt-auto pt-4')}>
                    See my journey <ArrowRight className="size-4" />
                  </Link>
                </>
              ) : (
                <>
                  <p className="mt-4 text-base font-medium text-ink">Have your first conversation</p>
                  <p className="mt-1 text-sm text-ink-muted">Talk about what you enjoy and explore ideas together.</p>
                </>
              )}
            </TintCard>
          </div>
        </section>

        {/* ---------- Latest marks ---------- */}
        <section aria-labelledby="marks-heading">
          <SectionHeading id="marks-heading" title="Latest marks" action={<SourceBadge source="institution" />} />
          <Card className="p-5 sm:p-6">
            <QueryState query={records} compact loading={<Skeleton className="h-64" />}>
              {(d) => <MarksChart records={d} />}
            </QueryState>
            <p className="mt-3 text-sm text-ink-muted">Marks are context — not a limit on what you can do.</p>
          </Card>
        </section>

        {/* ---------- Careers being explored ---------- */}
        {pathways.length > 0 && (
          <section aria-labelledby="paths-heading">
            <SectionHeading
              id="paths-heading"
              title="Careers you're exploring"
              action={<SourceBadge source="ai_generated" />}
            />
            <div className="grid gap-3 sm:grid-cols-3">
              {pathways.slice(0, 3).map((p) => (
                <Link
                  key={p.id ?? p.title}
                  to="/student/journey"
                  className="group flex flex-col rounded-3xl bg-info-soft p-5 transition-shadow hover:shadow-pop"
                >
                  <span className="flex items-start justify-between gap-2 text-base font-semibold text-ink">
                    {p.title}
                    <ArrowUpRight className="size-4 shrink-0 text-ink-muted group-hover:text-teal-700" />
                  </span>
                  {p.relevantSubjects?.length ? (
                    <span className="mt-1 text-sm text-ink-muted">{p.relevantSubjects.slice(0, 3).join(' · ')}</span>
                  ) : null}
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* ================= Right profile panel ================= */}
      <aside className="space-y-4 xl:sticky xl:top-4 xl:self-start" aria-label="My profile">
        <div className="rounded-[32px] bg-mint-100/70 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink">My profile</h2>
            <Link to="/student/settings" aria-label="Settings" className="grid size-9 place-items-center rounded-full text-ink-soft hover:bg-white">
              <Settings className="size-[18px]" />
            </Link>
          </div>
          <div className="mt-2 flex flex-col items-center text-center">
            <div className="rounded-full bg-gradient-to-br from-teal-300 to-teal-600 p-1">
              <Avatar name={s?.name} className="size-20 border-4 border-mint-100 text-xl" />
            </div>
            {s ? (
              <>
                <p className="mt-3 text-xl font-semibold">{s.name}</p>
                <p className="text-sm text-ink-muted">
                  Class {s.class}{s.section ? `-${s.section}` : ''} · <span className="font-mono">{formatStudentId(s.studentId, s.institutionCode)}</span>
                </p>
              </>
            ) : (
              <Skeleton className="mt-3 h-6 w-40" />
            )}
          </div>

          <div className="mt-5 rounded-3xl bg-white p-4">
            <div className="flex items-center justify-between">
              <span className="text-base font-semibold text-ink">Profile completion</span>
              <span className="text-sm tabular-nums text-ink-muted">{completion}%</span>
            </div>
            <Progress value={completion} className="mt-2" label="Profile completion" />
            <Link to="/student/interests" className={cn(LINK, 'mt-3')}>
              <Pencil className="size-3.5" /> {profileDone ? 'Update my interests' : 'Continue questionnaire'}
            </Link>
          </div>
        </div>

        {hobbies.length === 0 && s && (
          <div className="rounded-3xl bg-white p-4 ring-1 ring-line">
            <p className="text-base font-semibold text-ink">Tell us what you enjoy</p>
            <p className="mt-1 text-sm text-ink-muted">It helps personalise each conversation.</p>
            <Link to="/student/interests" className={buttonClasses('outline', 'sm', 'mt-3 rounded-full')}>Add my interests</Link>
          </div>
        )}
      </aside>
    </div>
  );
}

/** One consistent link style across the dashboard. */
const LINK = 'inline-flex items-center gap-1 text-sm font-semibold text-teal-800 hover:underline';

/** Section heading: the biggest level after the page title. */
function SectionHeading({ id, title, action }: { id: string; title: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 id={id} className="text-2xl font-semibold tracking-tight text-ink">{title}</h2>
      {action}
    </div>
  );
}

/** Box title: one level below a section heading. */
function BoxTitle({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <IconBubble>{icon}</IconBubble>
      <h3 className="text-lg font-semibold text-ink">{children}</h3>
    </div>
  );
}
