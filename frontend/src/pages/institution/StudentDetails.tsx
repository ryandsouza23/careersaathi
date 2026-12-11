import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, BookOpenCheck, Compass, Heart, Lock, MessagesSquare, Plus, Sparkles, UserRound } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button, buttonClasses } from '@/components/ui/button';
import { Chip } from '@/components/ui/badge';
import { Avatar, KeyValue, Progress, Skeleton } from '@/components/ui/misc';
import { Tabs } from '@/components/ui/tabs';
import { SourceBadge, SourceLegend } from '@/components/shared/SourceBadge';
import { ProfileStatusBadge } from '@/components/shared/StatusBadge';
import { EmptyState, ErrorState, QueryState } from '@/components/shared/States';
import { AcademicRecordsTable } from '@/components/profile/AcademicRecordsTable';
import { InterestsPanel } from '@/components/profile/InterestsPanel';
import { AddRecordDialog } from '@/components/profile/AddRecordDialog';
import { SessionTable } from '@/components/session/SessionTable';
import { useAcademicRecords, useInstitutionStudent } from '@/hooks/useStudents';
import { useStudentSessions } from '@/hooks/useSessions';
import { formatStudentId } from '@/utils/text';
import { formatDate } from '@/utils/formatDate';
import { AcademicsTab, ActivityTab, AssessmentsTab, DocumentsTab, MatchesTab, NotesTab } from '@/components/admin/StudentTabs';
import { ConsentBadge } from '@/components/admin/StatusBadges';
import { Notice } from '@/components/ui/admin';
import { useAuth } from '@/hooks/useAuth';
import { can } from '@/lib/permissions';
import { t } from '@/strings';
import { Pencil, ShieldAlert } from 'lucide-react';

type Tab = 'overview' | 'academics' | 'documents' | 'assessments' | 'matches' | 'notes' | 'interests' | 'sessions' | 'activity';

export default function StudentDetails() {
  const { studentId = '' } = useParams();
  const detail = useInstitutionStudent(studentId);
  const records = useAcademicRecords(studentId);
  const sessions = useStudentSessions(studentId);
  const [tab, setTab] = useState<Tab>('overview');
  const [addingRecord, setAddingRecord] = useState(false);
  const { user } = useAuth();
  const manage = can(user?.role, 'students.manage');
  // Counselling notes are hidden from teachers (record-share rules unchanged).
  const seeNotes = can(user?.role, 'counselling.notes');

  const back = { to: '/institution/students', label: 'All students' };

  if (detail.isError) {
    return (
      <>
        <PageHeader title="Student" back={back} />
        <Card><ErrorState error={detail.error} onRetry={() => detail.refetch()} /></Card>
      </>
    );
  }

  if (detail.isPending) {
    return (
      <>
        <PageHeader title={<Skeleton className="h-8 w-56" />} back={back} />
        <Card className="space-y-4 p-6"><Skeleton className="h-5 w-1/3" /><Skeleton className="h-5 w-2/3" /><Skeleton className="h-5 w-1/2" /></Card>
      </>
    );
  }

  const { student, interests, aiInsights = [], careerPathwaysExplored = [] } = detail.data;
  const completion = student.profileCompletion ?? (student.profileStatus === 'completed' ? 100 : 0);

  return (
    <>
      <PageHeader
        back={back}
        title={
          <span className="flex items-center gap-3">
            <Avatar name={student.name} className="size-11" />
            <span>{student.name}</span>
          </span>
        }
        actions={
          <>
            {manage && (
              <Link to="edit" className={buttonClasses('outline')}>
                <Pencil /> Edit details
              </Link>
            )}
            {manage && (
              <Button variant="outline" onClick={() => setAddingRecord(true)}>
                <Plus /> Add academic record
              </Button>
            )}
          </>
        }
      />

      {can(user?.role, 'consent.view') && student.consentStatus && student.consentStatus !== 'accepted' && (
        <Notice tone="amber" icon={<ShieldAlert />} className="mb-6" action={manage ? <Link to={`/institution/consent?q=${encodeURIComponent(student.name)}`} className={buttonClasses('outline', 'sm')}>{student.consentStatus === 'sent' ? t.consent.resend : t.consent.send}</Link> : undefined}>
          <p className="font-medium">{t.consent.noConsentFlag}</p>
          <p>{student.consentStatus === 'declined' ? 'The guardian declined. Report cards and messages are not sent to this family.' : 'Raahi waits for parental consent before sharing report cards or messages with this family.'}</p>
        </Notice>
      )}

      <Card className="mb-6">
        <CardBody>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
            <KeyValue label="Institution ID"><span className="font-mono">{formatStudentId(student.studentId, student.institutionCode)}</span></KeyValue>
            <KeyValue label="Class">{student.class}{student.section ? ` – Section ${student.section}` : ''}</KeyValue>
            <KeyValue label="Language">{student.preferredLanguage ?? '—'}</KeyValue>
            <KeyValue label="Registered mobile">{student.registeredMobile ?? '—'}</KeyValue>
            <KeyValue label="Sessions">{sessions.data?.length ?? student.sessionCount ?? '—'}</KeyValue>
            <KeyValue label="Date of birth">{student.dob ? formatDate(student.dob) : '—'}</KeyValue>
            <KeyValue label="Parent / guardian">{student.guardianName ?? '—'}</KeyValue>
            <KeyValue label="Guardian mobile">{student.guardianMobile ?? '—'}</KeyValue>
            {student.stream && <KeyValue label="Stream">{student.stream}</KeyValue>}
            {can(user?.role, 'consent.view') && (
              <div>
                <dt className="text-xs font-medium tracking-wide text-ink-muted uppercase">Consent</dt>
                <dd className="mt-1.5"><ConsentBadge status={student.consentStatus} /></dd>
              </div>
            )}
            {student.dataSource && (
              <div>
                <dt className="text-xs font-medium tracking-wide text-ink-muted uppercase">Record source</dt>
                <dd className="mt-1.5"><SourceBadge source={student.dataSource} /></dd>
              </div>
            )}
            <div>
              <dt className="text-xs font-medium tracking-wide text-ink-muted uppercase">Profile</dt>
              <dd className="mt-1.5 flex items-center gap-2">
                <Progress value={completion} className="w-16" label={`Profile ${completion}% complete`} />
                <ProfileStatusBadge status={student.profileStatus} />
              </dd>
            </div>
          </dl>
          {student.needsFollowUp && (
            <p className="mt-4 flex items-center gap-2 rounded-lg bg-amber-soft px-3 py-2 text-sm text-amber-ink">
              <AlertCircle className="size-4" /> Flagged for follow-up
            </p>
          )}
        </CardBody>
      </Card>

      <Tabs
        className="mb-6"
        value={tab}
        onChange={(t) => setTab(t as Tab)}
        items={[
          { id: 'overview', label: 'Overview' },
          { id: 'academics', label: 'Academics' },
          { id: 'documents', label: 'Documents' },
          { id: 'assessments', label: 'Assessments & Results' },
          { id: 'matches', label: 'Career Matches' },
          ...(seeNotes ? [{ id: 'notes', label: 'Counselling Notes' }] : []),
          { id: 'interests', label: 'Interests' },
          { id: 'sessions', label: 'Counselling history', count: sessions.data?.length },
          { id: 'activity', label: 'Activity' },
        ]}
      />

      {tab === 'overview' && (
        <div className="space-y-6">
          <SourceLegend />
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader icon={<Heart />} title="Interests" description="From the student's questionnaire" action={<SourceBadge source="student_stated" />} />
              <CardBody className="space-y-4">
                <div>
                  <p className="mb-2 text-sm font-medium text-ink-muted">Hobbies & interests</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(interests?.hobbies ?? student.interests ?? []).length
                      ? (interests?.hobbies ?? student.interests ?? []).map((i) => <Chip key={i}>{i}</Chip>)
                      : <span className="text-sm text-ink-muted">Not shared yet</span>}
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-sm font-medium text-ink-muted">Favourite subjects</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(interests?.favoriteSubjects ?? student.favoriteSubjects ?? []).length
                      ? (interests?.favoriteSubjects ?? student.favoriteSubjects ?? []).map((i) => <Chip key={i}>{i}</Chip>)
                      : <span className="text-sm text-ink-muted">Not shared yet</span>}
                  </div>
                </div>
                {interests?.extracurriculars && (
                  <div>
                    <p className="mb-1 text-sm font-medium text-ink-muted">Activities</p>
                    <p className="text-[15px]">{interests.extracurriculars}</p>
                  </div>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader icon={<BookOpenCheck />} title="Academic results" action={<SourceBadge source="institution" />} />
              <CardBody>
                <QueryState query={records} compact isEmpty={(d) => !d.length} empty={<p className="text-sm text-ink-muted">No records yet.</p>}>
                  {(d) => <AcademicRecordsTable records={d.slice(0, 5)} showSource={false} />}
                </QueryState>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                icon={<Sparkles />}
                title="AI-generated insights"
                description="Tentative interpretations from conversations — not verified facts."
                action={<SourceBadge source="ai_generated" />}
              />
              <CardBody>
                {aiInsights.length ? (
                  <ul className="space-y-2.5">
                    {aiInsights.map((m, i) => (
                      <li key={m.id ?? m._id ?? i} className="rounded-lg border border-dashed border-violet-200 bg-violet-50/40 p-3 text-[15px]">
                        {m.text}
                        {m.createdAt && <p className="mt-1 text-xs text-ink-muted">Noted {formatDate(m.createdAt)}</p>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-ink-muted">No shared AI insights.</p>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader icon={<Compass />} title="Career pathways explored" description="Possibilities discussed, not recommendations or decisions." />
              <CardBody>
                {careerPathwaysExplored.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {careerPathwaysExplored.map((p) => <Chip key={p}>{p}</Chip>)}
                  </div>
                ) : (
                  <p className="text-sm text-ink-muted">None shared yet.</p>
                )}
              </CardBody>
            </Card>
          </div>
        </div>
      )}

      {tab === 'academics' && (
        <AcademicsTab
          studentId={studentId}
          otherRecords={
        <Card>
          <CardHeader
            icon={<BookOpenCheck />}
            title="Other academic records"
            description="Results added one by one (olympiads, entrance tests, older marks)."
            action={manage ? <Button size="sm" onClick={() => setAddingRecord(true)}><Plus /> Add</Button> : undefined}
          />
          <CardBody>
            <QueryState
              query={records}
              isEmpty={(d) => !d.length}
              empty={<EmptyState icon={<BookOpenCheck />} title="No academic records" description="Add marks or assessment results for this student." />}
            >
              {(d) => <AcademicRecordsTable records={d} />}
            </QueryState>
          </CardBody>
        </Card>
          }
        />
      )}

      {tab === 'documents' && <DocumentsTab studentId={studentId} />}
      {tab === 'assessments' && <AssessmentsTab studentId={studentId} />}
      {tab === 'matches' && <MatchesTab studentId={studentId} />}
      {tab === 'notes' && seeNotes && <NotesTab studentId={studentId} studentName={student.name} />}
      {tab === 'activity' && <ActivityTab studentId={studentId} />}

      {tab === 'interests' && (
        <Card>
          <CardHeader icon={<UserRound />} title="Questionnaire answers" description="Provided by the student" action={<SourceBadge source="student_stated" />} />
          <CardBody>
            {interests ? (
              <InterestsPanel interests={interests} />
            ) : (
              <EmptyState icon={<Heart />} title="Questionnaire not shared" description="The student hasn't completed or shared their questionnaire yet." />
            )}
          </CardBody>
        </Card>
      )}

      {tab === 'sessions' && (
        <Card className="overflow-hidden">
          <CardHeader
            icon={<MessagesSquare />}
            title="Counselling history"
            description={
              <span className="inline-flex items-center gap-1.5">
                <Lock className="size-3.5" /> Full transcripts are private to the student.
              </span>
            }
          />
          <div className="mt-4">
            <QueryState
              query={sessions}
              isEmpty={(d) => !d.length}
              empty={<EmptyState icon={<MessagesSquare />} title="No sessions yet" />}
            >
              {(d) => (
                <SessionTable sessions={d} href={(s) => `/institution/sessions/${encodeURIComponent(s.sessionId)}`} showSharing />
              )}
            </QueryState>
          </div>
        </Card>
      )}

      <AddRecordDialog studentId={studentId} studentName={student.name} open={addingRecord} onClose={() => setAddingRecord(false)} />
    </>
  );
}
