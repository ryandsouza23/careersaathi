import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpenCheck,
  CalendarClock,
  Compass,
  Heart,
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
import { useStudentId } from '@/hooks/useAuth';
import { useAcademicRecords, useRecommendations, useStudent, useStudentInterests } from '@/hooks/useStudents';
import { useStudentSessions } from '@/hooks/useSessions';
import { formatDate, formatTime } from '@/utils/formatDate';
import { formatDuration } from '@/utils/formatDuration';
import { firstName, formatStudentId } from '@/utils/text';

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
    <div className="grid gap-8 xl:grid-cols-[1fr_340px]">
      {/* ================= Main column ================= */}
      <div className="min-w-0 space-y-8">
        <section>
          {s ? (
            <h1 className="max-w-2xl text-4xl leading-[1.08] font-medium tracking-tight sm:text-6xl">
              Explore what you love, {firstName(s.name)}.
            </h1>
          ) : (
            <Skeleton className="h-28 max-w-xl" />
          )}
          <p className="mt-4 max-w-xl text-base text-ink-muted sm:text-lg">
            Your personal guidance space. Talk through your interests whenever you're ready — CareerSaathi helps you explore,
            you decide.
          </p>
          {hobbies.length > 0 && (
            <div className="mt-6 flex flex-wrap gap-2" aria-label="Your interests">
              {hobbies.map((h) => (
                <span key={h} className="inline-flex h-11 items-center gap-2 rounded-full bg-white pr-4 pl-1.5 text-sm font-medium ring-1 ring-line">
                  <span className="grid size-8 place-items-center rounded-full bg-mint-100 text-teal-700"><Heart className="size-3.5" /></span>
                  {h}
                </span>
              ))}
            </div>
          )}
        </section>

        {/* Request a call */}
        <TintCard tint="navy" className="relative overflow-hidden p-7 sm:p-8">
          <div className="relative z-10 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-md">
              <p className="text-sm font-medium text-teal-300">Voice session · about 10–15 minutes</p>
              <h2 className="mt-2 text-2xl font-medium text-white sm:text-3xl">Ready for a conversation?</h2>
              <p className="mt-2 text-navy-100/80">
                {lastSession
                  ? 'CareerSaathi remembers what you talked about last time and will ask what has changed.'
                  : "It's a relaxed chat about what you enjoy — not a test."}
              </p>
            </div>
            <Link to="/student/request-call" className={buttonClasses('primary', 'lg', 'h-14 rounded-full bg-teal-500 px-7 text-base hover:bg-teal-600')}>
              <Phone /> Request a Call
            </Link>
          </div>
          <div aria-hidden className="absolute -right-10 -bottom-24 size-72 rounded-full border-[44px] border-white/[0.05]" />
        </TintCard>

        <div>
          <h2 className="mb-4 text-sm font-medium text-ink-muted">Your journey so far</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {/* Last conversation */}
            <TintCard tint="mint" className="flex min-h-52 flex-col">
              <div className="flex items-center gap-3">
                <IconBubble><CalendarClock /></IconBubble>
                <span className="text-sm font-medium text-ink-soft">Last conversation</span>
              </div>
              {sessions.isPending ? (
                <Skeleton className="mt-6 h-16 bg-white/60" />
              ) : lastSession ? (
                <>
                  <p className="mt-5 text-xl font-medium">
                    {lastSession.topics?.slice(0, 2).join(' & ') || 'Counselling session'}
                  </p>
                  <p className="mt-1 text-sm text-ink-soft">
                    {formatDate(lastSession.startedAt)} · {formatTime(lastSession.startedAt)} · {formatDuration(lastSession.duration)}
                  </p>
                  <Link to={`/student/sessions/${encodeURIComponent(lastSession.sessionId)}`} className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-semibold text-teal-800 hover:underline">
                    Read summary <ArrowRight className="size-4" />
                  </Link>
                </>
              ) : (
                <>
                  <p className="mt-5 text-xl font-medium">No conversations yet</p>
                  <p className="mt-1 text-sm text-ink-soft">Your sessions and summaries will appear here.</p>
                </>
              )}
            </TintCard>

            {/* Next step */}
            <TintCard tint="amber" className="flex min-h-52 flex-col">
              <div className="flex items-center gap-3">
                <IconBubble><Lightbulb /></IconBubble>
                <span className="text-sm font-medium text-ink-soft">Suggested next step</span>
              </div>
              {!profileDone && s ? (
                <>
                  <p className="mt-5 text-xl font-medium">Finish your questionnaire</p>
                  <p className="mt-1 text-sm text-ink-soft">About 5 minutes. It makes your conversations much more personal.</p>
                  <Link to="/student/interests" className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-semibold text-amber-ink hover:underline">
                    Continue <ArrowRight className="size-4" />
                  </Link>
                </>
              ) : recs.isPending ? (
                <Skeleton className="mt-6 h-16 bg-white/60" />
              ) : nextStep ? (
                <>
                  <p className="mt-5 text-xl font-medium">{nextStep}</p>
                  <p className="mt-1 text-sm text-ink-soft">A suggestion from your last conversation — not a requirement.</p>
                  <Link to="/student/journey" className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-semibold text-amber-ink hover:underline">
                    See my journey <ArrowRight className="size-4" />
                  </Link>
                </>
              ) : (
                <>
                  <p className="mt-5 text-xl font-medium">Have your first conversation</p>
                  <p className="mt-1 text-sm text-ink-soft">Talk about what you enjoy and explore possibilities together.</p>
                </>
              )}
            </TintCard>

            {/* Pathways being explored */}
            {pathways.length > 0 && (
              <TintCard tint="sky" className="md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <IconBubble><Compass /></IconBubble>
                    <span className="text-sm font-medium text-ink-soft">Pathways you're exploring</span>
                  </div>
                  <SourceBadge source="ai_generated" className="bg-white/80" />
                </div>
                <div className="mt-5 grid gap-3 sm:grid-cols-3">
                  {pathways.slice(0, 3).map((p) => (
                    <Link
                      key={p.id ?? p.title}
                      to="/student/journey"
                      className="group rounded-2xl bg-white p-4 transition-shadow hover:shadow-pop"
                    >
                      <p className="flex items-start justify-between gap-2 font-medium">
                        {p.title}
                        <ArrowUpRight className="size-4 shrink-0 text-ink-muted group-hover:text-teal-700" />
                      </p>
                      {p.relevantSubjects?.length ? (
                        <p className="mt-1 text-xs text-ink-muted">{p.relevantSubjects.slice(0, 3).join(' · ')}</p>
                      ) : null}
                    </Link>
                  ))}
                </div>
              </TintCard>
            )}
          </div>
        </div>
      </div>

      {/* ================= Right profile panel ================= */}
      <aside className="space-y-4 xl:sticky xl:top-4 xl:self-start">
        <div className="rounded-[32px] bg-mint-100/70 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-teal-800 uppercase">My profile</span>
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
                <p className="mt-3 text-xl font-medium">{s.name}</p>
                <p className="text-sm text-ink-muted">
                  Class {s.class}{s.section ? `-${s.section}` : ''} · <span className="font-mono">{formatStudentId(s.studentId, s.institutionCode)}</span>
                </p>
              </>
            ) : (
              <Skeleton className="mt-3 h-6 w-40" />
            )}
          </div>

          <div className="mt-5 rounded-3xl bg-white p-4">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium">Profile completion</span>
              <span className="tabular-nums text-ink-muted">{completion}%</span>
            </div>
            <Progress value={completion} className="mt-2" label="Profile completion" />
            <Link to="/student/interests" className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline">
              <Pencil className="size-3.5" /> {profileDone ? 'Update my interests' : 'Continue questionnaire'}
            </Link>
          </div>

          <div className="mt-4 rounded-3xl bg-white p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-medium"><BookOpenCheck className="size-4 text-teal-700" /> Latest marks</span>
              <SourceBadge source="institution" />
            </div>
            <div className="mt-3">
              <QueryState query={records} compact loading={<Skeleton className="h-40" />}>
                {(d) => <MarksChart records={d} />}
              </QueryState>
            </div>
            <p className="mt-2 text-xs text-ink-muted">Marks are context — not a limit on what you can do.</p>
          </div>

          <div className="mt-4 flex items-center justify-between rounded-full bg-white py-2 pr-2 pl-4 text-sm">
            <span><span className="font-semibold tabular-nums">{sessions.data ? completed.length : '–'}</span> conversations</span>
            <Link to="/student/sessions" aria-label="Session history" className="grid size-8 place-items-center rounded-full bg-canvas hover:bg-mint-100">
              <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>

        {hobbies.length === 0 && s && (
          <div className="rounded-3xl bg-white p-4 text-sm ring-1 ring-line">
            <p className="font-medium">Tell us what you enjoy</p>
            <p className="mt-1 text-ink-muted">Your interests help personalise each conversation.</p>
            <Link to="/student/interests" className={buttonClasses('outline', 'sm', 'mt-3 rounded-full')}>Add my interests</Link>
          </div>
        )}
      </aside>
    </div>
  );
}
