import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { Archive, Eye, Printer, Send, ShieldAlert } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Select } from '@/components/ui/form';
import { Tabs } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { BulkBar, Checkbox, ConfirmDialog, InlineError, Notice, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { Logo } from '@/components/layout/Logo';
import { ConsentBadge } from '@/components/admin/StatusBadges';
import { ClassSelect, ExamSelect, useMarksMeta } from '@/components/admin/MarksCommon';
import { useChannelAllowed, adminKeys, useAdminMutation, usePublishStatus, useReportCard } from '@/hooks/useAdmin';
import { useInstitutionStudents } from '@/hooks/useStudents';
import { adminService, type ReportCardData } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { formatStudentId } from '@/utils/text';
import { formatDate, formatRelative } from '@/utils/formatDate';
import { t } from '@/strings';
import type { PublishStatus } from '@/types/admin';

export default function ReportCards() {
  const [params, setParams] = useSearchParams();
  const meta = useMarksMeta();
  const tab = params.get('tab') === 'publish' ? 'publish' : 'generate';
  const examId = params.get('exam') || meta.currentExamId;
  const classId = params.get('class') || '10-A';
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    n.set(k, v);
    setParams(n, { replace: true });
  };
  return (
    <div className="space-y-5">
      <Tabs items={[{ id: 'generate', label: 'Generate & print' }, { id: 'publish', label: 'Publish to parents' }]} value={tab} onChange={(v) => set('tab', v)} />
      <div className="flex flex-wrap gap-3">
        <ExamSelect value={examId} onChange={(v) => set('exam', v)} onlyPast />
        <ClassSelect value={classId} onChange={(v) => set('class', v)} />
      </div>
      {tab === 'generate' ? <Generate examId={examId} classId={classId} /> : <Publish examId={examId} classId={classId} />}
    </div>
  );
}

// ---------------------------------------------------------------- generate

function Generate({ examId, classId }: { examId: string; classId: string }) {
  const students = useInstitutionStudents();
  const toast = useToast();
  const roster = useMemo(() => (students.data ?? []).filter((s) => `${s.class}-${s.section}` === classId && !s.archived), [students.data, classId]);
  const [studentId, setStudent] = useState('');
  const [printAll, setPrintAll] = useState(false);
  const chosen = studentId && roster.some((s) => s.studentId === studentId) ? studentId : roster[0]?.studentId ?? '';
  const card = useReportCard(chosen, examId);

  if (students.isPending) return <Card><LoadingBlock rows={6} /></Card>;
  if (!roster.length) return <Card><EmptyState title={`No students in ${classId}`} description="Add students first, then come back to print report cards." /></Card>;

  return (
    <div className="grid gap-5 xl:grid-cols-[300px_1fr]">
      <Card className="h-fit">
        <CardHeader title={`Class ${classId}`} description={`${roster.length} students`} />
        <CardBody className="space-y-3">
          <label className="block text-sm font-medium">
            Preview for
            <Select className="mt-1.5" value={chosen} onChange={(e) => setStudent(e.target.value)}>
              {roster.map((s) => <option key={s.studentId} value={s.studentId}>{s.name}</option>)}
            </Select>
          </label>
          <Button className="w-full" onClick={() => window.print()} disabled={!card.data}><Printer /> Print or save as PDF</Button>
          <Button className="w-full" variant="outline" onClick={() => setPrintAll(true)}><Archive /> Print whole class ({roster.length})</Button>
          <p className="text-xs text-ink-muted">Choose “Save as PDF” in the print window to get a file. Change what's shown on the card in Settings → Branding & report card.</p>
        </CardBody>
      </Card>
      <div>
        {card.isPending ? <Card><LoadingBlock rows={10} /></Card> : card.isError ? <Card><ErrorState error={card.error} onRetry={() => card.refetch()} /></Card> : (
          <div className={printAll ? undefined : 'print-area'}><ReportCardSheet data={card.data} /></div>
        )}
      </div>
      {printAll && (
        <PrintClass
          ids={roster.map((s) => s.studentId)}
          examId={examId}
          onClose={() => setPrintAll(false)}
          onPrinted={() => toast(`Report cards for ${classId} ready`, { body: 'Use “Save as PDF” to keep one file for the class.' })}
        />
      )}
    </div>
  );
}

function PrintClass({ ids, examId, onClose, onPrinted }: { ids: string[]; examId: string; onClose: () => void; onPrinted: () => void }) {
  const qs = useQueries({ queries: ids.map((id) => ({ queryKey: adminKeys.reportCard(id, examId), queryFn: () => adminService.reportCard(id, examId) })) });
  const ready = qs.filter((q) => q.data).length;
  const all = ready === ids.length;
  return (
    <Dialog open onClose={onClose} title="Print the whole class" description={all ? `${ids.length} report cards are ready.` : `Preparing ${ready} of ${ids.length}…`} size="lg">
      <div className="max-h-[60vh] space-y-6 overflow-auto print-area">
        {qs.map((q, i) => q.data && <div key={ids[i]} className="break-after-page"><ReportCardSheet data={q.data} /></div>)}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>{t.common.cancel}</Button>
        <Button disabled={!all} onClick={() => { window.print(); onPrinted(); }}><Printer /> Print {ids.length} cards</Button>
      </div>
    </Dialog>
  );
}

/** The printable report card. */
export function ReportCardSheet({ data }: { data: ReportCardData }) {
  const { student: s, school, exam } = data;
  const rc = school.reportCard;
  return (
    <article className="mx-auto max-w-3xl rounded-2xl border border-line bg-white p-8 text-ink shadow-card print:shadow-none" aria-label={`Report card for ${s.name}`}>
      <header className="flex items-start justify-between gap-4 border-b-2 border-navy-900 pb-4">
        <div>
          <p className="text-xl font-semibold">{school.name}</p>
          <p className="text-sm text-ink-muted">{[school.address, school.city, school.state].filter(Boolean).join(', ')} · {school.board} · School code {school.code}</p>
        </div>
        <Logo brand="raahi" />
      </header>
      <h2 className="mt-4 text-center text-lg font-semibold tracking-wide uppercase">{exam ? `${exam.examName} · ${exam.academicYear}` : 'Report card'}</h2>
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-3">
        <div><dt className="text-ink-muted">Student</dt><dd className="font-medium">{s.name}</dd></div>
        <div><dt className="text-ink-muted">Student ID</dt><dd className="font-mono">{formatStudentId(s.studentId, s.institutionCode)}</dd></div>
        <div><dt className="text-ink-muted">Class</dt><dd>{s.class}-{s.section}</dd></div>
        {s.dob && <div><dt className="text-ink-muted">Date of birth</dt><dd>{formatDate(s.dob)}</dd></div>}
        {s.guardianName && <div><dt className="text-ink-muted">Parent / guardian</dt><dd>{s.guardianName}</dd></div>}
        {rc.showAttendance && <div><dt className="text-ink-muted">Attendance</dt><dd>{data.attendance}%</dd></div>}
      </dl>
      {!exam ? (
        <p className="mt-6 rounded-lg bg-amber-soft p-4 text-sm text-amber-ink">No marks for this exam yet.</p>
      ) : (
        <table className="mt-6 w-full border-collapse text-sm">
          <thead>
            <tr className="bg-navy-900 text-left text-white">
              <th className="px-3 py-2 font-medium">Subject</th>
              <th className="px-3 py-2 text-right font-medium">Marks</th>
              <th className="px-3 py-2 text-right font-medium">Out of</th>
              <th className="px-3 py-2 font-medium">Grade</th>
              <th className="px-3 py-2 font-medium print:hidden">Source</th>
            </tr>
          </thead>
          <tbody>
            {exam.subjects.map((x) => (
              <tr key={x.subjectId} className="border-b border-line">
                <td className="px-3 py-2">{x.subject}</td>
                <td className="px-3 py-2 text-right tabular-nums">{x.code ? t.marks.codes[x.code] : x.marks ?? '—'}</td>
                <td className="px-3 py-2 text-right tabular-nums">{x.max}</td>
                <td className="px-3 py-2 font-medium">{x.grade ?? '—'}</td>
                <td className="px-3 py-2 print:hidden"><SourceBadge source={x.source} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className="px-3 py-2">Overall</td>
              <td className="px-3 py-2 text-right" colSpan={2}>{exam.percentage != null ? `${exam.percentage}%` : '—'}</td>
              <td className="px-3 py-2" colSpan={2}>{rc.showRank && exam.rank ? `Rank ${exam.rank} of ${data.classSize}` : ''}</td>
            </tr>
          </tfoot>
        </table>
      )}
      {rc.showRemarks && (
        <section className="mt-5 rounded-lg border border-line p-3 text-sm">
          <h3 className="font-medium">Class teacher's remarks</h3>
          <p className="mt-1 text-ink-soft">{data.remarks}</p>
        </section>
      )}
      <footer className="mt-10 flex items-end justify-between text-sm">
        <p className="text-xs text-ink-muted">Generated {formatDate(new Date())}</p>
        <div className="text-center">
          <div className="mb-1 h-8 w-48 border-b border-ink" aria-hidden />
          <p>{rc.signatureName || school.principalName}</p>
          <p className="text-xs text-ink-muted">Principal</p>
        </div>
      </footer>
    </article>
  );
}

// ---------------------------------------------------------------- publish

const PUB_LABEL: Record<PublishStatus['status'], { label: string; tone: 'neutral' | 'info' | 'ok' | 'amber' }> = {
  not_published: { label: 'Not sent', tone: 'neutral' },
  published: { label: 'Sent', tone: 'info' },
  viewed: { label: 'Seen by parent', tone: 'ok' },
  blocked_no_consent: { label: 'Needs consent', tone: 'amber' },
};

function Publish({ examId, classId }: { examId: string; classId: string }) {
  const q = usePublishStatus(classId);
  const meta = useMarksMeta();
  const toast = useToast();
  const exam = meta.exams.find((e) => e.id === examId);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const allowed = useChannelAllowed();
  const [channel, setChannel] = useState('whatsapp');
  const [confirm, setConfirm] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const pub = useAdminMutation(adminService.publish);
  const list = q.data ?? [];
  const eligible = list.filter((s) => s.status !== 'blocked_no_consent');
  const blocked = list.length - eligible.length;
  const allSel = eligible.length > 0 && eligible.every((s) => selected.has(s.studentId));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <Card>
      <CardHeader title={`Publish ${exam?.name ?? ''} report cards to parents`} description="Parents get a secure link to view and download. Only families who gave consent can receive report cards." icon={<Send />} />
      <CardBody className="space-y-4">
        {blocked > 0 && (
          <Notice tone="amber" icon={<ShieldAlert />}>
            {blocked} {blocked === 1 ? 'family has' : 'families have'} not given consent. Their report cards can't be sent until they do. Send consent requests from the Consent page.
          </Notice>
        )}
        {q.isPending ? <LoadingBlock rows={8} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !list.length ? (
          <EmptyState title={`No students in ${classId}`} />
        ) : (
          <Table label="Publishing status">
            <THead>
              <Th className="w-10"><Checkbox checked={allSel} indeterminate={!allSel && selected.size > 0} onChange={() => setSelected(allSel ? new Set() : new Set(eligible.map((s) => s.studentId)))} label="Select all who can receive" /></Th>
              <Th>Student</Th>
              <Th>Consent</Th>
              <Th>Report card</Th>
              <Th>Sent</Th>
              <Th><span className="sr-only">Preview</span></Th>
            </THead>
            <tbody>
              {list.map((s) => {
                const disabled = s.status === 'blocked_no_consent';
                return (
                  <Tr key={s.studentId} selected={selected.has(s.studentId)}>
                    <Td><Checkbox checked={selected.has(s.studentId)} disabled={disabled} onChange={() => toggle(s.studentId)} label={`Select ${s.studentName}`} /></Td>
                    <Td className="font-medium">{s.studentName}</Td>
                    <Td><ConsentBadge status={s.consent} /></Td>
                    <Td><Badge tone={PUB_LABEL[s.status].tone}>{PUB_LABEL[s.status].label}</Badge></Td>
                    <Td className="text-ink-muted">{s.publishedAt ? `${formatRelative(s.publishedAt)}${s.channel ? ` · ${t.communication.channels[s.channel]}` : ''}` : '—'}</Td>
                    <Td className="text-right"><Button size="icon" variant="ghost" aria-label={`Preview ${s.studentName}'s report card`} onClick={() => setPreview(s.studentId)}><Eye /></Button></Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </CardBody>
      {selected.size > 0 && (
        <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
          <Select aria-label="Send by" className="h-9 w-40" value={channel} onChange={(e) => setChannel(e.target.value)}>
            {allowed('whatsapp') && <option value="whatsapp">WhatsApp</option>}
            {allowed('sms') && <option value="sms">SMS</option>}
            <option value="email">Email</option>
            <option value="link">Portal link only</option>
          </Select>
          <Button size="sm" onClick={() => setConfirm(true)}><Send /> Publish</Button>
        </BulkBar>
      )}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        loading={pub.isPending}
        title={`Publish ${selected.size} report cards?`}
        confirmLabel="Publish"
        onConfirm={() =>
          pub.mutate(
            { studentIds: [...selected], channel, examName: exam?.name ?? '' },
            { onSuccess: (r) => { setConfirm(false); setSelected(new Set()); toast(`${r.done} report cards published`, { body: r.blocked ? `${r.blocked} skipped: no consent.` : 'Parents will get a secure link.' }); } },
          )
        }
      >
        <ul className="space-y-1 text-sm">
          <li>{exam?.name} report cards for <strong>{selected.size}</strong> students in {classId}.</li>
          <li>Sent by <strong>{channel === 'link' ? 'portal link only' : t.communication.channels[channel as 'sms' | 'link']}</strong> to the parent or guardian on record.</li>
          <li className="text-ink-muted">Parents can view and download. Already-sent cards are sent again with the latest marks.</li>
        </ul>
        <InlineError className="mt-3">{pub.error ? (pub.error instanceof ApiError ? pub.error.message : t.errors.generic) : null}</InlineError>
      </ConfirmDialog>
      {preview && <PreviewDialog studentId={preview} examId={examId} onClose={() => setPreview(null)} />}
    </Card>
  );
}

function PreviewDialog({ studentId, examId, onClose }: { studentId: string; examId: string; onClose: () => void }) {
  const card = useReportCard(studentId, examId);
  return (
    <Dialog open onClose={onClose} title="What parents will see" size="lg">
      {card.data ? <ReportCardSheet data={card.data} /> : <LoadingBlock rows={8} />}
    </Dialog>
  );
}
