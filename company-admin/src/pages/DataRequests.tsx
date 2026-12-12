import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, ShieldCheck } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, FilterSelect, Notice, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { Badge } from '@/components/ui/badge';
import { EmptyState, QueryState } from '@/components/shared/States';
import { DATA_STATUS, ErrorText, StatusBadge } from '@/components/shared/bits';
import { useDataRequests, usePlatformMutation } from '@/hooks/queries';
import { fileUrl } from '@/services/api';
import { platform } from '@/services/platform';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import { env } from '@/lib/env';
import { date, daysUntil, relative } from '@/lib/format';
import { useToast } from '@/components/ui/toast';
import { ApiError } from '@/services/api';
import type { DataRequest } from '@/types';

type Act = { r: DataRequest; action: 'start' | 'complete' | 'reject' };

export default function DataRequests() {
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const q = useDataRequests(status || undefined);
  const [act, setAct] = useState<Act | null>(null);
  const [confirmUnpaid, setConfirmUnpaid] = useState(false);
  const m = usePlatformMutation(
    (v: Act & { reason?: string; confirmUnpaid?: boolean }) => platform.dataRequestAction(v.r.id, v.action, { reason: v.reason, confirmUnpaid: v.confirmUnpaid }),
    (d, v) => (v.action === 'start' ? 'Request started' : v.action === 'reject' ? 'Request rejected' : d.type === 'deletion' ? `Deletion scheduled for ${date(d.deleteAfter)}` : 'Export ready. The school admin has been emailed the link.'),
  );
  useEffect(() => {
    m.reset();
    setConfirmUnpaid(false);
  }, [act]); // eslint-disable-line react-hooks/exhaustive-deps

  const mayAct = (r: DataRequest) => can(user?.role, r.type === 'deletion' ? 'data.delete' : 'data.manage');
  const unpaidBlock = m.error instanceof ApiError && m.error.code === 'UNPAID_INVOICE';
  const copy = act && {
    start: { title: `Start this ${act.r.type}?`, desc: `You'll be the assignee for ${act.r.schoolName}'s request.`, label: 'Start' },
    complete:
      act.r.type === 'deletion'
        ? { title: 'Schedule the deletion?', desc: `${act.r.schoolName}'s personal data (students, marks, documents and files, sessions, transcripts, summaries, consent, notes) will be deleted in 30 days. Invoices and the audit entry are kept, as the law requires. The school can still cancel until then.`, label: 'Schedule deletion' }
        : { title: 'Build the export?', desc: `A ZIP with students, marks, documents, consent records and the activity log. The school admin gets a download link that works for 7 days.`, label: 'Build export' },
    reject: { title: 'Reject this request?', desc: 'The school admin sees the reason.', label: 'Reject' },
  }[act.action];

  return (
    <>
      <PageHeader title="Data requests" description="Schools' requests to export or delete their data, under the Digital Personal Data Protection Act, 2023." />
      <Notice tone="info" icon={<ShieldCheck />} className="mb-6">
        Deletions need an <strong>owner</strong> and run after a 30-day grace period. A school with an unpaid invoice needs an extra confirmation.
      </Notice>
      <div className="rounded-[24px] border border-line/70 bg-white">
        <div className="flex gap-2 border-b border-line p-4">
          <FilterSelect
            label="Status"
            value={status}
            onChange={(v) => setParams(v ? { status: v } : {}, { replace: true })}
            options={[{ value: '', label: 'All statuses' }, ...Object.entries(DATA_STATUS).map(([value, s]) => ({ value, label: s.label }))]}
          />
        </div>
        <QueryState query={q} isEmpty={(d) => d.items.length === 0} empty={<EmptyState icon={<ShieldCheck />} title="No data requests" />}>
          {(d) => (
            <Table label="Data requests">
              <THead>
                <Th>School</Th>
                <Th>Type</Th>
                <Th>Status</Th>
                <Th>Requested</Th>
                <Th>Assignee</Th>
                <Th><span className="sr-only">Actions</span></Th>
              </THead>
              <tbody>
                {d.items.map((r) => (
                  <Tr key={r.id}>
                    <Td>
                      <Link to={`/schools/${r.schoolId}`} className="font-medium hover:underline">{r.schoolName}</Link>
                      {r.hasUnpaidInvoice && <Badge tone="danger" className="ml-2">Unpaid invoice</Badge>}
                    </Td>
                    <Td>{r.type === 'export' ? 'Export' : 'Deletion'}</Td>
                    <Td>
                      <StatusBadge map={DATA_STATUS} value={r.status} />
                      {r.status === 'scheduled' && r.deleteAfter && <p className="mt-1 text-xs text-ink-muted">Deletes on {date(r.deleteAfter)} ({daysUntil(r.deleteAfter)} days)</p>}
                      {r.status === 'rejected' && r.rejectReason && <p className="mt-1 max-w-xs text-xs text-ink-muted">{r.rejectReason}</p>}
                    </Td>
                    <Td className="whitespace-nowrap">
                      {relative(r.requestedAt)}
                      <p className="text-xs text-ink-muted">by {r.requestedBy}</p>
                    </Td>
                    <Td>{r.assignee ?? <span className="text-ink-muted">Nobody yet</span>}</Td>
                    <Td className="text-right whitespace-nowrap">
                      {r.type === 'export' && r.status === 'completed' && r.downloadExpiresAt && daysUntil(r.downloadExpiresAt)! > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => (env.useMock ? toast('Demo mode: no file to download', { tone: 'info' }) : window.open(fileUrl(`/data-requests/${encodeURIComponent(r.id)}/download`), '_blank', 'noopener'))}
                        >
                          <Download /> Download
                        </Button>
                      )}
                      {mayAct(r) && r.status === 'open' && (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => setAct({ r, action: 'start' })}>Start</Button>
                          <Button size="sm" variant="ghost" onClick={() => setAct({ r, action: 'reject' })}>Reject</Button>
                        </>
                      )}
                      {mayAct(r) && r.status === 'in_progress' && (
                        <>
                          <Button size="sm" variant="ghost" onClick={() => setAct({ r, action: 'complete' })}>Complete</Button>
                          <Button size="sm" variant="ghost" onClick={() => setAct({ r, action: 'reject' })}>Reject</Button>
                        </>
                      )}
                      {!mayAct(r) && r.type === 'deletion' && (r.status === 'open' || r.status === 'in_progress') && <span className="text-xs text-ink-muted">Needs an owner</span>}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </QueryState>
      </div>
      <ConfirmDialog
        open={!!act}
        onClose={() => setAct(null)}
        onConfirm={(reason) => act && m.mutate({ ...act, reason, confirmUnpaid }, { onSuccess: () => setAct(null) })}
        loading={m.isPending}
        title={copy?.title ?? ''}
        description={copy?.desc}
        confirmLabel={copy?.label}
        tone={act?.action === 'reject' || (act?.action === 'complete' && act.r.type === 'deletion') ? 'danger' : 'primary'}
        requireReason={act?.action === 'reject' ? 'Reason' : undefined}
      >
        {(unpaidBlock || (act?.action === 'complete' && act.r.hasUnpaidInvoice)) && (
          <label className="mt-2 flex items-start gap-2 rounded-xl bg-amber-soft p-3 text-sm text-amber-ink">
            <input type="checkbox" className="mt-0.5 size-4 accent-teal-600" checked={confirmUnpaid} onChange={(e) => setConfirmUnpaid(e.target.checked)} />
            This school has an unpaid invoice. I'm an owner and I confirm the deletion anyway.
          </label>
        )}
        {!unpaidBlock && <ErrorText error={m.error} />}
      </ConfirmDialog>
    </>
  );
}
