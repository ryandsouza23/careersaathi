import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, ReceiptIndianRupee } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { FilterSelect, Pagination, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { ErrorText, INVOICE_STATUS, StatTile, StatusBadge } from '@/components/shared/bits';
import { useInvoices, usePlatformMutation, useSchools } from '@/hooks/queries';
import { platform, type InvoiceFilters } from '@/services/platform';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import { date, rupees } from '@/lib/format';

const PAGE_SIZE = 20;

export default function Invoices() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const set = (k: string, v: string) =>
    setParams(
      (p) => {
        if (v) p.set(k, v);
        else p.delete(k);
        if (k !== 'page') p.delete('page');
        return p;
      },
      { replace: true },
    );
  const f: InvoiceFilters = {
    status: params.get('status') ?? undefined,
    schoolId: params.get('school') ?? undefined,
    from: params.get('from') ?? undefined,
    to: params.get('to') ?? undefined,
    page: Number(params.get('page') ?? 1),
    pageSize: PAGE_SIZE,
  };
  const q = useInvoices(f);
  const schools = useSchools({ pageSize: 100 });
  const filtered = [...params.keys()].some((k) => k !== 'page');
  return (
    <>
      <PageHeader
        title="Invoices"
        description="GST invoices to schools. Amounts include GST."
        actions={
          can(user?.role, 'billing.manage') && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> New invoice
            </Button>
          )
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:max-w-xl">
        <StatTile label="Outstanding" value={q.data ? rupees(q.data.totals.outstanding, true) : '…'} hint="Issued and overdue, not yet paid" />
        <StatTile label="Overdue" value={q.data ? rupees(q.data.totals.overdue, true) : '…'} tone={q.data?.totals.overdue ? 'danger' : 'default'} to="/billing/invoices?status=overdue" />
      </div>
      <div className="rounded-[24px] border border-line/70 bg-white">
        <div className="flex flex-wrap items-end gap-2 border-b border-line p-4">
          <FilterSelect
            label="Status"
            value={f.status ?? ''}
            onChange={(v) => set('status', v)}
            options={[{ value: '', label: 'All statuses' }, ...Object.entries(INVOICE_STATUS).map(([value, m]) => ({ value, label: m.label }))]}
          />
          <FilterSelect
            label="School"
            value={f.schoolId ?? ''}
            onChange={(v) => set('school', v)}
            options={[{ value: '', label: 'All schools' }, ...(schools.data?.items ?? []).map((s) => ({ value: s.id, label: s.name }))]}
            className="max-w-64"
          />
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            From
            <Input type="date" value={f.from ?? ''} onChange={(e) => set('from', e.target.value)} className="h-10 w-auto text-sm" aria-label="Issued from" />
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            to
            <Input type="date" value={f.to ?? ''} onChange={(e) => set('to', e.target.value)} className="h-10 w-auto text-sm" aria-label="Issued to" />
          </label>
          {filtered && (
            <button type="button" className="h-10 px-2 text-sm font-medium text-teal-700 hover:underline" onClick={() => setParams({}, { replace: true })}>
              Clear filters
            </button>
          )}
        </div>
        {q.isPending ? (
          <LoadingBlock rows={8} />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.data.items.length === 0 ? (
          <EmptyState icon={<ReceiptIndianRupee />} title={filtered ? 'No invoices match these filters' : 'No invoices yet'} />
        ) : (
          <>
            <Table label="Invoices">
              <THead>
                <Th>Number</Th>
                <Th>School</Th>
                <Th>Status</Th>
                <Th>Issued</Th>
                <Th>Due</Th>
                <Th className="text-right">Total</Th>
                <Th className="text-right">Balance</Th>
              </THead>
              <tbody>
                {q.data.items.map((i) => (
                  <Tr key={i.id}>
                    <Td>
                      <Link to={`/billing/invoices/${i.id}`} className="font-medium text-teal-700 hover:underline">{i.number ?? 'Draft'}</Link>
                    </Td>
                    <Td>
                      <Link to={`/schools/${i.schoolId}?tab=billing`} className="hover:underline">{i.schoolName}</Link>
                    </Td>
                    <Td><StatusBadge map={INVOICE_STATUS} value={i.status} /></Td>
                    <Td className="whitespace-nowrap">{date(i.issueDate)}</Td>
                    <Td className="whitespace-nowrap">{date(i.dueDate)}</Td>
                    <Td className="text-right tabular-nums">{rupees(i.total, true)}</Td>
                    <Td className="text-right tabular-nums">{i.balance ? rupees(i.balance, true) : '—'}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={q.data.page} pages={Math.max(1, Math.ceil(q.data.total / q.data.pageSize))} onPage={(p) => set('page', String(p))} total={q.data.total} shown={q.data.items.length} />
          </>
        )}
      </div>
      <NewInvoiceDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function NewInvoiceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const schools = useSchools({ pageSize: 100 });
  const [schoolId, setSchoolId] = useState('');
  const [mode, setMode] = useState<'subscription' | 'manual'>('subscription');
  const m = usePlatformMutation((b: { schoolId: string; fromSubscription: boolean }) => platform.createInvoice(b), 'Draft invoice created');
  useEffect(() => {
    if (open) {
      setSchoolId('');
      setMode('subscription');
      m.reset();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog open={open} onClose={onClose} title="New invoice" description="It starts as a draft. You can edit the lines before issuing it.">
      <div className="space-y-4">
        <Field label="School" htmlFor="ni-school">
          <Select id="ni-school" value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
            <option value="">Choose a school…</option>
            {(schools.data?.items ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
          </Select>
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">Start from</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" className="accent-teal-600" checked={mode === 'subscription'} onChange={() => setMode('subscription')} /> The school's subscription (plan and seats)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" className="accent-teal-600" checked={mode === 'manual'} onChange={() => setMode('manual')} /> A blank invoice (training, extra services)
          </label>
        </fieldset>
        <ErrorText error={m.error} />
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button disabled={!schoolId} loading={m.isPending} onClick={() => m.mutate({ schoolId, fromSubscription: mode === 'subscription' }, { onSuccess: (inv) => navigate(`/billing/invoices/${inv.id}`) })}>
          Create draft
        </Button>
      </div>
    </Dialog>
  );
}
