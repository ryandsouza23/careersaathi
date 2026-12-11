import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Download, FileSpreadsheet, RefreshCw, RotateCcw, Users } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader, IconBubble, TintCard } from '@/components/ui/card';
import { Button, buttonClasses } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Input, Select } from '@/components/ui/form';
import { ConfirmDialog, Dropzone, InlineError, Notice, Stepper, Table, Td, Th, THead, Tr, downloadText, toCsv, usePaged, Pagination } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { useInstitutionStudents } from '@/hooks/useStudents';
import { useAdminMutation, useIntegrations, useMapping, useStructure } from '@/hooks/useAdmin';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { downloadWorkbook, guessColumn, readSheet, type ParsedSheet } from '@/lib/sheet';
import { checkStudentRows, STUDENT_FIELDS, type RowCheck } from '@/lib/studentImport';
import { formatRelative } from '@/utils/formatDate';
import { cn } from '@/lib/cn';
import { t } from '@/strings';
import type { ImportSummary } from '@/types/admin';

const ACTION_BADGE = {
  add: <Badge tone="ok">New</Badge>,
  update: <Badge tone="info">Update</Badge>,
  skip: <Badge tone="neutral">No change</Badge>,
  error: <Badge tone="danger">Needs fixing</Badge>,
};

export default function StudentUpload() {
  const structure = useStructure();
  const students = useInstitutionStudents();
  const integrations = useIntegrations();
  const saved = useMapping('students');
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<ParsedSheet | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [usedSaved, setUsedSaved] = useState(false);
  const [values, setValues] = useState<Record<string, string>[]>([]);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const importMut = useAdminMutation(adminService.importStudents);

  const conn = integrations.data?.connection;
  const classIds = useMemo(() => new Set(structure.data?.classes.map((c) => c.id) ?? []), [structure.data]);
  const checks = useMemo(() => checkStudentRows(values, students.data ?? [], classIds), [values, students.data, classIds]);
  const counts = useMemo(() => ({ add: 0, update: 0, skip: 0, error: 0, ...Object.fromEntries(['add', 'update', 'skip', 'error'].map((a) => [a, checks.filter((c) => c.action === a).length])) }), [checks]);
  const shown = errorsOnly ? checks.filter((c) => c.action === 'error') : checks;
  const paged = usePaged(shown, 20);

  useEffect(() => {
    if (step === 2 && counts.error === 0) setErrorsOnly(false);
  }, [counts.error, step]);

  const onFile = async (files: File[]) => {
    setFileError(null);
    setReading(true);
    try {
      const parsed = await readSheet(files[0]);
      setFile(parsed);
      const prev = saved.data ?? {};
      const usePrev = Object.values(prev).some((h) => parsed.headers.includes(h));
      setUsedSaved(usePrev);
      setMapping(Object.fromEntries(STUDENT_FIELDS.map((f) => [f.key, usePrev && parsed.headers.includes(prev[f.key]) ? prev[f.key] : guessColumn(parsed.headers, [f.label, ...f.aliases])])));
      setStep(1);
    } catch (e) {
      setFileError((e as Error).message);
    } finally {
      setReading(false);
    }
  };

  const missingRequired = STUDENT_FIELDS.filter((f) => f.required && !mapping[f.key]);

  const applyMapping = () => {
    if (!file) return;
    adminService.saveMapping('students', mapping).catch(() => undefined);
    setValues(file.rows.map((r) => Object.fromEntries(STUDENT_FIELDS.map((f) => [f.key, mapping[f.key] ? r[mapping[f.key]] ?? '' : '']))));
    setStep(2);
  };

  const fix = (check: RowCheck, key: string, v: string) => setValues((rows) => rows.map((r, i) => (i === check.row - 2 ? { ...r, [key]: v } : r)));

  const errorReport = () =>
    downloadText(
      `${file?.fileName.replace(/\.\w+$/, '') ?? 'students'}-errors.csv`,
      toCsv([['Row', 'Column', 'Value', 'Problem'], ...checks.flatMap((c) => Object.entries(c.errors).map(([k, msg]) => [c.row, STUDENT_FIELDS.find((f) => f.key === k)?.label ?? k, c.values[k] ?? '', msg]))]),
    );

  const template = () =>
    downloadWorkbook('raahi-student-template.xlsx', [
      { name: 'Students', rows: [STUDENT_FIELDS.map((f) => f.label), STUDENT_FIELDS.map((f) => f.example)] },
      {
        name: 'How to fill',
        rows: [
          ['Column', 'Required?', 'Example', 'Notes'],
          ...STUDENT_FIELDS.map((f) => [f.label, f.required ? 'Yes' : 'No', f.example, f.key === 'class' ? 'Number or roman numeral, e.g. 9 or IX' : f.key === 'dob' ? 'DD/MM/YYYY' : f.key === 'guardianMobile' ? '10-digit mobile, no spaces' : '']),
        ],
      },
    ]);

  const runImport = async () => {
    try {
      const rows = checks.filter((c) => c.action === 'add' || c.action === 'update').map((c) => c.values);
      const r = await importMut.mutateAsync({ rows, fileName: file?.fileName ?? 'file', skipped: counts.skip, failed: counts.error });
      setSummary(r);
      setConfirming(false);
      setStep(3);
      toast('Students imported', { body: `${r.added} added, ${r.updated} updated.` });
    } catch {
      /* error shown in dialog */
    }
  };

  const reset = () => {
    setStep(0);
    setFile(null);
    setValues([]);
    setSummary(null);
  };

  return (
    <>
      <PageHeader
        title={t.upload.title}
        description={t.upload.description}
        back={{ to: '/institution/students', label: 'All students' }}
        actions={
          <Button variant="outline" onClick={() => void template()}>
            <Download /> {t.upload.template}
          </Button>
        }
      />

      {conn && (
        <Notice tone="mint" icon={<RefreshCw />} className="mb-6" action={<Link to="/institution/integrations" className={buttonClasses('outline', 'sm')}>Sync settings</Link>}>
          <p className="font-medium">{t.upload.syncedBanner(conn.displayName, formatRelative(conn.lastSyncAt))}</p>
          <p>Students already in the school system will be matched by admission number and updated, never duplicated.</p>
        </Notice>
      )}

      <Stepper steps={t.upload.steps} current={step} />

      {step === 0 && (
        <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <Card>
            <CardBody className="space-y-4">
              <InlineError>{fileError}</InlineError>
              <Dropzone onFiles={(f) => void onFile(f)} accept=".xlsx,.xls,.csv" busy={reading} icon={<FileSpreadsheet />} />
            </CardBody>
          </Card>
          <TintCard tint="sky" className="space-y-3">
            <IconBubble><Users /></IconBubble>
            <h2 className="font-semibold">Use the file you already have</h2>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-soft">
              <li>Any column order and names. You'll match them in the next step.</li>
              <li>We check every row and show problems before anything is saved.</li>
              <li>Existing students (same admission number) are updated, not duplicated.</li>
              <li>Mobile numbers are stored masked; only the last 3 digits are shown.</li>
            </ul>
          </TintCard>
        </div>
      )}

      {step === 1 && file && (
        <Card>
          <CardHeader title={t.upload.mapTitle} description={t.upload.mapBody} icon={<FileSpreadsheet />} />
          <CardBody className="space-y-5">
            {usedSaved && <Notice tone="ok" icon={<CheckCircle2 />}>{t.upload.remembered}</Notice>}
            <p className="text-sm text-ink-muted">
              <strong className="text-ink">{file.fileName}</strong> · {file.rows.length} rows · {file.headers.length} columns
            </p>
            <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
              {STUDENT_FIELDS.map((f) => (
                <Field key={f.key} label={<>{f.label} {f.required && <span className="text-xs font-normal text-danger-ink">{t.upload.required}</span>}</>} htmlFor={`map-${f.key}`} error={f.required && !mapping[f.key] ? `Choose the column that holds ${f.label.toLowerCase()}.` : undefined}>
                  <Select id={`map-${f.key}`} value={mapping[f.key] ?? ''} onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value }))} aria-invalid={f.required && !mapping[f.key]}>
                    <option value="">{t.upload.notInFile}</option>
                    {file.headers.map((h) => (
                      <option key={h} value={h}>{h} (e.g. {file.rows[0]?.[h] || 'blank'})</option>
                    ))}
                  </Select>
                </Field>
              ))}
            </div>
          </CardBody>
          <div className="flex justify-between border-t border-line px-6 py-4">
            <Button variant="ghost" onClick={reset}><ArrowLeft /> Choose another file</Button>
            <Button onClick={applyMapping} disabled={missingRequired.length > 0}>
              Check rows <ArrowRight />
            </Button>
          </div>
        </Card>
      )}

      {step === 2 && (
        <Card className="overflow-hidden">
          <div className="grid grid-cols-2 gap-3 border-b border-line p-5 sm:grid-cols-4">
            {(['add', 'update', 'skip', 'error'] as const).map((a) => (
              <div key={a} className={cn('rounded-2xl p-4', a === 'error' && counts.error ? 'bg-danger-soft' : 'bg-canvas')}>
                <p className="text-sm text-ink-muted">{{ add: 'New students', update: 'Will be updated', skip: 'No change (skipped)', error: 'Need fixing' }[a]}</p>
                <p className="mt-1 text-3xl font-medium tabular-nums">{counts[a]}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 px-5 py-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-teal-600" checked={errorsOnly} onChange={(e) => setErrorsOnly(e.target.checked)} disabled={!counts.error} />
              {t.upload.errorsOnly}
            </label>
            {counts.error > 0 && (
              <Button variant="outline" size="sm" onClick={errorReport} className="ml-auto">
                <Download /> {t.upload.errorReport}
              </Button>
            )}
          </div>
          {counts.error > 0 && (
            <p className="px-5 pb-2 text-sm text-ink-muted">Fix a red cell by typing in it, or fix the file and upload again. Rows that still have problems will be skipped.</p>
          )}
          <Table label="Rows to import">
            <THead>
              <Th>Row</Th>
              <Th>Result</Th>
              {STUDENT_FIELDS.filter((f) => mapping[f.key]).map((f) => <Th key={f.key}>{f.label}</Th>)}
            </THead>
            <tbody>
              {paged.slice.map((c) => (
                <Tr key={c.row}>
                  <Td className="text-ink-muted tabular-nums">{c.row}</Td>
                  <Td>{ACTION_BADGE[c.action]}</Td>
                  {STUDENT_FIELDS.filter((f) => mapping[f.key]).map((f) => {
                    const err = c.errors[f.key];
                    return (
                      <Td key={f.key} className={cn('min-w-32', err && 'bg-danger-soft/60')}>
                        {err ? (
                          <div>
                            <Input
                              aria-label={`Row ${c.row} ${f.label}`}
                              aria-invalid
                              aria-describedby={`err-${c.row}-${f.key}`}
                              defaultValue={c.values[f.key]}
                              onBlur={(e) => fix(c, f.key, e.target.value)}
                              onKeyDown={(e) => e.key === 'Enter' && fix(c, f.key, (e.target as HTMLInputElement).value)}
                              className="h-9 text-sm"
                            />
                            <p id={`err-${c.row}-${f.key}`} className="mt-1 max-w-56 text-xs text-danger-ink">Row {c.row}: {err}</p>
                          </div>
                        ) : (
                          <span className={f.key === 'guardianMobile' ? 'font-mono text-xs' : ''}>
                            {f.key === 'guardianMobile' && c.values[f.key] ? `+91 ••••• ••${c.values[f.key].slice(-3)}` : c.values[f.key] || '—'}
                          </span>
                        )}
                      </Td>
                    );
                  })}
                </Tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={paged.page} pages={paged.pages} onPage={paged.setPage} total={shown.length} shown={paged.slice.length} />
          <div className="flex flex-wrap justify-between gap-2 border-t border-line px-6 py-4">
            <Button variant="ghost" onClick={() => setStep(1)}><ArrowLeft /> Change column matches</Button>
            <Button onClick={() => setConfirming(true)} disabled={counts.add + counts.update === 0}>
              {t.upload.confirm(counts.add + counts.update)}
            </Button>
          </div>
        </Card>
      )}

      {step === 3 && summary && (
        <Card>
          <CardBody className="flex flex-col items-center py-12 text-center">
            <span className="mb-4 grid size-14 place-items-center rounded-full bg-ok-soft text-ok-ink"><CheckCircle2 className="size-6" aria-hidden /></span>
            <h2 className="text-2xl font-semibold">{t.upload.summaryTitle}</h2>
            <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {([['Added', summary.added], ['Updated', summary.updated], ['Skipped', summary.skipped], ['Not imported', summary.failed]] as const).map(([k, v]) => (
                <div key={k} className="rounded-2xl bg-canvas px-6 py-4">
                  <dt className="text-sm text-ink-muted">{k}</dt>
                  <dd className="text-3xl font-medium tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            {summary.failed > 0 && <p className="mt-4 text-sm text-ink-muted">Rows with problems were not imported. Download the error report, fix the file and upload just those rows.</p>}
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {summary.failed > 0 && <Button variant="outline" onClick={errorReport}><Download /> {t.upload.errorReport}</Button>}
              <Button variant="outline" onClick={reset}><RotateCcw /> Upload another file</Button>
              <Link to="/institution/students" className={buttonClasses('primary')}><Users /> View students</Link>
            </div>
          </CardBody>
        </Card>
      )}

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => void runImport()}
        loading={importMut.isPending}
        title={t.upload.confirm(counts.add + counts.update)}
        description="Please check the summary before importing."
        confirmLabel="Import now"
      >
        <ul className="space-y-1.5 text-sm">
          <li><strong className="tabular-nums">{counts.add}</strong> new students will be added (source: Imported).</li>
          <li><strong className="tabular-nums">{counts.update}</strong> existing students will be updated.</li>
          <li><strong className="tabular-nums">{counts.skip}</strong> rows have no changes and will be skipped.</li>
          {counts.error > 0 && <li className="text-danger-ink"><strong className="tabular-nums">{counts.error}</strong> rows still have problems and will not be imported.</li>}
        </ul>
        {importMut.error && <InlineError className="mt-4">{importMut.error instanceof ApiError ? importMut.error.message : t.errors.generic}</InlineError>}
      </ConfirmDialog>
    </>
  );
}
