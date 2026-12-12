import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Ban, CirclePlay, Headset, LogOut, Pencil, RotateCcw, Undo2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Tabs } from '@/components/ui/tabs';
import { Notice } from '@/components/ui/admin';
import { QueryState } from '@/components/shared/States';
import { SCHOOL_STATUS, StatusBadge } from '@/components/shared/bits';
import { useSchool } from '@/hooks/queries';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import { date, daysUntil } from '@/lib/format';
import type { SchoolDetail as School, SchoolStatusAction } from '@/types';
import { EditSchoolDialog, OffboardDialog, StatusDialog, SupportDialog } from './SchoolActions';
import { OverviewTab } from './tabs/Overview';
import { PlanBillingTab } from './tabs/PlanBilling';
import { FeaturesTab } from './tabs/Features';
import { UsageTab } from './tabs/Usage';
import { StaffTab } from './tabs/Staff';
import { ActivityTab, NotesTab } from './tabs/ActivityNotes';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'billing', label: 'Plan & billing' },
  { id: 'features', label: 'Features' },
  { id: 'usage', label: 'Usage' },
  { id: 'staff', label: 'Staff' },
  { id: 'activity', label: 'Activity' },
  { id: 'notes', label: 'Notes' },
];

export default function SchoolDetail() {
  const { id = '' } = useParams();
  const q = useSchool(id);
  return (
    <QueryState query={q}>
      {(s) => <Loaded school={s} />}
    </QueryState>
  );
}

function Loaded({ school: s }: { school: School }) {
  const { user } = useAuth();
  const role = user?.role;
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab')! : 'overview';
  const [action, setAction] = useState<Exclude<SchoolStatusAction, 'offboard'> | null>(null);
  const [offboard, setOffboard] = useState(false);
  const [support, setSupport] = useState(false);
  const [edit, setEdit] = useState(false);
  const manage = can(role, 'schools.manage');
  const off = can(role, 'schools.offboard');

  return (
    <>
      <PageHeader
        back={{ to: '/schools', label: 'Schools' }}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {s.name}
            <span className="text-base font-normal">
              <StatusBadge map={SCHOOL_STATUS} value={s.status} />
            </span>
          </span>
        }
        description={`Code ${s.code} · ${s.board} · ${s.city}, ${s.state}`}
      />

      <div className="-mt-4 mb-6 flex flex-wrap gap-2">
        {can(role, 'support.sessions') && s.status !== 'offboarded' && (
          <Button variant="outline" onClick={() => setSupport(true)}>
            <Headset /> Open as support
          </Button>
        )}
        {manage && s.status !== 'offboarded' && (
          <Button variant="outline" onClick={() => setEdit(true)}>
            <Pencil /> Edit details
          </Button>
        )}
        {manage && s.status === 'pending_approval' && (
          <Button onClick={() => setAction('activate')}>
            <CirclePlay /> Activate
          </Button>
        )}
        {manage && s.status === 'suspended' && (
          <Button onClick={() => setAction('reactivate')}>
            <RotateCcw /> Reactivate
          </Button>
        )}
        {manage && s.status === 'active' && (
          <Button variant="outline" className="text-danger-ink" onClick={() => setAction('suspend')}>
            <Ban /> Suspend
          </Button>
        )}
        {off && (s.status === 'active' || s.status === 'suspended' || s.status === 'pending_approval') && (
          <Button variant="outline" className="text-danger-ink" onClick={() => setOffboard(true)}>
            <LogOut /> Offboard
          </Button>
        )}
      </div>

      {s.status === 'offboarding' && s.offboarding && (
        <Notice
          tone="amber"
          className="mb-6"
          action={
            off && (
              <Button variant="outline" onClick={() => setAction('cancel-offboard')}>
                <Undo2 /> Cancel offboarding
              </Button>
            )
          }
        >
          <strong>Offboarding.</strong> The school's personal data will be deleted on <strong>{date(s.offboarding.deleteAfter)}</strong> ({daysUntil(s.offboarding.deleteAfter)} days left).
          {s.offboarding.exportFirst && ' A data export was sent to the school admin first.'} Reason: {s.offboarding.reason}
        </Notice>
      )}
      {s.status === 'suspended' && (
        <Notice tone="amber" className="mb-6">
          <strong>Suspended.</strong> School staff can't sign in and students can't call. Nothing has been deleted.
        </Notice>
      )}

      <Tabs items={TABS} value={tab} onChange={(t) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true })} className="mb-6" />
      <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label}>
        {tab === 'overview' && <OverviewTab school={s} onEdit={manage ? () => setEdit(true) : undefined} />}
        {tab === 'billing' && <PlanBillingTab school={s} />}
        {tab === 'features' && <FeaturesTab school={s} />}
        {tab === 'usage' && <UsageTab school={s} />}
        {tab === 'staff' && <StaffTab school={s} />}
        {tab === 'activity' && <ActivityTab school={s} />}
        {tab === 'notes' && <NotesTab school={s} />}
      </div>

      <StatusDialog school={s} action={action} onClose={() => setAction(null)} />
      <OffboardDialog school={s} open={offboard} onClose={() => setOffboard(false)} />
      <SupportDialog school={s} open={support} onClose={() => setSupport(false)} />
      <EditSchoolDialog school={s} open={edit} onClose={() => setEdit(false)} />
    </>
  );
}
