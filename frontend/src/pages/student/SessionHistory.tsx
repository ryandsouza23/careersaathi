import { Link } from 'react-router-dom';
import { MessagesSquare, Phone } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardHeader } from '@/components/ui/card';
import { buttonClasses } from '@/components/ui/button';
import { EmptyState, LoadingBlock, QueryState } from '@/components/shared/States';
import { SessionCalendar } from '@/components/calendar/SessionCalendar';
import { SessionTable } from '@/components/session/SessionTable';
import { useStudentId } from '@/hooks/useAuth';
import { useStudentSessions } from '@/hooks/useSessions';

export default function StudentSessionHistory() {
  const studentId = useStudentId();
  const q = useStudentSessions(studentId);
  const href = (s: { sessionId: string }) => `/student/sessions/${encodeURIComponent(s.sessionId)}`;
  return (
    <>
      <PageHeader title="Session History" description="Every conversation you've had, with summaries and next steps." />
      <QueryState
        query={q}
        loading={<Card><LoadingBlock rows={8} /></Card>}
        isEmpty={(d) => !d.length}
        empty={
          <Card>
            <EmptyState
              icon={<MessagesSquare />}
              title="No sessions yet"
              description="Once you've talked with CareerSaathi, your sessions will show up on a calendar here."
              action={<Link to="/student/request-call" className={buttonClasses('primary')}><Phone /> Request a Call</Link>}
            />
          </Card>
        }
      >
        {(sessions) => (
          <div className="space-y-6">
            <SessionCalendar sessions={sessions} sessionHref={href} />
            <Card className="overflow-hidden">
              <CardHeader title="All sessions" />
              <div className="mt-4"><SessionTable sessions={sessions} href={href} showSharing /></div>
            </Card>
          </div>
        )}
      </QueryState>
    </>
  );
}
