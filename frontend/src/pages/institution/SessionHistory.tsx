import { useMemo, useState } from 'react';
import { CheckCircle2, LayoutGrid, Lock, MessagesSquare, Radio, Search, XCircle } from 'lucide-react';
import { PillFilter } from '@/components/ui/pills';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/form';
import { EmptyState, LoadingBlock, QueryState } from '@/components/shared/States';
import { SessionTable } from '@/components/session/SessionTable';
import { useInstitutionSessions } from '@/hooks/useSessions';

export default function InstitutionSessionHistory() {
  const q = useInstitutionSessions();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  const filtered = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (q.data ?? []).filter(
      (s) =>
        (!t || (s.studentName ?? '').toLowerCase().includes(t) || s.studentId.includes(t) || (s.topics ?? []).some((x) => x.toLowerCase().includes(t))) &&
        (!status || s.status === status),
    );
  }, [q.data, search, status]);

  return (
    <>
      <PageHeader
        title="Counselling Sessions"
        description={
          <span className="inline-flex items-center gap-1.5">
            <Lock className="size-3.5" aria-hidden /> You see session activity and summaries students have shared. Transcripts stay private.
          </span>
        }
      />
      <PillFilter
        label="Filter by status"
        className="mb-5"
        value={status}
        onChange={setStatus}
        options={[
          { value: '', label: 'All sessions', icon: <LayoutGrid />, count: q.data?.length },
          { value: 'completed', label: 'Completed', icon: <CheckCircle2 /> },
          { value: 'in_progress', label: 'In progress', icon: <Radio /> },
          { value: 'failed', label: 'Failed', icon: <XCircle /> },
        ]}
      />
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
            <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by student or topic" aria-label="Search sessions" className="pl-9" />
          </div>
        </div>
        <QueryState
          query={q}
          loading={<LoadingBlock rows={6} />}
          isEmpty={(d) => !d.length}
          empty={<EmptyState icon={<MessagesSquare />} title="No counselling sessions yet" />}
        >
          {() =>
            filtered.length ? (
              <SessionTable sessions={filtered} href={(s) => `/institution/sessions/${encodeURIComponent(s.sessionId)}`} showStudent showSharing />
            ) : (
              <EmptyState icon={<Search />} title="No matching sessions" />
            )
          }
        </QueryState>
      </Card>
    </>
  );
}
