import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, Plus } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { FilterSelect, InlineError, Pagination, Table, Td, Th, THead, Tr, usePaged } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { useAdminMutation, useBoardResults } from '@/hooks/useAdmin';
import { useInstitutionStudents } from '@/hooks/useStudents';
import { useAuth } from '@/hooks/useAuth';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { isAdminRole } from '@/lib/permissions';
import { formatDate } from '@/utils/formatDate';
import { t } from '@/strings';

/** Class 10 and 12 board marksheets: stored once, shown on each student's profile. */
export default function BoardMarksheets() {
  const q = useBoardResults();
  const { user } = useAuth();
  const admin = isAdminRole(user?.role);
  const [adding, setAdding] = useState(false);
  const [year, setYear] = useState('');
  const list = (q.data ?? []).filter((r) => !year || r.year === year);
  const years = [...new Set((q.data ?? []).map((r) => r.year))].sort().reverse();
  const paged = usePaged(list, 25);

  return (
    <Card>
      <CardHeader
        title="Board marksheets"
        description="Class 10 and 12 board results. Counsellors use these when suggesting streams and colleges."
        icon={<Award />}
        action={admin && <Button onClick={() => setAdding(true)}><Plus /> Add marksheet</Button>}
      />
      <CardBody>
        {years.length > 1 && <FilterSelect label="Year" value={year} onChange={setYear} options={[{ value: '', label: 'All years' }, ...years.map((y) => ({ value: y, label: y }))]} className="mb-4" />}
        {q.isPending ? <LoadingBlock rows={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !list.length ? (
          <EmptyState icon={<Award />} title="No board marksheets yet" description="Add Class 10 results for students now in Class 11 and 12." action={admin && <Button onClick={() => setAdding(true)}>Add marksheet</Button>} />
        ) : (
          <>
            <Table label="Board marksheets">
              <THead>
                <Th>Student</Th>
                <Th>Board</Th>
                <Th>Year</Th>
                <Th>Roll no.</Th>
                <Th className="text-right">Percentage</Th>
                <Th>File</Th>
                <Th>Source</Th>
              </THead>
              <tbody>
                {paged.slice.map((r) => (
                  <Tr key={r.id}>
                    <Td><Link className="font-medium hover:underline" to={`/institution/students/${encodeURIComponent(r.studentId)}?tab=academics`}>{r.studentName}</Link></Td>
                    <Td>{r.board}</Td>
                    <Td>{r.year}</Td>
                    <Td className="font-mono">{r.rollNo}</Td>
                    <Td className="text-right font-medium tabular-nums">{r.percentage}%</Td>
                    <Td className="text-ink-muted">{r.fileName}<span className="block text-xs">{formatDate(r.uploadedAt)}</span></Td>
                    <Td><SourceBadge source={r.source} /></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={paged.page} pages={paged.pages} onPage={paged.setPage} total={list.length} shown={paged.slice.length} />
          </>
        )}
      </CardBody>
      {adding && <AddDialog onClose={() => setAdding(false)} />}
    </Card>
  );
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const students = useInstitutionStudents();
  const toast = useToast();
  const [f, setF] = useState({ studentId: '', board: 'CBSE', year: String(new Date().getFullYear() - 1), rollNo: '', percentage: '', fileName: '' });
  const [error, setError] = useState<string | null>(null);
  const save = useAdminMutation(adminService.addBoardResult);
  const eligible = (students.data ?? []).filter((s) => ['11', '12'].includes(s.class) || s.alumni);
  const submit = () => {
    const pct = Number(f.percentage);
    if (!f.studentId) return setError('Choose a student.');
    if (!f.rollNo.trim()) return setError('Enter the board roll number.');
    if (!f.percentage || Number.isNaN(pct) || pct < 0 || pct > 100) return setError('Percentage must be between 0 and 100.');
    setError(null);
    save.mutate(
      { studentId: f.studentId, board: f.board, year: f.year, rollNo: f.rollNo.trim(), percentage: pct, fileName: f.fileName || 'marksheet.pdf' },
      { onSuccess: () => { toast('Board marksheet added'); onClose(); }, onError: (e) => setError(e instanceof ApiError ? e.message : t.errors.generic) },
    );
  };
  return (
    <Dialog open onClose={onClose} title="Add board marksheet">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Student" htmlFor="br-s" className="sm:col-span-2">
          <Select id="br-s" value={f.studentId} onChange={(e) => setF({ ...f, studentId: e.target.value })}>
            <option value="">Choose a student…</option>
            {eligible.map((s) => <option key={s.studentId} value={s.studentId}>{s.name} · {s.class}-{s.section}</option>)}
          </Select>
        </Field>
        <Field label="Board" htmlFor="br-b"><Select id="br-b" value={f.board} onChange={(e) => setF({ ...f, board: e.target.value })}><option>CBSE</option><option>ICSE</option><option>State board</option></Select></Field>
        <Field label="Year" htmlFor="br-y"><Input id="br-y" inputMode="numeric" value={f.year} onChange={(e) => setF({ ...f, year: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></Field>
        <Field label="Roll number" htmlFor="br-r"><Input id="br-r" value={f.rollNo} onChange={(e) => setF({ ...f, rollNo: e.target.value })} /></Field>
        <Field label="Percentage" htmlFor="br-p"><Input id="br-p" inputMode="decimal" value={f.percentage} onChange={(e) => setF({ ...f, percentage: e.target.value.replace(/[^\d.]/g, '') })} /></Field>
        <Field label="Marksheet file" htmlFor="br-f" optional className="sm:col-span-2" hint="PDF or image of the marksheet.">
          <Input id="br-f" type="file" accept=".pdf,.jpg,.jpeg,.png" className="py-2" onChange={(e) => setF({ ...f, fileName: e.target.files?.[0]?.name ?? '' })} />
        </Field>
      </div>
      <InlineError className="mt-4">{error}</InlineError>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>{t.common.cancel}</Button>
        <Button onClick={submit} loading={save.isPending}>Add marksheet</Button>
      </div>
    </Dialog>
  );
}
