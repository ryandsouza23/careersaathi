import { useState } from 'react';
import { Building2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog, InlineError, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { useAdminMutation, useSchools } from '@/hooks/useAdmin';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { formatRelative } from '@/utils/formatDate';
import { t } from '@/strings';
import type { SchoolSummary } from '@/types/admin';

const STATUS = { active: { label: 'Active', tone: 'ok' }, pending_approval: { label: 'Waiting for approval', tone: 'amber' }, suspended: { label: 'Suspended', tone: 'danger' } } as const;

export default function Schools() {
  const q = useSchools();
  const toast = useToast();
  const [pending, setPending] = useState<{ s: SchoolSummary; action: 'approve' | 'suspend' } | null>(null);
  const act = useAdminMutation((v: { id: string; action: 'approve' | 'suspend' }) => adminService.schoolAction(v.id, v.action));
  return (
    <>
      <PageHeader title={t.schools.title} description={t.schools.description} />
      {q.isPending ? <Card><LoadingBlock rows={6} /></Card> : q.isError ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : (
        <div className="space-y-5">
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['Schools', q.data.stats.schools],
              ['Waiting for approval', q.data.stats.pending],
              ['Students', q.data.stats.students.toLocaleString('en-IN')],
              ['Sessions this month', q.data.stats.sessionsThisMonth.toLocaleString('en-IN')],
            ].map(([l, v]) => (
              <div key={l} className="rounded-2xl border border-line bg-white p-4"><dt className="text-sm text-ink-muted">{l}</dt><dd className="mt-1 text-3xl font-semibold tabular-nums">{v}</dd></div>
            ))}
          </dl>
          <Card>
            <CardBody>
              {!q.data.schools.length ? <EmptyState icon={<Building2 />} title="No schools yet" /> : (
                <Table label="Schools">
                  <THead><Th>School</Th><Th>Code</Th><Th>Board</Th><Th className="text-right">Students</Th><Th>Plan</Th><Th>Status</Th><Th>Last active</Th><Th><span className="sr-only">Actions</span></Th></THead>
                  <tbody>
                    {q.data.schools.map((s) => (
                      <Tr key={s.id}>
                        <Td><span className="font-medium">{s.name}</span><span className="block text-xs text-ink-muted">{s.city}</span></Td>
                        <Td className="font-mono">{s.code}</Td>
                        <Td>{s.board}</Td>
                        <Td className="text-right tabular-nums">{s.students}</Td>
                        <Td>{s.plan}</Td>
                        <Td><Badge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge></Td>
                        <Td className="text-ink-muted">{s.lastActiveAt ? formatRelative(s.lastActiveAt) : '—'}</Td>
                        <Td className="text-right">
                          {s.status === 'pending_approval' && <Button size="sm" onClick={() => setPending({ s, action: 'approve' })}>Approve</Button>}
                          {s.status === 'active' && <Button size="sm" variant="ghost" className="text-danger-ink" onClick={() => setPending({ s, action: 'suspend' })}>Suspend</Button>}
                          {s.status === 'suspended' && <Button size="sm" variant="outline" onClick={() => setPending({ s, action: 'approve' })}>Reactivate</Button>}
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </CardBody>
          </Card>
        </div>
      )}
      <ConfirmDialog
        open={!!pending}
        onClose={() => { setPending(null); act.reset(); }}
        tone={pending?.action === 'suspend' ? 'danger' : 'primary'}
        loading={act.isPending}
        title={pending?.action === 'suspend' ? `Suspend ${pending.s.name}?` : `Approve ${pending?.s.name}?`}
        description={pending?.action === 'suspend' ? 'Staff and students lose access until you reactivate. No data is deleted.' : 'The school admin gets an email to finish setup.'}
        requireReason={pending?.action === 'suspend' ? 'Reason (shared with the school)' : undefined}
        confirmLabel={pending?.action === 'suspend' ? 'Suspend' : 'Approve'}
        onConfirm={() => pending && act.mutate({ id: pending.s.id, action: pending.action }, { onSuccess: () => { toast(pending.action === 'suspend' ? 'School suspended' : 'School approved'); setPending(null); } })}
      >
        <InlineError>{act.error ? (act.error instanceof ApiError ? act.error.message : t.errors.generic) : null}</InlineError>
      </ConfirmDialog>
    </>
  );
}
