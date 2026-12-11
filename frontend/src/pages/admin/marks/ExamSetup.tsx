import { useEffect, useState } from 'react';
import { CalendarPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, ToggleChip } from '@/components/ui/form';
import { ConfirmDialog, InlineError, Notice, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, LoadingBlock, ErrorState } from '@/components/shared/States';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { useMarksMeta } from '@/components/admin/MarksCommon';
import { useAdminMutation, useGrading } from '@/hooks/useAdmin';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { formatDate } from '@/utils/formatDate';
import { t } from '@/strings';
import type { Exam, ExamComponent, ExamKind, GradeBand, GradingScale } from '@/types/admin';

const KINDS: { value: ExamKind; label: string }[] = [
  { value: 'unit_test', label: 'Unit test' },
  { value: 'half_yearly', label: 'Half-yearly' },
  { value: 'pre_board', label: 'Pre-board' },
  { value: 'final', label: 'Final / annual' },
];
const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : t.errors.generic);

export default function ExamSetup() {
  return (
    <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
      <Exams />
      <Grading />
    </div>
  );
}

// ---------------------------------------------------------------- exams

function Exams() {
  const meta = useMarksMeta();
  const toast = useToast();
  const [editing, setEditing] = useState<Exam | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Exam | null>(null);
  const del = useAdminMutation((id: string) => adminService.deleteExam(id));
  const exams = [...meta.exams].sort((a, b) => b.startDate.localeCompare(a.startDate));

  return (
    <Card>
      <CardHeader
        title="Exams"
        description="Each exam creates a marks sheet for every class and subject in its grades."
        action={<Button onClick={() => setEditing('new')}><Plus /> Add exam</Button>}
      />
      <CardBody>
        {meta.structure.isPending ? (
          <LoadingBlock rows={5} />
        ) : meta.structure.isError ? (
          <ErrorState error={meta.structure.error} onRetry={() => meta.structure.refetch()} />
        ) : !exams.length ? (
          <EmptyState icon={<CalendarPlus />} title="No exams yet" description="Add your first exam to start collecting marks." action={<Button onClick={() => setEditing('new')}>Add exam</Button>} />
        ) : (
          <Table label="Exams">
            <THead>
              <Th>Exam</Th>
              <Th>Grades</Th>
              <Th>Dates</Th>
              <Th className="text-right">Max / pass</Th>
              <Th>Source</Th>
              <Th><span className="sr-only">Actions</span></Th>
            </THead>
            <tbody>
              {exams.map((e) => (
                <Tr key={e.id}>
                  <Td>
                    <span className="block font-medium">{e.name}</span>
                    <span className="text-xs text-ink-muted">{e.academicYear} · {e.components.map((c) => `${c.label} ${c.max}`).join(' + ')}{e.id === meta.currentExamId && ' · current'}</span>
                  </Td>
                  <Td>{e.grades.join(', ')}</Td>
                  <Td className="whitespace-nowrap">{formatDate(e.startDate)}</Td>
                  <Td className="text-right tabular-nums">{e.maxMarks} / {e.passMarks}</Td>
                  <Td><SourceBadge source={e.source} /></Td>
                  <Td className="text-right whitespace-nowrap">
                    <Button size="icon" variant="ghost" aria-label={`Edit ${e.name}`} onClick={() => setEditing(e)}><Pencil /></Button>
                    <Button size="icon" variant="ghost" aria-label={`Delete ${e.name}`} onClick={() => setDeleting(e)}><Trash2 /></Button>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </CardBody>
      {editing && <ExamDialog exam={editing === 'new' ? null : editing} grades={meta.data?.profile.grades ?? []} year={meta.data?.profile.academicYear ?? ''} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => {
          setDeleting(null);
          del.reset();
        }}
        tone="danger"
        loading={del.isPending}
        title={`Delete ${deleting?.name ?? 'exam'}?`}
        description="Its marks sheets are removed too. Exams with locked marks can't be deleted."
        confirmLabel="Delete exam"
        onConfirm={() =>
          deleting &&
          del.mutate(deleting.id, {
            onSuccess: () => {
              toast('Exam deleted');
              setDeleting(null);
            },
          })
        }
      >
        <InlineError>{del.error ? errMsg(del.error) : null}</InlineError>
      </ConfirmDialog>
    </Card>
  );
}

function ExamDialog({ exam, grades, year, onClose }: { exam: Exam | null; grades: string[]; year: string; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(exam?.name ?? '');
  const [kind, setKind] = useState<ExamKind>(exam?.kind ?? 'unit_test');
  const [academicYear, setYear] = useState(exam?.academicYear ?? year);
  const [selGrades, setGrades] = useState<string[]>(exam?.grades ?? grades);
  const [startDate, setStart] = useState(exam?.startDate ?? '');
  const [passMarks, setPass] = useState(String(exam?.passMarks ?? ''));
  const [components, setComponents] = useState<ExamComponent[]>(exam?.components ?? [{ id: 'th', label: 'Theory', max: 80 }, { id: 'ia', label: 'Internal', max: 20 }]);
  const [error, setError] = useState<string | null>(null);
  const save = useAdminMutation((body: Omit<Exam, 'id' | 'source'>) => (exam ? adminService.updateExam(exam.id, body) : adminService.createExam(body)));
  const maxMarks = components.reduce((a, c) => a + (Number(c.max) || 0), 0);

  const submit = () => {
    const pass = Number(passMarks);
    if (!name.trim()) return setError('Give the exam a name, e.g. “Unit Test 2”.');
    if (!selGrades.length) return setError('Choose at least one grade.');
    if (!startDate) return setError('Choose the start date.');
    if (components.some((c) => !c.label.trim() || !(Number(c.max) > 0))) return setError('Each part needs a name and a maximum above 0.');
    if (!(pass > 0) || pass >= maxMarks) return setError(`Pass marks must be between 1 and ${maxMarks - 1}.`);
    setError(null);
    save.mutate(
      { name: name.trim(), kind, academicYear, grades: selGrades, startDate, maxMarks, passMarks: pass, components: components.map((c) => ({ ...c, max: Number(c.max) })) },
      {
        onSuccess: () => {
          toast(exam ? 'Exam updated' : 'Exam added', { body: exam ? undefined : 'Marks sheets are ready for teachers.' });
          onClose();
        },
        onError: (e) => setError(errMsg(e)),
      },
    );
  };

  return (
    <Dialog open onClose={onClose} title={exam ? `Edit ${exam.name}` : 'Add exam'} size="lg">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="ex-name"><Input id="ex-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Unit Test 2" /></Field>
        <Field label="Type" htmlFor="ex-kind">
          <Select id="ex-kind" value={kind} onChange={(e) => setKind(e.target.value as ExamKind)}>{KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</Select>
        </Field>
        <Field label="Academic year" htmlFor="ex-year"><Input id="ex-year" value={academicYear} onChange={(e) => setYear(e.target.value)} /></Field>
        <Field label="Starts on" htmlFor="ex-start"><Input id="ex-start" type="date" value={startDate} onChange={(e) => setStart(e.target.value)} /></Field>
      </div>
      <fieldset className="mt-4">
        <legend className="mb-2 text-sm font-medium">Grades</legend>
        <div className="flex flex-wrap gap-2">
          {grades.map((g) => (
            <ToggleChip key={g} selected={selGrades.includes(g)} onToggle={() => setGrades((s) => (s.includes(g) ? s.filter((x) => x !== g) : [...s, g]))}>Grade {g}</ToggleChip>
          ))}
        </div>
      </fieldset>
      <fieldset className="mt-5">
        <legend className="mb-2 text-sm font-medium">Parts and maximum marks</legend>
        <div className="space-y-2">
          {components.map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input aria-label={`Part ${i + 1} name`} value={c.label} onChange={(e) => setComponents((l) => l.map((x, j) => (j === i ? { ...x, label: e.target.value, id: x.id || e.target.value.slice(0, 3).toLowerCase() } : x)))} />
              <Input aria-label={`Part ${i + 1} maximum`} inputMode="numeric" className="w-28" value={c.max || ''} onChange={(e) => setComponents((l) => l.map((x, j) => (j === i ? { ...x, max: Number(e.target.value.replace(/\D/g, '')) } : x)))} />
              <Button size="icon" variant="ghost" aria-label={`Remove part ${i + 1}`} disabled={components.length === 1} onClick={() => setComponents((l) => l.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={() => setComponents((l) => [...l, { id: `p${l.length + 1}`, label: '', max: 0 }])}><Plus /> Add part</Button>
          <span className="text-sm">Total out of <strong className="tabular-nums">{maxMarks}</strong></span>
        </div>
      </fieldset>
      <Field label="Pass marks (per subject)" htmlFor="ex-pass" className="mt-4 max-w-48"><Input id="ex-pass" inputMode="numeric" value={passMarks} onChange={(e) => setPass(e.target.value.replace(/\D/g, ''))} /></Field>
      {exam?.source === 'synced' && <Notice tone="info" className="mt-4">This exam comes from your school system. Changes here may be overwritten at the next sync.</Notice>}
      <InlineError className="mt-4">{error}</InlineError>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>{t.common.cancel}</Button>
        <Button onClick={submit} loading={save.isPending}>{exam ? 'Save changes' : 'Add exam'}</Button>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- grading scale

/** Problems with a scale: overlapping bands or gaps between 0 and 100. */
export function scaleProblems(bands: GradeBand[]) {
  const issues: string[] = [];
  const sorted = [...bands].sort((a, b) => a.min - b.min);
  sorted.forEach((b) => {
    if (!b.grade.trim()) issues.push('Every band needs a grade name.');
    if (b.min > b.max) issues.push(`${b.grade}: the lowest mark (${b.min}) is above the highest (${b.max}).`);
  });
  if (sorted[0] && sorted[0].min > 0) issues.push(`Marks 0 to ${sorted[0].min - 1}% have no grade.`);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (cur.min <= prev.max) issues.push(`${prev.grade} and ${cur.grade} overlap at ${cur.min}%.`);
    else if (cur.min > prev.max + 1) issues.push(`Marks ${prev.max + 1} to ${cur.min - 1}% have no grade.`);
  }
  const top = sorted.at(-1);
  if (top && top.max < 100) issues.push(`Marks ${top.max + 1} to 100% have no grade.`);
  return [...new Set(issues)];
}

function Grading() {
  const q = useGrading();
  const toast = useToast();
  const [scale, setScale] = useState<GradingScale | null>(null);
  const save = useAdminMutation((s: GradingScale) => adminService.saveGrading(s));
  useEffect(() => {
    if (q.data && !scale) setScale(q.data.scale);
  }, [q.data, scale]);

  if (q.isPending || !scale) return <Card><CardBody><LoadingBlock rows={6} /></CardBody></Card>;
  if (q.isError) return <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>;

  const problems = scaleProblems(scale.bands);
  const setBand = (i: number, patch: Partial<GradeBand>) => setScale({ ...scale, preset: 'Custom', bands: scale.bands.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  const num = (v: string) => Math.max(0, Math.min(100, Number(v.replace(/\D/g, '')) || 0));

  return (
    <Card>
      <CardHeader title="Grading scale" description="Used to grade marks and print report cards. Percentages are per subject." />
      <CardBody className="space-y-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Start from a preset">
          {Object.entries(q.data.presets).map(([k, p]) => (
            <Button key={k} size="sm" variant={scale.preset === p.preset ? 'navy' : 'outline'} onClick={() => setScale(structuredClone(p))}>{k}</Button>
          ))}
          {scale.preset === 'Custom' && <span className="self-center text-sm text-ink-muted">Custom</span>}
        </div>
        <table className="w-full text-sm">
          <caption className="sr-only">Grade bands</caption>
          <thead>
            <tr className="text-left text-xs text-ink-muted uppercase">
              <th className="pb-2 font-medium">Grade</th>
              <th className="pb-2 font-medium">From %</th>
              <th className="pb-2 font-medium">To %</th>
              <th className="pb-2 font-medium">Remark</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {scale.bands.map((b, i) => (
              <tr key={i}>
                <td className="py-1 pr-2"><Input aria-label={`Band ${i + 1} grade`} className="h-9 w-16" value={b.grade} onChange={(e) => setBand(i, { grade: e.target.value })} /></td>
                <td className="py-1 pr-2"><Input aria-label={`${b.grade} from`} className="h-9 w-20" inputMode="numeric" value={b.min} onChange={(e) => setBand(i, { min: num(e.target.value) })} /></td>
                <td className="py-1 pr-2"><Input aria-label={`${b.grade} to`} className="h-9 w-20" inputMode="numeric" value={b.max} onChange={(e) => setBand(i, { max: num(e.target.value) })} /></td>
                <td className="py-1 pr-2"><Input aria-label={`${b.grade} remark`} className="h-9" value={b.remark ?? ''} onChange={(e) => setBand(i, { remark: e.target.value })} /></td>
                <td><Button size="icon" variant="ghost" aria-label={`Remove ${b.grade}`} onClick={() => setScale({ ...scale, preset: 'Custom', bands: scale.bands.filter((_, j) => j !== i) })}><Trash2 /></Button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <Button variant="ghost" size="sm" onClick={() => setScale({ ...scale, preset: 'Custom', bands: [...scale.bands, { grade: '', min: 0, max: 0 }] })}><Plus /> Add band</Button>
        {problems.length > 0 && (
          <InlineError>
            <ul className="list-disc pl-4">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
          </InlineError>
        )}
        <InlineError>{save.error ? errMsg(save.error) : null}</InlineError>
        <div className="flex justify-end">
          <Button disabled={problems.length > 0} loading={save.isPending} onClick={() => save.mutate(scale, { onSuccess: () => toast('Grading scale saved', { body: 'New grades apply to every exam that is not locked.' }) })}>Save scale</Button>
        </div>
      </CardBody>
    </Card>
  );
}
