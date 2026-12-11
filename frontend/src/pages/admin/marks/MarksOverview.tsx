import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpenCheck, CheckCheck, Lock, PencilLine } from 'lucide-react';
import { Card, CardBody } from '@/components/ui/card';
import { Button, buttonClasses } from '@/components/ui/button';
import { Progress } from '@/components/ui/misc';
import { BulkBar, Checkbox, ConfirmDialog, FilterSelect, InlineError, Pagination, Table, Td, Th, THead, Tr, usePaged } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, LoadingBlock, QueryState } from '@/components/shared/States';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { SheetStatusBadge } from '@/components/admin/StatusBadges';
import { ExamSelect, useMarksMeta } from '@/components/admin/MarksCommon';
import { useAdminMutation, useSheets } from '@/hooks/useAdmin';
import { useAuth } from '@/hooks/useAuth';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { can, isTeacherRole } from '@/lib/permissions';
import { formatRelative } from '@/utils/formatDate';
import { cn } from '@/lib/cn';
import { t } from '@/strings';
import type { MarksSheet, SheetStatus } from '@/types/admin';

const STATUSES: SheetStatus[] = ['not_started', 'in_progress', 'submitted', 'approved', 'locked'];
const entryLink = (s: MarksSheet) => `/institution/marks/entry/${encodeURIComponent(s.id)}`;

export default function MarksOverview() {
  const { user } = useAuth();
  const meta = useMarksMeta();
  const [params, setParams] = useSearchParams();
  const examId = params.get('exam') || meta.currentExamId;
  const sheets = useSheets(examId || undefined);
  const teacher = isTeacherRole(user?.role);

  const setParam = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    setParams(n, { replace: true });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <ExamSelect value={examId} onChange={(v) => setParam('exam', v)} />
        {!teacher && <p className="text-sm text-ink-muted">Every class and subject for this exam, from not started to locked.</p>}
      </div>
      <QueryState query={sheets} loading={<Card><LoadingBlock rows={8} /></Card>} isEmpty={(d) => !d.length} empty={<Card><EmptyState icon={<BookOpenCheck />} title={teacher ? 'No classes assigned to you for this exam' : 'No marks sheets for this exam'} description={teacher ? 'Ask your school admin to assign your classes and subjects in Settings → Staff & roles.' : 'Create the exam in Exams & grading. Sheets appear for every class and subject.'} action={!teacher ? <Link to="/institution/marks/setup" className={buttonClasses('primary')}>Set up exams</Link> : undefined} /></Card>}>
        {(list) => (teacher ? <MyClasses sheets={list} /> : <ReviewBoard sheets={list} canReview={can(user?.role, 'marks.review')} params={params} setParam={setParam} />)}
      </QueryState>
    </div>
  );
}

/** Teacher view: one card per class + subject, with progress. */
function MyClasses({ sheets }: { sheets: MarksSheet[] }) {
  const sorted = [...sheets].sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || a.classId.localeCompare(b.classId));
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {sorted.map((s) => {
        const pct = s.total ? Math.round((s.entered / s.total) * 100) : 0;
        const editable = s.status === 'not_started' || s.status === 'in_progress';
        return (
          <Card key={s.id} className="flex flex-col">
            <CardBody className="flex flex-1 flex-col gap-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-2xl font-medium tracking-tight">{s.classId} {s.subjectName}</p>
                  <p className="text-sm text-ink-muted">{s.examName}</p>
                </div>
                <SheetStatusBadge status={s.status} />
              </div>
              <div>
                <div className="mb-1.5 flex justify-between text-sm">
                  <span className="text-ink-muted">Marks entered</span>
                  <span className="font-medium tabular-nums">{s.entered}/{s.total}</span>
                </div>
                <Progress value={pct} label={`${s.entered} of ${s.total} entered`} />
              </div>
              <Link to={entryLink(s)} className={cn(buttonClasses(editable ? 'primary' : 'outline'), 'mt-auto')}>
                {editable ? <><PencilLine /> {s.entered ? 'Continue entering' : 'Start entering'}</> : <>View marks <ArrowRight /></>}
              </Link>
            </CardBody>
          </Card>
        );
      })}
    </div>
  );
}

/** Admin view: every sheet with status; approve and lock one by one or in bulk. */
function ReviewBoard({ sheets, canReview, params, setParam }: { sheets: MarksSheet[]; canReview: boolean; params: URLSearchParams; setParam: (k: string, v: string) => void }) {
  const toast = useToast();
  const status = params.get('status') ?? '';
  const grade = params.get('grade') ?? '';
  const subject = params.get('subject') ?? '';
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<'approve' | 'lock' | null>(null);
  const bulkMut = useAdminMutation((v: { ids: string[]; action: 'approve' | 'lock' }) => adminService.bulkSheets(v.ids, v.action));
  const one = useAdminMutation((v: { id: string; action: 'approve' | 'lock' }) => adminService.sheetAction(v.id, v.action));

  const counts = useMemo(() => Object.fromEntries(STATUSES.map((s) => [s, sheets.filter((x) => x.status === s).length])) as Record<SheetStatus, number>, [sheets]);
  const subjects = [...new Set(sheets.map((s) => s.subjectName))].sort();
  const filtered = sheets.filter((s) => (!status || s.status === status) && (!grade || s.classId.split('-')[0] === grade) && (!subject || s.subjectName === subject));
  const paged = usePaged(filtered, 25);
  const chosen = sheets.filter((s) => selected.has(s.id));
  const eligible = bulk === 'approve' ? chosen.filter((s) => s.status === 'submitted') : chosen.filter((s) => s.status === 'approved');

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setParam('status', status === s ? '' : s)}
            aria-pressed={status === s}
            className={cn('rounded-2xl p-4 text-left ring-1 transition-colors', status === s ? 'bg-navy-900 text-white ring-navy-900' : 'bg-white ring-line hover:bg-mint-50')}
          >
            <span className={cn('block text-sm', status === s ? 'text-navy-100' : 'text-ink-muted')}>{t.marks.status[s]}</span>
            <span className="text-3xl font-medium tabular-nums">{counts[s]}</span>
          </button>
        ))}
      </div>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap gap-2 border-b border-line p-4">
          <FilterSelect label="Grade" value={grade} onChange={(v) => setParam('grade', v)} options={[{ value: '', label: 'All grades' }, ...['8', '9', '10', '11', '12'].map((g) => ({ value: g, label: `Grade ${g}` }))]} />
          <FilterSelect label="Subject" value={subject} onChange={(v) => setParam('subject', v)} options={[{ value: '', label: 'All subjects' }, ...subjects.map((s) => ({ value: s, label: s }))]} />
        </div>
        {canReview && (
          <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
            <Button size="sm" variant="secondary" onClick={() => setBulk('approve')}><CheckCheck /> Approve submitted</Button>
            <Button size="sm" variant="secondary" onClick={() => setBulk('lock')}><Lock /> Lock approved</Button>
          </BulkBar>
        )}
        {filtered.length === 0 ? (
          <EmptyState title="No sheets match" description="Try another status, grade or subject." />
        ) : (
          <>
            <Table label="Marks sheets">
              <THead>
                {canReview && (
                  <Th className="w-10">
                    <Checkbox
                      label="Select all on this page"
                      checked={paged.slice.every((s) => selected.has(s.id))}
                      indeterminate={paged.slice.some((s) => selected.has(s.id))}
                      onChange={(v) => setSelected((cur) => {
                        const n = new Set(cur);
                        paged.slice.forEach((s) => (v ? n.add(s.id) : n.delete(s.id)));
                        return n;
                      })}
                    />
                  </Th>
                )}
                <Th>Class</Th>
                <Th>Subject</Th>
                <Th>Teacher</Th>
                <Th>Progress</Th>
                <Th>Status</Th>
                <Th>Source</Th>
                <Th>Updated</Th>
                <Th className="text-right">Action</Th>
              </THead>
              <tbody>
                {paged.slice.map((s) => (
                  <Tr key={s.id} selected={selected.has(s.id)}>
                    {canReview && (
                      <Td>
                        <Checkbox label={`Select ${s.classId} ${s.subjectName}`} checked={selected.has(s.id)} onChange={() => setSelected((cur) => {
                          const n = new Set(cur);
                          if (n.has(s.id)) n.delete(s.id);
                          else n.add(s.id);
                          return n;
                        })} />
                      </Td>
                    )}
                    <Td className="font-medium">{s.classId}</Td>
                    <Td>{s.subjectName}</Td>
                    <Td className="text-ink-soft">{s.teacherName ?? <span className="text-amber-ink">Not assigned</span>}</Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <Progress value={s.total ? (s.entered / s.total) * 100 : 0} className="w-20" label={`${s.entered} of ${s.total}`} />
                        <span className="text-xs text-ink-muted tabular-nums">{s.entered}/{s.total}</span>
                      </div>
                    </Td>
                    <Td><SheetStatusBadge status={s.status} /></Td>
                    <Td>{s.entered > 0 && <SourceBadge source={s.source} />}</Td>
                    <Td className="text-ink-soft whitespace-nowrap">{s.updatedAt ? formatRelative(s.updatedAt) : '—'}</Td>
                    <Td className="text-right whitespace-nowrap">
                      {canReview && s.status === 'submitted' && (
                        <Button size="sm" variant="secondary" className="mr-1.5" loading={one.isPending && one.variables?.id === s.id} onClick={async () => {
                          await one.mutateAsync({ id: s.id, action: 'approve' });
                          toast(`Approved ${s.classId} ${s.subjectName}`);
                        }}>
                          Approve
                        </Button>
                      )}
                      {canReview && s.status === 'approved' && (
                        <Button size="sm" variant="secondary" className="mr-1.5" loading={one.isPending && one.variables?.id === s.id} onClick={async () => {
                          await one.mutateAsync({ id: s.id, action: 'lock' });
                          toast(`Locked ${s.classId} ${s.subjectName}`, { body: 'Further edits need a reason and are logged.' });
                        }}>
                          <Lock /> Lock
                        </Button>
                      )}
                      <Link to={entryLink(s)} className={buttonClasses('ghost', 'sm')}>{s.status === 'submitted' ? 'Review' : 'Open'}</Link>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={paged.page} pages={paged.pages} onPage={paged.setPage} total={filtered.length} shown={paged.slice.length} />
          </>
        )}
      </Card>
      <ConfirmDialog
        open={!!bulk}
        onClose={() => setBulk(null)}
        loading={bulkMut.isPending}
        title={bulk === 'approve' ? `Approve ${eligible.length} marks sheets?` : `Lock ${eligible.length} marks sheets?`}
        confirmLabel={bulk === 'approve' ? 'Approve' : 'Lock'}
        onConfirm={async () => {
          try {
            const r = await bulkMut.mutateAsync({ ids: eligible.map((s) => s.id), action: bulk! });
            toast(`${bulk === 'approve' ? 'Approved' : 'Locked'} ${r.done} sheets`);
            setBulk(null);
            setSelected(new Set());
          } catch {
            /* inline */
          }
        }}
      >
        <div className="space-y-2 text-sm">
          <p>{eligible.length} of the {chosen.length} selected sheets are {bulk === 'approve' ? 'submitted and can be approved' : 'approved and can be locked'}. The rest are skipped.</p>
          {bulk === 'lock' && <p className="rounded-lg bg-amber-soft p-3 text-amber-ink">Locked marks are final. Changing them later needs a reason, and every change is written to the Activity Log.</p>}
          {bulkMut.error && <InlineError>{bulkMut.error instanceof ApiError ? bulkMut.error.message : t.errors.generic}</InlineError>}
        </div>
      </ConfirmDialog>
    </>
  );
}
