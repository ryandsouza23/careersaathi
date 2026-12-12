import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCheck, Download, FileScan, FileSpreadsheet, ScanText } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/form';
import { Tabs } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog, Dropzone, InlineError, Notice, Pagination, Table, Td, Th, THead, Tr, usePaged } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, LoadingBlock } from '@/components/shared/States';
import { DocumentPage } from '@/components/admin/DocumentPreview';
import { ClassSelect, ExamSelect, useMarksMeta } from '@/components/admin/MarksCommon';
import { usePlanFeature, useAdminMutation, useReportCardImports } from '@/hooks/useAdmin';
import { useInstitutionStudents } from '@/hooks/useStudents';
import { useAuth } from '@/hooks/useAuth';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { downloadWorkbook, readSheet } from '@/lib/sheet';
import { isAdminRole, isTeacherRole } from '@/lib/permissions';
import { formatStudentId } from '@/utils/text';
import { formatRelative } from '@/utils/formatDate';
import { cn } from '@/lib/cn';
import { t } from '@/strings';
import type { ExtractedField, ImportSummary, MarkCode, ReportCardImport } from '@/types/admin';

const errMsg = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : t.errors.generic);

export default function MarksImport() {
  const { user } = useAuth();
  const hasFeature = usePlanFeature();
  const admin = isAdminRole(user?.role) && hasFeature('report_card_reading');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'cards' && admin ? 'cards' : 'excel';
  return (
    <div className="space-y-5">
      <Tabs
        items={[{ id: 'excel', label: 'Marks from Excel' }, ...(admin ? [{ id: 'cards', label: 'Scanned report cards' }] : [])]}
        value={tab}
        onChange={(id) => {
          const n = new URLSearchParams(params);
          n.set('tab', id);
          setParams(n, { replace: true });
        }}
      />
      {tab === 'excel' ? <ExcelImport /> : <ReportCardImportTab />}
    </div>
  );
}

// ---------------------------------------------------------------- Excel import

interface MarkRow {
  row: number;
  studentId?: string;
  name: string;
  values: { subjectId: string; components: Record<string, number | null>; code?: MarkCode }[];
  errors: string[];
}

function ExcelImport() {
  const meta = useMarksMeta();
  const { user } = useAuth();
  const toast = useToast();
  const [params] = useSearchParams();
  const students = useInstitutionStudents();
  const teacher = isTeacherRole(user?.role);
  const myClasses = teacher ? [...new Set(meta.data?.myAssignments.map((a) => a.classId) ?? [])] : undefined;
  const [examId, setExam] = useState(params.get('exam') || meta.currentExamId);
  const [classId, setClass] = useState(params.get('class') || myClasses?.[0] || '10-A');
  const [rows, setRows] = useState<MarkRow[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<ImportSummary | null>(null);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const save = useAdminMutation(adminService.importMarks);

  const exam = meta.exams.find((e) => e.id === (examId || meta.currentExamId));
  const roster = useMemo(() => (students.data ?? []).filter((s) => `${s.class}-${s.section}` === classId && !s.archived), [students.data, classId]);
  const subjects = useMemo(() => {
    const cls = meta.classes.find((c) => c.id === classId);
    const all = (meta.data?.subjects ?? []).filter((s) => cls && s.grades.includes(cls.grade) && (!s.streams || !cls.stream || s.streams.includes(cls.stream)));
    return teacher ? all.filter((s) => meta.data?.myAssignments.some((a) => a.classId === classId && a.subjectId === s.id)) : all;
  }, [meta.classes, meta.data, classId, teacher]);
  const header = (sub: string, label: string, max: number) => `${sub} · ${label} (/${max})`;

  const template = async () => {
    if (!exam) return;
    const head = ['Student ID', 'Admission no', 'Name', ...subjects.flatMap((s) => [...exam.components.map((c) => header(s.name, c.label, c.max)), `${s.name} · AB/EX/ML`])];
    await downloadWorkbook(`${exam.name} ${classId} marks.xlsx`, [
      { name: `${classId} marks`, rows: [head, ...roster.map((s) => [formatStudentId(s.studentId, s.institutionCode), s.studentCode, s.name, ...head.slice(3).map(() => '')])] },
    ]);
  };

  const onFile = async (files: File[]) => {
    if (!exam) return;
    setError(null);
    setBusy(true);
    try {
      const sheet = await readSheet(files[0]);
      const missing = subjects.filter((s) => !exam.components.some((c) => sheet.headers.includes(header(s.name, c.label, c.max))));
      if (missing.length === subjects.length)
        throw new Error(`None of the subject columns match ${exam.name}. Download the template for ${classId} and copy your marks into it.`);
      const parsed: MarkRow[] = sheet.rows.map((r, i) => {
        const id = (r['Student ID'] ?? '').replace(/\D/g, '');
        const adm = r['Admission no'] ?? '';
        const s = roster.find((x) => x.studentId === id || x.studentCode === adm) ?? (students.data ?? []).find((x) => x.studentId === id);
        const errors: string[] = [];
        if (!s) errors.push(`No student with ID ${r['Student ID'] || adm || '(blank)'} in Raahi.`);
        else if (`${s.class}-${s.section}` !== classId) errors.push(`${s.name} is in ${s.class}-${s.section}, not ${classId}.`);
        const values = subjects.flatMap((sub) => {
          const code = (r[`${sub.name} · AB/EX/ML`] ?? '').toUpperCase() as MarkCode;
          if (code && !['AB', 'EX', 'ML'].includes(code)) errors.push(`${sub.name}: "${code}" isn't a code. Use AB, EX or ML.`);
          const components: Record<string, number | null> = {};
          let any = false;
          exam.components.forEach((c) => {
            const raw = r[header(sub.name, c.label, c.max)]?.trim() ?? '';
            if (!raw) return void (components[c.id] = null);
            any = true;
            const n = Number(raw);
            if (Number.isNaN(n)) errors.push(`${sub.name} ${c.label}: "${raw}" isn't a number.`);
            else if (n < 0 || n > c.max) errors.push(t.marks.aboveMax(sub.name, c.label, n, c.max));
            components[c.id] = Number.isNaN(n) ? null : n;
          });
          return any || code ? [{ subjectId: sub.id, components, code: code || undefined }] : [];
        });
        return { row: i + 2, studentId: s?.studentId, name: s?.name ?? r['Name'] ?? '—', values, errors };
      });
      setRows(parsed);
      setFileName(sheet.fileName);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const good = rows?.filter((r) => !r.errors.length && r.values.length) ?? [];
  const bad = rows?.filter((r) => r.errors.length) ?? [];
  const shown = onlyErrors ? bad : rows ?? [];
  const paged = usePaged(shown, 25);

  if (done)
    return (
      <Card>
        <EmptyState
          icon={<CheckCheck />}
          title="Marks imported"
          description={`${done.added} added, ${done.updated} updated, ${done.skipped} skipped (locked or not your subject), ${done.failed} with errors not imported.`}
          action={<Button onClick={() => { setDone(null); setRows(null); }}>Import another file</Button>}
        />
      </Card>
    );

  return (
    <Card>
      <CardHeader title="Import marks from Excel" description="Download the template for a class, fill it in or paste your own sheet into it, then upload. Nothing is saved until you confirm." icon={<FileSpreadsheet />} />
      <CardBody className="space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <ExamSelect value={examId} onChange={(v) => { setExam(v); setRows(null); }} />
          <ClassSelect value={classId} onChange={(v) => { setClass(v); setRows(null); }} only={myClasses} />
          <Button variant="outline" onClick={() => void template()} disabled={!exam || !roster.length}><Download /> Download template ({roster.length} students)</Button>
        </div>
        {!rows ? (
          <>
            <Dropzone onFiles={onFile} accept=".xlsx,.xls,.csv" busy={busy} />
            <InlineError>{error}</InlineError>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <Badge tone="ok">{good.length} ready</Badge>
              {bad.length > 0 && <Badge tone="danger">{bad.length} with problems</Badge>}
              <span className="text-ink-muted">from {fileName}</span>
              {bad.length > 0 && (
                <label className="ml-auto flex items-center gap-2"><input type="checkbox" className="size-4 accent-teal-600" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} /> Show only problems</label>
              )}
            </div>
            <Table label="Marks to import">
              <THead>
                <Th>Row</Th>
                <Th>Student</Th>
                <Th>Subjects</Th>
                <Th>Check</Th>
              </THead>
              <tbody>
                {paged.slice.map((r) => (
                  <Tr key={r.row} className={r.errors.length ? 'bg-danger-soft/40' : undefined}>
                    <Td className="tabular-nums text-ink-muted">{r.row}</Td>
                    <Td className="font-medium">{r.name}</Td>
                    <Td>{r.values.length ? `${r.values.length} subjects` : <span className="text-ink-muted">No marks</span>}</Td>
                    <Td>{r.errors.length ? <ul className="text-danger-ink">{r.errors.map((e) => <li key={e}>{e}</li>)}</ul> : r.values.length ? <span className="text-ok-ink">OK</span> : <span className="text-ink-muted">Skipped</span>}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={paged.page} pages={paged.pages} onPage={paged.setPage} total={shown.length} shown={paged.slice.length} />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setRows(null)}>Choose a different file</Button>
              <Button disabled={!good.length} onClick={() => setConfirm(true)}>Import {good.length} students</Button>
            </div>
          </>
        )}
      </CardBody>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        loading={save.isPending}
        title={`Import marks for ${classId}?`}
        confirmLabel="Import marks"
        onConfirm={() =>
          exam &&
          save.mutate(
            { examId: exam.id, fileName, failed: bad.length, rows: good.flatMap((r) => r.values.map((v) => ({ studentId: r.studentId!, subjectId: v.subjectId, components: v.components, code: v.code }))) },
            {
              onSuccess: (s) => {
                setConfirm(false);
                setDone(s);
                toast('Marks imported', { body: `${s.added + s.updated} students updated in ${exam.name}.` });
              },
            },
          )
        }
      >
        <ul className="space-y-1 text-sm">
          <li><strong>{good.length}</strong> students will get marks in <strong>{exam?.name}</strong>, marked “Imported”.</li>
          <li>Existing marks for the same subjects are replaced. Locked subjects are skipped.</li>
          {bad.length > 0 && <li className="text-danger-ink">{bad.length} rows with problems will not be imported.</li>}
        </ul>
        <InlineError className="mt-3">{save.error ? errMsg(save.error) : null}</InlineError>
      </ConfirmDialog>
    </Card>
  );
}

// ---------------------------------------------------------------- scanned report cards

function ReportCardImportTab() {
  const q = useReportCardImports();
  const meta = useMarksMeta();
  const toast = useToast();
  const [examId, setExam] = useState(meta.pastExams.find((e) => e.id === 'ex-fn-2526')?.id ?? meta.currentExamId);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | ReportCardImport['status']>('all');
  const upload = useAdminMutation((files: File[]) => adminService.uploadReportCards(examId, files.map((f) => ({ name: f.name }))));
  const approveAll = useAdminMutation(async (ids: string[]) => {
    let ok = 0;
    for (const id of ids) {
      try {
        await adminService.updateReportCardImport(id, { approve: true });
        ok++;
      } catch {
        /* counted as skipped */
      }
    }
    return { ok, skipped: ids.length - ok };
  });
  const [confirmAll, setConfirmAll] = useState(false);

  const list = q.data ?? [];
  const shown = filter === 'all' ? list : list.filter((r) => r.status === filter);
  const highConfidence = list.filter((r) => r.status === 'needs_review' && r.fields.every((f) => f.confidence >= 0.8));
  const counts = { needs_review: list.filter((r) => r.status === 'needs_review').length, unmatched: list.filter((r) => r.status === 'unmatched').length, approved: list.filter((r) => r.status === 'approved').length };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Read marks from scanned report cards" description="Upload PDFs or photos of past report cards. Raahi reads the marks and you check them before anything is saved." icon={<ScanText />} />
        <CardBody className="space-y-4">
          <ExamSelect value={examId} onChange={setExam} onlyPast />
          <Dropzone
            multiple
            accept=".pdf,.jpg,.jpeg,.png"
            title="Drop report cards here"
            hint="PDF, JPG or PNG. Name files with the admission number (e.g. 0024.pdf) to match students automatically."
            icon={<FileScan />}
            busy={upload.isPending}
            onFiles={(files) => upload.mutate(files, { onSuccess: (r) => toast(`Read ${r.length} report cards`, { body: `${r.filter((x) => x.studentId).length} matched to students. Check the marks below.` }) })}
          />
          <InlineError>{upload.error ? errMsg(upload.error) : null}</InlineError>
          <Notice tone="info">Demo mode: reading is simulated. Marks with low confidence are highlighted so you check them first.</Notice>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Check and approve"
          description="Approved marks are saved to each student's profile, marked “Imported”."
          action={highConfidence.length > 0 && <Button variant="outline" onClick={() => setConfirmAll(true)}><CheckCheck /> Approve {highConfidence.length} high-confidence</Button>}
        />
        <CardBody>
          <div className="mb-4 flex flex-wrap gap-2">
            {(['all', 'needs_review', 'unmatched', 'approved'] as const).map((f) => (
              <Button key={f} size="sm" variant={filter === f ? 'navy' : 'outline'} onClick={() => setFilter(f)}>
                {f === 'all' ? `All ${list.length}` : f === 'needs_review' ? `To check ${counts.needs_review}` : f === 'unmatched' ? `No student ${counts.unmatched}` : `Approved ${counts.approved}`}
              </Button>
            ))}
          </div>
          {q.isPending ? (
            <LoadingBlock rows={5} />
          ) : !shown.length ? (
            <EmptyState icon={<FileScan />} title="Nothing here yet" description="Uploaded report cards appear here for checking." />
          ) : (
            <Table label="Report cards read">
              <THead>
                <Th>File</Th>
                <Th>Student</Th>
                <Th>Exam</Th>
                <Th>Confidence</Th>
                <Th>Status</Th>
                <Th><span className="sr-only">Actions</span></Th>
              </THead>
              <tbody>
                {shown.map((r) => {
                  const low = r.fields.filter((f) => f.confidence < 0.8).length;
                  return (
                    <Tr key={r.id}>
                      <Td className="font-medium">{r.fileName}<span className="block text-xs font-normal text-ink-muted">{formatRelative(r.uploadedAt)}</span></Td>
                      <Td>{r.studentName ?? <span className="text-amber-ink">Not matched</span>}</Td>
                      <Td>{meta.exams.find((e) => e.id === r.examId)?.name ?? r.examId}</Td>
                      <Td>{low ? <Badge tone="amber">{low} to check</Badge> : <Badge tone="ok">High</Badge>}</Td>
                      <Td>
                        <Badge tone={r.status === 'approved' ? 'ok' : r.status === 'unmatched' ? 'amber' : 'info'}>
                          {r.status === 'approved' ? 'Approved' : r.status === 'unmatched' ? 'Needs a student' : 'To check'}
                        </Badge>
                      </Td>
                      <Td className="text-right">
                        <Button size="sm" variant={r.status === 'approved' ? 'ghost' : 'secondary'} onClick={() => setReviewing(r.id)}>{r.status === 'approved' ? 'View' : 'Review'}</Button>
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </CardBody>
      </Card>

      {reviewing && <ReviewDialog item={list.find((r) => r.id === reviewing)!} onClose={() => setReviewing(null)} onNext={() => {
        const next = list.find((r) => r.id !== reviewing && r.status !== 'approved');
        setReviewing(next?.id ?? null);
      }} />}
      <ConfirmDialog
        open={confirmAll}
        onClose={() => setConfirmAll(false)}
        loading={approveAll.isPending}
        title={`Approve ${highConfidence.length} report cards?`}
        description="Only report cards matched to a student where every mark was read with high confidence are included."
        confirmLabel="Approve all"
        onConfirm={() => approveAll.mutate(highConfidence.map((r) => r.id), { onSuccess: (r) => { setConfirmAll(false); toast(`${r.ok} report cards approved`, { body: r.skipped ? `${r.skipped} need checking first.` : undefined }); } })}
      />
    </div>
  );
}

function ReviewDialog({ item, onClose, onNext }: { item: ReportCardImport; onClose: () => void; onNext: () => void }) {
  const toast = useToast();
  const students = useInstitutionStudents();
  const [fields, setFields] = useState<ExtractedField[]>(item.fields);
  const [studentId, setStudentId] = useState(item.studentId ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = useAdminMutation(async (approve: boolean) => {
    if (studentId && studentId !== item.studentId) await adminService.updateReportCardImport(item.id, { studentId });
    return adminService.updateReportCardImport(item.id, { fields, approve });
  });
  const locked = item.status === 'approved';
  const doc = { id: item.id, fileName: item.fileName, type: 'report_card' as const, year: '', sizeKb: 300, mime: 'application/pdf' as const, uploadedAt: item.uploadedAt, uploadedBy: '', source: 'imported' as const, matched: !!item.studentId, studentName: item.studentName };

  const submit = (approve: boolean) => {
    setError(null);
    if (approve && !studentId) return setError('Choose which student this report card belongs to.');
    const over = fields.find((f) => (f.marks ?? 0) > f.max);
    if (over) return setError(`${over.subject} marks ${over.marks} are above the maximum of ${over.max}.`);
    save.mutate(approve, {
      onSuccess: () => {
        toast(approve ? 'Report card approved' : 'Changes saved', { body: approve ? 'Marks are now on the student profile.' : undefined });
        if (approve) onNext();
      },
      onError: (e) => setError(errMsg(e)),
    });
  };

  return (
    <Dialog open onClose={onClose} title={`Check ${item.fileName}`} description="Compare the marks read with the original. Fix anything that's wrong." size="xl">
      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <div className="max-h-[65vh] overflow-auto rounded-2xl bg-canvas p-3"><DocumentPage doc={doc} /></div>
        <div className="space-y-4">
          <label className="block text-sm font-medium">
            Student
            <Select className="mt-1.5" value={studentId} onChange={(e) => setStudentId(e.target.value)} disabled={locked}>
              <option value="">Choose a student…</option>
              {(students.data ?? []).map((s) => <option key={s.studentId} value={s.studentId}>{s.name} · {s.class}-{s.section} · {formatStudentId(s.studentId, s.institutionCode)}</option>)}
            </Select>
            {item.matchedBy === 'filename' && <span className="mt-1 block text-xs font-normal text-ink-muted">Matched from the file name.</span>}
          </label>
          <table className="w-full text-sm">
            <caption className="sr-only">Marks read from the report card</caption>
            <thead><tr className="text-left text-xs text-ink-muted uppercase"><th className="pb-2 font-medium">Subject</th><th className="pb-2 font-medium">Marks</th><th className="pb-2 font-medium">Confidence</th></tr></thead>
            <tbody>
              {fields.map((f, i) => {
                const low = f.confidence < 0.8;
                return (
                  <tr key={f.subject} className={cn(low && 'bg-amber-soft/60')}>
                    <td className="py-1.5 pr-2 pl-2 font-medium">{f.subject}</td>
                    <td className="py-1.5 pr-2">
                      <span className="flex items-center gap-1.5">
                        <Input
                          aria-label={`${f.subject} marks out of ${f.max}`}
                          className={cn('h-9 w-20', (f.marks ?? 0) > f.max && 'border-danger-ink')}
                          inputMode="numeric"
                          disabled={locked}
                          value={f.marks ?? ''}
                          onChange={(e) => setFields((l) => l.map((x, j) => (j === i ? { ...x, marks: e.target.value === '' ? null : Number(e.target.value.replace(/\D/g, '')) } : x)))}
                        />
                        <span className="text-ink-muted">/ {f.max}</span>
                      </span>
                    </td>
                    <td className="py-1.5">{low ? <Badge tone="amber">Check · {Math.round(f.confidence * 100)}%</Badge> : <span className="text-ink-muted">{Math.round(f.confidence * 100)}%</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <InlineError>{error}</InlineError>
          {!locked && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => submit(false)} loading={save.isPending && save.variables === false}>Save for later</Button>
              <Button onClick={() => submit(true)} loading={save.isPending && save.variables === true}><CheckCheck /> Approve and next</Button>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
