import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarClock, Clock, RefreshCcwDot } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { QueryState } from '@/components/shared/States';
import { RevenueChart } from '@/components/shared/RevenueChart';
import { Section, StatTile } from '@/components/shared/bits';
import { useDashboard } from '@/hooks/queries';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import { number, relative, rupees, rupeesShort } from '@/lib/format';
import { cn } from '@/lib/cn';
import { Skeleton } from '@/components/ui/misc';
import { SupportSessionsPanel } from './SupportSessions';
import type { Dashboard as D } from '@/types';

const ATTENTION_ICON = { overdue: AlertTriangle, trial: Clock, sync: RefreshCcwDot, pending: CalendarClock };
const ATTENTION_TONE = { overdue: 'bg-danger-soft text-danger-ink', trial: 'bg-info-soft text-info-ink', sync: 'bg-amber-soft text-amber-ink', pending: 'bg-mint-100 text-teal-800' };

function Loading() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true" aria-label="Loading">
      {Array.from({ length: 8 }).map((_, i) => (
        <Skeleton key={i} className="h-28 rounded-2xl" />
      ))}
    </div>
  );
}

export default function Dashboard() {
  const q = useDashboard();
  const { user } = useAuth();
  const money = can(user?.role, 'billing.view');
  return (
    <>
      <PageHeader title={`Hello, ${user?.name.split(' ')[0] ?? ''}`} description="How Raahi is doing across all schools today." />
      <QueryState query={q} loading={<Loading />}>
        {(d: D) => (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <StatTile
                label="Active schools"
                value={number(d.schoolsByStatus.active)}
                hint={`${d.schoolsByStatus.pending_approval} waiting for approval · ${d.schoolsByStatus.suspended} suspended · ${d.schoolsByStatus.offboarding} offboarding`}
                to="/schools?status=active"
              />
              <StatTile label="Students" value={number(d.students)} hint={`${number(d.staff)} school staff accounts`} />
              <StatTile label="Calls this month" value={number(d.callsThisMonth)} hint={`${number(d.voiceMinutesThisMonth)} voice minutes`} />
              {money ? (
                <StatTile label="MRR" value={rupeesShort(d.mrr)} hint={`ARR ${rupeesShort(d.arr)}`} to="/billing/summary" />
              ) : (
                <StatTile label="Sync failures (24 h)" value={number(d.syncFailures24h)} tone={d.syncFailures24h ? 'amber' : 'default'} to="/health" />
              )}
              {money && <StatTile label="Overdue" value={rupees(d.overdueAmount, true)} tone={d.overdueAmount ? 'danger' : 'default'} to="/billing/invoices?status=overdue" />}
              <StatTile label="Trials ending in 7 days" value={number(d.trialsEnding7d)} tone={d.trialsEnding7d ? 'amber' : 'default'} to="/schools?trialEnding=1" />
              <StatTile label="Renewals in 30 days" value={number(d.renewals30d)} to={money ? '/billing/summary' : undefined} />
              <StatTile label="Open data requests" value={number(d.openDataRequests)} to={can(user?.role, 'data.view') ? '/data-requests' : undefined} />
              {money && <StatTile label="Sync failures (24 h)" value={number(d.syncFailures24h)} tone={d.syncFailures24h ? 'amber' : 'default'} to={can(user?.role, 'health.view') ? '/health' : undefined} />}
            </div>

            <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
              {money ? (
                <Section title="Revenue by month" description="Payments received, last 12 months">
                  <div className="px-4 pb-5">
                    <RevenueChart data={d.revenueByMonth} />
                  </div>
                </Section>
              ) : (
                <RecentActivity d={d} />
              )}
              <Section title="Needs attention" description={d.attention.length ? `${d.attention.length} items` : undefined}>
                {d.attention.length === 0 ? (
                  <p className="px-6 pb-6 text-sm text-ink-muted">Nothing needs attention right now.</p>
                ) : (
                  <ul className="max-h-[300px] divide-y divide-line overflow-y-auto border-t border-line">
                    {d.attention.map((a, i) => {
                      const Icon = ATTENTION_ICON[a.kind];
                      return (
                        <li key={`${a.kind}-${a.schoolId}-${i}`}>
                          <Link to={`/schools/${a.schoolId}`} className="flex items-center gap-3 px-6 py-3 hover:bg-canvas">
                            <span className={cn('grid size-8 shrink-0 place-items-center rounded-full', ATTENTION_TONE[a.kind])}>
                              <Icon className="size-4" aria-hidden />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">{a.schoolName}</span>
                              <span className="block text-xs text-ink-muted">{a.detail}</span>
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Section>
            </div>
            <div className="grid gap-6 xl:grid-cols-2">
              {money && <RecentActivity d={d} />}
              {can(user?.role, 'support.sessions') && <SupportSessionsPanel />}
            </div>
          </div>
        )}
      </QueryState>
    </>
  );
}

function RecentActivity({ d }: { d: D }) {
  const { user } = useAuth();
  return (
    <Section title="Recent platform activity" action={can(user?.role, 'audit.view') ? <Link to="/audit" className="text-sm font-medium text-teal-700 hover:underline">Audit log</Link> : undefined}>
      <ul className="divide-y divide-line border-t border-line">
        {d.recentActivity.map((a) => (
          <li key={a.id} className="px-6 py-3 text-sm">
            <p>
              <span className="font-medium">{a.actorName}</span> · {a.action}
              {a.schoolName && <> · <Link to={`/schools/${a.schoolId}`} className="text-teal-700 hover:underline">{a.schoolName}</Link></>}
            </p>
            <p className="text-xs text-ink-muted">{relative(a.at)}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
