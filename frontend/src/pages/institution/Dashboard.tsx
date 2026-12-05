import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, CheckCircle2, MessagesSquare, Users } from 'lucide-react';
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

export default function InstitutionDashboard() {
  const { user } = useAuth();
  const q = useInstitutionDashboard();

  return (
    <>
      <PageHeader
        title="Overview"
        description={user?.institutionName ? `Counselling activity at ${user.institutionName}` : 'Counselling activity'}
        actions={
          <Link to="/institution/students" className={buttonClasses('primary')}>
            <Users /> View students
          </Link>
        }
      />

      {q.isError ? (
        <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {q.isPending ? (
              Array.from({ length: 4 }).map((_, i) => (
                <Card key={i} className="space-y-3 p-5">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-8 w-16" />
                </Card>
              ))
            ) : (
              <>
                <StatCard label="Total students" value={q.data.totals.students} icon={<Users />} tone="navy" />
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
