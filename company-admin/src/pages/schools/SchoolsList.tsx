import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2, Plus, Search } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { buttonClasses } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { FilterSelect, Pagination, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { Badge } from '@/components/ui/badge';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { SCHOOL_STATUS, StatusBadge, UsageBar } from '@/components/shared/bits';
import { usePlans, useSchools } from '@/hooks/queries';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import { date, daysUntil, number, relative, rupees } from '@/lib/format';
import type { SchoolFilters } from '@/services/platform';

const PAGE_SIZE = 20;
const BOARDS = ['CBSE', 'ICSE', 'State', 'IB', 'IGCSE', 'Other'];

export default function SchoolsList() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('search') ?? '');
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

  // Search waits until typing pauses.
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (search !== (params.get('search') ?? '')) set('search', search.trim());
    }, 300);
    return () => window.clearTimeout(id);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const filters: SchoolFilters = {
    search: params.get('search') ?? undefined,
    status: params.get('status') ?? undefined,
    plan: params.get('plan') ?? undefined,
    board: params.get('board') ?? undefined,
    city: params.get('city') ?? undefined,
    trialEnding: params.get('trialEnding') === '1' || undefined,
    overdue: params.get('overdue') === '1' || undefined,
    page: Number(params.get('page') ?? 1),
    pageSize: PAGE_SIZE,
  };
  const q = useSchools(filters);
  const plans = usePlans();
  const all = useSchools({ pageSize: 100 });
  const cities = useMemo(() => [...new Set((all.data?.items ?? []).map((s) => s.city))].sort(), [all.data]);
  const filtered = [...params.keys()].some((k) => k !== 'page');

  return (
    <>
      <PageHeader
        title="Schools"
        description="Every school on Raahi, its plan and how it's doing."
        actions={
          can(user?.role, 'schools.manage') && (
            <Link to="/schools/new" className={buttonClasses('primary')}>
              <Plus /> Create school
            </Link>
          )
        }
      />
      <div className="rounded-[24px] border border-line/70 bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
          <div className="relative min-w-60 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
            <Input aria-label="Search schools" placeholder="Search by name, code or city" value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 pl-9 text-sm" />
          </div>
          <FilterSelect
            label="Status"
            value={filters.status ?? ''}
            onChange={(v) => set('status', v)}
            options={[{ value: '', label: 'All statuses' }, ...Object.entries(SCHOOL_STATUS).map(([value, m]) => ({ value, label: m.label }))]}
          />
          <FilterSelect label="Plan" value={filters.plan ?? ''} onChange={(v) => set('plan', v)} options={[{ value: '', label: 'All plans' }, ...(plans.data ?? []).map((p) => ({ value: p.id, label: p.name }))]} />
          <FilterSelect label="Board" value={filters.board ?? ''} onChange={(v) => set('board', v)} options={[{ value: '', label: 'All boards' }, ...BOARDS.map((b) => ({ value: b, label: b }))]} />
          <FilterSelect label="City" value={filters.city ?? ''} onChange={(v) => set('city', v)} options={[{ value: '', label: 'All cities' }, ...cities.map((c) => ({ value: c, label: c }))]} />
          <label className="flex h-10 items-center gap-2 rounded-lg border border-line px-3 text-sm">
            <input type="checkbox" className="size-4 accent-teal-600" checked={!!filters.trialEnding} onChange={(e) => set('trialEnding', e.target.checked ? '1' : '')} />
            Trial ending in 7 days
          </label>
          <label className="flex h-10 items-center gap-2 rounded-lg border border-line px-3 text-sm">
            <input type="checkbox" className="size-4 accent-teal-600" checked={!!filters.overdue} onChange={(e) => set('overdue', e.target.checked ? '1' : '')} />
            Overdue
          </label>
          {filtered && (
            <button type="button" className="px-2 text-sm font-medium text-teal-700 hover:underline" onClick={() => (setSearch(''), setParams({}, { replace: true }))}>
              Clear filters
            </button>
          )}
        </div>

        {q.isPending ? (
          <LoadingBlock rows={8} />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.data.items.length === 0 ? (
          <EmptyState
            icon={<Building2 />}
            title={filtered ? 'No schools match these filters' : 'No schools yet'}
            description={filtered ? 'Try clearing a filter.' : 'Create the first school to get started.'}
          />
        ) : (
          <>
            <Table label="Schools">
              <THead>
                <Th>School</Th>
                <Th>Code</Th>
                <Th>Board</Th>
                <Th>Status</Th>
                <Th>Plan</Th>
                <Th>Seats</Th>
                <Th>Renewal</Th>
                <Th>Last activity</Th>
              </THead>
              <tbody>
                {q.data.items.map((s) => {
                  const trialLeft = s.subscriptionStatus === 'trial' ? daysUntil(s.trialEndsAt) : null;
                  return (
                    <Tr key={s.id}>
                      <Td>
                        <Link to={`/schools/${s.id}`} className="font-medium text-ink hover:text-teal-700 hover:underline">{s.name}</Link>
                        <p className="text-xs text-ink-muted">{s.city}, {s.state}</p>
                      </Td>
                      <Td className="font-mono tabular-nums">{s.code}</Td>
                      <Td>{s.board}</Td>
                      <Td>
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge map={SCHOOL_STATUS} value={s.status} />
                          {s.overdueAmount > 0 && <Badge tone="danger">{rupees(s.overdueAmount)} overdue</Badge>}
                        </div>
                      </Td>
                      <Td>
                        {s.planName}
                        {trialLeft != null && <p className={trialLeft <= 7 ? 'text-xs text-amber-ink' : 'text-xs text-ink-muted'}>Trial: {trialLeft} days left</p>}
                      </Td>
                      <Td>
                        <span className="text-xs tabular-nums text-ink-soft">{number(s.seatsUsed)} / {number(s.seatsTotal)}</span>
                        <UsageBar used={s.seatsUsed} total={s.seatsTotal} label={`${s.name}: ${s.seatsUsed} of ${s.seatsTotal} seats used`} className="mt-1" />
                      </Td>
                      <Td className="whitespace-nowrap">{date(s.renewsOn)}</Td>
                      <Td className="whitespace-nowrap text-ink-muted">{relative(s.lastActiveAt)}</Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
            <Pagination page={q.data.page} pages={Math.max(1, Math.ceil(q.data.total / q.data.pageSize))} onPage={(p) => set('page', String(p))} total={q.data.total} shown={q.data.items.length} />
          </>
        )}
      </div>
    </>
  );
}
