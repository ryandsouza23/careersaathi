import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, ScrollText } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { FilterSelect, Pagination, Table, Td, Th, THead, Tr, downloadText, toCsv } from '@/components/ui/admin';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { useAudit, useSchools, useTeam } from '@/hooks/queries';
import { fileUrl } from '@/services/api';
import { platform, type AuditFilters } from '@/services/platform';
import { useAuth } from '@/app/auth';
import { can, ROLE_LABEL } from '@/lib/permissions';
import { env } from '@/lib/env';
import { dateTime } from '@/lib/format';

const PAGE_SIZE = 50;

export default function Audit() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [action, setAction] = useState(params.get('action') ?? '');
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
  useEffect(() => {
    const id = window.setTimeout(() => action !== (params.get('action') ?? '') && set('action', action.trim()), 300);
    return () => window.clearTimeout(id);
  }, [action]); // eslint-disable-line react-hooks/exhaustive-deps
  const f: AuditFilters = {
    actor: params.get('actor') ?? undefined,
    schoolId: params.get('school') ?? undefined,
    action: params.get('action') ?? undefined,
    from: params.get('from') ?? undefined,
    to: params.get('to') ?? undefined,
    page: Number(params.get('page') ?? 1),
    pageSize: PAGE_SIZE,
  };
  const q = useAudit(f);
  const schools = useSchools({ pageSize: 100 });
  // Only owners can list the team; others pick from names already in the log.
  const team = useTeam(can(user?.role, 'team.manage'));
  const actors = can(user?.role, 'team.manage') ? (team.data ?? []).map((m) => m.name) : [...new Set((q.data?.items ?? []).map((a) => a.actorName))];
  const filtered = [...params.keys()].some((k) => k !== 'page');

  const exportCsv = async () => {
    if (!env.useMock) {
      window.open(fileUrl(platform.auditCsvPath(f)), '_blank', 'noopener');
      return;
    }
    const all = await platform.audit({ ...f, page: 1, pageSize: 100 });
    downloadText('raahi-ops-audit.csv', toCsv([['Time (IST)', 'Person', 'Role', 'Action', 'School', 'Reason', 'IP'], ...all.items.map((a) => [dateTime(a.at), a.actorName, a.actorRole, a.action, a.schoolName, a.reason, a.ip])]));
  };

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Everything Raahi staff did in this panel, and every support session. It can't be edited."
        actions={
          <Button variant="outline" onClick={exportCsv}>
            <Download /> Export CSV
          </Button>
        }
      />
      <div className="rounded-[24px] border border-line/70 bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
          <Input aria-label="Search actions" placeholder="Search actions" value={action} onChange={(e) => setAction(e.target.value)} className="h-10 max-w-60 text-sm" />
          <FilterSelect label="Person" value={f.actor ?? ''} onChange={(v) => set('actor', v)} options={[{ value: '', label: 'Everyone' }, ...[...new Set([...actors, 'System'])].map((n) => ({ value: n, label: n }))]} />
          <FilterSelect label="School" value={f.schoolId ?? ''} onChange={(v) => set('school', v)} options={[{ value: '', label: 'All schools' }, ...(schools.data?.items ?? []).map((s) => ({ value: s.id, label: s.name }))]} className="max-w-64" />
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            From <Input type="date" value={f.from ?? ''} onChange={(e) => set('from', e.target.value)} className="h-10 w-auto text-sm" aria-label="From date" />
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            to <Input type="date" value={f.to ?? ''} onChange={(e) => set('to', e.target.value)} className="h-10 w-auto text-sm" aria-label="To date" />
          </label>
          {filtered && (
            <button type="button" className="px-2 text-sm font-medium text-teal-700 hover:underline" onClick={() => (setAction(''), setParams({}, { replace: true }))}>
              Clear filters
            </button>
          )}
        </div>
        {q.isPending ? (
          <LoadingBlock rows={10} />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        ) : q.data.items.length === 0 ? (
          <EmptyState icon={<ScrollText />} title="Nothing matches these filters" />
        ) : (
          <>
            <Table label="Audit log">
              <THead>
                <Th>Time (IST)</Th>
                <Th>Person</Th>
                <Th>Action</Th>
                <Th>School</Th>
                <Th>Reason</Th>
                <Th>IP</Th>
              </THead>
              <tbody>
                {q.data.items.map((a) => (
                  <Tr key={a.id}>
                    <Td className="whitespace-nowrap text-ink-muted tabular-nums">{dateTime(a.at)}</Td>
                    <Td>
                      <p className="font-medium">{a.actorName}</p>
                      <p className="text-xs text-ink-muted">{a.actorRole === 'system' ? 'Automatic' : ROLE_LABEL[a.actorRole]}</p>
                    </Td>
                    <Td>{a.action}</Td>
                    <Td>{a.schoolId ? <Link to={`/schools/${a.schoolId}`} className="hover:underline">{a.schoolName}</Link> : <span className="text-ink-muted">—</span>}</Td>
                    <Td className="max-w-xs text-ink-soft">{a.reason ?? <span className="text-ink-muted">—</span>}</Td>
                    <Td className="font-mono text-xs text-ink-muted">{a.ip ?? '—'}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={q.data.page} pages={Math.max(1, Math.ceil(q.data.total / q.data.pageSize))} onPage={(p) => set('page', String(p))} total={q.data.total} shown={q.data.items.length} />
          </>
        )}
      </div>
    </>
  );
}
