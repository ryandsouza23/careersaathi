import { CalendarDays } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { EmptyState, LoadingBlock, QueryState } from '@/components/shared/States';
import { SessionList } from '@/components/session/SessionList';
import { useInstitutionSessions } from '@/hooks/useSessions';

export default function InstitutionCalendar() {
  const q = useInstitutionSessions();
  return (
    <>
      <PageHeader title="Calendar" description="Counselling sessions across your students, newest first." />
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
