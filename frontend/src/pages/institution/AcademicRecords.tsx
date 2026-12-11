import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookOpenCheck, ExternalLink, Plus, Search } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { Avatar } from '@/components/ui/misc';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { EmptyState, LoadingBlock, QueryState } from '@/components/shared/States';
import { AcademicRecordsTable } from '@/components/profile/AcademicRecordsTable';
import { AddRecordDialog } from '@/components/profile/AddRecordDialog';
import { useAcademicRecords, useInstitutionStudents } from '@/hooks/useStudents';
import { formatStudentId } from '@/utils/text';
import { cn } from '@/lib/cn';

export default function AcademicRecords() {
  const students = useInstitutionStudents();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);

  const selectedId = params.get('student') ?? students.data?.[0]?.studentId ?? '';
  const selected = students.data?.find((s) => s.studentId === selectedId);
  const records = useAcademicRecords(selectedId);

  const list = useMemo(() => {
    const t = search.trim().toLowerCase();
    return (students.data ?? []).filter((s) => !t || s.name.toLowerCase().includes(t) || s.studentId.includes(t));
  }, [students.data, search]);

  return (
    <>
      <p className="mb-5 text-sm text-ink-muted">Every academic record for one student, including results added one by one. Exam marks also appear on each student's Academics tab.</p>
      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        <Card className="overflow-hidden lg:self-start">
          <div className="border-b border-line p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
              <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a student" aria-label="Find a student" className="h-10 pl-9" />
            </div>
          </div>
          <QueryState query={students} loading={<LoadingBlock rows={5} />} isEmpty={(d) => !d.length} empty={<EmptyState title="No students" />}>
            {() => (
              <ul className="max-h-[50vh] overflow-y-auto p-2 lg:max-h-[65vh]" aria-label="Students">
                {list.map((s) => (
                  <li key={s.studentId}>
                    <button
                      type="button"
                      onClick={() => setParams({ student: s.studentId }, { replace: true })}
                      aria-current={s.studentId === selectedId}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors',
                        s.studentId === selectedId ? 'bg-mint-100' : 'hover:bg-canvas',
                      )}
                    >
                      <Avatar name={s.name} className="size-8 text-xs" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{s.name}</span>
                        <span className="block text-xs text-ink-muted">Class {s.class} · {formatStudentId(s.studentId, s.institutionCode)}</span>
                      </span>
                    </button>
                  </li>
                ))}
                {!list.length && <li className="p-4 text-center text-sm text-ink-muted">No matches</li>}
              </ul>
            )}
          </QueryState>
        </Card>

        <Card>
          {selected ? (
            <>
              <CardHeader
                icon={<BookOpenCheck />}
                title={selected.name}
                description={`Class ${selected.class} · ${formatStudentId(selected.studentId, selected.institutionCode)}`}
                action={
                  <div className="flex gap-2">
                    <Link to={`/institution/students/${encodeURIComponent(selected.studentId)}`} className="hidden items-center gap-1 rounded-lg px-3 text-sm font-medium text-teal-700 hover:bg-mint-50 sm:inline-flex">
                      Profile <ExternalLink className="size-3.5" />
                    </Link>
                    <Button size="sm" onClick={() => setAdding(true)}><Plus /> Add record</Button>
                  </div>
                }
              />
              <CardBody>
                <div className="mb-4"><SourceBadge source="institution" /></div>
                <QueryState
                  query={records}
                  isEmpty={(d) => !d.length}
                  empty={<EmptyState icon={<BookOpenCheck />} title="No records yet" action={<Button size="sm" onClick={() => setAdding(true)}><Plus /> Add the first record</Button>} />}
                >
                  {(d) => <AcademicRecordsTable records={d} />}
                </QueryState>
              </CardBody>
              <AddRecordDialog studentId={selected.studentId} studentName={selected.name} open={adding} onClose={() => setAdding(false)} />
            </>
          ) : students.isPending ? (
            <LoadingBlock rows={5} />
          ) : (
            <EmptyState title="Select a student" description="Choose a student to see and add their academic records." />
          )}
        </Card>
      </div>
    </>
  );
}
