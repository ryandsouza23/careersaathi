import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { LoadingBlock, QueryState } from '@/components/shared/States';
import { SessionCalendar } from '@/components/calendar/SessionCalendar';
import { useInstitutionSessions } from '@/hooks/useSessions';

export default function InstitutionCalendar() {
  const q = useInstitutionSessions();
  return (
    <>
      <PageHeader title="Calendar" description="Counselling activity across your students." />
      <QueryState query={q} loading={<Card><LoadingBlock rows={8} /></Card>}>
        {(sessions) => (
          <SessionCalendar
            sessions={sessions}
            showStudent
            sessionHref={(s) => `/institution/sessions/${encodeURIComponent(s.sessionId)}`}
          />
        )}
      </QueryState>
    </>
  );
}
