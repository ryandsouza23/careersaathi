import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Send, ShieldCheck } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form';
import { BulkBar, Checkbox, ConfirmDialog, FilterSelect, InlineError, Pagination, Table, Td, Th, THead, Tr, usePaged } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { ConsentBadge } from '@/components/admin/StatusBadges';
import { useChannelAllowed, useAdminMutation, useConsent } from '@/hooks/useAdmin';
import { useAuth } from '@/hooks/useAuth';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { can } from '@/lib/permissions';
import { formatRelative } from '@/utils/formatDate';
import { cn } from '@/lib/cn';
import { t } from '@/strings';
import type { Channel, ConsentStatus } from '@/types/admin';

const ORDER: ConsentStatus[] = ['not_sent', 'sent', 'declined', 'accepted'];

export default function Consent() {
  const { user } = useAuth();
  const manage = can(user?.role, 'consent.manage');
  const q = useConsent();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? '') as ConsentStatus | '';
  const search = params.get('q') ?? '';
  const cls = params.get('class') ?? '';
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const allowed = useChannelAllowed();
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const send = useAdminMutation((v: { ids: string[]; channel: Channel }) => adminService.sendConsent(v.ids, v.channel));
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    setParams(n, { replace: true });
    setSelected(new Set());
  };

  const all = q.data ?? [];
  const counts = Object.fromEntries(ORDER.map((s) => [s, all.filter((r) => r.status === s).length])) as Record<ConsentStatus, number>;
  const list = useMemo(
    () => all.filter((r) => (!status || r.status === status) && (!cls || r.classId === cls) && (!search || r.studentName.toLowerCase().includes(search.toLowerCase()))),
    [all, status, cls, search],
  );
  const paged = usePaged(list, 25);
  const selectable = list.filter((r) => r.status !== 'accepted');
  const allSel = selectable.length > 0 && selectable.every((r) => selected.has(r.studentId));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pendingRecords = all.filter((r) => confirm?.includes(r.studentId));
  const reminders = pendingRecords.filter((r) => r.status === 'sent').length;

  return (
    <>
      <PageHeader title={t.consent.title} description={t.consent.description} />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {ORDER.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={status === s}
            onClick={() => set('status', status === s ? '' : s)}
            className={cn('rounded-2xl border bg-white p-4 text-left transition-colors hover:border-teal-600/50', status === s ? 'border-teal-600 ring-2 ring-teal-600/20' : 'border-line')}
          >
            <ConsentBadge status={s} />
            <p className="mt-2 text-3xl font-semibold tabular-nums">{q.isPending ? '–' : counts[s]}</p>
            <p className="text-sm text-ink-muted">{all.length ? `${Math.round((counts[s] / all.length) * 100)}% of students` : ''}</p>
          </button>
        ))}
      </div>
      <Card>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium">Search<Input className="mt-1 h-10 w-60" placeholder="Student name" value={search} onChange={(e) => set('q', e.target.value)} /></label>
            <FilterSelect label="Class" value={cls} onChange={(v) => set('class', v)} options={[{ value: '', label: 'All classes' }, ...[...new Set(all.map((r) => r.classId))].sort().map((c) => ({ value: c, label: c }))]} />
            {status && <Button variant="ghost" size="sm" onClick={() => set('status', '')}>Show all statuses</Button>}
          </div>
          {q.isPending ? <LoadingBlock rows={8} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !list.length ? (
            <EmptyState icon={<ShieldCheck />} title={t.consent.emptyTitle} description={t.consent.emptyBody} action={<Button variant="outline" onClick={() => setParams({}, { replace: true })}>Clear filters</Button>} />
          ) : (
            <>
              <Table label="Consent by student">
                <THead>
                  {manage && <Th className="w-10"><Checkbox checked={allSel} indeterminate={!allSel && selected.size > 0} onChange={() => setSelected(allSel ? new Set() : new Set(selectable.map((r) => r.studentId)))} label="Select all without consent" /></Th>}
                  <Th>Student</Th>
                  <Th>Parent / guardian</Th>
                  <Th>Status</Th>
                  <Th>Last sent</Th>
                  {manage && <Th><span className="sr-only">Actions</span></Th>}
                </THead>
                <tbody>
                  {paged.slice.map((r) => (
                    <Tr key={r.studentId} selected={selected.has(r.studentId)}>
                      {manage && <Td>{r.status !== 'accepted' && <Checkbox checked={selected.has(r.studentId)} onChange={() => toggle(r.studentId)} label={`Select ${r.studentName}`} />}</Td>}
                      <Td><Link to={`/institution/students/${encodeURIComponent(r.studentId)}`} className="font-medium hover:underline">{r.studentName}</Link><span className="block text-xs text-ink-muted">{r.classId}</span></Td>
                      <Td>{r.guardianName}<span className="block font-mono text-xs text-ink-muted">{r.guardianMobile}</span></Td>
                      <Td><ConsentBadge status={r.status} /></Td>
                      <Td className="text-ink-muted">{r.sentAt ? `${formatRelative(r.sentAt)}${r.channel ? ` · ${t.consent.channel[r.channel]}` : ''}${r.reminders ? ` · ${r.reminders} reminder${r.reminders > 1 ? 's' : ''}` : ''}` : '—'}</Td>
                      {manage && (
                        <Td className="text-right">
                          {r.status !== 'accepted' && (
                            <Button size="sm" variant="outline" onClick={() => setConfirm([r.studentId])}><Send /> {r.status === 'not_sent' ? 'Send' : 'Remind'}</Button>
                          )}
                        </Td>
                      )}
                    </Tr>
                  ))}
                </tbody>
              </Table>
              <Pagination page={paged.page} pages={paged.pages} onPage={paged.setPage} total={list.length} shown={paged.slice.length} />
            </>
          )}
        </CardBody>
      </Card>
      {selected.size > 0 && (
        <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
          <Button size="sm" onClick={() => setConfirm([...selected])}><Send /> Send or remind</Button>
        </BulkBar>
      )}
      <ConfirmDialog
        open={!!confirm}
        onClose={() => { setConfirm(null); send.reset(); }}
        loading={send.isPending}
        title={confirm && confirm.length === 1 ? `Send consent request for ${pendingRecords[0]?.studentName}?` : `Send consent requests to ${confirm?.length} families?`}
        confirmLabel="Send"
        onConfirm={() =>
          confirm &&
          send.mutate({ ids: confirm, channel }, { onSuccess: (r) => { toast(`${r.sent} consent requests sent`, { body: r.skipped ? `${r.skipped} already had consent.` : 'Parents get a link to read and agree.' }); setConfirm(null); setSelected(new Set()); } })
        }
      >
        <div className="space-y-3 text-sm">
          <p>{pendingRecords.length - reminders} new requests{reminders ? ` and ${reminders} reminders` : ''}. Parents receive a short message with a secure link to read what Raahi does and agree.</p>
          <label className="block font-medium">
            Send by
            <Select className="mt-1.5" value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
              {(Object.keys(t.consent.channel) as Channel[]).filter(allowed).map((c) => <option key={c} value={c}>{t.consent.channel[c]}</option>)}
            </Select>
          </label>
          <InlineError>{send.error ? (send.error instanceof ApiError ? send.error.message : t.errors.generic) : null}</InlineError>
        </div>
      </ConfirmDialog>
    </>
  );
}
