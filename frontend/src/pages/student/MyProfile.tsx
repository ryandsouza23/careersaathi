import { Link } from 'react-router-dom';
import { BookOpenCheck, Brain, Heart, Pencil, UserRound } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { buttonClasses } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { KeyValue } from '@/components/ui/misc';
import { SourceBadge, SourceLegend } from '@/components/shared/SourceBadge';
import { EmptyState, ErrorState, LoadingBlock, QueryState } from '@/components/shared/States';
import { PrivacyNotice } from '@/components/shared/PrivacyNotice';
import { ProfileStatusBadge } from '@/components/shared/StatusBadge';
import { AcademicRecordsTable } from '@/components/profile/AcademicRecordsTable';
import { InterestsPanel } from '@/components/profile/InterestsPanel';
import { useStudentId } from '@/hooks/useAuth';
import { useAcademicRecords, useStudent, useStudentInterests, useStudentMemory } from '@/hooks/useStudents';
import { formatDate } from '@/utils/formatDate';
import { formatStudentId } from '@/utils/text';
import { ApiError } from '@/services/api';

const MEMORY_LABEL: Record<string, string> = {
  interest: 'Interest',
  goal: 'Goal',
  open_question: 'Open question',
  insight: 'Insight',
  change: 'Change',
};

export default function MyProfile() {
  const studentId = useStudentId();
  const student = useStudent(studentId);
  const interests = useStudentInterests(studentId);
  const records = useAcademicRecords(studentId);
  const memory = useStudentMemory(studentId);

  const s = student.data;
  const noInterests = interests.data == null || (interests.error instanceof ApiError && interests.error.isNotFound);

  return (
    <>
      <PageHeader
        title="My Profile"
        description="Everything CareerSaathi knows about you, and where it came from."
        actions={
          <Link to="/student/interests" className={buttonClasses('outline')}>
            <Pencil /> Edit my interests
          </Link>
        }
      />
      <div className="space-y-6">
        <SourceLegend />

        <Card>
          <CardHeader icon={<UserRound />} title="Basic details" description="Provided by your school" action={<SourceBadge source="institution" />} />
          <CardBody>
            {student.isError ? (
              <ErrorState compact error={student.error} onRetry={() => student.refetch()} />
            ) : !s ? (
              <LoadingBlock rows={2} className="p-0" />
            ) : (
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                <KeyValue label="Name">{s.name}</KeyValue>
                <KeyValue label="Student ID"><span className="font-mono">{formatStudentId(s.studentId, s.institutionCode)}</span></KeyValue>
                <KeyValue label="Class">{s.class}{s.section ? ` – ${s.section}` : ''}</KeyValue>
                <KeyValue label="School">{s.institutionName ?? '—'}</KeyValue>
                <div>
                  <dt className="text-xs font-medium tracking-wide text-ink-muted uppercase">Profile</dt>
                  <dd className="mt-1"><ProfileStatusBadge status={s.profileStatus} /></dd>
                </div>
              </dl>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader icon={<BookOpenCheck />} title="Academic records" description="Your marks help with context — they don't limit what you can do." action={<SourceBadge source="institution" />} />
          <CardBody>
            <QueryState query={records} isEmpty={(d) => !d.length} empty={<EmptyState title="No records shared yet" />}>
              {(d) => <AcademicRecordsTable records={d} />}
            </QueryState>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            icon={<Heart />}
            title="My interests & answers"
            description="What you told us, kept up to date with what you say in your calls."
            action={<SourceBadge source="student_stated" />}
          />
          <CardBody>
            {interests.isPending ? (
              <LoadingBlock rows={4} className="p-0" />
            ) : interests.isError && !noInterests ? (
              <ErrorState compact error={interests.error} onRetry={() => interests.refetch()} />
            ) : noInterests || !interests.data ? (
              <EmptyState
                icon={<Heart />}
                title="You haven't filled in the questionnaire yet"
                action={<Link to="/student/interests" className={buttonClasses('primary', 'sm')}>Start now</Link>}
              />
            ) : (
              <InterestsPanel interests={interests.data} />
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            icon={<Brain />}
            title="What CareerSaathi remembers"
            description="Saved from your conversations so it can pick up where you left off."
          />
          <CardBody>
            <QueryState
              query={memory}
              isEmpty={(d) => !d.items.length}
              empty={<EmptyState title="Nothing saved yet" description="Things you share in conversations will appear here." />}
            >
              {(d) => (
                <>
                  <ul className="space-y-2.5">
                    {d.items.map((m, i) => (
                      <li key={m.id ?? m._id ?? i} className="flex flex-col gap-2 rounded-lg border border-line p-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <p className="text-[15px]">{m.text}</p>
                          <p className="mt-0.5 text-xs text-ink-muted">
                            {MEMORY_LABEL[m.type] ?? m.type}
                            {m.createdAt ? ` · ${formatDate(m.createdAt)}` : ''}
                          </p>
                        </div>
                        <div className="flex shrink-0 gap-1.5">
                          {m.confidence === 'tentative' && <Badge tone="amber">Tentative</Badge>}
                          <SourceBadge source={m.source} />
                        </div>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-4 text-sm text-ink-muted">
                    Something not right? Tell CareerSaathi in your next conversation, or{' '}
                    <Link to="/student/interests" className="font-medium text-teal-700 hover:underline">update your interests</Link>.
                  </p>
                </>
              )}
            </QueryState>
          </CardBody>
        </Card>

        <PrivacyNotice audience="student" />
      </div>
    </>
  );
}
