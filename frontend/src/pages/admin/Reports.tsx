import { useEffect, useState } from 'react';
import { BarChart3, FileSpreadsheet, Printer, ShieldCheck, Sparkles, Users, ClipboardCheck } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { FilterSelect, InlineError, Pagination, Table, Td, Th, THead, Tr, usePaged } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, LoadingBlock } from '@/components/shared/States';
import { Logo } from '@/components/layout/Logo';
import { useMarksMeta } from '@/components/admin/MarksCommon';
import { useAdminMutation } from '@/hooks/useAdmin';
import { useAuth } from '@/hooks/useAuth';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { downloadWorkbook } from '@/lib/sheet';
import { can } from '@/lib/permissions';
import { formatDate } from '@/utils/formatDate';
import { cn } from '@/lib/cn';
import { t } from '@/strings';
import type { ReportPreview, ReportType } from '@/types/admin';

const TYPES: { id: ReportType; label: string; desc: string; icon: React.ReactNode; consent?: boolean }[] = [
  { id: 'class_marks', label: 'Class marks', desc: 'Every subject for one class and exam.', icon: <BarChart3 /> },
  { id: 'student_list', label: 'Student list', desc: 'Names, classes, guardians and data source.', icon: <Users /> },
  { id: 'consent', label: 'Consent status', desc: 'Who has agreed, who is waiting.', icon: <ShieldCheck />, consent: true },
  { id: 'assessment', label: 'Assessment completion', desc: 'Who has finished the career assessment.', icon: <ClipboardCheck /> },
  { id: 'career_interest', label: 'Career interests', desc: 'Leading career area per student (AI suggestion).', icon: <Sparkles /> },
];

export default function Reports() {
  const { user } = useAuth();
  const meta = useMarksMeta();
  const toast = useToast();
  const [type, setType] = useState<ReportType>('class_marks');
  const [grade, setGrade] = useState('10');
  const [section, setSection] = useState('A');
  const [examId, setExam] = useState('');
  const preview = useAdminMutation((v: { type: ReportType; filters: Record<string, string> }) => adminService.reportPreview(v.type, v.filters));
  const data: ReportPreview | undefined = preview.data;
  const paged = usePaged(data?.rows ?? [], 20);
  const grades = meta.data?.profile.grades ?? [];
  const sections = [...new Set(meta.classes.map((c) => c.section))].sort();
  const types = TYPES.filter((x) => !x.consent || can(user?.role, 'consent.view'));
  const marks = type === 'class_marks';

  useEffect(() => {
    preview.mutate({ type, filters: { grade, section: section, examId: examId || meta.currentExamId } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, grade, section, examId, meta.currentExamId]);

  const exportExcel = async () => {
    if (!data) return;
    await downloadWorkbook(`${data.title}.xlsx`, [{ name: data.title, rows: [[`${meta.data?.profile.name ?? ''} · ${data.title}`], [`Exported ${formatDate(new Date())}`], [], data.columns, ...data.rows] }]);
    toast('Excel file downloaded');
  };

  return (
    <>
      <PageHeader title={t.reports.title} description={t.reports.description} />
      <div className="grid gap-6 xl:grid-cols-[280px_1fr]">
        <nav aria-label="Report type" className="space-y-2">
          {types.map((x) => (
            <button
              key={x.id}
              type="button"
              aria-pressed={type === x.id}
              onClick={() => setType(x.id)}
              className={cn('flex w-full items-start gap-3 rounded-2xl border bg-white p-4 text-left transition-colors', type === x.id ? 'border-teal-600 ring-2 ring-teal-600/20' : 'border-line hover:bg-mint-50')}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-mint-100 text-teal-700 [&_svg]:size-4">{x.icon}</span>
              <span><span className="block font-medium">{x.label}</span><span className="block text-sm text-ink-muted">{x.desc}</span></span>
            </button>
          ))}
        </nav>
        <Card>
          <CardBody className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <FilterSelect label="Grade" value={grade} onChange={setGrade} options={[...(marks ? [] : [{ value: '', label: 'All grades' }]), ...grades.map((g) => ({ value: g, label: `Grade ${g}` }))]} />
              <FilterSelect label="Section" value={section} onChange={setSection} options={[...(marks ? [] : [{ value: '', label: 'All sections' }]), ...sections.map((s) => ({ value: s, label: s }))]} />
              {marks && <FilterSelect label="Exam" value={examId || meta.currentExamId} onChange={setExam} options={meta.pastExams.map((e) => ({ value: e.id, label: e.name }))} />}
              <div className="ml-auto flex gap-2">
                <Button variant="outline" onClick={() => window.print()} disabled={!data?.rows.length}><Printer /> PDF</Button>
                <Button onClick={() => void exportExcel()} disabled={!data?.rows.length}><FileSpreadsheet /> Excel</Button>
              </div>
            </div>
            <InlineError>{preview.error ? (preview.error instanceof ApiError ? preview.error.message : t.errors.generic) : null}</InlineError>
            {preview.isPending && !data ? <LoadingBlock rows={8} /> : !data ? null : !data.rows.length ? (
              <EmptyState title="No rows for these filters" description="Try another grade or section." action={<Button variant="outline" onClick={() => { setGrade(marks ? '10' : ''); setSection(marks ? 'A' : ''); }}>Reset filters</Button>} />
            ) : (
              <div className="print-area">
                <div className="mb-3 hidden items-center justify-between print:flex">
                  <div><p className="font-semibold">{meta.data?.profile.name}</p><p className="text-sm">{data.title} · {formatDate(new Date())}</p></div>
                  <Logo brand="raahi" />
                </div>
                <h2 className="mb-2 font-semibold print:hidden">{data.title} <span className="font-normal text-ink-muted">· {data.rows.length} rows</span></h2>
                <div className="print:hidden">
                  <Table label={data.title}>
                    <THead>{data.columns.map((c) => <Th key={c}>{c}</Th>)}</THead>
                    <tbody>
                      {paged.slice.map((r, i) => (
                        <Tr key={i}>{r.map((v, j) => <Td key={j} className={typeof v === 'number' ? 'text-right tabular-nums' : undefined}>{v}</Td>)}</Tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
                {/* Every row, only when printing to PDF */}
                <table className="hidden w-full text-xs print:table">
                  <thead><tr>{data.columns.map((c) => <th key={c} className="border-b border-ink px-1 py-1 text-left">{c}</th>)}</tr></thead>
                  <tbody>{data.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className="border-b border-line px-1 py-1">{v}</td>)}</tr>)}</tbody>
                </table>
                <div className="print:hidden"><Pagination page={paged.page} pages={paged.pages} onPage={paged.setPage} total={data.rows.length} shown={paged.slice.length} /></div>
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
