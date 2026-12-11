import { CalendarDays } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { EmptyState, LoadingBlock, QueryState } from '@/components/shared/States';
import { SessionList } from '@/components/session/SessionList';
import { useInstitutionSessions } from '@/hooks/useSessions';
import { useAuth } from '@/hooks/useAuth';
import { can } from '@/lib/permissions';
import { CounsellingPanel } from '@/components/admin/Counselling';

export default function InstitutionCalendar() {
  const q = useInstitutionSessions();
  const { user } = useAuth();
  const counsels = can(user?.role, 'counselling.notes');
  return (
    <>
      <PageHeader title="Calendar" description={counsels ? 'Follow-up meetings, open follow-ups and every counselling session.' : 'Counselling sessions across your students, newest first.'} />
      {counsels && <CounsellingPanel />}
      {counsels && <h2 className="mb-3 text-base font-semibold">Raahi sessions</h2>}
      <QueryState
        query={q}
        loading={<Card><LoadingBlock rows={6} /></Card>}
        isEmpty={(d) => !d.length}
        empty={<Card><EmptyState icon={<CalendarDays />} title="No sessions yet" description="Sessions will appear here once students have their first conversation." /></Card>}
      >
        {(sessions) => (
          <SessionList
            sessions={sessions}
            showStudent
            showSharing
            href={(s) => `/institution/sessions/${encodeURIComponent(s.sessionId)}`}
          />
        )}
      </QueryState>
    </>
  );
}
