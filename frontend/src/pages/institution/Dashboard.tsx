import { Link, Navigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, BookOpenCheck, CalendarClock, CheckCircle2, CircleDashed, ClipboardCheck, GitCompareArrows, MessagesSquare, RefreshCw, ShieldCheck, Upload, Users } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { buttonClasses } from '@/components/ui/button';
import { StatCard } from '@/components/dashboard/StatCard';
import { ActivityList } from '@/components/dashboard/ActivityList';
import { SessionsChart } from '@/components/dashboard/SessionsChart';
import { SessionTable } from '@/components/session/SessionTable';
import { EmptyState, ErrorState } from '@/components/shared/States';
import { useInstitutionDashboard } from '@/hooks/useStudents';
import { useAuth } from '@/hooks/useAuth';
import { TeacherSharesCard } from '@/components/sharing/Sharing';
import { SafetyAlertsCard } from '@/components/safety/SafetyAlertsCard';
import { Progress } from '@/components/ui/misc';
import { Notice } from '@/components/ui/admin';
import { HBarChart, StackedBars } from '@/components/admin/Charts';
import { useAdminDashboard, useStructure } from '@/hooks/useAdmin';
import { can, isAdminRole, isTeacherRole } from '@/lib/permissions';
import { formatRelative } from '@/utils/formatDate';
import { t } from '@/strings';
import { cn } from '@/lib/cn';
import type { AdminDashboard } from '@/types/admin';

export default function InstitutionDashboard() {
  const { user } = useAuth();
  const q = useInstitutionDashboard();
  const admin = useAdminDashboard();
  const structure = useStructure();
  const isAdmin = isAdminRole(user?.role);
  const teacher = isTeacherRole(user?.role);

  // First login: a school that hasn't finished setup goes to the wizard.
  if (isAdmin && structure.data && !structure.data.profile.onboardingComplete) return <Navigate to="/onboarding" replace />;

  return (
    <>
      <PageHeader
        title="Overview"
        description={user?.institutionName ? `${user.name?.split(' ')[0] ? `Welcome back, ${user.name.split(' ')[0]}. ` : ''}Here's what needs attention at ${user.institutionName}.` : 'Counselling activity'}
        actions={
          <>
            {can(user?.role, 'upload.students') && (
              <Link to="/institution/upload" className={buttonClasses('outline')}>
                <Upload /> Upload students
              </Link>
            )}
            {teacher ? (
              <Link to="/institution/marks" className={buttonClasses('primary')}>
                <BookOpenCheck /> Enter marks
              </Link>
            ) : (
              <Link to="/institution/students" className={buttonClasses('primary')}>
                <Users /> View students
              </Link>
            )}
          </>
        }
      />

      {admin.data && admin.data.totals.conflicts > 0 && (
        <Notice
          tone="amber"
          icon={<GitCompareArrows />}
          className="mb-6"
          action={<Link to="/institution/integrations/conflicts" className={buttonClasses('outline', 'sm')}>Review now</Link>}
        >
          <p className="font-medium">{t.dashboard.conflictsWaiting(admin.data.totals.conflicts)}</p>
          <p>The school system and Raahi disagree on some values. The current values stay until you choose.</p>
        </Notice>
      )}

      <AdminOverview data={admin.data} pending={admin.isPending} isAdmin={isAdmin} />

      {q.isError ? (
        <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
      ) : (
        <div className="space-y-6">
          <h2 className="text-lg font-semibold">Counselling</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {q.isPending ? (
              Array.from({ length: 3 }).map((_, i) => (
                <Card key={i} className="space-y-3 p-5">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-8 w-16" />
                </Card>
              ))
            ) : (
              <>
                <StatCard
                  label="Profiles completed"
                  value={q.data.totals.profilesCompleted}
                  icon={<CheckCircle2 />}
                  tone="ok"
                  hint={
                    q.data.totals.students
                      ? `${Math.round((q.data.totals.profilesCompleted / q.data.totals.students) * 100)}% of students`
                      : undefined
                  }
                />
                <StatCard label="Counselling sessions" value={q.data.totals.sessions} icon={<MessagesSquare />} />
                <StatCard label="Need follow-up" value={q.data.totals.needsFollowUp} icon={<AlertCircle />} tone="amber" />
              </>
            )}
          </div>

          {user?.role === 'institution_admin' && <SafetyAlertsCard />}

          {user?.role === 'instructor' && <TeacherSharesCard />}

          <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
            <Card className="overflow-hidden">
              <CardHeader
                title="Recent sessions"
                description="Date, duration and status. Summaries are shown only when shared."
                action={
                  <Link to="/institution/sessions" className="inline-flex items-center gap-1 text-sm font-medium text-teal-700 hover:underline">
                    All sessions <ArrowRight className="size-4" />
                  </Link>
                }
              />
              <div className="mt-4">
                {q.isPending ? (
                  <div className="space-y-3 p-5"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
                ) : q.data.recentSessions.length ? (
                  <SessionTable
                    sessions={q.data.recentSessions}
                    href={(s) => `/institution/sessions/${encodeURIComponent(s.sessionId)}`}
                    showStudent
                    showSharing
                  />
                ) : (
                  <EmptyState title="No sessions yet" description="Sessions appear here once students start talking to CareerSaathi." />
                )}
              </div>
            </Card>

            <div className="space-y-6">
              <Card>
                <CardHeader title="Recent activity" />
                <CardBody className="pt-3">
                  {q.isPending ? (
                    <div className="space-y-3"><Skeleton className="h-9" /><Skeleton className="h-9" /><Skeleton className="h-9" /></div>
                  ) : q.data.recentActivity.length ? (
                    <ActivityList items={q.data.recentActivity} />
                  ) : (
                    <p className="py-6 text-center text-sm text-ink-muted">No recent activity.</p>
                  )}
                </CardBody>
              </Card>
              {q.data?.sessionsByMonth && q.data.sessionsByMonth.length > 0 && (
                <Card>
                  <CardHeader title="Sessions per month" />
                  <CardBody>
                    <SessionsChart data={q.data.sessionsByMonth} />
                  </CardBody>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function AdminOverview({ data, pending, isAdmin }: { data?: AdminDashboard; pending: boolean; isAdmin: boolean }) {
  if (pending || !data)
    return (
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Card key={i} className="space-y-3 p-6"><Skeleton className="h-4 w-28" /><Skeleton className="h-9 w-20" /></Card>
        ))}
      </div>
    );
  const m = data.totals.marksProgress;
  const marksPct = m.total ? Math.round((m.entered / m.total) * 100) : 0;
  return (
    <div className="mb-6 space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label={t.dashboard.totalStudents} value={data.totals.students} icon={<Users />} tone="navy" />
        <StatCard label={t.dashboard.consentRate} value={`${data.totals.consentRate}%`} icon={<ShieldCheck />} tone="ok" hint="Parents who said yes" />
        <StatCard label={t.dashboard.assessmentCompletion} value={`${data.totals.assessmentCompletion}%`} icon={<ClipboardCheck />} hint="Of students with an assessment assigned" />
        <StatCard
          label={t.dashboard.marksProgress(m.examName)}
          value={<span>{marksPct}%</span>}
          icon={<BookOpenCheck />}
          tone="amber"
          hint={
            <span className="block">
              <Progress value={marksPct} className="my-1.5 bg-white" label={`${m.entered} of ${m.total} marks entered`} />
              <span className="tabular-nums">{m.entered.toLocaleString('en-IN')} of {m.total.toLocaleString('en-IN')} marks entered</span>
            </span>
          }
        />
        <StatCard label={t.dashboard.upcomingSessions} value={data.totals.upcomingSessions} icon={<CalendarClock />} tone="navy" hint={<Link to="/institution/calendar" className="underline-offset-2 hover:underline">Open calendar</Link>} />
        {isAdmin && (
          <StatCard
            label={t.dashboard.lastSync}
            value={data.sync?.lastSyncAt ? <span className="text-3xl">{formatRelative(data.sync.lastSyncAt)}</span> : <span className="text-3xl">Not connected</span>}
            icon={<RefreshCw />}
            tone={data.sync?.status === 'failed' ? 'amber' : 'teal'}
            hint={
              data.sync ? (
                <span>
                  {data.sync.providerName} · {data.sync.status === 'ok' ? 'All records synced' : data.sync.status === 'partial' ? 'Some records need attention' : 'Last sync failed'}{' '}
                  <Link to="/institution/integrations" className="underline underline-offset-2">Details</Link>
                </span>
              ) : (
                <Link to="/institution/integrations" className="underline underline-offset-2">Connect your school system</Link>
              )
            }
          />
        )}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_1.4fr]">
        <Card>
          <CardHeader title={t.dashboard.nextSteps} description="Your shortest path to a tidy term." />
          <CardBody className="pt-3">
            <ul className="space-y-1.5">
              {data.nextSteps.map((n) => (
                <li key={n.id}>
                  <Link to={n.to} className={cn('flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors', n.done ? 'text-ink-muted' : 'hover:bg-mint-50')}>
                    {n.done ? <CheckCircle2 className="size-5 shrink-0 text-ok-ink" aria-label="Done" /> : <CircleDashed className="size-5 shrink-0 text-teal-700" aria-label="To do" />}
                    <span className={cn('flex-1 text-sm', !n.done && 'font-medium')}>{n.label}</span>
                    {!n.done && <ArrowRight className="size-4 text-ink-muted" aria-hidden />}
                  </Link>
                </li>
              ))}
              {data.nextSteps.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-muted">Nothing waiting. Nice work.</li>}
            </ul>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t.dashboard.clusters} description={t.dashboard.clustersNote} />
          <CardBody>
            <StackedBars data={data.clustersByGrade} keys={data.clusters} xKey="grade" label={`${t.dashboard.clusters}. ${data.clustersByGrade.map((r) => `${r.grade}: ${data.clusters.map((c) => `${c} ${r[c]}`).join(', ')}`).join('; ')}`} />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title={t.dashboard.interests} description="From student questionnaires and voice calls (student said)." />
        <CardBody>
          <HBarChart data={data.interestDistribution.map((d) => ({ name: d.interest, value: d.count }))} label={t.dashboard.interests} />
        </CardBody>
      </Card>
    </div>
  );
}
