import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, ClipboardList, Clock, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, ToggleChip } from '@/components/ui/form';
import { Progress } from '@/components/ui/misc';
import { ConfirmDialog, FilterSelect, InlineError, Pagination, Table, Td, Th, THead, Tr, usePaged } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { AssessmentBadge } from '@/components/admin/StatusBadges';
import { HBarChart } from '@/components/admin/Charts';
import { useAdminMutation, useAssessmentResults, useAssessments, useStructure } from '@/hooks/useAdmin';
import { useAuth } from '@/hooks/useAuth';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { can } from '@/lib/permissions';
import { formatDate } from '@/utils/formatDate';
import { t } from '@/strings';
import type { Assessment } from '@/types/admin';

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : t.errors.generic);

export default function Assessments() {
  const { user } = useAuth();
  const manage = can(user?.role, 'assessments.manage');
  const q = useAssessments();
  const toast = useToast();
  const [assigning, setAssigning] = useState<Assessment | null>(null);
  const [reminding, setReminding] = useState<Assessment | null>(null);
  const [viewing, setViewing] = useState('');
  const remind = useAdminMutation((id: string) => adminService.remindAssessment(id));
  const current = viewing || q.data?.[0]?.id || '';

  return (
    <>
      <PageHeader title={t.assessments.title} description={t.assessments.description} />
      {q.isPending ? <Card><LoadingBlock rows={6} /></Card> : q.isError ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : !q.data.length ? (
        <Card><EmptyState icon={<ClipboardList />} title="No assessments available" description="Raahi's career-interest assessments will appear here." /></Card>
      ) : (
        <div className="space-y-6">
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {q.data.map((a) => {
              const pct = a.assigned ? Math.round((a.completed / a.assigned) * 100) : 0;
              const notStarted = a.assigned - a.completed - a.inProgress;
              return (
                <li key={a.id}>
                  <Card className="flex h-full flex-col p-5">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-semibold">{a.name}</h2>
                      <span className="flex shrink-0 items-center gap-1 text-xs text-ink-muted"><Clock className="size-3.5" aria-hidden /> {a.durationMin} min</span>
                    </div>
                    <p className="mt-1 flex-1 text-sm text-ink-soft">{a.description}</p>
                    {a.assigned ? (
                      <div className="mt-4 space-y-2">
                        <Progress value={pct} label={`${a.completed} of ${a.assigned} completed`} />
                        <p className="text-sm"><strong className="tabular-nums">{a.completed}</strong>/{a.assigned} done · {a.inProgress} in progress · {notStarted} not started</p>
                        <p className="text-xs text-ink-muted">Due {formatDate(a.dueDate)} · Grades {a.audience.grades.join(', ')}</p>
                      </div>
                    ) : (
                      <p className="mt-4 text-sm text-ink-muted">Not assigned yet.</p>
                    )}
                    <div className="mt-4 flex flex-wrap gap-2">
                      {manage && <Button size="sm" variant={a.assigned ? 'outline' : 'primary'} onClick={() => setAssigning(a)}><UserPlus /> Assign</Button>}
                      {manage && notStarted + a.inProgress > 0 && <Button size="sm" variant="outline" onClick={() => setReminding(a)}><BellRing /> Remind</Button>}
                      {a.assigned > 0 && <Button size="sm" variant="ghost" onClick={() => setViewing(a.id)}>Results</Button>}
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
          {current && <Results id={current} name={q.data.find((a) => a.id === current)?.name ?? ''} />}
        </div>
      )}
      {assigning && <AssignDialog a={assigning} onClose={() => setAssigning(null)} />}
      <ConfirmDialog
        open={!!reminding}
        onClose={() => setReminding(null)}
        loading={remind.isPending}
        title={`Remind students about ${reminding?.name}?`}
        description={reminding ? `${reminding.assigned - reminding.completed} students who haven't finished get a reminder in the Raahi app.` : undefined}
        confirmLabel="Send reminder"
        onConfirm={() => reminding && remind.mutate(reminding.id, { onSuccess: (r) => { toast(`Reminded ${r.reminded} students`); setReminding(null); } })}
      />
    </>
  );
}

function AssignDialog({ a, onClose }: { a: Assessment; onClose: () => void }) {
  const structure = useStructure();
  const toast = useToast();
  const grades = structure.data?.profile.grades ?? [];
  const sections = [...new Set(structure.data?.classes.map((c) => c.section) ?? [])].sort();
  const [g, setG] = useState<string[]>(a.audience.grades);
  const [s, setS] = useState<string[]>(a.audience.sections.length ? a.audience.sections : sections);
  const [due, setDue] = useState(a.dueDate?.slice(0, 10) ?? '');
  const [error, setError] = useState<string | null>(null);
  const assign = useAdminMutation((b: { grades: string[]; sections: string[]; dueDate?: string }) => adminService.assignAssessment(a.id, b));
  const count = (structure.data?.classes ?? []).filter((c) => g.includes(c.grade) && s.includes(c.section)).reduce((n, c) => n + (c.studentCount ?? 0), 0);
  const tog = (l: string[], v: string) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
  return (
    <Dialog open onClose={onClose} title={`Assign ${a.name}`} description="Students see it in their Raahi app. Those who already have it are skipped.">
      <fieldset><legend className="mb-2 text-sm font-medium">Grades</legend><div className="flex flex-wrap gap-2">{grades.map((x) => <ToggleChip key={x} selected={g.includes(x)} onToggle={() => setG(tog(g, x))}>Grade {x}</ToggleChip>)}</div></fieldset>
      <fieldset className="mt-4"><legend className="mb-2 text-sm font-medium">Sections</legend><div className="flex flex-wrap gap-2">{sections.map((x) => <ToggleChip key={x} selected={s.includes(x)} onToggle={() => setS(tog(s, x))}>{x}</ToggleChip>)}</div></fieldset>
      <Field label="Due date" htmlFor="due" optional className="mt-4 max-w-56"><Input id="due" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      <p className="mt-4 rounded-lg bg-canvas p-3 text-sm">About <strong className="tabular-nums">{count}</strong> students in the chosen classes.</p>
      <InlineError className="mt-3">{error}</InlineError>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>{t.common.cancel}</Button>
        <Button
          loading={assign.isPending}
          onClick={() => {
            if (!g.length || !s.length) return setError('Choose at least one grade and one section.');
            assign.mutate({ grades: g, sections: s, dueDate: due || undefined }, { onSuccess: (r) => { toast(`Assigned to ${r.assigned} students`, { body: r.alreadyAssigned ? `${r.alreadyAssigned} already had it.` : undefined }); onClose(); }, onError: (e) => setError(errMsg(e)) });
          }}
        >
          Assign
        </Button>
      </div>
    </Dialog>
  );
}

function Results({ id, name }: { id: string; name: string }) {
  const q = useAssessmentResults(id);
  const [cls, setCls] = useState('');
  const [status, setStatus] = useState('');
  const list = useMemo(() => (q.data ?? []).filter((r) => (!cls || r.classId === cls) && (!status || r.status === status)), [q.data, cls, status]);
  const paged = usePaged(list, 25);
  const clusters = useMemo(() => {
    const m = new Map<string, number>();
    (q.data ?? []).forEach((r) => r.cluster && m.set(r.cluster, (m.get(r.cluster) ?? 0) + 1));
    return [...m].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [q.data]);
  const byClass = useMemo(() => {
    const m = new Map<string, { done: number; total: number }>();
    (q.data ?? []).forEach((r) => { const c = m.get(r.classId) ?? { done: 0, total: 0 }; c.total++; if (r.status === 'completed') c.done++; m.set(r.classId, c); });
    return [...m].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));
  }, [q.data]);

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
      <Card>
        <CardHeader title={`Results · ${name}`} />
        <CardBody className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <FilterSelect label="Class" value={cls} onChange={setCls} options={[{ value: '', label: 'All classes' }, ...byClass.map(([c]) => ({ value: c, label: c }))]} />
            <FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: '', label: 'Any status' }, { value: 'completed', label: 'Completed' }, { value: 'in_progress', label: 'In progress' }, { value: 'assigned', label: 'Not started' }]} />
          </div>
          {q.isPending ? <LoadingBlock rows={8} /> : !list.length ? <EmptyState title="No students match" /> : (
            <>
              <Table label="Assessment results">
                <THead><Th>Student</Th><Th>Class</Th><Th>Status</Th><Th>Top interests</Th><Th>Career area</Th></THead>
                <tbody>
                  {paged.slice.map((r) => (
                    <Tr key={r.studentId}>
                      <Td><Link to={`/institution/students/${encodeURIComponent(r.studentId)}?tab=assessments`} className="font-medium hover:underline">{r.name}</Link></Td>
                      <Td>{r.classId}</Td>
                      <Td><AssessmentBadge status={r.status} /></Td>
                      <Td className="text-ink-soft">{r.topInterests?.join(', ') ?? '—'}</Td>
                      <Td>{r.cluster ?? '—'}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
              <Pagination page={paged.page} pages={paged.pages} onPage={paged.setPage} total={list.length} shown={paged.slice.length} />
            </>
          )}
        </CardBody>
      </Card>
      <div className="space-y-5">
        <Card>
          <CardHeader title="Completion by class" />
          <CardBody className="space-y-2">
            {byClass.map(([c, v]) => (
              <div key={c} className="flex items-center gap-3 text-sm">
                <span className="w-12 font-medium">{c}</span>
                <Progress className="flex-1" value={v.total ? (v.done / v.total) * 100 : 0} label={`${c}: ${v.done} of ${v.total}`} />
                <span className="w-14 text-right tabular-nums text-ink-muted">{v.done}/{v.total}</span>
              </div>
            ))}
          </CardBody>
        </Card>
        {clusters.length > 0 && (
          <Card>
            <CardHeader title="Career areas" description="From completed assessments." />
            <CardBody><HBarChart data={clusters} label="Students by career area" /></CardBody>
          </Card>
        )}
      </div>
    </div>
  );
}
