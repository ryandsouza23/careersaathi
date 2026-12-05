import { Link } from 'react-router-dom';
import { MessagesSquare, Phone } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { buttonClasses } from '@/components/ui/button';
import { EmptyState, LoadingBlock, QueryState } from '@/components/shared/States';
import { SessionList } from '@/components/session/SessionList';
import { useStudentId } from '@/hooks/useAuth';
import { useStudentSessions } from '@/hooks/useSessions';

export default function StudentSessionHistory() {
  const studentId = useStudentId();
  const q = useStudentSessions(studentId);
  return (
    <>
      <PageHeader title="Session History" description="Every conversation you've had. Open one to read its summary." />
      <QueryState
        query={q}
        loading={<Card><LoadingBlock rows={6} /></Card>}
        isEmpty={(d) => !d.length}
        empty={
          <Card>
            <EmptyState
              icon={<MessagesSquare />}
              title="No sessions yet"
              description="After your first conversation with CareerSaathi, it will appear here."
              action={<Link to="/student/request-call" className={buttonClasses('primary')}><Phone /> Request a Call</Link>}
            />
          </Card>
        }
      >
        {(sessions) => (
          <SessionList sessions={sessions} href={(s) => `/student/sessions/${encodeURIComponent(s.sessionId)}`} showSharing />
        )}
      </QueryState>
    </>
  );
}
