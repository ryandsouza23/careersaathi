import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Eye, FileQuestion, FolderOpen, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/form';
import { Tabs } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog, Dropzone, FilterSelect, InlineError, Pagination, Table, Td, Th, THead, Tr, usePaged } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { DOC_TYPE_LABEL, DocIcon, DocumentPreviewDialog } from '@/components/admin/DocumentPreview';
import { useAdminMutation, useDocuments } from '@/hooks/useAdmin';
import { useInstitutionStudents } from '@/hooks/useStudents';
import { useAuth } from '@/hooks/useAuth';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { can } from '@/lib/permissions';
import { formatDate } from '@/utils/formatDate';
import { t } from '@/strings';
import type { DocumentType, StudentDocument } from '@/types/admin';

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : t.errors.generic);

export default function Documents() {
  const { user } = useAuth();
  const manage = can(user?.role, 'documents.manage');
  const q = useDocuments();
  const students = useInstitutionStudents();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'unmatched' ? 'unmatched' : 'all';
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<StudentDocument | null>(null);
  const [deleting, setDeleting] = useState<StudentDocument | null>(null);
  const [upType, setUpType] = useState<DocumentType>('report_card');
  const [upYear, setUpYear] = useState('2026-27');
  const upload = useAdminMutation(adminService.uploadDocuments);
  const update = useAdminMutation((v: { id: string; studentId: string }) => adminService.updateDocument(v.id, { studentId: v.studentId }));
  const del = useAdminMutation((id: string) => adminService.deleteDocument(id));

  const all = q.data ?? [];
  const unmatched = all.filter((d) => !d.matched);
  const list = useMemo(
    () => (view === 'unmatched' ? unmatched : all).filter((d) => (!type || d.type === type) && (!search || `${d.fileName} ${d.studentName ?? ''}`.toLowerCase().includes(search.toLowerCase()))),
    [all, unmatched, view, type, search],
  );
  const paged = usePaged(list, 25);

  return (
    <>
      <PageHeader title={t.documents.title} description={t.documents.description} />
      <div className="space-y-6">
        {manage && (
          <Card>
            <CardHeader title="Upload documents" description="Many files at once. Files named with the admission number (e.g. 0024_reportcard.pdf) are matched to the student." icon={<FolderOpen />} />
            <CardBody className="space-y-4">
              <div className="flex flex-wrap gap-3">
                <Field label="Type" htmlFor="up-type"><Select id="up-type" value={upType} onChange={(e) => setUpType(e.target.value as DocumentType)}>{Object.entries(DOC_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
                <Field label="Academic year" htmlFor="up-year"><Select id="up-year" value={upYear} onChange={(e) => setUpYear(e.target.value)}><option>2026-27</option><option>2025-26</option><option>2024-25</option></Select></Field>
              </div>
              <Dropzone
                multiple
                accept=".pdf,.jpg,.jpeg,.png"
                hint="PDF, JPG or PNG, up to 10 MB each."
                busy={upload.isPending}
                onFiles={(files) => {
                  const big = files.find((f) => f.size > 10 * 1024 * 1024);
                  if (big) return toast(`${big.name} is over 10 MB`, { tone: 'info', body: 'Compress it or scan at a lower resolution.' });
                  upload.mutate(
                    { files: files.map((f) => ({ name: f.name, sizeKb: Math.round(f.size / 1024), mime: f.type || 'application/pdf' })), type: upType, year: upYear },
                    { onSuccess: (r) => toast(`${r.matched + r.unmatched} documents uploaded`, { body: r.unmatched ? `${r.matched} matched. ${r.unmatched} need a student; see “Needs a student”.` : 'All matched to students.' }) },
                  );
                }}
              />
              <InlineError>{upload.error ? errMsg(upload.error) : null}</InlineError>
            </CardBody>
          </Card>
        )}

        <Card>
          <CardBody className="space-y-4">
            <Tabs
              items={[{ id: 'all', label: 'All documents', count: all.length }, { id: 'unmatched', label: 'Needs a student', count: unmatched.length }]}
              value={view}
              onChange={(v) => setParams(v === 'unmatched' ? { view: v } : {}, { replace: true })}
            />
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-sm font-medium">Search<Input className="mt-1 h-10 w-64" placeholder="File or student name" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
              <FilterSelect label="Type" value={type} onChange={setType} options={[{ value: '', label: 'All types' }, ...Object.entries(DOC_TYPE_LABEL).map(([value, label]) => ({ value, label }))]} />
            </div>
            {q.isPending ? <LoadingBlock rows={8} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !list.length ? (
              view === 'unmatched' ? <EmptyState icon={<FileQuestion />} title="Every document has a student" description="Nice. Nothing to match." /> : <EmptyState icon={<FolderOpen />} title="No documents yet" description="Upload report cards, certificates and ID proofs above." />
            ) : (
              <>
                <Table label="Documents">
                  <THead>
                    <Th>File</Th>
                    <Th>Student</Th>
                    <Th>Type</Th>
                    <Th>Year</Th>
                    <Th>Uploaded</Th>
                    <Th>Source</Th>
                    <Th><span className="sr-only">Actions</span></Th>
                  </THead>
                  <tbody>
                    {paged.slice.map((d) => (
                      <Tr key={d.id}>
                        <Td><span className="flex items-center gap-2 font-medium"><DocIcon mime={d.mime} />{d.fileName}</span><span className="text-xs text-ink-muted">{d.sizeKb} KB</span></Td>
                        <Td>
                          {d.matched && d.studentId ? (
                            <Link to={`/institution/students/${encodeURIComponent(d.studentId)}?tab=documents`} className="hover:underline">{d.studentName}</Link>
                          ) : manage ? (
                            <Select
                              aria-label={`Match ${d.fileName} to a student`}
                              className="h-9 w-52 border-amber-ink/40"
                              value=""
                              disabled={update.isPending}
                              onChange={(e) => e.target.value && update.mutate({ id: d.id, studentId: e.target.value }, { onSuccess: (r) => toast(`Matched to ${r.studentName}`) })}
                            >
                              <option value="">Choose a student…</option>
                              {(students.data ?? []).map((s) => <option key={s.studentId} value={s.studentId}>{s.name} · {s.class}-{s.section}</option>)}
                            </Select>
                          ) : (
                            <Badge tone="amber">No student</Badge>
                          )}
                        </Td>
                        <Td>{DOC_TYPE_LABEL[d.type]}</Td>
                        <Td>{d.year}</Td>
                        <Td className="whitespace-nowrap text-ink-muted">{formatDate(d.uploadedAt)}<span className="block text-xs">{d.uploadedBy}</span></Td>
                        <Td><SourceBadge source={d.source} /></Td>
                        <Td className="text-right whitespace-nowrap">
                          <Button size="icon" variant="ghost" aria-label={`Preview ${d.fileName}`} onClick={() => setPreview(d)}><Eye /></Button>
                          {manage && <Button size="icon" variant="ghost" aria-label={`Delete ${d.fileName}`} onClick={() => setDeleting(d)}><Trash2 /></Button>}
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
                <Pagination page={paged.page} pages={paged.pages} onPage={paged.setPage} total={list.length} shown={paged.slice.length} />
              </>
            )}
            <InlineError>{update.error ? errMsg(update.error) : null}</InlineError>
          </CardBody>
        </Card>
      </div>
      <DocumentPreviewDialog doc={preview} onClose={() => setPreview(null)} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        tone="danger"
        loading={del.isPending}
        title={`Delete ${deleting?.fileName}?`}
        description="The file is removed for everyone. Marks already read from it stay on the student profile."
        confirmLabel="Delete"
        onConfirm={() => deleting && del.mutate(deleting.id, { onSuccess: () => { toast('Document deleted'); setDeleting(null); } })}
      >
        <InlineError>{del.error ? errMsg(del.error) : null}</InlineError>
      </ConfirmDialog>
    </>
  );
}
