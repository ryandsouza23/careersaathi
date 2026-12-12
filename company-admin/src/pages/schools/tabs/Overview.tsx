import { Link } from 'react-router-dom';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { KeyValue } from '@/components/ui/misc';
import { Badge } from '@/components/ui/badge';
import { FEATURE_LABEL, Section, SUB_STATUS, StatusBadge, UsageBar } from '@/components/shared/bits';
import { useUsage } from '@/hooks/queries';
import { date, number, relative, rupees } from '@/lib/format';
import type { SchoolDetail } from '@/types';
import { SupportSessionsPanel } from '@/pages/SupportSessions';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';

export function OverviewTab({ school: s, onEdit }: { school: SchoolDetail; onEdit?: () => void }) {
  const usage = useUsage(s.id);
  const { user } = useAuth();
  const now = usage.data?.months.at(-1);
  const lim = usage.data?.limits;
  return (
    <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
      <div className="space-y-6">
        <Section
          title="School details"
          action={
            onEdit && (
              <Button size="sm" variant="ghost" onClick={onEdit}>
                <Pencil /> Edit
              </Button>
            )
          }
        >
          <dl className="grid gap-5 px-6 pb-6 sm:grid-cols-3">
            <KeyValue label="Code">{s.code}</KeyValue>
            <KeyValue label="Board">{s.board}</KeyValue>
            <KeyValue label="Academic year">{s.academicYear}</KeyValue>
            <div className="sm:col-span-3">
              <KeyValue label="Address">{s.address}, {s.city}, {s.state}</KeyValue>
            </div>
            <KeyValue label="Grades">{s.grades.join(', ')}</KeyValue>
            <KeyValue label="Created">{date(s.createdAt)}</KeyValue>
            <KeyValue label="Last activity">{relative(s.lastActiveAt)}</KeyValue>
          </dl>
        </Section>
        <Section title="Contacts">
          <dl className="grid gap-5 px-6 pb-6 sm:grid-cols-3">
            <KeyValue label="Contact person">{s.contactName}</KeyValue>
            <KeyValue label="Email"><a className="text-teal-700 hover:underline" href={`mailto:${s.contactEmail}`}>{s.contactEmail}</a></KeyValue>
            <KeyValue label="Phone">{s.contactPhone}</KeyValue>
            <KeyValue label="Billing name">{s.billingName}</KeyValue>
            <KeyValue label="GSTIN">{s.gstin ?? 'Not given'}</KeyValue>
            <KeyValue label="Staff accounts">{number(s.staffCount)}</KeyValue>
          </dl>
        </Section>
        <Section title="Features on" description="From the plan, plus any overrides." action={<Link to="?tab=features" className="text-sm font-medium text-teal-700 hover:underline">Manage</Link>}>
          <div className="flex flex-wrap gap-2 px-6 pb-6">
            {s.features.length ? s.features.map((f) => <Badge key={f} tone="teal">{FEATURE_LABEL[f]}</Badge>) : <p className="text-sm text-ink-muted">No features are on.</p>}
          </div>
        </Section>
      </div>
      <div className="space-y-6">
        <Section title="Plan" action={<Link to="?tab=billing" className="text-sm font-medium text-teal-700 hover:underline">Plan & billing</Link>}>
          <dl className="grid gap-5 px-6 pb-6 sm:grid-cols-2">
            <KeyValue label="Plan">{s.planName}</KeyValue>
            <KeyValue label="Subscription"><StatusBadge map={SUB_STATUS} value={s.subscriptionStatus} /></KeyValue>
            <div className="sm:col-span-2">
              <KeyValue label="Seats">{number(s.seatsUsed)} of {number(s.seatsTotal)} students</KeyValue>
              <UsageBar used={s.seatsUsed} total={s.seatsTotal} label="Seats used" className="mt-2" />
            </div>
            <KeyValue label={s.subscriptionStatus === 'trial' ? 'Trial ends' : 'Renews'}>{date(s.subscriptionStatus === 'trial' ? s.trialEndsAt : s.renewsOn)}</KeyValue>
            {s.overdueAmount > 0 && <KeyValue label="Overdue"><span className="text-danger-ink">{rupees(s.overdueAmount)}</span></KeyValue>}
          </dl>
        </Section>
        <Section title="This month" action={<Link to="?tab=usage" className="text-sm font-medium text-teal-700 hover:underline">Usage</Link>}>
          {now && lim ? (
            <dl className="space-y-4 px-6 pb-6">
              <div>
                <KeyValue label="Voice minutes">{number(now.voiceMinutes)} of {number(lim.voiceMinutes)}</KeyValue>
                <UsageBar used={now.voiceMinutes} total={lim.voiceMinutes} label="Voice minutes used" className="mt-2" />
              </div>
              <div>
                <KeyValue label="Storage">{now.storageGb} GB of {lim.storageGb} GB</KeyValue>
                <UsageBar used={now.storageGb} total={lim.storageGb} label="Storage used" className="mt-2" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <KeyValue label="Calls">{number(now.calls)}</KeyValue>
                <KeyValue label="Messages">{number(now.messages)}</KeyValue>
                <KeyValue label="Sync failures">{number(now.syncFailures)}</KeyValue>
              </div>
            </dl>
          ) : (
            <p className="px-6 pb-6 text-sm text-ink-muted">{usage.isError ? "Couldn't load usage." : 'Loading…'}</p>
          )}
        </Section>
        {can(user?.role, 'support.sessions') && <SupportSessionsPanel schoolId={s.id} />}
      </div>
    </div>
  );
}
